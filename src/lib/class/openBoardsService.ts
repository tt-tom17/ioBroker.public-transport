/**
 * OpenBoardsService – Backend-Service für die **offiziellen DB-Schnittstellen** aus dem
 * DB API Marketplace: **OpenBoards** (Abfahrtstafeln) und **OpenStation** (Stationssuche).
 *
 * Wie EFA und TRIAS gibt es keinen fertigen Client im hafas-client-Format, deshalb liefert
 * `createClient()` einen **Shim** mit den hafas-client-Methoden; die Antworten übersetzt
 * {@link ../tools/openBoardsMapper} nach FPTF. Timeout, Wiederholungen und die Produktfilterung
 * kommen aus {@link BaseTransportService}.
 *
 * **Dieses Backend kann nur Abfahrten.** OpenBoards ist eine Abfahrtstafel-API — es gibt keine
 * Verbindungsauskunft. `journeys()` wirft deshalb einen klaren Fehler, `supportsJourneys()`
 * meldet `false`, und die Admin-Oberfläche blendet den Reiter „Verbindungen" für diesen Dienst aus.
 *
 * **Zugang:** Anders als HAFAS/MOTIS/EFA verlangt die DB **je Anwender eigene Zugangsdaten**
 * (`DB-Client-Id` + `DB-Api-Key`). Der Anwender legt im Marketplace eine Anwendung an und
 * abonniert ihr die Free-Pläne von OpenBoards **und** OpenStation — fehlt ein Abo, antwortet die
 * API mit HTTP 401 „Cannot find valid subscription". Ein mitgelieferter Schlüssel ist nicht
 * erlaubt; der Adapter kann daher keinen Standardzugang anbieten.
 *
 * **Stationen** werden ausschließlich über die 7-stellige **EVA-Nummer** adressiert
 * (z. B. `8000191` Karlsruhe Hbf). OpenStation findet Namen, nicht Nummern; zu einer Nummer den
 * Namen zu erfahren geht nur über eine (kurze) Abfahrtsabfrage.
 *
 * Erkenntnisse aus dem Vergleichsadapter `ioBroker.dbtimetables` (Stand 11/2026), hier
 * übernommen und im Code vermerkt: der dokumentierte Accept-Header liefert 406, höchstens 50
 * Einträge je Verkehrsmittel, Zeitfenster höchstens 8 Stunden, `departureId` ist nicht
 * eindeutig, gekoppelte Züge kommen als getrennte Abfahrten.
 */
import type * as Hafas from 'hafas-client';
import type { PublicTransport } from '../../main';
import {
    describeErrorBody,
    mapBoard,
    parseNetexStopPlaces,
    sortSearchResults,
    stopFromResponse,
} from '../tools/openBoardsMapper';
import type { OpenBoardsResponse } from '../types/openBoards';
import { BaseTransportService } from './baseTransportService';

/**
 * Basis-URLs je Profil. Wie bei EFA und TRIAS **keine Einstellung**: Die Nutzungsbedingungen
 * (CC BY 4.0 mit Namensnennung der Deutschen Bahn AG) bildet der Adapter für seine Anwender ab,
 * ein frei eingetragener Fremdserver würde das still aushebeln.
 */
const OPENBOARDS_NETWORKS: Record<string, { boards: string; station: string }> = {
    /** Deutsche Bahn / DB InfraGO über den DB API Marketplace. */
    db: {
        boards: 'https://apis.deutschebahn.com/db-api-marketplace/apis/open-boards/v1',
        station: 'https://apis.deutschebahn.com/db-api-marketplace/apis/open-station/v1',
    },
};

/**
 * ⚠️ Die Doku nennt `application/vnd.de.db.ris+json` — darauf antwortet die API mit HTTP 406
 * (gemessen 11/2026). `application/json` funktioniert.
 */
const OPENBOARDS_ACCEPT = 'application/json';

/** Höchstwert, den die API für `maxEntriesPerTransportType` annimmt (50 geht, 100 nicht). */
const MAX_ENTRIES_PER_TRANSPORT_TYPE = 50;

/** Längstes Zeitfenster, das die API zwischen `timeStart` und `timeEnd` erlaubt (8 Stunden). */
const MAX_WINDOW_MINUTES = 8 * 60;

/** Zeitfenster, wenn die Abfrage keines vorgibt — wie beim Rest des Adapters. */
const DEFAULT_WINDOW_MINUTES = 60;

/** Kurzes Fenster, um zu einer EVA-Nummer nur den Namen zu erfahren. */
const LOOKUP_WINDOW_MINUTES = 30;

/**
 * Höchstzahl an Treffern einer Stationssuche. OpenStation liefert je Station die komplette
 * Infrastruktur mit (für „hannover" rund 1 MB) — deshalb nicht mehr anfordern als nötig.
 */
const SEARCH_LIMIT = 50;

export class OpenBoardsService extends BaseTransportService {
    /** Profilname, z. B. `db`. Bestimmt die Basis-URLs, s. {@link OPENBOARDS_NETWORKS}. */
    private readonly profile: string;

    /** Zugangsdaten des Anwenders aus dem Marketplace. Werden nie protokolliert. */
    private readonly clientId: string;
    private readonly apiKey: string;

    /**
     * @param adapter Die Adapter-Instanz
     * @param clientName Name/User-Agent, der an den Server übergeben wird
     * @param profile Profilname aus der Instanz-Konfiguration (z. B. `db`)
     * @param clientId `DB-Client-Id` der Anwendung im DB API Marketplace
     * @param apiKey `DB-Api-Key` (Client Secret) derselben Anwendung
     */
    constructor(adapter: PublicTransport, clientName: string, profile: string, clientId: string, apiKey: string) {
        super(adapter, clientName);
        this.profile = (profile ?? '').trim();
        this.clientId = (clientId ?? '').trim();
        this.apiKey = (apiKey ?? '').trim();
    }

    protected get serviceName(): string {
        return 'DB OpenBoards';
    }

    /**
     * OpenBoards ist eine reine Abfahrtstafel-API — keine Verbindungsauskunft.
     */
    public override supportsJourneys(): boolean {
        return false;
    }

    /**
     * Löst das Profil in die Basis-URLs auf. Fail-fast wie bei den anderen Backends.
     */
    private resolveEndpoints(): { boards: string; station: string } {
        const available = Object.keys(OPENBOARDS_NETWORKS)
            .map(name => `'${name}'`)
            .join(', ');
        if (!this.profile) {
            throw new Error(
                `No DB OpenBoards profile configured. Please select a profile (${available}) in the adapter settings.`,
            );
        }
        const endpoints = OPENBOARDS_NETWORKS[this.profile];
        if (!endpoints) {
            throw new Error(`unknown DB OpenBoards profile: ${this.profile}. available profiles: ${available}.`);
        }
        return endpoints;
    }

    /**
     * Baut den Shim. Zugangsdaten werden schon hier geprüft — ohne sie antwortet die API mit
     * HTTP 401, und das erst beim ersten Poll zu bemerken wäre unnötig spät.
     */
    protected createClient(): Hafas.HafasClient {
        this.resolveEndpoints();
        if (!this.clientId || !this.apiKey) {
            throw new Error(
                'No DB API credentials configured. Create an application in the DB API Marketplace, subscribe it to ' +
                    'OpenBoards and OpenStation and enter its Client-Id and API key in the adapter settings.',
            );
        }
        const client: Hafas.HafasClient = {
            departures: (station, options) => this.requestBoard(station, options, false),
            arrivals: async (station, options) => ({
                arrivals: (await this.requestBoard(station, options, true)).departures,
            }),
            journeys: () =>
                Promise.reject(
                    new Error(
                        'The DB OpenBoards API provides departure boards only. Journeys (connections) are not ' +
                            'available with this service - please select another service for journeys.',
                    ),
                ),
            locations: (name, options) => this.requestLocations(name, options?.results),
            stop: id => this.requestStop(this.toStation(id).id),
            nearby: () =>
                Promise.reject(
                    new Error(
                        'The DB OpenStation API cannot search by coordinates. Please use the station name search.',
                    ),
                ),
            // Pflichtmethode des Interfaces, die der Adapter nirgends aufruft.
            serverInfo: () => Promise.resolve({ serverTime: new Date().toISOString() }),
        };
        return client;
    }

    /**
     * Löst die von hafas-client erlaubten Stations-Angaben (String oder Objekt) zur EVA-Nummer auf.
     *
     * @param station Die Station als ID oder Objekt
     */
    private toStation(station: string | Hafas.Station | Hafas.Stop | Hafas.Location): { id: string } {
        const id = typeof station === 'string' ? station : station.id;
        if (!id) {
            throw new Error('DB OpenBoards requests need a station id (EVA number).');
        }
        return { id: String(id).trim() };
    }

    /**
     * Setzt einen Request gegen eine der beiden APIs ab und liefert den Antworttext.
     *
     * Die Zugangsdaten gehen als Header mit und tauchen in keiner Logzeile auf. Fehlercodes
     * werden für die Basisklasse markiert: 429 (Rate-Limit) und 5xx sind wiederholbar, 401/403
     * (Zugangsdaten oder fehlendes Abo) ausdrücklich nicht — ein Wiederholen änderte daran nichts.
     *
     * @param url Vollständige URL
     * @param label Sprechender Name des Requests fürs Log
     * @param init Methode, Accept-Header und optionaler JSON-Body
     * @param init.method HTTP-Methode (Standard: GET)
     * @param init.accept Accept-Header
     * @param init.body JSON-Body (nur bei POST)
     */
    private async request(
        url: string,
        label: string,
        init: { method?: 'GET' | 'POST'; accept: string; body?: unknown },
    ): Promise<string> {
        const method = init.method ?? 'GET';
        const headers: Record<string, string> = {
            'DB-Client-Id': this.clientId,
            'DB-Api-Key': this.apiKey,
            Accept: init.accept,
            'User-Agent': this.clientName,
        };
        const body = init.body !== undefined ? JSON.stringify(init.body) : undefined;
        if (body !== undefined) {
            headers['Content-Type'] = 'application/json';
        }
        this.adapter.log.debug(`[OpenBoards] ${method} ${url} (${label})${body ? ` ${body}` : ''}`);

        const response = await fetch(url, { method, headers, body });
        const text = await response.text();
        if (!response.ok) {
            const detail = describeErrorBody(text);
            const suffix = detail ? `: ${detail}` : '';
            const error = new Error(`DB API request failed (${label}): HTTP ${response.status}${suffix}`) as Error & {
                isCausedByServer?: boolean;
                shouldRetry?: boolean;
            };
            if (response.status === 401 || response.status === 403) {
                error.message =
                    `DB API rejected the credentials (HTTP ${response.status}). Check Client-Id and API key and make sure ` +
                    `the application is subscribed to OpenBoards and OpenStation${suffix}`;
            } else if (response.status === 429) {
                error.message = `DB API rate limit reached (HTTP 429, ${label}). Increase the poll interval or reduce the number of stations.`;
                error.shouldRetry = true;
            } else {
                error.isCausedByServer = response.status >= 500;
            }
            throw error;
        }
        return text;
    }

    /**
     * Rohe Abfahrts- bzw. Ankunftstafel von OpenBoards.
     *
     * @param evaNumber EVA-Nummer der Station
     * @param start Beginn des Zeitfensters
     * @param minutes Länge des Zeitfensters in Minuten (wird auf 8 Stunden gekappt)
     * @param arrival true = Ankünfte statt Abfahrten
     */
    private async requestRawBoard(
        evaNumber: string,
        start: Date,
        minutes: number,
        arrival: boolean,
    ): Promise<OpenBoardsResponse> {
        const window = Math.min(Math.max(Math.round(minutes), 1), MAX_WINDOW_MINUTES);
        const end = new Date(start.getTime() + window * 60_000);
        const kind = arrival ? 'arrivals' : 'departures';
        const text = await this.request(`${this.resolveEndpoints().boards}/${kind}`, `${kind} ${evaNumber}`, {
            method: 'POST',
            accept: OPENBOARDS_ACCEPT,
            body: {
                stopPlaceOrStation: { evaNumbers: [evaNumber] },
                timeWindow: { timeStart: start.toISOString(), timeEnd: end.toISOString() },
                maxEntriesPerTransportType: MAX_ENTRIES_PER_TRANSPORT_TYPE,
                maxViaStops: 3,
                languages: ['deu'],
            },
        });
        try {
            return JSON.parse(text) as OpenBoardsResponse;
        } catch {
            throw new Error(`DB OpenBoards returned no valid JSON: ${text.slice(0, 200)}`);
        }
    }

    /**
     * Abfahrtsmonitor.
     *
     * Zeitfenster und Station gehen serverseitig mit; der Produktfilter greift erst nach dem
     * Mapping (OpenBoards kennt zwar `transportTypes` als Filter, aber die Zuordnung zu den
     * Produkten des Adapters liegt im Mapper — ein Filter an zwei Stellen wäre eine Fehlerquelle).
     *
     * @param station Die Station (EVA-Nummer oder Objekt)
     * @param options Abfrage-Optionen
     * @param arrival true = Ankünfte statt Abfahrten
     */
    private async requestBoard(
        station: string | Hafas.Station | Hafas.Stop | Hafas.Location,
        options: Hafas.DeparturesArrivalsOptions | undefined,
        arrival: boolean,
    ): Promise<Hafas.Departures> {
        const { id } = this.toStation(station);
        const requested = options?.results ?? 10;
        const start = options?.when ? new Date(options.when) : new Date();
        const duration = options?.duration && options.duration > 0 ? options.duration : DEFAULT_WINDOW_MINUTES;

        const response = await this.requestRawBoard(id, start, duration, arrival);
        if (response.meta?.truncatedTransportTypes?.length) {
            this.adapter.log.debug(
                `[OpenBoards] ${id}: list truncated for ${response.meta.truncatedTransportTypes.join(', ')} (API limit ${MAX_ENTRIES_PER_TRANSPORT_TYPE} per transport type)`,
            );
        }

        let departures = mapBoard(response, id, arrival);
        departures = this.filterByProducts(departures, options?.products);
        departures = this.filterByDuration(departures, start, duration);
        departures = this.sortByEffectiveTime(departures);
        return { departures: departures.slice(0, requested), realtimeDataUpdatedAt: undefined };
    }

    /**
     * Stationssuche über OpenStation (NeTEx).
     *
     * Der Begriff wird **irgendwo** im Namen gesucht, ohne Groß-/Kleinschreibung („pferdemarkt"
     * findet „Langenhagen Pferdemarkt"). Eine 7-stellige Zahl gilt als EVA-Nummer und wird direkt
     * aufgelöst, weil OpenStation nur Namen kennt. DS100-Kürzel kann OpenStation nicht suchen.
     *
     * @param query Suchbegriff oder EVA-Nummer
     * @param results Gewünschte Trefferzahl
     */
    private async requestLocations(
        query: string,
        results = 10,
    ): Promise<ReadonlyArray<Hafas.Station | Hafas.Stop | Hafas.Location>> {
        const needle = (query ?? '').trim();
        if (!needle) {
            return [];
        }
        if (/^\d{7}$/.test(needle)) {
            const stop = await this.lookupEva(needle);
            return stop ? [stop] : [];
        }
        const params = new URLSearchParams({
            stopPlaceName: needle,
            limit: String(SEARCH_LIMIT),
            includeSitePathLinks: 'false',
        });
        const xml = await this.request(
            `${this.resolveEndpoints().station}/netex?${params.toString()}`,
            `locations "${needle}"`,
            {
                accept: 'application/xml',
            },
        );
        return sortSearchResults(parseNetexStopPlaces(xml), needle).slice(0, results);
    }

    /**
     * Name zu einer EVA-Nummer über eine kurze Abfahrtsabfrage — OpenBoards nennt im
     * `stopPlaces`-Block alle beteiligten Halte mit Namen.
     *
     * @param evaNumber Die EVA-Nummer
     */
    private async lookupEva(evaNumber: string): Promise<Hafas.Stop | undefined> {
        const response = await this.requestRawBoard(evaNumber, new Date(), LOOKUP_WINDOW_MINUTES, false);
        return stopFromResponse(response, evaNumber);
    }

    /**
     * Details zu einer Station. Der Adapter ruft das beim Start für jede konfigurierte Station
     * einmal auf — eine kurze Abfahrtsabfrage je Station, danach kein weiterer Aufwand.
     *
     * @param id Die EVA-Nummer
     */
    private async requestStop(id: string): Promise<Hafas.Station | Hafas.Stop | Hafas.Location> {
        const stop = await this.lookupEva(id);
        if (!stop) {
            throw new Error(`DB OpenBoards: no station found for EVA number ${id}`);
        }
        return stop;
    }
}
