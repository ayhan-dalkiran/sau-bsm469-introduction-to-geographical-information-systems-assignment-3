#!/usr/bin/env python3
"""Step 5: the study area = the populated part of the nine districts.

WorldPop 2025 (constrained: people are placed only where satellite imagery found buildings) is summed onto a
100 m grid in EPSG:5255. Cells with at least one person are "populated"; a morphological closing fills gaps
up to ~300 m (streets, squares, small parks) and holes under 1 km^2, and specks under 0.1 km^2 (isolated
farms) are dropped. The result is cut by the district boundaries.

Writes data/work/grid100_pop.tif (people per 100 m cell), data/work/grid100_area.tif (district id inside the
study area, 0 outside) and the table calisma_alani (one dissolved polygon per district).
"""
import os
import subprocess

import numpy as np
from osgeo import gdal
from scipy import ndimage

gdal.UseExceptions()

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, WORK = os.path.join(ROOT, "data", "raw"), os.path.join(ROOT, "data", "work")
PG = "PG:host={PGHOST} port={PGPORT} dbname={PGDATABASE} user={PGUSER} password={PGPASSWORD}".format(**os.environ)
CELL = 100.0
MIN_PEOPLE = 1.0          # people per 100 m cell to count as populated
CLOSE_RADIUS = 3          # cells (300 m)
MAX_HOLE = 100            # cells (1 km^2): smaller holes are filled
MIN_PATCH = 10            # cells (0.1 km^2): smaller patches are dropped


def psql(sql):
    return subprocess.run(["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql],
                          check=True, capture_output=True, text=True).stdout.strip()


def disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    return x * x + y * y <= r * r


def main():
    # Grid: the districts' extent in EPSG:5255, snapped outwards to 100 m, plus a 1 km margin.
    xmin, ymin, xmax, ymax = map(float, psql(
        "SELECT concat_ws(',', ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e)) "
        "FROM (SELECT ST_Extent(geom) e FROM ilceler) s").split(","))
    xmin, ymin = np.floor(xmin / CELL) * CELL - 1000, np.floor(ymin / CELL) * CELL - 1000
    xmax, ymax = np.ceil(xmax / CELL) * CELL + 1000, np.ceil(ymax / CELL) * CELL + 1000
    width, height = int((xmax - xmin) / CELL), int((ymax - ymin) / CELL)
    print(f"grid 100 m: {width} x {height}")

    # 1. Population: sum WorldPop cells into 100 m cells (area-weighted, so totals are kept).
    pop_path = os.path.join(WORK, "grid100_pop.tif")
    gdal.Warp(pop_path, os.path.join(RAW, "worldpop_tur_2025_100m.tif"), dstSRS="EPSG:5255",
              outputBounds=(xmin, ymin, xmax, ymax), xRes=CELL, yRes=CELL, resampleAlg="sum",
              dstNodata=0, outputType=gdal.GDT_Float32, creationOptions=["COMPRESS=DEFLATE", "TILED=YES"])
    pop = gdal.Open(pop_path).ReadAsArray().astype("float64")
    pop[~np.isfinite(pop) | (pop < 0)] = 0

    # 2. Districts, rasterised by their id (cell centre inside the polygon).
    drv = gdal.GetDriverByName("MEM")
    dist_ds = drv.Create("", width, height, 1, gdal.GDT_Int32)
    dist_ds.SetGeoTransform((xmin, CELL, 0, ymax, 0, -CELL))
    dist_ds.SetProjection(gdal.Open(pop_path).GetProjection())
    src = gdal.OpenEx(PG, gdal.OF_VECTOR)
    lyr = src.ExecuteSQL("SELECT id, geom FROM ilceler")
    gdal.RasterizeLayer(dist_ds, [1], lyr, options=["ATTRIBUTE=id"])
    src.ReleaseResultSet(lyr)
    district = dist_ds.ReadAsArray()

    # 3. Populated land, closed and cleaned.
    populated = pop >= MIN_PEOPLE
    pad = CLOSE_RADIUS + 1
    closed = ndimage.binary_closing(np.pad(populated, pad), structure=disk(CLOSE_RADIUS))[pad:-pad, pad:-pad]
    holes, n = ndimage.label(~closed)
    sizes = ndimage.sum(np.ones_like(holes), holes, index=np.arange(n + 1))
    border = set(np.unique(np.concatenate([holes[0], holes[-1], holes[:, 0], holes[:, -1]])))
    small = np.array([i > 0 and sizes[i] < MAX_HOLE and i not in border for i in range(n + 1)])
    area = closed | small[holes]
    patches, n = ndimage.label(area)
    sizes = ndimage.sum(np.ones_like(patches), patches, index=np.arange(n + 1))
    area &= (sizes >= MIN_PATCH)[patches]
    area &= district > 0

    area_ids = np.where(area, district, 0).astype("int32")
    area_path = os.path.join(WORK, "grid100_area.tif")
    out = gdal.GetDriverByName("GTiff").CreateCopy(area_path, dist_ds, options=["COMPRESS=DEFLATE"])
    out.GetRasterBand(1).WriteArray(area_ids)
    out.GetRasterBand(1).SetNoDataValue(0)
    out = None

    in_d = district > 0
    print(f"population in the nine districts: {pop[in_d].sum():,.0f}; inside the study area: "
          f"{pop[area].sum():,.0f} ({pop[area].sum() / pop[in_d].sum() * 100:.1f}%); "
          f"study area {area.sum() / 100:,.1f} km2 of {in_d.sum() / 100:,.1f} km2")

    # 4. Polygons: polygonise, then dissolve per district (GDAL's SQLite dialect uses QGIS-era GEOS, fast).
    gpkg = os.path.join(WORK, "study_area_cells.gpkg")
    subprocess.run(["gdal_polygonize.py", "-q", "-overwrite", area_path, "-b", "1", "-f", "GPKG", gpkg,
                    "cells", "ilce_id"], check=True)
    # GDAL's PostgreSQL driver takes an integer primary key as the feature id and drops it as an attribute,
    # so load into a staging table first.
    subprocess.run(["ogr2ogr", "-f", "PostgreSQL", PG, gpkg, "-dialect", "SQLite", "-sql",
                    "SELECT ilce_id, ST_Multi(ST_Union(geom)) AS geom FROM cells WHERE ilce_id > 0 GROUP BY ilce_id",
                    "-nln", "calisma_alani_yukle", "-overwrite", "-lco", "GEOMETRY_NAME=geom",
                    "-a_srs", "EPSG:5255", "-nlt", "MULTIPOLYGON"], check=True)
    psql("BEGIN; DELETE FROM calisma_alani; "
         "INSERT INTO calisma_alani (ilce_id, geom) SELECT ilce_id, geom FROM calisma_alani_yukle; "
         "DROP TABLE calisma_alani_yukle; COMMIT;")
    print(psql("SELECT string_agg(i.ad || ' ' || round((ST_Area(c.geom) / 1e6)::numeric, 1) || ' km2', ', ' ORDER BY i.ad) "
               "FROM calisma_alani c JOIN ilceler i ON i.id = c.ilce_id"))


if __name__ == "__main__":
    main()
