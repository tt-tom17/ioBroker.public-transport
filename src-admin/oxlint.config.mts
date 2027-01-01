import { reactConfig } from '@iobroker/ox-config';

// Oxlint nimmt `options` nur in der Wurzelkonfiguration an, deshalb hier abgeschaltet.
// `jsx: "react-jsx"` in der tsconfig macht den React-Import überflüssig.
export default {
    ...reactConfig,
    options: undefined,
    rules: {
        'react/react-in-jsx-scope': 'off',
        // Drei Stellen setzen State in einem Effekt. Das ist ein echter Hinweis des
        // React-Compilers, aber kein Fehler — sichtbar als Warnung, bis er bewusst
        // abgearbeitet ist. Regeln der Wurzelkonfiguration gelten hier nicht.
        'react/set-state-in-effect': 'warn',
    },
};
