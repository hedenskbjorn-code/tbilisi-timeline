#!/usr/bin/env python3
"""Supervisor for the night ru/en runs (stage 1 translategemma, stage 2 Gemma 4 judge).

Catches what the workers cannot see themselves: a hung worker (deadlock), a hung server request, a server that
is alive but not producing, a model that degenerates (most rows failing), a worker that died. Reaction: stop only
its own processes (found by script name / llama-server port), restart the worker (all stages are resumable).
After MAX_FAST_RESTARTS restarts without progress it stops and writes ALERT to the status file.
Usage: python -P tools/night_supervisor.py [--dry]   (--dry only prints what it sees)
"""
import argparse, json, os, subprocess, sys, time, urllib.request

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(R, "work/research/results")
LOG = os.path.join(RES, "ruen_supervisor.log")
STATUS = os.path.join(RES, "ruen_supervisor_status.json")
STAGES = [
    {"name": "stage1", "script": "night_translate_ruen.py", "args": ["--threads", "2"], "port": 18081,
     "out": os.path.join(RES, "ruen_night_20261218.jsonl"), "log": os.path.join(RES, "ruen_night_20261218.log"),
     "done": "finished", "total": 2508},
    {"name": "stage2", "script": "night_judge_ruen.py", "args": ["--wait-stage1", "--threads", "2"], "port": 18082,
     "out": os.path.join(RES, "ruen_judge_20261218.jsonl"), "log": os.path.join(RES, "ruen_judge_20261218.log"),
     "done": "judge finished", "total": None},
]
POLL = 60
STALL_MIN = 6          # no new output row for this long while the worker runs a server -> hung
SLOT_STUCK_MIN = 5     # one server slot busy with the same task for this long -> hung request
MAX_FAST_RESTARTS = 5  # restarts without a single new row in between -> give up and alert
FAIL_RATE = 0.7        # share of failed rows among the last 40 -> degenerate model, restart server

def log(*a):
    s = time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(x) for x in a)
    print(s, flush=True)
    open(LOG, "a", encoding="utf-8").write(s + "\n")

def procs():
    ps = ("Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'python.exe','llama-server.exe' } | "
          "Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress")
    out = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, encoding="utf-8").stdout
    j = json.loads(out) if out.strip() else []
    return [j] if isinstance(j, dict) else j

def find(stage, pl):
    w = [p for p in pl if p["Name"] == "python.exe" and stage["script"] in (p["CommandLine"] or "")]
    s = [p for p in pl if p["Name"] == "llama-server.exe" and f"--port {stage['port']}" in (p["CommandLine"] or "")]
    return (w[0]["ProcessId"] if w else None), [p["ProcessId"] for p in s]

def kill(pid):
    subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)

def launch(stage):
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    f = open(os.path.join(RES, f"ruen_{stage['name']}_stdout.txt"), "ab")
    p = subprocess.Popen([sys.executable, "-P", os.path.join(R, "tools", stage["script"])] + stage["args"],
                         cwd=R, env=env, stdout=f, stderr=f, creationflags=0x00000200)
    log(stage["name"], "launched pid", p.pid)

def health(port):
    try:
        return json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=3)).get("status") == "ok"
    except Exception:
        return False

def slot_task(port):
    try:
        sl = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/slots", timeout=3))
        return tuple((s["id"], s.get("id_task")) for s in sl if s.get("is_processing"))
    except Exception:
        return None

def rows(stage, base=0):
    """(row count, mtime, share of failed rows among the last 40 rows written since this worker started; 0 if < 60 new rows)"""
    try:
        L = open(stage["out"], encoding="utf-8").read().splitlines()
    except FileNotFoundError:
        return 0, 0.0, 0.0
    new = L[base:]
    last = new[-40:]
    bad = sum(1 for x in last if '"failed"' in x or '"verdict": null' in x)
    return len(L), os.path.getmtime(stage["out"]), (bad / len(last) if len(new) >= 60 else 0.0)

def finished(stage):
    try:
        t = open(stage["log"], encoding="utf-8").read()
    except FileNotFoundError:
        return False
    tail = t.split("cards 1254")[-1] if stage["name"] == "stage1" else t.split("judge: model")[-1]
    return stage["done"] in tail and "server stopped" in tail

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--dry", action="store_true"); a = ap.parse_args()
    st = {s["name"]: {"restarts_no_progress": 0, "last_rows": -1, "slot": None, "slot_since": time.time(), "started": time.time(), "base": 0, "srv_since": None} for s in STAGES}
    log("supervisor started", "dry" if a.dry else "")
    for s in STAGES: st[s["name"]]["base"] = rows(s)[0]
    while True:
        pl = procs(); report = {}
        for s in STAGES:
            S = st[s["name"]]
            if finished(s):
                report[s["name"]] = "finished"; continue
            wpid, spids = find(s, pl)
            n, mtime, fr = rows(s, S["base"])
            if n != S["last_rows"]:
                S["restarts_no_progress"] = 0 if n > S["last_rows"] else S["restarts_no_progress"]; S["last_rows"] = n
            why = None
            serving = bool(spids) and health(s["port"])
            if wpid is None:
                why = "worker not running"
            elif spids:
                # the stall clock starts when the server first appears: stage 2 waits for stage 1 without a server
                if S["srv_since"] is None: S["srv_since"] = time.time()
                idle = time.time() - max(mtime, S["started"], S["srv_since"])
                if idle > STALL_MIN * 60: why = f"no new row for {idle/60:.0f} min"
                cur = slot_task(s["port"])
                if cur and cur == S["slot"] and time.time() - S["slot_since"] > SLOT_STUCK_MIN * 60: why = "server slot stuck on one task"
                if cur != S["slot"]: S["slot"], S["slot_since"] = cur, time.time()
                if not why and not serving and time.time() - S["started"] > 300: why = "server not healthy"
                if not why and fr > FAIL_RATE: why = f"{fr:.0%} of last rows failed"
            if not spids: S["srv_since"] = None
            report[s["name"]] = {"rows": n, "worker": wpid, "server": spids, "healthy": serving, "problem": why}
            if why and not a.dry:
                log(s["name"], "PROBLEM:", why, "-> restart")
                if wpid: kill(wpid)
                for p in spids: kill(p)
                time.sleep(8)
                S["restarts_no_progress"] += 1
                if S["restarts_no_progress"] > MAX_FAST_RESTARTS:
                    log("ALERT", s["name"], "restarted", MAX_FAST_RESTARTS, "times without progress; supervisor stops")
                    json.dump({"ALERT": s["name"], "report": report}, open(STATUS, "w"), indent=1); sys.exit(4)
                launch(s); S["started"] = time.time(); S["slot"] = None; S["base"] = rows(s)[0]
        json.dump({"time": time.strftime("%H:%M:%S"), "report": report}, open(STATUS, "w"), indent=1)
        if a.dry:
            print(json.dumps(report, indent=1)); return
        if all(r == "finished" for r in report.values()):
            log("all stages finished; supervisor exits"); return
        time.sleep(POLL)

if __name__ == "__main__":
    main()
