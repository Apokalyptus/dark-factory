#!/bin/sh
set -eu
printf '%s\n' "$*" >> "$HOME/gh.log"
case "$1 ${2-}" in
  '--version '|'auth status') echo 'gh test';;
  'repo view') echo '{"name":"trial"}';;
  'issue list') echo '[{"number":7,"title":"Temperature","body":"Convert"}]';;
  'issue view') printf '{"state":"OPEN","title":"Temperature","body":"Convert","labels":[{"name":"%s"}]}\n' "$(head -1 "$HOME/label")";;
  'label create') exit 0;;
  'issue edit') echo "$7" > "$HOME/label";;
  'pr create') echo 'https://github.com/example/trial/pull/42';;
  *) exit 2;;
esac
