# Results recorder: one run at a time

`bash start-results.sh` (or `node results-run.js`) does ONE complete cycle and ends. You decide when to start it; start it again
within about 30 minutes, because the Results window keeps only the last 10 rounds (3 minutes each).

**A run:** asks the backend for the tallies and the percentiles (while the browser opens BetKing) -> reads the Results window of
Premier League, La Liga, Serie A and Kings Champions -> adds the new rounds to each league's tally -> prints any SIGNAL -> sends the
new rounds and the tallies to the backend -> ends.

**The tally** (`automation/observer/tally.js`) is small on purpose. Per team it keeps only how many completed seasons in a row each of
the 22 stake options has missed, and the options that have NOT shown up yet in the season being played. An option that shows up
is dropped for the rest of that season. A season counts only if it was seen from week 1 with no missing week.

**A signal** = missed enough seasons for its percentile band (`rules-of-engagement/rules.json`) AND not yet shown up this season.
The percentile comes from the odds collector (Catalogueb) through the backend. Without it you only get a count of options that
have missed 2+ seasons.

**Every morning:** `bash start-results.sh wipe` (type YES) empties the backend and the copies kept here. A new day starts from zero:
the first season is partial and does not count, so signals need at least two complete seasons (about 4 hours of running).

**If the backend is down** the run still works from the copy kept here (`automation/artifacts/observer/tally-<league>.json`) and
sends the next time. **Set `LALIGA_SYNC_KEY` on the backend** (and `npm run laliga:sync-setup` here): without it the routes are open.

Tests: `node --test automation/observer/*.test.js`
NOT tested: the real BetKing page for Kings Champions (18 matches a round, how many rounds its Results window keeps) and the real backend.
