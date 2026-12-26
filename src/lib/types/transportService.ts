import type * as Hafas from 'hafas-client';

/**
 * Gemeinsames Interface für Transport-Services (HAFAS, MOTIS, EFA und TRIAS)
 */
export interface ITransportService {
    init(): void;
    /**
     * Ob das Backend eine Verbindungsauskunft hat. DB OpenBoards ist eine reine
     * Abfahrtstafel-API und meldet hier `false`; der Adapter startet dann kein Journey-Polling.
     */
    supportsJourneys(): boolean;
    getLocations(
        query: string,
        options?: Hafas.LocationsOptions,
    ): Promise<ReadonlyArray<Hafas.Station | Hafas.Stop | Hafas.Location>>;
    getDepartures(stationId: string, options?: Hafas.DeparturesArrivalsOptions): Promise<Hafas.Departures>;
    getJourneys(fromId: string, toId: string, options?: Hafas.JourneysOptions): Promise<Hafas.Journeys>;
    getStop(stationId: string, options?: Hafas.StopOptions): Promise<Hafas.Station | Hafas.Stop | Hafas.Location>;
    /**
     * Umkreissuche: Haltestellen rund um einen Punkt, aufsteigend nach Entfernung.
     *
     * Alle vier Backends können das (am 04.12.2026 gegen die echten Server gemessen), aber nur
     * HAFAS bringt es im Client mit – EFA, TRIAS und MOTIS lösen es im jeweiligen Service selbst
     * ein, siehe die Kommentare dort.
     */
    getNearby(
        latitude: number,
        longitude: number,
        options?: Hafas.NearByOptions,
    ): Promise<ReadonlyArray<Hafas.Station | Hafas.Stop | Hafas.Location>>;
    // Weitere gemeinsame Methoden hier hinzufügen
}
