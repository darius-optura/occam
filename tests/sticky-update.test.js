// sticky-update.sh edits only an inquest sticky that the current user wrote.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.join(__dirname, '..', 'skills', 'inquest', 'sticky-update.sh');

const FAKE = `#!/bin/sh
echo "$*" >> "$GH_LOG"
case "$*" in
  "api user") echo '{"login":"me"}' ;;
  *"-X PATCH"*) echo '{"html_url":"https://github.com/o/r/pull/7#issuecomment-5"}' ;;
  "api repos/"*) printf '%s' "$GH_COMMENT" ;;
esac
`;

function run(args, { login = 'me', body = '<!-- inquest:sticky -->\nold' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticky-'));
  fs.writeFileSync(path.join(dir, 'gh'), FAKE, { mode: 0o755 });
  const file = path.join(dir, 'sticky.md'); fs.writeFileSync(file, '<!-- inquest:sticky -->\nnew');
  const out = spawnSync('sh', [script, ...args(file)], { encoding: 'utf8', env: { ...process.env,
    PATH: `${dir}:${process.env.PATH}`, GH_LOG: path.join(dir, 'log'),
    GH_COMMENT: JSON.stringify({ user: { login }, body }) } });
  const log = fs.existsSync(path.join(dir, 'log')) ? fs.readFileSync(path.join(dir, 'log'), 'utf8') : '';
  return { ...out, log, file };
}

test('updates the sticky from the file', () => {
  const { status, stdout, log, file } = run(f => ['o/r', '5', f]);
  assert.strictEqual(status, 0, stdout);
  assert.match(stdout, /^STICKY_UPDATED https:\/\/github\.com\/o\/r\/pull\/7#issuecomment-5$/m);
  assert.ok(log.includes(`api -X PATCH repos/o/r/issues/comments/5 -F body=@${file}`), log);
});

test('refuses a comment that is not the sticky, or not the user\'s', () => {
  for (const opt of [{ login: 'other' }, { body: 'a normal comment' }]) {
    const { status, stdout, log } = run(f => ['o/r', '5', f], opt);
    assert.strictEqual(status, 1, JSON.stringify(opt));
    assert.match(stdout, /^STICKY_REFUSED/m);
    assert.doesNotMatch(log, /PATCH/);
  }
});

test('refuses a bad repo, id or file before any call', () => {
  for (const args of [f => ['o/r;x', '5', f], f => ['o/r', '5/../6', f], () => ['o/r', '5', '/nonexistent']]) {
    const { status, log } = run(args);
    assert.strictEqual(status, 2);
    assert.strictEqual(log, '');
  }
});
