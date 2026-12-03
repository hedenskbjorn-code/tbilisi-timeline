"""Patch Georgian (or other) public text fields synchronously in claim, claim_fts, and entity.raw_json.

Usage:
    python -P tools/kb/patch_text.py <patches.json> [--db PATH] [--dry-run]

Each item in <patches.json> is an object:
{
  "source_file": "history_events.json",   # required
  "entity_id": "TB/history_event:x_43",   # optional: if omitted, applies to all public entities in source_file
  "lang": "ka",                           # optional, defaults to "ka"
  "old": "დედოფალი თამარი",
  "new": "თამარ მეფე",
  "reason": "title fix"
}
"""
import argparse
import datetime
import json
import os
import shutil
import sqlite3
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_DB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
ARCHIVE_DIR = os.path.join(ROOT, "work", "research", "archive")


def replace_in_raw(obj, lang, old, new, in_lang_branch=False):
    """Replace `old` -> `new` only inside language-matching fields of a raw JSON object."""
    changed = 0
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            is_target_key = k == lang or k == f"name_{lang}" or (k in ("name", "addr") and isinstance(v, str) and lang == "ka")
            if isinstance(v, str) and (in_lang_branch or is_target_key):
                if old in v:
                    out[k] = v.replace(old, new)
                    changed += 1
                else:
                    out[k] = v
            elif isinstance(v, (dict, list)):
                nv, c = replace_in_raw(v, lang, old, new, in_lang_branch or is_target_key)
                out[k] = nv
                changed += c
            else:
                out[k] = v
        return out, changed
    if isinstance(obj, list):
        out = []
        for it in obj:
            if isinstance(it, str) and in_lang_branch:
                if old in it:
                    out.append(it.replace(old, new))
                    changed += 1
                else:
                    out.append(it)
            elif isinstance(it, (dict, list)):
                nv, c = replace_in_raw(it, lang, old, new, in_lang_branch)
                out.append(nv)
                changed += c
            else:
                out.append(it)
        return out, changed
    return obj, 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("patches", help="Path to JSON array of patch rules")
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--verified-by", default="ka_audit_20261203")
    args = ap.parse_args()

    with open(args.patches, encoding="utf-8") as f:
        rules = json.load(f)

    if not args.dry_run:
        ts = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
        bak_dir = os.path.join(ARCHIVE_DIR, f"{ts}_kb_patch")
        os.makedirs(bak_dir, exist_ok=True)
        bak_path = os.path.join(bak_dir, "knowledge.sqlite.bak")
        shutil.copy2(args.db, bak_path)
        print(f"Backup saved: {bak_path}")

    con = sqlite3.connect(args.db)
    con.row_factory = sqlite3.Row
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

    claim_updates = 0
    raw_updates = 0
    unmatched = []

    for idx, rule in enumerate(rules):
        sf = rule["source_file"]
        eid = rule.get("entity_id")
        lg = rule.get("lang", "ka")
        old = rule["old"]
        new = rule["new"]

        if eid:
            ent_rows = con.execute(
                "SELECT id, entity_type, raw_json FROM entity WHERE id = ? AND source_file = ? AND visibility = 'public'",
                (eid, sf),
            ).fetchall()
        else:
            ent_rows = con.execute(
                "SELECT id, entity_type, raw_json FROM entity WHERE source_file = ? AND visibility = 'public'",
                (sf,),
            ).fetchall()

        matched_this_rule = 0
        for er in ent_rows:
            cur_eid = er["id"]
            c_rows = con.execute(
                "SELECT id, claim_type, value FROM claim WHERE entity_id = ? AND lang = ? AND visibility = 'public'",
                (cur_eid, lg),
            ).fetchall()
            c_hit = False
            for cr in c_rows:
                if old in cr["value"]:
                    nv = cr["value"].replace(old, new)
                    c_hit = True
                    matched_this_rule += 1
                    claim_updates += 1
                    if not args.dry_run:
                        con.execute(
                            "UPDATE claim SET value = ?, verified_by = ?, verified_at = ? WHERE id = ?",
                            (nv, args.verified_by, now_iso, cr["id"]),
                        )
                        con.execute(
                            "DELETE FROM claim_fts WHERE entity_id = ? AND claim_type = ? AND lang = ? AND value = ?",
                            (cur_eid, cr["claim_type"], lg, cr["value"]),
                        )
                        con.execute(
                            "INSERT INTO claim_fts(value, entity_id, claim_type, lang) VALUES (?,?,?,?)",
                            (nv, cur_eid, cr["claim_type"], lg),
                        )

            # Update entity.raw_json (or parent tour raw_json for tour_stop)
            target_eid = cur_eid
            raw_str = er["raw_json"]
            if raw_str is None and er["entity_type"] == "tour_stop":
                par = con.execute(
                    "SELECT e.id, e.raw_json FROM relation r JOIN entity e ON e.id = r.to_entity_id WHERE r.from_entity_id = ? AND r.rel_type = 'stop_of'",
                    (cur_eid,),
                ).fetchone()
                if par:
                    target_eid, raw_str = par["id"], par["raw_json"]

            # raw_json holds JSON-escaped text (a quote is \\"), so look for the escaped form too
            old_esc = json.dumps(old, ensure_ascii=False)[1:-1]
            if raw_str and (old in raw_str or old_esc in raw_str):
                raw_obj = json.loads(raw_str)
                new_obj, r_cnt = replace_in_raw(raw_obj, lg, old, new)
                if r_cnt > 0:
                    raw_updates += r_cnt
                    matched_this_rule += r_cnt
                    if not args.dry_run:
                        con.execute(
                            "UPDATE entity SET raw_json = ? WHERE id = ?",
                            (json.dumps(new_obj, ensure_ascii=False, separators=(",", ":")), target_eid),
                        )
            elif c_hit and raw_str:
                # Try syncing even if old wasn't matched cleanly
                pass

        if matched_this_rule == 0:
            unmatched.append((idx, sf, eid, old[:60]))

    if not args.dry_run:
        con.commit()
    con.close()

    print(f"Rules: {len(rules)} | claim updates: {claim_updates} | raw_json field updates: {raw_updates} | unmatched rules: {len(unmatched)}")
    for u in unmatched[:20]:
        print("  UNMATCHED:", u)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
