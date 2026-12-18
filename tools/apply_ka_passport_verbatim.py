"""Put the register passport itself, verbatim, into the Georgian text of the register cards.

Why: the old `ka` card texts are rewrites of the passport by language models (only about 6% of their sentences occur in the
passport). The register passport is the original Georgian text, so the card shows its first sentences, cut at a sentence
boundary, up to LIMIT characters. Nothing is composed: the result is a substring of the passport (checked below).

Source of the passport: site/data/passports/*.json, field `d` (built by tools/build_passports.py from the raw register export).
Target: site/data/monuments_desc.json, only the `ka` key of each card (ru/en are not touched).
A card whose passport has no real description (empty or just the object's name, < MIN_LEN characters) keeps its present `ka`
and is listed in the report.

Usage:
    python -P tools/apply_ka_passport_verbatim.py --dry-run     report only, nothing written
    python -P tools/apply_ka_passport_verbatim.py --apply       write site/data/monuments_desc.json (keep a copy first)
    python -P tools/apply_ka_passport_verbatim.py --check       exit 1 if a card's ka is not a substring of its passport
"""
import argparse
import glob
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DESC = os.path.join(ROOT, "site", "data", "monuments_desc.json")
PASSPORTS = os.path.join(ROOT, "site", "data", "passports", "*.json")
LIMIT = 320          # same limit as the ru/en cards (tools/verify_enrichment.py)
LONG_FIRST = 480     # a first sentence longer than LIMIT is still shown whole up to this length, otherwise it is cut at a clause
CUT_MIN, CUT_MAX = 240, 262   # the register export cuts some descriptions at about 255 characters, in the middle of a word
MIN_LEN = 40         # a passport shorter than this is only a name, nothing to show
ELLIPSIS = "…"

# abbreviations that end with a full stop inside a sentence (Georgian register style)
ABBR = {"ს", "სს", "წ", "წწ", "მ", "მმ", "სმ", "კმ", "ქ", "გამზ", "მოედ", "შესახ", "სკ", "ა.შ", "და ა.შ", "პ", "ჯ", "ე", "ა", "ბ", "გ", "დ", "ზ", "თ", "ი", "კ", "ლ", "ნ", "ო", "რ", "ს", "ტ", "უ", "ფ", "ქ", "ღ", "ყ", "შ", "ჩ", "ც", "ძ", "წ", "ჭ", "ხ", "ჯ", "ჰ", "ვ", "XIX", "XX", "XVIII", "XVII", "ტ", "№",
       "წმ", "ალ", "ივ", "გრ", "არქ", "აკად", "ინჟ", "პროფ", "მაგ", "იხ", "სხვ", "თბ", "გვ", "ჟ", "ფრ", "ექს", "ზ.შ", "ე.წ", "ე.ი", "შ.პ.ს", "ა.შ"}
RE_GEO = re.compile(r"[Ⴀ-ჿ]")
RE_CYR_WORD = re.compile(r"[\u0400-\u04FF]{2,}")   # a Russian word quoted in the passport: tests/check_data.mjs forbids it in ka, so the card stops before such a sentence


def norm(s):
    return re.sub(r"\s+", " ", (s or "").replace(" ", " ")).strip()


def sentences(text):
    """Split at '.', '!' or '?' followed by a space, but not after an initial/abbreviation or inside a number."""
    toks = norm(text).split(" ")
    out, cur = [], []
    for i, t in enumerate(toks):
        cur.append(t)
        if not t or t[-1] not in ".!?":
            continue
        core = t.rstrip(".!?").lstrip("(\"«„“”")      # "(გ." is an initial inside brackets
        nxt = toks[i + 1] if i + 1 < len(toks) else ""
        if core in ABBR or len(core) == 1:
            continue                                   # initial or abbreviation
        if re.fullmatch(r"\d{1,2}", core):
            continue                                   # a list number or a short number
        if re.fullmatch(r"\d+", core) and not (len(core) >= 3 and nxt and RE_GEO.match(nxt[0])):
            continue
        out.append(" ".join(cur))
        cur = []
    if cur:
        out.append(" ".join(cur))
    return [s for s in out if s]


def pick(passport):
    """Leading sentences of the passport, verbatim, up to LIMIT characters. Returns (text, how)."""
    p = norm(passport)
    if RE_CYR_WORD.search(p):
        ok = []
        for s_ in sentences(p):
            if RE_CYR_WORD.search(s_):
                break
            if len(" ".join(ok + [s_])) > LIMIT:
                break
            ok.append(s_)
        return (" ".join(ok), "stopped before a quoted Russian word") if ok else (None, "none")
    if len(p) <= LIMIT:
        if CUT_MIN <= len(p) <= CUT_MAX and p[-1] not in ".!?":
            # cut by the source in mid-sentence: show only the complete sentences before the cut
            done = sentences(p)[:-1]
            if done:
                return " ".join(done), "whole, source cut"
            return p + ELLIPSIS, "whole, source cut"
        return p, "whole"
    ss = sentences(p)
    acc = ""
    for s in ss:
        nxt = (acc + " " + s).strip()
        if len(nxt) > LIMIT:
            break
        acc = nxt
    if acc:
        return acc, "sentences"
    # the first sentence alone is longer than LIMIT: cut at the last clause mark, mark the cut with an ellipsis
    first = ss[0] if ss else p
    if len(first) <= LONG_FIRST:
        return first, "long sentence"
    cut = max(first.rfind(",", 0, LIMIT - 1), first.rfind(";", 0, LIMIT - 1))
    if cut < 80:
        cut = first.rfind(" ", 0, LIMIT - 1)
    return first[:cut].rstrip(" ,;:") + ELLIPSIS, "clause"


def load_passports():
    d = {}
    for f in glob.glob(PASSPORTS):
        for k, v in json.load(open(f, encoding="utf-8")).items():
            d[str(k)] = v.get("d") or ""
    return d


def is_verbatim(text, passport):
    t = text[:-1] if text.endswith(ELLIPSIS) else text
    return norm(t) in norm(passport)


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    g.add_argument("--check", action="store_true")
    a = ap.parse_args()
    desc = json.load(open(DESC, encoding="utf-8"))
    pas = load_passports()
    if a.check:
        bad = [k for k, v in desc.items() if (v.get("ka") or "") and k in pas and len(norm(pas[k])) >= MIN_LEN and pick(pas[k])[0] is not None and not is_verbatim(v["ka"], pas[k])]
        print("cards whose ka is not a substring of the passport: %d of %d" % (len(bad), len(desc)))
        sys.exit(1 if bad else 0)
    how = {}
    keep, changed, new = [], 0, {}
    for k, v in desc.items():
        p = pas.get(k, "")
        if len(norm(p)) < MIN_LEN:
            keep.append(k)
            continue
        text, h = pick(p)
        if text is None:
            keep.append(k)
            continue
        assert is_verbatim(text, p), k
        how[h] = how.get(h, 0) + 1
        new[k] = text
        if (v.get("ka") or "") != text:
            changed += 1
    print("cards %d | from the passport %d (%s) | changed %d | kept (no real passport text) %d" % (len(desc), len(new), how, changed, len(keep)))
    lens = sorted(len(t) for t in new.values())
    print("length of the new ka: median %d, max %d" % (lens[len(lens) // 2], lens[-1]))
    if a.dry_run:
        return
    for k, t in new.items():
        desc[k]["ka"] = t
    with open(DESC, "w", encoding="utf-8", newline="") as f:
        json.dump(desc, f, ensure_ascii=False, separators=(",", ":"))
    print("written", DESC)


if __name__ == "__main__":
    main()
