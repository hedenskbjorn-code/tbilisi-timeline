"""Deterministic text dump of data/db/knowledge.sqlite (git-friendly backup).

One JSONL file per table in data/kb_dump/, rows sorted by primary key, compact JSON,
LF line endings, so a change in the DB is a small readable diff in git.
Virtual tables (entity_geo, claim_fts) are derived and are rebuilt by restore.py.
manifest.json holds row counts and a sha256 per file.

Usage:
    python -P tools/kb/dump.py [--db PATH] [--out DIR] [--all]
Default: PUBLIC dump (visibility='public' only) -> data/kb_dump (goes to git).
--all: full dump -> data/kb_dump_private (gitignored; back it up to D:/Backups).
"""
import argparse
import hashlib
import json
import os
import sqlite3
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_DB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
DEFAULT_OUT = os.path.join(ROOT, "data", "kb_dump")
PRIVATE_OUT = os.path.join(ROOT, "data", "kb_dump_private")  # gitignored, full copy

# table -> ORDER BY (a stable total order)
TABLES = {
    "meta": "key",
    "region": "id",
    "source": "id",
    "entity": "rowid_",
    "claim": "id",
    "relation": "id",
    "media": "id",
    "ui_translation": "id",
    "layer_skeleton": "source_file",
}


# Row filters for the public dump: private entities/claims and everything hanging on them are left out.
PUBLIC_WHERE = {
    "entity": "visibility = 'public'",
    "claim": "visibility = 'public' AND entity_id IN (SELECT id FROM entity WHERE visibility = 'public')",
    "relation": "from_entity_id IN (SELECT id FROM entity WHERE visibility = 'public') "
                "AND to_entity_id IN (SELECT id FROM entity WHERE visibility = 'public')",
    "media": "entity_id IS NULL OR entity_id IN (SELECT id FROM entity WHERE visibility = 'public')",
    # a source is public only if some public claim cites it
    "source": "id IN (SELECT source_id FROM claim WHERE source_id IS NOT NULL AND visibility = 'public' "
              "AND entity_id IN (SELECT id FROM entity WHERE visibility = 'public'))",
}


def dump(db_path, out_dir, public_only=True):
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    os.makedirs(out_dir, exist_ok=True)
    manifest = {"format": 1, "scope": "public" if public_only else "all", "tables": {}}
    for table, order in TABLES.items():
        cols = [r[1] for r in con.execute(f"PRAGMA table_info({table})")]
        path = os.path.join(out_dir, f"{table}.jsonl")
        h = hashlib.sha256()
        n = 0
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps({"_columns": cols}, ensure_ascii=False, separators=(",", ":")) + "\n")
            where = ""
            if public_only and table in PUBLIC_WHERE:  # needs schema 2.1: run migrate.py first
                where = f" WHERE {PUBLIC_WHERE[table]}"
            for row in con.execute(f"SELECT {','.join(cols)} FROM {table}{where} ORDER BY {order}"):
                line = json.dumps(list(row), ensure_ascii=False, separators=(",", ":")) + "\n"
                f.write(line)
                n += 1
        with open(path, "rb") as f:
            h.update(f.read())
        manifest["tables"][table] = {"rows": n, "sha256": h.hexdigest()}
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    return manifest


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--out", default=None)
    ap.add_argument("--all", action="store_true",
                    help="full dump incl. private rows -> data/kb_dump_private (never commit)")
    a = ap.parse_args()
    if a.out is None:
        a.out = PRIVATE_OUT if a.all else DEFAULT_OUT
    if not os.path.exists(a.db):
        print(f"Database not found: {a.db}", file=sys.stderr)
        return 1
    m = dump(a.db, a.out, public_only=not a.all)
    for t, v in m["tables"].items():
        print(f"  {t:<16} rows={v['rows']:<7} {v['sha256'][:12]}")
    print(f"Dump written to {a.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
