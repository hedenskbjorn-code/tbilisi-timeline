"""Applies data/curated/monuments_lifespan.json to the finished site/data/sculptures.json (idempotent; changes nothing else).
Why not tools/apply_monuments.py: since the freeze of 2026-12-03 the files of the layers are no longer rebuilt from the caches (a rebuild changes hundreds of fields that were corrected later), so the curated lifespan data is written into the file itself.
  "end":    {id: {y1, u, q}} -> item["y1"] (the first year without the monument), item["yq"] = {u, q} (state source and a verbatim quotation)
  "photos": {id: [titles]}   -> item["ph"] = "a|b|c|d" (the first stays the main one), the entries of data/cache/monument_photos.json go into "photos" of the file
Usage: python -P tools/apply_monument_lifespan.py [--check]
"""
import json, os, sys

R = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
F = os.path.join(R, "site", "data", "sculptures.json")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    life = json.load(open(os.path.join(R, "data", "curated", "monuments_lifespan.json"), encoding="utf-8"))
    cache = json.load(open(os.path.join(R, "data", "cache", "monument_photos.json"), encoding="utf-8"))
    raw = open(F, "rb").read()
    d = json.loads(raw.decode("utf-8"))
    items = {x["id"]: x for x in d["items"]}
    changed = 0
    for i, e in life["end"].items():
        it = items[i]
        want = (e["y1"], {"u": e["u"], "q": e["q"], **({"sec": 1} if e.get("sec") else {})})          # "sec": 1 = a secondary source (Wikipedia); a state source replaces it
        if (it.get("y1"), it.get("yq")) != want:
            it["y1"], it["yq"] = want; changed += 1
    for i, titles in life["photos"].items():
        it = items[i]
        cur = [x for x in (it.get("ph") or "").split("|") if x]
        new = cur + [t for t in titles if t not in cur]
        for t in new:
            c = cache.get(t)
            if not (c and c.get("thumb")):
                raise SystemExit("no photo info for " + t)
            if t not in d["photos"]:
                d["photos"][t] = {k: c[k] for k in ("thumb", "page", "author", "license", "w", "h")}
        if new != cur:
            it["ph"] = "|".join(new); changed += 1
    out = json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    print("changed:", changed, "| bytes:", len(raw), "->", len(out))
    if "--check" in sys.argv:
        raise SystemExit(0 if out == raw else 1)
    if out != raw:
        open(F, "wb").write(out)


if __name__ == "__main__":
    main()
