/* The OpenLayers map and its layers: basemap, walking-time heatmaps (published tiles, computed here, what-if changes),
   districts, services. */
import { $, GS, WS, tms, wfsAdresi, opaklik, ikonYolu, sayfa } from './ortak.js';
import { izgaraCiz, izgaraKatmani, tuval, piksel } from './izgara.js';

// ---- Basemap ------------------------------------------------------------------------------------------------
// Drawn by GeoServer from the OSM data in PostGIS (layer group altlik), cached as JPEG tiles.
// Area the basemap covers (BBOX in scripts/common.sh): no tiles exist outside it, so none are asked for there.
const ALAN = ol.proj.transformExtent([32.30, 39.55, 33.20, 40.20], 'EPSG:4326', 'EPSG:3857');
const altlik = new ol.layer.Tile({
  extent: ALAN,
  source: new ol.source.XYZ({
    url: tms('altlik', 'jpeg'), crossOrigin: 'anonymous', transition: 0,
    // all of the page's credits (shown by the attribution control, top right)
    attributions: ['Harita ve hizmet verisi: © OpenStreetMap katkıcıları (ODbL), Geofabrik, 09.12.2026',
                   'Nüfus: WorldPop 2025 (CC BY 4.0)', 'Analiz: QGIS 3.34 (PyQGIS), PostGIS, GeoServer',
                   'Altlık harita: aynı OSM verisinden, GeoServer ile çizildi']
  })
});

// ---- Walking-time heatmaps ----------------------------------------------------------------------------------
// Published ones: one cached tile layer per map, made on first use and then kept, so switching back to a map needs no
// new requests. Only the one shown is visible. Their own class name gives the heatmaps their own canvas (OpenLayers
// otherwise draws layers with the same class on one shared canvas), so the what-if tool can cut its changed cells out
// without touching the basemap.
const sureKatmanlari = {};
function sureKatmani(kod) {
  if (!sureKatmanlari[kod]) {
    sureKatmanlari[kod] = new ol.layer.Tile({
      extent: ALAN, opacity: opaklik('sure'), visible: false, zIndex: 1, className: 'ol-layer sure-katmani',
      source: new ol.source.XYZ({ url: tms(`sure_${kod}`, 'png'), crossOrigin: 'anonymous', transition: 0 })
    });
    sureKatmanlari[kod].on('postrender', farkKes);
    map.addLayer(sureKatmanlari[kod]);
  }
  return sureKatmanlari[kod];
}

// Computed here (several chips, search results), in the bands' colours: on the published heatmaps' canvas, so the
// what-if tool can cut its changed cells out of it as well.
let hesapIzgara = null;
const hesapKatmani = izgaraKatmani(1, opaklik('sure'), () => hesapIzgara, 'ol-layer sure-katmani');
hesapKatmani.on('postrender', farkKes);
// Draw a computed map's minutes (Engine.surface) onto it, once per map.
export function hesapGoster(sonuc) {
  if (hesapIzgara?.sonuc === sonuc) return;
  const e = sayfa.motor, { width: W, height: H, cell } = e.m, dk = sonuc.minutes;
  const renk = ['--bant-1', '--bant-2', '--bant-3'].map(piksel);
  const canvas = tuval(hesapIzgara?.canvas, W, H, px => e.forEachPopulated((p, R, C) => {
    for (let k = 0; k < 16; k++) {
      const v = dk[16 * p + k];
      if (v >= 0) px[(R + (k >> 2)) * W + C + (k & 3)] = renk[v <= 5 ? 0 : v <= 10 ? 1 : 2];
    }
  }));
  hesapIzgara = { sonuc, canvas, c0: 0, r0: 0, w: W, h: H, cell, tile: 128 };
  hesapKatmani.getSource().changed();
}

// What the planned points change (yeni_hizmet.js): cells that moved into a nearer band, in the band's colour, outlined.
let farkIzgara = null;
const farkKatmani = izgaraKatmani(1.5, opaklik('sure'), () => farkIzgara);
export function farkGoster(izgara) {
  farkIzgara = izgara;
  farkKatmani.getSource().changed();
}
// The changed cells are cut out of the heatmap underneath (right after it is drawn), so their new colour is laid on the
// basemap once, as the heatmap's own cells are. Painted over the old colour, two see-through blues stacked into a
// darker shade than the same band next to it.
function farkKes(event) {
  if (!sayfa.ekleKipi || !farkIzgara || !event.target.getVisible()) return;
  const ctx = event.context, donustur = event.frameState.coordinateToPixelTransform;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 1;
  izgaraCiz(ctx, farkIzgara, ([x, y]) => ol.render.getRenderPixel(event,
    [donustur[0] * x + donustur[2] * y + donustur[4], donustur[1] * x + donustur[3] * y + donustur[5]]));
  ctx.restore();
}

// The heatmap of the map shown, if the "Yürüme süresi" box is ticked, and in the what-if mode its changes; all others
// hidden.
export function sureGoster() {
  const acik = $('chkSure').checked, h = sayfa.harita;
  if (h.kod) sureKatmani(h.kod);
  Object.entries(sureKatmanlari).forEach(([kod, l]) => l.setVisible(acik && kod === h.kod));
  hesapKatmani.setVisible(acik && !!h.sonuc);
  farkKatmani.setVisible(acik && sayfa.ekleKipi);
}
// Every heatmap layer so far, for the walking-time opacity slider (later ones start from its value).
export const sureKatmanlariHepsi = () => [...Object.values(sureKatmanlari), farkKatmani, hesapKatmani];

// Only used to build GetFeatureInfo addresses (WMS) for a click (nokta.js); it is not drawn.
export const sorguKaynagi = new ol.source.TileWMS({ url: GS + '/wms', params: { LAYERS: `${WS}:sure_ulasim` }, serverType: 'geoserver' });

// ---- District borders and names -----------------------------------------------------------------------------
// One image per view (ImageWMS), so each name is drawn once, not once per tile.
export const ilceler = new ol.layer.Image({
  zIndex: 2,
  source: new ol.source.ImageWMS({
    url: GS + '/wms', params: { LAYERS: `${WS}:ilceler` },
    serverType: 'geoserver', crossOrigin: 'anonymous', ratio: 1.2
  })
});

// ---- Services -----------------------------------------------------------------------------------------------
// From zoom 14 on, each service is drawn with its subcategory's icon on a white disc; further out there are too many
// (6,000+ bus stops) and they stay small dots.
const hizmetStil = new ol.style.Style({
  image: new ol.style.Circle({ radius: 4, fill: new ol.style.Fill({ color: '#1f1f1f' }),
                               stroke: new ol.style.Stroke({ color: '#ffffff', width: 1.5 }) })
});
const IKON_RES = 156543.03392804097 / 2 ** 13.5;   // EPSG:3857 resolution between zoom 13 and 14
const isaretler = {};
const isaret = kod => isaretler[kod] ??= new ol.style.Style({ image: new ol.style.Icon({
  // drawn at twice the size and shown at 24 px, so it stays sharp on high-density screens
  src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24">' +
    '<circle cx="12" cy="12" r="11" fill="#ffffff" stroke="#1f1f1f" stroke-width="1.2"/>' +
    `<g transform="translate(5 5) scale(0.9333)" fill="#1f1f1f">${ikonYolu(kod)}</g></svg>`),
  width: 24, height: 24 }) });
export const hizmetStili = (f, res) => res > IKON_RES ? hizmetStil : isaret(f.get('alt_kod'));
// Its source is the chosen chips' services or a search's results (harita.js).
export const hizmetler = new ol.layer.Vector({ minZoom: 11, zIndex: 3, style: hizmetStili });
// The services of some subcategories (WFS GeoJSON, filtered on the server with CQL), fetched once per choice and kept.
const hizmetKaynaklari = {};
export function hizmetKaynagi(altlar) {
  if (!altlar.length) return hizmetKaynaklari[''] ??= new ol.source.Vector();
  const filtre = `alt_kod IN (${altlar.map(a => `'${a}'`).join(',')})`;
  return hizmetKaynaklari[filtre] ??= new ol.source.Vector({
    format: new ol.format.GeoJSON(),
    url: wfsAdresi('hizmetler_v', { srsName: 'EPSG:3857', propertyName: 'ad,alt_kod,kaynak,geom', CQL_FILTER: filtre + ' AND aktif=true' })
  });
}

// ---- The map ------------------------------------------------------------------------------------------------
const kaynakEtiketi = document.createElement('span');
kaynakEtiketi.innerHTML = '© OpenStreetMap, WorldPop <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">' +
  '<circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
  '<path d="M8 7v4.5M8 4.2v1.4" stroke="currentColor" stroke-width="1.6"/></svg>';

export const map = new ol.Map({
  target: 'map', layers: [altlik, ilceler, hizmetler, hesapKatmani, farkKatmani],
  controls: ol.control.defaults.defaults({ zoom: false,
    attributionOptions: { collapsible: true, collapsed: true, label: kaynakEtiketi, collapseLabel: '×', tipLabel: 'Kaynaklar' } })
    .extend([new ol.control.Control({ element: $('kategoriler') }),
             new ol.control.Zoom({ target: 'zoomYeri', zoomInTipLabel: 'Yakınlaştır', zoomOutTipLabel: 'Uzaklaştır' })]),
  // no double-click zoom: a click then shows its walking times at once ('singleclick' waits 250 ms to rule out a double click)
  interactions: ol.interaction.defaults.defaults({ doubleClickZoom: false }),
  view: new ol.View({
    center: ol.proj.fromLonLat([32.80, 39.93]), zoom: 11, maxZoom: 18,
    // The whole viewport stays inside the area the basemap covers, so no empty space past its tiles shows. This also
    // sets how far out one can zoom (the area just fills the window's narrower side) and is resolved again on resize.
    // No elastic overshoot past the edges or the zoom limits.
    extent: ALAN, smoothExtentConstraint: false, smoothResolutionConstraint: false
  })
});
