#!/usr/bin/env python3
"""Builds the staging package for tools/kb/load_staging.py from ruen_final_candidates_20261218.jsonl.
Per card: one `ka` claim (verbatim register excerpt, extracted_by 'register') + ru/en `description` claims (status draft,
visibility private, author in extracted_by, checking model in verified_by, verdict/flags/edits in meta_json).
Quote = first <= 30 words of the Georgian excerpt (a substring of the register passport). Writes the package only."""
import json, os, sys
sys.stdout.reconfigure(encoding="utf-8")
R = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "work/research/results/")
rows = [json.loads(l) for l in open(R + "ruen_final_candidates_20261218.jsonl", encoding="utf-8")]
RUN = "ruen_night_20261218"
def tag(r):
    a = r["author"]
    if a.startswith("claude-sonnet-5-5") and " + " not in a: return "claude-sonnet-5-5"
    base = a.split(" + ")[0]
    if "claude-sonnet-5-5" in a: return base + " + claude-sonnet-5-5"
    if "rule fix" in a: return base + " + rule-fix"
    return base
def quote(ka):
    w = ka.split(" ")
    return " ".join(w[:30])
sources, claims, seen = [], [], set()
for r in rows:
    i = r["id"]; ent = "TB/monument:" + i; key = f"https://memkvidreoba.gov.ge/immovable-monument/{i}"
    if i not in seen:
        seen.add(i)
        sources.append({"key": key, "kind": "web", "title": f"კულტურული მემკვიდრეობის პორტალი (№{i})", "url": key,
                        "host": "memkvidreoba.gov.ge", "lang": "ka", "license": None})
        claims.append({"entity_id": ent, "claim_type": "description", "lang": "ka", "value": r["ka"], "source_key": key,
                       "quote": quote(r["ka"]), "status": "draft", "extracted_by": "register", "verified_by": None,
                       "visibility": "private", "meta_json": json.dumps({"run": RUN, "note": "verbatim register passport excerpt = monuments_desc.json ka"}, ensure_ascii=False)})
    claims.append({"entity_id": ent, "claim_type": "description", "lang": r["lang"], "value": r["text"], "source_key": key,
                   "quote": quote(r["ka"]), "status": "draft", "extracted_by": tag(r),
                   "verified_by": r["checked_by"], "verified_at": "2026-12-18" if r["checked_by"] else None, "visibility": "private",
                   "meta_json": json.dumps({"run": RUN, "best_from": r["best_from"], "verdict": r["verdict"], "flags": r["flags"],
                                            "edits": r["edits"], "needs_review": r["needs_review"],
                                            "translator": "translategemma-12b-it (llama.cpp, tools/night_translate_ruen.py)",
                                            "checker": "gemma-4-26B-A4B-it (tools/night_judge_ruen.py, A/B arbitration)",
                                            "source_text": "monuments_desc.json ka"}, ensure_ascii=False)})
json.dump({"sources": sources, "entities": [], "claims": claims, "relations": [], "media": []},
          open(R + "ruen_night_20261218_staging.json", "w", encoding="utf-8"), ensure_ascii=False)
print("sources", len(sources), "claims", len(claims))
