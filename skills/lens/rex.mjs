import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { buildPage, parseBatch, parseInput, themeOf } from './core.mjs';

function run([program, ...args]) {
  return execFileSync(program, args, { encoding: 'utf8', timeout: 60000 });
}

function browserIn(block) {
  const { browsers } = JSON.parse(run(['terminal-browser', 'ls', '--all', '--json']));
  return browsers.find(b => b.pane?.pane === block)?.key;
}

async function open(session, anchor, html) {
  const { blocks } = JSON.parse(run(['rex', 'block', 'ls', '-s', session, '--json']));
  const chat = blocks.find(b => b.block_id === anchor);
  if (!chat?.window_id) throw new Error('Cannot find the chat pane in that Rex session.');
  const panel = blocks.find(b => b.window_id === chat.window_id && b.label === 'Lens' && b.block_id !== anchor);
  if (panel) {
    const browser = browserIn(panel.block_id);
    if (!browser) throw new Error('The Lens pane has no ready terminal-browser. Check it before retrying.');
    const result = run(['terminal-browser', 'new-tab', '--browser', browser, html]);
    const tab = result.match(/^opened tab (\d+)/m)?.[1];
    if (!tab) throw new Error('Cannot identify the new Lens tab.');
    return { browser, tab };
  }

  const split = run(['rex', 'split', '-s', session, '-b', anchor, '--label', 'Lens', '--split=right',
    '--focus=false', '--json', '--', 'terminal-browser', 'open', html]);
  const [block] = JSON.parse(split).block_ids;
  if (!block) throw new Error('Rex did not return a pane ID.');
  const deadline = Date.now() + 30000;
  do {
    const browser = browserIn(block);
    if (browser) return { browser };
    await delay(300);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for terminal-browser in ' + block);
}

async function main() {
  const [session, anchor] = process.argv.slice(2);
  if (!session?.startsWith('session:') || !anchor?.startsWith('block:')) {
    throw new Error('Usage: node rex.mjs session:ID block:ID < input.json');
  }
  const input = parseInput(JSON.parse(readFileSync(0, 'utf8')));
  if (input.error) throw new Error(input.error);
  const template = readFileSync(new URL('./page.html', import.meta.url), 'utf8');
  const style = spawnSync('defaults', ['read', '-g', 'AppleInterfaceStyle'], { encoding: 'utf8' });
  const theme = themeOf(style.stdout);
  const dir = mkdtempSync(join(tmpdir(), 'occam-lens-'));
  const html = join(dir, 'lens.html');
  const png = join(dir, 'lens.png');
  writeFileSync(html, buildPage(template, { ...input, theme }));
  const target = await open(session, anchor, html);
  const action = ['action', '--browser', target.browser];
  try {
    const tab = target.tab ? ['--tab', target.tab] : [];
    const steps = [
      ['wait', '--fn', 'document.documentElement.dataset.lens'],
      ['eval', 'JSON.stringify(window.__lens)'],
      // Element screenshots can leave the area below the viewport blank.
      ['screenshot', '--full', png],
    ];
    // batch exits 1 when a step fails but still prints every step's result.
    const batch = spawnSync('terminal-browser', [...action, ...tab, '--', 'batch', '--json'],
      { input: JSON.stringify(steps), encoding: 'utf8', timeout: 60000 });
    const shot = parseBatch(batch.stdout || batch.stderr || String(batch.error ?? ''));
    console.log(JSON.stringify({ ...target, html, png: shot.shot ? png : null, errors: shot.errors }));
    if (!shot.shot || shot.errors.length) process.exitCode = 1;
  } finally {
    spawnSync('terminal-browser', [...action, 'done']);
  }
}

main().catch(error => {
  console.error('Lens:', error.message);
  process.exitCode = 1;
});
