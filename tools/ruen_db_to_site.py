#!/usr/bin/env python3
"""Moves the ru/en description drafts of the register cards from knowledge.sqlite into site/data/monuments_desc.json (owner's «да», 2026-12-18).
Only the keys `ru` and `en` of cards are set. Reviewed entries in
data/curated/register_description_fixes.json supplement or override candidate rows.
They require an exact verified DB claim with the specified source and quote.
The DB is read-only here.
    python -P tools/ruen_db_to_site.py --check    show what would change
    python -P tools/ruen_db_to_site.py --apply    write site/data/monuments_desc.json (copy it first)
"""
import json
import os
import sqlite3
import sys
from pathlib import Path
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DESC = os.path.join(ROOT, "site", "data", "monuments_desc.json")
CAND = os.path.join(ROOT, "work", "research", "results", "ruen_final_candidates_20261218.jsonl")
FIXES = Path(ROOT) / "data" / "curated" / "register_description_fixes.json"
rows = [json.loads(l) for l in open(CAND, encoding="utf-8")]
fixes = json.loads(FIXES.read_text(encoding="utf-8"))["fixes"] if FIXES.is_file() else []
overrides = {(r["id"], r["lang"]): r for r in fixes}
candidate_keys = {(r["id"], r["lang"]) for r in rows}
if len(overrides) != len(fixes) or any(lang not in ("ru", "en") for _, lang in overrides):
    sys.exit("Reviewed entries must identify distinct ru/en fields")
rows.extend(fix for key, fix in overrides.items() if key not in candidate_keys)
db = sqlite3.connect("file:" + os.path.join(ROOT, "data", "db", "knowledge.sqlite").replace("\\", "/") + "?mode=ro", uri=True)
claims = {}
for eid, lang, val in db.execute("select entity_id, lang, value from claim where claim_type='description' and lang in ('ru','en') and status='draft' and entity_id like 'TB/monument:%'"):
    claims.setdefault((eid.split(":")[-1], lang), []).append(val)
verified = set(db.execute("""
    SELECT c.entity_id, c.lang, c.value, s.url, c.quote
    FROM claim c JOIN source s ON s.id = c.source_id
    WHERE c.claim_type = 'description' AND c.status = 'verified' AND c.verified_by IS NOT NULL
"""))
d = json.load(open(DESC, encoding="utf-8"))
chg = same = 0; bad = []
for r in rows:
    k = (r["id"], r["lang"])
    c = d.get(r["id"])
    if c is None: bad.append(k); continue
    text = r["text"]
    fix = overrides.get(k)
    if fix:
        evidence = ("TB/monument:" + k[0], k[1], fix["text"], fix["source_url"], fix["quote"])
        if evidence not in verified or c.get(k[1]) not in (fix["prior_text"], fix["text"]):
            bad.append(k)
            continue
        text = fix["text"]
    elif text not in claims.get(k, []):
        bad.append(k)
        continue
    if c.get(k[1]) == text:
        same += 1
    else:
        chg += 1
        c[k[1]] = text
print(f"rows {len(rows)}: to change {chg}, already equal {same}, not matching the DB / site {len(bad)} {bad[:5]}")
if bad: sys.exit(1)
if "--apply" in sys.argv and chg:
    path = Path(DESC)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temporary.replace(path)
    print("written", DESC)
