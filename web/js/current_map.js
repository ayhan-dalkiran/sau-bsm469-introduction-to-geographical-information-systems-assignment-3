/* The map shown now (state.shown) and what changes it: the chips, a search, the "Planla" mode.

   A map: {name, subs (set of the subcategories it measures), population() -> rows of the population table, and either
   code (a published map: tiles) or result (computed here by Engine.surface: several chips, or search results; with
   costs, the node costs, for chips, and searchText for a search)}. Heatmap, table, density layer, click card and the
   "Planla" mode all read it, so they change together, once a map is ready; the chips and the points change at once. */
import { $, nf, state, EMPTY_MAP, loadEngine } from './shared.js';
import { subsOf, codesOf, choiceName, activeChoice, drawChips } from './categories.js';
import { services, serviceSource, showWalkTime, showComputed } from './layers.js';
import { publishedPopulation, computedPopulation, drawPopulationTable } from './population.js';
import { refreshPlace } from './place_card.js';
import { drawDensity } from './density.js';
import { followMapSub, computePlan } from './plan.js';
import { writeUrl } from './url.js';

// After any change of the chips, the search or the mode.
export function update() { drawChips(); showPoints(); updateMap(); writeUrl(); }

// ---- Points -------------------------------------------------------------------------------------------------
// A search's results that the chips leave on the map.
export function foundPoints() {
  const { search } = state, subs = new Set(subsOf(search.choice));
  return search.points.filter(p => !search.choice.size || subs.has(p.sub));
}
// The points on the map: the chosen chips' services or, after a search, only what it found.
function showPoints() {
  services.setMinZoom(state.search ? -Infinity : 11);   // found points are shown however far out they reach
  const found = state.search && foundPoints();
  services.setSource(found ? new ol.source.Vector({ features: found.map(p => p.f) }) : serviceSource(subsOf(state.choice)));
  $('servicesName').textContent = found ? `Sonuçlar (${nf.format(found.length)})` : 'Hizmet noktaları';
}
// Show a search's results (search.js) or, with null, the chosen chips again. Chips pressed during a search stay chosen
// after it.
let searchNo = 0;
export function showSearch(results) {
  if (!state.planMode && state.search?.choice.size) state.choice = state.search.choice;
  state.search = results && { no: ++searchNo, choice: new Map(), ...results };
  update();
}

// ---- The map ------------------------------------------------------------------------------------------------
const mapCache = new Map();   // the last few maps, by mapKey()
let mapNo = 0;
const mapKey = () => `${state.search && !state.planMode ? state.search.no : ''}|${codesOf(activeChoice())}`;
async function updateMap() {
  const no = ++mapNo, status = $('layerStatus');
  const choice = activeChoice(), search = state.planMode ? null : state.search, codes = codesOf(choice), key = mapKey();
  const name = search ? `“${search.text}” sonuçları${choice.size ? ` · ${choiceName(choice)}` : ''}` : choiceName(choice);
  const subs = new Set(search ? [] : subsOf(choice));
  status.textContent = '';
  let m = search || codes.length ? mapCache.get(key) : EMPTY_MAP;
  if (!m && !search && codes.length === 1) m = { name, subs, code: codes[0], population: () => publishedPopulation(codes[0]) };
  if (!m) {
    if (!await loadEngine(status) || no !== mapNo) return;
    status.textContent = 'Yürüme süresi hesaplanıyor…';
    try {
      const e = state.engine, published = search ? null : await Promise.all(codes.map(c => e.costs(c)));
      await new Promise(r => setTimeout(r, 30));   // let the message be drawn: the computation takes about half a second
      if (no !== mapNo) return;   // a newer choice was made meanwhile
      const costs = published && e.nearest(published);
      const result = costs ? e.surface([], costs)
        : e.surface(foundPoints().flatMap(p => p.access).map(([E, N]) => e.snap(...e.toOff(E, N))).filter(Boolean));
      m = { name, subs, result, costs, searchText: search?.text, population: () => computedPopulation(result) };
    } catch (error) {   // the old map stays; say so instead of leaving "hesaplanıyor" there
      if (no === mapNo) status.textContent = `Harita hesaplanamadı: ${error.message}`;
      return;
    }
  }
  status.textContent = search && !foundPoints().length ? 'Seçili kategorilerde bu aramanın sonucu yok.' : '';
  mapCache.delete(key);
  mapCache.set(key, m);
  if (mapCache.size > 8) mapCache.delete(mapCache.keys().next().value);
  state.shown = m;
  if (m.result) showComputed(m.result);
  showWalkTime();
  drawPopulationTable();
  refreshPlace();
  if (state.planMode) { followMapSub(); computePlan(); } else drawDensity();
}
