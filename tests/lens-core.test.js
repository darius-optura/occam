const { test, before } = require('node:test');
const assert = require('node:assert');

let L;
before(async () => { L = await import('../skills/lens/core.mjs'); });

test('parseInput takes the three kinds and refuses the rest', () => {
  const ok = L.parseInput({ kind: 'spec', source: { root: 'a', elements: {} }, alt: 'x' });
  assert.deepStrictEqual(ok, { kind: 'spec', source: '{"root":"a","elements":{}}', alt: 'x', tokens: '' });
  assert.strictEqual(L.parseInput({ kind: 'mermaid', source: 'graph TD;a-->b', alt: 'f', tokens: ':root{}' }).tokens, ':root{}');
  assert.match(L.parseInput({ kind: 'svg', source: 'x', alt: 'x' }).error, /spec.*html.*mermaid/);
  assert.ok(L.parseInput({ kind: 'html', source: '<p>', alt: '' }).error);
  assert.ok(L.parseInput({ kind: 'html', source: '', alt: 'x' }).error);
  assert.ok(L.parseInput({ kind: 'html', source: '<p>', alt: 'x'.repeat(201) }).error);
  assert.ok(L.parseInput(null).error);
  assert.match(L.parseInput({ kind: 'spec', source: '{}', alt: 'x', tokens: ':root{}</style><script>' }).error, /tokens/);
});

test('buildPage fills the slots and cannot be closed by the source', () => {
  const t = '<style>/*LENS_TOKENS*/</style><script>const C = /*LENS_CONFIG*/null</script><div id="lens"><!--LENS_HTML--></div>';
  const page = L.buildPage(t, { kind: 'mermaid', source: 'a</script><!--b', theme: 'dark', tokens: ':root{--x:1}', alt: 'Lens' });
  assert.ok(!page.includes('a</script><!--b'));
  assert.ok(page.includes(':root{--x:1}'));
  const cfg = JSON.parse(page.match(/const C = (.*)<\/script><div/)[1]);
  assert.deepStrictEqual(cfg, { kind: 'mermaid', source: 'a</script><!--b', alt: 'Lens', theme: 'dark' });
  assert.ok(page.endsWith('<div id="lens"></div>'));
  const html = L.buildPage(t, { kind: 'html', source: '<b>hi</b>', theme: 'light', tokens: '', alt: 'Lens' });
  assert.ok(html.endsWith('<div id="lens"><b>hi</b></div>'));
});

test('themeOf reads the macOS appearance', () => {
  assert.strictEqual(L.themeOf('Dark\n'), 'dark');
  assert.strictEqual(L.themeOf(''), 'light');
  assert.strictEqual(L.themeOf(undefined), 'light');
});

test('parseBatch returns page errors and failed browser steps', () => {
  const status = errors => ({ command: ['eval'], success: true, result: { result: JSON.stringify({ errors }) } });
  const png = { command: ['screenshot'], success: true };
  assert.deepStrictEqual(L.parseBatch(JSON.stringify([status([]), png])), { errors: [], shot: true });
  assert.deepStrictEqual(L.parseBatch(JSON.stringify([
    status(['Mermaid: Parse error on line 2']),
    { command: ['screenshot'], success: false, error: 'Timeout' },
  ])), { errors: ['Mermaid: Parse error on line 2', 'screenshot: Timeout'], shot: false });
  assert.deepStrictEqual(L.parseBatch('bad output'), { errors: ['bad output'], shot: false });
  assert.deepStrictEqual(L.parseBatch('{"error":"no browser"}'), { errors: ['{"error":"no browser"}'], shot: false });
  assert.match(L.parseBatch('[{"command":["eval"],"success":true}]').errors[0], /page status/);
});
