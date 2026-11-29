#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
case "${1:-}" in
  results) exec bash start-results.sh ;;
  wipe)    exec bash start-results.sh wipe ;;
  test)    exec node --test automation/observer/*.test.js ;;
  *) echo "Use: bash run.sh results | wipe | test" ;;
esac
