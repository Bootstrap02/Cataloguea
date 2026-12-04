# Results recorder: HT/FT 1X, local first

Only ONE option is followed: **HT/FT 1X** = a team leads at half-time and the match ends in a draw (home team: 1/X, away team: 2/X).

`bash run.sh results` (= `bash start-results.sh`) does one run and ends. Start the next within about 30 minutes: the Results window
keeps only the last 10 rounds (3 minutes each). No browser window opens; `bash start-results.sh show` shows it.

**Nothing is recorded until week 1 of a season is on the screen.** A window showing weeks 20-29 saves nothing and says it is waiting for
week 1. A season only counts if it was seen from week 1 with no missing week.

**The rule** (`automation/observer/rules-of-engagement/rules.json`): a team's 1X is a SIGNAL when it has been missing for **3 completed seasons**
in a row (**2** when the team's percentile is **below 20**) AND it has not shown up yet in the season being played. Every signal prints
the percentile, which tier it is in, the seasons needed against the seasons missed, and the weeks left.

**A run saves only on this computer** (`automation/artifacts/observer/`) and does not touch the backend:
- `tally-<league>.json`     the running tally (seasons each team has missed 1X, and who has not had it yet this season)
- `results-<league>.ndjson` every round read, one line each
- `percentiles.json`        the odds percentiles downloaded earlier (`bash run.sh pull-odds`)
- `paper-log.ndjson`        every signal that fired (FIRED) and what became of it (HIT / MISS / VOID). A wipe never deletes it.

**Paper results:** `bash run.sh paper` shows how the signals have done so far (hits, misses, by tier). It is also printed when you press U.
HIT = the 1X showed up before the season ended. MISS = the season ended without it. VOID = the season could not be followed to its end.

**Sending to the backend is yours to decide.** At the end of a run press **U** within 10 seconds, or `bash run.sh upload`.
If the backend holds a different version nothing is overwritten: `upload --force` replaces it with this computer's data, `pull` takes the backend's.
**Changing laptop:** press U on the old one, then on the new one `bash run.sh pull` and `bash run.sh pull-odds`.

**See the percentiles:** `bash run.sh percentiles` (all teams, lowest first, with the seasons each needs, also saved as `percentiles.csv`),
`bash run.sh percentiles ARS` for one team.

**Every morning:** `bash run.sh wipe` (type YES) empties the backend and this computer's results (not the paper log, not the percentiles).
**For analysis:** `bash run.sh export` packs the saved files into `~/results-export-<date>.tar.gz`.

Tests: `node --test automation/observer/*.test.js`
NOT tested: the real BetKing Champions page and the real backend with this version.
