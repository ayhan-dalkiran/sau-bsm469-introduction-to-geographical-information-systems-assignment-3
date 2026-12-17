/* A click on the map (outside the what-if mode): walking time from that place to every subcategory, in a popup (one
   GetFeatureInfo over all published rasters). Hovering over a service point: its name. */
import { $, WS, ikonSvg, sayfa } from './ortak.js';
import { TM } from './motor.js';
import { kategoriler, altAdi } from './kategori.js';
import { map, popup, sorguKaynagi, hizmetler } from './katmanlar.js';

let sonSorgu = null, sonYer = null, sorguNo = 0;
const BASLIK = '<h3>Bu noktadan yürüyerek</h3>';

export async function sorgula(coord) {
  // Open the popup at once; the values follow in a moment.
  const no = ++sorguNo;
  sonSorgu = null;
  $('popupIcerik').innerHTML = BASLIK + '<div class="not">Hesaplanıyor…</div>';
  popup.setPosition(coord);
  const altlar = kategoriler.flatMap(k => k.altlar);
  const katmanlar = altlar.map(a => `${WS}:sure_${a.kod}`).join(',');
  const url = sorguKaynagi.getFeatureInfoUrl(coord, map.getView().getResolution(), 'EPSG:3857', {
    INFO_FORMAT: 'application/json', QUERY_LAYERS: katmanlar, LAYERS: katmanlar, FEATURE_COUNT: altlar.length
  });
  let veri;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    veri = await r.json();
  } catch (hata) {
    if (no !== sorguNo) return;
    $('popupIcerik').innerHTML = BASLIK + '<div class="not"></div>';
    $('popupIcerik').querySelector('.not').textContent = `Yürüme süreleri alınamadı: ${hata.message}`;
    return;
  }
  if (no !== sorguNo) return;   // a newer click came meanwhile
  // One feature per raster, in QUERY_LAYERS order; GRAY_INDEX is the value (-1 = NoData).
  const dk = {};
  veri.features.forEach((f, i) => { dk[altlar[i].kod] = f.properties.GRAY_INDEX; });
  sonYer = coord;
  popupYaz(sonSorgu = dk);
  popup.panIntoView({ animation: { duration: 200 } });   // filled in, it is much taller than when it opened
}

function popupYaz(dk) {
  const yaz = v => (v == null || v < 0) ? '<span class="dk yok">15+ dk</span>'
                                        : `<span class="dk">${v < 1 ? '<1' : Math.round(v)} dk</span>`;
  const h = sayfa.harita, isi = h.arama ? h.sonuc : null;   // a search's map is shown: its time comes first
  let html = BASLIK + (isi ? `<div class="satir secili" id="popupArama"><span></span>${
    yaz(sayfa.motor.minutesAt(isi.minutes, ...TM.from3857(...sonYer)))}</div>` : '') + '<div class="gruplar">';
  kategoriler.forEach(k => {
    html += `<div class="kutu"><div class="grup">${k.ad}</div>`;
    k.altlar.forEach(a => {
      html += `<div class="satir ${h.altlar.has(a.kod) ? 'secili' : ''}">` +
              `<span>${ikonSvg(a.kod, 12)}${a.ad}</span>${yaz(dk[a.kod])}</div>`;
    });
    html += '</div>';
  });
  $('popupIcerik').innerHTML = html + '</div>';
  if (isi) document.querySelector('#popupArama span').textContent = h.ad;   // typed text: never as HTML
}
// The map shown changed: the same place, only the highlight changes.
export function popupYenile() { if (popup.getPosition() && sonSorgu) popupYaz(sonSorgu); }
export function popupKapat() { popup.setPosition(undefined); sorguNo++; }

export function kur() {
  $('popup').querySelector('.kapat').onclick = popupKapat;
  // Hover over a service point: its name (not through the chips and buttons lying on the map).
  const ipucu = $('ipucu');
  map.on('pointermove', evt => {
    const f = evt.dragging || evt.originalEvent.target.closest('.ol-overlaycontainer-stopevent') ? null
      : map.forEachFeatureAtPixel(evt.pixel, x => x, { layerFilter: l => l === hizmetler, hitTolerance: 3 });
    if (!f) { ipucu.style.display = 'none'; return; }
    ipucu.textContent = `${f.get('tanim') ?? altAdi(f.get('alt_kod'))}${f.get('ad') ? ': ' + f.get('ad') : ''}${f.get('kaynak') === 'elle' ? ' (elle eklendi)' : ''}`;
    const r = map.getTargetElement().getBoundingClientRect();
    ipucu.style.left = (r.left + evt.pixel[0] + 12) + 'px';
    ipucu.style.top = (r.top + evt.pixel[1] + 12) + 'px';
    ipucu.style.display = 'block';
  });
}
