"""CLI query helper for data/db/knowledge.sqlite.

Usage:
    python -P tools/kb/query.py stats
    python -P tools/kb/query.py find "<text>" [--limit 20]
    python -P tools/kb/query.py missing-lang [--type place] [--limit 30]
    python -P tools/kb/query.py entity "<entity_id>"
    python -P tools/kb/query.py sql "<SELECT ...>"
"""
import argparse
import os
import sqlite3
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DB_PATH = os.path.join(ROOT, "data", "db", "knowledge.sqlite")


def connect():
    if not os.path.exists(DB_PATH):
        print(f"Database not found: {DB_PATH}. Run: python -P tools/kb/import_all.py", file=sys.stderr)
        raise SystemExit(1)
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    return con


def cmd_stats(con, _args):
    print("=== meta ===")
    for r in con.execute("SELECT key, value FROM meta WHERE key NOT LIKE '%_extra' AND key NOT LIKE '%_order' AND key NOT LIKE '%_orphans'"):
        print(f"  {r['key']}: {r['value']}")
    print("\n=== entities by type ===")
    for r in con.execute("SELECT * FROM v_entity_summary"):
        print(f"  {r['entity_type']:<18} {r['source_file']:<24} total={r['entities']:<5} coords={r['with_coords']:<5} geom={r['with_geom']}")
    print("\n=== totals ===")
    for tbl in ("entity", "claim", "source", "media", "relation", "ui_translation"):
        n = con.execute(f"SELECT COUNT(*) FROM {tbl}").fetchone()[0]
        print(f"  {tbl:<16} {n}")


def cmd_find(con, args):
    q = args.query.replace('"', '""')
    rows = con.execute(
        """SELECT entity_id, claim_type, lang, value
           FROM claim_fts
           WHERE claim_fts MATCH ?
           LIMIT ?""",
        (f'"{q}"', args.limit),
    ).fetchall()
    for r in rows:
        print(f"{r['entity_id']} | {r['claim_type']} ({r['lang']}) | {r['value'][:120]}")
    print(f"({len(rows)} row(s))")


def cmd_missing_lang(con, args):
    sql = "SELECT entity_type, entity_id, claim_type, has_ka, has_ru, has_en FROM v_missing_translations"
    params = []
    if args.type:
        sql += " WHERE entity_type = ?"
        params.append(args.type)
    sql += " LIMIT ?"
    params.append(args.limit)
    rows = con.execute(sql, params).fetchall()
    for r in rows:
        miss = [lg for lg, ok in (("ka", r["has_ka"]), ("ru", r["has_ru"]), ("en", r["has_en"])) if not ok]
        print(f"{r['entity_type']:<14} {r['entity_id']:<36} {r['claim_type']:<16} missing={','.join(miss)}")
    print(f"({len(rows)} row(s))")


def cmd_entity(con, args):
    e = con.execute("SELECT * FROM entity WHERE id = ?", (args.id,)).fetchone()
    if not e:
        print("Not found:", args.id)
        return
    print(dict(e))
    print("\n--- claims ---")
    for c in con.execute("SELECT claim_type, lang, year_from, year_to, value, quote FROM claim WHERE entity_id = ? ORDER BY claim_type, group_idx, lang", (args.id,)):
        yrs = f" [{c['year_from']}..{c['year_to']}]" if c["year_from"] is not None else ""
        print(f"  {c['claim_type']}({c['lang']}){yrs}: {c['value'][:160]}")


def cmd_sql(con, args):
    rows = con.execute(args.query).fetchall()
    if not rows:
        print("(0 rows)")
        return
    cols = rows[0].keys()
    print(" | ".join(cols))
    for r in rows[:200]:
        print(" | ".join(str(r[c]) for c in cols))
    print(f"({len(rows)} row(s))")


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("stats").set_defaults(fn=cmd_stats)
    p_find = sub.add_parser("find")
    p_find.add_argument("query")
    p_find.add_argument("--limit", type=int, default=20)
    p_find.set_defaults(fn=cmd_find)
    p_ml = sub.add_parser("missing-lang")
    p_ml.add_argument("--type", default=None)
    p_ml.add_argument("--limit", type=int, default=30)
    p_ml.set_defaults(fn=cmd_missing_lang)
    p_ent = sub.add_parser("entity")
    p_ent.add_argument("id")
    p_ent.set_defaults(fn=cmd_entity)
    p_sql = sub.add_parser("sql")
    p_sql.add_argument("query")
    p_sql.set_defaults(fn=cmd_sql)

    args = ap.parse_args()
    con = connect()
    try:
        args.fn(con, args)
    finally:
        con.close()


if __name__ == "__main__":
    main()
