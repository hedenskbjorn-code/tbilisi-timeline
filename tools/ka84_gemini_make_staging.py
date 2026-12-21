#!/usr/bin/env python3
"""Staging package for tools/kb/load_staging.py: the online-Gemini `ka` text of the 84 register cards that have no passport description.
One `description` claim (lang ka) per card, status draft, visibility private, extracted_by 'gemini-online', quote = the passport text
(a short verbatim register line). Writes the package only."""
import json, os, sys
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import apply_ka_passport_verbatim as m
R = os.path.join(ROOT, "work/research/results/")
g = json.load(open(R + "ka84_gemini_online_all_20261218.json", encoding="utf-8"))
desc = json.load(open(m.DESC, encoding="utf-8")); pas = m.load_passports()
sources, claims = [], []
for i, ka in g.items():
    key = f"https://memkvidreoba.gov.ge/immovable-monument/{i}"
    sources.append({"key": key, "kind": "web", "title": f"კულტურული მემკვიდრეობის პორტალი (№{i})", "url": key,
                    "host": "memkvidreoba.gov.ge", "lang": "ka", "license": None})
    q = " ".join(m.norm(pas[i]).split(" ")[:30])
    claims.append({"entity_id": "TB/monument:" + i, "claim_type": "description", "lang": "ka", "value": ka, "source_key": key,
                   "quote": q, "status": "draft", "extracted_by": "gemini-online", "verified_by": None, "visibility": "private",
                   "meta_json": json.dumps({"run": "ka84_gemini_online_20261218",
                                            "note": "Georgian text of a register object without a passport description, translated by online Gemini (web chat) from the card ru/en text; the owner called it an exact translation on 2026-12-18; same text as in site/data/monuments_desc.json ka",
                                            "source_text_ru": desc[i]["ru"], "source_text_en": desc[i]["en"],
                                            "script_check": "digits equal to ru, no foreign letters"}, ensure_ascii=False)})
json.dump({"sources": sources, "entities": [], "claims": claims, "relations": [], "media": []},
          open(R + "ka84_gemini_online_staging_20261218.json", "w", encoding="utf-8"), ensure_ascii=False)
print("sources", len(sources), "claims", len(claims))
