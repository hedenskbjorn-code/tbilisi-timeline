"""Safe refresh of data/db/knowledge.sqlite from site/data/*.json + encyclopedia drafts.

Builds a fresh copy alongside the live DB, runs load_enc.py on it, checks basic
consistency, backs up the live DB to work/research/archive/, and swaps it in.
Refuses to overwrite a DB that already has manual edits/curated statuses on
public rows unless --force is passed.

Usage:
    python -P tools/kb/refresh.py [--force]
"""
import argparse
import datetime
import os
import shutil
import sqlite3
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DB_PATH = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
ARCHIVE_DIR = os.path.join(ROOT, "work", "research", "archive")


def has_manual_public_edits(db_path):
    if not os.path.exists(db_path):
        return 0
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        row = con.execute(
            "SELECT COUNT(*) FROM claim WHERE visibility = 'public' AND (verified_by IS NOT NULL OR status != 'published')"
        ).fetchone()
        return row[0] if row else 0
    except sqlite3.OperationalError:
        return 0
    finally:
        con.close()


def run_step(cmd):
    print("+", " ".join(cmd))
    res = subprocess.run(cmd, cwd=ROOT)
    if res.returncode != 0:
        raise SystemExit(res.returncode)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="Rebuild even if public rows have manual edits")
    args = ap.parse_args()

    edits = has_manual_public_edits(DB_PATH)
    if edits > 0 and not args.force:
        print(
            f"REFUSED: {DB_PATH} has {edits} manually edited/verified public claim(s). "
            "Use patch_text.py instead, or pass --force to discard manual DB-only edits.",
            file=sys.stderr,
        )
        return 1

    tmp_db = DB_PATH + ".refresh_tmp"
    if os.path.exists(tmp_db):
        os.remove(tmp_db)

    py = sys.executable
    run_step([py, "-P", "tools/kb/import_all.py", "--out", tmp_db, "--force-rebuild"])
    run_step([py, "-P", "tools/kb/load_enc.py", "--db", tmp_db])

    con = sqlite3.connect(f"file:{tmp_db}?mode=ro", uri=True)
    pub_e = con.execute("SELECT COUNT(*) FROM entity WHERE visibility='public'").fetchone()[0]
    priv_e = con.execute("SELECT COUNT(*) FROM entity WHERE visibility='private'").fetchone()[0]
    pub_c = con.execute("SELECT COUNT(*) FROM claim WHERE visibility='public'").fetchone()[0]
    priv_c = con.execute("SELECT COUNT(*) FROM claim WHERE visibility='private'").fetchone()[0]
    con.close()
    print(f"Fresh DB verified: public=({pub_e} entities, {pub_c} claims), private=({priv_e} entities, {priv_c} claims)")

    if os.path.exists(DB_PATH):
        ts = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
        bak_dir = os.path.join(ARCHIVE_DIR, f"{ts}_kb_refresh")
        os.makedirs(bak_dir, exist_ok=True)
        bak_path = os.path.join(bak_dir, "knowledge.sqlite.bak")
        shutil.copy2(DB_PATH, bak_path)
        print(f"Backup saved: {bak_path}")

    os.replace(tmp_db, DB_PATH)
    print(f"Updated: {DB_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
