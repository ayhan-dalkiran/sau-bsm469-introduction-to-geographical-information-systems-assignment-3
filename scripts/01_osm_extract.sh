#!/usr/bin/env bash
# Step 1: cut Ankara out of the Geofabrik Turkey extract, and list the stops of the rail lines.
source "$(dirname "$0")/common.sh"
SECONDS=0

# smart strategy keeps multipolygons and boundaries whole even where they cross the bbox (district borders).
osmium extract -b "$BBOX" -s smart -S types=multipolygon,boundary --overwrite \
  -o "$WORK/ankara.osm.pbf" "$RAW/turkey-latest.osm.pbf"

# Rail lines are route relations: M1-M4 (route=subway), Ankaray (route=light_rail, ref A) and Başkentray
# (route=train, ref B1), one relation per direction. Their stop members are the platforms each line serves.
# Station tags alone cannot tell them apart: Kızılay is one station node for the metro and Ankaray, and
# station tags would add regional-only train stops to Başkentray.
osmium tags-filter -R --overwrite -o "$WORK/routes.osm.pbf" "$WORK/ankara.osm.pbf" r/route=train,subway,light_rail
osmium cat -f opl "$WORK/routes.osm.pbf" | python3 -I -c '
import re, sys
rows = set()
for line in sys.stdin:
    if not line.startswith("r"):
        continue
    tags = dict(kv.split("=", 1) for kv in re.search(r" T(\S*)", line).group(1).split(",") if "=" in kv)
    for node in re.findall(r"n(\d+)@stop\b", line):
        rows.add((node, tags.get("route", ""), tags.get("ref", "")))
print("osm_id,route,ref")
print("\n".join(",".join(r) for r in sorted(rows)))
' > "$WORK/route_stops.csv"

count() { awk -F, -v r="$1" -v f="$2" 'NR > 1 && $2 == r && (f == "" || $3 == f)' "$WORK/route_stops.csv" | wc -l; }
for want in "subway:" "light_rail:A" "train:B1"; do
  [ "$(count "${want%%:*}" "${want#*:}")" -gt 0 ] || { echo "no stops for route $want" >&2; exit 1; }
done
echo "ankara.osm.pbf: $(du -h "$WORK/ankara.osm.pbf" | cut -f1); route stops: metro $(count subway ""), Ankaray $(count light_rail A), Başkentray $(count train B1) (${SECONDS}s)"
