#!/bin/bash
# usage: cdp_push.sh <json-file> ; pushes and prints output
cd /home/claude/dana-app && git checkout -q qa/desk-cdp && cp "$1" scripts/qa/cdp.json && git add -A && git -c user.name="Chloe (QA)" -c user.email="noreply@anthropic.com" commit -q --allow-empty -m "qa: cdp ${2:-step}" && git push -q origin qa/desk-cdp 2>&1|tail -1
sleep 20
for i in $(seq 1 30); do
  r=$(gh run list -R younhs71/dana-app -w desk-cdp.yml -L1 --json databaseId,status,headSha -q '.[0]|"\(.databaseId) \(.status) \(.headSha)"')
  set -- $r; [ "$3" = "$(git rev-parse HEAD)" ] && [ "$2" = completed ] && break; sleep 5
done
gh run view $1 -R younhs71/dana-app --log 2>&1 | grep "cdp.json 실행" | sed 's/^[^\t]*\t[^\t]*\t[^ ]* //' | grep -v "36;1m\|##\[\|^shell:\|^env:" 
