"""Apply reviewed register identifiers without regenerating descriptions from legacy caches."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    data = ROOT / "site/data"
    path = data / "modernism.json"
    links = json.loads((ROOT / "data/curated/modernism_register.json").read_bytes())
    details = json.loads((ROOT / "data/curated/modernism_details.json").read_bytes())
    buildings = json.loads(path.read_bytes())
    register = json.loads((data / "monuments.json").read_bytes())
    ids = {f["properties"]["id"] for f in register["features"]}
    if not links.keys() <= {c["id"] for c in buildings["items"]} or not set(links.values()) <= ids:
        raise ValueError("Unknown modernism or register identifier")
    if len(set(links.values())) != len(links):
        raise ValueError("Multiple modernism records for a register object")
    if not details.keys() <= {c["id"] for c in buildings["items"]}:
        raise ValueError("Unknown building in modernism details")
    changed = 0
    for card in buildings["items"]:
        rid = links.get(card["id"])
        supplement = details.get(card["id"])
        if supplement:
            if supplement["source"] not in {q["u"] for q in card["s"]} or not supplement["aq"]:
                raise ValueError("Missing modernism source or quotation")
            extra = dict(supplement["texts"], source=supplement["source"])
        else:
            extra = None
        if card.get("rid") != rid or card.get("detail") != extra:
            if extra:
                card["detail"] = extra
            else:
                card.pop("detail", None)
            if rid is None:
                card.pop("rid", None)
            else:
                card["rid"] = rid
            changed += 1
    if changed and not args.dry_run:
        path.write_bytes(json.dumps(buildings, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    print(f"Modernism register links: {len(links)}, changed: {changed}")


if __name__ == "__main__":
    main()
