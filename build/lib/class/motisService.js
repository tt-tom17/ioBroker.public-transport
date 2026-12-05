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
var motisService_exports = {};
__export(motisService_exports, {
  MotisService: () => MotisService
});
module.exports = __toCommonJS(motisService_exports);
var import_motis_fptf_client = require("@motis-project/motis-fptf-client");
var import_compat = require("@motis-project/motis-fptf-client/p/compat/index.js");
var import_throttle = require("@motis-project/motis-fptf-client/throttle.js");
var import_baseTransportService = require("./baseTransportService");
const MOTIS_DEFAULT_NEARBY_RADIUS = 1e3;
const METERS_PER_DEGREE_LAT = 111320;
class MotisService extends import_baseTransportService.BaseTransportService {
  get serviceName() {
    return "MOTIS";
  }
  createClient() {
    const profile = { ...import_compat.profile, enrichStations: false };
    this.setProfileProducts(profile);
    const client = (0, import_motis_fptf_client.createClient)((0, import_throttle.withThrottling)(profile), this.clientName);
    return { ...client, nearby: (location, options) => this.requestNearby(location, options) };
  }
  /**
   * Umkreissuche über die Haltestellenkarte (`GET /api/v1/map/stops`).
   *
   * ⚠️ **Warum nicht der Client?** `@motis-project/motis-fptf-client` bringt `nearby` nicht
   * mit: `format/nearby-req.js` ist ein Stub, der bedingungslos `NotImplemented` wirft
   * (gemessen am 04.12.2026 – der Aufruf scheitert, bevor eine Anfrage rausgeht).
   *
   * ⚠️ **Warum `map/stops` und nicht `reverse-geocode`?** `reverse-geocode` liefert eine
   * kleine, feste Trefferzahl ohne Umkreisangabe. `map/stops` nimmt eine Bounding-Box und
   * liefert alle Haltestellen darin – und war in der Messung vom 04.12.2026 **frei von dem
   * Fehler, der die Abfahrtsabfrage derselben Instanz trifft**: Bei `stoptimes` mit
   * `radius >= 300` mischt der Server neun Abfahrten zweier Haltestellen in Andorra in jede
   * Antwort (bis 1369 km entfernt), die Bounding-Box-Abfrage um dieselbe Station lieferte
   * dagegen 11 Treffer, davon 0 fremde.
   *
   * Die Box ist das umschließende Quadrat des Suchkreises; auf den Kreis zurückgeschnitten
   * (und sortiert) wird in {@link BaseTransportService.getNearby} über die Entfernung – die
   * Ecken des Quadrats liegen sonst bis zu 41 % weiter weg als der Radius erlaubt.
   *
   * @param location Suchmittelpunkt (hafas-client-Location mit Koordinaten)
   * @param options Abfrageoptionen; `distance` ist der Umkreis in Metern
   */
  async requestNearby(location, options) {
    var _a, _b;
    const { latitude, longitude } = location;
    if (typeof latitude !== "number" || typeof longitude !== "number") {
      throw new Error("MOTIS nearby search requires a location with latitude and longitude.");
    }
    const radius = (_a = options == null ? void 0 : options.distance) != null ? _a : MOTIS_DEFAULT_NEARBY_RADIUS;
    const dLat = radius / METERS_PER_DEGREE_LAT;
    const cos = Math.cos(latitude * Math.PI / 180);
    const dLon = radius / (METERS_PER_DEGREE_LAT * Math.max(0.01, Math.abs(cos)));
    const baseUrl = String((_b = import_compat.profile.baseUrl) != null ? _b : "").replace(/\/+$/, "");
    const url = `${baseUrl}/api/v1/map/stops?min=${latitude - dLat},${longitude - dLon}&max=${latitude + dLat},${longitude + dLon}`;
    const response = await fetch(url, {
      // Ohne eigenen User-Agent antwortet die Transitous-Instanz mit einer Klartextseite
      // statt JSON ("Generic user agent …") – am 04.12.2026 erlebt.
      headers: { Accept: "application/json", "User-Agent": this.clientName }
    });
    if (!response.ok) {
      const error = new Error(
        `MOTIS nearby request failed: ${response.status} ${response.statusText}`
      );
      error.isCausedByServer = response.status >= 500;
      throw error;
    }
    const stops = await response.json();
    if (!Array.isArray(stops)) {
      throw new Error("MOTIS nearby request returned an unexpected payload.");
    }
    return stops.filter((stop) => stop.stopId && typeof stop.lat === "number" && typeof stop.lon === "number").map(
      (stop) => ({
        type: "stop",
        id: stop.stopId,
        name: stop.name,
        location: {
          type: "location",
          latitude: stop.lat,
          longitude: stop.lon
        }
      })
    );
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  MotisService
});
//# sourceMappingURL=motisService.js.map
