"""Local admin server for tbilisi-timeline (binds strictly to 127.0.0.1).

Usage:
  python -P tools/admin/server.py [port]   (default 8091)
"""
import json
import mimetypes
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ADMIN_DIR = Path(__file__).resolve().parent
if str(ADMIN_DIR) not in sys.path:
    sys.path.insert(0, str(ADMIN_DIR))

import store  # noqa: E402

ROOT = store.ROOT
SITE_DIR = ROOT / "site"

COMMANDS = {
    "apply_places": [sys.executable, "-P", "tools/apply_places_edits.py"],
    "apply_photo_guard": [sys.executable, "-P", "tools/apply_photo_guard.py"],
    "build_version": [sys.executable, "-P", "tools/build_version.py"],
    "build_all": [sys.executable, "-P", "tools/build_all.py", "--apply"],
    "build_stage": [sys.executable, "-P", "tools/build_all.py", "--stage"],
    "db_build": [sys.executable, "-P", "tools/db_build.py"],
    "db_check": [sys.executable, "-P", "tools/db_build.py", "--check"],
    "check_data": ["node", "tests/check_data.mjs"],
    "npm_test": ["npm", "test"],
    "perf_diff": [sys.executable, "-P", "tools/perf_diff.py"],
    "test_affected": [sys.executable, "-P", "tools/test_affected.py", "--run"],
    "check_new_photos": [sys.executable, "-P", "tools/check_new_photos.py", "--online"],
}

COMMONS_FILE_RE = re.compile(r"(File:[^?#]+)", re.I)


def fetch_commons_meta(file_or_url: str) -> dict:
    """Fetch imageinfo (thumb, page, author, license, w, h, coords) from Wikimedia Commons API."""
    s = urllib.parse.unquote(file_or_url.strip())
    m = COMMONS_FILE_RE.search(s)
    title = m.group(1) if m else (s if s.startswith("File:") else f"File:{s}")
    title = title.replace("_", " ")
    params = urllib.parse.urlencode({
        "action": "query",
        "titles": title,
        "prop": "imageinfo|coordinates",
        "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": "800",
        "format": "json",
    })
    req = urllib.request.Request(
        f"https://commons.wikimedia.org/w/api.php?{params}",
        headers={"User-Agent": "tbilisi-timeline-admin/1.0 (local)"},
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    pages = data.get("query", {}).get("pages", {})
    page = next(iter(pages.values()), {})
    if "missing" in page or not page.get("imageinfo"):
        raise ValueError(f"Файл не найден на Wikimedia Commons: {title}")
    ii = page["imageinfo"][0]
    mime = ii.get("mime", "")
    if "svg" in mime.lower():
        raise ValueError(f"SVG-файлы заблокированы правилами проекта ({mime})")
    ext = ii.get("extmetadata", {})
    strip_html = lambda v: re.sub(r"<[^>]+>", "", v or "").strip()
    author = strip_html(ext.get("Artist", {}).get("value")) or "unknown"
    lic = strip_html(ext.get("LicenseShortName", {}).get("value")) or "unknown"
    lic_url = ext.get("LicenseUrl", {}).get("value") or None
    coords = page.get("coordinates", [])
    lat = coords[0].get("lat") if coords else None
    lon = coords[0].get("lon") if coords else None
    canon = page.get("title", title)
    return {
        "file": canon,
        "thumb": ii.get("thumburl") or ii.get("url"),
        "page": ii.get("descriptionurl") or f"https://commons.wikimedia.org/wiki/{urllib.parse.quote(canon.replace(' ', '_'))}",
        "author": author,
        "license": lic,
        "license_url": lic_url,
        "w": int(ii.get("width", 0)),
        "h": int(ii.get("height", 0)),
        "mime": mime,
        "lat": lat,
        "lon": lon,
    }


def run_whitelisted(cmd_key: str) -> dict:
    if cmd_key not in COMMANDS:
        raise ValueError(f"Неизвестная команда: {cmd_key}")
    cmd = COMMANDS[cmd_key]
    shell = os.name == "nt" and cmd[0] == "npm"
    proc = subprocess.run(
        cmd,
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=180,
        shell=shell,
    )
    return {
        "cmd": " ".join(cmd),
        "code": proc.returncode,
        "ok": proc.returncode == 0,
        "stdout": proc.stdout[-12000:],
        "stderr": proc.stderr[-8000:],
    }


class AdminHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def _send_bytes(self, body: bytes, content_type: str, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, obj, status: int = 200) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send_bytes(body, "application/json; charset=utf-8", status)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 8 * 1024 * 1024:
            raise ValueError("Некорректный размер тела запроса")
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw)

    def _serve_file(self, path: Path) -> None:
        if not path.is_file():
            self._send_bytes(b"Not found", "text/plain; charset=utf-8", 404)
            return
        ctype, _ = mimetypes.guess_type(str(path))
        if path.suffix == ".mjs":
            ctype = "application/javascript"
        elif path.suffix == ".json":
            ctype = "application/json"
        self._send_bytes(path.read_bytes(), f"{ctype or 'application/octet-stream'}; charset=utf-8")

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        q1 = lambda k, d="": qs.get(k, [d])[0]

        try:
            if path == "/" or path == "/index.html":
                return self._serve_file(ADMIN_DIR / "index.html")
            if path in ("/app.js", "/style.css"):
                return self._serve_file(ADMIN_DIR / path.lstrip("/"))
            if path.startswith("/site/"):
                rel = Path(urllib.parse.unquote(path[6:]))
                target = (SITE_DIR / rel).resolve()
                if not str(target).startswith(str(SITE_DIR.resolve())):
                    return self._send_bytes(b"Forbidden", "text/plain", 403)
                return self._serve_file(target)

            if path == "/api/stats":
                return self._send_json({"layers": store.db_stats(), "backups": store.list_session_backups()})
            if path == "/api/objects":
                items = store.query_objects(
                    q=q1("q"), layer=q1("layer"), gap=q1("gap"), limit=int(q1("limit", "60"))
                )
                return self._send_json({"items": items})
            if path == "/api/object":
                obj = store.get_object(q1("layer"), q1("id"))
                if obj is None:
                    return self._send_json({"error": "Объект не найден"}, 404)
                return self._send_json({"layer": q1("layer"), "object": obj})
            if path == "/api/photos/guard":
                return self._send_json(store.get_photo_guard())
            if path == "/api/photos/meta":
                photos = store.read_json(store.SITE_DATA / "photos.json")
                f = q1("file")
                return self._send_json({"file": f, "meta": photos.get(f)})
            if path == "/api/commons":
                return self._send_json(fetch_commons_meta(q1("file")))
            if path == "/api/streets":
                return self._send_json({"streets": store.list_streets(q1("q"))})
            if path == "/api/street":
                return self._send_json(store.get_street(int(q1("index"))))
            if path == "/api/events":
                return self._send_json({"events": store.list_events(q1("q"), q1("cat"))})
            if path == "/api/changelog":
                return self._send_json({"entries": store.get_changelog()})
            if path == "/api/backups":
                return self._send_json({"files": store.list_session_backups(), "dir": str(store.BACKUP_DIR)})

            self._send_json({"error": "Not found"}, 404)
        except Exception as exc:
            self._send_json({"error": str(exc)}, 400)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        try:
            body = self._read_json_body() if int(self.headers.get("Content-Length", "0")) > 0 else {}

            if path == "/api/check_scripts":
                warnings = store.check_lang_scripts(body.get("ru", ""), body.get("en", ""), body.get("ka", ""))
                return self._send_json({"warnings": warnings})
            if path == "/api/object":
                res = store.save_object(body["layer"], body["object"], bool(body.get("is_new")))
                return self._send_json(res)
            if path == "/api/object/delete":
                res = store.delete_object(body["layer"], str(body["id"]), body.get("reason", ""))
                return self._send_json(res)
            if path == "/api/photos/guard":
                g = store.update_photo_guard(body["action"], str(body["id"]), body["file"], body.get("note", ""))
                return self._send_json({"ok": True, "approved": len(g["approved"]), "blocklist": len(g["blocklist"])})
            if path == "/api/photos/attach":
                res = store.attach_photo(body["layer"], str(body["id"]), body["file"], body.get("meta"))
                return self._send_json(res)
            if path == "/api/photos/detach":
                res = store.detach_photo(body["layer"], str(body["id"]), body["file"])
                return self._send_json(res)
            if path == "/api/street":
                res = store.save_street(body.get("index"), body["street"], body.get("note"))
                return self._send_json(res)
            if path == "/api/event":
                res = store.save_event(body.get("index"), body["event"])
                return self._send_json(res)
            if path == "/api/event/delete":
                res = store.delete_event(int(body["index"]))
                return self._send_json(res)
            if path == "/api/changelog":
                res = store.add_changelog_entry(body["version"], body["date"], body["items"])
                return self._send_json(res)
            if path == "/api/run":
                res = run_whitelisted(body["cmd"])
                return self._send_json(res)
            if path == "/api/restore":
                restored = store.restore_session_backups()
                return self._send_json({"restored": restored})

            self._send_json({"error": "Not found"}, 404)
        except Exception as exc:
            self._send_json({"error": str(exc)}, 400)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8091
    srv = ThreadingHTTPServer(("127.0.0.1", port), AdminHandler)
    print(f"tbilisi-timeline admin running at http://127.0.0.1:{port}/  (Ctrl+C to stop)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        srv.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
