# Ankara: walking time to everyday services

BSM469 Introduction to Geographical Information Systems (Sakarya University, Prof. Dr. Nejat Yumuşak), assignment 3.

How many minutes is it on foot, along the street network, from any place in the populated part of Ankara's nine
central districts to the nearest bus stop, metro, pharmacy, school or park? The web map answers this for nine
categories and their 28 subcategories:

- a heatmap in three bands (0–5, 5–10 and 10–15 minutes; anything further is left uncoloured)
- several categories or subcategories chosen together: the time to the nearest service of any of them
- the walking time to every subcategory at a clicked point, and the route to the nearest service of each one within
  15 minutes
- the share of each district's population within 5, 10 and 15 minutes
- a population-density layer
- a search bar for districts, neighbourhoods, streets and services by name; Enter maps the walking time to just what it found
- the chosen categories, layers, opacities and the search are kept in the page address, so a link opens the same map, e.g.
  `?category=transport&sub=pharmacy,park&layers=walk,districts&opacity=walk:60` or `?search=atatürk&category=education`
- "Planla" (the switch at the bottom left, next to "İncele"): place hypothetical services and see in the population table how
  access would change (nothing is written to the database)

The maps show the services recorded in OpenStreetMap, not all that exist. Bus stops in Sincan, Pursaklar and
Etimesgut, family health centres and kindergartens are clearly under-mapped.

The method, results, accuracy checks and data gaps are in [docs/report-material.odt](docs/report-material.odt)
(in Turkish), the source material for the project report.

## Stack

QGIS 3.34 (PyQGIS) · PostgreSQL 16 / PostGIS 3.5 · GeoServer 2.26 · OpenLayers 10.2

The dev container (`.devcontainer/`) provides PostGIS, GeoServer and a workspace with QGIS, GDAL, osmium and psql.

| Service | Inside the container | From the host |
|---|---|---|
| PostGIS (database `ankara15`, user/password `gis`/`gis`) | `db:5432` | `localhost:5432` |
| GeoServer | `geoserver:8080` | `localhost:8080` |
| Web page | port 8000 | `localhost:8000` |

## Data

Neither file is in the repository and no script downloads them: put both in `data/raw/` before the first run.

| File | Source |
|---|---|
| `turkey-latest.osm.pbf` | OpenStreetMap, Geofabrik extract of 2026-12-09 (a newer extract changes the results) |
| `worldpop_tur_2025_100m.tif` | WorldPop 2025, constrained, 100 m |

## Running it

1. Build everything with `scripts/run_all.sh`. `scripts/run_all.sh N` starts from step N; the steps are the numbered
   files in `scripts/` and `sql/`.
2. Serve the page with `python3 -m http.server 8000 --bind 0.0.0.0 -d web` and open http://localhost:8000.

The page's code is in `web/js/`, one ES module per part of the page (`web/js/shared.js` lists them). After changing it
or `web/style.css`, run `python3 scripts/web_versions.py`: it gives `web/index.html` new cache versions, so browsers
load the new files. `node --test tests/` tests the walking-time engine (`web/js/engine.js`) against step 8's results.

Code, file, database and GeoServer names are in English; everything the page shows is in Turkish, and so are the
category and district names stored in the database.

## Updating the services

Edit the table `services` in QGIS, using the PostGIS connection above:

- **Add a missing service:** add a point and fill in `subcategory` (e.g. `pharmacy`; see the table `subcategories`)
  and `name`.
- **Remove a wrong one:** set `active = false`.

Both survive a refresh of the OSM data. Then run `scripts/run_all.sh 8` (about 8 minutes) and reload the page.

## License

The project's own code (scripts, SQL, styles, web page) is under the [MIT License](LICENSE). Third-party parts keep
their own licenses:

- **OpenLayers** (`web/lib/ol/`): BSD 2-Clause, see `web/lib/ol/LICENSE.md`.
- **Maki icons** (`web/lib/maki/`, also embedded in `web/js/icons.js`): CC0 1.0, see `web/lib/maki/LICENSE.txt`.
- **`config/osmconf.ini`:** derived from GDAL's file of the same name (MIT, © the GDAL contributors).
- **Data** (not in the repository): © OpenStreetMap contributors, ODbL 1.0; WorldPop, CC BY 4.0. Maps and files made
  from them must credit both.
