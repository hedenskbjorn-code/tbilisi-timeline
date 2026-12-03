"""Build the unified Knowledge Base v2: data/db/knowledge.sqlite.

Reads all site/data/*.json layers, data/curated/photo_guard.json, and site/i18n.js
into a normalized SQLite database (schema: tools/kb/schema.sql) without touching
the legacy archive data/db/project.sqlite or any files in site/.

Usage:
    python -P tools/kb/import_all.py
"""
import datetime
import json
import os
import re
import sqlite3
import sys
import subprocess
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -P does not add it
import layerio  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SITE_DATA = os.path.join(ROOT, "site", "data")
SCHEMA_PATH = os.path.join(os.path.dirname(__file__), "schema.sql")
DB_PATH = os.path.join(ROOT, "data", "db", "knowledge.sqlite")
if "--out" in sys.argv:  # build somewhere else (e.g. a scratch file) without touching the live DB
    DB_PATH = os.path.abspath(sys.argv[sys.argv.index("--out") + 1])
LANGS = ("ka", "ru", "en")


def load_json(name):
    path = os.path.join(SITE_DATA, name)
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def git_head():
    try:
        return subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, text=True
        ).strip()
    except Exception:
        return "unknown"


class KBBuilder:
    def __init__(self, con):
        self.c = con
        self.sources = {}
        self.entities = set()
        self.photos = load_json("photos.json") or {}
        self.guard = {}
        gp = os.path.join(ROOT, "data", "curated", "photo_guard.json")
        if os.path.exists(gp):
            with open(gp, encoding="utf-8") as f:
                self.guard = json.load(f)
        self.approved_pairs = {}
        for row in self.guard.get("approved", []):
            key = (str(row.get("id", "")), str(row.get("file", "")))
            self.approved_pairs[key] = row
        self.blocked_pairs = {}
        for row in self.guard.get("blocklist", []):
            key = (str(row.get("id", "")), str(row.get("file", "")))
            self.blocked_pairs[key] = row

    def set_meta(self, key, value):
        self.c.execute(
            "INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)",
            (key, value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)),
        )

    def add_source(self, key, kind="web", title=None, url=None, lang=None, license_str=None):
        if not key:
            return None
        key = str(key).strip()
        if not key:
            return None
        if key in self.sources:
            return self.sources[key]
        if url is None and key.startswith(("http://", "https://")):
            url = key
        host = None
        if url:
            host = (urllib.parse.urlparse(url).hostname or "").replace("www.", "") or None
        cur = self.c.execute(
            "INSERT INTO source(key, kind, title, url, host, lang, license) VALUES (?,?,?,?,?,?,?)",
            (key, kind, title, url, host, lang, license_str),
        )
        self.sources[key] = cur.lastrowid
        return cur.lastrowid

    def add_entity(
        self,
        entity_type,
        source_file,
        local_id,
        *,
        code="TB",
        region_id="GE-TB",
        kind=None,
        lat=None,
        lon=None,
        year_from=None,
        year_to=None,
        year_kind="exact",
        status="published",
        sort_order=0,
        extra=None,
        geom=None,
        node=None,
        path=None,
    ):
        base_id = f"{code}/{entity_type}:{local_id}"
        eid = base_id
        suffix = 2
        while eid in self.entities:
            eid = f"{base_id}#{suffix}"
            suffix += 1
        self.entities.add(eid)
        cur = self.c.execute(
            """INSERT INTO entity(
                id, entity_type, source_file, local_id, region_id, kind,
                lat, lon, year_from, year_to, year_kind, status, sort_order,
                extra_json, geom_json, raw_json, raw_path
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                eid,
                entity_type,
                source_file,
                str(local_id),
                region_id,
                kind,
                lat,
                lon,
                year_from,
                year_to,
                year_kind,
                status,
                sort_order,
                json.dumps(extra, ensure_ascii=False, separators=(",", ":")) if extra is not None else None,
                json.dumps(geom, ensure_ascii=False, separators=(",", ":")) if geom is not None else None,
                json.dumps(node, ensure_ascii=False, separators=(",", ":")) if node is not None else None,
                json.dumps(path, separators=(",", ":")) if path is not None else None,
            ),
        )
        if lon is not None and lat is not None:
            self.c.execute(
                "INSERT INTO entity_geo VALUES (?,?,?,?,?)",
                (cur.lastrowid, float(lon), float(lon), float(lat), float(lat)),
            )
        return eid

    def add_claim(
        self,
        entity_id,
        claim_type,
        value,
        *,
        lang=None,
        year_from=None,
        year_to=None,
        year_kind="exact",
        group_idx=0,
        source_id=None,
        source_page=None,
        quote=None,
        status="published",
        extracted_by="import",
        meta=None,
        index_fts=True,
    ):
        if value is None:
            return
        val_str = str(value)
        if not val_str and claim_type != "name_interval_gap":
            return
        self.c.execute(
            """INSERT INTO claim(
                entity_id, claim_type, lang, value, year_from, year_to, year_kind,
                group_idx, source_id, source_page, quote, status, extracted_by, meta_json
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                entity_id,
                claim_type,
                lang,
                val_str,
                year_from,
                year_to,
                year_kind,
                group_idx,
                source_id,
                str(source_page) if source_page is not None else None,
                quote,
                status,
                extracted_by,
                json.dumps(meta, ensure_ascii=False, separators=(",", ":")) if meta is not None else None,
            ),
        )
        if index_fts and val_str:
            self.c.execute(
                "INSERT INTO claim_fts(value, entity_id, claim_type, lang) VALUES (?,?,?,?)",
                (val_str, entity_id, claim_type, lang or ""),
            )

    def add_lang_claims(self, entity_id, claim_type, d, **kw):
        if not isinstance(d, dict):
            return
        for lg in LANGS:
            val = d.get(lg)
            if isinstance(val, str) and val:
                self.add_claim(entity_id, claim_type, val, lang=lg, **kw)

    def add_relation(self, from_id, to_id, rel_type, sort_order=0, meta=None):
        if from_id not in self.entities or to_id not in self.entities:
            return
        self.c.execute(
            "INSERT INTO relation(from_entity_id, to_entity_id, rel_type, sort_order, meta_json) VALUES (?,?,?,?,?)",
            (
                from_id,
                to_id,
                rel_type,
                sort_order,
                json.dumps(meta, ensure_ascii=False, separators=(",", ":")) if meta is not None else None,
            ),
        )

    def add_media(self, entity_id, file_name, local_id="", near=False, kind="photo"):
        if not file_name:
            return
        p = self.photos.get(file_name) or {}
        g_status, g_by, g_date, g_reason = "normal", None, None, None
        pair = (str(local_id), str(file_name))
        if pair in self.blocked_pairs:
            row = self.blocked_pairs[pair]
            g_status, g_by, g_date, g_reason = "blocklist", row.get("by"), row.get("date"), row.get("reason")
        elif pair in self.approved_pairs:
            row = self.approved_pairs[pair]
            g_status, g_by, g_date, g_reason = "approved", row.get("by"), row.get("date"), row.get("reason")
        self.c.execute(
            """INSERT INTO media(
                entity_id, file, kind, thumb, page_url, author, license,
                near_only, guard_status, guard_by, guard_date, guard_reason
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                entity_id,
                file_name,
                kind,
                p.get("thumb"),
                p.get("page"),
                p.get("author"),
                p.get("license"),
                1 if near else 0,
                g_status,
                g_by,
                g_date,
                g_reason,
            ),
        )


def seed_regions(kb):
    kb.c.execute(
        "INSERT INTO region VALUES ('GE','country',NULL,'საქართველო','Грузия','Georgia')"
    )
    kb.c.execute(
        "INSERT INTO region VALUES ('GE-TB','city','GE','თბილისი','Тбилиси','Tbilisi')"
    )
    d = load_json("districts.json")
    if d:
        seen = set()
        for f in d.get("features", []):
            p = f.get("properties", {})
            en = p.get("name_en")
            if en and en not in seen:
                seen.add(en)
                rid = "GE-TB-" + re.sub(r"[^A-Za-z0-9]+", "_", en).strip("_")
                kb.c.execute(
                    "INSERT OR IGNORE INTO region VALUES (?,?,?,?,?,?)",
                    (rid, "district", "GE-TB", p.get("name_ka"), p.get("name_ru"), en),
                )


def import_streets(kb):
    sn = load_json("street_names.json") or {}
    notes_doc = load_json("street_notes.json") or {}
    geom_doc = load_json("street_geom.json") or {}
    obj_doc = load_json("street_objects.json") or {}
    ns_doc = load_json("namesakes.json") or {}

    # Preserve top-level envelopes for lossless roundtrip
    kb.set_meta("street_names_keys", [k for k in sn.keys() if k != "streets"])
    kb.set_meta("street_names_extra", {k: v for k, v in sn.items() if k != "streets"})
    kb.set_meta("street_notes_extra", {k: v for k, v in notes_doc.items() if k != "notes"})

    notes_map = notes_doc.get("notes", {})
    obj_map = obj_doc.get("objects", {})
    ns_streets = ns_doc.get("streets", {})

    street_key_to_eid = {}
    for idx, st in enumerate(sn.get("streets", [])):
        key = st.get("geom") or st["now"]["en"]
        extra = {}
        for k in ("geom", "src", "book", "nogeom"):
            if k in st:
                extra[k] = st[k]
        # Preserve any unknown extra keys if present
        for k, v in st.items():
            if k not in ("now", "iv", "undated", "geom", "src", "book", "nogeom"):
                extra[k] = v

        geom = geom_doc.get(key)
        lat, lon = None, None
        if isinstance(geom, dict):
            coords = geom.get("coordinates")
            if geom.get("type") == "Point" and isinstance(coords, list) and len(coords) >= 2:
                lon, lat = coords[0], coords[1]
            elif geom.get("type") == "LineString" and coords:
                lon, lat = coords[0][0], coords[0][1]
            elif geom.get("type") == "MultiLineString" and coords and coords[0]:
                lon, lat = coords[0][0][0], coords[0][0][1]

        eid = kb.add_entity(
            "street",
            "street_names.json",
            key,
            kind="street",
            lat=lat,
            lon=lon,
            sort_order=idx,
            extra=extra,
            geom=geom,
        )
        street_key_to_eid[key] = eid

        src_id = None
        if st.get("src"):
            src_id = kb.add_source(st["src"], kind="web")
        elif st.get("book"):
            src_id = kb.add_source(st["book"], kind="book", title=st["book"])

        kb.add_lang_claims(eid, "name_official", st.get("now"), group_idx=0, source_id=src_id)
        for iv_i, iv in enumerate(st.get("iv", [])):
            y0, y1, names = iv[0], iv[1], iv[2]
            if names is None:
                kb.add_claim(
                    eid,
                    "name_interval_gap",
                    "",
                    year_from=y0,
                    year_to=y1,
                    group_idx=iv_i,
                    source_id=src_id,
                    index_fts=False,
                )
            else:
                kb.add_lang_claims(
                    eid,
                    "name_old",
                    names,
                    year_from=y0,
                    year_to=y1,
                    group_idx=iv_i,
                    source_id=src_id,
                )
        for u_i, u in enumerate(st.get("undated", [])):
            kb.add_lang_claims(
                eid,
                "name_undated",
                u,
                year_kind="undated",
                group_idx=u_i,
                source_id=src_id,
            )

        if key in notes_map:
            kb.add_lang_claims(eid, "note", notes_map[key], group_idx=0, source_id=src_id)

        if key in ns_streets:
            ns = ns_streets[key]
            ns_src = kb.add_source(f"encyclopedia_2008:p.{ns.get('p')}", kind="encyclopedia") if ns.get("p") else None
            kb.add_lang_claims(eid, "namesake_name", ns.get("n"), source_id=ns_src, source_page=ns.get("p"))
            kb.add_lang_claims(eid, "namesake_desc", ns.get("d"), source_id=ns_src, source_page=ns.get("p"))

        for o_i, o in enumerate(obj_map.get(key, [])):
            if isinstance(o.get("n"), dict):
                kb.add_lang_claims(eid, "street_object", o["n"], group_idx=o_i, meta={"k": o.get("k"), "a": o.get("a"), "y": o.get("y")})

    # Notes that might exist in street_notes.json without matching street_names key
    orphan_notes = {k: v for k, v in notes_map.items() if k not in street_key_to_eid}
    kb.set_meta("street_notes_order", list(notes_map.keys()))
    if orphan_notes:
        kb.set_meta("street_notes_orphans", orphan_notes)


def import_places(kb):
    d = load_json("places.json") or {}
    for idx, it in enumerate(d.get("items", [])):
        s = it.get("s") or {}
        src_id = kb.add_source(s.get("u"), kind="osm" if s.get("l") == "osm" else "web", lang=s.get("l"))
        eid = kb.add_entity(
            "place",
            "places.json",
            it["id"],
            kind=it.get("k"),
            lat=it.get("lat"),
            lon=it.get("lon"),
            sort_order=idx,
            extra={k: v for k, v in it.items() if k in ("pk", "ne", "ph", "phn")},
            geom=it.get("g"),
            node=it, path=["items", idx],
        )
        kb.add_lang_claims(eid, "name_official", it.get("n"), source_id=src_id)
        if it.get("a"):
            kb.add_lang_claims(eid, "description", it["a"], source_id=src_id, quote=s.get("aq"))
        if it.get("e"):
            eq = s.get("eq") or {}
            eq_src = kb.add_source(eq.get("u") or (f"encyclopedia_2008:p.{eq.get('p')}" if eq.get("p") else None), kind="web" if eq.get("u") else "encyclopedia", lang=eq.get("l"))
            kb.add_lang_claims(eid, "etymology", it["e"], source_id=eq_src or src_id, source_page=eq.get("p"), quote=eq.get("q"))
        for f_i, f in enumerate(it.get("f", [])):
            fs = (f.get("s") or [{}])[0]
            f_src = kb.add_source(fs.get("u"), kind="web", lang=fs.get("l"))
            kb.add_lang_claims(eid, "name_folk", f.get("n"), group_idx=f_i, source_id=f_src, quote=fs.get("q"))
            if f.get("m"):
                kb.add_lang_claims(eid, "folk_meaning", f["m"], group_idx=f_i, source_id=f_src, quote=fs.get("q"))
        if it.get("ph"):
            kb.add_media(eid, it["ph"], local_id=it["id"], near=bool(it.get("phn")))


def import_monuments(kb):
    d = load_json("monuments.json") or {}
    reg_src = kb.add_source("register:cultural_heritage_ge", kind="register", title="Register of Immovable Cultural Heritage of Georgia")
    for idx, feat in enumerate(d.get("features", [])):
        p = feat.get("properties", {})
        coords = (feat.get("geometry") or {}).get("coordinates") or [None, None]
        lid = p.get("id", idx)
        eid = kb.add_entity(
            "monument",
            "monuments.json",
            lid,
            kind=p.get("cls") or p.get("t"),
            lat=coords[1],
            lon=coords[0],
            year_from=p.get("y0"),
            year_to=p.get("y1"),
            year_kind=p.get("prec") or "exact",
            sort_order=idx,
            extra={k: p.get(k) for k in ("reg", "nat", "ruin", "src", "ym", "ye") if k in p},
            node=feat, path=["features", idx],
        )
        if p.get("name"):
            kb.add_claim(eid, "name_official", p["name"], lang="ka", source_id=reg_src)
        if p.get("addr"):
            kb.add_claim(eid, "address", p["addr"], lang="ka", source_id=reg_src)
        if p.get("ph"):
            kb.add_media(eid, p["ph"], local_id=lid, near=bool(p.get("phn")))


def import_curated_list(kb, filename, entity_type, items_key="items"):
    d = load_json(filename)
    if not d:
        return
    seq = d if isinstance(d, list) else d.get(items_key, d.get("features", []))
    seq_path = [] if isinstance(d, list) else [items_key if items_key in d else "features"]
    for idx, it in enumerate(seq):
        is_feat = isinstance(it, dict) and it.get("type") == "Feature"
        p = it.get("properties", {}) if is_feat else it
        geom = it.get("geometry") if is_feat else None
        lon, lat = p.get("lon"), p.get("lat")
        if is_feat and geom and geom.get("type") == "Point":
            lon, lat = geom["coordinates"][0], geom["coordinates"][1]
        lid = p.get("id") or idx
        eid = kb.add_entity(
            entity_type,
            filename,
            lid,
            kind=p.get("k") or p.get("kind") or p.get("rel"),
            lat=lat,
            lon=lon,
            year_from=p.get("y") or p.get("y0") or p.get("from") or p.get("built"),
            year_to=p.get("y1") or p.get("lost") or p.get("gone"),
            sort_order=idx,
            geom=geom if is_feat and geom and geom.get("type") != "Point" else None,
            node=it, path=seq_path + [idx],
        )
        # Names
        if isinstance(p.get("n"), dict):
            kb.add_lang_claims(eid, "name_official", p["n"])
        elif isinstance(p.get("name"), dict):
            kb.add_lang_claims(eid, "name_official", p["name"])
        elif p.get("name_ka") or p.get("name_ru") or p.get("name_en"):
            kb.add_lang_claims(eid, "name_official", {"ka": p.get("name_ka"), "ru": p.get("name_ru"), "en": p.get("name_en")})
        elif isinstance(p.get("name"), str):
            kb.add_claim(eid, "name_official", p["name"], lang="ka")
        # Descriptions / notes / inscriptions
        for fld, ctype in (("d", "description"), ("note", "note"), ("status", "status_text"), ("what", "description"), ("pos", "address")):
            val = p.get(fld)
            if isinstance(val, dict):
                kb.add_lang_claims(eid, ctype, val)
            elif isinstance(val, str) and val:
                kb.add_claim(eid, ctype, val)
        if p.get("ins"):
            kb.add_claim(eid, "inscription", p["ins"], lang="ka")
        if p.get("ph"):
            kb.add_media(eid, p["ph"], local_id=lid, near=bool(p.get("phn")))


def import_events(kb, filename, entity_type):
    d = load_json(filename) or {}
    for idx, ev in enumerate(d.get("events", [])):
        lid = ev.get("id") or f"{ev.get('y', 'x')}_{idx}"
        pl = ev.get("place") or {}
        eid = kb.add_entity(
            entity_type,
            filename,
            lid,
            kind=ev.get("cat") or ev.get("kind"),
            lat=pl.get("lat"),
            lon=pl.get("lon"),
            year_from=ev.get("y"),
            year_to=ev.get("y2"),
            sort_order=idx,
            node=ev, path=["events", idx],
        )
        srcs = ev.get("src") or []
        src_id = kb.add_source(srcs[0], kind="web") if isinstance(srcs, list) and srcs else (kb.add_source(srcs, kind="web") if isinstance(srcs, str) else None)
        if isinstance(ev.get("t"), dict):
            kb.add_lang_claims(eid, "event_title", ev["t"], year_from=ev.get("y"), source_id=src_id)
        elif any(k in ev for k in ("ka", "ru", "en")):
            kb.add_lang_claims(eid, "event_title", ev, year_from=ev.get("y"), source_id=src_id)
        if isinstance(ev.get("note"), dict):
            kb.add_lang_claims(eid, "event_note", ev["note"], year_from=ev.get("y"), source_id=src_id)


def import_rulers(kb):
    d = load_json("rulers.json") or {}
    for idx, st in enumerate(d.get("states", [])):
        eid = kb.add_entity(
            "state",
            "rulers.json",
            st["id"],
            kind=st.get("kind"),
            year_from=st.get("from"),
            year_to=st.get("to"),
            sort_order=idx,
            node=st, path=["states", idx],
        )
        kb.add_lang_claims(eid, "name_official", st.get("name"))
        kb.add_lang_claims(eid, "status_text", st.get("form"))
        kb.add_lang_claims(eid, "note", st.get("note"))

    for idx, r in enumerate(d.get("rulers", [])):
        eid = kb.add_entity(
            "ruler",
            "rulers.json",
            r["id"],
            kind=r.get("group"),
            year_from=r.get("from"),
            year_to=r.get("to"),
            sort_order=idx,
            node=r, path=["rulers", idx],
        )
        kb.add_lang_claims(eid, "name_official", r.get("name"))
        kb.add_lang_claims(eid, "title", r.get("title"))
        kb.add_lang_claims(eid, "bio", r.get("bio"))
        kb.add_lang_claims(eid, "note", r.get("note"))


def import_views(kb):
    d = load_json("views.json") or []
    for idx, v in enumerate(d):
        eid = kb.add_entity(
            "view",
            "views.json",
            v.get("id") or idx,
            kind="view",
            year_from=v.get("year"),
            sort_order=idx,
            node=v, path=[idx],
        )
        src_id = kb.add_source(v.get("src"), kind="commons")
        kb.add_lang_claims(eid, "name_official", v.get("title"), source_id=src_id)
        kb.add_lang_claims(eid, "note", v.get("note"), source_id=src_id)
        kb.add_lang_claims(eid, "author", v.get("author"), source_id=src_id)
        if v.get("img"):
            kb.add_media(eid, v["img"], local_id=v.get("id", idx), kind="view")


def import_tours(kb):
    for fn in ("mtskheta_tour.json", "lost_tours.json", "museum_tours.json", "entrances.json"):
        d = load_json(fn)
        if not d:
            continue
        for p_idx, part in enumerate(d.get("parts", [])):
            tid = kb.add_entity("tour", fn, part.get("id") or p_idx, kind=fn.replace(".json", ""), sort_order=p_idx,
                               node=part, path=["parts", p_idx])
            kb.add_lang_claims(tid, "name_official", part.get("title"))
            for s_idx, stop in enumerate(part.get("stops", [])):
                sid = kb.add_entity(
                    "tour_stop",
                    fn,
                    f"{part.get('id', p_idx)}:{stop.get('id', s_idx)}",
                    kind=stop.get("kind"),
                    lat=stop.get("lat"),
                    lon=stop.get("lon"),
                    sort_order=s_idx,
                )
                kb.add_relation(sid, tid, "stop_of", sort_order=s_idx)
                kb.add_lang_claims(sid, "name_official", stop.get("name"))
                kb.add_lang_claims(sid, "description", stop.get("desc"))
                kb.add_lang_claims(sid, "note", stop.get("now"))


def import_changelog(kb):
    d = load_json("changelog.json") or []
    for idx, rel in enumerate(d):
        eid = kb.add_entity(
            "changelog_release",
            "changelog.json",
            rel["version"],
            kind="release",
            sort_order=idx,
            extra={"date": rel.get("date")},
            node=rel, path=[idx],
        )
        for i_idx, it in enumerate(rel.get("items", [])):
            kb.add_lang_claims(eid, f"changelog_{it.get('t', 'item')}", it, group_idx=i_idx)


def import_ui_i18n(kb):
    path = os.path.join(ROOT, "site", "i18n.js")
    if not os.path.exists(path):
        return
    text = open(path, encoding="utf-8").read()
    cur_lang = None
    # Match simple single-line string keys: key: "value",
    kv_rx = re.compile(r'([A-Za-z0-9_]+):\s*"((?:[^"\\]|\\.)*)"')
    for line in text.splitlines():
        m_lang = re.match(r"^\s{4}(ru|en|ka):\s*\{", line)
        if m_lang:
            cur_lang = m_lang.group(1)
            continue
        if not cur_lang:
            continue
        if re.match(r"^\s{4}\},", line):
            cur_lang = None
            continue
        for m in kv_rx.finditer(line):
            k, raw_v = m.group(1), m.group(2)
            try:
                val = json.loads('"' + raw_v + '"')
            except Exception:
                val = raw_v
            kb.c.execute(
                "INSERT OR REPLACE INTO ui_translation(file, ui_key, lang, value, status) VALUES (?,?,?,?,?)",
                ("site/i18n.js", k, cur_lang, val, "published"),
            )


def build_skeletons(kb):
    """For every layer file with raw records: the file with each record replaced by {"$kb": id}, plus its format."""
    files = [r[0] for r in kb.c.execute("SELECT DISTINCT source_file FROM entity WHERE raw_path IS NOT NULL ORDER BY 1")]
    for fn in files:
        with open(os.path.join(SITE_DATA, fn), "rb") as f:
            raw = f.read()
        obj, fmt = layerio.sniff(raw)
        for eid, path in kb.c.execute(
            "SELECT id, raw_path FROM entity WHERE source_file=? AND raw_path IS NOT NULL ORDER BY rowid_", (fn,)
        ).fetchall():
            layerio.set_path(obj, json.loads(path), {"$kb": eid})
        kb.c.execute(
            "INSERT INTO layer_skeleton(source_file, skeleton_json, fmt_json, orig_bytes, orig_sha256) VALUES (?,?,?,?,?)",
            (fn, json.dumps(obj, ensure_ascii=False, separators=(",", ":")),
             json.dumps(fmt, separators=(",", ":")) if fmt else None, len(raw), layerio.sha256(raw)),
        )


def guard_existing_db():
    """Refuse to wipe a DB that already holds data which does not come from the JSON import."""
    if not os.path.exists(DB_PATH) or "--force-rebuild" in sys.argv:
        return
    con = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
    try:
        n = con.execute("SELECT COUNT(*) FROM claim WHERE extracted_by != 'import'").fetchone()[0]
        m = con.execute("SELECT COUNT(*) FROM entity WHERE visibility = 'private'").fetchone()[0]
    except sqlite3.OperationalError:
        n = m = 0  # old schema: nothing but imports can be in there
    finally:
        con.close()
    if n or m:
        raise SystemExit(
            f"Refusing to rebuild: {DB_PATH} holds {n} non-import claims and {m} private entities that "
            "exist nowhere else. Make a dump (tools/kb/dump.py --all) and use --force-rebuild if you mean it."
        )


def main():
    guard_existing_db()
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    tmp_path = DB_PATH + ".tmp"
    if os.path.exists(tmp_path):
        os.remove(tmp_path)

    con = sqlite3.connect(tmp_path)
    try:
        with open(SCHEMA_PATH, encoding="utf-8") as f:
            con.executescript(f.read())
        kb = KBBuilder(con)
        kb.set_meta("schema_version", "2.2")
        kb.set_meta("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat())
        kb.set_meta("source_commit", git_head())

        seed_regions(kb)
        import_streets(kb)
        import_places(kb)
        import_monuments(kb)
        import_curated_list(kb, "religious.json", "religious")
        import_curated_list(kb, "religious_osm.json", "religious_osm")
        import_curated_list(kb, "science.json", "science")
        import_curated_list(kb, "education.json", "education")
        import_curated_list(kb, "museums.json", "museum")
        import_curated_list(kb, "modernism.json", "modernism")
        import_curated_list(kb, "sculptures.json", "sculpture")
        import_curated_list(kb, "plaques.json", "plaque")
        import_curated_list(kb, "lost.json", "lost")
        import_curated_list(kb, "city1894.json", "city1894")
        import_curated_list(kb, "transport.json", "transport")
        import_events(kb, "history_events.json", "history_event")
        import_events(kb, "transport_events.json", "transport_event")
        import_rulers(kb)
        import_views(kb)
        import_tours(kb)
        import_changelog(kb)
        import_ui_i18n(kb)
        build_skeletons(kb)

        con.commit()
    finally:
        con.close()

    os.replace(tmp_path, DB_PATH)

    con = sqlite3.connect(DB_PATH)
    ent = con.execute("SELECT COUNT(*) FROM entity").fetchone()[0]
    clm = con.execute("SELECT COUNT(*) FROM claim").fetchone()[0]
    src = con.execute("SELECT COUNT(*) FROM source").fetchone()[0]
    med = con.execute("SELECT COUNT(*) FROM media").fetchone()[0]
    ui = con.execute("SELECT COUNT(*) FROM ui_translation").fetchone()[0]
    rel = con.execute("SELECT COUNT(*) FROM relation").fetchone()[0]
    con.close()
    sz = os.path.getsize(DB_PATH) / 1024
    print(f"knowledge.sqlite built: {sz:.1f} KB | entities={ent} | claims={clm} | sources={src} | media={med} | relations={rel} | ui_keys={ui}")


if __name__ == "__main__":
    main()
