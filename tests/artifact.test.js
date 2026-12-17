// artifact.sh publishes one pull request artifact through a fake gh.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { FAKE_GH } = require('./fake-gh');

const script = path.join(__dirname, '..', 'skills', 'proof', 'artifact.sh');


function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-'));
  fs.writeFileSync(path.join(dir, 'gh'), FAKE_GH, { mode: 0o755 });
  return dir;
}

function env(dir, extra = {}) {
  return { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_TOKEN: '', GH_LOG: path.join(dir, 'log'),
    STATE: dir, NO_EXT: '', NO_COMMIT: '', FAIL: '', NO_PR: '', ...extra };
}

function run(dir, args, extra) {
  const out = execFileSync('sh', [script, ...args], { env: env(dir, extra) }).toString();
  const log = fs.existsSync(path.join(dir, 'log')) ? fs.readFileSync(path.join(dir, 'log'), 'utf8') : '';
  return { out, log };
}

function files(dir) {
  const body = path.join(dir, 'in.md'); fs.writeFileSync(body, '## Repro\n\nproof: ok\n');
  for (const d of ['a', 'b']) { fs.mkdirSync(path.join(dir, d)); fs.writeFileSync(path.join(dir, d, 'shot.png'), d); }
  return { body, a: path.join(dir, 'a', 'shot.png'), b: path.join(dir, 'b', 'shot.png') };
}

const PR = 'https://github.com/o/r/pull/7';
const SHA = 'ae38ed7fe69c01323c90d211813582c053624376';

test('publishes with the current token and prints one ASSET per file in order', () => {
  const dir = setup(); const { body, a, b } = files(dir);
  const { out, log } = run(dir, [PR, 'Inquest repro', body, SHA, a, b]);
  assert.match(out, /^ARTIFACT https:\/\/github\.com\/o\/r\/pull\/7\/artifacts\/7$/m, out);
  assert.ok(out.includes(`ASSET ${a} https://github.com/user-attachments/assets/a1\n`), out);
  assert.ok(out.includes(`ASSET ${b} https://github.com/user-attachments/assets/a2\n`), out);
  assert.match(log, /^GH_TOKEN=tok pr-artifact publish https:\/\/github\.com\/o\/r\/pull\/7 body\.md#Inquest repro --commit ae38ed7f/m, log);
});

test('no extension, a failed publish, or an unpushed commit skips and exits 0', () => {
  let dir = setup(); let f = files(dir);
  assert.match(run(dir, [PR, 'POF', f.body, SHA], { NO_EXT: '1' }).out, /^ARTIFACT_SKIPPED gh-pr-artifact not installed/m);
  dir = setup(); f = files(dir);
  assert.match(run(dir, [PR, 'POF', f.body, SHA], { FAIL: '1' }).out, /^ARTIFACT_SKIPPED .*Not Found/m);
  dir = setup(); f = files(dir);
  const r = run(dir, [PR, 'POF', f.body, SHA], { NO_COMMIT: '1' });
  assert.match(r.out, /^ARTIFACT_SKIPPED ae38ed7f not on GitHub: push first/m);
  assert.doesNotMatch(r.log, /pr-artifact publish/);
});

test('a body with a local path never publishes', () => {
  const dir = setup(); const body = path.join(dir, 'in.md');
  fs.writeFileSync(body, `ran ${os.homedir()}/x\n`);
  const r = run(dir, [PR, 'POF', body, SHA]);
  assert.match(r.out, /^ARTIFACT_SKIPPED leak/m);
  assert.doesNotMatch(r.log, /pr-artifact publish/);
});

test('an empty commit publishes with no commit', () => {
  const dir = setup(); const { body } = files(dir);
  const r = run(dir, [PR, 'POF', body, '']);
  assert.match(r.out, /^ARTIFACT /m);
  assert.match(r.log, /--commit $/m);
  assert.doesNotMatch(r.log, /commits\//);
});

test('a symlink or a missing file never uploads', () => {
  const dir = setup(); const { body, a } = files(dir);
  const link = path.join(dir, 'l.png'); fs.symlinkSync(a, link);
  const r = run(dir, [PR, 'POF', body, '', link]);
  assert.match(r.out, /^ARTIFACT_SKIPPED .*l\.png not a regular file/m);
  assert.doesNotMatch(r.log, /pr-artifact publish/);
});

test('the leak gate checks the published copy, attachment names included', () => {
  const dir = setup(); const { body } = files(dir);
  const tok = path.join(dir, `ghp_${'a'.repeat(30)}.png`); fs.writeFileSync(tok, 'x');
  const r = run(dir, [PR, 'POF', body, '', tok]);
  assert.match(r.out, /^ARTIFACT_SKIPPED leak/m);
  assert.doesNotMatch(r.log, /pr-artifact publish/);
});
