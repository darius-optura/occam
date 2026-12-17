// A fake gh for the artifact tests. It rewrites each `](./file)` in a published body
// to an attachment URL, as the gh-pr-artifact extension does.
const FAKE_GH = `#!/bin/sh
echo "GH_TOKEN=\${GH_TOKEN:-} $*" >> "$GH_LOG"
case "$1 $2" in
  "auth token") echo tok ;;
  "extension list") [ -n "$NO_EXT" ] || printf 'gh pr-artifact\\tgithub/gh-pr-artifact\\tv0.5.1\\n' ;;
  "pr view") [ -n "$NO_PR" ] && exit 1; echo https://github.com/o/r/pull/7 ;;
  "pr-artifact publish")
    for a; do case $a in *'#'*) b=\${a%%#*}; n=\${a#*#} ;; esac; done
    [ -n "$FAIL" ] && { printf 'failed\\t\\t%s\\t%s\\tNot Found\\n' "$n" "$b"; exit 1; }
    awk '{ while (match($0, /\\]\\(\\.\\/[^)]+\\)/)) { k++; $0 = substr($0, 1, RSTART) "(https://github.com/user-attachments/assets/a" k ")" substr($0, RSTART + RLENGTH) } print }' "$b" > "$STATE/body"
    printf 'created\\t7\\t%s\\t%s\\t\\n' "$n" "$b" ;;
  *) case "$*" in
       "api repos/o/r/commits/"*) [ -n "$NO_COMMIT" ] && exit 1; echo '{}' ;;
       "api repos/o/r/pulls/7/artifacts/7"*) cat "$STATE/body" ;;
       "api repos/o/r/pulls/7/artifacts -q "*) printf '%s' "\${ARTS:-[]}" | jq -r "$4" ;;
       "api user"*) echo me ;;
     esac ;;
esac
`;

module.exports = { FAKE_GH };
