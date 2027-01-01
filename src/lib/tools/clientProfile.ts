/**
 * Validierung des optionalen `client_profile` einer Stations-/Verbindungs-Konfiguration.
 *
 * Bisher war diese Logik byte-identisch in DepartureRequest, JourneysRequest und
 * StationRequest dupliziert – sie lebt jetzt an dieser einen Stelle.
 */

/**
 * Prüft, ob das in der Eintrags-Konfiguration angegebene `client_profile` zum aktuell
 * initialisierten Transport-Service passt, und wirft bei Abweichung einen Fehler.
 *
 * Format von `client_profile`: `"<serviceType>:<profile>"`, z.B. `"hafas:vbb"`, `"efa:vrr"`,
 * `"trias:bw"`.
 * - Der `serviceType` muss dem konfigurierten Service entsprechen.
 * - Das Profil wird bei **HAFAS, EFA und TRIAS** geprüft: dort wählt es das Verkehrsgebiet aus
 *   (bei EFA und TRIAS über das Netz auch dessen Basis-URL), ein Fehlbezug lieferte also still
 *   die Daten einer ganz anderen Region.
 * - `motis` und `openboards` kennen keine Profil-Auswahl – dort entscheidet allein der
 *   Service-Typ, ein evtl. angegebener Profil-Teil wird ignoriert.
 *
 * @param configuredServiceType Der konfigurierte Service-Typ (`adapter.config.serviceType`)
 * @param configuredProfile Das konfigurierte HAFAS-Profil (`adapter.config.profile`)
 * @param client_profile Das erwartete Client-Profil aus der Eintrags-Konfiguration (optional)
 */
export function validateClientProfile(
    configuredServiceType: string | undefined,
    configuredProfile: string | undefined,
    client_profile?: string,
): void {
    if (!client_profile) {
        return; // Keine Validierung wenn nicht angegeben
    }

    // Parse client_profile (z.B. "hafas:vbb" -> serviceType: "hafas", profile: "vbb")
    const parts = client_profile.split(':');
    const expectedServiceType = parts[0]; // 'hafas', 'motis', 'efa', 'trias' oder 'openboards'
    const expectedProfile = parts[1] || ''; // z.B. 'vbb', 'oebb', 'db'

    // Prüfe, ob der richtige Service-Typ initialisiert ist
    const currentServiceType = configuredServiceType || 'hafas';
    if (currentServiceType !== expectedServiceType) {
        throw new Error(
            `Wrong client type: Expected '${expectedServiceType}', but '${currentServiceType}' is initialized (client_profile: ${client_profile})`,
        );
    }

    // Prüfe das Profil (relevant bei HAFAS, EFA und TRIAS; motis und openboards haben ein festes Profil)
    const profileSelectsRegion =
        expectedServiceType === 'hafas' || expectedServiceType === 'efa' || expectedServiceType === 'trias';
    if (profileSelectsRegion && expectedProfile) {
        const currentProfile = configuredProfile || '';
        if (currentProfile !== expectedProfile) {
            throw new Error(
                `Wrong profile: Expected '${expectedProfile}', but '${currentProfile}' is configured (client_profile: ${client_profile})`,
            );
        }
    }
}
