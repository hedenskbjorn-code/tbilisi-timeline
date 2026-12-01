"""Svetitskhoveli interior objects of the Mtskheta tour (site/data/mtskheta_tour.json, part "svetitskhoveli") and their Commons photos (site/data/photos.json).

What it does (2026-12-01):
  * svet_palace: the photo showed the cathedral itself; it is replaced by the photo of the ruins of the palace of Catholicos Melchizedek.
  * svet_pillar: + the grave of Sidonia (sentence) + 3 photos (canopy over Sidonia's grave, the pillar, the 4th-c. baptismal font).
  * svet_tombs: + the 1684 epitaph of Tamar (sentence) + 1 photo.
  * svet_wall: + the photo of the gatehouse with the bulls' heads (the heads are already in the text).
  * two new stops after svet_sepulchre: svet_frescoes (kind "fresco") and svet_throne (kind "throne", the throne of Catholicos Diasamidze).
Sources of the texts: en.wikipedia "Svetitskhoveli Cathedral" (sections Icons and frescoes, Baptismal font, Symbolic copy of the Chapel of Holy Sepulchre, Throne of Catholicos-Patriarch, Burials in the cathedral);
the data of the photos (author, licence, size) come from the pages of the files on Wikimedia Commons. The Georgian texts are put together from the terms the project already uses and need a check by a Georgian speaker.
The coordinates of the two new stops: the frescoes = the coordinates of the Commons photos (Kober); the throne = a point in the southern aisle between the canopy and the Sepulchre chapel (approximate, inside the building).
New kinds "fresco" and "throne" are added to the labels of site/mtskheta/mtskheta.js and to MT_SACRED of site/app.js by hand (not by this script).
Idempotent: a second run changes nothing. Usage: python -P tools/apply_svetitskhoveli_interior.py [--dry-run]
"""
import hashlib
import json
import math
import sys
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOUR = ROOT / "site" / "data" / "mtskheta_tour.json"
PHOTOS = ROOT / "site" / "data" / "photos.json"
CC = {"CC0": "https://creativecommons.org/publicdomain/zero/1.0/", "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0", "CC BY-SA 3.0": "https://creativecommons.org/licenses/by-sa/3.0", "Public domain": None}

# file name on Commons, author, licence, original width, original height ("orig": the original is smaller than 960 px, the original file is used)
RAW = [
    ("Catholicos Melchizedek Palace at Svetitskhoveli Cathedral, Mtskheta, Georgia.jpg", "falco (Pixabay)", "CC0", 5472, 3648, False),
    ("Mtskheta-Svetitskhoveli-Kirche-60-Ciborium ueber Sidonia-Grab-2019-gje.jpg", "Gerd Eichmann", "CC BY-SA 4.0", 3456, 4501, False),
    ("Svetitskhoveli Cathedral Sidonia.jpg", "Etan J. Tal", "CC BY-SA 3.0", 2721, 4081, False),
    ("Svetitskhoveli Cathedral.Baptistery.jpg", "Oleg Moro", "CC BY-SA 4.0", 2454, 1638, False),
    ("Svetitskhoveli, tomb of Tamar Bagration-Davitishvili.jpg", "Wikifex", "CC BY-SA 3.0", 1500, 3000, False),
    ("Fresco featuring the Zodiac in the Cathedral of the Living Pillar in Mtskheta, Georgia.jpg", "Kober", "CC0", 3468, 4624, False),
    ("Fresco depicting Constantine the Great and Helena. Cathedral of the Living Pillar in Mtskheta, Georgia.jpg", "Kober", "CC0", 3468, 4624, False),
    ("Svetitskhoveli Cathedral.Wall.Gate with Bulls' heads.jpg", "Oleg Moro", "CC BY-SA 4.0", 2816, 1875, False),
    ("Telfer. Catholicos throne.JPG", "John Buchan Telfer (1876)", "Public domain", 315, 322, True),
]


def photo_entry(name, author, lic, W, H, orig):
    u = name.replace(" ", "_")
    h = hashlib.md5(u.encode("utf-8")).hexdigest()
    q = urllib.parse.quote(u, safe="")
    if orig:
        thumb, w, hh = f"https://upload.wikimedia.org/wikipedia/commons/{h[0]}/{h[:2]}/{q}", W, H
    else:
        thumb, w, hh = f"https://thumb.wikimedia.org/wikipedia/commons/thumb/{h[0]}/{h[:2]}/{q}/960px-{q}", 640, round(640 * H / W)
    e = {"thumb": thumb, "page": "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(u, safe=",()'!"), "author": author, "license": lic}
    if CC[lic]:
        e["license_url"] = CC[lic]
    e["w"], e["h"] = w, hh
    return "File:" + name, e


NEW_PHOTOS = dict(photo_entry(*r) for r in RAW)
F = lambda n: "File:" + n
PH_PALACE = F("Catholicos Melchizedek Palace at Svetitskhoveli Cathedral, Mtskheta, Georgia.jpg")
OLD_PALACE_PH = "File:Svetitskhoveli (exterior) (2).jpg"
PH_WALL_ADD = [F("Svetitskhoveli Cathedral.Wall.Gate with Bulls' heads.jpg")]
PH_PILLAR = [F("Mtskheta-Svetitskhoveli-Kirche-60-Ciborium ueber Sidonia-Grab-2019-gje.jpg"), F("Svetitskhoveli Cathedral.Baptistery.jpg"), F("Svetitskhoveli Cathedral Sidonia.jpg")]   # the page of the tour shows the first two: the canopy and the font
PH_TOMBS_ADD = [F("Svetitskhoveli, tomb of Tamar Bagration-Davitishvili.jpg")]
PH_FRESCOES = [F("Fresco featuring the Zodiac in the Cathedral of the Living Pillar in Mtskheta, Georgia.jpg"), F("Fresco depicting Constantine the Great and Helena. Cathedral of the Living Pillar in Mtskheta, Georgia.jpg")]
PH_THRONE = [F("Telfer. Catholicos throne.JPG")]

WIKI = "https://en.wikipedia.org/wiki/Svetitskhoveli_Cathedral"
SIDONIA = {"ru": " Здесь же отмечена могила Сидонии.", "en": " Sidonia’s grave is also marked here.", "ka": " აქვე აღნიშნულია სიდონიას საფლავი."}
TAMAR = {"ru": " Рядом с ними — надгробие Тамар, первой жены Георгия XI (1684), с надписью на грузинском и персидском языках.",
         "en": " Nearby is the tombstone of Tamar, the first wife of George XI (1684), with an inscription in Georgian and Persian.",
         "ka": " მათ გვერდით არის გიორგი XI-ის პირველი მეუღლის, თამარის, საფლავის ქვა (1684) ქართული და სპარსული წარწერით."}

FRESCOES = {
    "id": "svet_frescoes", "lat": 41.842298, "lon": 44.721054, "kind": "fresco",
    "name": {"ru": "Фрески Светицховели (внутри собора)", "en": "Frescoes of Svetitskhoveli (inside)", "ka": "სვეტიცხოვლის ფრესკები (ტაძარში)"},
    "address": {"ru": "Внутри собора Светицховели", "en": "Inside Svetitskhoveli Cathedral", "ka": "სვეტიცხოვლის ტაძრის შიგნით"},
    "year": {"ru": "XIII–XVII вв.", "en": "13th–17th c.", "ka": "XIII–XVII სს."},
    "desc": {
        "ru": "Стены собора были сплошь покрыты средневековыми фресками; в 1830-х годах перед ожидавшимся визитом Николая I их забелили, а после реставрации уцелела часть росписей, среди них «Зверь Апокалипсиса» (XIII в.) и фигуры Зодиака. Сцены из жизни царя Мириана и царицы Наны и портреты императора Константина I и его матери Елены в XVII в. написал Г. Гулджаварашвили.",
        "en": "The walls of the cathedral were once entirely covered with medieval frescoes; in the 1830s, ahead of an expected visit by Nicholas I, they were whitewashed, and after restoration part of the paintings survive, among them the 13th-century ‘Beast of the Apocalypse’ and the figures of the Zodiac. The scenes from the lives of King Mirian and Queen Nana and the portraits of Emperor Constantine I and his mother Helena were painted in the 17th century by G. Guldzhavarashvili.",
        "ka": "ტაძრის კედლები ოდესღაც მთლიანად შუა საუკუნეების ფრესკებით იყო მოხატული; 1830-იან წლებში, ნიკოლოზ I-ის მოსალოდნელი ვიზიტის წინ, ისინი შეათეთრეს, ხოლო რესტავრაციის შემდეგ მოხატულობის ნაწილი გადარჩა, მათ შორის XIII საუკუნის „აპოკალიფსის მხეცი“ და ზოდიაქოს ფიგურები. მეფე მირიანისა და დედოფალ ნანას ცხოვრების სცენები და იმპერატორ კონსტანტინე I-ისა და მისი დედის, ელენეს, პორტრეტები XVII საუკუნეში გ. გულჯავარაშვილმა დახატა.",
    },
    "src": [WIKI], "ph": "|".join(PH_FRESCOES),
}
THRONE = {
    "id": "svet_throne", "lat": 41.84222, "lon": 44.72098, "kind": "throne",
    "name": {"ru": "Престол католикоса Диасамидзе (внутри собора)", "en": "Throne of Catholicos Diasamidze (inside)", "ka": "კათალიკოს დიასამიძის ტახტი (ტაძარში)"},
    "address": {"ru": "Южный неф Светицховели", "en": "Southern aisle of Svetitskhoveli", "ka": "სვეტიცხოვლის სამხრეთი ნავი"},
    "year": {"ru": "XVII в.", "en": "17th c.", "ka": "XVII ს."},
    "desc": {
        "ru": "Вторая по счёту конструкция вдоль колонн южного нефа, возведённая в XVII веке как престол католикоса Диасамидзе. Сегодня она не служит престолом: по нынешней традиции престол патриарха стоит в центре храма. На иллюстрации — рисунок из книги Дж. Б. Телфера (1876).",
        "en": "The second structure along the columns of the southern aisle, built in the 17th century as the throne of Catholicos Diasamidze. It no longer serves this purpose: by current tradition the Patriarch’s throne stands at the centre of the church. The illustration is a drawing from the book by J. B. Telfer (1876).",
        "ka": "სამხრეთი ნავის სვეტების გასწვრივ მეორე ნაგებობა, XVII საუკუნეში აგებული კათალიკოს დიასამიძის ტახტად. დღეს იგი ამ დანიშნულებით აღარ გამოიყენება: ახლანდელი ტრადიციით პატრიარქის ტახტი ტაძრის ცენტრში დგას. ილუსტრაციაზე ჯ. ბ. ტელფერის წიგნის (1876) ნახატია.",
    },
    "src": [WIKI, "https://commons.wikimedia.org/wiki/File:Telfer._Catholicos_throne.JPG"], "ph": "|".join(PH_THRONE),
}


def hav_m(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    d = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(d))


def join_ph(cur, add):
    parts = [x for x in (cur or "").split("|") if x]
    for a in add:
        if a not in parts:
            parts.append(a)
    return "|".join(parts)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    raw_ph = PHOTOS.read_bytes().decode("utf-8")
    photos = json.loads(raw_ph)
    assert json.dumps(photos, ensure_ascii=False, separators=(",", ":")) == raw_ph, "unexpected layout of photos.json"
    added = 0
    for k, v in NEW_PHOTOS.items():
        if k not in photos:
            photos[k] = v
            added += 1
    raw_t = TOUR.read_bytes().decode("utf-8")
    tour = json.loads(raw_t)
    assert json.dumps(tour, ensure_ascii=False, indent=2) + "\n" == raw_t, "unexpected layout of mtskheta_tour.json"
    part = next(p for p in tour["parts"] if p["id"] == "svetitskhoveli")
    stops = part["stops"]
    by = {s["id"]: s for s in stops}
    changes = 0

    s = by["svet_palace"]
    if s.get("ph") != PH_PALACE:
        s["ph"] = PH_PALACE; changes += 1
    if by["svet_pillar"].get("ph") != "|".join(PH_PILLAR):
        by["svet_pillar"]["ph"] = "|".join(PH_PILLAR); changes += 1
    for sid, add in (("svet_wall", PH_WALL_ADD), ("svet_tombs", PH_TOMBS_ADD)):
        new = join_ph(by[sid].get("ph"), add)
        if by[sid].get("ph") != new:
            by[sid]["ph"] = new; changes += 1
    for sid, key, add in (("svet_pillar", "Sidonia", SIDONIA), ("svet_tombs", "1684", TAMAR)):
        d = by[sid]["desc"]
        if add["en"].strip() not in d["en"]:
            for l in ("ru", "en", "ka"):
                d[l] += add[l]
            changes += 1
    if "svet_pillar" in by and "svet_frescoes" not in by:
        i = next(k for k, x in enumerate(stops) if x["id"] == "svet_sepulchre")
        stops[i + 1:i + 1] = [dict(THRONE), dict(FRESCOES)]
        changes += 2
    # legs: from the previous stop, on foot inside the building (not less than 15 m); the palace leg starts at the frescoes now
    for k, x in enumerate(stops):
        if x["id"] in ("svet_throne", "svet_frescoes", "svet_palace") and k:
            p = stops[k - 1]
            direct = round(hav_m((p["lat"], p["lon"]), (x["lat"], x["lon"])))
            leg = max(15, direct) if x["id"] != "svet_palace" else max(direct, 30)
            if x.get("leg_m") != leg:
                x["leg_m"] = leg; x["leg_min"] = max(1, round(leg / 70)); changes += 1
    ORDER = ["n", "id", "rid", "lat", "lon", "leg_m", "leg_min", "kind", "ph", "name", "address", "year", "desc", "src"]
    for k, x in enumerate(stops):
        x["n"] = k + 1
        if x["id"] in ("svet_throne", "svet_frescoes"):
            stops[k] = {key: x[key] for key in ORDER if key in x}
    new_t = json.dumps(tour, ensure_ascii=False, indent=2) + "\n"
    out_ph = json.dumps(photos, ensure_ascii=False, separators=(",", ":"))
    print(f"photos added: {added} | tour changes: {changes} | stops now: {len(stops)} | dry-run: {dry}")
    if not dry:
        if out_ph != raw_ph:
            PHOTOS.write_bytes(out_ph.encode("utf-8"))
        if new_t != raw_t:
            TOUR.write_bytes(new_t.encode("utf-8"))


if __name__ == "__main__":
    main()
