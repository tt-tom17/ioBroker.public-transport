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
var obsoleteTrees_exports = {};
__export(obsoleteTrees_exports, {
  obsoleteOptionalIds: () => obsoleteOptionalIds,
  optionalTreeBase: () => optionalTreeBase
});
module.exports = __toCommonJS(obsoleteTrees_exports);
const CHANNEL_PATTERN = {
  station: /^Departures_\d+$/,
  journey: /^Journey_\d+$/
};
const NSPANEL_PATTERN = {
  station: /^nspanelDep\d+$/,
  journey: /^nspanelJourney\d+$/
};
function optionalTreeBase(namespace, kind, id, sanitize) {
  return sanitize(`${namespace}.${kind === "station" ? "Stations" : "Journeys"}.${id}`);
}
function obsoleteOptionalIds(ids, entry) {
  const dropDetail = !entry.detail && entry.removeDetail;
  const dropNsPanel = !entry.nspanel && entry.removeNspanel;
  if (!dropDetail && !dropNsPanel) {
    return [];
  }
  const prefix = `${entry.base}.`;
  const channelPattern = CHANNEL_PATTERN[entry.kind];
  const nspanelPattern = NSPANEL_PATTERN[entry.kind];
  const hasNsPanelChild = ids.some((id) => {
    const parts = id.startsWith(prefix) ? id.slice(prefix.length).split(".") : [];
    return parts.length > 1 && channelPattern.test(parts[0]) && nspanelPattern.test(parts[1]);
  });
  const dropWholeChannel = dropDetail && !entry.nspanel && (dropNsPanel || !hasNsPanelChild);
  const obsolete = /* @__PURE__ */ new Set();
  for (const id of ids) {
    if (!id.startsWith(prefix)) {
      continue;
    }
    const parts = id.slice(prefix.length).split(".");
    const channel = parts[0];
    if (!channelPattern.test(channel)) {
      continue;
    }
    if (dropWholeChannel) {
      obsolete.add(`${prefix}${channel}`);
      continue;
    }
    const child = parts[1];
    if (child === void 0) {
      continue;
    }
    const isNsPanel = nspanelPattern.test(child);
    if (isNsPanel ? dropNsPanel : dropDetail && child !== "json") {
      obsolete.add(`${prefix}${channel}.${child}`);
    }
  }
  return [...obsolete].sort();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  obsoleteOptionalIds,
  optionalTreeBase
});
//# sourceMappingURL=obsoleteTrees.js.map
