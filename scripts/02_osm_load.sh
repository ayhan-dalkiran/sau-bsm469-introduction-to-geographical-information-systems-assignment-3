#!/usr/bin/env bash
# Step 2: load the Ankara OSM extract into PostGIS (schema "osm", raw layers) with the ogr2ogr OSM driver.
source "$(dirname "$0")/common.sh"
SECONDS=0

# The raw schema is rebuilt from scratch every run (ogr2ogr -overwrite does not find tables in a non-public
# schema given with -lco SCHEMA). Nothing user-edited lives here: edits go to public.hizmetler.
psql_run -c "DROP SCHEMA IF EXISTS osm CASCADE; CREATE SCHEMA osm;"

# points: nodes with tags; lines: non-area ways; multipolygons: closed ways that are areas + multipolygon/boundary relations.
# No -nlt PROMOTE_TO_MULTI: points must stay Point.
ogr2ogr -f PostgreSQL "$PG_OGR" "$WORK/ankara.osm.pbf" points lines multipolygons \
  --config OSM_CONFIG_FILE "$ROOT/config/osmconf.ini" \
  -lco SCHEMA=osm -lco GEOMETRY_NAME=geom -lco FID=ogc_fid -lco SPATIAL_INDEX=GIST \
  -overwrite -progress

# Stops of the rail lines' route relations (from step 1).
psql_run <<SQL
CREATE TABLE osm.route_stops (osm_id bigint NOT NULL, route text NOT NULL, ref text);  -- ref is empty for some lines
CREATE INDEX ON osm.route_stops (osm_id);
\copy osm.route_stops FROM '$WORK/route_stops.csv' WITH (FORMAT csv, HEADER true)
ANALYZE osm.points; ANALYZE osm.lines; ANALYZE osm.multipolygons;
SQL

psql -c "SELECT 'points' AS layer, count(*) FROM osm.points UNION ALL SELECT 'lines', count(*) FROM osm.lines
         UNION ALL SELECT 'multipolygons', count(*) FROM osm.multipolygons
         UNION ALL SELECT 'route_stops ' || route || ' ' || coalesce(ref, '-'), count(*) FROM osm.route_stops GROUP BY route, ref;"
echo "step 2 done (${SECONDS}s)"
