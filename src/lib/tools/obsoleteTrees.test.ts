import { expect } from 'chai';
import { obsoleteOptionalIds, optionalTreeBase, type OptionalTreeEntry } from './obsoleteTrees';

const STATION_BASE = 'public-transport.0.Stations.900120005';
const JOURNEY_BASE = 'public-transport.0.Journeys.journey_1776934414895';

/** Objektbaum einer Station, wie ihn beide Schalter zusammen anlegen. */
const STATION_IDS = [
    `${STATION_BASE}.json`,
    `${STATION_BASE}.enabled`,
    `${STATION_BASE}.countDepartures`,
    `${STATION_BASE}.info.name`,
    `${STATION_BASE}.Departures_00`,
    `${STATION_BASE}.Departures_00.Departure`,
    `${STATION_BASE}.Departures_00.Direction`,
    `${STATION_BASE}.Departures_00.Remarks`,
    `${STATION_BASE}.Departures_00.Remarks.Hint`,
    `${STATION_BASE}.Departures_00.nspanelDep0`,
    `${STATION_BASE}.Departures_00.nspanelDep0.ACTUAL`,
    `${STATION_BASE}.Departures_01`,
    `${STATION_BASE}.Departures_01.Departure`,
    `${STATION_BASE}.Departures_01.nspanelDep1`,
];

/** Objektbaum einer Verbindung, wie ihn beide Schalter zusammen anlegen. */
const JOURNEY_IDS = [
    `${JOURNEY_BASE}.json`,
    `${JOURNEY_BASE}.countJourneys`,
    `${JOURNEY_BASE}.StationFrom.name`,
    `${JOURNEY_BASE}.Journey_00`,
    `${JOURNEY_BASE}.Journey_00.json`,
    `${JOURNEY_BASE}.Journey_00.Arrival`,
    `${JOURNEY_BASE}.Journey_00.Leg_00`,
    `${JOURNEY_BASE}.Journey_00.Leg_00.Line.Name`,
    `${JOURNEY_BASE}.Journey_00.nspanelJourney0`,
    `${JOURNEY_BASE}.Journey_00.nspanelJourney0.ACTUAL`,
];

/**
 * Ein Stations-Eintrag. `consent` ist die Antwort des Nutzers aus dem Dialog beim Ausschalten;
 * in den meisten Fällen hat er zugestimmt, sonst wäre nichts zu entscheiden.
 *
 * @param detail Schalter „Detail-Datenpunkte anlegen".
 * @param nspanel Schalter „Channel für NSPanel".
 * @param consent Zustimmung zum Entfernen, für beide Schalter.
 */
function station(detail: boolean, nspanel: boolean, consent: boolean = true): OptionalTreeEntry {
    return { base: STATION_BASE, kind: 'station', detail, nspanel, removeDetail: consent, removeNspanel: consent };
}

/**
 * Ein Verbindungs-Eintrag, sonst wie {@link station}.
 *
 * @param detail Schalter „Detail-Datenpunkte anlegen".
 * @param nspanel Schalter „Channel für NSPanel".
 * @param consent Zustimmung zum Entfernen, für beide Schalter.
 */
function journey(detail: boolean, nspanel: boolean, consent: boolean = true): OptionalTreeEntry {
    return { base: JOURNEY_BASE, kind: 'journey', detail, nspanel, removeDetail: consent, removeNspanel: consent };
}

describe('optionalTreeBase', () => {
    // Was writedp mit einer ID macht (library.cleandp, ohne removePoints).
    const sanitize = (value: string): string => value.replace(/[^0-9A-Za-z._-]/gu, '_');

    it('normalises the station id of the configuration like writedp does', () => {
        // TRIAS/EFA deliver ids with colons; the object tree carries them with underscores. A base
        // built from the raw id would match nothing (#82).
        expect(optionalTreeBase('public-transport.8', 'station', 'de:08311:30605', sanitize)).to.equal(
            'public-transport.8.Stations.de_08311_30605',
        );
        expect(optionalTreeBase('public-transport.4', 'station', 'de-DELFI_de:12072:900245002', sanitize)).to.equal(
            'public-transport.4.Stations.de-DELFI_de_12072_900245002',
        );
    });

    it('keeps a plain numeric id and puts journeys below Journeys', () => {
        expect(optionalTreeBase('public-transport.0', 'station', '900120005', sanitize)).to.equal(
            'public-transport.0.Stations.900120005',
        );
        expect(optionalTreeBase('public-transport.0', 'journey', 'journey_1776934414895', sanitize)).to.equal(
            'public-transport.0.Journeys.journey_1776934414895',
        );
    });
});

describe('obsoleteOptionalIds', () => {
    it('removes nothing without the consent of the user, however the switches stand', () => {
        // Ohne Zustimmung bleibt alles stehen: An einem Datenpunkt können history, Raum/Gewerk,
        // Aliase und Skriptverweise hängen, und ein abgeschalteter Zweig ist kein Health-Befund.
        expect(obsoleteOptionalIds(STATION_IDS, station(false, false, false))).to.deep.equal([]);
        expect(obsoleteOptionalIds(JOURNEY_IDS, journey(false, false, false))).to.deep.equal([]);
    });

    it('removes only the branch the user agreed to', () => {
        // Detail aus mit Zustimmung, NSPanel aus ohne: Der NSPanel-Zweig bleibt stehen, und damit
        // auch der Kanal - unter ihm steht ja noch etwas.
        const mixed: OptionalTreeEntry = {
            base: STATION_BASE,
            kind: 'station',
            detail: false,
            nspanel: false,
            removeDetail: true,
            removeNspanel: false,
        };
        expect(obsoleteOptionalIds(STATION_IDS, mixed)).to.deep.equal([
            `${STATION_BASE}.Departures_00.Departure`,
            `${STATION_BASE}.Departures_00.Direction`,
            `${STATION_BASE}.Departures_00.Remarks`,
            `${STATION_BASE}.Departures_01.Departure`,
        ]);
    });

    it('drops the channel of an entry without an NSPanel branch, once the detail branch is agreed', () => {
        // Der NSPanel-Schalter war nie an, unter dem Kanal liegt also nichts, wofür eine Zustimmung
        // fehlen könnte - dann darf die leere Hülle mit weg.
        const withoutNsPanel = STATION_IDS.filter(id => !id.includes('nspanelDep'));
        const entry: OptionalTreeEntry = {
            base: STATION_BASE,
            kind: 'station',
            detail: false,
            nspanel: false,
            removeDetail: true,
            removeNspanel: false,
        };
        expect(obsoleteOptionalIds(withoutNsPanel, entry)).to.deep.equal([
            `${STATION_BASE}.Departures_00`,
            `${STATION_BASE}.Departures_01`,
        ]);
    });

    it('removes nothing while both switches are on', () => {
        expect(obsoleteOptionalIds(STATION_IDS, station(true, true))).to.deep.equal([]);
        expect(obsoleteOptionalIds(JOURNEY_IDS, journey(true, true))).to.deep.equal([]);
    });

    it('removes the detail data points of a station, but keeps its channels and the NSPanel branch', () => {
        expect(obsoleteOptionalIds(STATION_IDS, station(false, true))).to.deep.equal([
            `${STATION_BASE}.Departures_00.Departure`,
            `${STATION_BASE}.Departures_00.Direction`,
            `${STATION_BASE}.Departures_00.Remarks`,
            `${STATION_BASE}.Departures_01.Departure`,
        ]);
    });

    it('removes the NSPanel branch of a station only', () => {
        expect(obsoleteOptionalIds(STATION_IDS, station(true, false))).to.deep.equal([
            `${STATION_BASE}.Departures_00.nspanelDep0`,
            `${STATION_BASE}.Departures_01.nspanelDep1`,
        ]);
    });

    it('drops the whole Departures channel when both switches are off, because nothing writes it any more', () => {
        // departure.ts calls writeBaseStates() - and with it the channel - only while one of the
        // two switches is on. With both off an empty channel would stay behind forever.
        expect(obsoleteOptionalIds(STATION_IDS, station(false, false))).to.deep.equal([
            `${STATION_BASE}.Departures_00`,
            `${STATION_BASE}.Departures_01`,
        ]);
    });

    it('keeps Journey_XX.json while one switch is still on', () => {
        expect(obsoleteOptionalIds(JOURNEY_IDS, journey(false, true))).to.deep.equal([
            `${JOURNEY_BASE}.Journey_00.Arrival`,
            `${JOURNEY_BASE}.Journey_00.Leg_00`,
        ]);
    });

    it('drops the whole Journey channel when both switches are off', () => {
        expect(obsoleteOptionalIds(JOURNEY_IDS, journey(false, false))).to.deep.equal([`${JOURNEY_BASE}.Journey_00`]);
    });

    it('never touches data points outside the optional channels', () => {
        const all = [
            ...obsoleteOptionalIds(STATION_IDS, station(false, false)),
            ...obsoleteOptionalIds(JOURNEY_IDS, journey(false, false)),
        ];
        for (const kept of [
            `${STATION_BASE}.json`,
            `${STATION_BASE}.enabled`,
            `${STATION_BASE}.countDepartures`,
            `${STATION_BASE}.info.name`,
            `${JOURNEY_BASE}.json`,
            `${JOURNEY_BASE}.countJourneys`,
            `${JOURNEY_BASE}.StationFrom.name`,
        ]) {
            expect(all, `${kept} must survive`).to.not.include(kept);
        }
    });
});
