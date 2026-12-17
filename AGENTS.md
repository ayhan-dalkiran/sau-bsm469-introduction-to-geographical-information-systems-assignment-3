# AGENTS.md

Notes for AI coding agents working in this folder. README.md describes the method, data, results and accuracy in
full; this file holds the rules, the layout and the traps you need before you change anything.

## What this is

BSM469 (Introduction to GIS, Sakarya University) assignment 3, due about **2026-12-20**: walking time from every
place in Ankara's nine central districts to the nearest everyday service, as a web map.

- A pipeline (`scripts/run_all.sh`) builds one walking-time raster per subcategory and per category.
  - Input: OpenStreetMap (Geofabrik Turkey extract) and WorldPop 2025 population.
  - Tools: PostGIS and PyQGIS.
- GeoServer publishes the rasters as tiles.
- `web/index.html` shows them with OpenLayers:
  - three time bands (0–5, 5–10, 10–15 min; beyond 15 min stays uncoloured)
  - a population-share table per district
  - a click popup with the walking time to every subcategory
  - a browser-side what-if tool, "Yeni hizmet ekle"
  - a population-density layer

Status (2026-12-17): the pipeline and the page are done and verified. Still open, and to be mentioned rather than
started unasked: the QGIS project for the report's maps, the Turkish report, the presentation. Greedy
"best location" suggestions in the what-if tool were never started: ask the user first.

`NEW_SESSION_PROMPT.md`, if it reappears, is obsolete: ignore it.

## Hard rules

- **Use only the course stack**:
  - QGIS 3.34 (PyQGIS)
  - PostgreSQL 16 / PostGIS 3.5
  - GeoServer 2.26 (WMS, WFS, SLD, GeoWebCache)
  - OpenLayers 10.2.1, kept locally in `web/lib/ol/`

  **Ask the user before adding anything else.** That includes pgRouting, GeoServer extensions (such as WPS),
  Python packages not already in the container, JavaScript libraries other than OpenLayers, and new server
  processes. The Maki icons in `web/lib/maki/` are static CC0 SVG files, not a library.
- **The page makes no requests outside the machine.** No CDNs, no external tile servers or fonts. Check this in
  every browser test.
- **Nothing the user places in the what-if tool is written to the database.** It stays in the page; "GeoJSON indir"
  is the only export.
- **Git:** the folder is a git repository (branch `main`, SHA-256 object format, no remote). Commit only when the
  user asks, and don't add a remote or push unless asked. Never commit what `.gitignore` leaves out (see Git below).
- **Language:** Turkish on the web page (labels, notes, number format `tr-TR`). English in code comments, scripts,
  README and this file.
- **Shell:**
  - Use `set -euo pipefail` (`scripts/common.sh` sets it).
  - Stop processes by PID or task id, never `pkill -f <pattern>` (the pattern matches your own command line).
  - Stop only processes you started.
- **Network:** overpass-api.de bans this network, so use the Geofabrik extract in `data/raw/` and don't switch to
  other Overpass mirrors. The connection drops often. Give every download resume and retry: write to `.part`, then
  rename.
- **Confirm before long rebuilds that change results** (category lists, colours, study area). The user has
  confirmed the current choices; don't reopen them.

## Environment

Dev container (`.devcontainer/`, compose project `ankara15`):

| Service | Inside the container | From the host |
|---|---|---|
| PostGIS (db `ankara15`, user/password `gis`/`gis`) | `db:5432` | `localhost:5432` |
| GeoServer (`admin`/`geoserver`, workspace `ankara15`) | `http://geoserver:8080/geoserver` | `http://localhost:8080/geoserver` |
| Web page | `python3 -m http.server 8000 --bind 0.0.0.0 -d web` | `http://localhost:8000` |

The page calls GeoServer at `localhost:8080`, so it works in the host's browser. A headless browser inside the
container must reroute `localhost:8080` to `geoserver:8080` (see Verification). PG* variables are set in the
container; `scripts/common.sh` falls back to localhost.

After a container rebuild, headless Chromium needs:
`sudo apt-get install libatk1.0-0 libatk-bridge2.0-0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libasound2t64 libatspi2.0-0`.

## Layout

```
scripts/run_all.sh [N]     whole pipeline, or from step N on (steps 1-10, about 8 min from step 8)
scripts/common.sh          shared settings: paths, bbox, PG/GeoServer connection, psql_run
scripts/01..10_*           steps (sh, sql in sql/, PyQGIS in 05/08/09)
scripts/ikonlar.py         subcategory -> Maki icon map; writes web/ikonlar.js (not part of run_all)
sql/03_schema.sql          tables + the two-level category list with OSM tag rules (upserted on re-run)
sld/                       GeoServer styles; yurume_suresi.sld = the three walking-time bands
config/osmconf.ini         which OSM tags ogr2ogr loads as columns
data/raw/                  Turkey OSM extract + WorldPop (700 MB, never delete, not in git)
data/work/                 intermediate files, rasters/sure_<kod>.tif (rebuilt by the pipeline, not in git)
web/index.html             the whole page (CSS, markup, JS)
web/yeni_hizmet.js         what-if engine: TM projection, Dijkstra, raster patch (UMD: browser and Node)
web/data/                  static what-if data written by step 8 (manifest.json + binaries, about 67 MB, not in git)
web/lib/ol, web/lib/maki   vendored OpenLayers and icons
LICENSE                    MIT, for the project's own code; README lists the third-party licenses
docs/                      the assignment PDF (not in git)
Webcbs.rar                 the instructor's reference demo (Ankara assembly areas), not in git: don't copy its topic
```

## Git

Tracked: scripts, SQL, styles, config, the dev container, the page and its vendored libraries (`web/lib/`).

Not tracked (`.gitignore`), so git can't restore these:

| Path | Where it comes from |
|---|---|
| `data/raw/` | downloaded by hand: `turkey-latest.osm.pbf` (Geofabrik extract of 2026-12-09) and `worldpop_tur_2025_100m.tif` (WorldPop). No script fetches them, and a newer extract changes the results. |
| `data/work/`, `web/data/` | written by the pipeline. `web/data/` is rewritten as a whole on each step 8 run. |
| `docs/OdevDosyasi-*.pdf`, `Webcbs.rar` | the instructor's course material |

- The database is not in git either. Services edited in QGIS (`hizmetler`, `kaynak = 'elle'` or `aktif = false`) exist
  only in the `pgdata` Docker volume.
- A fresh clone needs the two files in `data/raw/`, then a full `scripts/run_all.sh`, before the page shows any
  results.
- The user's git config sets `color.diff=always`: pass `--no-color` when you parse or save a diff.

## What to re-run after a change

| You changed | Run |
|---|---|
| Services edited in QGIS (table `hizmetler`) | `scripts/run_all.sh 8` |
| Category grouping or names in `sql/03_schema.sql` | `psql_run -f sql/03_schema.sql`, then `scripts/run_all.sh 8` |
| A subcategory's OSM rule (`kural`) | `psql_run -f sql/03_schema.sql`, then `scripts/run_all.sh 6` |
| Any SLD (even a comment) | `scripts/run_all.sh 10`: a style PUT truncates the GeoWebCache tiles |
| Icon mapping | `python3 scripts/ikonlar.py` |
| Only `web/` files | nothing; reload the page with Ctrl+Shift+R |

Run long steps in the background and redirect their output to a log file. Step 8 (PyQGIS) takes about 4.7 min and
step 10 (GeoServer rebuild and tile seeding) about 3.3 min.

## Conventions and facts the code relies on

- **CRS:** analysis in EPSG:5255 (TUREF / TM33). The page converts to EPSG:3857 with its own exact Transverse
  Mercator in `yeni_hizmet.js` (matches gdaltransform to about 1e-9 m).
- **Grid:** 25 m cells, origin (433400, 4453000), 3284 × 4408; the population grid is 100 m (821 × 1102).
- **Walk model:** 80 m/min, so 15 min = 1,200 m along streets, plus up to 80 m off-street, sampled every 10 m along
  edges. A cell is "within t minutes" if its time is ≤ t; the SLD band edges (5.00001, 10.00001, 15.00001) follow
  this.
- **Categories come from the database.** The table `kategoriler` holds the categories and `alt_kategoriler` the
  subcategories; nothing is hard-coded in steps 8–10 or the page.
  - Category and subcategory codes share one namespace: rasters, layers and files are all named `sure_<kod>`.
    So a category can't reuse its subcategory's code: "İbadet yeri" is category `inanc` with subcategory
    `ibadet`.
  - A category with a single subcategory shows no "Tümü" chip on the page.
- **Colours:** the walking-time bands are `#002c60 #1460bc #519ced` at layer opacity 0.82. They are defined in
  `sld/yurume_suresi.sld` and repeated in `web/index.html` (`--bant-*`, `BANT_RENK`), so keep the two in step.
  - The density layer uses `#f66503 #a74304 #6b2801` (1–25, 25–100, 100+ people/ha).
  - Both palettes were checked with the dataviz skill's validator. Re-check any new colour against the basemap
    ground `#f3f2ef` and forest `#d7e0d1`.
- **web/data cache-busting:** `manifest.json` carries a `version` (build time); binaries are fetched as
  `<file>?v=<version>`. Step 8 numbers graph vertices differently on each run, so never mix files from two runs.
- **Page structure** (main functions in `web/index.html`):
  - `kategoriSec` / `guncelle`: category choice and state.
  - `sureGoster`: walking-time heatmap visibility.
  - `motorYukle`: loads web/data once, for the what-if tool or the density layer.
  - `yhHesapla`: what-if recompute.
  - `boslukCiz`: density layer. All populated cells when the walking-time map is off; only cells over 15 min when
    it is on.
  - `lejantGuncelle`: the legend card. It sits in the map's bottom-right corner and holds every layer checkbox.
- **OpenLayers canvas sharing:** layers with the same `className` are drawn onto one shared canvas. The heatmaps
  use `className: 'ol-layer sure-katmani'` so that `farkKes` (postrender, `destination-out`) can cut changed
  what-if cells out of them without erasing the basemap. Painting a 0.82-opacity colour over another stacks into a
  darker shade.
- **Basemap:** drawn by GeoServer from the same OSM data (schema `altlik`, layer group `ankara15:altlik`), cached as
  TMS tiles.

## Traps (each one cost time once)

- An XML comment containing `--` makes GeoServer reject the SLD with HTTP 400.
- WMS GetMap without `transparent=true` returns an opaque white background (ruins pixel checks).
- `grid100_area.tif` holds OSM relation ids (Int32), not 1–9; the web export renumbers districts 1–9.
- `QgsGraph.findVertex` is a linear search: use a KD-tree over vertex coordinates.
- The PostGIS image has GEOS 3.9: `ST_ConcaveHull` and large `ST_Buffer`/`ST_Union` are very slow. Do heavy
  geometry in PyQGIS (GEOS 3.12).
- The GDAL PG driver treats an integer primary key as FID and drops it: load through a staging table.
- `ogr2ogr -overwrite` with `-lco SCHEMA=` doesn't find existing tables, so step 2 drops schema `osm` first.
- Rail subcategories use the stops of OSM route relations (`osm.route_stops`): Kızılay is one station node for both
  metro and Ankaray, and station tags would add regional trains to Başkentray (= B1 route stops).
- Under-mapped OSM data (Sincan bus stops, family health centres, kindergartens, PTT) is a data gap, not a result.
  README lists them.
- In a CSS rule that sets `display`, the `hidden` attribute stops working: add `[hidden] { display: none; }`.

## Verification

There is no test suite in the repository. Use these checks, and report measured numbers, not expectations.

- **Browser test:** Playwright with headless Chromium, installed with npm in a scratch folder outside the
  project.
  - Route `http://localhost:8080/**` to `geoserver:8080`.
  - Record console errors, failed requests, HTTP ≥ 400 and any request not to `localhost:8000`/`:8080`, `data:`
    or `blob:`.
  - Take screenshots and look at them.
  - Run timing measurements alone, with nothing else running.
- **Reference timings** (2026-12-17):
  - first complete map about 0.2 s
  - category switch 0.01–0.08 s
  - click popup about 0.3 s
  - what-if data load about 0.2 s (12.3 MB)
  - adding a point 60–100 ms (compute 35–50 ms)
  - one drag recompute about 14 ms
- **Band colours:** compare WMS GetMap pixels (1:1 with raster cells, `transparent=true`) with the GeoTIFF values
  classified ≤ 5 / ≤ 10 / ≤ 15. The last check had 0 mismatches.
- **What-if accuracy:** the engine runs in Node too. Compare its rebuilt rasters with step 8's GeoTIFFs. Expect a
  mean difference of about 0.0003 min and band differences around 0.01% (README has the table).
- **Tile cache:** after step 10, a heatmap tile should come back as a cache HIT
  (`geowebcache-cache-result` header).
