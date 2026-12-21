"""Brings the DB up to date with edits that were made directly in site/data/*.json after the DB copy of a record (owner's «приступай», 2026-12-18).
For every record that exists both in the DB export and in site/data (matched by its `id`/`rid`), a FIELD is copied from the site into entity.raw_json when
  the DB still holds the published (HEAD) value of that field  and  the site differs from HEAD   ("site-ahead").
Also copied: a published value the DB lacks (DB field empty, site has it) and the translated object of a field the DB keeps only as its Georgian string.
Fields where the DB has content the site lacks, or both hold different texts, are NOT touched. Records that exist only in the site are listed, not inserted.
claim rows are not changed (they are a search selection; raw_json is what export_layer rebuilds from).
Usage: python -P tools/kb/sync_site_fields.py --check          list what would be copied
       python -P tools/kb/sync_site_fields.py --apply          write entity.raw_json (copy the DB first: D:\\Backups\\TbilisiTimeline\\manual\\...)"""
import collections, json, os, sqlite3, subprocess, sys
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import export_layer  # noqa: E402
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
SITE = os.path.join(ROOT, "site", "data")
apply = "--apply" in sys.argv
def recs(o):
    if isinstance(o, list): return o
    return max((v for v in o.values() if isinstance(v, list)), key=len, default=[])
def rid(r):
    if isinstance(r, dict):
        for k in ("id", "rid", "key"):
            if r.get(k) is not None: return str(r[k])
        p = r.get("properties")
        if isinstance(p, dict) and p.get("id") is not None: return str(p["id"])
    return None
J = lambda x: json.dumps(x, sort_keys=True, ensure_ascii=False)
empty = lambda v: v is None or v == "" or v == {} or v == []
ro = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)
rw = sqlite3.connect(DB) if apply else None
tot = collections.Counter(); skipped_pos = []
for fn in [r[0] for r in ro.execute("SELECT source_file FROM layer_skeleton ORDER BY 1")]:
    if fn == "changelog.json": continue                     # positional records: the new entries are added by tools/kb/add_changelog.py
    try: dbo = json.loads(export_layer.rebuild(ro, fn))
    except Exception as e: print("  cannot rebuild", fn, e); continue
    site = json.load(open(os.path.join(SITE, fn), encoding="utf-8"))
    try: head = json.loads(subprocess.run(["git", "show", "HEAD:site/data/" + fn], capture_output=True, check=True, cwd=ROOT).stdout.decode("utf-8"))
    except Exception: continue
    D = {rid(r): r for r in recs(dbo) if rid(r)}; S = {rid(r): r for r in recs(site) if rid(r)}; H = {rid(r): r for r in recs(head) if rid(r)}
    per = collections.Counter(); only_site = [k for k in S if k not in D]
    for k, d in D.items():
        s = S.get(k); h = H.get(k)
        if s is None or h is None or not isinstance(d, dict) or not isinstance(s, dict): continue
        ch = {}
        for f in set(d) | set(s):
            if J(d.get(f)) == J(s.get(f)): continue
            if J(d.get(f)) == J(h.get(f)) and J(s.get(f)) != J(h.get(f)): ch[f] = s.get(f, "__del__")
            elif empty(d.get(f)) and not empty(s.get(f)): ch[f] = s.get(f)            # published value the DB lacks (DB empty): fill it
            elif isinstance(d.get(f), str) and isinstance(s.get(f), dict) and s[f].get("ka") == d[f]: ch[f] = s[f]   # DB holds only the Georgian string of a translated object
        if not ch: continue
        for f in ch: per[f] += 1
        if apply:
            row = None
            for path, raw, eid in rw.execute("SELECT raw_path, raw_json, id FROM entity WHERE source_file=? AND raw_path IS NOT NULL", (fn,)):
                o = json.loads(raw)
                if rid(o) == k: row = (eid, o); break
            if row is None: print("  no entity for", fn, k); continue
            eid, o = row
            for f, v in ch.items():
                if v == "__del__": o.pop(f, None)
                else: o[f] = v
            rw.execute("UPDATE entity SET raw_json=? WHERE id=?", (json.dumps(o, ensure_ascii=False, separators=(",", ":")), eid))
    if apply: rw.commit()                                   # one layer at a time: the reader above must not meet an open write lock
    if per or only_site:
        print(f"{fn}: fields copied {dict(per)}; records only in the site (not inserted): {only_site[:5]}")
        tot.update(per)
if apply: rw.commit()
print("total field copies:", sum(tot.values()), "(applied)" if apply else "(dry run)")
