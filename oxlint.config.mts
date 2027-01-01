import config from '@iobroker/ox-config';

// Die Admin-Oberfläche unter src-admin bringt ihre eigene Konfiguration mit (React); sie wird hier
// bewusst NICHT ausgeschlossen, denn ein Lauf in der Wurzel prüft beides — und nur dort sind die
// typabhängigen Regeln aktiv.
export default {
    ...config,
    rules: {
        // Beide Regeln bringt oxlint neu mit; sie melden echte Dinge, aber keine Fehler im Sinne
        // von "kaputt". Als Warnung sichtbar, bis sie bewusst abgearbeitet sind:
        // - require-await: acht Methoden sind async ohne await. Sie gehören zu einer durchgehend
        //   asynchronen Library-API; das Entfernen von async ändert ihre Signatur.
        // - set-state-in-effect: drei Stellen in der Admin-UI setzen State in einem Effekt.
        'typescript/require-await': 'warn',
        'react/set-state-in-effect': 'warn',
    },
    ignorePatterns: [...(config.ignorePatterns ?? []), '/admin/', '/widgets/', '/test/', '**/*.test.js'],
};
