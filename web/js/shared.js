/* Shared by the page's modules: GeoServer addresses, number formats, small helpers, service icons, the page's state
   and the loading of the walking-time engine.

   The modules: main.js starts the page; current_map.js decides the map shown; layers.js holds the OpenLayers map and
   its layers; categories.js the chips; population.js the population table; legend.js the legend card; density.js the
   density layer; place_card.js the clicked place's card; search.js the search bar; plan.js the "Planla" (what-if)
   mode; url.js the page address; grids.js draws the engine's grids; engine.js is the engine. Each module only declares
   at its top level; main.js wires them up (their setup() functions), so modules can import each other in a circle. */
import { Engine } from './engine.js';
import { ICONS } from './icons.js';

export const WS = 'ankara15';
const GS_ROOT = 'http://localhost:8080/geoserver';
export const GS = `${GS_ROOT}/${WS}`;
// GeoWebCache (inside GeoServer) serves pre-rendered tiles: TMS addresses, y counted from the south.
export const tms = (layer, ext) => `${GS_ROOT}/gwc/service/tms/1.0.0/${WS}:${layer}@EPSG:900913@${ext}/{z}/{x}/{-y}.${ext}`;
export const nf = new Intl.NumberFormat('tr-TR');
export const pf = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const $ = id => document.getElementById(id);

// WFS GetFeature address of a layer of the workspace, as GeoJSON; params (a filter, fields ...) are added URL-encoded.
export const wfsUrl = (typeName, params = {}) =>
  `${GS}/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=${WS}:${typeName}&outputFormat=application/json` +
  Object.entries(params).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
export async function wfs(typeName, params) {
  const r = await fetch(wfsUrl(typeName, params));
  if (!r.ok) throw new Error(`WFS ${typeName}: HTTP ${r.status}`);
  return r.json();
}

// A layer's opacity (0-1): its slider's value in the legend card's row for that layer (data-layer in the markup).
export const opacity = code => document.querySelector(`[data-layer="${code}"] input[type="range"]`).value / 100;

// ---- Service icons ------------------------------------------------------------------------------------------
// One glyph per subcategory (icons.js: Maki, CC0), 15 x 15; a pin for found places and streets.
export const PIN = 'M7.5 0.5C4.7 0.5 2.6 2.6 2.6 5.3C2.6 8.6 7.5 14.5 7.5 14.5S12.4 8.6 12.4 5.3C12.4 2.6 10.3 0.5 7.5 0.5Z' +
                   'M7.5 7.2A1.9 1.9 0 1 1 7.5 3.4A1.9 1.9 0 0 1 7.5 7.2Z';
export const iconPath = code => ICONS[code] ?? `<path d="${PIN}"/>`;
export const iconSvg = (code, size = 14) => `<svg class="icon" viewBox="0 0 15 15" width="${size}" height="${size}" ` +
  `fill="currentColor" aria-hidden="true">${iconPath(code)}</svg>`;

// ---- The page's state ---------------------------------------------------------------------------------------
// The map shown when no category is chosen (current_map.js says what a map holds).
export const EMPTY_MAP = { name: 'kategori seçilmedi', empty: true, subs: new Set(), population: async () => [] };
export const state = {
  // The chosen chips: category -> set of its chosen subcategories; an empty set means all of them ("Tümü"). Several
  // chips together mean the nearest service of any of them, as a category means the nearest of any subcategory.
  choice: new Map(),
  // Search results shown in place of the chosen chips' services (search.js): {no, text, points: [{sub (subcategory,
  // null for places and streets), f (feature), access (access points, EPSG:5255)}], choice}; null = none. The chips
  // then narrow the results down: their own choice, empty at first, is kept in search.choice.
  search: null,
  searchedPlace: null,  // the suggestion gone to last (search.js): {name, x, y ...}; null once the search bar is cleared
  shown: EMPTY_MAP,     // the map shown now (current_map.js)
  engine: null,         // the walking-time engine (engine.js), once loaded: loadEngine()
  planMode: false,      // the "Planla" mode is on (plan.js)
  plan: null,           // what the planned points change on `shown`: {shown, ...Engine.patch()}; null if nothing
};

// ---- The walking-time engine --------------------------------------------------------------------------------
// The street network, population and gap data (about 12 MB, written by step 8 to web/data/), fetched once: by the
// "Planla" button, the density layer, a clicked place's routes or a map computed here, whichever comes first.
// status: the element that reports progress. Resolves to false on failure; a later call then tries again.
let engineLoading = null;
export function loadEngine(status) {
  return engineLoading ??= (async () => {
    status.textContent = 'Sokak ağı ve nüfus verisi yükleniyor…';
    const t0 = performance.now();
    try {
      const get = async (name, options) => {
        const r = await fetch(`data/${name}`, options);
        if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
        return r;
      };
      state.engine = await Engine.load((name, m) => get(`${name}?v=${m.version}`).then(r => r.arrayBuffer()),
                                       name => get(name, { cache: 'no-cache' }).then(r => r.json()));
    } catch (error) {
      status.textContent = `Yüklenemedi: ${error.message}`;
      engineLoading = null;
      return false;
    }
    const m = state.engine.m;
    const mb = Object.entries(m.files).filter(([name]) => !/^(cost|gap)_/.test(name)).reduce((s, [, size]) => s + size, 0) / 1e6;
    status.textContent = '';
    $('planInfo').textContent = `Sokak ağı hazır: ${nf.format(m.vertices)} düğüm, ${nf.format(m.edges)} yol parçası, ` +
      `${pf.format(mb)} MB, ${pf.format((performance.now() - t0) / 1000)} s.`;
    return true;
  })();
}
