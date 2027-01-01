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
var triasMapper_exports = {};
__export(triasMapper_exports, {
  delayInSeconds: () => delayInSeconds,
  durationInMinutes: () => durationInMinutes,
  isEmptyResult: () => isEmptyResult,
  mapJourney: () => mapJourney,
  mapLeg: () => mapLeg,
  mapLine: () => mapLine,
  mapLocation: () => mapLocation,
  mapProduct: () => mapProduct,
  mapRemarks: () => mapRemarks,
  mapStop: () => mapStop,
  mapStopEvent: () => mapStopEvent,
  ptModesForProducts: () => ptModesForProducts,
  readError: () => readError,
  textOf: () => textOf,
  tripStartTime: () => tripStartTime
});
module.exports = __toCommonJS(triasMapper_exports);
const PT_MODE_MAP = {
  air: { product: "aircraft", mode: "aircraft" },
  bus: { product: "bus", mode: "bus" },
  trolleyBus: { product: "bus", mode: "bus" },
  tram: { product: "tram", mode: "train" },
  coach: { product: "bus", mode: "bus" },
  rail: { product: "regional", mode: "train" },
  intercityRail: { product: "national", mode: "train" },
  urbanRail: { product: "suburban", mode: "train" },
  metro: { product: "subway", mode: "train" },
  water: { product: "ferry", mode: "watercraft" },
  cableway: { product: "cableCar", mode: "gondola" },
  funicular: { product: "cableCar", mode: "gondola" },
  // Der Adapter kennt kein eigenes Taxi-Produkt; Anruf-Sammeltaxis laufen deshalb unter Bus,
  // behalten aber die FPTF-Verkehrsmittelart `taxi`.
  taxi: { product: "bus", mode: "taxi" }
};
const SUBMODE_OVERRIDES = {
  // RailSubmodeEnumeration
  highSpeedRail: { product: "national", mode: "train" },
  suburbanRailway: { product: "suburban", mode: "train" },
  longDistance: { product: "national", mode: "train" },
  international: { product: "national", mode: "train" },
  sleeperRailService: { product: "national", mode: "train" },
  nightRail: { product: "national", mode: "train" },
  carTransportRailService: { product: "national", mode: "train" },
  crossCountryRail: { product: "national", mode: "train" },
  replacementRailService: { product: "bus", mode: "bus" },
  rackAndPinionRailway: { product: "cableCar", mode: "gondola" },
  // MetroSubmodeEnumeration: `urbanRailway` ist die S-Bahn, nicht die U-Bahn.
  urbanRailway: { product: "suburban", mode: "train" },
  // AirSubmodeEnumeration: Ein Kanalschiff ist trotz Einordnung unter `air` kein Flug.
  canalBarge: { product: "ferry", mode: "watercraft" }
};
const SUBMODE_FIELDS = [
  "RailSubmode",
  "BusSubmode",
  "TramSubmode",
  "MetroSubmode",
  "WaterSubmode",
  "AirSubmode",
  "CoachSubmode",
  "FunicularSubmode",
  "TelecabinSubmode",
  "TaxiSubmode"
];
const UNSPECIFIC_MODES = /* @__PURE__ */ new Set(["unknown", "undefined", "all", "undefinedFunicular"]);
function textOf(text) {
  if (typeof text === "string") {
    return text.trim() || void 0;
  }
  const value = text?.Text;
  return typeof value === "string" && value.trim() ? value.trim() : void 0;
}
function delayInSeconds(planned, estimated) {
  if (!planned || !estimated) {
    return void 0;
  }
  const from = Date.parse(planned);
  const to = Date.parse(estimated);
  if (Number.isNaN(from) || Number.isNaN(to)) {
    return void 0;
  }
  return Math.round((to - from) / 1e3);
}
function durationInMinutes(duration) {
  if (!duration) {
    return void 0;
  }
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration.trim());
  if (!match) {
    return void 0;
  }
  const [, days, hours, minutes, seconds] = match;
  const total = Number(days ?? 0) * 1440 + Number(hours ?? 0) * 60 + Number(minutes ?? 0) + Number(seconds ?? 0) / 60;
  return total > 0 ? Math.round(total) : void 0;
}
function mapProduct(service) {
  const mode = service?.ServiceSection?.Mode;
  if (!mode) {
    return void 0;
  }
  for (const field of SUBMODE_FIELDS) {
    const value = mode[field];
    if (typeof value === "string" && !UNSPECIFIC_MODES.has(value)) {
      const override = SUBMODE_OVERRIDES[value];
      if (override) {
        return override;
      }
      break;
    }
  }
  const ptMode = mode.PtMode;
  return ptMode && !UNSPECIFIC_MODES.has(ptMode) ? PT_MODE_MAP[ptMode] : void 0;
}
function mapLine(service) {
  if (!service) {
    return void 0;
  }
  const section = service.ServiceSection;
  const mapping = mapProduct(service);
  const name = textOf(section?.PublishedLineName) ?? textOf(section?.Mode?.Name);
  return {
    type: "line",
    id: section?.LineRef,
    name,
    product: mapping?.product,
    mode: mapping?.mode,
    operator: section?.OperatorRef ? { type: "operator", id: section.OperatorRef, name: section.OperatorRef } : void 0
  };
}
function mapStop(call) {
  const id = call?.StopPointRef;
  const name = textOf(call?.StopPointName) ?? textOf(call?.LocationName);
  if (!id && !name) {
    return void 0;
  }
  return { type: "stop", id, name };
}
function mapLocation(result) {
  const stopPoint = result.Location?.StopPoint;
  const position = result.Location?.GeoPosition;
  const latitude = position?.Latitude !== void 0 ? Number(position.Latitude) : void 0;
  const longitude = position?.Longitude !== void 0 ? Number(position.Longitude) : void 0;
  const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
  const ort = textOf(result.Location?.LocationName);
  const halt = textOf(stopPoint?.StopPointName);
  const name = ort && halt && !halt.includes(ort) ? `${ort} ${halt}` : halt ?? ort;
  if (!stopPoint?.StopPointRef) {
    return {
      type: "location",
      name,
      latitude: hasCoordinates ? latitude : void 0,
      longitude: hasCoordinates ? longitude : void 0
    };
  }
  return {
    type: "stop",
    id: stopPoint.StopPointRef,
    name,
    location: hasCoordinates ? { type: "location", latitude, longitude } : void 0
  };
}
function mapRemarks(attributes) {
  const hints = (attributes ?? []).map((attribute) => ({ text: textOf(attribute.Text), code: attribute.Code })).filter((hint) => Boolean(hint.text)).map((hint) => ({ type: "hint", code: hint.code, text: hint.text }));
  return hints.length > 0 ? hints : void 0;
}
function isCancelled(service) {
  if (service?.Cancelled === void 0) {
    return void 0;
  }
  return String(service.Cancelled).toLowerCase() === "true";
}
function mapStopEvent(result, arrival = false) {
  const call = result.StopEvent?.ThisCall?.CallAtStop;
  const service = result.StopEvent?.Service;
  const times = arrival ? call?.ServiceArrival : call?.ServiceDeparture;
  const planned = times?.TimetabledTime;
  const estimated = times?.EstimatedTime;
  const plannedPlatform = textOf(call?.PlannedBay);
  const platform = textOf(call?.EstimatedBay) ?? plannedPlatform;
  return {
    // `JourneyRef` ist die Fahrtkennung des Verbunds und über Polls hinweg stabil. Fehlt
    // sie, wird wie im EFA-Backend aus Linie und Sollzeit ein Ersatz gebildet.
    tripId: service?.JourneyRef ?? `${service?.ServiceSection?.LineRef ?? "trip"}#${planned ?? ""}`,
    direction: textOf(service?.DestinationText),
    line: mapLine(service),
    stop: mapStop(call),
    when: estimated ?? planned,
    plannedWhen: planned,
    delay: delayInSeconds(planned, estimated),
    platform,
    plannedPlatform,
    cancelled: isCancelled(service),
    remarks: mapRemarks(service?.Attribute),
    origin: service?.OriginText ? { type: "stop", id: service.OriginStopPointRef, name: textOf(service.OriginText) } : void 0,
    destination: service?.DestinationText ? {
      type: "stop",
      id: service.DestinationStopPointRef,
      name: textOf(service.DestinationText)
    } : void 0
  };
}
function mapLeg(leg) {
  if (leg.TimedLeg) {
    const timed = leg.TimedLeg;
    const board = timed.LegBoard;
    const alight = timed.LegAlight;
    const departurePlanned = board?.ServiceDeparture?.TimetabledTime;
    const departureEstimated = board?.ServiceDeparture?.EstimatedTime;
    const arrivalPlanned = alight?.ServiceArrival?.TimetabledTime;
    const arrivalEstimated = alight?.ServiceArrival?.EstimatedTime;
    const plannedDeparturePlatform = textOf(board?.PlannedBay);
    const plannedArrivalPlatform = textOf(alight?.PlannedBay);
    return {
      tripId: timed.Service?.JourneyRef,
      origin: mapStop(board),
      destination: mapStop(alight),
      departure: departureEstimated ?? departurePlanned,
      plannedDeparture: departurePlanned,
      departureDelay: delayInSeconds(departurePlanned, departureEstimated),
      departurePlatform: textOf(board?.EstimatedBay) ?? plannedDeparturePlatform,
      plannedDeparturePlatform,
      arrival: arrivalEstimated ?? arrivalPlanned,
      plannedArrival: arrivalPlanned,
      arrivalDelay: delayInSeconds(arrivalPlanned, arrivalEstimated),
      arrivalPlatform: textOf(alight?.EstimatedBay) ?? plannedArrivalPlatform,
      plannedArrivalPlatform,
      line: mapLine(timed.Service),
      direction: textOf(timed.Service?.DestinationText),
      cancelled: isCancelled(timed.Service),
      remarks: mapRemarks(timed.Service?.Attribute),
      stopovers: (timed.LegIntermediates ?? []).map((stop) => ({
        stop: mapStop(stop),
        arrival: stop.ServiceArrival?.EstimatedTime ?? stop.ServiceArrival?.TimetabledTime,
        plannedArrival: stop.ServiceArrival?.TimetabledTime,
        departure: stop.ServiceDeparture?.EstimatedTime ?? stop.ServiceDeparture?.TimetabledTime,
        plannedDeparture: stop.ServiceDeparture?.TimetabledTime
      })).filter((stopover) => stopover.stop)
    };
  }
  const continuous = leg.ContinuousLeg ?? leg.InterchangeLeg;
  if (!continuous) {
    return void 0;
  }
  const minutes = durationInMinutes(continuous.Duration);
  const start = continuous.LegStart;
  const end = continuous.LegEnd;
  const departure = continuous.TimeWindowStart ?? start?.ServiceDeparture?.TimetabledTime;
  const arrival = continuous.TimeWindowEnd ?? end?.ServiceArrival?.TimetabledTime;
  const length = Number(continuous.Length);
  return {
    origin: mapStop(start),
    destination: mapStop(end),
    departure,
    plannedDeparture: departure,
    arrival,
    plannedArrival: arrival,
    walking: true,
    // FPTF sieht die Weglänge in Metern für Fußwege vor; TRIAS liefert sie als `Length`.
    distance: Number.isFinite(length) ? length : void 0,
    public: false,
    remarks: minutes ? [{ type: "hint", text: `${minutes} min` }] : void 0
  };
}
function mapJourney(result) {
  const trip = result.Trip;
  const legs = (trip?.TripLeg ?? []).map(mapLeg).filter((leg) => Boolean(leg));
  const erster = legs[0];
  if (erster && !erster.departure && trip?.StartTime) {
    erster.departure = trip.StartTime;
    erster.plannedDeparture ??= trip.StartTime;
  }
  const letzter = legs[legs.length - 1];
  if (letzter && !letzter.arrival && trip?.EndTime) {
    letzter.arrival = trip.EndTime;
    letzter.plannedArrival ??= trip.EndTime;
  }
  return {
    type: "journey",
    refreshToken: trip?.TripId ?? result.ResultId,
    legs
  };
}
function tripStartTime(result) {
  const start = result.Trip?.StartTime;
  const zeit = start ? new Date(start).getTime() : Number.NaN;
  return Number.isFinite(zeit) ? zeit : void 0;
}
function readError(messages) {
  const relevant = (messages ?? []).filter((message) => message.Code !== void 0 || textOf(message.Text));
  if (relevant.length === 0) {
    return void 0;
  }
  return relevant.map((message) => `${message.Code ?? "?"}: ${textOf(message.Text) ?? "unknown error"}`).join(" | ");
}
const EMPTY_RESULT_CODES = /* @__PURE__ */ new Set(["-100", "-4000", "-4030", "-8014", "-8020"]);
function isEmptyResult(messages) {
  const relevant = (messages ?? []).filter((message) => message.Code !== void 0 || textOf(message.Text));
  return relevant.length > 0 && relevant.every((message) => EMPTY_RESULT_CODES.has(String(message.Code)));
}
const SUBMODE_BY_MODE = {
  rail: [
    "highSpeedRail",
    "suburbanRailway",
    "longDistance",
    "international",
    "sleeperRailService",
    "nightRail",
    "carTransportRailService",
    "crossCountryRail",
    "replacementRailService",
    "rackAndPinionRailway"
  ],
  metro: ["urbanRailway"],
  air: ["canalBarge"]
};
function ptModesForProducts(products) {
  const entries = Object.entries(products ?? {});
  const wanted = new Set(entries.filter(([, enabled]) => enabled).map(([id]) => id));
  if (wanted.size === 0) {
    return void 0;
  }
  const modes = /* @__PURE__ */ new Set();
  for (const [ptMode, mapping] of Object.entries(PT_MODE_MAP)) {
    if (wanted.has(mapping.product)) {
      modes.add(ptMode);
    }
  }
  for (const [ptMode, submodes] of Object.entries(SUBMODE_BY_MODE)) {
    if (submodes.some((submode) => wanted.has(SUBMODE_OVERRIDES[submode].product))) {
      modes.add(ptMode);
    }
  }
  return modes.size > 0 && modes.size < Object.keys(PT_MODE_MAP).length ? [...modes] : void 0;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  delayInSeconds,
  durationInMinutes,
  isEmptyResult,
  mapJourney,
  mapLeg,
  mapLine,
  mapLocation,
  mapProduct,
  mapRemarks,
  mapStop,
  mapStopEvent,
  ptModesForProducts,
  readError,
  textOf,
  tripStartTime
});
//# sourceMappingURL=triasMapper.js.map
