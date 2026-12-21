#!/usr/bin/env python3
"""Deterministic term check of the night ru/en candidates against the Georgian original (no model).
Georgian terms are only SEARCHED in `ka`, never written for display. Flags rows whose best text lacks the required term.
Usage: python -P tools/ruen_term_check.py   -> work/research/results/ruen_flagged_20261218.json
"""
import json, os, re, sys
sys.stdout.reconfigure(encoding="utf-8")
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(R, "work/research/results")
cur = json.load(open(os.path.join(R, "site/data/monuments_desc.json"), encoding="utf-8"))
J = [json.loads(l) for l in open(os.path.join(RES, "ruen_judge_20261218.jsonl"), encoding="utf-8")]
S1 = [json.loads(l) for l in open(os.path.join(RES, "ruen_night_20261218.jsonl"), encoding="utf-8")]
RULES = {  # name: (ka regex, en regex, ru regex)
    "unplastered": (r"შეულესავ(?!თ)|გაულესავ(?!თ)", r"unplaster|not plaster|without plaster|bare|unrendered|raw brick|no plaster",
                    r"не оштукатур|без штукатур|неоштукатур|без отделки|оголённ|оголенн|голый кирпич"),
    "unpainted": (r"შეუღებავ(?!თ)", r"unpaint|not painted|without paint|no paint|unfinished", r"не окраш|не покраш|без окраск|без покраск|неокраш|непокраш"),
    "civil": (r"სახეობა არის სამოქალაქო", r"\bcivil|\bcivic", r"гражданск"),
}
NUM = {"ერთი": (1, "one", "один|одн"), "ორი": (2, "two", "два|две|двух|двое|двумя"), "სამი": (3, "three", "три|трех|трёх"),
       "ოთხი": (4, "four", "четыр"), "ხუთი": (5, "five", "пят"), "ექვსი": (6, "six", "шест"), "შვიდი": (7, "seven", "сем"),
       "რვა": (8, "eight", "восем|восьм"), "ცხრა": (9, "nine", "девят"), "ათი": (10, "ten", "десят"),
       "თერთმეტი": (11, "eleven", "одиннадцат"), "თორმეტი": (12, "twelve", "двенадцат"), "ცამეტი": (13, "thirteen", "тринадцат"),
       "თოთხმეტი": (14, "fourteen", "четырнадцат"), "თხუთმეტი": (15, "fifteen", "пятнадцат"), "თექვსმეტი": (16, "sixteen", "шестнадцат"),
       "ჩვიდმეტი": (17, "seventeen", "семнадцат"), "თვრამეტი": (18, "eighteen", "восемнадцат"), "ცხრამეტი": (19, "nineteen", "девятнадцат"),
       "ოცი": (20, "twenty", "двадцат")}
flag = {}
def add(i, l, why): flag.setdefault((i, l), []).append(why)
best = {(r["id"], r["lang"]): r for r in J}
for (i, l), r in best.items():
    ka, t = cur[i]["ka"], r["best"]
    for name, (k, en, ru) in RULES.items():
        if re.search(k, ka) and not re.search(en if l == "en" else ru, t, re.I): add(i, l, name)
    for w, (n, en, ru) in NUM.items():
        if n < 4: continue  # 1-3 give false hits (one of / at first glance / inflected forms)
        if re.search(r"(?<![Ⴀ-ჿ])" + w + r"(?![Ⴀ-ჿ])", ka):
            if not re.search(rf"\b{n}\b|\b{en}\b" if l == "en" else rf"\b{n}\b|{ru}", t, re.I): add(i, l, "number:" + w)
    if r["best_from"] in ("tg-unjudged",) or r["verdict"] is None: add(i, l, "unjudged")
    if r["best_from"] == "disputed": add(i, l, "disputed")
have = set(best)
for r in S1:
    if not r.get("text") and (r["id"], r["lang"]) not in have and cur.get(r["id"], {}).get("ka"): add(r["id"], r["lang"], "no-translation")
out = [{"id": i, "lang": l, "why": w} for (i, l), w in sorted(flag.items())]
json.dump(out, open(os.path.join(RES, "ruen_flagged_20261218.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
import collections
c = collections.Counter(x for w in flag.values() for x in w if not x.startswith("number"))
print("flagged rows", len(flag), dict(c), "number:", sum(1 for w in flag.values() for x in w if x.startswith("number")))
print("without disputed/no-translation:", sum(1 for w in flag.values() if set(w) - {"disputed", "no-translation"}))
