-- Step 6: the walkable street network and the services, from the raw OSM layers (schema osm).
-- Both are clipped to the study area plus 2 km, so services just across its edge still count.

-- Clip polygons (one per district, simplified before buffering: GEOS 3.9 in this PostGIS is slow on detail).
CREATE TEMP TABLE clip AS
SELECT district_id, ST_Transform(ST_Buffer(ST_Simplify(geom, 50), 2000), 4326) AS geom FROM study_area;
CREATE INDEX ON clip USING GIST (geom);

-- ---------------------------------------------------------------------------------------------------
-- Walkable network. Excluded: motorways, roads under construction or only proposed, bus-only roads, race
-- tracks, and ways closed to people on foot (foot=no; access=no unless foot is allowed explicitly).
-- access=private stays in: in Ankara it is mostly the internal roads of gated housing estates, which their
-- residents do walk on. University campus roads are mostly untagged (open).
TRUNCATE walk_network RESTART IDENTITY;
INSERT INTO walk_network (osm_id, highway, name, geom)
SELECT DISTINCT ON (ST_AsBinary(ST_Normalize(g))) osm_id, highway, name, g
FROM (
  SELECT l.osm_id::bigint AS osm_id, l.highway, l.name, ST_Transform(l.geom, 5255) AS g
  FROM osm.lines l
  WHERE l.highway IN ('footway', 'path', 'pedestrian', 'steps', 'living_street', 'residential', 'service',
                      'unclassified', 'road', 'track', 'cycleway', 'corridor', 'elevator',
                      'tertiary', 'tertiary_link', 'secondary', 'secondary_link',
                      'primary', 'primary_link', 'trunk', 'trunk_link')
    AND coalesce(l.foot, '') <> 'no'
    AND NOT (coalesce(l.access, '') = 'no' AND coalesce(l.foot, '') NOT IN ('yes', 'designated', 'permissive'))
    AND EXISTS (SELECT 1 FROM clip c WHERE ST_Intersects(l.geom, c.geom))
) s
ORDER BY ST_AsBinary(ST_Normalize(g)), osm_id;   -- drops ways duplicated (also reversed) in OSM
ANALYZE walk_network;

-- ---------------------------------------------------------------------------------------------------
-- All tagged OSM objects in one view: nodes as points, areas (closed ways and multipolygons) with their
-- polygon and a point guaranteed to lie inside it. The subcategory rules (subcategories.rule) run on it.
CREATE OR REPLACE VIEW osm.objects AS
SELECT 'n'::char(1) AS osm_type, osm_id::bigint AS osm_id, name, highway, railway, public_transport, station, subway,
       light_rail, train, aerialway, amenity, shop, leisure, healthcare, atm, operator,
       geom AS point, NULL::geometry AS area
FROM osm.points
UNION ALL
SELECT CASE WHEN osm_id IS NOT NULL THEN 'r' ELSE 'w' END::char(1), coalesce(osm_id, osm_way_id)::bigint, name,
       highway, railway, public_transport, station, NULL, light_rail, NULL, aerialway, amenity, shop, leisure,
       healthcare, atm, operator, ST_PointOnSurface(geom), geom
FROM osm.multipolygons
WHERE boundary IS NULL;

-- ---------------------------------------------------------------------------------------------------
-- Refresh the OSM services. Rows added by hand (source = 'manual') are kept as they are; OSM services that
-- were switched off by hand (active = false) stay switched off.
CREATE TEMP TABLE switched_off AS
SELECT subcategory, osm_type, osm_id FROM services WHERE source = 'osm' AND NOT active;
DELETE FROM services WHERE source = 'osm';

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT code, rule FROM subcategories ORDER BY code LOOP
    EXECUTE format($f$
      INSERT INTO services (subcategory, name, source, osm_type, osm_id, geom, area_geom)
      SELECT %L, o.name, 'osm', o.osm_type, o.osm_id, ST_Transform(o.point, 5255),
             ST_Multi(ST_CollectionExtract(ST_Transform(o.area, 5255), 3))
      FROM osm.objects o
      WHERE (%s) AND EXISTS (SELECT 1 FROM clip c WHERE ST_Intersects(o.point, c.geom))$f$, r.code, r.rule);
  END LOOP;
END $$;

UPDATE services s SET active = false
FROM switched_off o
WHERE s.source = 'osm' AND (s.subcategory, s.osm_type, s.osm_id) = (o.subcategory, o.osm_type, o.osm_id);
ANALYZE services;

-- Services as the web map and QGIS see them: with category names.
CREATE OR REPLACE VIEW services_v AS
SELECT s.id, s.subcategory, sc.name AS subcategory_name, sc.category, c.name AS category_name, s.name, s.source,
       s.active, s.updated, s.geom
FROM services s JOIN subcategories sc ON sc.code = s.subcategory JOIN categories c ON c.code = sc.category;

-- The category tree with service counts: the web page builds its category chips from this (WFS).
CREATE OR REPLACE VIEW subcategories_v AS
SELECT sc.code, sc.name, sc.category, c.name AS category_name, c.sort_order AS category_order, sc.sort_order,
       sc.osm_tags, (SELECT count(*) FROM services s WHERE s.subcategory = sc.code AND s.active) AS service_count
FROM subcategories sc JOIN categories c ON c.code = sc.category;

-- Report.
SELECT (SELECT count(*) FROM walk_network) AS street_segments,
       (SELECT round((sum(ST_Length(geom)) / 1000)::numeric) FROM walk_network) AS street_km;
SELECT sc.category, sc.code, count(s.id) AS services, count(s.area_geom) AS areas,
       count(*) FILTER (WHERE s.source = 'manual') AS manual, count(*) FILTER (WHERE NOT s.active) AS switched_off
FROM subcategories sc JOIN categories c ON c.code = sc.category LEFT JOIN services s ON s.subcategory = sc.code
GROUP BY c.sort_order, sc.sort_order, sc.category, sc.code ORDER BY c.sort_order, sc.sort_order;
