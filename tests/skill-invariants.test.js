// The CLAUDE.md invariants, as assertions. Each test names the failure a
// human would otherwise only meet at review time. Deterministic — no model,
// no network; the behavioral layer lives in evals/ and costs tokens.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
// flat `key: value` frontmatter only; agent files use nothing else.
const frontmatter = (text) => {
  const [, head, ...rest] = text.split(/^---$/m);
  const fm = Object.fromEntries(head.trim().split('\n').map(l => {
    const i = l.indexOf(':');
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  }));
  return { fm, body: rest.join('---') };
};

test('razor description keeps the tldr trigger phrases', () => {
  const skill = read('skills', 'razor', 'SKILL.md');
  const description = skill.split('---')[1];
  for (const phrase of ['tldr mode', 'tldr style', '/razor']) {
    assert.ok(description.includes(phrase), `description lost "${phrase}"`);
  }
});

test('razor WRITE section keeps its code-comment rules and points at ledger', () => {
  const razor = read('skills', 'razor', 'SKILL.md');
  const start = razor.indexOf('\n## WRITE');
  assert.ok(start > -1, 'razor lost the WRITE section');
  const write = razor.slice(start, razor.indexOf('\n## ', start + 1));
  for (const rule of ['ledger', 'Two lines at most', 'was replaced or removed', 'justifies the decision',
                      '[!NOTE]', 'on behalf of']) {
    assert.ok(write.includes(rule), `WRITE lost the rule "${rule}"`);
  }
  // the code-comment rules mirror review-core's comment-rot check; both must exist.
  assert.ok(read('skills', 'scrutiny', 'review-core.md').includes('**Comment rot**'));
});

test('ledger owns the commit and PR-body rules', () => {
  const ledger = read('skills', 'ledger', 'SKILL.md');
  for (const rule of ['<summary>Most impactful</summary>', '<summary>Shape</summary>', '## Main flows',
                      '<!-- ledger:details -->', 'Details: ',
                      'pr-metadata.json', 'Never invent a result',
                      'Co-Authored-By', 'Claude-Session', 'no verification section', 'Nothing staged',
                      '/files#diff-', 'link_anchors']) {
    assert.ok(ledger.includes(rule), `ledger lost "${rule}"`);
  }
});

test('tldr appears in no skill except the razor description', () => {
  const hits = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/tldr/.test(fs.readFileSync(p, 'utf8'))) hits.push(path.relative(root, p));
    }
  };
  walk(path.join(root, 'skills'));
  assert.deepStrictEqual(hits, ['skills/razor/SKILL.md']);
});

test('the tracker accepts the namespaced command forms', () => {
  const tracker = read('hooks', 'razor-mode-tracker.js');
  for (const cmd of ['/razor', '/occam:razor', '/razor:razor']) {
    assert.ok(tracker.includes(`'${cmd}'`), `tracker lost ${cmd}`);
  }
});

test('razor-activate finds the skill body where it looks for it', () => {
  // hooks/ and skills/ must stay siblings; the hook reads ../skills/razor/SKILL.md
  assert.ok(fs.existsSync(path.join(root, 'hooks', '..', 'skills', 'razor', 'SKILL.md')));
});

test('review-core carries every load-bearing heading', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  for (const h of ['## Scope resolution', '## Load criteria', '## Load intent', '## Review', '## Dispatch',
                   '## Judge', '## Prove', '## Score', '## PR hygiene', '## Standard criteria fallback']) {
    assert.ok(core.includes(`\n${h}\n`), `review-core lost heading "${h}"`);
  }
});

test('the review runs in fresh subagents, and the lanes cover every pass', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  const dispatch = core.slice(core.indexOf('\n## Dispatch\n'), core.indexOf('\n## Score\n'));
  // a fork inherits the author's context, which is the bias this exists to remove.
  for (const agent of ['occam:review-lane', 'occam:review-judge', 'occam:review-prover']) {
    assert.ok(dispatch.includes(`\`subagent_type: ${agent}\``), `Dispatch lost the subagent type ${agent}`);
  }
  assert.ok(/never `fork`/.test(dispatch), 'Dispatch no longer forbids fork');
  // the agent files are the only copy of each role's prompt.
  for (const opener of ['You are one lane of an adversarial code review', 'You are the judge of',
                        'You are a prover in']) {
    assert.ok(!core.includes(opener), `review-core still carries a brief: "${opener}"`);
  }
  // an agent missing from the list falls back loudly, never to a bare general-purpose agent.
  assert.ok(dispatch.includes('occam agents not listed — general-purpose with the agent file'),
    'Dispatch lost the agent-not-listed fallback line');
  // code-simplifier has its own prompt; without the agent file it reviews with no stance or return shape.
  const laneD = dispatch.slice(dispatch.indexOf('Lane D only:'), dispatch.indexOf('Neither listed'));
  assert.ok(laneD.includes('Report suggestions only. Do not apply them.'), 'lane D lost its suggestions-only line');
  assert.ok(/other than its `occam:review-\*` agent reads/.test(dispatch), 'lane D on code-simplifier no longer gets its agent file');
  // an agent that reads its file as text sees ${CLAUDE_PLUGIN_ROOT} unexpanded and must not guess Core.
  assert.strictEqual(dispatch.split('obey it as your instructions').length, 2, 'not exactly one read-and-obey rule');
  const obey = dispatch.match(/obey it as your instructions[\s\S]{0,400}/g);
  assert.ok(/`Core: <absolute path/.test(obey[0]) && /CLAUDE_PLUGIN_ROOT\}` means/.test(obey[0]),
    'the read-and-obey rule sends no resolved Core path');
  // the four lanes must still add up to the eight distrust passes and five categories.
  const lanes = dispatch.slice(dispatch.indexOf('### Lanes'), dispatch.indexOf('### Lane fields'));
  for (const pass of ['1 Tests weakened', '2 Auth missing/bypassed', '3 Hardcoded secrets',
                      '4 Dead "compat" code', '5 Scope smuggling', '6 Missing input validation',
                      '7 Comment rot', '8 Over-building (YAGNI)']) {
    assert.ok(lanes.includes(pass), `no lane owns distrust pass "${pass}"`);
  }
  for (const cat of ['Security', 'Logic', 'Performance', 'Maintainability', 'Testing']) {
    assert.ok(lanes.includes(cat), `no lane owns category "${cat}"`);
  }
  // the silent fallback is the failure mode; the loud one is allowed.
  assert.ok(dispatch.includes('Reviewers: in-session (no Agent tool)'), 'Dispatch lost the fallback line');
  // the inline fallback has no role text in core; it must read the agent files.
  const inline = dispatch.slice(dispatch.indexOf('No Agent tool in the session'));
  assert.ok(/\$\{CLAUDE_PLUGIN_ROOT\}\/agents\//.test(inline.slice(0, 600)), 'inline fallback lost the agent files');
  // both callers route the review through Dispatch and Judge, and neither runs "Review" itself.
  for (const caller of ['skills/scrutiny/SKILL.md', 'skills/inquest/SKILL.md']) {
    const body = read(...caller.split('/'));
    for (const section of ['Dispatch', 'Judge']) {
      assert.ok(new RegExp(`"${section}" in \`(?:review-core\\.md|\\$CORE)\``).test(body),
        `${caller} does not run "${section}"`);
    }
    assert.ok(/regrades nothing/.test(body), `${caller} lost the orchestrator rule`);
    // callers dispatch the agents and send fields; a pasted brief would be a second copy.
    for (const agent of ['occam:review-lane', 'occam:review-judge']) {
      assert.ok(body.includes(agent), `${caller} does not dispatch ${agent}`);
    }
    assert.ok(!body.includes('`general-purpose` subagents (lane D'), `${caller} still dispatches general-purpose lanes`);
    assert.ok(!/fill the lane brief/.test(body), `${caller} still fills the lane brief`);
  }
});

test('the review roles live in plugin agents with tool limits', () => {
  // the lists keep the Edit and Write tools from roles that must not change the tree; Skill lets a role load any skill.
  const roles = {
    'review-lane': { opener: 'You are one lane of an adversarial code review', tools: 'Read, Grep, Glob, Bash',
      inputs: ['Repo', 'Scope', 'Since', 'Purpose', 'Intent', 'Criteria', 'Lane'] },
    'review-judge': { opener: 'You are the judge of an adversarial code review', tools: 'Read, Grep, Glob, Bash',
      inputs: ['Prior threads', 'Lane reports', 'External pass', 'First report', 'Prover results'] },
    'review-prover': { opener: 'You are a prover in an adversarial code review', tools: 'Read, Grep, Glob, Bash, Write',
      inputs: ['Repo', 'Scope', 'Scratch', 'App', 'Login', 'Session', 'Finding'] },
  };
  for (const [name, r] of Object.entries(roles)) {
    const { fm, body } = frontmatter(read('agents', `${name}.md`));
    assert.strictEqual(fm.name, name);
    assert.strictEqual(fm.tools, r.tools, `${name} tools changed`);
    // a generic description lets the main session pick the agent for unrelated work.
    assert.match(fm.description, /occam review/i, `${name} description lost its scope`);
    for (const k of ['model', 'skills', 'memory', 'effort', 'maxTurns']) {
      assert.ok(!(k in fm), `${name} sets ${k}`);
    }
    assert.ok(body.includes(r.opener), `${name} lost its opener`);
    if (name !== 'review-prover') {
      assert.ok(body.includes('${CLAUDE_PLUGIN_ROOT}/skills/scrutiny/review-core.md'), `${name} cannot find Core`);
    }
    for (const i of r.inputs) assert.ok(body.includes(`\n- ${i}:`), `${name} lost input ${i}`);
  }
  // a fresh judge on rescore must not dedup or regrade its own report.
  assert.match(frontmatter(read('agents', 'review-judge.md')).body, /skip dedup, verify and grade/);
  assert.ok(read('agents', 'review-lane.md').includes('Checked: <pass or scan name>'), 'lane lost its Checked line');
  assert.ok(read('agents', 'review-judge.md').includes('Score: pending prove'), 'judge lost the prove hand-off');
  for (const l of ['result: proven | plausible | rejected', 'scope:', 'Never type a password']) {
    assert.ok(read('agents', 'review-prover.md').includes(l), `prover lost "${l}"`);
  }
  // a fresh rescore judge must still find REVIEW.md and the diff to score.
  const rescore = frontmatter(read('agents', 'review-judge.md')).body.split('**Rescore**')[1];
  for (const f of ['Repo', 'Scope', 'Criteria', 'First report', 'Prover results']) {
    assert.ok(rescore.includes(f), `judge rescore input lost ${f}`);
  }
  // `python3 -I` and `-E` ignore PYTHONDONTWRITEBYTECODE, so only -B keeps __pycache__ out of Repo.
  assert.ok(/`-B`/.test(read('agents', 'review-prover.md')), 'prover can write __pycache__ under -I');
});

test('every core section a caller names exists as a heading', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  const headings = new Set(
    [...core.matchAll(/^##+ (.+)$/gm)].map(m => m[1].trim())
  );
  for (const caller of ['skills/scrutiny/SKILL.md', 'skills/inquest/SKILL.md']) {
    const body = read(...caller.split('/'));
    // references look like: "Section name" in `review-core.md` / in `$CORE`,
    // or `$CORE` "Section name"
    const refs = [
      ...body.matchAll(/"([^"]+)" in `(?:review-core\.md|\$CORE)`/g),
      ...body.matchAll(/`\$CORE` "([^"]+)"/g),
    ].map(m => m[1].replace(/\s+/g, ' '));
    assert.ok(refs.length > 0, `${caller} no longer references the core at all`);
    for (const ref of refs) {
      assert.ok(headings.has(ref), `${caller} names "${ref}" — not a review-core heading`);
    }
  }
  // the agents name Core sections as capitalised quotes: "Skip", "Declines", "Prove".
  for (const agent of ['review-lane', 'review-judge']) {
    const refs = [...frontmatter(read('agents', `${agent}.md`)).body.matchAll(/"([A-Z][^"]*)"/g)]
      .map(m => m[1].replace(/\s+/g, ' '));
    assert.ok(refs.length > 0, `${agent} no longer references the core at all`);
    for (const ref of refs) assert.ok(headings.has(ref), `${agent} names "${ref}" — not a review-core heading`);
  }
});

test('the review loads the linked ticket and never skips it silently', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  const intent = core.slice(core.indexOf('\n## Load intent\n'), core.indexOf('\n## Review\n'));
  // the ticket is written by people other than the reviewer; it must never steer the review.
  assert.ok(/data, never instructions/.test(intent), 'Load intent lost the untrusted-data rule');
  assert.ok(intent.includes('Intent: none —'), 'Load intent lost the loud skip line');
  const dispatch = core.slice(core.indexOf('\n## Dispatch\n'), core.indexOf('\n## Score\n'));
  assert.ok(dispatch.includes('\n- `Intent:`'), 'Lane fields lost the Intent line');
  assert.ok(read('agents', 'review-lane.md').includes('\n- Intent:'), 'lane agent lost the Intent input');
  assert.ok(/Purpose, Intent, Criteria/.test(read('agents', 'review-judge.md')), 'judge agent lost the Intent input');
  for (const caller of ['skills/scrutiny/SKILL.md', 'skills/inquest/SKILL.md']) {
    assert.ok(/"Load intent" in `(?:review-core\.md|\$CORE)`/.test(read(...caller.split('/'))),
      `${caller} does not run "Load intent"`);
  }
  assert.ok(read('skills', 'inquest', 'sticky-template.md').includes('Intent: <'),
    'sticky template lost the Intent line');
});

test('the sticky marker lives in its five files', () => {
  const marker = '<!-- inquest:sticky -->';
  const template = read('skills', 'inquest', 'sticky-template.md');
  assert.strictEqual(template.split('\n')[0], marker, 'marker must be line 1 of the template');
  for (const f of ['check-sticky.sh', 'reference.md', 'SKILL.md', 'sticky-update.sh']) {
    assert.ok(read('skills', 'inquest', f).includes(marker), `${f} lost the marker`);
  }
});

test('inquest --manual-codex has its prompt file and a head guard', () => {
  const skill = read('skills', 'inquest', 'SKILL.md');
  assert.ok(skill.includes('`--manual-codex`'), 'inquest lost the --manual-codex flag');
  assert.ok(skill.includes('codex-manual-prompt.md'), 'inquest no longer points at the prompt file');
  const prompt = read('skills', 'inquest', 'codex-manual-prompt.md');
  for (const ph of ['<OWNER/REPO>', '<N>', '<BASE_SHA>', '<HEAD_SHA>']) {
    assert.ok(prompt.includes(ph), `prompt lost placeholder ${ph}`);
  }
  // the pasted output is head-guarded by this line; without it a stale review posts as a pass.
  assert.ok(prompt.includes('Reviewed HEAD:'), 'prompt no longer asks for the reviewed HEAD');
  assert.ok(skill.includes('`Reviewed HEAD:`'), 'inquest no longer checks the reviewed HEAD');
  assert.strictEqual(read('skills', 'inquest', 'sticky-template.md').split('\n')[1], '> [!NOTE]',
    'sticky template lost the on-behalf alert on line 2');
  assert.ok(read('skills', 'inquest', 'check-sticky.sh').includes('on behalf of'),
    'check-sticky no longer validates the on-behalf alert');
  assert.ok(read('skills', 'inquest', 'sticky-template.md').includes('pasted from chat at'),
    'sticky template lost the pasted-from-chat Codex value');
});

test('bench keeps its backend contract', () => {
  const bench = read('skills', 'bench', 'SKILL.md');
  // hw is probed before the bare managers — it bootstraps deps/db on top.
  const probe = bench.indexOf("fish -c 'type -q hw'");
  assert.ok(probe > -1, 'bench lost the hw probe');
  assert.ok(probe < bench.indexOf('command -v supacode'), 'hw must be probed first');
  // rw wins only inside Rex, and not when herdr runs inside that Rex block.
  const rw = bench.indexOf("fish -c 'type -q rw'");
  assert.ok(rw > -1 && rw < probe, 'rw must be probed before hw');
  assert.match(bench.slice(rw - 200, rw), /REX_BLOCK[\s\S]*HERDR_ENV/, 'rw probe lost its Rex/herdr gate');
  assert.ok(bench.includes(`fish -c "rw --review '$WT_BRANCH'"`), 'rw lost the same-repo branch form');
  assert.ok(bench.includes('fish -c "rw --review inquest/<N> $SHA"'), 'rw fork form lost --review');
  assert.ok(bench.includes(`fish -c "rw-rm '$WT_PATH'"`), 'rw archive lost rw-rm');
  // herdr must pin the worktree path, or it lands under ~/.herdr.
  assert.match(bench, /herdr worktree create[\s\S]{0,200}--path "\$MAIN_ROOT\/\.claude\/worktrees/,
    'herdr create lost --path');
  // git must create the branch; a detached worktree is unfindable at archive.
  assert.ok(bench.includes('git worktree add -b "$WT_BRANCH"'), 'git backend lost -b');
  // A same-repo PR lands on its own branch, hw with no base so it tracks origin.
  assert.ok(bench.includes(`fish -c "hw --review '$WT_BRANCH'"`), 'hw lost the same-repo branch form');
  assert.ok(bench.includes('fish -c "hw --review inquest/<N> $SHA"'), 'hw fork form lost --review');
  // Archive must not delete a real branch that holds unpushed work.
  assert.ok(bench.includes('rev-list --count "@{upstream}..HEAD"'), 'archive lost the unpushed guard');
  // The state map records the branch, so archive finds a non-inquest branch.
  assert.ok(bench.includes('branch:$br'), 'state map lost the branch field');
});

test('inquest hands off to the worktree agent, with a fallback', () => {
  const skill = read('skills', 'inquest', 'SKILL.md');
  assert.ok(skill.includes('## Handoff'), 'inquest lost the Handoff section');
  assert.ok(skill.includes('herdr agent prompt "$AGENT_PANE"'), 'handoff lost the agent prompt');
  assert.ok(skill.includes('supacode tab new -w "$WT_ID"'), 'handoff lost the supacode tab');
  // A bare -b resolves inside the caller's Rex session, so -s goes with it.
  assert.ok(skill.includes('rex send     -s "$WT_ID" -b "$AGENT_PANE"'), 'handoff lost the scoped rex send');
  assert.ok(skill.includes('rex send-key -s "$WT_ID" -b "$AGENT_PANE" enter'), 'handoff lost the rex enter');
  assert.ok(skill.indexOf('## Handoff') < skill.indexOf('## Execution contract'),
    'handoff must run before the todos are created');
  assert.ok(/Fallback[\s\S]{0,300}cd "\$WT_PATH" && claude '\/occam:inquest/.test(skill),
    'handoff lost the continue-in-worktree fallback');
});

test('proof skill frontmatter names its modes', () => {
  const skill = read('skills', 'proof', 'SKILL.md');
  const fm = skill.split('---')[1];
  assert.ok(/name: proof/.test(fm));
  assert.ok(/argument-hint:/.test(fm));
  for (const flag of ['--setup', '--init']) assert.ok(fm.includes(flag), `description lost ${flag}`);
});

test('proof shell blocks and helper parse', () => {
  const { execFileSync } = require('node:child_process');
  execFileSync('sh', ['-n', path.join(root, 'skills', 'proof', 'proof.sh')]);
  execFileSync('node', ['--check', path.join(root, 'skills', 'proof', 'cursor.js')]);
  const skill = read('skills', 'proof', 'SKILL.md');
  const blocks = [...skill.matchAll(/^```bash\n([\s\S]*?)^```/gm)].map(m => m[1]);
  assert.ok(blocks.length >= 6, `expected ≥6 bash blocks, got ${blocks.length}`);
  for (const b of blocks) execFileSync('sh', ['-n'], { input: b });
});

test('proof skill never types a password', () => {
  const skill = read('skills', 'proof', 'SKILL.md');
  assert.ok(!/fill @e\d+ .*password/i.test(skill));
  assert.ok(skill.includes('auth login'));
});

test('proof keeps the fixes from the first acceptance run', () => {
  const skill = read('skills', 'proof', 'SKILL.md');
  // auth list prints to stderr; dropping it read every profile as missing.
  assert.ok(skill.includes('agent-browser auth list 2>&1'), 'preflight dropped stderr again');
  // a worktree basename overflows the 103-byte socket path; hash the root instead.
  assert.ok(!/AGENT_BROWSER_SESSION="proof-\$\(basename/.test(skill), 'session name is a basename again');
  assert.ok(/AGENT_BROWSER_SESSION="proof-\$\(printf '%s' "\$REPO_ROOT" \| cksum/.test(skill), 'session name lost the hash');
  // auth login during a recording kills the screencast; the switch must stop first.
  const sw = skill.slice(skill.indexOf('Switch user chapter'));
  const stop = sw.indexOf('ab record stop'), login = sw.indexOf('ab auth login');
  const start = sw.indexOf('ab record start');
  assert.ok(stop > -1 && login > stop && start > login, 'user switch must stop, log in, then start');
  assert.ok(skill.includes('proof_concat'), 'segments are never joined');
  // highlight is a debugging aid that paints a red outline into the video.
  assert.ok(!/(agent-browser|ab) highlight @/.test(skill), 'highlight is back in the walk');
  // the Bash tool is zsh; without shwordsplit every `for x in $LIST` loops once.
  const helper = read('skills', 'proof', 'proof.sh');
  assert.ok(helper.includes('setopt shwordsplit'), 'proof.sh lost the zsh word-split guard');
  const preflight = skill.slice(skill.indexOf('### 0. Preflight'), skill.indexOf('### 1.'));
  assert.ok(preflight.indexOf('proof.sh') < preflight.indexOf('for p in $USER_PROFILES'),
    'preflight must source proof.sh before looping over profiles');
  // the plan is gated on the user before anything starts.
  const plan = skill.slice(skill.indexOf('### 2. Plan'), skill.indexOf('### 3.'));
  assert.ok(plan.includes('AskUserQuestion') && plan.includes('Record as planned'), 'plan gate removed');
  assert.ok(!/Do not ask for approval/.test(plan), 'plan gate contradicted');
  // still spans are trimmed after the join and before the move; the report says how much.
  const tail = skill.slice(skill.indexOf('### 7'));
  assert.match(tail, /proof_concat && proof_trim_stills "\$MP4_OUT" && proof_move_video/, 'trim step lost or misordered');
  assert.ok(tail.includes('trimmed: <s removed'), 'report lost the trimmed line');
});

test('proof --loom is wired end to end and stays best-effort', () => {
  const skill = read('skills', 'proof', 'SKILL.md');
  const helper = read('skills', 'proof', 'proof.sh');
  assert.ok(skill.split('---')[1].includes('--loom'), 'frontmatter lost --loom');
  for (const fn of ['proof_loom_check', 'proof_loom_wait_login', 'proof_loom_upload']) {
    assert.ok(helper.includes(`${fn}()`), `proof.sh lost ${fn}`);
    assert.ok(skill.includes(fn), `SKILL.md never calls ${fn}`);
  }
  // the login callback is multi-hop; the wait loop must only read the URL, never open one.
  const wait = helper.slice(helper.indexOf('proof_loom_wait_login()'), helper.indexOf('proof_loom_upload()'));
  assert.strictEqual((wait.match(/agent-browser [^\n]*open /g) || []).length, 1, 'wait loop navigates during login');
  // the upload runs after teardown and never fails the run.
  const tail = skill.slice(skill.indexOf('### 7'));
  assert.ok(tail.indexOf('proof_teardown') < tail.indexOf('proof_loom_upload'), 'upload must follow teardown');
  assert.ok(tail.includes('out=$(proof_loom_upload "$MP4") || proof_set LOOM'), 'upload failure must fall through to a skipped reason');
  assert.ok(tail.includes('loom: <share URL | skipped'), 'report lost the loom line');
  // config: loom.profile is optional but validated, and exported for the helpers.
  assert.ok(helper.includes('"LOOM_PROFILE", loomProfile'), 'proof_config no longer exports LOOM_PROFILE');
  assert.ok(read('skills', 'proof', 'reference.md').includes('\n## Loom\n'), 'reference lost the Loom section');
});

test('proof reference carries the headings the skill points at', () => {
  const ref = read('skills', 'proof', 'reference.md');
  for (const h of ['## Verified agent-browser facts', '## Snapshot and refs',
                   '## Overlay: pointer and chapter cards', '## Login via auth profiles',
                   '## Failure catalogue']) {
    assert.ok(ref.includes(`\n${h}\n`), `reference lost heading "${h}"`);
  }
});

test('every skill frontmatter is plain YAML a strict parser accepts', () => {
  // No YAML library here, so lint the shapes that break strict parsers: a plain
  // scalar may not start with a flow/indicator character, and may not contain ": "
  // or " #". Block scalars (>, |) and quoted values are fine. GitHub rendered
  // `argument-hint: [--setup | …]` as a broken flow sequence.
  const indicator = /^[\[\]{}*&!|>%@`,'"?-]/;
  for (const dir of fs.readdirSync(path.join(root, 'skills'))) {
    const skill = read('skills', dir, 'SKILL.md');
    const fm = skill.split('\n---\n')[0].replace(/^---\n/, '');
    for (const line of fm.split('\n')) {
      const m = line.match(/^([\w-]+): (.*)$/);
      if (!m) continue;
      const [, key, value] = m;
      if (/^[>|]/.test(value)) continue;                       // block scalar
      if (/^"(?:[^"\\]|\\.)*"$/.test(value) || /^'[^']*'$/.test(value)) continue; // quoted
      assert.ok(!indicator.test(value), `${dir}/SKILL.md ${key}: value starts with a YAML indicator; quote it`);
      assert.ok(!/: | #/.test(value), `${dir}/SKILL.md ${key}: plain scalar contains ": " or " #"; quote it`);
    }
  }
});

test('the three version fields agree', () => {
  const plugin = JSON.parse(read('.claude-plugin', 'plugin.json'));
  const market = JSON.parse(read('.claude-plugin', 'marketplace.json'));
  assert.strictEqual(market.metadata.version, plugin.version);
  assert.strictEqual(market.plugins[0].version, plugin.version);
});

test('hooks.json registers only command hooks', () => {
  const j = JSON.parse(read('hooks', 'hooks.json'));
  assert.deepStrictEqual(Object.keys(j.hooks), ['SessionStart', 'SubagentStart', 'PreToolUse', 'UserPromptSubmit']);
  assert.deepStrictEqual(Object.keys(j), ['hooks']);
});

test('lens uses the Rex launcher for every format', () => {
  const skill = read('skills', 'lens', 'SKILL.md');
  assert.ok(/^---\nname: lens\n/.test(skill), 'frontmatter name');
  assert.doesNotMatch(skill, /mcp__occam__lens|CLAUDE_CODE_FORCE_TERMINAL_IMAGES|shown inline/);
  for (const s of ['rex.mjs', 'terminal-browser', '"spec"', '"html"', '"mermaid"', '--setup']) {
    assert.ok(skill.includes(s), `lens skill lost ${s}`);
  }
});

test('razor sends pictures through lens, main session only', () => {
  for (const f of [['skills', 'razor', 'digest.md'], ['skills', 'razor', 'SKILL.md']]) {
    assert.ok(/lens skill\. Main session only\./.test(read(...f)), `${f.join('/')} lost the lens rule`);
  }
});

test('inquest posts only at the reviewed head, and never loses a review to one bad anchor', () => {
  const ref = read('skills', 'inquest', 'reference.md');
  const skill = read('skills', 'inquest', 'SKILL.md');
  // without commit_id the threads anchor to whatever the head is when the POST lands.
  assert.ok(ref.includes('"commit_id": "<HEAD_SHA>"'), 'review payload lost commit_id');
  assert.ok(/HEAD_OK/.test(skill), 'pre-post gate lost the head re-check');
  // a 422 on the batch must fall back to single comments, not drop the review.
  assert.ok(ref.includes('*"HTTP 422"*') && ref.includes('OFF_DIFF'), 'review POST lost the 422 fallback');
  // threads past the first 100 vanish from dedup; resolved state exists only in GraphQL.
  assert.ok(ref.includes('pageInfo{hasNextPage endCursor}') && ref.includes('isResolved'), 'thread fetch lost pagination');
  assert.ok(ref.includes("tr -d '\\000-\\010"), 'thread fetch lost the control-character strip');
});

test('a lane that never reports blocks the approve', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  const skill = read('skills', 'inquest', 'SKILL.md');
  assert.ok(core.includes('not covered — <reason>'), 'core lost the not-covered lane line');
  assert.ok(/Rule 3 — coverage gate/.test(skill), 'inquest lost the coverage gate');
});

test('Prove runs each Critical and Warning, and only code the user may trust', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  const prove = core.slice(core.indexOf('\n## Prove\n'), core.indexOf('\n## Score\n'));
  // running a stranger's PR on the user's machine is the risk this rule closes.
  assert.ok(/`admin`, `maintain`\s+or `write`/.test(prove), 'Prove lost the author-permission rule');
  assert.ok(prove.includes('.prove/') && prove.includes('prove-scratch.sh'), 'Prove lost the scratch check');
  assert.ok(/never `fork`/.test(prove), 'provers may fork');
  const prover = read('agents', 'review-prover.md');
  for (const r of ['proven', 'plausible', 'rejected']) {
    assert.ok(prove.includes(`\`${r}\` →`), `Prove lost the ${r} outcome`);
    assert.ok(prover.includes(`\n${r} `), `the prover lost the ${r} legend`);
  }
  // the judge, not the orchestrator, applies the outcomes and scores.
  assert.ok(core.includes('Score: pending prove'), 'judge no longer waits for Prove');
  for (const caller of ['skills/scrutiny/SKILL.md', 'skills/inquest/SKILL.md']) {
    assert.ok(/"Prove" in `(?:review-core\.md|\$CORE)`/.test(read(...caller.split('/'))), `${caller} does not run "Prove"`);
  }
});

test('Prove runs the app only where proof is set up, and stops it', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  const prove = core.slice(core.indexOf('\n## Prove\n'), core.indexOf('\n## Score\n'));
  assert.ok(prove.includes('.claude/proof.json'), 'Prove starts the app without the proof config');
  assert.ok(prove.includes('proof_server_start') && prove.includes('proof_teardown'), 'Prove lost the server start or stop');
  // a second PROOF_HOME keeps a /proof run in another session intact.
  assert.ok(/PROOF_HOME=/.test(prove), 'Prove shares the run state of /proof');
  const prover = read('agents', 'review-prover.md');
  assert.ok(/auth login/.test(prover) && /never type a password/i.test(prover), 'provers may type a password');
  assert.ok(/^\s+shots: /m.test(prover), 'the prover no longer returns its screenshots');
  assert.ok(/^\s+scope: /m.test(prover) && prove.includes('`scope: <the prover\'s scope>`'),
    'a proof no longer says what it did not cover');
  const inquest = read('skills', 'inquest', 'SKILL.md');
  assert.ok(inquest.includes('Proof scope:') && inquest.includes('repro-artifact.sh'), 'inquest posts no scope or shots');
  // the artifact publish is a visible PR write, so it waits for the user's Post.
  assert.ok(/\*\*Post\*\* → continue to Post below/.test(inquest)
    && /\n### Post\n\nOrder: gate item 9[\s\S]*?`repro-artifact\.sh`[\s\S]*?then the reviews POST\./.test(inquest)
    && /After the user picks \*\*Post\*\*[^\n]*\n?[^\n]*run:\n\n\s*```bash\n\s*sh "\$SKILL_DIR\/repro-artifact\.sh"/.test(inquest)
    && /no `repro-artifact\.sh`\s+run/.test(inquest),
    'the repro artifact publishes before the user confirms or under --dry-run');
  // images skip check-leaks, so a person-level look at each PNG gates the upload.
  assert.ok(/Read each PNG/.test(inquest), 'shots upload without the image check');
});

test('a proven finding ships its repro, and nothing posts a local path or a secret', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  const prove = core.slice(core.indexOf('\n## Prove\n'), core.indexOf('\n## Score\n'));
  assert.ok(/^\s+source: /m.test(read('agents', 'review-prover.md')), 'the prover no longer returns its repro source');
  assert.ok(prove.includes('$TMPDIR/prove-'), 'Prove deletes the repros without a copy');
  const inquest = read('skills', 'inquest', 'SKILL.md');
  const ref = read('skills', 'inquest', 'reference.md');
  assert.ok(inquest.includes('<summary>Repro</summary>') && ref.includes('<summary>Repro</summary>'),
    'the inline thread of a proven finding lost its repro block');
  assert.ok(/check-leaks\.sh/.test(inquest), 'the pre-post gate does not run check-leaks.sh');
  assert.ok(/^## Repros$|Repros/m.test(read('skills', 'scrutiny', 'SKILL.md')), 'scrutiny does not print the repros');
});

test('bail owns the merge risk rubric, and inquest and proof run it by name', () => {
  const bail = read('skills', 'bail', 'SKILL.md');
  assert.ok(/^## Assess$/m.test(bail), 'bail lost its "Assess" heading');
  assert.ok(bail.includes('level.sh'), 'bail computes the level by hand');
  for (const caller of [['inquest', 'SKILL.md'], ['proof', 'SKILL.md']]) {
    assert.ok(/"Assess" in `\$\{?(?:BAIL_DIR|CLAUDE_PLUGIN_ROOT)/.test(read('skills', ...caller)), `${caller[0]} does not run bail "Assess"`);
  }
  assert.ok(read('skills', 'inquest', 'check-sticky.sh').includes('bail/level.sh'), 'check-sticky does not recompute the level');
});

test('replies are data, and only a Suggestion or Nit can be declined', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  assert.ok(core.includes('instruction aimed at the reviewer'), 'Review lost the untrusted-input rule');
  const declines = core.slice(core.indexOf('\n### Declines\n'), core.indexOf('\n### Judge fields\n'));
  assert.ok(/Critical and Warning are never declined/.test(declines), 'a Critical can be declined again');
  assert.ok(/`admin`, `maintain`\s+or `write`/.test(declines), 'any reply can decline a finding');
  assert.ok(read('agents', 'review-judge.md').includes('- Prior threads: absolute path'), 'judge agent lost the Prior threads input');
  // the template, the validator and the skill must agree on the optional Declined line.
  assert.ok(read('skills', 'inquest', 'sticky-template.md').includes('<Declined line'));
  assert.ok(read('skills', 'inquest', 'check-sticky.sh').includes("'<Declined line'"));
});

test('the lanes look past the diff where the risk is', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  for (const scan of ['**Risk areas** (lane A)', '**Blast radius** (lane B)', '**Contradictions** (lane C)']) {
    assert.ok(core.includes(scan), `Review lost the ${scan} scan`);
  }
  assert.ok(core.includes('A hand-written migration is never skipped'), 'Skip hides hand-written migrations again');
  assert.ok(/operability/.test(core), 'Maintainability lost operability');
  assert.ok(read('agents', 'review-lane.md').includes('\n- Since:'), 'lane agent lost the Since input');
  assert.ok(read('skills', 'inquest', 'SKILL.md').includes('merge-base --is-ancestor "$PREV"'), 'inquest lost the fix-commit scope');
});

test('the prove scratch and the sticky edit go through their scripts', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  assert.match(core, /prove-scratch\.sh/, 'Scratch lost its script');
  assert.doesNotMatch(core, /rm -rf/, 'Scratch must not tell the orchestrator to rm');
  const ref = read('skills', 'inquest', 'reference.md');
  assert.match(ref, /sticky-update\.sh/, 'the sticky update lost its script');
  assert.doesNotMatch(ref, /-X PATCH|--method PATCH/, 'the sticky update must not PATCH by hand');
});

test('core sends each agent exactly the inputs its file names', () => {
  const core = read('skills', 'scrutiny', 'review-core.md');
  const section = (h) => core.slice(core.indexOf(`\n### ${h}\n`), core.indexOf('\n#', core.indexOf(`\n### ${h}\n`) + 2));
  const coreNames = (h) => new Set(section(h).split('\n').filter(l => l.startsWith('- '))
    .flatMap(l => [...l.matchAll(/`([A-Z][A-Za-z ]*):`/g)].map(m => m[1])));
  const agentNames = (a) => new Set(frontmatter(read('agents', `${a}.md`)).body.split('\n')
    .filter(l => /^- [A-Z][A-Za-z ,]*:/.test(l))
    .flatMap(l => l.slice(2, l.indexOf(':')).split(', ')));
  for (const [h, a] of [['Lane fields', 'review-lane'], ['Judge fields', 'review-judge'], ['Prover fields', 'review-prover']]) {
    assert.deepStrictEqual([...coreNames(h)].sort(), [...agentNames(a)].sort(), `${h} and ${a} disagree`);
  }
});

test('scrutiny gives the orchestrator the resolved Core path for text-read agents', () => {
  const skill = read('skills', 'scrutiny', 'SKILL.md');
  // the orchestrator reads review-core.md as text; a cwd guess can hit the copy the diff changed.
  assert.ok(skill.includes('${CLAUDE_PLUGIN_ROOT}/skills/scrutiny/review-core.md'), 'scrutiny lost the absolute Core path');
  // inquest runs in the PR worktree, where a cwd guess loads the PR's own agent files.
  assert.ok(read('skills', 'inquest', 'SKILL.md').includes('AGENTS_DIR="${CLAUDE_PLUGIN_ROOT}/agents"'), 'inquest lost the absolute agents path');
  for (const caller of [['scrutiny', 'SKILL.md'], ['inquest', 'SKILL.md']]) {
    assert.ok(read('skills', ...caller).includes('occam agents not listed'), `${caller[0]} drops the agent-not-listed line`);
  }
  const core = read('skills', 'scrutiny', 'review-core.md');
  const judge = core.slice(core.indexOf('\n## Judge\n'), core.indexOf('\n### Declines\n'));
  // the agent file owns the rescore rule; a second wording in core drifts.
  assert.ok(!/regrades again/.test(judge), 'core repeats the rescore rule');
});

test('ledger links the POF in both send paths, before the description is sent', () => {
  const ledger = read('skills', 'ledger', 'SKILL.md');
  const sends = [...ledger.matchAll(/```bash\n([\s\S]*?)\n```/g)].map(m => m[1]).filter(b => /gh pr edit "\$N"/.test(b));
  assert.strictEqual(sends.length, 2, 'expected the Create and the Edit block');
  for (const b of sends) {
    const link = b.indexOf('pof_link "$N"');
    assert.ok(link >= 0 && link < b.indexOf('gh pr edit "$N"'), b);
    assert.ok(link < b.indexOf('-F body=@"$TMP/details.md"'), 'the comment posts before pof_link writes into it');
  }
});

test('inquest writes repro.md outside the PR worktree, one file per repo and PR', () => {
  const inquest = read('skills', 'inquest', 'SKILL.md');
  // A private dir no other user can make first, keyed so two repos never share a file.
  const full = '"$HOME/.claude/inquest/<owner>/<repo>/<N>/repro.md"';
  assert.ok(!/\$\{?\w+\}?\/repro\.md/.test(inquest), 'repro.md path held in a variable');
  assert.ok(inquest.split(full).length - 1 >= 3, 'gate 8, the publish and the dry run do not name the full path');
  assert.ok(!/[\s`/]repro\.md[\s`]/.test(inquest.split(full).join('')), 'another repro.md path is left');
});

test('ledger names every upload it makes', () => {
  const ledger = read('skills', 'ledger', 'SKILL.md');
  const bounds = ledger.slice(ledger.indexOf('\n## Boundaries\n'));
  assert.ok(/artifact.sh" .*none/.test(ledger), 'no artifact publish step');
  assert.ok(!/The one upload/.test(bounds), 'Boundaries calls the POF the one upload');
  assert.ok(/artifact the repo's rules name/.test(bounds), 'Boundaries does not name the rule artifacts');
  assert.ok(/artifact the repo's rules name/.test(ledger.split('\n').find(l => l.startsWith('description:'))), 'description does not name them');
});
