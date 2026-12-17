#!/bin/sh
# repro-artifact.sh <pr-url> <head-sha> <repro.md> [png...]  — publish the round's
# `Inquest repro` pull request artifact, each screenshot attached. Prints `SHOT_REJECTED`
# per bad file, `ARTIFACT <url>`, then `SHOT <png> <url>` or `SHOTS_SKIPPED <why>` per image;
# or one `SHOTS_SKIPPED <why>` for the round. Exits 0: a failed publish never stops the post.
PR_URL=$1; SHA=$2; REPRO=$3; shift 3

# Prover output names the files, and a prover reads the PR, so a path is untrusted:
# only a real PNG inside $TMPDIR/prove-* may leave the machine.
ROOT="$(cd "${TMPDIR:-/tmp}" && pwd -P)/prove-"
# Upload a private copy, never the named file: the file cannot change after the check.
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
n=0
for f in "$@"; do
  case $f in -*|*"
"*) echo "SHOT_REJECTED $f starts with - or holds a newline"; continue ;; esac
  [ -f "$f" ] && [ ! -L "$f" ] || { echo "SHOT_REJECTED $f not a regular file"; continue; }
  real="$(cd "$(dirname "$f")" && pwd -P)/$(basename "$f")"
  case $real in "$ROOT"*) ;; *) echo "SHOT_REJECTED $f outside $ROOT*"; continue ;; esac
  rm -f "$D/c"; cp -P "$real" "$D/c" 2>/dev/null
  [ -f "$D/c" ] && [ ! -L "$D/c" ] && [ "$(head -c 8 "$D/c" | od -An -tx1 | tr -d ' \n')" = 89504e470d0a1a0a ] \
    || { echo "SHOT_REJECTED $f not a PNG"; continue; }
  n=$((n+1)); mv "$D/c" "$D/$n.png"; printf '%s' "$f" > "$D/$n.name"
done

set --; k=0
while [ $k -lt $n ]; do k=$((k+1)); set -- "$@" "$D/$k.png"; done
sh "$(dirname "$0")/../proof/artifact.sh" "$PR_URL" "Inquest repro" "$REPRO" "$SHA" "$@" > "$D/out"
while IFS= read -r line; do
  case $line in
    "ARTIFACT_SKIPPED "*) echo "SHOTS_SKIPPED ${line#ARTIFACT_SKIPPED }" ;;
    "ASSET $D/"*) rest=${line#"ASSET $D/"}; k=${rest%%.png *}; echo "SHOT $(cat "$D/$k.name") ${rest#* }" ;;
    "ASSET_MISSING $D/"*) rest=${line#"ASSET_MISSING $D/"}; echo "SHOTS_SKIPPED no URL for $(cat "$D/${rest%.png}.name")" ;;
    *) echo "$line" ;;
  esac
done < "$D/out"
