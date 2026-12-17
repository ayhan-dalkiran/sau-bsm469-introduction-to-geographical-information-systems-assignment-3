/* "Yeni hizmet ekle": hypothetical services placed on the map, and what they would change on the map shown, computed in
   the browser (motor.js: Engine.patch). The points live only in this page and are never written to the database;
   "GeoJSON indir" saves them, so good locations can be added to hizmetler in QGIS on purpose. */
import { $, nf, pf, ikonSvg, sayfa, motorYukle } from './ortak.js';
import { TM } from './motor.js';
import { kategoriler, altAdi } from './kategori.js';
import { piksel, tuval } from './izgara.js';
import { map, farkGoster, sureGoster } from './katmanlar.js';
import { nufusTablosu } from './nufus.js';
import { yogunlukCiz } from './yogunluk.js';
import { guncelle } from './harita.js';
import { noktaKapat } from './nokta.js';

const etkiler = alt => sayfa.harita.altlar.has(alt);   // does a point of `alt` change the map shown now?

// Planned points: a ring with its number, and a dashed line to the street point it is tied to.
const planKaynagi = new ol.source.Vector();
const planKatmani = new ol.layer.Vector({ source: planKaynagi, zIndex: 6, visible: false, style: f => {
  const renk = etkiler(f.get('alt')) ? '#1f1f1f' : '#9a9a9a', sokak = f.get('sokak');
  return [
    ...(sokak ? [new ol.style.Style({
      geometry: new ol.geom.LineString([f.getGeometry().getCoordinates(), sokak]),
      stroke: new ol.style.Stroke({ color: renk, width: 1.5, lineDash: [4, 3] }) })] : []),
    new ol.style.Style({
      image: new ol.style.Circle({ radius: 9, fill: new ol.style.Fill({ color: '#ffffff' }),
                                   stroke: new ol.style.Stroke({ color: renk, width: 2.5 }) }),
      text: new ol.style.Text({ text: String(f.get('no')), font: '700 11px system-ui, sans-serif',
                                fill: new ol.style.Fill({ color: renk }) }) })];
} });
const planNoktasi = piksel => map.forEachFeatureAtPixel(piksel, x => x, { layerFilter: l => l === planKatmani, hitTolerance: 4 });
// Drag a point: recompute while dragging (at most once per frame) and on release.
const translate = new ol.interaction.Translate({ layers: [planKatmani], hitTolerance: 4 });
translate.setActive(false);

let sayac = 0, hesapNo = 0;

// Open / close the mode.
export async function kipSec(ekle) {
  if (ekle === sayfa.ekleKipi) return;
  const dugmeler = [$('kipNormal'), $('kipEkle')];
  if (!sayfa.motor) {
    dugmeler.forEach(b => b.disabled = true);
    const tamam = await motorYukle($('yhDurum'));
    dugmeler.forEach(b => b.disabled = false);
    if (!tamam) return;
  }
  sayfa.ekleKipi = ekle;
  dugmeler.forEach((b, i) => b.setAttribute('aria-pressed', String(i === 1 ? ekle : !ekle)));
  $('yhKutu').hidden = !ekle;
  planKatmani.setVisible(ekle);
  sureGoster();   // with or without the changed cells
  translate.setActive(ekle);
  map.getTargetElement().style.cursor = ekle ? 'crosshair' : '';
  if (ekle) noktaKapat();
  guncelle();   // with or without the planned points; search results' map gives way to the chips' and returns
}

// The subcategory to add follows the map: one of those the map measures.
export function planAltSecimi() {
  const sel = $('yhAlt'), { altlar } = sayfa.harita;
  if (altlar.size && !altlar.has(sel.value)) sel.value = [...altlar][0];
}

// Tie a point (EPSG:3857) to the nearest street, as step 8 ties a service: null if none within 1,200 m.
function bagla(coord) {
  const e = sayfa.motor, s = e.snap(...e.toOff(...TM.from3857(...coord)));
  return s && { snap: s, sokak: TM.to3857(...e.fromOff(s.px, s.py)) };
}

export function planTikla(evt) {
  if (planNoktasi(evt.pixel)) return;
  const b = bagla(evt.coordinate);
  if (!b) { $('yhNot').textContent = 'Bu noktanın 1.200 m yakınında yürünebilir yol yok.'; return; }
  planKaynagi.addFeature(new ol.Feature({ geometry: new ol.geom.Point(evt.coordinate), alt: $('yhAlt').value,
                                          snap: b.snap, sokak: b.sokak, son: evt.coordinate, sira: ++sayac }));
  numarala(); planHesapla();
}
function planSil(f) { planKaynagi.removeFeature(f); numarala(); planHesapla(); }
function planTasindi(f, bitti) {
  const b = bagla(f.getGeometry().getCoordinates());
  if (!b) {   // no street near: back to the last good place
    if (bitti) f.getGeometry().setCoordinates(f.get('son'));
    return;
  }
  f.setProperties({ snap: b.snap, sokak: b.sokak, son: f.getGeometry().getCoordinates() });
  if (bitti) numarala();
  planHesapla();
}

// The list of points, numbered in the order they were placed; points that do not change the map shown are greyed.
const siraliNoktalar = () => planKaynagi.getFeatures().sort((a, b) => a.get('sira') - b.get('sira'));
const listeyiSolukla = () => siraliNoktalar().forEach((f, i) => { $('yhListe').children[i].className = etkiler(f.get('alt')) ? '' : 'soluk'; });
function numarala() {
  const fs = siraliNoktalar();
  fs.forEach((f, i) => f.set('no', i + 1));
  $('yhListe').replaceChildren(...fs.map(f => {
    const li = document.createElement('li'), b = document.createElement('button');
    li.innerHTML = `<span class="no">${f.get('no')}</span><span class="ad">${ikonSvg(f.get('alt'))}${altAdi(f.get('alt'))}` +
      `<span class="not"> · sokağa ${nf.format(Math.round(f.get('snap').off))} m</span></span>`;
    b.type = 'button'; b.textContent = 'sil'; b.onclick = () => planSil(f);
    li.appendChild(b);
    return li;
  }));
  listeyiSolukla();
  $('yhTemizle').disabled = $('yhIndir').disabled = !fs.length;
}

// Recompute the map shown with every point that changes it.
export async function planHesapla() {
  if (!sayfa.motor) return;
  const no = ++hesapNo, h = sayfa.harita;
  planKatmani.changed();
  listeyiSolukla();
  const noktalar = planKaynagi.getFeatures().filter(f => etkiler(f.get('alt')));
  if (!noktalar.length) {
    sayfa.plan = null;
    farkGoster(null);
    $('yhNot').textContent = planKaynagi.getFeatures().length
      ? 'Eklenen noktalar bu haritayı etkilemiyor (başka kategori). Haritada gri görünürler.'
      : 'Henüz nokta yok: haritaya tıklayın.';
    nufusTablosu();
    yogunlukCiz();
    return;
  }
  const taban = await (h.maliyet ?? sayfa.motor.costs(h.kod));
  if (no !== hesapNo) return;   // a newer change came meanwhile
  const t0 = performance.now();
  const r = sayfa.motor.patch(taban, noktalar.map(f => f.get('snap')));
  sayfa.plan = { harita: h, ...r };
  farkGoster(farkIzgarasi(r));
  const ms = performance.now() - t0;
  nufusTablosu();
  yogunlukCiz();
  $('yhNot').textContent = `Hesap ${nf.format(Math.round(ms))} ms: ${nf.format(r.reached)} düğüme yeni yol, ` +
    `${pf.format(r.w * r.h * 625 / 1e6)} km² yeniden hesaplandı. Haritada çerçeveli hücreler: daha yakın bir süre kuşağına geçen yerler.`;
}

// The grid of cells that moved into a nearer band (Engine.patch's band), in the band's colour, with their outline:
// every cell side between a changed and an unchanged cell, as EPSG:3857 segments.
function farkIzgarasi(r) {
  const renk = [0, ...['--bant-1', '--bant-2', '--bant-3'].map(piksel)];
  const canvas = tuval(null, r.w, r.h, px => { for (let i = 0; i < r.band.length; i++) if (r.band[i]) px[i] = renk[r.band[i]]; });
  const m = sayfa.motor.m, kenar = [], kose = new Map();
  const nokta = (c, r2) => {
    const key = r2 * (r.w + 1) + c;
    let p = kose.get(key);
    if (!p) kose.set(key, p = TM.to3857(m.origin[0] + (r.c0 + c) * m.cell, m.origin[1] - (r.r0 + r2) * m.cell));
    return p;
  };
  const ic = (c, r2) => c >= 0 && r2 >= 0 && c < r.w && r2 < r.h && r.band[r2 * r.w + c] > 0;
  for (let r2 = 0; r2 < r.h; r2++) for (let c = 0; c < r.w; c++) {
    if (!ic(c, r2)) continue;
    if (!ic(c, r2 - 1)) kenar.push(...nokta(c, r2), ...nokta(c + 1, r2));
    if (!ic(c, r2 + 1)) kenar.push(...nokta(c, r2 + 1), ...nokta(c + 1, r2 + 1));
    if (!ic(c - 1, r2)) kenar.push(...nokta(c, r2), ...nokta(c, r2 + 1));
    if (!ic(c + 1, r2)) kenar.push(...nokta(c + 1, r2), ...nokta(c + 1, r2 + 1));
  }
  return { canvas, c0: r.c0, r0: r.r0, w: r.w, h: r.h, cell: m.cell, tile: 64, kenar };
}

// Save the points (WGS 84 GeoJSON) to add good ones to hizmetler in QGIS later; nothing is written here.
function planIndir() {
  const features = planKaynagi.getFeatures().sort((a, b) => a.get('no') - b.get('no')).map(f => {
    const c = f.getGeometry().getCoordinates(), [lon, lat] = TM.toLonLat3857(...c), [E, N] = TM.from3857(...c);
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [+lon.toFixed(7), +lat.toFixed(7)] },
             properties: { no: f.get('no'), alt_kod: f.get('alt'), alt_ad: altAdi(f.get('alt')), ad: null, kaynak: 'elle',
                           x_5255: +E.toFixed(2), y_5255: +N.toFixed(2),
                           sokaga_m: +f.get('snap').off.toFixed(1), not: 'Varsayımsal nokta (web sayfası, Yeni hizmet ekle)' } };
  });
  const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', features }, null, 1)], { type: 'application/geo+json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'yeni_hizmetler.geojson';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// The subcategories a point can be, by category (once the category tree is read).
export function secenekleriYaz() {
  $('yhAlt').innerHTML = kategoriler.map(k => `<optgroup label="${k.ad}">` +
    k.altlar.map(a => `<option value="${a.kod}">${a.ad}</option>`).join('') + '</optgroup>').join('');
}

export function kur() {
  map.addLayer(planKatmani);
  map.addInteraction(translate);
  let kare = 0;
  translate.on('translating', e => {
    if (kare) return;
    kare = requestAnimationFrame(() => { kare = 0; planTasindi(e.features.item(0), false); });
  });
  translate.on('translateend', e => { cancelAnimationFrame(kare); kare = 0; planTasindi(e.features.item(0), true); });
  // Right click on a point deletes it.
  map.getViewport().addEventListener('contextmenu', e => {
    if (!sayfa.ekleKipi) return;
    const f = planNoktasi(map.getEventPixel(e));
    if (f) { e.preventDefault(); planSil(f); }
  });
  $('kipNormal').onclick = () => kipSec(false);
  $('kipEkle').onclick = () => kipSec(true);
  $('yhTemizle').onclick = () => { planKaynagi.clear(); numarala(); planHesapla(); };
  $('yhIndir').onclick = planIndir;
}
