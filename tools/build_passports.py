"""Build 16 lazy-loaded shard files of full register passports (ka + ru/en translations).

Usage:
    python -P tools/build_passports.py
"""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
GEO = os.path.join(ROOT, "data", "tbilisi_monuments.geojson")
RAW_DIR = Path(ROOT) / "data" / "raw"
def _reg_date_key(p: Path):
    m = re.search(r"_(\d{2})\.(\d{2})\.(\d{4})\.geojson$", p.name)
    return (int(m.group(3)), int(m.group(2)), int(m.group(1))) if m else (0, 0, 0)
RAW_REGS = sorted(RAW_DIR.glob("PS.ImmovableMonumentObjectP_*.geojson"), key=_reg_date_key)
RAW_REG = str(RAW_REGS[-1]) if RAW_REGS else os.path.join(ROOT, "data", "raw", "PS.ImmovableMonumentObjectP_23.11.2026.geojson")
TR_JSONL = os.path.join(ROOT, "work", "research", "results", "passports_full_tr.jsonl")
OUT_DIR = os.path.join(ROOT, "site", "data", "passports")
REVIEWED = Path(ROOT) / "data" / "curated" / "register_passport_translations.json"
REWRITTEN = Path(ROOT) / "data" / "curated" / "passports_rewritten.json"
SHARDS = 16


def load_raw_descriptions():
    raw = {}
    if not os.path.exists(RAW_REG):
        return raw
    for f in json.load(open(RAW_REG, encoding="utf-8"))["features"]:
        p = f["properties"]
        mid = p.get("ID")
        desc = (p.get("Description") or "").strip()
        if mid is not None and desc:
            raw[str(mid)] = desc
    return raw


def load_translations():
    tr = {}
    if not os.path.exists(TR_JSONL):
        return tr
    with open(TR_JSONL, encoding="utf-8") as fh:
        for lineno, line in enumerate(fh, 1):
            if not line.strip():
                continue
            try:
                d = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f"Invalid JSON in {TR_JSONL}:{lineno}: {exc}") from exc
            if d.get("ok") and d.get("ru") and d.get("en"):
                tr[str(d["id"])] = (d["ru"].strip(), d["en"].strip(), d.get("src_len"))
    return tr


def load_curated():
    if not REVIEWED.is_file():
        return {}, set()
    data = json.loads(REVIEWED.read_text(encoding="utf-8"))
    items = data["items"]
    indexed = {item["id"]: item for item in items}
    if len(indexed) != len(items):
        raise ValueError("duplicate reviewed passport ID")
    withheld_items = data.get("withheld", [])
    withheld = {item["id"] for item in withheld_items}
    if len(withheld) != len(withheld_items) or withheld.intersection(indexed):
        raise ValueError("withheld passport IDs must be distinct and absent from reviewed items")
    return indexed, withheld


def reviewed_translation(item, description):
    digest = hashlib.sha256(description.encode("utf-8")).hexdigest()
    source_excerpt = item.get("source_excerpt")
    if source_excerpt is not None and any(character.isalnum() for character in description):
        raise ValueError(f"{item['id']}: the register now contains a description; recheck the source note")
    evidence = description if source_excerpt is None else source_excerpt
    if digest != item["source_sha256"] or not item["aq"].strip() or item["aq"] not in evidence:
        raise ValueError(f"{item['id']}: Georgian source changed since review")
    return item["ru"], item["en"]


def apply_reviewed(ids, reviewed, check):
    buckets = {}
    changed = 0
    for sid in dict.fromkeys(ids):
        if sid not in reviewed:
            raise ValueError(f"{sid}: no reviewed translation")
        path = Path(OUT_DIR) / f"{int(sid) % SHARDS}.json"
        if path not in buckets:
            existing = json.loads(path.read_text(encoding="utf-8"))
            buckets[path] = (existing, False)
        records, dirty = buckets[path]
        record = records[sid]
        ru, en = reviewed_translation(reviewed[sid], record.get("td") or record.get("d", ""))
        rk, ek = ("tr", "te") if "td" in record else ("r", "e")
        if (record.get(rk), record.get(ek)) != (ru, en):
            record[rk], record[ek] = ru, en
            changed += 1
            buckets[path] = (records, True)
    if not check:
        for path, (records, dirty) in buckets.items():
            if dirty:
                temporary = path.with_suffix(".tmp")
                temporary.write_text(json.dumps(records, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
                temporary.replace(path)
    print(f"reviewed passports {'preview' if check else 'updated'}: {changed} changed, {len(set(ids)) - changed} current")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reviewed", nargs="+", metavar="ID")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    reviewed, withheld = load_curated()
    if args.reviewed:
        apply_reviewed(args.reviewed, reviewed, args.dry_run)
        return
    if args.dry_run:
        parser.error("--dry-run requires --reviewed ID ...")
    feats = json.load(open(GEO, encoding="utf-8"))["features"]
    raw_desc = load_raw_descriptions()
    tr = load_translations()
    rewritten = json.loads(REWRITTEN.read_text(encoding="utf-8")) if REWRITTEN.is_file() else {}
    buckets = [{} for _ in range(SHARDS)]
    count = tr_count = 0
    for f in feats:
        p = f["properties"]
        mid = p.get("id")
        if mid is None:
            continue
        sid = str(mid)
        rec = {}
        short_desc = (p.get("description") or "").strip()
        desc = raw_desc.get(sid) or short_desc
        if len(short_desc) > len(desc):
            desc = short_desc
        fn = (p.get("initial_function") or "").strip()
        cls = (p.get("classification") or "").strip()
        per = (p.get("raw_period") or "").strip()
        if desc:
            rec["d"] = desc
        if sid in reviewed:
            rec["r"], rec["e"] = reviewed_translation(reviewed[sid], desc)
            tr_count += 1
        elif sid not in withheld and sid in tr:
            ru, en, src_len = tr[sid]
            if (src_len is not None and src_len >= len(desc)) or (src_len is None and len(desc) == len(short_desc)):
                rec["r"], rec["e"] = ru, en
                tr_count += 1
        if sid in rewritten:
            rw = rewritten[sid]
            if rec.get("d"):
                rec["td"] = rec["d"]
            if rec.get("r"):
                rec["tr"] = rec["r"]
            if rec.get("e"):
                rec["te"] = rec["e"]
            if rw.get("d"):
                rec["d"] = rw["d"]
            if rw.get("r"):
                rec["r"] = rw["r"]
            if rw.get("e"):
                rec["e"] = rw["e"]
        if fn:
            rec["f"] = fn
        if cls:
            rec["c"] = cls
        if per:
            rec["p"] = per
        if not rec:
            continue
        buckets[int(mid) % SHARDS][sid] = rec
        count += 1

    os.makedirs(OUT_DIR, exist_ok=True)
    total_bytes = 0
    for i, b in enumerate(buckets):
        path = os.path.join(OUT_DIR, f"{i}.json")
        with open(path, "w", encoding="utf-8", newline="\n") as out:
            json.dump(b, out, ensure_ascii=False, separators=(",", ":"))
        total_bytes += os.path.getsize(path)
    print(f"build_passports: {count} objects ({tr_count} with ru/en) in {SHARDS} shards ({total_bytes / 1024:.0f} KB raw)")


if __name__ == "__main__":
    main()
