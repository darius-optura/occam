// prove-scratch.sh keeps the provers' scratch and deletes only <git root>/.prove.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');

const script = path.join(__dirname, '..', 'skills', 'scrutiny', 'prove-scratch.sh');

function repo() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scratch-'));
  const r = path.join(tmp, 'repo'); fs.mkdirSync(r);
  const git = (...a) => execFileSync('git', ['-C', r, ...a], { stdio: 'pipe' });
  git('init', '-q'); fs.writeFileSync(path.join(r, 'a.txt'), 'a');
  git('add', '.'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'x');
  const run = (...a) => spawnSync('sh', [script, ...a], { encoding: 'utf8', env: { ...process.env, TMPDIR: tmp } });
  return { tmp, r, run, kept: path.join(fs.realpathSync(tmp), 'prove-abcd1234') };
}

test('end copies .prove to $TMPDIR, deletes it, and reports an unchanged tree', () => {
  const { r, run, kept } = repo();
  assert.strictEqual(run('begin', r, 'abcd1234').status, 0);
  fs.mkdirSync(path.join(r, '.prove', '1'), { recursive: true });
  fs.writeFileSync(path.join(r, '.prove', '1', 'repro.sh'), 'echo hi');
  const out = run('end', r, 'abcd1234');
  assert.strictEqual(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, new RegExp(`^SCRATCH_KEPT ${kept}$`, 'm'));
  assert.ok(fs.existsSync(path.join(kept, '1', 'repro.sh')), 'the copy is missing');
  assert.ok(!fs.existsSync(path.join(r, '.prove')), '.prove was not deleted');
});

test('a tree that changed outside .prove fails and names the path', () => {
  const { r, run } = repo();
  run('begin', r, 'abcd1234');
  fs.writeFileSync(path.join(r, 'a.txt'), 'changed');
  const out = run('end', r, 'abcd1234');
  assert.strictEqual(out.status, 1);
  assert.match(out.stdout, /^SCRATCH_CHANGED[\s\S]*a\.txt/m);
});

test('end without begin fails, and bad input deletes nothing', () => {
  const { tmp, r, run } = repo();
  fs.mkdirSync(path.join(r, '.prove'));
  assert.match(run('end', r, 'abcd1234').stdout, /^SCRATCH_NO_BASELINE/m);
  for (const sha of ['../../x', 'ABCD1234', 'abc']) {
    const out = run('begin', r, sha);
    assert.strictEqual(out.status, 2, sha);
  }
  // a symlinked .prove must not lead the delete out of the repo
  const r2 = repo();
  const victim = path.join(tmp, 'victim'); fs.mkdirSync(victim); fs.writeFileSync(path.join(victim, 'k'), 'k');
  r2.run('begin', r2.r, 'abcd1234');
  fs.symlinkSync(victim, path.join(r2.r, '.prove'));
  const out = r2.run('end', r2.r, 'abcd1234');
  assert.strictEqual(out.status, 2, out.stdout);
  assert.ok(fs.existsSync(path.join(victim, 'k')), 'the symlink target was deleted');
});

test('a planted symlink in a shared TMPDIR is never followed', () => {
  const { tmp, r, run, kept } = repo();
  const victim = path.join(tmp, 'victim'); fs.writeFileSync(victim, 'keep me');
  fs.symlinkSync(victim, `${kept}.before`);
  run('begin', r, 'abcd1234');
  assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'keep me', 'begin wrote through the symlink');
  const dir = path.join(tmp, 'victim-dir'); fs.mkdirSync(dir);
  fs.symlinkSync(dir, kept);
  fs.mkdirSync(path.join(r, '.prove'));
  fs.writeFileSync(path.join(r, '.prove', 'x'), 'x');
  run('end', r, 'abcd1234');
  assert.deepStrictEqual(fs.readdirSync(dir), [], 'end copied through the symlink');
  assert.strictEqual(fs.statSync(kept).mode & 0o077, 0, 'the kept copy is readable by others');
});
