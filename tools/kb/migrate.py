"""Idempotent schema migrations for data/db/knowledge.sqlite (no rebuild, data kept).

Usage:
    python -P tools/kb/migrate.py [--db PATH]

Each migration is a (version, description, function). Applied versions are not repeated;
meta.schema_version holds the last applied one. Make a copy of the DB first.
"""
import argparse
import os
import sqlite3
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_DB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")


def has_col(con, table, col):
    return any(r[1] == col for r in con.execute(f"PRAGMA table_info({table})"))


def m_2_1(con):
    for t in ("entity", "claim"):
        if not has_col(con, t, "visibility"):
            con.execute(f"ALTER TABLE {t} ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public'")
    con.execute("CREATE INDEX IF NOT EXISTS idx_entity_vis ON entity(visibility)")
    con.execute("CREATE INDEX IF NOT EXISTS idx_claim_vis ON claim(visibility)")


def m_2_2(con):
    for col in ("raw_json", "raw_path"):
        if not has_col(con, "entity", col):
            con.execute(f"ALTER TABLE entity ADD COLUMN {col} TEXT")
    con.execute(
        "CREATE TABLE IF NOT EXISTS layer_skeleton (source_file TEXT PRIMARY KEY, skeleton_json TEXT NOT NULL, "
        "fmt_json TEXT, orig_bytes INTEGER NOT NULL, orig_sha256 TEXT NOT NULL)"
    )


def m_2_3(con):
    """claim_fts is kept in step with claim by triggers (rowid = claim.id); rebuild the index once."""
    for t in ("claim_fts_ai", "claim_fts_au", "claim_fts_ad"):
        con.execute(f"DROP TRIGGER IF EXISTS {t}")
    con.execute("DELETE FROM claim_fts")
    con.execute(
        "INSERT INTO claim_fts(rowid, value, entity_id, claim_type, lang) "
        "SELECT id, value, entity_id, claim_type, COALESCE(lang, '') FROM claim WHERE value IS NOT NULL AND value != ''"
    )
    con.executescript(TRIGGERS_2_3)


TRIGGERS_2_3 = """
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
"""

MIGRATIONS = [
    ("2.1", "visibility (public|private) on entity and claim", m_2_1),
    ("2.2", "entity.raw_json/raw_path and layer_skeleton (lossless layer roundtrip)", m_2_2),
    ("2.3", "claim_fts rebuilt and kept in sync with claim by triggers", m_2_3),
]


def vkey(v):
    return tuple(int(x) for x in v.split("."))


def migrate(db_path):
    con = sqlite3.connect(db_path)
    row = con.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
    cur = row[0] if row else "0"
    applied = []
    for ver, desc, fn in MIGRATIONS:
        if vkey(ver) > vkey(cur):
            fn(con)
            con.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('schema_version', ?)", (ver,))
            con.commit()
            applied.append((ver, desc))
            cur = ver
    con.close()
    return cur, applied


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=DEFAULT_DB)
    a = ap.parse_args()
    if not os.path.exists(a.db):
        print(f"Database not found: {a.db}", file=sys.stderr)
        return 1
    cur, applied = migrate(a.db)
    for ver, desc in applied:
        print(f"applied {ver}: {desc}")
    print(f"schema_version = {cur}" + ("" if applied else " (nothing to do)"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
