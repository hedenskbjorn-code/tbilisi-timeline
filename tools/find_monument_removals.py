"""Candidate years of removal of monuments from their Wikipedia articles (read only; changes no data).
For every item of site/data/sculptures.json with a Wikipedia link (field "w": {lang: url}) the wikitext is read (action=raw) and the sentences that have a word of removal
(removed, demolished, dismantled, relocated ...) and a year are collected. The result is a table for a human: work/research/results/monument_removal_candidates_20261218.json.
The source is secondary (Wikipedia); a state source replaces it when one is found. Usage: python -P tools/find_monument_removals.py
"""
import json, os, re, sys, time, urllib.parse, urllib.request

R = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
UA = "tbilisi-timeline-research/1.0 (open-source map project)"
KW = {
    "ru": r"снес[её]н|снесли|снос|демонтир|разруш|уничтож|убра(?:н|ли)|перенес[её]н|вывез|утрачен|не сохранил",
    "en": r"demolish|dismantl|destroy|torn down|taken down|removed|toppled|relocated|was moved|no longer",
    "ka": r"აიღეს|დაანგრი|დემონტაჟ|ჩამოაგდ|ჩამოხსნ|გადაიტან|განადგურ|დაინგრა|აღარ",
}
YEAR = re.compile(r"\b(1[89]\d\d|20[0-2]\d)\b")


def raw(lang, title):
    url = f"https://{lang}.wikipedia.org/w/index.php?title={urllib.parse.quote(title)}&action=raw"
    for a in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=40) as r:
                return r.read().decode("utf-8", "ignore")
        except Exception as e:
            time.sleep(2 * (a + 1))
    return ""


def clean(t):
    t = re.sub(r"<ref[^>]*>.*?</ref>|<ref[^>]*/>", " ", t, flags=re.S)
    t = re.sub(r"\{\{[^{}]*\}\}", " ", t)
    t = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", t)
    t = re.sub(r"'''?|<[^>]+>", "", t)
    return re.sub(r"\s+", " ", t)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    items = json.load(open(os.path.join(R, "site", "data", "sculptures.json"), encoding="utf-8"))["items"]
    out = []
    for n, it in enumerate(items, 1):
        if not it.get("w"):
            continue
        hits = []
        for lang, url in it["w"].items():
            if lang not in KW:
                continue
            m = re.match(r"https://%s\.wikipedia\.org/wiki/(.+)$" % lang, url)
            if not m:
                continue
            title = urllib.parse.unquote(m.group(1)).split("#")[0]
            txt = clean(raw(lang, title))
            for s in re.split(r"(?<=[.!?։។])\s+|\n", txt):
                if re.search(KW[lang], s, re.I) and YEAR.search(s) and len(s) < 600:
                    hits.append({"lang": lang, "s": s.strip()[:320], "years": sorted(set(YEAR.findall(s)))})
            time.sleep(0.25)
        out.append({"id": it["id"], "n": it["n"].get("ru") or it["n"].get("en") or it["n"].get("ka"), "y": it["y"], "y1": it.get("y1"), "w": it["w"], "hits": hits[:6]})
        if n % 40 == 0:
            print(n, "of", len(items), flush=True)
    p = os.path.join(R, "work", "research", "results", "monument_removal_candidates_20261218.json")
    json.dump(out, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("checked", len(out), "| with candidate sentences:", sum(1 for o in out if o["hits"]), "->", p)


if __name__ == "__main__":
    main()
