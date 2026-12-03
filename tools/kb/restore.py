"""Rebuild a knowledge.sqlite from the text dump made by dump.py.

Refuses to overwrite an existing file. Rebuilds the derived virtual tables:
entity_geo (entities with lat+lon) and claim_fts (claims with a non-empty value).
Note: the original importer skips FTS for a couple of claims, so claim_fts may hold
a few more rows than the original; claim itself is restored exactly.

Usage:
    python -P tools/kb/restore.py --out PATH [--dump DIR] [--verify]
--verify checks the dump files against manifest.json hashes before loading.
"""
import argparse
import hashlib
import json
import os
import sqlite3
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_DUMP = os.path.join(ROOT, "data", "kb_dump")
SCHEMA = os.path.join(os.path.dirname(__file__), "schema.sql")
ORDER = ["meta", "region", "source", "entity", "claim", "relation", "media", "ui_translation", "layer_skeleton"]


def restore(dump_dir, out_path, verify=True):
    if os.path.exists(out_path):
        raise SystemExit(f"Refusing to overwrite existing file: {out_path}")
    with open(os.path.join(dump_dir, "manifest.json"), encoding="utf-8") as f:
        manifest = json.load(f)
    if verify:
        for t, v in manifest["tables"].items():  # only the tables the dump has
            with open(os.path.join(dump_dir, f"{t}.jsonl"), "rb") as f:
                # tolerate CRLF checkouts (autocrlf): hash the LF form
                if hashlib.sha256(f.read().replace(b"\r\n", b"\n")).hexdigest() != v["sha256"]:
                    raise SystemExit(f"Hash mismatch for {t}.jsonl: dump is damaged or edited")
    con = sqlite3.connect(out_path)
    with open(SCHEMA, encoding="utf-8") as f:
        con.executescript(f.read())
    con.execute("PRAGMA foreign_keys = OFF")  # tables are loaded in dependency order anyway
    for t in ORDER:
        if not os.path.exists(os.path.join(dump_dir, f"{t}.jsonl")):
            continue  # dump older than the table
        with open(os.path.join(dump_dir, f"{t}.jsonl"), encoding="utf-8") as f:
            cols = json.loads(f.readline())["_columns"]
            sql = f"INSERT INTO {t} ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})"
            con.executemany(sql, (json.loads(line) for line in f))
    con.execute(
        "INSERT INTO entity_geo SELECT rowid_, lon, lon, lat, lat FROM entity "
        "WHERE lat IS NOT NULL AND lon IS NOT NULL"
    )
    con.execute(
        "INSERT INTO claim_fts(value, entity_id, claim_type, lang) "
        "SELECT value, entity_id, claim_type, COALESCE(lang,'') FROM claim WHERE value != ''"
    )
    con.commit()
    bad = con.execute("PRAGMA foreign_key_check").fetchall()
    con.close()
    return len(bad)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dump", default=DEFAULT_DUMP)
    ap.add_argument("--out", required=True)
    ap.add_argument("--verify", action="store_true", help="(default on) check manifest hashes")
    a = ap.parse_args()
    bad = restore(a.dump, a.out, verify=True)
    print(f"Restored to {a.out}; foreign key violations: {bad}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
