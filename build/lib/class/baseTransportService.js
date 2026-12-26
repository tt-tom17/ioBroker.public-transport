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
var baseTransportService_exports = {};
__export(baseTransportService_exports, {
  BaseTransportService: () => BaseTransportService
});
module.exports = __toCommonJS(baseTransportService_exports);
var import_geo = require("../tools/geo");
const TRANSPORT_MAX_RETRIES = 2;
const TRANSPORT_RETRY_DELAY_MS = 500;
const TRANSPORT_REQUEST_TIMEOUT_MS = 3e4;
const TRANSIENT_NETWORK_ERROR_CODES = /* @__PURE__ */ new Set([
  "ECONNRESET",
  // Verbindung vom Gegenüber/Netzwerk abrupt geschlossen (auch TLS-Handshake-Abbruch)
  "ECONNREFUSED",
  // Server hat die Verbindung (gerade) abgelehnt
  "ECONNABORTED",
  // Verbindung lokal abgebrochen
  "ETIMEDOUT",
  // TCP-/Socket-Timeout beim Verbindungsaufbau
  "ESOCKETTIMEDOUT",
  // Socket-Inaktivitäts-Timeout
  "EPIPE",
  // Schreiben auf bereits geschlossene Verbindung
  "ENETUNREACH",
  // Netzwerk vorübergehend nicht erreichbar
  "EHOSTUNREACH",
  // Host vorübergehend nicht erreichbar
  "EAI_AGAIN",
  // temporärer DNS-Auflösungsfehler
  "UND_ERR_CONNECT_TIMEOUT",
  // undici: Timeout beim Verbindungsaufbau
  "UND_ERR_SOCKET"
  // undici: Socket vorzeitig geschlossen
]);
class BaseTransportService {
  client = null;
  adapter;
  clientName;
  /**
   * IDs der Produkte, die das aktive Profil kennt (z.B. 'express-train', 's-bahn').
   * Wird vom konkreten Service in {@link createClient} via {@link setProfileProducts}
   * gesetzt. `null` bedeutet "unbekannt" – dann wird NICHT gefiltert (kein Regressionsrisiko
   * für Profile ohne Produktliste).
   */
  supportedProductIds = null;
  /**
   * @param adapter Die Adapter-Instanz (liefert die ioBroker-Timer für Timeout/Backoff,
   *                die beim Shutdown automatisch aufgeräumt werden)
   * @param clientName Name/User-Agent, der an den Backend-Client übergeben wird
   */
  constructor(adapter, clientName) {
    this.adapter = adapter;
    this.clientName = clientName;
  }
  /**
   * Initialisiert den Backend-Client. Muss vor der Nutzung der Abfrage-Methoden
   * aufgerufen werden. Wirft bei einem Fehler – ein Rückgabewert wird nicht benötigt.
   */
  init() {
    try {
      this.client = this.createClient();
    } catch (error) {
      throw new Error(`The ${this.serviceName} client could not be initialized: ${error.message}`);
    }
  }
  /**
   * Ob das Backend eine Verbindungsauskunft hat. Alle Backends mit echtem oder nachgebautem
   * hafas-client können das — außer DB OpenBoards, das die Methode überschreibt.
   */
  supportsJourneys() {
    return true;
  }
  /**
   * Gibt den initialisierten Client zurück oder wirft einen Fehler.
   */
  getClient() {
    if (!this.client) {
      throw new Error(`${this.serviceName}Service has not been initialized yet. Please call init() first.`);
    }
    return this.client;
  }
  /**
   * Führt einen Backend-Aufruf mit Timeout und automatischer Wiederholung aus.
   *
   * Ablauf: Der Aufruf wird gestartet und mit {@link TRANSPORT_REQUEST_TIMEOUT_MS}
   * zeitlich begrenzt. Schlägt er mit einem transienten Fehler fehl (siehe
   * {@link isRetryable}), wird nach einer wachsenden Pause erneut versucht – bis zu
   * {@link TRANSPORT_MAX_RETRIES}-mal. Nicht-transiente Fehler (z.B. ungültige Anfrage)
   * werden sofort weitergereicht.
   *
   * @param operation Die eigentliche Client-Operation
   * @returns Das Ergebnis des Aufrufs
   */
  async call(operation) {
    let lastError;
    for (let attempt = 0; attempt <= TRANSPORT_MAX_RETRIES; attempt++) {
      try {
        return await this.withTimeout(operation(this.getClient()));
      } catch (error) {
        lastError = error;
        if (!this.isRetryable(error) || attempt === TRANSPORT_MAX_RETRIES) {
          break;
        }
        await this.adapter.delay(TRANSPORT_RETRY_DELAY_MS * (attempt + 1));
      }
    }
    throw lastError;
  }
  /**
   * Entscheidet, ob ein Fehler vorübergehend (transient) und damit wiederholbar ist.
   * `hafas-client` markiert solche Fehler mit `shouldRetry`; Server-5xx zusätzlich mit
   * `isCausedByServer`. Eigene Timeout-Fehler werden ebenfalls als wiederholbar gewertet.
   * Zusätzlich werden reine Netzwerkfehler der fetch-/Node-Schicht (DNS/TCP/TLS) erkannt,
   * die `hafas-client` ohne diese Markierungen durchreicht (siehe
   * {@link TRANSIENT_NETWORK_ERROR_CODES}).
   *
   * @param error Der aufgetretene Fehler
   */
  isRetryable(error) {
    const e = error;
    if ((e == null ? void 0 : e.hafasCode) === "H890") {
      return false;
    }
    if ((e == null ? void 0 : e.shouldRetry) === true || (e == null ? void 0 : e.isCausedByServer) === true || (e == null ? void 0 : e.isTimeout) === true) {
      return true;
    }
    const code = typeof (e == null ? void 0 : e.code) === "string" ? e.code : void 0;
    const causeCode = (e == null ? void 0 : e.cause) && typeof e.cause.code === "string" ? e.cause.code : void 0;
    return code !== void 0 && TRANSIENT_NETWORK_ERROR_CODES.has(code) || causeCode !== void 0 && TRANSIENT_NETWORK_ERROR_CODES.has(causeCode);
  }
  /**
   * Begrenzt eine Promise zeitlich. Läuft sie länger als {@link TRANSPORT_REQUEST_TIMEOUT_MS},
   * wird mit einem als wiederholbar markierten Timeout-Fehler abgelehnt. Der zugrunde
   * liegende Request kann im Hintergrund weiterlaufen, blockiert aber den Ablauf nicht mehr.
   *
   * @param promise Die zu begrenzende Promise
   */
  withTimeout(promise) {
    let timer;
    const timeout = new Promise((_resolve, reject) => {
      timer = this.adapter.setTimeout(() => {
        const err = new Error(
          `${this.serviceName} request timed out after ${TRANSPORT_REQUEST_TIMEOUT_MS} ms`
        );
        err.isTimeout = true;
        reject(err);
      }, TRANSPORT_REQUEST_TIMEOUT_MS);
    });
    return Promise.race([promise, timeout]).finally(() => this.adapter.clearTimeout(timer));
  }
  /**
   * Merkt sich die vom aktiven Profil unterstützten Produkt-IDs. Wird vom konkreten Service
   * in {@link createClient} mit dem dort verwendeten Profil aufgerufen, damit unbekannte
   * Produkt-Filter vor dem Backend-Aufruf entfernt werden können (siehe {@link sanitizeProducts}).
   *
   * @param profile Das HAFAS-kompatible Profil, mit dem der Client erzeugt wird
   * @param profile.products Die vom Profil unterstützten Produkte, deren `id` als Filter gemerkt wird
   */
  setProfileProducts(profile) {
    var _a;
    const ids = ((_a = profile == null ? void 0 : profile.products) != null ? _a : []).map((p) => p == null ? void 0 : p.id).filter((id) => typeof id === "string" && id.length > 0);
    this.supportedProductIds = ids.length > 0 ? new Set(ids) : null;
  }
  /**
   * Entfernt aus `options.products` alle Produkt-Keys, die das aktive Profil nicht kennt.
   *
   * Hintergrund: `hafas-client` wirft `unknown product <id>`, sobald ein dem Profil unbekanntes
   * Produkt auf `true` gesetzt ist (siehe `format/products-filter.js`). Da die Admin-UI je nach
   * Profil unpassende Produkte liefern kann (oder eine bestehende Konfiguration nach einem
   * Profilwechsel veraltet ist), würde sonst die komplette Abfrage scheitern. Unbekannte Keys
   * werden daher still verworfen; bekannte Produkte bleiben unangetastet.
   *
   * Es wird ein flacher Klon zurückgegeben – die übergebenen Optionen bleiben unverändert.
   *
   * @param options Die Abfrage-Optionen (können `products` enthalten)
   * @returns Die Optionen mit bereinigter Produktliste (oder unverändert, wenn nichts zu tun ist)
   */
  sanitizeProducts(options) {
    const supported = this.supportedProductIds;
    if (!(options == null ? void 0 : options.products) || !supported) {
      return options;
    }
    const entries = Object.entries(options.products);
    const dropped = entries.filter(([id]) => !supported.has(id)).map(([id]) => id);
    if (dropped.length === 0) {
      return options;
    }
    const products = Object.fromEntries(entries.filter(([id]) => supported.has(id)));
    this.adapter.log.debug(
      `[${this.serviceName}] Dropped products not supported by the active profile: ${dropped.join(", ")}`
    );
    return { ...options, products };
  }
  /**
   * Suche nach Orten/Stationen.
   *
   * @param query Suchbegriff für Orte/Stationen
   * @param options optionale Suchoptionen
   */
  async getLocations(query, options) {
    return this.call((client) => client.locations(query, options));
  }
  /**
   * Liefert Abfahrten für eine gegebene Stations-ID.
   *
   * @param stationId ID der Station
   * @param options optionale Abfrage-Optionen
   */
  async getDepartures(stationId, options) {
    const opts = this.sanitizeProducts(options);
    return this.call((client) => client.departures(stationId, opts));
  }
  /**
   * Liefert Routeninformationen zwischen zwei Stationen.
   *
   * @param fromId ID der Startstation
   * @param toId ID der Zielstation
   * @param options optionale Routen-Optionen
   */
  async getJourneys(fromId, toId, options) {
    const opts = this.sanitizeProducts(options);
    return this.call((client) => client.journeys(fromId, toId, opts));
  }
  /**
   * Holt Details zu einer Station/einem Haltpunkt.
   *
   * @param stationId ID der Station/des Haltpunkts
   * @param options optionale Abfrageoptionen
   */
  async getStop(stationId, options) {
    return this.call((client) => client.stop(stationId, options));
  }
  /**
   * Haltestellen im Umkreis eines Punktes, aufsteigend nach Entfernung.
   *
   * Die Entfernung wird hier für ALLE Backends einheitlich nachgezogen: HAFAS und EFA liefern
   * sie mit, MOTIS und TRIAS nur Koordinaten (am 04.12.2026 gegen die echten Server gemessen).
   * {@link withDistances} rechnet deshalb nur das Fehlende nach, überschreibt keinen
   * Serverwert, sortiert aber immer – ein Backend darf seine Treffer also in beliebiger
   * Reihenfolge liefern.
   *
   * `options.distance` wird zusätzlich **clientseitig durchgesetzt**. Grund: Der Umkreis ist
   * für die Server eine Bitte, keine Zusage – die Transitous-Instanz liefert bei `radius >= 300`
   * nachweislich Haltestellen aus 1325 km Entfernung mit (Serverfehler, gemessen am 04.12.2026
   * an fünf Stationen, immer dieselben zwei Haltestellen in Andorra). Ein Umkreisfeld, das den
   * Umkreis nicht einhält, wäre für den Anwender schlimmer als keines.
   *
   * @param latitude Breite des Suchmittelpunkts in Grad
   * @param longitude Länge des Suchmittelpunkts in Grad
   * @param options optionale Abfrageoptionen (`results`, `distance` in Metern)
   */
  async getNearby(latitude, longitude, options) {
    const results = await this.call((client) => client.nearby({ type: "location", latitude, longitude }, options));
    const sorted = (0, import_geo.withDistances)([...results], latitude, longitude, options == null ? void 0 : options.distance);
    return (options == null ? void 0 : options.results) !== void 0 ? sorted.slice(0, options.results) : sorted;
  }
  /**
   * Filtert Abfahrten auf die in der Konfiguration aktivierten Produkte.
   *
   * Gedacht für Backends ohne eigenen Client (EFA, TRIAS): Dort baut der Service die
   * Abfahrtsliste selbst und muss den Produktfilter nachbilden, den ein echter
   * hafas-client bereits serverseitig anwendet.
   *
   * Abfahrten **ohne** erkanntes Produkt bleiben bewusst erhalten – sie ganz auszublenden
   * hieße, eine Lücke in der Zuordnungstabelle als Anwenderwunsch auszugeben.
   *
   * @param departures Die bereits gemappten Abfahrten
   * @param products Der Produktfilter aus den Abfrage-Optionen
   */
  filterByProducts(departures, products) {
    const active = Object.entries(products != null ? products : {});
    if (active.length === 0) {
      return departures;
    }
    const allowed = new Set(active.filter(([, enabled]) => enabled).map(([id]) => id));
    if (allowed.size === 0) {
      return departures;
    }
    return departures.filter((departure) => {
      var _a;
      const product = (_a = departure.line) == null ? void 0 : _a.product;
      return !product || allowed.has(product);
    });
  }
  /**
   * Begrenzt Abfahrten auf das gewünschte Zeitfenster.
   *
   * @param departures Die bereits gemappten Abfahrten
   * @param when Beginn des Fensters (Standard: jetzt)
   * @param duration Länge des Fensters in Minuten
   */
  filterByDuration(departures, when, duration) {
    if (!duration || duration <= 0) {
      return departures;
    }
    const start = when ? new Date(when).getTime() : Date.now();
    const end = start + duration * 6e4;
    return departures.filter((departure) => {
      var _a, _b;
      const time = Date.parse((_b = (_a = departure.when) != null ? _a : departure.plannedWhen) != null ? _b : "");
      return !Number.isFinite(time) || time <= end;
    });
  }
  /**
   * Sortiert nach der **tatsächlichen** Zeit (Ist vor Soll).
   *
   * Grund ist ein realer Datenfall: Verbünde liefern die Liste nach der Sollzeit sortiert,
   * einzelne Nachtfahrten tragen aber Soll 00:00 mit einer Ist-Zeit Stunden später. Nach
   * Soll sortiert stünden sie oben in der Abfahrtstafel. Die Werte selbst bleiben unberührt.
   *
   * @param departures Die bereits gemappten Abfahrten
   */
  sortByEffectiveTime(departures) {
    return [...departures].sort((a, b) => {
      var _a, _b, _c, _d;
      const timeA = Date.parse((_b = (_a = a.when) != null ? _a : a.plannedWhen) != null ? _b : "");
      const timeB = Date.parse((_d = (_c = b.when) != null ? _c : b.plannedWhen) != null ? _d : "");
      if (!Number.isFinite(timeA) || !Number.isFinite(timeB)) {
        return 0;
      }
      return timeA - timeB;
    });
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  BaseTransportService
});
//# sourceMappingURL=baseTransportService.js.map
