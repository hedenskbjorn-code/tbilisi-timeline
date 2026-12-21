#!/usr/bin/env python3
"""Night re-translation of register cards ka -> ru/en with a local llama-server.

Input : site/data/monuments_desc.json (card `ka` = verbatim register passport).
Output: work/research/results/ruen_night_20261218.jsonl (resumable). Never writes site/.
Server: started and watched by this script (only its own PID is ever stopped).
Usage : python -P tools/night_translate_ruen.py [--model PATH] [--ids 4094,4302] [--limit N] [--threads 2]
"""
import argparse, json, os, re, subprocess, sys, threading, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(R, "work/research/results/ruen_night_20261218.jsonl")
LOG = os.path.join(R, "work/research/results/ruen_night_20261218.log")
SRV = r"C:\LLM\llama.cpp\llama-server.exe"
MODELS = {"translategemma": r"C:\LLM\translategemma-12b-it\translategemma-12b-it.Q6_K.gguf",
          "gemma12": r"C:\LLM\gemma-4-12b-it\gemma-4-12b-it-UD-Q6_K_XL.gguf"}
PORT = 18081
URL = f"http://127.0.0.1:{PORT}"
LANG = {"ru": "Russian", "en": "English"}
GLOSS = ("Terms: აივანი/აივნიანი = balcony/with a balcony; გაულესავი = unplastered; თაღი = arch; "
         "თაღედი = arcaded; ტალანი = corridor/passage; ფასადი = facade; ეზო = courtyard; "
         "სამსართულიანი = three-storey; ქვითკირი = rubble masonry; აგური = brick; ქუჩა = street; "
         "გამზირი = avenue; ჩიხი = dead-end street; ჟურული/აჟურული = openwork; საცხოვრებელი სახლი = residential house; "
         "ფრთა = wing; ბანი = flat roof; ბრტყელბანიანი = flat-roofed.")
SYS = ("You are a professional translator of Georgian architectural heritage register texts. "
       "Translate the Georgian text into {L}. Rules: translate every Georgian word by meaning; never leave a Georgian "
       "common noun as a made-up transliterated word; transliterate only personal and place names (street names in the "
       "standard {L} form, e.g. Amaghlebis street / улица Амаглебис); keep all numbers and dates exactly; add nothing, "
       "omit nothing; fluent grammatical text. Output only the translation, no notes. " + GLOSS)
GEO = re.compile(r"[\u10A0-\u10FF]")
CYR = re.compile(r"[\u0400-\u04FF]")
LAT = re.compile(r"[A-Za-z]")
lock = threading.RLock()
srv = {"p": None, "gen": 0}
restart_lock = threading.Lock()
model_path = MODELS["translategemma"]
model_name = "translategemma"

def log(*a):
    s = time.strftime("%H:%M:%S ") + " ".join(str(x) for x in a)
    with lock:
        print(s, flush=True)
        open(LOG, "a", encoding="utf-8").write(s + "\n")

def healthy():
    try:
        return json.load(urllib.request.urlopen(URL + "/health", timeout=3)).get("status") == "ok"
    except Exception:
        return False

def start_server(threads):
    env = dict(os.environ, GGML_CUDA_DISABLE_GRAPHS="1")
    lf = open(os.path.join(R, "work/research/results/ruen_night_llama.log"), "ab")
    srv["p"] = subprocess.Popen([SRV, "-m", model_path, "--host", "127.0.0.1", "--port", str(PORT), "-c", str(2560 * threads),
                                 "-np", str(threads), "-ngl", "99", "--reasoning-budget", "0"],
                                env=env, stdout=lf, stderr=lf, creationflags=0x00000200)
    srv["gen"] += 1
    log("server started pid", srv["p"].pid, "gen", srv["gen"])
    for _ in range(180):
        if healthy():
            return True
        if srv["p"].poll() is not None:
            return False
        time.sleep(2)
    return False

def ensure_server(threads, seen_gen):
    with restart_lock:
        if srv["gen"] != seen_gen and healthy():
            return
        if healthy():
            return
        for _ in range(3):
            p = srv["p"]
            if p is not None and p.poll() is None:
                p.terminate()
                try: p.wait(15)
                except Exception: p.kill()
            time.sleep(5)
            if start_server(threads):
                return
        log("server cannot be restarted"); os._exit(3)

def clean(out):
    """translategemma sometimes echoes its instruction before the translation: keep only the text after it."""
    if re.search(r"\((?:ka|ru|en)\)", out):
        m = list(re.finditer(r"(?:\u044f\u0437\u044b\u043a|English|Russian):\s*", out))
        if m: out = out[m[-1].end():].strip()
    return out

def ask(ka, lang, threads, temp=0.1):
    if model_name == "translategemma":  # model-card prompt format; it ignores system prompts and echoes them
        L, c = LANG[lang], {"ru": "ru", "en": "en"}[lang]
        msgs = [{"role": "user", "content": f"You are a professional Georgian (ka) to {L} ({c}) translator. Your goal is to "
                 f"accurately convey the meaning and nuances of the original Georgian text while adhering to {L} grammar, "
                 f"vocabulary, and cultural sensitivities.\nProduce only the {L} translation, without any additional "
                 f"explanations or commentary. Please translate the following Georgian text into {L}:\n\n\n{ka}"}]
    else:
        msgs = [{"role": "system", "content": SYS.format(L=LANG[lang])}, {"role": "user", "content": ka}]
    body = json.dumps({"messages": msgs,
                       "temperature": temp, "top_p": 0.9, "max_tokens": 700}).encode()
    gen = srv["gen"]
    try:
        req = urllib.request.Request(URL + "/v1/chat/completions", body, {"Content-Type": "application/json"})
        j = json.load(urllib.request.urlopen(req, timeout=240))
        return clean(j["choices"][0]["message"]["content"].strip())
    except Exception as e:
        log("request failed", type(e).__name__, str(e)[:80])
        ensure_server(threads, gen)
        return None

def check(ka, out, lang):
    if not out: return "empty"
    if GEO.search(out): return "georgian letters"
    if "```" in out or out.lstrip().startswith(("{", "[")) or re.match(r"(?i)\s*(translation|here)", out): return "wrapper"
    if lang == "en" and CYR.search(re.sub(r"(?<![\u0400-\u04FF])[\u0410-\u042F\u0401](?![\u0400-\u04FF])", "", out)): return "cyrillic in en"  # lone plan letters (\u041f, \u0413) are fine
    if lang == "ru" and not CYR.search(out): return "no cyrillic"
    if lang == "ru" and len(LAT.findall(re.sub(r"\b[IVXLC]+\b", "", out))) > 3: return "latin in ru"  # roman numerals are fine
    r = len(out) / max(1, len(ka))
    if not 0.7 <= r <= 2.6: return f"len ratio {r:.2f}"
    rom = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}
    def rv(t):
        v = [rom[c] for c in t]
        return sum(-x if i + 1 < len(v) and x < v[i + 1] else x for i, x in enumerate(v))
    kd = set(re.findall(r"\d+", ka)); od = set(re.findall(r"\d+", out))
    allowed = kd | {str(rv(t)) for t in re.findall(r"\b[IVXLC]+\b", ka)} | {str(i) for i in range(1, 11)}
    big = {d for d in kd if len(d) > 2 or int(d) > 10}  # small numbers may be written as words
    if not big <= od or not od <= allowed: return "numbers differ"
    return None

def work(job, threads, done):
    k, ka, lang = job
    last = "?"
    for i, t in enumerate((0.1, 0.3, 0.5)):
        out = ask(ka, lang, threads, t)
        why = check(ka, out, lang)
        if not why:
            rec = {"id": k, "lang": lang, "text": out}
            break
        last = why
    else:
        rec = {"id": k, "lang": lang, "text": None, "failed": last}
    with lock:
        open(OUT, "a", encoding="utf-8").write(json.dumps(rec, ensure_ascii=False) + "\n")
        done[0] += 1
        if done[0] % 25 == 0: log("done", done[0], "of", done[1])

def main():
    global model_path, model_name
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="translategemma", choices=list(MODELS))
    ap.add_argument("--ids"); ap.add_argument("--limit", type=int); ap.add_argument("--threads", type=int, default=2)
    ap.add_argument("--out"); a = ap.parse_args()
    model_path = MODELS[a.model]; model_name = a.model
    global OUT
    if a.out: OUT = os.path.join(R, a.out)
    cur = json.load(open(os.path.join(R, "site/data/monuments_desc.json"), encoding="utf-8"))
    old = json.loads(subprocess.run(["git", "show", "HEAD:site/data/monuments_desc.json"], capture_output=True,
                                    text=True, encoding="utf-8", cwd=R).stdout)
    ids = a.ids.split(",") if a.ids else sorted(k for k in cur if k in old and (cur[k].get("ru") != old[k].get("ru") or cur[k].get("en") != old[k].get("en")))
    if a.limit: ids = ids[:a.limit]
    have = set()
    if os.path.exists(OUT):
        for l in open(OUT, encoding="utf-8"):
            r = json.loads(l)
            if r.get("text"): have.add((r["id"], r["lang"]))
    jobs = [(k, cur[k]["ka"], l) for k in ids for l in ("ru", "en") if (k, l) not in have and cur[k].get("ka")]
    failed_before = set()
    if os.path.exists(OUT):
        for l in open(OUT, encoding="utf-8"):
            r = json.loads(l)
            if not r.get("text"): failed_before.add((r["id"], r["lang"]))
    jobs.sort(key=lambda j: (j[0], j[2]) in failed_before)  # stable: hard cases go last
    log("model", a.model, "cards", len(ids), "jobs", len(jobs), "threads", a.threads)
    if not healthy() and not start_server(a.threads):
        log("server did not start"); sys.exit(2)
    done = [0, len(jobs)]
    with ThreadPoolExecutor(a.threads) as ex:
        list(ex.map(lambda j: work(j, a.threads, done), jobs))
    log("finished", done[0], "jobs")
    p = srv["p"]
    if p is not None and p.poll() is None:
        p.terminate(); log("server stopped pid", p.pid)

if __name__ == "__main__":
    main()
