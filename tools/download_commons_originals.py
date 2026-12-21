"""Download the originals of all Wikimedia Commons photographs that the site shows as thumbnails.

The site keeps only links to thumbnails (data/photos.json and the "photos" of the layer files: {"File:Name.jpg": {thumb, page, author, license}}).
This script finds every such title, asks the Commons API for the original (url, size, sha1), and saves the files outside the repository.

  python -P tools/download_commons_originals.py --list                 # count and total size, nothing is downloaded
  python -P tools/download_commons_originals.py --download             # download what is missing (resumable; checks size and sha1)
  python -P tools/download_commons_originals.py --download --limit 5   # a test of five files

Options: --dest DIR (default D:/TbilisiTimeline/photo_originals/commons), --pause SEC between files (default 0.7).
The files are not committed: the folder is outside the repository. manifest.json in the folder keeps title -> file, size, sha1, author, license, page.
The User-Agent is generic; a contact for Wikimedia may be given in the environment variable WIKIMEDIA_CONTACT (never written to the repository).
"""
import argparse, glob, hashlib, json, os, sys, time, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SITE_DATA = os.path.join(HERE, "..", "site", "data")
API = "https://commons.wikimedia.org/w/api.php"
UA = "tbilisi-timeline-photo-archive/1.0 (open-source map project)" + (" " + os.environ["WIKIMEDIA_CONTACT"] if os.environ.get("WIKIMEDIA_CONTACT") else "")


def collect():
    """title -> {author, license, page} from photos.json and from the "photos" of every layer file."""
    out = {}
    def take(d):
        for k, v in d.items():
            if isinstance(v, dict) and str(k).startswith("File:") and v.get("thumb"):
                out.setdefault(k, {"author": v.get("author", ""), "license": v.get("license", ""), "page": v.get("page", "")})
    for fn in sorted(glob.glob(os.path.join(SITE_DATA, "*.json"))):
        try:
            d = json.load(open(fn, encoding="utf-8"))
        except Exception:
            continue
        if os.path.basename(fn) == "photos.json" and isinstance(d, dict):
            take(d)
        elif isinstance(d, dict) and isinstance(d.get("photos"), dict):
            take(d["photos"])
    return out


def api(params):
    body = urllib.parse.urlencode(params).encode()                  # POST: a list of titles does not fit into an address
    for attempt in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(API, data=body, headers={"User-Agent": UA}), timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if attempt == 7:
                raise
            wait = int(e.headers.get("Retry-After") or 0) if e.code == 429 else 0
            time.sleep(max(wait, 20 * (attempt + 1)) if e.code == 429 else 3 * (attempt + 1))
        except Exception:
            if attempt == 7:
                raise
            time.sleep(3 * (attempt + 1))


def lookup(titles):
    info, missing = {}, []
    for i in range(0, len(titles), 30):
        chunk = titles[i:i + 30]
        d = api({"action": "query", "format": "json", "formatversion": "2", "prop": "imageinfo", "iiprop": "url|size|sha1|mime",
                 "titles": "|".join(chunk), "redirects": "1"})
        q = d.get("query", {})
        back = {}                                              # a redirect or a normalised title -> the title the site uses
        for r in q.get("redirects", []) + q.get("normalized", []):
            back[r["to"]] = back.get(r["from"], r["from"])
        for p in q.get("pages", []):
            ii = (p.get("imageinfo") or [None])[0]
            src = back.get(p["title"], p["title"])
            if p.get("missing") or not ii:
                missing.append(src)
            else:
                info[src] = {"url": ii["url"], "size": ii["size"], "sha1": ii["sha1"], "mime": ii.get("mime", ""), "w": ii.get("width"), "h": ii.get("height")}
        time.sleep(1.5)
    return info, missing


def sha1_of(path):
    h = hashlib.sha1()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def safe_name(title):
    n = title.split(":", 1)[1]
    for ch in '<>:"/\\|?*':                                          # characters that Windows does not allow in a file name
        n = n.replace(ch, "_")
    n = n.rstrip(". ")
    return n[:150]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--dest", default="D:/TbilisiTimeline/photo_originals/commons")
    ap.add_argument("--pause", type=float, default=0.7)
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    if not (a.list or a.download):
        ap.error("--list or --download")
    meta = collect()
    titles = sorted(meta)
    print("titles in the site data:", len(titles))
    info, missing = lookup(titles)
    tot = sum(v["size"] for v in info.values())
    big = sorted(info.items(), key=lambda kv: -kv[1]["size"])[:5]
    print("found on Commons:", len(info), "| missing/deleted:", len(missing), "| total:", round(tot / 1e9, 2), "GB | average:", round(tot / max(1, len(info)) / 1e6, 1), "MB")
    print("largest:", [(k[5:45], round(v["size"] / 1e6, 1)) for k, v in big])
    if missing:
        print("missing:", missing[:10], "..." if len(missing) > 10 else "")
    if a.list:
        return
    os.makedirs(a.dest, exist_ok=True)
    mp = os.path.join(a.dest, "manifest.json")
    man = json.load(open(mp, encoding="utf-8")) if os.path.exists(mp) else {}
    todo = [t for t in titles if t in info]
    if a.limit:
        todo = todo[:a.limit]
    done = bad = 0
    for n, t in enumerate(todo, 1):
        v = info[t]; fn = safe_name(t); path = os.path.join(a.dest, fn)
        if os.path.exists(path) and os.path.getsize(path) == v["size"] and man.get(t, {}).get("sha1") == v["sha1"]:
            continue
        tmp = path + ".part"
        try:
            req = urllib.request.Request(v["url"], headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    f.write(b)
            if os.path.getsize(tmp) != v["size"] or sha1_of(tmp) != v["sha1"]:
                raise IOError("size or sha1 differs")
            os.replace(tmp, path)
            man[t] = {"file": fn, "size": v["size"], "sha1": v["sha1"], "w": v["w"], "h": v["h"], **meta[t]}
            done += 1
        except Exception as e:
            bad += 1
            print("FAILED", t, e, file=sys.stderr)
            if os.path.exists(tmp):
                os.replace(tmp, tmp + ".bad")
        if n % 25 == 0:
            json.dump(man, open(mp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
            print(f"{n}/{len(todo)} downloaded {done} failed {bad}", flush=True)
        time.sleep(a.pause)
    json.dump(man, open(mp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"done: {done} new, {bad} failed, {len(man)} in the manifest")


if __name__ == "__main__":
    main()
