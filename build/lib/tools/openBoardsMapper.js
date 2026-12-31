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
  var _a, _b;
  const names = (_a = stopPlace == null ? void 0 : stopPlace.localizedNames) != null ? _a : [];
  const preferred = (_b = names.find((entry) => entry.language === PREFERRED_LANGUAGE)) != null ? _b : names[0];
  return (preferred == null ? void 0 : preferred.name) || void 0;
}
function messageText(message, short = false) {
  var _a, _b;
  const descriptions = (_a = message.descriptions) != null ? _a : [];
  const preferred = (_b = descriptions.find((entry) => entry.language === PREFERRED_LANGUAGE)) != null ? _b : descriptions[0];
  if (!preferred) {
    return void 0;
  }
  return (short ? preferred.textShort || preferred.text : preferred.text || preferred.textShort) || void 0;
}
function buildContext(response) {
  var _a, _b, _c;
  const names = /* @__PURE__ */ new Map();
  for (const stopPlace of (_a = response.stopPlaces) != null ? _a : []) {
    const name = stopPlaceName(stopPlace);
    if (stopPlace.evaNumber && name) {
      names.set(stopPlace.evaNumber, name);
    }
  }
  const operators = /* @__PURE__ */ new Map();
  for (const administration of (_b = response.administrations) != null ? _b : []) {
    const name = administration.operatorName || administration.operatorCode;
    if (administration.administrationId && name) {
      operators.set(administration.administrationId, name);
    }
  }
  const remarks = /* @__PURE__ */ new Map();
  const messages = (_c = response.messages) != null ? _c : {};
  const add = (list, build) => {
    for (const message of list != null ? list : []) {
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
  var _a, _b;
  const category = (_a = transport == null ? void 0 : transport.category) != null ? _a : "";
  const number = (transport == null ? void 0 : transport.journeyNumber) !== void 0 && (transport == null ? void 0 : transport.journeyNumber) !== null ? String(transport.journeyNumber) : void 0;
  const mapping = mapProduct(transport == null ? void 0 : transport.type);
  const administrationId = transport == null ? void 0 : transport.administrationId;
  const operatorName = administrationId ? context.operators.get(administrationId) : void 0;
  return {
    type: "line",
    id: [administrationId, category, number].filter(Boolean).join(":") || void 0,
    name: ((_b = transport == null ? void 0 : transport.line) == null ? void 0 : _b.name) || (transport == null ? void 0 : transport.journeyDescription) || `${category} ${number != null ? number : ""}`.trim() || void 0,
    fahrtNr: number,
    product: mapping == null ? void 0 : mapping.product,
    productName: category || void 0,
    mode: mapping == null ? void 0 : mapping.mode,
    operator: administrationId ? { type: "operator", id: administrationId, name: operatorName != null ? operatorName : administrationId } : void 0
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
  var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p;
  const transport = (_b = departure.transport) != null ? _b : (_a = departure.journeyInfo) == null ? void 0 : _a.transportAtStart;
  const planned = departure.timeSchedule;
  const actual = (_c = departure.time) != null ? _c : planned;
  const cancelled = departure.cancelled === true;
  const nameOf = (eva) => {
    var _a2;
    return eva ? (_a2 = context.names.get(eva)) != null ? _a2 : eva : void 0;
  };
  let destinationEvas = ((_e = (_d = transport == null ? void 0 : transport.direction) == null ? void 0 : _d.stopPlaces) != null ? _e : []).map((entry) => entry.evaNumber).filter(Boolean);
  if (destinationEvas.length === 0 && ((_g = (_f = departure.journeyInfo) == null ? void 0 : _f.destination) == null ? void 0 : _g.evaNumber)) {
    destinationEvas = [departure.journeyInfo.destination.evaNumber];
  }
  const destinationNames = destinationEvas.map(nameOf).filter((name) => Boolean(name));
  const direction = destinationNames.length > 0 ? destinationNames.join(" / ") : void 0;
  const plannedPlatform = ((_h = departure.platformSchedule) == null ? void 0 : _h.name) || void 0;
  const platform = ((_i = departure.platform) == null ? void 0 : _i.name) || plannedPlatform;
  const remarks = ((_j = departure.messages) != null ? _j : []).map((id) => context.remarks.get(id)).filter((remark) => remark !== void 0);
  const stopName = nameOf(departure.evaNumber);
  return {
    tripId: (_n = (_l = (_k = departure.journeyId) != null ? _k : departure.departureId) != null ? _l : departure.arrivalId) != null ? _n : `${(_m = transport == null ? void 0 : transport.journeyDescription) != null ? _m : "trip"}#${planned != null ? planned : ""}`,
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
    origin: ((_p = (_o = departure.journeyInfo) == null ? void 0 : _o.origin) == null ? void 0 : _p.evaNumber) ? {
      type: "stop",
      id: departure.journeyInfo.origin.evaNumber,
      name: nameOf(departure.journeyInfo.origin.evaNumber)
    } : void 0,
    destination: destinationEvas.length > 0 ? { type: "stop", id: destinationEvas[destinationEvas.length - 1], name: direction } : void 0
  };
}
function coupledJourneyIds(departure) {
  var _a;
  return ((_a = departure.travelsWith) != null ? _a : []).map((entry) => {
    var _a2;
    return (_a2 = entry.journeyID) != null ? _a2 : entry.journeyId;
  }).filter((id) => Boolean(id));
}
function mergeCoupledDepartures(entries) {
  var _a, _b;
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
      name: joinUnique(partner.line.name, (_a = departure.line) == null ? void 0 : _a.name),
      fahrtNr: joinUnique(partner.line.fahrtNr, (_b = departure.line) == null ? void 0 : _b.fahrtNr)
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
  var _a;
  const context = buildContext(response);
  const list = (_a = arrival ? response.arrivals : response.departures) != null ? _a : [];
  const entries = list.filter((entry) => !entry.evaNumber || entry.evaNumber === evaNumber).map((entry) => ({ departure: mapDeparture(entry, context), coupledWith: coupledJourneyIds(entry) })).sort((a, b) => {
    var _a2, _b, _c, _d, _e, _f, _g, _h;
    const timeA = Date.parse((_b = (_a2 = a.departure.when) != null ? _a2 : a.departure.plannedWhen) != null ? _b : "");
    const timeB = Date.parse((_d = (_c = b.departure.when) != null ? _c : b.departure.plannedWhen) != null ? _d : "");
    if (!Number.isFinite(timeA) || !Number.isFinite(timeB)) {
      return 0;
    }
    return timeA - timeB || ((_f = (_e = a.departure.line) == null ? void 0 : _e.name) != null ? _f : "").localeCompare((_h = (_g = b.departure.line) == null ? void 0 : _g.name) != null ? _h : "");
  });
  return mergeCoupledDepartures(entries);
}
function stopFromResponse(response, evaNumber) {
  var _a, _b, _c, _d;
  const stopPlace = ((_a = response.stopPlaces) != null ? _a : []).find((entry) => entry.evaNumber === evaNumber);
  if (stopPlace) {
    return { type: "stop", id: evaNumber, name: (_b = stopPlaceName(stopPlace)) != null ? _b : evaNumber };
  }
  return ((_d = (_c = response.meta) == null ? void 0 : _c.consideredStopPlaces) != null ? _d : []).includes(evaNumber) ? { type: "stop", id: evaNumber, name: evaNumber } : void 0;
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
  var _a;
  if (value === void 0 || value === null) {
    return void 0;
  }
  if (typeof value !== "object") {
    const text = String(value).trim();
    return text || void 0;
  }
  return (_a = netexText(value["#text"])) != null ? _a : netexText(value.Text);
}
function parseNetexStopPlaces(xml) {
  var _a, _b, _c, _d, _e, _f, _g;
  const parsed = netexParser.parse(xml);
  const siteFrames = (_e = (_d = (_c = (_b = (_a = parsed.PublicationDelivery) == null ? void 0 : _a.dataObjects) == null ? void 0 : _b.CompositeFrame) == null ? void 0 : _c.frames) == null ? void 0 : _d.SiteFrame) != null ? _e : [];
  const result = [];
  for (const frame of siteFrames) {
    for (const stopPlace of (_g = (_f = frame == null ? void 0 : frame.stopPlaces) == null ? void 0 : _f.StopPlace) != null ? _g : []) {
      const stop = mapNetexStopPlace(stopPlace);
      if (stop) {
        result.push(stop);
      }
    }
  }
  return result;
}
function mapNetexStopPlace(stopPlace) {
  var _a, _b, _c;
  const keys = /* @__PURE__ */ new Map();
  for (const entry of (_b = (_a = stopPlace.keyList) == null ? void 0 : _a.KeyValue) != null ? _b : []) {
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
    name: (_c = netexText(stopPlace.Name)) != null ? _c : eva,
    // DS100-/RIL100-Kürzel (z. B. `HLGH`) als Zusatzkennung, wie hafas-client es bei DB-Halten tut.
    ids: ril ? { ril100: ril } : void 0
  };
}
function sortSearchResults(stops, query) {
  const needle = query.trim().toLowerCase();
  const rank = (stop) => {
    var _a;
    const name = ((_a = stop.name) != null ? _a : "").toLowerCase();
    if (name === needle) {
      return 0;
    }
    if (name.startsWith(needle)) {
      return 1;
    }
    return 2;
  };
  return [...stops].sort((a, b) => {
    var _a, _b, _c, _d;
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) {
      return byRank;
    }
    return ((_a = a.name) != null ? _a : "").length - ((_b = b.name) != null ? _b : "").length || ((_c = a.name) != null ? _c : "").localeCompare((_d = b.name) != null ? _d : "");
  });
}
function describeErrorBody(text) {
  var _a, _b, _c;
  const trimmed = (text != null ? text : "").trim();
  if (!trimmed) {
    return "";
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object") {
      const message = (_c = (_b = (_a = parsed.detail) != null ? _a : parsed.moreInformation) != null ? _b : parsed.message) != null ? _c : parsed.title;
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
