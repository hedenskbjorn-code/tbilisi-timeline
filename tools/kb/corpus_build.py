#!/usr/bin/env python
"""Build / update the local full-text corpus data/db/corpus.sqlite.

What goes in (everything is local, the file is git-ignored, never part of the dump):
  book / press   data/cache/ocr (OCR text, one row per page; merged .txt preferred over page folders)
  web            data/cache/http_text_cache.json.gz (one page per URL) and text/md/html under data/cache/*
  report         *.md / *.txt under work/ and docs/, root *.md, Desktop gemini*.md (task + answers)
  table          *.csv under work/ (chunked)
  lead           answers*.jsonl of local-model runs: one row per extracted item (NOT verified facts)

What never goes in: finance data, prompts / chats / history of local models (only their results).

Rows are keyed by doc.name and replaced only when the sha256 of the text changes, so re-running is cheap
and idempotent. Search index: FTS5 trigram, contentless (snippets come from page.text_raw).
Verified claims still go through the normal claim pipeline; this DB only finds the page.

Usage:  python -P tools/kb/corpus_build.py [--rebuild] [--only ocr,web,reports,leads]
"""
import argparse, glob, gzip, hashlib, html, json, os, re, sqlite3, sys, time, unicodedata

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GEORGIA_ROOT = os.path.abspath(os.path.join(ROOT, "..", "georgia-timeline"))
DB = os.path.join(ROOT, "data", "db", "corpus.sqlite")
CATALOG_PATH = os.path.join(ROOT, "data", "curated", "corpus_catalog.json")
DESKTOP = os.path.join(os.path.expanduser("~"), "Desktop")
SKIP_PARTS = ("node_modules", "__pycache__", ".git" + os.sep, os.sep + "snapshots" + os.sep)
SKIP_NAME = re.compile(r"firefly|finance|vypisk|выписк|statement", re.I)  # owner rule: no financial data
MAX_FILE = 3 * 1024 * 1024
CHUNK = 3000

SCHEMA = """
CREATE TABLE IF NOT EXISTS doc (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, path TEXT, lang TEXT,
  title TEXT, url TEXT, source_key_prefix TEXT, sha256 TEXT, n_pages INTEGER, built_at TEXT, family INTEGER);
CREATE TABLE IF NOT EXISTS page (
  id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES doc(id) ON DELETE CASCADE,
  page INTEGER, text_raw TEXT NOT NULL, text_norm TEXT, q REAL);          -- text_norm NULL = same as text_raw
CREATE INDEX IF NOT EXISTS idx_page_doc ON page(doc_id, page);
CREATE TABLE IF NOT EXISTS lead (                                   -- local-model leads: NOT verified
  id INTEGER PRIMARY KEY, page_id INTEGER REFERENCES page(id) ON DELETE CASCADE, run TEXT, kind TEXT,
  src TEXT, src_offset INTEGER, src_page TEXT, quote TEXT);
CREATE TABLE IF NOT EXISTS page_year (
  page_id INTEGER NOT NULL REFERENCES page(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  PRIMARY KEY (page_id, year)
);
CREATE INDEX IF NOT EXISTS idx_page_year ON page_year(year, page_id);
CREATE VIRTUAL TABLE IF NOT EXISTS page_fts USING fts5(text_norm, content='', contentless_delete=1, tokenize='trigram');
"""

CYR = str.maketrans({
    "ѣ": "е", "Ѣ": "Е", "і": "и", "І": "И", "ѳ": "ф", "Ѳ": "Ф",
    "ё": "е", "Ё": "Е",
    "ჱ": "ე", "ჲ": "ი", "ჳ": "უ", "ჴ": "ხ", "ჵ": "ო",
})
RE_YEAR_IDX = re.compile(r"(?<!\d)(?:[3-9]\d{2}|1\d{3}|20[0-2]\d)(?!\d)")
CATALOG = {}


def load_catalog():
    global CATALOG
    if os.path.exists(CATALOG_PATH):
        try:
            CATALOG = json.load(open(CATALOG_PATH, encoding="utf-8")).get("docs", {})
        except Exception:
            CATALOG = {}
    else:
        CATALOG = {}


def norm(t):
    t = unicodedata.normalize("NFC", t)
    t = re.sub(r"(\w)[\-\u2010-\u2014\u00AD][ \t]*\n[ \t]*(\w)", r"\1\2", t)   # hyphen/dash line breaks
    t = re.sub(r"(?<!\d)(\w)[–—][ \t]+(\w)", r"\1\2", t)                      # mid-line OCR dash splits (not year ranges)
    t = t.translate(CYR)
    t = re.sub(r"(?<=[а-яёА-ЯЁ])[ъЪ]\b", "", t)                               # pre-1917 final hard sign
    return re.sub(r"\s+", " ", t).strip()


def lang_of(t):
    s = t[:4000]
    ka = len(re.findall(r"[\u10D0-\u10FF]", s)); ru = len(re.findall(r"[а-яёА-ЯЁ]", s)); la = len(re.findall(r"[A-Za-z]", s))
    return max((ka, "ka"), (ru, "ru"), (la, "en"))[1] if ka + ru + la else None


def read(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read()


def chunks(text, size=CHUNK):
    paras = re.split(r"\n\s*\n", text); out = []; cur = ""
    for p in paras:
        while len(p) > size * 2:                                      # very long paragraph (tables, OCR)
            if cur: out.append(cur); cur = ""
            cut = p.rfind("\n", 0, size); cut = cut if cut > size // 2 else size
            out.append(p[:cut]); p = p[cut:]
        if len(cur) + len(p) > size and cur: out.append(cur); cur = p
        else: cur = (cur + "\n\n" + p) if cur else p
    if cur.strip(): out.append(cur)
    return [c for c in out if c.strip()]


SEEN_DOCS: set[str] = set()


def put(db, name, kind, path, pages, title=None, url=None, prefix=None, leads=None):
    """pages = [(page_no, text)]; replaced only if the content hash changed."""
    pages = [(n, t) for n, t in pages if t and t.strip()]
    if not pages: return "empty"
    SEEN_DOCS.add(name)
    h = hashlib.sha256()
    for n, t in pages: h.update(f"{n}\x00{t}\x01".encode("utf-8", "replace"))
    sha = h.hexdigest()
    row = db.execute("select id,sha256 from doc where name=?", (name,)).fetchone()
    if row and row[1] == sha: return "same"
    if row:
        ids = [r[0] for r in db.execute("select id from page where doc_id=?", (row[0],))]
        for i in ids: db.execute("delete from page_fts where rowid=?", (i,))
        db.execute("delete from doc where id=?", (row[0],))
    cur = db.execute("insert into doc(name,kind,path,lang,title,url,source_key_prefix,sha256,n_pages,built_at) values(?,?,?,?,?,?,?,?,?,datetime('now'))",
                     (name, kind, path, lang_of(pages[0][1] + pages[-1][1]), title, url, prefix, sha, len(pages)))
    did = cur.lastrowid
    normed = [norm(t) for _, t in pages]
    is_prim = kind in ("book", "press", "web")
    for k, (n, t) in enumerate(pages):
        tn = normed[k]; raw = t.strip()
        pid = db.execute("insert into page(doc_id,page,text_raw,text_norm) values(?,?,?,?)", (did, n, raw, None if tn == raw else tn)).lastrowid
        fts_text = tn + (" " + normed[k + 1][:300] if k + 1 < len(normed) else "")
        db.execute("insert into page_fts(rowid,text_norm) values(?,?)", (pid, fts_text))
        if is_prim:
            yrs = {(int(y),) for y in RE_YEAR_IDX.findall(tn)}
            if yrs:
                db.executemany("insert or ignore into page_year(page_id,year) values(?,?)", [(pid, y[0]) for y in yrs])
        if leads: db.execute("insert into lead(page_id,run,kind,src,src_offset,src_page,quote) values(?,?,?,?,?,?,?)", (pid, *leads[k]))
    return "replaced" if row else "new"


def walk_text(base, exts, depth_skip=()):
    seen = set()
    for dp, dn, fn in os.walk(base):
        dn[:] = [d for d in dn if not any(s.strip(os.sep) == d for s in SKIP_PARTS)]
        for f in fn:
            p = os.path.join(dp, f)
            if not f.lower().endswith(exts) or SKIP_NAME.search(p): continue
            if any(s in p for s in SKIP_PARTS) or any(s in p for s in depth_skip): continue
            try:
                if os.path.getsize(p) > MAX_FILE or os.path.getsize(p) == 0: continue
            except OSError: continue
            rp = os.path.realpath(p)
            if rp in seen: continue
            seen.add(rp); yield p


def kind_of_ocr(name):
    return "press" if re.search(r"_N\d+|1907-\d\d-\d\d|_n\d+", name) else "book"


def do_ocr(db, stats):
    base = os.path.join(ROOT, "data", "cache", "ocr")
    names = sorted(os.listdir(base))
    merged = {n[:-4] for n in names if n.endswith(".txt") and os.path.isfile(os.path.join(base, n))}
    for n in names:
        p = os.path.join(base, n)
        if os.path.isfile(p) and n.endswith(".txt"):
            text = read(p); parts = re.split(r"^=====PAGE (\d+)=====\s*$", text, flags=re.M)
            if len(parts) > 1: pages = [(int(parts[i]), parts[i + 1]) for i in range(1, len(parts) - 1, 2)]
            else: pages = [(1, text)]
            dname = "ocr:" + n[:-4]
            cat = CATALOG.get(dname, {})
            r = put(db, dname, kind_of_ocr(n), os.path.relpath(p, ROOT), pages, title=n[:-4], url=cat.get("url"), prefix=cat.get("source_key") or n[:-4]); stats[r] = stats.get(r, 0) + 1
        elif os.path.isdir(p) and n not in merged:
            pf = sorted(glob.glob(os.path.join(p, "p*.txt")))
            pages = []
            for f in pf:
                m = re.search(r"p(\d+)\.txt$", f)
                if m: pages.append((int(m.group(1)), read(f)))
            if pages:
                dname = "ocr:" + n
                cat = CATALOG.get(dname, {})
                r = put(db, dname, kind_of_ocr(n), os.path.relpath(p, ROOT), pages, title=n, url=cat.get("url"), prefix=cat.get("source_key") or n); stats[r] = stats.get(r, 0) + 1


def strip_html(t):
    t = re.sub(r"(?is)<!--.*?-->", " ", t)
    t = re.sub(r"(?is)<(script|style|noscript|svg).*?</\1>", " ", t)
    t = re.sub(r"(?s)<[^>]+>", " ", t)
    return html.unescape(t)


def do_web(db, stats):
    p = os.path.join(ROOT, "data", "cache", "http_text_cache.json.gz")
    if os.path.exists(p):
        d = json.load(gzip.open(p, "rt", encoding="utf-8"))
        for k, v in d.items():
            if not isinstance(v, dict) or not v.get("text"): continue
            r = put(db, "web:" + k[:16], "web", "data/cache/http_text_cache.json.gz", [(1, v["text"])], title=v.get("url"), url=v.get("url")); stats[r] = stats.get(r, 0) + 1
    base = os.path.join(ROOT, "data", "cache")
    for f in walk_text(base, (".txt", ".md", ".html", ".htm"), depth_skip=(os.sep + "ocr" + os.sep,)):
        rel = os.path.relpath(f, ROOT); t = read(f)
        if f.lower().endswith((".html", ".htm")): t = strip_html(t)
        r = put(db, "cache:" + rel.replace(os.sep, "/"), "web", rel, list(enumerate(chunks(t), 1)), title=os.path.basename(f)); stats[r] = stats.get(r, 0) + 1


def do_reports(db, stats):
    files = []
    for b in ("work", "docs"): files += list(walk_text(os.path.join(ROOT, b), (".md", ".txt", ".csv")))
    files += [f for f in glob.glob(os.path.join(ROOT, "*.md"))]
    for f in glob.glob(os.path.join(DESKTOP, "gemini*")):
        if f.lower().endswith((".md", ".csv", ".txt")) and not SKIP_NAME.search(f): files.append(f)
    seen = set()
    for f in files:
        rp = os.path.realpath(f)
        if rp in seen: continue
        seen.add(rp)
        if rp.startswith(os.path.join(ROOT, "data")): continue
        rel = os.path.relpath(f, ROOT) if f.startswith(ROOT) else "desktop/" + os.path.basename(f)
        t = read(f)
        if f.lower().endswith(".csv"): kind = "table"
        else: kind = "report"
        r = put(db, "file:" + rel.replace(os.sep, "/"), kind, rel, list(enumerate(chunks(t), 1)), title=os.path.basename(f)); stats[r] = stats.get(r, 0) + 1


def item_line(it):
    if not isinstance(it, dict): return str(it)
    return " | ".join(f"{k}: {v}" for k, v in it.items() if v not in (None, "", []))


def do_leads(db, stats):
    for f in walk_text(os.path.join(ROOT, "work"), (".jsonl",)):
        if not os.path.basename(f).startswith("answers"): continue
        rel = os.path.relpath(f, ROOT).replace(os.sep, "/"); pages = []; leads = []; n = 0
        for line in read(f).splitlines():
            try: r = json.loads(line)
            except Exception: continue
            for it in (r.get("items") or r.get("facts") or []):
                n += 1
                pages.append((n, f"[LEAD, not verified] [{r.get('kind')}] {r.get('src')} @{r.get('offset')} :: " + item_line(it)))
                leads.append((rel, r.get("kind"), r.get("src"), r.get("offset"), str(r.get("page")) if r.get("page") is not None else None, (it.get("quote") if isinstance(it, dict) else None)))
        if pages:
            res = put(db, "lead:" + rel, "lead", rel, pages, title=rel, leads=leads); stats[res] = stats.get(res, 0) + 1


def do_gt(db, stats):
    """Index text books from sibling georgia-timeline/data/raw/books_text and vakhushti_*.txt."""
    if not os.path.isdir(GEORGIA_ROOT):
        return
    bases = [os.path.join(GEORGIA_ROOT, "data", "raw", "books_text")]
    ka_dir = os.path.join(GEORGIA_ROOT, "data", "raw", "books", "ka")
    files = []
    for b in bases:
        if os.path.isdir(b):
            for dp, _, fns in os.walk(b):
                for fn in sorted(fns):
                    if fn.lower().endswith(".txt"):
                        files.append(os.path.join(dp, fn))
    if os.path.isdir(ka_dir):
        for fn in sorted(os.listdir(ka_dir)):
            if fn.startswith("vakhushti_") and fn.lower().endswith(".txt"):
                files.append(os.path.join(ka_dir, fn))
    for p in files:
        try:
            if os.path.getsize(p) == 0:
                continue
        except OSError:
            continue
        t = read(p)
        parts = re.split(r"^=====PAGE (\d+)=====\s*$", t, flags=re.M)
        if len(parts) > 1:
            pages = [(int(parts[i]), parts[i + 1]) for i in range(1, len(parts) - 1, 2)]
        else:
            pages = list(enumerate(chunks(t), 1))
        rel = os.path.relpath(p, GEORGIA_ROOT).replace(os.sep, "/")
        stem = os.path.splitext(os.path.basename(p))[0]
        dname = "gt:" + rel
        cat = CATALOG.get(dname, {})
        r = put(db, dname, "book", p, pages, title=os.path.basename(p), url=cat.get("url"), prefix=cat.get("source_key") or stem)
        stats[r] = stats.get(r, 0) + 1


def prune_missing(db, seen: set[str]) -> int:
    """Remove docs (and their FTS entries) that are no longer present on disk."""
    stale = [r[0] for r in db.execute("select id, name from doc") if r[1] not in seen]
    for did in stale:
        pids = [r[0] for r in db.execute("select id from page where doc_id=?", (did,))]
        for pid in pids:
            db.execute("delete from page_fts where rowid=?", (pid,))
        db.execute("delete from doc where id=?", (did,))
    return len(stale)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--rebuild", action="store_true"); ap.add_argument("--only", default="ocr,web,reports,leads,gt")
    a = ap.parse_args(); only = set(a.only.split(","))
    os.makedirs(os.path.dirname(DB), exist_ok=True)
    if a.rebuild and os.path.exists(DB):
        print("--rebuild: deleting", DB); os.remove(DB)
    db = sqlite3.connect(DB); db.execute("pragma foreign_keys=on"); db.execute("pragma journal_mode=wal")
    db.executescript(SCHEMA)
    load_catalog()
    SEEN_DOCS.clear()
    t0 = time.time()
    for name, fn in (("ocr", do_ocr), ("web", do_web), ("reports", do_reports), ("leads", do_leads), ("gt", do_gt)):
        if name in only:
            st = {}; fn(db, st); db.commit(); print(f"{name:8s} {st}  ({time.time()-t0:.0f}s)")
    if only == {"ocr", "web", "reports", "leads", "gt"} and SEEN_DOCS:
        pruned = prune_missing(db, SEEN_DOCS)
        if pruned:
            db.commit()
            print(f"pruned   {{'removed': {pruned}}}")
    db.execute("insert into page_fts(page_fts) values('optimize')"); db.commit()
    print("\nkind     docs  pages    MB(text)")
    for k, nd, npg, mb in db.execute("select d.kind,count(distinct d.id),count(p.id),round(sum(length(p.text_raw))/1048576.0,1) from doc d join page p on p.doc_id=d.id group by 1 order by 4 desc"): print(f"{k:8s} {nd:5d} {npg:6d} {mb:8.1f}")
    print("file size MB:", round(os.path.getsize(DB) / 1048576, 1), "| docs without any link to `source`: see corpus_search.py --stats")
    db.close()


if __name__ == "__main__":
    main()
