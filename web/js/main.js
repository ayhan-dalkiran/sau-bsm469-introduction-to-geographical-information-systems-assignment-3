/* The page's start: wires the modules up (shared.js lists them), then reads the category tree and the page address. */
import { $, state } from './shared.js';
import { map } from './layers.js';
import { categories, loadCategories } from './categories.js';
import { update } from './current_map.js';
import { urlList, urlChoice, urlReady } from './url.js';
import * as legend from './legend.js';
import * as density from './density.js';
import * as placeCard from './place_card.js';
import * as plan from './plan.js';
import * as search from './search.js';

density.setup();
legend.setup();
placeCard.setup();
plan.setup();
search.setup();
map.on('click', evt => { if (state.planMode) plan.planClick(evt); else placeCard.queryPlace(evt.coordinate); });
legend.start();

async function start() {
  try {
    await loadCategories();
  } catch (error) {
    $('layerStatus').textContent = `Kategoriler GeoServer'dan alınamadı (${error.message}). GeoServer çalışınca sayfayı yenileyin.`;
    return;
  }
  plan.fillSubSelect();
  state.choice = urlChoice() ?? new Map([[categories[0].code, new Set()]]);
  const text = new URLSearchParams(location.search).get('search')?.trim(), lonLat = urlList('place')?.map(Number);
  const place = lonLat?.length === 2 && lonLat.every(Number.isFinite) ? ol.proj.fromLonLat(lonLat) : null;
  if (!text || place) update();   // a search's results come instead of the chips' map, not after it
  if (text) {
    await search.searchFromUrl(text, place, urlChoice() ?? new Map());
    if (!place && !state.search) update();   // nothing found, or a district's name
  }
  urlReady();
  // Only now: loading its data reports progress where update() has just cleared the last message.
  const densityBox = $('chkDensity');
  if (densityBox.checked) densityBox.dispatchEvent(new Event('change'));
}
start();
