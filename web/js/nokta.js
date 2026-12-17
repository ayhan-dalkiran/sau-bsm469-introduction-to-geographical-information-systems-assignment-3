/* A click on the map (outside the what-if mode): walking time from that place to every subcategory (one GetFeatureInfo
   over all published rasters), in a card at the bottom left above the mode switch, a marker on the place itself, and
   the walk to the nearest service of every subcategory the card shows within 15 minutes. Hovering over a service
   point: its name.

   The routes are found in the browser, on the engine's street graph (motor.js), the way step 8 measures: from the
   place straight to a street as the published map reaches it (Engine.reachFrom), along the streets (one Dijkstra),
   and from the street straight to an access point of a service (the search index has them: a point service's own
   position, points along an area's edge). So each route goes to the service the card's time is measured to, and
   there is a route for every subcategory the card shows within 15 minutes. */
import { $, WS, ikonSvg, sayfa, motorYukle } from './ortak.js';
import { TM } from './motor.js';
import { kategoriler, altAdi } from './kategori.js';
import { map, sorguKaynagi, hizmetler, hizmetStili } from './katmanlar.js';
import { bulunanlar } from './harita.js';
import { hizmetNoktalari, erisimNoktalari } from './arama.js';

let sonSorgu = null, sonYer = null, sorguNo = 0;
const kart = $('noktaKutu'), icerik = $('noktaIcerik'), yolNot = $('noktaYolNot');
const dakika = v => v < 1 ? '<1' : String(Math.round(v));
const icinde = v => v != null && v >= 0;   // within 15 minutes (-1 = more, null = outside the populated area)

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
  yolNot.textContent = '';
  kart.hidden = false;
  isaretKaynagi.clear();
  isaretKaynagi.addFeature(new ol.Feature(new ol.geom.Point(coord)));
  yolKaynagi.clear();
  vurgula(null);
  const altlar = kategoriler.flatMap(k => k.altlar);
  const katmanlar = altlar.map(a => `${WS}:sure_${a.kod}`).join(',');
  // Asked at 2 m a pixel whatever the zoom: GeoServer reads the raster at the pixel's centre, so at the view's own
  // resolution (76 m at zoom 11) the value could come from a cell a pixel away from the place.
  const url = sorguKaynagi.getFeatureInfoUrl(coord, 2, 'EPSG:3857', {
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
  // The routes need the street graph and the services' access points: both are fetched once, on the first click.
  if (!sayfa.motor || !hizmetIzgarasi) {
    yolNot.textContent = 'Yollar için sokak ağı yükleniyor…';
    try {
      const [tamam] = await Promise.all([motorYukle(yolNot), izgaraYukle()]);
      if (!tamam) return;   // motorYukle() said why
    } catch (hata) {
      if (no === sorguNo) yolNot.textContent = `Yollar gösterilemedi: ${hata.message}`;
      return;
    }
    if (no !== sorguNo) return;
    yolNot.textContent = '';
  }
  yollariCiz();
  yaklas();
}

function yaz(dk) {
  const sure = v => icinde(v) ? `<span class="dk">${dakika(v)} dk</span>` : '<span class="dk yok">15+ dk</span>';
  const h = sayfa.harita, ara = aramaSuresi();   // a search's map is shown: its time comes first
  let html = (ara !== undefined ? `<div class="satir secili" id="noktaArama" data-alt="${ARAMA}"><span></span>${
    sure(ara)}</div>` : '') + '<div class="gruplar">';
  kategoriler.forEach(k => {
    html += `<div class="kutu"><div class="grup">${k.ad}</div>`;
    k.altlar.forEach(a => {
      html += `<div class="satir ${h.altlar.has(a.kod) ? 'secili' : ''}" data-alt="${a.kod}">` +
              `<span>${ikonSvg(a.kod, 12)}${a.ad}</span>${sure(dk[a.kod])}</div>`;
    });
    html += '</div>';
  });
  icerik.innerHTML = html + '</div>';
  if (ara !== undefined) icerik.querySelector('#noktaArama span').textContent = h.ad;   // typed text: never as HTML
}
// The time to the search's results, when their map is shown (undefined if not).
const ARAMA = 'arama';
function aramaSuresi() {
  const h = sayfa.harita;
  return h.arama ? sayfa.motor.minutesAt(h.sonuc.minutes, ...TM.from3857(...sonYer)) : undefined;
}

// ---- Routes --------------------------------------------------------------------------------------------------
// The services' access points (EPSG:5255) in 500 m squares, so a click looks only at those near it.
const KARE = 500;
let hizmetIzgarasi = null, izgaraYukleniyor = null;
function izgaraYukle() {
  return izgaraYukleniyor ??= hizmetNoktalari().then(liste => {
    const g = new Map();
    for (const o of liste) for (const [E, N] of erisimNoktalari(o)) {
      const k = `${Math.floor(E / KARE)},${Math.floor(N / KARE)}`;
      (g.get(k) ?? g.set(k, []).get(k)).push({ E, N, o });
    }
    hizmetIzgarasi = g;
  }).catch(hata => { izgaraYukleniyor = null; throw hata; });   // the next click tries again
}

// Each route: the walk along the streets (solid) and the straight parts from the place to the street and from the
// street to the service (dotted), all with `alt` (the subcategory, or ARAMA); its end: the service, with its name.
// The routes of the map shown are drawn stronger; a route whose card row or service is under the pointer, in red.
const yolKaynagi = new ol.source.Vector();
let vurgu = null;
const stiller = {};
const cizgi = (renk, en, z, kesik) => new ol.style.Style({ zIndex: z, stroke: new ol.style.Stroke({
  color: renk, width: en, lineCap: 'round', lineJoin: 'round', lineDash: kesik ? [0.1, en + 4] : undefined }) });
// A route's end is drawn with the services' own style, copied with a zIndex above every line's.
const hedefStilleri = new Map();
function hedefStili(s) {
  if (!hedefStilleri.has(s)) { const k = s.clone(); k.setZIndex(10); hedefStilleri.set(s, k); }
  return hedefStilleri.get(s);
}
function yolStili(f, res) {
  if (f.get('tur') === 'hedef') return hedefStili(hizmetStili(f, res));
  const alt = f.get('alt'), kesik = f.get('tur') === 'dis';
  const kip = alt === vurgu ? 'vurgu' : alt === ARAMA || sayfa.harita.altlar.has(alt) ? 'secili' : 'diger';
  return stiller[kip + kesik] ??= {
    vurgu: [cizgi('#ffffff', 8, 5, kesik), cizgi('#c5221f', 4.5, 6, kesik)],
    secili: [cizgi('#ffffff', 7, 3, kesik), cizgi('#1f1f1f', 3.5, 4, kesik)],
    diger: [cizgi('#ffffff', 5, 1, kesik), cizgi('#3c4043', 2, 2, kesik)],
  }[kip];
}
// Under the services layer (3), so service points stay on top of the lines.
const yolKatmani = new ol.layer.Vector({ source: yolKaynagi, zIndex: 2.5, style: yolStili });

// One Dijkstra from the clicked place, then for every subcategory within 15 minutes on the card its nearest access
// point and the walk to it. Fast (milliseconds): it runs again whenever the map shown changes.
function yollariCiz() {
  yolKaynagi.clear();
  const e = sayfa.motor, dk = sonSorgu, [E0, N0] = TM.from3857(...sonYer);
  const baslar = e.reachFrom(...e.toOff(E0, N0));
  if (!baslar.length) return;
  // reachFrom() starts as the published map does, so a walk costs what the card says (the map was made from exact
  // node costs, the engine has them to the decimetre: a metre more covers that).
  const enCok = e.maxM + 1;
  e.dijkstra(baslar, enCok);
  // alt -> [{E, N, o (the service: ad, alt), s (its tie to the street); a search's result: f, its feature}]
  const hedefler = new Map();
  for (const a of kategoriler.flatMap(k => k.altlar)) if (icinde(dk[a.kod])) hedefler.set(a.kod, []);
  // the map measures from the centre of the place's cell to the centre of a street sample's: from the place itself
  // a service within enCok may lie up to two half cell diagonals further
  const yakin = (E, N) => Math.hypot(E - E0, N - N0) <= enCok + 2 * e.m.cell;
  for (let i = Math.floor((E0 - enCok) / KARE); i <= Math.floor((E0 + enCok) / KARE); i++)
  for (let j = Math.floor((N0 - enCok) / KARE); j <= Math.floor((N0 + enCok) / KARE); j++)
    for (const n of hizmetIzgarasi.get(`${i},${j}`) ?? []) if (hedefler.has(n.o.alt) && yakin(n.E, n.N)) hedefler.get(n.o.alt).push(n);
  if (icinde(aramaSuresi())) hedefler.set(ARAMA, bulunanlar().flatMap(b => b.erisim.map(([E, N]) => ({ E, N, o: b, f: b.f }))).filter(n => yakin(n.E, n.N)));
  const harita = ([x, y]) => TM.to3857(...e.fromOff(x, y));
  for (const [alt, noktalar] of hedefler) {
    let en = null;
    for (const n of noktalar) {
      n.s ??= e.snap(...e.toOff(n.E, n.N)) ?? false;   // a service's tie to the street never changes: kept
      if (!n.s) continue;
      const t = e.costTo(n.s);
      if (t.cost <= enCok && (!en || t.cost < en.t.cost)) en = { n, t };
    }
    if (!en) continue;
    const { n, t } = en, yol = e.pathTo(baslar, t.node);
    if (!yol) continue;
    const bag = [n.s.px, n.s.py], son = yol.at(-1);
    if (bag[0] !== son[0] || bag[1] !== son[1]) yol.push(bag);
    const hizmet = TM.to3857(n.E, n.N), sokak = yol.map(harita);
    const f = n.f;   // a search's result has its feature (name, kind); a service of the index its fields
    yolKaynagi.addFeatures([
      new ol.Feature({ tur: 'sokak', alt, geometry: new ol.geom.LineString(sokak) }),
      new ol.Feature({ tur: 'dis', alt, geometry: new ol.geom.MultiLineString([[sonYer, sokak[0]], [sokak.at(-1), hizmet]]) }),
      new ol.Feature({ tur: 'hedef', alt, geometry: new ol.geom.Point(hizmet), dk: alt === ARAMA ? aramaSuresi() : dk[alt], metre: t.cost,
                       ad: f ? f.get('ad') : n.o.ad, alt_kod: f ? f.get('alt_kod') : n.o.alt, tanim: f?.get('tanim') }),
    ]);
  }
}

// The route of `alt` in red, and its card row marked (null: none).
function vurgula(alt) {
  if (alt === vurgu) return;
  vurgu = alt;
  yolKatmani.changed();
  icerik.querySelectorAll('.satir.vurgu').forEach(s => s.classList.remove('vurgu'));
  if (alt && yolKaynagi.getFeatures().some(f => f.get('alt') === alt)) icerik.querySelector(`.satir[data-alt="${alt}"]`)?.classList.add('vurgu');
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

// Routes only a few pixels across (the whole city in view): zoom in to them, clear of the card, the chips and the
// legend. Closer in, the view stays as it is.
function yaklas() {
  const kapsam = yolKaynagi.getExtent(), v = map.getView();
  if (ol.extent.isEmpty(kapsam) || Math.max(ol.extent.getWidth(kapsam), ol.extent.getHeight(kapsam)) / v.getResolution() >= 200) return;
  const m = map.getTargetElement().getBoundingClientRect(), sol = kart.getBoundingClientRect().right - m.left + 30;
  const sag = $('haritaLejant').offsetWidth + 30, ust = $('kategoriler').offsetHeight + 30;
  v.cancelAnimations();
  v.fit(kapsam, { padding: [ust, sag, 40, m.width - sol - sag >= 250 ? sol : 40], maxZoom: 16, duration: 400 });
}

// The map shown changed: the same place; the highlight changes, and with a search's map its route.
export function noktaYenile() {
  if (kart.hidden || !sonSorgu) return;
  yaz(sonSorgu);
  if (sayfa.motor && hizmetIzgarasi) yollariCiz(); else yolKatmani.changed();
}
export function noktaKapat() {
  kart.hidden = true;
  isaretKaynagi.clear();
  yolKaynagi.clear();
  vurgula(null);
  sorguNo++;
}

export function kur() {
  map.addLayer(yolKatmani);
  map.addLayer(isaretKatmani);
  kart.querySelector('.kapat').onclick = noktaKapat;
  // A card row under the pointer: its route in red.
  icerik.onpointerover = e => vurgula(e.target.closest('.satir[data-alt]')?.dataset.alt ?? null);
  icerik.onpointerleave = () => vurgula(null);
  // Hover over a service point or a route's end: its name (not through the chips and buttons lying on the map); a
  // route's end also shows its walking time and its route in red.
  const ipucu = $('ipucu');
  map.on('pointermove', evt => {
    const f = evt.dragging || evt.originalEvent.target.closest('.ol-overlaycontainer-stopevent') ? null
      : map.forEachFeatureAtPixel(evt.pixel, x => x.get('tur') === 'sokak' || x.get('tur') === 'dis' ? undefined : x,
                                  { hitTolerance: 3, layerFilter: l => l === hizmetler || l === yolKatmani });
    const hedef = f?.get('tur') === 'hedef' ? f : null;   // (the route lines are passed over)
    vurgula(hedef ? hedef.get('alt') : null);
    if (!f) { ipucu.style.display = 'none'; return; }
    ipucu.textContent = `${f.get('tanim') ?? altAdi(f.get('alt_kod'))}${f.get('ad') ? ': ' + f.get('ad') : ''}${f.get('kaynak') === 'elle' ? ' (elle eklendi)' : ''}` +
      (hedef ? ` · ${dakika(hedef.get('dk'))} dk yürüyerek` : '');
    const r = map.getTargetElement().getBoundingClientRect();
    ipucu.style.left = (r.left + evt.pixel[0] + 12) + 'px';
    ipucu.style.top = (r.top + evt.pixel[1] + 12) + 'px';
    ipucu.style.display = 'block';
  });
}
