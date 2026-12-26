"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var openBoardsService_exports = {};
__export(openBoardsService_exports, {
  OpenBoardsService: () => OpenBoardsService
});
module.exports = __toCommonJS(openBoardsService_exports);
var import_openBoardsMapper = require("../tools/openBoardsMapper");
var import_baseTransportService = require("./baseTransportService");
const OPENBOARDS_NETWORKS = {
  /** Deutsche Bahn / DB InfraGO über den DB API Marketplace. */
  db: {
    boards: "https://apis.deutschebahn.com/db-api-marketplace/apis/open-boards/v1",
    station: "https://apis.deutschebahn.com/db-api-marketplace/apis/open-station/v1"
  }
};
const OPENBOARDS_ACCEPT = "application/json";
const MAX_ENTRIES_PER_TRANSPORT_TYPE = 50;
const MAX_WINDOW_MINUTES = 8 * 60;
const DEFAULT_WINDOW_MINUTES = 60;
const LOOKUP_WINDOW_MINUTES = 30;
const SEARCH_LIMIT = 50;
class OpenBoardsService extends import_baseTransportService.BaseTransportService {
  /** Profilname, z. B. `db`. Bestimmt die Basis-URLs, s. {@link OPENBOARDS_NETWORKS}. */
  profile;
  /** Zugangsdaten des Anwenders aus dem Marketplace. Werden nie protokolliert. */
  clientId;
  apiKey;
  /**
   * @param adapter Die Adapter-Instanz
   * @param clientName Name/User-Agent, der an den Server übergeben wird
   * @param profile Profilname aus der Instanz-Konfiguration (z. B. `db`)
   * @param clientId `DB-Client-Id` der Anwendung im DB API Marketplace
   * @param apiKey `DB-Api-Key` (Client Secret) derselben Anwendung
   */
  constructor(adapter, clientName, profile, clientId, apiKey) {
    super(adapter, clientName);
    this.profile = (profile != null ? profile : "").trim();
    this.clientId = (clientId != null ? clientId : "").trim();
    this.apiKey = (apiKey != null ? apiKey : "").trim();
  }
  get serviceName() {
    return "DB OpenBoards";
  }
  /**
   * OpenBoards ist eine reine Abfahrtstafel-API — keine Verbindungsauskunft.
   */
  supportsJourneys() {
    return false;
  }
  /**
   * Löst das Profil in die Basis-URLs auf. Fail-fast wie bei den anderen Backends.
   */
  resolveEndpoints() {
    const available = Object.keys(OPENBOARDS_NETWORKS).map((name) => `'${name}'`).join(", ");
    if (!this.profile) {
      throw new Error(
        `No DB OpenBoards profile configured. Please select a profile (${available}) in the adapter settings.`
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
  createClient() {
    this.resolveEndpoints();
    if (!this.clientId || !this.apiKey) {
      throw new Error(
        "No DB API credentials configured. Create an application in the DB API Marketplace, subscribe it to OpenBoards and OpenStation and enter its Client-Id and API key in the adapter settings."
      );
    }
    const client = {
      departures: (station, options) => this.requestBoard(station, options, false),
      arrivals: async (station, options) => ({
        arrivals: (await this.requestBoard(station, options, true)).departures
      }),
      journeys: () => Promise.reject(
        new Error(
          "The DB OpenBoards API provides departure boards only. Journeys (connections) are not available with this service - please select another service for journeys."
        )
      ),
      locations: (name, options) => this.requestLocations(name, options == null ? void 0 : options.results),
      stop: (id) => this.requestStop(this.toStation(id).id),
      nearby: () => Promise.reject(
        new Error(
          "The DB OpenStation API cannot search by coordinates. Please use the station name search."
        )
      ),
      // Pflichtmethode des Interfaces, die der Adapter nirgends aufruft.
      serverInfo: () => Promise.resolve({ serverTime: (/* @__PURE__ */ new Date()).toISOString() })
    };
    return client;
  }
  /**
   * Löst die von hafas-client erlaubten Stations-Angaben (String oder Objekt) zur EVA-Nummer auf.
   *
   * @param station Die Station als ID oder Objekt
   */
  toStation(station) {
    const id = typeof station === "string" ? station : station.id;
    if (!id) {
      throw new Error("DB OpenBoards requests need a station id (EVA number).");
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
  async request(url, label, init) {
    var _a;
    const method = (_a = init.method) != null ? _a : "GET";
    const headers = {
      "DB-Client-Id": this.clientId,
      "DB-Api-Key": this.apiKey,
      Accept: init.accept,
      "User-Agent": this.clientName
    };
    const body = init.body !== void 0 ? JSON.stringify(init.body) : void 0;
    if (body !== void 0) {
      headers["Content-Type"] = "application/json";
    }
    this.adapter.log.debug(`[OpenBoards] ${method} ${url} (${label})${body ? ` ${body}` : ""}`);
    const response = await fetch(url, { method, headers, body });
    const text = await response.text();
    if (!response.ok) {
      const detail = (0, import_openBoardsMapper.describeErrorBody)(text);
      const suffix = detail ? `: ${detail}` : "";
      const error = new Error(`DB API request failed (${label}): HTTP ${response.status}${suffix}`);
      if (response.status === 401 || response.status === 403) {
        error.message = `DB API rejected the credentials (HTTP ${response.status}). Check Client-Id and API key and make sure the application is subscribed to OpenBoards and OpenStation${suffix}`;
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
  async requestRawBoard(evaNumber, start, minutes, arrival) {
    const window = Math.min(Math.max(Math.round(minutes), 1), MAX_WINDOW_MINUTES);
    const end = new Date(start.getTime() + window * 6e4);
    const kind = arrival ? "arrivals" : "departures";
    const text = await this.request(`${this.resolveEndpoints().boards}/${kind}`, `${kind} ${evaNumber}`, {
      method: "POST",
      accept: OPENBOARDS_ACCEPT,
      body: {
        stopPlaceOrStation: { evaNumbers: [evaNumber] },
        timeWindow: { timeStart: start.toISOString(), timeEnd: end.toISOString() },
        maxEntriesPerTransportType: MAX_ENTRIES_PER_TRANSPORT_TYPE,
        maxViaStops: 3,
        languages: ["deu"]
      }
    });
    try {
      return JSON.parse(text);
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
  async requestBoard(station, options, arrival) {
    var _a, _b, _c;
    const { id } = this.toStation(station);
    const requested = (_a = options == null ? void 0 : options.results) != null ? _a : 10;
    const start = (options == null ? void 0 : options.when) ? new Date(options.when) : /* @__PURE__ */ new Date();
    const duration = (options == null ? void 0 : options.duration) && options.duration > 0 ? options.duration : DEFAULT_WINDOW_MINUTES;
    const response = await this.requestRawBoard(id, start, duration, arrival);
    if ((_c = (_b = response.meta) == null ? void 0 : _b.truncatedTransportTypes) == null ? void 0 : _c.length) {
      this.adapter.log.debug(
        `[OpenBoards] ${id}: list truncated for ${response.meta.truncatedTransportTypes.join(", ")} (API limit ${MAX_ENTRIES_PER_TRANSPORT_TYPE} per transport type)`
      );
    }
    let departures = (0, import_openBoardsMapper.mapBoard)(response, id, arrival);
    departures = this.filterByProducts(departures, options == null ? void 0 : options.products);
    departures = this.filterByDuration(departures, start, duration);
    departures = this.sortByEffectiveTime(departures);
    return { departures: departures.slice(0, requested), realtimeDataUpdatedAt: void 0 };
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
  async requestLocations(query, results = 10) {
    const needle = (query != null ? query : "").trim();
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
      includeSitePathLinks: "false"
    });
    const xml = await this.request(
      `${this.resolveEndpoints().station}/netex?${params.toString()}`,
      `locations "${needle}"`,
      {
        accept: "application/xml"
      }
    );
    return (0, import_openBoardsMapper.sortSearchResults)((0, import_openBoardsMapper.parseNetexStopPlaces)(xml), needle).slice(0, results);
  }
  /**
   * Name zu einer EVA-Nummer über eine kurze Abfahrtsabfrage — OpenBoards nennt im
   * `stopPlaces`-Block alle beteiligten Halte mit Namen.
   *
   * @param evaNumber Die EVA-Nummer
   */
  async lookupEva(evaNumber) {
    const response = await this.requestRawBoard(evaNumber, /* @__PURE__ */ new Date(), LOOKUP_WINDOW_MINUTES, false);
    return (0, import_openBoardsMapper.stopFromResponse)(response, evaNumber);
  }
  /**
   * Details zu einer Station. Der Adapter ruft das beim Start für jede konfigurierte Station
   * einmal auf — eine kurze Abfahrtsabfrage je Station, danach kein weiterer Aufwand.
   *
   * @param id Die EVA-Nummer
   */
  async requestStop(id) {
    const stop = await this.lookupEva(id);
    if (!stop) {
      throw new Error(`DB OpenBoards: no station found for EVA number ${id}`);
    }
    return stop;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  OpenBoardsService
});
//# sourceMappingURL=openBoardsService.js.map
