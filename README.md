# Ankara: walking time to everyday services

BSM469 Introduction to Geographical Information Systems (Sakarya University, Prof. Dr. Nejat Yumuşak), assignment 3.

For every place in the populated part of Ankara's nine central districts, how many minutes is it on foot, along
the street network, to the nearest service of each kind: bus stop, metro, pharmacy, school, park …?
The web map shows one heatmap per category in three bands, 0–5, 5–10 and 10–15 minutes; anything further is
left uncoloured. Clicking a point lists the walking time to every subcategory. A table gives the share of each
district's population within 5, 10 and 15 minutes. The "Yeni hizmet ekle" tool lets you place hypothetical
services on the map and see at once where walking times drop and how many more people come within 5, 10 and
15 minutes (computed in the browser; nothing is written to the database).

Stack, as taught in the course: **QGIS 3.34 (PyQGIS, network analysis) · PostgreSQL 16 / PostGIS 3.5 ·
GeoServer 2.26 (WMS, WFS, SLD) · OpenLayers 10.2**.

## Data

| Data | Source | Used for |
|---|---|---|
| `data/raw/turkey-latest.osm.pbf` | OpenStreetMap, Geofabrik extract of 2026-12-09 | streets, services, district borders, rail routes |
| `data/raw/worldpop_tur_2025_100m.tif` | WorldPop 2025, constrained, 100 m | where people live (study area) and how many (population analysis). "Constrained" means people are placed only where satellite imagery detected buildings. |

## Pipeline

Run everything with `scripts/run_all.sh`, or from step N on with `scripts/run_all.sh N`. Each step can be re-run.
Generated files go to `data/work/`.

| Step | File | What it does |
|---|---|---|
| 1 | `scripts/01_osm_extract.sh` | Cuts Ankara out of the Turkey file (osmium, bbox 32.30–33.20 E, 39.55–40.20 N); lists the stops of the rail lines' route relations (M1–M4, Ankaray, Başkentray B1). |
| 2 | `scripts/02_osm_load.sh` | Loads OSM points, lines and areas into PostGIS schema `osm` with ogr2ogr (custom `config/osmconf.ini`: every tag the categories need is a column). |
| 3 | `sql/03_schema.sql` | Project tables with constraints and GIST indexes; the two-level category list with its OSM tag rules. |
| 4 | `sql/04_districts.sql` | The nine districts from OSM `admin_level=6` boundaries. |
| 5 | `scripts/05_study_area.py` | Study area = populated part of the districts: WorldPop summed to a 100 m grid, cells with ≥ 1 person, gaps up to ~300 m closed, holes < 1 km² filled. |
| 6 | `sql/06_network_services.sql` | Walkable street network (`yol_agi`) and the services (`hizmetler`) from the category rules. |
| 7 | `sql/07_basemap.sql` | Basemap tables (schema `altlik`, EPSG:3857): land use, green areas, water, buildings, roads, railways, place names. |
| 8 | `scripts/08_walk_times.py` | Network analysis in PyQGIS; one walking-time GeoTIFF per subcategory and per category. Also writes the static files of the what-if tool to `web/data/` (graph, node costs, population, gaps; see below). |
| 9 | `scripts/09_population.py` | Share of each district's population within 5 / 10 / 15 minutes of each category (`nufus_erisim`). |
| 10 | `scripts/10_geoserver.sh` | Rebuilds the GeoServer workspace `ankara15` over REST: PostGIS stores, vector layers, the basemap layer group, one coverage per raster, SLD styles (`sld/`); then pre-renders the tile cache (GeoWebCache). |
| – | `web/index.html`, `web/yeni_hizmet.js` | The OpenLayers web map (OpenLayers itself is in `web/lib/ol/`) and the what-if engine. Serve with `python3 -m http.server 8000 --bind 0.0.0.0 -d web`, open http://localhost:8000. |

## Method

- **CRS:** analysis in TUREF / TM33 (EPSG:5255, metres); the web map in EPSG:3857.
- **Walking speed:** 80 m/min (4.8 km/h), so 15 minutes = 1,200 m.
- **Network:** OSM ways people can walk on: footways, paths, steps, pedestrian streets and all roads except
  motorways. Ways with `foot=no` or `access=no` (unless foot is allowed) are left out. `access=private` stays in:
  in Ankara these are mostly the internal roads of gated housing estates, which their residents walk on.
  Pieces shorter than 2 km in total that do not connect to the main network are left out (`yol_agi.ana_ag`, set by step 8).
- **Services:** each subcategory has a rule over OSM tags (table `alt_kategoriler`). Rail lines are defined by their
  route relations, not station tags. Kızılay is one station node for both the metro and Ankaray, and station tags
  would add regional-only train stops to Başkentray. Areas (parks, schools, hospital campuses …) are reached at
  their edge: access points every 100 m along the boundary.
- **Shortest paths:** the graph is built once with `QgsVectorLayerDirector` + `QgsGraphBuilder`, every access point
  tied into it. For each subcategory, one virtual vertex is joined to all of its services. Each joining edge costs
  the service's straight-line distance to the street, so a service far from any street is penalised. One
  Dijkstra from that vertex gives every street node its distance to the *nearest* service. A common category is
  the minimum over its subcategories.
- **Raster:** along a street segment of length L, a point at distance d from end u costs min(c_u + d, c_v + L − d),
  sampled every 10 m into 25 m cells. Cells up to 80 m from a street get that street cell's value plus the
  straight distance to it. Over 15 minutes, unreachable or outside the study area: NoData.
- **Population:** each 100 m WorldPop cell's people are spread equally over its 16 cells of 25 m.
- **Service icons:** from zoom 14 on, every service is drawn with its subcategory's icon on a white disc (further
  out they stay small dots: there are 6,000+ bus stops); the same icons label the subcategory buttons, the click
  popup and the what-if list. Icons: [Maki](https://github.com/mapbox/maki) 8.2.0 by Mapbox, CC0 (public domain),
  kept in `web/lib/maki/`; `scripts/ikonlar.py` turns the 27 used ones (plus an ATM glyph drawn for this project,
  Maki has none) into `web/ikonlar.js`, so the page needs no extra requests.
- **Colour:** three bands of one blue hue, dark = near: 0–5 `#002c60`, 5–10 `#1460bc`, 10–15 minutes `#519ced`
  (`sld/yurume_suresi.sld`, `ColorMap type="intervals"`), shown at 82% opacity so street names stay readable.
  The light band is the lightest blue that still stands out on the basemap's forest green; the other two are
  spaced in OKLab so that, as seen on the map, neighbouring bands are 15.8 and 15.3 ΔE apart, above the 15 at
  which colours are reliably told apart (the first version, `#0e3d7e`/`#1b64be`, had 11.4 and 14.0). The bands match the population table: "within 5 minutes"
  means ≤ 5, so exactly 5.0 is in 0–5 and exactly 15.0 is still coloured. Checked with a palette validator in
  ordinal mode: monotone lightness, visible steps, one hue (4° spread), the lightest band at ≥ 2:1 against every basemap fill
  (2.56:1 on the ground colour, 2.11:1 on forest green). The basemap uses neutral greys only (water too), so
  nothing on it can be mistaken for the heatmap. Verified on rendered tiles: in five 256 × 256 WMS tiles aligned
  1:1 with the raster cells, all 327,680 pixels have their value's band colour; GetFeatureInfo at the cells
  nearest 5, 10 and 15 minutes, and a synthetic raster with the exact edge values, give the expected band.

## "Yeni hizmet ekle": what if we added a service here?

On the page, "Yeni hizmet ekle" opens a what-if mode: pick a subcategory, click the map to place hypothetical
services, drag them, delete them (right click or "sil"). The map shown (a subcategory or a whole category) is
recomputed with every placed point that belongs to it:

- **On the map:** the cells that move into a nearer band (or into 15 minutes at all) are drawn in their new
  band's colour and outlined. Those cells are first cut out of the heatmap tiles underneath (the heatmap has its
  own canvas for this), so a new 0–5 area has exactly the colour of an existing one; painting over the old colour
  stacked two see-through blues into a darker shade. A dashed line joins each point to the street point it is tied to.
- **In the panel:** per district and in total, how many more people are within 5, 10 and 15 minutes, with the
  district's share before → after (base: table `nufus_erisim`).
- **Gap layer ("Nüfus yoğunluğu" in the legend card):** the populated 25 m cells that are still over 15 minutes
  from the chosen map, coloured by their hectare's population density (1–25, 25–100, 100+ people/ha; an orange
  ramp, because it is a second sequential scale next to the blue one). They are exactly the cells the heatmap
  leaves empty, so they show where a new point would help most. It can be switched on with or without the what-if
  mode (it loads the same data); in the mode it updates with the placed points. The walking-time map has its own
  checkbox, so either layer can be shown alone; with the walking-time map hidden, the density layer shows every
  populated hectare (the full density map), with it shown only the gaps. All layer checkboxes are in the legend card in the map's corner; a map's colour scale shows while it is on.
- **No database writes:** the points live only in the page. "GeoJSON indir" saves them (WGS 84, with `alt_kod`,
  `kaynak = 'elle'` and the EPSG:5255 coordinates) so good locations can be added to `hizmetler` in QGIS on
  purpose, and then `scripts/run_all.sh 8` makes them part of the published maps.

**Method.** The stack has no shortest-path service, so the browser repeats step 8 in plain JavaScript
(`web/yeni_hizmet.js`) on the same graph:

1. Step 8 writes `web/data/` (plain little-endian files, ~12 MB loaded when the mode is first opened, plus
   1.3 MB node costs and 0.27 MB gaps per category, loaded when first needed): graph vertices as Float32 offsets
   from the raster grid's corner (< 8 mm change in any segment length), the undirected street segments (712,382),
   each code's node costs (Uint16 decimetres; over 1,200 m stored as "far", since such a node cannot colour any
   cell), the study-area/district grid, the population grid, and the gap masks (16 bits per populated hectare). QGIS
   numbers the graph's vertices differently on every run (the rasters are identical), so `manifest.json` carries
   a run version and the page fetches the binaries with `?v=<version>`: a cached file from an older run is never
   mixed with a new one.
2. A placed point is tied to the nearest street segment (a 100 m bucket index); the segment's ends start at
   off-street distance + d and + (L − d), and the segment is split at the point, as step 8's tie points do.
3. One multi-source Dijkstra (binary heap on typed arrays) from all placed points, stopped at 1,200 m. New node
   cost = min(published cost, new cost).
4. Step 8's raster method on a patch: within 1.28 km of each point, samples every 10 m into 25 m cells, the 80 m
   spread, the study-area mask, the 15-minute cut, once with the published and once with the new node costs.
   Cells further away cannot change and are not computed.
5. People: each hectare's WorldPop count spread over its 16 cells of 25 m, as in step 9.

The EPSG:5255 grid is drawn on the EPSG:3857 web map with an exact Transverse Mercator in the page (Krüger
series, identical to GDAL/PROJ to 1 nm), as one affine canvas transform per tile of cells (error < 1 m).

**Accuracy (JavaScript vs PyQGIS step 8).**

| Check | Result |
|---|---|
| Rebuild Ankaray (22 stops), Metro (92), Başkentray (48) in JS from their own points | node costs within 0.1 m of step 8 (decimetre storage + Float32 coordinates); no node reached by only one; raster cells in a different band: 0.004%, 0.001%, 0.003% |
| Rebuild Kütüphane (50, of which 23 areas) from its points only | 10.8% of cells in a different band, node costs up to 837 m apart: step 8 reaches an area at access points every 100 m along its boundary, the JS test only at the area's point. Placed points are points, so the tool is exact for them. |
| "Before" raster from the exported node costs vs the published GeoTIFFs (4 codes, 5 places) | mean difference 0.0003 min; 0–0.015% of cells in a different band. The rare differences (at most 0.12 min ≈ one 10 m sample step) come from samples lying on a cell edge, which the Float32 coordinates can put in the neighbouring cell. Before and after are computed the same way, so the gain is not affected. |

**Speed (headless Chromium).** Opening the mode loads the data in 0.15–0.20 s. Adding a point updates the map
and the table in 60–70 ms from the click (30–50 ms of computing); dragging recomputes live, ~15 ms per update.
Five points 37 km apart: 60–110 ms; all 92 metro stations at once: 190 ms (Node).

## Why the web map is fast

The page needs nothing from outside the machine: everything comes from this project's GeoServer and folder,
so it also works when the network is poor (e.g. in class).

- **Own basemap.** OSM's public tile server took 0.4–18 s per tile on this network. The basemap is now drawn by
  GeoServer from the same OSM data in PostGIS (step 7; styles `sld/altlik_*.sld`, layer group `ankara15:altlik`).
- **Tile cache.** GeoWebCache (built into GeoServer) keeps rendered tiles. Step 10 pre-renders the basemap for zoom
  9–15 and every heatmap for zoom 9–13; a cached tile comes back in ~3 ms instead of 0.3–0.6 s. Deeper zooms
  are cached the first time someone looks at them. The page reads the tiles over TMS.
- **What-if data only on demand:** the 12 MB of `web/data/` is fetched only when "Yeni hizmet ekle" is opened.
- **OpenLayers from the project folder** (`web/lib/ol/`), not a CDN.
- **Keep what was loaded:** each category's heatmap layer, service points and population table are fetched once;
  switching back costs no requests. Service coordinates are sent with 1 decimal (10 cm) to keep the GeoJSON small.
- **Click:** the popup opens at once (no double-click wait) and fills in ~0.3 s from one GetFeatureInfo over
  the 28 subcategory rasters.

Measured in headless Chromium (2026-12-15): first complete map 0.19–0.28 s; switching category 0.04–0.06 s
(0.01–0.02 s back to one already seen); click popup filled in 0.29–0.31 s; no request leaves the machine.

## First results (2026-12-13 run)

Study area: 1,327 km² of the districts' 4,143 km², holding 99.8% of their 5.32 million people (WorldPop 2025).
Network: 19,753 km of walkable ways in one connected piece (75 km of loose fragments left out).

Share of the nine districts' population within 5 / 10 / 15 minutes (table `nufus_erisim`, the web page per district):

| Category | 5 min | 10 min | 15 min |
|---|---|---|---|
| Ulaşım (any) | 68.6% | 85.0% | 90.5% |
| · Metro | 2.6% | 9.8% | 17.6% |
| Gıda (any) | 54.4% | 79.2% | 86.3% |
| Eğitim (any) | 63.7% | 83.9% | 89.0% |
| Sağlık (any) | 54.7% | 79.4% | 86.6% |
| · Eczane | 51.4% | 77.9% | 85.7% |
| Yeşil alan (any) | 78.1% | 88.3% | 91.2% |
| Spor (any) | 39.7% | 74.7% | 87.6% |
| Kültür / sosyal (any) | 9.6% | 28.6% | 47.1% |
| · Kütüphane | 2.6% | 8.7% | 16.3% |
| İbadet yeri | 63.5% | 86.5% | 92.1% |
| Günlük hizmetler (any) | 24.4% | 55.3% | 74.4% |

İbadet yeri became a category of its own on 2026-12-17 (it was a Kültür / sosyal subcategory; with it, Kültür
reached 66.5 / 87.7 / 92.4%). The other rows are unchanged by the re-run.

About 3.4% of people live in 100 m cells with no mapped street within 80 m, or more than 15 minutes from
everything (villages, the urban edge). They count as "not within" for every category, so no category reaches 100%.

## Data gaps (OSM coverage) — read before interpreting a map

The maps show the services that are in OpenStreetMap, not all services that exist. Known gaps:

- **Bus stops in Sincan, Pursaklar and Etimesgut:** 2.3, 4.1 and 5.9 stops per 10,000 people, against 12–16 in
  Çankaya, Yenimahalle, Altındağ and Mamak. Sincan's low bus score (65% within 15 minutes) is mostly missing data.
- **Family health centres (ASM):** about 105 named as such in OSM; Ankara has several hundred.
- **Kindergartens:** 93, far fewer than exist.
- **PTT:** in Ankara `amenity=post_office` is mostly cargo companies; 88 are PTT by name or operator.

Filling these in QGIS (below) and re-running is the project's data collection and update cycle.

## Updating the data in QGIS

The services table `hizmetler` is meant to be edited in QGIS (PostGIS connection: host `localhost`, port 5432,
user/password `gis`/`gis`; inside the dev container host `db`):

- **Add a missing service:** add a point, fill `alt_kod` (e.g. `eczane`; see `alt_kategoriler`) and `ad`. New rows
  get `kaynak = 'elle'` and survive every OSM refresh.
- **Remove a wrong one:** set `aktif = false`. This also survives refreshes.
- Then run `scripts/run_all.sh 8`: new rasters, population table, GeoServer layers and tile cache (~8 min).
  Reload the web page.

## Environment

The dev container (`.devcontainer/`) runs PostGIS (`db:5432`), GeoServer (`geoserver:8080`) and a workspace with
GDAL, QGIS 3.34, osmium and psql. From the host: `localhost:5432`, `localhost:8080`, web page on `localhost:8000`.

## License

The project's own code (scripts, SQL, styles, web page) is under the [MIT License](LICENSE). Third-party parts keep
their own licenses:

- **OpenLayers** (`web/lib/ol/`): BSD 2-Clause, see `web/lib/ol/LICENSE.md`.
- **Maki icons** (`web/lib/maki/`, also embedded in `web/ikonlar.js`): CC0 1.0, see `web/lib/maki/LICENSE.txt`.
- **`config/osmconf.ini`:** derived from GDAL's file of the same name (MIT, © the GDAL contributors).
- **Data** (not in the repository): © OpenStreetMap contributors, ODbL 1.0; WorldPop, CC BY 4.0. Maps and files made
  from them must credit both.
