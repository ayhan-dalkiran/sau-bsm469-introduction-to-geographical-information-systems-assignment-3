/* Shared by the page's modules: GeoServer addresses, number formats, small helpers, service icons, the page's state
   and the loading of the walking-time engine.

   The modules: main.js starts the page; harita.js decides the map shown; katmanlar.js holds the OpenLayers map and
   its layers; kategori.js the chips; nufus.js the population table; lejant.js the legend card; yogunluk.js the density
   layer; nokta.js the clicked place's card; arama.js the search bar; yeni_hizmet.js the what-if tool; adres.js the page
   address; izgara.js draws the engine's grids; motor.js is the engine. Each module only declares at its top level;
   main.js wires them up (their kur() functions), so modules can import each other in a circle. */
import { Engine } from './motor.js';
import { IKONLAR } from './ikonlar.js';

export const WS = 'ankara15';
export const GS_ROOT = 'http://localhost:8080/geoserver', GS = `${GS_ROOT}/${WS}`;
// GeoWebCache (inside GeoServer) serves pre-rendered tiles: TMS addresses, y counted from the south.
export const tms = (layer, ext) => `${GS_ROOT}/gwc/service/tms/1.0.0/${WS}:${layer}@EPSG:900913@${ext}/{z}/{x}/{-y}.${ext}`;
export const nf = new Intl.NumberFormat('tr-TR');
export const pf = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const $ = id => document.getElementById(id);

// WFS GetFeature address of a layer of the workspace, as GeoJSON; params (a filter, fields ...) are added URL-encoded.
export const wfsAdresi = (typeName, params = {}) =>
  `${GS}/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=${WS}:${typeName}&outputFormat=application/json` +
  Object.entries(params).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
export async function wfs(typeName, params) {
  const r = await fetch(wfsAdresi(typeName, params));
  if (!r.ok) throw new Error(`WFS ${typeName}: HTTP ${r.status}`);
  return r.json();
}

// A layer's opacity (0-1): its slider's value in the legend card's row for that layer (data-katman in the markup).
export const opaklik = kod => document.querySelector(`[data-katman="${kod}"] input[type="range"]`).value / 100;

// ---- Service icons ------------------------------------------------------------------------------------------
// One glyph per subcategory (ikonlar.js: Maki, CC0), 15 x 15; a pin for found places and streets.
export const IGNE = 'M7.5 0.5C4.7 0.5 2.6 2.6 2.6 5.3C2.6 8.6 7.5 14.5 7.5 14.5S12.4 8.6 12.4 5.3C12.4 2.6 10.3 0.5 7.5 0.5Z' +
                    'M7.5 7.2A1.9 1.9 0 1 1 7.5 3.4A1.9 1.9 0 0 1 7.5 7.2Z';
export const ikonYolu = kod => IKONLAR[kod] ?? `<path d="${IGNE}"/>`;
export const ikonSvg = (kod, boy = 14) => `<svg class="ikon" viewBox="0 0 15 15" width="${boy}" height="${boy}" ` +
  `fill="currentColor" aria-hidden="true">${ikonYolu(kod)}</svg>`;

// ---- The page's state ---------------------------------------------------------------------------------------
// The map shown when no category is chosen (harita.js says what a map holds).
export const BOS_HARITA = { ad: 'kategori seçilmedi', bos: true, altlar: new Set(), nufus: async () => [] };
export const sayfa = {
  // The chosen chips: category -> set of its chosen subcategories; an empty set means all of them ("Tümü"). Several
  // chips together mean the nearest service of any of them, as a category means the nearest of any subcategory.
  secim: new Map(),
  // Search results shown in place of the chosen chips' services (arama.js): {no, metin, noktalar: [{alt (subcategory,
  // null for places and streets), f (feature), erisim (access points, EPSG:5255)}], secim}; null = none. The chips then
  // narrow the results down: their own choice, empty at first, is kept in arama.secim.
  arama: null,
  arananYer: null,      // the suggestion gone to last (arama.js): {ad, x, y ...}; null once the search bar is cleared
  harita: BOS_HARITA,   // the map shown now (harita.js)
  motor: null,          // the walking-time engine (motor.js), once loaded: motorYukle()
  ekleKipi: false,      // the "Yeni hizmet ekle" mode is on (yeni_hizmet.js)
  plan: null,           // what the planned points change on `harita`: {harita, ...Engine.patch()}; null if nothing
};

// ---- The walking-time engine --------------------------------------------------------------------------------
// The street network, population and gap data (about 12 MB, written by step 8 to web/data/), fetched once: by the
// what-if button, the density layer or a map computed here, whichever comes first. durum: the element that reports
// progress. Resolves to false on failure; a later call then tries again.
let motorYukleniyor = null;
export function motorYukle(durum) {
  return motorYukleniyor ??= (async () => {
    durum.textContent = 'Sokak ağı ve nüfus verisi yükleniyor…';
    const t0 = performance.now();
    try {
      const al = async (n, opt) => { const r = await fetch(`data/${n}`, opt); if (!r.ok) throw new Error(`${n}: HTTP ${r.status}`); return r; };
      sayfa.motor = await Engine.load((n, m) => al(`${n}?v=${m.version}`).then(r => r.arrayBuffer()),
                                      n => al(n, { cache: 'no-cache' }).then(r => r.json()));
    } catch (e) {
      durum.textContent = `Yüklenemedi: ${e.message}`;
      motorYukleniyor = null;
      return false;
    }
    const m = sayfa.motor.m, mb = Object.entries(m.files).filter(([n]) => !/^(cost|gap)_/.test(n)).reduce((s, [, v]) => s + v, 0) / 1e6;
    durum.textContent = '';
    $('yhBilgi').textContent = `Sokak ağı hazır: ${nf.format(m.vertices)} düğüm, ${nf.format(m.edges)} yol parçası, ` +
      `${pf.format(mb)} MB, ${pf.format((performance.now() - t0) / 1000)} s.`;
    return true;
  })();
}
