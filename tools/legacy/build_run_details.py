"""Build site/data/run_details.json offline from the route and curated descriptions.

Photo selection and credits are stored with each stop in data/curated/run_supplement.json.
An empty selection is intentional. Never fill it from a nearby building or an article image.
Run python -P tools/legacy/build_run_details.py --dry-run to check for changes.
"""
import argparse
from pathlib import Path
import json
import os
import re
ROOT = Path(__file__).resolve().parents[2]
OK_LICENSE = re.compile(r"^(CC[ -]BY([ -]SA)?([ -]\d(\.\d)?)?|CC0.*|CC[ -]BY-SA.*|Public domain.*|PD.*)$", re.I)
MAX_PHOTOS = 2
# (sight, language) pairs where the search found an article about ANOTHER object (checked by hand on 2026-11-19, names of the articles in tools/fetch_run_wikipedia.py output):
# their text and their lead image are not used
EXCLUDE = {
    (10, "en"): "the article of the Sioni Cathedral, not of the monument to Vakhtang Gorgasali",
    (11, "ru"): "the church of the Forty Martyrs, not St Abo",
    (12, "en"): "the article of the Metekhi church, not of the bridge",
    (17, "en"): "the article of the fortress Narikala, not of the church of St Nicholas",
    (25, "en"): "the Norashen church, not Jvaris Mama",
    (33, "ru"): "the article of Shavteli Street, not of the clock tower",
    (34, "en"): "the article of a hotel, not of the marionette theatre",
    (36, "ru"): "the article of Shavteli Street, not of the city wall",
    (37, "ru"): "the article of Pushkin Street, not of the fragments of the wall",
    (37, "ka"): "the article of Pushkin Street, not of the fragments of the wall",
}


def jload(*p):
    return json.load(open(os.path.join(ROOT, *p), encoding="utf-8"))


# notes shown under a description where the article is about a whole institution and the point of the route is one building of it (found by the owner, 2026-11-19: sight 1 is the
# second building of the Theatre and Film University on Aghmashenebeli Avenue, the lead photo of its article shows the main building on Rustaveli Avenue)
NOTES = {
    1: {"ru": "Точка маршрута отмечает второй корпус университета на проспекте Давида Агмашенебели, 40. Паспорт датирует это здание концом XIX века.",
        "en": "The route marker is at the university’s second building at 40 David Agmashenebeli Avenue. The heritage register dates this building to the late 19th century.",
        "ka": "მარშრუტის წერტილი უნივერსიტეტის მეორე კორპუსთანაა, დავით აღმაშენებლის გამზირის 40 ნომერში. რეესტრის მიხედვით, შენობა XIX საუკუნის დასასრულით თარიღდება."},
}
NOTES[16] = {"ru": "Остатки церкви: ул. Гришашвили, 18. Датировка в реестре — середина XIX века.",
             "en": "Church remains at 18 Grishashvili Street. The register lists the site as mid-19th century.",
             "ka": "ეკლესიის ნაშთები გრიშაშვილის ქუჩის 18 ნომერში. რეესტრის დათარიღება — XIX საუკუნის შუა ხანები."}
NOTES[15] = {"ru": "Точка отмечает бани на улице Абано (запись реестра № 3669, начало XVIII века). Описание относится ко всему кварталу Абанотубани; отдельные бани квартала (Чрели-абано, Прохладная баня, бани Мейтари, бани царя Ростома) показаны отдельными остановками.",
             "en": "The point marks the baths on Abano Street (register entry no. 3669, early 18th century). The description is of the whole quarter of Abanotubani; separate baths of the quarter (Chreli Abano, the Cool Bath, the Meitar baths, King Rostom's bathhouse) are shown as separate stops.",
             "ka": "წერტილი აბანოს ქუჩის აბანოებს აღნიშნავს (რეესტრის ჩანაწერი № 3669, XVIII საუკუნის დასაწყისი). აღწერა მთელ აბანოთუბანს ეხება; უბნის ცალკეული აბანოები (ჭრელი აბანო, გრილი აბანო, მეითარის აბანოები, როსტომ მეფის აბანო) ცალკე გაჩერებადაა ნაჩვენები."}
OPERA_GARDEN = (41.701247, 44.795765)
OPERA_GARDEN_NOTE = {
    "ru": "Точка маршрута находится в саду у театра оперы и балета имени Захария Палиашвили.",
    "en": "The route marker is in the garden beside the Zakaria Paliashvili Opera and Ballet Theatre.",
    "ka": "მარშრუტის წერტილი ზაქარია ფალიაშვილის სახელობის ოპერისა და ბალეტის თეატრის მიმდებარე ბაღშია.",
}
ROUTE_REGISTER_RECORDS = {
    (41.704795, 44.800668): 2765,
    (41.704507, 44.800997): 17828,
    (41.704517, 44.801069): 26522,
    (41.701499, 44.807072): 2841,
    (41.696858, 44.808217): 3800,
    (41.693593, 44.812058): 3397,
    (41.690391, 44.810558): 6506,
    (41.690418, 44.810222): 24452,
    (41.688756, 44.811420): 3756,
    (41.688436, 44.811053): 3851,
    (41.688011, 44.811988): 24768,
    (41.687849, 44.809075): 7942,
    (41.687393, 44.810788): 3740,
    (41.687796, 44.809592): 3616,
    (41.689177, 44.808883): 3757,
    (41.689973, 44.807265): 3937,
    (41.697334, 44.805839): 3957,
    (41.696126, 44.804345): 3725,
    (41.695402, 44.802556): 16051,
    (41.695384, 44.802086): 4441,
    (41.697836, 44.799452): 4185,
    (41.699694, 44.797642): 3889,
    (41.699365, 44.795221): 4245,
    (41.702286, 44.794495): 4935,
    (41.704088, 44.793499): 25111,
    (41.707750, 44.792678): 4893,
    (41.707948, 44.794357): 3193,
    (41.708619, 44.794199): 5203,
    (41.708363, 44.794982): 2914,
    (41.709630, 44.793890): 3082,
    (41.700478, 44.802572): 4866,
    (41.691687, 44.812678): 3369,
    (41.690142, 44.811248): 3364,
    (41.690322, 44.810701): 25104,
    (41.687217, 44.810161): 3827,
    (41.688113, 44.811033): 3534,
    (41.688945, 44.810340): 18545,
    (41.691055, 44.807881): 3863,
    (41.690650, 44.806456): 3735,
    (41.690978, 44.807087): 3908,
    (41.690972, 44.806529): 3742,
    (41.691260, 44.807118): 3864,
    (41.693691, 44.807195): 3902,
    (41.694650, 44.806495): 3539,
    (41.695313, 44.806388): 3550,
    (41.695503, 44.806620): 3787,
    (41.695770, 44.806646): 3469,
    (41.699428, 44.799114): 4273,
    (41.701582, 44.795162): 4028,
    (41.708838, 44.794554): 3278,
    (41.697967, 44.799304): 4229,
    (41.698301, 44.798764): 4720,
    (41.699087, 44.798273): 4463,
    (41.701416, 44.792765): 4478,
    (41.695738, 44.806529): 16937,
    (41.696706, 44.801684): 4071,
    OPERA_GARDEN: 16984,
}


def register_link(record_id):
    return f"https://memkvidreoba.gov.ge/immovable-monument/{record_id}"


def tidy(t):
    """the API cuts an introduction at an abbreviation ("(ок."): a dangling bracket at the end is cut off"""
    t = (t or "").strip()
    if t.count("(") > t.count(")"):
        t = t[:t.rfind("(")].rstrip(" ,;-—")
        if t and t[-1] not in ".!?":
            t += "."
    return t


def supplement(run, cards):
    extra = jload("data", "curated", "run_supplement.json")
    if set(extra) != set(cards) or len(cards) != len(run["sights"]):
        raise ValueError("Route and supplement have different stops")
    for stop in run["sights"]:
        key = str(stop["n"])
        row, card = extra[key], cards[key]
        if row["point"] != [stop["lat"], stop["lon"]]:
            raise ValueError(f"Check identity of stop {key}")
        if not row["aq"] or not row["source"].startswith("https://") or not all(
            row["texts"].get(lang) for lang in ("ru", "en", "ka")
        ):
            raise ValueError(f"Incomplete evidence for stop {key}")
        if row.get("rid"):
            card["rid"] = row["rid"]
        card["detail"] = row["texts"]
        card["detailSource"] = row["source"]
        if "registryPhoto" in row:
            card["registryPhoto"] = row["registryPhoto"]
        photos = row["photos"]
        if len(photos) > MAX_PHOTOS or len({p["page"] for p in photos}) != len(photos):
            raise ValueError(f"Invalid selection at stop {key}")
        for photo in photos:
            # This existing file is licensed under the Commons Attribution template.
            bridge = (photo["page"] == "https://commons.wikimedia.org/wiki/File:Galaktioni_Bridge.JPG"
                      and photo["license"] == "Attribution")
            if not (bridge or OK_LICENSE.fullmatch(photo["license"])) or not photo["author"]:
                raise ValueError(f"Unverified licence at stop {key}")
        if photos:
            card["photos"] = photos


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    run = jload("site", "data", "run_trc2026.json")
    path = Path(ROOT, "site", "data", "run_details.json")
    out = {"sights": build_base(run)}
    supplement(run, out["sights"])
    out["note"] = "Route cards with sourced details from data/curated/run_supplement.json. See individual sources and image credits."
    encoded = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    changed = not path.exists() or path.read_bytes() != encoded
    print("run_details.json changed:", int(changed))
    if changed and not args.dry_run:
        path.write_bytes(encoded)


def build_base(run):
    desc = {d["n"]: d for d in jload("data", "run_descriptions.json")}
    for (n, lg), why in EXCLUDE.items():
        d = desc.get(n)
        if d:
            for k in ("desc", "wp", "src_by_lang"):
                d.get(k, {}).pop(lg, None)
            d["photos"] = [ph for ph in d.get("photos", []) if ("the %s article" % lg) not in ph.get("why", "")]
            d["sources"] = [u for u in d.get("sources", []) if not u.startswith("https://%s.wikipedia.org/" % lg)]
    mon = jload("site", "data", "monuments.json")["features"]
    by = {(round(f["geometry"]["coordinates"][0], 6), round(f["geometry"]["coordinates"][1], 6)): f["properties"] for f in mon}
    for d in desc.values():                                                # clean the texts and add the translations (data/run_translations.json) where an article has no text in a language
        d["desc"] = {lg: tidy(tx) for lg, tx in d.get("desc", {}).items()}
    tr = jload("data", "run_translations.json")["translations"]
    for n, langs in tr.items():
        d = desc.get(int(n))
        if d is None:
            continue
        for lg, e in langs.items():
            if lg not in d["desc"]:
                d["desc"][lg] = e["text"]
                d.setdefault("tr", {})[lg] = e["from"]
    man = jload("data", "run_manual_descriptions.json")["descriptions"]          # sights with no usable article: short texts from the register and other data of the site
    for n, e in man.items():
        d = desc.get(int(n))
        if d is not None and (not d.get("desc") or e["kind"] == "sourced"):
            d["desc"] = dict(e["desc"])
            d["kind"] = e["kind"]
            d["sources"] = list(e.get("sources", []))
            d["src_by_lang"] = dict(e.get("src_by_lang", {}))
            if e["kind"] == "sourced":
                d.pop("tr", None)
            if "wp" in e:
                d["wp"] = dict(e["wp"])
            if e.get("tr"):
                d["tr"] = dict(e["tr"])
            if e["kind"] == "adapted":
                d["tr"] = {lg: e["from"] for lg in e["desc"]}
    res = {}
    for s in run["sights"]:
        n = s["n"]
        d = desc.get(n, {})
        p = by.get((s["lon"], s["lat"])) or {}
        facts = d.get("facts") or ({"address": p.get("address")} if p.get("address") and not d.get("desc") else None)       # no article: at least the address of the register
        point = (s["lat"], s["lon"])
        sources = d.get("sources")
        if point in ROUTE_REGISTER_RECORDS:
            official = register_link(ROUTE_REGISTER_RECORDS[point])
            sources = list(dict.fromkeys([official, *(sources or [])]))
        note = OPERA_GARDEN_NOTE if point == OPERA_GARDEN else NOTES.get(n)
        item = {"desc": d.get("desc"), "facts": facts, "wp": d.get("wp"), "sources": sources, "src_by_lang": d.get("src_by_lang"), "tr": d.get("tr"), "kind": d.get("kind"), "notes_public": note}
        res[str(n)] = {k: v for k, v in item.items() if v}
    return res


if __name__ == "__main__":
    main()
