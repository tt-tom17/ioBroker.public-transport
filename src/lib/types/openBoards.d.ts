/**
 * Typen der offiziellen DB-Schnittstellen **OpenBoards** (Abfahrtstafeln, JSON) und
 * **OpenStation** (Stationssuche, NeTEx-XML) aus dem DB API Marketplace.
 *
 * Quelle der Feldnamen: aufgezeichnete Antworten vom 22.11.2026 (Karlsruhe Hbf, Hannover Hbf)
 * sowie die Produktseiten im Marketplace. Aufgeführt sind nur die Felder, die der Adapter liest —
 * die Antworten enthalten deutlich mehr (Wagenreihung, IFOPT-Kennungen, Betreiberkontakte).
 */

export interface OpenBoardsLocalizedName {
    language?: string;
    name?: string;
}

export interface OpenBoardsStopPlace {
    evaNumber?: string;
    ifopt?: string;
    localizedNames?: OpenBoardsLocalizedName[];
    stada?: string;
}

export interface OpenBoardsAdministration {
    administrationId?: string;
    operatorCode?: string;
    operatorName?: string;
}

export interface OpenBoardsEvaRef {
    evaNumber?: string;
}

export interface OpenBoardsVia extends OpenBoardsEvaRef {
    displayPriority?: number;
    cancelled?: boolean;
}

export interface OpenBoardsTransport {
    administrationId?: string;
    /** Gattung, z. B. `ICE`, `RE`, `S`, bei Privatbahnen auch deren Kürzel (`WFB`, `AVG`). */
    category?: string;
    categoryInternal?: string;
    /** Anzeigetext wie auf der Tafel, z. B. `ICE 375` oder `RE60`. */
    journeyDescription?: string;
    journeyNumber?: number;
    operationalJourneyNumber?: string;
    /** Verkehrsmittel, z. B. `HIGH_SPEED_TRAIN`, `REGIONAL_TRAIN`, `CITY_TRAIN`, `BUS`. */
    type?: string;
    /** Liniennummer — nur gesetzt, wenn die Fahrt eine Linie trägt (Regional- und Nahverkehr). */
    line?: { name?: string };
    direction?: { stopPlaces?: OpenBoardsEvaRef[] };
    via?: OpenBoardsVia[];
}

export interface OpenBoardsTravelsWith {
    /** ⚠️ Hier `journeyID` mit großem D — anders als `journeyId` an der Abfahrt selbst. */
    journeyID?: string;
    journeyId?: string;
    journeyDescription?: string;
    category?: string;
    journeyNumber?: number;
    destination?: OpenBoardsEvaRef;
}

export interface OpenBoardsPlatform {
    name?: string;
    ifopt?: string;
}

export interface OpenBoardsDeparture {
    /** ⚠️ Nicht eindeutig (gemessen: alle Abfahrten `8000191_D_1`) — Schlüssel ist `journeyId`. */
    departureId?: string;
    arrivalId?: string;
    evaNumber?: string;
    journeyId?: string;
    journeyInfo?: {
        destination?: OpenBoardsEvaRef;
        origin?: OpenBoardsEvaRef;
        scheduledStartTime?: string;
        type?: string;
        transportAtStart?: OpenBoardsTransport;
    };
    /** Verweise auf `messages.*[].messageID`. */
    messages?: number[];
    platform?: OpenBoardsPlatform;
    platformSchedule?: OpenBoardsPlatform;
    /** Ist-Zeit mit Zeitzone, z. B. `2026-11-22T18:03:00+01:00`. */
    time?: string;
    timeSchedule?: string;
    timeType?: string;
    transport?: OpenBoardsTransport;
    cancelled?: boolean;
    travelsWith?: OpenBoardsTravelsWith[];
}

export interface OpenBoardsDescription {
    language?: string;
    text?: string;
    textShort?: string;
}

export interface OpenBoardsMessage {
    messageID?: number;
    code?: string;
    cause?: string;
    descriptions?: OpenBoardsDescription[];
}

export interface OpenBoardsMessages {
    /** Ausstattungsmerkmale der Fahrt (Fahrradmitnahme, Rollstuhlplatz, …). */
    attributes?: OpenBoardsMessage[];
    /** Störungen mit Lang- und Kurztext. */
    disruptions?: OpenBoardsMessage[];
    notes?: OpenBoardsMessage[];
    /** Verspätungsgründe, z. B. Code `31` „Bauarbeiten". */
    risCauseCodes?: OpenBoardsMessage[];
}

export interface OpenBoardsMeta {
    consideredStopPlaces?: string[];
    /** Verkehrsmittel, deren Liste wegen `maxEntriesPerTransportType` gekürzt wurde. */
    truncatedTransportTypes?: string[];
}

export interface OpenBoardsResponse {
    departures?: OpenBoardsDeparture[];
    arrivals?: OpenBoardsDeparture[];
    stopPlaces?: OpenBoardsStopPlace[];
    administrations?: OpenBoardsAdministration[];
    messages?: OpenBoardsMessages;
    meta?: OpenBoardsMeta;
}

/* ---------------------------------------------------------------------------------------- */
/* OpenStation (NeTEx)                                                                        */
/* ---------------------------------------------------------------------------------------- */

export interface NetexKeyValue {
    Key?: string;
    Value?: string;
}

/**
 * NeTEx-Textelement. OpenStation liefert Namen als gemischten Inhalt
 * (`<Name lang="de">Hannover Hbf<Text lang="de">Hannover Hbf</Text></Name>`), der Parser legt den
 * freien Text unter `#text` ab.
 */
export interface NetexText {
    '#text'?: string;
    Text?: NetexText | string;
}

export interface NetexStopPlace {
    '@_id'?: string;
    Name?: NetexText | string;
    keyList?: { KeyValue?: NetexKeyValue[] };
}

export interface NetexSiteFrame {
    stopPlaces?: { StopPlace?: NetexStopPlace[] };
}

export interface NetexPublication {
    PublicationDelivery?: {
        dataObjects?: {
            CompositeFrame?: {
                frames?: { SiteFrame?: NetexSiteFrame[] };
            };
        };
    };
}
