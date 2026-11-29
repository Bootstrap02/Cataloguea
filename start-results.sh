#!/usr/bin/env bash
# One run of the RESULTS RECORDER (it never bets, types or logs in).
#   bash start-results.sh            one complete cycle: backend -> BetKing -> tallies -> signals -> backend, then it ends
#   bash start-results.sh wipe       the morning wipe: deletes every stored result and tally in the backend (asks first)
#   anything after the mode is passed on, for example:  bash start-results.sh run --league epl,champions --headless
set -u
cd "$(dirname "$0")" || exit 1
MODE="${1:-run}"
shift || true
EXTRA=("$@")
if ! command -v node >/dev/null 2>&1; then echo "Node.js is not installed or not on the PATH."; exit 1; fi
[ -f results-run.js ] || { echo "results-run.js not found here. Run this from the project folder."; exit 1; }
case "$MODE" in
  run)  exec node results-run.js ${EXTRA[@]+"${EXTRA[@]}"} ;;
  wipe) exec node results-run.js --wipe ${EXTRA[@]+"${EXTRA[@]}"} ;;
  *)    echo "Unknown mode '$MODE'. Use: run | wipe"; exit 1 ;;
esac
