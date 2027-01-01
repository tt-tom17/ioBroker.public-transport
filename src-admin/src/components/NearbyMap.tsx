import { I18n } from '@iobroker/gui-components';
import SearchIcon from '@mui/icons-material/Search';
import {
    Box,
    CircularProgress,
    IconButton,
    List,
    ListItemButton,
    ListItemText,
    Paper,
    TextField,
    Typography,
} from '@mui/material';
import * as LeafletNamespace from 'leaflet';
import 'leaflet/dist/leaflet.css';
import React, { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Karte zur Wahl des Suchmittelpunkts der Umkreissuche (OpenStreetMap über Leaflet) mit
 * Ortssuche darüber.
 *
 * **Warum Leaflet direkt und nicht `react-leaflet`?** `leaflet` steht in der Shared-Liste des
 * Admin (`@iobroker/gui-components/modulefederation.admin.config.js`) und wird deshalb zur
 * Laufzeit von ihm bereitgestellt (1.9.4, `singleton: true`) – es landet also nicht im Bundle
 * dieses Adapters. `react-leaflet` steht dort nicht und würde wirklich mitgebündelt.
 *
 * **Das Leaflet-CSS wird hier selbst importiert.** Der Admin lädt zwar `css/leaflet.css`
 * global (in 8.3.25 geprüft), aber darauf sollte sich ein Adapter nicht verlassen; doppelte,
 * identische CSS-Regeln sind harmlos. Vite bettet die vom CSS referenzierten Bilder als
 * Data-URLs ein, es kann also keine Marker-Grafik fehlen.
 *
 * **Bewusst keine `L.marker`:** Leaflets Standard-Marker lädt Bilddateien über einen Pfad
 * relativ zum CSS. `circleMarker` ist reines SVG und überall gleich sichtbar.
 */

/**
 * ⚠️ Leaflet 1.9.4 ist ein UMD-Modul. In diesem Build kommt es **ausschließlich als
 * Default-Export** an – im Browser gemessen: `Object.keys(modul)` ist `['default']`,
 * `modul.map` ist `undefined`, `modul.default.map` ist die Funktion. Ein
 * `import * as L from 'leaflet'` ergibt deshalb ein `L` ohne jede Leaflet-Funktion und
 * scheitert erst zur Laufzeit mit „L.map is not a function" – der Build bleibt grün.
 *
 * Weil die Bibliothek zur Laufzeit vom Admin als Shared Module kommt und dessen Bundler die
 * Interop anders auflösen darf, werden hier beide Formen akzeptiert.
 *
 * Genau diese fehlenden Named Exports waren auch der Grund, `leaflet-geosearch` NICHT zu
 * verwenden: Das Paket macht `import { Control, DomEvent, FeatureGroup, Marker } from 'leaflet'`
 * und wirft deshalb „Leaflet must be loaded before instantiating the GeoSearch control".
 * Die Ortssuche unten ist die Eigenbau-Entsprechung – sie fragt Nominatim erst auf Enter bzw.
 * Knopfdruck, was der Nutzungsrichtlinie entspricht (der öffentliche Nominatim-Server erlaubt
 * ausdrücklich kein „search as you type"; leaflet-geosearch warnt davor sogar selbst).
 */
const L = (LeafletNamespace as unknown as { default?: typeof LeafletNamespace }).default ?? LeafletNamespace;

/** Kachel-URL und Attribution. Attribution ist bei OSM Pflicht, nicht Dekoration. */
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** Zoomstufe beim Setzen eines Mittelpunkts – ~1 km Bildbreite, passend zum Standard-Umkreis. */
const INITIAL_ZOOM = 15;

/** Endpunkt der Ortssuche. */
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

export interface NearbyMapResult {
    id: string;
    name: string;
    location?: { latitude?: number; longitude?: number };
}

/** Ein Treffer der Ortssuche. */
interface PlaceHit {
    label: string;
    latitude: number;
    longitude: number;
}

interface NearbyMapProps {
    /** Aktueller Suchmittelpunkt; `null` = noch keiner gewählt. */
    center: { latitude: number; longitude: number } | null;
    /** Umkreis in Metern – wird als Kreis gezeichnet. */
    radius: number;
    /** Treffer der letzten Stationssuche, werden als Punkte eingezeichnet. */
    results: NearbyMapResult[];
    /** Klick in die Karte oder gewählter Treffer der Ortssuche. */
    onCenterChange: (latitude: number, longitude: number) => void;
    /** Höhe der Karte in Pixeln. */
    height?: number;
}

const NearbyMap: React.FC<NearbyMapProps> = ({ center, radius, results, onCenterChange, height = 260 }) => {
    const boxRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<LeafletNamespace.Map | null>(null);
    const centerLayerRef = useRef<LeafletNamespace.LayerGroup | null>(null);
    const resultLayerRef = useRef<LeafletNamespace.LayerGroup | null>(null);
    // Der Klick-Handler hängt an einem Ref, damit die Karte nur EINMAL erzeugt wird und der
    // Handler trotzdem immer die aktuelle Fassung aufruft.
    const onCenterChangeRef = useRef(onCenterChange);
    // Nicht während des Renderns zuweisen (react/refs): Ein Ref ist kein Render-Wert, React darf
    // den Durchlauf abbrechen oder wiederholen. Der Effekt läuft nach jedem Render und hält die
    // Referenz damit genauso aktuell.
    useEffect(() => {
        onCenterChangeRef.current = onCenterChange;
    });

    const [placeQuery, setPlaceQuery] = useState('');
    const [placeHits, setPlaceHits] = useState<PlaceHit[] | null>(null);
    const [placeLoading, setPlaceLoading] = useState(false);
    const [placeError, setPlaceError] = useState<string | null>(null);

    // Karte einmalig aufbauen und beim Entladen wieder abräumen.
    useEffect(() => {
        if (!boxRef.current || mapRef.current) {
            return;
        }
        const map = L.map(boxRef.current, { center: [51.1657, 10.4515], zoom: 5 });
        // SOFORT merken: Wirft eine der folgenden Zeilen, bliebe der Ref sonst leer, während der
        // Container schon initialisiert ist – der nächste Lauf (React StrictMode montiert
        // zweimal) scheitert dann mit „Map container is already initialized".
        mapRef.current = map;

        L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 19 }).addTo(map);
        centerLayerRef.current = L.layerGroup().addTo(map);
        resultLayerRef.current = L.layerGroup().addTo(map);

        map.on('click', (event: LeafletNamespace.LeafletMouseEvent) => {
            onCenterChangeRef.current(event.latlng.lat, event.latlng.lng);
        });

        // Die Karte wird in einem Dialog geöffnet, der beim ersten Render noch animiert. Ohne
        // dieses nachgezogene invalidateSize bleibt sie teilweise grau, weil Leaflet die
        // Containergröße zu früh gemessen hat.
        const timer = setTimeout(() => map.invalidateSize(), 250);

        return () => {
            clearTimeout(timer);
            map.remove();
            mapRef.current = null;
        };
    }, []);

    // Mittelpunkt + Umkreis zeichnen und die Karte dorthin schwenken.
    useEffect(() => {
        const map = mapRef.current;
        const layer = centerLayerRef.current;
        if (!map || !layer) {
            return;
        }
        layer.clearLayers();
        if (!center) {
            return;
        }
        const point: LeafletNamespace.LatLngExpression = [center.latitude, center.longitude];
        L.circle(point, { radius, color: '#1976d2', weight: 1, fillOpacity: 0.08 }).addTo(layer);
        L.circleMarker(point, { radius: 6, color: '#1976d2', fillColor: '#1976d2', fillOpacity: 1 }).addTo(layer);
        if (map.getZoom() < 10) {
            map.setView(point, INITIAL_ZOOM);
        } else {
            map.panTo(point);
        }
    }, [center, radius]);

    // Gefundene Haltestellen einzeichnen – mit Namen als Tooltip.
    useEffect(() => {
        const layer = resultLayerRef.current;
        if (!layer) {
            return;
        }
        layer.clearLayers();
        for (const result of results) {
            const lat = result.location?.latitude;
            const lon = result.location?.longitude;
            if (typeof lat !== 'number' || typeof lon !== 'number') {
                continue;
            }
            L.circleMarker([lat, lon], { radius: 5, color: '#d32f2f', fillColor: '#d32f2f', fillOpacity: 0.9 })
                .bindTooltip(result.name)
                .addTo(layer);
        }
    }, [results]);

    /**
     * Ortssuche über Nominatim. Läuft bewusst nur auf Enter bzw. Knopfdruck – der öffentliche
     * Server untersagt „search as you type".
     */
    const searchPlace = useCallback(async (): Promise<void> => {
        const query = placeQuery.trim();
        if (query.length < 2) {
            return;
        }
        setPlaceLoading(true);
        setPlaceError(null);
        setPlaceHits(null);
        try {
            const url = `${NOMINATIM_URL}?format=jsonv2&limit=5&q=${encodeURIComponent(query)}`;
            const response = await fetch(url, { headers: { Accept: 'application/json' } });
            if (!response.ok) {
                throw new Error(`${response.status} ${response.statusText}`);
            }
            const data = (await response.json()) as { display_name?: string; lat?: string; lon?: string }[];
            const hits: PlaceHit[] = (Array.isArray(data) ? data : [])
                .map(entry => ({
                    label: entry.display_name ?? '?',
                    latitude: Number(entry.lat),
                    longitude: Number(entry.lon),
                }))
                .filter(hit => Number.isFinite(hit.latitude) && Number.isFinite(hit.longitude));
            setPlaceHits(hits);
        } catch (error) {
            setPlaceError(
                I18n.t('stationSearch_error').replace('%s', error instanceof Error ? error.message : String(error)),
            );
        } finally {
            setPlaceLoading(false);
        }
    }, [placeQuery]);

    /**
     * Einen Treffer der Ortssuche als Mittelpunkt übernehmen.
     *
     * Die Trefferliste wird bewusst angezeigt, statt den besten Treffer automatisch zu nehmen:
     * Ortsnamen sind mehrdeutig, und ein still danebenliegender Mittelpunkt liefert eine
     * Haltestellenliste, die plausibel aussieht und trotzdem aus der falschen Stadt stammt.
     *
     * @param hit Der gewählte Treffer
     */
    const applyPlace = useCallback((hit: PlaceHit): void => {
        setPlaceHits(null);
        setPlaceQuery(hit.label.split(',')[0]);
        onCenterChangeRef.current(hit.latitude, hit.longitude);
    }, []);

    return (
        <Box>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 1 }}>
                <TextField
                    size="small"
                    fullWidth
                    label={I18n.t('stationSearch_map_search')}
                    value={placeQuery}
                    onChange={event => setPlaceQuery(event.target.value)}
                    onKeyDown={event => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            void searchPlace();
                        }
                    }}
                />
                <IconButton
                    onClick={() => void searchPlace()}
                    disabled={placeLoading || placeQuery.trim().length < 2}
                    title={I18n.t('stationSearch_map_search')}
                >
                    {placeLoading ? <CircularProgress size={20} /> : <SearchIcon />}
                </IconButton>
            </Box>

            {placeError && (
                <Typography
                    variant="caption"
                    color="error"
                    sx={{ display: 'block', mb: 1 }}
                >
                    {placeError}
                </Typography>
            )}

            {placeHits !== null && (
                <Paper
                    variant="outlined"
                    sx={{ mb: 1, maxHeight: 140, overflow: 'auto' }}
                >
                    {placeHits.length === 0 ? (
                        <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ display: 'block', p: 1 }}
                        >
                            {I18n.t('stationSearch_no_results')}
                        </Typography>
                    ) : (
                        <List dense>
                            {placeHits.map(hit => (
                                <ListItemButton
                                    key={`${hit.latitude},${hit.longitude}`}
                                    onClick={() => applyPlace(hit)}
                                >
                                    <ListItemText
                                        primary={hit.label}
                                        slotProps={{ primary: { variant: 'body2' } }}
                                    />
                                </ListItemButton>
                            ))}
                        </List>
                    )}
                </Paper>
            )}

            <Box
                ref={boxRef}
                sx={{ height, width: '100%', borderRadius: 1, overflow: 'hidden', cursor: 'crosshair' }}
            />
        </Box>
    );
};

export default NearbyMap;
