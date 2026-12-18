// Tests of the page's walking-time engine (web/js/engine.js).  Run:  node --test tests/
// The tests on real data need web/data/ (written by step 8); they are skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TM, Heap, Engine } from '../web/js/engine.js';

const DATA = new URL('../web/data/', import.meta.url);
const haveData = fs.existsSync(new URL('manifest.json', DATA));

test('TM matches PostGIS for EPSG:5255 (to the millimetre)', () => {
  // ST_Transform(ST_SetSRID(ST_MakePoint(lon, lat), 4326), 5255), PostGIS 3.5
  const ref = [[32.85412, 39.92077, 487528.3561508827, 4420742.005289189],
               [32.30, 39.55, 439833.48278584355, 4379799.425086581],
               [33.20, 40.20, 517028.84599792055, 4451755.524914407],
               [32.70, 40.05, 474400.51738981693, 4435123.910059506]];
  for (const [lon, lat, E, N] of ref) {
    const [e, n] = TM.fwd(lon, lat);
    assert.ok(Math.abs(e - E) < 1e-3 && Math.abs(n - N) < 1e-3, `fwd ${lon} ${lat}: ${e} ${n}`);
    const [lo, la] = TM.inv(E, N);
    assert.ok(Math.abs(lo - lon) < 1e-8 && Math.abs(la - lat) < 1e-8, `inv ${E} ${N}: ${lo} ${la}`);
    const [x, y] = TM.to3857(E, N), [e2, n2] = TM.from3857(x, y);
    assert.ok(Math.abs(e2 - E) < 1e-3 && Math.abs(n2 - N) < 1e-3, 'EPSG:3857 round trip');
  }
});

test('Heap pops keys in order', () => {
  const h = new Heap(4), keys = Array.from({ length: 1000 }, (_, i) => (i * 7919) % 1009 + 0.5);
  keys.forEach((k, i) => h.push(k, i));
  const out = [];
  while (h.n) { const v = h.pop(); assert.equal(h.top, keys[v]); out.push(h.top); }
  assert.deepEqual(out, [...keys].sort((a, b) => a - b));
});

// A small hand-made network: one 400 m street, origin of the grid at (0, 0).
test('snap and Dijkstra on a tiny network', () => {
  const m = { cell: 25, width: 40, height: 40, width100: 10, height100: 10, vertices: 3, edges: 2, speed: 80,
              max_minutes: 15, reach: 80, sample: 10, origin: [0, 0] };
  const xy = new Float32Array([100, -500, 300, -500, 500, -500]), uv = new Uint32Array([0, 1, 1, 2]);
  const e = new Engine(m, xy, uv, new Uint8Array(100), new Float32Array(0), null);
  const s = e.snap(250, -530);
  assert.equal(s.edge, 0);
  assert.ok(Math.abs(s.off - 30) < 1e-9 && Math.abs(s.d - 150) < 1e-9 && s.L === 200);
  e.dijkstra([s]);
  assert.deepEqual([...e.newCost], [30 + 150, 30 + 50, 30 + 50 + 200]);
  assert.equal(e.snap(250, -2000), null, 'nothing within 1,200 m');
});

test('reachFrom, pathTo and costTo on a tiny network', () => {
  // a 400 m street west-east and a 300 m one going north from its middle
  const m = { cell: 25, width: 40, height: 40, width100: 10, height100: 10, vertices: 4, edges: 3, speed: 80,
              max_minutes: 15, reach: 80, sample: 10, origin: [0, 0] };
  const xy = new Float32Array([100, -500, 300, -500, 500, -500, 300, -200]), uv = new Uint32Array([0, 1, 1, 2, 1, 3]);
  const e = new Engine(m, xy, uv, new Uint8Array(100), new Float32Array(0), null);
  assert.deepEqual(e.reachFrom(250, -700), [], 'no street within reach');
  // (460, -530) lies in cell (row 21, column 18); the street's samples every 10 m lie in row 20
  const snaps = e.reachFrom(460, -530);
  e.dijkstra(snaps);
  let want = Infinity;   // to node 2 (500, -500): centre to centre to a sample's cell, then along the street
  for (let sx = 300; sx <= 500; sx += 10) {
    const off = Math.hypot(1, Math.floor(sx / 25) - 18) * 25;
    if (off <= 80) want = Math.min(want, off + 500 - sx);
  }
  assert.ok(Math.abs(e.newCost[2] - want) < 1e-6, `${e.newCost[2]} vs ${want}`);
  // the walk to node 3 starts at a sample and costs its straight part plus its length
  const p = e.pathTo(snaps, 3), s = snaps.find(s => s.px === p[0][0] && s.py === p[0][1]);
  assert.deepEqual(p.at(-1), [300, -200]);
  let n = s.off;
  for (let i = 1; i < p.length; i++) n += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  assert.ok(Math.abs(n - e.newCost[3]) < 1e-6, `path ${n} m, cost ${e.newCost[3]} m`);
  const t = e.costTo(e.snap(320, -260));   // 20 m east of the north street, 240 m up it (its end is a dead end)
  assert.equal(t.node, 1);
  assert.ok(Math.abs(t.cost - (e.newCost[1] + 240 + 20)) < 1e-6);
  e.dijkstra(snaps, 100);
  assert.equal(e.newCost[3], Infinity, 'not beyond maxM');
  assert.equal(e.pathTo(snaps, 3), null);
});

async function engine() {
  const read = n => fs.readFileSync(new URL(n, DATA));
  return Engine.load(async n => { const b = read(n); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); },
                     async n => JSON.parse(read(n)));
}

test('surface() reproduces the published maps of step 8', { skip: !haveData && 'no web/data/' }, async () => {
  const e = await engine();
  for (const code of e.m.codes) {
    const own = e.surface([], await e.costs(code)).gaps, pub = await e.gaps(code);
    let diff = 0;
    for (let i = 0; i < own.length; i++) for (let x = own[i] ^ pub[i]; x; x &= x - 1) diff++;
    // PyQGIS rasterises in float64, the browser in float32: a few cells at exactly 15 minutes may fall either way.
    assert.ok(diff / (16 * own.length) < 1e-4, `${code}: ${diff} of ${16 * own.length} cells differ`);
  }
});

test('patch() agrees with a full recomputation', { skip: !haveData && 'no web/data/' }, async () => {
  const e = await engine(), m = e.m;
  const places = [[32.85412, 39.92077], [32.62, 39.97], [32.86, 39.99], [32.86, 39.98]];   // Kızılay, Sincan, Keçiören
  for (const [code, n] of [['pharmacy', 1], ['health', 2], ['bus', 4]]) {
    const snaps = places.slice(0, n).map(([lon, lat]) => e.snap(...e.toOff(...TM.fwd(lon, lat))));
    const base = await e.costs(code), p = e.patch(base, snaps);
    const before = e.surface([], base);
    // after: the published node costs lowered by the points' own Dijkstra, as patch() does inside its frame
    e.dijkstra(snaps);
    const after = e.surface(snaps, Float64Array.from(base, (c, i) => Math.min(c, e.newCost[i])));
    let cells = 0;
    for (let r = 0; r < p.h; r++) for (let c = 0; c < p.w; c++) {
      const o = r * p.w + c, R = p.r0 + r, C = p.c0 + c, q = e.popIdx[(R >> 2) * m.width100 + (C >> 2)];
      if (!p.active[o] || q < 0) continue;
      const k = 16 * q + 4 * (R & 3) + (C & 3);
      assert.equal(p.before[o], before.minutes[k]);
      assert.equal(p.after[o], after.minutes[k]);
      cells++;
    }
    assert.ok(cells > 1000, `${code}: ${cells} cells compared`);
    // people gained within 5, 10 and 15 minutes, per district
    for (const [id, g] of Object.entries(p.gain)) for (let t = 0; t < 3; t++) {
      const want = after.people[id][t] - before.people[id][t];
      assert.ok(Math.abs(g[t] - want) < 1e-6 * Math.max(1, before.people[id][t]), `${code} district ${id}: ${g[t]} vs ${want}`);
    }
  }
});

test('reachFrom() gives the time of the maps, and pathTo() walks the cost it reports', { skip: !haveData && 'no web/data/' }, async () => {
  const e = await engine(), m = e.m;
  for (const code of ['pharmacy', 'bus', 'park']) {
    const c = await e.costs(code), map = e.surface([], c).minutes;
    let n = 0, seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    while (n < 300) {
      const R = Math.floor(rnd() * m.height), C = Math.floor(rnd() * m.width);
      const q = e.popIdx[(R >> 2) * m.width100 + (C >> 2)];
      if (q < 0) continue;
      // anywhere in the cell: the time is the cell's
      const snaps = e.reachFrom((C + rnd()) * m.cell, -(R + rnd()) * m.cell);
      let best = Infinity;
      for (const s of snaps) best = Math.min(best, s.off + Math.min(s.d + c[e.uv[2 * s.edge]], s.L - s.d + c[e.uv[2 * s.edge + 1]]));
      const t = map[16 * q + 4 * (R & 3) + (C & 3)], own = best / m.speed;
      if (t < 0) { assert.ok(!(own <= m.max_minutes), `${code} (${R}, ${C}): over 15 on the map, ${own} here`); continue; }
      assert.ok(Math.abs(own - t) < 1e-4, `${code} (${R}, ${C}): ${t} min on the map, ${own} here`);
      n++;
    }
  }
  // the walk pathTo() returns is as long as the cost Dijkstra gives its end
  const snaps = e.reachFrom(...e.toOff(...TM.fwd(32.85412, 39.92077)));
  e.dijkstra(snaps);
  for (const w of e.touched) {   // every node reached (some are joined by segments of length 0)
    const p = e.pathTo(snaps, w), s = snaps.find(s => s.px === p[0][0] && s.py === p[0][1]);
    let len = s.off;
    for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    assert.ok(Math.abs(len - e.newCost[w]) < 0.01, `node ${w}: path ${len} m, cost ${e.newCost[w]} m`);
  }
});
