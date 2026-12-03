"""Rebuild layer JSON files from knowledge.sqlite (entity.raw_json + layer_skeleton) and check them.

Usage:
    python -P tools/kb/export_layer.py --check [--db PATH] [file.json ...]
        rebuild every layer (or the named ones) in memory, compare with site/data/<file>, print one line per layer
    python -P tools/kb/export_layer.py --write DIR [file.json ...]
        also write the rebuilt files to DIR (never into site/data; copy by hand after review)

Exit code 0 only if every checked layer is byte-identical to site/data.
Note: street layers (street_names/notes/geom/objects, namesakes) have their own exporter (export_streets.py).
"""
import argparse
import json
import os
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import layerio  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_DB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
SITE_DATA = os.path.join(ROOT, "site", "data")


def rebuild(con, source_file):
    row = con.execute(
        "SELECT skeleton_json, fmt_json FROM layer_skeleton WHERE source_file=?", (source_file,)
    ).fetchone()
    if row is None:
        raise KeyError(f"no skeleton for {source_file}")
    obj = json.loads(row[0])
    fmt = json.loads(row[1]) if row[1] else None
    if fmt is None:
        raise ValueError(f"{source_file}: no reproducible format stored")
    for path, raw in con.execute(
        "SELECT raw_path, raw_json FROM entity WHERE source_file=? AND raw_path IS NOT NULL ORDER BY rowid_",
        (source_file,),
    ):
        layerio.set_path(obj, json.loads(path), json.loads(raw))
    return layerio.render(obj, fmt)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="*")
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--write", metavar="DIR")
    a = ap.parse_args()
    con = sqlite3.connect(f"file:{a.db}?mode=ro", uri=True)
    names = a.files or [r[0] for r in con.execute("SELECT source_file FROM layer_skeleton ORDER BY 1")]
    bad = 0
    for fn in names:
        try:
            data = rebuild(con, fn)
        except Exception as e:  # noqa: BLE001
            print(f"  {fn:<24} ERROR {e}")
            bad += 1
            continue
        with open(os.path.join(SITE_DATA, fn), "rb") as f:
            orig = f.read()
        same = data == orig
        if not same:
            bad += 1
            n = next((i for i, (x, y) in enumerate(zip(data, orig)) if x != y), min(len(data), len(orig)))
            print(f"  {fn:<24} DIFF  rebuilt={len(data)} site={len(orig)} first difference at byte {n}")
        else:
            print(f"  {fn:<24} OK    {len(data) // 1024} KB byte-identical")
        if a.write:
            os.makedirs(a.write, exist_ok=True)
            with open(os.path.join(a.write, fn), "wb") as f:
                f.write(data)
    print(f"{len(names) - bad}/{len(names)} layers byte-identical")
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
