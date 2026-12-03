"""Export street_names.json and street_notes.json from data/db/knowledge.sqlite.

Usage:
    python -P tools/kb/export_streets.py --out-dir <dir>
"""
import argparse
import json
import os
import sqlite3
from collections import defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DB_PATH = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
LANG_ORDER = ("ru", "en", "ka")


def ordered_langs(d):
    out = {}
    for lg in LANG_ORDER:
        if lg in d:
            out[lg] = d[lg]
    for lg, val in d.items():
        if lg not in out:
            out[lg] = val
    return out


def build_streets_docs(db_path=DB_PATH):
    con = sqlite3.connect(db_path)
    con.row_factory = sqlite3.Row

    def get_meta(k, default):
        row = con.execute("SELECT value FROM meta WHERE key = ?", (k,)).fetchone()
        return json.loads(row["value"]) if row else default

    sn_extra = get_meta("street_names_extra", {})
    notes_extra = get_meta("street_notes_extra", {})
    notes_order = get_meta("street_notes_order", [])
    notes_orphans = get_meta("street_notes_orphans", {})

    rows = con.execute(
        """SELECT id, local_id, sort_order, extra_json
           FROM entity
           WHERE entity_type = 'street' AND status = 'published'
           ORDER BY sort_order ASC"""
    ).fetchall()

    claim_rows = con.execute(
        """SELECT entity_id, claim_type, lang, value, year_from, year_to, group_idx
           FROM claim
           WHERE entity_id IN (SELECT id FROM entity WHERE entity_type = 'street' AND status = 'published')
             AND claim_type IN ('name_official', 'name_old', 'name_interval_gap', 'name_undated', 'note')
           ORDER BY group_idx ASC, id ASC"""
    ).fetchall()
    con.close()

    by_ent = defaultdict(list)
    for c in claim_rows:
        by_ent[c["entity_id"]].append(c)

    streets = []
    notes_by_key = dict(notes_orphans)

    for r in rows:
        eid = r["id"]
        key = r["local_id"]
        extra = json.loads(r["extra_json"]) if r["extra_json"] else {}

        now = {}
        iv_map = {}
        undated_map = defaultdict(dict)
        note = {}

        for c in by_ent[eid]:
            ct = c["claim_type"]
            if ct == "name_official" and c["lang"]:
                now[c["lang"]] = c["value"]
            elif ct == "name_interval_gap":
                iv_map[c["group_idx"]] = [c["year_from"], c["year_to"], None]
            elif ct == "name_old" and c["lang"]:
                gi = c["group_idx"]
                if gi not in iv_map:
                    iv_map[gi] = [c["year_from"], c["year_to"], {}]
                iv_map[gi][2][c["lang"]] = c["value"]
            elif ct == "name_undated" and c["lang"]:
                undated_map[c["group_idx"]][c["lang"]] = c["value"]
            elif ct == "note" and c["lang"]:
                note[c["lang"]] = c["value"]

        iv_list = []
        for gi in sorted(iv_map.keys()):
            y0, y1, names = iv_map[gi]
            iv_list.append([y0, y1, ordered_langs(names) if isinstance(names, dict) else None])

        entry = {"now": ordered_langs(now), "iv": iv_list}
        if undated_map:
            entry["undated"] = [ordered_langs(undated_map[gi]) for gi in sorted(undated_map.keys())]
        for k, v in extra.items():
            entry[k] = v
        streets.append(entry)

        if note:
            notes_by_key[key] = ordered_langs(note)

    ordered_notes = {}
    for k in notes_order:
        if k in notes_by_key:
            ordered_notes[k] = notes_by_key[k]
    for k, v in notes_by_key.items():
        if k not in ordered_notes:
            ordered_notes[k] = v

    sn_doc = dict(sn_extra)
    sn_doc["streets"] = streets

    notes_doc = dict(notes_extra)
    notes_doc["notes"] = ordered_notes

    return sn_doc, notes_doc


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", required=True, help="Directory to write exported JSON files")
    args = ap.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)
    sn_doc, notes_doc = build_streets_docs()
    for name, doc in (("street_names.json", sn_doc), ("street_notes.json", notes_doc)):
        out_path = os.path.join(args.out_dir, name)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        print(f"wrote {out_path} ({os.path.getsize(out_path)} bytes)")


if __name__ == "__main__":
    main()
