"""Applies the guard of the photographs (data/curated/photo_guard.json, rules in tools/photo_guard.py) to the files of the layers site/data/sculptures.json and site/data/plaques.json:
the photograph that a rule forbids is taken off the object ("ph" becomes "", the flag "phn" goes) and the records of the photographs that no object uses any more are removed from "photos" of the file.
Why not tools/apply_monuments.py: its output does not reproduce the published files (years and streets of dozens of objects differ), so the published files are cleaned in place; apply_monuments.py uses the same guard for the future.
Idempotent: a second run changes nothing. Usage: python -P tools/apply_photo_guard.py [--dry-run]
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import photo_guard  # noqa: E402

R = photo_guard.R


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    guard = photo_guard.load()
    total = 0
    for fn in ("sculptures.json", "plaques.json"):
        p = os.path.join(R, "site", "data", fn)
        raw = open(p, "rb").read().decode("utf-8")
        doc = json.loads(raw)
        bad = photo_guard.violations(doc["items"], guard)
        print("%s: %d photographs forbidden" % (fn, len(bad)))
        for oid, f, rule in bad:
            it = next(x for x in doc["items"] if x["id"] == oid)
            print("   %-18s %-11s %-34s | %s" % (oid, rule, (it["n"].get("en") or it["n"].get("ru") or "?")[:34], f[5:70]))
        if not bad:
            continue
        compact = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
        if compact != raw and compact + "\n" != raw:
            raise SystemExit("unexpected layout of %s: nothing written" % fn)
        for oid, f, rule in bad:
            it = next(x for x in doc["items"] if x["id"] == oid)
            it["ph"] = ""
            it.pop("phn", None)
        used = {x["ph"] for x in doc["items"] if x.get("ph")}
        for k in [k for k in doc["photos"] if k not in used]:
            del doc["photos"][k]
        total += len(bad)
        if not dry:
            out = json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + ("\n" if raw.endswith("\n") else "")
            open(p, "wb").write(out.encode("utf-8"))
    print("forbidden photographs taken off: %d | dry-run: %s" % (total, dry))


if __name__ == "__main__":
    main()
