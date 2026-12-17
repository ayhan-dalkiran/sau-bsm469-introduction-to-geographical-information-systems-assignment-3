FROM mcr.microsoft.com/devcontainers/base:ubuntu-24.04

# gdal-bin: ogr2ogr/gdalinfo (loading data into PostGIS, as in the course)
# postgresql-client: psql 16
# libarchive-tools: bsdtar, which can extract the course's .rar files
# qgis + python3-qgis: QGIS 3.34 LTR (course version); qgis_process runs Processing headless
# osmium-tool: cuts Ankara out of the Turkey OSM extract
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      gdal-bin postgresql-client libarchive-tools unzip python3 \
      qgis python3-qgis osmium-tool \
 && rm -rf /var/lib/apt/lists/*
ENV QT_QPA_PLATFORM=offscreen
