"""Index of earlier names of the encyclopedia "Tbilisi. Streets, avenues, squares" (2008), PDF p. 213-240 (2026-12-02).
Input: tools/enc_gaps_index/batch_NN_result.json (Gemini, task enc3b; a copy of the files from the Desktop) and work/research/tasks/enc3b_items.json (the OCR lines).
Each line is "old name, იხ. new name[, new name]". A line with status "ok" gives the old name to the street of the site that has the target name (found here by the Georgian name, NOT by the on_site flag of
the model, which proved wrong for 183 lines) as a name without a year ("undated"), because the index has no years. A name that differs only in the district in the parentheses ("X (Saburtalo)" and "X (Old Kukia)") is listed, not loaded. Not loaded: status unsure / not_a_rename (listed), a target that no street of the site has (listed), a target name that two streets of the site share (listed: the district is
needed), a name that the street already has (now, interval or undated; counted), a name that is the present name of another street (listed), a failed check (listed).
Checks: the quotation is a verbatim part of the OCR line; ka Georgian, ru Cyrillic, en Latin.
Default is a dry run: nothing is written, neither the site nor the report. --apply writes street_names.json (notes are not changed) and extends the report work/research/results/street_enc_index_report.json
(the list "added" only grows: a repeated run does not erase the evidence of the first one).
Idempotent. Usage: python -P tools/apply_enc_index.py [--apply] [--dump FILE]
"""
import collections
import glob
import gzip
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_enc_spec as B  # noqa: E402
import apply_enc_gaps as G  # noqa: E402

sq = G.sq


def forms(ka):
    return {B.norm_name(f) for f in B.name_forms(ka)}


def district(ka):
    m = re.search(r"\(([^)]+)\)\s*$", ka)
    return re.sub(r"\s+", "", m.group(1)) if m else ""


def has_name(st, ka):
    """'same' (the name or a form of it is on the street, with the same district), 'district' (the same name with another district), None."""
    f, d = forms(ka), district(ka)
    res = None
    names = [st["now"]["ka"]] + [iv[2]["ka"] for iv in st["iv"] if iv[2]] + [u["ka"] for u in st.get("undated", [])]
    for n in names:
        if forms(n) & f:
            if district(n) == d:
                return "same"
            res = "district"
    return res


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    apply = "--apply" in sys.argv
    items = {x["id"]: x for x in json.load(open(os.path.join(ROOT, "work", "research", "tasks", "enc3b_items.json"), encoding="utf-8"))}
    res = {}
    for f in sorted(glob.glob(os.path.join(ROOT, "tools", "enc_gaps_index", "batch_*_result.json"))):
        for r in json.load(open(f, encoding="utf-8")):
            res[r["id"]] = r
    pn = os.path.join(ROOT, "site", "data", "street_names.json")
    raw = open(pn, "rb").read().decode("utf-8")
    names = json.loads(raw)
    assert json.dumps(names, ensure_ascii=False, separators=(",", ":")) == raw, "unexpected layout"
    sn = names["streets"]
    by_ka = collections.defaultdict(list)
    for s in sn:
        for k in forms(s["now"]["ka"]):
            by_ka[k].append(s)
    now_forms = {k: ss for k, ss in by_ka.items()}
    cnt = collections.Counter()
    listed = collections.defaultdict(list)
    added = []
    for rid in sorted(items):
        it, r = items[rid], res.get(rid)
        if r is None:
            listed["no result"].append(rid)
            continue
        if r["status"] != "ok":
            listed["status " + r["status"]].append({"id": rid, "old": r["old"]["ka"] if r.get("old") else it["old"], "note": r.get("note", ""), "on_site": [t["ka"] for t in r.get("targets", []) if t.get("on_site")]})
            continue
        tgs = r["targets"]
        if not tgs:
            listed["no target"].append({"id": rid, "old": r["old"]["ka"]})
            continue
        o = r["old"]
        errs = []
        if sq(r["quote"]) not in sq(it["line"]):
            errs.append("quotation")
        if not G.GE.search(o["ka"]) or G.CY.search(o["ka"]) or not G.CY.search(o["ru"]) or G.GE.search(o["ru"]) or not G.LAT.search(o["en"]) or G.CY.search(o["en"]) or G.GE.search(o["en"]):
            errs.append("script of the old name")
        if errs:
            listed["checks failed"].append({"id": rid, "why": errs})
            continue
        of = forms(o["ka"])
        other_now = [s for k in of for s in now_forms.get(k, [])]
        for t in tgs:
            cand = list({id(s): s for k in sorted(forms(t["ka"])) for s in by_ka.get(k, [])}.values())      # all forms of the name: a set has no order
            if len(cand) != 1:
                listed["target: %s on the site" % ("ambiguous" if cand else "not found")].append({"id": rid, "old": o["ka"], "target": t["ka"], "n": len(cand), "on_site_flag": bool(t.get("on_site"))})
                continue
            st = cand[0]
            if other_now and all(s is not st for s in other_now):
                listed["old name is the present name of another street"].append({"id": rid, "old": o["ka"], "target": t["ka"]})
                continue
            h = has_name(st, o["ka"])
            if h == "same":
                cnt["already on the street"] += 1
                continue
            if h == "district":
                listed["the same name with another district"].append({"id": rid, "old": o["ka"], "street": st["now"]["en"]})
                continue
            u = {"ru": o["ru"], "en": o["en"], "ka": o["ka"]}
            st.setdefault("undated", []).append(u)
            cnt["added"] += 1
            cnt["added: the model said the target is not on the site"] += 0 if t.get("on_site") else 1
            added.append({"id": rid, "page": it["p"], "street": st["now"]["en"], "old": u, "quote": r["quote"], "on_site_flag": bool(t.get("on_site"))})
    print(dict(cnt))
    for k, v in listed.items():
        print("listed: %s: %d" % (k, len(v)))
    streets = len({a["street"] for a in added})
    print("streets that get a name: %d" % streets)
    new = json.dumps(names, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    old = raw.encode("utf-8")
    print("street_names.json: %d -> %d bytes (%+d); gzip %d -> %d (%+d)" % (len(old), len(new), len(new) - len(old), len(gzip.compress(old, 9)), len(gzip.compress(new, 9)), len(gzip.compress(new, 9)) - len(gzip.compress(old, 9))))
    if "--dump" in sys.argv:                       # a copy of the result for a look, outside the repository
        json.dump({"added": added, "listed": listed}, open(sys.argv[sys.argv.index("--dump") + 1], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    if apply:
        rp = os.path.join(ROOT, "work", "research", "results", "street_enc_index_report.json")
        prev = json.load(open(rp, encoding="utf-8")) if os.path.exists(rp) else {"added": []}
        seen = {(a["id"], a["street"], a["old"]["ka"]) for a in prev["added"]}
        prev["added"] += [a for a in added if (a["id"], a["street"], a["old"]["ka"]) not in seen]
        prev["listed"] = listed
        prev["counts_last_run"] = dict(cnt)
        json.dump(prev, open(rp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        if added:
            open(pn, "wb").write(new)
        print("written: %d added in this run, %d in the report" % (len(added), len(prev["added"])))
    elif not apply:
        print("dry run: nothing is written to the site")


if __name__ == "__main__":
    main()
