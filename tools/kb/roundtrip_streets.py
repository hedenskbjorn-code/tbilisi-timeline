"""Verify lossless roundtrip: site/data/street_{names,notes}.json -> knowledge.sqlite -> JSON.

Usage:
    python -P tools/kb/roundtrip_streets.py
"""
import json
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SITE_DATA = os.path.join(ROOT, "site", "data")
sys.path.insert(0, os.path.dirname(__file__))

from export_streets import build_streets_docs  # noqa: E402


def compare(name, expected, actual):
    if expected == actual:
        return []
    diffs = []
    if isinstance(expected, dict) and isinstance(actual, dict):
        keys = set(expected.keys()) | set(actual.keys())
        for k in sorted(keys):
            if expected.get(k) != actual.get(k):
                if isinstance(expected.get(k), list) and isinstance(actual.get(k), list):
                    el, al = expected[k], actual[k]
                    if len(el) != len(al):
                        diffs.append(f"{name}.{k}: length {len(el)} != {len(al)}")
                    for i in range(min(len(el), len(al))):
                        if el[i] != al[i]:
                            diffs.append(f"{name}.{k}[{i}] differs: expected={str(el[i])[:120]} actual={str(al[i])[:120]}")
                            if len(diffs) >= 20:
                                return diffs
                elif isinstance(expected.get(k), dict) and isinstance(actual.get(k), dict):
                    ed, ad = expected[k], actual[k]
                    for sk in sorted(set(ed.keys()) | set(ad.keys())):
                        if ed.get(sk) != ad.get(sk):
                            diffs.append(f"{name}.{k}[{sk}] differs")
                            if len(diffs) >= 20:
                                return diffs
                else:
                    diffs.append(f"{name}.{k} differs")
    else:
        diffs.append(f"{name}: root mismatch")
    return diffs


def main():
    sn_exp, notes_exp = build_streets_docs()
    sn_orig = json.load(open(os.path.join(SITE_DATA, "street_names.json"), encoding="utf-8"))
    notes_orig = json.load(open(os.path.join(SITE_DATA, "street_notes.json"), encoding="utf-8"))

    diffs = compare("street_names.json", sn_orig, sn_exp) + compare("street_notes.json", notes_orig, notes_exp)
    if not diffs:
        print(f"roundtrip_streets: OK (exact structural match: {len(sn_exp['streets'])} streets, {len(notes_exp['notes'])} notes)")
        return 0
    print(f"roundtrip_streets: {len(diffs)} difference(s):")
    for d in diffs:
        print(" -", d)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
