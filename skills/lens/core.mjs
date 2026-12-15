const kinds = ['spec', 'html', 'mermaid'];

export function parseInput(input) {
  if (!input || typeof input !== 'object') return { error: 'input must be an object' };
  const { kind, alt, tokens = '' } = input;
  if (!kinds.includes(kind)) return { error: 'kind must be one of: ' + kinds.join(', ') };
  const source = kind === 'spec' && input.source && typeof input.source === 'object'
    ? JSON.stringify(input.source) : input.source;
  if (typeof source !== 'string' || !source.trim()) return { error: 'source must be a non-empty string' };
  if (typeof alt !== 'string' || !alt.trim() || alt.length > 200) return { error: 'alt must be one sentence, 1 to 200 characters' };
  // Tokens land inside a <style> and must never close it.
  if (typeof tokens !== 'string' || tokens.includes('<')) return { error: 'tokens must be a CSS string with no "<"' };
  return { kind, source, alt, tokens };
}

export function buildPage(template, { kind, source, alt, theme, tokens }) {
  const config = JSON.stringify({ kind, source, alt, theme }).replace(/</g, '\\u003c');
  return template
    .replace('/*LENS_TOKENS*/', () => tokens)
    .replace('/*LENS_CONFIG*/null', () => config)
    .replace('<!--LENS_HTML-->', () => (kind === 'html' ? source : ''));
}

export function themeOf(appearance) {
  return appearance?.trim() === 'Dark' ? 'dark' : 'light';
}

export function parseBatch(stdout) {
  let steps;
  try {
    steps = JSON.parse(stdout);
  } catch {
    return { errors: [stdout.trim() || 'terminal-browser printed nothing'], shot: false };
  }
  if (!Array.isArray(steps)) return { errors: [stdout.trim()], shot: false };
  const errors = [];
  let shot = false;
  for (const step of steps) {
    const verb = step.command[0];
    if (!step.success) errors.push(verb + ': ' + step.error);
    else if (verb === 'screenshot') shot = true;
    else if (verb === 'eval') {
      try {
        errors.push(...JSON.parse(step.result.result).errors);
      } catch {
        errors.push('Could not read the Lens page status.');
      }
    }
  }
  return { errors, shot };
}
