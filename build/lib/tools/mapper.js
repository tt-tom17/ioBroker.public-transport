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
var mapper_exports = {};
__export(mapper_exports, {
  groupRemarksByType: () => groupRemarksByType,
  mapDepartureToDepartureState: () => mapDepartureToDepartureState,
  mapDeparturesResponseToStates: () => mapDeparturesResponseToStates,
  mapDeparturesToDepartureStates: () => mapDeparturesToDepartureStates,
  mapJourneyToJourneyState: () => mapJourneyToJourneyState,
  mapJourneysToJourneyStates: () => mapJourneysToJourneyStates,
  mapStationToStationState: () => mapStationToStationState,
  mapStopToStopState: () => mapStopToStopState
});
module.exports = __toCommonJS(mapper_exports);
var import_library = require("./library");
function mapProducts(products) {
  if (!products) {
    return void 0;
  }
  const result = {};
  for (const [key, value] of Object.entries(products)) {
    result[(0, import_library.kebabToCamel)(key)] = value;
  }
  return result;
}
function groupRemarksByType(remarks) {
  const hints = [];
  const warnings = [];
  const statuses = [];
  for (const remark of remarks) {
    switch (remark.type) {
      case "hint":
        hints.push(remark.text ?? "");
        break;
      case "warning":
        warnings.push(remark.text ?? "");
        break;
      case "status":
        statuses.push(remark.text ?? "");
        break;
    }
  }
  return {
    hint: hints.length > 0 ? hints.join("\n") : void 0,
    warning: warnings.length > 0 ? warnings.join("\n") : void 0,
    status: statuses.length > 0 ? statuses.join("\n") : void 0
  };
}
function mapDepartureToDepartureState(departure) {
  return {
    when: departure.when ?? void 0,
    plannedWhen: departure.plannedWhen ?? void 0,
    delay: departure.delay ?? void 0,
    direction: departure.direction ?? void 0,
    platform: departure.platform ?? void 0,
    plannedPlatform: departure.plannedPlatform ?? void 0,
    line: {
      name: departure.line?.name ?? void 0,
      fahrtNr: departure.line?.fahrtNr ?? void 0,
      productName: departure.line?.productName ?? void 0,
      mode: departure.line?.mode ?? void 0,
      product: departure.line?.product ?? void 0,
      operator: departure.line?.operator?.name ?? void 0
    },
    remarks: groupRemarksByType(departure.remarks ?? []),
    stopinfo: {
      name: departure.stop?.name ?? void 0,
      id: departure.stop?.id ?? void 0,
      type: departure.stop?.type ?? void 0,
      location: departure.stop?.location ? {
        latitude: departure.stop.location.latitude ?? void 0,
        longitude: departure.stop.location.longitude ?? void 0
      } : void 0
    }
  };
}
function mapDeparturesToDepartureStates(departures) {
  return departures.map(mapDepartureToDepartureState);
}
function mapDeparturesResponseToStates(response) {
  return mapDeparturesToDepartureStates(response.departures);
}
function mapStationToStationState(station) {
  return {
    name: station.name,
    id: station.id,
    type: station.type,
    location: station.location ? {
      latitude: station.location.latitude,
      longitude: station.location.longitude
    } : void 0,
    stops: station.type === "station" ? station.stops?.filter((stop) => stop.type === "stop").map((stop) => ({
      name: stop.name ?? void 0,
      id: stop.id ?? void 0,
      type: stop.type ?? void 0,
      location: stop.location ? {
        latitude: stop.location.latitude ?? void 0,
        longitude: stop.location.longitude ?? void 0
      } : void 0,
      products: mapProducts(stop.products)
    })) ?? void 0 : void 0
  };
}
function mapStopToStopState(stop) {
  return {
    name: stop.name ?? void 0,
    id: stop.id ?? void 0,
    type: stop.type ?? void 0,
    location: stop.location ? {
      latitude: stop.location.latitude ?? void 0,
      longitude: stop.location.longitude ?? void 0
    } : void 0,
    products: mapProducts(stop.products)
  };
}
function mapJourneyToJourneyState(journey) {
  return {
    section: journey.legs?.map((leg) => ({
      tripId: leg.tripId ?? void 0,
      stationFrom: {
        id: leg.origin?.id ?? void 0,
        name: leg.origin?.name ?? void 0,
        type: leg.origin?.type ?? void 0,
        location: leg.origin?.type === "station" || leg.origin?.type === "stop" ? leg.origin.location ? {
          latitude: leg.origin.location.latitude ?? void 0,
          longitude: leg.origin.location.longitude ?? void 0
        } : void 0 : void 0
        //products: leg.origin && 'products' in leg.origin ? leg.origin.products : undefined,
      },
      stationTo: {
        id: leg.destination?.id ?? void 0,
        name: leg.destination?.name ?? void 0,
        type: leg.destination?.type ?? void 0,
        location: leg.destination?.type === "station" || leg.destination?.type === "stop" ? leg.destination.location ? {
          latitude: leg.destination.location.latitude ?? void 0,
          longitude: leg.destination.location.longitude ?? void 0
        } : void 0 : void 0
        //products: leg.destination && 'products' in leg.destination ? leg.destination.products : undefined,
      },
      departure: leg.departure ?? void 0,
      plannedDeparture: leg.plannedDeparture ?? void 0,
      departureDelay: leg.departureDelay ?? void 0,
      arrival: leg.arrival ?? void 0,
      plannedArrival: leg.plannedArrival ?? void 0,
      arrivalDelay: leg.arrivalDelay ?? void 0,
      //reachable: leg.reachable ?? undefined,
      line: leg.line ? {
        //type: leg.line.type ?? undefined,
        id: leg.line.id ?? void 0,
        name: leg.line.name ?? void 0,
        fahrtNr: leg.line.fahrtNr ?? void 0,
        productName: leg.line.productName ?? void 0,
        mode: leg.line.mode ?? void 0,
        product: leg.line.product ?? void 0,
        operator: leg.line.operator?.name ?? void 0
      } : void 0,
      direction: leg.direction ?? void 0,
      arrivalPlatform: leg.arrivalPlatform ?? void 0,
      plannedArrivalPlatform: leg.plannedArrivalPlatform ?? void 0,
      departurePlatform: leg.departurePlatform ?? void 0,
      plannedDeparturePlatform: leg.plannedDeparturePlatform ?? void 0,
      arrivalPrognosisType: leg.arrivalPrognosisType ?? void 0,
      departurePrognosisType: leg.departurePrognosisType ?? void 0,
      walking: leg.walking ?? void 0,
      distance: leg.distance ?? void 0,
      remarks: leg.remarks ? groupRemarksByType(leg.remarks) : void 0,
      /*cycle: leg.cycle
          ? {
                min: leg.cycle.min ?? undefined,
                max: leg.cycle.max ?? undefined,
                nr: leg.cycle.nr ?? undefined,
            }
          : undefined,*/
      alternatives: leg.alternatives?.map((alt) => ({
        tripId: alt.tripId ?? void 0,
        line: alt.line ? {
          //type: alt.line.type ?? undefined,
          id: alt.line.id ?? void 0,
          name: alt.line.name ?? void 0,
          fahrtNr: alt.line.fahrtNr ?? void 0,
          productName: alt.line.productName ?? void 0,
          mode: alt.line.mode ?? void 0,
          product: alt.line.product ?? void 0,
          operator: alt.line.operator?.name ?? void 0
        } : void 0,
        direction: alt.direction ?? void 0,
        when: alt.when ?? void 0,
        plannedWhen: alt.plannedWhen ?? void 0,
        delay: alt.delay ?? void 0
      }))
    })) ?? void 0
    //remarks: journey.remarks ? groupRemarksByType(journey.remarks) : undefined,
    //refreshToken: journey.refreshToken ?? undefined,
  };
}
function mapJourneysToJourneyStates(journeys) {
  return journeys.map(mapJourneyToJourneyState);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  groupRemarksByType,
  mapDepartureToDepartureState,
  mapDeparturesResponseToStates,
  mapDeparturesToDepartureStates,
  mapJourneyToJourneyState,
  mapJourneysToJourneyStates,
  mapStationToStationState,
  mapStopToStopState
});
//# sourceMappingURL=mapper.js.map
