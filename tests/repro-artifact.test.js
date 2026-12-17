// repro-artifact.sh publishes the round's repro with its shots through a fake gh.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { fakeGh, readLog } = require('./fake-gh');

const script = path.join(__dirname, '..', 'skills', 'inquest', 'repro-artifact.sh');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
const PR = 'https://github.com/o/r/pull/7';
const SHA = 'ae38ed7fe69c01323c90d211813582c053624376';

function run({ shots = () => [], extra = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-'));
  const repro = path.join(dir, 'repro.md'); fs.writeFileSync(repro, '## src/a.js:3\n\nproof: ok\n');
  const args = shots(dir);
  const out = execFileSync('sh', [script, PR, SHA, repro, ...args], {
    env: fakeGh(dir, { TMPDIR: dir, ...extra }),
  }).toString();
  return { out, log: readLog(dir), dir };
}

function twoShots(dir) {
  return ['1', '2'].map((n) => {
    const d = path.join(dir, 'prove-abc', n); fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, 'shot.png'); fs.writeFileSync(f, PNG); return f;
  });
}

test('each PNG maps to its own URL, also when two share a basename', () => {
  let a, b;
  const { out, log } = run({ shots: (dir) => ([a, b] = twoShots(dir)) });
  assert.ok(out.includes(`SHOT ${a} https://github.com/user-attachments/assets/a1\n`), out);
  assert.ok(out.includes(`SHOT ${b} https://github.com/user-attachments/assets/a2\n`), out);
  assert.match(out, /^ARTIFACT https:\/\/github\.com\/o\/r\/pull\/7\/artifacts\/7$/m);
  assert.match(log, /pr-artifact publish \S+ body\.md#Inquest repro --commit ae38ed7f/);
});

test('a round with no shot still publishes', () => {
  const { out, log } = run();
  assert.match(out, /^ARTIFACT /m);
  assert.doesNotMatch(out, /SHOTS_SKIPPED/);
  assert.match(log, /pr-artifact publish/);
});

test('ARTIFACT_SKIPPED becomes SHOTS_SKIPPED', () => {
  const { out } = run({ shots: twoShots, extra: { NO_EXT: '1' } });
  assert.match(out, /^SHOTS_SKIPPED gh-pr-artifact not installed/m);
  assert.doesNotMatch(out, /^ARTIFACT/m);
});

test('only a real PNG under $TMPDIR/prove- uploads', () => {
  let good;
  const { out, log } = run({ shots: (dir) => {
    const shots = path.join(dir, 'prove-abc'); fs.mkdirSync(shots);
    good = path.join(shots, 'a.png'); fs.writeFileSync(good, PNG);
    const secret = path.join(dir, 'id_rsa'); fs.writeFileSync(secret, 'KEY');
    const fake = path.join(shots, 'c.png'); fs.writeFileSync(fake, 'not a png');
    const link = path.join(shots, 'd.png'); fs.symlinkSync(secret, link);
    const outside = path.join(dir, 'e.png'); fs.writeFileSync(outside, PNG);
    // a newline must not split one checked path into a second, unchecked one.
    const nl = path.join(shots, 'x\n'); fs.mkdirSync(path.join(nl, 'k'), { recursive: true });
    fs.writeFileSync(path.join(nl, 'k', 'f.png'), PNG);
    return [good, secret, fake, link, outside, '--help', path.join(nl, 'k', 'f.png')];
  } });
  for (const f of ['id_rsa', 'c.png', 'd.png', 'e.png', '--help']) {
    assert.match(out, new RegExp(`^SHOT_REJECTED \\S*${f.replace('.', '\\.')} `, 'm'), `${f} was not rejected`);
  }
  assert.match(out, /^SHOT_REJECTED [^\n]*x$/m, 'a path with a newline was not rejected');
  assert.ok(out.includes(`SHOT ${good} https://github.com/user-attachments/assets/a1\n`), out);
  const publish = log.split('\n').find((l) => l.includes('pr-artifact publish'));
  assert.match(publish, /--attach 1\.png$/, 'only the good PNG was attached');
});

test('a shot with no URL is skipped by name, and the others still post', () => {
  let a, b;
  const { out } = run({ shots: (dir) => ([a, b] = twoShots(dir)), extra: { SHORT: '1' } });
  assert.ok(out.includes(`SHOT ${a} https://github.com/user-attachments/assets/a1\n`), out);
  assert.ok(out.includes(`SHOTS_SKIPPED no URL for ${b}\n`), out);
});
