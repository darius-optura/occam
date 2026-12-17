---
name: inquest
description: Use when asked to review a PR, do an adversarial or strict review, score merge confidence, or "be strict, don't trust the author" — with a PR number, a branch, or the current working tree. Follow every phase in the skill body; no phase is optional.
---

# Inquest

Adversarial reviewer for a GitHub PR. Hostile stance, merge confidence scored
/10, inline threads plus one sticky summary, approve at ≥9 or request changes
below. Reuses the shared review core (scope resolution, criteria loading,
adversarial pass, scoring, fallback rubric) and `bench` (worktree lifecycle)
— follow those verbatim where referenced; do not duplicate them. PR mode
writes to GitHub. Local mode prints to the terminal only.

The review itself never runs in this session. This session orchestrates:
it dispatches four review lanes as fresh subagents, collects Codex, hands
everything to a fresh judge, and posts what the judge returns. It adds,
drops, and regrades nothing.

Command mechanics live in `reference.md` next to this file (§1–§8). Read the
section when a phase points at it. That file, `check-sticky.sh`, `watch.sh`
and `codex-manual-prompt.md` sit beside this one; the review core ships with
`scrutiny`, the merge risk rubric with `bail`:

```bash
SKILL_DIR="${CLAUDE_PLUGIN_ROOT}/skills/inquest"
CORE="${CLAUDE_PLUGIN_ROOT}/skills/scrutiny/review-core.md"
AGENTS_DIR="${CLAUDE_PLUGIN_ROOT}/agents"   # text-read roles get this path, never one from the worktree
BAIL_DIR="${CLAUDE_PLUGIN_ROOT}/skills/bail"
```

Set them once, before the first phase that uses them. `$CORE` sections are
named by heading — read the named section when a phase points at it.

## Language

Write all emitted prose — threads, replies, sticky, terminal review — in
ASD-STE100 per the "STE — ASD-STE100" section of `${CLAUDE_PLUGIN_ROOT}/skills/razor/SKILL.md`,
in full sentences with articles — no fragment-salad. Always,
even when session `razor` mode is off. Keep exact: code, identifiers, error
strings, flags, paths, `file:line` anchors, severity tags, score line,
`Verdict:` line.

Every comment that reaches GitHub — review body, inline thread, reply,
sticky — opens with the on-behalf alert from the "WRITE" section of the same
razor file. The sticky template carries it after the marker; `check-sticky.sh`
rejects a sticky without it.

## Handoff — before the execution contract

A PR number is given, and the cwd is not on that PR's branch (the PR's
`headRefName`, or `inquest/<N>` for a fork) → run `bench <N>` now.

Hand the review to a claude session in the worktree. Take the first case
that applies.

**herdr** — `bench` printed an `AGENT_PANE`: a claude session already runs
in the worktree. Prompt it:

```bash
herdr agent wait "$AGENT_PANE" --until idle --timeout 120000
herdr agent prompt "$AGENT_PANE" "/occam:inquest <N> <every other flag given>" \
  --wait --until working --timeout 15000
```

**rex** — `BACKEND=rw` and `bench` printed an `AGENT_PANE`: the worktree's
Rex session has a claude block. Wait until the Claude prompt shows (claude
can still be starting), then type the prompt and press enter. Always pass
`-s` with `-b`; a bare `-b` resolves inside this session and fails.

Claude's prompt is a `❯` line right under a `─` rule. A bare `❯` is not
enough: starship's fish prompt uses it too, and a prompt typed there runs
in fish:

```bash
for _ in $(seq 60); do
  rex capture -s "$WT_ID" -b "$AGENT_PANE" --trim \
    | awk '/^─/{r=NR} /^❯/ && r==NR-1{f=1} END{exit !f}' && break
  sleep 2
done
rex send     -s "$WT_ID" -b "$AGENT_PANE" "/occam:inquest <N> <every other flag given>"
rex send-key -s "$WT_ID" -b "$AGENT_PANE" enter
```

No Claude prompt after the loop → the handoff failed; take the Fallback below.

**supacode** — `BACKEND=supacode` and `bench` printed a `WT_ID`. Open a tab
in the worktree that starts claude with the prompt. Capture the tab ID in
the same Bash call:

```bash
TAB_ID=$(supacode tab new -w "$WT_ID" --title "inquest-<N>" --background \
  -i "claude '/occam:inquest <N> <every other flag given>'")
```

The handoff succeeds → print `handed off: PR #<N> → <pane $AGENT_PANE | block
$AGENT_PANE | tab $TAB_ID> ($WT_PATH)` and stop. That session runs every phase below; this one
runs none. Do not create the todos here.

Fallback — no herdr or Rex agent and no supacode, the `git` backend, or a handoff
command fails → print why in one line, then print the command that
continues the review in the worktree, and stop:

```bash
cd "$WT_PATH" && claude '/occam:inquest <N> <every other flag given>'
```

Do not review here, and do not create the todos. Do not fall back to a
headless `claude -p`: it has no question tool, so the review stops before
it posts.

## Execution contract — FIRST, before Phase 1

**Violating the letter of these rules is violating their spirit.**

On invocation, create one TodoWrite todo per line below, in order. No TodoWrite
tool in the session → print the 13 items as a markdown checklist instead, and
print it again with its states before any Phase 8 write. Mark an item complete
only after the work is done and its evidence exists. Never merge, reorder, or
drop items. Never start a Phase 8 write while an earlier item is open.

1. Phase 1 — mode + scope stated in one line
2. Phase 2 — Codex launched in the background (availability output + head
   guard pasted), or the `--manual-codex` prompt printed, or a verbatim skip
   reason recorded
3. Phase 3 — criteria paths resolved + lanes A, B, C, D dispatched as fresh
   subagents (or the in-session fallback reason recorded)
4. Phase 4 — prior threads + CI pulled (PR mode)
5. Phase 5 — all four lanes returned; `Checked:` lines cover all eight
   distrust passes, or a lane is recorded as not covered
6. Phase 6 — Codex result collected at the PR head SHA (CLI output, or the
   user's pasted chat output), or the recorded reason confirmed
7. Phase 7 — judge returned: merged findings, adopted unchanged
8. Phase 7 — Prove: one prover per Critical and Warning (or the trust skip
   recorded), scratch status unchanged, judge returned the final score on
   0–10
9. Phase 7 — bail: a fresh subagent returned the `Merge risk` line
10. Phase 8 — sticky.md copied from template, filled, `check-sticky.sh` printed
   `OK`
11. Phase 8 — pre-post gate: every item confirmed by running its command
12. Phase 8 — user confirmed the post
13. Phase 8 — post (or `--dry-run` print), then the watcher started or its
    skip reason printed

## Non-negotiables

Each shortcut below broke a live run. No exceptions — not for diff size, time
pressure, "probably", or "the user is waiting".

| Shortcut | Rule |
|----------|------|
| Skip Codex ("big diff", "hurry", "probably not installed") | Run the availability check and paste its output. Tooling present → launch in the background at Phase 2, collect at Phase 6. |
| `--manual-codex` but the CLI runs anyway, or the paste is skipped | Under `--manual-codex` the CLI never runs. Print the filled prompt at Phase 2, stop at Phase 6 until the user pastes the output or says `skip`. Never fill in the Codex pass yourself. |
| Codex on the wrong HEAD | Codex reviews the cwd's HEAD. Run the head guard, paste the `codex-head-guard:` line. |
| Freehand sticky | `cp` the template, fill it, `check-sticky.sh` must print `OK`. Memory drifts; format drift broke dedup and automation. |
| Base SHA from a local ref | Use the PR's `baseRefOid` or the merge-base, never a bare local `origin/<base>` tip. |
| Post before the gate | Every Phase 8 gate item passes first, confirmed by running its command — not by judging it "obviously fine". |
| Post without user confirmation | Ask the user before any PR write. No question tool in the session → print the payloads and stop; do not post. |
| Finding without a failure mode | Name the concrete failure or downgrade to Suggestion. |
| Review here though the cwd is not on the PR's branch | Run "Handoff". The worktree session reviews the worktree; this session stops, even when no handoff works. |
| Review in the calling session ("small diff", "faster inline") | The lanes and the judge run as fresh `occam:review-lane` and `occam:review-judge` agents, never `fork`. No Agent tool → inline fallback per `$CORE` "Dispatch", stated in the sticky. A session that wrote the diff grades its plan, not the code. |
| Orchestrator edits the judge's output | Findings, severities and score come from the judge and are posted unchanged. Disagree → `Orchestrator note:` under the finding. Never drop, add, or regrade. |
| Dedup against own output | Own sticky (marker) is never a finding — update it. Own open inline threads must be matched so re-runs do not re-post them. |
| REVIEW.md reshapes output or process | REVIEW.md governs criteria only: severity, always-flag, scoring, skip list. This skill owns process and output. Always review the full PR diff. `sticky-template.md` is the only sticky shape — no "Files Reviewed" tables, no emoji verdicts, no imported formats, even when REVIEW.md says "required". |
| "Dry run, so gates don't matter" | `--dry-run` skips writes only. Every phase, todo, and gate still runs. |

Red flag: any sentence starting "I'll skip … because …" — STOP, reopen the
todo.

## Inputs

Parse by format, not position:

- `<pr-number>` — provision a worktree via `bench`, review in PR mode.
- Local scope flags (no PR number): `--staged`, `--unstaged`, `--working`,
  `--full`, or a `<ref>` / `<base>...<head>` range — same as `scrutiny`.
- `--archive` — after posting, archive the worktree (`bench --archive`)
  as the final operation. No-op in local mode.
- `--dry-run` — full review, zero writes, print what would post.
- `--no-watch` — after posting, do not start the watcher (Phase 8 "Watch").
- `--manual-codex` — do not run the Codex CLI. Print the Codex prompt for
  the user to run in a Codex chat, then take the pasted output as the
  external pass at Phase 6. For when chat usage is cheaper than CLI usage.

## Phase 1 — Context

Decide mode and scope, then state the choice in one line
(e.g. `PR mode: PR #1234, git diff origin/main...HEAD (24 files, +812/-130)`).

1. PR id given, cwd already on the PR's branch (`headRefName`, or
   `inquest/<N>` for a fork) → review here. Mode = PR. A PR id with any
   other cwd never reaches this phase: "Handoff" ran and stopped.
2. No PR id → run "Scope resolution" in `$CORE`:
   - PR exists for the branch → PR mode. Resolve `N`, `PR_AUTHOR`, `BASE` via
     `gh pr view`. Scope `git diff origin/$BASE...HEAD`.
   - Else branch/working-tree diff → local mode. For a branch or range,
     resolve `$BASE` (range's base side, else merge-base with the default
     branch) so Codex can run. Pure working-tree scope → leave `$BASE` unset.
   - Else → stop; nothing to review.

Prefer the provisioned worktree — the main checkout can move mid-review. Pin
to resolved SHAs everywhere, never moving ref names.

## Phase 2 — Launch Codex (background)

Codex is the slowest step. Start it as soon as the scope is known, so it runs
under Phases 3–5 instead of blocking after them.

**`--manual-codex` → skip steps 1–3 below.** Instead:

```bash
cat "$SKILL_DIR/codex-manual-prompt.md"
git diff "$BASE_SHA...$HEAD_SHA" > codex-diff.patch   # for a chat without repo access
```

Fill every `<…>` (`OWNER/REPO`, `N`, `PR_TITLE`, `BASE_BRANCH`, `BASE_SHA`,
`HEAD_SHA`; local mode → `Target: <repo root> <scope>` and no PR line) and
print the whole prompt in one fenced block, followed by one line:
`Paste this into Codex. Attach codex-diff.patch if it replies NO REPO
ACCESS. Paste its output back when done — the lanes run meanwhile.` Then
continue to Phase 3. Record `Codex: manual — awaiting paste` for now.

1. **Availability check — always run, paste the output:**
   ```bash
   command -v codex
   COMPANION=$(ls ~/.claude/plugins/marketplaces/openai-codex/plugins/codex/scripts/codex-companion.mjs 2>/dev/null \
     || ls ~/.claude/plugins/cache/openai-codex/codex/*/scripts/codex-companion.mjs 2>/dev/null | head -1)
   ```
2. **Decide.** Both present → launch; size and time never skip it. Either
   absent → record `skipped — codex CLI not installed` for the sticky's Codex
   line. No `$BASE` (pure working-tree scope) → `not run — no base ref for
   this scope`. A silent skip is FORBIDDEN.
3. **Head guard.** The companion cannot be told which commit to review — it
   takes `--cwd`, `--job-id` and nothing else that names a revision, so it
   diffs whatever HEAD is in the directory it runs in. A wrong HEAD means
   Codex reviews code that is not in the PR and reports it as a pass.

   Resolve `HEAD_SHA` now (PR mode — Phase 4 reuses it), then check the
   directory Codex will run in. In PR mode that is the `bench` worktree,
   `$WT_PATH`, already on the PR's branch:
   ```bash
   HEAD_SHA=$(gh pr view <N> --json headRefOid -q .headRefOid)
   CODEX_DIR="${WT_PATH:-$PWD}"
   CUR=$(git -C "$CODEX_DIR" rev-parse HEAD)
   echo "codex-head-guard: dir=$CODEX_DIR CUR=$CUR HEAD_SHA=$HEAD_SHA"
   ```

   Equal → launch.

   Different, and `$CODEX_DIR` is a `bench` worktree (the state map's
   `path` for `<N>`) → the PR gained commits after provisioning. Move the
   branch forward, staying on it (reference.md §3).

   Different, and `$CODEX_DIR` is **not** a `bench` worktree → do NOT move
   it. This is the user's own checkout, and a review is not worth rewriting
   what they have checked out. Skip Codex and record
   `invalid — working tree is not at the PR head`.

   **Never detach.** Never check out a raw SHA. Every checkout this skill
   makes lands on a named branch; a detached worktree is invisible to
   `bench --archive`, which finds worktrees by their branch line.
4. **Launch in the background** against that directory, output to a file
   (reference.md §4 for flags and output shape):
   ```bash
   node "$COMPANION" adversarial-review --cwd "$CODEX_DIR" --base "$BASE" --scope branch > codex-out.txt 2>&1 &
   ```
   Do not wait. Continue to Phase 3.

## Phase 3 — Criteria paths + dispatch

Resolve the inputs of "Load criteria" in `$CORE` without running it: which
of REVIEW.md, the CLAUDE.md chain and the stack checklist
(`.claude/skills/code-review/stacks/<stack>.md`) exist, plus `HEAD_SHA`,
`BASE_SHA` and the PR title for the Lane fields. Do not read the diff beyond
`--stat` — the lanes read it.

Run "Load intent" in `$CORE` with the PR body and the branch name. Record
its `Intent:` line for the sticky.

A later round reviews the fix commits on their own too. The last reviewed
SHA is the `Head` in the existing sticky:

```bash
PREV=$(gh api "repos/$OWNER/$REPO/issues/<N>/comments" --paginate \
  -q '.[] | select(.body | contains("<!-- inquest:sticky -->")) | .body' \
  | sed -n 's/^Head `\([0-9a-f]*\)`.*/\1/p' | head -1)
[ -n "$PREV" ] && [ "$PREV" != "$HEAD_SHA" ] && git merge-base --is-ancestor "$PREV" "$HEAD_SHA" \
  && echo "Since: git diff $PREV..$HEAD_SHA" || echo "Since: none"
```

A force-push that drops `PREV` from the history gives `Since: none`; the
full diff still runs.

Then run "Dispatch" in `$CORE`: send the Lane fields — the worktree path,
`git diff <BASE_SHA>...<HEAD_SHA>`, the `Since:` line, the PR title, the intent file path or
`none — <reason>`,
and the criteria paths — to lanes A, B, C and D in one message as fresh
`occam:review-lane` agents (lane D on `code-simplifier` when listed, per
"Dispatch"), never `fork`. Do not wait — continue to
Phase 4 while they run beside Codex.

**REVIEW.md is criteria only**, applied verbatim by the lanes and the
judge — scope per the Non-negotiables row. REVIEW.md absent → `$CORE`
"Standard criteria fallback" and its "Always flag" list.

## Phase 4 — Prior review state + CI (PR mode only)

Resolve `OWNER`, `REPO`, `HEAD_SHA`, `ME` once (reference.md §1 — retry
transient failures). Pull in parallel (reference.md §2): existing reviews + issue comments,
every review thread through paginated GraphQL, CI checks.

- **Dedup before posting, two signals.** Structural: same `path` within ±5
  lines. Semantic: same failure mode in the body. Both match → no new thread;
  reply via `in_reply_to_id` or stay silent. Bot SUMMARY tables (no anchor)
  get the semantic pass only. This dedup decides where a judge finding
  posts, never whether it counts — it stays in the sticky and the score.
- **Own output.** Own sticky (marker `<!-- inquest:sticky -->`) → update in
  place, never a finding. Own open inline threads (`user.login == $ME`) →
  match by path/window/failure-mode: still open → reply or stay silent; fixed
  → optionally resolve; no match → genuinely new thread.
- **Prior threads file.** Write one file outside the repo (`mktemp`): per
  thread its path and line, resolved and outdated state, and each comment
  with its author, the author's permission, and the body. Get each
  replier's permission once (reference.md §2). Its path goes in the
  `Prior threads:` line of the Judge fields.
- **Distrust resolved threads.** Resolution is a claim. The judge verifies
  it in the code and applies "Declines" in `$CORE`. An author who dismisses
  a valid Critical or Warning does not clear it.
- **Score only what the judge confirms.** A bot's word alone never moves
  the score; prior bot findings reach the judge as data, not as findings.
- **CI feeds the verdict.** A failing check on the reviewed head blocks a
  clean approve. Required-status is not knowable read-only — assume a failing
  check is merge-blocking unless it is a known false positive, and state the
  assumption in the sticky.

## Phase 5 — Collect the lanes

Wait for lanes A, B, C and D. Check each report: a `Checked:` line per
assigned distrust pass plus the always-flag scan, and every finding in the
`Finding` shape with a `location` inside the diff. A lane missing a
`Checked:` line is re-run with the same fields. Together the four reports
must name all eight passes. A re-run that fails again → record
`Lane <X>: not covered — <reason>` and send that line to the judge in the
lane's place. Never fill the gap yourself. Keep the reports verbatim for the judge; do not
summarise, filter, or grade them here. "Review" in `$CORE` runs only inside
the lanes and the judge.

## Phase 6 — Codex results (collect)

**`--manual-codex`:** the external pass is the user's pasted Codex output.
Not pasted yet → print `Waiting for the Codex output. Paste it as your next
message, or say skip.` and STOP the turn; resume here on the next message
with every todo still open. Head guard on the paste: the `Reviewed HEAD:`
line must equal `$HEAD_SHA` → Codex line reads
`pasted from chat at <HEAD_SHA> — <verdict>` (SHA in backticks, as the
template shows). Different SHA → `invalid — chat reviewed <sha>, PR head is
<HEAD_SHA>`, and the findings do not reach the judge. No `Reviewed HEAD:`
line → `pasted from chat, HEAD unverified — <verdict>`; findings reach the
judge marked unverified. User says `skip` → `skipped — manual codex declined
by user`. Then go to Phase 7.

Otherwise collect the Phase 2 launch now: not finished after Phase 5 → wait
here (poll the output file), never abandon it. Parse the tail — the last
assistant-message JSON carries `verdict` and `summary`; findings precede it
(reference.md §4). Phase 2 never detaches, so there is no prior ref to
restore. If the launch was skipped, confirm the recorded verbatim
reason — a silent skip is FORBIDDEN. Never report a wrong-HEAD run as a real
pass.

Do not merge here. The Codex findings go to the judge verbatim as the
external pass.

## Phase 7 — Judge

Run "Judge" in `$CORE`: one fresh `occam:review-judge` agent with the four
lane reports, the Codex output (or the recorded skip reason), and the rest
of the Judge fields. The judge dedups, verifies every finding against
the tree, drops what it cannot confirm with a reason, and scores per
REVIEW.md, else `$CORE` "Score" (start at 10; Critical −3..−5, Warning
−1..−2, missing tests −1; floor 1). Non-0–10 rubric → normalize to 0–10
before comparing. Approve threshold is 9.

The judge ends with `Score: pending prove` → run "Prove" in `$CORE` in the
`bench` worktree. Get the author's permission first; a bot or an unknown
login has none:

```bash
PERM=$(gh api "repos/$OWNER/$REPO/collaborators/$PR_AUTHOR/permission" -q .permission 2>/dev/null || echo none)
```

Send the prover results to the judge per "Judge" in `$CORE`, step 5. Its
second report is final. Print its `Lanes:` line to the terminal, not the
sticky: a lane that raises many findings the judge drops needs a sharper
agent file.

Map `sources` to the sticky label: lanes and Codex → `(both)`; lanes only →
`(primary)`; Codex only → `(codex)`. Add the proof state after it:
`(primary, proven)`, `(both, not proven)`. Adopt findings and score
unchanged.

Then run "Assess" in `$BAIL_DIR/SKILL.md` in one fresh `general-purpose`
subagent, never `fork`. Give it the scope, the PR number, `$BAIL_DIR`, and
the judge's final report, so its `proof:` lines count as evidence. Its
`Merge risk` line and gap lines go in the sticky unchanged. The line
informs; it does not move the score or the event.

## Phase 8 — Output and side effects

### Pre-post gate (PR mode — run before any write)

Decide the event and build the findings first, then confirm every item. Any
failure → STOP, report, fix. No write call until all pass:

1. Codex ran at the PR head — `codex-head-guard:` shows `CUR` == `HEAD_SHA`
   and the sticky's Codex line carries that SHA; under `--manual-codex` the
   pasted `Reviewed HEAD:` equals `HEAD_SHA` — or the Codex line states the
   verbatim skip/invalid/unverified reason.
2. Provenance SHAs came from the PR (`headRefOid`/`baseRefOid`/merge-base),
   not a local ref.
3. `Verdict:` matches the final `event` (Approve↔`APPROVE`, Request
   changes↔`REQUEST_CHANGES`, Comment↔`COMMENT`).
4. `$ME` and `$PR_AUTHOR` resolved; if equal, Rule 0 applied.
5. Under `--dry-run`: zero writes so far.
6. Every finding: severity, in-diff `file:line`, concrete fix, failure mode;
   dedup ran. Findings and score are the judge's, unchanged — or carry an
   `Orchestrator note:`.
7. `check-sticky.sh` printed `OK`:
   ```bash
   bash "$SKILL_DIR/check-sticky.sh" sticky.md
   ```
8. `check-leaks.sh` printed `OK` for every text that posts: no local
   path, no token, no key. A hit in a repro → replace the path with one
   relative to the repo, or drop the Repro block and keep `proof:`.
   Every shot to upload passed the image check under "Repro artifact and
   shots".
   ```bash
   bash "$SKILL_DIR/check-leaks.sh" review.json sticky.md "$HOME/.claude/inquest/<owner>-<repo>-<N>/repro.md"
   ```
9. The PR head did not move since the review. Run it again right before the
   write, after the user confirms:
   ```bash
   [ "$(gh pr view <N> --json headRefOid -q .headRefOid)" = "$HEAD_SHA" ] && echo HEAD_OK
   ```
   No `HEAD_OK` → do not post. Tell the user the PR moved to a new head,
   and offer a new round.

### Review event

- **Rule 0 — self-authored overrides all.** `$ME` == `$PR_AUTHOR` → `event =
  COMMENT` (GitHub 422s both APPROVE and REQUEST_CHANGES on own PRs).
  Rationale goes in the body. No labels. Skip the rules below.
- **Rule 1** — score ≥9 → `APPROVE`; <9 → `REQUEST_CHANGES`.
- **Rule 2 — CI gate after Rule 1.** Failing check that is a real defect →
  `REQUEST_CHANGES`. Failing check you cannot dismiss (flake/unrelated) → no
  approve; `COMMENT`, name the check. Acknowledged false positive → APPROVE
  may stand; name the check with "dismiss before merge".
- **Rule 3 — coverage gate.** A lane recorded as not covered → no approve;
  `COMMENT`. The sticky names the lane and the reason.

### Confirm with the user (PR mode — after the gate, before any write)

Ask the user before you post. Use AskUserQuestion with: the event, the score,
the finding count, and the full sticky body visible (preview or preceding
message). The preview shows `<SHOT url>` placeholders and says that Post
also publishes the `Inquest repro` artifact. Options: post / edit first /
abort.

- **Post** → continue to Post below.
- **Edit** → apply the requested change, re-run `check-sticky.sh` and any
  affected gate item, ask again.
- **Abort** → stop; write nothing; report the computed verdict to the
  terminal.
- **No question tool in the session** → print the review payload and the
  sticky body, then STOP. Do not post. The user replies with "post" to
  continue.

Local mode and `--dry-run` skip this step — they write nothing.

### Post

Order: gate item 9 (`HEAD_OK`), then `repro-artifact.sh` (see "Repro
artifact and shots"), then fill the `<img>` lines, then the reviews POST.

Inline threads + verdict are ONE reviews POST — `event`, `body`, `comments[]`
in a single payload (reference.md §5).

**Review body: one sentence, two at most.** GitHub reviews are immutable —
every re-run adds a new one to the timeline, so the body must not repeat the
assessment (the sticky carries it and is updated in place). Shape:
`<verdict rationale in one clause> — score and detail in the sticky; findings
in the inline threads.` No findings, no summary prose, no praise paragraphs.

Labels per event (reference.md §6):
approve adds `claude-approved`, request-changes/downgrade removes it,
self-author touches none.

### Sticky summary

One issue comment, marker-wrapped, updated in place on re-run
(reference.md §8 for post/update commands; §7 for provenance SHAs).

Build it mechanically:

```bash
cp "$SKILL_DIR/sticky-template.md" sticky.md
# fill every <…> placeholder, then:
bash "$SKILL_DIR/check-sticky.sh" sticky.md   # must print OK
```

**The sticky is a summary — inline threads carry the detail.** Style rules
(the validator enforces the shape and a 40-line cap):

- Assessment: 2–5 sentences of prose. What the PR does, what blocks or clears
  it. On a re-run, lead with what changed since the last reviewed SHA and
  which prior findings are now fixed.
- Findings: one line each — `- [Severity] \`file:line\` — failure mode + fix
  direction. (source, proof state)`. Never restate the inline thread body.
  The inline thread of a proven finding ends with the prover's repro, so
  the author can run it (reference.md §5):

  ````markdown
  Proof scope: <the judge's scope line>

  <img width="790" alt="file:line at <first 8 of HEAD_SHA>" src="<SHOT url>" />

  <details>
  <summary>Repro</summary>

  `.prove/2/test_total.py`
  ```python
  <the prover's source, verbatim>
  ```

  Run from the repo root: `<repro command>`
  ```text
  <the prover's output lines>
  ```

  </details>
  ````

  The blank lines inside `<details>` are load-bearing: without them GitHub
  shows the fences as plain text. Plausible and rejected findings post no
  Repro block. Omit the `<img>` line when the finding has no hosted shot.

  **Repro artifact and shots.** Every posted round publishes one pull
  request artifact named `Inquest repro` at `HEAD_SHA`, and its attachment
  URLs host the shots. Write `"$HOME/.claude/inquest/<owner>-<repo>-<N>/repro.md"`, outside the PR's worktree;
  `mkdir -p` its folder first. Every block names this full path: a random
  temp dir is unknown to later Bash calls, `$HOME` keeps it from other
  users, and the repo and PR keep two reviews apart. The file holds one
  `## <file:line>` section per proven finding: its proof scope, its run
  command, and its source and output, each in a fence longer than any
  backtick run inside it. A round with none holds the one line
  `No proven finding at <first 8 of HEAD_SHA>.`
  Read each PNG in `$TMPDIR/prove-<sha>/`. A shot that shows a token, a
  local path, or personal data that is not a `.claude/proof.json` user → do
  not upload it. After the user picks **Post** and gate item 9 prints
  `HEAD_OK` (see the Order under "Post"), run:

  ```bash
  sh "$SKILL_DIR/repro-artifact.sh" "<PR url>" "$HEAD_SHA" "$HOME/.claude/inquest/<owner>-<repo>-<N>/repro.md" <png>...
  ```

  Each `SHOT <png> <url>` → the `<img>` line on that finding's thread.
  `SHOTS_SKIPPED <why>` → print it and the PNG paths, drop the `<img>`
  line of each finding with no `SHOT` line, and post. The publish needs the `github/gh-pr-artifact` extension
  (`/occam:proof --setup`) and the Pull Request Artifacts feature preview.
- Declined findings: one `Declined:` line, each `file:line` with the
  author's reason. Omit the line when nothing was declined.
- One sentence for the cleared passes ("Four lanes, Codex and the judge
  ran in fresh sessions; prior threads verified, not re-raised."). The
  fallback line from `$CORE` "Dispatch" (in-session, or
  occam agents not listed) is named here when it fired,
  and so is every lane not covered. Security or hygiene get a sentence ONLY when
  something failed or deserves note — no pass/fail tables, no empty sections,
  no boilerplate.
- Footer: `Head`/`Base` line, `Codex:` + `CI:` line, `Intent:` line, `Verdict:`
  line — exact
  shapes from the template. The `Verdict:` value derives from the FINAL event,
  not the score.

### Watch

After the post, start `watch.sh` in the background. It polls the PR with
`gh` and starts the next round in this session when the PR is ready:

- the author re-requested your review, or
- every thread inquest opened is resolved **and** the head moved past the
  reviewed SHA.

The watcher only starts the round. It never posts, and it never approves.
The next round asks the user before it posts, as every round does.

When the PR is merged or closed, the watcher sends
`/occam:bench --archive <N>` to the same session instead. `bench` refuses
to remove a worktree with uncommitted files or unpushed commits, so the
cleanup never loses work.

Skip it, and print the reason in one line, when any of these is true:
local mode, `--dry-run`, `--no-watch`, or `--archive`. On `APPROVE`, stop a
running watcher for `<N>` and start one with `--archive-only`: it waits for
the merge or close and sends only the archive.

State lives next to the bench map, one entry per PR:

```bash
WATCH="$MAIN_ROOT/.claude/worktrees/.inquest-watch.json"
[ -f "$WATCH" ] || echo '{}' > "$WATCH"
ROUND=$(( $(jq -r --arg n "<N>" '.[$n].round // 0' "$WATCH") + 1 ))
OLD=$(jq -r --arg n "<N>" '.[$n].pid // empty' "$WATCH")
# A stale pid can belong to another process by now; kill only a watcher.
[ -n "$OLD" ] && ps -p "$OLD" -o command= 2>/dev/null | grep -q watch.sh && kill "$OLD"
```

`ROUND` above 3 → start it with `--archive-only` and print
`watch: review rounds stopped after 3 — run /occam:inquest <N> by hand; archive still watched`.

Else start one watcher, with this session as its target. Pass both target
flags every time; the script ignores an empty one:

```bash
LOG="$MAIN_ROOT/.claude/worktrees/.inquest-watch-<N>.log"
ONLY=""   # --archive-only after APPROVE or after round 3
nohup sh "$SKILL_DIR/watch.sh" $ONLY --repo "$OWNER/$REPO" --pr <N> --sha "$HEAD_SHA" \
  --path "$(git rev-parse --show-toplevel)" \
  --pane "${HERDR_PANE_ID:-}" --wt-id "${SUPACODE_WORKTREE_ID:-}" \
  --rex-session "${REX_SESSION:-}" --rex-block "${REX_BLOCK:-}" > "$LOG" 2>&1 &
PID=$!
tmp=$(mktemp)
jq --arg n "<N>" --argjson pid "$PID" --argjson r "$ROUND" --arg sha "$HEAD_SHA" \
   '.[$n] = {pid:$pid, round:$r, sha:$sha}' "$WATCH" > "$tmp" && mv "$tmp" "$WATCH"
echo "watch: round $ROUND, pid $PID, log $LOG"
```

With no pane, no Rex block and no supacode worktree, the watcher sends a macOS
notification and writes the command to continue into its log. It exits
after one trigger or one archive, and when the worktree is gone.

### PR hygiene

Pull `gh pr view <N> --json title,body`, grade per `$CORE` "PR hygiene".
Mention in the sticky only what fails.

### Local mode

Print the review in `scrutiny`'s output shape, score first. No posts, no
labels, no edits.

### `--dry-run`

Every phase, todo, and gate runs — including Codex and the sticky
cp + validate. Zero writes, no confirmation prompt, no `repro-artifact.sh`
run. Print `"$HOME/.claude/inquest/<owner>-<repo>-<N>/repro.md"`, the review JSON
payload, the sticky body, and the final event (noting if Rule 0 or the CI gate
moved it). `--archive` is also skipped — print that it would archive.

### `--archive`

PR mode only, the final operation after posting — nothing runs after it.
Stop the PR's watcher first (the same guarded `kill` as in "Watch", then
delete the entry). Then delegate to `bench --archive <N>`.
