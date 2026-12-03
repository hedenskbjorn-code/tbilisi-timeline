"""Load the Gemini extraction of the 2008 street encyclopedia into knowledge.sqlite (private rows).

Inputs (all local, read-only):
  tools/enc_gaps/*.json          earlier batches (intervals, undated)       -> part "A0"
  tools/enc_gaps_a/*.json        part A  (intervals, undated, conflict, unsure)
  tools/enc_gaps_b/*.json        part B  (entries not matched by OCR title)
  tools/enc_gaps_c/*.json        part C  (main dictionary, by page)
  tools/enc_gaps_index/*.json    index of earlier names (X-ids)
  data/cache/enc2008_entries.json  id -> headword, page, district (lookup only)
  work/research/tasks/enc3b_items.json  index id -> page (lookup only)

Every record becomes a PRIVATE entity (enc_record / enc_index) with PRIVATE claims
(verbatim quotes of the book). A record is linked to the street entity by relation
`same_as` when its Georgian name matches a street's official name. Nothing is applied
to the site. Idempotent: previous enc rows are deleted and reloaded.

Usage:  python -P tools/kb/load_enc.py [--db PATH] [--dry-run]
Report: work/research/results/kb_load_enc_report.json
"""
import argparse
import glob
import json
import os
import re
import sqlite3
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_DB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
REPORT = os.path.join(ROOT, "work", "research", "results", "kb_load_enc_report.json")
SRC_KEY = "book:tbilisi-streets-avenues-squares-2008"
SRC_TITLE = "Tbilisi. Streets, avenues, squares (თბილისი. ქუჩები, გამზირები, მოედნები), 2008"
LANGS = ("ka", "ru", "en")


def jload(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def norm(s):
    s = re.sub(r"[\s ]+", " ", (s or "").strip())
    return s.replace("„", "").replace("“", "").replace('"', "").replace("«", "").replace("»", "")


class Loader:
    def __init__(self, con):
        self.c = con
        self.n_ent = 0
        self.n_claim = 0
        self.n_rel = 0
        self.source_id = None
        self.streets = {}  # normalized ka name -> [entity ids]

    def prepare(self):
        self.c.execute("DELETE FROM claim_fts WHERE entity_id LIKE 'TB/enc_%'")
        self.c.execute("DELETE FROM entity WHERE entity_type IN ('enc_record','enc_index')")  # cascades claims/relations
        self.c.execute(
            "INSERT OR IGNORE INTO source(key, kind, title, lang) VALUES (?,?,?,?)",
            (SRC_KEY, "book", SRC_TITLE, "ka"),
        )
        self.source_id = self.c.execute("SELECT id FROM source WHERE key=?", (SRC_KEY,)).fetchone()[0]
        for eid, val in self.c.execute(
            "SELECT c.entity_id, c.value FROM claim c JOIN entity e ON e.id=c.entity_id "
            "WHERE e.entity_type='street' AND c.claim_type='name_official' AND c.lang='ka'"
        ):
            self.streets.setdefault(norm(val), []).append(eid)

    def entity(self, etype, part, local_id, *, kind=None, status="draft", extra=None, sort=0):
        eid = f"TB/{etype}:{part}:{local_id}"
        self.c.execute(
            "INSERT INTO entity(id, entity_type, source_file, local_id, region_id, kind, status, sort_order, "
            "extra_json, visibility) VALUES (?,?,?,?,?,?,?,?,?,'private')",
            (eid, etype, f"enc:{part}", str(local_id), "GE-TB", kind, status, sort,
             json.dumps(extra, ensure_ascii=False, separators=(",", ":")) if extra else None),
        )
        self.n_ent += 1
        return eid

    def claim(self, eid, ctype, value, *, lang=None, yf=None, yt=None, yk="exact", group=0, page=None,
              quote=None, status="draft", meta=None):
        if value is None or str(value) == "":
            return
        self.c.execute(
            "INSERT INTO claim(entity_id, claim_type, lang, value, year_from, year_to, year_kind, group_idx, "
            "source_id, source_page, quote, status, extracted_by, meta_json, visibility) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'gemini',?,'private')",
            (eid, ctype, lang, str(value), yf, yt, yk or "exact", group, self.source_id,
             str(page) if page not in (None, "") else None, quote, status,
             json.dumps(meta, ensure_ascii=False, separators=(",", ":")) if meta else None),
        )
        self.c.execute(
            "INSERT INTO claim_fts(value, entity_id, claim_type, lang) VALUES (?,?,?,?)",
            (str(value), eid, ctype, lang or ""),
        )
        self.n_claim += 1

    def link(self, eid, ka_name, via):
        ids = self.streets.get(norm(ka_name), [])
        if len(ids) == 1:
            self.c.execute(
                "INSERT INTO relation(from_entity_id, to_entity_id, rel_type, meta_json) VALUES (?,?,?,?)",
                (eid, ids[0], "same_as", json.dumps({"via": via}, ensure_ascii=False)),
            )
            self.n_rel += 1
            return "linked"
        return "ambiguous" if ids else "unmatched"

    def record(self, part, rec, enc_entry, stats):
        rid = rec.get("id") or f"p{rec.get('page')}-{stats['seq']}"
        stats["seq"] += 1
        page = rec.get("page") or (enc_entry or {}).get("page")
        ka = rec.get("ka_now") or (enc_entry or {}).get("name") or ""
        mstat = rec.get("status", "ok")
        extra = {k: rec[k] for k in ("district", "ka_now", "ru_now", "en_now", "skip_reason", "note_ka",
                                      "heading_quote", "page") if rec.get(k)}
        extra["model_status"] = mstat
        if enc_entry:
            extra["enc_name"] = enc_entry.get("name")
            extra.setdefault("district", enc_entry.get("district"))
            extra["enc_page"] = enc_entry.get("page")
        eid = self.entity("enc_record", part, rid, kind=rec.get("kind_of_place"),
                          status="held" if mstat == "skip" else "draft", extra=extra)
        for gi, iv in enumerate(rec.get("intervals") or [], 1):
            for lg in LANGS:
                self.claim(eid, "enc_interval", iv.get(lg), lang=lg, yf=iv.get("from"), yt=iv.get("to"),
                           yk=iv.get("kind"), group=gi, page=page, quote=iv.get("quote"))
        for gi, un in enumerate(rec.get("undated") or [], 1):
            for lg in LANGS:
                self.claim(eid, "enc_undated", un.get(lg), lang=lg, group=gi, page=page, quote=un.get("quote"))
        for gi, us in enumerate(rec.get("unsure") or [], 1):
            self.claim(eid, "enc_unsure", us.get("why") or json.dumps(us, ensure_ascii=False), group=gi,
                       page=page, quote=us.get("quote"), status="unsure", meta=us)
        for gi, cf in enumerate(rec.get("conflict") or [], 1):
            self.claim(eid, "enc_conflict", cf.get("article"), lang="ru", group=gi, page=page,
                       quote=cf.get("quote"), status="held", meta={"ka": cf.get("ka"), "site": cf.get("site")})
        if rec.get("note_ka"):
            self.claim(eid, "enc_note", rec["note_ka"], lang="ka", page=page)
        res = self.link(eid, ka, "ka_now" if rec.get("ka_now") else "enc_name")
        stats[res] += 1
        return res

    def index_record(self, rec, page, stats):
        eid = self.entity("enc_index", "IDX", rec["id"],
                          status="draft", extra={"model_status": rec.get("status"), "note": rec.get("note"),
                                                  "targets": rec.get("targets"), "page": page})
        old = rec.get("old") or {}
        for lg in LANGS:
            self.claim(eid, "enc_old_name", old.get(lg), lang=lg, page=page, quote=rec.get("quote"),
                       status="unsure" if rec.get("status") != "ok" else "draft")
        res = "unmatched"
        for t in rec.get("targets") or []:
            r = self.link(eid, t.get("ka"), "index_target")
            if r == "linked":
                res = "linked"
        stats[res] += 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    entries = {e["id"]: e for e in jload(os.path.join(ROOT, "data", "cache", "enc2008_entries.json"))}
    idx_pages = {i["id"]: i.get("p") for i in jload(os.path.join(ROOT, "work", "research", "tasks", "enc3b_items.json"))}
    con = sqlite3.connect(a.db)
    con.execute("PRAGMA foreign_keys = ON")
    ld = Loader(con)
    report = {"parts": {}}
    try:
        ld.prepare()
        parts = [("A0", "tools/enc_gaps/*.json"), ("A", "tools/enc_gaps_a/*.json"),
                 ("B", "tools/enc_gaps_b/*.json"), ("C", "tools/enc_gaps_c/*.json")]
        for part, pat in parts:
            stats = {"records": 0, "linked": 0, "ambiguous": 0, "unmatched": 0, "seq": 0}
            unm = []
            for f in sorted(glob.glob(os.path.join(ROOT, pat))):
                for rec in jload(f):
                    stats["records"] += 1
                    res = ld.record(part, rec, entries.get(rec.get("id")), stats)
                    if res != "linked":
                        unm.append(rec.get("id") or f"p{rec.get('page')}")
            stats.pop("seq")
            stats["not_linked_ids"] = unm
            report["parts"][part] = stats
        stats = {"records": 0, "linked": 0, "ambiguous": 0, "unmatched": 0}
        for f in sorted(glob.glob(os.path.join(ROOT, "tools/enc_gaps_index/*.json"))):
            for rec in jload(f):
                stats["records"] += 1
                ld.index_record(rec, idx_pages.get(rec["id"]), stats)
        report["parts"]["IDX"] = stats
        report["totals"] = {"entities": ld.n_ent, "claims": ld.n_claim, "relations": ld.n_rel}
        if a.dry_run:
            con.rollback()
        else:
            con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()
    if not a.dry_run:
        os.makedirs(os.path.dirname(REPORT), exist_ok=True)
        with open(REPORT, "w", encoding="utf-8", newline="\n") as f:
            json.dump(report, f, ensure_ascii=False, indent=1)
    print("dry-run, nothing written" if a.dry_run else f"loaded; report: {REPORT}")
    for p, s in report["parts"].items():
        print(f"  {p:<3} records={s['records']:<4} linked={s['linked']:<4} ambiguous={s['ambiguous']:<3} unmatched={s['unmatched']}")
    print("  totals:", report["totals"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
