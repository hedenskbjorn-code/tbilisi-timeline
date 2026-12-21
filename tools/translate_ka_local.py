"""ru -> ka candidates for register cards whose passport has no real text (the 84 cards that keep an old rewrite in `ka`).

Local model translategemma-12b-it (llama.cpp, its own server, stopped at the end by its own PID). Writes ONLY a candidates file;
it never touches site/ or the DB. Every row is marked needs_review: a Georgian text made from ru is a calque risk (ADR 0007).
Usage: python -P tools/translate_ka_local.py --ids-file F --out work/research/results/ka84_local_candidates_20261218.jsonl
"""
import argparse, json, os, re, subprocess, sys, time, urllib.request
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRV = r"C:\LLM\llama.cpp\llama-server.exe"
MODEL = r"C:\LLM\translategemma-12b-it\translategemma-12b-it.Q6_K.gguf"
GEMMA4 = r"C:\LLM\gemma-4-26B-A4B-it\gemma-4-26B-A4B-it-UD-IQ4_XS.gguf"
PORT = 18083
MODEL_KIND = "translategemma"
TEMPS = (0.1, 0.3, 0.5)
URL = f"http://127.0.0.1:{PORT}"
GEO = re.compile(r"[\u10A0-\u10FF]")
CYR = re.compile(r"[\u0400-\u04FF]")

def healthy():
    try: return json.load(urllib.request.urlopen(URL + "/health", timeout=3)).get("status") == "ok"
    except Exception: return False

SYS4 = ("You translate short texts about Tbilisi heritage buildings from Russian into Georgian (ka). Write natural, correct Georgian "
        "as in an official register: street = ქუჩა (abbr. ქ.), avenue = გამზირი (never პროსპექტი), square = მოედანი, dead end = ჩიხი, "
        "lost building = დაკარგული, monument = ძეგლი, church = ეკლესია/ტაძარი, tower = კოშკი, grave = საფლავი, century = ს. (XIX ს.). Keep every name, number and fact; add nothing; do not call a building a "
        "monument unless the Russian says so. Street and person names take their normal Georgian spelling. "
        "Output only the Georgian text, no comments, no Russian, no Latin letters (except none), no explanations.")

def ask(ru, temp):
    if MODEL_KIND == "gemma4":
        body = json.dumps({"messages": [{"role": "system", "content": SYS4}, {"role": "user", "content": ru}],
                           "temperature": temp, "top_p": 0.9, "max_tokens": 600}).encode()
        req = urllib.request.Request(URL + "/v1/chat/completions", body, {"Content-Type": "application/json"})
        return json.load(urllib.request.urlopen(req, timeout=240))["choices"][0]["message"]["content"].strip()
    msg = ("You are a professional Russian (ru) to Georgian (ka) translator. Your goal is to accurately convey the meaning and "
           "nuances of the original Russian text while adhering to Georgian grammar, vocabulary, and cultural sensitivities.\n"
           "Produce only the Georgian translation, without any additional explanations or commentary. "
           "Please translate the following Russian text into Georgian:\n\n\n" + ru)
    body = json.dumps({"messages": [{"role": "user", "content": msg}], "temperature": temp, "top_p": 0.9, "max_tokens": 600}).encode()
    req = urllib.request.Request(URL + "/v1/chat/completions", body, {"Content-Type": "application/json"})
    out = json.load(urllib.request.urlopen(req, timeout=240))["choices"][0]["message"]["content"].strip()
    m = list(re.finditer(r"(?:Georgian|ქართულად):\s*", out))
    return out[m[-1].end():].strip() if m and re.search(r"\((?:ru|ka)\)", out) else out

def check(ru, ka):
    p = []
    if not GEO.search(ka): p.append("no Georgian")
    if CYR.search(re.sub(r"\b[А-ЯA-Z]\b", "", ka)): p.append("Cyrillic left")
    if re.search(r"[A-Za-z]{4,}", ka): p.append("Latin left")
    if [c for c in ka if c.isalpha() and not GEO.match(c) and c not in "IVXLC"]: p.append("foreign letters")
    nums = lambda s: sorted(re.findall(r"\d{3,}", s))
    if nums(ru) != nums(ka): p.append("numbers differ")
    if not 0.5 <= len(ka) / max(1, len(ru)) <= 1.6: p.append("length ratio")
    return p

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--ids-file", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="translategemma", choices=["translategemma", "gemma4"]); ap.add_argument("--retry", action="store_true"); a = ap.parse_args()
    global MODEL_KIND, TEMPS
    if a.retry: TEMPS = (0.2, 0.4, 0.6, 0.8, 1.0, 0.3, 0.5, 0.7)
    MODEL_KIND = a.model
    model = GEMMA4 if a.model == "gemma4" else MODEL
    ids = json.load(open(a.ids_file)); desc = json.load(open(os.path.join(R, "site/data/monuments_desc.json"), encoding="utf-8"))
    out = os.path.join(R, a.out); done = set()
    if os.path.exists(out): done = {json.loads(l)["id"] for l in open(out, encoding="utf-8")}
    env = dict(os.environ, GGML_CUDA_DISABLE_GRAPHS="1")
    lf = open(os.path.join(R, "work/research/results/ka84_local_llama.log"), "ab")
    p = subprocess.Popen([SRV, "-m", model, "--host", "127.0.0.1", "--port", str(PORT), "-c", "2560", "-np", "1", "-ngl", "99",
                          "--reasoning-budget", "0"], env=env, stdout=lf, stderr=lf, creationflags=0x00000200)
    print("server pid", p.pid, flush=True)
    try:
        for _ in range(180):
            if healthy(): break
            if p.poll() is not None: sys.exit("server died")
            time.sleep(2)
        else: sys.exit("server not healthy")
        for k in ids:
            if k in done: continue
            ru = desc[k]["ru"]; best = None
            for t in TEMPS:
                try: ka = ask(ru, t)
                except Exception as e: ka = ""; print("request failed", e, flush=True)
                pr = check(ru, ka)
                if best is None or len(pr) < len(best[1]): best = (ka, pr)
                if not pr: break
            row = {"id": k, "ka_new": best[0], "problems": best[1], "ka_old": desc[k].get("ka"), "src_ru": ru,
                   "author": ("gemma-4-26B-A4B-it" if MODEL_KIND == "gemma4" else "translategemma-12b-it") + " (ru->ka)", "needs_review": True}
            open(out, "a", encoding="utf-8").write(json.dumps(row, ensure_ascii=False) + "\n")
            print(k, best[1], flush=True)
    finally:
        p.terminate()
        try: p.wait(20)
        except Exception: p.kill()
        print("server stopped pid", p.pid, flush=True)

if __name__ == "__main__":
    main()
