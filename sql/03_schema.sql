-- Step 3: the project's own tables and the two-level category list.
-- Safe to re-run: tables are created only if missing (services keeps rows added by hand in QGIS),
-- and the category rows are upserted from this file.
-- Analysis CRS for everything: EPSG:5255 (TUREF / TM33, metres).
-- Names shown on the web page (category, subcategory and district names) are in Turkish; codes are English.
SET client_min_messages = warning;  -- no "already exists, skipping" notices on re-runs

-- Common categories (level 1).
CREATE TABLE IF NOT EXISTS categories (
  code        text PRIMARY KEY CHECK (code ~ '^[a-z_]+$'),
  name        text NOT NULL,
  sort_order  integer NOT NULL
);

-- Subcategories (level 2). "rule" is an SQL condition over the view osm.objects (see step 6):
-- it is how an OSM object is recognised as a service of this subcategory.
CREATE TABLE IF NOT EXISTS subcategories (
  code        text PRIMARY KEY CHECK (code ~ '^[a-z_]+$'),
  category    text NOT NULL REFERENCES categories (code) ON UPDATE CASCADE,
  name        text NOT NULL,
  sort_order  integer NOT NULL,
  rule        text NOT NULL,
  osm_tags    text NOT NULL   -- the rule in OSM tag notation, for the legend and the report
);

-- Services. Filled from OSM by step 6 (source = 'osm'); rows added in QGIS get source = 'manual' by default
-- and survive every refresh. Switching active off hides a service from the analysis, also across refreshes.
CREATE TABLE IF NOT EXISTS services (
  id           serial PRIMARY KEY,
  subcategory  text NOT NULL REFERENCES subcategories (code) ON UPDATE CASCADE,
  name         text,
  source       text NOT NULL DEFAULT 'manual' CHECK (source IN ('osm', 'manual')),
  osm_type     char(1) CHECK (osm_type IN ('n', 'w', 'r')),
  osm_id       bigint,
  active       boolean NOT NULL DEFAULT true,
  updated      date NOT NULL DEFAULT current_date,
  geom         geometry(Point, 5255) NOT NULL,       -- one point per service (inside the area for areas)
  area_geom    geometry(MultiPolygon, 5255),         -- the area itself, for parks, campuses, schools ...
  CHECK ((source = 'osm') = (osm_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS services_geom_idx ON services USING GIST (geom);
CREATE INDEX IF NOT EXISTS services_subcategory_idx ON services (subcategory);

-- Districts of the study area (step 4) and the populated part of each (step 5).
CREATE TABLE IF NOT EXISTS districts (
  id    integer PRIMARY KEY,
  name  text NOT NULL UNIQUE,
  geom  geometry(MultiPolygon, 5255) NOT NULL
);
CREATE INDEX IF NOT EXISTS districts_geom_idx ON districts USING GIST (geom);

CREATE TABLE IF NOT EXISTS study_area (
  district_id  integer PRIMARY KEY REFERENCES districts (id),
  geom         geometry(MultiPolygon, 5255) NOT NULL
);
CREATE INDEX IF NOT EXISTS study_area_geom_idx ON study_area USING GIST (geom);

-- Walkable street network (step 6).
CREATE TABLE IF NOT EXISTS walk_network (
  id            serial PRIMARY KEY,
  osm_id        bigint NOT NULL,
  highway       text NOT NULL,
  name          text,
  main_network  boolean,   -- set by step 8: false for small pieces not connected to the main network (left out)
  geom          geometry(LineString, 5255) NOT NULL
);
CREATE INDEX IF NOT EXISTS walk_network_geom_idx ON walk_network USING GIST (geom);

-- Share of each district's population within 5 / 10 / 15 minutes (step 9).
CREATE TABLE IF NOT EXISTS population_access (
  district       text NOT NULL,          -- district name, or 'total' for all nine
  code           text NOT NULL,          -- category or subcategory code
  level          text NOT NULL CHECK (level IN ('category', 'subcategory')),
  population     integer NOT NULL,       -- WorldPop 2025 population of the district
  population_5   integer NOT NULL,
  population_10  integer NOT NULL,
  population_15  integer NOT NULL,
  share_5        numeric(5,1) NOT NULL,  -- percent
  share_10       numeric(5,1) NOT NULL,
  share_15       numeric(5,1) NOT NULL,
  PRIMARY KEY (district, code)
);

-- ---------------------------------------------------------------------------------------------------
-- The category list.
INSERT INTO categories (code, name, sort_order) VALUES
  ('transport',  'Ulaşım',            1),
  ('food',       'Gıda',              2),
  ('education',  'Eğitim',            3),
  ('health',     'Sağlık',            4),
  ('green',      'Yeşil alan',        5),
  ('sport',      'Spor',              6),
  ('culture',    'Kültür / sosyal',   7),
  ('worship',    'İbadet yeri',       8),
  ('everyday',   'Günlük hizmetler',  9)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, sort_order = EXCLUDED.sort_order;

INSERT INTO subcategories (code, category, name, sort_order, rule, osm_tags) VALUES
  -- Ulaşım. Rail lines by their OSM route relations (step 1): Kızılay is one station node for both the
  -- metro and Ankaray, and station tags would add regional-only train stops to Başkentray.
  ('bus',                 'transport', 'Otobüs durağı',          1, $$highway = 'bus_stop'$$, 'highway=bus_stop'),
  ('metro',               'transport', 'Metro',                  2, $$osm_type = 'n' AND osm_id IN (SELECT osm_id FROM osm.route_stops WHERE route = 'subway')$$,
                                                                    'M1–M4 güzergâhlarının durakları (route=subway)'),
  ('ankaray',             'transport', 'Ankaray',                3, $$osm_type = 'n' AND osm_id IN (SELECT osm_id FROM osm.route_stops WHERE route = 'light_rail')$$,
                                                                    'Ankaray güzergâhının durakları (route=light_rail)'),
  ('baskentray',          'transport', 'Başkentray',             4, $$osm_type = 'n' AND osm_id IN (SELECT osm_id FROM osm.route_stops WHERE route = 'train' AND ref = 'B1')$$,
                                                                    'B1 Başkentray güzergâhının durakları (route=train)'),
  ('cable_car',           'transport', 'Teleferik',              5, $$aerialway = 'station'$$, 'aerialway=station'),
  -- Gıda
  ('supermarket',         'food',      'Süpermarket',            1, $$shop = 'supermarket'$$, 'shop=supermarket'),
  ('convenience',         'food',      'Bakkal / market',        2, $$shop = 'convenience'$$, 'shop=convenience'),
  ('bakery',              'food',      'Fırın',                  3, $$shop = 'bakery'$$, 'shop=bakery'),
  ('pastry',              'food',      'Pastane',                4, $$shop = 'pastry'$$, 'shop=pastry'),
  ('greengrocer_butcher', 'food',      'Manav / kasap',          5, $$shop IN ('greengrocer', 'butcher')$$, 'shop=greengrocer|butcher'),
  ('marketplace',         'food',      'Semt pazarı',            6, $$amenity = 'marketplace'$$, 'amenity=marketplace'),
  -- Eğitim
  ('kindergarten',        'education', 'Anaokulu / kreş',        1, $$amenity IN ('kindergarten', 'childcare')$$, 'amenity=kindergarten|childcare'),
  ('school',              'education', 'Okul',                   2, $$amenity = 'school'$$, 'amenity=school'),
  -- Sağlık
  ('clinic',              'health',    'Aile sağlığı merkezi / klinik', 1,
                          $$(amenity IN ('clinic', 'doctors') OR healthcare IN ('centre', 'clinic', 'doctor')) AND amenity IS DISTINCT FROM 'hospital'$$,
                          'amenity=clinic|doctors, healthcare=centre|clinic|doctor'),
  ('hospital',            'health',    'Hastane',                2, $$amenity = 'hospital'$$, 'amenity=hospital'),
  ('pharmacy',            'health',    'Eczane',                 3, $$amenity = 'pharmacy'$$, 'amenity=pharmacy'),
  ('dentist',             'health',    'Diş hekimi',             4, $$amenity = 'dentist' OR healthcare = 'dentist'$$, 'amenity=dentist'),
  -- Yeşil alan
  ('park',                'green',     'Park',                   1, $$leisure = 'park'$$, 'leisure=park'),
  ('playground',          'green',     'Oyun alanı',             2, $$leisure = 'playground'$$, 'leisure=playground'),
  -- Spor
  ('sports_centre',       'sport',     'Spor salonu / merkezi',  1, $$leisure IN ('fitness_centre', 'sports_centre')$$, 'leisure=fitness_centre|sports_centre'),
  ('pitch',               'sport',     'Spor sahası',            2, $$leisure = 'pitch'$$, 'leisure=pitch'),
  -- Kültür / sosyal
  ('library',             'culture',   'Kütüphane',              1, $$amenity = 'library'$$, 'amenity=library'),
  ('community_centre',    'culture',   'Kültür / toplum merkezi',2, $$amenity IN ('community_centre', 'arts_centre')$$, 'amenity=community_centre|arts_centre'),
  ('cinema_theatre',      'culture',   'Sinema / tiyatro',       3, $$amenity IN ('cinema', 'theatre')$$, 'amenity=cinema|theatre'),
  -- İbadet yeri: a category of its own with one subcategory. Category and subcategory codes share one namespace
  -- (raster, layer and file names are walk_time_<code>), so the two codes differ.
  ('place_of_worship',    'worship',   'İbadet yeri',            1, $$amenity = 'place_of_worship'$$, 'amenity=place_of_worship'),
  -- Günlük hizmetler. In Ankara amenity=post_office is mostly cargo companies, so PTT needs the name/operator.
  ('bank',                'everyday',  'Banka',                  1, $$amenity = 'bank'$$, 'amenity=bank'),
  ('atm',                 'everyday',  'ATM',                    2, $$amenity = 'atm' OR (amenity = 'bank' AND atm = 'yes')$$, 'amenity=atm, bank + atm=yes'),
  ('ptt',                 'everyday',  'PTT',                    3, $$amenity = 'post_office' AND coalesce(name, '') || ' ' || coalesce(operator, '') ~* 'ptt|posta'$$,
                                                                    'amenity=post_office + ad/işletmeci PTT')
ON CONFLICT (code) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name, sort_order = EXCLUDED.sort_order,
  rule = EXCLUDED.rule, osm_tags = EXCLUDED.osm_tags;
