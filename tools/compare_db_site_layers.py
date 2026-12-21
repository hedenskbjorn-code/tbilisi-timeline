#!/usr/bin/env python3
"""Read-only comparison of the layer files rebuilt from knowledge.sqlite (tools/kb/export_layer.py --write DIR) with site/data/.
Per layer: records only in the DB export, only in site/, records that differ (per field: how many, two examples), order and the other top-level keys.
Usage: python -P tools/compare_db_site_layers.py REBUILT_DIR [OUT.md]"""
import json, os, sys
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site", "data")

def records(obj):
    if isinstance(obj, list): return None, obj
    if isinstance(obj, dict):
        best = max(((k, v) for k, v in obj.items() if isinstance(v, list)), key=lambda kv: len(kv[1]), default=(None, None))
        return best
    return None, None

def rid(r, i):
    if isinstance(r, dict):
        for k in ("id", "rid", "key"):
            if r.get(k) is not None: return str(r[k])
        p = r.get("properties")
        if isinstance(p, dict) and p.get("id") is not None: return str(p["id"])
    return "#" + str(i)

def short(v, n=70):
    s = json.dumps(v, ensure_ascii=False); return s if len(s) <= n else s[:n] + "…"

out = []
rb = sys.argv[1]
for fn in sorted(os.listdir(rb)):
    a = json.load(open(os.path.join(rb, fn), encoding="utf-8")); b = json.load(open(os.path.join(SITE, fn), encoding="utf-8"))
    if json.dumps(a, ensure_ascii=False, sort_keys=True) == json.dumps(b, ensure_ascii=False, sort_keys=True):
        out.append(f"## {fn}\nsame content" + (" (only the byte order / spacing differs)" if open(os.path.join(rb, fn), "rb").read() != open(os.path.join(SITE, fn), "rb").read() else "") + "\n"); continue
    ka, ra = records(a); kb, rbs = records(b)
    out.append(f"## {fn}")
    if ra is None or rbs is None:
        out.append("no record list: top-level keys DB " + str(list(a)[:8]) + " site " + str(list(b)[:8])); out.append(""); continue
    A = {rid(r, i): r for i, r in enumerate(ra)}; B = {rid(r, i): r for i, r in enumerate(rbs)}
    onlyA = [k for k in A if k not in B]; onlyB = [k for k in B if k not in A]
    fields = {}; nd = 0
    for k in A:
        if k in B and json.dumps(A[k], sort_keys=True, ensure_ascii=False) != json.dumps(B[k], sort_keys=True, ensure_ascii=False):
            nd += 1
            ra_, rb_ = A[k], B[k]
            if isinstance(ra_, dict) and isinstance(rb_, dict):
                for f in set(ra_) | set(rb_):
                    if ra_.get(f) != rb_.get(f): fields.setdefault(f, []).append((k, ra_.get(f), rb_.get(f)))
            else: fields.setdefault("(value)", []).append((k, ra_, rb_))
    out.append(f"records DB {len(ra)} / site {len(rbs)} (list key `{ka}`/`{kb}`); only in DB {len(onlyA)} {onlyA[:6]}; only in site {len(onlyB)} {onlyB[:6]}; changed {nd}")
    other = [k for k in (set(a) | set(b)) if isinstance(a, dict) and k not in (ka, kb) and a.get(k) != b.get(k)] if isinstance(a, dict) and isinstance(b, dict) else []
    if other: out.append("other top-level keys that differ: " + str(other[:10]))
    for f, lst in sorted(fields.items(), key=lambda x: -len(x[1]))[:10]:
        ex = "; ".join(f"{k}: DB {short(x)} | site {short(y)}" for k, x, y in lst[:2])
        out.append(f"- field `{f}`: {len(lst)} records. e.g. {ex}")
    out.append("")
txt = "\n".join(out)
if len(sys.argv) > 2: open(sys.argv[2], "w", encoding="utf-8").write(txt)
print(txt[:6000])
