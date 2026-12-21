#!/usr/bin/env python3
"""Rule-based repair of the best ru/en candidates for the systematic term errors (no model).
Fixes only when the Georgian original has the term and NOT its opposite (plastered/painted), else leaves it for a manual look.
Output: work/research/results/ruen_fixed_20261218.jsonl {id, lang, text, fixed_by}; run ruen_term_check logic again afterwards.
"""
import json, os, re, sys
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(R, "work/research/results")
cur = json.load(open(os.path.join(R, "site/data/monuments_desc.json"), encoding="utf-8"))
J = {(r["id"], r["lang"]): r for r in map(json.loads, open(os.path.join(RES, "ruen_judge_20261218.jsonl"), encoding="utf-8"))}

def unplaster(t, l):
    if l == "en":
        t = re.sub(r"\b(?:has been|has|is|was)\s+(?:plastered|rendered)\b", "is unplastered", t)
        t = re.sub(r"(?<![Uu]n)\b(?:plastered|rendered)\b", "unplastered", t)
        return re.sub(r"\ba unplastered", "an unplastered", t)
    t = re.sub(r"(?<![Нн]е )\bоштукатурен([оаы]?)\b", lambda m: "не оштукатурен" + m.group(1), t)
    return re.sub(r"\bбыл[оаи]? не оштукатурен", "не оштукатурен", t)

def unpaint(t, l):
    if l == "en":
        t = re.sub(r"\b(?:has been|has|is|was)\s+painted\b", "is unpainted", t)
        return re.sub(r"(?<![Uu]n)\bpainted\b", "unpainted", t)
    return re.sub(r"(?<![Нн]е )\b(?:окрашен|покрашен)([оаы]?)\b", lambda m: "не окрашен" + m.group(1), t)

def civil(t, l):
    if l == "en":
        return re.sub(r"(?i)(type[^.]{0,30}?(?:is|:)\s*)(?:residential|civic|domestic)", r"\1civil", t)
    return re.sub(r"(?i)(Тип здания\s*[:–—-]\s*)(?:жил[а-я]+|гражданск[а-я]+)", r"\1гражданское", t)

# --- phrasebook for the register's formula sentence "building is plastered, painted, faced with brick ..." ---
TOK = {"შელესილია": "pl", "შეულესავია": "unpl", "შეღებილია": "pt", "შეუღებავია": "unpt", "აქვს დეკორატიული ნაძერწობა": "mould",
       "აქვს დეკორატიული შელესვა": "dpl", "მოპირკეთებულია აგურით": "brick", "აქვს ხის მოპირკეთება": "wood"}
KW = re.compile(r"(?i)plaster|render|paint|штукатур|окраш|покраш|unadorned|smooth|не имеет отдел")

def formula(ka):
    """Returns the set of tokens of the first all-known formula sentence of `ka`, or None."""
    for sent in re.split(r"(?<=\.)\s+", ka):
        m = re.match(r"შენობას? (.+)\.$", sent.strip())
        if not m: continue
        toks = [x.strip() for x in m.group(1).split(",")]
        if toks and all(x in TOK for x in toks) and any(TOK[x] in ("pl", "unpl", "pt", "unpt") for x in toks):
            return {TOK[x] for x in toks}
    return None

def join_and(a, conj):
    return a[0] if len(a) == 1 else ", ".join(a[:-1]) + f" {conj} " + a[-1]

def compose(t, l):
    adj, have = [], []
    pl = ("both" if {"pl", "unpl"} <= t else "pl" if "pl" in t else "unpl" if "unpl" in t else None)
    pt = ("both" if {"pt", "unpt"} <= t else "pt" if "pt" in t else "unpt" if "unpt" in t else None)
    E = l == "en"
    if pl: adj.append({"both": "partly plastered, partly unplastered" if E else "частично оштукатурено, частично не оштукатурено",
                       "pl": "plastered" if E else "оштукатурено", "unpl": "unplastered" if E else "не оштукатурено"}[pl])
    if "brick" in t: adj.append("faced with brick" if E else "облицовано кирпичом")
    if pt: adj.append({"both": "partly painted, partly unpainted" if E else "частично окрашено, частично не окрашено",
                       "pt": "painted" if E else "окрашено", "unpt": "unpainted" if E else "не окрашено"}[pt])
    if "mould" in t: have.append("decorative moulding" if E else "декоративную лепнину")
    if "dpl" in t: have.append("decorative plasterwork" if E else "декоративную штукатурку")
    if "wood" in t: have.append("wooden cladding" if E else "деревянную облицовку")
    conj = "and" if E else "и"
    if E: return "The building is " + join_and(adj, conj) + ("; it has " + join_and(have, conj) if have else "") + "."
    return "Здание " + join_and(adj, conj) + ("; имеет " + join_and(have, conj) if have else "") + "."

def replace_state_sentence(text, new):
    S = re.split(r"(?<=[.!?])\s+", text.strip())
    idx = [i for i, x in enumerate(S) if KW.search(x) and len(x) < 160]
    if not idx:
        j = next((i for i, x in enumerate(S) if re.search(r"(?i)brick|кирпич|material|материал", x)), len(S) - 1)
        S.insert(j + 1, new); return " ".join(S)
    a = idx[0]; b = a
    while b + 1 < len(S) and (b + 1) in idx and b - a < 1: b += 1
    S[a:b + 1] = [new]
    return " ".join(S)

ECHO = re.compile(r"(?is)^\s*(?:you are a professional georgian.*?)?(?:please\s+)?translate the following[^:\n]*:\s*")

if __name__ == "__main__":
    import ruen_term_check as C   # builds ruen_flagged_20261218.json too
    flagged = {(f["id"], f["lang"]): f["why"] for f in json.load(open(os.path.join(RES, "ruen_flagged_20261218.json"), encoding="utf-8"))}
    out = []; left = []
    for k, why in flagged.items():
        if k not in J: continue
        i, l = k; ka = cur[i]["ka"]; t = J[k]["best"]; by = []
        both_pl = re.search(r"შელეს|ნალეს|ლესვ|შელესილ", ka); both_pt = re.search(r"შეღებილ|შეფერილ|შეღებვ|ღებვა", ka)
        if "unplastered" in why and not both_pl:
            n = unplaster(t, l); by += ["unplastered"] if n != t else []; t = n
        if "unpainted" in why and not both_pt:
            n = unpaint(t, l); by += ["unpainted"] if n != t else []; t = n
        if "civil" in why:
            n = civil(t, l); by += ["civil"] if n != t else []; t = n
        t0 = ECHO.sub("", t)
        if t0 != t: t = t0; by += ["echo"]
        fm = formula(ka)
        if fm and ("unplastered" in why or "unpainted" in why):
            n = replace_state_sentence(t, compose(fm, l)); by += ["phrasebook"] if n != t else []; t = n
        if by: out.append({"id": i, "lang": l, "text": t, "fixed_by": "term-rule:" + "+".join(by)})
    with open(os.path.join(RES, "ruen_fixed_20261218.jsonl"), "w", encoding="utf-8") as f:
        for r in out: f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print("rule-fixed rows", len(out))
