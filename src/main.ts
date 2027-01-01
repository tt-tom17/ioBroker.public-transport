import * as utils from '@iobroker/adapter-core';
import { DepartureRequest } from './lib/class/departure';
import { DeparturePolling } from './lib/class/departurePolling';
import { EfaService } from './lib/class/efaService';
import { HafasService } from './lib/class/hafasService';
import { TriasService } from './lib/class/triasService';
import { JourneyPolling } from './lib/class/journeyPolling';
import { JourneysRequest } from './lib/class/journeys';
import { MotisService } from './lib/class/motisService';
import { OpenBoardsService } from './lib/class/openBoardsService';
import { StationRequest } from './lib/class/station';
import { Library } from './lib/tools/library';
import { obsoleteOptionalIds, optionalTreeBase, type OptionalTreeEntry } from './lib/tools/obsoleteTrees';
import type { ITransportService } from './lib/types/transportService';
import type * as Hafas from 'hafas-client';

/** Mindestwert für die Objektanzahl-Warnschwelle (objectsWarnLimit) */
const OBJECTS_WARN_LIMIT_MIN = 5000;

/**
 * Umkreis in Metern, wenn die Admin-UI keinen mitschickt. Passt zu den Backend-Vorgaben
 * (EFA/TRIAS/MOTIS verwenden denselben Wert) und liefert in der Stadt eine überschaubare Liste.
 */
const NEARBY_DEFAULT_RADIUS = 1000;

/**
 * Objekttypen, die unter einem Stations- oder Verbindungs-Eintrag vorkommen.
 *
 * `getForeignObjects()` fragt je Aufruf genau einen Typ ab (ohne Angabe: `state`), deshalb braucht
 * es alle vier, um einen Teilbaum vollständig zu sehen.
 */
const OBJECT_TYPES_BELOW_AN_ENTRY = ['state', 'channel', 'folder', 'device'] as const;

/** Trefferzahl der Umkreissuche, wenn die Admin-UI keine mitschickt. */
const NEARBY_DEFAULT_RESULTS = 20;

export class PublicTransport extends utils.Adapter {
    library: Library;
    unload: boolean = false;
    hService!: HafasService;
    mService!: MotisService;
    eService!: EfaService;
    tService!: TriasService;
    oService!: OpenBoardsService;
    activeService!: ITransportService | undefined;
    depRequest!: DepartureRequest;
    journeysRequest!: JourneysRequest;
    stationRequest!: StationRequest;
    private departurePolling!: DeparturePolling;
    private journeyPolling!: JourneyPolling;

    /**
     * Creates an instance of the adapter.
     *
     * @param options The adapter options
     */
    public constructor(options: Partial<utils.AdapterOptions> = {}) {
        super({
            ...options,
            name: 'public-transport',
            useFormatDate: true,
        });
        this.library = new Library(this);
        this.on('ready', this.onReady.bind(this));
        // this.on('stateChange', this.onStateChange.bind(this));
        // this.on('objectChange', this.onObjectChange.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    /**
     * Gibt die Instanz des aktiven Transport-Service zurück.
     *
     * @returns Die Instanz des aktiven Transport-Service
     */
    public getActiveService(): ITransportService {
        if (!this.activeService) {
            throw new Error('Transport service has not been initialized.');
        }
        return this.activeService;
    }

    /**
     * Holt Stationsinformationen für alle aktivierten Stationen.
     */
    private async fetchStationInformation(): Promise<void> {
        if (!this.getActiveService()) {
            return;
        }

        if (!this.config.stationConfig || this.config.stationConfig.length === 0) {
            this.log.debug(
                'No stations found in configuration for station info queries. Please configure in Admin UI.',
            );
            return;
        }

        const enabledStations = this.config.stationConfig.filter(station => station.enabled);

        if (enabledStations.length === 0) {
            this.log.debug('No enabled stations found. Please enable at least one station.');
            return;
        }

        this.log.info(`${enabledStations.length} active station(s) found:`);
        for (const station of enabledStations) {
            // Adapter wird heruntergefahren -> keine weiteren Stationen mehr abfragen/schreiben
            if (this.unload) {
                return;
            }
            if (station.id) {
                this.log.info(`Querying info for: ${station.customName || station.name} (${station.id})...`);
                const stationData = await this.stationRequest.getStation(
                    station.id,
                    this.getActiveService(),
                    undefined,
                    station.client_profile,
                );
                await this.stationRequest.writeStationData(
                    `${this.namespace}.Stations.${station.id}.info`,
                    stationData,
                );
            }
        }
    }

    /**
     * Is called when databases are connected and adapter received configuration.
     */
    /**
     * Übernimmt die in der Konfiguration (native.objectsWarnLimit) hinterlegte Warnschwelle
     * in den vom js-controller ausgewerteten State `system.adapter.<namespace>.objectsWarnLimit`.
     * Der js-controller liest diesen State, um bei zu vielen Objekten zu warnen. Der Save-Button
     * der Admin-UI speichert nur nach `native`, daher wird der Wert hier beim Start angewendet.
     */
    private async applyObjectsWarnLimit(): Promise<void> {
        const warnLimit = this.config.objectsWarnLimit;
        if (typeof warnLimit !== 'number' || warnLimit < OBJECTS_WARN_LIMIT_MIN) {
            return;
        }
        const stateId = `system.adapter.${this.namespace}.objectsWarnLimit`;
        try {
            const current = await this.getForeignStateAsync(stateId);
            if (current?.val !== warnLimit) {
                await this.setForeignStateAsync(stateId, warnLimit, true);
                this.log.debug(`objectsWarnLimit applied to ${stateId}: ${warnLimit}`);
            }
        } catch (error) {
            this.log.warn(`Could not apply objectsWarnLimit. Error message: ${(error as Error).message}`);
        }
    }

    /**
     * Entfernt die Objekt-Bäume der ausgeschalteten Zusatz-Schalter („Detail-Datenpunkte anlegen",
     * „Channel für NSPanel") je Station und Verbindung.
     *
     * Läuft einmal beim Start und nicht bei jedem Poll: Die Schalter ändern sich nur über die
     * Konfiguration, und die startet die Instanz ohnehin neu. Gelöscht wird mit
     * `delForeignObject(…, { recursive: true })` — das nimmt die States der Objekte mit. Würden
     * nur die Objekte verschwinden (z.B. per Muster auf der Konsole), blieben States ohne Objekt
     * zurück: Die findet der Adapter selbst nicht wieder, weil `getStates()` die Objektsicht
     * abfragt, und die Health-Prüfung des Admins meldet sie dauerhaft.
     *
     * Deaktivierte Einträge (`enabled === false`) bleiben unangetastet — deren Datenpunkte setzt
     * der Adapter bewusst nur auf Neutralwerte, statt sie zu entfernen.
     *
     * @returns Promise<void>
     */
    private async removeDisabledOptionalTrees(): Promise<void> {
        const entries: OptionalTreeEntry[] = [];
        for (const station of this.config.stationConfig ?? []) {
            if (!station.id || station.enabled === false) {
                continue;
            }
            entries.push({
                base: optionalTreeBase(this.namespace, 'station', station.id, id => this.library.cleandp(id)),
                kind: 'station',
                detail: station.createDetailDatapoints === true,
                nspanel: station.nspanel === true,
                removeDetail: station.removeDetailDatapoints === true,
                removeNspanel: station.removeNspanelDatapoints === true,
            });
        }
        for (const journey of this.config.journeyConfig ?? []) {
            if (!journey.id || journey.enabled === false) {
                continue;
            }
            entries.push({
                base: optionalTreeBase(this.namespace, 'journey', journey.id, id => this.library.cleandp(id)),
                kind: 'journey',
                detail: journey.createDetailDatapoints === true,
                nspanel: journey.nspanel === true,
                removeDetail: journey.removeDetailDatapoints === true,
                removeNspanel: journey.removeNspanelDatapoints === true,
            });
        }

        for (const entry of entries) {
            // Ohne Zustimmung des Nutzers wird nichts angefasst (Antwort aus dem Dialog im Admin).
            if ((entry.detail || !entry.removeDetail) && (entry.nspanel || !entry.removeNspanel)) {
                continue;
            }
            // getForeignObjects() liefert OHNE Typ-Angabe nur States: der js-controller setzt
            // `getObjectView('system', type || 'state', …)`. Ein Kanal ohne States darunter — also
            // genau die leere Hülle, die hier weg soll — wäre damit unsichtbar. Deshalb jeden Typ
            // einzeln abfragen, wie es initStates() für die Container ebenfalls tut.
            const ids = new Set<string>();
            let readFailed = false;
            for (const type of OBJECT_TYPES_BELOW_AN_ENTRY) {
                try {
                    const objects = await this.getForeignObjectsAsync(`${entry.base}.*`, type);
                    for (const id of Object.keys(objects)) {
                        ids.add(id);
                    }
                } catch (err) {
                    this.log.warn(`Could not read the ${type} objects below ${entry.base}: ${(err as Error).message}`);
                    readFailed = true;
                }
            }
            if (readFailed) {
                continue;
            }
            const obsolete = obsoleteOptionalIds([...ids], entry);
            if (!obsolete.length) {
                continue;
            }
            let removed = 0;
            for (const id of obsolete) {
                try {
                    await this.delForeignObjectAsync(id, { recursive: true });
                    removed++;
                } catch (err) {
                    this.log.warn(`Could not remove ${id}: ${(err as Error).message}`);
                }
            }
            const switchedOff = [!entry.detail ? 'detail data points' : '', !entry.nspanel ? 'NSPanel channel' : '']
                .filter(text => text)
                .join(' and ');
            this.log.info(
                `Removed ${removed} obsolete data point group(s) below ${entry.base} (${switchedOff} switched off)`,
            );
        }
    }

    private async onReady(): Promise<void> {
        // Initialize your adapter here
        await this.library.init();
        // Vor initStates: die Bäume der ausgeschalteten Zusatz-Schalter entfernen, solange ihre
        // Objekte noch da sind. Danach liest initStates nur noch, was wirklich bleibt.
        await this.removeDisabledOptionalTrees();
        const states = await this.getStatesAsync('*');
        await this.library.initStates(states);

        // Konfigurierte Objektanzahl-Warnschwelle in den vom js-controller gelesenen State übernehmen
        await this.applyObjectsWarnLimit();

        // Service basierend auf Konfiguration auswählen
        const serviceType = this.config.serviceType || 'hafas'; // 'hafas', 'motis', 'efa', 'trias' oder 'openboards'
        const clientName = `${this.config.clientName || 'iobroker-public-transport'}-${Math.floor(Math.random() * 1001)}`;

        // Der db-vendo-Client ist mit 1.4.0 entfernt worden: sein Endpunkt antwortet seit #85
        // mit OPS_BLOCKED, und in der Oberfläche war die Option schon vorher deaktiviert.
        // Eine gespeicherte Alt-Konfiguration wird bewusst NICHT still auf einen anderen Dienst
        // umgebogen - eine andere Datenquelle liefert andere Fahrten. Der Cast ist nötig, weil
        // der Typ 'vendo' nicht mehr kennt, gespeicherte Instanzen den Wert aber weiterhin tragen.
        if ((serviceType as string) === 'vendo') {
            this.log.error(
                'The "Vendo - Deutsche Bahn" client has been removed in version 1.4.0 because its endpoint is blocked (OPS_BLOCKED). Please open the instance settings and select another service, for example "MOTIS - Transitous (DE & Europa)".',
            );
            return;
        }

        try {
            if (serviceType === 'efa') {
                // EfaService initialisieren (EFA-JSON, z.B. VRR). Wie bei HAFAS bestimmt das
                // Profil den Verbund; die zugehörige Basis-URL steht fest im EfaService.
                const efaNetwork = this.config.profile || '';
                this.eService = new EfaService(this, clientName, efaNetwork);
                this.eService.init();
                this.activeService = this.eService;
                this.log.info(`EFA client initialized with network: ${efaNetwork}`);
            } else if (serviceType === 'trias') {
                // TriasService initialisieren (VDV 431-2, z.B. MobiData BW). Wie bei EFA bestimmt
                // das Profil das Netz und damit die Basis-URL. Zusätzlich braucht TRIAS einen
                // anwendereigenen Zugangsschlüssel — ohne ihn antwortet der Server mit HTTP 403,
                // deshalb prüft der Service ihn schon beim Start.
                const triasNetwork = this.config.profile || '';
                this.tService = new TriasService(this, clientName, triasNetwork, this.config.triasRequestorRef || '');
                this.tService.init();
                this.activeService = this.tService;
                this.log.info(`TRIAS client initialized with network: ${triasNetwork}`);
            } else if (serviceType === 'openboards') {
                // OpenBoardsService initialisieren (offizielle DB-APIs OpenBoards + OpenStation).
                // Wie bei TRIAS braucht jeder Anwender eigene Zugangsdaten (Client-Id + API-Key
                // seiner Anwendung im DB API Marketplace); der Service prüft sie schon beim Start.
                // Dieses Backend kann nur Abfahrten - s. supportsJourneys() weiter unten.
                const openBoardsProfile = this.config.profile || '';
                this.oService = new OpenBoardsService(
                    this,
                    clientName,
                    openBoardsProfile,
                    this.config.dbClientId || '',
                    this.config.dbApiKey || '',
                );
                this.oService.init();
                this.activeService = this.oService;
                this.log.info(`DB OpenBoards client initialized with profile: ${openBoardsProfile}`);
            } else if (serviceType === 'motis') {
                // MotisService (Transitous) initialisieren
                this.mService = new MotisService(this, clientName);
                this.mService.init();
                this.activeService = this.mService;
                this.log.info(`MOTIS client (Transitous) initialized with ClientName: ${clientName}`);
            } else {
                // HafasService initialisieren (Standard)
                // Leeres Profil bewusst durchreichen (nicht auf 'unknown' mappen):
                // resolveProfile() schlägt dann mit klarer Meldung fehl (fail-fast),
                // statt einen irreführenden Default zu wählen.
                const profileName = this.config.profile || '';
                this.hService = new HafasService(this, clientName, profileName);
                this.hService.init();
                this.activeService = this.hService;
                this.log.info(`HAFAS client initialized with profile: ${profileName}`);
            }
        } catch (error) {
            this.log.error(
                `Transport service (client) could not be initialized. Error message: ${(error as Error).message}`,
            );
            return;
        }

        this.depRequest = new DepartureRequest(this);
        this.stationRequest = new StationRequest(this);
        this.journeysRequest = new JourneysRequest(this);
        this.departurePolling = new DeparturePolling(this);
        this.journeyPolling = new JourneyPolling(this);

        // Untergrenze absichern: das Eingabefeld im Admin begrenzt nur im Browser, Werte aus
        // dem Objektbaum oder aus Alt-Konfigurationen können darunter liegen
        const pollInterval = Math.max(5, this.config.pollInterval || 5);

        try {
            await this.departurePolling.startDepartures(pollInterval);
        } catch (err) {
            this.log.error(`Query for departures failed. Error message: ${(err as Error).message}`);
        }

        // DB OpenBoards ist eine reine Abfahrtstafel-API. Konfigurierte Verbindungen (etwa aus
        // der Zeit vor einem Dienstwechsel) werden dort nicht abgefragt, sondern einmal beim Start
        // benannt - still zu schweigen hieße, der Anwender wartet auf Daten, die nie kommen.
        if (!this.getActiveService().supportsJourneys()) {
            const configuredJourneys = (this.config.journeyConfig ?? []).filter(journey => journey.enabled).length;
            if (configuredJourneys > 0) {
                this.log.warn(
                    `The selected service provides departure boards only - ${configuredJourneys} configured journey(s) will not be queried. Please select another service for journeys.`,
                );
            }
        } else {
            try {
                await this.journeyPolling.startJourneys(pollInterval);
            } catch (err) {
                this.log.error(`Error querying journeys: ${(err as Error).message}`);
            }
        }

        try {
            await this.fetchStationInformation();
        } catch (err) {
            this.log.error(`Error querying stations. Error message: ${(err as Error).message}`);
        }
    }

    /**
     * Is called when adapter shuts down - callback has to be called under any circumstances!
     *
     * @param callback Function to be called when unload is complete
     */
    private onUnload(callback: () => void): void {
        try {
            // Signalisiere allen laufenden Abläufen, dass der Adapter heruntergefahren wird,
            // damit keine States mehr in den gestoppten Adapter geschrieben werden.
            this.unload = true;

            // Here you must clear all timeouts or intervals that may still be active
            this.departurePolling?.stop();
            this.journeyPolling?.stop();
            this.library?.destroy();

            callback();
        } catch {
            callback();
        }
    }

    /**
     * Is called if a subscribed state changes
     *
     * @param id The id of the state that changed
     * @param state The new state object or null/undefined if deleted
     *
     * private onStateChange(id: string, state: ioBroker.State | null | undefined): void {
     *   if (state) {
     *       // The state was changed
     *       this.log.info(`state ${id} changed: ${state.val} (ack = ${state.ack})`);
     *   } else {
     *       // The state was deleted
     *       this.log.info(`state ${id} deleted`);
     *   }
     * }
     */

    /**
     * Some message was sent to this instance over message box. Used by email, pushover, text2speech, ...
     * Using this method requires "common.messagebox" property to be set to true in io-package.json
     *
     *  @param obj iobroker.message
     */
    /**
     * Bringt einen Treffer der Stations- oder Umkreissuche in die Form, die die Admin-UI
     * erwartet.
     *
     * Beide Suchen liefern dieselben Objekte, deshalb formatieren sie auch gleich – nur die
     * Umkreissuche setzt zusätzlich `distance`. Bei der Namenssuche fehlt das Feld, und die UI
     * blendet die Entfernungsspalte dann aus.
     *
     * @param location Ein Treffer aus `getLocations()` oder `getNearby()`
     */
    private formatLocationForUi(location: Hafas.Station | Hafas.Stop | Hafas.Location): Record<string, unknown> {
        // `location` (Koordinaten) hängt bei Stop/Station in einem Unterobjekt, bei einer
        // hafas-Location direkt am Objekt – beide Fälle müssen in der UI ankommen.
        const asStop = location as Hafas.Stop;
        const asLocation = location as Hafas.Location;
        const latitude = asStop.location?.latitude ?? asLocation.latitude;
        const longitude = asStop.location?.longitude ?? asLocation.longitude;
        return {
            id: location.id,
            name: location.name,
            type: location.type,
            location: latitude !== undefined && longitude !== undefined ? { latitude, longitude } : undefined,
            products: (location as Hafas.Stop).products,
            distance: (location as Hafas.Location).distance,
            service: this.config.serviceType || 'unknown',
            profile: this.config.profile || 'unknown',
        };
    }

    private async onMessage(obj: ioBroker.Message): Promise<void> {
        if (typeof obj !== 'object' || !obj.command) {
            return;
        }

        // Aktuelle Objektanzahl-Warnschwelle für die Admin-UI liefern (beim Öffnen geladen)
        if (obj.command === 'getObjectsWarnLimit') {
            let value: number | null = null;
            try {
                const state = await this.getForeignStateAsync(`system.adapter.${this.namespace}.objectsWarnLimit`);
                value = typeof state?.val === 'number' ? state.val : null;
            } catch (error) {
                this.log.warn(`Could not read objectsWarnLimit. Error message: ${(error as Error).message}`);
            }
            if (obj.callback) {
                this.sendTo(obj.from, obj.command, { objectsWarnLimit: value }, obj.callback);
            }
            return;
        }

        // Standort aus der ioBroker-Systemkonfiguration, um die Felder der Umkreissuche
        // vorzubelegen. Der Anwender hat ihn dort bereits einmal eingetragen; ihn in der
        // Stationssuche erneut abzutippen wäre eine vermeidbare Zumutung.
        if (obj.command === 'getSystemLocation') {
            let coords: { latitude: number; longitude: number } | null = null;
            try {
                const config = await this.getForeignObjectAsync('system.config');
                const latitude = Number(config?.common?.latitude);
                const longitude = Number(config?.common?.longitude);
                // 0/0 ist der Atlantik südlich von Ghana und in der Praxis immer ein leeres
                // Feld, kein Standort – deshalb als "nicht gesetzt" behandeln.
                if (Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude !== 0 || longitude !== 0)) {
                    coords = { latitude, longitude };
                }
            } catch (error) {
                this.log.warn(`Could not read system location. Error message: ${(error as Error).message}`);
            }
            if (obj.callback) {
                this.sendTo(obj.from, obj.command, coords, obj.callback);
            }
            return;
        }

        if (obj.message) {
            // Umkreissuche für die Admin-UI. Alle vier Backends können das, aber keines gleich:
            // HAFAS über den Client, EFA/TRIAS/MOTIS über eine eigene Umsetzung im jeweiligen
            // Service. Hier ist davon nichts zu sehen – getNearby() vereinheitlicht es.
            if (obj.command === 'nearby') {
                try {
                    const message = obj.message as {
                        latitude?: number | string;
                        longitude?: number | string;
                        radius?: number | string;
                        results?: number | string;
                    };
                    const latitude = Number(message.latitude);
                    const longitude = Number(message.longitude);
                    // Komma-Dezimaltrennzeichen und leere Felder landen hier als NaN.
                    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
                        if (obj.callback) {
                            this.sendTo(obj.from, obj.command, { error: 'Invalid coordinates' }, obj.callback);
                        }
                        return;
                    }
                    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
                        if (obj.callback) {
                            this.sendTo(obj.from, obj.command, { error: 'Coordinates out of range' }, obj.callback);
                        }
                        return;
                    }

                    const radius = Number(message.radius);
                    const results = Number(message.results);
                    const options = {
                        distance: Number.isFinite(radius) && radius > 0 ? radius : NEARBY_DEFAULT_RADIUS,
                        results: Number.isFinite(results) && results > 0 ? results : NEARBY_DEFAULT_RESULTS,
                    };

                    const found = await this.getActiveService().getNearby(latitude, longitude, options);
                    if (obj.callback) {
                        this.sendTo(
                            obj.from,
                            obj.command,
                            found.map(entry => this.formatLocationForUi(entry)),
                            obj.callback,
                        );
                    }
                } catch (error) {
                    this.log.error(`Nearby search failed. Error message: ${(error as Error).message}`);
                    if (obj.callback) {
                        this.sendTo(obj.from, obj.command, { error: (error as Error).message }, obj.callback);
                    }
                }
                return;
            }

            if (obj.command === 'location') {
                // Stationssuche für Admin-UI (nutzt den aktiven Transport-Service)
                try {
                    const message = obj.message as { query: string };
                    const query = message.query;

                    if (!query || query.length < 2) {
                        if (obj.callback) {
                            this.sendTo(obj.from, obj.command, { error: 'Query too short' }, obj.callback);
                        }
                        return;
                    }

                    const results = await this.getActiveService().getLocations(query, { results: 20 });

                    // Formatiere Ergebnisse für die UI
                    const stations = results.map(location => this.formatLocationForUi(location));

                    if (obj.callback) {
                        this.sendTo(obj.from, obj.command, stations, obj.callback);
                    }
                } catch (error) {
                    this.log.error(`Location search failed. Error message: ${(error as Error).message}`);
                    if (obj.callback) {
                        this.sendTo(obj.from, obj.command, { error: (error as Error).message }, obj.callback);
                    }
                }
            }
        }
    }
}

if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new PublicTransport(options);
} else {
    // otherwise start the instance directly
    (() => new PublicTransport())();
}
