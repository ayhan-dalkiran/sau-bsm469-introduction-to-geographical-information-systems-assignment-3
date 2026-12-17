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
// Every chip switches its own category or subcategory on or off.
function kategoriDegistir(kod) {
  const s = aktifSecim();
  if (!s.delete(kod)) s.set(kod, new Set());
  guncelle();
}
function altDegistir(k, alt) {   // alt = null: "Tümü"
  const secili = aktifSecim().get(k.kod);
  if (!alt) secili.clear();
  else if (!secili.delete(alt)) secili.add(alt);
  if (secili.size === k.altlar.length) secili.clear();   // each one chosen: the same as all
  guncelle();
}

export function chipleriYaz() {
  const s = aktifSecim(), kutu = $('altlar');
  // During a search the numbers are its results', and categories without any are dimmed.
  const bulunan = sayfa.arama && !sayfa.ekleKipi
    ? sayfa.arama.noktalar.reduce((m, n) => m.set(n.alt, (m.get(n.alt) ?? 0) + 1), new Map()) : null;
  const sayi = a => bulunan ? bulunan.get(a.kod) ?? 0 : a.sayi;
  document.querySelectorAll('#kategoriListe .chip').forEach(b => {
    b.setAttribute('aria-pressed', String(s.has(b.dataset.kod)));
    b.classList.toggle('yok', !!bulunan && !kategoriler.find(k => k.kod === b.dataset.kod).altlar.some(sayi));
  });
  const odak = kutu.contains(document.activeElement) ? { ...document.activeElement.dataset } : null;
  kutu.replaceChildren(...kategoriler.filter(k => s.has(k.kod) && k.altlar.length > 1).flatMap(k => {
    const secili = s.get(k.kod), chip = (alt, ad, n) => {
      const b = document.createElement('button');
      b.className = 'chip'; b.type = 'button';
      b.dataset.kategori = k.kod; b.dataset.alt = alt ?? '';
      b.setAttribute('aria-pressed', String(alt ? secili.has(alt) : !secili.size));
      b.classList.toggle('yok', !!bulunan && !n);
      b.innerHTML = `${alt ? ikonSvg(alt) : ''}${ad}<span class="n">${nf.format(n)}</span>`;
      b.onclick = () => altDegistir(k, alt);
      return b;
    };
    return [chip(null, s.size > 1 ? `${k.ad}: tümü` : 'Tümü', k.altlar.reduce((t, a) => t + sayi(a), 0)),
            ...k.altlar.map(a => chip(a.kod, a.ad, sayi(a)))];
  }));
  // The chips were made anew: the keyboard focus goes back to the one just pressed.
  if (odak) [...kutu.children].find(b => b.dataset.kategori === odak.kategori && b.dataset.alt === odak.alt)?.focus({ preventScroll: true });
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
    b.onclick = () => kategoriDegistir(k.kod);
    return b;
  }));
}
