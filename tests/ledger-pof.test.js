// ledger's pof_link, run from the SKILL.md block, against a fake gh.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const { fakeGh, readLog } = require('./fake-gh');

const root = path.join(__dirname, '..');
const skill = fs.readFileSync(path.join(root, 'skills', 'ledger', 'SKILL.md'), 'utf8');
const block = skill.match(/```bash\n(pof_link\(\) \{[\s\S]*?\n\})\n```/)[1];
const SHA = 'ae38ed7fe69c01323c90d211813582c053624376';
const MINE = [{ number: 3, name: 'POF', creator: { login: 'someone' } },
  { number: 5, name: 'Inquest repro', creator: { login: 'me' } },
  { number: 9, name: 'POF', creator: { login: 'me' } }];
const LINK = 'https://github.com/o/r/pull/7/artifacts/9';

function run({ pending = false, arts = [], body = '- Add a thing.\n\nPOF: old\n\nDetails: https://x/c\n', extra = {}, details } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-pof-'));
  const tmp = path.join(home, 'tmp'); fs.mkdirSync(tmp);
  fs.writeFileSync(path.join(tmp, 'body.md'), body);
  if (details !== undefined) fs.writeFileSync(path.join(tmp, 'details.md'), details);
  const key = crypto.createHash('sha1').update('o/r\nfeat/x').digest('hex').slice(0, 16);
  const p = path.join(home, '.claude', 'proof', 'out', `pof-${key}`);
  if (pending) {
    fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(p, 'body.md'), '# POF\n\nRecorded at `ae38ed7f`.\n');
    fs.writeFileSync(path.join(p, 'commit'), `${SHA}\n`);
    fs.writeFileSync(path.join(p, 'pof.mp4'), 'video');
  }
  const out = execFileSync('sh', ['-c', `${block}\npof_link 7 feat/x`], { encoding: 'utf8', env: fakeGh(home, {
    HOME: home, CLAUDE_PLUGIN_ROOT: root, REPO: 'o/r', TMP: tmp, ARTS: JSON.stringify(arts), PR_COMMITS: `x\n${SHA}`, ...extra }) });
  const d = details !== undefined ? fs.readFileSync(path.join(tmp, 'details.md'), 'utf8') : undefined;
  return { out, log: readLog(home), body: fs.readFileSync(path.join(tmp, 'body.md'), 'utf8'), details: d, pending: p };
}

test('pof_link publishes the pending POF and removes it', () => {
  const r = run({ pending: true });
  assert.match(r.log, /pr-artifact publish https:\/\/github\.com\/o\/r\/pull\/7 body\.md#POF --commit ae38ed7f\S* --attach 1\.mp4/);
  assert.ok(!fs.existsSync(r.pending), 'the published POF is still pending');
});

test('pof_link keeps a pending POF whose commit is not in the PR', () => {
  const r = run({ pending: true, extra: { PR_COMMITS: 'other' } });
  assert.match(r.out, /^POF_SKIPPED ae38ed7f is not in PR #7 \(kept for \/ledger pr\)$/m, r.out);
  assert.doesNotMatch(r.log, /pr-artifact publish/);
  assert.ok(fs.existsSync(path.join(r.pending, 'body.md')));
});

test('pof_link keeps the pending POF when the PR commit lookup fails', () => {
  const r = run({ pending: true, extra: { API_FAIL: '1' } });
  assert.match(r.out, /^POF_SKIPPED commit lookup failed \(kept for \/ledger pr\)$/m, r.out);
  assert.doesNotMatch(r.log, /pr-artifact publish/);
  assert.ok(fs.existsSync(path.join(r.pending, 'body.md')));
});

test('pof_link keeps the pending POF when the publish fails', () => {
  const r = run({ pending: true, extra: { FAIL: '1' } });
  assert.match(r.out, /^POF_SKIPPED .*kept for \/ledger pr/m);
  assert.ok(fs.existsSync(path.join(r.pending, 'body.md')));
});

test('pof_link links only the POF the user owns, from any commit, above Details', () => {
  const r = run({ arts: MINE });
  assert.match(r.log, /GH_TOKEN=tok pr-artifact list https:\/\/github\.com\/o\/r\/pull\/7 --commit all/);
  assert.strictEqual(r.body, `- Add a thing.\n\nPOF: ${LINK}\n\nDetails: https://x/c\n`);
});

test('pof_link puts the link first in a template POF section', () => {
  const body = '- Add a thing.\n\n## POF\n\n- POF artifact: old\n- Run `npm test`; 12 pass.\n\nDetails: https://x/c\n';
  assert.strictEqual(run({ arts: MINE, body }).body,
    `- Add a thing.\n\n## POF\n\n- POF artifact: ${LINK}\n- Run \`npm test\`; 12 pass.\n\nDetails: https://x/c\n`);
});

test('pof_link with no POF drops the stale line and publishes nothing', () => {
  const { body, log } = run();
  assert.strictEqual(body, '- Add a thing.\n\nDetails: https://x/c\n');
  assert.doesNotMatch(log, /pr-artifact publish/);
});

test('pof_link keeps the live PR link when the lookup fails', () => {
  const body = '- Add a thing.\n\nDetails: https://x/c\n';
  const r = run({ arts: MINE, body, extra: { API_FAIL: '1', PR_BODY: `- Old.\n\nPOF: ${LINK}\n\nDetails: https://x/c` } });
  assert.strictEqual(r.body, `- Add a thing.\n\nPOF: ${LINK}\n\nDetails: https://x/c\n`);
  assert.match(r.out, /^POF_LINK_SKIPPED/m);
});

test('pof_link keeps only this PR artifact link from the live body', () => {
  const body = '- Add a thing.\n\nDetails: https://x/c\n';
  for (const bad of ['https://evil.example/x', 'https://github.com/o/r/pull/8/artifacts/9', 'https://github.com/x/r/pull/7/artifacts/9']) {
    const r = run({ body, extra: { API_FAIL: '1', PR_BODY: `- Old.\n\nPOF: ${bad}\n\nDetails: https://x/c` } });
    assert.strictEqual(r.body, body, bad);
  }
});

test('pof_link writes the link into the details comment when the body allows no links', () => {
  const body = 'Open long chats faster.\n';
  const details = '<!-- ledger:details -->\n- Change.\n\nPOF: https://github.com/o/r/pull/7/artifacts/3\n\n## Main flows\n- x\n';
  const r = run({ arts: MINE, body, details });
  assert.strictEqual(r.body, body);
  assert.strictEqual(r.details, `<!-- ledger:details -->\n- Change.\n\n## Main flows\n- x\n\nPOF: ${LINK}\n`);
});

test('pof_link keeps the link only from the details comment the user wrote', () => {
  const details = '<!-- ledger:details -->\n## Main flows\n- x\n';
  const marked = url => `<!-- ledger:details -->\nPOF: ${url}`;
  const other = { author: { login: 'someone' }, body: marked('https://github.com/o/r/pull/7/artifacts/999') };
  const mine = { author: { login: 'me' }, body: marked(LINK) };
  const r = run({ body: 'Summary.\n', details, extra: { LIST_FAIL: '1', PR_JSON: JSON.stringify({ body: 'Summary.', comments: [other, mine] }) } });
  assert.strictEqual(r.details, `${details}\nPOF: ${LINK}\n`);
  const alone = run({ body: 'Summary.\n', details, extra: { LIST_FAIL: '1', PR_JSON: JSON.stringify({ body: 'Summary.', comments: [other] }) } });
  assert.strictEqual(alone.details, details);
});

test('pof_link drops a Details line from the details comment and puts the link last', () => {
  const details = '<!-- ledger:details -->\n- Change.\n\nDetails: <link to the ledger comment, filled in step 5>\n\n## Main flows\n- x\n';
  const r = run({ arts: MINE, body: 'Summary.\n', details });
  assert.strictEqual(r.details, `<!-- ledger:details -->\n- Change.\n\n## Main flows\n- x\n\nPOF: ${LINK}\n`);
});
