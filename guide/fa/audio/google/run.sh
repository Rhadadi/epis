#!/usr/bin/env bash
# The two steps of .github/workflows/narrate-google.yml. Everything made is kept on the branch google-narration, in a folder
# named after the request's id, so a run that is started again goes on where the last one stopped and nothing is paid for twice.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tool="$here/../tools/google_narrate.py"
request="$here/request.json"
id=$(python3 -c 'import json,re,sys; i=json.load(open(sys.argv[1]))["id"]; assert re.fullmatch(r"[a-z0-9][a-z0-9-]{0,60}", i); print(i)' "$request")
kept="${KEPT:-$here/../../../../../google-narration-branch}"
remote="${REMOTE:-https://x-access-token:${GH_TOKEN:-}@github.com/${GITHUB_REPOSITORY:-}}"
out="$kept/$id"

if [ ! -d "$kept/.git" ]; then
  git init -q "$kept"
  git -C "$kept" remote add origin "$remote"
  git -C "$kept" config user.name "github-actions[bot]"
  git -C "$kept" config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  if git -C "$kept" fetch -q --depth 1 origin google-narration; then
    git -C "$kept" checkout -q -B google-narration FETCH_HEAD
  else
    git -C "$kept" checkout -q --orphan google-narration
  fi
fi

keep() {  # everything except the raw pieces, which are large
  echo "pieces/" > "$kept/.gitignore"
  git -C "$kept" add -A
  git -C "$kept" diff --cached --quiet && return 0
  git -C "$kept" commit -qm "$1"
  git -C "$kept" push -q origin HEAD:google-narration
}

case "$1" in
  start)
    if [ -e "$out/samples.json" ] || [ -e "$out/report.json" ]; then echo "already made: $id"; exit 0; fi
    if [ -e "$out/job.json" ]; then echo "already sent to Google: $id"; exit 0; fi
    trap 'keep "$id: what was made before the error"' ERR
    python3 "$tool" run "$request" --out "$out"
    keep "$id"
    ;;
  collect)
    [ -e "$out/job.json" ] || exit 0
    code=0
    python3 "$tool" collect --out "$out" --wait "${WAIT:-300}" --every "${EVERY:-60}" || code=$?
    keep "$id: collected"
    if [ "$code" = 3 ]; then echo "::warning::Google has not finished; run this again to collect the chapter"; exit 0; fi
    exit "$code"
    ;;
esac
