#!/usr/bin/env bash
# Run the whole pipeline, or from step N on:  scripts/run_all.sh [N]
#   After editing services in QGIS (table hizmetler):  scripts/run_all.sh 8
source "$(dirname "$0")/common.sh"
FROM="${1:-1}"
TOTAL=$SECONDS

step() {  # number, description, command...
  local n=$1 what=$2; shift 2
  [ "$n" -ge "$FROM" ] || return 0
  echo; echo "=== Step $n: $what"
  local t=$SECONDS
  "$@"
  echo "=== Step $n done in $((SECONDS - t))s"
}

step 1 "cut Ankara out of the Turkey OSM file"     "$ROOT/scripts/01_osm_extract.sh"
step 2 "load OSM into PostGIS (schema osm)"        "$ROOT/scripts/02_osm_load.sh"
step 3 "tables and categories"                     psql_run -f "$ROOT/sql/03_schema.sql"
step 4 "districts"                                 psql_run -f "$ROOT/sql/04_districts.sql"
step 5 "study area from WorldPop"                  python3 "$ROOT/scripts/05_study_area.py"
step 6 "walkable network and services"             psql_run -f "$ROOT/sql/06_network_services.sql"
step 7 "basemap tables"                            psql_run -f "$ROOT/sql/07_basemap.sql"
step 8 "walking-time rasters (PyQGIS)"             python3 "$ROOT/scripts/08_walk_times.py"
step 9 "population within 5/10/15 minutes"        python3 "$ROOT/scripts/09_population.py"
step 10 "publish in GeoServer, seed tile cache"    "$ROOT/scripts/10_geoserver.sh"

echo; echo "All done in $((SECONDS - TOTAL))s. Web page: python3 -m http.server 8000 --bind 0.0.0.0 -d web"
