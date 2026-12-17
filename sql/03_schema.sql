-- Step 3: the project's own tables and the two-level category list.
-- Safe to re-run: tables are created only if missing (hizmetler keeps rows added by hand in QGIS),
-- and the category rows are upserted from this file.
SET client_min_messages = warning;  -- no "already exists, skipping" notices on re-runs
-- Analysis CRS for everything: EPSG:5255 (TUREF / TM33, metres).

-- Common categories (level 1).
CREATE TABLE IF NOT EXISTS kategoriler (
  kod      text PRIMARY KEY CHECK (kod ~ '^[a-z_]+$'),
  ad       text NOT NULL,
  sira     integer NOT NULL
);

-- Subcategories (level 2). "kural" is an SQL condition over the view osm.nesneler (see step 6):
-- it is how an OSM object is recognised as a service of this subcategory.
CREATE TABLE IF NOT EXISTS alt_kategoriler (
  kod           text PRIMARY KEY CHECK (kod ~ '^[a-z_]+$'),
  kategori_kod  text NOT NULL REFERENCES kategoriler (kod) ON UPDATE CASCADE,
  ad            text NOT NULL,
  sira          integer NOT NULL,
  kural         text NOT NULL,
  osm_etiketi   text NOT NULL   -- the rule in OSM tag notation, for the legend and the report
);

-- Services. Filled from OSM by step 6 (kaynak = 'osm'); rows added in QGIS get kaynak = 'elle' by default
-- and survive every refresh. Switching aktif off hides a service from the analysis, also across refreshes.
CREATE TABLE IF NOT EXISTS hizmetler (
  id          serial PRIMARY KEY,
  alt_kod     text NOT NULL REFERENCES alt_kategoriler (kod) ON UPDATE CASCADE,
  ad          text,
  kaynak      text NOT NULL DEFAULT 'elle' CHECK (kaynak IN ('osm', 'elle')),
  osm_tip     char(1) CHECK (osm_tip IN ('n', 'w', 'r')),
  osm_id      bigint,
  aktif       boolean NOT NULL DEFAULT true,
  guncelleme  date NOT NULL DEFAULT current_date,
  geom        geometry(Point, 5255) NOT NULL,       -- one point per service (inside the area for areas)
  alan_geom   geometry(MultiPolygon, 5255),         -- the area itself, for parks, campuses, schools ...
  CHECK ((kaynak = 'osm') = (osm_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS hizmetler_geom_idx ON hizmetler USING GIST (geom);
CREATE INDEX IF NOT EXISTS hizmetler_alt_kod_idx ON hizmetler (alt_kod);

-- Districts of the study area (step 4) and the populated part of each (step 5).
CREATE TABLE IF NOT EXISTS ilceler (
  id    integer PRIMARY KEY,
  ad    text NOT NULL UNIQUE,
  geom  geometry(MultiPolygon, 5255) NOT NULL
);
CREATE INDEX IF NOT EXISTS ilceler_geom_idx ON ilceler USING GIST (geom);

CREATE TABLE IF NOT EXISTS calisma_alani (
  ilce_id  integer PRIMARY KEY REFERENCES ilceler (id),
  geom     geometry(MultiPolygon, 5255) NOT NULL
);
CREATE INDEX IF NOT EXISTS calisma_alani_geom_idx ON calisma_alani USING GIST (geom);

-- Walkable street network (step 6).
CREATE TABLE IF NOT EXISTS yol_agi (
  id       serial PRIMARY KEY,
  osm_id   bigint NOT NULL,
  highway  text NOT NULL,
  ad       text,
  geom     geometry(LineString, 5255) NOT NULL
);
CREATE INDEX IF NOT EXISTS yol_agi_geom_idx ON yol_agi USING GIST (geom);
-- Set by step 8: false for small pieces not connected to the main network (left out of the analysis).
ALTER TABLE yol_agi ADD COLUMN IF NOT EXISTS ana_ag boolean;

-- Share of each district's population within 5 / 10 / 15 minutes (step 9).
CREATE TABLE IF NOT EXISTS nufus_erisim (
  ilce      text NOT NULL,          -- district name, or 'Toplam' for all nine
  kod       text NOT NULL,          -- category or subcategory code
  duzey     text NOT NULL CHECK (duzey IN ('kategori', 'alt')),
  nufus     integer NOT NULL,       -- WorldPop 2025 population of the district
  nufus_5   integer NOT NULL,
  nufus_10  integer NOT NULL,
  nufus_15  integer NOT NULL,
  oran_5    numeric(5,1) NOT NULL,  -- percent
  oran_10   numeric(5,1) NOT NULL,
  oran_15   numeric(5,1) NOT NULL,
  PRIMARY KEY (ilce, kod)
);

-- ---------------------------------------------------------------------------------------------------
-- The category list (confirmed with the user on 2026-12-13; İbadet yeri split from Kültür on 2026-12-17).
INSERT INTO kategoriler (kod, ad, sira) VALUES
  ('ulasim',  'Ulaşım',            1),
  ('gida',    'Gıda',              2),
  ('egitim',  'Eğitim',            3),
  ('saglik',  'Sağlık',            4),
  ('yesil',   'Yeşil alan',        5),
  ('spor',    'Spor',              6),
  ('kultur',  'Kültür / sosyal',   7),
  ('inanc',   'İbadet yeri',       8),   -- split from kultur on 2026-12-17; its code differs from the subcategory's
  ('gunluk',  'Günlük hizmetler',  9)
ON CONFLICT (kod) DO UPDATE SET ad = EXCLUDED.ad, sira = EXCLUDED.sira;

INSERT INTO alt_kategoriler (kod, kategori_kod, ad, sira, kural, osm_etiketi) VALUES
  -- Ulaşım. Rail lines by their OSM route relations (step 1): Kızılay is one station node for both the
  -- metro and Ankaray, and station tags would add regional-only train stops to Başkentray.
  ('otobus',        'ulasim', 'Otobüs durağı',          1, $$highway = 'bus_stop'$$, 'highway=bus_stop'),
  ('metro',         'ulasim', 'Metro',                  2, $$osm_tip = 'n' AND osm_id IN (SELECT osm_id FROM osm.route_stops WHERE route = 'subway')$$,
                                                           'M1–M4 güzergâhlarının durakları (route=subway)'),
  ('ankaray',       'ulasim', 'Ankaray',                3, $$osm_tip = 'n' AND osm_id IN (SELECT osm_id FROM osm.route_stops WHERE route = 'light_rail')$$,
                                                           'Ankaray güzergâhının durakları (route=light_rail)'),
  ('baskentray',    'ulasim', 'Başkentray',             4, $$osm_tip = 'n' AND osm_id IN (SELECT osm_id FROM osm.route_stops WHERE route = 'train' AND ref = 'B1')$$,
                                                           'B1 Başkentray güzergâhının durakları (route=train)'),
  ('teleferik',     'ulasim', 'Teleferik',              5, $$aerialway = 'station'$$, 'aerialway=station'),
  -- Gıda
  ('supermarket',   'gida',   'Süpermarket',            1, $$shop = 'supermarket'$$, 'shop=supermarket'),
  ('bakkal',        'gida',   'Bakkal / market',        2, $$shop = 'convenience'$$, 'shop=convenience'),
  ('firin',         'gida',   'Fırın',                  3, $$shop = 'bakery'$$, 'shop=bakery'),
  ('pastane',       'gida',   'Pastane',                4, $$shop = 'pastry'$$, 'shop=pastry'),
  ('manav_kasap',   'gida',   'Manav / kasap',          5, $$shop IN ('greengrocer', 'butcher')$$, 'shop=greengrocer|butcher'),
  ('pazar',         'gida',   'Semt pazarı',            6, $$amenity = 'marketplace'$$, 'amenity=marketplace'),
  -- Eğitim
  ('anaokulu',      'egitim', 'Anaokulu / kreş',        1, $$amenity IN ('kindergarten', 'childcare')$$, 'amenity=kindergarten|childcare'),
  ('okul',          'egitim', 'Okul',                   2, $$amenity = 'school'$$, 'amenity=school'),
  -- Sağlık
  ('asm_klinik',    'saglik', 'Aile sağlığı merkezi / klinik', 1,
                    $$(amenity IN ('clinic', 'doctors') OR healthcare IN ('centre', 'clinic', 'doctor')) AND amenity IS DISTINCT FROM 'hospital'$$,
                    'amenity=clinic|doctors, healthcare=centre|clinic|doctor'),
  ('hastane',       'saglik', 'Hastane',                2, $$amenity = 'hospital'$$, 'amenity=hospital'),
  ('eczane',        'saglik', 'Eczane',                 3, $$amenity = 'pharmacy'$$, 'amenity=pharmacy'),
  ('dis',           'saglik', 'Diş hekimi',             4, $$amenity = 'dentist' OR healthcare = 'dentist'$$, 'amenity=dentist'),
  -- Yeşil alan
  ('park',          'yesil',  'Park',                   1, $$leisure = 'park'$$, 'leisure=park'),
  ('oyun_alani',    'yesil',  'Oyun alanı',             2, $$leisure = 'playground'$$, 'leisure=playground'),
  -- Spor
  ('spor_salonu',   'spor',   'Spor salonu / merkezi',  1, $$leisure IN ('fitness_centre', 'sports_centre')$$, 'leisure=fitness_centre|sports_centre'),
  ('saha',          'spor',   'Spor sahası',            2, $$leisure = 'pitch'$$, 'leisure=pitch'),
  -- Kültür / sosyal
  ('kutuphane',     'kultur', 'Kütüphane',              1, $$amenity = 'library'$$, 'amenity=library'),
  ('kultur_merkezi','kultur', 'Kültür / toplum merkezi',2, $$amenity IN ('community_centre', 'arts_centre')$$, 'amenity=community_centre|arts_centre'),
  ('sinema_tiyatro','kultur', 'Sinema / tiyatro',       3, $$amenity IN ('cinema', 'theatre')$$, 'amenity=cinema|theatre'),
  -- İbadet yeri: a category of its own with one subcategory. Category and subcategory codes share one namespace
  -- (raster, layer and file names are sure_<kod>), so the category is "inanc".
  ('ibadet',        'inanc',  'İbadet yeri',            1, $$amenity = 'place_of_worship'$$, 'amenity=place_of_worship'),
  -- Günlük hizmetler. In Ankara amenity=post_office is mostly cargo companies, so PTT needs the name/operator.
  ('banka',         'gunluk', 'Banka',                  1, $$amenity = 'bank'$$, 'amenity=bank'),
  ('atm',           'gunluk', 'ATM',                    2, $$amenity = 'atm' OR (amenity = 'bank' AND atm = 'yes')$$, 'amenity=atm, bank + atm=yes'),
  ('ptt',           'gunluk', 'PTT',                    3, $$amenity = 'post_office' AND coalesce(name, '') || ' ' || coalesce(operator, '') ~* 'ptt|posta'$$,
                                                           'amenity=post_office + ad/işletmeci PTT')
ON CONFLICT (kod) DO UPDATE SET kategori_kod = EXCLUDED.kategori_kod, ad = EXCLUDED.ad, sira = EXCLUDED.sira,
  kural = EXCLUDED.kural, osm_etiketi = EXCLUDED.osm_etiketi;
