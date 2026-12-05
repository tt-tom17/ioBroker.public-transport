import { I18n } from '@iobroker/gui-components';
import { Box } from '@mui/material';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { GeoSearchControl, OpenStreetMapProvider } from 'leaflet-geosearch';
import 'leaflet-geosearch/dist/geosearch.css';
import React, { useEffect, useRef } from 'react';

/**
 * Karte zur Wahl des Suchmittelpunkts der Umkreissuche (OpenStreetMap über Leaflet).
 *
 * **Warum Leaflet direkt und nicht `react-leaflet`?** `leaflet` und `leaflet-geosearch` stehen in
 * der Shared-Liste des Admin (`@iobroker/gui-components/modulefederation.admin.config.js`) und
 * werden deshalb zur Laufzeit von ihm bereitgestellt (1.9.4 / 5.3.0, `singleton: true`) – sie
 * landen also NICHT im Bundle dieses Adapters. `react-leaflet` steht dort nicht und würde
 * mitgebündelt; die imperative API kostet hier nur wenige Zeilen.
 *
 * **Beide Stylesheets werden hier bewusst selbst importiert.** Der Admin lädt zwar
 * `css/leaflet.css` global (geprüft in 8.3.25), aber das ist ein Interna, auf das sich ein
 * Adapter nicht verlassen sollte – und doppelt geladene, identische CSS-Regeln sind harmlos.
 * Das **geosearch-CSS fehlt im Admin dagegen komplett**: `leaflet-geosearch` steht nur in seinen
 * Module-Federation-Manifesten, in keiner seiner CSS-Dateien findet sich eine `geosearch`-Regel
 * (am 05.12.2026 alle CSS-Dateien unter `adminWww` durchsucht). Ohne diesen Import wäre das
 * Suchfeld unformatiert.
 *
 * **Bewusst keine `L.marker`:** Leaflets Standard-Marker lädt Bilddateien
 * (`marker-icon.png`/`marker-shadow.png`) über einen Pfad relativ zum CSS. Im Admin existieren
 * sie (`css/images/`), in der Vite-Simulation von `src-admin` aber nicht – ein Marker wäre dort
 * unsichtbar. `circleMarker` ist reines SVG und überall gleich sichtbar.
 */

/** Kachel-URL und Attribution. Attribution ist bei OSM Pflicht, nicht Dekoration. */
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** Zoomstufe beim Öffnen – ~1 km Bildbreite, passend zum Standard-Umkreis. */
const INITIAL_ZOOM = 15;

export interface NearbyMapResult {
    id: string;
    name: string;
    location?: { latitude?: number; longitude?: number };
}

interface NearbyMapProps {
    /** Aktueller Suchmittelpunkt; `null` = noch keiner gewählt. */
    center: { latitude: number; longitude: number } | null;
    /** Umkreis in Metern – wird als Kreis gezeichnet. */
    radius: number;
    /** Treffer der letzten Suche, werden als Punkte eingezeichnet. */
    results: NearbyMapResult[];
    /** Klick in die Karte oder Treffer der Ortssuche. */
    onCenterChange: (latitude: number, longitude: number) => void;
    /** Höhe der Karte in Pixeln. */
    height?: number;
}

const NearbyMap: React.FC<NearbyMapProps> = ({ center, radius, results, onCenterChange, height = 260 }) => {
    const boxRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<L.Map | null>(null);
    const centerLayerRef = useRef<L.LayerGroup | null>(null);
    const resultLayerRef = useRef<L.LayerGroup | null>(null);
    // Der Klick-Handler hängt an einem Ref, damit die Karte nur EINMAL erzeugt wird und der
    // Handler trotzdem immer die aktuelle Fassung aufruft (sonst bei jedem Render neu aufgebaut).
    const onCenterChangeRef = useRef(onCenterChange);
    onCenterChangeRef.current = onCenterChange;

    // Karte einmalig aufbauen und beim Entladen wieder abräumen.
    useEffect(() => {
        if (!boxRef.current || mapRef.current) {
            return;
        }
        const map = L.map(boxRef.current, { center: [51.1657, 10.4515], zoom: 5 });
        L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 19 }).addTo(map);

        centerLayerRef.current = L.layerGroup().addTo(map);
        resultLayerRef.current = L.layerGroup().addTo(map);

        map.on('click', (event: L.LeafletMouseEvent) => {
            onCenterChangeRef.current(event.latlng.lat, event.latlng.lng);
        });

        // Ortssuche in der Karte (Nominatim). Damit lässt sich der Mittelpunkt über einen Namen
        // finden, ohne ihn über ein Fahrplan-Backend aufzulösen – dort liefern manche Profile
        // gleichnamige Haltestellen in ganz anderen Städten.
        const control = new (GeoSearchControl as unknown as new (options: Record<string, unknown>) => L.Control)({
            provider: new OpenStreetMapProvider(),
            style: 'bar',
            showMarker: false,
            showPopup: false,
            autoClose: true,
            keepResult: true,
            searchLabel: I18n.t('stationSearch_map_search'),
        });
        map.addControl(control);
        map.on('geosearch/showlocation', (event: unknown) => {
            const found = (event as { location?: { y?: number; x?: number } }).location;
            if (typeof found?.y === 'number' && typeof found?.x === 'number') {
                // Nominatim nennt die Breite `y` und die Länge `x` – nicht lat/lng.
                onCenterChangeRef.current(found.y, found.x);
            }
        });

        mapRef.current = map;
        // Die Karte wird in einem Dialog geöffnet, der beim ersten Render noch animiert. Ohne
        // dieses nachgezogene invalidateSize bleibt sie teilweise grau, weil Leaflet die
        // Containergröße zu früh gemessen hat.
        const timer = setTimeout(() => map.invalidateSize(), 250);

        return () => {
            clearTimeout(timer);
            map.remove();
            mapRef.current = null;
        };
    }, []);

    // Mittelpunkt + Umkreis zeichnen und die Karte dorthin schwenken.
    useEffect(() => {
        const map = mapRef.current;
        const layer = centerLayerRef.current;
        if (!map || !layer) {
            return;
        }
        layer.clearLayers();
        if (!center) {
            return;
        }
        const point: L.LatLngExpression = [center.latitude, center.longitude];
        L.circle(point, { radius, color: '#1976d2', weight: 1, fillOpacity: 0.08 }).addTo(layer);
        L.circleMarker(point, { radius: 6, color: '#1976d2', fillColor: '#1976d2', fillOpacity: 1 }).addTo(layer);
        if (map.getZoom() < 10) {
            map.setView(point, INITIAL_ZOOM);
        } else {
            map.panTo(point);
        }
    }, [center, radius]);

    // Treffer einzeichnen – mit Namen als Tooltip.
    useEffect(() => {
        const layer = resultLayerRef.current;
        if (!layer) {
            return;
        }
        layer.clearLayers();
        for (const result of results) {
            const lat = result.location?.latitude;
            const lon = result.location?.longitude;
            if (typeof lat !== 'number' || typeof lon !== 'number') {
                continue;
            }
            L.circleMarker([lat, lon], {
                radius: 5,
                color: '#d32f2f',
                fillColor: '#d32f2f',
                fillOpacity: 0.9,
            })
                .bindTooltip(result.name)
                .addTo(layer);
        }
    }, [results]);

    return (
        <Box
            ref={boxRef}
            sx={{ height, width: '100%', borderRadius: 1, overflow: 'hidden', cursor: 'crosshair' }}
        />
    );
};

export default NearbyMap;
