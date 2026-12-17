-- Step 4: the nine central districts of Ankara (OSM admin_level=6 boundaries), in EPSG:5255.
-- The district's OSM relation id is its key, so the key stays the same on every refresh.
INSERT INTO ilceler (id, ad, geom)
SELECT osm_id::integer, name, ST_Multi(ST_Transform(geom, 5255))
FROM osm.multipolygons
WHERE boundary = 'administrative' AND admin_level = '6' AND osm_id IS NOT NULL
  AND name IN ('Altındağ', 'Çankaya', 'Etimesgut', 'Gölbaşı', 'Keçiören', 'Mamak', 'Pursaklar', 'Sincan', 'Yenimahalle')
ON CONFLICT (id) DO UPDATE SET ad = EXCLUDED.ad, geom = EXCLUDED.geom;

DO $$
BEGIN
  IF (SELECT count(*) FROM ilceler) <> 9 THEN
    RAISE EXCEPTION 'expected 9 districts, found %', (SELECT count(*) FROM ilceler);
  END IF;
END $$;

SELECT ad, round((ST_Area(geom) / 1e6)::numeric, 1) AS km2 FROM ilceler ORDER BY ad;
