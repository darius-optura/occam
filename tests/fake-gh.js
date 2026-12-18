// A fake gh for the artifact tests. It rewrites each `](./file)` in a published body
// to an attachment URL, as the gh-pr-artifact extension does, and applies `-q` with jq.
// Modes: NO_EXT, NO_COMMIT, NO_PR, FAIL (publish fails), SHORT (the last link stays
// unrewritten), NONUM (publish prints no artifact number), API_FAIL (api calls and
// `pr-artifact list` fail; LIST_FAIL fails only the list). PR_STATE, PR_COMMITS and PR_BODY describe PR 7;
// `pr-artifact list` returns ARTS only with --commit all.
const fs = require('node:fs');
const path = require('node:path');

const FAKE_GH = `#!/bin/sh
echo "GH_TOKEN=\${GH_TOKEN:-} $*" >> "$GH_LOG"
case "$1 $2" in
  "auth token") echo tok ;;
  "extension list") [ -n "$NO_EXT" ] || printf 'gh pr-artifact\\tgithub/gh-pr-artifact\\tv0.5.1\\n' ;;
  "pr view") [ -n "$NO_PR" ] && exit 1
    case "$*" in *body*) if [ -n "$PR_JSON" ]; then
        q=; p=; for a; do [ "$p" = -q ] && q=$a; p=$a; done; printf '%s' "$PR_JSON" | jq -r "$q"
      else printf '%s\\n' "\${PR_BODY:-}"; fi ;; *) echo "https://github.com/o/r/pull/7 \${PR_STATE:-OPEN} feat/x" ;; esac ;;
  "pr-artifact list") [ -n "$API_FAIL$LIST_FAIL" ] && exit 1
    q=; all=; p=; for a; do [ "$p" = -q ] && q=$a; [ "$p $a" = "--commit all" ] && all=1; p=$a; done
    printf '%s' "\${all:+\${ARTS:-[]}}" | jq -r "map(. + {url: (\\"https://github.com/o/r/pull/7/artifacts/\\" + (.number | tostring))}) | $q" ;;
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
       "api repos/o/r/pulls/7/commits --paginate -q "*) printf '%s\\n' "\${PR_COMMITS:-}" ;;
       "api repos/o/r/commits/"*) [ -n "$NO_COMMIT" ] && exit 1; echo '{}' ;;
       "api repos/o/r/pulls/7/artifacts/7 -q "*) jq -r "$4" "$STATE/artifact.json" ;;
       "api user"*) echo me ;;
     esac ;;
esac
`;

// fakeGh(dir, extra) writes the stub into dir and returns an env with every mode off.
function fakeGh(dir, extra = {}) {
  fs.writeFileSync(path.join(dir, 'gh'), FAKE_GH, { mode: 0o755 });
  return { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_TOKEN: '', GH_LOG: path.join(dir, 'log'),
    STATE: dir, NO_EXT: '', NO_COMMIT: '', NO_PR: '', FAIL: '', SHORT: '', NONUM: '', API_FAIL: '', ARTS: '', PR_STATE: '', PR_COMMITS: '', PR_BODY: '', PR_JSON: '', LIST_FAIL: '', ...extra };
}

function readLog(dir) {
  const f = path.join(dir, 'log');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
}

module.exports = { fakeGh, readLog };
