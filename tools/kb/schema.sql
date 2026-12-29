-- Knowledge Base v2 schema (data/db/knowledge.sqlite)
-- Designed as a single source of truth for tbilisi-timeline (and Georgia 2.0),
-- capable of both deterministic static JSON export (site/data/*.json) and future
-- edge backend deployment (Cloudflare D1 / SQLite).
--
-- Legacy archive: data/db/project.sqlite (tools/db/schema.sql, tools/db_build.py)
-- remains untouched as a read-only derived index.

PRAGMA foreign_keys = ON;

CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE region (
  id TEXT PRIMARY KEY,                      -- GE, GE-TB, GE-TB-Vake, ...
  kind TEXT NOT NULL,                       -- country | region | city | district
  parent_id TEXT REFERENCES region(id),
  name_ka TEXT,
  name_ru TEXT,
  name_en TEXT
);

CREATE TABLE source (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,                 -- canonical URL or book/curated identifier
  kind TEXT NOT NULL,                       -- web | book | encyclopedia | register | osm | commons | owner | internal
  title TEXT,
  url TEXT,
  host TEXT,
  lang TEXT,
  license TEXT
);
CREATE INDEX idx_source_kind ON source(kind);

CREATE TABLE entity (
  rowid_ INTEGER PRIMARY KEY,               -- R-Tree primary key
  id TEXT NOT NULL UNIQUE,                  -- e.g. TB/st:Pekini Avenue, TB/pl:folk-reg4999, TB/ev:hist_001
  entity_type TEXT NOT NULL,                -- street | monument | place | religious | religious_osm | science | education | museum | modernism | sculpture | plaque | lost | city1894 | transport | history_event | transport_event | ruler | state | view | tour | tour_stop | changelog_release
  source_file TEXT NOT NULL,                -- e.g. street_names.json, places.json, history_events.json
  local_id TEXT NOT NULL,                   -- original key/id/index in source file
  region_id TEXT REFERENCES region(id),
  kind TEXT,                                -- subtype (square, building, avenue, battle, orthodox, ...)
  lat REAL,
  lon REAL,
  year_from INTEGER,
  year_to INTEGER,
  year_kind TEXT DEFAULT 'exact',           -- exact | conditional | approx | range | century | undated
  status TEXT NOT NULL DEFAULT 'published', -- published | draft | held | unsure | archived
  sort_order INTEGER NOT NULL DEFAULT 0,    -- preserves deterministic export order
  extra_json TEXT,                          -- layer-specific structured metadata for lossless roundtrip
  geom_json TEXT,                           -- compact GeoJSON geometry (Point/LineString/MultiLineString/Polygon)
  visibility TEXT NOT NULL DEFAULT 'public', -- public | private (private never goes to the public git dump)
  raw_json TEXT,                            -- the complete original record (lossless copy; claims are a queryable projection)
  raw_path TEXT                             -- JSON path of the record in its source file, e.g. ["rulers",3]
);
CREATE INDEX idx_entity_type ON entity(entity_type);
CREATE INDEX idx_entity_file ON entity(source_file);
CREATE INDEX idx_entity_region ON entity(region_id);
CREATE INDEX idx_entity_years ON entity(year_from, year_to);
CREATE INDEX idx_entity_status ON entity(status);
CREATE VIRTUAL TABLE entity_geo USING rtree(id, min_lon, max_lon, min_lat, max_lat);
-- entity_geo follows entity automatically (id = entity.rowid_); loaders must not duplicate inserts.
CREATE TRIGGER entity_geo_ai AFTER INSERT ON entity WHEN NEW.lat IS NOT NULL AND NEW.lon IS NOT NULL BEGIN
  INSERT OR REPLACE INTO entity_geo(id, min_lon, max_lon, min_lat, max_lat)
  VALUES (NEW.rowid_, NEW.lon, NEW.lon, NEW.lat, NEW.lat);
END;
CREATE TRIGGER entity_geo_au AFTER UPDATE OF lat, lon ON entity BEGIN
  DELETE FROM entity_geo WHERE id = OLD.rowid_;
  INSERT OR REPLACE INTO entity_geo(id, min_lon, max_lon, min_lat, max_lat)
    SELECT NEW.rowid_, NEW.lon, NEW.lon, NEW.lat, NEW.lat WHERE NEW.lat IS NOT NULL AND NEW.lon IS NOT NULL;
END;
CREATE TRIGGER entity_geo_ad AFTER DELETE ON entity BEGIN
  DELETE FROM entity_geo WHERE id = OLD.rowid_;
END;

-- File-level remainder of every layer file: the JSON with each record replaced by {"$kb": entity_id},
-- plus the formatting needed to reproduce the file byte for byte (see export_layer.py).
CREATE TABLE layer_skeleton (
  source_file TEXT PRIMARY KEY,
  skeleton_json TEXT NOT NULL,
  fmt_json TEXT,                            -- {indent,separators,ensure_ascii,eol,final_newline} or NULL if not reproducible
  orig_bytes INTEGER NOT NULL,
  orig_sha256 TEXT NOT NULL
);

-- Every textual fact, name, renaming interval, description, etymology, bio, or note.
-- Stores provenance (source, page, verbatim quote) and Maker-Checker verification state.
CREATE TABLE claim (
  id INTEGER PRIMARY KEY,
  entity_id TEXT NOT NULL REFERENCES entity(id) ON DELETE CASCADE,
  claim_type TEXT NOT NULL,                 -- name_official | name_old | name_folk | name_undated | name_alt | description | etymology | note | folk_meaning | bio | event_title | event_note | status_text | address | architect | sculptor | ...
  lang TEXT,                                -- ka | ru | en | NULL (language-neutral)
  value TEXT NOT NULL,
  year_from INTEGER,
  year_to INTEGER,
  year_kind TEXT DEFAULT 'exact',           -- exact | conditional | approx | undated
  group_idx INTEGER NOT NULL DEFAULT 0,     -- groups multi-language rows of one interval/folk/item
  source_id INTEGER REFERENCES source(id),
  source_page TEXT,                         -- PDF/book page number
  quote TEXT,                               -- verbatim source quotation (for verify_enrichment)
  status TEXT NOT NULL DEFAULT 'published', -- published | verified | owner_approved | draft | unsure | held | rejected
  extracted_by TEXT,                        -- human | import | gemini | ocr | osm | register
  verified_by TEXT,
  verified_at TEXT,
  meta_json TEXT,                           -- extra claim attributes (e.g. role, raw flags)
  visibility TEXT NOT NULL DEFAULT 'public' -- public | private (verbatim book quotes, drafts)
);
CREATE INDEX idx_claim_entity ON claim(entity_id, claim_type);
CREATE INDEX idx_claim_lang ON claim(lang, claim_type);
CREATE INDEX idx_claim_status ON claim(status);
CREATE VIRTUAL TABLE claim_fts USING fts5(
  value,
  entity_id UNINDEXED,
  claim_type UNINDEXED,
  lang UNINDEXED,
  tokenize='unicode61'
);
-- claim_fts follows claim automatically (rowid = claim.id); loaders must not write claim_fts by hand.
CREATE TRIGGER claim_fts_ai AFTER INSERT ON claim WHEN NEW.value IS NOT NULL AND NEW.value != '' BEGIN
  INSERT INTO claim_fts(rowid, value, entity_id, claim_type, lang) VALUES (NEW.id, NEW.value, NEW.entity_id, NEW.claim_type, COALESCE(NEW.lang, ''));
END;
CREATE TRIGGER claim_fts_au AFTER UPDATE ON claim BEGIN
  DELETE FROM claim_fts WHERE rowid = OLD.id;
  INSERT INTO claim_fts(rowid, value, entity_id, claim_type, lang)
    SELECT NEW.id, NEW.value, NEW.entity_id, NEW.claim_type, COALESCE(NEW.lang, '') WHERE NEW.value IS NOT NULL AND NEW.value != '';
END;
CREATE TRIGGER claim_fts_ad AFTER DELETE ON claim BEGIN
  DELETE FROM claim_fts WHERE rowid = OLD.id;
END;

CREATE TABLE relation (
  id INTEGER PRIMARY KEY,
  from_entity_id TEXT NOT NULL REFERENCES entity(id) ON DELETE CASCADE,
  to_entity_id TEXT NOT NULL REFERENCES entity(id) ON DELETE CASCADE,
  rel_type TEXT NOT NULL,                   -- on_street | namesake | in_tour | ruled_state | same_as | stop_of | on_building (plaque -> register building)
  sort_order INTEGER NOT NULL DEFAULT 0,
  meta_json TEXT
);
CREATE INDEX idx_rel_from ON relation(from_entity_id, rel_type);
CREATE INDEX idx_rel_to ON relation(to_entity_id, rel_type);

CREATE TABLE media (
  id INTEGER PRIMARY KEY,
  entity_id TEXT REFERENCES entity(id) ON DELETE CASCADE,
  file TEXT NOT NULL,                       -- Commons File:... or local path
  kind TEXT NOT NULL DEFAULT 'photo',       -- photo | view | plan | portrait | flag
  thumb TEXT,
  page_url TEXT,
  author TEXT,
  license TEXT,
  near_only INTEGER NOT NULL DEFAULT 0,     -- 1 = matched by proximity only (phn)
  guard_status TEXT NOT NULL DEFAULT 'normal', -- normal | approved | blocklist | denied_pattern
  guard_by TEXT,
  guard_date TEXT,
  guard_reason TEXT
);
CREATE INDEX idx_media_entity ON media(entity_id);
CREATE INDEX idx_media_file ON media(file);

-- UI dictionary translations (i18n.js, photo.js, support.js, subpages) tracked for review
CREATE TABLE ui_translation (
  id INTEGER PRIMARY KEY,
  file TEXT NOT NULL,                       -- e.g. site/i18n.js
  ui_key TEXT NOT NULL,                     -- e.g. welTitle, navMtskheta
  lang TEXT NOT NULL,                       -- ka | ru | en
  value TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published', -- published | needs_review | native_ok
  review_note TEXT,
  UNIQUE(file, ui_key, lang)
);
CREATE INDEX idx_ui_file_key ON ui_translation(file, ui_key);

-- ---- Diagnostic views ---------------------------------------------------------------------------

CREATE VIEW v_entity_summary AS
SELECT
  entity_type,
  source_file,
  COUNT(*) AS entities,
  SUM(CASE WHEN lat IS NOT NULL AND lon IS NOT NULL THEN 1 ELSE 0 END) AS with_coords,
  SUM(CASE WHEN geom_json IS NOT NULL THEN 1 ELSE 0 END) AS with_geom
FROM entity
GROUP BY entity_type, source_file
ORDER BY entities DESC;

CREATE VIEW v_missing_translations AS
SELECT
  e.entity_type,
  e.source_file,
  c.entity_id,
  c.claim_type,
  c.group_idx,
  MAX(CASE WHEN c.lang = 'ka' THEN 1 ELSE 0 END) AS has_ka,
  MAX(CASE WHEN c.lang = 'ru' THEN 1 ELSE 0 END) AS has_ru,
  MAX(CASE WHEN c.lang = 'en' THEN 1 ELSE 0 END) AS has_en
FROM claim c
JOIN entity e ON e.id = c.entity_id
WHERE c.lang IN ('ka', 'ru', 'en')
GROUP BY c.entity_id, c.claim_type, c.group_idx
HAVING has_ka + has_ru + has_en < 3;

CREATE VIEW v_claims_by_type AS
SELECT
  claim_type,
  lang,
  status,
  COUNT(*) AS cnt,
  SUM(CASE WHEN quote IS NOT NULL AND quote != '' THEN 1 ELSE 0 END) AS with_quote
FROM claim
GROUP BY claim_type, lang, status
ORDER BY cnt DESC;
