// SEE THE PERCENTILES so the band width (now 8, maybe 12) can be chosen with real numbers in front of you.
// Reads percentiles.json (downloaded by `bash run.sh pull-odds`), prints how the team x option percentiles spread over the bands for
// each width, and writes percentiles.csv (open it in a spreadsheet). `bash run.sh percentiles ARS` shows one team's options.
const fs = require('node:fs');
const path = require('node:path');
const { BY_ID } = require('./options');
const { resolveLeagues } = require('./leagues');

const bandOf = (percentile, rules, width) => (percentile <= rules.firstBandUpTo ? 0 : Math.ceil((percentile - rules.firstBandUpTo) / width));
const rangeOf = (band, rules, width) => (band === 0 ? `0-${rules.firstBandUpTo}` : `${rules.firstBandUpTo + width * (band - 1) + 1}-${rules.firstBandUpTo + width * band}`);
const seasonsOf = (band, rules) => rules.firstBandSeasons + band * rules.extraSeasonsPerBand;
const round1 = (value) => Math.round(value * 10) / 10;

function rowsFrom(stored) {
  const rows = [];
  for (const [leagueKey, entry] of Object.entries(stored?.leagues || {})) {
    const [league] = resolveLeagues(leagueKey);
    for (const [team, options] of Object.entries(entry.percentiles || {})) {
      for (const [optionId, percentile] of Object.entries(options)) rows.push({ league: leagueKey, team, teamName: league?.names?.[team] || team, optionId, option: BY_ID[optionId]?.label || optionId, percentile });
    }
  }
  return rows;
}

function report({ dir, rules, widths = [rules.bandWidth, 12], team = null }) {
  const stored = (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'percentiles.json'), 'utf8')); } catch (error) { return null; } })();
  if (!stored) return ['No percentiles are saved on this computer yet. Run:  bash run.sh pull-odds'];
  const rows = rowsFrom(stored);
  if (!rows.length) return ['The saved percentiles file is empty: the odds collector has not finished a season of odds yet.'];
  const lines = [`PERCENTILES saved here: downloaded ${stored.pulledAt || '?'}  (${rows.length} team x option percentiles)`];
  for (const [key, entry] of Object.entries(stored.leagues)) lines.push(`  ${key}: odds cycle ${entry.cycleId}${entry.partial ? ' (PARTIAL: some weeks were missing)' : ''}, finished ${entry.completedAt || '?'}`);

  if (team) {
    const mine = rows.filter((row) => row.team === team.toUpperCase()).sort((a, b) => a.percentile - b.percentile);
    lines.push('', mine.length ? `${team.toUpperCase()}: every option, lowest percentile first` : `No team with the code ${team.toUpperCase()} in the saved percentiles.`);
    for (const row of mine) lines.push(`  ${row.league.padEnd(9)} ${row.option.padEnd(24)} ${String(round1(row.percentile)).padStart(7)}   ${widths.map((width) => { const band = bandOf(row.percentile, rules, width); return `width ${width}: ${rangeOf(band, rules, width)} -> ${seasonsOf(band, rules)} seasons`; }).join('   ')}`);
    return lines;
  }

  const sorted = rows.map((row) => row.percentile).sort((a, b) => a - b);
  const at = (share) => round1(sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]);
  lines.push('', `Spread: lowest ${round1(sorted[0])}, a quarter of them below ${at(0.25)}, median ${at(0.5)}, three quarters below ${at(0.75)}, 90% below ${at(0.9)}, highest ${round1(sorted[sorted.length - 1])}`);
  lines.push('', `HOW MANY TEAM-OPTIONS FALL IN EACH BAND (and the seasons without it that a signal then needs)`);
  const header = ['band', ...widths.map((width) => `width ${width}`.padEnd(30))];
  lines.push(`  ${header.join('  ')}`);
  const maxBand = 12;
  for (let band = 0; band <= maxBand; band += 1) {
    const cells = widths.map((width) => {
      const n = rows.filter((row) => (band === maxBand ? bandOf(row.percentile, rules, width) >= maxBand : bandOf(row.percentile, rules, width) === band)).length;
      return `${rangeOf(band, rules, width)}${band === maxBand ? '+' : ''} (${seasonsOf(band, rules)}${band === maxBand ? '+' : ''} seasons): ${n}`.padEnd(30);
    });
    lines.push(`  ${String(band).padEnd(4)}  ${cells.join('  ')}`);
  }
  const csvPath = path.join(dir, 'percentiles.csv');
  const csv = ['league,team,team_name,option_id,option,percentile,' + widths.map((width) => `range_w${width},seasons_w${width}`).join(',')]
    .concat(rows.sort((a, b) => a.league.localeCompare(b.league) || a.team.localeCompare(b.team) || a.percentile - b.percentile).map((row) => [row.league, row.team, `"${row.teamName}"`, row.optionId, `"${row.option}"`, round1(row.percentile), ...widths.flatMap((width) => { const band = bandOf(row.percentile, rules, width); return [rangeOf(band, rules, width), seasonsOf(band, rules)]; })].join(',')));
  fs.writeFileSync(csvPath, `${csv.join('\n')}\n`);
  lines.push('', `Every percentile is also in a spreadsheet file: ${csvPath}`, 'One team:  bash run.sh percentiles ARS      To change the width: edit "bandWidth" in automation/observer/rules-of-engagement/rules.json');
  return lines;
}

module.exports = { report, rowsFrom, bandOf, rangeOf, seasonsOf };
