/**
 * Aufräumen der optionalen Datenpunkt-Bäume einer Station bzw. Verbindung.
 *
 * Pro Eintrag gibt es zwei Schalter, die zusätzliche Bäume anlegen:
 *
 * | Schalter | Station | Verbindung |
 * |---|---|---|
 * | „Detail-Datenpunkte anlegen" | `Departures_XX.<Feld>` | `Journey_XX.<Feld>`, `Journey_XX.Leg_XX.*` |
 * | „Channel für NSPanel"        | `Departures_XX.nspanelDepN.*` | `Journey_XX.nspanelJourneyN.*` |
 *
 * Wird ein Schalter ausgeschaltet, schreibt der Adapter diese Datenpunkte nicht mehr — bis
 * 1.6.1 blieben sie aber als Leichen stehen: Die Garbage Collection setzte ihre Werte einmalig
 * auf Neutralwerte, danach rührte sie niemand mehr an. Wer die Objekte dann im Objektbaum
 * löschte, behielt die States zurück (ein Muster-Löschen nimmt nur Objekte mit), und die
 * Health-Prüfung des Admins meldet sie seitdem als „Dieser Zustand hat kein Objekt". Der
 * Adapter findet solche States selbst nicht wieder: `getStates()` fragt die Objektsicht
 * (`getObjectView('system', 'state')`), ein State ohne Objekt steht dort nicht drin.
 *
 * Deshalb räumt der Adapter beim Start auf, solange die Objekte noch da sind — `delObject` mit
 * `recursive: true` nimmt die zugehörigen States nachweislich mit.
 *
 * Diese Datei trifft nur die Entscheidung, welche IDs weg können; das Löschen erledigt der
 * Aufrufer. So ist die Logik ohne Adapter-Mock prüfbar.
 */

/** Art des Eintrags — bestimmt, wie die Kanäle unter dem Eintrag heißen. */
export type OptionalTreeKind = 'station' | 'journey';

/** Ein zu prüfender Eintrag aus der Konfiguration. */
export interface OptionalTreeEntry {
    /** Basis-ID des Eintrags, z.B. `public-transport.0.Stations.900120005`. */
    base: string;
    /** Station oder Verbindung. */
    kind: OptionalTreeKind;
    /** Schalter „Detail-Datenpunkte anlegen". */
    detail: boolean;
    /** Schalter „Channel für NSPanel". */
    nspanel: boolean;
    /** Der Nutzer hat beim Ausschalten zugestimmt, die Detail-Datenpunkte zu entfernen. */
    removeDetail: boolean;
    /** Der Nutzer hat beim Ausschalten zugestimmt, den NSPanel-Zweig zu entfernen. */
    removeNspanel: boolean;
}

/** Kanalname je Art: `Departures_00`, `Journey_00`, … */
const CHANNEL_PATTERN: Record<OptionalTreeKind, RegExp> = {
    station: /^Departures_\d+$/,
    journey: /^Journey_\d+$/,
};

/** Name des NSPanel-Zweigs unterhalb eines Kanals: `nspanelDep0`, `nspanelJourney0`, … */
const NSPANEL_PATTERN: Record<OptionalTreeKind, RegExp> = {
    station: /^nspanelDep\d+$/,
    journey: /^nspanelJourney\d+$/,
};

/**
 * Baut die Basis-ID eines Eintrags — und normalisiert sie dabei wie `writedp`.
 *
 * Die IDs aus der Konfiguration sind die des Backends und enthalten je nach Netz verbotene
 * Zeichen: TRIAS und EFA liefern `de:08311:30605`, MOTIS `de-DELFI_de:12072:900245002`. Im
 * Objektbaum steht davon die bereinigte Form (`de_08311_30605`), weil `writedp` jede ID durch
 * `cleandp()` schickt. Wer die Basis aus der rohen Konfigurations-ID zusammensetzt, sucht an
 * einem Pfad, den es nicht gibt, und findet nie etwas — dieselbe Falle wie in #82.
 *
 * @param namespace Namensraum der Instanz, z.B. `public-transport.8`.
 * @param kind Station oder Verbindung.
 * @param id ID aus der Konfiguration, unbereinigt.
 * @param sanitize Die Normalisierung, also `library.cleandp`.
 * @returns Basis-ID, wie sie im Objektbaum steht.
 */
export function optionalTreeBase(
    namespace: string,
    kind: OptionalTreeKind,
    id: string,
    sanitize: (value: string) => string,
): string {
    return sanitize(`${namespace}.${kind === 'station' ? 'Stations' : 'Journeys'}.${id}`);
}

/**
 * Ermittelt die obersten IDs, die unter einem Eintrag nicht mehr geschrieben werden.
 *
 * Zurückgegeben werden nur die jeweils obersten Knoten (Kanal oder direktes Kind eines Kanals) —
 * der Aufrufer löscht rekursiv, Kinder müssen also nicht einzeln aufgeführt werden.
 *
 * Bewusst stehen bleiben:
 * - `Departures_XX`/`Journey_XX` selbst, **solange noch ein Schalter an ist**: Der Kanal wird dann
 *   bei jedem Poll geschrieben, ein Löschen gäbe ein Pingpong aus Löschen und Anlegen.
 * - `Journey_XX.json`: wird geschrieben, sobald einer der beiden Schalter an ist.
 * - alles außerhalb der Kanäle (`json`, `enabled`, `countDepartures`, `info.*`,
 *   `StationFrom/StationTo`): davon hängt kein Schalter ab.
 *
 * @param ids Vorhandene Objekt-IDs unterhalb von `entry.base` (aus `getForeignObjects`).
 * @param entry Der Eintrag mit seinen beiden Schaltern.
 * @returns Alphabetisch sortierte, doppelfreie Liste der zu löschenden IDs.
 */
export function obsoleteOptionalIds(ids: string[], entry: OptionalTreeEntry): string[] {
    // Entfernt wird nur, wozu der Nutzer beim Ausschalten ausdrücklich Ja gesagt hat. Ohne seine
    // Zustimmung bleibt alles stehen: Ein abgeschalteter Zweig ist laut Admin-Doku ohnehin kein
    // Health-Befund („a device that the user switched off … No: the user knows it"), und an einem
    // Datenpunkt können history, Raum/Gewerk, Aliase und Skriptverweise hängen, die mit
    // `delObject` unwiederbringlich verschwinden.
    const dropDetail = !entry.detail && entry.removeDetail;
    const dropNsPanel = !entry.nspanel && entry.removeNspanel;
    if (!dropDetail && !dropNsPanel) {
        return [];
    }

    const prefix = `${entry.base}.`;
    const channelPattern = CHANNEL_PATTERN[entry.kind];
    const nspanelPattern = NSPANEL_PATTERN[entry.kind];
    // Gibt es unter dem Eintrag überhaupt einen NSPanel-Zweig? War der Schalter nie an, steht dort
    // auch nichts, wofür eine Zustimmung nötig wäre.
    const hasNsPanelChild = ids.some(id => {
        const parts = id.startsWith(prefix) ? id.slice(prefix.length).split('.') : [];
        return parts.length > 1 && channelPattern.test(parts[0]) && nspanelPattern.test(parts[1]);
    });
    // Sind beide Schalter aus, schreibt der Adapter unter dem Eintrag gar nichts mehr — weder
    // bei Stationen (`departure.ts`: `if (Nspanel || CreateDetailDatapoints)` um
    // `writeBaseStates()`, der Kanal entsteht erst darin) noch bei Verbindungen. Dann kann der
    // Kanal selbst mit weg, sonst bliebe eine leere Hülle für immer stehen. Voraussetzung ist die
    // Zustimmung zu allem, was noch darunter liegt: zum Detail-Zweig in jedem Fall, zum
    // NSPanel-Zweig nur, wenn es ihn überhaupt gibt.
    const dropWholeChannel = dropDetail && !entry.nspanel && (dropNsPanel || !hasNsPanelChild);
    const obsolete = new Set<string>();

    for (const id of ids) {
        if (!id.startsWith(prefix)) {
            continue;
        }
        const parts = id.slice(prefix.length).split('.');
        const channel = parts[0];
        if (!channelPattern.test(channel)) {
            continue;
        }
        if (dropWholeChannel) {
            obsolete.add(`${prefix}${channel}`);
            continue;
        }
        const child = parts[1];
        if (child === undefined) {
            // Der Kanal selbst bleibt stehen, solange unter ihm noch etwas geschrieben wird.
            continue;
        }
        const isNsPanel = nspanelPattern.test(child);
        if (isNsPanel ? dropNsPanel : dropDetail && child !== 'json') {
            obsolete.add(`${prefix}${channel}.${child}`);
        }
    }

    return [...obsolete].sort();
}
