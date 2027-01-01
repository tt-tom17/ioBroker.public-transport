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
var efaMapper_exports = {};
__export(efaMapper_exports, {
  mapJourney: () => mapJourney,
  mapLine: () => mapLine,
  mapLocation: () => mapLocation,
  mapRemarks: () => mapRemarks,
  mapStopEvent: () => mapStopEvent,
  mapStopovers: () => mapStopovers
});
module.exports = __toCommonJS(efaMapper_exports);
const MOT_MAP = {
  0: { product: "national", mode: "train" },
  // Zug (Fernverkehr)
  1: { product: "suburban", mode: "train" },
  // S-Bahn
  2: { product: "subway", mode: "train" },
  // U-Bahn
  3: { product: "tram", mode: "train" },
  // Stadtbahn
  4: { product: "tram", mode: "train" },
  // Straßenbahn
  5: { product: "bus", mode: "bus" },
  // Stadtbus
  6: { product: "bus", mode: "bus" },
  // Regionalbus
  7: { product: "bus", mode: "bus" },
  // Schnellbus
  8: { product: "cableCar", mode: "gondola" },
  // Seil-/Zahnradbahn ('cableCar' = Schlüssel der Admin-UI)
  9: { product: "ferry", mode: "watercraft" },
  // Schiff/Fähre
  10: { product: "bus", mode: "bus" },
  // AST/Rufbus
  11: { product: "tram", mode: "train" },
  // Sonstige (u. a. Schwebebahn)
  12: { product: "aircraft", mode: "aircraft" },
  // Flugzeug
  13: { product: "regional", mode: "train" },
  // Regionalzug
  14: { product: "regional", mode: "train" },
  // Regionalzug
  15: { product: "national", mode: "train" },
  // Fernzug
  16: { product: "regional", mode: "train" },
  // "Zug" (Sammelklasse, siehe Hinweis oben)
  17: { product: "bus", mode: "bus" },
  // Schienenersatzverkehr
  18: { product: "regional", mode: "train" },
  // Zug
  19: { product: "bus", mode: "bus" }
  // Bürgerbus
};
const MOT_FOOTPATH = 99;
function isFootpath(transportation) {
  return !transportation?.product || transportation.product.class === MOT_FOOTPATH;
}
const CANCELLED_STATUS = /* @__PURE__ */ new Set(["TRIP_CANCELLED", "DEPARTURE_CANCELLED", "ARRIVAL_CANCELLED"]);
function delayInSeconds(planned, estimated) {
  if (!planned || !estimated) {
    return void 0;
  }
  const diff = Date.parse(estimated) - Date.parse(planned);
  return Number.isFinite(diff) ? Math.round(diff / 1e3) : void 0;
}
function toLocation(coord) {
  if (!coord || coord.length < 2 || !Number.isFinite(coord[0]) || !Number.isFinite(coord[1])) {
    return void 0;
  }
  return { type: "location", latitude: coord[0], longitude: coord[1] };
}
function toProducts(productClasses) {
  if (!productClasses?.length) {
    return void 0;
  }
  const products = {};
  for (const mot of productClasses) {
    const mapped = MOT_MAP[mot];
    if (mapped) {
      products[mapped.product] = true;
    }
  }
  return Object.keys(products).length > 0 ? products : void 0;
}
function mapLocation(location) {
  if (!location) {
    return { type: "location" };
  }
  const coords = toLocation(location.coord);
  if (location.type === "stop" || location.type === "platform") {
    const parent = location.type === "platform" && location.parent?.type === "stop" ? location.parent : void 0;
    const stop = {
      type: "stop",
      id: location.id,
      name: location.name ?? location.disassembledName,
      location: coords,
      products: toProducts(
        location.productClasses ?? parent?.productClasses ?? location.assignedStops?.[0]?.productClasses
      ),
      station: parent ? { type: "station", id: parent.id, name: parent.name } : void 0
    };
    return stop;
  }
  return {
    type: "location",
    id: location.id,
    name: location.name,
    poi: location.type === "poi" || void 0,
    address: location.type === "address" ? location.name : void 0,
    latitude: coords?.latitude,
    longitude: coords?.longitude
  };
}
function mapLine(transportation) {
  if (!transportation) {
    return void 0;
  }
  const mapped = transportation.product?.class !== void 0 ? MOT_MAP[transportation.product.class] : void 0;
  const operatorName = transportation.operator?.name;
  const line = {
    type: "line",
    id: transportation.id,
    name: transportation.disassembledName ?? transportation.number ?? transportation.name,
    fahrtNr: transportation.properties?.trainNumber ?? transportation.properties?.tripCode?.toString(),
    product: mapped?.product ?? transportation.product?.name,
    mode: mapped?.mode,
    operator: operatorName ? { type: "operator", id: transportation.operator?.code ?? operatorName, name: operatorName } : void 0,
    public: true
  };
  return line;
}
function mapRemarks(infos, hints) {
  const remarks = [];
  for (const info of infos ?? []) {
    const text = info.content?.trim() || info.subtitle?.trim() || info.title?.trim();
    if (text) {
      remarks.push({ type: "status", code: info.type, summary: info.title, text });
    }
  }
  for (const hint of hints ?? []) {
    const text = hint.content?.trim();
    if (text) {
      remarks.push({ type: "hint", code: hint.infoType, text });
    }
  }
  return remarks.length > 0 ? remarks : void 0;
}
function isCancelled(isCancelled2, realtimeStatus) {
  if (isCancelled2 === true) {
    return true;
  }
  if (realtimeStatus?.some((status) => CANCELLED_STATUS.has(status))) {
    return true;
  }
  return void 0;
}
function mapStopEvent(event, arrival = false) {
  const planned = arrival ? event.arrivalTimePlanned ?? event.location?.arrivalTimePlanned : event.departureTimePlanned ?? event.location?.departureTimePlanned;
  const estimated = arrival ? event.arrivalTimeEstimated ?? event.location?.arrivalTimeEstimated : event.departureTimeEstimated ?? event.location?.departureTimeEstimated;
  const platform = event.location?.properties?.platform ?? event.location?.properties?.platformName;
  const plannedPlatform = event.location?.properties?.plannedPlatformName;
  return {
    // FPTF verlangt eine tripId. EFA hat keine eigene ID je Halt, deshalb aus Fahrt und
    // Soll-Zeit zusammengesetzt – innerhalb einer Antwort eindeutig und stabil über Polls.
    tripId: `${event.transportation?.id ?? event.transportation?.name ?? "trip"}#${planned ?? ""}`,
    direction: event.transportation?.destination?.name,
    line: mapLine(event.transportation),
    stop: mapLocation(event.location),
    when: estimated ?? planned,
    plannedWhen: planned,
    delay: delayInSeconds(planned, estimated),
    platform,
    plannedPlatform: plannedPlatform ?? platform,
    cancelled: isCancelled(event.isCancelled, event.realtimeStatus),
    remarks: mapRemarks(event.infos, event.hints),
    origin: event.transportation?.origin ? mapLocation(event.transportation.origin) : void 0,
    destination: event.transportation?.destination ? mapLocation(event.transportation.destination) : void 0
  };
}
function mapStopovers(stopSequence) {
  if (!stopSequence?.length) {
    return void 0;
  }
  return stopSequence.map((stop) => ({
    stop: mapLocation(stop),
    departure: stop.departureTimeEstimated ?? stop.departureTimePlanned,
    plannedDeparture: stop.departureTimePlanned,
    departureDelay: delayInSeconds(stop.departureTimePlanned, stop.departureTimeEstimated),
    departurePlatform: stop.properties?.platform,
    plannedDeparturePlatform: stop.properties?.plannedPlatformName ?? stop.properties?.platform,
    arrival: stop.arrivalTimeEstimated ?? stop.arrivalTimePlanned,
    plannedArrival: stop.arrivalTimePlanned,
    arrivalDelay: delayInSeconds(stop.arrivalTimePlanned, stop.arrivalTimeEstimated),
    arrivalPlatform: stop.properties?.platform,
    plannedArrivalPlatform: stop.properties?.plannedPlatformName ?? stop.properties?.platform
  }));
}
function mapLeg(leg) {
  const walking = isFootpath(leg.transportation);
  return {
    origin: mapLocation(leg.origin),
    destination: mapLocation(leg.destination),
    departure: leg.origin?.departureTimeEstimated ?? leg.origin?.departureTimePlanned,
    plannedDeparture: leg.origin?.departureTimePlanned,
    departureDelay: delayInSeconds(leg.origin?.departureTimePlanned, leg.origin?.departureTimeEstimated),
    departurePlatform: leg.origin?.properties?.platform,
    plannedDeparturePlatform: leg.origin?.properties?.plannedPlatformName ?? leg.origin?.properties?.platform,
    arrival: leg.destination?.arrivalTimeEstimated ?? leg.destination?.arrivalTimePlanned,
    plannedArrival: leg.destination?.arrivalTimePlanned,
    arrivalDelay: delayInSeconds(leg.destination?.arrivalTimePlanned, leg.destination?.arrivalTimeEstimated),
    arrivalPlatform: leg.destination?.properties?.platform,
    plannedArrivalPlatform: leg.destination?.properties?.plannedPlatformName ?? leg.destination?.properties?.platform,
    line: walking ? void 0 : mapLine(leg.transportation),
    direction: walking ? void 0 : leg.transportation?.destination?.name,
    stopovers: mapStopovers(leg.stopSequence),
    walking: walking || void 0,
    public: true,
    distance: leg.distance,
    cancelled: isCancelled(void 0, leg.realtimeStatus),
    remarks: mapRemarks(leg.infos, leg.hints)
  };
}
function buildWalkingLeg(from, to, duration) {
  const departure = from?.arrivalTimeEstimated ?? from?.arrivalTimePlanned;
  const arrival = to?.departureTimeEstimated ?? to?.departureTimePlanned;
  return {
    origin: mapLocation(from),
    destination: mapLocation(to),
    departure,
    plannedDeparture: from?.arrivalTimePlanned,
    arrival,
    plannedArrival: to?.departureTimePlanned,
    walking: true,
    public: true,
    // Sekunden aus footPathInfo; nur setzen, wenn EFA sie liefert.
    distance: void 0,
    line: void 0,
    remarks: duration ? [{ type: "hint", code: "footpath", text: `Transfer on foot: ${Math.round(duration / 60)} min` }] : void 0
  };
}
function mapJourney(journey) {
  const legs = [];
  const efaLegs = journey.legs ?? [];
  for (let i = 0; i < efaLegs.length; i++) {
    const leg = efaLegs[i];
    legs.push(mapLeg(leg));
    const next = efaLegs[i + 1];
    if (!next || leg.footPathInfoRedundant) {
      continue;
    }
    const after = leg.footPathInfo?.find((info) => info.position === "AFTER");
    const before = next.footPathInfo?.find((info) => info.position === "BEFORE");
    const transfer = after ?? before;
    if (transfer && !isFootpath(next.transportation)) {
      legs.push(buildWalkingLeg(leg.destination, next.origin, transfer.duration));
    }
  }
  return { type: "journey", legs };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  mapJourney,
  mapLine,
  mapLocation,
  mapRemarks,
  mapStopEvent,
  mapStopovers
});
//# sourceMappingURL=efaMapper.js.map
