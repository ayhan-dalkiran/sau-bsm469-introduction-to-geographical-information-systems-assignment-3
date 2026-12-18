/* A click on the map (outside the "Planla" mode): walking time from that place to every subcategory (one
   GetFeatureInfo over all published rasters), in a card at the bottom left above the mode switch, a marker on the
   place itself, and the walk to the nearest service of every subcategory the card shows within 15 minutes. Hovering
   over a service point: its name.

   The routes are found in the browser, on the engine's street graph (engine.js), the way step 8 measures: from the
   place straight to a street as the published map reaches it (Engine.reachFrom), along the streets (one Dijkstra),
   and from the street straight to an access point of a service (the search index has them: a point service's own
   position, points along an area's edge). So each route goes to the service the card's time is measured to, and
   there is a route for every subcategory the card shows within 15 minutes. */
import { $, WS, iconSvg, state, loadEngine } from './shared.js';
import { TM } from './engine.js';
import { categories, subName } from './categories.js';
import { map, querySource, services, serviceStyle } from './layers.js';
import { foundPoints } from './current_map.js';
import { indexServices, accessPoints } from './search.js';

const card = $('placeCard'), body = $('placeBody'), routeNote = $('placeRouteNote');
const SEARCH = 'search';   // the `sub` of a search's row and route, beside the subcategory codes
const SQUARE = 500;        // m: the services' access points are kept in squares of this size (serviceGrid)
let lastTimes = null, lastPlace = null, queryNo = 0;
const minText = v => v < 1 ? '<1' : String(Math.round(v));
const within = v => v != null && v >= 0;   // within 15 minutes (-1 = more, null = outside the populated area)

// The clicked place: a dark ring with a dot in the middle, on a white halo that keeps it visible on any heatmap colour.
const markerSource = new ol.source.Vector();
const ring = (colour, width) => new ol.style.Style({ image: new ol.style.Circle({ radius: 9, stroke: new ol.style.Stroke({ color: colour, width }) }) });
const markerLayer = new ol.layer.Vector({ source: markerSource, zIndex: 5, style: [
  ring('#ffffff', 5.5), ring('#1f1f1f', 2.5),
  new ol.style.Style({ image: new ol.style.Circle({ radius: 3, fill: new ol.style.Fill({ color: '#1f1f1f' }),
                                                    stroke: new ol.style.Stroke({ color: '#ffffff', width: 1.5 }) }) })] });

// Each route: the walk along the streets (part 'street', solid) and the straight parts from the place to the street and
// from the street to the service (part 'off', dotted), all with `sub` (the subcategory, or SEARCH); its end (part
// 'end'): the service, with its name. The routes of the map shown are drawn stronger; a route whose card row or
// service is under the pointer, in red.
const routeSource = new ol.source.Vector();
let highlighted = null;
const routeStyles = {};
const line = (colour, width, zIndex, dotted) => new ol.style.Style({ zIndex, stroke: new ol.style.Stroke({
  color: colour, width, lineCap: 'round', lineJoin: 'round', lineDash: dotted ? [0.1, width + 4] : undefined }) });
// A route's end is drawn with the services' own style, copied with a zIndex above every line's.
const endStyles = new Map();
function endStyle(s) {
  if (!endStyles.has(s)) { const copy = s.clone(); copy.setZIndex(10); endStyles.set(s, copy); }
  return endStyles.get(s);
}
function routeStyle(f, resolution) {
  if (f.get('part') === 'end') return endStyle(serviceStyle(f, resolution));
  const sub = f.get('sub'), dotted = f.get('part') === 'off';
  const kind = sub === highlighted ? 'highlight' : sub === SEARCH || state.shown.subs.has(sub) ? 'chosen' : 'other';
  return routeStyles[kind + dotted] ??= {
    highlight: [line('#ffffff', 8, 5, dotted), line('#c5221f', 4.5, 6, dotted)],
    chosen: [line('#ffffff', 7, 3, dotted), line('#1f1f1f', 3.5, 4, dotted)],
    other: [line('#ffffff', 5, 1, dotted), line('#3c4043', 2, 2, dotted)],
  }[kind];
}
// Under the services layer (3), so service points stay on top of the lines.
const routeLayer = new ol.layer.Vector({ source: routeSource, zIndex: 2.5, style: routeStyle });

export async function queryPlace(coord) {
  // Show the card and the marker at once; the values follow in a moment.
  const no = ++queryNo;
  lastTimes = null;
  body.innerHTML = '<div class="note">Hesaplanıyor…</div>';
  routeNote.textContent = '';
  card.hidden = false;
  markerSource.clear();
  markerSource.addFeature(new ol.Feature(new ol.geom.Point(coord)));
  routeSource.clear();
  highlight(null);
  const subs = categories.flatMap(c => c.subs);
  const layers = subs.map(s => `${WS}:walk_time_${s.code}`).join(',');
  // Asked at 2 m a pixel whatever the zoom: GeoServer reads the raster at the pixel's centre, so at the view's own
  // resolution (76 m at zoom 11) the value could come from a cell a pixel away from the place.
  const url = querySource.getFeatureInfoUrl(coord, 2, 'EPSG:3857', {
    INFO_FORMAT: 'application/json', QUERY_LAYERS: layers, LAYERS: layers, FEATURE_COUNT: subs.length
  });
  let data;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    data = await r.json();
  } catch (error) {
    if (no !== queryNo) return;
    body.innerHTML = '<div class="note"></div>';
    body.firstChild.textContent = `Yürüme süreleri alınamadı: ${error.message}`;
    return;
  }
  if (no !== queryNo) return;   // a newer click came meanwhile
  // One feature per raster, in QUERY_LAYERS order; GRAY_INDEX is the value (-1 = NoData).
  const minutes = {};
  data.features.forEach((f, i) => { minutes[subs[i].code] = f.properties.GRAY_INDEX; });
  lastPlace = coord;
  drawCard(lastTimes = minutes);
  keepVisible(coord);
  // The routes need the street graph and the services' access points: both are fetched once, on the first click.
  if (!state.engine || !serviceGrid) {
    routeNote.textContent = 'Yollar için sokak ağı yükleniyor…';
    try {
      const [loaded] = await Promise.all([loadEngine(routeNote), loadServiceGrid()]);
      if (!loaded) return;   // loadEngine() said why
    } catch (error) {
      if (no === queryNo) routeNote.textContent = `Yollar gösterilemedi: ${error.message}`;
      return;
    }
    if (no !== queryNo) return;
    routeNote.textContent = '';
  }
  drawRoutes();
  zoomToRoutes();
}

function drawCard(minutes) {
  const time = v => within(v) ? `<span class="min">${minText(v)} dk</span>` : '<span class="min none">15+ dk</span>';
  const shown = state.shown, toSearch = searchMinutes();   // a search's map is shown: its time comes first
  let html = (toSearch !== undefined ? `<div class="row chosen" id="placeSearch" data-sub="${SEARCH}"><span></span>${
    time(toSearch)}</div>` : '') + '<div class="groups">';
  for (const c of categories) {
    html += `<div class="group"><div class="group-title">${c.name}</div>`;
    for (const s of c.subs) {
      html += `<div class="row ${shown.subs.has(s.code) ? 'chosen' : ''}" data-sub="${s.code}">` +
              `<span>${iconSvg(s.code, 12)}${s.name}</span>${time(minutes[s.code])}</div>`;
    }
    html += '</div>';
  }
  body.innerHTML = html + '</div>';
  if (toSearch !== undefined) body.querySelector('#placeSearch span').textContent = shown.name;   // typed text: never as HTML
}
// The time to the search's results, when their map is shown (undefined if not).
function searchMinutes() {
  const shown = state.shown;
  return shown.searchText ? state.engine.minutesAt(shown.result.minutes, ...TM.from3857(...lastPlace)) : undefined;
}

// ---- Routes --------------------------------------------------------------------------------------------------
// The services' access points (EPSG:5255) in squares of SQUARE m, so a click looks only at those near it.
let serviceGrid = null, serviceGridLoading = null;
function loadServiceGrid() {
  return serviceGridLoading ??= indexServices().then(list => {
    const g = new Map();
    for (const o of list) for (const [E, N] of accessPoints(o)) {
      const key = `${Math.floor(E / SQUARE)},${Math.floor(N / SQUARE)}`;
      (g.get(key) ?? g.set(key, []).get(key)).push({ E, N, o });
    }
    serviceGrid = g;
  }).catch(error => { serviceGridLoading = null; throw error; });   // the next click tries again
}

// One Dijkstra from the clicked place, then for every subcategory within 15 minutes on the card its nearest access
// point and the walk to it. Fast (milliseconds): it runs again whenever the map shown changes.
function drawRoutes() {
  routeSource.clear();
  const e = state.engine, minutes = lastTimes, [E0, N0] = TM.from3857(...lastPlace);
  const starts = e.reachFrom(...e.toOff(E0, N0));
  if (!starts.length) return;
  // reachFrom() starts as the published map does, so a walk costs what the card says (the map was made from exact
  // node costs, the engine has them to the decimetre: a metre more covers that).
  const maxM = e.maxM + 1;
  e.dijkstra(starts, maxM);
  // sub -> [{E, N, o (the service: name, subtype), tie (its tie to the street); a search's result: f, its feature}]
  const targets = new Map();
  for (const s of categories.flatMap(c => c.subs)) if (within(minutes[s.code])) targets.set(s.code, []);
  // the map measures from the centre of the place's cell to the centre of a street sample's: from the place itself
  // a service within maxM may lie up to two half cell diagonals further
  const near = (E, N) => Math.hypot(E - E0, N - N0) <= maxM + 2 * e.m.cell;
  for (let i = Math.floor((E0 - maxM) / SQUARE); i <= Math.floor((E0 + maxM) / SQUARE); i++)
  for (let j = Math.floor((N0 - maxM) / SQUARE); j <= Math.floor((N0 + maxM) / SQUARE); j++)
    for (const t of serviceGrid.get(`${i},${j}`) ?? []) if (targets.has(t.o.subtype) && near(t.E, t.N)) targets.get(t.o.subtype).push(t);
  if (within(searchMinutes())) {
    targets.set(SEARCH, foundPoints().flatMap(p => p.access.map(([E, N]) => ({ E, N, o: p, f: p.f }))).filter(t => near(t.E, t.N)));
  }
  const toMap = ([x, y]) => TM.to3857(...e.fromOff(x, y));
  for (const [sub, list] of targets) {
    let best = null;
    for (const t of list) {
      t.tie ??= e.snap(...e.toOff(t.E, t.N)) ?? false;   // a service's tie to the street never changes: kept
      if (!t.tie) continue;
      const to = e.costTo(t.tie);
      if (to.cost <= maxM && (!best || to.cost < best.to.cost)) best = { t, to };
    }
    if (!best) continue;
    const { t, to } = best, path = e.pathTo(starts, to.node);
    if (!path) continue;
    const tie = [t.tie.px, t.tie.py], last = path.at(-1);
    if (tie[0] !== last[0] || tie[1] !== last[1]) path.push(tie);
    const service = TM.to3857(t.E, t.N), street = path.map(toMap);
    const f = t.f;   // a search's result has its feature (name, kind); a service of the index its fields
    routeSource.addFeatures([
      new ol.Feature({ part: 'street', sub, geometry: new ol.geom.LineString(street) }),
      new ol.Feature({ part: 'off', sub, geometry: new ol.geom.MultiLineString([[lastPlace, street[0]], [street.at(-1), service]]) }),
      new ol.Feature({ part: 'end', sub, geometry: new ol.geom.Point(service), minutes: sub === SEARCH ? searchMinutes() : minutes[sub],
                       metres: to.cost, name: f ? f.get('name') : t.o.name, subcategory: f ? f.get('subcategory') : t.o.subtype,
                       label: f?.get('label') }),
    ]);
  }
}

// The route of `sub` in red, and its card row marked (null: none).
function highlight(sub) {
  if (sub === highlighted) return;
  highlighted = sub;
  routeLayer.changed();
  body.querySelectorAll('.row.highlight').forEach(r => r.classList.remove('highlight'));
  if (sub && routeSource.getFeatures().some(f => f.get('sub') === sub)) body.querySelector(`.row[data-sub="${sub}"]`)?.classList.add('highlight');
}

// If the card covers the marker, move the map sideways so that the place shows right of the card.
function keepVisible(coord) {
  const px = map.getPixelFromCoordinate(coord);
  if (!px) return;
  const m = map.getTargetElement().getBoundingClientRect(), k = card.getBoundingClientRect(), pad = 30;
  const x = m.left + px[0], y = m.top + px[1];
  if (x > k.right + pad || y < k.top - pad) return;
  const view = map.getView(), centre = map.getPixelFromCoordinate(view.getCenter());
  view.animate({ center: map.getCoordinateFromPixel([centre[0] - (k.right + 2 * pad - x), centre[1]]), duration: 200 });
}

// Routes only a few pixels across (the whole city in view): zoom in to them, clear of the card, the chips and the
// legend. Closer in, the view stays as it is.
function zoomToRoutes() {
  const extent = routeSource.getExtent(), view = map.getView();
  if (ol.extent.isEmpty(extent) || Math.max(ol.extent.getWidth(extent), ol.extent.getHeight(extent)) / view.getResolution() >= 200) return;
  const m = map.getTargetElement().getBoundingClientRect(), left = card.getBoundingClientRect().right - m.left + 30;
  const right = $('legend').offsetWidth + 30, top = $('categories').offsetHeight + 30;
  view.cancelAnimations();
  view.fit(extent, { padding: [top, right, 40, m.width - left - right >= 250 ? left : 40], maxZoom: 16, duration: 400 });
}

// The map shown changed: the same place; the highlight changes, and with a search's map its route.
export function refreshPlace() {
  if (card.hidden || !lastTimes) return;
  drawCard(lastTimes);
  if (state.engine && serviceGrid) drawRoutes(); else routeLayer.changed();
}
export function closePlace() {
  card.hidden = true;
  markerSource.clear();
  routeSource.clear();
  highlight(null);
  queryNo++;
}

export function setup() {
  map.addLayer(routeLayer);
  map.addLayer(markerLayer);
  card.querySelector('.close').onclick = closePlace;
  // A card row under the pointer: its route in red.
  body.onpointerover = e => highlight(e.target.closest('.row[data-sub]')?.dataset.sub ?? null);
  body.onpointerleave = () => highlight(null);
  // Hover over a service point or a route's end: its name (not through the chips and buttons lying on the map); a
  // route's end also shows its walking time and its route in red.
  const tooltip = $('tooltip');
  map.on('pointermove', evt => {
    const f = evt.dragging || evt.originalEvent.target.closest('.ol-overlaycontainer-stopevent') ? null
      : map.forEachFeatureAtPixel(evt.pixel, x => x.get('part') === 'street' || x.get('part') === 'off' ? undefined : x,
                                  { hitTolerance: 3, layerFilter: l => l === services || l === routeLayer });
    const end = f?.get('part') === 'end' ? f : null;   // (the route lines are passed over)
    highlight(end ? end.get('sub') : null);
    if (!f) { tooltip.style.display = 'none'; return; }
    tooltip.textContent = `${f.get('label') ?? subName(f.get('subcategory'))}${f.get('name') ? ': ' + f.get('name') : ''}` +
      `${f.get('source') === 'manual' ? ' (elle eklendi)' : ''}${end ? ` · ${minText(end.get('minutes'))} dk yürüyerek` : ''}`;
    const r = map.getTargetElement().getBoundingClientRect();
    tooltip.style.left = (r.left + evt.pixel[0] + 12) + 'px';
    tooltip.style.top = (r.top + evt.pixel[1] + 12) + 'px';
    tooltip.style.display = 'block';
  });
}
