"""The "conflicts" of the first section of the encyclopedia task (enc3, section A): the places where the article of a street names an earlier name or other years than site/data/street_names.json (2026-12-01).
The article is the source: where it differs from the site, the site is changed by the article (the decision of the owner). Input: the Gemini answers (K = the running number of the "conflict" items in tools/enc_gaps_a/partA_batch_*_result.json;
the quotation of an item is the verbatim part of the entry), the readings of the items are in the table OPS below (read by hand against the quotation; the names of the quotation are OCR-damaged in places, the clean spelling is the one of the article's context).
An operation: "drop" (the intervals of the street that the article replaces), "add" (the intervals of the article), "und" (names without a year; with a hint "until a year", "in a decade" and so on).
The checks: the quotation is in the text of its own entry, the scripts of the three names, no overlap in the result; a name that is already on the street (interval or without a year) is not added twice; a name of "und" that becomes an interval is removed from "und".
Writes the evidence work/research/results/street_enc_a_conflicts_evidence.json. Idempotent. Usage: python -P tools/apply_enc_a_conflicts.py [--dry-run]
"""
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
HINT = {"until": ("до %d", "until %d", "%d წლამდე"), "udec": ("до %d-х годов", "until the %ds", "%d-იან წლებამდე"), "in": ("в списке %d г.", "in the %d list", "%d წლის სიაში"), "indec": ("в %d-е годы", "in the %ds", "%d-იან წლებში")}
UPD = {"ru": "Уточнение по энциклопедии (2008): ", "en": "Corrected by the encyclopedia (2008): ", "ka": "დაზუსტებულია ენციკლოპედიით (2008): "}
UND = {"ru": "Ранее называлась (год не назван): ", "en": "Earlier called (the year is not named): ", "ka": "ადრე ერქვა (წელი დასახელებული არ არის): "}


def N(ru, en, ka):
    return {"ru": ru, "en": en, "ka": ka}


def I(a, b, kind, nm, ocr=None, reuse=None, q=None):
    return {"from": a, "to": b, "kind": kind, "names": nm, "ocr": ocr or {}, "reuse": reuse, "q": q}


def U(nm, hint=None):
    return {"names": nm, "hint": hint}


# K -> (the quotation index, the street, drop, add, und); the numbers K are those of the list "enc3_A_conflicts.md"
OPS = {
    "K3": dict(drop=[], add=[I(1968, 2006, "exact", N("IV переулок И. Гагарина", "Gagarin IV Lane", "ი. გაგარინის IV შესახვევი"))]),
    "K4": dict(drop=[], add=[I(1903, 1930, "plan", N("Ахалцихский переулок", "Akhaltsikhe Lane", "ახალციხის შესახვევი"))]),
    "K5": dict(drop=[], und=[U(N("площадь Мухрани", "Mukhrani Square", "მუხრანის მოედანი"), ("until", 1945))]),
    "K6": dict(drop=[], add=[I(1971, 1996, "exact", N("улица Братьев Гаришвили", "Garishvili Brothers Street", "ძმები გარიშვილების ქუჩა"))]),
    "K7": dict(drop=[], und=[U(N("VI улица посёлка Лоткина", "Lotkin Settlement VI Street", "ლოტკინის დასახლების VI ქუჩა"), ("until", 1968))]),
    "K8": dict(drop=[], und=[U(N("улица Диди Хеивни (участок)", "Didi Kheivani Street (a section)", "დიდი ხეივნის ქუჩა (მონაკვეთი)"), ("until", 1994))]),
    "K9": dict(drop=[(1851, 1913)], add=[I(1841, 1922, "plan", N("Вельяминовская улица", "Velyaminov Street", "ველიამინოვის ქუჩა"), reuse=(1851, 1913))]),
    "K10": dict(drop=[(1923, 1929), (1929, 1933), (1933, 1959)], add=[I(1922, 1932, "exact", None, reuse=(1923, 1929)), I(1932, 1947, "exact", None, ocr={"1032": "1932"}, reuse=(1929, 1933), q="K11"),
                                                                   I(1947, 1959, "exact", None, reuse=(1933, 1959), q="K12")]),
    "K13": dict(drop=[], add=[I(1890, 1923, "exact", N("улица Дондукова-Корсакова", "Dondukov-Korsakov Street", "დონდუკოვ-კორსაკოვის ქუჩა"))]),
    "K14": dict(drop=[], und=[U(N("улица Г. Табидзе", "G. Tabidze Street", "გ. ტაბიძის ქუჩა"), ("until", 1982))]),
    "K16": dict(drop=[], add=[I(1977, 1995, "exact", N("улица П. Какабадзе", "P. Kakabadze Street", "პ. კაკაბაძის ქუჩა"))]),
    "K17": dict(drop=[(1827, 1918)], add=[I(1828, 1918, "exact", N("Паскевич-Эриванская (Эриванская) площадь", "Paskevich-Erivan (Erivan) Square", "პასკევიჩ-ერევანსკის (ერევანსკის) მოედანი"))]),
    "K18": dict(drop=[(1922, 1940)], add=[I(1922, 1938, "exact", None, reuse=(1922, 1940))]),
    "K19": dict(drop=[(1940, 1953)], add=[I(1938, 1953, "exact", None, reuse=(1940, 1953))]),
    "K21": dict(drop=[], und=[U(N("улица «Б»", "“B” Street", "„ბ“ ქუჩა"), ("udec", 1970))]),
    "K23": dict(drop=[], und=[U(N("VII переулок Важа-Пшавела", "Vazha-Pshavela VII Lane", "ვაჟა-ფშაველას VII შესახვევი"), ("until", 1981))]),
    "K24": dict(drop=[], und=[U(N("Мцхетский тупик", "Mtskheta Dead End", "მცხეთის ჩიხი"), ("until", 1965))]),
    "K25": dict(drop=[], und=[U(N("VII улица посёлка Лоткина", "Lotkin Settlement VII Street", "ლოტკინის დასახლების VII ქუჩა"), ("udec", 1970))]),
    "K26": dict(drop=[], und=[U(N("Чеховский переулок", "Chekhov Lane", "ჩეხოვის შესახვევი"), ("until", 2006))]),
    "K27": dict(drop=[], und=[U(N("II переулок З. Палиашвили", "Z. Paliashvili II Lane", "ზ. ფალიაშვილის II შესახვევი"), ("until", 2001))]),
    "K28": dict(drop=[], und=[U(N("улица И. Гагарина", "I. Gagarin Street", "ი. გაგარინის ქუჩა"), ("until", 1981))]),
    "K29": dict(drop=[], und=[U(N("Коджорский переулок", "Kojori Lane", "კოჯრის შესახვევი"), ("until", 1996))]),
    "K30": dict(drop=[(1940, 2003)], add=[I(1940, 1996, "dec", N("улица Милиции, затем улица Н. Накашидзе", "Militsia Street, later N. Nakashidze Street", "მილიციის ქუჩა, შემდეგ ნ. ნაკაშიძის ქუჩა")),
                                          I(1996, 2003, "exact", N("улица И. Накашидзе", "I. Nakashidze Street", "ი. ნაკაშიძის ქუჩა"), ocr={"1096": "1996"})]),
    "K31": dict(drop=[], und=[U(N("7-я улица 1-го посёлка Навтлуги", "Navtlugi Settlement I, 7th Street", "ნავთლუღის I დასახლების VII ქუჩა"), ("until", 1983))]),
    "K33": dict(drop=[], und=[U(N("Макринский тупик", "Makrine Dead End", "მაკრინეს ჩიხი"), ("in", 1903))]),
    "K34": dict(drop=[], und=[U(N("Земели (место)", "Zemeli (the place)", "ზემელი"), ("until", 1959))]),
    "K35": dict(drop=[], und=[U(N("59-я улица посёлка ТЭМЗ", "TEMZ Settlement 59th Street", "თემქის დასახლების 59-ე ქუჩა"), ("until", 1968))]),
    "K36": dict(drop=[(1940, 1990)], add=[I(1940, 1990, "dec", N("2-я Пионерская улица", "Pioner Street II", "პიონერის II ქუჩა"))]),
    "K37": dict(drop=[], und=[U(N("часть Авчальского шоссе", "Part of the Avchala Highway", "ავჭალის გზატკეცილის ნაწილი"), ("until", 1990))]),
    "K38": dict(drop=[], und=[U(N("улица Н. Кипшидзе (участок)", "N. Kipshidze Street (a section)", "ნ. ყიფშიძის ქუჩა (მონაკვეთი)"), ("until", 2003))]),
    "K39": dict(drop=[], und=[U(N("улица Бахтриони (участок)", "Bakhtrioni Street (a section)", "ბახტრიონის ქუჩა (მონაკვეთი)"), ("until", 1999))]),
    "K40": dict(drop=[], und=[U(N("улица Мцхета (участок)", "Mtskheta Street (a section)", "მცხეთის ქუჩა (მონაკვეთი)"), ("udec", 1970))]),
    "K41": dict(drop=[], und=[U(N("переулок Тариэла", "Tariel Lane", "ტარიელის შესახვევი"), ("in", 1903))]),
    "K42": dict(drop=[], und=[U(N("64-я улица посёлка ТЭМЗ", "TEMZ Settlement 64th Street", "თემქის დასახლების 64-ე ქუჩა"), ("udec", 1960))]),
    "K43": dict(drop=[], und=[U(N("улица С. Кирова, затем улица Г. Имедадзе", "S. Kirov Street, later G. Imedadze Street", "ს. კიროვის ქუჩა, შემდეგ გ. იმედაძის ქუჩა"), ("until", 1993))]),
    "K44": dict(drop=[], und=[U(N("улица А. Белякова", "A. Belyakov Street", "ა. ბელიაკოვის ქუჩა"), ("indec", 1940))]),
}
# not applied (read by a person): K1 (the name is on the street already), K2 (the reading of the article is ambiguous), K15, K20, K32 (the names are on the street already), K22, K45 (the same as on the site)


def kn(s):
    s = re.sub(r"\([^)]*\)|[„“”\"«».,]", " ", s)
    return {w for w in re.split(r"\s+", s) if w and w not in ("ქუჩა", "ქუჩის", "შესახვევი", "მოედანი", "ჩიხი", "გზატკეცილი", "შემდეგ")}


def hint_txt(h, lg):
    return " (%s)" % (HINT[h[0]][("ru", "en", "ka").index(lg)] % h[1]) if h else ""


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    ents = {e["id"]: e for e in json.load(open(os.path.join(ROOT, "data", "cache", "enc2008_entries.json"), encoding="utf-8"))}
    quotes = []
    for f in sorted(glob.glob(os.path.join(ROOT, "tools", "enc_gaps_a", "partA_batch_*_result.json"))):
        for r in json.load(open(f, encoding="utf-8")):
            for c in r.get("conflict") or []:
                quotes.append((r["id"], c.get("quote", "")))
    assert len(quotes) == 45, len(quotes)
    pn, pt = os.path.join(ROOT, "site", "data", "street_names.json"), os.path.join(ROOT, "site", "data", "street_notes.json")
    rn, rt = open(pn, "rb").read().decode("utf-8"), open(pt, "rb").read().decode("utf-8")
    names, notes = json.loads(rn), json.loads(rt)
    assert json.dumps(names, ensure_ascii=False, separators=(",", ":")) == rn and json.dumps(notes, ensure_ascii=False, separators=(",", ":")) == rt, "unexpected layout"
    by_ka = {s["now"]["ka"]: s for s in names["streets"]}
    done, skipped, bad, evid = 0, [], 0, []
    for k, op in OPS.items():
        eid, quote = quotes[int(k[1:]) - 1]
        ent = ents[eid]
        st = by_ka.get(ent["name"])
        errs = []
        if st is None:
            errs.append("the street is not on the site")
        if sq(quote) not in sq(ent["text_long"] or ent["text"]):
            errs.append("the quotation is not a part of the text")
        if errs:
            bad += 1
            print("REJECTED", k, eid, ent["name"], errs)
            continue
        ivs = {(v[0], v[1]): v for v in st.get("iv", [])}
        have_names = [kn(v[2]["ka"]) for v in st.get("iv", []) if v[2]] + [kn(u["ka"]) for u in st.get("undated", [])]
        new_iv, rm = [], []
        for d in op["drop"]:
            same = any((i["from"], i["to"]) == d and d in ivs and ivs[d][2] and (i["names"] or ivs[d][2])["ka"] == ivs[d][2]["ka"] for i in op.get("add", []))
            if d in ivs and not same:                                                  # an interval that the article repeats unchanged is not dropped and added again
                rm.append(d)
        for i in op.get("add", []):
            nm = i["names"] or (ivs[i["reuse"]][2] if i["reuse"] in ivs else None)
            if nm is None:                                                           # the replaced interval is already replaced (a repeated run)
                continue
            if any(v[0] == i["from"] and v[1] == i["to"] and v[2] and v[2]["ka"] == nm["ka"] for v in st.get("iv", [])):
                continue
            if not G.GE.search(nm["ka"]) or G.CY.search(nm["ka"]) or not G.CY.search(nm["ru"]) or G.GE.search(nm["ru"]) or G.CY.search(nm["en"]) or G.GE.search(nm["en"]) or not G.LAT.search(nm["en"]):
                errs.append("scripts: %s" % nm)
            qt = quotes[int(i["q"][1:]) - 1][1] if i.get("q") else quote
            if sq(qt) not in sq(ent["text_long"] or ent["text"]):
                errs.append("the quotation of %s is not a part of the text" % i["q"])
            yrs = set(re.findall(r"(?<!\d)(1[0-9]{3})(?!\d)", qt)) | {v for kk, v in i["ocr"].items() if kk in qt}
            if i["kind"] in ("exact", "plan") and str(i["from"]) not in yrs:
                errs.append("the year %d is not in the quotation" % i["from"])
            new_iv.append([i["from"], i["to"], dict(nm)])
        new_und = []
        for u in op.get("und", []):
            if any(kn(u["names"]["ka"]) <= h or h <= kn(u["names"]["ka"]) for h in have_names if h):
                skipped.append((k, "the name is already on the street"))
                continue
            new_und.append(u)
        promoted = [x for x in st.get("undated", []) if any(kn(x["ka"]) == kn(i[2]["ka"]) for i in new_iv)]
        if errs:
            bad += 1
            print("REJECTED", k, eid, errs)
            continue
        after = sorted([v for v in st.get("iv", []) if (v[0], v[1]) not in rm] + new_iv, key=lambda v: v[0])
        if any(a[1] > b[0] for a, b in zip(after, after[1:])):
            bad += 1
            print("REJECTED", k, eid, "the result would overlap", [(v[0], v[1]) for v in after])
            continue
        if not (new_iv or new_und or rm) and not promoted:
            continue
        st["iv"] = after
        if promoted:
            st["undated"] = [x for x in st["undated"] if x not in promoted]
            if not st["undated"]:
                del st["undated"]
        for u in new_und:
            st.setdefault("undated", []).append(dict(u["names"]))
        key = st.get("geom") or st["now"]["en"]
        old = notes["notes"].get(key) or {"ru": "", "en": "", "ka": ""}
        nn = {}
        for lg, H, LAB in (("ru", B.H_RU, B.LAB_RU), ("en", B.H_EN, B.LAB_EN), ("ka", G.H_KA, G.LAB_KA)):
            t = old[lg]
            if new_iv:
                t += (" " if t else "") + UPD[lg] + "; ".join("%s — %s" % (B.lab(LAB[[x for x in op["add"] if x["from"] == i[0]][0]["kind"]], i[0]), i[2][lg]) for i in new_iv) + "."
            if new_und:
                t += (" " if t else "") + UND[lg] + "; ".join(u["names"][lg] + hint_txt(u["hint"], lg) for u in new_und) + "."
            nn[lg] = t
        notes["notes"][key] = nn
        evid.append({"k": k, "id": eid, "street": ent["name"], "page": ent["page"], "dropped": [list(ivs[d][:2]) + [ivs[d][2]] for d in rm], "added": new_iv, "undated": [u["names"] for u in new_und], "promoted_from_undated": promoted, "quote": quote})
        done += 1
    print("operations: %d | applied: %d | rejected: %d | dry-run: %s" % (len(OPS), done, bad, dry))
    for s in skipped:
        print("  skipped", s)
    if bad:
        raise SystemExit("some operations did not pass: nothing is written")
    if done and not dry:
        open(pn, "wb").write(json.dumps(names, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        open(pt, "wb").write(json.dumps(notes, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        ep = os.path.join(ROOT, "work", "research", "results", "street_enc_a_conflicts_evidence.json")
        prev = json.load(open(ep, encoding="utf-8")) if os.path.exists(ep) else []
        json.dump(prev + evid, open(ep, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
