/* The category tree (from GeoServer) and the chips over the map that choose from it. */
import { $, nf, wfs, ikonSvg, sayfa } from './ortak.js';
import { guncelle } from './harita.js';

// Category tree, filled from GeoServer (WFS of the view alt_kategoriler_v): [{kod, ad, altlar: [{kod, ad, sayi}]}]
export const kategoriler = [];
export const KATEGORI_IKON = { ulasim: 'otobus', gida: 'supermarket', egitim: 'okul', saglik: 'hastane', yesil: 'park',
                               spor: 'saha', kultur: 'sinema_tiyatro', inanc: 'ibadet', gunluk: 'banka' };

// What a choice of chips (a Map as sayfa.secim) holds: the chosen subcategories of category k; every chosen
// subcategory's code; the published maps that make it up (a whole category has its own); its name.
export const secilenAltlar = (s, k) => k.altlar.filter(a => !s.get(k.kod).size || s.get(k.kod).has(a.kod));
export const altlari = s => kategoriler.filter(k => s.has(k.kod)).flatMap(k => secilenAltlar(s, k).map(a => a.kod));
export const kodlari = s => kategoriler.filter(k => s.has(k.kod)).flatMap(k => s.get(k.kod).size ? secilenAltlar(s, k).map(a => a.kod) : [k.kod]);
export function secimAdi(s) {
  const adlar = kategoriler.filter(k => s.has(k.kod)).flatMap(k => s.get(k.kod).size ? secilenAltlar(s, k).map(a => a.ad)
    : [k.altlar.length > 1 ? `${k.ad} (tümü)` : k.ad]);
  return adlar.length > 3 ? `${adlar.slice(0, 2).join(' + ')} + ${adlar.length - 2} seçim daha` : adlar.join(' + ');
}
export const altAdi = kod => kategoriler.flatMap(k => k.altlar).find(a => a.kod === kod)?.ad ?? kod;

// The choice the chips show and change. In the what-if mode it is the page's own, also while results are shown: the
// planned services belong to the chosen categories.
export const aktifSecim = () => sayfa.arama && !sayfa.ekleKipi ? sayfa.arama.secim : sayfa.secim;

// Only this one (a category found by name).
export function kategoriSec(kod, alt = null) {
  const tek = kategoriler.find(k => k.kod === kod).altlar.length === 1;
  sayfa.arama = null;
  sayfa.secim = new Map([[kod, new Set(alt && !tek ? [alt] : [])]]);
  guncelle();
}
// ---- Chips ----------------------------------------------------------------------------------------------------
// One chip per category. A category with one subcategory is switched on and off by its chip; any other is a dropdown
// chip: it opens a menu of "Tümü" and its subcategories, each ticked on and off there (the menu stays open meanwhile).
const cokAltli = k => k.altlar.length > 1;
const OK = '<svg class="ok" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" ' +
           'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function kategoriDegistir(kod) {
  const s = aktifSecim();
  if (!s.delete(kod)) s.set(kod, new Set());
  guncelle();
}
// A tick in a category's menu. alt = null: "Tümü", which switches the whole category on, or off if it was on.
// A set as long as the category's own means all of it (an empty set); an empty one, the category off.
function altDegistir(k, alt) {
  const s = aktifSecim(), hepsi = s.has(k.kod) && !s.get(k.kod).size;
  const secili = new Set(s.has(k.kod) ? secilenAltlar(s, k).map(a => a.kod) : []);
  if (!alt) hepsi ? secili.clear() : k.altlar.forEach(a => secili.add(a.kod));
  else if (!secili.delete(alt)) secili.add(alt);
  if (!secili.size) s.delete(k.kod);
  else s.set(k.kod, secili.size === k.altlar.length ? new Set() : secili);
  guncelle();
}

// ---- The menu of a dropdown chip ----------------------------------------------------------------------------------
let acik = null;   // the category whose menu is open, or null
const menu = $('altMenu');
const menuChipi = () => document.querySelector(`#kategoriListe .chip[data-kod="${acik}"]`);
function menuAc(kod) {
  acik = kod;
  chipleriYaz();
  menu.querySelector('button')?.focus({ preventScroll: true });
}
function menuKapat(odakChipe = false) {
  if (!acik) return;
  const chip = menuChipi();
  acik = null;
  menu.hidden = true;
  chip.setAttribute('aria-expanded', 'false');
  if (odakChipe) chip.focus();
}
// The open menu's items, made anew after every change; the keyboard focus stays on the same item.
function menuYaz(s, sayi) {
  const m = menu, k = kategoriler.find(x => x.kod === acik), secili = s.get(k.kod);
  const odak = m.contains(document.activeElement) ? document.activeElement.dataset.alt : null;
  const oge = (alt, ad, n, isaretli) => {
    const b = document.createElement('button');
    b.type = 'button'; b.tabIndex = -1; b.dataset.alt = alt ?? '';
    b.setAttribute('role', 'menuitemcheckbox'); b.setAttribute('aria-checked', String(isaretli));
    b.classList.toggle('yok', n === 0);
    b.innerHTML = `<span class="kutucuk"></span>${alt ? ikonSvg(alt) : ''}<span>${ad}</span><span class="n">${nf.format(n)}</span>`;
    b.onclick = () => altDegistir(k, alt);
    return b;
  };
  m.replaceChildren(oge(null, 'Tümü', k.altlar.reduce((t, a) => t + sayi(a), 0), !!secili && !secili.size),
                    ...k.altlar.map(a => oge(a.kod, a.ad, sayi(a), !!secili && (!secili.size || secili.has(a.kod)))));
  m.setAttribute('aria-label', k.ad);
  m.hidden = false;
  // Below its chip, kept inside the window.
  const chip = menuChipi(), kutu = $('kategoriler').getBoundingClientRect(), r = chip.getBoundingClientRect();
  m.style.top = `${r.bottom - kutu.top + 6}px`;
  m.style.left = `${Math.min(r.left, window.innerWidth - m.offsetWidth - 10) - kutu.left}px`;
  if (odak != null) [...m.children].find(b => b.dataset.alt === odak)?.focus({ preventScroll: true });
}

export function chipleriYaz() {
  const s = aktifSecim();
  // During a search the numbers are its results', and categories without any are dimmed.
  const bulunan = sayfa.arama && !sayfa.ekleKipi
    ? sayfa.arama.noktalar.reduce((m, n) => m.set(n.alt, (m.get(n.alt) ?? 0) + 1), new Map()) : null;
  const sayi = a => bulunan ? bulunan.get(a.kod) ?? 0 : a.sayi;
  for (const b of document.querySelectorAll('#kategoriListe .chip')) {
    const k = kategoriler.find(x => x.kod === b.dataset.kod), secili = s.get(k.kod);
    b.setAttribute('aria-pressed', String(!!secili));
    b.classList.toggle('yok', !!bulunan && !k.altlar.some(sayi));
    if (!cokAltli(k)) continue;
    // Its label says which of its subcategories are chosen, if not all.
    const altlar = secili?.size ? secilenAltlar(s, k) : [];
    b.innerHTML = ikonSvg(KATEGORI_IKON[k.kod]) + k.ad +
      (altlar.length ? ` · ${altlar.length === 1 ? altlar[0].ad : `${altlar.length} seçili`}` : '') + OK;
    b.setAttribute('aria-expanded', String(acik === k.kod));
  }
  if (acik) menuYaz(s, sayi);
}

// Close the menu on a click outside it or its chip: a click on the map then only closes it (as a menu does), and
// neither shows its walking times nor places a point.
function disariTiklama(e) {
  if (!acik || menu.contains(e.target) || menuChipi().contains(e.target)) return;
  menuKapat();
  if (e.target.closest('.ol-viewport') && !e.target.closest('.ol-overlaycontainer-stopevent')) e.stopPropagation();
}
function menuTusu(e) {
  const ogeler = [...menu.children], i = ogeler.indexOf(document.activeElement);
  const git = j => { e.preventDefault(); ogeler[(j + ogeler.length) % ogeler.length].focus(); };
  if (e.key === 'ArrowDown') git(i + 1);
  else if (e.key === 'ArrowUp') git(i - 1);
  else if (e.key === 'Home') git(0);
  else if (e.key === 'End') git(-1);
  else if (e.key === 'Escape') { e.preventDefault(); menuKapat(true); }
  else if (e.key === 'Tab') menuKapat(true);   // the focus goes on from the chip
}

// Read the category tree and make a chip for each category.
export async function kategorileriYukle() {
  const veri = await wfs('alt_kategoriler_v');
  const satirlar = veri.features.map(f => f.properties).sort((a, b) => a.kategori_sira - b.kategori_sira || a.sira - b.sira);
  for (const p of satirlar) {
    let k = kategoriler.find(x => x.kod === p.kategori_kod);
    if (!k) kategoriler.push(k = { kod: p.kategori_kod, ad: p.kategori_ad, altlar: [] });
    k.altlar.push({ kod: p.kod, ad: p.ad, sayi: p.hizmet_sayisi });
  }
  $('kategoriListe').append(...kategoriler.map(k => {
    const b = document.createElement('button');
    b.className = 'chip'; b.type = 'button'; b.dataset.kod = k.kod;
    b.innerHTML = ikonSvg(KATEGORI_IKON[k.kod]) + k.ad;
    if (cokAltli(k)) {
      b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-controls', 'altMenu');
      b.onclick = () => acik === k.kod ? menuKapat() : menuAc(k.kod);
      b.onkeydown = e => { if (e.key === 'ArrowDown' && acik !== k.kod) { e.preventDefault(); menuAc(k.kod); } };
    } else b.onclick = () => kategoriDegistir(k.kod);
    return b;
  }));
  document.addEventListener('pointerdown', disariTiklama, true);
  menu.addEventListener('keydown', menuTusu);
  menu.onmousedown = e => e.preventDefault();   // a click on the menu leaves the focus where it is
}
