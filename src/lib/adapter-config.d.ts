// This file extends the AdapterConfig type from "@types/iobroker"

// Augment the globally declared type ioBroker.AdapterConfig
declare global {
    namespace ioBroker {
        interface AdapterConfig {
            serviceType: 'hafas' | 'motis' | 'efa' | 'trias' | 'openboards';
            profile?: string;
            /**
             * Zugangsschlüssel für TRIAS-Netze (`RequestorRef`). Anders als bei den übrigen
             * Backends braucht **jeder Anwender einen eigenen**, den er beim Anbieter beantragt.
             * Steht in `encryptedNative`, liegt also verschlüsselt in der Instanz-Konfiguration.
             */
            triasRequestorRef?: string;
            /**
             * Zugangsdaten für die DB-APIs OpenBoards/OpenStation (DB API Marketplace). Die DB vergibt
             * sie **je Anwender** für dessen Anwendung; ein mitgelieferter Schlüssel ist nicht erlaubt.
             * Der API-Key steht in `encryptedNative`, die Client-Id nur in `protectedNative`.
             */
            dbClientId?: string;
            dbApiKey?: string;
            clientName?: string;
            stationConfig?: StationConfig[];
            journeyConfig?: JourneyConfig[];
            pollInterval?: number;
            suppressInfoLogs?: boolean;
            delayOffset?: number;
            objectsWarnLimit?: number;
            logUnknownTokens?: boolean;
            logCompletelyJSON?: boolean;
        }

        interface StationConfig {
            id: string;
            name: string;
            customName?: string;
            enabled: boolean;
            numDepartures: number;
            offsetTime?: number;
            duration?: number;
            products: Products;
            availableProducts?: Products;
            client_profile: string;
            nspanel?: boolean;
            createDetailDatapoints?: boolean;
            /**
             * Antwort des Nutzers auf die Rückfrage beim Ausschalten von `createDetailDatapoints`:
             * true = die angelegten Datenpunkte dürfen entfernt werden. Fehlt der Wert, bleiben sie
             * stehen — an einem Datenpunkt können history-Aufzeichnungen, Raum- und
             * Gewerkszuordnungen, Aliase und Verweise aus Skripten oder Vis hängen.
             */
            removeDetailDatapoints?: boolean;
            /** Dasselbe für den NSPanel-Zweig (`nspanel`). */
            removeNspanelDatapoints?: boolean;
        }

        interface Products {
            suburban?: boolean; // S-Bahn
            subway?: boolean; // U-Bahn
            tram?: boolean; // Straßenbahn
            bus?: boolean; // Bus
            ferry?: boolean; // Fähre
            regional?: boolean; // RE/RB (Regionalverkehr)
            regionalExpress?: boolean; // RE (Regional Express)
            nationalExpress?: boolean; // ICE (InterCity Express)
            national?: boolean; // IC/EC (InterCity)
            express?: boolean; // ICE/IC/EC (Express)
        }

        interface JourneyConfig {
            id: string;
            customName: string;
            enabled: boolean;
            numResults: number;
            fromStationId: string;
            fromStationName: string;
            toStationId: string;
            toStationName: string;
            availableProducts: Products;
            client_profile: string;
            departure?: string;
            arrival?: string;
            via?: string;
            stopovers?: boolean;
            transfers?: number;
            transferTime?: number;
            accessibility?: 'partial' | 'complete';
            bike?: boolean;
            nspanel?: boolean;
            createDetailDatapoints?: boolean;
            /**
             * Antwort des Nutzers auf die Rückfrage beim Ausschalten von `createDetailDatapoints`:
             * true = die angelegten Datenpunkte dürfen entfernt werden. Fehlt der Wert, bleiben sie
             * stehen — an einem Datenpunkt können history-Aufzeichnungen, Raum- und
             * Gewerkszuordnungen, Aliase und Verweise aus Skripten oder Vis hängen.
             */
            removeDetailDatapoints?: boolean;
            /** Dasselbe für den NSPanel-Zweig (`nspanel`). */
            removeNspanelDatapoints?: boolean;
        }
    }
}

// this is required so the above AdapterConfig is found by TypeScript / type checking
export {};
