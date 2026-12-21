#!/usr/bin/env python
"""Search the local corpus for one person under all name forms at once (ka + ru), page-level, with proximity check.

  python -P tools/kb/corpus_person.py --ka "ნიკო ნიკოლაძე" --ru "Николадзе, Николай Яковлевич"
  python -P tools/kb/corpus_person.py --entity "TB/sculpture:OSM_n12784372502"     names from knowledge.sqlite name_official
  options: --kind book|press|web|report|table|lead (repeatable)  --limit 15  --json

A hit = a page where the surname stem and the given-name stem stand within 40 characters of each other.
Hits are candidates (namesakes, OCR noise): read the page before using anything as a quote.
Library use: from corpus_person import person_hits
"""
import argparse, json, os, re, sqlite3, sys

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DB = os.path.join(ROOT, "data", "db", "corpus.sqlite")
KB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")


def forms(ka=None, ru=None):
    """-> list of (surname_stem, given_stem, lang)"""
    out = []
    if ka:
        w = re.findall(r"[\u10D0-\u10FF]+", ka)
        w = [x for x in w if x not in ("ძე", "ასული", "და")]
        if len(w) >= 2: out.append((w[-1][:max(4, len(w[-1]) - 2)], w[0][:max(3, len(w[0]) - 2)], "ka"))
        elif w: out.append((w[0][:max(4, len(w[0]) - 2)], "", "ka"))
    if ru:
        r = re.sub(r"-\s+", "", ru)
        if "," in r:
            s, g = r.split(",", 1); g = (g.split() or [""])[0]
        else:
            p = r.split(); s, g = (p[-1], p[0]) if len(p) >= 2 else (r, "")
        s = s.strip().lower()
        if s: out.append((s[:max(5, len(s) - 1)], g.lower()[:4], "ru"))
    return out


def nearby(text, s, g, w=40):
    low = text.casefold()
    if not g: return s.casefold() in low
    for m in re.finditer(re.escape(s.casefold()), low):
        a = max(0, m.start() - w); b = min(len(low), m.end() + w)
        if g.casefold() in low[a:m.start()] + " " + low[m.end():b]: return True
    return False


def q(s): return '"' + s.replace('"', '""') + '"'


def person_hits(db, ka=None, ru=None, kinds=None, limit=200):
    seen = {}; fl = forms(ka, ru)
    for s, g, lang in fl:
        match = q(s) + ((" AND " + q(g)) if len(g) >= 3 else "")
        sql = ("select p.id,d.kind,d.name,p.page,p.text_raw from page_fts join page p on p.id=page_fts.rowid join doc d on d.id=p.doc_id where page_fts match ?")
        args = [match]
        if kinds: sql += " and d.kind in (%s)" % ",".join("?" * len(kinds)); args += list(kinds)
        sql += " order by bm25(page_fts) limit ?"; args.append(limit * 3)
        for pid, kind, name, page, raw in db.execute(sql, args):
            if pid in seen or not nearby(raw, s, g): continue
            seen[pid] = {"id": pid, "kind": kind, "doc": name, "page": page, "text": raw, "stem": s, "given": g, "lang": lang}
            if len(seen) >= limit: break
    return list(seen.values())


# --- guards (used by corpus_check.py and the analysis scripts) ---
_OCR_PAIRS = {frozenset(p) for p in (("5", "8"), ("1", "7"), ("3", "8"), ("0", "6"), ("6", "8"), ("0", "8"), ("9", "4"))}


def ocr_confusable(a, b):
    """True if two 4-digit years differ in exactly one digit and that digit pair is a usual OCR confusion (e.g. 1855/1555)."""
    a, b = str(a), str(b)
    if len(a) != len(b) or a == b: return False
    d = [(x, y) for x, y in zip(a, b) if x != y]
    return len(d) == 1 and frozenset(d[0]) in _OCR_PAIRS


def independent_families(db, doc_names):
    """Number of distinct works among document names (copies of one book count once; only book/press/web count). Needs corpus_check.py to have filled doc.family."""
    names = list(dict.fromkeys(doc_names))
    if not names: return 0
    fam = set()
    for n in names:
        r = db.execute("select coalesce(family,id) from doc where name=? and kind in ('book','press','web')", (n,)).fetchone()
        if r: fam.add(r[0])  # reports, tables and leads are never independent sources
    return len(fam)


def snip(text, s, width=150):
    i = text.casefold().find(s.casefold()); i = max(i, 0)
    a = max(0, i - width); b = min(len(text), i + len(s) + width)
    return re.sub(r"\s+", " ", text[a:b])


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--ka"); ap.add_argument("--ru"); ap.add_argument("--entity"); ap.add_argument("--kind", action="append")
    ap.add_argument("--limit", type=int, default=15); ap.add_argument("--json", action="store_true"); a = ap.parse_args()
    if a.entity:
        k = sqlite3.connect("file:" + KB.replace("\\", "/") + "?mode=ro", uri=True)
        for lang, v in k.execute("select lang,value from claim where entity_id=? and claim_type='name_official'", (a.entity,)):
            if lang == "ka" and not a.ka: a.ka = v
            if lang == "ru" and not a.ru: a.ru = v
    if not (a.ka or a.ru): sys.exit("give --ka and/or --ru, or --entity")
    db = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)
    hits = person_hits(db, a.ka, a.ru, a.kind, limit=200)
    by = {}
    for h in hits: by.setdefault(h["kind"], []).append(h)
    if a.json: print(json.dumps([{k: v for k, v in h.items() if k != "text"} for h in hits], ensure_ascii=False, indent=1)); return
    print("forms:", forms(a.ka, a.ru)); print("pages by kind:", {k: len(v) for k, v in sorted(by.items())})
    order = ["book", "press", "web", "report", "table", "lead"]
    shown = 0
    for kind in order:
        for h in by.get(kind, [])[: max(2, a.limit // 4)]:
            print(f"[{kind}] {h['doc']} p.{h['page']}\n    {snip(h['text'], h['stem'])}"); shown += 1
            if shown >= a.limit: return


if __name__ == "__main__":
    main()
