"""Earlier names of streets that the encyclopedia "Tbilisi. Streets, avenues, squares" (2008) names in the article of a street and that site/data/street_names.json does not show (2026-12-01).
Input: the batches tools/enc_gaps/*.json (a list of records {id, intervals: [{from, to, kind, ka, ru, en, quote}], undated: [{ka, ru, en, quote}]}); the id is an id of data/cache/enc2008_entries.json.
Every record was read against the text of its own article (the text of an entry also holds the beginning of the next article: only the own article counts). Checks before anything is written:
  * the quotation is a verbatim part of the text of the entry; the street is on the site by the exact Georgian name of the entry; the intervals are ordered, do not overlap each other or an existing interval;
  * the Georgian names are in the Georgian script, the Russian ones in Cyrillic, the English ones in Latin; the years of an interval are in the text of the quotation or are decades ("dec") / "after" / "origin" of the article.
What it does: adds the intervals to "iv" and the names without a year to "undated" of the street, and adds a sentence in the three languages to its note in site/data/street_notes.json (the templates of tools/build_enc_spec.py);
writes the evidence work/research/results/street_enc_gaps_evidence.json. Idempotent. Usage: python -P tools/apply_enc_gaps.py [--dry-run]
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_enc_spec as B  # noqa: E402  (the templates of the notes)

LAB_KA = {"exact": "%d", "plan": "%d (გეგმის ან სიის წელი)", "dec": "%d-იანი წლები (ზუსტი წელი დასახელებული არ არის, რუკაზე პირობითად %d-დან)",
          "after": "%d წლის შემდეგ (ზუსტი წელი დასახელებული არ არის, რუკაზე პირობითად %d-დან)", "origin": "წარმოქმნიდან (რუკაზე პირობითად %d-დან)"}
H_KA = "ენციკლოპედია „თბილისი. ქუჩები, გამზირები, მოედნები“ (2008): "
CY, GE, LAT = re.compile(r"[Ѐ-ӿ]"), re.compile(r"[Ⴀ-ჿ]"), re.compile(r"[A-Za-z]")
sq = lambda s: re.sub(r"\s+", " ", s or "").strip()


def check(rec, ent, street):
    errs = []
    text = sq(ent["text_long"] or ent["text"])
    if street is None:
        return ["the street is not on the site by the Georgian name of the entry"]
    ivs = rec.get("intervals", [])
    for i in ivs + rec.get("undated", []):
        if sq(i["quote"]) not in text:
            errs.append("the quotation is not a part of the text: %s" % i["quote"][:50])
        if not GE.search(i["ka"]) or CY.search(i["ka"]):
            errs.append("ka: " + i["ka"])
        if not CY.search(i["ru"]) or GE.search(i["ru"]):
            errs.append("ru: " + i["ru"])
        if not LAT.search(i["en"]) or CY.search(i["en"]) or GE.search(i["en"]):
            errs.append("en: " + i["en"])
    prev = None
    for i in ivs:
        if not (i["from"] < i["to"]) or i["kind"] not in LAB_KA:
            errs.append("interval %s" % i)
        if prev is not None and i["from"] < prev:
            errs.append("intervals overlap or are not ordered")
        prev = i["to"]
        if any(i["from"] < b and a < i["to"] for a, b, _ in street.get("iv", [])):
            errs.append("the interval %d-%d overlaps an existing one" % (i["from"], i["to"]))
        yrs = set(re.findall(r"(?<!\d)(1[0-9]{3})(?!\d)", i["quote"])) | set((rec_ocr(i)).values())
        if i["kind"] in ("exact", "plan") and str(i["from"]) not in yrs:
            errs.append("the year %d is not in the quotation" % i["from"])
    return errs


def rec_ocr(i):
    return {k: v for k, v in (i.get("ocr_year") or {}).items() if v.isdigit()}


def note_for(rec, street):
    iv, und = rec.get("intervals", []), rec.get("undated", [])
    now = street["now"]
    out = {}
    for lg, H, LAB, w, a_und in (("ru", B.H_RU, B.LAB_RU, "Ранее называлась (год не назван): ", None), ("en", B.H_EN, B.LAB_EN, "Earlier called (the year is not named): ", None), ("ka", H_KA, LAB_KA, "ადრე ერქვა (წელი დასახელებული არ არის): ", None)):
        parts = "; ".join("%s — %s" % (B.lab(LAB[i["kind"]], i["from"]), i[lg]) for i in iv)
        if iv:
            parts += "; %d — %s." % (iv[-1]["to"], now[lg])
        if und:
            parts += (" " if iv else "") + w + "; ".join(u[lg] for u in und) + "."
        out[lg] = H + parts
    return out


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    ents = {e["id"]: e for e in json.load(open(os.path.join(ROOT, "data", "cache", "enc2008_entries.json"), encoding="utf-8"))}
    pn = os.path.join(ROOT, "site", "data", "street_names.json")
    pt = os.path.join(ROOT, "site", "data", "street_notes.json")
    rn, rt = open(pn, "rb").read().decode("utf-8"), open(pt, "rb").read().decode("utf-8")
    names, notes = json.loads(rn), json.loads(rt)
    assert json.dumps(names, ensure_ascii=False, separators=(",", ":")) == rn and json.dumps(notes, ensure_ascii=False, separators=(",", ":")) == rt, "unexpected layout"
    by_ka = {s["now"]["ka"]: s for s in names["streets"]}
    recs = [r for f in sorted(glob.glob(os.path.join(ROOT, "tools", "enc_gaps", "*.json"))) for r in json.load(open(f, encoding="utf-8"))]
    bad, done, evidence = 0, 0, []
    for rec in recs:
        if rec.get("status") in ("none", "skip") or not (rec.get("intervals") or rec.get("undated")):
            continue                                                                      # nothing to add (the answer of Gemini: "none"); "conflict" and "unsure" are read by a person
        ent = ents[rec["id"]]
        street = by_ka.get(ent["name"])
        errs = check(rec, ent, street)
        have = street is not None and all(any(u["ka"] == x["ka"] for u in street.get("undated", [])) for x in rec.get("undated", [])) and all(
            any(v[2] and v[2]["ka"] == x["ka"] and v[0] == x["from"] for v in street.get("iv", [])) for x in rec.get("intervals", []))
        if have:
            continue                                                                      # already applied
        if errs:
            bad += 1
            print("REJECTED", rec["id"], ent["name"], errs)
            continue
        for i in rec.get("intervals", []):
            street.setdefault("iv", []).append([i["from"], i["to"], {"ru": i["ru"], "en": i["en"], "ka": i["ka"]}])
        street["iv"].sort(key=lambda v: v[0])
        for u in rec.get("undated", []):
            street.setdefault("undated", []).append({"ru": u["ru"], "en": u["en"], "ka": u["ka"]})
        key = street.get("geom") or street["now"]["en"]
        nt = note_for(rec, street)
        old = notes["notes"].get(key)
        notes["notes"][key] = {l: ((old[l] + " " + nt[l][len({"ru": B.H_RU, "en": B.H_EN, "ka": H_KA}[l]):]) if old and "(2008)" in old[l] else (old[l] + " " + nt[l] if old else nt[l])) for l in ("ru", "en", "ka")}
        evidence.append({"id": rec["id"], "street": ent["name"], "page": ent["page"], "intervals": rec.get("intervals", []), "undated": rec.get("undated", []), "own_text": sq(ent["text_long"] or ent["text"])[:1200]})
        done += 1
    print("records: %d | applied: %d | rejected: %d | dry-run: %s" % (len(recs), done, bad, dry))
    if bad:
        raise SystemExit("some records did not pass: nothing is written")
    if done and not dry:
        open(pn, "wb").write(json.dumps(names, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        open(pt, "wb").write(json.dumps(notes, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        ep = os.path.join(ROOT, "work", "research", "results", "street_enc_gaps_evidence.json")
        old = json.load(open(ep, encoding="utf-8")) if os.path.exists(ep) else []
        json.dump(old + evidence, open(ep, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
