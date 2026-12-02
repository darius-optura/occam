#!/bin/sh
# upload-shots.sh <pr-url> <png>...  — host each screenshot as a GitHub attachment.
# Prints `SHOT <png> <url>` per image, or `SHOTS_SKIPPED <why>` and exits 0: a failed
# upload never stops the post. No API uploads comment media, so this drives the PR page
# in a dedicated agent-browser profile, reads each URL from the draft, and clears it.
PR_URL=$1; shift
PROFILE=${INQUEST_GITHUB_PROFILE:-"$HOME/.config/proof/github"}
WAIT=${SHOT_WAIT:-20}
S="inquest-shots-$$"
ab() { agent-browser --session "$S" "$@"; }
skip() { echo "SHOTS_SKIPPED $*"; ab eval "$RESTORE" >/dev/null 2>&1; ab close >/dev/null 2>&1; exit 0; }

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
[ $n -gt 0 ] || { echo "SHOTS_SKIPPED no valid PNG"; exit 0; }

[ -d "$PROFILE" ] || { echo "SHOTS_SKIPPED no GitHub profile: run agent-browser --profile $PROFILE --headed open https://github.com/login once"; exit 0; }

# The comment box makes its file input only on click, and that click opens the native
# picker. The patch keeps the input in the DOM as #claude-upload instead.
PATCH='(()=>{const P=HTMLInputElement.prototype;window.__oc=P.click;window.__os=P.showPicker;
const g=function(){if(this.type==="file"){this.id="claude-upload";this.style.display="block";if(!this.isConnected)document.body.appendChild(this);return}return window.__oc.call(this)};
P.click=g;P.showPicker=function(){return this.type==="file"?g.call(this):window.__os.call(this)};
const b=[...document.querySelectorAll("button,label")].find(e=>/click to add files/i.test(e.textContent+" "+(e.getAttribute("aria-label")||"")));
if(b)b.click();else{const i=document.querySelector("form input[type=file]");if(i)i.id="claude-upload"}
return !!document.getElementById("claude-upload")})()'
READ='/*__shotRead*/[...document.querySelectorAll("textarea")].map(t=>t.value).join(" ")'
CLEAR='/*__shotClear*/(()=>{const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set;
for(const t of document.querySelectorAll("textarea"))if(/user-attachments|Uploading/.test(t.value)){set.call(t,"");t.dispatchEvent(new Event("input",{bubbles:true}))}return true})()'
RESTORE='(()=>{const P=HTMLInputElement.prototype;if(window.__oc){P.click=window.__oc;P.showPicker=window.__os}return true})()'

ab --profile "$PROFILE" open "$PR_URL" >/dev/null 2>&1 || skip "cannot open $PR_URL"
[ "$(ab eval '!!document.querySelector("meta[name=user-login]")?.content' 2>/dev/null)" = true ] \
  || skip "not logged in to GitHub: run agent-browser --profile $PROFILE --headed open https://github.com/login"
ab wait textarea >/dev/null 2>&1
[ "$(ab eval "$PATCH" 2>/dev/null)" = true ] || skip "no file input in the comment box"

k=0
while [ $k -lt $n ]; do
  k=$((k+1)); f=$(cat "$D/$k.name")
  ab upload '#claude-upload' "$D/$k.png" >/dev/null 2>&1 || skip "upload failed for $f"
  url=""; i=0
  while [ -z "$url" ] && [ $i -lt "$WAIT" ]; do
    sleep 1; i=$((i+1))
    url=$(ab eval "$READ" 2>/dev/null | grep -oE 'https://github.com/user-attachments/assets/[A-Za-z0-9-]+' | tail -1)
  done
  ab eval "$CLEAR" >/dev/null 2>&1
  [ -n "$url" ] || skip "no attachment URL for $f after ${WAIT}s"
  echo "SHOT $f $url"
done
ab eval "$RESTORE" >/dev/null 2>&1
ab close >/dev/null 2>&1
