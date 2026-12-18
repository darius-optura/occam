#!/bin/sh
# artifact.sh <pr-url> <name> <body.md> <commit-sha | none> [file...]  — publish one pull request
# artifact at that commit, or at none, each file attached. Prints `ARTIFACT <url>`, then per file in
# argument order `ASSET <file> <url>` or `ASSET_MISSING <file>`; or `ARTIFACT_SKIPPED <why>`.
# Checks: PR URL shape, full SHA on GitHub unless none, the extension, regular-file copies, check-leaks.sh
# on the body. Files go by suffix, png or mp4; the caller checks their content.
# Always exits 0: a failed publish never stops a post.
URL=$1; NAME=$2; BODY=$3; SHA=$4; shift 4
skip() { echo "ARTIFACT_SKIPPED $*"; exit 0; }

case $URL in https://github.com/*/*/pull/*) ;; *) skip "bad PR url $URL" ;; esac
P=${URL#https://github.com/}; REPO=${P%%/pull/*}; N=${P#*/pull/}
case $N in ''|*[!0-9]*) skip "bad PR url $URL" ;; esac
case $REPO in */*/*|*[!A-Za-z0-9_./-]*) skip "bad PR url $URL" ;; esac
# none: the artifact describes the PR, not one commit.
case $SHA in none) C= ;; *[!0-9a-f]*|'') skip "no full commit SHA: $SHA" ;; *) C=$SHA ;; esac
[ -z "$C" ] || [ ${#C} = 40 ] || skip "no full commit SHA: $SHA"

gh extension list 2>/dev/null | grep -q gh-pr-artifact \
  || skip "gh-pr-artifact not installed: run /proof --setup"
[ -z "$C" ] || gh api "repos/$REPO/commits/$C" >/dev/null 2>&1 \
  || skip "$(printf %.8s "$SHA") not on GitHub: push first"

# Upload private copies named <k>.<ext>, checked after the copy: cp -P keeps a symlink a
# symlink, and a file's own name never reaches the body or the arguments. <k>.png and <k>.mp4 never split, so $att goes unquoted.
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
cp -P "$BODY" "$D/body.md" 2>/dev/null; [ -f "$D/body.md" ] && [ ! -L "$D/body.md" ] || skip "body not a regular file"
k=0; att=
for f in "$@"; do
  ext=${f##*.}; case $ext in png|mp4) ;; *) skip "unsupported file $f" ;; esac
  k=$((k+1)); b="$k.$ext"
  cp -P "$f" "$D/$b" 2>/dev/null; [ -f "$D/$b" ] && [ ! -L "$D/$b" ] || skip "$f not a regular file"
  att="$att --attach $b"
  printf '\n![%s](./%s)\n' "$b" "$b" >> "$D/body.md"
done
leak=$(bash "$(dirname "$0")/../inquest/check-leaks.sh" "$D/body.md" 2>&1) || {
  l=$(printf '%s\n' "$leak" | grep -m1 '^LEAK') && skip "leak: $l"
  skip "leak check failed: $(printf '%s\n' "$leak" | tail -1)"; }

# The extension can read a stale keyring token and get 404; pass the current one.
out=$(cd "$D" && GH_TOKEN=$(gh auth token) gh pr-artifact publish "$URL" "body.md#$NAME" --commit "$C" $att 2>&1) \
  || skip "$(printf '%s\n' "$out" | tail -1 | awk -F '\t' '{print $NF}')"
K=$(printf '%s\n' "$out" | awk -F '\t' '$1 ~ /^(created|updated)$/ {print $2; exit}')
[ -n "$K" ] || skip "no artifact number in: $out"
echo "ARTIFACT https://github.com/$REPO/pull/$N/artifacts/$K"
[ $k -gt 0 ] || exit 0

# The attachment links are the last k lines of the body. An earlier URL can come from
# untrusted text, so each file maps only to its own line.
gh api "repos/$REPO/pulls/$N/artifacts/$K" -q .artifact.body \
  | grep -v '^[[:space:]]*$' | tail -n "$k" > "$D/links"
i=0
for f in "$@"; do
  i=$((i+1))
  u=$(sed -n "${i}p" "$D/links" | grep -oE 'https://github.com/user-attachments/assets/[A-Za-z0-9-]+' | head -1)
  [ -n "$u" ] && echo "ASSET $f $u" || echo "ASSET_MISSING $f"
done
