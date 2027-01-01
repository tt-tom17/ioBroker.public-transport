/**
 * openBoardsMapper – übersetzt Antworten der DB-APIs OpenBoards (Abfahrten, JSON) und
 * OpenStation (Stationssuche, NeTEx-XML) in das hafas-client-Format (FPTF), das der Rest des
 * Adapters versteht.
 *
 * Reine Funktionen ohne Netz und ohne Adapter-Instanz, damit sie gegen aufgezeichnete Antworten
 * testbar sind (`openBoardsMapper.test.ts`). Die Fixtures stammen aus echten Antworten vom
 * 22.11.2026 (Karlsruhe Hbf, Hannover Hbf, OpenStation „Pferdemarkt").
 */
import type * as Hafas from 'hafas-client';
import { XMLParser } from 'fast-xml-parser';
import type {
    NetexPublication,
    NetexStopPlace,
    NetexText,
    OpenBoardsDeparture,
    OpenBoardsMessage,
    OpenBoardsResponse,
    OpenBoardsStopPlace,
    OpenBoardsTransport,
} from '../types/openBoards';

/** Produkt-ID + FPTF-Mode für ein Verkehrsmittel. */
export interface ProductMapping {
    product: string;
    mode: NonNullable<Hafas.Line['mode']>;
}

/**
 * Verkehrsmittel (`transport.type`) → Produkt + Mode.
 *
 * ⚠️ Die Produkt-IDs müssen **exakt** den Schlüsseln der Admin-Produktliste entsprechen
 * (`PROFILE_PRODUCTS.db` in `src-admin/src/components/Products.ts`), und zwar so, wie
 * `camelToKebab()` sie an den Service reicht — `nationalExpress` steht nicht in dessen Tabelle
 * und bleibt deshalb camelCase. Nur dann greift `filterByProducts()` in der Basisklasse.
 *
 * `FLIGHT`, `CAR`, `BIKE`, `WALK` und `UNKNOWN` bleiben bewusst ohne Zuordnung: Sie haben in der
 * Produktliste des Adapters keinen Schlüssel, und auf einer Bahnhofstafel kommen sie nicht vor.
 * Eine Abfahrt ohne Produkt wird vom Filter nicht ausgeblendet (siehe Basisklasse).
 */
const TRANSPORT_TYPE_MAP: Record<string, ProductMapping> = {
    HIGH_SPEED_TRAIN: { product: 'nationalExpress', mode: 'train' },
    INTERCITY_TRAIN: { product: 'national', mode: 'train' },
    INTER_REGIONAL_TRAIN: { product: 'national', mode: 'train' },
    REGIONAL_TRAIN: { product: 'regional', mode: 'train' },
    CITY_TRAIN: { product: 'suburban', mode: 'train' },
    SUBWAY: { product: 'subway', mode: 'train' },
    TRAM: { product: 'tram', mode: 'train' },
    BUS: { product: 'bus', mode: 'bus' },
    SHUTTLE: { product: 'bus', mode: 'bus' },
    FERRY: { product: 'ferry', mode: 'watercraft' },
    TAXI: { product: 'taxi', mode: 'taxi' },
};

/** Bevorzugte Sprache der Namen und Meldungstexte (ISO 639-2, wie die API sie liefert). */
const PREFERRED_LANGUAGE = 'deu';

/**
 * Nachschlagetabellen einer OpenBoards-Antwort. Die Abfahrten selbst tragen nur EVA-Nummern und
 * Kennungen; Namen von Zielen/Via-Halten, Betreibern und Meldungstexten stehen in getrennten
 * Listen am Antwortende.
 */
export interface OpenBoardsContext {
    names: Map<string, string>;
    operators: Map<string, string>;
    remarks: Map<number, Hafas.Hint | Hafas.Warning>;
}

/**
 * Ordnet ein Verkehrsmittel dem Produkt und FPTF-Mode zu.
 *
 * @param transportType `transport.type` aus OpenBoards
 */
export function mapProduct(transportType?: string): ProductMapping | undefined {
    return transportType ? TRANSPORT_TYPE_MAP[transportType.toUpperCase()] : undefined;
}

/**
 * Anzeigename eines Halts, deutsch bevorzugt.
 *
 * @param stopPlace Eintrag aus `stopPlaces`
 */
export function stopPlaceName(stopPlace?: OpenBoardsStopPlace): string | undefined {
    const names = stopPlace?.localizedNames ?? [];
    const preferred = names.find(entry => entry.language === PREFERRED_LANGUAGE) ?? names[0];
    return preferred?.name || undefined;
}

/**
 * Text einer Meldung, deutsch bevorzugt.
 *
 * @param message Eintrag aus `messages.*`
 * @param short true = Kurztext (`textShort`) bevorzugen, sofern vorhanden
 */
function messageText(message: OpenBoardsMessage, short = false): string | undefined {
    const descriptions = message.descriptions ?? [];
    const preferred = descriptions.find(entry => entry.language === PREFERRED_LANGUAGE) ?? descriptions[0];
    if (!preferred) {
        return undefined;
    }
    return (short ? preferred.textShort || preferred.text : preferred.text || preferred.textShort) || undefined;
}

/**
 * Baut die Nachschlagetabellen einer Antwort.
 *
 * Meldungen werden nach ihrer Liste typisiert: Ausstattungsmerkmale (`attributes`) und
 * `notes` sind Hinweise, Störungen (`disruptions`) Warnungen, Verspätungsgründe
 * (`risCauseCodes`) Status-Einträge — so landen sie in den drei `Remarks`-Gruppen, die der
 * Adapter ohnehin kennt (`groupRemarksByType`).
 *
 * @param response Die OpenBoards-Antwort
 */
export function buildContext(response: OpenBoardsResponse): OpenBoardsContext {
    const names = new Map<string, string>();
    for (const stopPlace of response.stopPlaces ?? []) {
        const name = stopPlaceName(stopPlace);
        if (stopPlace.evaNumber && name) {
            names.set(stopPlace.evaNumber, name);
        }
    }

    const operators = new Map<string, string>();
    for (const administration of response.administrations ?? []) {
        const name = administration.operatorName || administration.operatorCode;
        if (administration.administrationId && name) {
            operators.set(administration.administrationId, name);
        }
    }

    const remarks = new Map<number, Hafas.Hint | Hafas.Warning>();
    const messages = response.messages ?? {};
    const add = (
        list: OpenBoardsMessage[] | undefined,
        build: (m: OpenBoardsMessage) => Hafas.Hint | Hafas.Warning | undefined,
    ): void => {
        for (const message of list ?? []) {
            const remark = typeof message.messageID === 'number' ? build(message) : undefined;
            if (remark) {
                remarks.set(message.messageID as number, remark);
            }
        }
    };
    const hint = (message: OpenBoardsMessage): Hafas.Hint | undefined => {
        const text = messageText(message);
        return text ? { type: 'hint', code: message.code, text } : undefined;
    };
    const status = (message: OpenBoardsMessage): Hafas.Hint | undefined => {
        const text = messageText(message);
        return text ? { type: 'status', code: message.code, text } : undefined;
    };
    const warning = (message: OpenBoardsMessage): Hafas.Warning | undefined => {
        const text = messageText(message);
        return text ? { type: 'warning', summary: messageText(message, true), text } : undefined;
    };
    add(messages.attributes, hint);
    add(messages.notes, hint);
    add(messages.risCauseCodes, status);
    add(messages.disruptions, warning);

    return { names, operators, remarks };
}

/**
 * Linie einer Fahrt.
 *
 * `line.name` ist nur im Regional- und Nahverkehr gesetzt (`RE60`); Fernzüge haben keine Linie,
 * dort ist `journeyDescription` (`ICE 375`) der Anzeigetext der Tafel. Fehlt beides, wird er
 * aus Gattung und Zugnummer gebildet.
 *
 * @param transport Der `transport`-Block der Abfahrt
 * @param context Nachschlagetabellen der Antwort
 */
export function mapLine(transport: OpenBoardsTransport | undefined, context: OpenBoardsContext): Hafas.Line {
    const category = transport?.category ?? '';
    const number =
        transport?.journeyNumber !== undefined && transport?.journeyNumber !== null
            ? String(transport.journeyNumber)
            : undefined;
    const mapping = mapProduct(transport?.type);
    const administrationId = transport?.administrationId;
    const operatorName = administrationId ? context.operators.get(administrationId) : undefined;
    return {
        type: 'line',
        id: [administrationId, category, number].filter(Boolean).join(':') || undefined,
        name:
            transport?.line?.name || transport?.journeyDescription || `${category} ${number ?? ''}`.trim() || undefined,
        fahrtNr: number,
        product: mapping?.product,
        productName: category || undefined,
        mode: mapping?.mode,
        operator: administrationId
            ? { type: 'operator', id: administrationId, name: operatorName ?? administrationId }
            : undefined,
    };
}

/**
 * Verspätung in Sekunden aus Soll- und Ist-Zeit.
 *
 * @param planned Sollzeit (ISO 8601)
 * @param actual Istzeit (ISO 8601)
 */
export function delayInSeconds(planned?: string, actual?: string): number | undefined {
    if (!planned || !actual) {
        return undefined;
    }
    const plannedMs = Date.parse(planned);
    const actualMs = Date.parse(actual);
    if (!Number.isFinite(plannedMs) || !Number.isFinite(actualMs)) {
        return undefined;
    }
    return Math.round((actualMs - plannedMs) / 1000);
}

/**
 * Wandelt eine Abfahrt (oder Ankunft) in eine FPTF-`Alternative`.
 *
 * Konventionen wie bei hafas-client: Bei einem Ausfall bleibt `when` leer und `delay`
 * unbestimmt, `plannedWhen` trägt die Sollzeit. Der Steig kommt aus `platform` (aktuell) und
 * `platformSchedule` (Fahrplan) — weichen sie ab, ist das ein Gleiswechsel.
 *
 * @param departure Eintrag aus `departures` bzw. `arrivals`
 * @param context Nachschlagetabellen der Antwort
 */
export function mapDeparture(departure: OpenBoardsDeparture, context: OpenBoardsContext): Hafas.Alternative {
    const transport = departure.transport ?? departure.journeyInfo?.transportAtStart;
    const planned = departure.timeSchedule;
    const actual = departure.time ?? planned;
    const cancelled = departure.cancelled === true;

    const nameOf = (eva?: string): string | undefined => (eva ? (context.names.get(eva) ?? eva) : undefined);
    let destinationEvas = (transport?.direction?.stopPlaces ?? []).map(entry => entry.evaNumber).filter(Boolean);
    if (destinationEvas.length === 0 && departure.journeyInfo?.destination?.evaNumber) {
        destinationEvas = [departure.journeyInfo.destination.evaNumber];
    }
    const destinationNames = destinationEvas.map(nameOf).filter((name): name is string => Boolean(name));
    const direction = destinationNames.length > 0 ? destinationNames.join(' / ') : undefined;

    const plannedPlatform = departure.platformSchedule?.name || undefined;
    const platform = departure.platform?.name || plannedPlatform;

    const remarks = (departure.messages ?? [])
        .map(id => context.remarks.get(id))
        .filter((remark): remark is Hafas.Hint | Hafas.Warning => remark !== undefined);

    const stopName = nameOf(departure.evaNumber);
    return {
        tripId:
            departure.journeyId ??
            departure.departureId ??
            departure.arrivalId ??
            `${transport?.journeyDescription ?? 'trip'}#${planned ?? ''}`,
        direction,
        line: mapLine(transport, context),
        stop: departure.evaNumber ? { type: 'stop', id: departure.evaNumber, name: stopName } : undefined,
        when: cancelled ? undefined : actual,
        plannedWhen: planned,
        delay: cancelled ? undefined : delayInSeconds(planned, actual),
        platform,
        plannedPlatform,
        cancelled,
        remarks: remarks.length > 0 ? remarks : undefined,
        origin: departure.journeyInfo?.origin?.evaNumber
            ? {
                  type: 'stop',
                  id: departure.journeyInfo.origin.evaNumber,
                  name: nameOf(departure.journeyInfo.origin.evaNumber),
              }
            : undefined,
        destination:
            destinationEvas.length > 0
                ? { type: 'stop', id: destinationEvas[destinationEvas.length - 1], name: direction }
                : undefined,
    };
}

/**
 * Kennungen der Fahrten, mit denen eine Abfahrt gekoppelt verkehrt (`travelsWith`).
 *
 * @param departure Eintrag aus `departures`
 */
export function coupledJourneyIds(departure: OpenBoardsDeparture): string[] {
    return (departure.travelsWith ?? [])
        .map(entry => entry.journeyID ?? entry.journeyId)
        .filter((id): id is string => Boolean(id));
}

/**
 * Fasst gekoppelte Fahrten zu einer Abfahrt zusammen, so wie die Tafel am Bahnsteig es tut.
 *
 * OpenBoards liefert einen Zugverband (z. B. ICE 1069 + ICE 2831, die bis zur Flügelung als ein
 * Zug fahren) als zwei Abfahrten, die über `travelsWith` aufeinander verweisen. In der
 * Abfahrtstafel wären das zwei Zeilen zur selben Minute am selben Gleis. Die erste Fahrt (nach
 * Zeit) bleibt der Eintrag, die zweite steuert Name und Ziel bei (`ICE 1069 / ICE 2831`,
 * `München Hbf / Berlin Hbf`). Ausgefallen ist der Verband nur, wenn alle Teile ausfallen.
 *
 * @param entries Nach Zeit sortierte Abfahrten mit ihren Kopplungen
 */
export function mergeCoupledDepartures(
    entries: ReadonlyArray<{ departure: Hafas.Alternative; coupledWith: readonly string[] }>,
): Hafas.Alternative[] {
    const result: Hafas.Alternative[] = [];
    const byTrip = new Map<string, Hafas.Alternative>();
    const joinUnique = (a?: string, b?: string): string | undefined => {
        if (!a) {
            return b;
        }
        if (!b || a === b || a.split(' / ').includes(b)) {
            return a;
        }
        return `${a} / ${b}`;
    };
    for (const { departure, coupledWith } of entries) {
        const partner = coupledWith
            .map(id => byTrip.get(id))
            .find((entry): entry is Hafas.Alternative => Boolean(entry));
        if (!partner) {
            const copy: Hafas.Alternative = { ...departure };
            result.push(copy);
            byTrip.set(departure.tripId, copy);
            continue;
        }
        partner.line = partner.line
            ? {
                  ...partner.line,
                  name: joinUnique(partner.line.name, departure.line?.name),
                  fahrtNr: joinUnique(partner.line.fahrtNr, departure.line?.fahrtNr),
              }
            : departure.line;
        partner.direction = joinUnique(partner.direction, departure.direction);
        // Fällt nur der bisherige Basis-Teil aus, übernimmt der fahrende Teil Zeit, Verspätung und
        // Gleis — sonst stünde der Verband ohne `when` da, obwohl er fährt.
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

/**
 * Baut aus einer OpenBoards-Antwort die Abfahrtsliste **einer** Station.
 *
 * OpenBoards fragt immer den ganzen Umsteigebereich ab (`meta.consideredStopPlaces` nennt bei
 * Karlsruhe Hbf zwölf Halte, darunter den Bahnhofsvorplatz) und liefert deren Abfahrten mit.
 * Behalten wird nur, was zur konfigurierten EVA-Nummer gehört — der Anwender hat genau diese
 * Station gewählt, und wer die Bushaltestelle davor sehen will, legt sie eigens an.
 *
 * Sortiert wird nach der **tatsächlichen** Zeit, danach werden gekoppelte Fahrten vereint.
 *
 * @param response Die OpenBoards-Antwort
 * @param evaNumber EVA-Nummer der konfigurierten Station
 * @param arrival true = Ankünfte (`arrivals`) statt Abfahrten lesen
 */
export function mapBoard(response: OpenBoardsResponse, evaNumber: string, arrival = false): Hafas.Alternative[] {
    const context = buildContext(response);
    const list = (arrival ? response.arrivals : response.departures) ?? [];
    const entries = list
        .filter(entry => !entry.evaNumber || entry.evaNumber === evaNumber)
        .map(entry => ({ departure: mapDeparture(entry, context), coupledWith: coupledJourneyIds(entry) }))
        .sort((a, b) => {
            const timeA = Date.parse(a.departure.when ?? a.departure.plannedWhen ?? '');
            const timeB = Date.parse(b.departure.when ?? b.departure.plannedWhen ?? '');
            if (!Number.isFinite(timeA) || !Number.isFinite(timeB)) {
                return 0;
            }
            // Zeitgleiche Fahrten (Zugverbände!) nach Namen, damit die Reihenfolge nicht von der
            // Antwort abhängt — der Verband heißt dann immer "ICE 1069 / ICE 2831".
            return timeA - timeB || (a.departure.line?.name ?? '').localeCompare(b.departure.line?.name ?? '');
        });
    return mergeCoupledDepartures(entries);
}

/**
 * Löst die EVA-Nummer einer Antwort in eine FPTF-`Stop` auf — genutzt, um zu einer Nummer den
 * Namen zu erfahren, denn OpenStation kann nicht nach EVA-Nummern suchen.
 *
 * @param response Die OpenBoards-Antwort
 * @param evaNumber Die gesuchte EVA-Nummer
 */
export function stopFromResponse(response: OpenBoardsResponse, evaNumber: string): Hafas.Stop | undefined {
    const stopPlace = (response.stopPlaces ?? []).find(entry => entry.evaNumber === evaNumber);
    if (stopPlace) {
        return { type: 'stop', id: evaNumber, name: stopPlaceName(stopPlace) ?? evaNumber };
    }
    return (response.meta?.consideredStopPlaces ?? []).includes(evaNumber)
        ? { type: 'stop', id: evaNumber, name: evaNumber }
        : undefined;
}

/* ---------------------------------------------------------------------------------------- */
/* OpenStation (NeTEx)                                                                        */
/* ---------------------------------------------------------------------------------------- */

/**
 * `isArray` erzwingt Listen für die Elemente, die je nach Trefferzahl einzeln oder mehrfach
 * kommen — sonst wäre genau der Fall „ein Treffer" falsch. Namensräume werden ausgeblendet,
 * Attribute bleiben (`@_id`).
 */
const netexParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
    isArray: (name: string): boolean => ['SiteFrame', 'StopPlace', 'KeyValue'].includes(name),
});

/**
 * Text eines NeTEx-Textelements (gemischter Inhalt, s. {@link NetexText}).
 *
 * @param value Das vom Parser gelieferte Element
 */
export function netexText(value?: NetexText | string): string | undefined {
    if (value === undefined || value === null) {
        return undefined;
    }
    if (typeof value !== 'object') {
        const text = String(value).trim();
        return text || undefined;
    }
    return netexText(value['#text']) ?? netexText(value.Text);
}

/**
 * Stationen aus einer NeTEx-Antwort von OpenStation. Nur Halte mit EVA-Nummer sind für
 * OpenBoards brauchbar; die übrigen (reine Infrastrukturobjekte) entfallen.
 *
 * ⚠️ OpenStation liefert **keine Koordinaten** (gemessen an der Antwort vom 22.11.2026: kein
 * `Centroid`, keine `gml:pos`). Die Treffer tragen deshalb keine `location`, und eine
 * Umkreissuche ist mit dieser Quelle nicht möglich.
 *
 * @param xml Die NeTEx-Antwort als Text
 */
export function parseNetexStopPlaces(xml: string): Hafas.Stop[] {
    const parsed = netexParser.parse(xml) as NetexPublication;
    const siteFrames = parsed.PublicationDelivery?.dataObjects?.CompositeFrame?.frames?.SiteFrame ?? [];
    const result: Hafas.Stop[] = [];
    for (const frame of siteFrames) {
        for (const stopPlace of frame?.stopPlaces?.StopPlace ?? []) {
            const stop = mapNetexStopPlace(stopPlace);
            if (stop) {
                result.push(stop);
            }
        }
    }
    return result;
}

/**
 * Ein NeTEx-`StopPlace` als FPTF-`Stop`; `undefined`, wenn er keine EVA-Nummer trägt.
 *
 * @param stopPlace Das StopPlace-Element
 */
function mapNetexStopPlace(stopPlace: NetexStopPlace): Hafas.Stop | undefined {
    const keys = new Map<string, string>();
    for (const entry of stopPlace.keyList?.KeyValue ?? []) {
        if (entry.Key && entry.Value !== undefined) {
            keys.set(entry.Key, String(entry.Value));
        }
    }
    const eva = keys.get('EVA');
    if (!eva) {
        return undefined;
    }
    const ril = keys.get('RIL');
    return {
        type: 'stop',
        id: eva,
        name: netexText(stopPlace.Name) ?? eva,
        // DS100-/RIL100-Kürzel (z. B. `HLGH`) als Zusatzkennung, wie hafas-client es bei DB-Halten tut.
        ids: ril ? { ril100: ril } : undefined,
    };
}

/**
 * Sortiert Suchtreffer: exakter Name zuerst, dann Namen, die mit dem Suchbegriff beginnen, dann
 * der Rest; innerhalb einer Gruppe kürzere Namen zuerst. So steht bei „hannover" der Hauptbahnhof
 * vor „Hannover-Messe/Laatzen".
 *
 * @param stops Die Treffer
 * @param query Der Suchbegriff
 */
export function sortSearchResults(stops: readonly Hafas.Stop[], query: string): Hafas.Stop[] {
    const needle = query.trim().toLowerCase();
    const rank = (stop: Hafas.Stop): number => {
        const name = (stop.name ?? '').toLowerCase();
        if (name === needle) {
            return 0;
        }
        if (name.startsWith(needle)) {
            return 1;
        }
        return 2;
    };
    return [...stops].sort((a, b) => {
        const byRank = rank(a) - rank(b);
        if (byRank !== 0) {
            return byRank;
        }
        return (a.name ?? '').length - (b.name ?? '').length || (a.name ?? '').localeCompare(b.name ?? '');
    });
}

/**
 * Holt aus einer Fehlerantwort den aussagekräftigen Teil. Die APIs liefern je nach Fehler JSON
 * (`{"detail": …}`), XML (`<moreInformation>`) oder Freitext.
 *
 * @param text Der Antworttext
 */
export function describeErrorBody(text: string): string {
    const trimmed = (text ?? '').trim();
    if (!trimmed) {
        return '';
    }
    try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
            const message = parsed.detail ?? parsed.moreInformation ?? parsed.message ?? parsed.title;
            if (typeof message === 'string' || typeof message === 'number') {
                return String(message).slice(0, 200);
            }
        }
    } catch {
        // kein JSON
    }
    const xmlInfo = /<moreInformation>([^<]*)<\/moreInformation>/.exec(trimmed);
    if (xmlInfo) {
        return xmlInfo[1].trim().slice(0, 200);
    }
    return trimmed.slice(0, 200);
}
