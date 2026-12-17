/* The population table: the share of each district's people within 5, 10 and 15 minutes' walk of the map shown. */
import { $, nf, pf, wfs, sayfa } from './ortak.js';
import { kategoriler } from './kategori.js';

// A published map's rows (WFS of the view nufus_erisim, written by step 9), fetched once per map; a failed fetch is
// forgotten, so the next choice tries again.
const onbellek = {};
export const yayinNufusu = kod => onbellek[kod] ??= wfs('nufus_erisim', { CQL_FILTER: `kod='${kod}'` })
  .then(v => v.features.map(f => f.properties)).catch(e => { delete onbellek[kod]; throw e; });
// The same rows for a map computed here; a district's population is the same in every published map's rows.
export async function hesapNufusu(sonuc) {
  const ilceler = sayfa.motor.m.districts;
  return (await yayinNufusu(kategoriler[0].kod)).map(({ ilce, nufus }) => {
    const kisi = [0, 1, 2].map(i => Object.entries(sonuc.people)
      .reduce((s, [id, g]) => s + (ilce === 'Toplam' || ilceler[id] === ilce ? g[i] : 0), 0));
    const [nufus_5, nufus_10, nufus_15] = kisi.map(Math.round), [oran_5, oran_10, oran_15] = kisi.map(v => v / nufus * 100);
    return { ilce, nufus, nufus_5, nufus_10, nufus_15, oran_5, oran_10, oran_15 };
  });
}

// In the what-if mode, with points that change the map shown, each share is as it would be with them: in bold, with the
// people it adds below it and in green in the bar. The rows keep their order meanwhile.
const NUFUS_NOTU = $('nufusNot').textContent;
export async function nufusTablosu() {
  const h = sayfa.harita, govde = document.querySelector('#nufus tbody');
  let satirlar;
  try {
    satirlar = [...await h.nufus()];
  } catch (hata) {
    if (h === sayfa.harita) govde.innerHTML = `<tr><td colspan="5">Nüfus verisi alınamadı (${hata.message}).</td></tr>`;
    return;
  }
  if (h !== sayfa.harita) return;   // a newer choice was made meanwhile
  const s = sayfa.ekleKipi && sayfa.plan?.harita === h ? sayfa.plan : null, kazanc = { Toplam: [0, 0, 0] };
  if (s) for (const [id, g] of Object.entries(s.gain)) {
    kazanc[sayfa.motor.m.districts[id]] = g;
    g.forEach((v, i) => kazanc.Toplam[i] += v);
  }
  $('nufusBaslik').textContent = `Nüfusun erişimi: ${h.ad}${s ? ' · yeni noktalarla' : ''}`;
  $('nufusNot').textContent = s ? 'Yeni noktalarla: kalın yazılı oran, altında o süreye yeni ' +
    'giren kişi; çubukta yeşil. Önceki oran: hücrenin üstünde durun.' : NUFUS_NOTU;
  satirlar.sort((a, b) => (a.ilce === 'Toplam') - (b.ilce === 'Toplam') || b.oran_15 - a.oran_15);
  govde.innerHTML = satirlar.map(p => {
    const g = s ? kazanc[p.ilce] ?? [0, 0, 0] : [0, 0, 0], sonra = i => (p[`nufus_${[5, 10, 15][i]}`] + g[i]) / p.nufus * 100;
    const hucre = (t, i) => g[i] < 0.5 ? `<td>${pf.format(p[`oran_${t}`])}</td>`
      : `<td class="artis" title="${t} dk: %${pf.format(p[`oran_${t}`])} → %${pf.format(sonra(i))}">` +
        `<b>${pf.format(sonra(i))}</b><span>+${nf.format(Math.round(g[i]))}</span></td>`;
    return `
    <tr class="${p.ilce === 'Toplam' ? 'toplam' : ''}">
      <td>${p.ilce === 'Toplam' ? 'Dokuz ilçe' : p.ilce}</td>
      ${[5, 10, 15].map(hucre).join('')}
      <td class="cubuk" title="15 dk: ${nf.format(Math.round(p.nufus_15 + g[2]))} / ${nf.format(p.nufus)} kişi">
        <div class="iz"><div style="width:${p.oran_15}%"></div>${g[2] >= 0.5 ? `<div class="artis" style="width:${g[2] / p.nufus * 100}%"></div>` : ''}</div></td>
    </tr>`;
  }).join('') || '<tr><td colspan="5">Haritanın üstünden kategori seçin.</td></tr>';
}
