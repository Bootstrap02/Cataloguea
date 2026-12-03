# Results recorder: local first

`bash run.sh results` (= `bash start-results.sh`) does one run and ends. Start the next within about 30 minutes: the Results window
keeps only the last 10 rounds (3 minutes each). No browser window opens (like the odds collector); `bash start-results.sh show` shows it.

**A run saves only on this computer** (`automation/artifacts/observer/`) and does not touch the backend:
- `tally-<league>.json`    the small running tally (missed seasons per team and option, and the options still open this season)
- `results-<league>.ndjson` every round read, one line each: league, season marker, week, every match's HT and FT
- `percentiles.json`       the odds percentiles downloaded earlier (see below)
- `signals-log.ndjson`     every entry point, written once when a signal first shows in a season, with its conditions
- `paper-signals.json`     the paper tracking: each signal and whether it hit, missed or is unknown (kept through the morning wipe)
- `winners-log.ndjson`     one line for every signal that hit
- `last-run.json`          the last run's summary

**Only a season seen from week 1 counts.** Nothing is recorded until the Results window shows week 1 of a season (just like the
odds collector). A window that shows weeks 20-29 prints `waiting for week 1 of the next season ... those were NOT saved`. The
window keeps about 30 minutes, so run within 30 minutes of week 1 to catch it; miss it and that league waits for the next season.

**Sending to the backend is yours to decide.** At the end of a run, press **U** within 10 seconds to send. Or any time:
`bash run.sh upload`. It sends only the rounds the backend does not have yet, then the tally. If the backend holds a different
version (another laptop saved, or it was wiped) nothing is overwritten and it tells you: `bash run.sh upload --force` replaces the
backend's copy with this computer's; `bash run.sh pull` takes the backend's instead.

**Changing laptop:** on the old one press U / `upload`. On the new one `bash run.sh pull`, then carry on.

**Odds / percentiles:** the odds collector (Catalogueb) uploads a season of odds per league to the backend. To use them here,
`bash run.sh pull-odds` once when you start your day (or whenever the odds collector has finished a new season). It saves the
percentiles in `percentiles.json`. Without it a run still records but cannot judge signals.

**A signal** = missed enough seasons for its percentile band AND not yet shown up this season. The bands now GROW wider
(`rules-of-engagement/rules.json`, "scheme B": start 20, first width 18, growth x1.7): percentile 0-20 = 2 seasons, 20-38 = 3,
38-69 = 4, 69-121 = 5, 121-209 = 6, 209-359 = 7 ... A percentile exactly on an edge belongs to the lower band. Change
`firstBandUpTo`, `firstBandWidth`, `bandGrowth` (1 = equal bands) or set `maxSeasons` (null = no cap) in that file and the next run uses it.
`bash run.sh percentiles` shows how your real percentiles spread over the bands and how much could signal in a 12-hour day
(scheme B: 62% of options need 5 seasons or fewer, 70% need 6 or fewer, 86% need 8 or fewer). The big teams' 6-0 is capped at 10 seasons.
Every NEW signal prints its percentile range, the seasons needed against the seasons missed, the weeks left and the stake target, and
is saved once in `signals-log.ndjson` (the entry point and every condition around it).

**Paper tracking (no money):** every signal is also put on paper in `paper-signals.json` and settled later. HIT = the option showed up
before the season ended (the run prints a WINNER line and saves it in `winners-log.ndjson`, with the entry week, the percentile range,
the seasons missed and the stake target). MISS = the season finished without it. UNKNOWN = weeks were never seen or the day was wiped
before the season ended; UNKNOWN is left out of the hit rate. `bash run.sh paper` shows hit rate by percentile range and by league, what
is still open, and the latest winners. The morning wipe keeps the paper ledger. A few signals prove nothing: wait for dozens.

**6-0 watch:** `bash run.sh sixes` (also printed when you press U / `upload`) lists the big teams that have NOT had a 6-0 win
since the last wipe, with how many of the 10 trigger seasons each has missed. Premier League: Arsenal, Man City, Liverpool,
Chelsea, Man United. La Liga: Real Madrid, Barcelona, Atletico. Serie A: Juventus, Inter, Milan, Napoli. Champions is excluded.

**Every morning:** `bash run.sh wipe` (type YES) empties the backend and this computer's results.
**For analysis:** `bash run.sh export` packs the saved results into `~/results-export-<date>.tar.gz`: send it, plus the odds from Catalogueb
(`automation/artifacts/observer/<league>/odds.ndjson`).

Tests: `node --test automation/observer/*.test.js`
NOT tested: the real BetKing Champions page (18 matches a round, rounds kept in its Results window) and the real backend.
