#!/usr/bin/env python
"""Search the local corpus (data/db/corpus.sqlite built by corpus_build.py).

  python -P tools/kb/corpus_search.py "Мамардашвили Сабурталинск"      all words on the same page (substring match)
  python -P tools/kb/corpus_search.py "ჭავჭავაძ" --kind book --limit 30
  python -P tools/kb/corpus_search.py "воронцов" --fuzzy               OCR-damaged forms (candidates, check by eye)
  python -P tools/kb/corpus_search.py --stats                          what is in the corpus

Output: [kind] doc  p.N  snippet. The snippet is taken from text_raw (use it as the verbatim quote only after
checking the page itself); leads from local models are marked LEAD and are NOT verified facts.
"""
import argparse, json, os, re, sqlite3, sys

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DB = os.path.join(ROOT, "data", "db", "corpus.sqlite")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def q(s): return '"' + s.replace('"', '""') + '"'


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
    if a.fuzzy: match = " AND ".join("(" + " OR ".join(q(s) for s in shards(w)) + ")" for w in words)
    else: match = " AND ".join(q(w) for w in words)
    qcol = "p.q" if any(r[1] == "q" for r in db.execute("pragma table_info(page)")) else "NULL"
    sql = ("select p.id,d.kind,d.name,p.page,p.text_raw,p.text_norm,bm25(page_fts),{Q} from page_fts join page p on p.id=page_fts.rowid join doc d on d.id=p.doc_id "
           "where page_fts match ?").replace("{Q}", qcol)
    args = [match]
    if a.kind: sql += " and d.kind=?"; args.append(a.kind)
    if a.doc: sql += " and d.name like ?"; args.append("%" + a.doc + "%")
    if a.lang: sql += " and d.lang=?"; args.append(a.lang)
    sql += " order by bm25(page_fts) limit ?"; args.append(a.limit * 5 if short else a.limit)
    rows = db.execute(sql, args).fetchall()
    out = []
    for pid, kind, name, page, raw, nrm, sc, qv in rows:
        if any(s.casefold() not in (raw + " " + (nrm or "")).casefold() for s in short): continue
        sn = snippet(raw, words) if any(w.casefold() in raw.casefold() for w in words) else snippet(nrm or raw, words)
        out.append({"id": pid, "kind": kind, "doc": name, "page": page, "snippet": sn, "lead": kind == "lead", "fuzzy_candidate": a.fuzzy, "low_ocr": qv is not None and qv < 0.6})
        if len(out) >= a.limit: break
    if a.json: print(json.dumps(out, ensure_ascii=False, indent=1)); return
    print(f"{len(out)} hits for: {a.query}" + ("  [fuzzy: candidates]" if a.fuzzy else ""))
    for o in out: print(f"[{o['kind']}] {o['doc']}  p.{o['page']}" + ("  [низкое качество OCR]" if o["low_ocr"] else "") + f"\n    {o['snippet']}")


if __name__ == "__main__":
    main()
