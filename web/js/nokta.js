/* A click on the map (outside the what-if mode): walking time from that place to every subcategory (one GetFeatureInfo
   over all published rasters), in a card at the bottom left above the mode switch, and a marker on the place itself.
   Hovering over a service point: its name. */
import { $, WS, ikonSvg, sayfa } from './ortak.js';
import { TM } from './motor.js';
import { kategoriler, altAdi } from './kategori.js';
import { map, sorguKaynagi, hizmetler } from './katmanlar.js';

let sonSorgu = null, sonYer = null, sorguNo = 0;
const kart = $('noktaKutu'), icerik = $('noktaIcerik');

// The clicked place: a dark ring with a dot in the middle, on a white halo that keeps it visible on any heatmap colour.
const isaretKaynagi = new ol.source.Vector();
const halka = (renk, en) => new ol.style.Style({ image: new ol.style.Circle({ radius: 9, stroke: new ol.style.Stroke({ color: renk, width: en }) }) });
const isaretKatmani = new ol.layer.Vector({ source: isaretKaynagi, zIndex: 5, style: [
  halka('#ffffff', 5.5), halka('#1f1f1f', 2.5),
  new ol.style.Style({ image: new ol.style.Circle({ radius: 3, fill: new ol.style.Fill({ color: '#1f1f1f' }),
                                                    stroke: new ol.style.Stroke({ color: '#ffffff', width: 1.5 }) }) })] });

export async function noktaSorgula(coord) {
  // Show the card and the marker at once; the values follow in a moment.
  const no = ++sorguNo;
  sonSorgu = null;
  icerik.innerHTML = '<div class="not">Hesaplanıyor…</div>';
  kart.hidden = false;
  isaretKaynagi.clear();
  isaretKaynagi.addFeature(new ol.Feature(new ol.geom.Point(coord)));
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
    icerik.innerHTML = '<div class="not"></div>';
    icerik.firstChild.textContent = `Yürüme süreleri alınamadı: ${hata.message}`;
    return;
  }
  if (no !== sorguNo) return;   // a newer click came meanwhile
  // One feature per raster, in QUERY_LAYERS order; GRAY_INDEX is the value (-1 = NoData).
  const dk = {};
  veri.features.forEach((f, i) => { dk[altlar[i].kod] = f.properties.GRAY_INDEX; });
  sonYer = coord;
  yaz(sonSorgu = dk);
  gorunsun(coord);
}

function yaz(dk) {
  const sure = v => (v == null || v < 0) ? '<span class="dk yok">15+ dk</span>'
                                         : `<span class="dk">${v < 1 ? '<1' : Math.round(v)} dk</span>`;
  const h = sayfa.harita, isi = h.arama ? h.sonuc : null;   // a search's map is shown: its time comes first
  let html = (isi ? `<div class="satir secili" id="noktaArama"><span></span>${
    sure(sayfa.motor.minutesAt(isi.minutes, ...TM.from3857(...sonYer)))}</div>` : '') + '<div class="gruplar">';
  kategoriler.forEach(k => {
    html += `<div class="kutu"><div class="grup">${k.ad}</div>`;
    k.altlar.forEach(a => {
      html += `<div class="satir ${h.altlar.has(a.kod) ? 'secili' : ''}">` +
              `<span>${ikonSvg(a.kod, 12)}${a.ad}</span>${sure(dk[a.kod])}</div>`;
    });
    html += '</div>';
  });
  icerik.innerHTML = html + '</div>';
  if (isi) icerik.querySelector('#noktaArama span').textContent = h.ad;   // typed text: never as HTML
}

// If the card covers the marker, move the map sideways so that the place shows right of the card.
function gorunsun(coord) {
  const px = map.getPixelFromCoordinate(coord);
  if (!px) return;
  const m = map.getTargetElement().getBoundingClientRect(), k = kart.getBoundingClientRect(), pay = 30;
  const x = m.left + px[0], y = m.top + px[1];
  if (x > k.right + pay || y < k.top - pay) return;
  const v = map.getView(), merkez = map.getPixelFromCoordinate(v.getCenter());
  v.animate({ center: map.getCoordinateFromPixel([merkez[0] - (k.right + 2 * pay - x), merkez[1]]), duration: 200 });
}

// The map shown changed: the same place, only the highlight changes.
export function noktaYenile() { if (!kart.hidden && sonSorgu) yaz(sonSorgu); }
export function noktaKapat() {
  kart.hidden = true;
  isaretKaynagi.clear();
  sorguNo++;
}

export function kur() {
  map.addLayer(isaretKatmani);
  kart.querySelector('.kapat').onclick = noktaKapat;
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
