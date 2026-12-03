"""Add releases that are in site/data/changelog.json but not yet in knowledge.sqlite (newest first).

Existing releases (and their Georgian audit marks) are not touched: only the missing ones are
inserted, the raw_path of the others is shifted, and the skeleton row of changelog.json is rebuilt.
Run after every changelog change:  python -P tools/kb/add_changelog.py [--db PATH] [--dry-run]
Refuses when the file has a release that is in the DB but absent or reordered in the file.
"""
import argparse
import json
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import layerio  # noqa: E402
import import_all  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
FILE = "changelog.json"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=import_all.DB_PATH)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    path = os.path.join(import_all.SITE_DATA, FILE)
    raw = open(path, "rb").read()
    obj, fmt = layerio.sniff(raw)
    if fmt is None:
        raise SystemExit("changelog.json: format not reproducible")
    con = sqlite3.connect(a.db)
    con.execute("PRAGMA foreign_keys = ON")
    have = {r[0]: r[1] for r in con.execute("SELECT local_id, id FROM entity WHERE source_file=?", (FILE,))}
    versions = [r["version"] for r in obj]
    missing = [v for v in versions if v not in have]
    gone = [v for v in have if v not in versions]
    if gone:
        raise SystemExit(f"in the DB but not in the file: {gone}; refusing")
    k = len(missing)
    if k and versions[:k] != missing:
        raise SystemExit("new releases must be at the top of the file; refusing")
    if not k:
        print("nothing to add")
    else:
        kb = import_all.KBBuilder(con)
        con.execute(
            "UPDATE entity SET raw_path = '[' || (CAST(json_extract(raw_path,'$[0]') AS INTEGER) + ?) || ']', "
            "sort_order = sort_order + ? WHERE source_file=?", (k, k, FILE))
        for idx in range(k - 1, -1, -1):
            rel = obj[idx]
            eid = kb.add_entity("changelog_release", FILE, rel["version"], kind="release", sort_order=idx,
                                extra={"date": rel.get("date")}, node=rel, path=[idx])
            for i_idx, it in enumerate(rel.get("items", [])):
                kb.add_lang_claims(eid, f"changelog_{it.get('t', 'item')}", it, group_idx=i_idx)
            print("added", rel["version"], eid)
    # rebuild the skeleton row from the file and the (shifted) paths
    skel, _ = layerio.sniff(raw)
    for eid, p in con.execute("SELECT id, raw_path FROM entity WHERE source_file=?", (FILE,)).fetchall():
        layerio.set_path(skel, json.loads(p), {"$kb": eid})
    con.execute(
        "INSERT OR REPLACE INTO layer_skeleton(source_file, skeleton_json, fmt_json, orig_bytes, orig_sha256) VALUES (?,?,?,?,?)",
        (FILE, json.dumps(skel, ensure_ascii=False, separators=(",", ":")), json.dumps(fmt, separators=(",", ":")),
         len(raw), layerio.sha256(raw)))
    if a.dry_run:
        con.rollback()
        print("dry-run: rolled back")
    else:
        con.commit()
    con.close()


if __name__ == "__main__":
    main()
