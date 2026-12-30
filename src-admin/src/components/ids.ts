/**
 * Bereinigt eine Backend-ID für den Objektbaum — dieselbe Regel wie `library.cleandp()` im Adapter.
 *
 * TRIAS und EFA liefern IDs wie `de:08311:30605`, MOTIS `de-DELFI_de:12072:900245002`. Der
 * Doppelpunkt ist in ioBroker-IDs verboten, `writedp()` ersetzt ihn durch `_`. Wer im Admin einen
 * Pfad aus der rohen Konfigurations-ID zusammensetzt, zeigt deshalb auf einen Zweig, den es nicht
 * gibt — beim Löschen bleibt dann der ganze Baum stehen.
 *
 * @param id ID aus der Konfiguration.
 * @returns ID, wie sie im Objektbaum steht.
 */
export function cleanId(id: string): string {
    return id.replace(/[^0-9A-Za-z._-]/gu, '_');
}
