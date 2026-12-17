-- Step 7: basemap tables, drawn by GeoServer (layer group ankara15:altlik) and cached by GeoWebCache,
-- and the search index of the web page (view arama_v).
-- The web map then needs no outside tile server: everything comes from this database.
-- Stored in EPSG:3857, the web map's CRS, so GeoServer draws them without reprojecting.
SET client_min_messages = warning;
DROP SCHEMA IF EXISTS altlik CASCADE;
CREATE SCHEMA altlik;

-- Land: the area of the OSM extract.
CREATE TABLE altlik.zemin AS
SELECT 1 AS id, ST_Transform(ST_MakeEnvelope(32.30, 39.55, 33.20, 40.20, 4326), 3857)::geometry(Polygon, 3857) AS geom;

-- Areas by class, from the biggest down (GeoServer draws them in this order within a class).
CREATE TABLE altlik.alanlar AS
SELECT row_number() OVER ()::integer AS id, sinif, alan_m2, geom FROM (
  SELECT CASE
           WHEN "natural" = 'water' OR water IS NOT NULL OR landuse IN ('reservoir', 'basin') THEN 'su'
           WHEN landuse = 'forest' OR "natural" IN ('wood', 'scrub') THEN 'orman'
           WHEN leisure IN ('park', 'garden', 'golf_course') OR landuse IN ('grass', 'recreation_ground', 'village_green', 'meadow')
                OR "natural" = 'grassland' THEN 'yesil'
           WHEN landuse = 'cemetery' OR amenity = 'grave_yard' THEN 'mezarlik'
           WHEN aeroway = 'aerodrome' THEN 'havalimani'
           WHEN landuse IN ('industrial', 'railway') THEN 'sanayi'
           WHEN landuse IN ('residential', 'commercial', 'retail') THEN 'yerlesim'
           WHEN amenity IN ('university', 'college', 'school', 'hospital') THEN 'kurum'
         END AS sinif,
         ST_Area(ST_Transform(geom, 5255)) AS alan_m2,
         ST_Multi(ST_Transform(geom, 3857))::geometry(MultiPolygon, 3857) AS geom
  FROM osm.multipolygons
  WHERE boundary IS NULL AND building IS NULL
) s
WHERE sinif IS NOT NULL
ORDER BY alan_m2 DESC;

CREATE TABLE altlik.binalar AS
SELECT row_number() OVER ()::integer AS id, ST_Multi(ST_Transform(geom, 3857))::geometry(MultiPolygon, 3857) AS geom
FROM osm.multipolygons WHERE building IS NOT NULL;

-- Roads by class; z drawn small to big so major roads lie on top.
CREATE TABLE altlik.yollar AS
SELECT row_number() OVER (ORDER BY z)::integer AS id, sinif, ad, tunel, z, geom FROM (
  SELECT CASE
           WHEN highway IN ('motorway', 'motorway_link', 'trunk', 'trunk_link') THEN 'otoyol'
           WHEN highway IN ('primary', 'primary_link') THEN 'ana'
           WHEN highway IN ('secondary', 'secondary_link', 'tertiary', 'tertiary_link') THEN 'ara'
           WHEN highway IN ('residential', 'unclassified', 'living_street', 'road') THEN 'sokak'
           WHEN highway IN ('service', 'track') THEN 'servis'
           WHEN highway IN ('footway', 'path', 'pedestrian', 'steps', 'cycleway') THEN 'yaya'
         END AS sinif,
         name AS ad,
         coalesce(tunnel, 'no') NOT IN ('no', 'false', '0') AS tunel,
         CASE WHEN highway LIKE 'motorway%' OR highway LIKE 'trunk%' THEN 5
              WHEN highway LIKE 'primary%' THEN 4 WHEN highway LIKE 'secondary%' OR highway LIKE 'tertiary%' THEN 3
              WHEN highway IN ('residential', 'unclassified', 'living_street', 'road') THEN 2 ELSE 1 END AS z,
         ST_Transform(geom, 3857)::geometry(LineString, 3857) AS geom
  FROM osm.lines WHERE highway IS NOT NULL
) s
WHERE sinif IS NOT NULL;

CREATE TABLE altlik.demiryollari AS
SELECT row_number() OVER ()::integer AS id,
       CASE WHEN railway = 'rail' THEN 'tren' ELSE 'raylı' END AS sinif,
       coalesce(tunnel, 'no') NOT IN ('no', 'false', '0') AS tunel,
       ST_Transform(geom, 3857)::geometry(LineString, 3857) AS geom
FROM osm.lines WHERE railway IN ('rail', 'light_rail', 'subway');

CREATE TABLE altlik.su_hatlari AS
SELECT row_number() OVER ()::integer AS id, waterway AS sinif, name AS ad,
       ST_Transform(geom, 3857)::geometry(LineString, 3857) AS geom
FROM osm.lines WHERE waterway IN ('river', 'stream', 'canal');

-- Place names. District names are drawn by the ilceler layer, so places named like a district are left out.
CREATE TABLE altlik.yerler AS
SELECT row_number() OVER ()::integer AS id, name AS ad, place AS sinif, ST_Transform(geom, 3857)::geometry(Point, 3857) AS geom
FROM osm.points
WHERE place IN ('town', 'suburb', 'quarter', 'neighbourhood', 'village') AND name IS NOT NULL
  AND name NOT IN (SELECT ad FROM ilceler);

-- Keys and spatial indexes (GeoServer needs a primary key for stable feature ids).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['zemin', 'alanlar', 'binalar', 'yollar', 'demiryollari', 'su_hatlari', 'yerler'] LOOP
    EXECUTE format('ALTER TABLE altlik.%I ADD PRIMARY KEY (id)', t);
    EXECUTE format('CREATE INDEX ON altlik.%I USING GIST (geom)', t);
    EXECUTE format('ANALYZE altlik.%I', t);
  END LOOP;
END $$;
CREATE INDEX ON altlik.alanlar (sinif);
CREATE INDEX ON altlik.yollar (sinif);

-- search index: begin
-- Named streets for the page's search bar. OSM cuts a street into many segments, and the same name is used in many
-- neighbourhoods: segments of one name within 400 m (EPSG:3857, about 300 m on the ground) are one street.
CREATE TABLE altlik.sokaklar AS
SELECT row_number() OVER ()::integer AS id, s.ad, i.ad AS ilce, s.kutu, s.geom FROM (
  SELECT ad, ST_Envelope(ST_Collect(geom)) AS kutu,
         ST_ClosestPoint(ST_Collect(geom), ST_Centroid(ST_Collect(geom)))::geometry(Point, 3857) AS geom
  FROM (SELECT ad, geom, ST_ClusterDBSCAN(geom, 400, 1) OVER (PARTITION BY ad) AS kume
        FROM altlik.yollar WHERE ad IS NOT NULL) y
  GROUP BY ad, kume) s
LEFT JOIN ilceler i ON ST_Intersects(i.geom, ST_Transform(s.geom, 5255));
ALTER TABLE altlik.sokaklar ADD PRIMARY KEY (id);

-- Everything the search bar finds by name (categories aside: the page has those already). A view, so services edited
-- in QGIS are found at once. Every active service is in it, also those without a name: "park mamak" must show all of
-- them on the map. x, y and the box are EPSG:3857 metres; only districts and streets have a box. giris: a service's
-- access points as "E N E N ..." in EPSG:5255, made as in step 8 (parks, schools ... are entered at their edge), for the
-- walking-time map of the search results.
CREATE VIEW arama_v AS
SELECT 'ilce' AS tur, NULL::text AS alt, ad, NULL::text AS ilce,
       ST_X(ST_Centroid(g))::integer AS x, ST_Y(ST_Centroid(g))::integer AS y,
       ST_XMin(g)::integer AS x0, ST_YMin(g)::integer AS y0, ST_XMax(g)::integer AS x1, ST_YMax(g)::integer AS y1, NULL::text AS giris
FROM (SELECT ad, ST_Transform(geom, 3857) AS g FROM ilceler) d
UNION ALL
SELECT 'yer', y.sinif::text, y.ad::text, i.ad, ST_X(y.geom)::integer, ST_Y(y.geom)::integer, NULL, NULL, NULL, NULL, NULL
FROM altlik.yerler y LEFT JOIN ilceler i ON ST_Intersects(i.geom, ST_Transform(y.geom, 5255))
UNION ALL
SELECT 'sokak', NULL, ad::text, ilce, ST_X(geom)::integer, ST_Y(geom)::integer,
       ST_XMin(kutu)::integer, ST_YMin(kutu)::integer, ST_XMax(kutu)::integer, ST_YMax(kutu)::integer, NULL
FROM altlik.sokaklar
UNION ALL
SELECT 'hizmet', h.alt_kod, h.ad, i.ad, ST_X(h.g)::integer, ST_Y(h.g)::integer, NULL, NULL, NULL, NULL,
       (SELECT string_agg(round(ST_X(p.geom)::numeric, 1) || ' ' || round(ST_Y(p.geom)::numeric, 1), ' ')
        FROM ST_DumpPoints(CASE WHEN h.alan_geom IS NULL THEN h.geom
             ELSE ST_Segmentize(ST_SimplifyPreserveTopology(ST_Boundary(h.alan_geom), 10), 100) END) p)
FROM (SELECT alt_kod, ad, geom, alan_geom, ST_Transform(geom, 3857) AS g FROM hizmetler WHERE aktif) h
LEFT JOIN ilceler i ON ST_Intersects(i.geom, h.geom);
-- search index: end

SELECT 'alanlar' AS tablo, count(*) FROM altlik.alanlar UNION ALL SELECT 'binalar', count(*) FROM altlik.binalar
UNION ALL SELECT 'yollar', count(*) FROM altlik.yollar UNION ALL SELECT 'demiryollari', count(*) FROM altlik.demiryollari
UNION ALL SELECT 'su_hatlari', count(*) FROM altlik.su_hatlari UNION ALL SELECT 'yerler', count(*) FROM altlik.yerler
UNION ALL SELECT 'arama_v', count(*) FROM arama_v;
