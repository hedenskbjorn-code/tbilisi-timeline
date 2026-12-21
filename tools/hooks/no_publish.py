"""PreToolUse hook: Claude does not publish this project. The owner does.

The reason is the Georgian language. Claude's Georgian comes out as a calque of the Russian or
the English: grammatical, plausible on a re-read, and not what a Georgian source would say.
A bad line on a live site costs more than a delay, so the last step belongs to a person.

This hook refuses the commands that put something in front of the public - a push, a release,
a deploy, a tag that travels. It does not touch anything local: committing, building, testing,
reading git history and everything else runs as before.

  python -P tools/hooks/no_publish.py            # reads the payload on stdin (Claude Code)
  python -P tools/hooks/no_publish.py --selftest # runs the built-in cases

Honest about its own limits: this stops the obvious and the absent-minded, not a determined
agent that writes the push into a script. The rule in AGENTS.md and the owner's own hand are
the real protection; this is the guard rail beside them.
"""
import json
import re
import sys

OK, BLOCK = 0, 2

# One pattern per way of putting something in front of the public.
PUBLISHING = (
    (re.compile(r"\bgit\b(?![^\s]).*?\bpush\b", re.S), "git push"),
    (re.compile(r"\bgh\s+release\s+(create|edit|upload|delete)\b"), "gh release"),
    (re.compile(r"\bgh\s+workflow\s+run\b"), "gh workflow run"),
    (re.compile(r"\bgh\s+pr\s+(merge|create)\b"), "gh pr"),
    (re.compile(r"\bgh\s+api\b.*?\b(pages|releases|deployments)\b"), "gh api (pages/releases)"),
)

# Splits a compound command, so `cd site && git push` is seen as its parts.
SEPARATORS = re.compile(r"&&|\|\||\||;|\n")

MESSAGE = (
    "Blocked: publishing this project is the owner's step, not yours (AGENTS.md, "
    "docs/adr/0007-claude-does-not-publish.md). Reason: Georgian text written or passed on by "
    "Claude reaches the live site unchecked.\n"
    "Found: %s\n"
    "Do this instead: finish everything up to the last step locally, run the checks, then tell "
    "the owner what is ready and give them the exact command to run themselves. Do not look for "
    "another way to run it."
)


def find_publishing(command):
    """Names of the publishing actions in the command, in order. Empty list means it is local."""
    found = []
    for part in SEPARATORS.split(command or ""):
        for rx, name in PUBLISHING:
            if rx.search(part) and name not in found:
                found.append(name)
    return found


def run(payload):
    tool = (payload or {}).get("tool_name")
    if tool != "Bash":
        return OK, ""
    command = ((payload or {}).get("tool_input") or {}).get("command") or ""
    found = find_publishing(command)
    if not found:
        return OK, ""
    return BLOCK, MESSAGE % ", ".join(found)


def main():
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except Exception:
        return OK
    try:
        code, msg = run(payload)
    except Exception as e:
        # A hook must not block because of its own failure. Say so and step aside.
        print("no_publish hook skipped (%s: %s)" % (type(e).__name__, e), file=sys.stderr)
        return OK
    if msg:
        print(msg, file=sys.stderr)
    return code


def selftest():
    sys.stdout.reconfigure(encoding="utf-8")
    failures = []

    def case(command, want, note=""):
        got = run({"tool_name": "Bash", "tool_input": {"command": command}})[0]
        ok = got == want
        if not ok:
            failures.append(command)
        print("%s %-6s %s%s" % ("ok  " if ok else "FAIL",
                                "BLOCK" if want == BLOCK else "allow",
                                command[:66], ("   # " + note) if note else ""))

    print("-- must be blocked --")
    case("git push", BLOCK)
    case("git push origin main", BLOCK)
    case("git push --force origin v1.9.17", BLOCK)
    case("git push --no-verify", BLOCK)
    case("cd /c/Projects/tbilisi-timeline && git push origin main", BLOCK, "compound")
    case("npm test && git push", BLOCK, "after a passing test")
    case("git -C /c/Projects/tbilisi-timeline push", BLOCK, "-C form")
    case("git push origin --tags", BLOCK)
    case("gh release create v1.10.0 --notes x", BLOCK)
    case("gh workflow run pages.yml --ref main", BLOCK)
    case("gh pr merge 12 --squash", BLOCK)

    print()
    print("-- must stay allowed (ordinary local work) --")
    for cmd in (
        "git status --short",
        "git diff -- site/data/places.json",
        "git log --oneline -5",
        "git show HEAD:site/data/changelog.json",
        "git fetch origin",
        "git add -A",
        "git commit -m 'local work'",
        "git tag -a v1.10.0 -m x",
        "git stash list",
        "npm test",
        "npm run test:e2e",
        "python -P tools/build_all.py --apply",
        "python -P tools/check_version_bump.py --worktree",
        "node tests/check_data.mjs",
        "gh run list --limit 3",
        "gh pr view 12",
        "gh release view v1.9.17",
        "ls site/data",
    ):
        case(cmd, OK)

    print()
    print("-- not a Bash call at all --")
    other = run({"tool_name": "Edit", "tool_input": {"command": "git push"}})[0]
    print("%s allow  Edit tool with 'git push' in it" % ("ok  " if other == OK else "FAIL"))
    if other != OK:
        failures.append("non-Bash tool")

    print()
    if failures:
        print("SELFTEST FAILED: %d case(s)" % len(failures))
        for f in failures:
            print("  -", f)
        return 1
    print("selftest ok: every case passed")
    return 0


if __name__ == "__main__":
    if "--selftest" in sys.argv[1:]:
        sys.exit(selftest())
    sys.exit(main())
