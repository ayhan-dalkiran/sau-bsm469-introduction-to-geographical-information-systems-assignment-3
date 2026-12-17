/* Walking-time engine, run in the browser (and in Node by tests/motor.test.mjs).

Repeats step 8 (scripts/08_walk_times.py) on the same street graph and with the same raster method, so its results
match the published maps. The page uses it for the maps it computes itself (several chips, search results), the
density layer, and "Yeni hizmet ekle", where it works out what points the user places on the map would change:
  1. A point is tied to the nearest street segment; the segment's two ends start at
     (straight distance to the street) + d and + (L - d), as step 8's virtual source edges do.
  2. One multi-source Dijkstra from all placed points, stopped beyond 1,200 m (15 minutes at 80 m/min).
     New node cost = min(published node cost, new cost).
  3. Raster patch around the points: samples every 10 m along each segment, cost min(c_u + d, c_v + L - d),
     25 m cells, spread up to 80 m off the street, study-area mask, 15-minute cut. Done for "before" (published
     node costs) and "after", so only the change is drawn and counted.
  4. People: each 100 m WorldPop cell's people spread over its 16 cells of 25 m (as step 9).
Nothing is written anywhere: the points live only in the page.

Data: web/data/ (written by step 8, see export_web_data there). Coordinates: EPSG:5255 (TUREF / TM33, metres);
the graph's vertices are stored as offsets from the raster grid's top-left corner. */

// ---- Transverse Mercator, EPSG:5255 (GRS 1980, central meridian 33° E, k0 = 1, false easting 500 km) --------
// Krüger series to n^6 (Karney 2011): well under a millimetre this close to the central meridian.
export const TM = (() => {
  const a = 6378137, f = 1 / 298.257222101, lon0 = 33 * Math.PI / 180, FE = 500000;
  const e2 = f * (2 - f), e = Math.sqrt(e2);
  const n = f / (2 - f), n2 = n * n, n3 = n2 * n, n4 = n3 * n, n5 = n4 * n, n6 = n5 * n;
  const A = a / (1 + n) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
  const al = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180 - 127 * n5 / 288 + 7891 * n6 / 37800,
    13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440 + 281 * n5 / 630 - 1983433 * n6 / 1935360,
    61 * n3 / 240 - 103 * n4 / 140 + 15061 * n5 / 26880 + 167603 * n6 / 181440,
    49561 * n4 / 161280 - 179 * n5 / 168 + 6601661 * n6 / 7257600,
    34729 * n5 / 80640 - 3418889 * n6 / 1995840,
    212378941 * n6 / 319334400];
  const be = [n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360 - 81 * n5 / 512 + 96199 * n6 / 604800,
    n2 / 48 + n3 / 15 - 437 * n4 / 1440 + 46 * n5 / 105 - 1118711 * n6 / 3870720,
    17 * n3 / 480 - 37 * n4 / 840 - 209 * n5 / 4480 + 5569 * n6 / 90720,
    4397 * n4 / 161280 - 11 * n5 / 504 - 830251 * n6 / 7257600,
    4583 * n5 / 161280 - 108847 * n6 / 3991680,
    20648693 * n6 / 638668800];
  const D = Math.PI / 180;
  function fwd(lon, lat) {   // degrees -> [E, N]
    const phi = lat * D, lam = lon * D - lon0, s = Math.sin(phi);
    const t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s));
    const xi1 = Math.atan2(t, Math.cos(lam)), eta1 = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
    let xi = xi1, eta = eta1;
    for (let j = 1; j <= 6; j++) {
      xi += al[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
      eta += al[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
    }
    return [FE + A * eta, A * xi];
  }
  function inv(E, N) {       // [E, N] -> degrees [lon, lat]
    const xi = N / A, eta = (E - FE) / A;
    let xi1 = xi, eta1 = eta;
    for (let j = 1; j <= 6; j++) {
      xi1 -= be[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      eta1 -= be[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }
    const tp = Math.sin(xi1) / Math.sqrt(Math.sinh(eta1) ** 2 + Math.cos(xi1) ** 2);   // tan(conformal lat)
    let tau = tp;
    for (let i = 0; i < 5; i++) {   // Newton for tan(phi) (Karney 2011, eq. 19-21)
      const sig = Math.sinh(e * Math.atanh(e * tau / Math.sqrt(1 + tau * tau)));
      const tpi = tau * Math.sqrt(1 + sig * sig) - sig * Math.sqrt(1 + tau * tau);
      tau += (tp - tpi) / Math.sqrt(1 + tpi * tpi) * (1 + (1 - e2) * tau * tau) / ((1 - e2) * Math.sqrt(1 + tau * tau));
    }
    return [(lon0 + Math.atan2(Math.sinh(eta1), Math.cos(xi1))) / D, Math.atan(tau) / D];
  }
  const R = 6378137;   // EPSG:3857 (web map)
  const toLonLat3857 = (x, y) => [x / R / D, Math.atan(Math.sinh(y / R)) / D];
  const from4326To3857 = (lon, lat) => [lon * D * R, Math.asinh(Math.tan(lat * D)) * R];
  return {
    fwd, inv,
    from3857: (x, y) => fwd(...toLonLat3857(x, y)),
    to3857: (E, N) => from4326To3857(...inv(E, N)),
    toLonLat3857, from4326To3857,
  };
})();

// ---- Binary min-heap of (key, node) on typed arrays -------------------------------------------------------
export class Heap {
  constructor(cap = 1 << 16) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  push(key, val) {
    if (this.n === this.k.length) {
      const k = new Float64Array(this.n * 2), v = new Int32Array(this.n * 2);
      k.set(this.k); v.set(this.v); this.k = k; this.v = v;
    }
    let i = this.n++;
    const K = this.k, V = this.v;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (K[p] <= key) break;
      K[i] = K[p]; V[i] = V[p]; i = p;
    }
    K[i] = key; V[i] = val;
  }
  pop() {   // returns the node; its key is left in this.top
    const K = this.k, V = this.v, val = V[0];
    this.top = K[0];
    const key = K[--this.n], v = V[this.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.n) break;
      if (c + 1 < this.n && K[c + 1] < K[c]) c++;
      if (K[c] >= key) break;
      K[i] = K[c]; V[i] = V[c]; i = c;
    }
    K[i] = key; V[i] = v;
    return val;
  }
}

const BUCKET = 100;   // m, cell of the street-segment index used for snapping and for raster patches

export class Engine {
  /** fetchJson(name) -> Promise<object> (the manifest); fetchBin(name, manifest) -> Promise<ArrayBuffer>.
      The manifest's version changes with every step 8 run (graph numbering differs between runs): fetch the
      binaries with it so a cached file of an older run is never mixed in. */
  static async load(fetchBin, fetchJson) {
    const m = await fetchJson('manifest.json');
    const [vb, eb, db, pb] = await Promise.all(['vertices.bin', 'edges.bin', 'district.bin', 'pop.bin'].map(n => fetchBin(n, m)));
    return new Engine(m, new Float32Array(vb), new Uint32Array(eb), new Uint8Array(db), new Float32Array(pb), fetchBin);
  }

  constructor(m, xy, uv, district, pop, fetchBin) {
    this.m = m; this.xy = xy; this.uv = uv; this.district = district; this.fetchBin = fetchBin;
    this.maxM = m.max_minutes * m.speed;                 // 1,200 m
    const nv = this.nv = m.vertices, ne = this.ne = m.edges;
    // Segment lengths (step 8: edge cost = planar length) and CSR adjacency (each segment in both directions).
    const len = this.len = new Float32Array(ne);
    const deg = new Uint32Array(nv + 1);
    for (let e = 0; e < ne; e++) {
      const u = uv[2 * e], v = uv[2 * e + 1];
      len[e] = Math.hypot(xy[2 * v] - xy[2 * u], xy[2 * v + 1] - xy[2 * u + 1]);
      deg[u + 1]++; deg[v + 1]++;
    }
    for (let i = 0; i < nv; i++) deg[i + 1] += deg[i];
    const off = this.adjOff = deg, nb = this.adjNb = new Uint32Array(2 * ne), ae = this.adjEdge = new Uint32Array(2 * ne);
    const fill = off.slice(0, nv);
    for (let e = 0; e < ne; e++) {
      const u = uv[2 * e], v = uv[2 * e + 1];
      nb[fill[u]] = v; ae[fill[u]++] = e;
      nb[fill[v]] = u; ae[fill[v]++] = e;
    }
    // Segment index: 100 m buckets over the raster's extent; a segment is listed in every bucket its bbox touches.
    const bw = this.bw = Math.ceil(m.width * m.cell / BUCKET), bh = this.bh = Math.ceil(m.height * m.cell / BUCKET);
    const bcount = new Uint32Array(bw * bh + 1);
    const forBuckets = (e, fn) => {
      const u = uv[2 * e], v = uv[2 * e + 1];
      const c0 = this.bcol(Math.min(xy[2 * u], xy[2 * v])), c1 = this.bcol(Math.max(xy[2 * u], xy[2 * v]));
      const r0 = this.brow(Math.max(xy[2 * u + 1], xy[2 * v + 1])), r1 = this.brow(Math.min(xy[2 * u + 1], xy[2 * v + 1]));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * bw + c);
    };
    for (let e = 0; e < ne; e++) forBuckets(e, b => bcount[b + 1]++);
    for (let b = 0; b < bw * bh; b++) bcount[b + 1] += bcount[b];
    this.bOff = bcount;
    this.bEdges = new Uint32Array(bcount[bw * bh]);
    const bfill = bcount.slice(0, bw * bh);
    for (let e = 0; e < ne; e++) forBuckets(e, b => { this.bEdges[bfill[b]++] = e; });
    this.edgeStamp = new Uint32Array(ne); this.stamp = 0;
    // People: index of each populated 100 m cell in pop.bin (row order of district > 0).
    const n100 = m.width100 * m.height100;
    this.popIdx = new Int32Array(n100).fill(-1);
    for (let i = 0, k = 0; i < n100; i++) if (district[i] > 0) this.popIdx[i] = k++;
    this.pop = pop;
    // Off-street spread within REACH (as step 8): offsets (dy, dx) and their length.
    const r = Math.floor(m.reach / m.cell);
    this.offsets = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const d = Math.hypot(dy, dx) * m.cell;
      if (d > 0 && d <= m.reach) this.offsets.push([dy, dx, d]);
    }
    this.newCost = new Float64Array(nv).fill(Infinity);
    this.touched = [];
    this.costCache = {}; this.gapCache = {};
  }

  bcol(ox) { return Math.min(this.bw - 1, Math.max(0, Math.floor(ox / BUCKET))); }
  brow(oy) { return Math.min(this.bh - 1, Math.max(0, Math.floor(-oy / BUCKET))); }

  /** Published node costs of a code (metres, Infinity = over 1,200 m), loaded once. */
  costs(code) {
    return this.cached(this.costCache, code, `cost_${code}.bin`, b => {
      const q = new Uint16Array(b), c = new Float32Array(q.length), s = this.m.cost_scale, far = this.m.cost_far;
      for (let i = 0; i < q.length; i++) c[i] = q[i] === far ? Infinity : q[i] / s;
      return c;
    });
  }

  /** Published gaps of a code: per populated 100 m cell, a 16-bit mask of its 25 m cells over 15 minutes
      (bit 4 * row + column inside the 100 m cell). */
  gaps(code) {
    return this.cached(this.gapCache, code, `gap_${code}.bin`, b => new Uint16Array(b));
  }

  /** A file of the data folder, fetched and decoded once; a failed fetch is forgotten, so a later call tries again. */
  cached(cache, code, file, decode) {
    return cache[code] ??= this.fetchBin(file, this.m).then(decode).catch(e => { delete cache[code]; throw e; });
  }

  /** EPSG:5255 -> offsets from the grid origin, and back. */
  toOff(E, N) { return [E - this.m.origin[0], N - this.m.origin[1]]; }
  fromOff(x, y) { return [x + this.m.origin[0], y + this.m.origin[1]]; }

  /** Calls fn(p, R, C, id) for every populated 100 m cell, in pop.bin's order: p its index there, (R, C) the 25 m row
      and column of its top-left cell, id its district. */
  forEachPopulated(fn) {
    const d = this.district, w100 = this.m.width100;
    for (let i = 0, p = 0; i < d.length; i++) if (d[i]) fn(p++, Math.floor(i / w100) * 4, (i % w100) * 4, d[i]);
  }

  /** Minutes at a place (EPSG:5255) on a surface() result: -1 if over 15, null outside the populated area. */
  minutesAt(minutes, E, N) {
    const m = this.m, [x, y] = this.toOff(E, N), C = Math.floor(x / m.cell), R = Math.floor(-y / m.cell);
    if (C < 0 || R < 0 || C >= m.width || R >= m.height) return null;
    const p = this.popIdx[(R >> 2) * m.width100 + (C >> 2)];
    return p < 0 ? null : minutes[16 * p + 4 * (R & 3) + (C & 3)];
  }

  /** The points tied to each segment (edge -> [snap]): a segment is split where a point is tied to it, as the tie
      points split them in step 8's graph. */
  static splitBy(snaps) {
    const split = new Map();
    for (const s of snaps) (split.get(s.edge) ?? split.set(s.edge, []).get(s.edge)).push(s);
    return split;
  }

  /** Samples every m.sample metres along segment e (both ends included) that fall inside a frame of fw x fh cells
      whose top-left cell is (fr0, fc0): fn(j, d), j the cell's index in the frame, d the distance along from u. */
  sampleEdge(e, fc0, fr0, fw, fh, fn) {
    const { xy, uv } = this, C = this.m.cell, L = this.len[e], u = uv[2 * e], v = uv[2 * e + 1];
    const ax = xy[2 * u], ay = xy[2 * u + 1], dx = xy[2 * v] - ax, dy = xy[2 * v + 1] - ay;
    const nseg = Math.max(1, Math.ceil(L / this.m.sample));
    for (let i = 0; i <= nseg; i++) {
      const t = i / nseg, col = Math.floor((ax + t * dx) / C) - fc0, row = Math.floor(-(ay + t * dy) / C) - fr0;
      if (col >= 0 && row >= 0 && col < fw && row < fh) fn(row * fw + col, t * L);
    }
  }

  /** Nearest street segment to (x, y) (offsets): {edge, d (along from u), L, off (straight distance), px, py};
      null if no street within maxDist. */
  snap(x, y, maxDist = this.maxM) {
    const { xy, uv, bw, bh } = this;
    let best = null, bestD = Infinity;
    const c = Math.floor(x / BUCKET), r = Math.floor(-y / BUCKET);
    const stamp = ++this.stamp;
    for (let ring = 0; ring * BUCKET <= maxDist + BUCKET; ring++) {
      // a segment in ring k is at least (k - 1) * BUCKET away: stop once the best is closer than that
      if (best && bestD <= (ring - 1) * BUCKET) break;
      for (let rr = r - ring; rr <= r + ring; rr++) for (let cc = c - ring; cc <= c + ring; cc++) {
        if (Math.max(Math.abs(rr - r), Math.abs(cc - c)) !== ring || rr < 0 || cc < 0 || rr >= bh || cc >= bw) continue;
        const b = rr * bw + cc;
        for (let k = this.bOff[b]; k < this.bOff[b + 1]; k++) {
          const e = this.bEdges[k];
          if (this.edgeStamp[e] === stamp) continue;
          this.edgeStamp[e] = stamp;
          const u = uv[2 * e], v = uv[2 * e + 1];
          const ax = xy[2 * u], ay = xy[2 * u + 1], dx = xy[2 * v] - ax, dy = xy[2 * v + 1] - ay;
          const l2 = dx * dx + dy * dy;
          const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
          const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(x - px, y - py);
          if (d < bestD) { bestD = d; best = { edge: e, d: t * this.len[e], L: this.len[e], off: d, px, py }; }
        }
      }
    }
    return best && bestD <= maxDist ? best : null;
  }

  /** Multi-source Dijkstra from snapped points, up to maxM (1,200 m). Fills this.newCost (reset on the next call). */
  dijkstra(snaps, maxM = this.maxM) {
    const nc = this.newCost, { uv, adjOff, adjNb, adjEdge, len } = this;
    for (const i of this.touched) nc[i] = Infinity;
    const touched = this.touched = [];
    const heap = new Heap();
    const seed = (i, c) => {
      if (c <= maxM && c < nc[i]) { if (nc[i] === Infinity) touched.push(i); nc[i] = c; heap.push(c, i); }
    };
    for (const s of snaps) {
      seed(uv[2 * s.edge], s.off + s.d);
      seed(uv[2 * s.edge + 1], s.off + s.L - s.d);
    }
    while (heap.n) {
      const u = heap.pop(), cu = heap.top;
      if (cu > nc[u]) continue;   // stale entry
      for (let k = adjOff[u]; k < adjOff[u + 1]; k++) {
        const v = adjNb[k], c = cu + len[adjEdge[k]];
        if (c <= maxM && c < nc[v]) { if (nc[v] === Infinity) touched.push(v); nc[v] = c; heap.push(c, v); }
      }
    }
    return touched.length;
  }

  /** How step 8's raster reaches the street from a place (x, y offsets), as surface() does: from the centre of the
      place's 25 m cell straight to the centre of a cell within REACH that holds a street sample (every m.sample
      metres), then along the street from that sample. As snaps {edge, d, L, off (the straight part, centre to
      centre), px, py (the sample)}, per segment the best sample for each of its two ends; none if no street is within
      REACH. Pass them to dijkstra(): a walk to any node then costs what the raster would give the place. */
  reachFrom(x, y) {
    const { xy, uv, len } = this, C = this.m.cell, reach = this.m.reach, snaps = [], stamp = ++this.stamp;
    const R0 = Math.floor(-y / C), C0 = Math.floor(x / C), cx = (C0 + 0.5) * C, cy = -(R0 + 0.5) * C, pad = reach + C;
    for (let br = this.brow(cy + pad), br1 = this.brow(cy - pad); br <= br1; br++)
    for (let bc = this.bcol(cx - pad), bc1 = this.bcol(cx + pad); bc <= bc1; bc++) {
      const b = br * this.bw + bc;
      for (let k = this.bOff[b]; k < this.bOff[b + 1]; k++) {
        const e = this.bEdges[k];
        if (this.edgeStamp[e] === stamp) continue;
        this.edgeStamp[e] = stamp;
        const u = uv[2 * e], v = uv[2 * e + 1], L = len[e];
        const ax = xy[2 * u], ay = xy[2 * u + 1], dx = xy[2 * v] - ax, dy = xy[2 * v + 1] - ay;
        const nseg = Math.max(1, Math.ceil(L / this.m.sample));
        let bu = null, bv = null;
        for (let i = 0; i <= nseg; i++) {
          const t = i / nseg, px = ax + t * dx, py = ay + t * dy, d = t * L;
          const off = Math.hypot(Math.floor(-py / C) - R0, Math.floor(px / C) - C0) * C;   // as surface()'s offsets
          if (off > reach) continue;
          if (!bu || off + d < bu.off + bu.d) bu = { edge: e, d, L, off, px, py };
          if (!bv || off + L - d < bv.off + bv.L - bv.d) bv = { edge: e, d, L, off, px, py };
        }
        if (bu) snaps.push(bu);
        if (bv && bv !== bu) snaps.push(bv);
      }
    }
    return snaps;
  }

  /** After dijkstra(snaps): the shortest walk from the snaps to node w, as offsets [[x, y], ...] from the place the
      snap ties to the street (its px, py) to w. Followed back through this.newCost: a node's cost is its seed's or
      a neighbour's plus the segment between them. null if w was not reached. */
  pathTo(snaps, w) {
    const nc = this.newCost, { xy, uv, adjOff, adjNb, adjEdge, len } = this;
    if (!(nc[w] < Infinity)) return null;
    const seeds = new Map();   // node -> [cost, snap], as dijkstra() seeds them
    for (const s of snaps) for (const [i, c] of [[uv[2 * s.edge], s.off + s.d], [uv[2 * s.edge + 1], s.off + s.L - s.d]]) {
      if (!(seeds.get(i)?.[0] <= c)) seeds.set(i, [c, s]);
    }
    const path = [], seen = new Set();
    for (let n = 0; n <= this.nv; n++) {
      path.push([xy[2 * w], xy[2 * w + 1]]);
      seen.add(w);
      const seed = seeds.get(w);
      if (seed && seed[0] === nc[w]) {
        const s = seed[1], [lx, ly] = path.at(-1);
        if (s.px !== lx || s.py !== ly) path.push([s.px, s.py]);
        return path.reverse();
      }
      // the neighbour this node was reached from: a cheaper one (the closest fit, if float sums leave no exact match);
      // else one at the same place and cost (the graph has segments of length 0) not yet on the path
      let best = -1, bestGap = Infinity;
      for (let k = adjOff[w]; k < adjOff[w + 1]; k++) {
        const v = adjNb[k], gap = Math.abs(nc[v] + len[adjEdge[k]] - nc[w]);
        if (nc[v] < nc[w] && gap < bestGap) { bestGap = gap; best = v; }
      }
      if (best < 0 || bestGap > 1e-3) {
        best = -1;
        for (let k = adjOff[w]; k < adjOff[w + 1] && best < 0; k++) {
          if (len[adjEdge[k]] === 0 && nc[adjNb[k]] === nc[w] && !seen.has(adjNb[k])) best = adjNb[k];
        }
        if (best < 0) return null;
      }
      w = best;
    }
    return null;
  }

  /** After dijkstra(snaps): walking distance to a place tied to the street by `s` (a snap): its straight distance
      plus the cheaper way along its segment, and the segment end that way goes through. */
  costTo(s) {
    const nc = this.newCost, u = this.uv[2 * s.edge], v = this.uv[2 * s.edge + 1];
    const cu = nc[u] + s.d, cv = nc[v] + s.L - s.d;
    return cu <= cv ? { cost: s.off + cu, node: u } : { cost: s.off + cv, node: v };
  }

  /** Node costs to the nearest service of several published codes: the minimum, as step 8 makes a category from its
      subcategories. */
  nearest(costs) {
    const c = costs[0].slice();
    for (const o of costs.slice(1)) for (let i = 0; i < c.length; i++) if (o[i] < c[i]) c[i] = o[i];
    return c;
  }

  /** Walking time over the whole study area by step 8's method: to the nearest of the snapped points alone (the map of
      a search's results), or from given node costs (several chips: nearest()). Returns {minutes (Float32 per 25 m cell,
      16 per populated 100 m cell in pop.bin's order, 4 * row + column inside it; -1 = over 15), gaps (Uint16, as
      gap_<code>.bin), people {district: [5, 10, 15 min]}}. */
  surface(snaps, costs = null) {
    const { m, uv, len, offsets: offs } = this, C = m.cell, nc = costs ?? this.newCost;
    if (!costs) this.dijkstra(snaps);
    const split = Engine.splitBy(snaps);
    // Street cells, in a frame REACH wider than the grid so that the spread needs no bounds checks.
    const F = Math.floor(m.reach / C), fw = m.width + 2 * F, fh = m.height + 2 * F;
    const street = new Float32Array(fw * fh).fill(Infinity);
    for (let e = 0; e < this.ne; e++) {
      const cu = nc[uv[2 * e]], cv = nc[uv[2 * e + 1]], sp = split.get(e), L = len[e];
      if (cu === Infinity && cv === Infinity && !sp) continue;
      this.sampleEdge(e, -F, -F, fw, fh, (j, d) => {
        let c = Math.min(cu + d, cv + L - d);
        if (sp) for (const s of sp) c = Math.min(c, s.off + Math.abs(d - s.d));
        if (c < street[j]) street[j] = c;
      });
    }
    // Spread off the street, 15-minute cut, people: populated 100 m cells only.
    const n = this.pop.length, minutes = new Float32Array(16 * n).fill(-1), gaps = new Uint16Array(n), people = {};
    const step = offs.map(([oy, ox]) => oy * fw + ox), dist = offs.map(o => o[2]);
    for (let i = 0, p = 0; i < this.district.length; i++) {
      const id = this.district[i];
      if (!id) continue;
      const R = Math.floor(i / m.width100) * 4 + F, Cc = (i % m.width100) * 4 + F, g = people[id] ??= [0, 0, 0], share = this.pop[p] / 16;
      for (let k = 0; k < 16; k++) {
        const j = (R + (k >> 2)) * fw + Cc + (k & 3);
        let c = street[j];
        for (let o = 0; o < step.length; o++) { const c2 = street[j + step[o]] + dist[o]; if (c2 < c) c = c2; }
        const t = Math.fround(Math.fround(c) / m.speed);
        if (!(t <= m.max_minutes)) { gaps[p] |= 1 << k; continue; }
        minutes[16 * p + k] = t;
        if (t <= 5) g[0] += share;
        if (t <= 10) g[1] += share;
        g[2] += share;
      }
      p++;
    }
    return { minutes, gaps, people };
  }

  /** Cells a walk can reach at all, as gap_<code>.bin's masks but with the reachable cells set: those within REACH of a
      street. It is what a service at every street corner would cover, so the rest stays over 15 minutes whatever
      services there are. Computed once. */
  reachable() {
    return this.reachMask ??= this.surface([], new Float32Array(this.nv)).gaps.map(g => ~g);
  }

  /** Patch around the snapped points: before/after minutes for code's published costs `base`.
      Returns {c0, r0, w, h (25 m cells, aligned to 100 m cells), active (1 = within reach of a point; elsewhere
      nothing can change and nothing is computed), band (Uint8, new band 1-3 where a cell moved
      into a nearer band, else 0), before/after (Float32 minutes, -1 = none), gain {district: [d5, d10, d15]},
      reached (nodes the points bring within 1,200 m)}. */
  patch(base, snaps) {
    const m = this.m, C = m.cell, W = m.width, H = m.height;
    this.dijkstra(snaps);
    const nc = this.newCost;
    // Patch: bbox of the points + 1,200 m (walk) + 80 m (spread) + one cell, aligned to 100 m cells.
    const pad = this.maxM + m.reach + C;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of snaps) {
      x0 = Math.min(x0, s.px); x1 = Math.max(x1, s.px); y0 = Math.min(y0, s.py); y1 = Math.max(y1, s.py);
    }
    const c0 = Math.max(0, Math.floor((x0 - pad) / C / 4) * 4), c1 = Math.min(W, Math.ceil((x1 + pad) / C / 4) * 4);
    const r0 = Math.max(0, Math.floor((-y1 - pad) / C / 4) * 4), r1 = Math.min(H, Math.ceil((-y0 + pad) / C / 4) * 4);
    const w = c1 - c0, h = r1 - r0;
    // Only cells within `pad` of some point can change: a square per point (aligned to 100 m cells) marks them,
    // so points far apart do not make the whole bounding box work.
    const active = new Uint8Array(w * h), squares = [];
    for (const s of snaps) {
      const a0 = Math.max(c0, Math.floor((s.px - pad) / C / 4) * 4), a1 = Math.min(c1, Math.ceil((s.px + pad) / C / 4) * 4);
      const b0 = Math.max(r0, Math.floor((-s.py - pad) / C / 4) * 4), b1 = Math.min(r1, Math.ceil((-s.py + pad) / C / 4) * 4);
      squares.push([a0, a1, b0, b1]);
      for (let r = b0; r < b1; r++) active.fill(1, (r - r0) * w + a0 - c0, (r - r0) * w + a1 - c0);
    }
    // Street cells are sampled in a frame REACH wider, so the spread into the patch's edge cells is exact.
    const F = Math.floor(m.reach / C), fc0 = c0 - F, fr0 = r0 - F, fw = w + 2 * F, fh = h + 2 * F;
    const bBefore = new Float32Array(fw * fh).fill(Infinity), bAfter = new Float32Array(fw * fh).fill(Infinity);
    const split = Engine.splitBy(snaps), { uv, len } = this, stamp = ++this.stamp;
    for (const [a0, a1, b0, b1] of squares)
    for (let br = this.brow(-(b0 - F) * C), br1 = this.brow(-(b1 + F) * C); br <= br1; br++)
    for (let bcc = this.bcol((a0 - F) * C), bc1 = this.bcol((a1 + F) * C); bcc <= bc1; bcc++) {
      const b = br * this.bw + bcc;
      for (let k = this.bOff[b]; k < this.bOff[b + 1]; k++) {
        const e = this.bEdges[k];
        if (this.edgeStamp[e] === stamp) continue;
        this.edgeStamp[e] = stamp;
        const u = uv[2 * e], v = uv[2 * e + 1], L = len[e];
        const ou = base[u], ov = base[v], nu = Math.min(ou, nc[u]), nv = Math.min(ov, nc[v]);
        if (ou === Infinity && ov === Infinity && nu === Infinity && nv === Infinity) continue;
        const sp = split.get(e);
        this.sampleEdge(e, fc0, fr0, fw, fh, (j, d) => {
          const sb = Math.min(ou + d, ov + L - d);
          let sa = Math.min(nu + d, nv + L - d);
          if (sp) for (const s of sp) sa = Math.min(sa, s.off + Math.abs(d - s.d));
          if (sb < bBefore[j]) bBefore[j] = sb;
          if (sa < bAfter[j]) bAfter[j] = sa;
        });
      }
    }
    // Spread off the street, mask, 15-minute cut; bands, people and gaps.
    const before = new Float32Array(w * h), after = new Float32Array(w * h), band = new Uint8Array(w * h);
    const offs = this.offsets, maxMin = m.max_minutes, sp = m.speed;
    const gain = {}, w100 = m.width100;
    const rank = v => v < 0 ? 4 : v <= 5 ? 1 : v <= 10 ? 2 : 3;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const R = r + r0, Cc = c + c0, i100 = (R >> 2) * w100 + (Cc >> 2), dist = this.district[i100];
      const o = r * w + c;
      if (!dist || !active[o]) { before[o] = after[o] = -1; continue; }
      const j = (r + F) * fw + (c + F);
      let vb = bBefore[j], va = bAfter[j];
      for (const [oy, ox, od] of offs) {
        const jj = j + oy * fw + ox;
        const b2 = bBefore[jj] + od, a2 = bAfter[jj] + od;
        if (b2 < vb) vb = b2;
        if (a2 < va) va = a2;
      }
      const mb = Math.fround(Math.fround(vb) / sp), ma = Math.fround(Math.fround(va) / sp);
      before[o] = mb <= maxMin ? mb : -1;
      after[o] = ma <= maxMin ? ma : -1;
      const rb = rank(before[o]), ra = rank(after[o]);
      if (ra < rb) {
        band[o] = ra;
        const p = this.pop[this.popIdx[i100]] / 16, g = gain[dist] ??= [0, 0, 0];
        for (let k = 0; k < 3; k++) if (ra <= k + 1 && rb > k + 1) g[k] += p;
      }
    }
    return { c0, r0, w, h, active, band, before, after, gain, reached: this.touched.length };
  }
}
