-- Step 6: the walkable street network and the services, from the raw OSM layers (schema osm).
-- Both are clipped to the study area plus 2 km, so services just across its edge still count.

-- Clip polygons (one per district, simplified before buffering: GEOS 3.9 in this PostGIS is slow on detail).
CREATE TEMP TABLE kesim AS
SELECT ilce_id, ST_Transform(ST_Buffer(ST_Simplify(geom, 50), 2000), 4326) AS geom FROM calisma_alani;
CREATE INDEX ON kesim USING GIST (geom);

-- ---------------------------------------------------------------------------------------------------
-- Walkable network. Excluded: motorways, roads under construction or only proposed, bus-only roads, race
-- tracks, and ways closed to people on foot (foot=no; access=no unless foot is allowed explicitly).
-- access=private stays in: in Ankara it is mostly the internal roads of gated housing estates, which their
-- residents do walk on. University campus roads are mostly untagged (open).
TRUNCATE yol_agi RESTART IDENTITY;
INSERT INTO yol_agi (osm_id, highway, ad, geom)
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
    AND EXISTS (SELECT 1 FROM kesim k WHERE ST_Intersects(l.geom, k.geom))
) s
ORDER BY ST_AsBinary(ST_Normalize(g)), osm_id;   -- drops ways duplicated (also reversed) in OSM
ANALYZE yol_agi;

-- ---------------------------------------------------------------------------------------------------
-- All tagged OSM objects in one view: nodes as points, areas (closed ways and multipolygons) with their
-- polygon and a point guaranteed to lie inside it. The subcategory rules (alt_kategoriler.kural) run on it.
CREATE OR REPLACE VIEW osm.nesneler AS
SELECT 'n'::char(1) AS osm_tip, osm_id::bigint AS osm_id, name, highway, railway, public_transport, station, subway,
       light_rail, train, aerialway, amenity, shop, leisure, healthcare, atm, operator,
       geom AS nokta, NULL::geometry AS alan
FROM osm.points
UNION ALL
SELECT CASE WHEN osm_id IS NOT NULL THEN 'r' ELSE 'w' END::char(1), coalesce(osm_id, osm_way_id)::bigint, name,
       highway, railway, public_transport, station, NULL, light_rail, NULL, aerialway, amenity, shop, leisure,
       healthcare, atm, operator, ST_PointOnSurface(geom), geom
FROM osm.multipolygons
WHERE boundary IS NULL;

-- ---------------------------------------------------------------------------------------------------
-- Refresh the OSM services. Rows added by hand (kaynak = 'elle') are kept as they are; OSM services that
-- were switched off by hand (aktif = false) stay switched off.
CREATE TEMP TABLE kapali AS SELECT alt_kod, osm_tip, osm_id FROM hizmetler WHERE kaynak = 'osm' AND NOT aktif;
DELETE FROM hizmetler WHERE kaynak = 'osm';

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT kod, kural FROM alt_kategoriler ORDER BY kod LOOP
    EXECUTE format($f$
      INSERT INTO hizmetler (alt_kod, ad, kaynak, osm_tip, osm_id, geom, alan_geom)
      SELECT %L, n.name, 'osm', n.osm_tip, n.osm_id, ST_Transform(n.nokta, 5255),
             ST_Multi(ST_CollectionExtract(ST_Transform(n.alan, 5255), 3))
      FROM osm.nesneler n
      WHERE (%s) AND EXISTS (SELECT 1 FROM kesim k WHERE ST_Intersects(n.nokta, k.geom))$f$, r.kod, r.kural);
  END LOOP;
END $$;

UPDATE hizmetler h SET aktif = false
FROM kapali k WHERE h.kaynak = 'osm' AND (h.alt_kod, h.osm_tip, h.osm_id) = (k.alt_kod, k.osm_tip, k.osm_id);
ANALYZE hizmetler;

-- Services as the web map and QGIS see them: with category names.
CREATE OR REPLACE VIEW hizmetler_v AS
SELECT h.id, h.alt_kod, a.ad AS alt_ad, a.kategori_kod, k.ad AS kategori_ad, h.ad, h.kaynak, h.aktif,
       h.guncelleme, h.geom
FROM hizmetler h JOIN alt_kategoriler a ON a.kod = h.alt_kod JOIN kategoriler k ON k.kod = a.kategori_kod;

-- The category tree with service counts: the web page builds its category picker from this (WFS).
CREATE OR REPLACE VIEW alt_kategoriler_v AS
SELECT a.kod, a.ad, a.kategori_kod, k.ad AS kategori_ad, k.sira AS kategori_sira, a.sira, a.osm_etiketi,
       (SELECT count(*) FROM hizmetler h WHERE h.alt_kod = a.kod AND h.aktif) AS hizmet_sayisi
FROM alt_kategoriler a JOIN kategoriler k ON k.kod = a.kategori_kod;

-- Report.
SELECT (SELECT count(*) FROM yol_agi) AS yol_parcasi,
       (SELECT round((sum(ST_Length(geom)) / 1000)::numeric) FROM yol_agi) AS yol_km;
SELECT a.kategori_kod, a.kod, count(h.id) AS hizmet, count(h.alan_geom) AS alan,
       count(*) FILTER (WHERE h.kaynak = 'elle') AS elle, count(*) FILTER (WHERE NOT h.aktif) AS kapali
FROM alt_kategoriler a JOIN kategoriler k ON k.kod = a.kategori_kod LEFT JOIN hizmetler h ON h.alt_kod = a.kod
GROUP BY k.sira, a.sira, a.kategori_kod, a.kod ORDER BY k.sira, a.sira;
