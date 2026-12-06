#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
case "${1:-}" in
  results)     exec bash start-results.sh ;;
  show)        exec bash start-results.sh show ;;
  upload)      shift; exec bash start-results.sh upload "$@" ;;
  pull)        exec bash start-results.sh pull ;;
  pull-odds)   exec bash start-results.sh pull-odds ;;
  percentiles) shift; exec bash start-results.sh percentiles "$@" ;;
  sixes)       exec bash start-results.sh sixes ;;
  paper)       exec bash start-results.sh paper ;;
  wipe)        exec bash start-results.sh wipe ;;
  export)      exec bash start-results.sh export ;;
  status)      exec bash start-results.sh status ;;
  test)        exec node --test automation/observer/*.test.js ;;
  *) echo "Use: bash run.sh results | show | upload | pull | pull-odds | percentiles | sixes | paper | wipe | export | status | test" ;;
esac
