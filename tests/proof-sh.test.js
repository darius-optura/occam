// proof.sh must parse, and its config loader must emit sourceable, quoted env.
// PROOF_HOME is honoured per call so the test never touches ~/.claude/proof.
const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const sh = path.join(root, 'skills', 'proof', 'proof.sh');

test('proof.sh passes sh -n', () => {
  execFileSync('sh', ['-n', sh]);
});

test('proof_config exports quoted env and rejects a missing key', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-'));
  fs.mkdirSync(path.join(dir, '.claude'));
  const good = {
    serverCommand: "echo it's up", port: 1234, readyPath: '/ok', loginPath: '/login',
    videoOutDir: 'docs/proof',
    users: [{ role: 'a', profile: 'proof-x-a', email: 'a@x' }],
  };
  fs.writeFileSync(path.join(dir, '.claude', 'proof.json'), JSON.stringify(good));
  const run = () => execFileSync('sh', ['-c', `. "${sh}"; PROOF_HOME="${dir}/home" proof_config "${dir}"`],
    { encoding: 'utf8', stdio: 'pipe' });
  const out = run();
  assert.match(out, /^SERVER_COMMAND='echo it'\\''s up'$/m);
  assert.match(out, /^PORT_FIXED='1234'$/m);
  assert.match(out, /^USER_PROFILES='proof-x-a'$/m);
  assert.match(out, /^USER_EMAILS='a@x'$/m);
  const env = fs.readFileSync(path.join(dir, 'home', 'out', 'run-current.env'), 'utf8');
  assert.ok(env.includes("VIDEO_OUT_DIR='docs/proof'"));

  delete good.loginPath;
  fs.writeFileSync(path.join(dir, '.claude', 'proof.json'), JSON.stringify(good));
  assert.throws(run, /CONFIG_MISSING_KEY loginPath/);
});

const has = (bin, args) => { try { execFileSync(bin, args, { stdio: 'ignore' }); return true; } catch { return false; } };
const hasFfmpeg = has('ffmpeg', ['-version']);
// The Claude Code Bash tool is zsh, which does not word-split $VAR unless told to.
// Every list-walking helper must work there too, so the join test runs under both shells.
const shells = ['sh', ...(has('zsh', ['-c', 'true']) ? ['zsh'] : [])];

for (const shell of shells) test(`proof_seg_next numbers segments and proof_concat joins them (${shell})`,
  { skip: !hasFfmpeg && 'ffmpeg not on PATH' }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-home-'));
  const run = cmd => execFileSync(shell, ['-c', `export PROOF_HOME="${home}"; . "${sh}"; ${cmd}`],
    { encoding: 'utf8', stdio: 'pipe' }).trim();
  run(`proof_set MP4_OUT "${home}/out/x-2026-09-09.mp4"`);
  const seg1 = run('proof_seg_next');
  const seg2 = run('proof_seg_next');
  assert.strictEqual(seg1, `${home}/out/x-2026-09-09-seg1.mp4`);
  assert.strictEqual(seg2, `${home}/out/x-2026-09-09-seg2.mp4`);
  for (const s of [seg1, seg2]) {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=10',
      '-t', '0.3', '-pix_fmt', 'yuv420p', s], { stdio: 'ignore' });
  }
  const out = run('proof_concat');
  assert.match(out, /SEGMENTS_JOINED 2 -> /);
  assert.ok(fs.statSync(`${home}/out/x-2026-09-09.mp4`).size > 0);
  assert.ok(!fs.existsSync(seg1) && !fs.existsSync(seg2), 'segments removed after join');
});

test('proof_trim_stills keeps the first seconds of a still span and honours 0', { skip: !hasFfmpeg && 'ffmpeg not on PATH' }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-home-'));
  const run = cmd => execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; ${cmd}`],
    { encoding: 'utf8', stdio: 'pipe' }).trim();
  const dur = f => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }));
  // 2 s moving, 8 s still, 2 s moving. Trimmed with keep=2 the still part shrinks to 2 s.
  const clip = path.join(home, 'clip.mp4');
  fs.mkdirSync(path.join(home, 'out'), { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=s=64x64:r=10:d=2',
    '-f', 'lavfi', '-i', 'color=c=red:s=64x64:r=10:d=8',
    '-f', 'lavfi', '-i', 'testsrc=s=64x64:r=10:d=2',
    '-filter_complex', '[0][1][2]concat=n=3:v=1:a=0', '-pix_fmt', 'yuv420p', clip], { stdio: 'ignore' });
  assert.ok(Math.abs(dur(clip) - 12) < 0.5, `synthetic clip is ${dur(clip)} s`);

  run('proof_set STILL_KEEP 2');
  assert.match(run(`proof_trim_stills "${clip}"`), /^TRIMMED [5-7]s$/m);
  const after = dur(clip);
  assert.ok(after > 5 && after < 7, `trimmed clip is ${after} s, expected about 6`);

  run('proof_set STILL_KEEP 0');
  assert.match(run(`proof_trim_stills "${clip}"`), /TRIMMED 0s \(disabled\)/);
  assert.ok(Math.abs(dur(clip) - after) < 0.1, 'disabled trim must not touch the file');
});

test('proof_concat renames a lone segment and fails on none', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-home-'));
  const run = cmd => execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; ${cmd}`],
    { encoding: 'utf8', stdio: 'pipe' }).trim();
  run(`proof_set MP4_OUT "${home}/out/y.mp4"`);
  assert.throws(() => run('proof_concat'), e => e.status === 1 && /MP4_MISSING/.test(e.stdout));
  const seg = run('proof_seg_next');
  fs.writeFileSync(seg, 'not empty');
  assert.match(run('proof_concat'), /SEGMENTS_JOINED 1 -> /);
  assert.ok(fs.existsSync(`${home}/out/y.mp4`));
});

test('proof_slug is filesystem safe', () => {
  const out = execFileSync('sh', ['-c', `. "${sh}"; proof_slug "Feat/ABC-123 re-request flow!"`],
    { encoding: 'utf8' }).trim();
  assert.strictEqual(out, 'feat-abc-123-re-request-flow');
});

// Fake rex and terminal-browser that log their args and stdin, so the pane path runs anywhere.
function paneBin() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-bin-'));
  const log = path.join(dir, 'calls.log');
  fs.writeFileSync(path.join(dir, 'rex'), `#!/bin/sh
echo "rex $*" >> "${log}"; cat >> "${log}"; echo
case "$*" in
  *new_layer*) echo '{"layer_id":"layer:L","block_ids":["block:B"],"revision":1}' ;;
  *resize_layer*) touch "${dir}/resized" ;;
esac
`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'terminal-browser'), `#!/bin/sh
echo "tb $*" >> "${log}"
case "$1" in
  ls) n=$(cat "${dir}/ls" 2>/dev/null || echo 0); echo $((n + 1)) > "${dir}/ls"
      if [ -f "${dir}/resized" ]; then v='{"width":3552,"height":2232}'
      elif [ "$n" -lt "\${FAKE_HIDDEN:-0}" ]; then v='{"width":640,"height":384}'
      else v='{"width":5232,"height":2232}'; fi
      echo '{"browsers":[{"key":"9-1","pane":{"pane":"block:A"}},{"key":"9-2","pane":{"pane":"block:B"},"viewport":'"$v"'}]}' ;;
  action) if [ "$5" = batch ]; then cat >> "${log}"; echo; printf '[{"result":{}},{"result":{}},{"result":{"result":%s}}]' "\${FAKE_WIDTH:-1920}"; else echo ok; fi ;;
esac
`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'sleep'), '#!/bin/sh\n', { mode: 0o755 });
  return { dir, log };
}

test('proof_pane_open floats a terminal-browser and ab drives its tab', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-home-'));
  const { dir, log } = paneBin();
  const run = (cmd, env = {}) => execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; ${cmd}`],
    { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REX_BLOCK: 'block:me', ...env } }).trim();
  run(`proof_set SKILL_DIR "${root}/skills/proof"`);

  // the session starts off screen: the pane holds the 80x24 default until Rex draws it.
  assert.match(run('proof_pane_open http://localhost:3000/login', { FAKE_HIDDEN: '6' }), /PANE_WAITING[^]*PANE_OPEN 9-2/);
  const state = fs.readFileSync(`${home}/out/run-current.env`, 'utf8');
  assert.match(state, /^TB_KEY='9-2'$/m);
  assert.match(state, /^LAYER='layer:L'$/m);
  const calls = fs.readFileSync(log, 'utf8');
  assert.match(calls, /rex api call -s block:me session.new_layer -/);
  assert.match(calls, /"command":\["terminal-browser","open","--no-merge","http:\/\/localhost:3000\/login"\]/);
  // a 16:10 layer, sized from the pane the first layer got, then the scale from the settled pane.
  assert.match(calls, /session.resize_layer -\n\{"layer_id":"layer:L","bounds":\[0\.1928,0\.05,0\.6143,0\.9\]\}/);
  assert.match(state, /^PANE_DSF='1\.85'$/m);

  fs.writeFileSync(log, '');
  run(`. "${home}/out/run-current.env"; ab click @e3`);
  const ab = fs.readFileSync(log, 'utf8');
  assert.match(ab, /tb action --browser 9-2 -- batch --json\n\[\["set","viewport","1920","1200","1\.85"\],\["eval","\/\/ cursor\.js[^\n]*\["eval","innerWidth"\]\]/);
  assert.match(ab, /tb action --browser 9-2 -- click @e3\n/);

  // the pane's own zoom shrinks the emulated viewport; ab resets it with ctrl+0.
  fs.writeFileSync(log, '');
  run(`. "${home}/out/run-current.env"; ab wait 100`, { FAKE_WIDTH: '743' });
  assert.match(fs.readFileSync(log, 'utf8'), /rex send-key -s block:me -b block:B ctrl\+0$/m);
  fs.writeFileSync(log, '');
  run(`. "${home}/out/run-current.env"; ab wait 100`);
  assert.doesNotMatch(fs.readFileSync(log, 'utf8'), /send-key/);

  fs.writeFileSync(log, '');
  run(`. "${home}/out/run-current.env"; proof_browser_close`);
  assert.match(fs.readFileSync(log, 'utf8'), /session.close_layer -\n\{"layer_id":"layer:L"\}/);
});

test('proof_pane_open gives up on a pane that Rex never draws', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-home-'));
  const { dir, log } = paneBin();
  const run = cmd => execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; ${cmd}`],
    { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REX_BLOCK: 'block:me', FAKE_HIDDEN: '999' } }).trim();
  run(`proof_set SKILL_DIR "${root}/skills/proof"`);
  assert.throws(() => run('proof_pane_open http://x'), e => e.status === 1 && /PANE_HIDDEN block:B/.test(e.stdout));
  const calls = fs.readFileSync(log, 'utf8');
  assert.doesNotMatch(calls, /resize_layer/);
  assert.match(calls, /session.close_layer -\n\{"layer_id":"layer:L"\}/);
});

test('proof_pane_open declines outside Rex, and ab falls back to agent-browser', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-home-'));
  const { dir, log } = paneBin();
  fs.writeFileSync(path.join(dir, 'agent-browser'), `#!/bin/sh\necho "ab $*" >> "${log}"\n`, { mode: 0o755 });
  const run = cmd => execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; unset REX_BLOCK; . "${sh}"; ${cmd}`],
    { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } }).trim();
  run(`proof_set SKILL_DIR "${root}/skills/proof"`);
  assert.throws(() => run('proof_pane_open http://x'), e => e.status === 1 && e.stderr === '');
  run('ab wait 100; proof_browser_close');
  assert.strictEqual(fs.readFileSync(log, 'utf8'), 'ab wait 100\nab close\n');
});

test('proof_concat scales a pane recording down to 1920 px wide', { skip: !hasFfmpeg && 'ffmpeg not on PATH' }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-home-'));
  const run = cmd => execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; ${cmd}`],
    { encoding: 'utf8', stdio: 'pipe' }).trim();
  run(`proof_set MP4_OUT "${home}/out/z.mp4"`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=3840x2400:r=10',
    '-t', '0.3', '-pix_fmt', 'yuv420p', run('proof_seg_next')], { stdio: 'ignore' });
  run('proof_concat');
  const size = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0', `${home}/out/z.mp4`], { encoding: 'utf8' }).trim();
  assert.strictEqual(size, '1920,1200');
});

test('proof_server_start reuses a listener only when it serves the same tree', async () => {
  const { spawn } = require('node:child_process');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-tree-'));
  const mine = path.join(tmp, 'mine'); const other = path.join(tmp, 'other');
  for (const d of [mine, other]) { fs.mkdirSync(d); execFileSync('git', ['init', '-q', d]); }
  const srv = spawn(process.execPath, ['-e',
    "const s=require('http').createServer((q,r)=>r.end('ok')).listen(0,()=>console.log(s.address().port))"],
    { cwd: other, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const port = (await new Promise(r => srv.stdout.once('data', r))).toString().trim();
    const start = (repo) => execFileSync('sh', ['-c', `. "${sh}"; export PROOF_HOME="${tmp}/home"
      proof_set REPO_ROOT "${repo}" >/dev/null; proof_set PORT ${port} >/dev/null
      proof_set BASE_URL http://localhost:${port} >/dev/null; proof_set READY_PATH / >/dev/null
      proof_server_start`], { encoding: 'utf8', stdio: 'pipe' });
    assert.throws(() => start(mine), e => e.status === 1 && /SERVER_OTHER_TREE/.test(e.stdout));
    assert.match(start(other), /READY http:\/\/localhost:\d+ started_by_proof=0/);
  } finally { srv.kill(); }
});

// proof_pof publishes the POF through the fake gh, or leaves it for ledger.
const { fakeGh, readLog } = require('./fake-gh');
const crypto = require('node:crypto');
const pofKey = (repo, branch) => `pof-${crypto.createHash('sha1').update(`${repo}\n${branch}`).digest('hex').slice(0, 16)}`;
function pofHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-pof-'));
  const repo = path.join(home, 'repo'); fs.mkdirSync(repo);
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.email=a@b', '-c', 'user.name=t', ...a], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'feat/x'); git('commit', '-q', '--allow-empty', '-m', 'base');
  const sha = git('rev-parse', 'HEAD');
  const mp4 = path.join(home, 'x.mp4');
  const run = ({ kind = 'pr', name = '7', dirty = '0', rec = sha, args = '', extra = {}, frames = crypto.createHash('sha1').update('video').digest('hex') } = {}) => {
    fs.writeFileSync(mp4, 'video');
    const set = { SKILL_DIR: path.join(root, 'skills', 'proof'), KIND: kind, NAME: name, SLUG: 'ignored',
      STORY: 'As an admin, save the form; expect a toast.', MP4: mp4, REC_SHA: rec, REC_DIRTY: dirty, DATE: '2026-12-17', FRAMES_FOR: frames };
    const sets = Object.entries(set).map(([k, v]) => `proof_set ${k} '${v}' >/dev/null`).join('; ');
    const out = execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; ${sets}; cd "${repo}"; proof_pof ${args}`], {
      encoding: 'utf8', env: fakeGh(home, { PR_COMMITS: sha, ...extra }) });
    return { out, log: readLog(home) };
  };
  return { git, sha, mp4, run, pending: path.join(home, 'out', pofKey('o/r', 'feat/x')) };
}
const NO_PR = { kind: 'branch', name: 'feat/x', extra: { NO_PR: '1' } };

test('proof_pof publishes POF at the recorded SHA when a PR exists', () => {
  const h = pofHome();
  const { out, log } = h.run();
  assert.match(out, /^POF https:\/\/github\.com\/o\/r\/pull\/7\/artifacts\/7$/m, out);
  assert.match(log, new RegExp(`pr-artifact publish \\S+ body\\.md#POF --commit ${h.sha.slice(0, 8)}\\S* --attach 1\\.mp4`));
  assert.ok(!fs.existsSync(h.pending), 'a published POF left a pending one');
});

test('proof_pof keeps a POF that failed to publish under the repo and head branch, for ledger', () => {
  const h = pofHome();
  const { out } = h.run({ extra: { FAIL: '1' } });
  assert.match(out, /^POF_SKIPPED .*Not Found \(kept for \/ledger pr\)$/m, out);
  assert.ok(fs.existsSync(path.join(h.pending, 'body.md')), 'ledger cannot find the kept POF');
});

test('proof_pof leaves a pending POF with its own copy of the checked video', () => {
  const h = pofHome();
  const { out, log } = h.run(NO_PR);
  assert.match(out, /^POF_PENDING /m, out);
  assert.doesNotMatch(log, /pr-artifact publish/);
  const body = fs.readFileSync(path.join(h.pending, 'body.md'), 'utf8');
  assert.ok(body.startsWith(`## How to test\n\nAs an admin, save the form; expect a toast.\n\n## POF\n\nRecorded at \`${h.sha.slice(0, 8)}\``), body);
  assert.strictEqual(fs.readFileSync(path.join(h.pending, 'commit'), 'utf8').trim(), h.sha);
  fs.writeFileSync(h.mp4, 'a later recording');
  assert.strictEqual(fs.readFileSync(path.join(h.pending, 'pof.mp4'), 'utf8'), 'video');
});

test('proof_pof skips a dirty recording and drops the pending POF of the branch', () => {
  const h = pofHome();
  h.run(NO_PR);
  const { out, log } = h.run({ ...NO_PR, dirty: '1' });
  assert.match(out, /^POF_SKIPPED tree was dirty: commit, push and record again/m);
  assert.doesNotMatch(log, /pr-artifact publish/);
  assert.ok(!fs.existsSync(h.pending), 'a dirty run kept the older pending POF');
});

test('proof_pof with a skip reason drops the pending POF of the branch', () => {
  const h = pofHome();
  h.run(NO_PR);
  const { out } = h.run({ ...NO_PR, args: "'frame 3 shows a token'" });
  assert.match(out, /^POF_SKIPPED frame 3 shows a token$/m, out);
  assert.ok(!fs.existsSync(h.pending), 'a rejected run kept the older pending POF');
});

test('proof_pof skips a recording whose commit is not on the target', () => {
  const h = pofHome();
  h.git('checkout', '-q', '-b', 'other'); h.git('commit', '-q', '--allow-empty', '-m', 'stacked');
  const rec = h.git('rev-parse', 'HEAD');
  for (const opts of [{}, NO_PR]) {
    const { out, log } = h.run({ ...opts, rec });
    assert.match(out, new RegExp(`^POF_SKIPPED recorded commit ${rec.slice(0, 8)} is not on feat/x`, 'm'), out);
    assert.doesNotMatch(log, /pr-artifact publish/);
    assert.ok(!fs.existsSync(h.pending));
  }
});

test('proof_pof on a PR keeps an unpushed recording at the branch tip pending for ledger', () => {
  const h = pofHome();
  h.git('commit', '-q', '--allow-empty', '-m', 'local');
  const rec = h.git('rev-parse', 'HEAD');
  const { out, log } = h.run({ rec, extra: { PR_COMMITS: h.sha } });
  assert.match(out, /^POF_PENDING /m, out);
  assert.doesNotMatch(log, /pr-artifact publish/);
  assert.strictEqual(fs.readFileSync(path.join(h.pending, 'commit'), 'utf8').trim(), rec);
});

test('proof_pof for a branch never publishes to a closed PR that reused its name', () => {
  const h = pofHome();
  const { out, log } = h.run({ kind: 'branch', name: 'feat/x', extra: { PR_STATE: 'CLOSED', PR_COMMITS: 'other' } });
  assert.match(out, /^POF_PENDING /m, out);
  assert.doesNotMatch(log, /pr-artifact publish/);
});

test('proof_pof never takes a base-branch commit as the POF', () => {
  const h = pofHome();
  h.git('commit', '-q', '--allow-empty', '-m', 'feature');
  const tip = h.git('rev-parse', 'HEAD');
  for (const opts of [{ extra: { PR_COMMITS: tip } }, { kind: 'branch', name: 'feat/x', extra: { NO_PR: '1' } }]) {
    const { out, log } = h.run({ ...opts, rec: h.sha });
    assert.match(out, new RegExp(`^POF_SKIPPED recorded commit ${h.sha.slice(0, 8)} is not on feat/x`, 'm'), out);
    assert.doesNotMatch(log, /pr-artifact publish/);
    assert.ok(!fs.existsSync(h.pending));
  }
});

test('proof_pof keeps the POF pending when the PR commit lookup fails', () => {
  const h = pofHome();
  const { out, log } = h.run({ extra: { API_FAIL: '1' } });
  assert.match(out, /^POF_PENDING /m, out);
  assert.doesNotMatch(log, /pr-artifact publish/);
});

test('proof_pof reports a published POF whose video link it cannot confirm, and keeps no duplicate', () => {
  const h = pofHome();
  const { out } = h.run({ extra: { SHORT: '1' } });
  assert.match(out, /^POF_PARTIAL https:\/\/github\.com\/o\/r\/pull\/7\/artifacts\/7 video link not confirmed$/m, out);
  assert.ok(!fs.existsSync(h.pending), 'a pending copy makes /ledger pr publish a second version');
});

test('proof_pof says the lookup failed, not that the commit is off the branch', () => {
  const h = pofHome();
  h.git('checkout', '-q', '-b', 'other'); h.git('commit', '-q', '--allow-empty', '-m', 'o');
  const { out } = h.run({ rec: h.git('rev-parse', 'HEAD'), extra: { API_FAIL: '1' } });
  assert.match(out, /^POF_SKIPPED commit lookup failed/m, out);
});

test('proof_pof skips a recording whose tree changed after proof_rec_state', () => {
  for (const change of ['commit', 'edit']) {
    const h = pofHome();
    if (change === 'commit') h.git('commit', '-q', '--allow-empty', '-m', 'later');
    else fs.writeFileSync(path.join(path.dirname(h.mp4), 'repo', 'app.js'), 'x');
    const { out, log } = h.run();
    assert.match(out, /^POF_SKIPPED tree changed since the recording started$/m, `${change}: ${out}`);
    assert.doesNotMatch(log, /pr-artifact publish/);
    assert.ok(!fs.existsSync(h.pending));
  }
});

test('proof_pof never publishes a video whose frames were not sampled', () => {
  for (const frames of ['', crypto.createHash('sha1').update('an earlier take').digest('hex')]) {
    const h = pofHome();
    const { out, log } = h.run({ frames });
    assert.match(out, /^POF_SKIPPED frames not checked: run proof_frames and read them$/m, out);
    assert.doesNotMatch(log, /pr-artifact publish/);
    assert.ok(!fs.existsSync(h.pending));
  }
});

test('proof_pof_publish keeps a POF that failed to publish until a new recording replaces it', () => {
  const h = pofHome();
  h.run(NO_PR);
  fs.appendFileSync(path.join(h.pending, 'body.md'), 'see /Users/someone/notes\n');
  const out = execFileSync('sh', ['-c', `. "${sh}"; SKILL_DIR="${path.join(root, 'skills', 'proof')}"; proof_pof_publish "${h.pending}" https://github.com/o/r/pull/7`],
    { encoding: 'utf8', env: fakeGh(path.dirname(h.mp4)) });
  assert.match(out, /^POF_SKIPPED leak: .* \(kept for \/ledger pr\)$/m, out);
  assert.ok(fs.existsSync(path.join(h.pending, 'body.md')), 'a failed publish dropped the pending POF');
});

test('proof_pof_dir gives distinct dirs to branches with the same slug', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-key-'));
  const dir = b => execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; proof_pof_dir o/r '${b}'`], { encoding: 'utf8' }).trim();
  assert.strictEqual(dir('feat/a-b'), path.join(home, 'out', pofKey('o/r', 'feat/a-b')));
  assert.notStrictEqual(dir('feat/a-b'), dir('feat-a/b'));
});

test('proof_rec_state counts an untracked source file as dirty, but not docs or the video folder', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-rec-'));
  const repo = path.join(home, 'repo'); fs.mkdirSync(repo);
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'pipe' });
  git('init', '-q'); git('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'base');
  const state = (v = 'out/video') => execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; proof_set VIDEO_OUT_DIR '${v}' >/dev/null; cd "${repo}"; proof_rec_state >/dev/null; . "$PROOF_HOME/out/run-current.env"; echo "$REC_DIRTY"`],
    { encoding: 'utf8' }).trim();
  fs.mkdirSync(path.join(repo, 'docs')); fs.writeFileSync(path.join(repo, 'docs', 'spec.md'), 'x');
  fs.mkdirSync(path.join(repo, 'out', 'video'), { recursive: true }); fs.writeFileSync(path.join(repo, 'out', 'video', 'a.mp4'), 'x');
  assert.strictEqual(state(), '0');
  assert.strictEqual(state('./out/video/'), '0');
  fs.writeFileSync(path.join(repo, 'feature.js'), 'x');
  assert.strictEqual(state(), '1');
  assert.strictEqual(state('out[x'), '1', 'a video dir that is not a valid pattern hid the change');
  fs.rmSync(path.join(repo, 'feature.js'));
  assert.strictEqual(state('o.t/video'), '1', 'a dot in the video dir matched another folder');
});

test('proof_frames samples PNG frames from the video', { skip: !hasFfmpeg && 'ffmpeg not on PATH' }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-frames-'));
  const mp4 = path.join(home, 'v.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=10', '-t', '7',
    '-pix_fmt', 'yuv420p', mp4], { stdio: 'ignore' });
  const out = execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; proof_frames "${mp4}"`], { encoding: 'utf8' });
  const frames = out.trim().split('\n');
  assert.ok(frames.length >= 2, out);
  for (const f of frames) assert.strictEqual(fs.readFileSync(f).subarray(1, 4).toString(), 'PNG');
  assert.strictEqual(fs.readFileSync(frames[0]).readUInt32BE(16), 64, 'a small frame was scaled up');
  // a long take spreads at most 41 frames over its length, at most 960 px wide.
  const long = path.join(home, 'long.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=1440x900:r=1', '-t', '600',
    '-pix_fmt', 'yuv420p', long], { stdio: 'ignore' });
  const many = execFileSync('sh', ['-c', `export PROOF_HOME="${home}"; . "${sh}"; proof_frames "${long}"`], { encoding: 'utf8' }).trim().split('\n');
  assert.ok(many.length >= 38 && many.length <= 41, `${many.length} frames`);
  assert.strictEqual(fs.readFileSync(many[0]).readUInt32BE(16), 960);
  const run = fs.readFileSync(path.join(home, 'out', 'run-current.env'), 'utf8');
  assert.ok(run.includes(`FRAMES_FOR='${crypto.createHash('sha1').update(fs.readFileSync(long)).digest('hex')}'`), run);
});
