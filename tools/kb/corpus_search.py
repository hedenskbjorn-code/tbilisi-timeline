#!/usr/bin/env python
"""Search the local corpus (data/db/corpus.sqlite built by corpus_build.py).

  python -P tools/kb/corpus_search.py "Мамардашвили Сабурталинск"      all words on the same page (primary sources by default)
  python -P tools/kb/corpus_search.py "Тбилиси" --expand                 historical spelling/name synonyms
  python -P tools/kb/corpus_search.py "Тифлис" --year 1872 --min-q 0.6   year & OCR quality filter
  python -P tools/kb/corpus_search.py "ჭავჭავაძ" --dedup-family         one hit per book family
  python -P tools/kb/corpus_search.py "воронцов" --all --fuzzy           include reports/tables/leads + OCR fuzzy candidates
  python -P tools/kb/corpus_search.py --stats                            what is in the corpus

Output: [kind] doc  p.N  snippet. The snippet is taken from text_raw (use it as the verbatim quote only after
checking the page itself); leads from local models are marked LEAD and are NOT verified facts.
"""
import argparse, json, os, re, sqlite3, sys

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DB = os.path.join(ROOT, "data", "db", "corpus.sqlite")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def q(s): return '"' + s.replace('"', '""') + '"'


HIST_SYNONYMS = [
    {"тбилис", "тифлис"},
    {"თბილის", "ტფილის"},
    {"руставел", "головинск"},
    {"რუსთაველ", "გოლოვინ"},
    {"агмашенебел", "михайловск", "плеханов"},
    {"აღმაშენებ", "მიხეილ", "პლეხანოვ"},
    {"свобод", "эриванск", "паскевич"},
    {"თავისუფლებ", "ერევნ"},
    {"мтквари", "кура", "куры", "куру"},
    {"მტკვარ", "მტკვრის"},
]


def load_street_synonyms():
    groups = [set(g) for g in HIST_SYNONYMS]
    sn_p = os.path.join(ROOT, "site", "data", "street_names.json")
    if os.path.exists(sn_p):
        try:
            for s in json.load(open(sn_p, encoding="utf-8")).get("streets", []):
                names = set()
                for src in [s.get("now", {})] + [iv[2] for iv in s.get("iv", [])]:
                    for lg in ("ru", "en", "ka"):
                        t = (src.get(lg) or "").lower()
                        for tok in re.findall(r"[^\s,./()\-«»„“]+", t):
                            if len(tok) >= 5 and tok not in {"улица", "проспект", "площадь", "переулок", "street", "avenue", "square", "ქუჩა", "გამზირი", "მოედანი"}:
                                names.add(tok[:7])
                if len(names) >= 2:
                    groups.append(names)
        except Exception:
            pass
    return groups


def expand_word(w, groups):
    wl = w.lower()
    out = {w}
    for g in groups:
        if any(wl.startswith(tok) or tok.startswith(wl) for tok in g):
            out.update(g)
    return sorted(out)[:8]


def shards(w):
    w = w.lower()
    return [w] if len(w) < 6 else sorted({w[:5], w[-5:], w[len(w) // 2 - 2:len(w) // 2 + 3]})


def snippet(text, words, width=170):
    low = text.casefold()
    for w in words:
        i = low.find(w.casefold())
        if i >= 0:
            a = max(0, i - width); b = min(len(text), i + len(w) + width)
            return ("…" if a else "") + re.sub(r"\s+", " ", text[a:b]) + ("…" if b < len(text) else "")
    return re.sub(r"\s+", " ", text[:2 * width]) + "…"


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("query", nargs="?"); ap.add_argument("--kind"); ap.add_argument("--doc"); ap.add_argument("--lang")
    ap.add_argument("--all", action="store_true", help="include non-primary report/table/lead docs")
    ap.add_argument("--expand", action="store_true", help="expand query with historical synonyms")
    ap.add_argument("--year", help="filter by year YYYY or range YYYY..YYYY")
    ap.add_argument("--min-q", type=float, default=None, help="minimum page OCR quality (0..1)")
    ap.add_argument("--dedup-family", action="store_true", help="keep best hit per doc.family")
    ap.add_argument("--limit", type=int, default=20); ap.add_argument("--fuzzy", action="store_true"); ap.add_argument("--json", action="store_true"); ap.add_argument("--stats", action="store_true")
    a = ap.parse_args()
    if not os.path.exists(DB): sys.exit("no corpus: run  python -P tools/kb/corpus_build.py")
    db = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)
    if a.stats or not a.query:
        for r in db.execute("select kind,count(distinct d.id),count(p.id),round(sum(length(text_raw))/1048576.0,1) from doc d join page p on p.doc_id=d.id group by 1 order by 4 desc"): print(r)
        src = None
        try:
            k = sqlite3.connect("file:" + os.path.join(ROOT, "data", "db", "knowledge.sqlite").replace("\\", "/") + "?mode=ro&immutable=1", uri=True)
            keys = [r[0] for r in k.execute("select key from source")]
            miss = [r[0] for r in db.execute("select name from doc where kind in ('book','press')") if not any(r[0].split(":", 1)[1].lower() in kk.lower() for kk in keys)]
            print(f"book/press docs with no matching source.key prefix: {len(miss)}"); print(", ".join(miss[:40]))
        except Exception as e: print("(knowledge.sqlite check skipped:", e, ")")
        return
    words = re.findall(r"\S+", a.query)
    short = [w for w in words if len(w) < 3]; words = [w for w in words if len(w) >= 3]
    if not words: sys.exit("words shorter than 3 characters are not searchable; use a longer word")
    syn_groups = load_street_synonyms() if a.expand else []
    if a.fuzzy:
        match = " AND ".join("(" + " OR ".join(q(s) for s in shards(w)) + ")" for w in words)
    elif a.expand:
        match = " AND ".join("(" + " OR ".join(q(s) for s in expand_word(w, syn_groups)) + ")" for w in words)
    else:
        match = " AND ".join(q(w) for w in words)
    pcols = {r[1] for r in db.execute("pragma table_info(page)")}
    dcols = {r[1] for r in db.execute("pragma table_info(doc)")}
    qcol = "p.q" if "q" in pcols else "NULL"
    fcol = "d.family" if "family" in dcols else "d.id"
    sql = ("select p.id,d.kind,d.name,p.page,p.text_raw,p.text_norm,bm25(page_fts),{Q},{F},d.id from page_fts join page p on p.id=page_fts.rowid join doc d on d.id=p.doc_id "
           "where page_fts match ?").replace("{Q}", qcol).replace("{F}", fcol)
    args = [match]
    if a.kind:
        sql += " and d.kind=?"; args.append(a.kind)
    elif not a.all:
        sql += " and d.kind in ('book','press','web')"
    if a.doc: sql += " and d.name like ?"; args.append("%" + a.doc + "%")
    if a.lang: sql += " and d.lang=?"; args.append(a.lang)
    if a.min_q is not None and "q" in pcols: sql += " and p.q >= ?"; args.append(a.min_q)
    if a.year:
        if ".." in a.year:
            y0, y1 = [int(x) for x in a.year.split("..", 1)]
        else:
            y0 = y1 = int(a.year)
        sql += " and exists (select 1 from page_year py where py.page_id = p.id and py.year between ? and ?)"
        args.extend([y0, y1])
    fetch_lim = a.limit * (10 if (short or a.dedup_family) else 1)
    sql += " order by bm25(page_fts) limit ?"; args.append(fetch_lim)
    rows = db.execute(sql, args).fetchall()
    out = []; seen_fam = set()
    for pid, kind, name, page, raw, nrm, sc, qv, fam, did in rows:
        if any(s.casefold() not in (raw + " " + (nrm or "")).casefold() for s in short): continue
        fkey = fam if fam is not None else f"d:{did}"
        if a.dedup_family:
            if fkey in seen_fam: continue
            seen_fam.add(fkey)
        else:
            seen_fam.add(fkey)
        sn = snippet(raw, words) if any(w.casefold() in raw.casefold() for w in words) else snippet(nrm or raw, words)
        out.append({"id": pid, "kind": kind, "doc": name, "page": page, "family": fkey, "snippet": sn, "lead": kind == "lead", "fuzzy_candidate": a.fuzzy, "low_ocr": qv is not None and qv < 0.6})
        if len(out) >= a.limit: break
    if a.json: print(json.dumps(out, ensure_ascii=False, indent=1)); return
    tag = ("  [fuzzy: candidates]" if a.fuzzy else "") + ("  [expanded]" if a.expand else "") + ("  [all kinds]" if a.all else "  [primary]")
    print(f"{len(out)} hits ({len(seen_fam)} families) for: {a.query}{tag}")
    for o in out: print(f"[{o['kind']}] {o['doc']}  p.{o['page']}" + ("  [низкое качество OCR]" if o["low_ocr"] else "") + f"\n    {o['snippet']}")


if __name__ == "__main__":
    main()
