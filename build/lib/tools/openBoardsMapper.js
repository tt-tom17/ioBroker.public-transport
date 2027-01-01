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
var openBoardsMapper_exports = {};
__export(openBoardsMapper_exports, {
  buildContext: () => buildContext,
  coupledJourneyIds: () => coupledJourneyIds,
  delayInSeconds: () => delayInSeconds,
  describeErrorBody: () => describeErrorBody,
  mapBoard: () => mapBoard,
  mapDeparture: () => mapDeparture,
  mapLine: () => mapLine,
  mapProduct: () => mapProduct,
  mergeCoupledDepartures: () => mergeCoupledDepartures,
  netexText: () => netexText,
  parseNetexStopPlaces: () => parseNetexStopPlaces,
  sortSearchResults: () => sortSearchResults,
  stopFromResponse: () => stopFromResponse,
  stopPlaceName: () => stopPlaceName
});
module.exports = __toCommonJS(openBoardsMapper_exports);
var import_fast_xml_parser = require("fast-xml-parser");
const TRANSPORT_TYPE_MAP = {
  HIGH_SPEED_TRAIN: { product: "nationalExpress", mode: "train" },
  INTERCITY_TRAIN: { product: "national", mode: "train" },
  INTER_REGIONAL_TRAIN: { product: "national", mode: "train" },
  REGIONAL_TRAIN: { product: "regional", mode: "train" },
  CITY_TRAIN: { product: "suburban", mode: "train" },
  SUBWAY: { product: "subway", mode: "train" },
  TRAM: { product: "tram", mode: "train" },
  BUS: { product: "bus", mode: "bus" },
  SHUTTLE: { product: "bus", mode: "bus" },
  FERRY: { product: "ferry", mode: "watercraft" },
  TAXI: { product: "taxi", mode: "taxi" }
};
const PREFERRED_LANGUAGE = "deu";
function mapProduct(transportType) {
  return transportType ? TRANSPORT_TYPE_MAP[transportType.toUpperCase()] : void 0;
}
function stopPlaceName(stopPlace) {
  const names = stopPlace?.localizedNames ?? [];
  const preferred = names.find((entry) => entry.language === PREFERRED_LANGUAGE) ?? names[0];
  return preferred?.name || void 0;
}
function messageText(message, short = false) {
  const descriptions = message.descriptions ?? [];
  const preferred = descriptions.find((entry) => entry.language === PREFERRED_LANGUAGE) ?? descriptions[0];
  if (!preferred) {
    return void 0;
  }
  return (short ? preferred.textShort || preferred.text : preferred.text || preferred.textShort) || void 0;
}
function buildContext(response) {
  const names = /* @__PURE__ */ new Map();
  for (const stopPlace of response.stopPlaces ?? []) {
    const name = stopPlaceName(stopPlace);
    if (stopPlace.evaNumber && name) {
      names.set(stopPlace.evaNumber, name);
    }
  }
  const operators = /* @__PURE__ */ new Map();
  for (const administration of response.administrations ?? []) {
    const name = administration.operatorName || administration.operatorCode;
    if (administration.administrationId && name) {
      operators.set(administration.administrationId, name);
    }
  }
  const remarks = /* @__PURE__ */ new Map();
  const messages = response.messages ?? {};
  const add = (list, build) => {
    for (const message of list ?? []) {
      const remark = typeof message.messageID === "number" ? build(message) : void 0;
      if (remark) {
        remarks.set(message.messageID, remark);
      }
    }
  };
  const hint = (message) => {
    const text = messageText(message);
    return text ? { type: "hint", code: message.code, text } : void 0;
  };
  const status = (message) => {
    const text = messageText(message);
    return text ? { type: "status", code: message.code, text } : void 0;
  };
  const warning = (message) => {
    const text = messageText(message);
    return text ? { type: "warning", summary: messageText(message, true), text } : void 0;
  };
  add(messages.attributes, hint);
  add(messages.notes, hint);
  add(messages.risCauseCodes, status);
  add(messages.disruptions, warning);
  return { names, operators, remarks };
}
function mapLine(transport, context) {
  const category = transport?.category ?? "";
  const number = transport?.journeyNumber !== void 0 && transport?.journeyNumber !== null ? String(transport.journeyNumber) : void 0;
  const mapping = mapProduct(transport?.type);
  const administrationId = transport?.administrationId;
  const operatorName = administrationId ? context.operators.get(administrationId) : void 0;
  return {
    type: "line",
    id: [administrationId, category, number].filter(Boolean).join(":") || void 0,
    name: transport?.line?.name || transport?.journeyDescription || `${category} ${number ?? ""}`.trim() || void 0,
    fahrtNr: number,
    product: mapping?.product,
    productName: category || void 0,
    mode: mapping?.mode,
    operator: administrationId ? { type: "operator", id: administrationId, name: operatorName ?? administrationId } : void 0
  };
}
function delayInSeconds(planned, actual) {
  if (!planned || !actual) {
    return void 0;
  }
  const plannedMs = Date.parse(planned);
  const actualMs = Date.parse(actual);
  if (!Number.isFinite(plannedMs) || !Number.isFinite(actualMs)) {
    return void 0;
  }
  return Math.round((actualMs - plannedMs) / 1e3);
}
function mapDeparture(departure, context) {
  const transport = departure.transport ?? departure.journeyInfo?.transportAtStart;
  const planned = departure.timeSchedule;
  const actual = departure.time ?? planned;
  const cancelled = departure.cancelled === true;
  const nameOf = (eva) => eva ? context.names.get(eva) ?? eva : void 0;
  let destinationEvas = (transport?.direction?.stopPlaces ?? []).map((entry) => entry.evaNumber).filter(Boolean);
  if (destinationEvas.length === 0 && departure.journeyInfo?.destination?.evaNumber) {
    destinationEvas = [departure.journeyInfo.destination.evaNumber];
  }
  const destinationNames = destinationEvas.map(nameOf).filter((name) => Boolean(name));
  const direction = destinationNames.length > 0 ? destinationNames.join(" / ") : void 0;
  const plannedPlatform = departure.platformSchedule?.name || void 0;
  const platform = departure.platform?.name || plannedPlatform;
  const remarks = (departure.messages ?? []).map((id) => context.remarks.get(id)).filter((remark) => remark !== void 0);
  const stopName = nameOf(departure.evaNumber);
  return {
    tripId: departure.journeyId ?? departure.departureId ?? departure.arrivalId ?? `${transport?.journeyDescription ?? "trip"}#${planned ?? ""}`,
    direction,
    line: mapLine(transport, context),
    stop: departure.evaNumber ? { type: "stop", id: departure.evaNumber, name: stopName } : void 0,
    when: cancelled ? void 0 : actual,
    plannedWhen: planned,
    delay: cancelled ? void 0 : delayInSeconds(planned, actual),
    platform,
    plannedPlatform,
    cancelled,
    remarks: remarks.length > 0 ? remarks : void 0,
    origin: departure.journeyInfo?.origin?.evaNumber ? {
      type: "stop",
      id: departure.journeyInfo.origin.evaNumber,
      name: nameOf(departure.journeyInfo.origin.evaNumber)
    } : void 0,
    destination: destinationEvas.length > 0 ? { type: "stop", id: destinationEvas[destinationEvas.length - 1], name: direction } : void 0
  };
}
function coupledJourneyIds(departure) {
  return (departure.travelsWith ?? []).map((entry) => entry.journeyID ?? entry.journeyId).filter((id) => Boolean(id));
}
function mergeCoupledDepartures(entries) {
  const result = [];
  const byTrip = /* @__PURE__ */ new Map();
  const joinUnique = (a, b) => {
    if (!a) {
      return b;
    }
    if (!b || a === b || a.split(" / ").includes(b)) {
      return a;
    }
    return `${a} / ${b}`;
  };
  for (const { departure, coupledWith } of entries) {
    const partner = coupledWith.map((id) => byTrip.get(id)).find((entry) => Boolean(entry));
    if (!partner) {
      const copy = { ...departure };
      result.push(copy);
      byTrip.set(departure.tripId, copy);
      continue;
    }
    partner.line = partner.line ? {
      ...partner.line,
      name: joinUnique(partner.line.name, departure.line?.name),
      fahrtNr: joinUnique(partner.line.fahrtNr, departure.line?.fahrtNr)
    } : departure.line;
    partner.direction = joinUnique(partner.direction, departure.direction);
    if (partner.cancelled && !departure.cancelled) {
      partner.when = departure.when;
      partner.delay = departure.delay;
      partner.platform = departure.platform;
      partner.plannedPlatform = departure.plannedPlatform;
    }
    partner.cancelled = Boolean(partner.cancelled) && Boolean(departure.cancelled);
    byTrip.set(departure.tripId, partner);
  }
  return result;
}
function mapBoard(response, evaNumber, arrival = false) {
  const context = buildContext(response);
  const list = (arrival ? response.arrivals : response.departures) ?? [];
  const entries = list.filter((entry) => !entry.evaNumber || entry.evaNumber === evaNumber).map((entry) => ({ departure: mapDeparture(entry, context), coupledWith: coupledJourneyIds(entry) })).sort((a, b) => {
    const timeA = Date.parse(a.departure.when ?? a.departure.plannedWhen ?? "");
    const timeB = Date.parse(b.departure.when ?? b.departure.plannedWhen ?? "");
    if (!Number.isFinite(timeA) || !Number.isFinite(timeB)) {
      return 0;
    }
    return timeA - timeB || (a.departure.line?.name ?? "").localeCompare(b.departure.line?.name ?? "");
  });
  return mergeCoupledDepartures(entries);
}
function stopFromResponse(response, evaNumber) {
  const stopPlace = (response.stopPlaces ?? []).find((entry) => entry.evaNumber === evaNumber);
  if (stopPlace) {
    return { type: "stop", id: evaNumber, name: stopPlaceName(stopPlace) ?? evaNumber };
  }
  return (response.meta?.consideredStopPlaces ?? []).includes(evaNumber) ? { type: "stop", id: evaNumber, name: evaNumber } : void 0;
}
const netexParser = new import_fast_xml_parser.XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
  isArray: (name) => ["SiteFrame", "StopPlace", "KeyValue"].includes(name)
});
function netexText(value) {
  if (value === void 0 || value === null) {
    return void 0;
  }
  if (typeof value !== "object") {
    const text = String(value).trim();
    return text || void 0;
  }
  return netexText(value["#text"]) ?? netexText(value.Text);
}
function parseNetexStopPlaces(xml) {
  const parsed = netexParser.parse(xml);
  const siteFrames = parsed.PublicationDelivery?.dataObjects?.CompositeFrame?.frames?.SiteFrame ?? [];
  const result = [];
  for (const frame of siteFrames) {
    for (const stopPlace of frame?.stopPlaces?.StopPlace ?? []) {
      const stop = mapNetexStopPlace(stopPlace);
      if (stop) {
        result.push(stop);
      }
    }
  }
  return result;
}
function mapNetexStopPlace(stopPlace) {
  const keys = /* @__PURE__ */ new Map();
  for (const entry of stopPlace.keyList?.KeyValue ?? []) {
    if (entry.Key && entry.Value !== void 0) {
      keys.set(entry.Key, String(entry.Value));
    }
  }
  const eva = keys.get("EVA");
  if (!eva) {
    return void 0;
  }
  const ril = keys.get("RIL");
  return {
    type: "stop",
    id: eva,
    name: netexText(stopPlace.Name) ?? eva,
    // DS100-/RIL100-Kürzel (z. B. `HLGH`) als Zusatzkennung, wie hafas-client es bei DB-Halten tut.
    ids: ril ? { ril100: ril } : void 0
  };
}
function sortSearchResults(stops, query) {
  const needle = query.trim().toLowerCase();
  const rank = (stop) => {
    const name = (stop.name ?? "").toLowerCase();
    if (name === needle) {
      return 0;
    }
    if (name.startsWith(needle)) {
      return 1;
    }
    return 2;
  };
  return [...stops].sort((a, b) => {
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) {
      return byRank;
    }
    return (a.name ?? "").length - (b.name ?? "").length || (a.name ?? "").localeCompare(b.name ?? "");
  });
}
function describeErrorBody(text) {
  const trimmed = (text ?? "").trim();
  if (!trimmed) {
    return "";
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object") {
      const message = parsed.detail ?? parsed.moreInformation ?? parsed.message ?? parsed.title;
      if (typeof message === "string" || typeof message === "number") {
        return String(message).slice(0, 200);
      }
    }
  } catch {
  }
  const xmlInfo = /<moreInformation>([^<]*)<\/moreInformation>/.exec(trimmed);
  if (xmlInfo) {
    return xmlInfo[1].trim().slice(0, 200);
  }
  return trimmed.slice(0, 200);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  buildContext,
  coupledJourneyIds,
  delayInSeconds,
  describeErrorBody,
  mapBoard,
  mapDeparture,
  mapLine,
  mapProduct,
  mergeCoupledDepartures,
  netexText,
  parseNetexStopPlaces,
  sortSearchResults,
  stopFromResponse,
  stopPlaceName
});
//# sourceMappingURL=openBoardsMapper.js.map
