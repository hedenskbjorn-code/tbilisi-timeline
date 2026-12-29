"""Verify that no removed map object silently loses descriptions, photos, sources, or searchability.

Compares current site/data/*.json against HEAD (or --base-dir / --cur-dir).
For every removed record, checks that a surviving target exists (either same ID in another
layer or explicitly mapped in data/curated/removal_allowlist.json) and preserves:
  1. Target record exists in site/data/<target_layer>;
  2. Searchability in search_index.json (direct ID or unified catalog cat:* entry);
  3. Descriptions (d / a / note / note_ru / dw) if the removed record had any;
  4. Photos (ph) unless on target, linked register monument, photo_guard blocklist, or waived;
  5. External web sources (src / s.u / f[*].s[*].u) unless on target or waived.

Usage:
    python -P tools/check_removal_parity.py
    python -P tools/check_removal_parity.py --base HEAD
    python -P tools/check_removal_parity.py --base-dir work/research/archive/.../site/data --cur-dir site/data
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ALLOWLIST_PATH = ROOT / "data/curated/removal_allowlist.json"
PHOTO_GUARD_PATH = ROOT / "data/curated/photo_guard.json"

LAYERS = [
    ("places.json", "pl"),
    ("museums.json", "mu"),
    ("science.json", "sc"),
    ("sculptures.json", "mn"),
    ("plaques.json", "pq"),
    ("religious.json", "rl"),
    ("religious_osm.json", "rl"),
    ("lost.json", "ls"),
    ("monuments.json", "o"),
    ("education.json", "ed"),
    ("modernism.json", "md"),
]
PREFIX_BY_LAYER = dict(LAYERS)


def extract_records(data):
    if isinstance(data, list):
        return {str(x["id"]): x for x in data if "id" in x}
    if isinstance(data, dict) and "features" in data:
        out = {}
        for f in data["features"]:
            fid = f.get("id") if f.get("id") is not None else f.get("properties", {}).get("id")
            if fid is not None:
                out[str(fid)] = f.get("properties", {})
        return out
    if isinstance(data, dict) and "items" in data:
        return {str(x["id"]): x for x in data["items"] if "id" in x}
    return {}


def load_git_json(ref, rel_path):
    res = subprocess.run(
        ["git", "show", f"{ref}:{rel_path}"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if res.returncode != 0:
        return None
    return json.loads(res.stdout)


def load_disk_json(path: Path):
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def has_description(rec):
    for key in ("d", "a", "note", "dw"):
        v = rec.get(key)
        if isinstance(v, dict) and any(str(x or "").strip() for x in v.values()):
            return True
        if isinstance(v, str) and v.strip():
            return True
    for key in ("note_ru", "note_en", "note_ka"):
        if str(rec.get(key) or "").strip():
            return True
    return False


def get_photos(rec):
    ph = rec.get("ph") or ""
    if not isinstance(ph, str):
        return []
    return [p.strip() for p in ph.split("|") if p.strip()]


def get_sources(rec):
    urls = []
    if isinstance(rec.get("src"), list):
        urls.extend(u for u in rec["src"] if isinstance(u, str) and u.startswith("http"))
    s = rec.get("s")
    if isinstance(s, dict):
        if isinstance(s.get("u"), str) and s["u"].startswith("http"):
            urls.append(s["u"])
    for f in rec.get("f") or []:
        if isinstance(f, dict):
            for qs in f.get("s") or []:
                if isinstance(qs, dict) and isinstance(qs.get("u"), str) and qs["u"].startswith("http"):
                    urls.append(qs["u"])
    if isinstance(rec.get("wp"), str) and rec["wp"].startswith("http"):
        urls.append(rec["wp"])
    # Ignore raw OSM node/way/relation links & bare register passport URLs (checked via rid/monuments)
    filtered = []
    for u in dict.fromkeys(urls):
        if "openstreetmap.org/" in u or "memkvidreoba.gov.ge/" in u:
            continue
        filtered.append(u)
    return filtered


def get_name_present(rec):
    for k in ("n", "name"):
        v = rec.get(k)
        if isinstance(v, dict) and any(str(x or "").strip() for x in v.values()):
            return True
    for k in ("name_ru", "name_en", "name_ka", "ru", "en", "ka"):
        if str(rec.get(k) or "").strip():
            return True
    return False


def payload_summary(rec):
    parts = []
    if has_description(rec):
        parts.append("desc")
    if get_photos(rec):
        parts.append(f"photos={len(get_photos(rec))}")
    if get_sources(rec):
        parts.append(f"sources={len(get_sources(rec))}")
    if isinstance(rec.get("s"), dict) and (rec["s"].get("b") or rec["s"].get("aq")):
        parts.append("book/quote")
    if rec.get("e"):
        parts.append("etymology")
    if rec.get("f"):
        parts.append("folk")
    return ", ".join(parts) or "metadata-only"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="HEAD", help="Git ref to compare against (default: HEAD)")
    ap.add_argument("--base-dir", type=Path, default=None, help="Directory with baseline site/data/*.json")
    ap.add_argument("--cur-dir", type=Path, default=ROOT / "site/data", help="Directory with current site/data/*.json")
    args = ap.parse_args()

    allowlist = {}
    if ALLOWLIST_PATH.exists():
        allowlist = json.loads(ALLOWLIST_PATH.read_text(encoding="utf-8")).get("removals", {})

    blocked_photos = set()
    if PHOTO_GUARD_PATH.exists():
        pg = json.loads(PHOTO_GUARD_PATH.read_text(encoding="utf-8"))
        for entry in pg.get("blocklist", []):
            if isinstance(entry, dict) and entry.get("file"):
                blocked_photos.add(entry["file"])

    # Load current layers, catalog, and search_index
    cur_layers = {}
    base_layers = {}
    for layer, _ in LAYERS:
        cur_raw = load_disk_json(args.cur_dir / layer)
        cur_layers[layer] = extract_records(cur_raw) if cur_raw is not None else {}
        if args.base_dir is not None:
            base_raw = load_disk_json(args.base_dir / layer)
        else:
            base_raw = load_git_json(args.base, f"site/data/{layer}")
        base_layers[layer] = extract_records(base_raw) if base_raw is not None else {}

    cur_si_raw = load_disk_json(args.cur_dir / "search_index.json") or []
    cur_si_ids = {d["id"] for d in cur_si_raw if isinstance(d, dict) and "id" in d}

    cur_cat_raw = load_disk_json(args.cur_dir / "catalog.json") or {}
    cat_by_ref = cur_cat_raw.get("by_ref", {})

    def is_searchable(layer, oid):
        ref = f"{PREFIX_BY_LAYER[layer]}:{oid}"
        if ref in cur_si_ids:
            return True
        cid = cat_by_ref.get(ref)
        return bool(cid and cid in cur_si_ids)

    errors = []
    verified = 0

    for layer, _ in LAYERS:
        old_map = base_layers[layer]
        cur_map = cur_layers[layer]
        removed_ids = sorted(set(old_map) - set(cur_map))
        for oid in removed_ids:
            rec = old_map[oid]
            key = f"{layer}:{oid}"
            meta = allowlist.get(key)

            # Resolve target
            target_layer, target_id = None, None
            if meta and meta.get("target"):
                target_layer, target_id = meta["target"].split(":", 1)
            else:
                # Automatic same-ID match across other layers (e.g., science -> museums)
                for other_layer, _ in LAYERS:
                    if other_layer != layer and oid in cur_layers[other_layer]:
                        target_layer, target_id = other_layer, oid
                        break

            if not target_layer:
                errors.append(
                    f"UNMAPPED REMOVAL {key} ({payload_summary(rec)}): no surviving target in other layers or removal_allowlist.json"
                )
                continue

            target_rec = cur_layers.get(target_layer, {}).get(target_id)
            if target_rec is None:
                errors.append(f"BROKEN TARGET {key} -> {target_layer}:{target_id} does not exist")
                continue

            # 1. Searchability check
            if get_name_present(rec) and not (meta and meta.get("search_waived")):
                if not is_searchable(target_layer, target_id):
                    errors.append(
                        f"LOST SEARCH {key} -> {target_layer}:{target_id} is NOT indexed in search_index.json"
                    )

            # 2. Description parity
            if has_description(rec) and not (meta and meta.get("desc_waived")):
                if not has_description(target_rec):
                    errors.append(
                        f"LOST DESCRIPTION {key} -> {target_layer}:{target_id} has no description"
                    )

            # 3. Photo parity
            waived_ph = set((meta or {}).get("waived_photos") or [])
            target_phs = set(get_photos(target_rec))
            # Also accept photos kept on linked register monument
            rid = target_rec.get("rid") or rec.get("rid")
            if rid is not None and str(rid) in cur_layers.get("monuments.json", {}):
                target_phs.update(get_photos(cur_layers["monuments.json"][str(rid)]))
            for ph in get_photos(rec):
                if ph not in target_phs and ph not in blocked_photos and ph not in waived_ph:
                    errors.append(
                        f"LOST PHOTO {key} -> {target_layer}:{target_id} missing photo {ph!r}"
                    )

            # 4. External source URL parity
            waived_src = set((meta or {}).get("waived_sources") or [])
            target_srcs = set(get_sources(target_rec))
            for u in get_sources(rec):
                if u not in target_srcs and u not in waived_src:
                    errors.append(
                        f"LOST SOURCE {key} -> {target_layer}:{target_id} missing source {u}"
                    )

            verified += 1

    if errors:
        print(f"check_removal_parity: FAIL ({len(errors)} issue(s), {verified} verified):", file=sys.stderr)
        for e in errors:
            print("  -", e, file=sys.stderr)
        return 1

    print(f"check_removal_parity: OK ({verified} removal(s) verified across {len(LAYERS)} layers, 0 data losses)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
