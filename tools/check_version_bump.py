"""The version of the site is mandatory: a change of site/ that goes to the main branch needs a higher version in site/data/changelog.json.

Compares the first entry of site/data/changelog.json at the base (default origin/main) with the one at HEAD (or in the working tree with --worktree).
Fails (exit 1) when something of site/ changed (the files of the version themselves do not count) and the version did not go up, or when the version went down.
Run by tools/git_hooks/pre-push. After the change of the changelog run python -P tools/build_version.py (site/data/version.json) and python -P tools/build_all.py --apply.
The tag of the published version is put by hand after the deploy:  git tag -a vX.Y.Z -m "..." <commit>  and  git push origin vX.Y.Z  (docs/MANIFEST.md, section 7).

Usage: python -P tools/check_version_bump.py [--base REF] [--worktree] [--selftest]
"""
import json
import os
import subprocess
import sys

R = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CHANGELOG = "site/data/changelog.json"
VERSION_FILES = {CHANGELOG, "site/data/version.json"}


def ver(s):
    return tuple(int(x) for x in str(s).split("."))


def decide(base_version, head_version, changed_files):
    """(ok, message). base_version / head_version: 'X.Y.Z' or None (no changelog); changed_files: paths changed between the base and the head."""
    site = sorted(f for f in changed_files if f.startswith("site/") and f not in VERSION_FILES)
    if base_version is None or head_version is None:
        return True, "no changelog on one side: nothing to compare"
    if ver(head_version) < ver(base_version):
        return False, "the version went down: %s -> %s" % (base_version, head_version)
    if site and ver(head_version) == ver(base_version):
        return False, "site/ changed (%d files, for example %s) but the version is still %s: add an entry to %s, then run tools/build_version.py and tools/build_all.py --apply" % (len(site), site[0], head_version, CHANGELOG)
    return True, "version %s -> %s, %d files of site/ changed" % (base_version, head_version, len(site))


def git(*args):
    return subprocess.check_output(("git",) + args, cwd=R).decode("utf-8")


def top_version(text):
    cl = json.loads(text)
    return cl[0]["version"] if cl else None


def selftest():
    assert decide("1.9.12", "1.9.13", ["site/app.js"])[0]
    assert not decide("1.9.12", "1.9.12", ["site/data/places.json"])[0]
    assert decide("1.9.12", "1.9.12", ["tools/x.py", "docs/a.md", "tests/t.mjs"])[0]
    assert decide("1.9.12", "1.9.12", [CHANGELOG, "site/data/version.json"])[0]
    assert not decide("1.9.12", "1.9.11", [])[0]
    assert decide("1.9.9", "1.9.10", ["site/sw.js"])[0]
    assert decide(None, "1.0.0", ["site/app.js"])[0]
    print("selftest ok")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    a = sys.argv[1:]
    if "--selftest" in a:
        return selftest()
    base = a[a.index("--base") + 1] if "--base" in a else "origin/main"
    worktree = "--worktree" in a
    try:
        git("rev-parse", "--verify", "--quiet", base + "^{commit}")
    except subprocess.CalledProcessError:
        print("check_version_bump: base %s not found: the check is skipped (fetch it to enable the check)" % base)
        return 0
    try:
        base_version = top_version(git("show", "%s:%s" % (base, CHANGELOG)))
    except subprocess.CalledProcessError:
        base_version = None
    if worktree:
        head_version = top_version(open(os.path.join(R, CHANGELOG), encoding="utf-8").read())
        changed = git("diff", "--name-only", base).split("\n") + git("ls-files", "--others", "--exclude-standard", "site").split("\n")
    else:
        head_version = top_version(git("show", "HEAD:" + CHANGELOG))
        changed = git("diff", "--name-only", base, "HEAD").split("\n")
    ok, msg = decide(base_version, head_version, [f for f in changed if f])
    print("check_version_bump: %s (%s)" % ("OK" if ok else "BLOCKED", msg))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
