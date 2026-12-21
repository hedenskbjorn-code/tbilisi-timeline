#!/usr/bin/env python3
"""Stage 2: Gemma 4 re-checks stage-1 translations (ka -> ru/en) against the Georgian original.

Input : site/data/monuments_desc.json (`ka`), work/research/results/ruen_night_20261218.jsonl (stage 1).
Output: work/research/results/ruen_judge_20261218.jsonl  one row per (id, lang):
        {id, lang, verdict ok|minor|major, issues[], tg, corrected, best, best_from}
        `best` = the text proposed for the database (tg when ok/minor, corrected when major and it passes the checks).
Never writes site/ or the DB. Server is started/watched here (own PID only), port 18082.
"""
import argparse, json, os, re, subprocess, sys, threading, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import night_translate_ruen as s1

R = s1.R
IN = s1.OUT
OUT = os.path.join(R, "work/research/results/ruen_judge_20261218.jsonl")
MODEL = r"C:\LLM\gemma-4-26B-A4B-it\gemma-4-26B-A4B-it-UD-IQ4_XS.gguf"
PORT = 18082
URL = f"http://127.0.0.1:{PORT}"
s1.PORT, s1.URL, s1.model_path = PORT, URL, MODEL
LANGN = {"ru": "Russian", "en": "English"}
PROMPT = """You are a meticulous reviewer of translations of Georgian architectural heritage register texts.
Compare the {L} TRANSLATION with the GEORGIAN ORIGINAL sentence by sentence.
Check: wrong words (e.g. materials, building parts, plaster vs tiles), invented or dropped facts, wrong names (street names must be the standard {L} form of the Georgian name), untranslated or made-up transliterated common nouns, wrong numbers/dates, broken grammar, sentence fragments.
Reply with ONE JSON object only: {{"verdict":"ok"|"minor"|"major","issues":["short description", ...],"corrected":"full corrected {L} text"}}.
verdict "ok" = faithful and fluent (issues empty, corrected equals the translation); "minor" = only style/grammar slips; "major" = at least one meaning error. "corrected" must always be the complete final text (fix errors, keep what is right, add nothing that is not in the original).

GEORGIAN ORIGINAL:
{KA}

{L} TRANSLATION:
{TR}"""
lock = threading.RLock()
ARB = """You compare two {L} translations of a Georgian architectural heritage register text.
Decide which translation is more faithful to the GEORGIAN ORIGINAL (correct meaning of every word, materials, building parts, names, numbers, nothing invented or dropped) and fluent.
Reply with ONE JSON object only: {{"better":"A"|"B"|"same"}}.

GEORGIAN ORIGINAL:
{KA}

TRANSLATION A:
{A}

TRANSLATION B:
{B}"""

def arb(ka, a, b, lang, threads):
    body = json.dumps({"messages": [{"role": "user", "content": ARB.format(L=LANGN[lang], KA=ka, A=a, B=b)}],
                       "temperature": 0.0, "max_tokens": 60, "response_format": {"type": "json_object"}}).encode()
    gen = s1.srv["gen"]
    try:
        req = urllib.request.Request(URL + "/v1/chat/completions", body, {"Content-Type": "application/json"})
        t = json.load(urllib.request.urlopen(req, timeout=300))["choices"][0]["message"]["content"]
        v = json.loads(t[t.find("{"):t.rfind("}") + 1]).get("better")
        return v if v in ("A", "B", "same") else None
    except Exception as e:
        s1.log("arbiter request failed", type(e).__name__, str(e)[:80])
        s1.ensure_server(threads, gen)
        return None


def ask(ka, tr, lang, threads):
    body = json.dumps({"messages": [{"role": "user", "content": PROMPT.format(L=LANGN[lang], KA=ka, TR=tr)}],
                       "temperature": 0.1, "max_tokens": 900, "response_format": {"type": "json_object"}}).encode()
    gen = s1.srv["gen"]
    try:
        req = urllib.request.Request(URL + "/v1/chat/completions", body, {"Content-Type": "application/json"})
        t = json.load(urllib.request.urlopen(req, timeout=300))["choices"][0]["message"]["content"]
        j = json.loads(t[t.find("{"):t.rfind("}") + 1])
        if j.get("verdict") in ("ok", "minor", "major") and isinstance(j.get("corrected"), str):
            return j
    except Exception as e:
        s1.log("judge request failed", type(e).__name__, str(e)[:80])
        s1.ensure_server(threads, gen)
    return None

def work(job, threads, done):
    k, ka, lang, tr = job
    rec = {"id": k, "lang": lang, "tg": tr, "verdict": None, "issues": [], "corrected": None, "best": tr, "best_from": "tg"}
    for _ in range(3):
        j = ask(ka, tr, lang, threads)
        if j:
            rec["verdict"], rec["issues"], rec["corrected"] = j["verdict"], [str(x) for x in j.get("issues", [])][:8], j["corrected"].strip()
            break
    if rec["verdict"] == "major" and rec["corrected"] and not s1.check(ka, rec["corrected"], lang) and rec["corrected"] != tr:
        v1 = arb(ka, tr, rec["corrected"], lang, threads)   # A = translategemma, B = gemma4 correction
        v2 = arb(ka, rec["corrected"], tr, lang, threads)   # swapped order against position bias
        rec["votes"] = [v1, v2]
        if v1 == "B" and v2 == "A":
            rec["best"], rec["best_from"] = rec["corrected"], "gemma4"
        elif v1 == "A" and v2 == "B":
            rec["best_from"] = "tg"
        else:
            rec["best_from"] = "disputed"   # keeps tg text; needs a human/Claude look
    elif rec["verdict"] == "major":
        rec["best_from"] = "disputed"
    elif rec["verdict"] is None:
        rec["best_from"] = "tg-unjudged"
    with lock:
        open(OUT, "a", encoding="utf-8").write(json.dumps(rec, ensure_ascii=False) + "\n")
        done[0] += 1
        if done[0] % 25 == 0: s1.log("judged", done[0], "of", done[1])

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--threads", type=int, default=2)
    ap.add_argument("--ids"); ap.add_argument("--out"); ap.add_argument("--in", dest="inp"); ap.add_argument("--wait-stage1", action="store_true")
    a = ap.parse_args()
    global OUT, IN
    if a.inp: IN = os.path.join(R, a.inp)
    if a.out: OUT = os.path.join(R, a.out)
    s1.LOG = os.path.join(R, "work/research/results/ruen_judge_20261218.log")
    if a.wait_stage1:  # start only after stage 1 has stopped its server (VRAM)
        while True:
            t = open(s1.OUT.replace(".jsonl", ".log"), encoding="utf-8").read() if os.path.exists(s1.OUT.replace(".jsonl", ".log")) else ""
            if "server stopped pid" in t.split("model translategemma cards 1254")[-1]: break
            time.sleep(60)
    cur = json.load(open(os.path.join(R, "site/data/monuments_desc.json"), encoding="utf-8"))
    tg = {}
    for l in open(IN, encoding="utf-8"):
        r = json.loads(l)
        if r.get("text"): tg[(r["id"], r["lang"])] = r["text"]
    have = set()
    if os.path.exists(OUT):
        for l in open(OUT, encoding="utf-8"):
            r = json.loads(l)
            if r.get("verdict"): have.add((r["id"], r["lang"]))
    want = set(a.ids.split(",")) if a.ids else None
    jobs = [(k, cur[k]["ka"], l, t) for (k, l), t in sorted(tg.items()) if (k, l) not in have and (not want or k in want)]
    s1.log("judge: model gemma4-26B-A4B jobs", len(jobs), "threads", a.threads)
    s1.model_path = MODEL
    if not s1.healthy() and not s1.start_server(a.threads):
        s1.log("server did not start"); sys.exit(2)
    done = [0, len(jobs)]
    with ThreadPoolExecutor(a.threads) as ex:
        list(ex.map(lambda j: work(j, a.threads, done), jobs))
    s1.log("judge finished", done[0])
    p = s1.srv["p"]
    if p is not None and p.poll() is None:
        p.terminate(); s1.log("server stopped pid", p.pid)

if __name__ == "__main__":
    main()
