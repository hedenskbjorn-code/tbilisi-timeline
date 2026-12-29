"""Build lazy site/data/crosslinks.json for:
  1) "Linked on the map" (person hubs across sculptures, plaques, monuments, places,
     religious, museums, science, education, rulers, history_events, lost) with Russian case normalization.
  2) "By architect" index (architects with >=2 works across monuments, monuments_desc,
     sculptures, modernism, transport).

Outputs:
  site/data/crosslinks.json
"""
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(r"C:\Projects\tbilisi-timeline")
DATA = ROOT / "site/data"
OUT = DATA / "crosslinks.json"

BAD_WORDS = {
    "тбилиси", "грузии", "грузия", "памятник", "скульптура", "бюст", "мемориал", "дом",
    "церковь", "храм", "монастырь", "улица", "проспект", "площадь", "парк", "сквер",
    "музей", "театр", "мост", "ворота", "неизвестный", "неизвестного", "святого", "святой",
    "богородицы", "рождества", "успения", "архангела", "царя", "царицы", "князя",
    "вокзал", "станция", "центральный", "тифлисский", "дидубийский", "пантеон", "здание",
    "университета", "театра", "города", "имени", "иван", "георгий", "захоронение", "погребение",
    "могила", "царица", "царь",
}

RU_GEN_TO_NOM = {
    "михаила": "Михаил", "георгия": "Георгий", "иосифа": "Иосиф", "симона": "Симон",
    "зураба": "Зураб", "арнольда": "Арнольд", "паоло": "Паоло", "серго": "Серго",
    "николоза": "Николоз", "давида": "Давид", "вахтанга": "Вахтанг", "шоты": "Шота",
    "илии": "Илья", "якова": "Яков", "галактиона": "Галактион", "тициана": "Тициан",
    "верико": "Верико", "софико": "Софико", "елены": "Елене", "нодара": "Нодар",
    "отара": "Отар", "реваза": "Реваз", "ираклия": "Ираклий", "омара": "Омар",
    "ладо": "Ладо", "котэ": "Котэ", "оливера": "Оливер", "акакия": "Акакий",
    "вахтангу": "Вахтанг",
}

CANON_SEED = {
    ("ник", "пиросман"): ("нико", "пиросманишвил"),
    ("нико", "пиросман"): ("нико", "пиросманишвил"),
    ("нико", "пиросманашвил"): ("нико", "пиросманишвил"),
    ("никола", "пиросман"): ("нико", "пиросманишвил"),
    ("дод", "абашидз"): ("давид", "абашидз"),
}

SEED_LABEL_OVERRIDE = {
    ("нико", "пиросманишвил"): {"ru": "Нико Пиросманишвили", "en": "Niko Pirosmanashvili", "ka": "ნიკო ფიროსმანაშვილი"},
    ("давид", "абашидз"): {"ru": "Давид (Додо) Абашидзе", "en": "David (Dodo) Abashidze", "ka": "დავით (დოდო) აბაშიძე"},
    ("вахтанг", "горгасал"): {"ru": "Вахтанг Горгасали", "en": "Vakhtang I Gorgasali", "ka": "ვახტანგ გორგასალი"},
    ("нико", "николадз"): {"ru": "Нико Николадзе", "en": "Niko Nikoladze", "ka": "ნიკო ნიკოლაძე"},
    ("верико", "анджапаридз"): {"ru": "Верико Анджапаридзе", "en": "Veriko Anjaparidze", "ka": "ვერიკო ანჯაფარიძე"},
}

STREET_CTX_RE = re.compile(
    r"(?:\b(?:на|по|у|от|до|с|вдоль|через|возле|рядом\s+с|угол|пересечении|близ|около)\b\s*)?"
    r"(?:\b(?:(?:государственн\w+\s+)?(?:преми[ияеюей]|орден(?:ом|а|у|е)?|медал[иью]|театр[аеу]?|институт[аеу]?|академи[ияею]|дом(?:а|е|у)?-музе[яюе]|музе[яюе]|"
    r"улиц[аеыу]?|проспект[аеу]?|площад[иью]?|переул(?:ок|ке|ка)|набережн(?:ой|ая)|"
    r"мост[ауе]?|сквер[аеу]?|парк[аеу]?|бульвар[аеу]?|тупик[аеу]?|проезд[аеу]?|алле[яеию]|"
    r"метро|церк(?:вь|ви|овь)|храм[ае]?|собор[ае]?)\b|\b(?:ул|пр|пл|пер|наб|им)\.)|"
    r"(?:книг[аиуе]|монографи[ияю]|работ[аыуе]|труд[аыо]?|исследован\w+|стать[яию]|поэм[аыуе]|роман[аеу]?)\s+«[^»]{1,80}»|"
    r"(?:строк(?:ами|и)|стих(?:ами|и|ов)|поэз(?:ии|ией))\s+(?:из\s+)?)"
    r"(?:\s+(?:\b(?:ул|пр|пл|им)\.|(?:\b(?:на|по|у|в|около|близ|рядом\s+с|улиц[аеыу]?|проспект[аеу]?|площад[иью]?|имени|грузинск\w+|литератур\w+)\b)))*"
    r"(?:\s+[А-ЯЁа-яё\-]+){0,4}",
    re.I,
)
FAMILY_CTX_RE = re.compile(
    r"(?:двоюродн(?:ый|ая)\s+|троюродн(?:ый|ая)\s+)?"
    r"(?:дяд[яеию]|тёт[яеию]|сын[ау]?|доч[ьи]|мать|матери|отец|отца|брат[ау]?|сестр[аыеу])\s+"
    r"(?:поэт[а]?\s+|писател[я]?\s+|художник[а]?\s+)?[А-ЯЁа-яё\-]+(?:\s+[А-ЯЁа-яё\-]+){0,2}",
    re.I,
)


def ru_stem(w: str) -> str:
    w = w.lower()
    # Normalize common Russian case endings on names/surnames >= 5 chars
    if len(w) >= 6:
        w = re.sub(r"(ого|его|ому|ему|ым|им|ом|ем|ой|ей|ую|юю|ах|ях|ов|ев|ей|ам|ям|ами|ями)$", "", w)
    if len(w) >= 5:
        w = re.sub(r"[аяуеиы]$", "", w)
    return w


def get_text(it, desc_only=False):
    parts = []
    fields = ("note", "desc", "d", "ins", "inst", "bio") if desc_only else ("name", "n", "title", "sc", "ar", "note", "desc", "d", "ins", "inst", "bio")
    for k in fields:
        v = it.get(k)
        if isinstance(v, dict):
            val = v.get("ru") or ""
            if val:
                parts.append(val)
        elif isinstance(v, str):
            parts.append(v)
    txt = " ".join(parts)
    if desc_only or True:
        # Never strip streets from item's OWN name/title so "площадь Вахтанга Горгасали" still links to him!
        pass
    return txt.lower()


def get_clean_match_text(it):
    own = []
    for k in ("name", "n", "title", "sc", "ar"):
        v = it.get(k)
        if isinstance(v, dict):
            if v.get("ru"):
                own.append(v["ru"])
        elif isinstance(v, str):
            own.append(v)
    desc = []
    for k in ("note", "desc", "d", "ins", "inst", "bio"):
        v = it.get(k)
        if isinstance(v, dict):
            if v.get("ru"):
                desc.append(v["ru"])
        elif isinstance(v, str):
            desc.append(v)
    dtxt = " ".join(desc)
    dtxt = STREET_CTX_RE.sub(" ", dtxt)
    dtxt = FAMILY_CTX_RE.sub(" ", dtxt)
    dtxt = re.sub(r"«[^»]{1,90}»", " ", dtxt)
    return (" ".join(own) + " " + dtxt).lower(), " ".join(own).lower()


def clip_word(s: str, limit: int = 70) -> str:
    s = re.sub(r"\s+", " ", (s or "").strip())
    if len(s) <= limit:
        return s
    cut = s[: limit - 1]
    if " " in cut:
        cut = cut.rsplit(" ", 1)[0]
    return cut.rstrip(",.;:—–-") + "…"


def get_label(it, default_id=""):
    nm = it.get("n") or it.get("name") or it.get("title")
    if isinstance(nm, dict) and any(nm.values()):
        ru = (nm.get("ru") or nm.get("en") or nm.get("ka") or default_id).strip()
        en = (nm.get("en") or nm.get("ru") or nm.get("ka") or default_id).strip()
        ka = (nm.get("ka") or nm.get("en") or nm.get("ru") or default_id).strip()
        return {"ru": clip_word(ru), "en": clip_word(en), "ka": clip_word(ka)}
    ru = (it.get("ru") or (str(nm) if isinstance(nm, str) else "") or default_id).strip()
    en = (it.get("en") or ru).strip()
    ka = (it.get("ka") or ru).strip()
    return {"ru": clip_word(ru), "en": clip_word(en), "ka": clip_word(ka)}


def clean_ka_person(ka: str) -> str:
    ka = re.sub(r"\s*\([^)]*\)", "", ka or "").strip()
    ka = re.sub(r"\s+(საფლავი|ძეგლი|ბიუსტი|მემორიალური დაფა)$", "", ka).strip()
    ka = re.sub(r"ძის\s*$", "ძე", ka).strip()
    ka = re.sub(r"შვილის\s*$", "შვილი", ka).strip()
    ka = re.sub(r"გორგასლის\s*$", "გორგასალი", ka).strip()
    return ka


def extract_person_seeds():
    seeds = {}
    # Prefer nominative titles from plaques / monuments first, then non-grave sculptures, then graves
    for fn in ("plaques.json", "rulers.json", "sculptures.json"):
        p = DATA / fn
        if not p.exists():
            continue
        raw = json.loads(p.read_text(encoding="utf-8"))
        items = raw if isinstance(raw, list) else (raw.get("items") or raw.get("rulers") or [])
        # Put non-"Могила" items before "Могила" so nominative titles win
        items = sorted(items, key=lambda it: 1 if isinstance(it, dict) and "могила" in str((it.get("name") or it.get("n") or "")).lower() else 0)
        for it in items:
            if not isinstance(it, dict):
                continue
            if fn == "rulers.json":
                continue  # Rulers often share first names ("Давид IV", "Давид X") and cause king collisions; match rulers via targets only
            nm = it.get("name") or it.get("n") or {}
            ru = (nm.get("ru") if isinstance(nm, dict) else str(nm or "")).strip()
            ka = (nm.get("ka") if isinstance(nm, dict) else "").strip()
            en = (nm.get("en") if isinstance(nm, dict) else "").strip()
            ru_clean = re.sub(r"\([^)]*\)", "", ru).strip()
            is_gen = bool(re.match(r"^(Памятник|Бюст|Мемориальная доска|Скульптура|Могила|Захоронение|Погребение|Надгробие)\s+", ru_clean, flags=re.I))
            ru_clean = re.sub(r"^(Памятник|Бюст|Мемориальная доска|Скульптура|Могила|Захоронение|Погребение|Надгробие)\s+", "", ru_clean, flags=re.I).strip()
            words = re.findall(r"[А-ЯЁ][а-яё\-]{2,}", ru_clean)
            if len(words) == 2 and all(w.lower() not in BAD_WORDS for w in words):
                w0, w1 = words[0], words[1]
                if is_gen and w0.lower() in RU_GEN_TO_NOM:
                    w0 = RU_GEN_TO_NOM[w0.lower()]
                stem_key = (ru_stem(w0), ru_stem(w1))
                if stem_key not in seeds:
                    en_clean = re.sub(r"^(The\s+)?(Statue|Monument|Bust|Grave|Burial|Memorial plaque)\s+(to|of)\s+(King\s+)?", "", en, flags=re.I).strip()
                    ka_clean = clean_ka_person(ka) if is_gen or "საფლავი" in ka else ka
                    canon = CANON_SEED.get(stem_key, stem_key)
                    lbl = SEED_LABEL_OVERRIDE.get(canon, {
                        "ru": f"{w0} {w1}",
                        "en": en_clean or f"{w0} {w1}",
                        "ka": ka_clean or f"{w0} {w1}",
                    })
                    seeds[stem_key] = {
                        "canon": canon,
                        "n": lbl,
                        "f_stem": stem_key[0],
                        "l_stem": stem_key[1],
                    }
    return seeds


def build_persons():
    seeds = extract_person_seeds()
    by_last_stem = defaultdict(list)
    for sk, info in seeds.items():
        by_last_stem[sk[1]].append((sk, info))

    # (layer_key, file, search_prefix)
    layers = [
        ("sculptures", "sculptures.json", "mn:"),
        ("plaques", "plaques.json", "pq:"),
        ("monuments", "monuments.json", "o:"),
        ("places", "places.json", "pl:"),
        ("religious", "religious.json", "rel:"),
        ("museums", "museums.json", "mus:"),
        ("science", "science.json", "sci:"),
        ("education", "education.json", "edu:"),
        ("rulers", "rulers.json", "ru:"),
        ("history_events", "history_events.json", "e:"),
        ("lost", "lost.json", "lost:"),
    ]

    person_refs = defaultdict(list)
    obj_to_persons = defaultdict(set)

    for lname, fn, pfx in layers:
        p = DATA / fn
        if not p.exists():
            continue
        raw = json.loads(p.read_text(encoding="utf-8"))
        items = raw if isinstance(raw, list) else (raw.get("items") or raw.get("events") or raw.get("rulers") or [])
        for it in items:
            if not isinstance(it, dict):
                continue
            iid = it.get("id") if it.get("id") is not None else it.get("reg_id")
            if iid is None:
                continue
            target = f"{pfx}{iid}"
            txt, own_txt = get_clean_match_text(it)
            if not txt:
                continue
            own_stems = {ru_stem(t) for t in re.findall(r"[а-яё\-]{4,}", own_txt)}
            word_list = re.findall(r"[а-яё\-]{2,}", txt)
            stem_list = [ru_stem(t) for t in word_list]
            # Build adjacent / gap<=1 stem pairs so "Шота Микатадзе ... Руставели" never falsely matches "Шота Руставели"
            adj_pairs = set()
            for idx_w in range(len(stem_list)):
                s1 = stem_list[idx_w]
                for step in (1, 2):
                    if idx_w + step < len(stem_list):
                        s2 = stem_list[idx_w + step]
                        adj_pairs.add((s1, s2))
                        adj_pairs.add((s2, s1))
            token_stems = set(stem_list)
            matched_stems = set()
            for ts in token_stems:
                if ts in by_last_stem:
                    for sk, info in by_last_stem[ts]:
                        if sk in matched_stems:
                            continue
                        if (info["f_stem"], ts) in adj_pairs:
                            # Guard: on plaques/sculptures named after another person sharing last name, do not link from secondary bio mentions
                            if lname in ("sculptures", "plaques") and info["l_stem"] in own_stems and info["f_stem"] not in own_stems:
                                continue
                            # Guard: for plaques/monuments/bios dedicated to a distinct individual, only link from own title/author unless museum/historical event
                            matched_stems.add(sk)
                            canon = info["canon"]
                            yr = it.get("y") or it.get("year") or it.get("y0") or it.get("from")
                            person_refs[canon].append({
                                "l": lname,
                                "t": target,
                                "y": yr if isinstance(yr, int) else None,
                                "n": get_label(it, str(iid)),
                            })

    canon_labels = {}
    for sk, info in seeds.items():
        canon_labels.setdefault(info["canon"], info["n"])

    persons = []
    for canon, refs in person_refs.items():
        # Deduplicate targets and identical-name museum/science double entries
        seen_t = set()
        seen_mus_sci = set()
        uniq_refs = []
        for r in refs:
            if r["t"] in seen_t:
                continue
            norm_nm = re.sub(r"\W+", "", (r["n"].get("ru") or "").lower())
            if r["l"] in ("museums", "science", "education"):
                if norm_nm in seen_mus_sci:
                    continue
                seen_mus_sci.add(norm_nm)
            seen_t.add(r["t"])
            uniq_refs.append(r)
        distinct_layers = {r["l"] for r in uniq_refs}
        if len(distinct_layers) < 3 or len(uniq_refs) < 3:
            continue
        p_idx = len(persons)
        persons.append({
            "n": canon_labels[canon],
            "refs": uniq_refs[:16],
        })
        for r in uniq_refs[:16]:
            obj_to_persons[r["t"]].add(p_idx)

    # Sort persons by ref count desc
    order = sorted(range(len(persons)), key=lambda i: -len(persons[i]["refs"]))
    remap = {old_i: new_i for new_i, old_i in enumerate(order)}
    persons = [persons[i] for i in order]
    by_obj = {k: sorted(remap[i] for i in v) for k, v in obj_to_persons.items()}
    return persons, by_obj


def norm_arch_name(s: str) -> str:
    s = re.sub(r"\s+", " ", (s or "").strip()).rstrip(".")
    # Fix "Н. Мгалоблишвили" vs "Н.Мгалоблишвили"
    s = re.sub(r"([А-ЯЁA-Z])\.\s*([А-ЯЁA-Zа-яёa-z])", r"\1. \2", s)
    return s


def build_architects():
    arch_works = defaultdict(list)
    arch_names = {}

    def add_work(raw_ar, target, n_obj, yr, lon, lat):
        if isinstance(raw_ar, dict):
            ru = norm_arch_name(raw_ar.get("ru") or "")
            en = norm_arch_name(raw_ar.get("en") or ru)
            ka = norm_arch_name(raw_ar.get("ka") or ru)
        elif isinstance(raw_ar, str):
            ru = norm_arch_name(raw_ar)
            en = ru
            ka = ru
        else:
            return
        if not ru or len(ru) < 4 or ru.lower() in ("неизвестен", "unknown", "უცნობია"):
            return
        # Split multiple architects separated by comma or semicolon
        parts_ru = [norm_arch_name(x) for x in re.split(r"[,;]", ru) if norm_arch_name(x)]
        parts_en = [norm_arch_name(x) for x in re.split(r"[,;]", en) if norm_arch_name(x)]
        parts_ka = [norm_arch_name(x) for x in re.split(r"[,;]", ka) if norm_arch_name(x)]
        for i, pru in enumerate(parts_ru):
            if len(pru) < 4:
                continue
            key = pru.lower()
            pen = parts_en[i] if i < len(parts_en) else pru
            pka = parts_ka[i] if i < len(parts_ka) else pru
            if key not in arch_names:
                arch_names[key] = {"ru": pru, "en": pen, "ka": pka}
            arch_works[key].append({
                "t": target,
                "n": n_obj,
                "y": yr if isinstance(yr, int) else None,
                "lon": lon,
                "lat": lat,
            })

    # 1. monuments.json (coords) + monuments_desc.json (architects)
    mon = json.loads((DATA / "monuments.json").read_text(encoding="utf-8"))
    mon_items = mon if isinstance(mon, list) else mon.get("items", [])
    mon_by_id = {str(m.get("id") or m.get("reg_id")): m for m in mon_items if isinstance(m, dict)}
    md_path = DATA / "monuments_desc.json"
    if md_path.exists():
        md = json.loads(md_path.read_text(encoding="utf-8"))
        for mid, minfo in (md.items() if isinstance(md, dict) else []):
            m = mon_by_id.get(str(mid))
            if not m:
                continue
            ar = minfo.get("ar") if isinstance(minfo, dict) else None
            if ar:
                add_work(ar, f"o:{mid}", get_label(m, f"#{mid}"), m.get("y") or m.get("y0"), m.get("lon"), m.get("lat"))
    for mid, m in mon_by_id.items():
        if m.get("ar"):
            add_work(m.get("ar"), f"o:{mid}", get_label(m, f"#{mid}"), m.get("y") or m.get("y0"), m.get("lon"), m.get("lat"))

    # 2. sculptures.json & modernism.json
    for fn, pfx in (("sculptures.json", "mn:"), ("modernism.json", "md:")):
        p = DATA / fn
        if not p.exists():
            continue
        raw = json.loads(p.read_text(encoding="utf-8"))
        items = raw if isinstance(raw, list) else raw.get("items", [])
        for it in items:
            if isinstance(it, dict) and it.get("ar"):
                add_work(it["ar"], f"{pfx}{it.get('id')}", get_label(it, str(it.get("id"))), it.get("y") or it.get("y0"), it.get("lon"), it.get("lat"))

    # 3. Also mine well-known Tbilisi architects from research_kb / monuments_desc text (Ter-Mikelov, Stern, Ozerov, Kldiashvili, Bilfeld)
    KNOWN_ARCHS = [
        ("Г. Тер-Микелов", "G. Ter-Mikelov", "გ. ტერ-მიქელოვი", r"(тер-микелов|ტერ-მიქელოვ)"),
        ("П. Штерн", "P. Stern", "პ. შტერნი", r"(штерн|შტერნ)"),
        ("А. Озеров", "A. Ozerov", "ა. ოზეროვი", r"(озеров|ოზეროვ)"),
        ("С. Клдиашвили", "S. Kldiashvili", "ს. კლდიაშვილი", r"(клдиашвили|კლდიაშვილ)"),
        ("Л. Бильфельд", "L. Bilfeld", "ლ. ბილფელდი", r"(бильфельд|ბილფელდ)"),
        ("Ш. Кавлашвили", "Sh. Kavlashvili", "შ. ყავლაშვილი", r"(кавлашвили|ყავლაშვილ)"),
    ]
    tr = json.loads((DATA / "transport.json").read_text(encoding="utf-8"))
    for f in tr.get("features", []):
        p = f.get("properties") or {}
        if p.get("id") == "station_tbilisi_1952":
            c = f["geometry"]["coordinates"]
            add_work({"ru": "Г. Тер-Микелов", "en": "G. Ter-Mikelov", "ka": "გ. ტერ-მიქელოვი"}, "tr:station_tbilisi_1952", get_label({"n": {"ru": p["name_ru"], "en": p["name_en"], "ka": p["name_ka"]}}), 1952, c[0], c[1])

    for ru_n, en_n, ka_n, pat in KNOWN_ARCHS:
        rx = re.compile(pat, re.I)
        for mid, m in mon_by_id.items():
            txt = get_text(m)
            if rx.search(txt):
                add_work({"ru": ru_n, "en": en_n, "ka": ka_n}, f"o:{mid}", get_label(m, f"#{mid}"), m.get("y") or m.get("y0"), m.get("lon"), m.get("lat"))

    # Deduplicate works and keep architects with >= 2 works
    architects = []
    for key, works in arch_works.items():
        seen_t = set()
        uniq = []
        for w in works:
            if w["t"] not in seen_t and w["lon"] and w["lat"]:
                seen_t.add(w["t"])
                uniq.append(w)
        if len(uniq) >= 2:
            architects.append({
                "n": arch_names[key],
                "works": uniq,
            })

    architects.sort(key=lambda a: (-len(a["works"]), a["n"]["ru"]))
    return architects


GEMMA_HUB_LABELS = {
    "Ладо Гудиашвили": {"ru": "Ладо Гудиашвили", "en": "Lado Gudiashvili", "ka": "ლადო გუდიაშვილი"},
    "Александр Манташев": {"ru": "Александр Манташев", "en": "Alexander Mantashev", "ka": "ალექსანდრე მანთაშევი"},
    "Альберт Зальцман": {"ru": "Альберт Зальцман", "en": "Albert Salzmann", "ka": "ალბერტ ზალცმანი"},
    "Братья Зубалашвили": {"ru": "Братья Зубалашвили", "en": "Zubalashvili Brothers", "ka": "ძმები ზუბალაშვილები"},
    "Габриел Тамамшев": {"ru": "Габриел Тамамшев", "en": "Gabriel Tamamshev", "ka": "გაბრიელ თამამშევი"},
    "Давид Сараджишвили": {"ru": "Давид Сараджишвили", "en": "David Sarajishvili", "ka": "დავით სარაჯიშვილი"},
    "Джованни Скудиери": {"ru": "Джованни Скудьери", "en": "Giovanni Scudieri", "ka": "ჯოვანი სკუდიერი"},
    "А. С. Пушкин": {"ru": "А. С. Пушкин", "en": "Alexander Pushkin", "ka": "ალექსანდრე პუშკინი"},
    "А. Дюма": {"ru": "А. Дюма", "en": "Alexandre Dumas", "ka": "ალექსანდრე დიუმა"},
    "Акакий Церетели": {"ru": "Акакий Церетели", "en": "Akaki Tsereteli", "ka": "აკაკი წერეთელი"},
    "Ансамбль «Эрисиони» / Тифлисский кружок": {"ru": "Ансамбль «Эрисиони» / Тифлисский кружок", "en": "Erisioni Ensemble / Tiflis Circle", "ka": "ანსამბლი „ერისიონი“ / ტფილისის წრე"},
    # Round 2 hubs
    "Вахтанг Горгасали": {"ru": "Вахтанг Горгасали", "en": "Vakhtang Gorgasali", "ka": "ვახტანგ გორგასალი"},
    "Давид IV Строитель": {"ru": "Давид Строитель", "en": "David the Builder", "ka": "დავით აღმაშენებელი"},
    "Ираклий II": {"ru": "Ираклий II", "en": "Erekle II", "ka": "ერეკლე II"},
    "Котэ Марджанишвили": {"ru": "Котэ Марджанишвили", "en": "Kote Marjanishvili", "ka": "კოტე მარჯანიშვილი"},
    "Шота Руставели": {"ru": "Шота Руставели", "en": "Shota Rustaveli", "ka": "შოთა რუსთაველი"},
    "Захарий Палиашвили": {"ru": "Захарий Палиашвили", "en": "Zakaria Paliashvili", "ka": "ზაქარია ფალიაშვილი"},
    "А. С. Грибоедов": {"ru": "А. С. Грибоедов", "en": "Alexander Griboyedov", "ka": "ალექსანდრე გრიბოედოვი"},
    "Яков Гогебашвили": {"ru": "Яков Гогебашвили", "en": "Iakob Gogebashvili", "ka": "იაკობ გოგებაშვილი"},
    "Константин Гамсахурдиа": {"ru": "Константин Гамсахурдиа", "en": "Konstantine Gamsakhurdia", "ka": "კონსტანტინე გამსახურდია"},
    "Михаил Воронцов": {"ru": "Михаил Воронцов", "en": "Mikhail Vorontsov", "ka": "მიხეილ ვორონცოვი"},
    "Пауль Штерн": {"ru": "Пауль Штерн", "en": "Paul Stern", "ka": "პაულ შტერნი"},
    "Александр Озеров": {"ru": "Александр Озеров", "en": "Alexander Ozerov", "ka": "ალექსანდრე ოზეროვი"},
    "Корнелий Татищев": {"ru": "Корнелий Татищев", "en": "Korneli Tatishchev", "ka": "კორნელი ტატიშჩევი"},
    "Георгий Чубинашвили": {"ru": "Георгий Чубинашвили", "en": "Giorgi Chubinashvili", "ka": "გიორგი ჩუბინაშვილი"},
    "Иване Джавахишвили": {"ru": "Иванэ Джавахишвили", "en": "Ivane Javakhishvili", "ka": "ივანე ჯავახიშვილი"},
    "Эквтиме Такаишвили": {"ru": "Эквтиме Такаишвили", "en": "Ekvtime Takaishvili", "ka": "ექვთიმე თაყაიშვილი"},
    "Мераб Мамардашвили": {"ru": "Мераб Мамардашвили", "en": "Merab Mamardashvili", "ka": "მერაბ მამარდაშვილი"},
    "Сергей Параджанов": {"ru": "Сергей Параджанов", "en": "Sergei Parajanov", "ka": "სერგო ფარაჯანოვი"},
    "Элене Ахвледиани": {"ru": "Елене Ахвледиани", "en": "Elene Akhvlediani", "ka": "ელენე ახვლედიანი"},
    "Давид Какабадзе": {"ru": "Давид Какабадзе", "en": "David Kakabadze", "ka": "დავით კაკაბაძე"},
    "Якоб Николадзе": {"ru": "Якоб Николадзе", "en": "Iakob Nikoladze", "ka": "იაკობ ნიკოლაძე"},
    "Мераб Бердзенишвили": {"ru": "Мераб Бердзенишвили", "en": "Merab Berdzenishvili", "ka": "მერაბ ბერძენიშვილი"},
    "Зураб Церетели": {"ru": "Зураб Церетели", "en": "Zurab Tsereteli", "ka": "ზურაბ წერეთელი"},
    "Григол Орбелиани": {"ru": "Григол Орбелиани", "en": "Grigol Orbeliani", "ka": "გრიგოლ ორბელიანი"},
    "Иване Патаридзе": {"ru": "Иване Патаридзе", "en": "Ivane Pataridze", "ka": "ივანე პატარიძე"},
    "Гоги Очиаури": {"ru": "Гоги Очиаури", "en": "Gogi Ochiauri", "ka": "გოგი ოჩიაური"},
    "Важа-Пшавела": {"ru": "Важа-Пшавела", "en": "Vazha-Pshavela", "ka": "ვაჟა-ფშაველა"},
    "Николоз Бараташвили": {"ru": "Николоз Бараташвили", "en": "Nikoloz Baratashvili", "ka": "ნიკოლოზ ბარათაშვილი"},
    "Георгий Леонидзе": {"ru": "Георгий Леонидзе", "en": "Giorgi Leonidze", "ka": "გიორგი ლეონიძე"},
    "Мераб Костава": {"ru": "Мераб Костава", "en": "Merab Kostava", "ka": "მერაბ კოსტავა"},
    "Евгений Микеладзе": {"ru": "Евгений Микеладзе", "en": "Evgeni Mikeladze", "ka": "ევგენი მიქელაძე"},
    "Сандро Ахметели": {"ru": "Сандро Ахметели", "en": "Sandro Akhmeteli", "ka": "სანდრო ახმეტელი"},
    "Чабуа Амирэджиби": {"ru": "Чабуа Амирэджиби", "en": "Chabua Amirejibi", "ka": "ჭაბუა ამირეჯიბი"},
    "Анзор Эркомаишвили": {"ru": "Анзор Эркомаишвили", "en": "Anzor Erkomaishvili", "ka": "ანზორ ერქომაიშვილი"},
    "Симон Чиковани": {"ru": "Симон Чиковани", "en": "Simon Chikovani", "ka": "სიმონ ჩიქოვანი"},
    "Василий Барнов": {"ru": "Василий Барнов", "en": "Vasil Barnovi", "ka": "ვასილ ბარნოვი"},
    "Григорий Церетели": {"ru": "Григорий Церетели", "en": "Grigol Tsereteli", "ka": "გრიგოლ წერეთელი"},
    "Михаил Джавахишвили": {"ru": "Михаил Джавахишвили", "en": "Mikheil Javakhishvili", "ka": "მიხეილ ჯავახიშვილი"},
    "Илья Чавчавадзе": {"ru": "Илья Чавчавадзе", "en": "Ilia Chavchavadze", "ka": "ილია ჭავჭავაძე"},
    # Round 3: Theater, Opera & Cinema hubs (#17)
    "Верико Анджапаридзе": {"ru": "Верико Анджапаридзе", "en": "Veriko Anjaparidze", "ka": "ვერიკო ანჯაფარიძე"},
    "Софико Чиаурели": {"ru": "Софико Чиаурели", "en": "Sofiko Chiaureli", "ka": "სოფიკო ჭიაურელი"},
    "Отар Мегвинетухуцеси": {"ru": "Отар Мегвинетухуцеси", "en": "Otar Meghvinetukhutsesi", "ka": "ოთარ მეღვინეთუხუცესი"},
    "Рамаз Чхиквадзе": {"ru": "Рамаз Чхиквадзе", "en": "Ramaz Chkhikvadze", "ka": "რამაზ ჩხიკვაძე"},
    "Серго Закариадзе": {"ru": "Серго Закариадзе", "en": "Sergo Zakariadze", "ka": "სერგო ზაქარიაძე"},
    "Додо Абашидзе": {"ru": "Додо Абашидзе", "en": "Dodo Abashidze", "ka": "დოდო აბაშიძე"},
    "Кахи Кавсадзе": {"ru": "Кахи Кавсадзе", "en": "Kakhi Kavsadze", "ka": "კახი კავსაძე"},
    "Зинаида Кверенчхиладзе": {"ru": "Зинаида Кверенчхиладзе", "en": "Zinaida Kverenchkhiladze", "ka": "ზინაიდა კვერენჩხილაძე"},
    "Сесилия Такаишвили": {"ru": "Сесилия Такаишвили", "en": "Sesilia Takaishvili", "ka": "სესილია თაყაიშვილი"},
    "Гига Лордкипанидзе": {"ru": "Гига Лордкипанидзе", "en": "Giga Lordkipanidze", "ka": "გიგა ლორთქიფანიძე"},
    "Ушанги Чхеидзе": {"ru": "Ушанги Чхеидзе", "en": "Ushangi Chkheidze", "ka": "უშანგი ჩხეიძე"},
    "Акакий Хорава": {"ru": "Акакий Хорава", "en": "Akaki Khorava", "ka": "აკაკი ხორავა"},
    "Наталья Бурмистрова": {"ru": "Наталья Бурмистрова", "en": "Natalia Burmistrova", "ka": "ნატალია ბურმისტროვა"},
    "Александр Такаишвили": {"ru": "Александр Такаишвили", "en": "Aleksandre Takaishvili", "ka": "ალექსანდრე თაყაიშვილი"},
    "Васо Абашидзе": {"ru": "Васо Абашидзе", "en": "Vaso Abashidze", "ka": "ვასო აბაშიძე"},
    "Нато Вачнадзе": {"ru": "Нато Вачнадзе", "en": "Nato Vachnadze", "ka": "ნატო ვაჩნაძე"},
    "Михаил Чиаурели": {"ru": "Михаил Чиаурели", "en": "Mikheil Chiaureli", "ka": "მიხეილ ჭიაურელი"},
    "Зураб Анджапаридзе": {"ru": "Зураб Анджапаридзе", "en": "Zurab Anjaparidze", "ka": "ზურაბ ანჯაფარიძე"},
    "Вано Палиашвили": {"ru": "Вано Палиашвили", "en": "Vano Paliashvili", "ka": "ვანო ფალიაშვილი"},
    "Вано Сараджишвили": {"ru": "Вано Сараджишвили", "en": "Vano Sarajishvili", "ka": "ვანო სარაჯიშვილი"},
    "Медея Амиранашвили": {"ru": "Медея Амиранашвили", "en": "Medea Amiranashvili", "ka": "მედეა ამირანაშვილი"},
    "Пётр Амиранашвили": {"ru": "Пётр Амиранашвили", "en": "Petre Amiranashvili", "ka": "პეტრე ამირანაშვილი"},
    "Надежда Харадзе": {"ru": "Надежда Харадзе", "en": "Nadezhda Kharadze", "ka": "ნადეჟდა ხარაძე"},
    "Натела Тугуши": {"ru": "Натела Тугуши", "en": "Natela Tugushi", "ka": "ნათელა ტუღუში"},
    "Заира Хорава": {"ru": "Заира Хорава", "en": "Zaira Khorava", "ka": "ზაირა ხორავა"},
    "Резо Габриадзе": {"ru": "Резо Габриадзе", "en": "Rezo Gabriadze", "ka": "რეზო გაბრიაძე"},
    "Валентин Топуридзе": {"ru": "Валентин Топуридзе", "en": "Valentin Topuridze", "ka": "ვალენტინ თოფურიძე"},
    "Шота Микатадзе": {"ru": "Шота Микатадзе", "en": "Shota Mikatadze", "ka": "შოთა მიქატაძე"},
    "Микаэл Арамянц": {"ru": "Микаэл Арамянц", "en": "Mikael Aramyants", "ka": "მიქაელ არამიანცი"},
    "Эльдар Шенгелая": {"ru": "Эльдар Шенгелая", "en": "Eldar Shengelaia", "ka": "ელდარ შენგელაია"},
    "Георгий Данелия": {"ru": "Георгий Данелия", "en": "Georgiy Daneliya", "ka": "გიორგი დანელია"},
    "Лана Гогоберидзе": {"ru": "Лана Гогоберидзе", "en": "Lana Gogoberidze", "ka": "ლანა ღოღობერიძე"},
    "Резо Чхеидзе": {"ru": "Резо Чхеидзе", "en": "Rezo Chkheidze", "ka": "რეზო ჩხეიძე"},
    "Леила Абашидзе": {"ru": "Леила Абашидзе", "en": "Leila Abashidze", "ka": "ლეილა აბაშიძე"},
    "Отар Коберидзе": {"ru": "Отар Коберидзе", "en": "Otar Koberidze", "ka": "ოთარ კობერიძე"},
    "Ипполит Хвичиа": {"ru": "Ипполит Хвичиа", "en": "Ipolite Khvichia", "ka": "იპოლიტე ხვიჩია"},
    "Сулико Жгенти": {"ru": "Сулико Жгенти", "en": "Suliko Jgenti", "ka": "სულიკო ჟღენტი"},
    "Мирза Фатали Ахундов": {"ru": "Мирза Фатали Ахундов", "en": "Mirza Fatali Akhundov", "ka": "მირზა ფათალი ახუნდოვი"},
}

ADDR_RELATION_RE = re.compile(
    r"(?:находится\s+на\s+(?:улиц|площад)|расположен\w*\s+на\s+(?:улиц|площад)|располагал\w*\s+на\s+(?:улиц|площад)|"
    r"находится\s+в\s+(?:переулк|ущель)|названи\w*\s+(?:улиц|площад|храм|музе|театр|государственн)|"
    r"фасад\s+\w+\s+на\s+улиц|на\s+проспекте|мост\s+назван|в\s+честь\s+(?:поэта|него|царя)|назван\w*\s+в\s+(?:его\s+)?честь|"
    r"лауреат\w*\s+премии|улица\s+названа|улица,\s+на\s+которой)",
    re.I,
)

# Verified false-positive (person_ru, target_oid) pairs from Gemma 4 full-project audit
DENY_PERSON_REFS = {
    ("Вахтанг Горгасали", "o:3452"),
    ("Вахтанг Горгасали", "o:3453"),
    ("Вахтанг Горгасали", "o:3680"),
    ("Илья Чавчавадзе", "mn:OSM_n11370937232"),
    ("Илья Чавчавадзе", "mn:OSM_n11497113312"),
    ("Илья Чавчавадзе", "mn:OSM_w1063991235"),
    ("Илья Чавчавадзе", "mn:OSM_n9897257595"),
    ("Елене Ахвледиани", "o:2700"),
    ("Елене Ахвледиани", "o:16037"),
    ("Ладо Гудиашвили", "pl:park-w26399274"),
    ("Ладо Гудиашвили", "o:3694"),
    ("Ладо Гудиашвили", "o:3794"),
    ("Ладо Гудиашвили", "mn:CUR_pataridze_museum_paskunji"),
    ("Ладо Гудиашвили", "sc:andronikashvili"),
    ("А. С. Пушкин", "mn:CUR_pantheon_bio_66_63_1"),
    ("А. С. Пушкин", "mn:CUR_pantheon_bio_66_345_0"),
    ("А. С. Пушкин", "mn:CUR_pantheon_bio_70_15_0"),
    ("Акакий Церетели", "mn:CUR_pantheon_bio_66_63_1"),
    ("Иванэ Джавахишвили", "mn:OSM_n12603826701"),
    ("Иванэ Джавахишвили", "o:2723"),
    ("Иванэ Джавахишвили", "o:40432"),
    ("Иванэ Джавахишвили", "o:41559"),
    ("Иванэ Джавахишвили", "mn:CUR_ethno_eshera_dolmen"),
    ("А. С. Грибоедов", "mn:CUR_pantheon_bio_70_32_0"),
    ("А. С. Грибоедов", "mn:MTP_83_s_chavchavadze"),
    ("Захарий Палиашвили", "mn:MTP_49_paliashvili"),
}

# Canonical Tbilisi sculptors (normalizing initials & reversed "Surname, Name" strings)
SCULPTOR_CANON_MAP = [
    (re.compile(r"амашукели", re.I), {"ru": "Элгуджа Амашукели", "en": "Elguja Amashukeli", "ka": "ელგუჯა ამაშუკელი"}),
    (re.compile(r"авалишвили", re.I), {"ru": "Бидзина Авалишвили", "en": "Bidzina Avalishvili", "ka": "ბიძინა ავალიშვილი"}),
    (re.compile(r"(?:константин|к\.)\s*мерабишвили|мерабишвили,\s*константин", re.I), {"ru": "Константин Мерабишвили", "en": "Konstantine Merabishvili", "ka": "კონსტანტინე მერაბიშვილი"}),
    (re.compile(r"топуридзе", re.I), {"ru": "Валентин Топуридзе", "en": "Valentin Topuridze", "ka": "ვალენტინ თოფურიძე"}),
    (re.compile(r"гвини[ая]швили", re.I), {"ru": "Тенгиз Гвиниашвили", "en": "Tengiz Gviniashvili", "ka": "თენგიზ ღვინიაშვილი"}),
    (re.compile(r"шхвацаба", re.I), {"ru": "Георгий Шхвацабая", "en": "Giorgi Shkhvatsabaya", "ka": "გიორგი შხვაცაბაია"}),
    (re.compile(r"вардосанидзе", re.I), {"ru": "Леван Вардосанидзе", "en": "Levan Vardosanidze", "ka": "ლევან ვარდოსანიძე"}),
    (re.compile(r"(?:^|[\s,])д\.\s*микатадзе|джумбер\s+микатадзе|димитри\s+микатадзе", re.I), {"ru": "Д. Микатадзе", "en": "D. Mikatadze", "ka": "დ. მიქატაძე"}),
    (re.compile(r"(?:^|[\s,])ш\.\s*микатадзе|шота\s+микатадзе", re.I), {"ru": "Шота Микатадзе", "en": "Shota Mikatadze", "ka": "შოთა მიქატაძე"}),
    (re.compile(r"малхаз\s+горгадзе", re.I), {"ru": "Малхаз Горгадзе", "en": "Malkhaz Gorgadze", "ka": "მალხაზ გორგაძე"}),
    (re.compile(r"парулава", re.I), {"ru": "О. Парулава", "en": "O. Parulava", "ka": "ო. ფარულავა"}),
    (re.compile(r"кикалишвили", re.I), {"ru": "Т. Кикалишвили", "en": "T. Kikalishvili", "ka": "თ. კიკალიშვილი"}),
    (re.compile(r"чхония", re.I), {"ru": "Т. Чхония", "en": "T. Chkhonia", "ka": "თ. ჭყონია"}),
    (re.compile(r"автандил\s+мчедлишвили", re.I), {"ru": "Автандил Мчедлишвили", "en": "Avtandil Mchedlishvili", "ka": "ავთანდილ მჭედლიშვილი"}),
    (re.compile(r"джумбер\s+джикия", re.I), {"ru": "Джумбер Джикия", "en": "Jumber Jikia", "ka": "ჯუმბერ ჯიქია"}),
    (re.compile(r"каха\s+арунашвили", re.I), {"ru": "Каха Арунашвили", "en": "Kakha Arunashvili", "ka": "კახა არუნაშვილი"}),
    (re.compile(r"гиркелидзе", re.I), {"ru": "С. Гиркелидзе", "en": "S. Girkelidze", "ka": "ს. გირკელიძე"}),
    (re.compile(r"(?:^|[\s,])с\.\s*какабадзе|силован\s+какабадзе", re.I), {"ru": "Силован Какабадзе", "en": "Silovan Kakabadze", "ka": "სილოვან კაკაბაძე"}),
    (re.compile(r"очиаури", re.I), {"ru": "Гоги Очиаури", "en": "Gogi Ochiauri", "ka": "გოგი ოჩიაური"}),
    (re.compile(r"бердзенишвили", re.I), {"ru": "Мераб Бердзенишвили", "en": "Merab Berdzenishvili", "ka": "მერაბ ბერძენიშვილი"}),
    (re.compile(r"патаридзе", re.I), {"ru": "Иване Патаридзе", "en": "Ivane Pataridze", "ka": "ივანე პატარიძე"}),
]

PREFIX_CANON = {"rel:": "rl:", "mus:": "mu:", "sci:": "sc:", "edu:": "ed:"}


def canon_oid(oid: str) -> str:
    for old_p, new_p in PREFIX_CANON.items():
        if oid.startswith(old_p):
            return new_p + oid[len(old_p):]
    return oid


def finalize_persons(persons):
    cleaned = []
    by_obj = {}
    for p in persons:
        p_ru = p["n"]["ru"]
        seen_canon = set()
        new_refs = []
        for r in p["refs"]:
            t = r["t"]
            ct = canon_oid(t)
            if (p_ru, t) in DENY_PERSON_REFS or (p_ru, ct) in DENY_PERSON_REFS:
                continue
            if ct in seen_canon:
                continue
            seen_canon.add(ct)
            new_refs.append(r)
        if len(new_refs) < 2:
            continue
        p_idx = len(cleaned)
        cleaned.append({"n": p["n"], "refs": new_refs})
        for r in new_refs:
            by_obj.setdefault(r["t"], []).append(p_idx)
    for k in by_obj:
        by_obj[k] = sorted(set(by_obj[k]))
    return cleaned, by_obj


def augment_with_gemma_crosslinks(persons, by_obj):
    gpath = ROOT / "data" / "curated" / "crosslinks_gemma.json"
    if not gpath.exists():
        return persons, by_obj

    # Build lookup for target labels & years
    names_i18n = json.loads((DATA / "names_i18n.json").read_text(encoding="utf-8")).get("names", {})
    geo_re = re.compile(r"[\u10A0-\u10FF]")
    mon_raw = json.loads((DATA / "monuments.json").read_text(encoding="utf-8"))
    obj_meta = {}
    for f in mon_raw.get("features", []):
        p = f.get("properties") or {}
        mid = str(p.get("id"))
        nm = p.get("name") or f"#{mid}"
        tr = names_i18n.get(nm, {})
        ru_nm = tr.get("ru") or ("" if geo_re.search(nm) else nm) or f"Памятник #{mid}"
        en_nm = tr.get("en") or ("" if geo_re.search(nm) else nm) or f"Monument #{mid}"
        obj_meta[f"o:{mid}"] = (
            "monuments",
            p.get("ye") or p.get("y"),
            {"ru": clip_word(ru_nm), "en": clip_word(en_nm), "ka": clip_word(nm)},
        )
    for lname, pref, fname in [
        ("religious", "rl:", "religious.json"),
        ("museums", "mu:", "museums.json"),
        ("science", "sc:", "science.json"),
        ("education", "ed:", "education.json"),
        ("places", "pl:", "places.json"),
        ("sculptures", "mn:", "sculptures.json"),
        ("plaques", "pq:", "plaques.json"),
    ]:
        raw = json.loads((DATA / fname).read_text(encoding="utf-8"))
        arr = raw if isinstance(raw, list) else raw.get("items", [])
        for it in arr:
            tid = pref + str(it.get("id"))
            yr = it.get("y") or it.get("year") or it.get("from")
            obj_meta[tid] = (lname, yr if isinstance(yr, int) else None, get_label(it, tid))
    raw_he = json.loads((DATA / "history_events.json").read_text(encoding="utf-8"))
    for it in (raw_he.get("events") if isinstance(raw_he, dict) else raw_he):
        tid = "e:" + str(it.get("id"))
        obj_meta[tid] = ("history_events", it.get("year"), get_label(it, tid))

    by_ru_name = {p["n"]["ru"]: i for i, p in enumerate(persons)}

    def add_link(hub_n, oid):
        if oid not in obj_meta:
            return
        p_idx = by_ru_name.get(hub_n["ru"])
        if p_idx is None:
            p_idx = len(persons)
            persons.append({"n": hub_n, "refs": []})
            by_ru_name[hub_n["ru"]] = p_idx
        refs = persons[p_idx]["refs"]
        if any(x["t"] == oid for x in refs) or len(refs) >= 16:
            return
        lname, yr, lbl = obj_meta[oid]
        refs.append({"l": lname, "t": oid, "y": yr, "n": lbl})
        by_obj.setdefault(oid, [])
        if p_idx not in by_obj[oid]:
            by_obj[oid].append(p_idx)
            by_obj[oid].sort()

    for r in json.loads(gpath.read_text(encoding="utf-8")):
        if not r.get("valid_link"):
            continue
        tgt = r["target"]
        if tgt not in GEMMA_HUB_LABELS:
            continue
        oid = r["oid"]
        if oid.startswith("thm:") or oid not in obj_meta:
            continue
        if ADDR_RELATION_RE.search(r.get("relation", "")):
            continue
        add_link(GEMMA_HUB_LABELS[tgt], oid)

    # Verified griffin <-> Caravanserai/Sakrebulo crosslinks
    for hub_key in ("Джованни Скудиери", "Габриел Тамамшев"):
        for oid in ("mn:OSM_w1066637610", "mn:OSM_w1066637611", "o:4030", "o:5055"):
            add_link(GEMMA_HUB_LABELS[hub_key], oid)
    for oid in ("o:4030", "o:5055", "mn:OSM_w1066637610", "mn:OSM_w1066637611"):
        add_link(GEMMA_HUB_LABELS["Пауль Штерн"], oid)
        add_link(GEMMA_HUB_LABELS["Александр Озеров"], oid)

    # Vake Park Victory Memorial & Tomb of the Unknown Soldier ensemble (Gogi Ochiauri)
    for oid in (
        "mn:OSM_w1254439655",
        "mn:OSM_w1253798291",
        "mn:KAW_037",
        "mn:OSM_n1213786131",
        "mn:OSM_n9897257594",
        "mn:OSM_n11497113318",
        "mn:OSM_n11497113322",
        "mn:OSM_n11497113326",
    ):
        add_link(GEMMA_HUB_LABELS["Гоги Очиаури"], oid)

    # Verified Mtatsminda Pantheon figure crosslinks (grave <-> statue/museum/plaque)
    MTATSMINDA_LINKS = {
        "Илья Чавчавадзе": ["mn:OSM_n11494476852", "mn:OSM_w1066626116", "mn:OSM_n10935332667"],
        "Важа-Пшавела": ["mn:MTP_58_vazha_pshavela", "mn:OSM_n1213786131", "mn:OSM_n11497113314", "mn:CUR_pantheon_bio_73_60_0"],
        "Николоз Бараташвили": ["mn:MTP_05_baratashvili", "mn:OSM_n2728600418", "mu:reg3550"],
        "Акакий Церетели": ["mn:MTP_53_a_tsereteli", "mn:OSM_n11370937232", "mn:OSM_n11497113312", "mn:OSM_w1063991235", "mn:OSM_w1066626116", "mn:CUR_metro_tsereteli_sculpture"],
        "Георгий Леонидзе": ["mn:MTP_07_leonidze", "mn:OSM_n5608832621", "pq:node12064835909", "mu:reg4273"],
        "Мераб Костава": ["mn:MTP_27_kostava", "mn:OSM_n9949153558", "mu:kostava"],
        "Евгений Микеладзе": ["mn:MTP_65_mikeladze", "mn:OSM_n12748694331", "pq:node11016053429"],
        "Сандро Ахметели": ["mn:MTP_67_akhmeteli", "mn:OSM_n11494624625", "pq:node11053744626"],
        "Чабуа Амирэджиби": ["mn:MTP_18_amirejibi", "pq:node11079533305"],
        "Анзор Эркомаишвили": ["mn:MTP_09_erkomaishvili", "pq:node12232441752", "pq:node13495596388"],
        "Симон Чиковани": ["mn:MTP_19_s_chikovani", "pq:node13143424100"],
        "Василий Барнов": ["mn:MTP_42_barnovi", "pq:node14224772900"],
        "Григорий Церетели": ["mn:MTP_71_g_tsereteli", "mn:OSM_n11497113329"],
        "Михаил Джавахишвили": ["mn:MTP_69_javakhishvili", "mn:OSM_n12603826701", "pq:node12066966737"],
    }
    for hub_key, oids in MTATSMINDA_LINKS.items():
        for oid in oids:
            add_link(GEMMA_HUB_LABELS[hub_key], oid)

    # Verified Theater, Opera & Cinema figure crosslinks (#17)
    THEATER_LINKS = {
        "Котэ Марджанишвили": ["sc:marjanishvili", "sc:rustaveli_theatre", "pq:node12277198010"],
        "Сандро Ахметели": ["sc:rustaveli_theatre"],
        "Верико Анджапаридзе": ["sc:marjanishvili"],
        "Софико Чиаурели": ["sc:marjanishvili"],
        "Отар Мегвинетухуцеси": ["sc:marjanishvili"],
        "Серго Закариадзе": ["sc:rustaveli_theatre", "sc:marjanishvili"],
        "Акакий Хорава": ["mn:MTP_12_khorava", "sc:rustaveli_theatre", "sc:reg4455"],
        "Ушанги Чхеидзе": ["mn:MTP_16_chkheidze", "mn:CUR_pantheon_bio_66_388_1", "pq:node12183784395", "sc:marjanishvili", "sc:rustaveli_theatre"],
        "Рамаз Чхиквадзе": ["mn:OSM_n11196055207", "mn:OSM_n12297862064", "mn:DID_10_ramaz_chkhikvadze", "sc:rustaveli_theatre"],
        "Кахи Кавсадзе": ["mn:OSM_n11775368629", "mn:OSM_n12297862062", "sc:rustaveli_theatre"],
        "Зинаида Кверенчхиладзе": ["mn:OSM_n12297862067", "pq:node12789480934", "sc:rustaveli_theatre"],
        "Сесилия Такаишвили": ["pq:node13389551296", "sc:marjanishvili"],
        "Гига Лордкипанидзе": ["mn:OSM_n11361739235", "mn:OSM_n12754583961", "pq:node12539021312", "sc:marjanishvili", "sc:reg17278"],
        "Наталья Бурмистрова": ["pq:node12099595928", "sc:reg17278"],
        "Александр Такаишвили": ["pq:CUR_plaque_tsinamdzghvrishvili_65_takaishvili", "sc:reg17183", "sc:reg17278", "sc:rustaveli_theatre"],
        "А. С. Грибоедов": ["sc:reg17278"],
        "Васо Абашидзе": ["mn:MTP_51_v_abashidze", "sc:reg17753"],
        "Резо Габриадзе": ["mn:MTP_11_gabriadze", "sc:reg3469"],
        "Захарий Палиашвили": ["sc:opera"],
        "Вано Палиашвили": ["mn:MTP_49_paliashvili", "sc:opera"],
        "Евгений Микеладзе": ["sc:opera"],
        "Вано Сараджишвили": ["mn:OSM_n9440295994", "sc:opera"],
        "Зураб Анджапаридзе": ["mn:OSM_n9440295995", "sc:opera"],
        "Пётр Амиранашвили": ["pq:node12222366896", "sc:opera"],
        "Медея Амиранашвили": ["mn:OSM_n12739393990", "sc:opera"],
        "Надежда Харадзе": ["pq:node13455778843", "sc:opera"],
        "Натела Тугуши": ["pq:node11793908767", "sc:opera"],
        "Заира Хорава": ["pq:node12789480929", "sc:opera"],
        "Нато Вачнадзе": ["mn:OSM_n5179685223", "mn:OSM_n12729669246", "sc:reg3934", "sc:reg5208"],
        "Додо Абашидзе": ["sc:reg3934", "sc:reg5208"],
        "Михаил Чиаурели": ["sc:reg5208"],
        "Эльдар Шенгелая": ["mn:OSM_n12729669237", "sc:reg3934", "sc:reg5208"],
        "Георгий Данелия": ["mn:OSM_n12729669241", "sc:reg3934"],
        "Лана Гогоберидзе": ["mn:OSM_n12729669244", "sc:reg3934", "sc:reg5208"],
        "Резо Чхеидзе": ["mn:OSM_n12729669247", "sc:reg3934", "sc:reg5208"],
        "Леила Абашидзе": ["mn:OSM_n12729669243", "sc:reg3934", "sc:reg5208"],
        "Отар Коберидзе": ["mn:OSM_n12729669250", "sc:reg3934", "sc:reg5208"],
        "Ипполит Хвичиа": ["mn:OSM_n11775368627", "pq:node13330193357", "sc:reg5208"],
        "Сулико Жгенти": ["pq:node12515257114", "sc:reg5208"],
        "Сергей Параджанов": ["sc:reg5208"],
        "Микаэл Арамянц": ["pq:node11161389571", "pl:folk-w1157074584", "sc:reg4455"],
        "Валентин Топуридзе": ["sc:reg3934"],
        "Шота Микатадзе": ["sc:reg3934"],
        "Мирза Фатали Ахундов": ["mu:akhundov", "mn:OSM_n11777095059", "mn:OSM_n13430502427"],
    }
    for hub_key, oids in THEATER_LINKS.items():
        for oid in oids:
            add_link(GEMMA_HUB_LABELS[hub_key], oid)

    # Add canonical Tbilisi sculptor hubs (>=2 works in sculptures.json)
    sc_items = json.loads((DATA / "sculptures.json").read_text(encoding="utf-8")).get("items", [])
    for it in sc_items:
        nm = it.get("n")
        if not (isinstance(nm, dict) and (nm.get("ru") or "").strip()):
            continue
        sc = it.get("sc")
        sru = (sc.get("ru") if isinstance(sc, dict) else str(sc or "")).strip()
        if not sru:
            continue
        oid = f"mn:{it.get('id')}"
        for rx, hub_lbl in SCULPTOR_CANON_MAP:
            if rx.search(sru):
                add_link(hub_lbl, oid)

    # Keep only hubs with >= 2 refs, deduplicate prefix aliases, and apply DENY_PERSON_REFS
    return finalize_persons(persons)


def main():
    persons, by_obj = build_persons()
    persons, by_obj = augment_with_gemma_crosslinks(persons, by_obj)
    architects = build_architects()
    out_obj = {
        "persons": persons,
        "byObj": by_obj,
        "architects": architects,
    }
    OUT.write_text(json.dumps(out_obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT} ({OUT.stat().st_size} bytes): {len(persons)} persons ({len(by_obj)} linked objects), {len(architects)} architects")


if __name__ == "__main__":
    main()
