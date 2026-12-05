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
var geo_exports = {};
__export(geo_exports, {
  haversineMeters: () => haversineMeters,
  withDistances: () => withDistances
});
module.exports = __toCommonJS(geo_exports);
const EARTH_RADIUS_M = 63710088e-1;
function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (degrees) => degrees * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a))));
}
function coordsOf(item) {
  var _a, _b, _c, _d;
  const lat = (_b = item.latitude) != null ? _b : (_a = item.location) == null ? void 0 : _a.latitude;
  const lon = (_d = item.longitude) != null ? _d : (_c = item.location) == null ? void 0 : _c.longitude;
  return typeof lat === "number" && typeof lon === "number" ? { lat, lon } : void 0;
}
function withDistances(items, latitude, longitude, maxDistance) {
  const enriched = items.map((item) => {
    if (item.distance !== void 0) {
      return item;
    }
    const coords = coordsOf(item);
    if (!coords) {
      return item;
    }
    return { ...item, distance: haversineMeters(latitude, longitude, coords.lat, coords.lon) };
  });
  const limited = typeof maxDistance === "number" ? enriched.filter((item) => item.distance === void 0 || item.distance <= maxDistance) : enriched;
  return limited.sort((a, b) => {
    var _a, _b;
    return ((_a = a.distance) != null ? _a : Number.MAX_SAFE_INTEGER) - ((_b = b.distance) != null ? _b : Number.MAX_SAFE_INTEGER);
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  haversineMeters,
  withDistances
});
//# sourceMappingURL=geo.js.map
