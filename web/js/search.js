/* Search bar: finds districts, place names, streets, services and the page's own categories by name.

   The index (view search_v: name, district, position; 1.4 MB compressed) is read from GeoServer over WFS when the
   bar is first used, then searched in the browser, so results follow the typing. Picking a suggestion goes there;
   Enter (or the magnifier) without picking one shows everything found in place of the category: points, heatmap,
   population; the category chips then narrow the results down. */
import { $, wfs, iconSvg, PIN, state } from './shared.js';
import { TM } from './engine.js';
import { categories, CATEGORY_ICON, chooseCategory, subName } from './categories.js';
import { map, services } from './layers.js';
import { showSearch } from './current_map.js';
import { writeUrl } from './url.js';
import { closePlace } from './place_card.js';

const box = $('searchBox'), list = $('searchList'), clear = $('searchClear'), status = $('searchStatus');
const MAX_SUGGESTIONS = 8;

// "Çankaya", "CANKAYA" and "cankaya" are the same word: lower case by Turkish rules, then no accents or dots.
const plain = s => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Common abbreviations that are not the beginning of the full word ("cad", "sok", "bul" are).
const ABBREVIATIONS = { cd: 'cad', sk: 'sok', blv: 'bulvar', bulv: 'bulvar' };

// Labels of OSM place kinds, shown in the suggestions.
const PLACE_KIND = { town: 'İlçe merkezi', village: 'Köy', suburb: 'Mahalle', quarter: 'Semt', neighbourhood: 'Semt' };
const KIND_ORDER = { category: 0, district: 1, place: 2, street: 3, service: 4 };

// ---- Index --------------------------------------------------------------------------------------------------
// An entry of the index (search_v) or a category: {kind, subtype, name, district, x, y, ...}, plus here detail (what
// it is and where, as the suggestions show it), nameKey (its name, plain, with a leading space marking the start of
// every word) and fullKey (name and detail: "eczane mamak", "ataturk caddesi sincan").
const describe = o => o.kind === 'district' ? 'İlçe'
  : [o.kind === 'place' ? PLACE_KIND[o.subtype] : o.kind === 'street' ? 'Cadde / sokak' : subName(o.subtype), o.district]
    .filter(Boolean).join(' · ');
let index = null, indexLoading = null, indexFailed = false;
function loadIndex() {
  return indexLoading ??= wfs('search_v').then(data => {
    index = data.features.map(f => {
      const o = f.properties;
      o.detail = describe(o);
      o.nameKey = ' ' + plain(o.name ?? '');
      o.fullKey = `${o.nameKey} ${plain(o.detail)}`;
      return o;
    });
    indexFailed = false;
  }).catch(() => { indexFailed = true; indexLoading = null; });   // the next letter typed tries again
}
// The index's services, for the routes from a clicked place (place_card.js): {subtype, name, x, y, access ...}.
export async function indexServices() {
  await loadIndex();
  if (!index) throw new Error('arama dizini alınamadı');
  return index.filter(o => o.kind === 'service');
}
// Categories come from the page's own tree, so they can be found before the index has arrived.
const categoryEntries = () => categories.flatMap(c => [
  { kind: 'category', code: c.code, sub: null, name: c.name, detail: 'Kategori' },
  ...(c.subs.length > 1 ? c.subs.map(s => ({ kind: 'category', code: c.code, sub: s.code, name: s.name, detail: `Kategori · ${c.name}` })) : [])
]).map(o => (o.nameKey = ' ' + plain(o.name), o.fullKey = o.nameKey, o));

// Best match first: whole name, start of the name, start of its words, words of the description, anywhere in a word.
// Equal matches: categories, districts, places, streets, services; then the nearest to the map's centre.
function find(text) {
  const s = plain(text), words = s.split(' ').map(w => ABBREVIATIONS[w] ?? w), [mx, my] = map.getView().getCenter();
  const score = o => {
    if (o.nameKey === ' ' + s) return 0;
    if (o.nameKey.startsWith(' ' + s)) return 1;
    if (words.every(w => o.nameKey.includes(' ' + w))) return 2;
    if (words.every(w => o.fullKey.includes(' ' + w))) return 3;
    return s.length > 2 && words.every(w => o.nameKey.includes(w)) ? 4 : -1;
  };
  const found = [];
  for (const o of [...categoryEntries(), ...(index ?? [])]) {
    const p = score(o);
    if (p >= 0) found.push({ o, p, k: KIND_ORDER[o.kind], d: o.x == null ? 0 : Math.hypot(o.x - mx, o.y - my) });
  }
  return found.sort((a, b) => a.p - b.p || a.k - b.k || a.d - b.d);
}
// The suggestions: the best few with a name. One entry for a stop's two sides or a station's two directions (same name
// and kind within 600 map metres), and for a place OSM has twice.
function suggestions(text) {
  const out = [];
  for (const { o } of find(text)) {
    if (!o.name || out.some(x => x.kind === o.kind && x.name === o.name && (o.kind === 'place' ? x.district === o.district
      : o.kind === 'service' && x.subtype === o.subtype && Math.hypot(x.x - o.x, x.y - o.y) < 600))) continue;
    if (out.push(o) === MAX_SUGGESTIONS) break;
  }
  return out;
}

// ---- List ---------------------------------------------------------------------------------------------------
let shownSuggestions = [], selected = -1;
function closeList() {
  list.hidden = true; status.textContent = '';
  shownSuggestions = []; selected = -1;
  box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant');
}
function mark(i) {
  selected = i;
  [...list.children].forEach((li, j) => li.setAttribute('aria-selected', String(i === j)));
  if (i < 0) box.removeAttribute('aria-activedescendant');
  else { box.setAttribute('aria-activedescendant', list.children[i].id); list.children[i].scrollIntoView({ block: 'nearest' }); }
}
function drawList() {
  const text = box.value;
  clear.hidden = !text;
  if (!text) { markPlace(null); clearResults(); }
  if (plain(text).length < 2) { closeList(); return; }
  shownSuggestions = suggestions(text);
  list.replaceChildren(...shownSuggestions.map((o, i) => {
    const li = document.createElement('li');
    li.id = `search-${i}`; li.setAttribute('role', 'option');
    const icon = o.kind === 'service' ? o.subtype : o.kind === 'category' ? o.sub ?? CATEGORY_ICON[o.code] : null;
    li.innerHTML = iconSvg(icon, 16);
    const name = document.createElement('span'), detail = document.createElement('span');
    name.textContent = o.name; detail.textContent = o.detail; detail.className = 'detail';   // names come from OSM: never as HTML
    li.append(name, detail);
    li.onclick = () => pick(o);
    return li;
  }));
  list.hidden = !shownSuggestions.length;
  box.setAttribute('aria-expanded', String(!!shownSuggestions.length));
  mark(-1);
  status.textContent = indexFailed ? 'Arama dizini yüklenemedi.' : !index ? 'Arama dizini yükleniyor…'
    : shownSuggestions.length ? '' : 'Sonuç bulunamadı.';
}

// ---- Going to a result --------------------------------------------------------------------------------------
const pinSource = new ol.source.Vector();
const pinLayer = new ol.layer.Vector({ source: pinSource, zIndex: 7, style: f => new ol.style.Style({
  image: new ol.style.Icon({ anchor: [0.5, 1], width: 34, height: 34, src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="68" height="68" viewBox="0 0 15 15">' +
    `<circle cx="7.5" cy="5.3" r="3" fill="#ffffff"/><path d="${PIN}" fill="#c5221f" stroke="#ffffff" stroke-width=".6"/></svg>`) }),
  text: new ol.style.Text({ text: f.get('name'), offsetY: 10, font: '600 13px system-ui, sans-serif',
    fill: new ol.style.Fill({ color: '#1f1f1f' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 4 }) }) }) });

const topPadding = () => $('categories').offsetHeight + 30;   // clear of the chips
function clearResults() { if (state.search) showSearch(null); }
// The place gone to (null: none): its pin, and its name and position in the page address. A district gets no pin.
function markPlace(o) {
  state.searchedPlace = o;
  pinSource.clear();
  if (o && o.kind !== 'district') pinSource.addFeature(new ol.Feature({ geometry: new ol.geom.Point([o.x, o.y]), name: o.name }));
  writeUrl();
}
// Where a found thing is reached, in EPSG:5255: a service's access points (a park's edge ...), else the point itself.
export function accessPoints(o) {
  if (!o.access) return [TM.from3857(o.x, o.y)];
  const v = o.access.split(' ').map(Number), points = [];
  for (let i = 0; i < v.length; i += 2) points.push([v[i], v[i + 1]]);
  return points;
}

// Enter without picking a suggestion: only what was found stays on the map, and the view takes it all in.
// narrow: for a search in the page address, the chips narrowing it; the layers then stay as the address has them.
async function showResults(narrow = null) {
  const text = box.value;
  if (plain(text).length < 2) { box.focus(); return; }
  if (!index) { drawList(); await loadIndex(); if (box.value !== text) return; }
  const found = find(text);
  // A category's or district's own name means that category or district, not everything that mentions it.
  const exact = found.find(f => f.p === 0 && (f.o.kind === 'category' || f.o.kind === 'district'));
  if (exact) { pick(exact.o, narrow ? 0 : 500); return; }
  let points = found.filter(f => f.o.kind !== 'category' && f.o.kind !== 'district');
  if (points.some(f => f.p < 4)) points = points.filter(f => f.p < 4);   // parts of words only if nothing else
  if (!index || !points.length) { drawList(); return; }
  markPlace(null);
  closeList();
  closePlace();
  showSearch({ text: text.trim(), choice: narrow ?? new Map(), points: points.map(({ o }) => {
    const sub = o.kind === 'service' ? o.subtype : null;
    return { sub, access: accessPoints(o), f: new ol.Feature({ geometry: new ol.geom.Point([o.x, o.y]), name: o.name,
                                                               subcategory: sub, label: sub ? null : o.detail }) };
  }) });
  const servicesBox = $('chkServices');
  if (!servicesBox.checked && !narrow) servicesBox.click();   // the layer was off: a search is meant to show something
  const view = map.getView();
  view.cancelAnimations();
  view.fit(services.getSource().getExtent(), { duration: narrow ? 0 : 500, maxZoom: 16,
    padding: [topPadding(), $('legend').offsetWidth + 30, 40, 40] });   // none behind the legend
}

function pick(o, duration = 500) {
  markPlace(null);
  clearResults();
  if (o.kind === 'category') {
    box.value = ''; clear.hidden = true;        // the chips show the choice
    closeList();
    chooseCategory(o.code, o.sub);
    return;
  }
  box.value = o.name; clear.hidden = false;
  closeList();
  closePlace();
  const view = map.getView();
  view.cancelAnimations();
  markPlace(o);
  if (o.x0 != null) view.fit([o.x0, o.y0, o.x1, o.y1], { duration, padding: [topPadding(), 40, 40, 40], maxZoom: 17 });
  else view.animate({ duration, center: [o.x, o.y], zoom: Math.max(view.getZoom(), o.kind === 'service' ? 17 : 15) });
}

// The search in the page address, when the page opens (main.js): a picked suggestion if it has a position, else results.
export async function searchFromUrl(text, place, narrow) {
  box.value = text; clear.hidden = false;
  if (place) {
    status.textContent = 'Arama dizini yükleniyor…';
    await loadIndex();
    if (box.value !== text) return;   // something else was typed meanwhile
    const distance = o => Math.hypot(o.x - place[0], o.y - place[1]);
    const same = (index ?? []).filter(o => o.name === text);
    if (same.length) { pick(same.reduce((a, b) => distance(b) < distance(a) ? b : a), 0); return; }
  }
  await showResults(narrow);
}

// ---- Keyboard and mouse -------------------------------------------------------------------------------------
export function setup() {
  map.addLayer(pinLayer);
  const refresh = () => { drawList(); if (!index) loadIndex().then(() => { if (document.activeElement === box) drawList(); }); };
  box.onfocus = () => { if (!index) loadIndex().then(() => { if (document.activeElement === box && box.value) drawList(); }); };
  box.oninput = refresh;
  box.onclick = () => { if (list.hidden && box.value) refresh(); };
  box.onblur = closeList;
  box.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) { refresh(); return; }
      const n = shownSuggestions.length, step = e.key === 'ArrowDown' ? 1 : -1;
      mark(selected < 0 ? (step > 0 ? 0 : n - 1) : (selected + step + n) % n);
    } else if (e.key === 'Enter') { if (selected >= 0) pick(shownSuggestions[selected]); else showResults(); }
    else if (e.key === 'Escape') closeList();
  };
  list.onmousedown = e => e.preventDefault();    // keep the focus in the box, so its blur does not close the list first
  $('searchGo').onmousedown = e => e.preventDefault();
  $('searchGo').onclick = () => showResults();
  clear.onclick = () => { box.value = ''; clear.hidden = true; markPlace(null); closeList(); clearResults(); box.focus(); };
}
