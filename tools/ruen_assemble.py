#!/usr/bin/env python3
"""Assembles the candidates for the database (NOT written to the DB or site/):
work/research/results/ruen_final_candidates_20261218.jsonl, one row per (id, lang) with author and checker.
Order to run: ruen_term_check.py -> ruen_term_fix.py -> ruen_apply_patches.py -> ruen_assemble.py"""
import json, os, re, sys, collections
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ruen_term_fix import ECHO
R = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "work/research/results/")
cur = json.load(open(os.path.join(R, "../../../site/data/monuments_desc.json"), encoding="utf-8"))
J = [json.loads(l) for l in open(R + "ruen_judge_20261218.jsonl", encoding="utf-8")]
F = {(r["id"], r["lang"]): r for r in map(json.loads, open(R + "ruen_fixed_20261218.jsonl", encoding="utf-8"))}
AUTH = {"claude": "claude-sonnet-5-5", "tg": "translategemma-12b-it", "gemma4": "gemma-4-26B-A4B-it", "disputed": "translategemma-12b-it", "tg-unjudged": "translategemma-12b-it"}
# cards whose ka changed after the night translation (ka_initials fix): the ru/en were made from the older, cut ka
_old = json.load(open(R + "../archive/2026-12-18_ka_initials/monuments_desc.json.bak", encoding="utf-8"))
KA_CHANGED = {k for k in cur if cur[k].get("ka") != _old.get(k, {}).get("ka")}
if os.path.exists(R + "ruen_ka12_judge.jsonl"):   # these cards were re-translated from the fixed ka
    KA_CHANGED -= {json.loads(l)["id"] for l in open(R + "ruen_ka12_judge.jsonl", encoding="utf-8")}
out = []; c = collections.Counter()
for r in J:
    k = (r["id"], r["lang"]); fx = F.get(k)
    text = ECHO.sub("", fx["text"] if fx else r["best"]).strip()
    author = AUTH[r["best_from"]]; edits = []
    if fx:
        edits = fx["fixed_by"].split("+")
        if "claude-manual" in edits: author = author + " + claude-sonnet-5-5 (manual fix)"
        elif edits: author = author + " + rule fix"
    flags = []
    if r["best_from"] == "disputed": flags.append("disputed")
    if r["verdict"] is None: flags.append("unjudged")
    if r["verdict"] == "minor": flags.append("minor")
    if r["id"] in KA_CHANGED: flags.append("ka_changed")
    out.append({"id": r["id"], "lang": r["lang"], "text": text, "author": author, "checked_by": "gemma-4-26B-A4B-it" if r["verdict"] else None,
                "verdict": r["verdict"], "best_from": r["best_from"], "edits": edits, "flags": flags,
                "needs_review": bool({"disputed", "unjudged", "ka_changed"} & set(flags)), "ka": cur[r["id"]]["ka"]})
    c[author.split(" + ")[0] + (" +fix" if " + " in author else "")] += 1
with open(R + "ruen_final_candidates_20261218.jsonl", "w", encoding="utf-8") as f:
    for r in out: f.write(json.dumps(r, ensure_ascii=False) + "\n")
print("rows", len(out), "needs_review", sum(r["needs_review"] for r in out)); print(dict(c))
