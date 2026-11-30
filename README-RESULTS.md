# Results recorder: local first

`bash run.sh results` (= `bash start-results.sh`) does one run and ends. Start the next within about 30 minutes: the Results window
keeps only the last 10 rounds (3 minutes each). No browser window opens (like the odds collector); `bash start-results.sh show` shows it.

**A run saves only on this computer** (`automation/artifacts/observer/`) and does not touch the backend:
- `tally-<league>.json`    the small running tally (missed seasons per team and option, and the options still open this season)
- `results-<league>.ndjson` every round read, one line each: league, season marker, week, every match's HT and FT
- `percentiles.json`       the odds percentiles downloaded earlier (see below)
- `last-run.json`          the last run's summary

**Sending to the backend is yours to decide.** At the end of a run, press **U** within 10 seconds to send. Or any time:
`bash run.sh upload`. It sends only the rounds the backend does not have yet, then the tally. If the backend holds a different
version (another laptop saved, or it was wiped) nothing is overwritten and it tells you: `bash run.sh upload --force` replaces the
backend's copy with this computer's; `bash run.sh pull` takes the backend's instead.

**Changing laptop:** on the old one press U / `upload`. On the new one `bash run.sh pull`, then carry on.

**Odds / percentiles:** the odds collector (Catalogueb) uploads a season of odds per league to the backend. To use them here,
`bash run.sh pull-odds` once when you start your day (or whenever the odds collector has finished a new season). It saves the
percentiles in `percentiles.json`. Without it a run still records but cannot judge signals.

**A signal** = missed enough seasons for its percentile band (0-16 = 2 seasons, 17-24 = 3, 25-32 = 4 ...; `rules-of-engagement/rules.json`)
AND not yet shown up this season. The big teams' 6-0 is capped at 10 seasons. Every signal prints its percentile range.

**Every morning:** `bash run.sh wipe` (type YES) empties the backend and this computer's results.
**For analysis:** `bash run.sh export` packs the saved results into `~/results-export-<date>.tar.gz`: send it, plus the odds from Catalogueb
(`automation/artifacts/observer/<league>/odds.ndjson`).

Tests: `node --test automation/observer/*.test.js`
NOT tested: the real BetKing Champions page (18 matches a round, rounds kept in its Results window) and the real backend.
