/* The page's start: wires the modules up (ortak.js lists them), then reads the category tree and the page address. */
import { $, sayfa } from './ortak.js';
import { map } from './katmanlar.js';
import { kategoriler, kategorileriYukle } from './kategori.js';
import { guncelle } from './harita.js';
import { adresListesi, adresSecimi, adresHazir } from './adres.js';
import * as lejant from './lejant.js';
import * as yogunluk from './yogunluk.js';
import * as nokta from './nokta.js';
import * as yeniHizmet from './yeni_hizmet.js';
import * as arama from './arama.js';

yogunluk.kur();
lejant.kur();
nokta.kur();
yeniHizmet.kur();
arama.kur();
map.on('click', evt => { if (sayfa.ekleKipi) yeniHizmet.planTikla(evt); else nokta.noktaSorgula(evt.coordinate); });
lejant.baslat();

async function baslat() {
  try {
    await kategorileriYukle();
  } catch (hata) {
    $('katmanDurum').textContent = `Kategoriler GeoServer'dan alınamadı (${hata.message}). GeoServer çalışınca sayfayı yenileyin.`;
    return;
  }
  yeniHizmet.secenekleriYaz();
  sayfa.secim = adresSecimi() ?? new Map([[kategoriler[0].kod, new Set()]]);
  const metin = new URLSearchParams(location.search).get('ara')?.trim(), yer = adresListesi('nokta')?.map(Number);
  const nokta = yer?.length === 2 && yer.every(Number.isFinite) ? ol.proj.fromLonLat(yer) : null;
  if (!metin || nokta) guncelle();   // a search's results come instead of the chips' map, not after it
  if (metin) {
    await arama.adrestenAra(metin, nokta, adresSecimi() ?? new Map());
    if (!nokta && !sayfa.arama) guncelle();   // nothing found, or a district's name
  }
  adresHazir();
  // Only now: loading its data reports progress where guncelle() has just cleared the last message.
  const yogunlukKutusu = $('chkYogunluk');
  if (yogunlukKutusu.checked) yogunlukKutusu.dispatchEvent(new Event('change'));
}
baslat();
