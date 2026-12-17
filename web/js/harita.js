/* The map shown now (sayfa.harita) and what changes it: the chips, a search, the what-if mode.

   A map: {ad, altlar (set of the subcategories it measures), nufus() -> rows of the population table, and either kod
   (a published map: tiles) or sonuc (computed here by Engine.surface: several chips, or search results; with maliyet,
   the node costs, for chips, and arama, the text, for a search)}. Heatmap, table, density layer, click card and the what-if
   tool all read it, so they change together, once a map is ready; the chips and the points change at once. */
import { $, nf, sayfa, BOS_HARITA, motorYukle } from './ortak.js';
import { altlari, kodlari, secimAdi, aktifSecim, chipleriYaz } from './kategori.js';
import { hizmetler, hizmetKaynagi, sureGoster, hesapGoster } from './katmanlar.js';
import { yayinNufusu, hesapNufusu, nufusTablosu } from './nufus.js';
import { noktaYenile } from './nokta.js';
import { yogunlukCiz } from './yogunluk.js';
import { planAltSecimi, planHesapla } from './yeni_hizmet.js';
import { adresYaz } from './adres.js';

// After any change of the chips, the search or the mode.
export function guncelle() { chipleriYaz(); noktaGoster(); haritaGuncelle(); adresYaz(); }

// ---- Points -------------------------------------------------------------------------------------------------
// A search's results that the chips leave on the map.
export function bulunanlar() {
  const { arama } = sayfa, altlar = new Set(altlari(arama.secim));
  return arama.noktalar.filter(n => !arama.secim.size || altlar.has(n.alt));
}
// The points on the map: the chosen chips' services or, after a search, only what it found.
function noktaGoster() {
  hizmetler.setMinZoom(sayfa.arama ? -Infinity : 11);   // found points are shown however far out they reach
  const bulunan = sayfa.arama && bulunanlar();
  hizmetler.setSource(bulunan ? new ol.source.Vector({ features: bulunan.map(n => n.f) }) : hizmetKaynagi(altlari(sayfa.secim)));
  $('noktaAdi').textContent = bulunan ? `Sonuçlar (${nf.format(bulunan.length)})` : 'Hizmet noktaları';
}
// Show a search's results (arama.js) or, with null, the chosen chips again. Chips pressed during a search stay chosen
// after it.
let aramaNo = 0;
export function aramaGoster(yeni) {
  if (!sayfa.ekleKipi && sayfa.arama?.secim.size) sayfa.secim = sayfa.arama.secim;
  sayfa.arama = yeni && { no: ++aramaNo, secim: new Map(), ...yeni };
  guncelle();
}

// ---- The map ------------------------------------------------------------------------------------------------
const haritalar = new Map();   // the last few, by haritaAnahtari()
let haritaNo = 0;
const haritaAnahtari = () => `${sayfa.arama && !sayfa.ekleKipi ? sayfa.arama.no : ''}|${kodlari(aktifSecim())}`;
async function haritaGuncelle() {
  const no = ++haritaNo, durum = $('katmanDurum');
  const s = aktifSecim(), ara = sayfa.ekleKipi ? null : sayfa.arama, kodlar = kodlari(s), anahtar = haritaAnahtari();
  const ad = ara ? `“${ara.metin}” sonuçları${s.size ? ` · ${secimAdi(s)}` : ''}` : secimAdi(s), altlar = new Set(ara ? [] : altlari(s));
  durum.textContent = '';
  let h = ara || kodlar.length ? haritalar.get(anahtar) : BOS_HARITA;
  if (!h && !ara && kodlar.length === 1) h = { ad, altlar, kod: kodlar[0], nufus: () => yayinNufusu(kodlar[0]) };
  if (!h) {
    if (!await motorYukle(durum) || no !== haritaNo) return;
    durum.textContent = 'Yürüme süresi hesaplanıyor…';
    try {
      const e = sayfa.motor, maliyetler = ara ? null : await Promise.all(kodlar.map(k => e.costs(k)));
      await new Promise(r => setTimeout(r, 30));   // let the message be drawn: the computation takes about half a second
      if (no !== haritaNo) return;   // a newer choice was made meanwhile
      const maliyet = maliyetler && e.nearest(maliyetler);
      const sonuc = maliyet ? e.surface([], maliyet)
        : e.surface(bulunanlar().flatMap(n => n.erisim).map(([E, N]) => e.snap(...e.toOff(E, N))).filter(Boolean));
      h = { ad, altlar, sonuc, maliyet, arama: ara?.metin, nufus: () => hesapNufusu(sonuc) };
    } catch (hata) {   // the old map stays; say so instead of leaving "hesaplanıyor" there
      if (no === haritaNo) durum.textContent = `Harita hesaplanamadı: ${hata.message}`;
      return;
    }
  }
  durum.textContent = ara && !bulunanlar().length ? 'Seçili kategorilerde bu aramanın sonucu yok.' : '';
  haritalar.delete(anahtar);
  haritalar.set(anahtar, h);
  if (haritalar.size > 8) haritalar.delete(haritalar.keys().next().value);
  sayfa.harita = h;
  if (h.sonuc) hesapGoster(h.sonuc);
  sureGoster();
  nufusTablosu();
  noktaYenile();
  if (sayfa.ekleKipi) { planAltSecimi(); planHesapla(); } else yogunlukCiz();
}
