"""The guard of the photographs of objects (data/curated/photo_guard.json). The same rules are in tests/lib/photo_guard.mjs (they stop the deploy): change both together.

  near-only  : the photograph was found only by the nearness of its geotag (flag "phn") and the pair (object, file) is not approved
  blocklist  : the pair (object, file) was rejected by a person
  deny-title : the title of the file carries a word of "deny_title_patterns" (graffiti, protest, bus ...) and the pair is not approved

A missing photograph is better than a photograph of something else (the rule of tools/filter_photos.py).
Used by tools/apply_monuments.py (a regeneration cannot bring a rejected photograph back) and by tools/apply_photo_guard.py (cleans the files of the layers).
"""
import json
import os
import re

R = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PATH = os.path.join(R, "data", "curated", "photo_guard.json")


def load(path=PATH):
    g = json.load(open(path, encoding="utf-8"))
    return {
        "approved": {(a["id"], a["file"]) for a in g.get("approved", [])},
        "blocked": {(a["id"], a["file"]) for a in g.get("blocklist", [])},
        "deny": [re.compile(p, re.I) for p in g.get("deny_title_patterns", [])],
    }


def rule_for(guard, obj_id, file, near=False):
    """The name of the rule that forbids the photograph, or None when it may be shown."""
    if not file:
        return None
    key = (obj_id, file)
    if key in guard["blocked"]:
        return "blocklist"
    if key in guard["approved"]:
        return None
    if near:
        return "near-only"
    if any(r.search(file) for r in guard["deny"]):
        return "deny-title"
    return None


def violations(items, guard):
    out = []
    for it in items:
        ph = it.get("ph")
        if not ph:
            continue
        near = bool(it.get("phn"))
        for file in (x.strip() for x in str(ph).split("|") if x.strip()):
            rule = rule_for(guard, it["id"], file, near)
            if rule:
                out.append((it["id"], file, rule))
    return out
