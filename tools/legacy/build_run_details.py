"""Build site/data/run_details.json for the page of the route (site/run/): for every sight of data/run_trc2026.json the description (ru, en, ka), the facts, the Wikipedia titles,
the sources and up to two photos.
Input: data/run_descriptions.json (the descriptions written from the Wikipedia articles by research agents on 2026-11-19, and the Commons files they suggested); the photos that the
register data of the site already holds (site/data/monuments.json -> photos.json, checked by hand earlier) come first, the suggested files are checked against the Commons API
(free licence only: CC BY, CC BY-SA, CC0, public domain) and fill up to two photos per sight.
Contact for Wikimedia only from the environment variable WIKIMEDIA_CONTACT (never stored here).
Usage: python -X utf8 -P tools/legacy/build_run_details.py
"""
import html
import json
import os
import re
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
_contact = os.environ.get("WIKIMEDIA_CONTACT")
UA = "tbilisi-timeline-hobby/0.1 (non-commercial hobby project; Wikimedia Commons API client%s)" % ("; contact: " + _contact if _contact else "")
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
# Use only register-assigned photos where the associated article covers a wider area.
NO_ARTICLE_PHOTOS = {1, 15}
# The verified Commons files for stops whose article or register offers other subjects.
# An empty list leaves the card without a photo pending an identification.
VERIFIED_PHOTOS = {
    6506: ["File:AboChurch.jpg"],
    3851: [],
    3908: ["File:Sioni St., Tbilisi. Theological Academy and Sioni belltower.jpg"],
    4441: ["File:Museum - National.jpg"],
    4185: [],
    4478: ["File:გრიბოედოვის ქუჩა 22.jpg"],
    4893: ["File:Galaktioni Bridge.JPG"],
    5203: ["File:Marjanishvili Str, Tbilisi, Georgia.JPG"],
    2914: ["File:Tbilisi - 2026-10 - p48.jpg"],
}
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


def commons(titles):
    """imageinfo of Commons files: {title: {thumb, page, author, license, license_url, w, h}} for the files with a free licence"""
    out = {}
    for i in range(0, len(titles), 40):
        chunk = titles[i:i + 40]
        url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({
            "action": "query", "format": "json", "titles": "|".join(chunk), "prop": "imageinfo", "iiprop": "url|extmetadata|size|mime", "iiurlwidth": 500})
        d = json.loads(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60).read())
        for pg in d["query"]["pages"].values():
            ii = (pg.get("imageinfo") or [None])[0]
            if not ii or not ii.get("mime", "").startswith("image/"):
                continue
            md = ii.get("extmetadata", {})
            lic = (md.get("LicenseShortName") or {}).get("value", "")
            if not OK_LICENSE.match(lic.strip()):
                print("  not a free licence, skipped:", pg["title"], lic)
                continue
            author = html.unescape(re.sub(r"<[^>]+>", "", (md.get("Artist") or {}).get("value", ""))).strip() or "Wikimedia Commons"
            out[pg["title"]] = {"thumb": ii.get("thumburl") or ii["url"], "page": ii["descriptionurl"], "author": author[:80], "license": lic.strip(),
                                "license_url": (md.get("LicenseUrl") or {}).get("value", ""), "w": ii.get("thumbwidth"), "h": ii.get("thumbheight")}
    return out


def main():
    run = jload("site", "data", "run_trc2026.json")
    desc = {d["n"]: d for d in jload("data", "run_descriptions.json")}
    for (n, lg), why in EXCLUDE.items():
        d = desc.get(n)
        if d:
            for k in ("desc", "wp", "src_by_lang"):
                d.get(k, {}).pop(lg, None)
            d["photos"] = [ph for ph in d.get("photos", []) if ("the %s article" % lg) not in ph.get("why", "")]
            d["sources"] = [u for u in d.get("sources", []) if not u.startswith("https://%s.wikipedia.org/" % lg)]
    mon = jload("site", "data", "monuments.json")["features"]
    photos = jload("site", "data", "photos.json")
    by = {(round(f["geometry"]["coordinates"][0], 6), round(f["geometry"]["coordinates"][1], 6)): f["properties"] for f in mon}
    photo_overrides = {s["n"]: VERIFIED_PHOTOS[record] for s in run["sights"]
                       if (record := ROUTE_REGISTER_RECORDS.get((s["lat"], s["lon"]))) in VERIFIED_PHOTOS}
    wanted = [ph["file"] for n, d in desc.items() if n not in NO_ARTICLE_PHOTOS and n not in photo_overrides
              for ph in d.get("photos", [])]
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
    wanted = [(w if w.startswith("File:") else "File:" + w).replace("_", " ") for w in wanted]
    info = commons(sorted(set(wanted))) if wanted else {}
    res = {}
    for s in run["sights"]:
        n = s["n"]
        d = desc.get(n, {})
        pl = []
        p = by.get((s["lon"], s["lat"])) or {}
        files = photo_overrides.get(n, (p.get("ph") or "").split("|"))
        for key in (x for x in files if x):
            e = photos.get(key) or photos.get("File:" + key)
            if e and len(pl) < MAX_PHOTOS:
                pl.append({k: e.get(k) for k in ("thumb", "page", "author", "license", "license_url", "w", "h")})
        for ph in ([] if n in NO_ARTICLE_PHOTOS or n in photo_overrides else d.get("photos", [])):
            f = (ph["file"] if ph["file"].startswith("File:") else "File:" + ph["file"]).replace("_", " ")          # the API of Commons returns the titles with spaces
            e = info.get(f)
            if e and len(pl) < MAX_PHOTOS and all(x["page"] != e["page"] for x in pl):
                pl.append(e)
        facts = d.get("facts") or ({"address": p.get("address")} if p.get("address") and not d.get("desc") else None)       # no article: at least the address of the register
        point = (s["lat"], s["lon"])
        sources = d.get("sources")
        if point in ROUTE_REGISTER_RECORDS:
            official = register_link(ROUTE_REGISTER_RECORDS[point])
            sources = list(dict.fromkeys([official, *(sources or [])]))
        note = OPERA_GARDEN_NOTE if point == OPERA_GARDEN else NOTES.get(n)
        item = {"desc": d.get("desc"), "facts": facts, "wp": d.get("wp"), "sources": sources, "src_by_lang": d.get("src_by_lang"), "tr": d.get("tr"), "kind": d.get("kind"), "notes_public": note, "photos": pl}
        res[str(n)] = {k: v for k, v in item.items() if v}
    out = {"note": "Built by tools/build_run_details.py on 2026-11-19 from data/run_descriptions.json (descriptions written from Wikipedia articles) and the photos of Wikimedia Commons (free licences).", "sights": res}
    open(os.path.join(ROOT, "site", "data", "run_details.json"), "wb").write(json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    print("sights:", len(res), "| with description:", sum(1 for v in res.values() if v.get("desc")), "| with photos:", sum(1 for v in res.values() if v.get("photos")),
          "| photos:", sum(len(v.get("photos", [])) for v in res.values()))


if __name__ == "__main__":
    main()
