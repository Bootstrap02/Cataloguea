# What changed in this update, and how to use it

## How to install (one time)
1. Close anything running (Ctrl-C). Do NOT delete your project folder.
2. Unzip `Cataloguea-updated.zip`. Copy its contents over your `Cataloguea-main` folder and choose "replace".
   Your saved data lives in `automation/artifacts/` and is not in the zip, so it is not touched. Your `laliga-sync.json` is not touched either.
3. Check it: `bash run.sh test` (about 3 minutes; it must end with `# fail 0`).
4. Your saved tally and percentiles keep working. No re-download is needed.

## What changed (6 things)
| # | What | File |
|---|------|------|
| 1 | Percentile bands now GROW wider (scheme B: start 20, first width 18, growth x1.7). Bands: 0-20 = 2 seasons, 20-38 = 3, 38-69 = 4, 69-121 = 5, 121-209 = 6 ... On your real sheet, 62% of options need 5 seasons or fewer (old bands: 27%). | `automation/observer/rules-of-engagement/rules.json`, new `automation/observer/bands.js` |
| 2 | No cap on seasons by default. Set `"maxSeasons": 12` in rules.json if you ever want one. The big teams' 6-0 keeps its own cap of 10. | rules.json |
| 3 | PAPER TRACKING: every signal is recorded and settled later as HIT, MISS or UNKNOWN. No money. | new `automation/observer/paperTrack.js` |
| 4 | WINNERS are printed when they land and saved with the entry week, percentile range, seasons missed and stake target. Each entry point is logged once (not on every run). | `winners-log.ndjson`, `signals-log.ndjson` |
| 5 | New command `bash run.sh paper` (also printed when you press U): hit rate by percentile range and by league, what is still open, latest winners. | `run.sh`, `results-run.js` |
| 6 | `bash run.sh percentiles` now shows band counts for the current scheme plus a table of how much can signal in a 12-hour day for schemes A, B, C, D. | `percentileView.js` |

Already in your project and still working: at the end of a run, press **U** and it prints the big teams WITHOUT a 6-0 (Arsenal, Man City, Liverpool, Chelsea, Man United, Real Madrid, Barcelona, Atletico, Juventus, Inter, Milan, Napoli; Champions League excluded). `bash run.sh sixes` shows it any time.

## How to use it day to day
- `bash run.sh pull-odds`  once at the start of the day (percentiles).
- `bash run.sh results`  every ~25 minutes (the window keeps 30). Press **U** at the end to send to the backend and see the 6-0 watch and the paper summary.
- A signal prints with: percentile range, seasons needed vs missed, weeks left, stake target. WINNER lines print when an earlier signal lands.
- `bash run.sh paper`  the paper scoreboard.
- `bash run.sh percentiles`  band spread and 12-hour coverage. `bash run.sh percentiles ARS` for one team.
- Every morning `bash run.sh wipe`. Open paper signals become UNKNOWN; the paper ledger and winners log are kept.
- To change the bands: edit `firstBandUpTo`, `firstBandWidth`, `bandGrowth` in rules.json (C = 20 / 20 / 1.8, D = 20 / 25 / 1.8).
- To send me data for analysis: `bash run.sh export` (now includes the paper ledger and winners log), plus the odds files.

## Things to know
- Your saved data is safe: a git pull or copy never touches `automation/artifacts/` (it is git-ignored). The tally stores missed-season counts, not bands, so the new bands read your existing data correctly.
- Stakes are unchanged (N500 up to N2500). With the wider bands, band 4 (percentile above 121) already stakes N2500, so more than half of options stake the maximum. Consider smaller steps or a higher cap before staking real money.
- Not proven: that an option "due" after several missed seasons is more likely to hit. If the virtual games are independent, a past miss does not raise the chance. The paper tracking exists to test this with real data. Stay on paper until there are dozens of settled signals, and compare the hit rate to the break-even for the odds you actually get.
- Not tested: the real BetKing pages and the real backend (same as before). Tested: 75 automated recorder tests pass.
