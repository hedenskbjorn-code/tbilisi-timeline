"""New cards for the streets and other places of the encyclopedia "Tbilisi. Streets, avenues, squares" (2008) that are not on the site yet and have earlier names in the article (2026-12-01).
Input: tools/enc_gaps_b/*.json (the entries of the first pass that are not on the map by the corrected name: only the records with names) and tools/enc_gaps_c/*.json (the places that the main pass did not
list as entries: lanes, dead ends, passages, bridges, embankments, rises, descents and so on; a record of the OCR page: page, ka_now, ru_now, en_now, kind_of_place, intervals, undated).
A card has no line on the map ("nogeom": a card in the search and the street card, like the other 224 streets without a line): now, iv, undated, book; the note in street_notes.json is made from the templates of
tools/apply_enc_gaps.py. Not added: a record without names (nothing to show), a name that is on the site already (the street or an earlier name: a person decides), an English name that is taken (the key of the note),
a record whose quotation is not a part of the text. The list of the not added is work/research/results/street_enc_cards_held.json; the evidence is street_enc_cards_evidence.json.
Idempotent. Usage: python -P tools/apply_enc_new_cards.py [--dry-run]
"""
import collections
import glob
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_enc_spec as B  # noqa: E402
import apply_enc_gaps as G  # noqa: E402

sq = G.sq
BOOK = "Tbilisi. Streets, avenues, squares (თბილისი. ქუჩები, გამზირები, მოედნები), 2008, PDF p. %s"


def page_texts():
    t = open(os.path.join(ROOT, "data", "cache", "ocr", "tbilisi_streets_2008.txt"), encoding="utf-8", errors="replace").read()
    parts = re.split(r"\n=====PAGE (\d+)=====\n", t)
    return {int(parts[i]): sq(parts[i + 1]) for i in range(1, len(parts) - 1, 2)}


def check(rec, text):
    errs = []
    for i in rec.get("intervals", []) + rec.get("undated", []):
        if sq(i["quote"]) not in text:
            errs.append("quotation: " + i["quote"][:40])
        if not G.GE.search(i["ka"]) or G.CY.search(i["ka"]):
            errs.append("ka: " + i["ka"])
        if not G.CY.search(i["ru"]) or G.GE.search(i["ru"]):
            errs.append("ru: " + i["ru"])
        if not G.LAT.search(i["en"]) or G.CY.search(i["en"]) or G.GE.search(i["en"]):
            errs.append("en: " + i["en"])
    prev = None
    for i in rec.get("intervals", []):
        if not (i["from"] < i["to"]) or i["kind"] not in G.LAB_KA:
            errs.append("interval %s-%s %s" % (i["from"], i["to"], i["kind"]))
        if prev is not None and i["from"] < prev:
            errs.append("not ordered")
        prev = i["to"]
        yrs = set(re.findall(r"(?<!\d)(1[0-9]{3})(?!\d)", i["quote"])) | set(G.rec_ocr(i).values())
        if i["kind"] in ("exact", "plan") and str(i["from"]) not in yrs:
            errs.append("year %d not in the quotation" % i["from"])
    nm = (rec["ka_now"], rec["ru_now"], rec["en_now"])
    if not G.GE.search(nm[0]) or G.CY.search(nm[0]) or not G.CY.search(nm[1]) or G.GE.search(nm[1]) or not G.LAT.search(nm[2]) or G.CY.search(nm[2]) or G.GE.search(nm[2]):
        errs.append("the present name: %s" % (nm,))
    return errs


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    ents = {e["id"]: e for e in json.load(open(os.path.join(ROOT, "data", "cache", "enc2008_entries.json"), encoding="utf-8"))}
    pages = page_texts()
    pn, pt = os.path.join(ROOT, "site", "data", "street_names.json"), os.path.join(ROOT, "site", "data", "street_notes.json")
    rn, rt = open(pn, "rb").read().decode("utf-8"), open(pt, "rb").read().decode("utf-8")
    names, notes = json.loads(rn), json.loads(rt)
    assert json.dumps(names, ensure_ascii=False, separators=(",", ":")) == rn and json.dumps(notes, ensure_ascii=False, separators=(",", ":")) == rt, "unexpected layout"
    sn = names["streets"]
    ka_set = {B.norm_name(s["now"]["ka"]) for s in sn}
    ka_set |= {B.norm_name(f) for s in sn for f in B.name_forms(s["now"]["ka"])}
    en_set = {s["now"]["en"] for s in sn} | set(notes["notes"])
    already = {(x["now"]["ka"], x["now"]["en"]) for x in sn if x.get("nogeom")}
    cnt = collections.Counter()
    cand = []
    for f in sorted(glob.glob(os.path.join(ROOT, "tools", "enc_gaps_b", "*.json"))):
        for r in json.load(open(f, encoding="utf-8")):
            cand.append(("B", r, ents[r["id"]]["page"], sq(ents[r["id"]]["text_long"] or ents[r["id"]]["text"]), r["id"]))
    for f in sorted(glob.glob(os.path.join(ROOT, "tools", "enc_gaps_c", "*.json"))):
        for r in json.load(open(f, encoding="utf-8")):
            cand.append(("C", r, r["page"], pages.get(r["page"], "") + " " + pages.get(r["page"] + 1, ""), "C%03d" % r["page"]))
    held, evid, added = [], [], []
    seen = set()
    for src, r, page, text, rid in cand:
        if not (r.get("intervals") or r.get("undated")) or r.get("status") in ("none", "skip"):
            cnt["no names"] += 1
            continue
        if (r["ka_now"], r["en_now"]) in already:
            cnt["already added"] += 1
            continue
        if src == "B" and (any(B.norm_name(f) in ka_set for f in B.name_forms(r["ka_now"])) or r["en_now"] in en_set):
            cnt["B: on the site (merged by apply_enc_b.py)"] += 1
            continue
        if any(B.norm_name(f) in ka_set for f in B.name_forms(r["ka_now"])):
            held.append({"src": src, "page": page, "ka": r["ka_now"], "why": "the name is on the site already"})
            cnt["held: on the site"] += 1
            continue
        if r["en_now"] in en_set or (r["ka_now"], r["en_now"]) in seen or r["en_now"] in {a["now"]["en"] for a in added}:
            held.append({"src": src, "page": page, "ka": r["ka_now"], "en": r["en_now"], "why": "the English name is taken (namesake or a duplicate)"})
            cnt["held: en name taken"] += 1
            continue
        errs = check(r, text)
        if errs:
            held.append({"src": src, "page": page, "ka": r["ka_now"], "why": "checks: %s" % errs[:2]})
            cnt["held: checks"] += 1
            continue
        seen.add((r["ka_now"], r["en_now"]))
        st = {"now": {"ru": r["ru_now"], "en": r["en_now"], "ka": r["ka_now"]}, "iv": [[i["from"], i["to"], {"ru": i["ru"], "en": i["en"], "ka": i["ka"]}] for i in r.get("intervals", [])]}
        if r.get("undated"):
            st["undated"] = [{"ru": u["ru"], "en": u["en"], "ka": u["ka"]} for u in r["undated"]]
        st["book"] = BOOK % page
        st["nogeom"] = True
        added.append(st)
        notes["notes"][r["en_now"]] = G.note_for(r, st)
        evid.append({"src": src, "id": rid, "page": page, "kind": r.get("kind_of_place"), "now": st["now"], "intervals": r.get("intervals", []), "undated": r.get("undated", [])})
        cnt["added (%s)" % src] += 1
    print(dict(cnt))
    print("held: %d" % len(held))
    if added and not dry:
        names["streets"] = sn + added
        open(pn, "wb").write(json.dumps(names, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        open(pt, "wb").write(json.dumps(notes, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        res = os.path.join(ROOT, "work", "research", "results")
        json.dump(held, open(os.path.join(res, "street_enc_cards_held.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        ep = os.path.join(res, "street_enc_cards_evidence.json")
        prev = json.load(open(ep, encoding="utf-8")) if os.path.exists(ep) else []
        json.dump(prev + evid, open(ep, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
