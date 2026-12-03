#!/bin/sh
# prove-scratch.sh begin|end <repo> <sha8> — keep the provers' scratch, then remove it.
# begin records `git status`. end copies <git root>/.prove to $TMPDIR/prove-<sha8>/,
# deletes .prove, and compares the status. It deletes no other path in the repo.
usage() { echo "usage: prove-scratch.sh begin|end <repo> <sha8>" >&2; exit 2; }
[ $# -eq 3 ] || usage
case $1 in begin|end) ;; *) usage ;; esac
case $3 in ""|*[!0123456789abcdef]*) usage ;; esac
[ ${#3} -eq 8 ] || usage
ROOT=$(git -C "$2" rev-parse --show-toplevel 2>/dev/null) || { echo "not a git tree: $2" >&2; exit 2; }
# TMPDIR may be the shared /tmp: create each path fresh and private, and never follow one.
umask 077
T=$(cd "${TMPDIR:-/tmp}" && pwd -P)
KEEP="$T/prove-$3" BEFORE="$T/prove-$3.before" P="$ROOT/.prove"
st() { git -C "$ROOT" status --porcelain | grep -v '^?? \.prove/$'; }

if [ "$1" = begin ]; then
  # One exclusive open: the write never goes through a path that changed after the check.
  rm -f "$BEFORE" && (set -C; { st; true; } > "$BEFORE") 2>/dev/null \
    || { echo "SCRATCH_REFUSED cannot create $BEFORE"; exit 2; }
  echo "SCRATCH_BEGIN"; exit 0
fi

[ -L "$P" ] && { echo "SCRATCH_REFUSED $P is a symlink"; exit 2; }
if [ -d "$P" ]; then
  rm -rf "$KEEP" && mkdir "$KEEP" && cp -R "$P/." "$KEEP/" && rm -rf "$P" \
    || { echo "SCRATCH_FAILED cannot copy or delete $P"; exit 1; }
fi
[ -f "$BEFORE" ] || { echo "SCRATCH_NO_BASELINE run begin before the first prover"; exit 1; }
if d=$(st | diff "$BEFORE" -); then echo "SCRATCH_KEPT $KEEP"; exit 0; fi
echo "SCRATCH_CHANGED the tree changed outside .prove:"; printf '%s\n' "$d"; exit 1
