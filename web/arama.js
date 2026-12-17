/* Search bar: finds districts, place names, streets, services and the page's own categories by name.

The index (view arama_v: name, district, position; 1.4 MB compressed) is read from GeoServer over WFS when the
bar is first used, then searched in the browser, so results follow the typing. Picking a suggestion goes there; Enter
(or the magnifier) without picking one shows everything found in place of the category: points, heatmap, population;
the category chips then narrow the results down.
Uses the globals of index.html (map, wfs, kategoriler, kategoriSec, arama, arananYer, aramaGoster, adresYaz, ikonSvg, altAdi, TM ...). */
(function () {
  'use strict';

  const kutu = document.getElementById('aramaKutu'), liste = document.getElementById('aramaListe');
  const sil = document.getElementById('aramaSil'), durum = document.getElementById('aramaDurum');
  const EN_COK = 8;

  // "Çankaya", "CANKAYA" and "cankaya" are the same word: lower case by Turkish rules, then no accents or dots.
  const sade = s => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Common abbreviations that are not the beginning of the full word ("cad", "sok", "bul" are).
  const KISALTMA = { cd: 'cad', sk: 'sok', blv: 'bulvar', bulv: 'bulvar' };

  const YER_TURU = { town: 'İlçe merkezi', village: 'Köy', suburb: 'Mahalle', quarter: 'Semt', neighbourhood: 'Semt' };
  const TUR_SIRASI = { kategori: 0, ilce: 1, yer: 2, sokak: 3, hizmet: 4 };

  // ---- Index --------------------------------------------------------------------------------------
  const aciklama = o => o.tur === 'ilce' ? 'İlçe'
    : [o.tur === 'yer' ? YER_TURU[o.alt] : o.tur === 'sokak' ? 'Cadde / sokak' : altAdi(o.alt), o.ilce].filter(Boolean).join(' · ');
  let dizin = null, yukleniyor = null, hata = false;
  function dizinYukle() {
    return yukleniyor ??= wfs('arama_v').then(veri => {
      dizin = veri.features.map(f => {
        const o = f.properties;
        o.alt2 = aciklama(o);
        o.f = ' ' + sade(o.ad ?? '');                 // the name; a leading space marks the start of every word
        o.g = `${o.f} ${sade(o.alt2)}`;         // and what it is and where: "eczane mamak", "ataturk caddesi sincan"
        return o;
      });
      hata = false;
    }).catch(() => { hata = true; yukleniyor = null; });   // the next letter typed tries again
  }
  // Categories come from the page's own tree, so they can be found before the index has arrived.
  const kategoriSatirlari = () => kategoriler.flatMap(k => [
    { tur: 'kategori', kod: k.kod, alt: null, ad: k.ad, alt2: 'Kategori' },
    ...(k.altlar.length > 1 ? k.altlar.map(a => ({ tur: 'kategori', kod: k.kod, alt: a.kod, ad: a.ad, alt2: `Kategori · ${k.ad}` })) : [])
  ]).map(o => (o.f = ' ' + sade(o.ad), o.g = o.f, o));

  // Best match first: whole name, start of the name, start of its words, words of the description, anywhere in a word.
  // Equal matches: categories, districts, places, streets, services; then the nearest to the map's centre.
  function bul(metin) {
    const s = sade(metin), kelimeler = s.split(' ').map(k => KISALTMA[k] ?? k), [mx, my] = map.getView().getCenter();
    const puan = o => {
      if (o.f === ' ' + s) return 0;
      if (o.f.startsWith(' ' + s)) return 1;
      if (kelimeler.every(k => o.f.includes(' ' + k))) return 2;
      if (kelimeler.every(k => o.g.includes(' ' + k))) return 3;
      return s.length > 2 && kelimeler.every(k => o.f.includes(k)) ? 4 : -1;
    };
    const bulunan = [];
    for (const o of [...kategoriSatirlari(), ...(dizin ?? [])]) {
      const p = puan(o);
      if (p >= 0) bulunan.push({ o, p, t: TUR_SIRASI[o.tur], u: o.x == null ? 0 : Math.hypot(o.x - mx, o.y - my) });
    }
    return bulunan.sort((a, b) => a.p - b.p || a.t - b.t || a.u - b.u);
  }
  // The suggestions: the best few with a name. One entry for a stop's two sides or a station's two directions (same name
  // and kind within 600 map metres), and for a place OSM has twice.
  function oneriler(metin) {
    const sonuc = [];
    for (const { o } of bul(metin)) {
      if (!o.ad || sonuc.some(x => x.tur === o.tur && x.ad === o.ad && (o.tur === 'yer' ? x.ilce === o.ilce
        : o.tur === 'hizmet' && x.alt === o.alt && Math.hypot(x.x - o.x, x.y - o.y) < 600))) continue;
      if (sonuc.push(o) === EN_COK) break;
    }
    return sonuc;
  }

  // ---- List ---------------------------------------------------------------------------------------
  let sonuclar = [], secili = -1;
  function kapat() {
    liste.hidden = true; durum.textContent = '';
    sonuclar = []; secili = -1;
    kutu.setAttribute('aria-expanded', 'false'); kutu.removeAttribute('aria-activedescendant');
  }
  function isaretle(i) {
    secili = i;
    [...liste.children].forEach((li, j) => li.setAttribute('aria-selected', String(i === j)));
    if (i < 0) kutu.removeAttribute('aria-activedescendant');
    else { kutu.setAttribute('aria-activedescendant', liste.children[i].id); liste.children[i].scrollIntoView({ block: 'nearest' }); }
  }
  function yaz() {
    const metin = kutu.value;
    sil.hidden = !metin;
    if (!metin) { yerIsaretle(null); sonuclariKaldir(); }
    if (sade(metin).length < 2) { kapat(); return; }
    sonuclar = oneriler(metin);
    liste.replaceChildren(...sonuclar.map((o, i) => {
      const li = document.createElement('li');
      li.id = `arama-${i}`; li.setAttribute('role', 'option');
      const simge = o.tur === 'hizmet' ? o.alt : o.tur === 'kategori' ? o.alt ?? KATEGORI_IKON[o.kod] : null;
      li.innerHTML = ikonSvg(simge, 16);
      const ad = document.createElement('span'), alt = document.createElement('span');
      ad.textContent = o.ad; alt.textContent = o.alt2; alt.className = 'alt2';   // names come from OSM: never as HTML
      li.append(ad, alt);
      li.onclick = () => sec(o);
      return li;
    }));
    liste.hidden = !sonuclar.length;
    kutu.setAttribute('aria-expanded', String(!!sonuclar.length));
    isaretle(-1);
    durum.textContent = hata ? 'Arama dizini yüklenemedi.' : !dizin ? 'Arama dizini yükleniyor…'
      : sonuclar.length ? '' : 'Sonuç bulunamadı.';
  }

  // ---- Going to a result ----------------------------------------------------------------------------
  const igneKaynak = new ol.source.Vector();
  map.addLayer(new ol.layer.Vector({ source: igneKaynak, zIndex: 7, style: f => new ol.style.Style({
    image: new ol.style.Icon({ anchor: [0.5, 1], width: 34, height: 34, src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="68" height="68" viewBox="0 0 15 15">' +
      `<circle cx="7.5" cy="5.3" r="3" fill="#ffffff"/><path d="${IGNE}" fill="#c5221f" stroke="#ffffff" stroke-width=".6"/></svg>`) }),
    text: new ol.style.Text({ text: f.get('ad'), offsetY: 10, font: '600 13px system-ui, sans-serif',
      fill: new ol.style.Fill({ color: '#1f1f1f' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 4 }) }) }) }));

  const ustBosluk = () => document.getElementById('kategoriler').offsetHeight + 30;   // clear of the chips
  function sonuclariKaldir() { if (arama) aramaGoster(null); }
  // The place gone to (null: none): its pin, and its name and position in the page address. A district gets no pin.
  function yerIsaretle(o) {
    arananYer = o;
    igneKaynak.clear();
    if (o && o.tur !== 'ilce') igneKaynak.addFeature(new ol.Feature({ geometry: new ol.geom.Point([o.x, o.y]), ad: o.ad }));
    adresYaz();
  }
  // Where a found thing is reached, in EPSG:5255: a service's access points (a park's edge ...), else the point itself.
  function erisimNoktalari(o) {
    if (!o.giris) return [TM.from3857(o.x, o.y)];
    const s = o.giris.split(' ').map(Number), p = [];
    for (let i = 0; i < s.length; i += 2) p.push([s[i], s[i + 1]]);
    return p;
  }

  // Enter without picking a suggestion: only what was found stays on the map, and the view takes it all in.
  // daralt: for a search in the page address, the chips narrowing it; the layers then stay as the address has them.
  async function goster(daralt = null) {
    const metin = kutu.value;
    if (sade(metin).length < 2) { kutu.focus(); return; }
    if (!dizin) { yaz(); await dizinYukle(); if (kutu.value !== metin) return; }
    const bulunan = bul(metin);
    // A category's or district's own name means that category or district, not everything that mentions it.
    const tam = bulunan.find(b => b.p === 0 && (b.o.tur === 'kategori' || b.o.tur === 'ilce'));
    if (tam) { sec(tam.o, daralt ? 0 : 500); return; }
    let noktalar = bulunan.filter(b => b.o.tur !== 'kategori' && b.o.tur !== 'ilce');
    if (noktalar.some(b => b.p < 4)) noktalar = noktalar.filter(b => b.p < 4);   // parts of words only if nothing else
    if (!dizin || !noktalar.length) { yaz(); return; }
    yerIsaretle(null);
    kapat();
    popupKapat();
    aramaGoster({ metin: metin.trim(), secim: daralt ?? new Map(), noktalar: noktalar.map(({ o }) => {
      const alt = o.tur === 'hizmet' ? o.alt : null;
      return { alt, erisim: erisimNoktalari(o), f: new ol.Feature({ geometry: new ol.geom.Point([o.x, o.y]), ad: o.ad,
                                                                   alt_kod: alt, tanim: alt ? null : o.alt2 }) };
    }) });
    const kutucuk = document.getElementById('chkHizmet');
    if (!kutucuk.checked && !daralt) kutucuk.click();   // the layer was off: a search is meant to show something
    const v = map.getView();
    v.cancelAnimations();
    v.fit(hizmetler.getSource().getExtent(), { duration: daralt ? 0 : 500, maxZoom: 16,
      padding: [ustBosluk(), document.getElementById('haritaLejant').offsetWidth + 30, 40, 40] });   // none behind the legend
  }

  function sec(o, duration = 500) {
    yerIsaretle(null);
    sonuclariKaldir();
    if (o.tur === 'kategori') {
      kutu.value = ''; sil.hidden = true;        // the chips show the choice
      kapat();
      kategoriSec(o.kod, o.alt);
      return;
    }
    kutu.value = o.ad; sil.hidden = false;
    kapat();
    popupKapat();
    const v = map.getView(), sure = { duration };
    v.cancelAnimations();
    yerIsaretle(o);
    if (o.x0 != null) v.fit([o.x0, o.y0, o.x1, o.y1], { ...sure, padding: [ustBosluk(), 40, 40, 40], maxZoom: 17 });
    else v.animate({ ...sure, center: [o.x, o.y], zoom: Math.max(v.getZoom(), o.tur === 'hizmet' ? 17 : 15) });
  }

  // The search in the page address, when the page opens (index.html): a picked suggestion if it has a position, else results.
  window.adrestenAra = async (metin, nokta, daralt) => {
    kutu.value = metin; sil.hidden = false;
    if (nokta) {
      durum.textContent = 'Arama dizini yükleniyor…';
      await dizinYukle();
      if (kutu.value !== metin) return;   // something else was typed meanwhile
      const uzaklik = o => Math.hypot(o.x - nokta[0], o.y - nokta[1]);
      const ayni = (dizin ?? []).filter(o => o.ad === metin);
      if (ayni.length) { sec(ayni.reduce((a, b) => uzaklik(b) < uzaklik(a) ? b : a), 0); return; }
    }
    await goster(daralt);
  };

  // ---- Keyboard and mouse ---------------------------------------------------------------------------
  const yenile = () => { yaz(); if (!dizin) dizinYukle().then(() => { if (document.activeElement === kutu) yaz(); }); };
  kutu.onfocus = () => { if (!dizin) dizinYukle().then(() => { if (document.activeElement === kutu && kutu.value) yaz(); }); };
  kutu.oninput = yenile;
  kutu.onclick = () => { if (liste.hidden && kutu.value) yenile(); };
  kutu.onblur = kapat;
  kutu.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (liste.hidden) { yenile(); return; }
      const n = sonuclar.length, adim = e.key === 'ArrowDown' ? 1 : -1;
      isaretle(secili < 0 ? (adim > 0 ? 0 : n - 1) : (secili + adim + n) % n);
    } else if (e.key === 'Enter') { if (secili >= 0) sec(sonuclar[secili]); else goster(); }
    else if (e.key === 'Escape') kapat();
  };
  liste.onmousedown = e => e.preventDefault();    // keep the focus in the box, so its blur does not close the list first
  document.getElementById('aramaGoster').onmousedown = e => e.preventDefault();
  document.getElementById('aramaGoster').onclick = () => goster();
  const temizle = () => { kutu.value = ''; sil.hidden = true; yerIsaretle(null); kapat(); };
  sil.onclick = () => { temizle(); sonuclariKaldir(); kutu.focus(); };
})();
