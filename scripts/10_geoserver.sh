#!/usr/bin/env bash
# Step 10: publish everything in GeoServer over its REST API. Re-running rebuilds the workspace from scratch.
#   PostGIS store "postgis": districts, study_area, services_v (WMS + WFS);
#                            population_access, subcategories_v, search_v (WFS, tables without geometry)
#   PostGIS store "basemap": the basemap tables of step 7, as the layer group "basemap"
#   One GeoTIFF store per walking-time raster: walk_time_<code> (WMS + GetFeatureInfo), style walk_time
# Layer titles are Turkish: GeoServer shows them to people, as the web page does.
source "$(dirname "$0")/common.sh"
SECONDS=0

# GeoServer runs in its own container and reaches PostGIS by the compose service name.
GS_PG_HOST="${GS_PG_HOST:-db}"
REST="$GS_URL/rest"

# curl wrapper: fail on any HTTP error and show GeoServer's message.
gs() {
  local method=$1 path=$2; shift 2
  local out code
  out=$(mktemp)
  code=$(curl -sS -o "$out" -w '%{http_code}' -u "$GS_AUTH" -X "$method" "$REST$path" "$@")
  if [ "$code" -ge 300 ]; then
    echo "GeoServer $method $path -> HTTP $code: $(head -c 400 "$out")" >&2
    rm -f "$out"; return 1
  fi
  rm -f "$out"
}
json() { gs "$1" "$2" -H 'Content-Type: application/json' -d "$3"; }

# 1. Workspace (deleted first, with everything in it).
if curl -sf -o /dev/null -u "$GS_AUTH" "$REST/workspaces/$GS_WS.json"; then
  gs DELETE "/workspaces/$GS_WS?recurse=true"
fi
json POST /namespaces "{\"namespace\":{\"prefix\":\"$GS_WS\",\"uri\":\"http://bsm469.sau/$GS_WS\"}}"
echo "workspace $GS_WS"

# 2. Styles.
for sld in "$ROOT"/sld/*.sld; do
  name=$(basename "$sld" .sld)
  json POST "/workspaces/$GS_WS/styles" "{\"style\":{\"name\":\"$name\",\"filename\":\"$name.sld\"}}"
  gs PUT "/workspaces/$GS_WS/styles/$name" -H 'Content-Type: application/vnd.ogc.sld+xml' --data-binary "@$sld"
done
echo "styles: $(ls "$ROOT"/sld/*.sld | wc -l)"

# 3. PostGIS stores (one per schema) and vector layers.
add_store() {  # store name, database schema
  json POST "/workspaces/$GS_WS/datastores" "{\"dataStore\":{\"name\":\"$1\",\"connectionParameters\":{\"entry\":[
    {\"@key\":\"dbtype\",\"\$\":\"postgis\"},{\"@key\":\"host\",\"\$\":\"$GS_PG_HOST\"},{\"@key\":\"port\",\"\$\":\"5432\"},
    {\"@key\":\"database\",\"\$\":\"$PGDATABASE\"},{\"@key\":\"user\",\"\$\":\"$PGUSER\"},{\"@key\":\"passwd\",\"\$\":\"$PGPASSWORD\"},
    {\"@key\":\"schema\",\"\$\":\"$2\"},{\"@key\":\"Expose primary keys\",\"\$\":\"true\"}]}}}"
}
add_store postgis public

publish_table() {  # name title [srs]
  json POST "/workspaces/$GS_WS/datastores/postgis/featuretypes" \
    "{\"featureType\":{\"name\":\"$1\",\"nativeName\":\"$1\",\"title\":\"$2\",\"srs\":\"${3:-EPSG:5255}\",\"projectionPolicy\":\"FORCE_DECLARED\"}}"
}
publish_table districts "İlçeler"
publish_table study_area "Çalışma alanı (nüfuslu kesim)"
publish_table services_v "Hizmetler"
publish_table population_access "Nüfusun yürüme erişimi (5/10/15 dk)" EPSG:4326
publish_table subcategories_v "Hizmet kategorileri" EPSG:4326
publish_table search_v "Arama dizini (ilçe, yer, sokak, hizmet adları)" EPSG:4326
set_style() { json PUT "/layers/$GS_WS:$1" "{\"layer\":{\"defaultStyle\":{\"name\":\"$GS_WS:$2\"}}}"; }  # layer, style
set_style districts districts
set_style study_area study_area
set_style services_v services
# Services go to the browser as GeoJSON: 1 decimal in EPSG:3857 (10 cm) is plenty and makes the file much smaller.
json PUT "/workspaces/$GS_WS/datastores/postgis/featuretypes/services_v" "{\"featureType\":{\"numDecimals\":1}}"
echo "vector layers: districts, study_area, services_v; tables: population_access, subcategories_v, search_v"

# 4. Basemap (step 7): one layer per table of schema basemap, combined into the layer group "basemap",
#    drawn in this order (bottom first).
add_store basemap basemap
declare -A title=([land]="Zemin" [areas]="Alanlar" [waterways]="Su hatları" [buildings]="Binalar" [roads]="Yollar"
                  [railways]="Demiryolları" [places]="Yer adları")
group_layers="" group_styles=""
for t in land areas waterways buildings roads railways places; do
  json POST "/workspaces/$GS_WS/datastores/basemap/featuretypes" \
    "{\"featureType\":{\"name\":\"basemap_$t\",\"nativeName\":\"$t\",\"title\":\"Altlık: ${title[$t]}\",\"srs\":\"EPSG:3857\"}}"
  set_style "basemap_$t" "basemap_$t"
  group_layers+="{\"@type\":\"layer\",\"name\":\"$GS_WS:basemap_$t\"},"
  group_styles+="{\"name\":\"$GS_WS:basemap_$t\"},"
done
read -r bx0 by0 bx1 by1 < <(psql -qAt -F' ' -c "SELECT ST_XMin(geom), ST_YMin(geom), ST_XMax(geom), ST_YMax(geom) FROM basemap.land")
json POST "/workspaces/$GS_WS/layergroups" "{\"layerGroup\":{\"name\":\"basemap\",\"title\":\"Altlık harita (OSM verisinden)\",
  \"mode\":\"SINGLE\",\"publishables\":{\"published\":[${group_layers%,}]},\"styles\":{\"style\":[${group_styles%,}]},
  \"bounds\":{\"minx\":$bx0,\"miny\":$by0,\"maxx\":$bx1,\"maxy\":$by1,\"crs\":\"EPSG:3857\"}}}"
echo "basemap: layer group $GS_WS:basemap (7 layers)"

# 5. Walking-time rasters: upload each GeoTIFF as its own store + coverage, styled with the ramp.
codes_sql="SELECT code, name FROM categories UNION ALL SELECT code, name FROM subcategories"
n=0
while IFS='|' read -r code name; do
  tif="$WORK/rasters/walk_time_$code.tif"
  [ -f "$tif" ] || { echo "missing $tif (run step 8)" >&2; exit 1; }
  gs PUT "/workspaces/$GS_WS/coveragestores/walk_time_$code/file.geotiff?coverageName=walk_time_$code" \
    -H 'Content-Type: image/tiff' --data-binary "@$tif"
  json PUT "/workspaces/$GS_WS/coveragestores/walk_time_$code/coverages/walk_time_$code" \
    "{\"coverage\":{\"title\":\"Yürüme süresi: $name\",\"enabled\":true}}"
  set_style "walk_time_$code" walk_time
  n=$((n + 1))
done < <(psql -qAt -c "$codes_sql")
echo "rasters: $n"

# 6. GeoWebCache: GeoServer made a tile layer for every layer above. Pre-render ("seed") the tiles the web
#    map asks for first, so it gets them from the cache (~3 ms) instead of rendering them (~0.3-0.6 s each).
#    Deeper zoom levels are cached the first time anyone looks at them.
seed() {  # layer, format, first zoom, last zoom, bounds "minx,miny,maxx,maxy" in EPSG:3857
  REST="$GS_URL/gwc/rest" json POST "/seed/$GS_WS:$1.json" "{\"seedRequest\":{\"name\":\"$GS_WS:$1\",
    \"bounds\":{\"coords\":{\"double\":[$5]}},\"srs\":{\"number\":900913},\"zoomStart\":$3,\"zoomStop\":$4,
    \"format\":\"$2\",\"type\":\"seed\",\"threadCount\":12}}"
  # wait until GeoWebCache reports no running task for this layer
  while curl -sf -u "$GS_AUTH" "$GS_URL/gwc/rest/seed/$GS_WS:$1.json" | grep -q '\[\['; do sleep 1; done
}
t=$SECONDS
seed basemap image/jpeg 9 15 "$bx0,$by0,$bx1,$by1"
echo "seeded basemap, zoom 9-15 ($((SECONDS - t))s)"
t=$SECONDS
sa=$(psql -qAt -F, -c "SELECT ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e) FROM (SELECT ST_Transform(ST_SetSRID(ST_Extent(geom), 5255), 3857) e FROM study_area) s")
while IFS='|' read -r code _; do seed "walk_time_$code" image/png 9 13 "$sa"; done < <(psql -qAt -c "$codes_sql")
echo "seeded $n heatmaps, zoom 9-13 ($((SECONDS - t))s)"

# 7. Smoke test: one WMS image and one WFS request must work.
curl -sf -o /dev/null "$GS_URL/$GS_WS/wms?service=WMS&version=1.1.1&request=GetMap&layers=$GS_WS:walk_time_transport&styles=&srs=EPSG:3857&bbox=3650000,4850000,3670000,4870000&width=256&height=256&format=image/png"
curl -sf "$GS_URL/$GS_WS/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=$GS_WS:population_access&count=1&outputFormat=application/json" | grep -q '"features"'
echo "step 10 done (${SECONDS}s): $GS_URL/web/ -> workspace $GS_WS"
