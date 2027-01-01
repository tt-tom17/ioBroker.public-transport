/**
 * Geografische Hilfsfunktionen für die Umkreissuche.
 *
 * Die vier Backends liefern die Entfernung unterschiedlich zurück (gemessen am 04.12.2026):
 *
 * | Backend | Entfernung in der Antwort |
 * |---|---|
 * | HAFAS   | ja, `distance` in Metern |
 * | EFA     | ja, `properties.distance` in Metern |
 * | MOTIS   | nein (nur Koordinaten) |
 * | TRIAS   | nein (nur `GeoPosition`) |
 *
 * Damit die Admin-UI für jedes Backend dasselbe anzeigen kann, wird eine fehlende Entfernung
 * hier aus den Koordinaten nachgerechnet. Die Werte sind Luftlinie – HAFAS dokumentiert seinen
 * Wert als „walking distance", liefert praktisch aber ebenfalls Luftlinie. Ein gemischter
 * Datensatz ist damit nicht exakt vergleichbar, aber für „welche Haltestelle ist die nächste?"
 * genau genug. Ein vom Server gelieferter Wert wird deshalb NIE überschrieben.
 */

/** Erdradius in Metern (mittlerer Radius, IUGG). */
const EARTH_RADIUS_M = 6_371_008.8;

/**
 * Entfernung zweier Punkte in Metern (Haversine, Luftlinie).
 *
 * @param lat1 Breite des ersten Punktes in Grad
 * @param lon1 Länge des ersten Punktes in Grad
 * @param lat2 Breite des zweiten Punktes in Grad
 * @param lon2 Länge des zweiten Punktes in Grad
 * @returns Entfernung in Metern, auf ganze Meter gerundet
 */
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const toRad = (degrees: number): number => (degrees * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return Math.round(2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a))));
}

/** Ein Ergebnis der Umkreissuche, soweit die Entfernungsberechnung es braucht. */
export type Locatable = {
    name?: string;
    distance?: number;
    latitude?: number;
    longitude?: number;
    location?: { latitude?: number; longitude?: number };
};

/**
 * Liest die Koordinaten eines Treffers – egal, ob sie direkt am Objekt hängen (`Location`)
 * oder in einem `location`-Unterobjekt (`Stop`/`Station`).
 *
 * @param item Der Treffer
 */
function coordsOf(item: Locatable): { lat: number; lon: number } | undefined {
    const lat = item.latitude ?? item.location?.latitude;
    const lon = item.longitude ?? item.location?.longitude;
    return typeof lat === 'number' && typeof lon === 'number' ? { lat, lon } : undefined;
}

/**
 * Ergänzt fehlende Entfernungen und sortiert aufsteigend.
 *
 * Ein bereits vom Server gelieferter `distance`-Wert bleibt unangetastet – auch der Wert `0`
 * (die abgefragte Haltestelle selbst), weshalb auf `=== undefined` statt auf Falsy geprüft wird.
 * Treffer ohne Koordinaten behalten `undefined` und wandern ans Ende, statt mit einer
 * erfundenen Entfernung zwischen echten Treffern zu landen.
 *
 * @param items Die Treffer der Umkreissuche
 * @param latitude Breite des Suchmittelpunkts in Grad
 * @param longitude Länge des Suchmittelpunkts in Grad
 * @param maxDistance Optionale Obergrenze in Metern; weiter entfernte Treffer fallen weg
 * @returns Neue Liste, aufsteigend nach Entfernung sortiert
 */
export function withDistances<T extends Locatable>(
    items: ReadonlyArray<T>,
    latitude: number,
    longitude: number,
    maxDistance?: number,
): T[] {
    const enriched = items.map(item => {
        if (item.distance !== undefined) {
            return item;
        }
        const coords = coordsOf(item);
        if (!coords) {
            return item;
        }
        return { ...item, distance: haversineMeters(latitude, longitude, coords.lat, coords.lon) };
    });

    const limited =
        typeof maxDistance === 'number'
            ? enriched.filter(item => item.distance === undefined || item.distance <= maxDistance)
            : enriched;

    return limited.sort((a, b) => (a.distance ?? Number.MAX_SAFE_INTEGER) - (b.distance ?? Number.MAX_SAFE_INTEGER));
}
