import { I18n } from '@iobroker/gui-components';
import type { ConfigGenericProps } from '@iobroker/json-config';
import MyLocationIcon from '@mui/icons-material/MyLocation';
import SearchIcon from '@mui/icons-material/Search';
import {
    Box,
    Button,
    CircularProgress,
    DialogActions,
    DialogContent,
    DialogTitle,
    List,
    ListItem,
    ListItemButton,
    ListItemText,
    Tab,
    Tabs,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import NearbyMap from './NearbyMap';
import { normalizeProducts, productConfig, type Products } from './Products';

export interface Station {
    id: string;
    name: string;
    type?: string;
    location?: {
        latitude?: number;
        longitude?: number;
    };
    products?: Products;
    /** Entfernung zum Suchmittelpunkt in Metern; nur bei der Umkreissuche gesetzt. */
    distance?: number;
}

interface StationSearchProps {
    oContext: ConfigGenericProps['oContext'];
    onStationSelected?: (stationId: string, stationName: string, availableProducts?: Station['products']) => void;
    onClose?: () => void;
    alive: boolean;
}

/** Die zwei Suchwege. `name` ist der bisherige, `nearby` der Umkreis. */
type SearchMode = 'name' | 'nearby';

/** Voreinstellung des Umkreisfeldes in Metern. */
const DEFAULT_RADIUS = '1000';

const getProductIcons = (products?: Station['products']): React.ReactElement[] => {
    if (!products) {
        return [];
    }

    const icons: React.ReactElement[] = [];
    Object.entries(products).forEach(([key, value]) => {
        if (value) {
            const config = productConfig.find(p => p.key === key);
            if (config) {
                const IconComponent = config.icon;
                icons.push(
                    <Tooltip
                        key={key}
                        title={I18n.t(config.label)}
                        arrow
                    >
                        <Box
                            component="span"
                            sx={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                color: config.color,
                                mr: 1,
                            }}
                        >
                            <IconComponent fontSize="small" />
                        </Box>
                    </Tooltip>,
                );
            }
        }
    });

    return icons;
};

/**
 * Entfernung menschenlesbar: unter 1 km in Metern, darüber in Kilometern mit einer
 * Nachkommastelle. „1325 km" sagt mehr als „1325000 m" – und genau dieser Fall ist bei MOTIS
 * schon aufgetreten.
 *
 * @param meters Entfernung in Metern, wie sie der Adapter liefert
 */
const formatDistance = (meters?: number): string | null => {
    if (typeof meters !== 'number' || !Number.isFinite(meters)) {
        return null;
    }
    return meters < 1000
        ? I18n.t('stationSearch_distance_m').replace('%s', String(Math.round(meters)))
        : I18n.t('stationSearch_distance_km').replace('%s', (meters / 1000).toFixed(1));
};

const StationSearch: React.FC<StationSearchProps> = ({ oContext, onStationSelected, onClose, alive }) => {
    const [mode, setMode] = useState<SearchMode>('name');
    const [searchQuery, setSearchQuery] = useState('');
    const [latitude, setLatitude] = useState('');
    const [longitude, setLongitude] = useState('');
    const [radius, setRadius] = useState(DEFAULT_RADIUS);
    const [stations, setStations] = useState<Station[]>([]);
    const [selectedStation, setSelectedStation] = useState<Station | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [searched, setSearched] = useState(false);
    const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if (searchTimeoutRef.current) {
                clearTimeout(searchTimeoutRef.current);
            }
        };
    }, []);

    // Standort aus der ioBroker-Systemkonfiguration als Vorbelegung holen. Der Anwender hat ihn
    // dort schon eingetragen – ihn hier erneut abzutippen wäre unnötig. Läuft die Instanz nicht,
    // bleiben die Felder leer und können von Hand gefüllt werden.
    useEffect(() => {
        if (!alive) {
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const result: { latitude?: number; longitude?: number } | null = await oContext.socket.sendTo(
                    `${oContext.adapterName}.${oContext.instance}`,
                    'getSystemLocation',
                    {},
                );
                if (!cancelled && result && typeof result.latitude === 'number') {
                    setLatitude(String(result.latitude));
                    setLongitude(String(result.longitude));
                }
            } catch {
                // Kein Standort zu bekommen ist kein Fehler, den der Anwender sehen muss –
                // die Felder bleiben dann einfach leer.
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [oContext, alive]);

    const searchStations = useCallback(
        async (query: string): Promise<void> => {
            setLoading(true);
            setError(null);

            try {
                const result = await oContext.socket.sendTo(
                    `${oContext.adapterName}.${oContext.instance}`,
                    'location',
                    { query },
                );

                if (result && Array.isArray(result)) {
                    const normalized = result.map((station: Station) => ({
                        ...station,
                        products: normalizeProducts(station.products as Record<string, boolean>),
                    }));
                    setStations(normalized);
                    setLoading(false);
                } else {
                    setStations([]);
                    setLoading(false);
                    setError(I18n.t('stationSearch_no_results_found'));
                }
            } catch (err) {
                console.error('Search error:', err);
                setLoading(false);
                setError(I18n.t('stationSearch_error').replace('%s', err instanceof Error ? err.message : String(err)));
            }
        },
        [oContext],
    );

    /**
     * Umkreissuche.
     *
     * `coords` übergibt der Kartenklick mit, weil `setLatitude()`/`setLongitude()` erst zum
     * nächsten Render wirken – ohne die Parameter würde direkt nach dem Klick noch mit dem
     * vorigen Mittelpunkt gesucht. Ohne `coords` (Suchknopf) gelten die Eingabefelder.
     *
     * Beim Tippen in die Felder läuft sie bewusst NICHT automatisch: Koordinaten tippt man
     * stellenweise, und jede Zwischenstufe („50.9", „50.95" …) wäre eine eigene Backend-Abfrage.
     *
     * @param coords Optionaler Mittelpunkt, der die Eingabefelder übergeht
     */
    const searchNearby = useCallback(
        async (coords?: { latitude: number; longitude: number }): Promise<void> => {
            // Komma als Dezimaltrennzeichen ist in deutschen Eingaben die Regel, `Number()` kann es
            // nicht – deshalb hier umsetzen, statt den Anwender zu korrigieren.
            const lat = coords ? coords.latitude : Number(latitude.trim().replace(',', '.'));
            const lon = coords ? coords.longitude : Number(longitude.trim().replace(',', '.'));
            const rad = Number(radius.trim().replace(',', '.'));

            if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
                setStations([]);
                setError(I18n.t('stationSearch_invalid_coords'));
                setSearched(true);
                return;
            }

            setLoading(true);
            setError(null);
            setSearched(true);
            try {
                const result = await oContext.socket.sendTo(`${oContext.adapterName}.${oContext.instance}`, 'nearby', {
                    latitude: lat,
                    longitude: lon,
                    radius: Number.isFinite(rad) && rad > 0 ? rad : undefined,
                });

                if (result && Array.isArray(result)) {
                    const normalized = result.map((station: Station) => ({
                        ...station,
                        products: normalizeProducts(station.products as Record<string, boolean>),
                    }));
                    setStations(normalized);
                    setLoading(false);
                } else {
                    setStations([]);
                    setLoading(false);
                    // Der Adapter antwortet im Fehlerfall mit `{ error: … }`. Diese Meldung ist für
                    // den Anwender aussagekräftiger als ein pauschales „keine Treffer".
                    const message = (result as { error?: string } | null)?.error;
                    setError(message ?? I18n.t('stationSearch_no_results_found'));
                }
            } catch (err) {
                console.error('Nearby search error:', err);
                setLoading(false);
                setError(I18n.t('stationSearch_error').replace('%s', err instanceof Error ? err.message : String(err)));
            }
        },
        [oContext, latitude, longitude, radius],
    );

    /**
     * Klick in die Karte (oder Treffer der Ortssuche in der Karte): Mittelpunkt übernehmen und
     * gleich suchen. Sechs Nachkommastellen sind ca. 10 cm – mehr wäre Scheingenauigkeit.
     *
     * @param lat Breite des angeklickten Punktes
     * @param lon Länge des angeklickten Punktes
     */
    const handleMapCenterChange = useCallback(
        (lat: number, lon: number): void => {
            setLatitude(lat.toFixed(6));
            setLongitude(lon.toFixed(6));
            setSelectedStation(null);
            void searchNearby({ latitude: lat, longitude: lon });
        },
        [searchNearby],
    );

    /** Standort aus der ioBroker-Systemkonfiguration (erneut) in die Felder holen. */
    const applySystemLocation = useCallback(async (): Promise<void> => {
        try {
            const result: { latitude?: number; longitude?: number } | null = await oContext.socket.sendTo(
                `${oContext.adapterName}.${oContext.instance}`,
                'getSystemLocation',
                {},
            );
            if (result && typeof result.latitude === 'number' && typeof result.longitude === 'number') {
                handleMapCenterChange(result.latitude, result.longitude);
            } else {
                setError(I18n.t('stationSearch_no_system_location'));
            }
        } catch (err) {
            setError(I18n.t('stationSearch_error').replace('%s', err instanceof Error ? err.message : String(err)));
        }
    }, [oContext, handleMapCenterChange]);

    /** Mittelpunkt für die Karte aus den Eingabefeldern; `null`, solange nichts Gültiges drinsteht. */
    const mapCenter = ((): { latitude: number; longitude: number } | null => {
        const lat = Number(latitude.trim().replace(',', '.'));
        const lon = Number(longitude.trim().replace(',', '.'));
        if (!latitude.trim() || !longitude.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) {
            return null;
        }
        return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 ? { latitude: lat, longitude: lon } : null;
    })();

    /** Umkreis in Metern für den Kreis in der Karte; unsinnige Eingaben fallen auf den Standard zurück. */
    const radiusMeters = ((): number => {
        const value = Number(radius.trim().replace(',', '.'));
        return Number.isFinite(value) && value > 0 ? value : Number(DEFAULT_RADIUS);
    })();

    const handleSearchChange = useCallback(
        (event: React.ChangeEvent<HTMLInputElement>): void => {
            const query = event.target.value;
            setSearchQuery(query);

            if (searchTimeoutRef.current) {
                clearTimeout(searchTimeoutRef.current);
            }

            if (query.length >= 2) {
                searchTimeoutRef.current = setTimeout(() => {
                    void searchStations(query);
                }, 500);
            } else {
                setStations([]);
                setSelectedStation(null);
            }
        },
        [searchStations],
    );

    /** Moduswechsel setzt die Treffer zurück – sonst stünden Ergebnisse des anderen Suchwegs da. */
    const handleModeChange = useCallback((_event: React.SyntheticEvent, value: SearchMode): void => {
        setMode(value);
        setStations([]);
        setSelectedStation(null);
        setError(null);
        setSearched(false);
    }, []);

    const handleClose = useCallback((): void => {
        onClose?.();
    }, [onClose]);

    const handleConfirm = useCallback((): void => {
        if (selectedStation) {
            onStationSelected?.(selectedStation.id, selectedStation.name, selectedStation.products);
            handleClose();
        }
    }, [selectedStation, onStationSelected, handleClose]);

    return (
        <>
            <DialogTitle>{I18n.t('stationSearch_title')}</DialogTitle>
            <DialogContent>
                <Tabs
                    value={mode}
                    onChange={handleModeChange}
                    sx={{ borderBottom: 1, borderColor: 'divider' }}
                >
                    <Tab
                        value="name"
                        label={I18n.t('stationSearch_mode_name')}
                    />
                    <Tab
                        value="nearby"
                        label={I18n.t('stationSearch_mode_nearby')}
                    />
                </Tabs>

                {mode === 'name' ? (
                    <TextField
                        autoFocus
                        fullWidth
                        label={I18n.t('stationSearch_input_label')}
                        value={searchQuery}
                        onChange={handleSearchChange}
                        placeholder={I18n.t('stationSearch_input_placeholder')}
                        sx={{ mt: 2, mb: 2 }}
                    />
                ) : (
                    <Box sx={{ mt: 2, mb: 2 }}>
                        {/* Die Karte ist der Standardweg: hineinklicken setzt den Mittelpunkt und
                            sucht. Die Zahlenfelder darunter bleiben für den Fall, dass jemand
                            Koordinaten aus einer anderen Quelle einsetzen will. */}
                        <NearbyMap
                            center={mapCenter}
                            radius={radiusMeters}
                            results={stations}
                            onCenterChange={handleMapCenterChange}
                        />
                        <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ display: 'block', mt: 0.5, mb: 1 }}
                        >
                            {I18n.t('stationSearch_map_hint')}
                        </Typography>
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                            <TextField
                                size="small"
                                label={I18n.t('stationSearch_radius')}
                                value={radius}
                                onChange={event => setRadius(event.target.value)}
                                sx={{ flex: '0 1 110px' }}
                            />
                            <TextField
                                size="small"
                                label={I18n.t('stationSearch_latitude')}
                                value={latitude}
                                onChange={event => setLatitude(event.target.value)}
                                sx={{ flex: '1 1 110px' }}
                            />
                            <TextField
                                size="small"
                                label={I18n.t('stationSearch_longitude')}
                                value={longitude}
                                onChange={event => setLongitude(event.target.value)}
                                sx={{ flex: '1 1 110px' }}
                            />
                            <Tooltip title={I18n.t('stationSearch_system_location_hint')}>
                                <span>
                                    <Button
                                        onClick={() => void applySystemLocation()}
                                        startIcon={<MyLocationIcon />}
                                        size="small"
                                        disabled={!alive}
                                    >
                                        {I18n.t('stationSearch_use_system_location')}
                                    </Button>
                                </span>
                            </Tooltip>
                            <Button
                                onClick={() => void searchNearby()}
                                variant="contained"
                                startIcon={<SearchIcon />}
                                size="small"
                                disabled={loading || !alive}
                            >
                                {I18n.t('stationSearch_search')}
                            </Button>
                            {!alive && (
                                <Typography
                                    variant="caption"
                                    color="text.secondary"
                                >
                                    {I18n.t('stationSearch_not_alive')}
                                </Typography>
                            )}
                        </Box>
                    </Box>
                )}

                {loading && (
                    <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
                        <CircularProgress />
                    </Box>
                )}

                {error && (
                    <Typography
                        color="error"
                        sx={{ p: 2, textAlign: 'center' }}
                    >
                        {error}
                    </Typography>
                )}

                {!loading && !error && stations.length > 0 && (
                    <List sx={{ maxHeight: 400, overflow: 'auto' }}>
                        {stations.map(station => (
                            <ListItem
                                key={station.id}
                                disablePadding
                            >
                                <ListItemButton
                                    selected={selectedStation?.id === station.id}
                                    onClick={() => setSelectedStation(station)}
                                >
                                    <ListItemText
                                        primary={
                                            formatDistance(station.distance)
                                                ? `${station.name} · ${formatDistance(station.distance)}`
                                                : station.name
                                        }
                                        secondary={
                                            <Box sx={{ mt: 0.5 }}>
                                                <Typography
                                                    variant="caption"
                                                    sx={{ display: 'block', mb: 0.5 }}
                                                >
                                                    {station.type
                                                        ? `${station.type}${station.location ? ` (${station.location.latitude?.toFixed(4)}, ${station.location.longitude?.toFixed(4)})` : ''}`
                                                        : station.id}
                                                </Typography>
                                                {station.products && (
                                                    <Box sx={{ display: 'flex', flexWrap: 'wrap' }}>
                                                        {getProductIcons(station.products)}
                                                    </Box>
                                                )}
                                            </Box>
                                        }
                                    />
                                </ListItemButton>
                            </ListItem>
                        ))}
                    </List>
                )}

                {!loading && !error && stations.length === 0 && mode === 'name' && searchQuery.length >= 2 && (
                    <Typography
                        color="text.secondary"
                        sx={{ p: 2, textAlign: 'center' }}
                    >
                        {I18n.t('stationSearch_no_results')}
                    </Typography>
                )}

                {mode === 'name' && searchQuery.length < 2 && (
                    <Typography
                        color="text.secondary"
                        sx={{ p: 2, textAlign: 'center' }}
                    >
                        {I18n.t('stationSearch_min_chars')}
                    </Typography>
                )}

                {mode === 'nearby' && !loading && !error && stations.length === 0 && (
                    <Typography
                        color="text.secondary"
                        sx={{ p: 2, textAlign: 'center' }}
                    >
                        {searched ? I18n.t('stationSearch_no_results') : I18n.t('stationSearch_nearby_hint')}
                    </Typography>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={handleClose}>{I18n.t('stationSearch_cancel')}</Button>
                <Button
                    onClick={handleConfirm}
                    variant="contained"
                    disabled={!selectedStation}
                >
                    {I18n.t('stationSearch_confirm')}
                </Button>
            </DialogActions>
        </>
    );
};

export default StationSearch;
