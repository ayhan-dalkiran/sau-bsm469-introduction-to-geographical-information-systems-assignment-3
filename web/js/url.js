/* The page address follows the chips, the legend card and the search bar, so a reload or a shared link shows the
   same map:
     ?category=transport,health                 whole categories ("Tümü"); empty: none
     &sub=pharmacy,park                         single subcategories; their category comes with them
     &layers=walk,density,services,districts    the layers that are on; empty: none
     &opacity=walk:60,districts:40              opacities in %
     &search=atatürk                            a search's results; category and sub are then the chips narrowing them
     &search=Kızılay&place=32.85412,39.92077    a picked suggestion: its name and place (many streets and stops share
                                                a name)
   What is as on a fresh page is left out; unknown codes are ignored. The map's position and planned services are not
   in it, so while the "Planla" mode is open over search results, the address is that of the results. */
import { state } from './shared.js';
import { categories, chosenSubs } from './categories.js';
import { legendLayers } from './legend.js';

export const urlList = name => new URLSearchParams(location.search).get(name)?.split(',').filter(Boolean);   // undefined: not there

// Nothing is written before everything in the address has been read (main.js).
let ready = false;
export function urlReady() { ready = true; writeUrl(); }

export function writeUrl() {
  if (!ready) return;
  const { search, searchedPlace } = state, choice = search ? search.choice : state.choice;
  const chosen = categories.filter(c => choice.has(c.code));
  const whole = chosen.filter(c => !choice.get(c.code).size).map(c => c.code);
  const subs = chosen.flatMap(c => choice.get(c.code).size ? chosenSubs(choice, c).map(s => s.code) : []);
  const asFresh = !subs.length && (search ? !whole.length : whole.length === 1 && whole[0] === categories[0].code);
  const opacities = legendLayers.filter(l => l.slider.value !== l.slider.defaultValue).map(l => `${l.code}:${l.slider.value}`);
  const url = new URL(location.href), p = url.searchParams;
  const put = (name, list, needed) => needed ? p.set(name, list.join(',')) : p.delete(name);
  put('category', whole, !asFresh && (whole.length || !subs.length));
  put('sub', subs, subs.length);
  put('layers', legendLayers.filter(l => l.box.checked).map(l => l.code), legendLayers.some(l => l.box.checked !== l.box.defaultChecked));
  put('opacity', opacities, opacities.length);
  put('search', [search?.text ?? searchedPlace?.name], search || searchedPlace);
  put('place', searchedPlace ? ol.proj.toLonLat([searchedPlace.x, searchedPlace.y]).map(v => v.toFixed(5)) : [], !search && searchedPlace);
  url.search = p.toString().replace(/%2C/g, ',').replace(/%3A/g, ':');   // both are allowed there and easier to read
  // Replaced, not added to the history: the back button leaves the page instead of undoing chips one by one.
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}

// The choice in the address, or null if there is none (or nothing in it is known).
export function urlChoice() {
  const whole = urlList('category'), subs = urlList('sub');
  if (!whole && !subs) return null;
  const choice = new Map();
  for (const c of categories) {
    const chosen = c.subs.map(s => s.code).filter(s => subs?.includes(s));
    if (whole?.includes(c.code) || chosen.length === c.subs.length) choice.set(c.code, new Set());
    else if (chosen.length) choice.set(c.code, new Set(chosen));
  }
  return choice.size || !(whole?.length || subs?.length) ? choice : null;
}

// Put the address's layers and opacities into the legend card's boxes and sliders.
export function urlLayers() {
  const on = urlList('layers'), opacities = new Map(urlList('opacity')?.map(o => o.split(':')));
  const valid = on && (!on.length || legendLayers.some(l => on.includes(l.code)));
  for (const { code, box, slider } of legendLayers) {
    if (valid) box.checked = on.includes(code);
    if (/^\d{1,3}$/.test(opacities.get(code))) slider.value = +opacities.get(code);   // the slider keeps it within 0-100
  }
}
