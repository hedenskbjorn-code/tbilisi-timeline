# Hooks

A rule written in `AGENTS.md` is a request: the agent follows it most of the time. A hook runs
whether the model wants it or not. What must always happen belongs here; everything else
belongs in `AGENTS.md` or in a skill.

## What runs when

| Hook | Event | What it does |
|---|---|---|
| `no_publish.py` | `PreToolUse` on `Bash` (`.claude/settings.json`) | refuses a command that publishes |
| `after_edit.py` | `PostToolUse` on `Edit`, `Write`, `MultiEdit` (`.claude/settings.json`) | checks the single file just edited |
| `../git_hooks/pre-push` | `git push` (`core.hooksPath=tools/git_hooks`) | version bump, staged build, data and unit tests |

## no_publish.py

Claude does not publish this project; the owner does. The reason is the Georgian language —
Claude's Georgian comes out as a calque that reads as plausible and therefore survives a
re-read. [ADR 0007](../../docs/adr/0007-claude-does-not-publish.md) carries the decision.

Refused: `git push` in any shape (`git -C … push`, `cd … && git push`, `--no-verify`,
`--tags`), `gh release create|edit|upload|delete`, `gh workflow run`, `gh pr merge|create`,
and `gh api` against pages, releases or deployments. The command is split on `&&`, `||`, `|`,
`;` and newlines, so a publishing call hidden in a compound command is still seen.

Left alone: everything local. `git status`, `diff`, `log`, `show`, `fetch`, `add`, `commit`,
`stash`, a tag that is not sent, the builders, `npm test`, `npm run test:e2e`, `gh run list`,
`gh pr view`, `gh release view`.

What it is not: proof against a determined agent that writes a push inside a script. It stops
the obvious and the absent-minded. The rule in `AGENTS.md` and the owner's own hand are the
protection; this stands beside them.

```
python -P tools/hooks/no_publish.py --selftest
```

31 cases: 11 that must be refused, 19 ordinary commands that must stay allowed, and one call
from a tool other than Bash. The allowed half matters as much as the refused half — a guard
that stops ordinary work gets switched off, and then it guards nothing.

## after_edit.py

Checks only files under `site/data/`, `data/curated/` and `site/i18n.js`. Everything else exits
in silence, so notes, scratch files and `work/` cost nothing.

- a JSON file that does not parse, or is empty → blocked, with the line and the column;
- `names_i18n.json` without exactly the two top keys `names` and `streets` → blocked;
- a change that **adds** `utm_source`, `utm_medium` or `utm_campaign` to a link → blocked.

It blocks by exiting with code 2 and writing one line to stderr; Claude Code shows that line to
the agent, which fixes the file straight away instead of finding out in CI.

### Four rules it is built on

1. **It never blocks because of its own failure.** Any unexpected exception, an unreadable
   payload, a missing git, a timeout — all exit 0. A broken hook must not stop the work.
2. **It never blocks on a problem that was already there.** The `utm` check looks only at the
   lines this change adds. When the finding cannot be attributed to this edit — the file is
   untracked, or git did not answer — the check is skipped instead of reported. Otherwise one
   old mistake would block every later edit of that file.
3. **It is fast.** One file, at most one call to git. Measured: 110–183 ms on the JSON files of
   1–4 MB. No test suite, no rebuild, no network.
4. **It has an off switch.** `TT_HOOKS=off` disables it completely. Use it when the hook itself
   is in the way, and say so — do not work around a finding by turning the hook off.

### Checking it

```
python -P tools/hooks/after_edit.py --selftest
```

Twelve cases, including the ones that matter most: a broken payload, a file that disappeared, a
crash inside the hook, the off switch, and the real JSON files of the project staying silent.
Run it after any change to the hook. A new check is added together with its case, and the case
must prove both that it catches the problem and that it leaves ordinary work alone.

### Adding a check

A check belongs here only if it is cheap, local to one file, and unambiguous. Anything that
needs the whole project, the network or a judgement call belongs in `npm test`, in
`verify_enrichment.py` or with a person. When in doubt, do not block: a hook that cries wolf
gets switched off, and then it protects nothing.
