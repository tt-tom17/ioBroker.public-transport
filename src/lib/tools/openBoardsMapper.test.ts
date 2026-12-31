import { expect } from 'chai';
import type * as Hafas from 'hafas-client';
import type { OpenBoardsDeparture, OpenBoardsResponse } from '../types/openBoards';
import {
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
} from './openBoardsMapper';

/**
 * Fixtures gekürzt aus echten Antworten der DB-APIs vom 22.11.2026 (OpenBoards: Karlsruhe Hbf
 * 8000191 und Hannover Hbf 8000152; OpenStation: Suche „Pferdemarkt"). Sie tragen bewusst die
 * Eigenheiten, die bei der Erhebung aufgefallen sind — die Tests halten genau die fest.
 */

/** Fernzug ohne `line`: Anzeigetext ist `journeyDescription`, Ziel über `direction.stopPlaces`. */
const ICE_375: OpenBoardsDeparture = {
    departureId: '8000191_D_1',
    evaNumber: '8000191',
    journeyId: '20261122-c7fb02c1-8bc6-3a14-bd14-8d5405084d3e',
    journeyInfo: { destination: { evaNumber: '8500010' }, origin: { evaNumber: '8098160' } },
    messages: [3, 4],
    platform: { name: '2' },
    platformSchedule: { name: '2' },
    time: '2026-11-22T18:03:00+01:00',
    timeSchedule: '2026-11-22T18:00:00+01:00',
    transport: {
        administrationId: '80',
        category: 'ICE',
        direction: { stopPlaces: [{ evaNumber: '8500010' }] },
        journeyDescription: 'ICE 375',
        journeyNumber: 375,
        type: 'HIGH_SPEED_TRAIN',
        via: [{ displayPriority: 1, evaNumber: '8000290' }],
    },
};

/** Regionalzug einer Privatbahn mit `line`, Gleiswechsel und Verspätungsgrund. */
const RE60: OpenBoardsDeparture = {
    departureId: '8000152_D_2',
    evaNumber: '8000152',
    journeyId: '20261122-re60',
    messages: [5, 8],
    platform: { name: '12' },
    platformSchedule: { name: '11' },
    time: '2026-11-22T17:21:00+01:00',
    timeSchedule: '2026-11-22T17:14:00+01:00',
    transport: {
        administrationId: 'W3',
        category: 'WFB',
        direction: { stopPlaces: [{ evaNumber: '8000316' }] },
        journeyDescription: 'RE60',
        journeyNumber: 95_782,
        line: { name: 'RE60' },
        type: 'REGIONAL_TRAIN',
    },
};

/** Ausgefallene S-Bahn — `cancelled` ist ein eigenes Feld, die Zeiten bleiben gesetzt. */
const S5_CANCELLED: OpenBoardsDeparture = {
    departureId: '8000152_D_3',
    evaNumber: '8000152',
    journeyId: '20261122-s5',
    cancelled: true,
    time: '2026-11-22T17:25:00+01:00',
    timeSchedule: '2026-11-22T17:25:00+01:00',
    transport: {
        administrationId: '80',
        category: 'S',
        direction: { stopPlaces: [{ evaNumber: '8002589' }] },
        journeyDescription: 'S5',
        journeyNumber: 39_540,
        line: { name: 'S5' },
        type: 'CITY_TRAIN',
    },
};

/** Abfahrt einer Nachbarhaltestelle aus demselben Umsteigebereich (Bahnhofsvorplatz). */
const BUS_VORPLATZ: OpenBoardsDeparture = {
    evaNumber: '8079041',
    journeyId: '20261122-bus',
    time: '2026-11-22T17:30:00+01:00',
    timeSchedule: '2026-11-22T17:30:00+01:00',
    transport: { administrationId: 'KVV', category: 'Bus', journeyDescription: 'Bus 62', type: 'BUS' },
};

/** Zugverband: zwei ICE, die über `travelsWith` aufeinander verweisen. */
const ICE_1069: OpenBoardsDeparture = {
    evaNumber: '8000191',
    journeyId: 'j-1069',
    time: '2026-11-22T18:10:00+01:00',
    timeSchedule: '2026-11-22T18:10:00+01:00',
    transport: {
        administrationId: '80',
        category: 'ICE',
        direction: { stopPlaces: [{ evaNumber: '8000261' }] },
        journeyDescription: 'ICE 1069',
        journeyNumber: 1069,
        type: 'HIGH_SPEED_TRAIN',
    },
    travelsWith: [{ journeyID: 'j-2831', journeyDescription: 'ICE 2831' }],
};
const ICE_2831: OpenBoardsDeparture = {
    evaNumber: '8000191',
    journeyId: 'j-2831',
    cancelled: true,
    time: '2026-11-22T18:10:00+01:00',
    timeSchedule: '2026-11-22T18:10:00+01:00',
    transport: {
        administrationId: 'NZ',
        category: 'ICE',
        direction: { stopPlaces: [{ evaNumber: '8098160' }] },
        journeyDescription: 'ICE 2831',
        journeyNumber: 2831,
        type: 'HIGH_SPEED_TRAIN',
    },
    travelsWith: [{ journeyID: 'j-1069', journeyDescription: 'ICE 1069' }],
};

const RESPONSE: OpenBoardsResponse = {
    departures: [RE60, S5_CANCELLED, ICE_375, BUS_VORPLATZ, ICE_2831, ICE_1069],
    stopPlaces: [
        { evaNumber: '8000191', localizedNames: [{ language: 'deu', name: 'Karlsruhe Hbf' }] },
        {
            evaNumber: '8500010',
            localizedNames: [
                { language: 'eng', name: 'Basle SBB' },
                { language: 'deu', name: 'Basel SBB' },
            ],
        },
        { evaNumber: '8098160', localizedNames: [{ language: 'deu', name: 'Berlin Hbf' }] },
        { evaNumber: '8000261', localizedNames: [{ language: 'deu', name: 'München Hbf' }] },
        { evaNumber: '8000316', localizedNames: [{ language: 'deu', name: 'Rheine' }] },
        { evaNumber: '8079041', localizedNames: [{ language: 'deu', name: 'Karlsruhe Bahnhofsvorplatz' }] },
    ],
    administrations: [
        { administrationId: '80', operatorCode: 'DB', operatorName: 'DB Fernverkehr AG' },
        { administrationId: 'W3', operatorCode: 'WFB', operatorName: 'WestfalenBahn GmbH' },
    ],
    messages: {
        attributes: [
            { code: 'CK', descriptions: [{ language: 'deu', text: 'Komfort Check-in verfügbar' }], messageID: 3 },
            { code: 'FK', descriptions: [{ language: 'deu', text: 'Fahrradmitnahme begrenzt möglich' }], messageID: 4 },
            { code: 'RO', descriptions: [{ language: 'deu', text: 'Rollstuhlstellplatz' }], messageID: 5 },
        ],
        disruptions: [
            {
                cause: 'UNKNOWN_CAUSE',
                descriptions: [
                    { language: 'deu', text: 'Der Notarzteinsatz ist beendet.', textShort: 'Notarzteinsatz' },
                ],
                messageID: 1,
            },
        ],
        risCauseCodes: [{ code: '31', descriptions: [{ language: 'deu', text: 'Bauarbeiten' }], messageID: 8 }],
    },
    meta: { consideredStopPlaces: ['8000191', '8079041'] },
};

/** NeTEx-Antwort von OpenStation, gekürzt: ein Treffer mit gemischtem Namensinhalt. */
const NETEX = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<PublicationDelivery xmlns="http://www.netex.org.uk/netex" xmlns:ns2="http://www.opengis.net/gml/3.2" version="1">
  <dataObjects>
    <CompositeFrame version="1" id="cf">
      <frames>
        <SiteFrame version="1" id="sf">
          <stopPlaces>
            <StopPlace version="1" id="dhid:de:03241:9898:EdB">
              <keyList>
                <KeyValue><Key>EVA</Key><Value>8003542</Value></KeyValue>
                <KeyValue><Key>RIL</Key><Value>HLGH</Value></KeyValue>
              </keyList>
              <Name lang="de">Langenhagen Pferdemarkt<Text lang="de">Langenhagen Pferdemarkt</Text></Name>
            </StopPlace>
            <StopPlace version="1" id="ohne-eva">
              <keyList><KeyValue><Key>RIL</Key><Value>XXXX</Value></KeyValue></keyList>
              <Name lang="de">Nur Infrastruktur</Name>
            </StopPlace>
          </stopPlaces>
        </SiteFrame>
      </frames>
    </CompositeFrame>
  </dataObjects>
</PublicationDelivery>`;

describe('openBoardsMapper', () => {
    describe('mapProduct', () => {
        it('ordnet die Verkehrsmittel den Produkt-Schlüsseln der Admin-Liste zu', () => {
            expect(mapProduct('HIGH_SPEED_TRAIN')).to.deep.equal({ product: 'nationalExpress', mode: 'train' });
            expect(mapProduct('REGIONAL_TRAIN')).to.deep.equal({ product: 'regional', mode: 'train' });
            expect(mapProduct('CITY_TRAIN')).to.deep.equal({ product: 'suburban', mode: 'train' });
            expect(mapProduct('BUS')).to.deep.equal({ product: 'bus', mode: 'bus' });
            expect(mapProduct('FERRY')).to.deep.equal({ product: 'ferry', mode: 'watercraft' });
        });

        it('lässt Unbekanntes ohne Zuordnung', () => {
            expect(mapProduct('UNKNOWN')).to.equal(undefined);
            expect(mapProduct(undefined)).to.equal(undefined);
        });
    });

    describe('buildContext', () => {
        it('bevorzugt deutsche Namen und typisiert Meldungen nach ihrer Liste', () => {
            const context = buildContext(RESPONSE);
            expect(context.names.get('8500010')).to.equal('Basel SBB');
            expect(context.operators.get('W3')).to.equal('WestfalenBahn GmbH');
            expect(context.remarks.get(4)).to.deep.equal({
                type: 'hint',
                code: 'FK',
                text: 'Fahrradmitnahme begrenzt möglich',
            });
            expect(context.remarks.get(8)).to.deep.equal({ type: 'status', code: '31', text: 'Bauarbeiten' });
            expect(context.remarks.get(1)).to.deep.equal({
                type: 'warning',
                summary: 'Notarzteinsatz',
                text: 'Der Notarzteinsatz ist beendet.',
            });
        });
    });

    describe('mapLine', () => {
        const context = buildContext(RESPONSE);

        it('nimmt für Fernzüge ohne Linie den Anzeigetext der Tafel', () => {
            const line = mapLine(ICE_375.transport, context);
            expect(line.name).to.equal('ICE 375');
            expect(line.fahrtNr).to.equal('375');
            expect(line.product).to.equal('nationalExpress');
            expect(line.productName).to.equal('ICE');
            expect(line.operator).to.deep.equal({ type: 'operator', id: '80', name: 'DB Fernverkehr AG' });
        });

        it('nimmt die Liniennummer, wenn es eine gibt', () => {
            const line = mapLine(RE60.transport, context);
            expect(line.name).to.equal('RE60');
            expect(line.product).to.equal('regional');
            expect(line.operator?.name).to.equal('WestfalenBahn GmbH');
        });

        it('fällt beim Betreiber auf die Kennung zurück', () => {
            expect(mapLine(BUS_VORPLATZ.transport, context).operator?.name).to.equal('KVV');
        });
    });

    describe('delayInSeconds', () => {
        it('rechnet Soll gegen Ist', () => {
            expect(delayInSeconds('2026-11-22T18:00:00+01:00', '2026-11-22T18:03:00+01:00')).to.equal(180);
            expect(delayInSeconds('2026-11-22T18:00:00+01:00', undefined)).to.equal(undefined);
        });
    });

    describe('mapDeparture', () => {
        const context = buildContext(RESPONSE);

        it('bildet Zeiten, Ziel, Gleis und Hinweise ab', () => {
            const departure = mapDeparture(ICE_375, context);
            expect(departure.tripId).to.equal('20261122-c7fb02c1-8bc6-3a14-bd14-8d5405084d3e');
            expect(departure.when).to.equal('2026-11-22T18:03:00+01:00');
            expect(departure.plannedWhen).to.equal('2026-11-22T18:00:00+01:00');
            expect(departure.delay).to.equal(180);
            expect(departure.direction).to.equal('Basel SBB');
            expect(departure.platform).to.equal('2');
            expect(departure.cancelled).to.equal(false);
            expect(departure.stop).to.deep.equal({ type: 'stop', id: '8000191', name: 'Karlsruhe Hbf' });
            expect(departure.remarks?.map(remark => (remark as Hafas.Hint).code)).to.deep.equal(['CK', 'FK']);
            expect(departure.origin?.name).to.equal('Berlin Hbf');
        });

        it('erkennt einen Gleiswechsel', () => {
            const departure = mapDeparture(RE60, context);
            expect(departure.plannedPlatform).to.equal('11');
            expect(departure.platform).to.equal('12');
            expect(departure.delay).to.equal(420);
        });

        it('lässt bei einem Ausfall `when` und `delay` leer, wie hafas-client', () => {
            const departure = mapDeparture(S5_CANCELLED, context);
            expect(departure.cancelled).to.equal(true);
            expect(departure.when).to.equal(undefined);
            expect(departure.delay).to.equal(undefined);
            expect(departure.plannedWhen).to.equal('2026-11-22T17:25:00+01:00');
        });

        it('zeigt eine unbekannte EVA-Nummer als Nummer statt gar nicht', () => {
            const departure = mapDeparture(
                {
                    ...ICE_375,
                    transport: { ...ICE_375.transport, direction: { stopPlaces: [{ evaNumber: '9999999' }] } },
                },
                context,
            );
            expect(departure.direction).to.equal('9999999');
        });
    });

    describe('mergeCoupledDepartures', () => {
        it('vereint einen Zugverband zu einer Zeile', () => {
            const context = buildContext(RESPONSE);
            const merged = mergeCoupledDepartures([
                { departure: mapDeparture(ICE_1069, context), coupledWith: coupledJourneyIds(ICE_1069) },
                { departure: mapDeparture(ICE_2831, context), coupledWith: coupledJourneyIds(ICE_2831) },
            ]);
            expect(merged).to.have.length(1);
            expect(merged[0].line?.name).to.equal('ICE 1069 / ICE 2831');
            expect(merged[0].line?.fahrtNr).to.equal('1069 / 2831');
            expect(merged[0].direction).to.equal('München Hbf / Berlin Hbf');
            // Nur ein Teil fällt aus -> der Verband fährt.
            expect(merged[0].cancelled).to.equal(false);
        });

        it('nimmt die Zeiten vom fahrenden Teil, auch wenn der ausgefallene zuerst genannt wird', () => {
            const context = buildContext(RESPONSE);
            const merged = mergeCoupledDepartures([
                { departure: mapDeparture(ICE_2831, context), coupledWith: coupledJourneyIds(ICE_2831) },
                { departure: mapDeparture(ICE_1069, context), coupledWith: coupledJourneyIds(ICE_1069) },
            ]);
            expect(merged).to.have.length(1);
            expect(merged[0].cancelled).to.equal(false);
            expect(merged[0].when).to.equal('2026-11-22T18:10:00+01:00');
            expect(merged[0].delay).to.equal(0);
            expect(merged[0].line?.name).to.equal('ICE 2831 / ICE 1069');
        });

        it('lässt ungekoppelte Fahrten unangetastet', () => {
            const context = buildContext(RESPONSE);
            const merged = mergeCoupledDepartures([
                { departure: mapDeparture(ICE_375, context), coupledWith: [] },
                { departure: mapDeparture(RE60, context), coupledWith: [] },
            ]);
            expect(merged.map(entry => entry.line?.name)).to.deep.equal(['ICE 375', 'RE60']);
        });
    });

    describe('mapBoard', () => {
        it('behält nur die konfigurierte Station, sortiert nach Ist-Zeit und vereint Verbände', () => {
            const board = mapBoard(RESPONSE, '8000191');
            expect(board.map(entry => entry.line?.name)).to.deep.equal(['ICE 375', 'ICE 1069 / ICE 2831']);
        });

        it('liefert für den Nachbarhalt dessen eigene Abfahrten', () => {
            const board = mapBoard(RESPONSE, '8079041');
            expect(board.map(entry => entry.line?.name)).to.deep.equal(['Bus 62']);
        });

        it('sortiert Ausfälle nach ihrer Sollzeit ein', () => {
            const board = mapBoard(RESPONSE, '8000152');
            expect(board.map(entry => entry.line?.name)).to.deep.equal(['RE60', 'S5']);
        });
    });

    describe('stopFromResponse', () => {
        it('findet den Namen im stopPlaces-Block', () => {
            expect(stopFromResponse(RESPONSE, '8000191')).to.deep.equal({
                type: 'stop',
                id: '8000191',
                name: 'Karlsruhe Hbf',
            });
        });

        it('kennt eine berücksichtigte Station auch ohne Namen', () => {
            const response: OpenBoardsResponse = { meta: { consideredStopPlaces: ['1234567'] } };
            expect(stopFromResponse(response, '1234567')).to.deep.equal({
                type: 'stop',
                id: '1234567',
                name: '1234567',
            });
            expect(stopFromResponse(response, '7654321')).to.equal(undefined);
        });
    });

    describe('parseNetexStopPlaces', () => {
        it('liest Name, EVA-Nummer und RIL100 aus dem gemischten Inhalt', () => {
            const stops = parseNetexStopPlaces(NETEX);
            expect(stops).to.deep.equal([
                { type: 'stop', id: '8003542', name: 'Langenhagen Pferdemarkt', ids: { ril100: 'HLGH' } },
            ]);
        });

        it('liefert bei einer leeren Antwort eine leere Liste', () => {
            expect(parseNetexStopPlaces('<PublicationDelivery/>')).to.deep.equal([]);
        });
    });

    describe('netexText', () => {
        it('nimmt den freien Text vor dem Unterelement', () => {
            expect(netexText({ '#text': 'Hannover Hbf', Text: 'Hannover Hbf' })).to.equal('Hannover Hbf');
            expect(netexText({ Text: { '#text': 'Nur Text' } })).to.equal('Nur Text');
            expect(netexText('  plain ')).to.equal('plain');
            expect(netexText(undefined)).to.equal(undefined);
        });
    });

    describe('sortSearchResults', () => {
        it('stellt exakte Treffer und Namensanfänge nach vorn, kürzere zuerst', () => {
            const stops: Hafas.Stop[] = [
                { type: 'stop', id: '1', name: 'Hannover-Messe/Laatzen' },
                { type: 'stop', id: '2', name: 'Langenhagen-Hannover Flughafen' },
                { type: 'stop', id: '3', name: 'Hannover Hbf' },
                { type: 'stop', id: '4', name: 'Hannover' },
            ];
            expect(sortSearchResults(stops, 'hannover').map(stop => stop.id)).to.deep.equal(['4', '3', '1', '2']);
        });
    });

    describe('describeErrorBody', () => {
        it('zieht den Kern aus JSON, XML und Freitext', () => {
            expect(describeErrorBody('{"detail":"Cannot find valid subscription"}')).to.equal(
                'Cannot find valid subscription',
            );
            expect(describeErrorBody('<fault><moreInformation>Not Acceptable</moreInformation></fault>')).to.equal(
                'Not Acceptable',
            );
            expect(describeErrorBody('  plain error  ')).to.equal('plain error');
            expect(describeErrorBody('')).to.equal('');
        });
    });
});
