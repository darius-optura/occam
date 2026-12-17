// ledger's pof_link, run from the SKILL.md block, against a fake gh.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { FAKE_GH } = require('./fake-gh');

const root = path.join(__dirname, '..');
const skill = fs.readFileSync(path.join(root, 'skills', 'ledger', 'SKILL.md'), 'utf8');
const block = skill.match(/```bash\n(pof_link\(\) \{[\s\S]*?\n\})\n```/)[1];
const SHA = 'ae38ed7fe69c01323c90d211813582c053624376';

function run({ pending = false, arts = [] } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-pof-'));
  fs.writeFileSync(path.join(home, 'gh'), FAKE_GH, { mode: 0o755 });
  const tmp = path.join(home, 'tmp'); fs.mkdirSync(tmp);
  fs.writeFileSync(path.join(tmp, 'body.md'), '- Add a thing.\n\nPOF: old\n\nDetails: https://x/c\n');
  const p = path.join(home, '.claude', 'proof', 'out', 'pof-feat-x');
  if (pending) {
    fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(p, 'body.md'), '# POF\n\nRecorded at `ae38ed7f`.\n');
    fs.writeFileSync(path.join(p, 'commit'), `${SHA}\n`);
    fs.writeFileSync(path.join(home, 'x.mp4'), 'video');
    fs.writeFileSync(path.join(p, 'mp4'), `${path.join(home, 'x.mp4')}\n`);
  }
  const out = execFileSync('sh', ['-c', `${block}\npof_link 7 feat/x`], { encoding: 'utf8', env: {
    ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}`, CLAUDE_PLUGIN_ROOT: root, REPO: 'o/r', TMP: tmp,
    GH_TOKEN: '', GH_LOG: path.join(home, 'log'), STATE: home, ARTS: JSON.stringify(arts),
    NO_EXT: '', NO_COMMIT: '', FAIL: '', NO_PR: '' } });
  const log = fs.existsSync(path.join(home, 'log')) ? fs.readFileSync(path.join(home, 'log'), 'utf8') : '';
  return { out, log, body: fs.readFileSync(path.join(tmp, 'body.md'), 'utf8'), pending: p };
}

test('pof_link publishes the pending POF and removes it', () => {
  const r = run({ pending: true });
  assert.match(r.log, /pr-artifact publish https:\/\/github\.com\/o\/r\/pull\/7 body\.md#POF --commit ae38ed7f/);
  assert.ok(!fs.existsSync(r.pending), 'the published POF is still pending');
});

test('pof_link links only the POF the user owns, above Details', () => {
  const arts = [{ number: 3, name: 'POF', creator: { login: 'someone' } },
    { number: 5, name: 'Inquest repro', creator: { login: 'me' } },
    { number: 9, name: 'POF', creator: { login: 'me' } }];
  const { body } = run({ arts });
  assert.strictEqual(body, '- Add a thing.\n\nPOF: https://github.com/o/r/pull/7/artifacts/9\n\nDetails: https://x/c\n');
});

test('pof_link with no POF drops the stale line and publishes nothing', () => {
  const { body, log } = run();
  assert.strictEqual(body, '- Add a thing.\n\nDetails: https://x/c\n');
  assert.doesNotMatch(log, /pr-artifact publish/);
});
