import { I18n } from '@iobroker/gui-components';
import { Box, Divider, FormControlLabel, FormHelperText, Paper, Switch, TextField, Typography } from '@mui/material';
import React from 'react';
import ProductSelector from './ProductSelector';
import RemoveDataPointsDialog, { type OptionalBranch } from './RemoveDataPointsDialog';
import { defaultProducts, type Products } from './Products';

interface Station {
    id: string;
    name: string;
    customName?: string;
    enabled?: boolean;
    numDepartures?: number;
    offsetTime?: number;
    duration?: number;
    products?: Products;
    availableProducts?: Partial<Products>; // Produkte die von HAFAS für diese Station zurückgegeben wurden
    nativeProducts?: Partial<Products>; // Von HAFAS gemeldete Produkte der Station (unveränderlich)
    client_profile?: string;
    nspanel?: boolean;
    createDetailDatapoints?: boolean;
    removeDetailDatapoints?: boolean;
    removeNspanelDatapoints?: boolean;
}

interface StationConfigProps {
    station: Station | null;
    onUpdate?: (stationId: string, updates: Partial<Station>) => void;
    alive: boolean;
}

const StationConfig: React.FC<StationConfigProps> = ({ station, onUpdate, alive }) => {
    const [pendingBranch, setPendingBranch] = React.useState<OptionalBranch | null>(null);

    const handleCustomNameChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
        if (station && onUpdate) {
            onUpdate(station.id, { customName: event.target.value });
        }
    };

    const handleEnabledChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
        if (station && onUpdate) {
            onUpdate(station.id, { enabled: event.target.checked });
        }
    };

    // Einschalten geht ohne Rückfrage. Ausschalten fragt, ob die angelegten Datenpunkte entfernt
    // werden dürfen: Der Adapter räumt beim nächsten Start nur auf, wozu der Nutzer hier Ja sagt.
    const handleNsPanelChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
        if (!station || !onUpdate) {
            return;
        }
        if (event.target.checked) {
            onUpdate(station.id, { nspanel: true });
            return;
        }
        setPendingBranch('nspanel');
    };

    const handleCreateDetailDatapointsChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
        if (!station || !onUpdate) {
            return;
        }
        if (event.target.checked) {
            onUpdate(station.id, { createDetailDatapoints: true });
            return;
        }
        setPendingBranch('detail');
    };

    const handleRemoveDecision = (remove: boolean): void => {
        if (station && onUpdate && pendingBranch) {
            onUpdate(
                station.id,
                pendingBranch === 'detail'
                    ? { createDetailDatapoints: false, removeDetailDatapoints: remove }
                    : { nspanel: false, removeNspanelDatapoints: remove },
            );
        }
        setPendingBranch(null);
    };

    const handlenumDeparturesChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
        if (station && onUpdate) {
            const value = parseInt(event.target.value, 10);
            if (!isNaN(value) && value > 0) {
                onUpdate(station.id, { numDepartures: value });
            }
        }
    };

    const handleOffsetTimeChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
        if (station && onUpdate) {
            const value = parseInt(event.target.value, 10);
            if (!isNaN(value) && value >= 0) {
                onUpdate(station.id, { offsetTime: value });
            }
        }
    };

    const handleDurationChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
        if (station && onUpdate) {
            const value = parseInt(event.target.value, 10);
            if (!isNaN(value) && value > 0) {
                onUpdate(station.id, { duration: value });
            }
        }
    };

    const handleProductsChange = (products: Products): void => {
        if (station && onUpdate) {
            onUpdate(station.id, { products });
        }
    };

    return (
        <Paper sx={{ p: 2, height: '100%' }}>
            <Typography
                variant="h6"
                sx={{ mb: 2 }}
            >
                {I18n.t('station_configuration')}
            </Typography>

            {station ? (
                <Box>
                    <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 3 }}
                    >
                        {I18n.t('configuration_for_station')}: {station.name}
                    </Typography>

                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        {/* Station ID (read-only) */}
                        <TextField
                            label={I18n.t('station_id')}
                            value={station.id}
                            disabled
                            fullWidth
                            size="small"
                        />

                        {/* Original Name (read-only) */}
                        <TextField
                            label={I18n.t('station_name')}
                            value={station.name}
                            disabled
                            fullWidth
                            size="small"
                        />

                        {/* Custom Name */}
                        <TextField
                            label={I18n.t('custom_name')}
                            value={station.customName || station.name}
                            onChange={handleCustomNameChange}
                            fullWidth
                            size="small"
                            helperText={I18n.t('custom_name_hint')}
                            disabled={!alive}
                        />

                        {/* Enabled Switch */}
                        <FormControlLabel
                            control={
                                <Switch
                                    checked={station.enabled !== false}
                                    onChange={handleEnabledChange}
                                    disabled={!alive}
                                />
                            }
                            label={I18n.t('enabled')}
                        />

                        {/* Set Datapoints Switch */}
                        <Box>
                            <FormControlLabel
                                control={
                                    <Switch
                                        checked={station.createDetailDatapoints === true}
                                        onChange={handleCreateDetailDatapointsChange}
                                        disabled={!alive}
                                    />
                                }
                                label={I18n.t('set_datapoints')}
                            />
                            <FormHelperText>{I18n.t('set_datapoints_hint')}</FormHelperText>
                        </Box>

                        {/* NSPanel Channel Switch */}
                        <Box>
                            <FormControlLabel
                                control={
                                    <Switch
                                        checked={station.nspanel === true}
                                        onChange={handleNsPanelChange}
                                        disabled={!alive}
                                    />
                                }
                                label={I18n.t('nspanel_channel')}
                            />
                            <FormHelperText>{I18n.t('nspanel_channel_hint')}</FormHelperText>
                        </Box>

                        {/* Count Departures */}
                        <TextField
                            label={I18n.t('departure_count')}
                            type="number"
                            value={station.numDepartures || 3}
                            onChange={handlenumDeparturesChange}
                            fullWidth
                            size="small"
                            slotProps={{ htmlInput: { min: 1, max: 50 } }}
                            helperText={I18n.t('departure_count_hint')}
                            disabled={!alive}
                        />

                        {/* Offset Time */}
                        <TextField
                            label={I18n.t('offset_time')}
                            type="number"
                            value={station.offsetTime || 0}
                            onChange={handleOffsetTimeChange}
                            fullWidth
                            size="small"
                            slotProps={{ htmlInput: { min: 0 } }}
                            helperText={I18n.t('offset_time_hint')}
                            disabled={!alive}
                        />

                        {/* Duration / Zeitfenster in Minuten */}
                        <TextField
                            label={I18n.t('departure_duration')}
                            type="number"
                            value={station.duration || 60}
                            onChange={handleDurationChange}
                            fullWidth
                            size="small"
                            slotProps={{ htmlInput: { min: 1, max: 720 } }}
                            helperText={I18n.t('departure_duration_hint')}
                            disabled={!alive}
                        />

                        <Divider sx={{ my: 1 }} />

                        {/* Product Selector */}
                        <ProductSelector
                            products={station.products || defaultProducts}
                            onChange={handleProductsChange}
                            disabled={station.enabled === false || !alive}
                            availableProducts={station.availableProducts}
                            nativeProducts={station.nativeProducts}
                        />
                    </Box>
                </Box>
            ) : (
                <Box
                    sx={{
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'center',
                        height: '80%',
                        color: 'text.secondary',
                    }}
                >
                    <Typography variant="body2">{I18n.t('select_station_to_configure')}</Typography>
                </Box>
            )}

            <RemoveDataPointsDialog
                branch={pendingBranch}
                onClose={handleRemoveDecision}
            />
        </Paper>
    );
};

export default StationConfig;
