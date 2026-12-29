"""Build lazy-loaded site/data/themes.json from verified Themes v2 + gt_kircha_1897 records in knowledge.sqlite."""
import json
import math
import os
import re
import sqlite3
import sys
from collections import Counter


def clean_ocr_quote(q: str) -> str:
    if not q:
        return q
    # Known raw OCR glyph glitches from Georgian scans
    q = q.replace("ისნელთა მხარე–\n%ე –- ჭავპავაძეები", "ისნელთა მხარეზე — ჭავჭავაძეები")
    q = q.replace("ისნელთა მხარე– %ე –- ჭავპავაძეები", "ისნელთა მხარეზე — ჭავჭავაძეები")
    q = q.replace("_ = _ |", "…")
    q = q.replace("აააიმა აიიი 7\n__", "…")
    q = q.replace("აააიმა აიიი 7 __", "…")
    # Rejoin line-break hyphenated words (ka/ru/en)
    q = re.sub(r"([\u10A0-\u10FFА-Яа-яЁёA-Za-z])[-–—]\s*\n\s*([\u10A0-\u10FFА-Яа-яЁёA-Za-z])", r"\1\2", q)
    # Rejoin inline OCR hyphenated Georgian words (e.g. "ლუთე- რანული", "სახე- ლი")
    q = re.sub(r"([\u10A0-\u10FF])[-–]\s+([\u10A0-\u10FF])", r"\1\2", q)
    # Collapse remaining newlines and excess whitespace
    q = re.sub(r"\s*\n\s*", " ", q)
    q = re.sub(r"\s{2,}", " ", q).strip()
    return q

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
KB_PATH = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
OUT_PATH = os.path.join(ROOT, "site", "data", "themes.json")

sys.path.insert(0, os.path.join(ROOT, "tools"))
import verify_enrichment as ve  # noqa: E402

KIRCHA_EID = "TB/research:t2_german_tiflis:gt_kircha_1897"
KIRCHA_TITLE = {
    "ru": "Лютеранская кирха в Ной-Тифлисе",
    "en": "Lutheran Church in Neu-Tiflis",
    "ka": "ლუთერანული კირხა ნოი-თბილისში",
}

BOOK_TITLES = {
    "gt:data/raw/books_text/en/wardrop_1888_kingdom_of_georgia.txt": "O. Wardrop. The Kingdom of Georgia (1888)",
    "gt:data/raw/books_text/ka/tabatadze_georgia_against_tamerlane.txt": "К. Табатадзе. Борьба Грузии против Тамерлана",
    "gt:data/raw/books_text/ru/kartlis_tskhovreba_ru.txt": "Картлис Цховреба (История Грузии)",
    "gt:data/raw/books_text/ru/ves_kavkaz_1908.txt": "Весь Кавказ (1908)",
    "ocr:apakidze_cities_1963": "А. Апакидзе. Города древней Грузии (1963)",
    "ocr:bakradze": "Д. Бакрадзе. Тифлис в историческом и этнографическом отношениях",
    "ocr:bendianishvili1999": "А. Бендианишвили. История Грузии (1999)",
    "ocr:beridze_1801_1917_t1_1960": "В. Беридзе. Архитектура Тбилиси 1801–1917, т. 1 (1960)",
    "ocr:beridze_1801_1917_t2_1963": "В. Беридзе. Архитектура Тбилиси 1801–1917, т. 2 (1963)",
    "ocr:beridze_suburbs_1977": "Т. Беридзе. Пригороды старого Тбилиси (1977)",
    "ocr:chichinadze_katolikta_1903": "З. Чичинадзе. История католиков в Грузии (1903)",
    "ocr:chitaia_tom3_2001": "Г. Читая. Труды, т. 3 (2001)",
    "ocr:dumas_1858_kavkaz": "А. Дюма. Кавказ (1859)",
    "ocr:esadze": "С. Эсадзе. Историческая записка об управлении Кавказом",
    "ocr:gs_pdf_literature_history_iv": "История грузинской литературы, т. 4",
    "ocr:history_vol1_2006": "История Тбилиси, т. 1 (2006)",
    "ocr:javakhishvili1948": "И. Джавахишвили. История грузинского народа (1948)",
    "ocr:kvirkvelia_dzveli_tbilisi_1984": "Т. Квирквелия. Старый Тбилиси (1984)",
    "ocr:kvirkvelia_toponyms_1985": "Т. Квирквелия. Старотбилисские названия (1985)",
    "ocr:mindorashvili_2009": "Д. Миндорашвили. Археология Старого Тбилиси (2009)",
    "ocr:mtskheta_vol1_1955": "Мцхета. Итоги археологических исследований, т. 1 (1955)",
    "ocr:muskhelishvili2012": "Д. Мусхелишвили. История Грузии (2012)",
    "ocr:natsvlishvili_2019": "Н. Нацвлишвили. Католические церкви в Грузии (2019)",
    "ocr:pushkin_1829_arzrum": "А. С. Пушкин. Путешествие в Арзрум (1829)",
    "ocr:rumsey_spravochnaia_1887": "Подробная справочная книжка г. Тифлиса (1887)",
    "ocr:streets_enc2008": "Тбилиси: улицы, проспекты, площади (2008)",
    "ocr:streets_enc2008_kat": "Тбилиси: улицы, проспекты, площади (2008)",
    "streets_enc2008_kat": "Тбилиси: улицы, проспекты, площади (2008)",
    "ocr:t_beridze_da_aghmotsenda_tbilisi_1977": "Т. Беридзе. И возник Тбилиси (1977)",
    "ocr:t_beridze_dzveli_tbilisis_suratebi_1980": "Т. Беридзе. Картины старого Тбилиси (1980)",
    "ocr:tbilisi_history_vol1_1990": "История Тбилиси, т. 1 (1990)",
    "web:georgianencyclopedia_delisi": "Энциклопедия «Грузия», ст. «Делиси»",
    "web:1tv_rustaveli_2026": "Первый канал (1tv.ge), 2026",
    "web:publika_tsereteli_2023": "Publika.ge (07.05.2023)",
}


def main():
    kb = sqlite3.connect(f"file:{KB_PATH}?mode=ro", uri=True)
    rows = kb.execute(
        """
        SELECT e.id, e.local_id, e.kind, e.year_from, e.lat, e.lon,
               c.lang, c.value, c.quote, c.source_page, c.meta_json,
               s.key, s.title, s.url
        FROM entity e
        JOIN claim c ON c.entity_id = e.id
        LEFT JOIN source s ON s.id = c.source_id
        WHERE (e.id LIKE 'TB/research:themes_v2:%' OR e.id = ?)
          AND e.status = 'verified' AND c.status = 'verified'
        ORDER BY e.id, c.lang
        """,
        (KIRCHA_EID,),
    ).fetchall()
    kb.close()

    by_eid = {}
    for eid, local_id, kind, yr, elat, elon, lg, val, quote, spage, meta_raw, skey, stitle, surl in rows:
        meta = json.loads(meta_raw) if meta_raw else {}
        if eid == KIRCHA_EID:
            th = "german"
            title = KIRCHA_TITLE
            cid = "gt_kircha_1897"
        else:
            th = meta.get("th") or kind
            title = meta.get("t") or {}
            cid = local_id

        rec = by_eid.setdefault(
            eid,
            {
                "cid": cid,
                "th": th,
                "t": title,
                "y": meta.get("y") if "y" in meta else yr,
                "lat": elat,
                "lon": elon,
                "d": {},
                "q": None,
                "b": None,
                "u": None,
            },
        )
        rec["d"][lg] = val
        if not rec["q"] and quote:
            rec["q"] = clean_ocr_quote(quote)
        if not rec["u"] and surl:
            rec["u"] = surl
        if not rec["b"]:
            raw_doc = meta.get("doc") or stitle or skey
            doc_lbl = BOOK_TITLES.get(raw_doc, raw_doc)
            pg = meta.get("page") or spage
            if doc_lbl and pg:
                rec["b"] = f"{doc_lbl}, с. {pg}"
            elif doc_lbl:
                rec["b"] = str(doc_lbl)

    items = []
    coord_counts = Counter()
    for eid in sorted(by_eid):
        rec = by_eid[eid]
        if set(rec["d"].keys()) != {"ru", "en", "ka"} or set(rec["t"].keys()) != {"ru", "en", "ka"}:
            raise ValueError(f"{eid}: missing ru/en/ka in t or d")
        if not rec["q"]:
            raise ValueError(f"{eid}: missing verbatim quote q")
        lon, lat = rec["lon"], rec["lat"]
        if lon is None or lat is None or not (44.6 <= lon <= 45.1 and 41.6 <= lat <= 41.95):
            raise ValueError(f"{eid}: invalid coordinates ({lon}, {lat})")

        y_val = rec["y"]
        if y_val is not None:
            y_val = int(y_val)
            if y_val < 100:
                raise ValueError(f"{eid}: century number < 100 in y: {y_val}")

        # Verify script purity, glossary, and non-repeating title
        for lg in ("ru", "en", "ka"):
            errs = ve.check_script_purity(lg, rec["t"][lg]) + ve.check_script_purity(lg, rec["d"][lg])
            errs += ve.check_glossary(lg, rec["d"][lg], rec["q"])
            if errs:
                raise ValueError(f"{eid} ({lg}): {errs}")
            d0 = rec["d"][lg].split(".")[0].strip()
            if rec["t"][lg].rstrip(".…") in d0 and len(rec["t"][lg]) > 20:
                raise ValueError(f"{eid} ({lg}): title repeats first sentence of d")

        key = (round(lon, 4), round(lat, 4))
        idx = coord_counts[key]
        coord_counts[key] += 1
        if idx > 0:
            ang = idx * 2.39996
            rad = 0.00018 * math.sqrt(idx)
            lon += rad * math.cos(ang) * 1.3
            lat += rad * math.sin(ang)

        item = {
            "id": rec["cid"],
            "th": rec["th"],
            "t": rec["t"],
            "lon": round(lon, 5),
            "lat": round(lat, 5),
            "d": rec["d"],
            "q": rec["q"],
        }
        if y_val is not None:
            item["y"] = y_val
        if rec["b"]:
            item["b"] = rec["b"]
        if rec["u"]:
            item["u"] = rec["u"]
        items.append(item)

    out = {"items": items}
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    counts = Counter(x["th"] for x in items)
    print(f"wrote {OUT_PATH}: {len(items)} items -> {dict(counts)}")


if __name__ == "__main__":
    main()
