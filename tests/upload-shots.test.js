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

function run({ login = 'true', profile = true, noUrl = '' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
  fs.writeFileSync(path.join(dir, 'agent-browser'), FAKE, { mode: 0o755 });
  const prof = path.join(dir, 'gh-profile');
  if (profile) fs.mkdirSync(prof);
  const a = path.join(dir, 'a.png'); const b = path.join(dir, 'b.png');
  fs.writeFileSync(a, 'x'); fs.writeFileSync(b, 'y');
  const out = execFileSync('sh', [script, 'https://github.com/o/r/pull/7', a, b], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, AB_LOG: path.join(dir, 'log'),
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
