/* Density layer ("Nüfus yoğunluğu"): the 25 m cells where people live, coloured by how densely their hectare is
   populated (WorldPop). With the walking-time map on, only those over 15 minutes from the map shown (after the planned
   points): exactly the populated cells the heatmap leaves empty. With it off, every populated hectare, the same for
   every category. Either way only cells a street comes near (Engine.reachable): no service could ever serve the rest. */
import { $, opacity, state } from './shared.js';
import { gridLayer, paintCanvas, pixel } from './grids.js';
import { map } from './layers.js';

let grid = null;
export const densityLayer = gridLayer(1.4, opacity('density'), () => grid);
export function setup() { map.addLayer(densityLayer); }

export async function drawDensity() {
  if (!state.engine || !densityLayer.getVisible()) return;
  const shown = state.shown, e = state.engine, m = e.m, W = m.width, w100 = m.width100;
  const walkOff = !$('chkWalk').checked, all = walkOff || !!shown.empty;   // no heatmap: all of it
  $('densityNote').textContent = all ? 'Hektar başına kişi (WorldPop), sokakla ulaşılabilen tüm yerleşim.'
    : 'Hektar başına kişi (WorldPop), yalnızca sokağa yakın olup 15 dakikada hizmete ulaşamayan yerleşimde.';
  const gaps = all ? null : shown.result ? shown.result.gaps : await e.gaps(shown.code);
  if (shown !== state.shown || walkOff === $('chkWalk').checked) return;   // changed meanwhile
  const colour = ['--density-3', '--density-2', '--density-1'].map(pixel);
  const colourOf = people => colour[people < 25 ? 0 : people < 100 ? 1 : 2];   // people per hectare: 1-25, 25-100, 100+
  const pop = e.pop, reachable = e.reachable();
  const plan = !all && state.planMode && state.plan?.shown === shown ? state.plan : null;   // recomputed around the planned points
  const canvas = paintCanvas(grid?.canvas, W, m.height, px => {
    e.forEachPopulated((p, R, C) => {
      const people = pop[p], bits = reachable[p] & (all ? 0xffff : gaps[p]);
      if (people < 1 || !bits) return;
      const c = colourOf(people);
      for (let k = 0; k < 16; k++) if (bits & (1 << k)) px[(R + (k >> 2)) * W + C + (k & 3)] = c;
    });
    if (plan) for (let r = 0; r < plan.h; r++) for (let c = 0; c < plan.w; c++) {
      const o = r * plan.w + c, R = plan.r0 + r, C = plan.c0 + c, i100 = (R >> 2) * w100 + (C >> 2);
      if (!plan.active[o] || !e.district[i100]) continue;
      const p = e.popIdx[i100], people = pop[p], near = reachable[p] & (1 << (4 * (R & 3) + (C & 3)));
      px[R * W + C] = plan.after[o] < 0 && people >= 1 && near ? colourOf(people) : 0;
    }
  });
  grid = { canvas, c0: 0, r0: 0, w: W, h: m.height, cell: m.cell, tile: 128 };
  densityLayer.getSource().changed();
}
