# Working on occam

Occam is a plugin and a single-plugin marketplace for Claude Code and
Codex. Skills are Markdown. The hooks and helpers use Node.js and shell
scripts with no build step.

## Layout

```
.claude-plugin/
  plugin.json        identity + version
  marketplace.json   marketplace + the same version, twice
agents/              review-lane, review-judge, review-prover: the review roles
skills/              razor, scrutiny, inquest, bail, bench, proof, ledger, lens
  razor/digest.md    what the hooks inject; SKILL.md holds the full rules
  lens/rex.mjs       open or reuse a terminal-browser pane in Rex
  lens/core.mjs      validate input, build the page and check the browser result
  lens/page.html     live page template with examples in fixtures/
hooks/
  hooks.json         four command-hook events for Razor
  razor-config.js    on/off resolution, flag file access
  razor-activate.js  SessionStart, and SubagentStart with `subagent`
  razor-mode-tracker.js  UserPromptSubmit
  razor-skill-gate.js    PreToolUse on Skill: razor loads before any skill
  razor-statusline.sh    [RAZOR] badge
scripts/install-statusline.sh
tests/razor-config.test.js
tests/razor-activate.test.js
tests/razor-skill-gate.test.js
tests/inquest-watch.test.js
tests/repro-artifact.test.js
tests/artifact.test.js
tests/ledger-pof.test.js
tests/proof-sh.test.js
tests/sticky-update.test.js
tests/prove-scratch.test.js
tests/bench-sweep.test.js
tests/check-leaks.test.js
tests/check-sticky.test.js
tests/bail-level.test.js
tests/lens-core.test.js
tests/lens-rex.test.js
```

There is no `commands/` directory. Skills are invoked directly, bare
(`/razor`) or namespaced (`/occam:razor`).

## Release loop

Every change a user must receive needs a version bump. The plugin is
installed from the pushed remote, not from this working copy, so an unbumped
push reaches nobody.

```bash
node --test tests/*.test.js          # must pass

# bump the version in BOTH manifests — three occurrences total
sed -i '' 's/"version": "1.2.0"/"version": "1.3.0"/g' \
  .claude-plugin/plugin.json .claude-plugin/marketplace.json

git add -A && git commit && git push

claude plugin marketplace update occam
claude plugin update occam@occam
# then restart Claude Code
```

`marketplace.json` carries the version twice: once under `metadata`, once in
the `plugins` entry. `plugin.json` carries it once. All three must agree, or
the update will not be offered.

### Version rules

- **patch** — a fix inside a skill body or hook that changes no contract.
- **minor** — a new command, flag, or backend; a behaviour change a user
  would notice.
- **major** — a rename, a removed skill, or a changed state-file shape.

## Testing

```bash
node --test tests/*.test.js
```

Use the glob. `node --test tests/` fails on this Node — it resolves the
directory as a module.

Validate the plugin with `claude plugin validate .`. In Rex, run
`/lens --setup` or `$occam:lens --setup` and check that another view
opens a tab in the same side pane. The Node tests stub both CLIs.

Two test layers. `tests/razor-config.test.js` unit-tests the only file with
branching logic. `tests/skill-invariants.test.js` asserts the invariants
below (trigger phrases, load-bearing headings, the sticky marker's five
files, version agreement) — structural regressions fail here, free and
deterministic. Behavioral regressions — razor getting verbose, a review
missing a planted bug — are covered by `evals/` (see `evals/README.md`),
which invokes the real model; run it before a release that touches a skill
body. The hooks are verified by running them:

```bash
C=$(mktemp -d); X=$(mktemp -d)

# off by default
CLAUDE_CONFIG_DIR=$C XDG_CONFIG_HOME=$X node hooks/razor-activate.js      # -> OK

# on, and the skill body is found
CLAUDE_CONFIG_DIR=$C XDG_CONFIG_HOME=$X RAZOR_DEFAULT_MODE=on \
  node hooks/razor-activate.js | head -1                                  # -> RAZOR MODE ACTIVE

# the tracker, on every accepted form
echo '{"prompt":"/occam:razor"}' | CLAUDE_CONFIG_DIR=$C XDG_CONFIG_HOME=$X \
  node hooks/razor-mode-tracker.js
cat $C/.razor-active                                                      # -> on

# the badge
CLAUDE_CONFIG_DIR=$C bash hooks/razor-statusline.sh                       # -> [RAZOR]
```

Always pass `CLAUDE_CONFIG_DIR` and `XDG_CONFIG_HOME` at a temp dir. Without
them the hooks read and write your real state.

## Invariants

Break one of these and the failure shows up at review time, not install time.

**`hooks/` and `skills/` must stay siblings.** `razor-activate.js` reads the
digest at `path.join(__dirname, '..', 'skills', 'razor', 'digest.md')`.
Moving either directory breaks it silently — the hook falls back to printing
the banner alone.

**Razor injects the digest, never the full SKILL.md.** Claude Code shows the
model only a 2 KB preview of hook output over 10 KB, and SKILL.md is past
that. `razor-activate.js` prints `skills/razor/digest.md` plus the path to
SKILL.md at startup, resume, clear, and compact, and as SubagentStart context.
`compact` passes `keep`, so a session-only `/razor` survives. A rule that
must reach every session goes in the digest too; `tests/razor-activate.test.js`
holds the size limit and the BUILD rules.

**Every skill waits for the full razor skill.** The digest line alone lost to
the superpowers "process skills first" rule, and a list of planning skills
missed a bug fix that still designed a plan. While razor is on,
`razor-skill-gate.js` denies every Skill call but `occam:razor` until the
transcript, after its last compaction, shows razor loaded. It fails open on
any error.

**Razor stays off by default.** `isEnabledByDefault()` returns `false` unless
`RAZOR_DEFAULT_MODE=on` or the config file says `{"enabled": true}`. A plugin
must not compress a teammate's output without asking. There is a test for
this; do not weaken it.

**Keep the `tldr` trigger phrases in the `razor` description.** People type
"tldr mode". The description carries those phrases and the tracker regexes
match `(?:tldr|razor)`. Everything razor prints back says razor.

**The tracker must accept the namespaced form.** `CMDS` holds `/razor`,
`/occam:razor` and `/razor:razor`. Claude Code namespaces a plugin's skills,
so dropping the namespaced form makes the hook stop firing for the command
most people use.

**Never detach a checkout.** Every worktree this plugin creates lands on a
named branch: the PR's own `headRefName` (tracking `origin`), or
`inquest/<N>` for a fork PR. `git worktree add <path> <sha>` detaches, which
is why `bench` passes `-b`. A detached worktree has no `branch` line in
`git worktree list --porcelain`, and `bench --archive` finds worktrees by
that line. The state map records the branch.

**Never delete a real PR branch with work on it.** A same-repo worktree is on
the PR's branch, and the user may commit there. `bench` never deletes an
existing same-repo branch on provision, and `--archive` stops on
uncommitted files or unpushed commits.

**inquest hands off before its todos.** When `bench` finds a claude agent in
the worktree (`hw` starts one), inquest sends it `/occam:inquest <N>` via
`herdr agent prompt` and stops. On supacode it opens a worktree tab that runs
`claude '/occam:inquest <N>'`. With neither it prints
`cd <worktree> && claude '/occam:inquest <N>'` and stops. It never reviews
in the calling session. Never `claude -p`: no question tool, so it cannot
post.

**The watcher never posts.** After a non-approve post, inquest starts
`skills/inquest/watch.sh` in the background. It triggers the next round on a
re-requested review, or on all inquest threads resolved plus a new head SHA.
It only sends `/occam:inquest <N>` to the session; that round still asks
before it posts. One watcher per PR, three review rounds at most. A merged
or closed PR sends `/occam:bench --archive <N>` instead, also after an
approve (`--archive-only`). `tests/inquest-watch.test.js` covers every
decision with a fake `gh`.

**The sweep only reads.** `skills/bench/sweep.sh` marks a worktree `safe`
only when its PR is merged or closed, the tree is clean, and `HEAD` is in
the PR's history or on a remote. The removal goes through "Archive flow",
which checks again. `tests/bench-sweep.test.js` builds real worktrees.

**The sticky marker lives in five files.** `<!-- inquest:sticky -->` appears
in `skills/inquest/sticky-template.md` (line 1), in `check-sticky.sh` which
validates that exact line, in `reference.md` which greps for it to find an
existing sticky, in `sticky-update.sh` which edits only a comment that holds
it, and in `SKILL.md` which names it in the dedup rule. Change
all five together — `grep -rl 'inquest:sticky' skills/inquest/` lists them.
Proof:

```bash
cp skills/inquest/sticky-template.md /tmp/s.md
bash skills/inquest/check-sticky.sh /tmp/s.md
```

It must complain about unfilled `<…>` placeholders and never about the
marker.

**The review core is shared by heading.**
`skills/scrutiny/review-core.md` is the single source of truth for the
review engine; both `scrutiny` and `inquest` run its sections by name, and the lane and
judge agents in `agents/` read its sections by name.
Renaming a heading there breaks a caller with no error. The load-bearing
headings:

```
Scope resolution · Load criteria · Load intent · Review · Dispatch · Judge
Prove · Score · PR hygiene · Standard criteria fallback
```

The three skills ship together for this reason. `inquest` and `proof` also
run the "Assess" section of `skills/bail/SKILL.md` by name, and
`check-sticky.sh` runs `skills/bail/level.sh`; the level never comes from
the model. `inquest` alone is
incomplete.

**The review never runs in the calling session.** "Dispatch" sends four
lanes to fresh `occam:review-lane` agents (lane D to the `code-simplifier`
agent when the session lists it, suggestions only) and "Judge" merges and scores in
a fresh `occam:review-judge`; the calling session only orchestrates. The
files in `agents/` are the only copy of each role's prompt. Their `tools:`
lists remove the Edit tool from every occam agent and the Write tool from
lanes and the judge; Bash can still write, so "Do not modify files" stays
the guard. Lane D on `code-simplifier` keeps its own tools; only its
suggestions-only line stops it from editing. `review-core.md` lists the fields each agent gets. An agent missing
from the session's list → `general-purpose` with the agent file, printed. A session that wrote the
diff grades its own plan, so `fork` is forbidden and the orchestrator may
not add, drop, or regrade a finding. The lanes together must own all eight
distrust passes and all five categories; the invariants test checks the
lane table. No Agent tool → the loud inline fallback, never a silent one.
"Prove" sends each Critical and Warning to a fresh `occam:review-prover` that runs a repro
under `.prove/`; the judge applies the outcome and scores. Provers run only
in local mode or when the PR author has write access. A proven finding
carries the prover's source and output: inquest posts them in a collapsed
Repro block on its inline thread, scrutiny prints them, and a copy stays in
`$TMPDIR/prove-<sha>/`. `prove-scratch.sh` does that copy and the only
delete, and `sticky-update.sh` does the only edit of a posted comment: a
repo's "ask" rules on `rm -rf $VAR` and `gh api -X PATCH` would stop each
round twice. `check-leaks.sh` gates every posted text for local
paths and secrets.
When the repo has `.claude/proof.json`, "Prove" starts the dev server once
with the `proof` helpers, under its own `PROOF_HOME`, and provers can prove
a page in the app with `agent-browser`. `proof_server_start` refuses a
server from another checkout (`SERVER_OTHER_TREE`). No config → provers
work as before. Every proof carries a `scope:` line, what the repro ran
against and what it did not cover; the thread posts it. After the user
picks Post, each round publishes its `Inquest repro` pull request artifact at
the head SHA through `skills/inquest/repro-artifact.sh`, and shots post as
`<img>` on the thread from that artifact's attachment URLs.
`check-leaks.sh` cannot read an image, so the orchestrator looks at each PNG
first. Any publish failure → `SHOTS_SKIPPED`, and the post goes on.

**Every artifact publish goes through `skills/proof/artifact.sh`.** Its
header lists its checks. It passes `GH_TOKEN=$(gh auth token)`: the
`gh-pr-artifact` extension can read a stale keyring token and get `404`.
`proof/artifact.sh` runs `../inquest/check-leaks.sh`, `inquest/repro-artifact.sh`
runs `../proof/artifact.sh`, and `ledger` sources `proof/proof.sh`, so
`proof`, `inquest` and `ledger` ship together too.
`/proof` publishes the `POF` artifact after the session reads frames sampled
from the video, or leaves a copy of the video pending under
`~/.claude/proof/out/pof-<hash of repo and branch>/` until `/ledger pr`
publishes it. A dirty, changed, unchecked, rejected, or off-target recording drops that dir.
`ledger` publishes it only to a PR that holds its commit, and finds the link
with `gh pr-artifact list --commit all`: the default lists only the head
commit's artifacts. Every failure prints `ARTIFACT_SKIPPED` or, per file, `ASSET_MISSING`, and the
caller goes on.

**lens stays out of subagents.** The razor rule says main session only,
because the digest also reaches SubagentStart and nobody sees a subagent's
chat.

## Before you release

1. `node --test tests/*.test.js` passes.
2. `grep -rn 'tldr' skills/ | grep -v 'skills/razor/SKILL.md'` returns
   nothing. The only `tldr` outside the razor description is the tracker's
   `(?:tldr|razor)` alternation.
3. The sticky validator accepts its own template (above).
4. `/inquest <N>` against a throwaway PR. This is the one that matters:
   `inquest` is the only skill that writes to GitHub, so a bad reference
   fails during a review, not during install. Confirm `bench` prints its
   backend, the branch is the PR's `headRefName`, the review hands off to
   the worktree's claude pane, and the validator prints `OK`.
5. `BENCH_BACKEND=git /bench <N>` — the fallback path a teammate with no
   workspace manager gets. Do not test this by stripping `PATH`; that removes
   `gh`, which lives in `/opt/homebrew/bin`, and the flow fails before it
   reaches the backend.
6. `/inquest` with `codex` unavailable. The sticky's Codex line must read
   `skipped — codex CLI not installed`. A silent skip is a failure.

## Conventions

Conventional commits. Skill prose is written in the register of the skill it
lives in. Durable decisions go in `docs/decisions.md`; read it before you
re-open one. Commit messages are full sentences with articles, active voice, and
say **why**, not only what.
