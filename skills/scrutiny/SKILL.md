---
name: scrutiny
description: Use when asked to "review my changes", "review this branch", "do a local review", or "score my diff" — a read-only review of the working tree or branch diff, printed to the terminal, nothing posted to GitHub. Follow every phase in the skill body.
---

# Scrutiny

The same adversarial review as `inquest`, run locally against the working
tree or branch diff — no Codex pass, no PR thread history, and **no GitHub
posting, no fix loop, no thread management.** This is read-only analysis
that prints a review to the terminal. It keeps the CI review's severity
tags, scoring, and summary format so scores line up.

For the post-and-fix workflow against a real PR, use `inquest` instead.

The review engine lives in `review-core.md` next to this file — `inquest`
reads the same file. Each phase below names the section to run; read the
core once, up front, and follow the named sections verbatim.

The review itself never runs in this session. This session is the
orchestrator: it resolves scope and criteria paths, dispatches four review
lanes as fresh subagents, hands their reports to a fresh judge, and prints
the result. It adds, drops, and regrades nothing — a session that wrote the
diff cannot grade it. The lanes, the judge and the provers are the
`occam:review-lane`, `occam:review-judge` and `occam:review-prover` agents,
which find `review-core.md` themselves. Any other agent type gets the Core
path per "Dispatch": `${CLAUDE_PLUGIN_ROOT}/skills/scrutiny/review-core.md`,
with the plugin root `${CLAUDE_PLUGIN_ROOT}`.

On invocation, create one TodoWrite todo per phase (scope resolution,
criteria paths resolved, four lanes dispatched, lanes returned with all
eight passes checked, judge returned, provers ran and the judge scored, PR
hygiene, output). Mark
each complete only after the work is done and its evidence exists.

## Inputs

Arguments can appear in any order. Parse by format, not position:

- `<ref>` (optional): A git ref or `<base>...<head>` range. If omitted,
  the skill picks a sensible default (see Phase 0).
- `--staged` — review only staged changes (`git diff --cached`).
- `--unstaged` — review only unstaged changes (`git diff`).
- `--working` — review staged + unstaged combined (`git diff HEAD`).
- `--full` — force full branch review even if a smaller scope was given.

Examples:

```text
/scrutiny                    # auto-detect: branch diff vs base, or working tree
/scrutiny main               # diff main...HEAD
/scrutiny origin/main...HEAD # explicit range
/scrutiny --staged           # just what's staged
/scrutiny --unstaged         # just unstaged edits
```

## Phase 0: Scope

A flag or ref above sets the scope directly. Otherwise run "Scope
resolution" in `review-core.md`, including its scope line at the start of
the review.

## Phase 1: Criteria paths

Resolve the inputs of "Load criteria" in `review-core.md` without running
it: which of REVIEW.md, the CLAUDE.md chain and the stack checklist exist,
and the pinned SHAs (or `HEAD` for a working-tree scope) the diff command
needs. Run `git diff --stat` for the scope line. Do not read the diff
beyond that — the lanes read it.

Then run "Load intent" in `review-core.md`. Its file path, or its
`Intent: none — <reason>` line, goes in the Lane fields.

## Phase 2: Dispatch

Run "Dispatch" in `review-core.md`: send the Lane fields, with
`Since: none`, to lanes
A, B, C and D in one message as fresh `occam:review-lane` agents (lane D
on `code-simplifier` when listed, per "Dispatch"), never `fork`. When they return, confirm every lane printed a `Checked:` line for
each of its passes; re-run a lane that did not. No Agent tool → the inline
fallback in "Dispatch", and its `Reviewers:` line in the output.

## Phase 3: Judge

Run "Judge" in `review-core.md`: one fresh `occam:review-judge` with the four lane reports verbatim,
`External pass: none` and `Prior threads: none`. Run "Review" in `review-core.md` only through the
lanes and the judge, never here.

The judge ends with `Score: pending prove` → run "Prove" in `review-core.md`
against the working tree (local mode, so the trust rule allows it), then
send the results to the judge. Its second report and its
`Score:` line are final.

## Phase 4: PR hygiene (conditional)

Run "PR hygiene" in `review-core.md`.

## Phase 5: Output

Print the review to the terminal in the same shape the CI sticky
summary uses, so it is interchangeable with the GitHub version:

1. **Header** — `### Merge confidence: N/10` on its own line, then a
   one-line assessment.
2. **Scope** — one line stating exactly what was diffed (e.g.
   `Scope: git diff origin/main...HEAD (24 files, +812/-130)`), then
   `Reviewers: 4 lanes + judge + <n> provers, fresh subagents` — or the fallback line
   from "Dispatch" when it fired (in-session, or occam agents not listed). Append
   `· not covered: lane <X> — <reason>` for each lane the judge marked so.
   Then the judge's `Lanes:` line, raised and kept per lane. Then the
   `Intent:` line
   from "Load intent" (e.g. `Intent: ENG-123 + 2 docs`).
3. **Summary** — what the change does and its impact.
4. **PR Hygiene** — pass/fail checklist if a PR exists, else skipped.
5. **Critical Issues (N)** — table: `# | File:Line | Issue | Suggested fix | Proof`.
   Proof is the `repro` command, or `none — <why>`.
   Findings, severities and count come from the judge, unchanged.
6. **Warnings (N)** — same table format.
7. **Repros (N)** — one block per proven finding, headed by its `#` and
   `file:line`: the prover's source in a fence, the command, the output
   lines, the `scope` line, and each `shots` path under the kept copy.
   Then one line:
   `Kept: $TMPDIR/prove-<sha>/`, the copy from
   "Prove", so the user can run a repro again after a fix.
8. **Suggestions (N)** — numbered list with `file:line` references.
9. **Security** — assessment, or "No security concerns found".
10. **Files Reviewed** — table: `File | Changes`.

If a section is empty, print the header with `(0)` and a single line
("No critical issues." / "No warnings." / etc.) so the structure is
predictable.

Do NOT post anything to GitHub. Do NOT modify any files. Do NOT run
formatters or linters. The provers are the one exception: they write and
run repros under `.prove/`, and "Prove" copies it to `$TMPDIR`, deletes
it, and checks the tree is as it was, all through `prove-scratch.sh`.
If the user wants to apply fixes, they can ask separately and run their
fix workflow.
