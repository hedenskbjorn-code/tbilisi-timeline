"""Safe data store, validation, backup and formatting helpers for tools/admin."""
import datetime as dt
import json
import os
import re
import shutil
import sqlite3
import sys
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent.parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import paths  # noqa: E402
import photo_guard  # noqa: E402

ROOT = Path(paths.ROOT)
SITE_DATA = Path(paths.SITE_DATA)
DB_PATH = Path(paths.DB)
PLACES_EDITS_PATH = TOOLS_DIR / "places_edits.json"
PHOTO_GUARD_PATH = Path(photo_guard.PATH)

UTM_RE = re.compile(r"([?&])utm_(source|medium|campaign|term|content)=[^&#]*&?", re.I)
CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")
GEORGIAN_RE = re.compile(r"[\u10A0-\u10FF\u1C90-\u1CBF]")
LATIN_RE = re.compile(r"[A-Za-z]")

SESSION_DIR_NAME = f"{dt.date.today().isoformat()}_admin"
BACKUP_DIR = Path(paths.ARCHIVE) / SESSION_DIR_NAME


def clean_url(url: str) -> str:
    """Strip utm_* tracking parameters from URLs per AGENTS.md."""
    if not url:
        return ""
    cleaned = UTM_RE.sub(r"\1", url.strip())
    return cleaned.rstrip("?&")


def backup_once(path: Path) -> Path | None:
    """Create a once-per-session backup in work/research/archive/<date>_admin/."""
    if not path.exists():
        return None
    rel = path.resolve().relative_to(ROOT.resolve())
    dst = BACKUP_DIR / rel
    if dst.exists():
        return dst
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(path, dst)
    return dst


def restore_session_backups() -> list[str]:
    """Restore all files backed up during this session."""
    if not BACKUP_DIR.exists():
        return []
    restored = []
    for src in BACKUP_DIR.rglob("*"):
        if src.is_file():
            rel = src.relative_to(BACKUP_DIR)
            dst = ROOT / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            restored.append(rel.as_posix())
    return sorted(restored)


def list_session_backups() -> list[str]:
    if not BACKUP_DIR.exists():
        return []
    return sorted(
        p.relative_to(BACKUP_DIR).as_posix()
        for p in BACKUP_DIR.rglob("*")
        if p.is_file()
    )


def _write_json_atomic(path: Path, text: str) -> None:
    backup_once(path)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(text.encode("utf-8"))
    os.replace(tmp, path)


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_compact_json(path: Path, doc) -> None:
    """Write compact single-line JSON without INDENT_BLOAT (places, monuments, sculptures, plaques, religious, photos)."""
    trailing_nl = False
    if path.exists():
        raw = path.read_bytes()
        trailing_nl = raw.endswith(b"\n")
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    if trailing_nl:
        text += "\n"
    _write_json_atomic(path, text)


def write_events_json(path: Path, events: list[dict]) -> None:
    """Write history_events.json strictly one event per line, sorted by year."""
    lines = ['{"events": [']
    for i, ev in enumerate(events):
        comma = "," if i < len(events) - 1 else ""
        lines.append("  " + json.dumps(ev, ensure_ascii=False) + comma)
    lines.append("]}")
    _write_json_atomic(path, "\n".join(lines) + "\n")


def write_pretty_json(path: Path, doc, indent: int = 1) -> None:
    text = json.dumps(doc, ensure_ascii=False, indent=indent) + "\n"
    _write_json_atomic(path, text)


def check_lang_scripts(ru: str, en: str, ka: str) -> list[str]:
    """Return human-readable warnings if text contains unexpected scripts."""
    warnings = []
    if en and CYRILLIC_RE.search(en):
        warnings.append("EN содержит кириллицу")
    if ka and CYRILLIC_RE.search(ka):
        warnings.append("KA содержит кириллицу")
    if ru and GEORGIAN_RE.search(ru):
        warnings.append("RU содержит грузинское письмо")
    if ka and not GEORGIAN_RE.search(ka) and any(ch.isalpha() for ch in ka):
        warnings.append("KA не содержит грузинских букв")
    return warnings


# ---------- SQLite search & gaps ----------

def _db_connect() -> sqlite3.Connection:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"Index not found: {DB_PATH}. Run python -P tools/db_build.py")
    return sqlite3.connect(f"file:{DB_PATH.as_posix()}?mode=ro", uri=True)


def query_objects(q: str = "", layer: str = "", gap: str = "", limit: int = 60) -> list[dict]:
    con = _db_connect()
    try:
        where = ["1=1"]
        params: list = []
        if layer:
            where.append("v.layer = ?")
            params.append(layer)
        if gap == "no_photo":
            where.append("v.has_photo = 0")
        elif gap == "no_desc":
            where.append("v.has_description = 0")
        elif gap == "missing_lang":
            where.append("v.name_languages < 3")
        elif gap == "no_name":
            where.append("v.has_name = 0")

        if q.strip():
            # Match by exact/prefix ID or FTS name
            tokens = [t.replace('"', "").strip() for t in q.strip().split() if t.strip()]
            fts_q = " ".join(f'"{t}"*' for t in tokens)
            like_q = f"%{q.strip()}%"
            sql = f"""
                SELECT DISTINCT v.id, v.layer, v.kind, v.region, v.has_photo, v.has_description, v.name_languages,
                    COALESCE(
                        (SELECT name FROM name n WHERE n.object_id = v.id AND n.lang = 'ru' LIMIT 1),
                        (SELECT name FROM name n WHERE n.object_id = v.id AND n.lang = 'en' LIMIT 1),
                        (SELECT name FROM name n WHERE n.object_id = v.id LIMIT 1),
                        v.id
                    ) AS title,
                    o.lat, o.lon
                FROM v_object_state v
                JOIN object o ON o.id = v.id
                WHERE {' AND '.join(where)}
                  AND (v.id LIKE ? OR v.id IN (SELECT object_id FROM name_fts WHERE name_fts MATCH ?))
                ORDER BY (v.id = ?) DESC, v.layer, title
                LIMIT ?
            """
            params.extend([like_q, fts_q, q.strip(), limit])
        else:
            sql = f"""
                SELECT v.id, v.layer, v.kind, v.region, v.has_photo, v.has_description, v.name_languages,
                    COALESCE(
                        (SELECT name FROM name n WHERE n.object_id = v.id AND n.lang = 'ru' LIMIT 1),
                        (SELECT name FROM name n WHERE n.object_id = v.id AND n.lang = 'en' LIMIT 1),
                        (SELECT name FROM name n WHERE n.object_id = v.id LIMIT 1),
                        v.id
                    ) AS title,
                    o.lat, o.lon
                FROM v_object_state v
                JOIN object o ON o.id = v.id
                WHERE {' AND '.join(where)}
                ORDER BY v.layer, title
                LIMIT ?
            """
            params.append(limit)
        rows = con.execute(sql, params).fetchall()
        return [
            {
                "id": r[0],
                "layer": r[1],
                "kind": r[2],
                "region": r[3],
                "has_photo": bool(r[4]),
                "has_description": bool(r[5]),
                "name_languages": r[6],
                "title": r[7],
                "lat": r[8],
                "lon": r[9],
            }
            for r in rows
        ]
    finally:
        con.close()


def db_stats() -> list[dict]:
    con = _db_connect()
    try:
        rows = con.execute("""
            SELECT layer, COUNT(*) n, SUM(has_name), SUM(name_languages = 3),
                   SUM(has_description), SUM(has_photo), SUM(has_verified_fact)
            FROM v_object_state GROUP BY layer ORDER BY n DESC
        """).fetchall()
        return [
            {
                "layer": r[0], "total": r[1], "named": r[2], "langs_3": r[3],
                "described": r[4], "photographed": r[5], "verified": r[6],
            }
            for r in rows
        ]
    finally:
        con.close()


# ---------- Layer CRUD ----------

SUPPORTED_LAYERS = ("places", "monuments", "sculptures", "plaques", "religious")


def get_object(layer: str, obj_id: str) -> dict | None:
    if layer not in SUPPORTED_LAYERS:
        raise ValueError(f"Unsupported layer: {layer}")
    if layer == "monuments":
        doc = read_json(SITE_DATA / "monuments.json")
        for feat in doc["features"]:
            if str(feat["properties"]["id"]) == str(obj_id):
                return feat
        return None
    if layer == "religious":
        items = read_json(SITE_DATA / "religious.json")
        for it in items:
            if str(it["id"]) == str(obj_id):
                return it
        return None
    doc = read_json(SITE_DATA / f"{layer}.json")
    for it in doc["items"]:
        if str(it["id"]) == str(obj_id):
            return it
    return None


def _validate_coords(lon: float, lat: float) -> None:
    if not (40.0 <= float(lon) <= 47.0 and 41.0 <= float(lat) <= 44.0):
        raise ValueError(f"Координаты вне диапазона Тбилиси/Грузии: lon={lon}, lat={lat}")


def save_object(layer: str, payload: dict, is_new: bool = False) -> dict:
    if layer not in SUPPORTED_LAYERS:
        raise ValueError(f"Unsupported layer: {layer}")

    if layer == "places":
        return _save_place_via_edits(payload, is_new=is_new)

    if layer == "monuments":
        doc = read_json(SITE_DATA / "monuments.json")
        props = payload.get("properties", {})
        geom = payload.get("geometry", {})
        coords = geom.get("coordinates", [])
        if len(coords) != 2:
            raise ValueError("Нужны координаты [lon, lat]")
        _validate_coords(coords[0], coords[1])
        if not props.get("name"):
            raise ValueError("Поле name обязательно")
        if props.get("src"):
            props["src"] = clean_url(props["src"])
        oid = props.get("id")
        if is_new:
            if oid is None or oid == "":
                oid = max((int(f["properties"]["id"]) for f in doc["features"]), default=0) + 1
                props["id"] = oid
            else:
                oid = int(oid)
                props["id"] = oid
                if any(int(f["properties"]["id"]) == oid for f in doc["features"]):
                    raise ValueError(f"Дубль ID памятника: {oid}")
            feat = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [float(coords[0]), float(coords[1])]}, "properties": props}
            doc["features"].append(feat)
        else:
            idx = next((i for i, f in enumerate(doc["features"]) if str(f["properties"]["id"]) == str(oid)), None)
            if idx is None:
                raise ValueError(f"Памятник {oid} не найден")
            doc["features"][idx]["geometry"]["coordinates"] = [float(coords[0]), float(coords[1])]
            doc["features"][idx]["properties"] = props
        write_compact_json(SITE_DATA / "monuments.json", doc)
        return {"id": str(props["id"]), "layer": "monuments"}

    if layer == "religious":
        items = read_json(SITE_DATA / "religious.json")
        _validate_coords(payload["lon"], payload["lat"])
        for lang in ("ru", "en", "ka"):
            if not payload.get("name", {}).get(lang):
                raise ValueError(f"Отсутствует name.{lang}")
        if isinstance(payload.get("src"), list):
            payload["src"] = [clean_url(u) if isinstance(u, str) else u for u in payload["src"]]
        oid = str(payload.get("id", "")).strip()
        if not oid:
            raise ValueError("ID обязателен")
        idx = next((i for i, x in enumerate(items) if str(x["id"]) == oid), None)
        if is_new:
            if idx is not None:
                raise ValueError(f"Дубль ID: {oid}")
            items.append(payload)
        else:
            if idx is None:
                raise ValueError(f"Объект {oid} не найден")
            items[idx] = payload
        write_compact_json(SITE_DATA / "religious.json", items)
        return {"id": oid, "layer": "religious"}

    # sculptures or plaques
    path = SITE_DATA / f"{layer}.json"
    doc = read_json(path)
    _validate_coords(payload["lon"], payload["lat"])
    if not payload.get("n", {}).get("ru") and not payload.get("n", {}).get("en"):
        raise ValueError("Нужно название хотя бы на одном языке (n.ru / n.en)")
    if payload.get("d"):
        for lang, txt in payload["d"].items():
            if txt and len(txt) > 800:
                raise ValueError(f"Описание d.{lang} превышает 800 символов ({len(txt)})")
    oid = str(payload.get("id", "")).strip()
    if not oid:
        raise ValueError("ID обязателен")
    idx = next((i for i, x in enumerate(doc["items"]) if str(x["id"]) == oid), None)
    if is_new:
        if idx is not None:
            raise ValueError(f"Дубль ID: {oid}")
        doc["items"].append(payload)
    else:
        if idx is None:
            raise ValueError(f"Объект {oid} не найден")
        doc["items"][idx] = payload
    write_compact_json(path, doc)
    return {"id": oid, "layer": layer}


def _save_place_via_edits(payload: dict, is_new: bool) -> dict:
    """Persist places edits into tools/places_edits.json + site/data/places.json safely."""
    _validate_coords(payload["lon"], payload["lat"])
    oid = str(payload.get("id", "")).strip()
    if not oid:
        raise ValueError("ID обязателен")
    for lang in ("ru", "en", "ka"):
        if not payload.get("n", {}).get(lang):
            raise ValueError(f"Отсутствует n.{lang}")
    if isinstance(payload.get("s"), dict) and payload["s"].get("u"):
        payload["s"]["u"] = clean_url(payload["s"]["u"])

    ed = read_json(PLACES_EDITS_PATH)
    places_doc = read_json(SITE_DATA / "places.json")
    existing_idx = next((i for i, it in enumerate(places_doc["items"]) if it["id"] == oid), None)

    if is_new:
        if existing_idx is not None:
            raise ValueError(f"Дубль ID места: {oid}")
        ed.setdefault("add", []).append(payload)
        ed.get("drop", {}).pop(oid, None)
        write_pretty_json(PLACES_EDITS_PATH, ed, indent=1)
        places_doc["items"].append(payload)
        write_compact_json(SITE_DATA / "places.json", places_doc)
    else:
        if existing_idx is None:
            raise ValueError(f"Место {oid} не найдено")
        old = places_doc["items"][existing_idx]
        if (old["lon"], old["lat"]) != (payload["lon"], payload["lat"]):
            ed.setdefault("move_to", {})[oid] = [payload["lon"], payload["lat"]]
        if payload.get("a"):
            ed.setdefault("describe", {})[oid] = {
                "a": payload["a"],
                "s": payload.get("s", old.get("s", {})),
            }
        # If item was in ed["add"], update it there too
        for i, add_it in enumerate(ed.get("add", [])):
            if add_it["id"] == oid:
                ed["add"][i] = payload
                break
        write_pretty_json(PLACES_EDITS_PATH, ed, indent=1)
        places_doc["items"][existing_idx] = payload
        write_compact_json(SITE_DATA / "places.json", places_doc)
    return {"id": oid, "layer": "places"}


def delete_object(layer: str, obj_id: str, reason: str = "") -> dict:
    if layer == "places":
        if not reason.strip():
            raise ValueError("Для удаления места из places нужна причина (записывается в places_edits.json -> drop)")
        ed = read_json(PLACES_EDITS_PATH)
        ed.setdefault("drop", {})[obj_id] = reason.strip()
        ed["add"] = [it for it in ed.get("add", []) if it["id"] != obj_id]
        write_pretty_json(PLACES_EDITS_PATH, ed, indent=1)
        doc = read_json(SITE_DATA / "places.json")
        doc["items"] = [it for it in doc["items"] if it["id"] != obj_id]
        write_compact_json(SITE_DATA / "places.json", doc)
        return {"deleted": obj_id, "layer": "places"}
    if layer == "monuments":
        doc = read_json(SITE_DATA / "monuments.json")
        before = len(doc["features"])
        doc["features"] = [f for f in doc["features"] if str(f["properties"]["id"]) != str(obj_id)]
        if len(doc["features"]) == before:
            raise ValueError("Объект не найден")
        write_compact_json(SITE_DATA / "monuments.json", doc)
        return {"deleted": obj_id, "layer": "monuments"}
    if layer == "religious":
        items = read_json(SITE_DATA / "religious.json")
        before = len(items)
        items = [x for x in items if str(x["id"]) != str(obj_id)]
        if len(items) == before:
            raise ValueError("Объект не найден")
        write_compact_json(SITE_DATA / "religious.json", items)
        return {"deleted": obj_id, "layer": "religious"}
    if layer in ("sculptures", "plaques"):
        path = SITE_DATA / f"{layer}.json"
        doc = read_json(path)
        before = len(doc["items"])
        doc["items"] = [x for x in doc["items"] if str(x["id"]) != str(obj_id)]
        if len(doc["items"]) == before:
            raise ValueError("Объект не найден")
        write_compact_json(path, doc)
        return {"deleted": obj_id, "layer": layer}
    raise ValueError(f"Unsupported layer: {layer}")


# ---------- Photos & photo_guard ----------

def get_photo_guard() -> dict:
    return read_json(PHOTO_GUARD_PATH)


def update_photo_guard(action: str, obj_id: str, file_name: str, note_text: str, by: str = "owner (admin)") -> dict:
    if action not in ("approve", "block"):
        raise ValueError("action must be approve or block")
    if not note_text.strip():
        raise ValueError("Укажите основание (описание Commons / координаты / причину)")
    g = read_json(PHOTO_GUARD_PATH)
    today = dt.date.today().isoformat()
    # Remove any existing entries for this pair from both lists
    g["approved"] = [a for a in g.get("approved", []) if not (a["id"] == obj_id and a["file"] == file_name)]
    g["blocklist"] = [b for b in g.get("blocklist", []) if not (b["id"] == obj_id and b["file"] == file_name)]
    if action == "approve":
        g["approved"].append({
            "id": obj_id,
            "file": file_name,
            "basis": note_text.strip(),
            "by": by,
            "date": today,
        })
    else:
        g["blocklist"].append({
            "id": obj_id,
            "file": file_name,
            "why": note_text.strip(),
            "by": by,
            "date": today,
        })
    write_pretty_json(PHOTO_GUARD_PATH, g, indent=1)
    return g


def attach_photo(layer: str, obj_id: str, file_name: str, meta: dict | None = None) -> dict:
    """Attach a photo File:... to an object and store metadata in photos.json (or layer.photos)."""
    if not file_name.startswith("File:"):
        file_name = "File:" + file_name
    if meta:
        photos = read_json(SITE_DATA / "photos.json")
        photos[file_name] = {
            "thumb": meta["thumb"],
            "page": meta["page"],
            "author": meta.get("author") or "unknown",
            "license": meta.get("license") or "unknown",
            "license_url": meta.get("license_url"),
            "w": int(meta["w"]),
            "h": int(meta["h"]),
        }
        write_compact_json(SITE_DATA / "photos.json", photos)

    if layer == "monuments":
        doc = read_json(SITE_DATA / "monuments.json")
        feat = next((f for f in doc["features"] if str(f["properties"]["id"]) == str(obj_id)), None)
        if not feat:
            raise ValueError("Объект не найден")
        cur = [x for x in (feat["properties"].get("ph") or "").split("|") if x]
        if file_name not in cur:
            cur.append(file_name)
        feat["properties"]["ph"] = "|".join(cur)
        write_compact_json(SITE_DATA / "monuments.json", doc)
    elif layer == "religious":
        items = read_json(SITE_DATA / "religious.json")
        it = next((x for x in items if str(x["id"]) == str(obj_id)), None)
        if not it:
            raise ValueError("Объект не найден")
        cur = [x for x in (it.get("ph") or "").split("|") if x]
        if file_name not in cur:
            cur.append(file_name)
        it["ph"] = "|".join(cur)
        write_compact_json(SITE_DATA / "religious.json", items)
    elif layer in ("sculptures", "plaques"):
        path = SITE_DATA / f"{layer}.json"
        doc = read_json(path)
        it = next((x for x in doc["items"] if str(x["id"]) == str(obj_id)), None)
        if not it:
            raise ValueError("Объект не найден")
        guard = photo_guard.load()
        rule = photo_guard.rule_for(guard, obj_id, file_name, near=False)
        if rule:
            raise ValueError(f"Фото запрещено правилом photo_guard ({rule}). Сначала одобрите пару в photo_guard.")
        it["ph"] = file_name
        it.pop("phn", None)
        if meta:
            doc["photos"][file_name] = {
                "thumb": meta["thumb"],
                "page": meta["page"],
                "author": meta.get("author") or "unknown",
                "license": meta.get("license") or "unknown",
                "license_url": meta.get("license_url"),
                "w": int(meta["w"]),
                "h": int(meta["h"]),
            }
        write_compact_json(path, doc)
    else:
        raise ValueError(f"Фото напрямую не поддерживается для слоя {layer}")
    return {"ok": True, "file": file_name}


def detach_photo(layer: str, obj_id: str, file_name: str) -> dict:
    if layer == "monuments":
        doc = read_json(SITE_DATA / "monuments.json")
        feat = next((f for f in doc["features"] if str(f["properties"]["id"]) == str(obj_id)), None)
        if not feat:
            raise ValueError("Объект не найден")
        cur = [x for x in (feat["properties"].get("ph") or "").split("|") if x and x != file_name]
        if cur:
            feat["properties"]["ph"] = "|".join(cur)
        else:
            feat["properties"].pop("ph", None)
        write_compact_json(SITE_DATA / "monuments.json", doc)
    elif layer == "religious":
        items = read_json(SITE_DATA / "religious.json")
        it = next((x for x in items if str(x["id"]) == str(obj_id)), None)
        if not it:
            raise ValueError("Объект не найден")
        cur = [x for x in (it.get("ph") or "").split("|") if x and x != file_name]
        if cur:
            it["ph"] = "|".join(cur)
        else:
            it.pop("ph", None)
        write_compact_json(SITE_DATA / "religious.json", items)
    elif layer in ("sculptures", "plaques"):
        path = SITE_DATA / f"{layer}.json"
        doc = read_json(path)
        it = next((x for x in doc["items"] if str(x["id"]) == str(obj_id)), None)
        if not it:
            raise ValueError("Объект не найден")
        if it.get("ph") == file_name:
            it["ph"] = ""
            it.pop("phn", None)
        used = {x.get("ph") for x in doc["items"] if x.get("ph")}
        for k in [k for k in list(doc["photos"]) if k not in used]:
            del doc["photos"][k]
        write_compact_json(path, doc)
    else:
        raise ValueError(f"Слой {layer} не поддерживает отвязку фото")
    return {"ok": True}


# ---------- Streets (old names + notes) ----------

def list_streets(q: str = "") -> list[dict]:
    doc = read_json(SITE_DATA / "street_names.json")
    notes_doc = read_json(SITE_DATA / "street_notes.json").get("notes", {})
    ql = q.strip().lower()
    out = []
    for idx, st in enumerate(doc["streets"]):
        now = st.get("now", {})
        en = now.get("en", "")
        hay = " ".join([
            now.get("ru", ""), en, now.get("ka", ""),
            " ".join(
                (iv[2].get("ru", "") + " " + iv[2].get("en", "") + " " + iv[2].get("ka", ""))
                for iv in st.get("iv", []) if iv[2]
            ),
        ]).lower()
        if ql and ql not in hay:
            continue
        out.append({
            "index": idx,
            "now": now,
            "iv_count": len(st.get("iv", [])),
            "undated_count": len(st.get("undated", [])),
            "has_note": en in notes_doc,
        })
    return out


def get_street(idx: int) -> dict:
    doc = read_json(SITE_DATA / "street_names.json")
    notes_doc = read_json(SITE_DATA / "street_notes.json").get("notes", {})
    st = doc["streets"][idx]
    en = st.get("now", {}).get("en", "")
    return {"index": idx, "street": st, "note": notes_doc.get(en)}


def save_street(idx: int | None, street: dict, note: dict | None) -> dict:
    for lang in ("ru", "en", "ka"):
        if not street.get("now", {}).get(lang):
            raise ValueError(f"Отсутствует now.{lang}")
    iv = street.get("iv", [])
    prev_end = None
    for y0, y1, names in iv:
        if not isinstance(y0, int) or not isinstance(y1, int) or y0 >= y1:
            raise ValueError(f"Некорректный интервал [{y0}, {y1}]")
        if prev_end is not None and y0 < prev_end:
            raise ValueError(f"Пересечение интервалов: {y0} < {prev_end}")
        prev_end = y1
        if names is not None:
            for lang in ("ru", "en", "ka"):
                if not names.get(lang):
                    raise ValueError(f"В интервале [{y0}, {y1}] пустой язык {lang}")
    if street.get("src"):
        street["src"] = clean_url(street["src"])

    doc = read_json(SITE_DATA / "street_names.json")
    if idx is None:
        doc["streets"].append(street)
        idx = len(doc["streets"]) - 1
    else:
        doc["streets"][idx] = street
    write_compact_json(SITE_DATA / "street_names.json", doc)

    notes_path = SITE_DATA / "street_notes.json"
    notes_doc = read_json(notes_path)
    en_key = street["now"]["en"]
    if note and any(note.get(l) for l in ("ru", "en", "ka")):
        notes_doc.setdefault("notes", {})[en_key] = note
    else:
        notes_doc.get("notes", {}).pop(en_key, None)
    write_compact_json(notes_path, notes_doc)
    return {"index": idx, "en": en_key}


# ---------- Events (history_events.json) ----------

def list_events(q: str = "", cat: str = "") -> list[dict]:
    events = read_json(SITE_DATA / "history_events.json")["events"]
    ql = q.strip().lower()
    out = []
    for idx, ev in enumerate(events):
        if cat and ev.get("cat") != cat:
            continue
        if ql:
            hay = " ".join([str(ev.get("year", "")), ev.get("ru", ""), ev.get("en", ""), ev.get("ka", "")]).lower()
            if ql not in hay:
                continue
        out.append({"index": idx, **ev})
    return out


def save_event(idx: int | None, ev: dict) -> dict:
    for req in ("date", "cat", "ru", "en", "ka"):
        if not str(ev.get(req, "")).strip():
            raise ValueError(f"Поле {req} обязательно")
    ev["year"] = int(ev["year"])
    if isinstance(ev.get("src"), list):
        ev["src"] = [clean_url(u) if isinstance(u, str) else u for u in ev["src"] if u]
    else:
        ev["src"] = []
    if ev.get("place"):
        p = ev["place"]
        p["lat"] = float(p["lat"])
        p["lng"] = float(p["lng"])
        if p.get("zoom") is not None:
            p["zoom"] = float(p["zoom"])

    path = SITE_DATA / "history_events.json"
    events = read_json(path)["events"]
    if idx is None:
        events.append(ev)
    else:
        events[idx] = ev
    events.sort(key=lambda x: (int(x["year"]), str(x["date"])))

    battle_placed = sum(
        1 for e in events if e.get("cat") in ("battle", "invasion") and e.get("place")
    )
    if battle_placed < 49:
        raise ValueError(f"Нарушен инвариант: событий battle/invasion с place должно быть >= 49 (сейчас {battle_placed})")
    write_events_json(path, events)
    return {"count": len(events), "battle_placed": battle_placed}


def delete_event(idx: int) -> dict:
    path = SITE_DATA / "history_events.json"
    events = read_json(path)["events"]
    if not (0 <= idx < len(events)):
        raise ValueError("Событие не найдено")
    events.pop(idx)
    battle_placed = sum(
        1 for e in events if e.get("cat") in ("battle", "invasion") and e.get("place")
    )
    if battle_placed < 49:
        raise ValueError(f"Нельзя удалить: событий battle/invasion с place станет {battle_placed} (< 49)")
    write_events_json(path, events)
    return {"count": len(events), "battle_placed": battle_placed}


# ---------- Changelog & Version ----------

def get_changelog() -> list[dict]:
    return read_json(SITE_DATA / "changelog.json")


def add_changelog_entry(version: str, date_str: str, items: list[dict]) -> dict:
    if not re.match(r"^\d+\.\d+\.\d+$", version):
        raise ValueError("Версия должна быть в формате X.Y.Z")
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
        raise ValueError("Дата должна быть в формате YYYY-MM-DD")
    if not items:
        raise ValueError("Добавьте хотя бы один пункт в changelog")
    for it in items:
        if it.get("t") not in ("fix", "new"):
            raise ValueError("Тип пункта должен быть fix или new")
        for lang in ("ru", "en", "ka"):
            if not str(it.get(lang, "")).strip():
                raise ValueError(f"Заполните перевод {lang} во всех пунктах")
    path = SITE_DATA / "changelog.json"
    doc = read_json(path)
    doc.insert(0, {"version": version, "date": date_str, "items": items})
    write_pretty_json(path, doc, indent=1)
    return {"version": version, "date": date_str}
