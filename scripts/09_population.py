#!/usr/bin/env python3
"""Step 9: share of each district's population within 5, 10 and 15 minutes' walk of every category.

People: WorldPop 2025 on the 100 m grid of step 5. Each 100 m cell's people are spread equally over its
16 cells of 25 m; a 25 m cell's people are "within t minutes" if its walking time (step 8) is <= t.
NoData (over 15 minutes, unreachable, or more than 80 m from any street) counts as not within.
The denominator is the district's population inside the study area (99.8% of all its people).
Result: table population_access (9 districts + 'total', 28 subcategories + 9 categories).
"""
import os

import numpy as np
from osgeo import gdal

from common import WORK, psql

gdal.UseExceptions()

THRESHOLDS = (5, 10, 15)


def main():
    pop = gdal.Open(os.path.join(WORK, "grid100_pop.tif")).ReadAsArray().astype("float64")
    district = gdal.Open(os.path.join(WORK, "grid100_area.tif")).ReadAsArray()
    pop[~np.isfinite(pop) | (pop < 0)] = 0
    pop[district == 0] = 0
    names = {int(i): name for i, name in (r.split("|") for r in psql("SELECT id, name FROM districts").splitlines())}
    ids = sorted(names)

    codes = [r.split("|") for r in psql(
        "SELECT code, 'category', sort_order, 0 FROM categories UNION ALL "
        "SELECT sc.code, 'subcategory', c.sort_order, sc.sort_order FROM subcategories sc JOIN categories c ON c.code = sc.category "
        "ORDER BY 3, 4").splitlines()]

    # Population per district inside the study area.
    totals = {i: pop[district == i].sum() for i in ids}
    h, w = pop.shape
    lines = []
    for code, level, *_ in codes:
        path = os.path.join(WORK, "rasters", f"walk_time_{code}.tif")
        if not os.path.exists(path):
            continue
        sub = gdal.Open(path).ReadAsArray().reshape(h, 4, w, 4)
        # People of each 100 m cell within each threshold: its share of 16 sub-cells within it.
        within = {t: ((sub >= 0) & (sub <= t)).mean(axis=(1, 3)) * pop for t in THRESHOLDS}
        rows = {names[i]: (totals[i], *(within[t][district == i].sum() for t in THRESHOLDS)) for i in ids}
        total = tuple(sum(r[k] for r in rows.values()) for k in range(4))
        rows["total"] = total
        for name, (n, n5, n10, n15) in rows.items():
            share = [round(v / n * 100, 1) if n else 0 for v in (n5, n10, n15)]
            lines.append(f"{name},{code},{level},{round(n)},{round(n5)},{round(n10)},{round(n15)},"
                         f"{share[0]},{share[1]},{share[2]}")
        print(f"{code:20s} total: 5 min {total[1] / total[0] * 100:5.1f}%  10 min {total[2] / total[0] * 100:5.1f}%  "
              f"15 min {total[3] / total[0] * 100:5.1f}%")

    psql("BEGIN; DELETE FROM population_access; "
         "COPY population_access (district, code, level, population, population_5, population_10, population_15, "
         "share_5, share_10, share_15) FROM STDIN WITH (FORMAT csv); COMMIT;", stdin="\n".join(lines) + "\n\\.\n")
    print(f"population_access: {len(lines)} rows")


if __name__ == "__main__":
    main()
