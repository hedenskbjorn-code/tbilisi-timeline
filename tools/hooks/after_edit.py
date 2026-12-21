"""PostToolUse hook: check the one file the agent has just edited, and nothing else.

Reads the hook payload of Claude Code on stdin, takes tool_input.file_path and runs a few
cheap checks on that single file. Exit 0 says nothing; exit 2 writes to stderr, and Claude Code
shows that text to the agent.

Design rules, in order of importance:

  1. The hook never blocks because of its own failure. Any unexpected exception, a payload it
     cannot parse, a missing git, a timeout - all of these exit 0. A broken hook must not stop
     the work; only a real problem in the content does.
  2. The hook never blocks on a problem that was already there. A check whose finding cannot be
     attributed to this edit (the file is untracked, git is unavailable) is skipped rather than
     reported, so the agent is not trapped by somebody else's old mistake.
  3. The hook is fast. It touches one file and makes at most one git call. No test suite, no
     rebuild, no network.
  4. The hook has an off switch: TT_HOOKS=off (or 0, false, no) disables it completely.

Usage:
  python -P tools/hooks/after_edit.py            # reads the payload on stdin (Claude Code)
  python -P tools/hooks/after_edit.py --selftest # runs the built-in cases, needs no Claude Code
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent

# Only files under these folders are checked at all. Everything else exits 0 in silence,
# so scratch files, notes and work/ never slow the agent down or stop it.
WATCHED = ("site/data/", "data/curated/", "site/i18n.js")

UTM = ("utm_source=", "utm_medium=", "utm_campaign=")

OK, BLOCK = 0, 2


def rel(path):
    """The path relative to the root of the repository, with forward slashes, or None."""
    try:
        return Path(path).resolve().relative_to(ROOT).as_posix()
    except (ValueError, OSError):
        return None


def is_watched(relpath):
    return any(relpath == w or relpath.startswith(w) for w in WATCHED)


def git(*args, timeout=10):
    """Run git, or return None when git is missing, slow or unhappy. Never raises."""
    try:
        out = subprocess.run(
            ("git",) + args, cwd=str(ROOT), timeout=timeout,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    return out.stdout.decode("utf-8", "replace")


def added_lines(relpath):
    """Lines this working tree adds to the file against HEAD.

    None means "cannot attribute": the file is untracked, or git is unavailable. The caller
    then skips the checks that would otherwise report an old problem as a new one.
    """
    tracked = git("ls-files", "--error-unmatch", relpath)
    if tracked is None:
        return None
    diff = git("diff", "-U0", "--", relpath)
    if diff is None:
        return None
    return [ln[1:] for ln in diff.splitlines() if ln.startswith("+") and not ln.startswith("+++")]


def check_file(relpath, text):
    """Return a list of problems that this edit introduced. Empty list means nothing to say."""
    problems = []

    if relpath.endswith(".json"):
        if not text.strip():
            problems.append("the file is empty: a JSON file of the site cannot be empty")
            return problems
        try:
            data = json.loads(text)
        except json.JSONDecodeError as e:
            problems.append("broken JSON at line %d, column %d: %s" % (e.lineno, e.colno, e.msg))
            return problems

        if relpath.endswith("names_i18n.json") and isinstance(data, dict):
            keys = set(data.keys())
            if keys != {"names", "streets"}:
                problems.append(
                    "names_i18n.json must have exactly the two top keys 'names' and 'streets', got %s"
                    % sorted(keys))

    new = added_lines(relpath)
    if new is not None:
        hits = sorted({p for ln in new for p in UTM if p in ln})
        if hits:
            problems.append(
                "this change adds tracking parameters to a link (%s): strip them, the project "
                "keeps utm_source, utm_medium and utm_campaign out of stored links"
                % ", ".join(hits))

    return problems


def run(payload):
    """Return (exit_code, message)."""
    if str(os.environ.get("TT_HOOKS", "")).lower() in ("off", "0", "false", "no"):
        return OK, ""

    path = ((payload or {}).get("tool_input") or {}).get("file_path")
    if not path:
        return OK, ""

    relpath = rel(path)
    if not relpath or not is_watched(relpath):
        return OK, ""

    try:
        text = Path(path).read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        # The file was deleted, renamed or is not text. Not our business.
        return OK, ""

    problems = check_file(relpath, text)
    if not problems:
        return OK, ""
    return BLOCK, "%s: %s" % (relpath, "; ".join(problems))


def main():
    try:
        raw = sys.stdin.read()
    except Exception:
        return OK
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        return OK
    try:
        code, msg = run(payload)
    except Exception as e:  # rule 1: the hook never blocks because of its own failure
        print("after_edit hook skipped (%s: %s)" % (type(e).__name__, e), file=sys.stderr)
        return OK
    if msg:
        print(msg, file=sys.stderr)
    return code


def selftest():
    sys.stdout.reconfigure(encoding="utf-8")
    failures = []

    def case(name, got, want):
        mark = "ok  " if got == want else "FAIL"
        if got != want:
            failures.append(name)
        print("%s %-52s got=%s want=%s" % (mark, name, got, want))

    tmp = Path(tempfile.mkdtemp(prefix="tt-hook-"))

    # 1. a file outside the watched folders is ignored, whatever is in it
    p = tmp / "scratch.json"
    p.write_text("{ broken", encoding="utf-8")
    case("outside watched folders -> silent", run({"tool_input": {"file_path": str(p)}})[0], OK)

    # 2. no file_path in the payload, and an empty payload
    case("payload without file_path -> silent", run({"tool_input": {}})[0], OK)
    case("empty payload -> silent", run({})[0], OK)

    # 3. a watched JSON file that does not parse is blocked
    real = ROOT / "site/data/__hook_selftest__.json"
    try:
        real.write_text('{"a": 1,}\n', encoding="utf-8")
        code, msg = run({"tool_input": {"file_path": str(real)}})
        case("watched broken JSON -> blocked", code, BLOCK)
        case("blocked message names the file", "__hook_selftest__.json" in msg, True)

        # 4. a watched JSON file that parses is silent
        real.write_text('{"a": 1}\n', encoding="utf-8")
        case("watched valid JSON -> silent", run({"tool_input": {"file_path": str(real)}})[0], OK)

        # 5. an untracked file with utm is NOT blocked: the finding cannot be attributed
        real.write_text('{"u": "https://x/?utm_source=a"}\n', encoding="utf-8")
        case("utm in untracked file -> silent (rule 2)",
             run({"tool_input": {"file_path": str(real)}})[0], OK)

        # 6. the off switch wins over a real problem
        real.write_text('{"a": 1,}\n', encoding="utf-8")
        os.environ["TT_HOOKS"] = "off"
        case("TT_HOOKS=off -> silent", run({"tool_input": {"file_path": str(real)}})[0], OK)
        os.environ.pop("TT_HOOKS")
    finally:
        try:
            real.unlink()
        except OSError:
            pass

    # 7. a file that does not exist any more
    case("missing file -> silent",
         run({"tool_input": {"file_path": str(tmp / "site/data/gone.json")}})[0], OK)

    # 8. the real files of the project stay silent: no accidental block of ordinary work
    for name in ("site/data/changelog.json", "site/data/photos.json", "site/data/places.json"):
        f = ROOT / name
        if f.exists():
            code, msg = run({"tool_input": {"file_path": str(f)}})
            case("real %s -> silent" % name, code, OK)
            if code != OK:
                print("    message was:", msg)

    print()
    if failures:
        print("SELFTEST FAILED: %d case(s): %s" % (len(failures), ", ".join(failures)))
        return 1
    print("selftest ok: every case passed")
    return 0


if __name__ == "__main__":
    if "--selftest" in sys.argv[1:]:
        sys.exit(selftest())
    sys.exit(main())
