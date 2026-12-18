/* The category tree (from GeoServer) and the chips over the map that choose from it. */
import { $, nf, wfs, iconSvg, state } from './shared.js';
import { update } from './current_map.js';

// Category tree, filled from GeoServer (WFS of the view subcategories_v): [{code, name, subs: [{code, name, count}]}]
export const categories = [];
export const CATEGORY_ICON = { transport: 'bus', food: 'supermarket', education: 'school', health: 'hospital', green: 'park',
                               sport: 'pitch', culture: 'cinema_theatre', worship: 'place_of_worship', everyday: 'bank' };

// What a choice of chips (a Map as state.choice) holds: the chosen subcategories of category c; every chosen
// subcategory's code; the published maps that make it up (a whole category has its own); its name.
export const chosenSubs = (choice, c) => c.subs.filter(s => !choice.get(c.code).size || choice.get(c.code).has(s.code));
export const subsOf = choice => categories.filter(c => choice.has(c.code)).flatMap(c => chosenSubs(choice, c).map(s => s.code));
export const codesOf = choice => categories.filter(c => choice.has(c.code))
  .flatMap(c => choice.get(c.code).size ? chosenSubs(choice, c).map(s => s.code) : [c.code]);
export function choiceName(choice) {
  const names = categories.filter(c => choice.has(c.code)).flatMap(c => choice.get(c.code).size
    ? chosenSubs(choice, c).map(s => s.name) : [c.subs.length > 1 ? `${c.name} (tümü)` : c.name]);
  return names.length > 3 ? `${names.slice(0, 2).join(' + ')} + ${names.length - 2} seçim daha` : names.join(' + ');
}
export const subName = code => categories.flatMap(c => c.subs).find(s => s.code === code)?.name ?? code;

// The choice the chips show and change. In the "Planla" mode it is the page's own, also while results are shown: the
// planned services belong to the chosen categories.
export const activeChoice = () => state.search && !state.planMode ? state.search.choice : state.choice;

// Only this one (a category found by name).
export function chooseCategory(code, sub = null) {
  const single = categories.find(c => c.code === code).subs.length === 1;
  state.search = null;
  state.choice = new Map([[code, new Set(sub && !single ? [sub] : [])]]);
  update();
}

// ---- Chips --------------------------------------------------------------------------------------------------
// One chip per category. A category with one subcategory is switched on and off by its chip; any other is a dropdown
// chip: it opens a menu of "Tümü" and its subcategories, each ticked on and off there (the menu stays open meanwhile).
const hasSubs = c => c.subs.length > 1;
const CARET = '<svg class="caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" ' +
              'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function toggleCategory(code) {
  const choice = activeChoice();
  if (!choice.delete(code)) choice.set(code, new Set());
  update();
}
// A tick in a category's menu. sub = null: "Tümü", which switches the whole category on, or off if it was on.
// A set as long as the category's own means all of it (an empty set); an empty one, the category off.
function toggleSub(c, sub) {
  const choice = activeChoice(), all = choice.has(c.code) && !choice.get(c.code).size;
  const chosen = new Set(choice.has(c.code) ? chosenSubs(choice, c).map(s => s.code) : []);
  if (!sub) all ? chosen.clear() : c.subs.forEach(s => chosen.add(s.code));
  else if (!chosen.delete(sub)) chosen.add(sub);
  if (!chosen.size) choice.delete(c.code);
  else choice.set(c.code, chosen.size === c.subs.length ? new Set() : chosen);
  update();
}

// ---- The menu of a dropdown chip ----------------------------------------------------------------------------
let openCode = null;   // the category whose menu is open, or null
const menu = $('subMenu');
const menuChip = () => document.querySelector(`#categoryList .chip[data-code="${openCode}"]`);
function openMenu(code) {
  openCode = code;
  drawChips();
  menu.querySelector('button')?.focus({ preventScroll: true });
}
function closeMenu(focusChip = false) {
  if (!openCode) return;
  const chip = menuChip();
  openCode = null;
  menu.hidden = true;
  chip.setAttribute('aria-expanded', 'false');
  if (focusChip) chip.focus();
}
// The open menu's items, made anew after every change; the keyboard focus stays on the same item.
function drawMenu(choice, count) {
  const c = categories.find(x => x.code === openCode), chosen = choice.get(c.code);
  const focused = menu.contains(document.activeElement) ? document.activeElement.dataset.sub : null;
  const item = (sub, name, n, ticked) => {
    const b = document.createElement('button');
    b.type = 'button'; b.tabIndex = -1; b.dataset.sub = sub ?? '';
    b.setAttribute('role', 'menuitemcheckbox'); b.setAttribute('aria-checked', String(ticked));
    b.classList.toggle('none', n === 0);
    b.innerHTML = `<span class="tick"></span>${sub ? iconSvg(sub) : ''}<span>${name}</span><span class="count">${nf.format(n)}</span>`;
    b.onclick = () => toggleSub(c, sub);
    return b;
  };
  menu.replaceChildren(item(null, 'Tümü', c.subs.reduce((t, s) => t + count(s), 0), !!chosen && !chosen.size),
                       ...c.subs.map(s => item(s.code, s.name, count(s), !!chosen && (!chosen.size || chosen.has(s.code)))));
  menu.setAttribute('aria-label', c.name);
  menu.hidden = false;
  // Below its chip, kept inside the window.
  const box = $('categories').getBoundingClientRect(), r = menuChip().getBoundingClientRect();
  menu.style.top = `${r.bottom - box.top + 6}px`;
  menu.style.left = `${Math.min(r.left, window.innerWidth - menu.offsetWidth - 10) - box.left}px`;
  if (focused != null) [...menu.children].find(b => b.dataset.sub === focused)?.focus({ preventScroll: true });
}

export function drawChips() {
  const choice = activeChoice();
  // During a search the numbers are its results', and categories without any are dimmed.
  const found = state.search && !state.planMode
    ? state.search.points.reduce((m, p) => m.set(p.sub, (m.get(p.sub) ?? 0) + 1), new Map()) : null;
  const count = s => found ? found.get(s.code) ?? 0 : s.count;
  for (const b of document.querySelectorAll('#categoryList .chip')) {
    const c = categories.find(x => x.code === b.dataset.code), chosen = choice.get(c.code);
    b.setAttribute('aria-pressed', String(!!chosen));
    b.classList.toggle('none', !!found && !c.subs.some(count));
    if (!hasSubs(c)) continue;
    // Its label says which of its subcategories are chosen, if not all.
    const subs = chosen?.size ? chosenSubs(choice, c) : [];
    b.innerHTML = iconSvg(CATEGORY_ICON[c.code]) + c.name +
      (subs.length ? ` · ${subs.length === 1 ? subs[0].name : `${subs.length} seçili`}` : '') + CARET;
    b.setAttribute('aria-expanded', String(openCode === c.code));
  }
  if (openCode) drawMenu(choice, count);
}

// Close the menu on a click outside it or its chip: a click on the map then only closes it (as a menu does), and
// neither shows its walking times nor places a point.
function clickOutside(e) {
  if (!openCode || menu.contains(e.target) || menuChip().contains(e.target)) return;
  closeMenu();
  if (e.target.closest('.ol-viewport') && !e.target.closest('.ol-overlaycontainer-stopevent')) e.stopPropagation();
}
function menuKey(e) {
  const items = [...menu.children], i = items.indexOf(document.activeElement);
  const go = j => { e.preventDefault(); items[(j + items.length) % items.length].focus(); };
  if (e.key === 'ArrowDown') go(i + 1);
  else if (e.key === 'ArrowUp') go(i - 1);
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(-1);
  else if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
  else if (e.key === 'Tab') closeMenu(true);   // the focus goes on from the chip
}

// Read the category tree and make a chip for each category.
export async function loadCategories() {
  const data = await wfs('subcategories_v');
  const rows = data.features.map(f => f.properties).sort((a, b) => a.category_order - b.category_order || a.sort_order - b.sort_order);
  for (const p of rows) {
    let c = categories.find(x => x.code === p.category);
    if (!c) categories.push(c = { code: p.category, name: p.category_name, subs: [] });
    c.subs.push({ code: p.code, name: p.name, count: p.service_count });
  }
  $('categoryList').append(...categories.map(c => {
    const b = document.createElement('button');
    b.className = 'chip'; b.type = 'button'; b.dataset.code = c.code;
    b.innerHTML = iconSvg(CATEGORY_ICON[c.code]) + c.name;
    if (hasSubs(c)) {
      b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-controls', 'subMenu');
      b.onclick = () => openCode === c.code ? closeMenu() : openMenu(c.code);
      b.onkeydown = e => { if (e.key === 'ArrowDown' && openCode !== c.code) { e.preventDefault(); openMenu(c.code); } };
    } else b.onclick = () => toggleCategory(c.code);
    return b;
  }));
  document.addEventListener('pointerdown', clickOutside, true);
  menu.addEventListener('keydown', menuKey);
  menu.onmousedown = e => e.preventDefault();   // a click on the menu leaves the focus where it is
}
