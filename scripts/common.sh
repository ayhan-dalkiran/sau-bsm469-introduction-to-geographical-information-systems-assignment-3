# Shared settings for every pipeline step. Source it: `source "$(dirname "$0")/common.sh"`.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RAW="$ROOT/data/raw"
WORK="$ROOT/data/work"
mkdir -p "$WORK"

# Area cut from the Turkey extract: a little wider than the nine central districts' populated land.
BBOX="32.30,39.55,33.20,40.20"

# PostGIS connection: the dev container sets PG* already (db:5432). Outside it, fall back to localhost.
export PGHOST="${PGHOST:-localhost}" PGPORT="${PGPORT:-5432}" PGUSER="${PGUSER:-gis}" PGPASSWORD="${PGPASSWORD:-gis}"
export PGDATABASE="${PGDATABASE:-ankara15}"
PG_OGR="PG:host=$PGHOST port=$PGPORT dbname=$PGDATABASE user=$PGUSER password=$PGPASSWORD"

# GeoServer: the container reaches it as geoserver:8080, the host as localhost:8080.
GS_URL="${GEOSERVER_URL:-http://localhost:8080/geoserver}"
GS_AUTH="admin:geoserver"
GS_WS="ankara15"

# PyQGIS without a display.
export QT_QPA_PLATFORM=offscreen

psql_run() { psql -v ON_ERROR_STOP=1 -q "$@"; }
