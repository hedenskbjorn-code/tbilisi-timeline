"""The place of the cathedral of Svetitskhoveli for the events of site/data/history_events.json that are about the cathedral itself and had no place (the card said "not marked on the map"), 2026-12-01.
The place is the same as the one of the events 337 and 1029: 44.721, 41.8423, zoom 16 (the point of the cathedral in the tour of Mtskheta, site/data/mtskheta_tour.json, stop svet_cathedral).
Not given: 914 (the Sajid emir burns Mtskheta: the place is the town) and 1994 (UNESCO: the cathedral and the monuments of Mtskheta).
Idempotent: a second run changes nothing. Usage: python -P tools/apply_svet_event_places.py [--dry-run]
"""
import json
import sys
from pathlib import Path

P = Path(__file__).resolve().parent.parent / "site" / "data" / "history_events.json"
PLACE = {"lng": 44.721, "lat": 41.8423, "zoom": 16, "ru": "Собор Светицховели", "en": "Svetitskhoveli Cathedral", "ka": "სვეტიცხოველი"}
DATES = {("450-499"), ("1271"), ("1400"), ("1412-1442"), ("1656"), ("1787"), ("1837-1844"), ("1798"), ("1970-1971")}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    lines = P.read_bytes().split(b"\r\n")
    n = 0
    for i, l in enumerate(lines):
        if not l.startswith(b"  {"):
            continue
        tail = b"," if l.rstrip().endswith(b",") else b""
        e = json.loads(l.decode("utf-8").rstrip().rstrip(","))
        if ("Светицховел" in e["ru"] or "Svetitskhoveli" in e["en"]) and e["date"] in DATES and "place" not in e:
            e["place"] = PLACE
            lines[i] = json.dumps(e, ensure_ascii=False).encode("utf-8") + tail
            n += 1
    print("places added: %d | dry-run: %s" % (n, dry))
    if n and not dry:
        P.write_bytes(b"\r\n".join(lines))


if __name__ == "__main__":
    main()
