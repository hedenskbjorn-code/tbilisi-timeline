"""Applies data/curated/religious_denomination_changes.json to the finished site/data/religious.json (idempotent; changes nothing else).
The icon of a building changes with its denomination: the old record keeps its 'rid' and gets 'rel' (old) and 'to' (the year of the change); a new record (id from the table, no 'rid') gets the new 'rel' and 'from'.
Usage: python -P tools/apply_religious_denomination_changes.py [--check]
"""
import copy, json, os, sys

R = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
F = os.path.join(R, "site", "data", "religious.json")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    tab = json.load(open(os.path.join(R, "data", "curated", "religious_denomination_changes.json"), encoding="utf-8"))["changes"]
    raw = open(F, "rb").read()
    data = json.loads(raw.decode("utf-8"))
    changed = 0
    for oid, c in tab.items():
        i = next(k for k, x in enumerate(data) if x["id"] == oid)
        old = data[i]
        if old.get("to") == c["year"] and old["rel"] == c["old_rel"] and any(x["id"] == c["new_id"] for x in data):
            continue                                              # done
        base = copy.deepcopy(old)
        for l in ("ru", "en", "ka"):
            if c["old_note_add"][l] not in old["note"][l]:
                old["note"][l] = old["note"][l].rstrip() + " " + c["old_note_add"][l]
        old["rel"], old["to"] = c["old_rel"], c["year"]
        new = copy.deepcopy(base)
        new.pop("rid", None); new.pop("dapprox", None)
        new.update({"id": c["new_id"], "rel": c["new_rel"], "from": c["year"], "date": str(c["year"]), "src": []})
        new["note"] = {l: c["new_note_add"][l] for l in ("ru", "en", "ka")}
        if not any(x["id"] == c["new_id"] for x in data):
            data.insert(i + 1, new)
        changed += 1
    out = json.dumps(data, ensure_ascii=False, indent=1).encode("utf-8") if raw.startswith(b"[\n ") else json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    print("changed:", changed, "| bytes:", len(raw), "->", len(out), "| indent style kept:", raw.startswith(b"[\n "))
    if "--check" in sys.argv:
        raise SystemExit(0 if out == raw else 1)
    if out != raw:
        open(F, "wb").write(out)


if __name__ == "__main__":
    main()
