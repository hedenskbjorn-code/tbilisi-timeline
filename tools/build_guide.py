"""Export Wikipedia-style Encyclopedia / Guide from data/db/knowledge.sqlite (TB/guide:*)
into two-level lazy JSON:
  - site/data/guide_index.json (compact index + backlinks + map_to_guide)
  - site/data/guide/<slug>.json (unlimited-length per-article full body & sourced quotes)

Usage:
  python -P tools/build_guide.py
"""
import json
import re
import sqlite3
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KB_PATH = ROOT / "data/db/knowledge.sqlite"
INDEX_OUT = ROOT / "site/data/guide_index.json"
ARTICLES_DIR = ROOT / "site/data/guide"

VALID_SECTIONS = ("rites", "life", "society", "arch", "epochs", "legends")
RE_WIKILINK = re.compile(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]")

BOOK_TITLES = {
    "bendianishvili1999": "А. Бендианишвили. История Грузии (1999)",
    "beridze_1801_1917_t1_1960": "В. Беридзе. Архитектура Тбилиси 1801–1917, т. 1 (1960)",
    "beridze_1801_1917_t2_1963": "В. Беридзе. Архитектура Тбилиси 1801–1917, т. 2 (1963)",
    "chitaia_tom4_2001": "გიორგი ჩიტაია. შრომები, ტომი IV (2001)",
    "gs_pdf_rachvelishvili_ilia": "Рачвелишвили. Илья Чавчавадзе (биографический очерк)",
    "history_vol1_2006": "История Тбилиси, т. 1 (2006)",
    "kvirkvelia_dzveli_tbilisi_1984": "Т. Квирквелия. Старый Тбилиси (1984)",
    "mindorashvili_2009": "Д. Миндорашвили. Археология Старого Тбилиси (2009)",
    "mravalshriani_tbilisi_2023": "К. Гурчиани. Многослойный Тбилиси (2023)",
    "muskhelishvili2012": "Д. Мусхелишвили. История Грузии (2012)",
    "natsvlishvili_2019": "Н. Нацвлишвили. Католические церкви в Грузии (2019)",
    "streets_enc2008": "Тбилиси: улицы, проспекты, площади (2008)",
    "streets_enc2008_kat": "თბილისი: ქუჩები, გამზირები, მოედნები (2008)",
    "t_beridze_da_aghmotsenda_tbilisi_1977": "Т. Беридзе. И возник Тбилиси (1977)",
    "t_beridze_dzveli_tbilisis_suratebi_1980": "Т. Беридзе. Картины старого Тбилиси (1980)",
    "tbilisi_history_vol1_1990": "История Тбилиси, т. 1 (1990)",
    "tsintsadze_tbilisi_1958": "В. Цинцадзе. Тбилиси: архитектура старого города и жилые дома (1958)",
    "ves_kavkaz_1908.txt": "Весь Кавказ (1908)",
    "wardrop_1888_kingdom_of_georgia.txt": "O. Wardrop. The Kingdom of Georgia (1888)",
}


def format_doc_title(raw: str) -> str:
    if not raw:
        return "source"
    key = raw[4:] if raw.startswith("ocr:") else raw
    return BOOK_TITLES.get(raw) or BOOK_TITLES.get(key) or raw


def extract_links(text: str):
    slugs, map_refs, years, archs = [], [], [], []
    for m in RE_WIKILINK.finditer(text or ""):
        target = m.group(1).strip()
        if target.startswith("map:"):
            map_refs.append(target[4:].strip())
        elif target.startswith("year:"):
            try:
                years.append(int(target[5:].strip()))
            except ValueError:
                pass
        elif target.startswith("arch:"):
            archs.append(target[5:].strip())
        else:
            slugs.append(target)
    return slugs, map_refs, years, archs


def build():
    con = sqlite3.connect(f"file:{KB_PATH}?mode=ro", uri=True)
    entities = con.execute(
        "SELECT id, status FROM entity WHERE id LIKE 'TB/guide:%' AND COALESCE(status, 'active') != 'removed' ORDER BY id"
    ).fetchall()

    articles = {}
    for eid, _status in entities:
        slug = eid.split("TB/guide:", 1)[1]
        rows = con.execute(
            """
            SELECT c.claim_type, c.lang, c.value, c.group_idx, c.source_page, c.quote, c.meta_json,
                   s.key, s.title, s.url
            FROM claim c
            LEFT JOIN source s ON s.id = c.source_id
            WHERE c.entity_id = ? AND COALESCE(c.status, 'verified') != 'rejected'
            ORDER BY c.group_idx, c.id
            """,
            (eid,),
        ).fetchall()
        if not rows:
            continue

        sec = None
        t = {}
        aliases = {"ru": [], "en": [], "ka": []}
        lead = {}
        sec_map = defaultdict(lambda: {"h": {}, "body": {}})
        sources = []
        seen_src = set()
        see_also = []
        explicit_map_refs = []
        explicit_years = []
        photos = []
        badge = None

        for ctype, lang, val, gidx, spage, quote, meta_raw, skey, stitle, surl in rows:
            meta = json.loads(meta_raw) if meta_raw else {}
            if meta.get("sec"):
                sec = meta["sec"]
            if meta.get("badge"):
                badge = meta["badge"]
            if meta.get("see_also"):
                for sa in meta["see_also"]:
                    if sa not in see_also:
                        see_also.append(sa)
            if meta.get("map_refs"):
                for mr in meta["map_refs"]:
                    if mr not in explicit_map_refs:
                        explicit_map_refs.append(mr)
            if meta.get("years"):
                for yr in meta["years"]:
                    if yr not in explicit_years:
                        explicit_years.append(yr)
            if meta.get("photos"):
                for ph in meta["photos"]:
                    if ph not in photos:
                        photos.append(ph)
            if meta.get("t") and isinstance(meta["t"], dict):
                t.update(meta["t"])
            if meta.get("aliases") and isinstance(meta["aliases"], dict):
                for lg in ("ru", "en", "ka"):
                    for al in meta["aliases"].get(lg, []):
                        if al not in aliases[lg]:
                            aliases[lg].append(al)

            if ctype == "guide_lead" and lang in ("ru", "en", "ka"):
                lead[lang] = val
            elif ctype == "guide_section" and lang in ("ru", "en", "ka"):
                sec_idx = int(gidx or 0)
                if meta.get("h") and isinstance(meta["h"], dict):
                    sec_map[sec_idx]["h"].update(meta["h"])
                elif meta.get("h_lang") and isinstance(meta["h_lang"], str):
                    sec_map[sec_idx]["h"][lang] = meta["h_lang"]
                sec_map[sec_idx]["body"][lang] = val

            if quote:
                src_sig = (skey or stitle or "", str(spage or ""), quote.strip()[:60])
                if src_sig not in seen_src:
                    seen_src.add(src_sig)
                    src_obj = {
                        "doc": format_doc_title(stitle or skey or ""),
                        "page": str(spage) if spage is not None else "",
                        "aq": quote.strip(),
                    }
                    if surl:
                        src_obj["url"] = surl
                    sources.append(src_obj)

        if sec not in VALID_SECTIONS:
            raise ValueError(f"{eid}: invalid section {sec!r}")
        if not (t.get("ru") and t.get("en") and t.get("ka")):
            raise ValueError(f"{eid}: missing title ru/en/ka")
        if not (lead.get("ru") and lead.get("en") and lead.get("ka")):
            raise ValueError(f"{eid}: missing lead ru/en/ka")

        sections = [sec_map[k] for k in sorted(sec_map.keys())]
        articles[slug] = {
            "id": slug,
            "sec": sec,
            "t": t,
            "aliases": aliases,
            "lead": lead,
            "sections": sections,
            "see_also": see_also,
            "map_refs": explicit_map_refs,
            "years": explicit_years,
            "photos": photos,
            "sources": sources,
        }
        if badge:
            articles[slug]["badge"] = badge

    # Compute outgoing links, backlinks, and map_to_guide reverse lookup
    backlinks = defaultdict(list)
    map_to_guide = defaultdict(list)

    for slug, art in articles.items():
        linked_slugs = set(art["see_also"])
        linked_maps = set(art["map_refs"])
        linked_years = set(art["years"])

        texts = [art["lead"].get("ru", ""), art["lead"].get("en", ""), art["lead"].get("ka", "")]
        for sec_obj in art["sections"]:
            for lg in ("ru", "en", "ka"):
                texts.append(sec_obj["body"].get(lg, ""))

        for txt in texts:
            sl, mr, yr, _ar = extract_links(txt)
            linked_slugs.update(sl)
            linked_maps.update(mr)
            linked_years.update(yr)

        # Validate internal wiki-links
        for target in sorted(linked_slugs):
            if target == slug:
                continue
            if target not in articles:
                raise ValueError(f"Broken wiki-link in {slug}: [[{target}]] does not exist")
            if slug not in backlinks[target]:
                backlinks[target].append(slug)

        art["map_refs"] = sorted(linked_maps)
        art["years"] = sorted(linked_years)
        for mref in art["map_refs"]:
            if slug not in map_to_guide[mref]:
                map_to_guide[mref].append(slug)

    # Write per-article JSON files
    ARTICLES_DIR.mkdir(parents=True, exist_ok=True)
    # Remove stale article JSONs if any
    for old in ARTICLES_DIR.glob("*.json"):
        if old.stem not in articles:
            old.unlink()

    index_items = []
    for slug in sorted(articles.keys()):
        art = articles[slug]
        art["backlinks"] = sorted(backlinks.get(slug, []))
        (ARTICLES_DIR / f"{slug}.json").write_text(
            json.dumps(art, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        index_items.append({
            "id": slug,
            "sec": art["sec"],
            "t": art["t"],
            "aliases": art["aliases"],
            "lead": art["lead"],
            "map_refs": art["map_refs"],
            "years": art["years"],
            "backlinks": art["backlinks"],
            **({"badge": art["badge"]} if art.get("badge") else {}),
        })

    index_payload = {
        "version": 1,
        "sections": list(VALID_SECTIONS),
        "items": index_items,
        "map_to_guide": dict(sorted(map_to_guide.items())),
    }
    INDEX_OUT.write_text(
        json.dumps(index_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"build_guide: exported {len(index_items)} articles to {INDEX_OUT} + {ARTICLES_DIR} (map_to_guide={len(map_to_guide)})")


if __name__ == "__main__":
    build()
