#!/usr/bin/env bash
# Step 10: publish everything in GeoServer over its REST API. Re-running rebuilds the workspace from scratch.
#   PostGIS store "postgis": ilceler, calisma_alani, hizmetler_v (WMS + WFS);
#                            nufus_erisim, alt_kategoriler_v, arama_v (WFS, tables without geometry)
#   One GeoTIFF store per walking-time raster: sure_<code> (WMS + GetFeatureInfo), style yurume_suresi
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
publish_table ilceler "İlçeler"
publish_table calisma_alani "Çalışma alanı (nüfuslu kesim)"
publish_table hizmetler_v "Hizmetler"
publish_table nufus_erisim "Nüfusun yürüme erişimi (5/10/15 dk)" EPSG:4326
publish_table alt_kategoriler_v "Hizmet kategorileri" EPSG:4326
publish_table arama_v "Arama dizini (ilçe, yer, sokak, hizmet adları)" EPSG:4326
json PUT "/layers/$GS_WS:ilceler" "{\"layer\":{\"defaultStyle\":{\"name\":\"$GS_WS:ilceler\"}}}"
json PUT "/layers/$GS_WS:calisma_alani" "{\"layer\":{\"defaultStyle\":{\"name\":\"$GS_WS:calisma_alani\"}}}"
json PUT "/layers/$GS_WS:hizmetler_v" "{\"layer\":{\"defaultStyle\":{\"name\":\"$GS_WS:hizmetler\"}}}"
# Services go to the browser as GeoJSON: 1 decimal in EPSG:3857 (10 cm) is plenty and makes the file much smaller.
json PUT "/workspaces/$GS_WS/datastores/postgis/featuretypes/hizmetler_v" "{\"featureType\":{\"numDecimals\":1}}"
echo "vector layers: ilceler, calisma_alani, hizmetler_v; tables: nufus_erisim, alt_kategoriler_v, arama_v"

# 4. Basemap (step 7): one layer per table of schema altlik, combined into the layer group "altlik".
add_store altlik altlik
group_layers="" group_styles=""
for t in zemin alanlar su_hatlari binalar yollar demiryollari yerler; do
  json POST "/workspaces/$GS_WS/datastores/altlik/featuretypes" \
    "{\"featureType\":{\"name\":\"altlik_$t\",\"nativeName\":\"$t\",\"title\":\"Altlık: $t\",\"srs\":\"EPSG:3857\"}}"
  json PUT "/layers/$GS_WS:altlik_$t" "{\"layer\":{\"defaultStyle\":{\"name\":\"$GS_WS:altlik_$t\"}}}"
  group_layers+="{\"@type\":\"layer\",\"name\":\"$GS_WS:altlik_$t\"},"
  group_styles+="{\"name\":\"$GS_WS:altlik_$t\"},"
done
read -r bx0 by0 bx1 by1 < <(psql -qAt -F' ' -c "SELECT ST_XMin(geom), ST_YMin(geom), ST_XMax(geom), ST_YMax(geom) FROM altlik.zemin")
json POST "/workspaces/$GS_WS/layergroups" "{\"layerGroup\":{\"name\":\"altlik\",\"title\":\"Altlık harita (OSM verisinden)\",
  \"mode\":\"SINGLE\",\"publishables\":{\"published\":[${group_layers%,}]},\"styles\":{\"style\":[${group_styles%,}]},
  \"bounds\":{\"minx\":$bx0,\"miny\":$by0,\"maxx\":$bx1,\"maxy\":$by1,\"crs\":\"EPSG:3857\"}}}"
echo "basemap: layer group $GS_WS:altlik (7 layers)"

# 5. Walking-time rasters: upload each GeoTIFF as its own store + coverage, styled with the ramp.
n=0
while IFS='|' read -r kod ad; do
  tif="$WORK/rasters/sure_$kod.tif"
  [ -f "$tif" ] || { echo "missing $tif (run step 8)" >&2; exit 1; }
  gs PUT "/workspaces/$GS_WS/coveragestores/sure_$kod/file.geotiff?coverageName=sure_$kod" \
    -H 'Content-Type: image/tiff' --data-binary "@$tif"
  json PUT "/workspaces/$GS_WS/coveragestores/sure_$kod/coverages/sure_$kod" \
    "{\"coverage\":{\"title\":\"Yürüme süresi: $ad\",\"enabled\":true}}"
  json PUT "/layers/$GS_WS:sure_$kod" "{\"layer\":{\"defaultStyle\":{\"name\":\"$GS_WS:yurume_suresi\"}}}"
  n=$((n + 1))
done < <(psql -qAt -c "SELECT kod, ad FROM kategoriler UNION ALL SELECT kod, ad FROM alt_kategoriler")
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
seed altlik image/jpeg 9 15 "$bx0,$by0,$bx1,$by1"
echo "seeded basemap, zoom 9-15 ($((SECONDS - t))s)"
t=$SECONDS
sa=$(psql -qAt -F, -c "SELECT ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e) FROM (SELECT ST_Transform(ST_SetSRID(ST_Extent(geom), 5255), 3857) e FROM calisma_alani) s")
while read -r kod; do seed "sure_$kod" image/png 9 13 "$sa"; done < <(psql -qAt -c "SELECT kod FROM kategoriler UNION ALL SELECT kod FROM alt_kategoriler")
echo "seeded $n heatmaps, zoom 9-13 ($((SECONDS - t))s)"

# 7. Smoke test: one WMS image and one WFS request must work.
curl -sf -o /dev/null "$GS_URL/$GS_WS/wms?service=WMS&version=1.1.1&request=GetMap&layers=$GS_WS:sure_ulasim&styles=&srs=EPSG:3857&bbox=3650000,4850000,3670000,4870000&width=256&height=256&format=image/png"
curl -sf "$GS_URL/$GS_WS/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=$GS_WS:nufus_erisim&count=1&outputFormat=application/json" | grep -q '"features"'
echo "step 10 done (${SECONDS}s): $GS_URL/web/ -> workspace $GS_WS"
