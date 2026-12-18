/* "Planla" mode: hypothetical services placed on the map, and what they would change on the map shown, computed in
   the browser (engine.js: Engine.patch). The points live only in this page and are never written to the database;
   "GeoJSON indir" saves them, so good locations can be added to the table services in QGIS on purpose. */
import { $, nf, pf, iconSvg, state, loadEngine } from './shared.js';
import { TM } from './engine.js';
import { categories, subName } from './categories.js';
import { pixel, paintCanvas } from './grids.js';
import { map, showPlanCells, showWalkTime } from './layers.js';
import { drawPopulationTable } from './population.js';
import { drawDensity } from './density.js';
import { update } from './current_map.js';
import { closePlace } from './place_card.js';

const affects = sub => state.shown.subs.has(sub);   // does a point of `sub` change the map shown now?

// Planned points: a ring with its number, and a dashed line to the street point it is tied to. Their properties: sub,
// snap (Engine.snap), street (that point, EPSG:3857), lastGood (the last place with a street near), order, num.
const planSource = new ol.source.Vector();
const planLayer = new ol.layer.Vector({ source: planSource, zIndex: 6, visible: false, style: f => {
  const colour = affects(f.get('sub')) ? '#1f1f1f' : '#9a9a9a', street = f.get('street');
  return [
    ...(street ? [new ol.style.Style({
      geometry: new ol.geom.LineString([f.getGeometry().getCoordinates(), street]),
      stroke: new ol.style.Stroke({ color: colour, width: 1.5, lineDash: [4, 3] }) })] : []),
    new ol.style.Style({
      image: new ol.style.Circle({ radius: 9, fill: new ol.style.Fill({ color: '#ffffff' }),
                                   stroke: new ol.style.Stroke({ color: colour, width: 2.5 }) }),
      text: new ol.style.Text({ text: String(f.get('num')), font: '700 11px system-ui, sans-serif',
                                fill: new ol.style.Fill({ color: colour }) }) })];
} });
const planPointAt = px => map.forEachFeatureAtPixel(px, x => x, { layerFilter: l => l === planLayer, hitTolerance: 4 });
// Drag a point: recompute while dragging (at most once per frame) and on release.
const translate = new ol.interaction.Translate({ layers: [planLayer], hitTolerance: 4 });
translate.setActive(false);

let counter = 0, computeNo = 0;

// Open / close the mode.
async function setMode(planning) {
  if (planning === state.planMode) return;
  const buttons = [$('modeExplore'), $('modePlan')];
  if (!state.engine) {
    buttons.forEach(b => b.disabled = true);
    const loaded = await loadEngine($('planStatus'));
    buttons.forEach(b => b.disabled = false);
    if (!loaded) return;
  }
  state.planMode = planning;
  buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === 1 ? planning : !planning)));
  $('planCard').hidden = !planning;
  planLayer.setVisible(planning);
  showWalkTime();   // with or without the changed cells
  translate.setActive(planning);
  map.getTargetElement().style.cursor = planning ? 'crosshair' : '';
  if (planning) closePlace();
  update();   // with or without the planned points; search results' map gives way to the chips' and returns
}

// The subcategory to add follows the map: one of those the map measures.
export function followMapSub() {
  const select = $('planSub'), { subs } = state.shown;
  if (subs.size && !subs.has(select.value)) select.value = [...subs][0];
}

// Tie a point (EPSG:3857) to the nearest street, as step 8 ties a service: null if none within 1,200 m.
function tie(coord) {
  const e = state.engine, snap = e.snap(...e.toOff(...TM.from3857(...coord)));
  return snap && { snap, street: TM.to3857(...e.fromOff(snap.px, snap.py)) };
}

export function planClick(evt) {
  if (planPointAt(evt.pixel)) return;
  const t = tie(evt.coordinate);
  if (!t) { $('planNote').textContent = 'Bu noktanın 1.200 m yakınında yürünebilir yol yok.'; return; }
  planSource.addFeature(new ol.Feature({ geometry: new ol.geom.Point(evt.coordinate), sub: $('planSub').value,
                                         snap: t.snap, street: t.street, lastGood: evt.coordinate, order: ++counter }));
  renumber(); computePlan();
}
function removePoint(f) { planSource.removeFeature(f); renumber(); computePlan(); }
function pointMoved(f, done) {
  const t = tie(f.getGeometry().getCoordinates());
  if (!t) {   // no street near: back to the last good place
    if (done) f.getGeometry().setCoordinates(f.get('lastGood'));
    return;
  }
  f.setProperties({ snap: t.snap, street: t.street, lastGood: f.getGeometry().getCoordinates() });
  if (done) renumber();
  computePlan();
}

// The list of points, numbered in the order they were placed; points that do not change the map shown are greyed.
const orderedPoints = () => planSource.getFeatures().sort((a, b) => a.get('order') - b.get('order'));
const fadeList = () => orderedPoints().forEach((f, i) => { $('planList').children[i].className = affects(f.get('sub')) ? '' : 'faded'; });
function renumber() {
  const points = orderedPoints();
  points.forEach((f, i) => f.set('num', i + 1));
  $('planList').replaceChildren(...points.map(f => {
    const li = document.createElement('li'), b = document.createElement('button');
    li.innerHTML = `<span class="num">${f.get('num')}</span><span class="name">${iconSvg(f.get('sub'))}${subName(f.get('sub'))}` +
      `<span class="note"> · sokağa ${nf.format(Math.round(f.get('snap').off))} m</span></span>`;
    b.type = 'button'; b.textContent = 'sil'; b.onclick = () => removePoint(f);
    li.appendChild(b);
    return li;
  }));
  fadeList();
  $('planClear').disabled = $('planDownload').disabled = !points.length;
}

// Recompute the map shown with every point that changes it.
export async function computePlan() {
  if (!state.engine) return;
  const no = ++computeNo, shown = state.shown;
  planLayer.changed();
  fadeList();
  const points = planSource.getFeatures().filter(f => affects(f.get('sub')));
  if (!points.length) {
    state.plan = null;
    showPlanCells(null);
    $('planNote').textContent = planSource.getFeatures().length
      ? 'Eklenen noktalar bu haritayı etkilemiyor (başka kategori). Haritada gri görünürler.'
      : 'Henüz nokta yok: haritaya tıklayın.';
    drawPopulationTable();
    drawDensity();
    return;
  }
  const base = await (shown.costs ?? state.engine.costs(shown.code));
  if (no !== computeNo) return;   // a newer change came meanwhile
  const t0 = performance.now();
  const patch = state.engine.patch(base, points.map(f => f.get('snap')));
  state.plan = { shown, ...patch };
  showPlanCells(changedCells(patch));
  const ms = performance.now() - t0;
  drawPopulationTable();
  drawDensity();
  $('planNote').textContent = `Hesap ${nf.format(Math.round(ms))} ms: ${nf.format(patch.reached)} düğüme yeni yol, ` +
    `${pf.format(patch.w * patch.h * 625 / 1e6)} km² yeniden hesaplandı. Haritada çerçeveli hücreler: daha yakın bir süre kuşağına geçen yerler.`;
}

// The grid of cells that moved into a nearer band (Engine.patch's band), in the band's colour, with their outline:
// every cell side between a changed and an unchanged cell, as EPSG:3857 segments.
function changedCells(patch) {
  const { w, h, c0, r0, band } = patch;
  const colour = [0, ...['--band-1', '--band-2', '--band-3'].map(pixel)];
  const canvas = paintCanvas(null, w, h, px => { for (let i = 0; i < band.length; i++) if (band[i]) px[i] = colour[band[i]]; });
  const m = state.engine.m, edges = [], corners = new Map();
  const corner = (c, r) => {
    const key = r * (w + 1) + c;
    let p = corners.get(key);
    if (!p) corners.set(key, p = TM.to3857(m.origin[0] + (c0 + c) * m.cell, m.origin[1] - (r0 + r) * m.cell));
    return p;
  };
  const changed = (c, r) => c >= 0 && r >= 0 && c < w && r < h && band[r * w + c] > 0;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    if (!changed(c, r)) continue;
    if (!changed(c, r - 1)) edges.push(...corner(c, r), ...corner(c + 1, r));
    if (!changed(c, r + 1)) edges.push(...corner(c, r + 1), ...corner(c + 1, r + 1));
    if (!changed(c - 1, r)) edges.push(...corner(c, r), ...corner(c, r + 1));
    if (!changed(c + 1, r)) edges.push(...corner(c + 1, r), ...corner(c + 1, r + 1));
  }
  return { canvas, c0, r0, w, h, cell: m.cell, tile: 64, edges };
}

// Save the points (WGS 84 GeoJSON) to add good ones to the table services in QGIS later; nothing is written here.
// The properties are named as the table's columns.
function downloadPlan() {
  const features = planSource.getFeatures().sort((a, b) => a.get('num') - b.get('num')).map(f => {
    const c = f.getGeometry().getCoordinates(), [lon, lat] = TM.toLonLat3857(...c), [E, N] = TM.from3857(...c);
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [+lon.toFixed(7), +lat.toFixed(7)] },
             properties: { num: f.get('num'), subcategory: f.get('sub'), subcategory_name: subName(f.get('sub')), name: null,
                           source: 'manual', x_5255: +E.toFixed(2), y_5255: +N.toFixed(2),
                           street_m: +f.get('snap').off.toFixed(1), note: 'Varsayımsal nokta (web sayfası, Planla kipi)' } };
  });
  const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', features }, null, 1)], { type: 'application/geo+json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'yeni_hizmetler.geojson';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// The subcategories a point can be, by category (once the category tree is read).
export function fillSubSelect() {
  $('planSub').innerHTML = categories.map(c => `<optgroup label="${c.name}">` +
    c.subs.map(s => `<option value="${s.code}">${s.name}</option>`).join('') + '</optgroup>').join('');
}

export function setup() {
  map.addLayer(planLayer);
  map.addInteraction(translate);
  let frame = 0;
  translate.on('translating', e => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; pointMoved(e.features.item(0), false); });
  });
  translate.on('translateend', e => { cancelAnimationFrame(frame); frame = 0; pointMoved(e.features.item(0), true); });
  // Right click on a point deletes it.
  map.getViewport().addEventListener('contextmenu', e => {
    if (!state.planMode) return;
    const f = planPointAt(map.getEventPixel(e));
    if (f) { e.preventDefault(); removePoint(f); }
  });
  $('modeExplore').onclick = () => setMode(false);
  $('modePlan').onclick = () => setMode(true);
  $('planClear').onclick = () => { planSource.clear(); renumber(); computePlan(); };
  $('planDownload').onclick = downloadPlan;
}
