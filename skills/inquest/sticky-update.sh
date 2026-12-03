#!/bin/sh
# sticky-update.sh <owner/repo> <comment-id> <file> — edit the inquest sticky in place.
# It edits only a comment that holds the sticky marker and that the gh user wrote.
usage() { echo "usage: sticky-update.sh <owner/repo> <comment-id> <file>" >&2; exit 2; }
[ $# -eq 3 ] || usage
printf '%s' "$1" | grep -Eqx '[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+' || usage
case $2 in ""|*[!0-9]*) usage ;; esac
[ -f "$3" ] || usage
MARK='<!-- inquest:sticky -->'

me=$(gh api user | jq -r .login) && c=$(gh api "repos/$1/issues/comments/$2") \
  || { echo "STICKY_REFUSED cannot read comment $2"; exit 1; }
[ -n "$me" ] && [ "$(printf '%s' "$c" | jq -r .user.login)" = "$me" ] \
  || { echo "STICKY_REFUSED comment $2 is not by $me"; exit 1; }
printf '%s' "$c" | jq -r .body | grep -qF "$MARK" \
  || { echo "STICKY_REFUSED comment $2 has no sticky marker"; exit 1; }
url=$(gh api -X PATCH "repos/$1/issues/comments/$2" -F body=@"$3" | jq -r .html_url) && [ -n "$url" ] \
  || { echo "STICKY_FAILED PATCH of comment $2"; exit 1; }
echo "STICKY_UPDATED $url"
