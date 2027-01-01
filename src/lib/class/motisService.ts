/**
 * MotisService - Backend-Service für `@motis-project/motis-fptf-client` (Transitous).
 *
 * Legt fest, wie der MOTIS-Client erzeugt wird, und löst die Umkreissuche selbst ein (der
 * Client kann sie nicht, s. {@link MotisService.requestNearby}). Der gesamte übrige gemeinsame
 * Code (Client-Lebenszyklus, Abfrage-Methoden, Retry/Timeout) steckt in
 * {@link BaseTransportService}.
 */
import { createClient } from '@motis-project/motis-fptf-client';
import { profile as compatProfile } from '@motis-project/motis-fptf-client/p/compat/index.js';
import { withThrottling } from '@motis-project/motis-fptf-client/throttle.js';
import type { HafasClient, Location, NearByOptions, Station, Stop } from 'hafas-client';
import { BaseTransportService } from './baseTransportService';

/**
 * Umkreis in Metern, wenn die Abfrage keinen vorgibt – wie bei EFA und TRIAS 1000 m, damit
 * alle vier Backends bei gleicher Anfrage gleich große Umgebungen liefern.
 */
const MOTIS_DEFAULT_NEARBY_RADIUS = 1000;

/** Meter pro Breitengrad (WGS84-Mittel). Für die Umrechnung Radius → Bounding-Box. */
const METERS_PER_DEGREE_LAT = 111_320;

/** Ein Eintrag der MOTIS-Haltestellenkarte (`/api/v1/map/stops`). */
type MotisMapStop = {
    name?: string;
    stopId?: string;
    lat?: number;
    lon?: number;
};

export class MotisService extends BaseTransportService {
    protected get serviceName(): string {
        return 'MOTIS';
    }

    protected createClient(): HafasClient {
        // enrichStations deaktiviert, um das Laden von db-hafas-stations zu vermeiden
        const profile = { ...compatProfile, enrichStations: false };
        // Vom Profil unterstützte Produkte merken, damit unbekannte Produkt-Filter vor
        // dem Aufruf entfernt werden statt die Abfrage abzubrechen.
        this.setProfileProducts(profile);
        const client = createClient(withThrottling(profile), this.clientName);
        // `nearby` des Clients ist ein Stub, der immer wirft – hier durch die eigene
        // Umsetzung ersetzen, s. {@link MotisService.requestNearby}.
        return { ...client, nearby: (location, options) => this.requestNearby(location, options) };
    }

    /**
     * Umkreissuche über die Haltestellenkarte (`GET /api/v1/map/stops`).
     *
     * ⚠️ **Warum nicht der Client?** `@motis-project/motis-fptf-client` bringt `nearby` nicht
     * mit: `format/nearby-req.js` ist ein Stub, der bedingungslos `NotImplemented` wirft
     * (gemessen am 04.12.2026 – der Aufruf scheitert, bevor eine Anfrage rausgeht).
     *
     * ⚠️ **Warum `map/stops` und nicht `reverse-geocode`?** `reverse-geocode` liefert eine
     * kleine, feste Trefferzahl ohne Umkreisangabe. `map/stops` nimmt eine Bounding-Box und
     * liefert alle Haltestellen darin – und war in der Messung vom 04.12.2026 **frei von dem
     * Fehler, der die Abfahrtsabfrage derselben Instanz trifft**: Bei `stoptimes` mit
     * `radius >= 300` mischt der Server neun Abfahrten zweier Haltestellen in Andorra in jede
     * Antwort (bis 1369 km entfernt), die Bounding-Box-Abfrage um dieselbe Station lieferte
     * dagegen 11 Treffer, davon 0 fremde.
     *
     * Die Box ist das umschließende Quadrat des Suchkreises; auf den Kreis zurückgeschnitten
     * (und sortiert) wird in {@link BaseTransportService.getNearby} über die Entfernung – die
     * Ecken des Quadrats liegen sonst bis zu 41 % weiter weg als der Radius erlaubt.
     *
     * @param location Suchmittelpunkt (hafas-client-Location mit Koordinaten)
     * @param options Abfrageoptionen; `distance` ist der Umkreis in Metern
     */
    private async requestNearby(
        location: Location,
        options?: NearByOptions,
    ): Promise<ReadonlyArray<Station | Stop | Location>> {
        const { latitude, longitude } = location;
        if (typeof latitude !== 'number' || typeof longitude !== 'number') {
            throw new Error('MOTIS nearby search requires a location with latitude and longitude.');
        }
        const radius = options?.distance ?? MOTIS_DEFAULT_NEARBY_RADIUS;

        // Radius in Grad: ein Breitengrad ist überall gleich lang, ein Längengrad schrumpft mit
        // cos(Breite).
        const dLat = radius / METERS_PER_DEGREE_LAT;
        const cos = Math.cos((latitude * Math.PI) / 180);
        // Nahe den Polen geht der Kosinus gegen 0 – ohne Untergrenze wird die Box unendlich breit.
        const dLon = radius / (METERS_PER_DEGREE_LAT * Math.max(0.01, Math.abs(cos)));

        const baseUrl = String((compatProfile as { baseUrl?: string }).baseUrl ?? '').replace(/\/+$/, '');
        const url =
            `${baseUrl}/api/v1/map/stops` +
            `?min=${latitude - dLat},${longitude - dLon}` +
            `&max=${latitude + dLat},${longitude + dLon}`;

        const response = await fetch(url, {
            // Ohne eigenen User-Agent antwortet die Transitous-Instanz mit einer Klartextseite
            // statt JSON ("Generic user agent …") – am 04.12.2026 erlebt.
            headers: { Accept: 'application/json', 'User-Agent': this.clientName },
        });
        if (!response.ok) {
            const error = new Error(
                `MOTIS nearby request failed: ${response.status} ${response.statusText}`,
            ) as Error & {
                isCausedByServer?: boolean;
            };
            // 5xx als Serverfehler markieren, damit die Basisklasse den Aufruf wiederholt.
            error.isCausedByServer = response.status >= 500;
            throw error;
        }

        const stops = (await response.json()) as MotisMapStop[];
        if (!Array.isArray(stops)) {
            throw new Error('MOTIS nearby request returned an unexpected payload.');
        }

        return stops
            .filter(stop => stop.stopId && typeof stop.lat === 'number' && typeof stop.lon === 'number')
            .map(
                (stop): Stop => ({
                    type: 'stop',
                    id: stop.stopId,
                    name: stop.name,
                    location: {
                        type: 'location',
                        latitude: stop.lat,
                        longitude: stop.lon,
                    },
                }),
            );
    }
}
