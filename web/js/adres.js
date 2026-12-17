/* The page address follows the chips, the legend card and the search bar, so a reload or a shared link shows the
   same map:
     ?kategori=ulasim,saglik              whole categories ("Tümü"); empty: none
     &alt=eczane,park                     single subcategories; their category comes with them
     &katman=sure,yogunluk,hizmet,ilce    the layers that are on; empty: none
     &opaklik=sure:60,ilce:40             opacities in %
     &ara=atatürk                         a search's results; kategori and alt are then the chips narrowing them
     &ara=Kızılay&nokta=32.85412,39.92077 a picked suggestion: its name and place (many streets and stops share a name)
   What is as on a fresh page is left out; unknown codes are ignored. The map's position and planned services are not
   in it, so while the what-if tool is open over search results, the address is that of the results. */
import { sayfa } from './ortak.js';
import { kategoriler, secilenAltlar } from './kategori.js';
import { lejantKatmanlari } from './lejant.js';

export const adresListesi = ad => new URLSearchParams(location.search).get(ad)?.split(',').filter(Boolean);   // undefined: not there

// Nothing is written before everything in the address has been read (main.js).
let hazir = false;
export function adresHazir() { hazir = true; adresYaz(); }

export function adresYaz() {
  if (!hazir) return;
  const { arama, arananYer } = sayfa, s = arama ? arama.secim : sayfa.secim, secili = kategoriler.filter(k => s.has(k.kod));
  const tum = secili.filter(k => !s.get(k.kod).size).map(k => k.kod);
  const alt = secili.flatMap(k => s.get(k.kod).size ? secilenAltlar(s, k).map(a => a.kod) : []);
  const ilkHali = !alt.length && (arama ? !tum.length : tum.length === 1 && tum[0] === kategoriler[0].kod);
  const opak = lejantKatmanlari.filter(k => k.surgu.value !== k.surgu.defaultValue).map(k => `${k.kod}:${k.surgu.value}`);
  const adres = new URL(location.href), p = adres.searchParams;
  const yaz = (ad, liste, gerekli) => gerekli ? p.set(ad, liste.join(',')) : p.delete(ad);
  yaz('kategori', tum, !ilkHali && (tum.length || !alt.length));
  yaz('alt', alt, alt.length);
  yaz('katman', lejantKatmanlari.filter(k => k.kutu.checked).map(k => k.kod), lejantKatmanlari.some(k => k.kutu.checked !== k.kutu.defaultChecked));
  yaz('opaklik', opak, opak.length);
  yaz('ara', [arama?.metin ?? arananYer?.ad], arama || arananYer);
  yaz('nokta', arananYer ? ol.proj.toLonLat([arananYer.x, arananYer.y]).map(v => v.toFixed(5)) : [], !arama && arananYer);
  adres.search = p.toString().replace(/%2C/g, ',').replace(/%3A/g, ':');   // both are allowed there and easier to read
  // Replaced, not added to the history: the back button leaves the page instead of undoing chips one by one.
  if (adres.href !== location.href) history.replaceState(history.state, '', adres);
}

// The choice in the address, or null if there is none (or nothing in it is known).
export function adresSecimi() {
  const tum = adresListesi('kategori'), alt = adresListesi('alt');
  if (!tum && !alt) return null;
  const s = new Map();
  for (const k of kategoriler) {
    const secili = k.altlar.map(a => a.kod).filter(a => alt?.includes(a));
    if (tum?.includes(k.kod) || secili.length === k.altlar.length) s.set(k.kod, new Set());
    else if (secili.length) s.set(k.kod, new Set(secili));
  }
  return s.size || !(tum?.length || alt?.length) ? s : null;
}

// Put the address's layers and opacities into the legend card's boxes and sliders.
export function adresKatmanlari() {
  const acik = adresListesi('katman'), opak = new Map(adresListesi('opaklik')?.map(o => o.split(':')));
  const gecerli = acik && (!acik.length || lejantKatmanlari.some(k => acik.includes(k.kod)));
  for (const { kod, kutu, surgu } of lejantKatmanlari) {
    if (gecerli) kutu.checked = acik.includes(kod);
    if (/^\d{1,3}$/.test(opak.get(kod))) surgu.value = +opak.get(kod);   // the slider itself keeps it within 0-100
  }
}
