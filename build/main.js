"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var main_exports = {};
__export(main_exports, {
  PublicTransport: () => PublicTransport
});
module.exports = __toCommonJS(main_exports);
var utils = __toESM(require("@iobroker/adapter-core"));
var import_departure = require("./lib/class/departure");
var import_departurePolling = require("./lib/class/departurePolling");
var import_efaService = require("./lib/class/efaService");
var import_hafasService = require("./lib/class/hafasService");
var import_triasService = require("./lib/class/triasService");
var import_journeyPolling = require("./lib/class/journeyPolling");
var import_journeys = require("./lib/class/journeys");
var import_motisService = require("./lib/class/motisService");
var import_openBoardsService = require("./lib/class/openBoardsService");
var import_station = require("./lib/class/station");
var import_library = require("./lib/tools/library");
var import_obsoleteTrees = require("./lib/tools/obsoleteTrees");
const OBJECTS_WARN_LIMIT_MIN = 5e3;
const NEARBY_DEFAULT_RADIUS = 1e3;
const OBJECT_TYPES_BELOW_AN_ENTRY = ["state", "channel", "folder", "device"];
const NEARBY_DEFAULT_RESULTS = 20;
class PublicTransport extends utils.Adapter {
  library;
  unload = false;
  hService;
  mService;
  eService;
  tService;
  oService;
  activeService;
  depRequest;
  journeysRequest;
  stationRequest;
  departurePolling;
  journeyPolling;
  /**
   * Creates an instance of the adapter.
   *
   * @param options The adapter options
   */
  constructor(options = {}) {
    super({
      ...options,
      name: "public-transport",
      useFormatDate: true
    });
    this.library = new import_library.Library(this);
    this.on("ready", this.onReady.bind(this));
    this.on("message", this.onMessage.bind(this));
    this.on("unload", this.onUnload.bind(this));
  }
  /**
   * Gibt die Instanz des aktiven Transport-Service zurück.
   *
   * @returns Die Instanz des aktiven Transport-Service
   */
  getActiveService() {
    if (!this.activeService) {
      throw new Error("Transport service has not been initialized.");
    }
    return this.activeService;
  }
  /**
   * Holt Stationsinformationen für alle aktivierten Stationen.
   */
  async fetchStationInformation() {
    if (!this.getActiveService()) {
      return;
    }
    if (!this.config.stationConfig || this.config.stationConfig.length === 0) {
      this.log.debug(
        "No stations found in configuration for station info queries. Please configure in Admin UI."
      );
      return;
    }
    const enabledStations = this.config.stationConfig.filter((station) => station.enabled);
    if (enabledStations.length === 0) {
      this.log.debug("No enabled stations found. Please enable at least one station.");
      return;
    }
    this.log.info(`${enabledStations.length} active station(s) found:`);
    for (const station of enabledStations) {
      if (this.unload) {
        return;
      }
      if (station.id) {
        this.log.info(`Querying info for: ${station.customName || station.name} (${station.id})...`);
        const stationData = await this.stationRequest.getStation(
          station.id,
          this.getActiveService(),
          void 0,
          station.client_profile
        );
        await this.stationRequest.writeStationData(
          `${this.namespace}.Stations.${station.id}.info`,
          stationData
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
  async applyObjectsWarnLimit() {
    const warnLimit = this.config.objectsWarnLimit;
    if (typeof warnLimit !== "number" || warnLimit < OBJECTS_WARN_LIMIT_MIN) {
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
      this.log.warn(`Could not apply objectsWarnLimit. Error message: ${error.message}`);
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
  async removeDisabledOptionalTrees() {
    const entries = [];
    for (const station of this.config.stationConfig ?? []) {
      if (!station.id || station.enabled === false) {
        continue;
      }
      entries.push({
        base: (0, import_obsoleteTrees.optionalTreeBase)(this.namespace, "station", station.id, (id) => this.library.cleandp(id)),
        kind: "station",
        detail: station.createDetailDatapoints === true,
        nspanel: station.nspanel === true,
        removeDetail: station.removeDetailDatapoints === true,
        removeNspanel: station.removeNspanelDatapoints === true
      });
    }
    for (const journey of this.config.journeyConfig ?? []) {
      if (!journey.id || journey.enabled === false) {
        continue;
      }
      entries.push({
        base: (0, import_obsoleteTrees.optionalTreeBase)(this.namespace, "journey", journey.id, (id) => this.library.cleandp(id)),
        kind: "journey",
        detail: journey.createDetailDatapoints === true,
        nspanel: journey.nspanel === true,
        removeDetail: journey.removeDetailDatapoints === true,
        removeNspanel: journey.removeNspanelDatapoints === true
      });
    }
    for (const entry of entries) {
      if ((entry.detail || !entry.removeDetail) && (entry.nspanel || !entry.removeNspanel)) {
        continue;
      }
      const ids = /* @__PURE__ */ new Set();
      let readFailed = false;
      for (const type of OBJECT_TYPES_BELOW_AN_ENTRY) {
        try {
          const objects = await this.getForeignObjectsAsync(`${entry.base}.*`, type);
          for (const id of Object.keys(objects)) {
            ids.add(id);
          }
        } catch (err) {
          this.log.warn(`Could not read the ${type} objects below ${entry.base}: ${err.message}`);
          readFailed = true;
        }
      }
      if (readFailed) {
        continue;
      }
      const obsolete = (0, import_obsoleteTrees.obsoleteOptionalIds)([...ids], entry);
      if (!obsolete.length) {
        continue;
      }
      let removed = 0;
      for (const id of obsolete) {
        try {
          await this.delForeignObjectAsync(id, { recursive: true });
          removed++;
        } catch (err) {
          this.log.warn(`Could not remove ${id}: ${err.message}`);
        }
      }
      const switchedOff = [!entry.detail ? "detail data points" : "", !entry.nspanel ? "NSPanel channel" : ""].filter((text) => text).join(" and ");
      this.log.info(
        `Removed ${removed} obsolete data point group(s) below ${entry.base} (${switchedOff} switched off)`
      );
    }
  }
  async onReady() {
    await this.library.init();
    await this.removeDisabledOptionalTrees();
    const states = await this.getStatesAsync("*");
    await this.library.initStates(states);
    await this.applyObjectsWarnLimit();
    const serviceType = this.config.serviceType || "hafas";
    const clientName = `${this.config.clientName || "iobroker-public-transport"}-${Math.floor(Math.random() * 1001)}`;
    if (serviceType === "vendo") {
      this.log.error(
        'The "Vendo - Deutsche Bahn" client has been removed in version 1.4.0 because its endpoint is blocked (OPS_BLOCKED). Please open the instance settings and select another service, for example "MOTIS - Transitous (DE & Europa)".'
      );
      return;
    }
    try {
      if (serviceType === "efa") {
        const efaNetwork = this.config.profile || "";
        this.eService = new import_efaService.EfaService(this, clientName, efaNetwork);
        this.eService.init();
        this.activeService = this.eService;
        this.log.info(`EFA client initialized with network: ${efaNetwork}`);
      } else if (serviceType === "trias") {
        const triasNetwork = this.config.profile || "";
        this.tService = new import_triasService.TriasService(this, clientName, triasNetwork, this.config.triasRequestorRef || "");
        this.tService.init();
        this.activeService = this.tService;
        this.log.info(`TRIAS client initialized with network: ${triasNetwork}`);
      } else if (serviceType === "openboards") {
        const openBoardsProfile = this.config.profile || "";
        this.oService = new import_openBoardsService.OpenBoardsService(
          this,
          clientName,
          openBoardsProfile,
          this.config.dbClientId || "",
          this.config.dbApiKey || ""
        );
        this.oService.init();
        this.activeService = this.oService;
        this.log.info(`DB OpenBoards client initialized with profile: ${openBoardsProfile}`);
      } else if (serviceType === "motis") {
        this.mService = new import_motisService.MotisService(this, clientName);
        this.mService.init();
        this.activeService = this.mService;
        this.log.info(`MOTIS client (Transitous) initialized with ClientName: ${clientName}`);
      } else {
        const profileName = this.config.profile || "";
        this.hService = new import_hafasService.HafasService(this, clientName, profileName);
        this.hService.init();
        this.activeService = this.hService;
        this.log.info(`HAFAS client initialized with profile: ${profileName}`);
      }
    } catch (error) {
      this.log.error(
        `Transport service (client) could not be initialized. Error message: ${error.message}`
      );
      return;
    }
    this.depRequest = new import_departure.DepartureRequest(this);
    this.stationRequest = new import_station.StationRequest(this);
    this.journeysRequest = new import_journeys.JourneysRequest(this);
    this.departurePolling = new import_departurePolling.DeparturePolling(this);
    this.journeyPolling = new import_journeyPolling.JourneyPolling(this);
    const pollInterval = Math.max(5, this.config.pollInterval || 5);
    try {
      await this.departurePolling.startDepartures(pollInterval);
    } catch (err) {
      this.log.error(`Query for departures failed. Error message: ${err.message}`);
    }
    if (!this.getActiveService().supportsJourneys()) {
      const configuredJourneys = (this.config.journeyConfig ?? []).filter((journey) => journey.enabled).length;
      if (configuredJourneys > 0) {
        this.log.warn(
          `The selected service provides departure boards only - ${configuredJourneys} configured journey(s) will not be queried. Please select another service for journeys.`
        );
      }
    } else {
      try {
        await this.journeyPolling.startJourneys(pollInterval);
      } catch (err) {
        this.log.error(`Error querying journeys: ${err.message}`);
      }
    }
    try {
      await this.fetchStationInformation();
    } catch (err) {
      this.log.error(`Error querying stations. Error message: ${err.message}`);
    }
  }
  /**
   * Is called when adapter shuts down - callback has to be called under any circumstances!
   *
   * @param callback Function to be called when unload is complete
   */
  onUnload(callback) {
    try {
      this.unload = true;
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
  formatLocationForUi(location) {
    const asStop = location;
    const asLocation = location;
    const latitude = asStop.location?.latitude ?? asLocation.latitude;
    const longitude = asStop.location?.longitude ?? asLocation.longitude;
    return {
      id: location.id,
      name: location.name,
      type: location.type,
      location: latitude !== void 0 && longitude !== void 0 ? { latitude, longitude } : void 0,
      products: location.products,
      distance: location.distance,
      service: this.config.serviceType || "unknown",
      profile: this.config.profile || "unknown"
    };
  }
  async onMessage(obj) {
    if (typeof obj !== "object" || !obj.command) {
      return;
    }
    if (obj.command === "getObjectsWarnLimit") {
      let value = null;
      try {
        const state = await this.getForeignStateAsync(`system.adapter.${this.namespace}.objectsWarnLimit`);
        value = typeof state?.val === "number" ? state.val : null;
      } catch (error) {
        this.log.warn(`Could not read objectsWarnLimit. Error message: ${error.message}`);
      }
      if (obj.callback) {
        this.sendTo(obj.from, obj.command, { objectsWarnLimit: value }, obj.callback);
      }
      return;
    }
    if (obj.command === "getSystemLocation") {
      let coords = null;
      try {
        const config = await this.getForeignObjectAsync("system.config");
        const latitude = Number(config?.common?.latitude);
        const longitude = Number(config?.common?.longitude);
        if (Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude !== 0 || longitude !== 0)) {
          coords = { latitude, longitude };
        }
      } catch (error) {
        this.log.warn(`Could not read system location. Error message: ${error.message}`);
      }
      if (obj.callback) {
        this.sendTo(obj.from, obj.command, coords, obj.callback);
      }
      return;
    }
    if (obj.message) {
      if (obj.command === "nearby") {
        try {
          const message = obj.message;
          const latitude = Number(message.latitude);
          const longitude = Number(message.longitude);
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
            if (obj.callback) {
              this.sendTo(obj.from, obj.command, { error: "Invalid coordinates" }, obj.callback);
            }
            return;
          }
          if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
            if (obj.callback) {
              this.sendTo(obj.from, obj.command, { error: "Coordinates out of range" }, obj.callback);
            }
            return;
          }
          const radius = Number(message.radius);
          const results = Number(message.results);
          const options = {
            distance: Number.isFinite(radius) && radius > 0 ? radius : NEARBY_DEFAULT_RADIUS,
            results: Number.isFinite(results) && results > 0 ? results : NEARBY_DEFAULT_RESULTS
          };
          const found = await this.getActiveService().getNearby(latitude, longitude, options);
          if (obj.callback) {
            this.sendTo(
              obj.from,
              obj.command,
              found.map((entry) => this.formatLocationForUi(entry)),
              obj.callback
            );
          }
        } catch (error) {
          this.log.error(`Nearby search failed. Error message: ${error.message}`);
          if (obj.callback) {
            this.sendTo(obj.from, obj.command, { error: error.message }, obj.callback);
          }
        }
        return;
      }
      if (obj.command === "location") {
        try {
          const message = obj.message;
          const query = message.query;
          if (!query || query.length < 2) {
            if (obj.callback) {
              this.sendTo(obj.from, obj.command, { error: "Query too short" }, obj.callback);
            }
            return;
          }
          const results = await this.getActiveService().getLocations(query, { results: 20 });
          const stations = results.map((location) => this.formatLocationForUi(location));
          if (obj.callback) {
            this.sendTo(obj.from, obj.command, stations, obj.callback);
          }
        } catch (error) {
          this.log.error(`Location search failed. Error message: ${error.message}`);
          if (obj.callback) {
            this.sendTo(obj.from, obj.command, { error: error.message }, obj.callback);
          }
        }
      }
    }
  }
}
if (require.main !== module) {
  module.exports = (options) => new PublicTransport(options);
} else {
  (() => new PublicTransport())();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PublicTransport
});
//# sourceMappingURL=main.js.map
