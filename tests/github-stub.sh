#!/bin/sh
set -eu
printf '%s\n' "$*" >> "$HOME/gh.log"
body='Requirement: REQ-TEMP-1\nGoal: Travelers need Fahrenheit.\nScope: Celsius only, no UI.\nDepends-on: none\nVerification: Compare conversion to 32.\nAC-1: Zero Celsius returns 32 Fahrenheit.'
case "$1 ${2-}" in
  '--version '|'auth status') echo 'gh test';;
  'repo view') echo '{"name":"trial"}';;
  'issue list') printf '[{"number":7,"title":"Temperature","body":"%s"}]\n' "$body";;
  'issue view') printf '{"state":"OPEN","title":"Temperature","body":"%s","labels":[{"name":"%s"}]}\n' "$body" "$(head -1 "$HOME/label")";;
  'label create') exit 0;;
  'issue edit') echo "$7" > "$HOME/label";;
  'pr create') echo 'https://github.com/example/trial/pull/42';;
  *) exit 2;;
esac
