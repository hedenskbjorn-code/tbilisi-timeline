#!/usr/bin/env python
"""Safety net for the local corpus (data/db/corpus.sqlite). Run after every corpus_build.py:

  python -P tools/kb/corpus_check.py [--report PATH] [--skip-families] [--skip-leads]

What it does (writes only derived columns/tables of corpus.sqlite; knowledge.sqlite is opened read-only):
  1. integrity: claim_fts and entity_geo against knowledge.sqlite, page_fts against page, orphan docs/pages.
  2. lead check: every model lead with a quote gets lead_check.status
        page_verified    quote found verbatim (after normalisation) on a page of the document it came from
        found_other_doc  quote found only in another document
        not_found        quote not on any single page (page break, OCR variant, or wrong)
  3. families: doc.family groups copies of the same work (text overlap + known copies), so that
     "two independent sources" means two different families (see corpus_person.independent_families).
  4. page quality: page.q in [0,1] (letters share minus mixed-script/digit garbage); q < 0.6 is "low OCR".
  5. golden queries (tools/kb/corpus_golden.json): fixed questions with known answers; a changed answer fails.
Exit code 1 if any check FAILs. Nothing here makes a leads/claim "verified": a human still reads the page.
"""
import argparse, json, os, re, sqlite3, sys, unicodedata

sys.stdout.reconfigure(encoding="utf-8")
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
ROOT = os.path.dirname(os.path.dirname(HERE))
CORPUS = os.path.join(ROOT, "data", "db", "corpus.sqlite"); KB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
GOLDEN = os.path.join(HERE, "corpus_golden.json")
from corpus_build import norm  # same normalisation as the index
from corpus_person import person_hits, independent_families

KNOWN_COPIES = [("ocr:streets_enc2008", "ocr:streets_enc2008_kat", "ocr:tbilisi_streets_2008")]
PRIM = ("book", "press", "web")
OUT = []; FAILS = []


def line(s=""): OUT.append(s); print(s)
def check(name, ok, detail=""):
    line(f"- {'PASS' if ok else 'FAIL'}  {name}" + (f" — {detail}" if detail else ""))
    if not ok: FAILS.append(name)
def q(s): return '"' + s.replace('"', '""') + '"'


def integrity(db, kb):
    line("## 1. Целостность индексов")
    n_cl = kb.execute("select count(*) from claim where value is not null and value != ''").fetchone()[0]
    n_fts = kb.execute("select count(*) from claim_fts").fetchone()[0]
    check("claim_fts = непустые claim", n_cl == n_fts, f"{n_fts} / {n_cl}")
    n_en = kb.execute("select count(*) from entity where lat is not null and lon is not null").fetchone()[0]
    n_geo = kb.execute("select count(*) from entity_geo").fetchone()[0]
    stale = kb.execute("select count(*) from entity_geo g where not exists (select 1 from entity e where e.rowid_=g.id and e.lat is not null)").fetchone()[0]
    check("entity_geo = сущности с координатами, без устаревших", n_en == n_geo and stale == 0, f"{n_geo} / {n_en}, устаревших {stale}")
    n_pg = db.execute("select count(*) from page").fetchone()[0]; n_pf = db.execute("select count(*) from page_fts").fetchone()[0]
    check("page_fts = page", n_pg == n_pf, f"{n_pf} / {n_pg}")
    orphan = db.execute("select count(*) from page p where not exists (select 1 from doc d where d.id=p.doc_id)").fetchone()[0]
    empty = db.execute("select count(*) from doc d where not exists (select 1 from page p where p.doc_id=d.id)").fetchone()[0]
    check("нет страниц без документа и документов без страниц", orphan == 0 and empty == 0, f"сирот {orphan}, пустых {empty}")
    ver = kb.execute("select value from meta where key='schema_version'").fetchone()
    check("knowledge.sqlite schema >= 2.3 (триггеры claim_fts)", ver is not None and tuple(map(int, ver[0].split("."))) >= (2, 3), str(ver))
    tr = {r[0] for r in kb.execute("select name from sqlite_master where type='trigger'")}
    check("триггеры claim_fts_ai/au/ad на месте", {"claim_fts_ai", "claim_fts_au", "claim_fts_ad"} <= tr)
    has_py = db.execute("select count(*) from sqlite_master where type='table' and name='page_year'").fetchone()[0] > 0
    n_py = db.execute("select count(*) from page_year").fetchone()[0] if has_py else 0
    check("индекс page_year существует и заполнен", has_py and n_py > 0, f"строк {n_py}")


def lead_check(db):
    line("\n## 2. Наводки моделей: цитата на странице источника")
    db.execute("create table if not exists lead_check(lead_id integer primary key references lead(id) on delete cascade, status text, doc_name text, page integer, n_pages integer)")
    db.execute("delete from lead_check")
    rows = db.execute("select id,src,quote from lead where quote is not null and length(quote)>=12").fetchall()
    cnt = {"page_verified": 0, "found_other_doc": 0, "not_found": 0}
    for lid, src, quote in rows:
        qn = norm(quote)
        if len(qn) < 12: continue
        phrase = qn[:80]
        tok = re.sub(r"^(q:|full:)", "", src or ""); tok = re.sub(r"\.\w{2,4}$", "", tok); tok = re.sub(r"^(ocr_|lit_)", "", tok)[:24].casefold()
        got = []
        try:
            for name, page, raw, nrm in db.execute("select d.name,p.page,p.text_raw,p.text_norm from page_fts join page p on p.id=page_fts.rowid join doc d on d.id=p.doc_id where page_fts match ? and d.kind in ('book','press','web') limit 30", (q(phrase),)):
                if phrase.casefold() in (nrm or norm(raw)).casefold(): got.append((name, page))
        except sqlite3.OperationalError: pass
        mine = [g for g in got if tok and tok in g[0].casefold()]
        if mine: st, (nm, pg) = "page_verified", mine[0]
        elif got: st, (nm, pg) = "found_other_doc", got[0]
        else: st, nm, pg = "not_found", None, None
        cnt[st] += 1
        db.execute("insert into lead_check values(?,?,?,?,?)", (lid, st, nm, pg, len(got)))
    db.commit()
    tot = sum(cnt.values())
    line(f"Наводок с цитатой: {tot}. " + ", ".join(f"{k} {v}" for k, v in cnt.items()))
    check("у большинства наводок цитата найдена на странице источника (≥70%)", tot == 0 or cnt["page_verified"] / tot >= 0.7, f"{cnt['page_verified']}/{tot}")
    line("Статусы лежат в таблице lead_check (lead_id, status, doc_name, page). «not_found» — не ошибка модели автоматически: страница могла разорвать цитату.")


def families(db):
    line("\n## 3. Копии одной работы (для «двух независимых источников»)")
    cols = {r[1] for r in db.execute("pragma table_info(doc)")}
    if "family" not in cols: db.execute("alter table doc add column family integer")
    docs = db.execute(f"select id,name from doc where kind in {PRIM}").fetchall()
    ids = {i for i, _ in docs}; parent = {i: i for i in ids}
    def find(x):
        while parent[x] != x: parent[x] = parent[parent[x]]; x = parent[x]
        return x
    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb: parent[max(ra, rb)] = min(ra, rb)
    byname = {n: i for i, n in docs}
    for grp in KNOWN_COPIES:
        g = [byname[n] for n in grp if n in byname]
        for x in g[1:]: union(g[0], x)
    for did, name in docs:
        pages = db.execute("select text_norm,text_raw from page where doc_id=? and length(text_raw)>=400 order by page", (did,)).fetchall()
        if len(pages) < 3: continue
        step = max(1, len(pages) // 12); samples = []
        for tn, tr in pages[::step][:12]:
            t = tn or norm(tr); mid = len(t) // 2; w = t[mid: mid + 40]
            if len(w) == 40: samples.append(w)
        hits = {}
        for w in samples:
            for (o,) in db.execute(f"select distinct d.id from page_fts join page p on p.id=page_fts.rowid join doc d on d.id=p.doc_id where page_fts match ? and d.kind in {PRIM} and d.id != ?", (q(w), did)): hits[o] = hits.get(o, 0) + 1
        for o, n in hits.items():
            if n >= max(3, int(0.4 * len(samples))) and o in ids: union(did, o)
    for did in ids: db.execute("update doc set family=? where id=?", (find(did), did))
    db.commit()
    fam = {}
    for did, name in docs: fam.setdefault(find(did), []).append(name)
    multi = {k: v for k, v in fam.items() if len(v) > 1}
    line(f"Документов (книги/газеты/сайты): {len(docs)}; семейств: {len(fam)}; семейств с копиями: {len(multi)}")
    for v in list(multi.values())[:12]: line(f"- копии: {', '.join(x.split(':', 1)[-1][:36] for x in v)}")
    check("известные копии энциклопедии 2008 объединены", len({find(byname[n]) for n in KNOWN_COPIES[0] if n in byname}) <= 1)


def quality(db):
    line("\n## 4. Качество OCR страниц")
    cols = {r[1] for r in db.execute("pragma table_info(page)")}
    if "q" not in cols: db.execute("alter table page add column q real")
    scripts = lambda t: sum(1 for s in (re.search(r"[\u10D0-\u10FF]", t), re.search(r"[а-яёА-ЯЁ]", t), re.search(r"[A-Za-z]", t)) if s)
    low = 0; n = 0; upd = []
    for pid, raw in db.execute("select id,text_raw from page where doc_id in (select id from doc where kind in ('book','press','web'))"):
        t = raw[:6000]; nospace = [c for c in t if not c.isspace()]
        if not nospace: upd.append((0.0, pid)); continue
        letters = sum(1 for c in nospace if unicodedata.category(c).startswith("L")) / len(nospace)
        toks = t.split() or [""]
        bad = sum(1 for w in toks if scripts(w) >= 2 or (re.search(r"\d", w) and re.search(r"[^\W\d_]", w) and len(w) > 3)) / len(toks)
        qv = max(0.0, min(1.0, letters * (1 - bad))); upd.append((qv, pid)); n += 1; low += qv < 0.6
    db.executemany("update page set q=? where id=?", upd); db.commit()
    line(f"Страниц оценено: {n}; с низким качеством OCR (q<0.6): {low} ({100*low//max(n,1)}%). corpus_search помечает такие страницы.")


def golden(db):
    line("\n## 5. Контрольные вопросы с известным ответом")
    if not os.path.exists(GOLDEN): line("нет corpus_golden.json"); return
    for c in json.load(open(GOLDEN, encoding="utf-8")):
        if c["type"] == "text":
            qs = c["q"] if isinstance(c["q"], list) else [c["q"]]
            lim = 5000 if c.get("min_families") else 200
            rows = db.execute("select d.name,d.family,p.page from page_fts join page p on p.id=page_fts.rowid join doc d on d.id=p.doc_id where page_fts match ? limit ?", (" AND ".join(q(x) for x in qs), lim)).fetchall()
        else:
            rows = [(h["doc"], None, h["page"]) for h in person_hits(db, c.get("ka"), c.get("ru"), limit=200)]
        docs = {r[0] for r in rows}
        ok = len(rows) >= c.get("min_pages", 1) and all(any(s in d for d in docs) for s in c.get("doc_substr", []))
        if c.get("min_families"):
            fams = independent_families(db, [r[0] for r in rows]); ok = ok and fams >= c["min_families"]
            detail = f"страниц {len(rows)}, независимых семейств {fams}"
        else: detail = f"страниц {len(rows)}"
        check(c["name"], ok, detail)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--report"); ap.add_argument("--skip-families", action="store_true"); ap.add_argument("--skip-leads", action="store_true"); a = ap.parse_args()
    if not os.path.exists(CORPUS): sys.exit("no corpus: run corpus_build.py first")
    if not os.path.exists(KB): sys.exit("no knowledge.sqlite: " + KB)
    db = sqlite3.connect(CORPUS); db.execute("pragma foreign_keys=on")
    kb = sqlite3.connect("file:" + KB.replace("\\", "/") + "?mode=ro", uri=True)
    line("# corpus_check"); integrity(db, kb)
    if not a.skip_leads: lead_check(db)
    if not a.skip_families: families(db)
    quality(db); golden(db)
    line(f"\nИтог: {'есть FAIL: ' + '; '.join(FAILS) if FAILS else 'все проверки пройдены'}")
    if a.report: open(a.report, "w", encoding="utf-8").write("\n".join(OUT) + "\n")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
