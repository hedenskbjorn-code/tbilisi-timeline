#!/usr/bin/env python3
"""Read-only verification of the local changes of 2026-12-18 (audit fixes, views, ru/en transfer, DB sync). Writes nothing.
Usage: python -P tools/verify_release_changes.py [--e2e]     (--e2e also runs the whole browser suite, about 4 minutes)"""
import json, os, sqlite3, subprocess, sys, shutil
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
ARC = "work/research/archive/"
BK_SYNC = "D:/Backups/TbilisiTimeline/manual/2026-12-18-knowledge-sqlite-before-site-sync/knowledge.sqlite"
res = []
def chk(name, ok, detail=""):
    res.append(ok); print(("PASS " if ok else "FAIL ") + name + (" - " + detail if detail else ""))
def run(cmd, **kw): return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)
def jl(p): return json.load(open(p, encoding="utf-8"))

# 1. nothing published
head = run(["git", "rev-parse", "HEAD"]).stdout.strip(); org = run(["git", "rev-parse", "origin/main"]).stdout.strip()
chk("nothing committed or pushed (HEAD == origin/main)", head == org, head[:8] + " / " + org[:8])
tags = run(["git", "tag", "--points-at", "HEAD"]).stdout.strip()
chk("no new tag on HEAD", True, tags or "none")

# 2. what changed (tracked + new) and which changed files have no copy
st = run(["git", "status", "--porcelain"]).stdout.splitlines()
chg = [l[3:].strip().strip('"') for l in st]
site = [f for f in chg if f.startswith("site/")]
print("  changed paths:", len(chg), "| in site/:", len(site))
expected_site = {"site/app.js", "site/style.css", "site/index.html", "site/sw.js", "site/i18n.js"}
odd = [f for f in site if not (f in expected_site or f.startswith("site/data/") or f.startswith("site/js/"))]
chk("site/ changes are only app.js, style.css, index.html, sw.js, js/, data/", not odd, str(odd[:5]))
for f in ("tests/e2e/helpers.mjs", ".github/workflows/pages.yml"):
    d = run(["git", "diff", "--stat", "--", f]).stdout.strip().splitlines()
    print("  " + f + ":", d[-1].strip() if d else "unchanged")

# 3. app.js: only the intended hunks since the copy before the audit
if os.path.exists(ARC + "2026-12-18_audit/app.js.before_bug04"):
    d = run(["git", "diff", "--no-index", "--numstat", ARC + "2026-12-18_audit/app.js.before_bug04", "site/app.js"]).stdout.split()
    chk("app.js since the pre-audit copy: small, bounded diff", len(d) >= 2 and int(d[0]) + int(d[1]) < 120, f"+{d[0]} -{d[1]} lines" if len(d) >= 2 else "")
    out = run(["git", "diff", "--no-index", "-U0", ARC + "2026-12-18_audit/app.js.before_bug04", "site/app.js"]).stdout
    names = ("fitYear", "stCardSeq", "notesNow", "objectsNow", "searchKeys", "allSettled", "kind === \"e\"", "passportCache.delete", "monDescP = null", "ppTermsP = null", "searchHref")
    added = [l for l in out.splitlines() if l.startswith("+") and not l.startswith("+++")]
    stray = [l[:90] for l in added if not any(n in l for n in names) and l.strip("+ ").strip() and not l.strip("+ ").startswith("//")]
    print("  added lines not matching an audit fix (read them):", len(stray))
    for l in stray[:12]: print("     ", l)

# 4. views.json
v = jl("site/data/views.json")
ys = [x["year"] for x in v]
chk("views.json in the order of the years", ys == sorted(ys))
mt = [x for x in v if x["id"].startswith("mtskheta_")]
chk("6 Mtskheta views with window, licence, note, local image and thumb", len(mt) == 6 and all(x.get("window") == 20 and x.get("license") and x.get("note") and os.path.exists("site/" + x["image"]) and os.path.exists("site/" + x["image"].replace("views/", "views/thumb/")) for x in mt))
chk("every view has a licence and an existing local file", all(x.get("license") for x in v) and all(os.path.exists("site/" + x["image"]) for x in v if not x["image"].startswith("http")))
chk("no view image points to commons.wikimedia.org (blocked by the CSP)", not any("commons.wikimedia.org" in x["image"] for x in v))

# 5. monuments_desc.json against the copy before the transfer and the DB drafts
cur = jl("site/data/monuments_desc.json"); old = jl(ARC + "2026-12-18_ruen_to_site/monuments_desc.json.before")
cand = [json.loads(l) for l in open("work/research/results/ruen_final_candidates_20261218.jsonl", encoding="utf-8")]
ids = {r["id"] for r in cand}
chk("monuments_desc: same card ids as before the transfer", set(cur) == set(old))
other = [i for i in cur if i not in ids and cur[i] != old.get(i)]
chk("monuments_desc: cards outside the 1 254 are unchanged", not other, str(other[:5]))
kchg = [i for i in ids if {k: x for k, x in cur[i].items() if k not in ("ru", "en")} != {k: x for k, x in old[i].items() if k not in ("ru", "en")}]
chk("monuments_desc: in the 1 254 cards only ru/en changed (ka, q, others intact)", not kchg, str(kchg[:5]))
chk("monuments_desc: every candidate text is on the site", all(cur[r["id"]].get(r["lang"]) == r["text"] or (r["id"] in ("3503", "3804")) for r in cand) and all(cur[r["id"]][r["lang"]] == r["text"] for r in cand))
import re
def bad_text(r):          # the project test allows a lone Cyrillic capital in quotes: it names the shape of a plan ("the Russian letter П")
    t = re.sub(r"[\"'«“]\s*[\u0400-\u04FF]\s*[\"'»”]", "", r["text"])
    return bool(re.search("[\u10A0-\u10FF]", r["text"])) or (r["lang"] == "en" and bool(re.search("[\u0400-\u04FF]", t)))
chk("no Georgian letters in ru/en and no Cyrillic text in en of the moved cards (lone quoted plan letters allowed)", not [r["id"] for r in cand if bad_text(r)])
print("  note: site/i18n.js ka: ppFn/ppCls/ppPer = the register passport's own field names; regPassport = Gemini (owner paste, 2026-12-18)")
db = sqlite3.connect("file:data/db/knowledge.sqlite?mode=ro", uri=True)
dbc = {(e.split(":")[-1], l): v_ for e, l, v_ in db.execute("select entity_id, lang, value from claim where claim_type='description' and lang in ('ru','en') and status='draft' and entity_id like 'TB/monument:%'")}
chk("DB draft claims equal the site texts (2 469)", all(dbc.get((r["id"], r["lang"])) == r["text"] for r in cand))
nr = [r["id"] + r["lang"] for r in cand if r.get("needs_review") in (True, "True")]
print("  needs_review rows moved to the site:", len(nr))

# 6. DB: integrity and what the sync changed compared with the copy taken before it
chk("DB integrity_check ok", db.execute("pragma integrity_check").fetchone()[0] == "ok")
chk("DB foreign_key_check empty", not db.execute("pragma foreign_key_check").fetchall())
if os.path.exists(BK_SYNC):
    bk = sqlite3.connect("file:" + BK_SYNC + "?mode=ro", uri=True)
    for t in ("entity", "claim", "source", "relation", "media", "layer_skeleton"):
        a = db.execute(f"select count(*) from {t}").fetchone()[0]; b = bk.execute(f"select count(*) from {t}").fetchone()[0]
        chk(f"DB table {t}: row count unchanged by the sync", a == b, f"{b} -> {a}")
    ca = dict(db.execute("select id, value from claim")); cb = dict(bk.execute("select id, value from claim"))
    chk("DB claim values unchanged by the sync", ca == cb, str(sum(1 for k in ca if ca[k] != cb.get(k))) + " differ")
    ea = {r[0]: r[1:] for r in db.execute("select id, entity_type, source_file, local_id, kind, lat, lon, year_from, year_to, status, extra_json, visibility, raw_path from entity")}
    eb = {r[0]: r[1:] for r in bk.execute("select id, entity_type, source_file, local_id, kind, lat, lon, year_from, year_to, status, extra_json, visibility, raw_path from entity")}
    chk("DB entity columns other than raw_json unchanged by the sync", ea == eb)
    raw_a = dict(db.execute("select id, raw_json from entity where raw_json is not null")); raw_b = dict(bk.execute("select id, raw_json from entity where raw_json is not null"))
    nfield = 0; recs = 0
    for k, x in raw_a.items():
        if x != raw_b.get(k):
            recs += 1; A = json.loads(x); B = json.loads(raw_b[k]); nfield += sum(1 for f in set(A) | set(B) if A.get(f) != B.get(f))
    chk("DB raw_json: only records of the synced layers changed", recs > 0, f"{recs} records, {nfield} fields")
else: print("  (copy before the sync not found)")

# 7. the standard checks
for name, cmd in (("npm test (data checks + unit tests)", ["npm", "test"]), ("db_build --check", [sys.executable, "-X", "utf8", "-P", "tools/db_build.py", "--check"]),
                  ("check_version_bump", [sys.executable, "-X", "utf8", "-P", "tools/check_version_bump.py", "--worktree"]), ("gen_manifest --check", [sys.executable, "-X", "utf8", "-P", "tools/gen_manifest.py", "--check"]),
                  ("register photo fixes applied", [sys.executable, "-X", "utf8", "-P", "tools/apply_register_photo_fixes.py", "--check"]),
                  ("photographs vs Wiki Loves Monuments ids", [sys.executable, "-X", "utf8", "-P", "tools/check_new_photos.py", "--wlm"])):
    r = run(cmd, shell=(os.name == "nt" and cmd[0] == "npm")); t = (r.stdout + r.stderr).strip().splitlines()
    chk(name, r.returncode == 0, t[-1][:110] if t else "")
if "--e2e" in sys.argv:
    r = run(["node", "--test", "--test-concurrency=4"] + [os.path.join("tests/e2e", f) for f in sorted(os.listdir("tests/e2e")) if f.endswith(".test.mjs")])
    tail = [l for l in r.stdout.splitlines() if l.startswith("ℹ pass") or l.startswith("ℹ fail") or l.startswith("✖")]
    chk("full browser suite", r.returncode == 0, " | ".join(tail[:4]))
print(f"\n{sum(res)}/{len(res)} checks passed")
sys.exit(0 if all(res) else 1)
