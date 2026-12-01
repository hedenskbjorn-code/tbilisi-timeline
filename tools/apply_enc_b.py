"""Earlier names of the streets that the encyclopedia "Tbilisi. Streets, avenues, squares" (2008) names and that are already on the map under a corrected spelling of the title (2026-12-01).
Input: tools/enc_gaps_b/partB_batch_*_result.json (Gemini answers for the entries that the first pass could not match by the OCR title; a record: id, ka_now, ru_now, en_now, intervals, undated).
The street is found by the corrected name (build_enc_spec.name_forms) or by the English name; a namesake pair (two entries with one corrected name) is skipped (a person decides).
For every interval of a record:
  * no existing interval overlaps: added;
  * an overlapping existing interval with the same names: nothing;
  * an overlapping interval with another wording: "the article is fuller" (the old names are a part of the new ones: added words such as "(a section)", "(Tumanishvili)", "then ...") is replaced by the article;
    the article is shorter or the same (the site is fuller or equal): kept; a different name is replaced only when the key word is confirmed by the quotation (similarity 0.8 or more and 0.1 above the old name);
    otherwise the whole record is held back (data/ held list) for a look at the printed page.
Every record passes the checks of apply_enc_gaps (quotation is a part of the own article, scripts, order, years). The replaced values are written to work/research/results/street_enc_replaced.json, the held back ones to street_enc_held.json.
Usage: python -P tools/apply_enc_b.py [--dry-run]
"""
import collections
import difflib
import glob
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_enc_spec as B  # noqa: E402
import apply_enc_gaps as G  # noqa: E402

# decisions of 2026-12-01 after a look at the printed pages of the held records (PDF p. 18, 195) and the quotations: FORCE = the article is taken as it is; UND_ONLY = only the names without a year; SKIP = the site is fuller or equal
FORCE = {"E0036", "E0058", "E0194", "E0786", "E0809"}
UND_ONLY = {"E0204", "E0239"}
SKIP = {"E0294", "E0559"}
STOP = {"и", "затем", "участок", "улица", "улицы", "переулок", "тупик", "проспект", "площадь", "спуск", "подъём", "подъем", "шоссе", "1-й", "2-й", "i", "ii", "iii"}
sq = G.sq


def toks(s):
    s = re.sub(r"\([^)]*\)", " ", s.lower())
    return {t for t in re.findall(r"[а-яё]{3,}", s) if t not in STOP}


def toks_full(s):
    return {t for t in re.findall(r"[а-яё]{3,}", s.lower()) if t not in STOP}


def kscore(name, text):
    ws = [w for w in re.findall(r"[Ⴀ-ჿ]+", name) if len(w) > 4 and w not in ("ქუჩა", "ქუჩის", "შესახვევი")]
    if not ws:
        return 0
    w = max(ws, key=len)
    return max((difflib.SequenceMatcher(None, w[:max(5, len(w) - 3)], t[:len(w)]).ratio() for t in re.findall(r"[Ⴀ-ჿ]+", text)), default=0)


def verdict(old, new, quote, force=False):
    """'same' / 'shorter' (the site is fuller) / 'fuller' (the article adds) / 'confirmed' (another name, confirmed by the quotation) / 'hold'."""
    ka_a, ka_b = re.sub(r"\s+", " ", old["ka"]).strip(), re.sub(r"\s+", " ", new["ka"]).strip()
    if ka_a == ka_b or difflib.SequenceMatcher(None, ka_a, ka_b).ratio() >= 0.88:
        return "same"                                          # the same Georgian name (the Russian and English forms differ in the wording only)
    a, b = toks_full(old["ru"]), toks_full(new["ru"])
    a2, b2 = toks(old["ru"]), toks(new["ru"])
    if a == b or a2 == b2 and not (a ^ b):
        return "same"
    if a < b:
        return "fuller"
    if b < a:
        return "shorter"
    sn, so = kscore(new["ka"], quote), kscore(old["ka"], quote)
    return "confirmed" if force or (sn >= 0.8 and sn - so >= 0.1) else "hold"


def check(rec, ent):
    errs = []
    text = sq(ent["text_long"] or ent["text"])
    prev = None
    for i in rec.get("intervals", []) + rec.get("undated", []):
        if sq(i["quote"]) not in text:
            errs.append("quotation: " + i["quote"][:40])
        if not G.GE.search(i["ka"]) or G.CY.search(i["ka"]):
            errs.append("ka: " + i["ka"])
        if not G.CY.search(i["ru"]) or G.GE.search(i["ru"]):
            errs.append("ru: " + i["ru"])
        if not G.LAT.search(i["en"]) or G.CY.search(i["en"]) or G.GE.search(i["en"]):
            errs.append("en: " + i["en"])
    for i in rec.get("intervals", []):
        if not (i["from"] < i["to"]) or i["kind"] not in G.LAB_KA:
            errs.append("interval %s" % i)
        if prev is not None and i["from"] < prev:
            errs.append("not ordered")
        prev = i["to"]
        yrs = set(re.findall(r"(?<!\d)(1[0-9]{3})(?!\d)", i["quote"])) | set(G.rec_ocr(i).values())
        if i["kind"] in ("exact", "plan") and str(i["from"]) not in yrs:
            errs.append("year %d not in the quotation" % i["from"])
    return errs


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    ents = {e["id"]: e for e in json.load(open(os.path.join(ROOT, "data", "cache", "enc2008_entries.json"), encoding="utf-8"))}
    pn, pt = os.path.join(ROOT, "site", "data", "street_names.json"), os.path.join(ROOT, "site", "data", "street_notes.json")
    rn, rt = open(pn, "rb").read().decode("utf-8"), open(pt, "rb").read().decode("utf-8")
    names, notes = json.loads(rn), json.loads(rt)
    assert json.dumps(names, ensure_ascii=False, separators=(",", ":")) == rn and json.dumps(notes, ensure_ascii=False, separators=(",", ":")) == rt, "unexpected layout"
    by = {B.norm_name(s["now"]["ka"]): s for s in names["streets"]}
    by_en = {s["now"]["en"]: s for s in names["streets"]}
    recs = [r for f in sorted(glob.glob(os.path.join(ROOT, "tools", "enc_gaps_b", "*.json"))) for r in json.load(open(f, encoding="utf-8"))]
    cnt = collections.Counter(r["ka_now"] for r in recs)
    stat, replaced, held = collections.Counter(), [], []
    for rec in recs:
        if not (rec.get("intervals") or rec.get("undated")):
            stat["no names"] += 1
            continue
        if rec["id"] in SKIP:
            stat["skipped by decision"] += 1
            continue
        if rec["id"] in UND_ONLY:
            rec = {**rec, "intervals": []}
        if cnt[rec["ka_now"]] > 1:
            held.append({"id": rec["id"], "why": "namesake pair: two entries with one corrected name"})
            stat["held: namesakes"] += 1
            continue
        ent = ents[rec["id"]]
        st = next((by[B.norm_name(f)] for f in B.name_forms(rec["ka_now"]) if B.norm_name(f) in by), None) or by_en.get(rec["en_now"])
        if st is None:
            stat["not on the map (new street)"] += 1
            continue
        errs = check(rec, ent)
        if errs:
            held.append({"id": rec["id"], "why": "checks: %s" % errs[:2]})
            stat["held: checks"] += 1
            continue
        old_iv = [list(v) for v in st.get("iv", [])]
        remove, add, why_hold, skipped = [], [], None, []
        for i in rec.get("intervals", []):
            ov = [v for v in old_iv if i["from"] < v[1] and v[0] < i["to"]]
            if not ov:
                add.append(i)
                continue
            vs = [(v, verdict(v[2], i, i["quote"], rec["id"] in FORCE)) if v[2] else (v, "open") for v in ov]
            if any(k == "hold" for _, k in vs):
                why_hold = "other name, not confirmed by the quotation: %s → %s" % ([v[2]["ru"] for v, k in vs if k == "hold"], i["ru"])
                break
            if any(k == "open" for _, k in vs):
                why_hold = "overlaps an interval without a name"
                break
            if all(k in ("same", "shorter") for _, k in vs):
                skipped.append((i, ov))
                continue
            for v, k in vs:
                if k in ("fuller", "confirmed"):
                    remove.append((v, i))
            add.append(i)
        gone = [tuple(v[:2]) for v, _ in remove]
        for i, ov in skipped:                          # an interval of the article that equals an old one, whose old interval is replaced by another interval of the article, is added too
            if any(tuple(v[:2]) in gone for v in ov):
                add.append(i)
        if why_hold:
            held.append({"id": rec["id"], "street": ent["name"], "why": why_hold})
            stat["held: unconfirmed name"] += 1
            continue
        rem = [tuple(v[:2]) for v, _ in remove]
        kept = [v for v in old_iv if tuple(v[:2]) not in rem]
        new_iv = kept + [[i["from"], i["to"], {"ru": i["ru"], "en": i["en"], "ka": i["ka"]}] for i in add]
        srt = sorted(new_iv, key=lambda v: v[0])
        if any(a[1] > b[0] for a, b in zip(srt, srt[1:])):
            held.append({"id": rec["id"], "street": ent["name"], "why": "the result would overlap"})
            stat["held: overlap"] += 1
            continue
        old_und = {u["ka"] for u in st.get("undated", [])}
        add_und = [u for u in rec.get("undated", []) if u["ka"] not in old_und]
        if not add and not remove and not add_und:
            stat["nothing new"] += 1
            continue
        st["iv"] = srt if st.get("iv") or srt else st.get("iv", [])
        for u in add_und:
            st.setdefault("undated", []).append({"ru": u["ru"], "en": u["en"], "ka": u["ka"]})
        key = st.get("geom") or st["now"]["en"]
        old_note = notes["notes"].get(key)
        new_note = {}
        for lg, H, LAB, w in (("ru", B.H_RU, B.LAB_RU, "Ранее называлась (год не назван): "), ("en", B.H_EN, B.LAB_EN, "Earlier called (the year is not named): "),
                              ("ka", G.H_KA, G.LAB_KA, "ადრე ერქვა (წელი დასახელებული არ არის): ")):
            text = old_note[lg] if old_note else ""
            extra = []
            for i in add:
                if i[lg] in text:
                    continue
                oldn = next((v[2][lg] for v, j in remove if j is i and v[2][lg] in text and v[2][lg] not in i[lg]), None)      # a name that is a part of the new one is not replaced inside the text: a sentence is added
                if oldn:
                    text = text.replace(oldn, i[lg])
                else:
                    extra.append("%s — %s" % (B.lab(LAB[i["kind"]], i["from"]), i[lg]))
            und = [u[lg] for u in add_und if u[lg] not in text]
            tail = "; ".join(extra) + ("." if extra else "")
            if und:
                tail += (" " if tail else "") + w + "; ".join(und) + "."
            if tail:
                text = (text + " " if text else H) + tail
            new_note[lg] = text
        notes["notes"][key] = new_note
        for v, i in remove:
            replaced.append({"id": rec["id"], "street": ent["name"], "page": ent["page"], "from": i["from"], "to": i["to"], "old": v[2], "new": {"ru": i["ru"], "en": i["en"], "ka": i["ka"]}, "quote": i["quote"]})
        stat["applied"] += 1
        if add or remove:
            stat["applied: intervals"] += len(add)
        stat["replaced intervals"] += len(remove)
    print(dict(stat))
    if not dry and stat["applied"]:
        open(pn, "wb").write(json.dumps(names, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        open(pt, "wb").write(json.dumps(notes, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    res = os.path.join(ROOT, "work", "research", "results")
    if not dry:
        if replaced:                               # a repeated run replaces nothing: the log of the first run stays
            json.dump(replaced, open(os.path.join(res, "street_enc_replaced.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        json.dump(held, open(os.path.join(res, "street_enc_held.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("held back: %d" % len(held))


if __name__ == "__main__":
    main()
