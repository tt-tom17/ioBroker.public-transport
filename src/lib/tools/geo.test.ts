import { expect } from 'chai';
import { haversineMeters, withDistances, type Locatable } from './geo';

/** Stadt Wehlen Bahnhof – die Station, an der die Umkreissuche entwickelt wurde. */
const WEHLEN = { lat: 50.9539, lon: 14.0328 };

describe('geo.haversineMeters', () => {
    it('returns 0 for identical points', () => {
        expect(haversineMeters(WEHLEN.lat, WEHLEN.lon, WEHLEN.lat, WEHLEN.lon)).to.equal(0);
    });

    it('matches the distance measured against the live backends (Wehlen → Andorra bus stop)', () => {
        // Am 04.12.2026 gemessen: die Transitous-Instanz mischte Abfahrten dieser Haltestelle
        // in die Wehlener Abfahrtstafel. Der Sollwert 1325 km stammt aus jener Messung.
        const km = haversineMeters(WEHLEN.lat, WEHLEN.lon, 42.569_695, 1.604_862) / 1000;
        expect(km).to.be.closeTo(1325, 5);
    });

    it('is symmetric', () => {
        const ab = haversineMeters(48.3994, 9.9829, 50.9539, 14.0328);
        const ba = haversineMeters(50.9539, 14.0328, 48.3994, 9.9829);
        expect(ab).to.equal(ba);
    });

    it('handles the antimeridian without inflating the distance', () => {
        // 179.9° Ost nach 179.9° West sind 0.2° auf dem Äquator, nicht 359.8°.
        const meters = haversineMeters(0, 179.9, 0, -179.9);
        expect(meters).to.be.closeTo(22_239, 50);
    });
});

describe('geo.withDistances', () => {
    it('computes a missing distance from the coordinates of a stop', () => {
        const result = withDistances<Locatable>(
            [{ location: { latitude: 50.959_59, longitude: 14.028_954 } }],
            WEHLEN.lat,
            WEHLEN.lon,
        );
        // Stadt Wehlen Heimatmuseum, rund 700 m vom Bahnhof entfernt.
        expect(result[0].distance).to.be.closeTo(700, 150);
    });

    it('reads coordinates that hang directly on the object (hafas Location)', () => {
        const result = withDistances<Locatable>(
            [{ latitude: 50.959_59, longitude: 14.028_954 }],
            WEHLEN.lat,
            WEHLEN.lon,
        );
        expect(result[0].distance).to.be.a('number');
    });

    it('never overwrites a distance the server already supplied', () => {
        // EFA und HAFAS liefern die Entfernung mit; die darf nicht durch eine eigene
        // Luftlinienrechnung ersetzt werden.
        const result = withDistances(
            [{ distance: 318, location: { latitude: 51.449_732, longitude: 7.012_213 } }],
            51.4514,
            7.0132,
        );
        expect(result[0].distance).to.equal(318);
    });

    it('keeps a supplied distance of 0 instead of recomputing it', () => {
        // Regressionsschutz: Eine Prüfung auf Falsy statt auf `undefined` würde die abgefragte
        // Haltestelle selbst (distance 0) neu berechnen.
        const result = withDistances([{ distance: 0, latitude: 1, longitude: 1 }], 2, 2);
        expect(result[0].distance).to.equal(0);
    });

    it('sorts ascending by distance', () => {
        const result = withDistances<Locatable>(
            [
                { distance: 800, latitude: 1, longitude: 1 },
                { distance: 100, latitude: 1, longitude: 1 },
                { distance: 450, latitude: 1, longitude: 1 },
            ],
            WEHLEN.lat,
            WEHLEN.lon,
        );
        expect(result.map(entry => entry.distance)).to.deep.equal([100, 450, 800]);
    });

    it('enforces maxDistance, because the servers treat the radius as a request only', () => {
        // Das ist der Schutz gegen den gemessenen Transitous-Fehler: radius=300 lieferte
        // Haltestellen aus 1325 km Entfernung mit.
        const result = withDistances(
            [
                { distance: 200, latitude: 1, longitude: 1 },
                { distance: 1_325_000, latitude: 1, longitude: 1 },
            ],
            WEHLEN.lat,
            WEHLEN.lon,
            1000,
        );
        expect(result).to.have.lengthOf(1);
        expect(result[0].distance).to.equal(200);
    });

    it('keeps entries without coordinates but sorts them last', () => {
        const result = withDistances([{ name: 'ohne Koordinaten' }, { distance: 500 }], WEHLEN.lat, WEHLEN.lon);
        expect(result).to.have.lengthOf(2);
        expect(result[0].distance).to.equal(500);
        expect(result[1].distance).to.equal(undefined);
    });

    it('does not drop coordinate-less entries when maxDistance is set', () => {
        // Sie wegzufiltern hieße, fehlende Koordinaten als "zu weit weg" auszugeben.
        const result = withDistances([{ name: 'ohne Koordinaten' }], WEHLEN.lat, WEHLEN.lon, 500);
        expect(result).to.have.lengthOf(1);
    });

    it('does not modify the input array', () => {
        const input = [{ latitude: 50.959_59, longitude: 14.028_954 }];
        withDistances(input, WEHLEN.lat, WEHLEN.lon);
        expect(input[0]).to.not.have.property('distance');
    });
});
