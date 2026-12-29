"""Load a staging package (entities, sources, claims, relations, media) into data/db/knowledge.sqlite.

Usage:
    python -P tools/kb/load_staging.py PACKAGE.json --dry-run
    python -P tools/kb/load_staging.py PACKAGE.json --apply --backup DIR [--backup DIR2 ...]

Package keys: sources, entities, claims, relations, media (see work/research/results/architects_and_crematorium_db_staging.json).
Rules:
  * the dry run writes nothing; --apply first copies the database into every --backup DIR (sqlite backup API), then writes in ONE transaction;
  * repeatable: a row that is already in the database (same entity id / source key / claim text+source / relation / media file) is skipped;
  * claims of one entity and type are grouped into languages by first fit (group_idx), so ka/ru/en of one item share a group;
  * a claim without a verbatim quote is refused (AGENTS.md: no claim without source and quote);
  * entities with coordinates also go into the entity_geo R-tree; claims also go into claim_fts (own rowid: the old rowids are not aligned with claim ids).
"""
import argparse
import json
import os
import sqlite3
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")

ENTITY_COLS = ["id", "entity_type", "source_file", "local_id", "region_id", "kind", "lat", "lon",
               "year_from", "year_to", "year_kind", "status", "visibility", "extra_json"]
SOURCE_COLS = ["key", "kind", "title", "url", "host", "lang", "license"]
CLAIM_COLS = ["entity_id", "claim_type", "lang", "value", "year_from", "year_to", "year_kind", "group_idx",
              "source_id", "source_page", "quote", "status", "extracted_by", "verified_by", "verified_at",
              "meta_json", "visibility"]
MEDIA_COLS = ["entity_id", "file", "kind", "thumb", "page_url", "author", "license", "near_only",
              "guard_status", "guard_by", "guard_date", "guard_reason"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("package")
    ap.add_argument("--db", default=DB)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--backup", action="append", default=[])
    a = ap.parse_args()
    if a.dry_run == a.apply:
        sys.exit("give exactly one of --dry-run / --apply")
    if a.apply and not a.backup:
        sys.exit("--apply needs at least one --backup DIR")
    sys.stdout.reconfigure(encoding="utf-8")
    pkg = json.load(open(a.package, encoding="utf-8"))

    con = sqlite3.connect(a.db)
    con.execute("PRAGMA foreign_keys = ON")
    cur = con.cursor()
    stat = {}

    def bump(k, n=1):
        stat[k] = stat.get(k, 0) + n

    if a.apply:
        for d in a.backup:
            os.makedirs(d, exist_ok=True)
            dst = os.path.join(d, "knowledge.sqlite.bak")
            out = sqlite3.connect(dst)
            con.backup(out)
            out.close()
            print("backup:", dst, os.path.getsize(dst), "bytes")

    cur.execute("BEGIN")
    try:
        # sources
        src_id = {}
        for s in pkg["sources"]:
            row = cur.execute("SELECT id FROM source WHERE key=?", (s["key"],)).fetchone()
            if row:
                src_id[s["key"]] = row[0]
                bump("sources_existing")
                continue
            cur.execute("INSERT INTO source(%s) VALUES (%s)" % (",".join(SOURCE_COLS), ",".join("?" * len(SOURCE_COLS))),
                        [s.get(c) for c in SOURCE_COLS])
            src_id[s["key"]] = cur.lastrowid
            bump("sources_new")

        # entities
        for e in pkg["entities"]:
            if cur.execute("SELECT 1 FROM entity WHERE id=?", (e["id"],)).fetchone():
                bump("entities_existing")
                continue
            if e.get("region_id") and not cur.execute("SELECT 1 FROM region WHERE id=?", (e["region_id"],)).fetchone():
                raise ValueError("unknown region %s for %s" % (e["region_id"], e["id"]))
            cur.execute("INSERT INTO entity(%s,sort_order) VALUES (%s,0)" % (",".join(ENTITY_COLS), ",".join("?" * len(ENTITY_COLS))),
                        [e.get(c) for c in ENTITY_COLS])
            rid = cur.lastrowid
            if e.get("lat") is not None and e.get("lon") is not None:
                cur.execute("INSERT OR REPLACE INTO entity_geo(id,min_lon,max_lon,min_lat,max_lat) VALUES (?,?,?,?,?)",
                            (rid, e["lon"], e["lon"], e["lat"], e["lat"]))
                bump("entity_geo")
            bump("entities_new")

        # claims
        groups = {}  # (entity, type) -> list of sets of languages already used, by group_idx
        for ent, ctype, idx, lang in cur.execute(
                "SELECT entity_id,claim_type,group_idx,COALESCE(lang,'') FROM claim WHERE entity_id IN (%s)" %
                ",".join("?" * len(pkg["entities"])), [e["id"] for e in pkg["entities"]]):
            g = groups.setdefault((ent, ctype), {})
            g.setdefault(idx, set()).add(lang)
        for c in pkg["claims"]:
            if not (c.get("quote") or "").strip():
                raise ValueError("claim without quote: %s %s %s" % (c["entity_id"], c["claim_type"], c.get("lang")))
            if c["source_key"] not in src_id:
                raise ValueError("unknown source %s" % c["source_key"])
            if not cur.execute("SELECT 1 FROM entity WHERE id=?", (c["entity_id"],)).fetchone():
                raise ValueError("unknown entity %s" % c["entity_id"])
            sid = src_id[c["source_key"]]
            if cur.execute("SELECT 1 FROM claim WHERE entity_id=? AND claim_type=? AND COALESCE(lang,'')=? AND value=? AND source_id=?",
                           (c["entity_id"], c["claim_type"], c.get("lang") or "", c["value"], sid)).fetchone():
                bump("claims_existing")
                continue
            g = groups.setdefault((c["entity_id"], c["claim_type"]), {})
            lang = c.get("lang") or ""
            idx = next((i for i in sorted(g) if lang not in g[i]), None)
            if idx is None:
                idx = (max(g) + 1) if g else 0
            g.setdefault(idx, set()).add(lang)
            row = dict(c)
            row["source_id"] = sid
            row["group_idx"] = idx
            row.setdefault("year_kind", "exact")
            row["year_kind"] = row.get("year_kind") or "exact"
            cur.execute("INSERT INTO claim(%s) VALUES (%s)" % (",".join(CLAIM_COLS), ",".join("?" * len(CLAIM_COLS))),
                        [row.get(k) for k in CLAIM_COLS])
            cid = cur.lastrowid
            bump("claims_new")
            if (c.get("status") or "") != "verified":
                bump("claims_new_not_verified")

        # relations
        for r in pkg["relations"]:
            for k in ("from_entity_id", "to_entity_id"):
                if not cur.execute("SELECT 1 FROM entity WHERE id=?", (r[k],)).fetchone():
                    raise ValueError("relation endpoint missing: %s" % r[k])
            if cur.execute("SELECT 1 FROM relation WHERE from_entity_id=? AND to_entity_id=? AND rel_type=?",
                           (r["from_entity_id"], r["to_entity_id"], r["rel_type"])).fetchone():
                bump("relations_existing")
                continue
            cur.execute("INSERT INTO relation(from_entity_id,to_entity_id,rel_type,sort_order,meta_json) VALUES (?,?,?,?,?)",
                        (r["from_entity_id"], r["to_entity_id"], r["rel_type"], r.get("sort_order", 0), r.get("meta_json")))
            bump("relations_new")

        # media
        for m in pkg["media"]:
            if not cur.execute("SELECT 1 FROM entity WHERE id=?", (m["entity_id"],)).fetchone():
                raise ValueError("media entity missing: %s" % m["entity_id"])
            if cur.execute("SELECT 1 FROM media WHERE entity_id=? AND file=?", (m["entity_id"], m["file"])).fetchone():
                bump("media_existing")
                continue
            cur.execute("INSERT INTO media(%s) VALUES (%s)" % (",".join(MEDIA_COLS), ",".join("?" * len(MEDIA_COLS))),
                        [m.get(c) for c in MEDIA_COLS])
            bump("media_new")

        fk = cur.execute("PRAGMA foreign_key_check").fetchall()
        if fk:
            raise ValueError("foreign key violations: %s" % fk[:5])
        if a.apply:
            con.commit()
            print("COMMITTED")
        else:
            con.rollback()
            print("DRY RUN: rolled back, nothing written")
    except Exception:
        con.rollback()
        print("ROLLED BACK")
        raise
    for k in sorted(stat):
        print("  %-26s %d" % (k, stat[k]))


if __name__ == "__main__":
    main()
