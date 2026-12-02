// upload-shots.sh drives GitHub's comment box through a fake agent-browser.
// The fake answers the login probe, records each upload, and fills the textarea.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const script = path.join(__dirname, '..', 'skills', 'inquest', 'upload-shots.sh');

const FAKE = `#!/bin/sh
echo "$*" >> "$AB_LOG"
while [ $# -gt 0 ]; do case $1 in --session|--profile) shift 2 ;; *) break ;; esac; done
case $1 in
  upload) n=$(( $(cat "$AB_STATE" 2>/dev/null || echo 0) + 1 )); echo $n > "$AB_STATE" ;;
  eval) case $2 in
    *user-login*) echo "$AB_LOGIN" ;;
    *__shotRead*) n=$(cat "$AB_STATE" 2>/dev/null || echo 0)
      [ "$n" -gt 0 ] && [ -z "$AB_NO_URL" ] && echo "\\"<img alt=\\\\\\"shot\\\\\\" src=\\\\\\"https://github.com/user-attachments/assets/0000-$n\\\\\\" />\\"" || echo '""' ;;
    *) echo true ;;
  esac ;;
esac
`;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);

function run({ login = 'true', profile = true, noUrl = '', extra = () => [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
  fs.writeFileSync(path.join(dir, 'agent-browser'), FAKE, { mode: 0o755 });
  const prof = path.join(dir, 'gh-profile');
  if (profile) fs.mkdirSync(prof);
  const shots = path.join(dir, 'prove-abc'); fs.mkdirSync(shots);
  const a = path.join(shots, 'a.png'); const b = path.join(shots, 'b.png');
  fs.writeFileSync(a, PNG); fs.writeFileSync(b, PNG);
  const out = execFileSync('sh', [script, 'https://github.com/o/r/pull/7', a, b, ...extra(dir)], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, TMPDIR: dir, AB_LOG: path.join(dir, 'log'),
      AB_STATE: path.join(dir, 'n'), AB_LOGIN: login, AB_NO_URL: noUrl,
      INQUEST_GITHUB_PROFILE: prof, SHOT_WAIT: '2' },
  }).toString();
  const log = fs.existsSync(path.join(dir, 'log')) ? fs.readFileSync(path.join(dir, 'log'), 'utf8') : '';
  return { out, log, a, b };
}

test('each screenshot gets its own attachment URL, and the draft is cleared', () => {
  const { out, log, a, b } = run();
  assert.ok(out.includes(`SHOT ${a} https://github.com/user-attachments/assets/0000-1`), out);
  assert.ok(out.includes(`SHOT ${b} https://github.com/user-attachments/assets/0000-2`), out);
  assert.match(log, /__shotClear/, 'the draft was not cleared');
  assert.match(log, /close/, 'the browser session stays open');
});

test('no profile, no login, or no URL skips the upload and never fails the post', () => {
  assert.match(run({ profile: false }).out, /^SHOTS_SKIPPED no GitHub profile/m);
  const out = run({ login: 'false' });
  assert.match(out.out, /^SHOTS_SKIPPED not logged in to GitHub/m);
  assert.match(out.log, /close/);
  assert.match(run({ noUrl: '1' }).out, /^SHOTS_SKIPPED no attachment URL for .*a\.png/m);
});

test('only a real PNG under $TMPDIR/prove- uploads', () => {
  const { out, log } = run({ extra: (dir) => {
    const secret = path.join(dir, 'id_rsa'); fs.writeFileSync(secret, 'KEY');
    const fake = path.join(dir, 'prove-abc', 'c.png'); fs.writeFileSync(fake, 'not a png');
    const link = path.join(dir, 'prove-abc', 'd.png'); fs.symlinkSync(secret, link);
    const outside = path.join(dir, 'e.png'); fs.writeFileSync(outside, PNG);
    // a newline must not split one checked path into a second, unchecked one.
    const nl = path.join(dir, 'prove-abc', 'x\n'); fs.mkdirSync(path.join(nl, 'k'), { recursive: true });
    fs.writeFileSync(path.join(nl, 'k', 'f.png'), PNG);
    return [secret, fake, link, outside, '--help', path.join(nl, 'k', 'f.png')];
  } });
  for (const f of ['id_rsa', 'c.png', 'd.png', 'e.png', '--help']) {
    assert.match(out, new RegExp(`^SHOT_REJECTED \\S*${f.replace('.', '\\.')} `, 'm'), `${f} was not rejected`);
  }
  assert.doesNotMatch(log, /upload \S+ \S*(id_rsa|c\.png|d\.png|e\.png|--help)/, 'a rejected file reached upload');
  assert.match(out, /^SHOT_REJECTED [^\n]*x$/m, 'a path with a newline was not rejected');
  assert.doesNotMatch(log, /prove-abc\/x/, 'a path with a newline reached the browser');
  assert.match(out, /^SHOT \S+a\.png /m);
});
