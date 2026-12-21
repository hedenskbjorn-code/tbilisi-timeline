#!/usr/bin/env python3
"""Applies work/research/results/ruen_manual_patches_20261218.json (hand-written by Claude from the Georgian original)
on top of ruen_fixed (or the judged best). Each `old` must occur exactly once; None = append; __WHOLE__ = whole text.
Writes ruen_fixed_20261218.jsonl back (adds fixed_by 'claude-manual')."""
import json, os, sys
sys.stdout.reconfigure(encoding="utf-8")
R = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "work/research/results/")
J = {(r["id"], r["lang"]): r for r in map(json.loads, open(R + "ruen_judge_20261218.jsonl", encoding="utf-8"))}
F = {(r["id"], r["lang"]): r for r in map(json.loads, open(R + "ruen_fixed_20261218.jsonl", encoding="utf-8"))}
bad = 0
PRE = {k for k, r in F.items() if "claude-manual" in r["fixed_by"]}   # patched by an earlier run: leave alone (re-run safe)
for p in json.load(open(R + "ruen_manual_patches_20261218.json", encoding="utf-8")):
    k = (p["id"], p["lang"]); base = F[k]["text"] if k in F else J[k]["best"]
    if k in PRE: continue
    if p["old"] is None: t = base.rstrip() + " " + p["new"]
    elif p["old"] == "__WHOLE__": t = p["new"]
    elif base.count(p["old"]) == 1: t = base.replace(p["old"], p["new"])
    else: print("NOT APPLIED", k, base.count(p["old"]), p["old"][:50]); bad += 1; continue
    F[k] = {"id": k[0], "lang": k[1], "text": t, "fixed_by": (F[k]["fixed_by"] + "+" if k in F else "") + "claude-manual"}
with open(R + "ruen_fixed_20261218.jsonl", "w", encoding="utf-8") as f:
    for r in F.values(): f.write(json.dumps(r, ensure_ascii=False) + "\n")
print("rows in fixed", len(F), "not applied", bad)
