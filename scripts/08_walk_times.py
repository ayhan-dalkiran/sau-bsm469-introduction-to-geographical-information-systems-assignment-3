#!/usr/bin/env python3
"""Step 8: walking time to the nearest service of every category, as 25 m rasters (PyQGIS + numpy).

1. Network: yol_agi, minus small pieces that do not connect to the main network.
2. Graph: built once with QgsVectorLayerDirector + QgsGraphBuilder in EPSG:5255 (planar metres). Every
   service access point is a tie point, so the graph gets a vertex at the street point closest to it.
   Point services have one access point; area services (parks, schools, campuses ...) have points along
   their boundary every 100 m, so they are reached at their edge, not at their centre.
3. Per subcategory: one virtual source vertex joined to all of its access vertices. Each joining edge costs
   the straight-line distance from the service to the street, so a service far from any street is penalised.
   One Dijkstra from that vertex gives every node its distance to the nearest service (multi-source).
   A common category is the minimum over its subcategories (= distance to the nearest of any of them).
4. Raster: along an edge of length L a point at distance d from end u costs min(c_u + d, c_v + L - d).
   Points every 10 m give each street cell its minimum; cells within 80 m of a street get the street cell's
   value plus the straight distance to it. Metres / 80 m/min = minutes. Over 15 minutes, outside the study
   area or unreachable: NoData (transparent on the map).

Writes data/work/rasters/sure_<code>.tif (Float32 minutes, EPSG:5255) for 28 subcategories + 9 categories.

5. Static data for the web page's "Yeni hizmet ekle" (what-if) tool, which repeats steps 3-4 in the browser
   for hypothetical services: web/data/ (plain files, little-endian; see export_web_data()).
"""
import json
import math
import os
import subprocess
import sys
import time

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")  # PyQGIS without a display

import numpy as np
from osgeo import gdal, ogr
from scipy.sparse import coo_matrix
from scipy.spatial import cKDTree
from scipy.sparse.csgraph import connected_components

from qgis.core import (QgsApplication, QgsCoordinateReferenceSystem, QgsDataSourceUri, QgsFeature,
                       QgsPointXY, QgsVectorLayer)
from qgis.analysis import (QgsGraphAnalyzer, QgsGraphBuilder, QgsNetworkDistanceStrategy,
                           QgsVectorLayerDirector)

gdal.UseExceptions()
ogr.UseExceptions()

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(ROOT, "data", "work")
OUT = os.path.join(WORK, "rasters")
WEB_DATA = os.path.join(ROOT, "web", "data")
ENV = os.environ
PG = "PG:host={PGHOST} port={PGPORT} dbname={PGDATABASE} user={PGUSER} password={PGPASSWORD}".format(**ENV)

SPEED = 80.0            # walking speed, m/min (4.8 km/h)
MAX_MIN = 15.0          # furthest value shown
CELL = 25.0             # raster cell, m
SAMPLE = 10.0           # spacing of cost samples along edges, m
REACH = 80.0            # how far from a street a cell still gets a value, m
AREA_STEP = 100.0       # spacing of access points along an area's boundary, m
MIN_COMPONENT = 2000.0  # network pieces shorter than this in total (m) are left out
NODATA = -1.0
COST_SCALE = 10         # web node costs: Uint16 decimetres ...
COST_FAR = 65535        # ... and this for "over 15 minutes or unreachable"

T0 = time.time()


def log(msg):
    print(f"[{time.time() - T0:6.1f}s] {msg}", flush=True)


def psql(sql, stdin=None):
    return subprocess.run(["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql], input=stdin,
                          check=True, capture_output=True, text=True).stdout.strip()


def read_rows(sql):
    ds = gdal.OpenEx(PG, gdal.OF_VECTOR)
    lyr = ds.ExecuteSQL(sql)
    rows = [[f.GetField(i) for i in range(f.GetFieldCount())] for f in lyr]
    ds.ReleaseResultSet(lyr)
    return rows


def network_layer():
    """Load yol_agi, keep the connected pieces of at least MIN_COMPONENT metres, return a memory layer."""
    uri = QgsDataSourceUri()
    uri.setConnection(ENV["PGHOST"], ENV["PGPORT"], ENV["PGDATABASE"], ENV["PGUSER"], ENV["PGPASSWORD"])
    uri.setDataSource("public", "yol_agi", "geom", "", "id")
    src = QgsVectorLayer(uri.uri(False), "yol_agi", "postgres")
    if not src.isValid():
        sys.exit("cannot open yol_agi")

    ids, geoms, xs, ys, way = [], [], [], [], []
    for i, f in enumerate(src.getFeatures()):
        pts = f.geometry().asPolyline()
        ids.append(f["id"])
        geoms.append(f.geometry())
        xs.extend(p.x() for p in pts)
        ys.extend(p.y() for p in pts)
        way.extend([i] * len(pts))
    xs, ys, way = np.array(xs), np.array(ys), np.array(way)

    # Ways connect where they share a vertex (OSM nodes): number the distinct vertices, link neighbours.
    key = np.round(xs * 1000).astype(np.int64) * 10**12 + np.round(ys * 1000).astype(np.int64)
    _, vid = np.unique(key, return_inverse=True)
    same = way[1:] == way[:-1]
    a, b = vid[:-1][same], vid[1:][same]
    seg_len = np.hypot(np.diff(xs), np.diff(ys))[same]
    n = vid.max() + 1
    ncomp, comp = connected_components(coo_matrix((np.ones(len(a)), (a, b)), shape=(n, n)), directed=False)
    comp_len = np.bincount(comp[a], weights=seg_len, minlength=ncomp)
    way_comp = np.zeros(len(ids), dtype=np.int64)
    way_comp[way] = comp[vid]
    keep = comp_len[way_comp] >= MIN_COMPONENT
    order = np.argsort(comp_len)[::-1]
    log(f"network: {len(ids)} ways, {ncomp} connected pieces; largest {comp_len[order[0]] / 1000:.0f} km, "
        f"next {', '.join(f'{v / 1000:.1f}' for v in comp_len[order[1:6]])} km; "
        f"kept {keep.sum()} ways ({comp_len[comp_len >= MIN_COMPONENT].sum() / 1000:.0f} km), "
        f"dropped {(~keep).sum()} ways ({comp_len[comp_len < MIN_COMPONENT].sum() / 1000:.0f} km)")

    # Record the result in the database, so the dropped pieces can be inspected (and fixed) in QGIS.
    csv = "\n".join(f"{i},{'t' if k else 'f'}" for i, k in zip(ids, keep))
    psql("CREATE TEMP TABLE k (id integer, ana_ag boolean); "
         "COPY k FROM STDIN WITH (FORMAT csv); "
         "UPDATE yol_agi y SET ana_ag = k.ana_ag FROM k WHERE k.id = y.id;", stdin=csv + "\n\\.\n")

    mem = QgsVectorLayer("LineString?crs=EPSG:5255", "ag", "memory")
    feats = []
    for g, k in zip(geoms, keep):
        if k:
            f = QgsFeature()
            f.setGeometry(g)
            feats.append(f)
    mem.dataProvider().addFeatures(feats)
    del src
    return mem


def access_points():
    """Access points of the active services: (subcategory, x, y). Areas give points along their boundary."""
    rows = read_rows(f"""
        SELECT alt_kod, ST_X(p), ST_Y(p) FROM (
          SELECT alt_kod, (ST_DumpPoints(ST_Segmentize(ST_SimplifyPreserveTopology(ST_Boundary(alan_geom), 10),
                                                     {AREA_STEP}))).geom AS p
          FROM hizmetler WHERE aktif AND alan_geom IS NOT NULL
          UNION ALL
          SELECT alt_kod, geom FROM hizmetler WHERE aktif AND alan_geom IS NULL) s""")
    return rows


def write_bin(name, arr):
    """Write a little-endian binary file into web/data atomically (.part, then rename)."""
    path = os.path.join(WEB_DATA, name)
    arr = np.ascontiguousarray(arr)
    with open(path + ".part", "wb") as f:
        f.write(arr.astype(arr.dtype.newbyteorder("<"), copy=False).tobytes())
    os.replace(path + ".part", path)
    return arr.nbytes


def gap_mask(grid, inside):
    """Per populated 100 m cell: which of its 16 cells of 25 m are over 15 minutes (NoData), as 16 bits
    (bit 4 * row + column inside the 100 m cell)."""
    h, w = inside.shape
    over = grid < 0
    bits = np.zeros((h, w), np.uint16)
    for dr in range(4):
        for dc in range(4):
            bits |= over[dr::4, dc::4].astype(np.uint16) << (4 * dr + dc)
    return bits[inside]


def export_web_data(vx, vy, eu, ev, x0, y0, W, H, node_costs, gaps, cats):
    """Static files for the browser-side what-if tool (web/data/). Not a database write: plain files.

    manifest.json   run version, grid origin and sizes, constants, codes, districts, file sizes
    vertices.bin    Float32 x, y per graph vertex, as offsets from the grid origin (x0, y0) in EPSG:5255;
                    offsets (< 120 km) keep Float32 at < 1 cm, absolute TM coordinates would not
    edges.bin       Uint32 u, v per street segment (u < v); its length is the planar distance between u and v
                    (QgsNetworkDistanceStrategy on a planar graph), so it is recomputed in the browser
    cost_<code>.bin Uint16 per vertex: walking distance to the nearest service in decimetres, 65535 = more than
                    1,200 m (it cannot colour any cell) or unreachable
    district.bin    Uint8 per 100 m cell (grid100_area.tif): district number 1-9 (manifest), 0 = outside the study area
    pop.bin         Float32 people per 100 m cell of the study area (district > 0), in row order
    gap_<code>.bin  Uint16 per 100 m cell of the study area: which of its 16 cells of 25 m are over 15 minutes
                    (bit 4 * row + column), for the page's gap layer
    """
    os.makedirs(WEB_DATA, exist_ok=True)
    sizes = {}
    sizes["vertices.bin"] = write_bin("vertices.bin", np.column_stack([vx - x0, vy - y0]).astype(np.float32))
    sizes["edges.bin"] = write_bin("edges.bin", np.column_stack([eu, ev]).astype(np.uint32))
    xy32 = np.column_stack([vx - x0, vy - y0]).astype(np.float32).astype(np.float64)
    dev = np.abs(np.hypot(xy32[ev, 0] - xy32[eu, 0], xy32[ev, 1] - xy32[eu, 1]) -
                 np.hypot(vx[ev] - vx[eu], vy[ev] - vy[eu])).max()

    # The grid holds OSM relation ids; the browser gets them numbered 1-9 (sorted by id), 0 = outside.
    osm_id = gdal.Open(os.path.join(WORK, "grid100_area.tif")).ReadAsArray()
    names = dict(read_rows("SELECT id, ad FROM ilceler"))
    ids = sorted(names)
    district = np.zeros(osm_id.shape, np.uint8)
    for k, i in enumerate(ids, 1):
        district[osm_id == i] = k
    pop = gdal.Open(os.path.join(WORK, "grid100_pop.tif")).ReadAsArray().astype(np.float64)
    pop[~np.isfinite(pop) | (pop < 0)] = 0
    inside = district > 0
    sizes["district.bin"] = write_bin("district.bin", district)
    sizes["pop.bin"] = write_bin("pop.bin", pop[inside].astype(np.float32))
    h, w = district.shape

    max_m = MAX_MIN * SPEED
    for code, c in node_costs.items():
        q = np.where(np.isfinite(c) & (c <= max_m), np.round(c * COST_SCALE), COST_FAR).astype(np.uint16)
        sizes[f"cost_{code}.bin"] = write_bin(f"cost_{code}.bin", q)
        sizes[f"gap_{code}.bin"] = write_bin(f"gap_{code}.bin", gaps[code])

    # QGIS numbers the graph's vertices differently on every run, so vertices/edges/costs only fit together
    # within one run: the page fetches them with ?v=<version>, never mixing a cached file with a new one.
    manifest = {
        "version": time.strftime("%Y%m%d%H%M%S"),
        "crs": "EPSG:5255", "origin": [x0, y0], "cell": CELL, "width": W, "height": H,
        "cell100": CELL * 4, "width100": w, "height100": h, "populated100": int(inside.sum()),
        "vertices": len(vx), "edges": len(eu), "speed": SPEED, "max_minutes": MAX_MIN, "sample": SAMPLE,
        "reach": REACH, "cost_scale": COST_SCALE, "cost_far": COST_FAR,
        "codes": list(node_costs), "categories": {s: c for s, c in cats},
        "districts": {str(k): names[i] for k, i in enumerate(ids, 1)}, "files": sizes,
    }
    with open(os.path.join(WEB_DATA, "manifest.json.part"), "w") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    os.replace(os.path.join(WEB_DATA, "manifest.json.part"), os.path.join(WEB_DATA, "manifest.json"))
    log(f"web/data: {len(sizes) + 1} files, {sum(sizes.values()) / 1e6:.1f} MB "
        f"(vertices+edges {(sizes['vertices.bin'] + sizes['edges.bin']) / 1e6:.1f} MB); "
        f"Float32 offsets change a segment length by at most {dev * 1000:.1f} mm")


def main():
    os.makedirs(OUT, exist_ok=True)
    QgsApplication.setPrefixPath("/usr", True)
    app = QgsApplication([], False)
    app.initQgis()

    layer = network_layer()

    cats = read_rows("SELECT a.kod, a.kategori_kod FROM alt_kategoriler a JOIN kategoriler k ON k.kod = a.kategori_kod "
                     "ORDER BY k.sira, a.sira")
    sub_to_cat = {s: c for s, c in cats}
    pts = access_points()
    uniq = {}
    for kod, x, y in pts:
        uniq.setdefault((round(x, 2), round(y, 2)), set()).add(kod)
    coords = list(uniq)
    log(f"{len(pts)} access points, {len(coords)} distinct")

    # Graph, with every access point tied in.
    director = QgsVectorLayerDirector(layer, -1, "", "", "", QgsVectorLayerDirector.DirectionBoth)
    director.addStrategy(QgsNetworkDistanceStrategy())
    builder = QgsGraphBuilder(QgsCoordinateReferenceSystem("EPSG:5255"), True, 0.0, "NONE")
    snapped = director.makeGraph(builder, [QgsPointXY(x, y) for x, y in coords])
    graph = builder.graph()
    nv, ne = graph.vertexCount(), graph.edgeCount()
    log(f"graph: {nv} vertices, {ne} edges")

    # Vertex coordinates and undirected edges (each street segment once).
    vx = np.array([graph.vertex(i).point().x() for i in range(nv)])
    vy = np.array([graph.vertex(i).point().y() for i in range(nv)])
    eu, ev, el = [], [], []
    for i in range(ne):
        e = graph.edge(i)
        u, v = e.fromVertex(), e.toVertex()
        if u < v:
            eu.append(u)
            ev.append(v)
            el.append(e.cost(0))
    eu, ev, el = np.array(eu), np.array(ev), np.array(el)
    geo = np.hypot(vx[ev] - vx[eu], vy[ev] - vy[eu])
    log(f"{len(eu)} street segments, {el.sum() / 1000:.0f} km; edge cost = planar length: "
        f"max deviation {np.abs(el - geo).max():.3f} m")

    # Access vertex and off-street penalty of every access point, per subcategory.
    # (QgsGraph.findVertex is a linear search; a KD-tree over the vertex coordinates finds them instantly.)
    sx_, sy_ = np.array([p.x() for p in snapped]), np.array([p.y() for p in snapped])
    gap, vidx = cKDTree(np.column_stack([vx, vy])).query(np.column_stack([sx_, sy_]))
    if gap.max() > 0.01:
        sys.exit(f"a snapped point is not a graph vertex (gap {gap.max():.3f} m)")
    off = np.hypot(np.array([c[0] for c in coords]) - sx_, np.array([c[1] for c in coords]) - sy_)
    links = {s: [] for s in sub_to_cat}
    for (x, y), vi, d in zip(coords, vidx, off):
        for kod in uniq[(x, y)]:
            links[kod].append((int(vi), float(d)))
    log(f"distance service -> street: median {np.median(off):.0f} m, 95% {np.percentile(off, 95):.0f} m, "
        f"max {off.max():.0f} m")

    # Raster grid: the study-area grid (100 m, step 5) refined to 25 m.
    area_ds = gdal.Open(os.path.join(WORK, "grid100_area.tif"))
    gt = area_ds.GetGeoTransform()
    f = int(round(gt[1] / CELL))
    area100 = area_ds.ReadAsArray() > 0
    area = np.repeat(np.repeat(area100, f, axis=0), f, axis=1)
    H, W = area.shape
    x0, y0 = gt[0], gt[3]

    # Cost samples along every segment, sorted by the cell they fall in (done once).
    nseg = np.maximum(1, np.ceil(el / SAMPLE)).astype(np.int64)
    rep = np.repeat(np.arange(len(el)), nseg + 1)
    start = np.repeat(np.cumsum(nseg + 1) - (nseg + 1), nseg + 1)
    t = (np.arange(len(rep)) - start) / np.repeat(nseg, nseg + 1)
    sx = vx[eu[rep]] + t * (vx[ev[rep]] - vx[eu[rep]])
    sy = vy[eu[rep]] + t * (vy[ev[rep]] - vy[eu[rep]])
    sd = t * el[rep]
    col = np.floor((sx - x0) / CELL).astype(np.int64)
    row = np.floor((y0 - sy) / CELL).astype(np.int64)
    inside = (col >= 0) & (col < W) & (row >= 0) & (row < H)
    rep, sd, cell = rep[inside], sd[inside], (row * W + col)[inside]
    order = np.argsort(cell, kind="stable")
    rep, sd, cell = rep[order], sd[order], cell[order]
    cells, first = np.unique(cell, return_index=True)
    s_u, s_v, s_l = eu[rep], ev[rep], el[rep]
    log(f"raster {W} x {H} at {CELL:.0f} m; {len(rep)} cost samples in {len(cells)} street cells")

    # Off-street spread: every offset within REACH, with its length.
    r = int(REACH // CELL)
    offsets = [(dy, dx, math.hypot(dy, dx) * CELL) for dy in range(-r, r + 1) for dx in range(-r, r + 1)
               if 0 < math.hypot(dy, dx) * CELL <= REACH]

    def to_raster(cost):
        """Node costs (m) -> minutes grid (NoData beyond 15 minutes / outside the area)."""
        s = np.minimum(cost[s_u] + sd, cost[s_v] + s_l - sd)
        base = np.full(H * W, np.inf, dtype=np.float32)
        base[cells] = np.minimum.reduceat(s, first)
        base = base.reshape(H, W)
        best = base.copy()
        for dy, dx, dist in offsets:
            ys, yd = (slice(dy, None), slice(None, -dy or None)) if dy >= 0 else (slice(None, dy), slice(-dy, None))
            xs_, xd = (slice(dx, None), slice(None, -dx or None)) if dx >= 0 else (slice(None, dx), slice(-dx, None))
            np.minimum(best[yd, xd], base[ys, xs_] + dist, out=best[yd, xd])
        minutes = best / SPEED
        return np.where(area & (minutes <= MAX_MIN), minutes, NODATA).astype(np.float32)

    def write(code, grid):
        path = os.path.join(OUT, f"sure_{code}.tif")
        tmp = path + ".part.tif"
        ds = gdal.GetDriverByName("GTiff").Create(tmp, W, H, 1, gdal.GDT_Float32,
                                                  ["COMPRESS=DEFLATE", "PREDICTOR=3", "TILED=YES"])
        ds.SetGeoTransform((x0, CELL, 0, y0, 0, -CELL))
        ds.SetProjection(area_ds.GetProjection())
        b = ds.GetRasterBand(1)
        b.SetNoDataValue(NODATA)
        b.WriteArray(grid)
        ds.BuildOverviews("NEAREST", [2, 4, 8, 16])
        ds = None
        os.replace(tmp, path)

    # One Dijkstra per subcategory, from a virtual source joined to all of its services.
    node_cost = {}
    gaps = {}   # code -> Uint16 bit mask per populated 100 m cell, for the web page's gap layer
    for kod, cat in cats:
        if not links[kod]:
            log(f"{kod}: no services, skipped")
            continue
        src = graph.addVertex(QgsPointXY(-1.0, -1.0 - len(node_cost)))  # off-map; only outgoing edges
        for vi, d in links[kod]:
            graph.addEdge(src, vi, [d])
        _, cost = QgsGraphAnalyzer.dijkstra(graph, src, 0)
        c = np.array(cost[:nv], dtype=np.float64)
        c[~np.isfinite(c) | (c < 0) | (c > 1e300)] = np.inf
        node_cost[kod] = c
        grid = to_raster(c)
        write(kod, grid)
        gaps[kod] = gap_mask(grid, area100)
        log(f"{cat}/{kod}: {len(links[kod])} access points, {np.isfinite(c).mean() * 100:.1f}% of nodes reached, "
            f"{(grid >= 0).sum() * CELL * CELL / 1e6:.0f} km2 within {MAX_MIN:.0f} min")

    for cat in dict.fromkeys(c for _, c in cats):
        subs = [node_cost[s] for s, c in cats if c == cat and s in node_cost]
        node_cost[cat] = np.minimum.reduce(subs)
        grid = to_raster(node_cost[cat])
        write(cat, grid)
        gaps[cat] = gap_mask(grid, area100)
        log(f"{cat}: {(grid >= 0).sum() * CELL * CELL / 1e6:.0f} km2 within {MAX_MIN:.0f} min")

    export_web_data(vx, vy, eu, ev, x0, y0, W, H, node_cost, gaps, cats)
    log("done")
    # Standalone PyQGIS can segfault while tearing down (exitQgis / interpreter exit), even after `del` of every
    # layer. All output files are closed by now, so end the process directly instead.
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
