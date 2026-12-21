#!/usr/bin/env python3
"""Read-only check that exporting the layers from knowledge.sqlite is deterministic: two separate processes rebuild every layer from the same DB
(`tools/kb/export_layer.py --write DIR` into two scratch folders) and the files must be byte-identical to each other. Nothing is written to site/ or the DB.
Usage: python -P tools/check_export_determinism.py [SCRATCH_DIR]   (default: <tmp>/tt_export_check; the two sub folders are overwritten on every run)"""
import hashlib, os, subprocess, sys, tempfile
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
base = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "tt_export_check")
dirs = [os.path.join(base, "run1"), os.path.join(base, "run2")]
for d in dirs:
    subprocess.run([sys.executable, "-X", "utf8", "-P", os.path.join(ROOT, "tools", "kb", "export_layer.py"), "--write", d], capture_output=True, cwd=ROOT)
def digest(d): return {f: hashlib.sha256(open(os.path.join(d, f), "rb").read()).hexdigest() for f in sorted(os.listdir(d))}
a, b = digest(dirs[0]), digest(dirs[1])
bad = [f for f in a if a[f] != b.get(f)] + [f for f in b if f not in a]
print(f"{len(a)} layers exported twice; differing between the two runs: {len(bad)} {bad}")
sys.exit(1 if bad or not a else 0)
