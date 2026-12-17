#!/bin/sh
# artifact.sh <pr-url> <name> <body.md> <commit-sha|""> [file...]  — publish one pull
# request artifact, each file attached. Prints `ARTIFACT <url>`, then `ASSET <file> <url>`
# per file in argument order, or `ARTIFACT_SKIPPED <why>`. Always exits 0: a failed
# publish never stops a post.
URL=$1; NAME=$2; BODY=$3; SHA=$4; shift 4
skip() { echo "ARTIFACT_SKIPPED $*"; exit 0; }

case $URL in https://github.com/*/*/pull/*) ;; *) skip "bad PR url $URL" ;; esac
P=${URL#https://github.com/}; REPO=${P%%/pull/*}; N=${P##*/pull/}; N=${N%%[!0-9]*}
[ -n "$N" ] || skip "bad PR url $URL"

gh extension list 2>/dev/null | grep -q gh-pr-artifact \
  || skip "gh-pr-artifact not installed: run /proof --setup"
if [ -n "$SHA" ]; then
  gh api "repos/$REPO/commits/$SHA" >/dev/null 2>&1 \
    || skip "$(printf %.8s "$SHA") not on GitHub: push first"
fi

# Upload private copies under fixed names: two files may share a basename, and a
# file must not change after its check.
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
cp "$BODY" "$D/body.md"
k=0; ATTACH=""
for f in "$@"; do
  [ -f "$f" ] && [ ! -L "$f" ] || skip "$f not a regular file"
  k=$((k+1)); b="$k-$(basename "$f" | tr -c 'A-Za-z0-9._\n-' _)"
  cp "$f" "$D/$b"
  printf '\n![%s](./%s)\n' "$b" "$b" >> "$D/body.md"
  ATTACH="$ATTACH --attach $b"
done
# Check the copy that publishes, attachment names included, not the caller's file.
leak=$(bash "$(dirname "$0")/../inquest/check-leaks.sh" "$D/body.md" 2>&1) \
  || skip "leak: $(printf '%s\n' "$leak" | grep -m1 '^LEAK')"

# The extension can read a stale keyring token and get 404; pass the current one.
out=$(cd "$D" && GH_TOKEN=$(gh auth token) gh pr-artifact publish "$URL" "body.md#$NAME" --commit "$SHA" $ATTACH 2>&1) \
  || skip "$(printf '%s\n' "$out" | tail -1 | awk -F '\t' '{print $NF}')"
K=$(printf '%s\n' "$out" | awk -F '\t' '$1 ~ /^(created|updated)$/ {print $2; exit}')
[ -n "$K" ] || skip "no artifact number in: $out"
echo "ARTIFACT https://github.com/$REPO/pull/$N/artifacts/$K"

[ $k -gt 0 ] || exit 0
gh api "repos/$REPO/pulls/$N/artifacts/$K" -q .artifact.body \
  | grep -oE 'https://github.com/user-attachments/assets/[A-Za-z0-9-]+' | tail -n "$k" > "$D/urls"
i=0
for f in "$@"; do
  i=$((i+1)); u=$(sed -n "${i}p" "$D/urls")
  [ -n "$u" ] && echo "ASSET $f $u" || echo "ASSET_MISSING $f"
done
