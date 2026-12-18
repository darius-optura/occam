// artifact.sh publishes one pull request artifact through a fake gh.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { fakeGh, readLog } = require('./fake-gh');

const script = path.join(__dirname, '..', 'skills', 'proof', 'artifact.sh');
const PR = 'https://github.com/o/r/pull/7';
const SHA = 'ae38ed7fe69c01323c90d211813582c053624376';

function run(args, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-'));
  const body = path.join(dir, 'in.md'); fs.writeFileSync(body, '## Repro\n\nproof: ok\n');
  const files = (typeof args === 'function' ? args(dir) : args);
  const out = execFileSync('sh', [script, PR, 'Inquest repro', body, SHA, ...files], { env: fakeGh(dir, extra) }).toString();
  return { out, log: readLog(dir), files, body };
}

function two(dir) {
  return ['a', 'b'].map((d) => { fs.mkdirSync(path.join(dir, d)); const f = path.join(dir, d, 'shot.png'); fs.writeFileSync(f, d); return f; });
}

test('publishes with the current token and prints one ASSET per file in order', () => {
  const { out, log, files: [a, b] } = run(two);
  assert.match(out, /^ARTIFACT https:\/\/github\.com\/o\/r\/pull\/7\/artifacts\/7$/m, out);
  assert.ok(out.includes(`ASSET ${a} https://github.com/user-attachments/assets/a1\n`), out);
  assert.ok(out.includes(`ASSET ${b} https://github.com/user-attachments/assets/a2\n`), out);
  assert.match(log, /^GH_TOKEN=tok pr-artifact publish https:\/\/github\.com\/o\/r\/pull\/7 body\.md#Inquest repro --commit ae38ed7f\S* --attach 1\.png --attach 2\.png$/m, log);
});

test('a link the extension did not rewrite prints ASSET_MISSING, never a URL from the body', () => {
  const { out, files: [a, b] } = run((dir) => {
    const shots = two(dir);
    fs.writeFileSync(path.join(dir, 'in.md'), 'echo https://github.com/user-attachments/assets/evil\n');
    return shots;
  }, { SHORT: '1' });
  assert.ok(out.includes(`ASSET ${a} https://github.com/user-attachments/assets/a1\n`), out);
  assert.ok(out.includes(`ASSET_MISSING ${b}\n`), out);
  assert.doesNotMatch(out, /evil/);
});

test('no extension, a failed publish, an unpushed commit or no artifact number skips and exits 0', () => {
  assert.match(run([], { NO_EXT: '1' }).out, /^ARTIFACT_SKIPPED gh-pr-artifact not installed/m);
  assert.match(run([], { FAIL: '1' }).out, /^ARTIFACT_SKIPPED .*Not Found/m);
  assert.match(run([], { NONUM: '1' }).out, /^ARTIFACT_SKIPPED no artifact number/m);
  const r = run([], { NO_COMMIT: '1' });
  assert.match(r.out, /^ARTIFACT_SKIPPED ae38ed7f not on GitHub: push first/m);
  assert.doesNotMatch(r.log, /pr-artifact publish/);
});

test('a body with a local path never publishes', () => {
  const r = run((dir) => { fs.writeFileSync(path.join(dir, 'in.md'), `ran ${os.homedir()}/x\n`); return []; });
  assert.match(r.out, /^ARTIFACT_SKIPPED leak/m);
  assert.doesNotMatch(r.log, /pr-artifact publish/);
});

test('a symlinked body, a file that is not png or mp4, or a missing leak checker never publishes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-'));
  const secret = path.join(dir, 'secret'); fs.writeFileSync(secret, 'PRIVATE\n');
  const link = path.join(dir, 'repro.md'); fs.symlinkSync(secret, link);
  const body = path.join(dir, 'in.md'); fs.writeFileSync(body, 'x\n');
  const txt = path.join(dir, 'notes.txt'); fs.writeFileSync(txt, 'x');
  const alone = path.join(dir, 'alone', 'proof'); fs.mkdirSync(alone, { recursive: true });
  fs.copyFileSync(script, path.join(alone, 'artifact.sh'));
  const cases = [[script, link, [], /^ARTIFACT_SKIPPED body not a regular file/m],
    [script, body, [txt], /^ARTIFACT_SKIPPED unsupported file /m],
    [path.join(alone, 'artifact.sh'), body, [], /^ARTIFACT_SKIPPED leak check failed: /m]];
  for (const [s, b, files, want] of cases) {
    const out = execFileSync('sh', [s, PR, 'POF', b, SHA, ...files], { env: fakeGh(dir) }).toString();
    assert.match(out, want, out);
  }
  assert.doesNotMatch(readLog(dir), /pr-artifact publish/);
});

test('a commit that is not a full SHA, or a malformed repo, never publishes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-'));
  const body = path.join(dir, 'in.md'); fs.writeFileSync(body, 'x\n');
  const cases = [[PR, ''], [PR, 'main'], [PR, SHA.slice(0, 8)], [PR, SHA.toUpperCase()], ['https://github.com/a/b/c/pull/7', SHA]];
  for (const [url, sha] of cases) {
    const out = execFileSync('sh', [script, url, 'POF', body, sha], { env: fakeGh(dir) }).toString();
    assert.match(out, /^ARTIFACT_SKIPPED (no full commit SHA|bad PR url)/m, `${url} ${sha}: ${out}`);
  }
  assert.doesNotMatch(readLog(dir), /pr-artifact publish/);
});

test('a symlink never uploads, and a file name never reaches the arguments', () => {
  const r = run((dir) => { const odd = path.join(dir, 'a\n--title=x.png'); fs.writeFileSync(odd, 'x'); return [odd]; });
  assert.match(r.log, /--attach 1\.png$/m, r.log);
  assert.doesNotMatch(r.log, /--title/);
  const s = run((dir) => { const f = path.join(dir, 'f'); fs.writeFileSync(f, 'x'); const l = path.join(dir, 'l.png'); fs.symlinkSync(f, l); return [l]; });
  assert.match(s.out, /^ARTIFACT_SKIPPED .*l\.png not a regular file/m);
  assert.doesNotMatch(s.log, /pr-artifact publish/);
});

test('a PR URL with anything after the number never publishes', () => {
  for (const raw of ['https://github.com/a/b/pull/1/files/../../../../o/r/pull/7', 'https://github.com/o/r/pull/7/', 'https://github.com/o/r/pull/7#x']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-'));
    const body = path.join(dir, 'in.md'); fs.writeFileSync(body, 'x\n');
    const out = execFileSync('sh', [script, raw, 'POF', body, SHA], { env: fakeGh(dir) }).toString();
    assert.match(out, /^ARTIFACT_SKIPPED bad PR url /m, `${raw}: ${out}`);
    assert.doesNotMatch(readLog(dir), /pr-artifact publish/);
  }
});

test('a body swapped for a symlink after its check never publishes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-'));
  const body = path.join(dir, 'in.md'); fs.writeFileSync(body, 'x\n');
  const secret = path.join(dir, 'secret.txt'); fs.writeFileSync(secret, 'reviewer-private-note\n');
  const bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
  // artifact.sh calls mktemp between the check and the copy: swap the body there.
  fs.writeFileSync(path.join(bin, 'mktemp'), `#!/bin/sh\nrm -f '${body}'; ln -s '${secret}' '${body}'\nexec /usr/bin/mktemp "$@"\n`, { mode: 0o755 });
  const env = fakeGh(dir); env.PATH = `${bin}:${env.PATH}`;
  const out = execFileSync('sh', [script, PR, 'POF', body, SHA], { env }).toString();
  assert.match(out, /^ARTIFACT_SKIPPED body not a regular file$/m, out);
  assert.doesNotMatch(readLog(dir), /pr-artifact publish/);
});

test('commit none publishes an artifact tied to no commit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-'));
  const body = path.join(dir, 'in.md'); fs.writeFileSync(body, '## Problem\n\nx\n');
  const out = execFileSync('sh', [script, PR, 'Change', body, 'none'], { env: fakeGh(dir) }).toString();
  assert.match(out, /^ARTIFACT https:\/\/github\.com\/o\/r\/pull\/7\/artifacts\/7$/m, out);
  const log = readLog(dir);
  assert.match(log, /pr-artifact publish https:\/\/github\.com\/o\/r\/pull\/7 body\.md#Change --commit $/m, log);
  assert.doesNotMatch(log, /commits\//);
});
