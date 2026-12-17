// A fake gh for the artifact tests. It rewrites each `](./file)` in a published body
// to an attachment URL, as the gh-pr-artifact extension does, and applies `-q` with jq.
// Modes: NO_EXT, NO_COMMIT, NO_PR, FAIL (publish fails), SHORT (the last link stays
// unrewritten), NONUM (publish prints no artifact number), API_FAIL (api calls fail).
// HEAD_OID is the PR head; the artifact list returns ARTS only with commit_oid=all.
const fs = require('node:fs');
const path = require('node:path');

const FAKE_GH = `#!/bin/sh
echo "GH_TOKEN=\${GH_TOKEN:-} $*" >> "$GH_LOG"
case "$1 $2" in
  "auth token") echo tok ;;
  "extension list") [ -n "$NO_EXT" ] || printf 'gh pr-artifact\\tgithub/gh-pr-artifact\\tv0.5.1\\n' ;;
  "pr view") [ -n "$NO_PR" ] && exit 1; echo "https://github.com/o/r/pull/7 \${HEAD_OID:-0} feat/x" ;;
  "repo view") echo o/r ;;
  "pr-artifact publish")
    for a; do case $a in *'#'*) b=\${a%%#*}; n=\${a#*#} ;; esac; done
    [ -n "$FAIL" ] && { printf 'failed\\t\\t%s\\t%s\\tNot Found\\n' "$n" "$b"; exit 1; }
    last=$(grep -c '](\\./' "$b")
    awk -v skip="\${SHORT:+$last}" '{ while (match($0, /\\]\\(\\.\\/[^)]+\\)/)) { k++; if (k == skip) break; $0 = substr($0, 1, RSTART) "(https://github.com/user-attachments/assets/a" k ")" substr($0, RSTART + RLENGTH) } print }' "$b" \\
      | jq -Rs '{artifact: {body: .}}' > "$STATE/artifact.json"
    [ -n "$NONUM" ] && { echo ok; exit 0; }
    printf 'created\\t7\\t%s\\t%s\\t\\n' "$n" "$b" ;;
  *) [ -n "$API_FAIL" ] && { echo "gh: HTTP 403: API rate limit exceeded" >&2; exit 1; }
     case "$*" in
       "api repos/o/r/commits/"*) [ -n "$NO_COMMIT" ] && exit 1; echo '{}' ;;
       "api repos/o/r/pulls/7/artifacts/7 -q "*) jq -r "$4" "$STATE/artifact.json" ;;
       "api repos/o/r/pulls/7/artifacts?commit_oid=all -q "*) printf '%s' "\${ARTS:-[]}" | jq -r "$4" ;;
       "api repos/o/r/pulls/7/artifacts -q "*) echo '[]' | jq -r "$4" ;;
       "api user"*) echo me ;;
     esac ;;
esac
`;

// fakeGh(dir, extra) writes the stub into dir and returns an env with every mode off.
function fakeGh(dir, extra = {}) {
  fs.writeFileSync(path.join(dir, 'gh'), FAKE_GH, { mode: 0o755 });
  return { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_TOKEN: '', GH_LOG: path.join(dir, 'log'),
    STATE: dir, NO_EXT: '', NO_COMMIT: '', NO_PR: '', FAIL: '', SHORT: '', NONUM: '', API_FAIL: '', ARTS: '', HEAD_OID: '', ...extra };
}

function readLog(dir) {
  const f = path.join(dir, 'log');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
}

module.exports = { fakeGh, readLog };
