import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { fetchText, findProvince, type IndexData } from '../data';
import { esc, title } from '../util';

interface PlaceProperties { name: string; slug: string | null; composite?: boolean }
type Places = FeatureCollection<Geometry, PlaceProperties>;
type Place = Feature<Geometry, PlaceProperties>;
const collection = (features: Place[]): Places => ({ type: 'FeatureCollection', features });
export interface LocationMap { select(province: string, town: string): Promise<void> }

const files = new Map<string, Promise<Places>>();
function load(url: string): Promise<Places> {
    let promise = files.get(url);
    if (!promise) {
        promise = fetchText(url).then(text => JSON.parse(text) as Places);
        files.set(url, promise);
        void promise.catch(() => files.delete(url));
    }
    return promise;
}

export async function createLocationMap(index: IndexData, onSelect: (province: string, town: string) => void): Promise<LocationMap> {
    // Fetch first so a failed initial load can be retried without a second map instance.
    const provinces = await load('/data/geo/provinces.json.gz');
    const container = document.getElementById('location-map')!;
    const status = document.getElementById('map-status')!;
    const label = document.getElementById('map-selection')!;
    const countryButton = document.getElementById('map-country') as HTMLButtonElement;
    const provinceButton = document.getElementById('map-province') as HTMLButtonElement;
    const retry = document.getElementById('map-retry')!;
    const map = L.map(container, { scrollWheelZoom: false, zoomControl: false, zoomSnap: 0.25, minZoom: 4, maxZoom: 13, attributionControl: true });
    L.control.zoom({ position: 'topright' }).addTo(map);
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution('<a href="https://github.com/faeldon/philippines-json-maps" target="_blank" rel="noopener noreferrer">PSGC 2023</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>');
    let selectedProvince = '';
    let selectedTown = '';
    let towns: L.GeoJSON | null = null;
    let revision = 0;
    let countryView = true;
    const country = L.geoJSON(collection(provinces.features.filter(f => !f.properties.composite)), {
        style: feature => provinceStyle(feature as Place),
        onEachFeature: (feature, layer) => connect(feature as Place, layer as L.Path, false),
    }).addTo(map);

    function provinceStyle(feature: Place): L.PathOptions {
        return { color: '#ffffff', weight: 1.3, fillColor: feature.properties.slug === selectedProvince ? '#ffdb58' : countryView ? '#94b6e7' : '#cddcee', fillOpacity: 1 };
    }
    function townStyle(feature: Place): L.PathOptions {
        return { color: '#ffffff', weight: 1.7, fillColor: feature.properties.slug === selectedTown ? '#ffdb58' : feature.properties.slug ? '#8daee0' : '#d8dde5', fillOpacity: 1 };
    }
    function connect(feature: Place, layer: L.Path, isTown: boolean) {
        const slug = feature.properties.slug;
        const valid = !!slug && (isTown ? !!findProvince(index, selectedProvince)?.province.cities.some(c => c.slug === slug) : !!findProvince(index, slug));
        const name = title(feature.properties.name);
        const activate = () => { if (valid) onSelect(isTown ? selectedProvince : slug!, isTown ? slug! : ''); };
        layer.bindTooltip(`${esc(name)}${valid ? '' : ' · No matching election place'}`, { sticky: true, className: 'kilala-map-tooltip' });
        layer.on('click', activate);
        layer.on('mouseover', () => layer.setStyle({ color: '#0038a8', weight: 2 }));
        layer.on('mouseout', () => layer.setStyle(isTown ? townStyle(feature) : provinceStyle(feature)));
        layer.on('add', () => {
            const element = layer.getElement();
            if (!element || !valid) return;
            element.setAttribute('tabindex', '0');
            element.setAttribute('role', 'button');
            element.setAttribute('aria-label', `Explore ${name}`);
            element.setAttribute('data-place', slug!);
            element.addEventListener('keydown', event => {
                const key = (event as KeyboardEvent).key;
                if (key === 'Enter' || key === ' ') { event.preventDefault(); event.stopPropagation(); activate(); }
            });
        });
    }
    function fit(layer: L.GeoJSON) {
        const bounds = layer.getBounds();
        if (bounds.isValid()) map.fitBounds(bounds, { padding: [25, 25], maxZoom: 11, animate: false });
    }
    function showCountry() {
        revision++;
        countryView = true;
        if (towns) { map.removeLayer(towns); towns = null; }
        country.setStyle(feature => provinceStyle(feature as Place));
        fit(country);
        status.textContent = 'Choose a province on the map. You can zoom in for smaller places.';
        retry.hidden = true;
    }
    countryButton.disabled = false;
    countryButton.addEventListener('click', showCountry);
    provinceButton.addEventListener('click', () => { if (selectedProvince) onSelect(selectedProvince, ''); });
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    observer.observe(container);
    showCountry();

    return {
        async select(province, town) {
            const token = ++revision;
            selectedProvince = province;
            selectedTown = town;
            const found = findProvince(index, province);
            const city = found?.province.cities.find(c => c.slug === town);
            label.textContent = found ? [city ? title(city.name) : '', title(found.province.name)].filter(Boolean).join(', ') : 'The Philippines';
            provinceButton.hidden = !found;
            if (!found) { showCountry(); return; }
            countryView = false;
            country.setStyle(feature => provinceStyle(feature as Place));
            if (towns) { map.removeLayer(towns); towns = null; }
            const provinceFeatures = provinces.features.filter(f => f.properties.slug === province);
            if (!provinceFeatures.length) {
                fit(country);
                status.textContent = 'No mapped boundary for this place. You can still explore its election records using the dropdowns.';
                retry.hidden = true;
                return;
            }
            fit(L.geoJSON(collection(provinceFeatures)));
            status.textContent = 'Opening the towns and cities…';
            retry.hidden = true;
            try {
                const cities = await load(`/data/geo/cities/${province}.json.gz`);
                if (token !== revision) return;
                towns = L.geoJSON(cities, { style: feature => townStyle(feature as Place), onEachFeature: (feature, layer) => connect(feature as Place, layer as L.Path, true) }).addTo(map);
                const selectedFeatures = cities.features.filter(f => f.properties.slug === town);
                if (selectedFeatures.length) fit(L.geoJSON(collection(selectedFeatures)));
                status.textContent = city && !selectedFeatures.length ? 'This town has no matching boundary. Its election records are still available below.' : 'Tap a town to see its election records. Yellow marks your selected place.';
            } catch {
                if (token !== revision) return;
                status.textContent = 'The town boundaries couldn’t load. The location dropdowns still work.';
                retry.hidden = false;
            }
        },
    };
}
