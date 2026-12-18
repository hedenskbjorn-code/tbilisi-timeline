"""Apply data/curated/register_photo_fixes.json to the photographs ('ph') of the register layer.

site/data/monuments.json is not covered by photo_guard (only sculptures and plaques), and its photographs come from
tools/build_site_data.py, which a rebuild would not reproduce one to one. Each fix takes the named files off an object and/or
puts them on another one; a file that is already where it should be is left alone (idempotent).
Usage: python -P tools/apply_register_photo_fixes.py [--check | --dry-run]
  --check    changes nothing, exit 1 if the layer differs from the fixes
  --dry-run  prints what would change
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LAYER = ROOT / "site/data/monuments.json"
FIXES = ROOT / "data/curated/register_photo_fixes.json"
MAX_PHOTOS = 4


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    check, dry = "--check" in sys.argv, "--dry-run" in sys.argv
    raw = LAYER.read_text(encoding="utf-8")
    doc = json.loads(raw)
    props = {f["properties"]["id"]: f["properties"] for f in doc["features"]}
    fixes = json.loads(FIXES.read_text(encoding="utf-8"))["fixes"]
    problems, changes = [], 0
    for fx in fixes:
        p = props.get(fx["id"])
        if p is None:
            problems.append("object %s is not in the layer" % fx["id"])
            continue
        cur = [t for t in (p.get("ph") or "").split("|") if t]
        new = [t for t in cur if t not in fx["remove"]]
        for t in fx["add"]:
            if t not in new:
                new.append(t)
        if len(new) > MAX_PHOTOS:
            problems.append("object %s would carry %d photographs (limit %d)" % (fx["id"], len(new), MAX_PHOTOS))
            continue
        if new != cur:
            changes += 1
            print("%s: %s -> %s" % (fx["id"], "|".join(cur) or "-", "|".join(new) or "-"))
            if new:
                p["ph"] = "|".join(new)
            else:
                p.pop("ph", None)
                p.pop("phn", None)
    for pr in problems:
        print("PROBLEM:", pr)
    if problems:
        sys.exit(2)
    if check:
        print("register photo fixes: %s" % ("%d object(s) differ" % changes if changes else "all applied"))
        sys.exit(1 if changes else 0)
    if changes and not dry:
        out = json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + ("\n" if raw.endswith("\n") else "")
        LAYER.write_bytes(out.encode("utf-8"))
    print("register photo fixes: %d object(s) %s" % (changes, "would change" if dry else "changed"))


if __name__ == "__main__":
    main()
