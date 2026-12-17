#!/usr/bin/env python3
"""Step 9: share of each district's population within 5, 10 and 15 minutes' walk of every category.

People: WorldPop 2025 on the 100 m grid of step 5. Each 100 m cell's people are spread equally over its
16 cells of 25 m; a 25 m cell's people are "within t minutes" if its walking time (step 8) is <= t.
NoData (over 15 minutes, unreachable, or more than 80 m from any street) counts as not within.
The denominator is the district's population inside the study area (99.8% of all its people).
Result: table nufus_erisim (9 districts + 'Toplam', 28 subcategories + 9 categories).
"""
import os
import subprocess

import numpy as np
from osgeo import gdal

gdal.UseExceptions()

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(ROOT, "data", "work")
THRESHOLDS = (5, 10, 15)


def psql(sql, stdin=None):
    return subprocess.run(["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql], input=stdin,
                          check=True, capture_output=True, text=True).stdout.strip()


def main():
    pop = gdal.Open(os.path.join(WORK, "grid100_pop.tif")).ReadAsArray().astype("float64")
    district = gdal.Open(os.path.join(WORK, "grid100_area.tif")).ReadAsArray()
    pop[~np.isfinite(pop) | (pop < 0)] = 0
    pop[district == 0] = 0
    names = dict(r.split("|") for r in psql("SELECT id, ad FROM ilceler").splitlines())
    ids = sorted(int(i) for i in names)

    codes = [r.split("|") for r in psql(
        "SELECT kod, 'kategori', sira, 0 FROM kategoriler UNION ALL "
        "SELECT a.kod, 'alt', k.sira, a.sira FROM alt_kategoriler a JOIN kategoriler k ON k.kod = a.kategori_kod "
        "ORDER BY 3, 4").splitlines()]

    # Population per district (and in total) inside the study area.
    totals = {i: pop[district == i].sum() for i in ids}
    lines = []
    for kod, duzey, *_ in codes:
        path = os.path.join(WORK, "rasters", f"sure_{kod}.tif")
        if not os.path.exists(path):
            continue
        minutes = gdal.Open(path).ReadAsArray()
        h, w = pop.shape
        sub = minutes.reshape(h, 4, w, 4)
        # Share of each 100 m cell's 16 sub-cells within each threshold.
        within = {t: ((sub >= 0) & (sub <= t)).mean(axis=(1, 3)) * pop for t in THRESHOLDS}
        rows = {}
        for i in ids:
            m = district == i
            rows[names[str(i)]] = (totals[i], *(within[t][m].sum() for t in THRESHOLDS))
        tot = tuple(sum(r[k] for r in rows.values()) for k in range(4))
        rows["Toplam"] = tot
        for ilce, (n, n5, n10, n15) in rows.items():
            pct = [round(v / n * 100, 1) if n else 0 for v in (n5, n10, n15)]
            lines.append(f"{ilce},{kod},{duzey},{round(n)},{round(n5)},{round(n10)},{round(n15)},"
                         f"{pct[0]},{pct[1]},{pct[2]}")
        print(f"{kod:15s} Toplam: 5 dk {tot[1] / tot[0] * 100:5.1f}%  10 dk {tot[2] / tot[0] * 100:5.1f}%  "
              f"15 dk {tot[3] / tot[0] * 100:5.1f}%")

    psql("BEGIN; DELETE FROM nufus_erisim; "
         "COPY nufus_erisim (ilce, kod, duzey, nufus, nufus_5, nufus_10, nufus_15, oran_5, oran_10, oran_15) "
         "FROM STDIN WITH (FORMAT csv); COMMIT;", stdin="\n".join(lines) + "\n\\.\n")
    print(f"nufus_erisim: {len(lines)} rows")


if __name__ == "__main__":
    main()
