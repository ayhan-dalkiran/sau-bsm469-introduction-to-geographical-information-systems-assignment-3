/* Density layer ("Nüfus yoğunluğu"): the 25 m cells where people live, coloured by how densely their hectare is
   populated (WorldPop). With the walking-time map on, only those over 15 minutes from the map shown (after the planned
   points): exactly the populated cells the heatmap leaves empty. With it off, every populated hectare, the same for
   every category. Either way only cells a street comes near (Engine.reachable): no service could ever serve the rest. */
import { $, opaklik, sayfa } from './ortak.js';
import { izgaraKatmani, tuval, piksel } from './izgara.js';
import { map } from './katmanlar.js';

let izgara = null;
export const yogunlukKatmani = izgaraKatmani(1.4, opaklik('yogunluk'), () => izgara);
export function kur() { map.addLayer(yogunlukKatmani); }

export async function yogunlukCiz() {
  if (!sayfa.motor || !yogunlukKatmani.getVisible()) return;
  const h = sayfa.harita, e = sayfa.motor, m = e.m, W = m.width, w100 = m.width100;
  const sureKapali = !$('chkSure').checked, tam = sureKapali || !!h.bos;   // no heatmap: all of it
  $('yogunlukNot').textContent = tam ? 'Hektar başına kişi (WorldPop), sokakla ulaşılabilen tüm yerleşim.'
    : 'Hektar başına kişi (WorldPop), yalnızca sokağa yakın olup 15 dakikada hizmete ulaşamayan yerleşimde.';
  const maske = tam ? null : h.sonuc ? h.sonuc.gaps : await e.gaps(h.kod);
  if (h !== sayfa.harita || sureKapali === $('chkSure').checked) return;   // changed meanwhile
  const renk = ['--yogunluk-3', '--yogunluk-2', '--yogunluk-1'].map(piksel);
  const sinif = kisi => renk[kisi < 25 ? 0 : kisi < 100 ? 1 : 2];   // people per hectare: 1-25, 25-100, 100+
  const pop = e.pop, ulasilir = e.reachable();
  const s = !tam && sayfa.ekleKipi && sayfa.plan?.harita === h ? sayfa.plan : null;   // recomputed around the planned points
  const canvas = tuval(izgara?.canvas, W, m.height, px => {
    e.forEachPopulated((p, R, C) => {
      const kisi = pop[p], bit = ulasilir[p] & (tam ? 0xffff : maske[p]);
      if (kisi < 1 || !bit) return;
      const c = sinif(kisi);
      for (let k = 0; k < 16; k++) if (bit & (1 << k)) px[(R + (k >> 2)) * W + C + (k & 3)] = c;
    });
    if (s) for (let r = 0; r < s.h; r++) for (let c = 0; c < s.w; c++) {
      const o = r * s.w + c, R = s.r0 + r, C = s.c0 + c, i100 = (R >> 2) * w100 + (C >> 2);
      if (!s.active[o] || !e.district[i100]) continue;
      const p = e.popIdx[i100], kisi = pop[p], yakin = ulasilir[p] & (1 << (4 * (R & 3) + (C & 3)));
      px[R * W + C] = s.after[o] < 0 && kisi >= 1 && yakin ? sinif(kisi) : 0;
    }
  });
  izgara = { canvas, c0: 0, r0: 0, w: W, h: m.height, cell: m.cell, tile: 128 };
  yogunlukKatmani.getSource().changed();
}
