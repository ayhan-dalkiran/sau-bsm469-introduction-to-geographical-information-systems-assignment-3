-- Step 7: basemap tables, drawn by GeoServer (layer group ankara15:basemap) and cached by GeoWebCache,
-- and the search index of the web page (view search_v).
-- The web map then needs no outside tile server: everything comes from this database.
-- Stored in EPSG:3857, the web map's CRS, so GeoServer draws them without reprojecting.
SET client_min_messages = warning;
DROP SCHEMA IF EXISTS basemap CASCADE;
CREATE SCHEMA basemap;

-- Land: the area of the OSM extract (BBOX in scripts/common.sh).
CREATE TABLE basemap.land AS
SELECT 1 AS id, ST_Transform(ST_MakeEnvelope(32.30, 39.55, 33.20, 40.20, 4326), 3857)::geometry(Polygon, 3857) AS geom;

-- Areas by class, from the biggest down (GeoServer draws them in this order within a class).
CREATE TABLE basemap.areas AS
SELECT row_number() OVER ()::integer AS id, kind, area_m2, geom FROM (
  SELECT CASE
           WHEN "natural" = 'water' OR water IS NOT NULL OR landuse IN ('reservoir', 'basin') THEN 'water'
           WHEN landuse = 'forest' OR "natural" IN ('wood', 'scrub') THEN 'forest'
           WHEN leisure IN ('park', 'garden', 'golf_course') OR landuse IN ('grass', 'recreation_ground', 'village_green', 'meadow')
                OR "natural" = 'grassland' THEN 'green'
           WHEN landuse = 'cemetery' OR amenity = 'grave_yard' THEN 'cemetery'
           WHEN aeroway = 'aerodrome' THEN 'airport'
           WHEN landuse IN ('industrial', 'railway') THEN 'industrial'
           WHEN landuse IN ('residential', 'commercial', 'retail') THEN 'residential'
           WHEN amenity IN ('university', 'college', 'school', 'hospital') THEN 'institution'
         END AS kind,
         ST_Area(ST_Transform(geom, 5255)) AS area_m2,
         ST_Multi(ST_Transform(geom, 3857))::geometry(MultiPolygon, 3857) AS geom
  FROM osm.multipolygons
  WHERE boundary IS NULL AND building IS NULL
) s
WHERE kind IS NOT NULL
ORDER BY area_m2 DESC;

CREATE TABLE basemap.buildings AS
SELECT row_number() OVER ()::integer AS id, ST_Multi(ST_Transform(geom, 3857))::geometry(MultiPolygon, 3857) AS geom
FROM osm.multipolygons WHERE building IS NOT NULL;

-- Roads by class; z drawn small to big so major roads lie on top.
CREATE TABLE basemap.roads AS
SELECT row_number() OVER (ORDER BY z)::integer AS id, kind, name, tunnel, z, geom FROM (
  SELECT CASE
           WHEN highway IN ('motorway', 'motorway_link', 'trunk', 'trunk_link') THEN 'motorway'
           WHEN highway IN ('primary', 'primary_link') THEN 'primary'
           WHEN highway IN ('secondary', 'secondary_link', 'tertiary', 'tertiary_link') THEN 'secondary'
           WHEN highway IN ('residential', 'unclassified', 'living_street', 'road') THEN 'street'
           WHEN highway IN ('service', 'track') THEN 'service'
           WHEN highway IN ('footway', 'path', 'pedestrian', 'steps', 'cycleway') THEN 'footway'
         END AS kind,
         name,
         coalesce(tunnel, 'no') NOT IN ('no', 'false', '0') AS tunnel,
         CASE WHEN highway LIKE 'motorway%' OR highway LIKE 'trunk%' THEN 5
              WHEN highway LIKE 'primary%' THEN 4 WHEN highway LIKE 'secondary%' OR highway LIKE 'tertiary%' THEN 3
              WHEN highway IN ('residential', 'unclassified', 'living_street', 'road') THEN 2 ELSE 1 END AS z,
         ST_Transform(geom, 3857)::geometry(LineString, 3857) AS geom
  FROM osm.lines WHERE highway IS NOT NULL
) s
WHERE kind IS NOT NULL;

CREATE TABLE basemap.railways AS
SELECT row_number() OVER ()::integer AS id,
       CASE WHEN railway = 'rail' THEN 'rail' ELSE 'urban_rail' END AS kind,
       coalesce(tunnel, 'no') NOT IN ('no', 'false', '0') AS tunnel,
       ST_Transform(geom, 3857)::geometry(LineString, 3857) AS geom
FROM osm.lines WHERE railway IN ('rail', 'light_rail', 'subway');

CREATE TABLE basemap.waterways AS
SELECT row_number() OVER ()::integer AS id, waterway AS kind, name,
       ST_Transform(geom, 3857)::geometry(LineString, 3857) AS geom
FROM osm.lines WHERE waterway IN ('river', 'stream', 'canal');

-- Place names. District names are drawn by the districts layer, so places named like a district are left out.
CREATE TABLE basemap.places AS
SELECT row_number() OVER ()::integer AS id, name, place AS kind, ST_Transform(geom, 3857)::geometry(Point, 3857) AS geom
FROM osm.points
WHERE place IN ('town', 'suburb', 'quarter', 'neighbourhood', 'village') AND name IS NOT NULL
  AND name NOT IN (SELECT name FROM districts);

-- Keys and spatial indexes (GeoServer needs a primary key for stable feature ids).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['land', 'areas', 'buildings', 'roads', 'railways', 'waterways', 'places'] LOOP
    EXECUTE format('ALTER TABLE basemap.%I ADD PRIMARY KEY (id)', t);
    EXECUTE format('CREATE INDEX ON basemap.%I USING GIST (geom)', t);
    EXECUTE format('ANALYZE basemap.%I', t);
  END LOOP;
END $$;
CREATE INDEX ON basemap.areas (kind);
CREATE INDEX ON basemap.roads (kind);

-- ---------------------------------------------------------------------------------------------------
-- Named streets for the page's search bar. OSM cuts a street into many segments, and the same name is used in many
-- neighbourhoods: segments of one name within 400 m (EPSG:3857, about 300 m on the ground) are one street.
CREATE TABLE basemap.streets AS
SELECT row_number() OVER ()::integer AS id, s.name, d.name AS district, s.bbox, s.geom FROM (
  SELECT name, ST_Envelope(ST_Collect(geom)) AS bbox,
         ST_ClosestPoint(ST_Collect(geom), ST_Centroid(ST_Collect(geom)))::geometry(Point, 3857) AS geom
  FROM (SELECT name, geom, ST_ClusterDBSCAN(geom, 400, 1) OVER (PARTITION BY name) AS cluster
        FROM basemap.roads WHERE name IS NOT NULL) r
  GROUP BY name, cluster) s
LEFT JOIN districts d ON ST_Intersects(d.geom, ST_Transform(s.geom, 5255));
ALTER TABLE basemap.streets ADD PRIMARY KEY (id);

-- Everything the search bar finds by name (categories aside: the page has those already). A view, so services edited
-- in QGIS are found at once. Every active service is in it, also those without a name: "park mamak" must show all of
-- them on the map. kind: district, place, street or service; subtype: a place's OSM place tag, a service's
-- subcategory. x, y and the box are EPSG:3857 metres; only districts and streets have a box. access: a service's
-- access points as "E N E N ..." in EPSG:5255, made as in step 8 (parks, schools ... are entered at their edge), for
-- the walking-time map of the search results.
CREATE VIEW search_v AS
SELECT 'district' AS kind, NULL::text AS subtype, name, NULL::text AS district,
       ST_X(ST_Centroid(g))::integer AS x, ST_Y(ST_Centroid(g))::integer AS y,
       ST_XMin(g)::integer AS x0, ST_YMin(g)::integer AS y0, ST_XMax(g)::integer AS x1, ST_YMax(g)::integer AS y1,
       NULL::text AS access
FROM (SELECT name, ST_Transform(geom, 3857) AS g FROM districts) d
UNION ALL
SELECT 'place', p.kind::text, p.name::text, d.name, ST_X(p.geom)::integer, ST_Y(p.geom)::integer, NULL, NULL, NULL, NULL, NULL
FROM basemap.places p LEFT JOIN districts d ON ST_Intersects(d.geom, ST_Transform(p.geom, 5255))
UNION ALL
SELECT 'street', NULL, name::text, district, ST_X(geom)::integer, ST_Y(geom)::integer,
       ST_XMin(bbox)::integer, ST_YMin(bbox)::integer, ST_XMax(bbox)::integer, ST_YMax(bbox)::integer, NULL
FROM basemap.streets
UNION ALL
SELECT 'service', s.subcategory, s.name, d.name, ST_X(s.g)::integer, ST_Y(s.g)::integer, NULL, NULL, NULL, NULL,
       (SELECT string_agg(round(ST_X(p.geom)::numeric, 1) || ' ' || round(ST_Y(p.geom)::numeric, 1), ' ')
        FROM ST_DumpPoints(CASE WHEN s.area_geom IS NULL THEN s.geom
             ELSE ST_Segmentize(ST_SimplifyPreserveTopology(ST_Boundary(s.area_geom), 10), 100) END) p)
FROM (SELECT subcategory, name, geom, area_geom, ST_Transform(geom, 3857) AS g FROM services WHERE active) s
LEFT JOIN districts d ON ST_Intersects(d.geom, s.geom);

SELECT 'areas' AS "table", count(*) FROM basemap.areas UNION ALL SELECT 'buildings', count(*) FROM basemap.buildings
UNION ALL SELECT 'roads', count(*) FROM basemap.roads UNION ALL SELECT 'railways', count(*) FROM basemap.railways
UNION ALL SELECT 'waterways', count(*) FROM basemap.waterways UNION ALL SELECT 'places', count(*) FROM basemap.places
UNION ALL SELECT 'search_v', count(*) FROM search_v;
