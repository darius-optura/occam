const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const BROWSERS = { browsers: [{ key: 'other', pane: { pane: 'block:b' } }, { key: 'ours', pane: { pane: 'block:c' } }] };
const SHOT = [{ command: ['screenshot'], success: true }];

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lens-rex-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, 'calls');
  writeFileSync(log, '');
  for (const program of ['rex', 'terminal-browser']) {
    writeFileSync(join(dir, program), `#!/bin/sh
echo "${program} $*" >> "$TMPDIR/calls"
case "$1" in
  block) echo "$BLOCKS" ;;
  split) echo '{"block_ids":["block:c"]}' ;;
  ls) echo "$LS" ;;
  new-tab) echo "$NEWTAB" ;;
  action) case "$*" in *batch*) cat > "$TMPDIR/batch"; echo "$BATCH"; exit "$BATCH_EXIT" ;; esac ;;
esac
`, { mode: 0o755 });
  }
  return (block, { reuse = false, browsers = BROWSERS, batch = SHOT, batchExit = 0,
    newTab = 'opened tab 3 in ours (terminal-browser ls for details)' } = {}) => {
    const res = spawnSync(process.execPath, [join(__dirname, '../skills/lens/rex.mjs'), 'session:s', block], {
      encoding: 'utf8',
      input: JSON.stringify({ kind: 'html', source: '<b>ok</b>', alt: 'Sample' }),
      env: { ...process.env, PATH: dir + ':' + process.env.PATH, TMPDIR: dir,
        LS: JSON.stringify(browsers), BATCH: JSON.stringify(batch), BATCH_EXIT: String(batchExit), NEWTAB: newTab,
        BLOCKS: JSON.stringify({ blocks: [
          { block_id: 'block:a', window_id: 'w' },
          { block_id: 'block:b', label: 'Lens', window_id: 'other' },
          ...(reuse ? [{ block_id: 'block:c', label: 'Lens', window_id: 'w' }] : []),
        ] }) },
    });
    return { ...res, dir, calls: readFileSync(log, 'utf8') };
  };
}

test('Lens splits right at the given anchor and ignores browsers in other Rex tabs', t => {
  const r = fixture(t)('block:a');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.calls, /rex split -s session:s -b block:a .*--split=right .*--focus=false .*-- terminal-browser open /);
  assert.doesNotMatch(r.calls, /new-tab|--browser other/);
  const html = r.calls.match(/terminal-browser open (.*\.html)/)[1];
  assert.match(readFileSync(html, 'utf8'), /<b>ok<\/b>/);
  assert.match(readFileSync(join(r.dir, 'batch'), 'utf8'), /"screenshot","--full"/);
  assert.match(r.calls, /action --browser ours done/);
});

test('Lens targets a fresh tab in the existing Lens split', t => {
  const r = fixture(t)('block:a', { reuse: true });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.calls, /rex split/);
  assert.match(r.calls, /new-tab --browser ours/);
  assert.match(r.calls, /action --browser ours --tab 3 -- batch --json/);
});

test('a failed browser step still reports the page errors and releases the browser', t => {
  const r = fixture(t)('block:a', {
    batchExit: 1,
    batch: [
      { command: ['eval'], success: true, result: { result: JSON.stringify({ errors: ['Mermaid: Parse error on line 2'] }) } },
      { command: ['screenshot'], success: false, error: 'Element not found' },
    ],
  });
  assert.equal(r.status, 1);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.errors, ['Mermaid: Parse error on line 2', 'screenshot: Element not found']);
  assert.equal(out.png, null);
  assert.equal(out.browser, 'ours');
  assert.match(r.calls, /action --browser ours done/);
});

test('a Lens pane with no browser stops before it opens a tab', t => {
  const r = fixture(t)('block:a', { reuse: true, browsers: { browsers: [] } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /The Lens pane has no ready terminal-browser/);
  assert.doesNotMatch(r.calls, /new-tab|rex split/);
});

test('an unreadable new-tab reply stops before any browser action', t => {
  const r = fixture(t)('block:a', { reuse: true, newTab: 'terminal-browser: no browser ours' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Cannot identify the new Lens tab/);
  assert.doesNotMatch(r.calls, /action/);
});

test('a stale anchor never opens a browser', t => {
  const r = fixture(t)('block:stale');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Cannot find the chat pane/);
  assert.doesNotMatch(r.calls, /rex split|terminal-browser/);
});
