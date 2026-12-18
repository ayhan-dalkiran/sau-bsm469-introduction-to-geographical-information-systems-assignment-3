/* The OpenLayers map and its layers: basemap, walking-time heatmaps (published tiles, computed here, "Planla"
   changes), districts, services. */
import { $, GS, WS, tms, wfsUrl, opacity, iconPath, state } from './shared.js';
import { drawGrid, gridLayer, paintCanvas, pixel } from './grids.js';

// ---- Basemap ------------------------------------------------------------------------------------------------
// Drawn by GeoServer from the OSM data in PostGIS (layer group basemap), cached as JPEG tiles.
// Area the basemap covers (BBOX in scripts/common.sh): no tiles exist outside it, so none are asked for there.
const BASEMAP_EXTENT = ol.proj.transformExtent([32.30, 39.55, 33.20, 40.20], 'EPSG:4326', 'EPSG:3857');
const basemap = new ol.layer.Tile({
  extent: BASEMAP_EXTENT,
  source: new ol.source.XYZ({
    url: tms('basemap', 'jpeg'), crossOrigin: 'anonymous', transition: 0,
    // all of the page's credits (shown by the attribution control, top right)
    attributions: ['Harita ve hizmet verisi: © OpenStreetMap katkıcıları (ODbL), Geofabrik, 09.12.2026',
                   'Nüfus: WorldPop 2025 (CC BY 4.0)', 'Analiz: QGIS 3.34 (PyQGIS), PostGIS, GeoServer',
                   'Altlık harita: aynı OSM verisinden, GeoServer ile çizildi']
  })
});

// ---- Walking-time heatmaps ----------------------------------------------------------------------------------
// Published ones: one cached tile layer per map, made on first use and then kept, so switching back to a map needs no
// new requests. Only the one shown is visible. Their own class name gives the heatmaps their own canvas (OpenLayers
// otherwise draws layers with the same class on one shared canvas), so the "Planla" mode can cut its changed cells
// out without touching the basemap.
const WALK_CLASS = 'ol-layer walk-layer';
const walkLayers = {};
function walkLayer(code) {
  if (!walkLayers[code]) {
    walkLayers[code] = new ol.layer.Tile({
      extent: BASEMAP_EXTENT, opacity: opacity('walk'), visible: false, zIndex: 1, className: WALK_CLASS,
      source: new ol.source.XYZ({ url: tms(`walk_time_${code}`, 'png'), crossOrigin: 'anonymous', transition: 0 })
    });
    walkLayers[code].on('postrender', cutPlanCells);
    map.addLayer(walkLayers[code]);
  }
  return walkLayers[code];
}

// Computed here (several chips, search results), in the bands' colours: on the published heatmaps' canvas, so the
// "Planla" mode can cut its changed cells out of it as well.
let computedGrid = null;
const computedLayer = gridLayer(1, opacity('walk'), () => computedGrid, WALK_CLASS);
computedLayer.on('postrender', cutPlanCells);
// Draw a computed map's minutes (Engine.surface) onto it, once per map.
export function showComputed(result) {
  if (computedGrid?.result === result) return;
  const e = state.engine, { width: W, height: H, cell } = e.m, minutes = result.minutes;
  const colour = ['--band-1', '--band-2', '--band-3'].map(pixel);
  const canvas = paintCanvas(computedGrid?.canvas, W, H, px => e.forEachPopulated((p, R, C) => {
    for (let k = 0; k < 16; k++) {
      const v = minutes[16 * p + k];
      if (v >= 0) px[(R + (k >> 2)) * W + C + (k & 3)] = colour[v <= 5 ? 0 : v <= 10 ? 1 : 2];
    }
  }));
  computedGrid = { result, canvas, c0: 0, r0: 0, w: W, h: H, cell, tile: 128 };
  computedLayer.getSource().changed();
}

// What the planned points change (plan.js): cells that moved into a nearer band, in the band's colour, outlined.
let planGrid = null;
const planLayer = gridLayer(1.5, opacity('walk'), () => planGrid);
export function showPlanCells(grid) {
  planGrid = grid;
  planLayer.getSource().changed();
}
// The changed cells are cut out of the heatmap underneath (right after it is drawn), so their new colour is laid on the
// basemap once, as the heatmap's own cells are. Painted over the old colour, two see-through blues stacked into a
// darker shade than the same band next to it.
function cutPlanCells(event) {
  if (!state.planMode || !planGrid || !event.target.getVisible()) return;
  const ctx = event.context, t = event.frameState.coordinateToPixelTransform;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 1;
  drawGrid(ctx, planGrid, ([x, y]) => ol.render.getRenderPixel(event, [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]]));
  ctx.restore();
}

// The heatmap of the map shown, if the "Yürüme süresi" box is ticked, and in the "Planla" mode its changes; all others
// hidden.
export function showWalkTime() {
  const on = $('chkWalk').checked, m = state.shown;
  if (m.code) walkLayer(m.code);
  Object.entries(walkLayers).forEach(([code, l]) => l.setVisible(on && code === m.code));
  computedLayer.setVisible(on && !!m.result);
  planLayer.setVisible(on && state.planMode);
}
// Every heatmap layer so far, for the walking-time opacity slider (later ones start from its value).
export const allWalkLayers = () => [...Object.values(walkLayers), planLayer, computedLayer];

// Only used to build GetFeatureInfo addresses (WMS) for a click (place_card.js); it is not drawn.
export const querySource = new ol.source.TileWMS({ url: GS + '/wms', params: { LAYERS: `${WS}:walk_time_transport` }, serverType: 'geoserver' });

// ---- District borders and names -----------------------------------------------------------------------------
// One image per view (ImageWMS), so each name is drawn once, not once per tile.
export const districts = new ol.layer.Image({
  zIndex: 2,
  source: new ol.source.ImageWMS({
    url: GS + '/wms', params: { LAYERS: `${WS}:districts` },
    serverType: 'geoserver', crossOrigin: 'anonymous', ratio: 1.2
  })
});

// ---- Services -----------------------------------------------------------------------------------------------
// From zoom 14 on, each service is drawn with its subcategory's icon on a white disc; further out there are too many
// (6,000+ bus stops) and they stay small dots.
const serviceDot = new ol.style.Style({
  image: new ol.style.Circle({ radius: 4, fill: new ol.style.Fill({ color: '#1f1f1f' }),
                               stroke: new ol.style.Stroke({ color: '#ffffff', width: 1.5 }) })
});
const ICON_RESOLUTION = 156543.03392804097 / 2 ** 13.5;   // EPSG:3857 resolution between zoom 13 and 14
const markers = {};
const marker = code => markers[code] ??= new ol.style.Style({ image: new ol.style.Icon({
  // drawn at twice the size and shown at 24 px, so it stays sharp on high-density screens
  src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24">' +
    '<circle cx="12" cy="12" r="11" fill="#ffffff" stroke="#1f1f1f" stroke-width="1.2"/>' +
    `<g transform="translate(5 5) scale(0.9333)" fill="#1f1f1f">${iconPath(code)}</g></svg>`),
  width: 24, height: 24 }) });
export const serviceStyle = (f, resolution) => resolution > ICON_RESOLUTION ? serviceDot : marker(f.get('subcategory'));
// Its source is the chosen chips' services or a search's results (current_map.js).
export const services = new ol.layer.Vector({ minZoom: 11, zIndex: 3, style: serviceStyle });
// The services of some subcategories (WFS GeoJSON, filtered on the server with CQL), fetched once per choice and kept.
const serviceSources = {};
export function serviceSource(subs) {
  if (!subs.length) return serviceSources[''] ??= new ol.source.Vector();
  const filter = `subcategory IN (${subs.map(s => `'${s}'`).join(',')})`;
  return serviceSources[filter] ??= new ol.source.Vector({
    format: new ol.format.GeoJSON(),
    url: wfsUrl('services_v', { srsName: 'EPSG:3857', propertyName: 'name,subcategory,source,geom', CQL_FILTER: filter + ' AND active=true' })
  });
}

// ---- The map ------------------------------------------------------------------------------------------------
const creditsLabel = document.createElement('span');
creditsLabel.innerHTML = '© OpenStreetMap, WorldPop <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">' +
  '<circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
  '<path d="M8 7v4.5M8 4.2v1.4" stroke="currentColor" stroke-width="1.6"/></svg>';

export const map = new ol.Map({
  target: 'map', layers: [basemap, districts, services, computedLayer, planLayer],
  controls: ol.control.defaults.defaults({ zoom: false,
    attributionOptions: { collapsible: true, collapsed: true, label: creditsLabel, collapseLabel: '×', tipLabel: 'Kaynaklar' } })
    .extend([new ol.control.Control({ element: $('categories') }),
             new ol.control.Zoom({ target: 'zoomSlot', zoomInTipLabel: 'Yakınlaştır', zoomOutTipLabel: 'Uzaklaştır' })]),
  // no double-click zoom: a click then shows its walking times at once ('singleclick' waits 250 ms to rule out a double click)
  interactions: ol.interaction.defaults.defaults({ doubleClickZoom: false }),
  view: new ol.View({
    center: ol.proj.fromLonLat([32.80, 39.93]), zoom: 11, maxZoom: 18,
    // The whole viewport stays inside the area the basemap covers, so no empty space past its tiles shows. This also
    // sets how far out one can zoom (the area just fills the window's narrower side) and is resolved again on resize.
    // No elastic overshoot past the edges or the zoom limits.
    extent: BASEMAP_EXTENT, smoothExtentConstraint: false, smoothResolutionConstraint: false
  })
});
