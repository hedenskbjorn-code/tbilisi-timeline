"""Build the public plaque layer and check selected descriptions against the local KB."""

import argparse
import gzip
import json
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import export_layer  # noqa: E402
import layerio  # noqa: E402

ROOT = Path(export_layer.ROOT)
SELECTED = ROOT / "data/curated/plaque_release_claims.json"
SITE = ROOT / "site/data/plaques.json"
LANGUAGES = ("ru", "en", "ka")
BASE_REVISION = "70c7cab96269db62dbe2a2c119fec6788ce2d924"
BASE_SNAPSHOT = ROOT / "data/curated/plaque_base_70c7cab.json.gz"


def published_base():
    if BASE_SNAPSHOT.is_file():
        return gzip.decompress(BASE_SNAPSHOT.read_bytes())
    result = subprocess.run(
        ["git", "show", f"{BASE_REVISION}:site/data/plaques.json"],
        cwd=ROOT, capture_output=True, check=False,
    )
    if result.returncode:
        raise ValueError(f"missing plaque release base {BASE_REVISION}; fetch the repository history")
    return result.stdout


def public_claim(con, claim_id):
    row = con.execute("""
        SELECT e.local_id, c.lang, c.value, s.key, c.source_page, c.quote
          FROM claim c
          JOIN entity e ON e.id = c.entity_id
          JOIN source s ON s.id = c.source_id
         WHERE c.id = ? AND e.source_file = 'plaques.json' AND e.entity_type = 'plaque'
           AND e.visibility = 'public' AND c.visibility = 'public'
           AND c.claim_type = 'description'
           AND c.status IN ('published', 'verified', 'owner_approved')
    """, (claim_id,)).fetchone()
    if row is None:
        raise ValueError(f"claim {claim_id}: expected an approved public plaque description with a source")
    claim = dict(zip(("plaque", "lang", "value", "source", "page", "quote"), row))
    claim["claim_id"] = claim_id
    claim_location(claim)
    return claim


def claim_location(claim):
    plaque, lang = claim["plaque"], claim["lang"]
    if (
        not isinstance(plaque, str) or not plaque.strip() or lang not in LANGUAGES
        or type(claim["claim_id"]) is not int or claim["claim_id"] <= 0
        or any(not isinstance(claim[field], str) or not claim[field].strip()
               for field in ("value", "source", "quote"))
    ):
        raise ValueError(f"plaque {plaque}.d.{lang}: invalid claim, source or quotation")
    return plaque, lang


def apply_selection(layer, claims):
    records = {row["id"]: row for row in layer["items"]}
    if len(records) != len(layer["items"]):
        raise ValueError("duplicate plaque ID in the release base")
    seen = set()
    changed = set()
    for claim in claims:
        plaque, lang = location = claim_location(claim)
        if location in seen or plaque not in records:
            raise ValueError(f"plaque {plaque}.d.{lang}: duplicate selection or missing plaque")
        seen.add(location)
        records[plaque].setdefault("d", {})[lang] = claim["value"]
        changed.add(plaque)
    for plaque in changed:
        descriptions = records[plaque]["d"]
        if all((plaque, lang) in seen for lang in LANGUAGES):
            ordered = {lang: descriptions[lang] for lang in LANGUAGES}
            ordered.update(descriptions)
            records[plaque]["d"] = ordered


def validate_retired(records, selection):
    retired = selection.get("retired") or {}
    if not retired:
        return {}
    removals = json.loads((ROOT / "data" / "curated" / "removal_allowlist.json").read_bytes()).get("removals", {})
    for plaque_id, info in retired.items():
        if not isinstance(info, dict) or not info.get("merged_into"):
            raise ValueError(f"retired plaque {plaque_id} requires merged_into")
        if plaque_id in (selection.get("metadata") or {}):
            raise ValueError(f"retired plaque {plaque_id} cannot remain in metadata")
        if any(c.get("plaque") == plaque_id for c in selection.get("claims") or ()):
            raise ValueError(f"retired plaque {plaque_id} cannot remain in claims")
        target = info["merged_into"]
        if target not in records or target in retired:
            raise ValueError(f"retired plaque {plaque_id}: survivor {target} missing from release")
        if removals.get(f"plaques.json:{plaque_id}", {}).get("target") != f"plaques.json:{target}":
            raise ValueError(f"retired plaque {plaque_id}: missing matching removal_allowlist.json entry")
    return retired


def build(base, selection):
    layer, fmt = layerio.sniff(base)
    if fmt is None:
        raise ValueError("the plaque release base has no reproducible format")
    records = {row["id"]: row for row in layer["items"]}
    if len(records) != len(layer["items"]):
        raise ValueError("duplicate plaque ID in the release base")
    retired = validate_retired(records, selection)
    if retired:
        layer["items"] = [row for row in layer["items"] if row["id"] not in retired]
        records = {row["id"]: row for row in layer["items"]}
    for plaque, changes in selection["metadata"].items():
        if {"id", "d"} & changes.keys():
            raise ValueError(f"plaque {plaque}: descriptions require a selected claim and IDs are immutable")
        if plaque not in records:
            records[plaque] = {"id": plaque}
            layer["items"].append(records[plaque])
        for field, value in changes.items():
            if value is None:
                records[plaque].pop(field, None)
            else:
                records[plaque][field] = value
    apply_selection(layer, selection["claims"])
    output = layerio.render(layer, fmt)
    export_layer.check_plaque_loss(base, output, retired=retired)
    return output


def check_site(rebuilt, site):
    export_layer.check_plaque_loss(site, rebuilt)
    export_layer.check_plaque_loss(rebuilt, site)
    if rebuilt == site:
        return
    expected = {row["id"]: row for row in json.loads(rebuilt)["items"]}
    for row in json.loads(site)["items"]:
        original = expected[row["id"]]
        published = row.get("d") or {}
        descriptions = original.get("d") or {}
        for lang in published.keys() | descriptions.keys():
            if published.get(lang) != descriptions.get(lang):
                raise ValueError(f"plaque {row['id']}.d.{lang}: site differs from the approved export")
        for field in original.keys() | row.keys():
            if original.get(field) != row.get(field):
                raise ValueError(f"plaque {row['id']}.{field}: site differs from the release export")
    raise ValueError("plaques.json is not byte-identical to the release export (check order and formatting)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--ci", action="store_true", help="verify the public snapshot in a clean clone")
    mode.add_argument("--select-claim", type=int, nargs="+", help="copy approved claims from SQLite into the release selection")
    mode.add_argument("--write", type=Path, metavar="FILE", help="write the approved export for review outside site/")
    parser.add_argument("--db", type=Path, default=Path(export_layer.DEFAULT_DB))
    args = parser.parse_args()

    try:
        selection = json.loads(SELECTED.read_bytes())
        claims = selection["claims"]
        if not args.ci:
            with sqlite3.connect(args.db.resolve().as_uri() + "?mode=ro", uri=True) as con:
                if args.select_claim:
                    selected = {claim_location(claim): claim for claim in claims}
                    for claim_id in args.select_claim:
                        claim = public_claim(con, claim_id)
                        selected[claim_location(claim)] = claim
                    claims = [selected[key] for key in sorted(selected)]
                for claim in claims:
                    if claim != public_claim(con, claim["claim_id"]):
                        raise ValueError(f"plaque {claim['plaque']}.d.{claim['lang']}: selection differs from the public SQLite claim")
        selection["claims"] = claims
        rebuilt = build(published_base(), selection)
        if args.select_claim:
            SELECTED.write_text(json.dumps(selection, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        elif args.write:
            output = args.write.resolve()
            if output.is_relative_to(ROOT / "site"):
                raise ValueError("write the plaque export outside site/ for review")
            export_layer.check_plaque_loss(SITE.read_bytes(), rebuilt, retired=(selection.get("retired") or {}))
            output.write_bytes(rebuilt)
        else:
            with tempfile.TemporaryDirectory() as work:
                path = Path(work) / SITE.name
                path.write_bytes(rebuilt)
                check_site(path.read_bytes(), SITE.read_bytes())
        print(f"Plaque release OK: {len(claims)} selected public descriptions")
        return 0
    except (ValueError, KeyError, TypeError, OSError, sqlite3.Error) as exc:
        print(f"Plaque release: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
