"""Rebuild layer JSON files from knowledge.sqlite (entity.raw_json + layer_skeleton) and check them.

Usage:
    python -P tools/kb/export_layer.py --check [--db PATH] [file.json ...]
        rebuild every layer (or the named ones) in memory, compare with site/data/<file>, print one line per layer
    python -P tools/kb/export_layer.py --write DIR [file.json ...]
        also write the rebuilt files to DIR (never into site/data; copy by hand after review)

Exit code 0 only if every checked layer is byte-identical to site/data.
Note: street layers (street_names/notes/geom/objects, namesakes) have their own exporter (export_streets.py).
"""
import argparse
import hashlib
import json
import os
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import layerio  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_DB = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
SITE_DATA = os.path.join(ROOT, "site", "data")
PLAQUE_OVERRIDES = Path(ROOT) / "data/curated/plaque_publication_overrides.json"
PLAQUE_FIELDS = {"d", "dw", "ins", "n", "w"}


def field_digest(record, field):
    payload = json.dumps([field in record, record.get(field)], sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def apply_plaque_publication(layer, overrides):
    records = {record["id"]: record for record in layer["items"]}
    if len(records) != len(layer["items"]):
        raise ValueError("duplicate plaque ID in the database layer")
    for plaque_id, override in overrides.items():
        if plaque_id not in records:
            raise ValueError(f"published plaque {plaque_id} is missing from the database layer")
        record = records[plaque_id]
        for field, change in override["fields"].items():
            if field not in PLAQUE_FIELDS:
                raise ValueError(f"{plaque_id}: unexpected publication override for {field}")
            published = {"value": change["value"]} if "value" in change else {}
            if field_digest(record, field) not in (change["expected"], field_digest(published, "value")):
                raise ValueError(f"{plaque_id}.{field} changed in SQLite; compare --raw before updating the publication override")
            if "value" in change:
                record[field] = change["value"]
            else:
                record.pop(field, None)
        if "order" in override:
            order = override["order"]
            if len(set(order)) != len(order) or not set(order) <= record.keys():
                raise ValueError(f"{plaque_id}: publication field order no longer matches the record")
            ordered = {field: record[field] for field in order}
            ordered.update((field, value) for field, value in record.items() if field not in ordered)
            record.clear()
            record.update(ordered)


def check_plaque_loss(publication_bytes, output_bytes, retired=()):
    """Prevent new gaps in plaque cards when rebuilding from older DB copies."""
    retired_ids = set(retired)
    publication = json.loads(publication_bytes)["items"]
    output = {record["id"]: record for record in json.loads(output_bytes)["items"]}
    for record in publication:
        plaque_id = record["id"]
        if plaque_id in retired_ids:
            continue
        if plaque_id not in output:
            raise ValueError(f"plaque {plaque_id} would disappear from the export")
        for field in ("d", "n", "ins"):
            current = record.get(field)
            exported = output[plaque_id].get(field)
            if isinstance(current, dict):
                exported = exported if isinstance(exported, dict) else {}
                for lang, text in current.items():
                    if text and not exported.get(lang):
                        raise ValueError(f"plaque {plaque_id}.{field}.{lang} would disappear from the export")
            elif current and (not exported or isinstance(exported, dict)):
                raise ValueError(f"plaque {plaque_id}.{field} would disappear from the export")


def rebuild(con, source_file, *, publication=False):
    row = con.execute(
        "SELECT skeleton_json, fmt_json FROM layer_skeleton WHERE source_file=?", (source_file,)
    ).fetchone()
    if row is None:
        raise KeyError(f"no skeleton for {source_file}")
    obj = json.loads(row[0])
    fmt = json.loads(row[1]) if row[1] else None
    if fmt is None:
        raise ValueError(f"{source_file}: no reproducible format stored")
    for path, raw in con.execute(
        "SELECT raw_path, raw_json FROM entity WHERE source_file=? AND raw_path IS NOT NULL ORDER BY rowid_",
        (source_file,),
    ):
        layerio.set_path(obj, json.loads(path), json.loads(raw))
    if publication and source_file == "plaques.json":
        import plaque_release

        patch = json.loads(PLAQUE_OVERRIDES.read_text(encoding="utf-8"))
        apply_plaque_publication(obj, patch["records"])
        claims = json.loads(plaque_release.SELECTED.read_bytes())["claims"]
        for claim in claims:
            if claim != plaque_release.public_claim(con, claim["claim_id"]):
                raise ValueError(f"plaque {claim['plaque']}.d.{claim['lang']}: selection differs from the public SQLite claim")
        plaque_release.apply_selection(obj, claims)
        fmt = patch["format"]
    return layerio.render(obj, fmt)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="*")
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--write", metavar="DIR")
    ap.add_argument("--raw", action="store_true", help="compare the SQLite records without plaque publication overrides")
    a = ap.parse_args()
    con = sqlite3.connect(f"file:{a.db}?mode=ro", uri=True)
    names = a.files or [r[0] for r in con.execute("SELECT source_file FROM layer_skeleton ORDER BY 1")]
    bad = 0
    for fn in names:
        try:
            data = rebuild(con, fn, publication=not a.raw)
            with open(os.path.join(SITE_DATA, fn), "rb") as f:
                orig = f.read()
            if fn == "plaques.json":
                if a.write and (Path(a.write) / fn).resolve() == (Path(SITE_DATA) / fn).resolve():
                    raise ValueError("write plaque exports to a staging directory, outside site/data")
                if not a.raw:
                    al_path = Path(ROOT) / "data/curated/removal_allowlist.json"
                    retired = ()
                    if al_path.exists():
                        rems = json.loads(al_path.read_text(encoding="utf-8")).get("removals", {})
                        retired = [k.split(":", 1)[1] for k in rems if k.startswith("plaques.json:")]
                    check_plaque_loss(orig, data, retired=retired)
        except Exception as e:  # noqa: BLE001
            print(f"  {fn:<24} ERROR {e}")
            bad += 1
            continue
        same = data == orig
        if not same:
            bad += 1
            n = next((i for i, (x, y) in enumerate(zip(data, orig)) if x != y), min(len(data), len(orig)))
            print(f"  {fn:<24} DIFF  rebuilt={len(data)} site={len(orig)} first difference at byte {n}")
        else:
            print(f"  {fn:<24} OK    {len(data) // 1024} KB byte-identical")
        if a.write:
            os.makedirs(a.write, exist_ok=True)
            with open(os.path.join(a.write, fn), "wb") as f:
                f.write(data)
    print(f"{len(names) - bad}/{len(names)} layers byte-identical")
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
