import { I18n } from '@iobroker/gui-components';
import { ConfigGeneric } from '@iobroker/json-config';
import type { SelectChangeEvent } from '@mui/material';
import {
    Alert,
    Box,
    Checkbox,
    FormControl,
    FormControlLabel,
    FormHelperText,
    InputLabel,
    Link,
    MenuItem,
    Select,
    TextField,
    Typography,
} from '@mui/material';
import React from 'react';
import { withConfigGeneric, type ConfigComponentProps } from './ConfigGenericWrapper';
import { VrrLogo } from './VrrLogo';

interface ServiceOption {
    value: string;
    label: string;
    serviceType: 'hafas' | 'motis' | 'efa' | 'trias' | 'openboards';
    profile: string;
    disabled?: boolean;
}

/** Mindestwert für die Objektanzahl-Warnschwelle */
const OBJECTS_WARN_LIMIT_MIN = 5000;

const SERVICE_OPTIONS: ServiceOption[] = [
    { value: 'hafas:vbb', label: 'HAFAS - VBB (Berlin/Brandenburg)', serviceType: 'hafas', profile: 'vbb' },
    { value: 'hafas:oebb', label: 'HAFAS - ÖBB (Österreich)', serviceType: 'hafas', profile: 'oebb' },
    { value: 'hafas:vbn', label: 'HAFAS - VBN (Bremen/Niedersachsen)', serviceType: 'hafas', profile: 'vbn' },
    { value: 'hafas:rmv', label: 'HAFAS - RMV (Rhein-Main/Mainz)', serviceType: 'hafas', profile: 'rmv' },
    { value: 'hafas:vmt', label: 'HAFAS - VMT (Thüringen)', serviceType: 'hafas', profile: 'vmt' },
    { value: 'motis:compat', label: 'MOTIS - Transitous (DE & Europa)', serviceType: 'motis', profile: 'compat' },
    { value: 'efa:vrr', label: 'EFA - VRR (Rhein-Ruhr)', serviceType: 'efa', profile: 'vrr' },
    { value: 'trias:bw', label: 'TRIAS - MobiData BW (Baden-Württemberg)', serviceType: 'trias', profile: 'bw' },
    {
        value: 'openboards:db',
        label: 'DB OpenBoards - Deutsche Bahn (Bahnhöfe, nur Abfahrten)',
        serviceType: 'openboards',
        profile: 'db',
    },
];

const ClientConfigContent: React.FC<ConfigComponentProps> = ({ oContext, data, onChange, alive, disabled }) => {
    const serviceType = ConfigGeneric.getValue(data, 'serviceType') as string;
    const profile = ConfigGeneric.getValue(data, 'profile') as string;
    const combinedValue = `${serviceType || 'hafas'}:${profile || 'vbb'}`;

    // Eine gespeicherte Instanz kann einen Dienst nennen, den es nicht mehr gibt - etwa das mit
    // 1.4.0 entfernte 'vendo:db'. Ohne Sonderbehandlung zeigt MUI dafür ein leeres Auswahlfeld
    // und warnt nur auf der Konsole ("out-of-range value"); am Bildschirm wäre nicht zu erkennen,
    // warum nichts ausgewählt ist. Deshalb wird der unbekannte Wert als deaktivierter Eintrag
    // sichtbar gemacht und der Hilfetext sagt, was zu tun ist.
    const isKnownService = SERVICE_OPTIONS.some(opt => opt.value === combinedValue);

    const clientName = ConfigGeneric.getValue(data, 'clientName') as string;
    const triasRequestorRef = ConfigGeneric.getValue(data, 'triasRequestorRef') as string;
    const dbClientId = ConfigGeneric.getValue(data, 'dbClientId') as string;
    const dbApiKey = ConfigGeneric.getValue(data, 'dbApiKey') as string;
    const pollInterval = ConfigGeneric.getValue(data, 'pollInterval') as number;
    const suppressInfoLogs = ConfigGeneric.getValue(data, 'suppressInfoLogs') as boolean;
    const delayOffset = ConfigGeneric.getValue(data, 'delayOffset') as number;
    const objectsWarnLimit = ConfigGeneric.getValue(data, 'objectsWarnLimit') as number | undefined;

    const isDisabled = disabled || !alive;

    // Aktuelle Warnschwelle beim Öffnen der UI über onMessage vom laufenden Adapter laden.
    // Dient als Anzeige-Vorgabe, solange in der Config (native) noch kein Wert gespeichert ist.
    const [loadedWarnLimit, setLoadedWarnLimit] = React.useState<number | null>(null);

    React.useEffect(() => {
        if (!alive) {
            setLoadedWarnLimit(null);
            return;
        }
        let cancelled = false;
        void (async (): Promise<void> => {
            try {
                const result = await oContext.socket.sendTo(
                    `${oContext.adapterName}.${oContext.instance}`,
                    'getObjectsWarnLimit',
                    {},
                );
                if (!cancelled) {
                    setLoadedWarnLimit(
                        result && typeof result.objectsWarnLimit === 'number' ? result.objectsWarnLimit : null,
                    );
                }
            } catch (err) {
                console.error('Failed to load objectsWarnLimit', err);
                if (!cancelled) {
                    setLoadedWarnLimit(null);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [alive, oContext]);

    // Im Feld angezeigter Wert: gespeicherte Config bevorzugen, sonst der via onMessage geladene Wert
    const warnLimitValue = objectsWarnLimit ?? loadedWarnLimit ?? '';
    const warnLimitInvalid = objectsWarnLimit !== undefined && objectsWarnLimit < OBJECTS_WARN_LIMIT_MIN;

    const handleObjectsWarnLimitChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
        const newValue = parseInt(event.target.value, 10);
        await onChange('objectsWarnLimit', isNaN(newValue) ? null : newValue);
    };

    const handlePollIntervalChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
        const newValue = parseInt(event.target.value, 10);
        await onChange('pollInterval', isNaN(newValue) ? 5 : newValue);
    };

    const handleProfileChange = async (event: SelectChangeEvent<string>): Promise<void> => {
        const selected = SERVICE_OPTIONS.find(opt => opt.value === event.target.value);
        if (selected) {
            await onChange('serviceType', selected.serviceType);
            await onChange('profile', selected.profile);
        }
    };

    const handleClientNameChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
        await onChange('clientName', event.target.value);
    };

    const handleTriasRequestorRefChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
        await onChange('triasRequestorRef', event.target.value.trim());
    };

    const handleDbClientIdChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
        await onChange('dbClientId', event.target.value.trim());
    };

    const handleDbApiKeyChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
        await onChange('dbApiKey', event.target.value.trim());
    };

    const handleSuppressInfoLogsChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
        await onChange('suppressInfoLogs', event.target.checked);
    };

    const handleDelayOffsetChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
        const newValue = parseInt(event.target.value, 10);
        await onChange('delayOffset', isNaN(newValue) ? 0 : newValue);
    };

    return (
        <Box sx={{ p: { xs: 1, sm: 2 }, maxWidth: 1200, mx: 'auto' }}>
            <Typography
                variant="h5"
                sx={{ mb: { xs: 2, sm: 3 }, fontSize: { xs: '1.25rem', sm: '1.5rem' } }}
            >
                {I18n.t('clientConfig_title')}
            </Typography>

            <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2, mb: 3 }}>
                {/* Auswahl des Fahrplan-Services und Profils */}
                <FormControl
                    sx={{ flex: { sm: '1 1 0' }, minWidth: { xs: '100%', sm: 200 } }}
                    disabled={isDisabled}
                    error={!isKnownService}
                    fullWidth
                >
                    <InputLabel id="client-profile-label">{I18n.t('clientConfig_profile_label')}</InputLabel>
                    <Select
                        labelId="client-profile-label"
                        id="client-profile-select"
                        value={combinedValue}
                        label={I18n.t('clientConfig_profile_label')}
                        onChange={handleProfileChange}
                        disabled={isDisabled}
                    >
                        {SERVICE_OPTIONS.map(option => (
                            <MenuItem
                                key={option.value}
                                value={option.value}
                                disabled={option.disabled}
                            >
                                {option.disabled ? `${option.label} (${I18n.t('client_unavailable')})` : option.label}
                            </MenuItem>
                        ))}
                        {!isKnownService && (
                            <MenuItem
                                key={combinedValue}
                                value={combinedValue}
                                disabled
                            >
                                {`${combinedValue} (${I18n.t('client_removed')})`}
                            </MenuItem>
                        )}
                    </Select>
                    <FormHelperText>
                        {isKnownService
                            ? I18n.t('clientConfig_profile_helper')
                            : I18n.t('clientConfig_profile_removed_helper')}
                    </FormHelperText>
                </FormControl>

                {/* Optionaler Name für den Client */}
                <FormControl
                    sx={{ flex: { sm: '1 1 0' }, minWidth: { xs: '100%', sm: 200 } }}
                    disabled={isDisabled}
                    fullWidth
                >
                    <TextField
                        id="client-name-input"
                        label={I18n.t('clientConfig_clientName_label')}
                        value={clientName || ''}
                        onChange={handleClientNameChange}
                        helperText={I18n.t('clientConfig_clientName_helper')}
                        disabled={isDisabled}
                        fullWidth
                    />
                </FormControl>
            </Box>

            {/*
                Zugangsschlüssel für TRIAS. Er ist der einzige Konfigurationswert des Adapters, der
                ein personengebundenes Geheimnis ist: TRIAS-Anbieter vergeben je Anwender einen
                eigenen `RequestorRef`. Deshalb ein Passwortfeld — der Wert liegt verschlüsselt in
                der Instanz-Konfiguration (`encryptedNative`) und wird auch im Debug-Log maskiert.
                An den Service-Typ gebunden, nicht ans Profil: Jedes TRIAS-Netz braucht einen Key.
            */}
            {serviceType === 'trias' && (
                <FormControl
                    sx={{ mb: 3 }}
                    disabled={isDisabled}
                    fullWidth
                >
                    <TextField
                        id="trias-requestor-ref-input"
                        type="password"
                        autoComplete="off"
                        label={I18n.t('clientConfig_triasKey_label')}
                        value={triasRequestorRef || ''}
                        onChange={handleTriasRequestorRefChange}
                        error={!triasRequestorRef}
                        helperText={I18n.t('clientConfig_triasKey_helper')}
                        disabled={isDisabled}
                        fullWidth
                    />
                </FormControl>
            )}

            {/*
                Zugangsdaten für DB OpenBoards/OpenStation. Die DB vergibt je Anwender eigene
                Zugangsdaten (Client-Id + API-Key seiner Anwendung im DB API Marketplace); ein
                mitgelieferter Schlüssel ist nicht erlaubt. Der Key liegt verschlüsselt in der
                Instanz-Konfiguration (`encryptedNative`), die Client-Id nur geschützt. Davor der
                Hinweis, dass dieser Dienst keine Verbindungen kann — der Reiter „Verbindungen" ist
                für ihn in der jsonConfig ausgeblendet (`hidden`), hier steht, warum.
            */}
            {serviceType === 'openboards' && (
                <Box sx={{ mb: 3 }}>
                    <Alert
                        severity="info"
                        sx={{ mb: 2 }}
                    >
                        {I18n.t('clientConfig_openboards_hint')}
                    </Alert>
                    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2 }}>
                        <TextField
                            id="db-client-id-input"
                            autoComplete="off"
                            label={I18n.t('clientConfig_dbClientId_label')}
                            value={dbClientId || ''}
                            onChange={handleDbClientIdChange}
                            error={!dbClientId}
                            helperText={I18n.t('clientConfig_dbClientId_helper')}
                            disabled={isDisabled}
                            fullWidth
                        />
                        <TextField
                            id="db-api-key-input"
                            type="password"
                            autoComplete="off"
                            label={I18n.t('clientConfig_dbApiKey_label')}
                            value={dbApiKey || ''}
                            onChange={handleDbApiKeyChange}
                            error={!dbApiKey}
                            helperText={I18n.t('clientConfig_dbApiKey_helper')}
                            disabled={isDisabled}
                            fullWidth
                        />
                    </Box>
                </Box>
            )}

            {/*
                Datenquellen-Hinweis der DB. Die Daten stehen unter CC BY 4.0 — die Lizenz verlangt
                die Namensnennung der Deutschen Bahn AG; der Hinweis ist deshalb fester Bestandteil
                der Oberfläche. Ans Profil gebunden wie bei VRR und NVBW.
            */}
            {serviceType === 'openboards' && profile === 'db' && (
                <Box sx={{ mb: 3 }}>
                    <Typography
                        variant="body2"
                        color="text.secondary"
                    >
                        {I18n.t('clientConfig_dbAttribution_text')}{' '}
                        <Link
                            href="https://developers.deutschebahn.com/db-api-marketplace/apis/product/open-boards"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {I18n.t('clientConfig_dbMarketplace_link')}
                        </Link>
                    </Typography>
                </Box>
            )}

            {/*
                Datenquellen-Hinweis der NVBW. Die Nutzungsbedingungen von MobiData BW verlangen
                die Angabe „Daten der NVBW" mit Verlinkung auf die NVBW-Webseite (Auskunft NVBW
                vom 06.08.2026); ein Logo wird — anders als beim VRR — nicht gefordert. Wie dort
                ans Profil gebunden, damit ein künftiges zweites TRIAS-Netz nicht die Attribution
                der NVBW erbt.
            */}
            {serviceType === 'trias' && profile === 'bw' && (
                <Box sx={{ mb: 3 }}>
                    <Typography
                        variant="body2"
                        color="text.secondary"
                    >
                        {I18n.t('clientConfig_nvbwAttribution_text')}{' '}
                        <Link
                            href="https://www.nvbw.de"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            www.nvbw.de
                        </Link>
                    </Typography>
                </Box>
            )}

            {/*
                Datenquellen-Hinweis des VRR. Der Verbund gibt seine Open Service API unter der
                Bedingung frei, dass Anwendungen auf www.vrr.de verweisen und das Logo führen
                (Auskunft VRR vom 14.08.2026) – der Hinweis ist deshalb fester Bestandteil der
                Oberfläche und nicht abschaltbar. Bewusst an das Profil gebunden, nicht nur an
                den Service-Typ: Ein künftiger zweiter EFA-Verbund darf hier nicht mit dem
                VRR-Logo erscheinen.
            */}
            {serviceType === 'efa' && profile === 'vrr' && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
                    {/*
                        Helles Plättchen als Schutzraum: Das Signet ist dunkelgrün (#007e32) und
                        hätte auf dem dunklen Admin-Hintergrund kaum Kontrast. Am Logo selbst darf
                        dafür nichts verändert werden.
                    */}
                    <Box
                        sx={{
                            display: 'flex',
                            flexShrink: 0,
                            p: 0.75,
                            borderRadius: 1,
                            backgroundColor: '#ffffff',
                        }}
                    >
                        <VrrLogo height={36} />
                    </Box>
                    <Typography
                        variant="body2"
                        color="text.secondary"
                    >
                        {I18n.t('clientConfig_vrrAttribution_text')}{' '}
                        <Link
                            href="https://www.vrr.de"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            www.vrr.de
                        </Link>
                    </Typography>
                </Box>
            )}

            <Typography
                variant="h5"
                sx={{ mb: { xs: 2, sm: 3 }, fontSize: { xs: '1.25rem', sm: '1.5rem' } }}
            >
                {I18n.t('settings_title')}
            </Typography>
            <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2, mb: 3 }}>
                {/* Abruf Intervall in minuten */}
                <FormControl
                    sx={{ flex: { sm: '1 1 0' }, minWidth: { xs: '100%', sm: 200 } }}
                    disabled={isDisabled}
                    fullWidth
                >
                    <TextField
                        label={I18n.t('clientConfig_pollInterval_label')}
                        type="number"
                        value={pollInterval || 5}
                        onChange={handlePollIntervalChange}
                        fullWidth
                        size="small"
                        slotProps={{ htmlInput: { min: 5, step: 1, max: 60, disabled: isDisabled } }}
                        helperText={I18n.t('clientConfig_pollInterval_helper')}
                    />
                </FormControl>

                {/* Erweiterte Info-Logs unterdrücken */}
                <FormControl
                    sx={{ flex: { sm: '1 1 0' }, minWidth: { xs: '100%', sm: 200 } }}
                    disabled={isDisabled}
                >
                    <FormControlLabel
                        control={
                            <Checkbox
                                checked={suppressInfoLogs || false}
                                onChange={handleSuppressInfoLogsChange}
                                disabled={isDisabled}
                            />
                        }
                        label={I18n.t('clientConfig_suppressInfoLogs_label')}
                    />
                    <FormHelperText>{I18n.t('clientConfig_suppressInfoLogs_helper')}</FormHelperText>
                </FormControl>

                {/* Offset in Minuten, damit die Verspätung noch als Pünktlich gilt */}
                <FormControl
                    sx={{ flex: { sm: '1 1 0' }, minWidth: { xs: '100%', sm: 200 } }}
                    disabled={isDisabled}
                    fullWidth
                >
                    <TextField
                        label={I18n.t('clientConfig_delayOffset_label')}
                        type="number"
                        value={delayOffset || 2}
                        onChange={handleDelayOffsetChange}
                        fullWidth
                        size="small"
                        slotProps={{ htmlInput: { min: 2, step: 1, max: 60, disabled: isDisabled } }}
                        helperText={I18n.t('clientConfig_delayOffset_helper')}
                    />
                </FormControl>

                {/* Objektanzahl-Warnschwelle (js-controller): beim Öffnen via onMessage geladen, über Save gespeichert */}
                <FormControl
                    sx={{ flex: { sm: '1 1 0' }, minWidth: { xs: '100%', sm: 200 } }}
                    disabled={isDisabled}
                    fullWidth
                >
                    <TextField
                        label={I18n.t('clientConfig_objectsWarnLimit_label')}
                        type="number"
                        value={warnLimitValue}
                        onChange={handleObjectsWarnLimitChange}
                        fullWidth
                        size="small"
                        error={warnLimitInvalid}
                        slotProps={{ htmlInput: { min: OBJECTS_WARN_LIMIT_MIN, step: 100, disabled: isDisabled } }}
                        helperText={
                            warnLimitInvalid
                                ? I18n.t('clientConfig_objectsWarnLimit_min_error').replace(
                                      '%s',
                                      String(OBJECTS_WARN_LIMIT_MIN),
                                  )
                                : I18n.t('clientConfig_objectsWarnLimit_helper')
                        }
                    />
                </FormControl>
            </Box>
        </Box>
    );
};

export default withConfigGeneric(ClientConfigContent);
