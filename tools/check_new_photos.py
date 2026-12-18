"""Audit newly added entries in site/data/photos.json against HEAD.

Checks metadata cleanliness (no newlines, no duplicated Unknown author, no utm_* params,
no Logo/Icon/SVG/Panoramio/PNG surprises) and optionally verifies HTTP 200 + image/*
content type with `--online`.

With --wlm it also compares the Wiki Loves Monuments id that the photographer wrote into the wikitext of each photograph of
the register layer (data/curated/wlm_ids_commons.json, {file: [ids]}) with the object's reg (site/data/monuments.json). A pair
whose ids differ fails unless it is listed in data/curated/wlm_mismatch_accepted.json. Offline by default; with --online the files
that are not yet in the cache are read from Commons (25 titles a request, POST, 4 s between requests) and added to the cache.

Usage: python -P tools/check_new_photos.py [--ref HEAD] [--online] [--wlm]
"""
import json
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HEADERS = {"User-Agent": "TbilisiTimelineAudit/1.0 (https://github.com/tbilisi-timeline)"}


def head_check(url):
    req = urllib.request.Request(url, method="HEAD", headers=HEADERS)
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.status, r.headers.get("Content-Type", "")


WLM_RE = re.compile(r"\{\{\s*Cultural Heritage Georgia\s*\|\s*(\d+)", re.I)


def wlm_fetch(titles):
    """Wikitext of the files -> {title: [ids]}; Commons API, POST (GET gives 414 on Georgian titles)."""
    import time
    import urllib.parse
    out = {}
    for i in range(0, len(titles), 25):
        chunk = titles[i:i + 25]
        data = urllib.parse.urlencode({"action": "query", "format": "json", "prop": "revisions", "rvprop": "content", "rvslots": "main", "titles": "|".join(chunk)}).encode()
        for attempt in range(5):
            try:
                req = urllib.request.Request("https://commons.wikimedia.org/w/api.php", data=data, headers=HEADERS)
                r = json.load(urllib.request.urlopen(req, timeout=60))
                break
            except urllib.error.HTTPError as e:
                if e.code != 429:
                    raise
                time.sleep(float(e.headers.get("Retry-After", "10")))
        else:
            raise RuntimeError("Commons answered 429 five times")
        norm = {n["to"]: n["from"] for n in r["query"].get("normalized", [])}
        for pg in r["query"]["pages"].values():
            t = norm.get(pg["title"], pg["title"])
            text = ((pg.get("revisions") or [{}])[0].get("slots", {}).get("main", {}).get("*", ""))
            out[t] = sorted(set(WLM_RE.findall(text)))
        time.sleep(4)
    return out


def wlm_check(online):
    layer = json.loads((ROOT / "site/data/monuments.json").read_text(encoding="utf-8"))
    objs = {f["properties"]["id"]: f["properties"] for f in layer["features"]}
    cache_path = ROOT / "data/curated/wlm_ids_commons.json"
    cache = json.loads(cache_path.read_text(encoding="utf-8"))
    accepted = {(a["id"], f) for a in json.loads((ROOT / "data/curated/wlm_mismatch_accepted.json").read_text(encoding="utf-8"))["accepted"] for f in a["files"]}
    used = sorted({t for p in objs.values() for t in (p.get("ph") or "").split("|") if t})
    missing = [t for t in used if t not in cache]
    if missing and online:
        cache.update(wlm_fetch(missing))
        cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8")
        print(f"wlm: read {len(missing)} new file(s) from Commons into the cache")
    elif missing:
        print(f"wlm: {len(missing)} file(s) not in the cache, not checked (use --online)")
    holder = {}
    for i, p in objs.items():
        for r in str(p.get("reg") or "").replace(" ", "").split(";"):
            if r:
                holder.setdefault(r, set()).add(i)
    problems, seen_accepted = [], set()
    for i, p in sorted(objs.items()):
        regs = [r for r in str(p.get("reg") or "").replace(" ", "").split(";") if r]
        for t in (p.get("ph") or "").split("|"):
            ids = [str(x) for x in (cache.get(t) or [])]
            if not ids or any(x in regs for x in ids):
                continue
            if not regs and not any(h != i for x in ids for h in holder.get(x, ())):
                continue
            if (i, t) in accepted:
                seen_accepted.add((i, t))
                continue
            owners = sorted({h for x in ids for h in holder.get(x, ()) if h != i})
            problems.append(f"#{i} reg {p.get('reg') or '-'}: {t} is tagged with WLM id {','.join(ids)}" + (f" (held by object {owners})" if owners else " (held by no object)"))
    stale = sorted(accepted - seen_accepted)
    for i, t in stale:
        problems.append(f"data/curated/wlm_mismatch_accepted.json: #{i} {t} no longer differs, remove the entry")
    print(f"wlm: {len(used)} files used, {sum(1 for t in used if cache.get(t))} carry a WLM id, {len(seen_accepted)} mismatches accepted")
    return problems


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    if "--wlm" in args:
        problems = wlm_check("--online" in args)
        if problems:
            print(f"FAIL: {len(problems)} problem(s):")
            for p in problems:
                print(" -", p)
            sys.exit(1)
        print("check_new_photos --wlm: OK")
        return
    online = "--online" in args
    ref = "HEAD"
    if "--ref" in args:
        ref = args[args.index("--ref") + 1]

    cur = json.loads((ROOT / "site/data/photos.json").read_text(encoding="utf-8"))
    try:
        old = json.loads(subprocess.check_output(["git", "show", f"{ref}:site/data/photos.json"], cwd=ROOT).decode("utf-8"))
    except subprocess.CalledProcessError:
        old = {}

    added = {k: v for k, v in cur.items() if k not in old}
    print(f"New photos vs {ref}: {len(added)}")
    problems = []
    warnings = []
    for k, v in sorted(added.items()):
        auth = str(v.get("author") or "")
        lic = str(v.get("license") or "")
        lic_url = str(v.get("license_url") or "")
        thumb = str(v.get("thumb") or "")
        page = str(v.get("page") or "")
        if "\n" in auth or "\r" in auth or "Unknown authorUnknown author" in auth:
            problems.append(f"{k}: dirty author ({auth!r})")
        if any(re.search(r"[?&]utm_(?:source|medium|campaign|content)=", u, re.I) for u in (thumb, page)):
            problems.append(f"{k}: utm_ tracking param in URL")
        if any(re.search(r"\.svg(?:$|[/?#])", u, re.I) for u in (thumb, page)):
            problems.append(f"{k}: SVG URL is not allowed")
        if re.search(r"(?:^|[^a-z])(logo|icon|panoramio)(?:[^a-z]|$)|\.png$", k, re.I):
            warnings.append(f"{k}: review manually (logo/icon/panoramio/png)")
        if lic.startswith("CC ") and not lic_url:
            problems.append(f"{k}: CC license '{lic}' without license_url")
        if online and thumb:
            try:
                st, ct = head_check(thumb)
                if st != 200 or not ct.startswith("image/") or ct == "image/svg+xml":
                    problems.append(f"{k}: thumb HTTP {st} ({ct})")
            except Exception as e:
                problems.append(f"{k}: thumb fetch error ({e})")

    for w in warnings:
        print("WARN:", w)
    if problems:
        print(f"FAIL: {len(problems)} problem(s):")
        for p in problems:
            print(" -", p)
        sys.exit(1)
    print("check_new_photos: OK")


if __name__ == "__main__":
    main()
