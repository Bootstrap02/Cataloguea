// ONE RUN of the results recorder (no browser inside, so it can be tested):
//   1. ask the backend for the tallies and the percentiles (started at once; the browser work does not wait for it)
//   2. read every league's Results window  (readLeague(league) -> the round cards, newest first)
//   3. add the new rounds to each tally, work out the signals
//   4. send the new rounds and the updated tallies to the backend
// Nothing runs afterwards: the program ends and the owner starts it again when he wants.
const fs = require('node:fs');
const path = require('node:path');
const { newTally, applyCard } = require('./tally');
const { computeSignals, describeSignal } = require('./signals');

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { return fallback; } };
const writeJson = (file, value) => { const temporary = `${file}.tmp`; fs.writeFileSync(temporary, `${JSON.stringify(value)}\n`); fs.renameSync(temporary, file); };

// Which tally does this run start from? remote = { version, tally } | null (backend has none) ; local = what this computer kept.
//   * the backend's tally wins, except when this computer holds changes the backend never received (same base version)
//   * a backend that was wiped (empty) means a new day: whatever is kept here is old and is not used
//   * a backend that could not be reached (remoteDown) falls back to the copy kept here
function chooseBase({ league, remote, remoteDown, local }) {
  if (remoteDown) return local?.tally ? { tally: local.tally, baseVersion: local.baseVersion ?? 0, source: 'local copy (backend not reached)' } : { tally: newTally(league), baseVersion: 0, source: 'new (backend not reached)' };
  if (remote) {
    if (local?.unsent && local.baseVersion === remote.version) return { tally: local.tally, baseVersion: remote.version, source: 'local copy with changes the backend never received' };
    return { tally: remote.tally, baseVersion: remote.version, source: 'backend' };
  }
  if (local?.unsent && local.baseVersion === 0) return { tally: local.tally, baseVersion: 0, source: 'local copy with changes the backend never received' };
  return { tally: newTally(league), baseVersion: 0, source: 'new' };
}

async function runCycle({ leagues, readLeague, request, dir, rules, log = console.log, now = () => new Date() }) {
  fs.mkdirSync(dir, { recursive: true });
  // 1. the backend answers while the browser works
  const remotePromise = request ? Promise.all([request('GET', '/betking/results'), request('GET', '/betking/odds/percentiles')]) : Promise.resolve(null);

  // 2. the leagues, one after the other
  const reads = {};
  for (const league of leagues) {
    try { reads[league.key] = { cards: await readLeague(league) }; log(`  [${league.key}] read ${reads[league.key].cards.length} round(s) from the Results window.`); } catch (error) { reads[league.key] = { error: String(error.message).split('\n')[0] }; log(`  [${league.key}] could not be read: ${reads[league.key].error}`); }
  }

  const [resultsAnswer, percentileAnswer] = (await remotePromise) || [null, null];
  const remoteDown = request ? !(resultsAnswer && resultsAnswer.status === 200) : true;
  if (request && remoteDown) log(`  The backend did not answer (${resultsAnswer?.status ?? 'no answer'}): this run uses the copy kept on this computer and sends nothing.`);
  const percentilesByLeague = percentileAnswer?.status === 200 ? (percentileAnswer.body?.leagues || {}) : {};
  if (request && !remoteDown && percentileAnswer?.status !== 200) log('  The percentiles could not be fetched: no signals can be judged this run.');

  const report = { leagues: {}, signals: [], waiting: 0, noOdds: 0, failed: [] };
  for (const league of leagues) {
    const read = reads[league.key];
    if (read.error) { report.failed.push(league.key); continue; }
    const localFile = path.join(dir, `tally-${league.key}.json`);
    const local = readJson(localFile, null);
    const base = chooseBase({ league, remote: resultsAnswer?.body?.leagues?.[league.key] || null, remoteDown, local });
    const tally = JSON.parse(JSON.stringify(base.tally));

    // oldest first; the cards were read newest first
    const ordered = [...read.cards].filter((card) => card.complete).reverse();
    const applied = [];
    const events = [];
    for (const card of ordered) {
      const result = applyCard(tally, league, card, now);
      events.push(...result.events);
      if (!result.skipped) applied.push(card);
    }
    for (const event of events) {
      if (event.type === 'gap') log(`  [${league.key}] GAP: weeks ${event.from}-${event.to} were missed (the window moved on). This season cannot count as a miss.`);
      if (event.type === 'season-started') log(`  [${league.key}] season ${event.season} begins${event.partial ? ` at week ${event.firstWeek}: seen only from the middle, so it will not count` : ''}.`);
      if (event.type === 'season-counted') log(`  [${league.key}] season ${event.season} finished and COUNTS${event.chained ? '' : ' (a new count starts here)'}.`);
      if (event.type === 'season-not-counted') log(`  [${league.key}] season ${event.season} finished but does NOT count (${event.partial ? 'started after week 1' : 'weeks were missing'}).`);
    }

    const found = computeSignals({ tally, league, percentiles: percentilesByLeague[league.key]?.percentiles, rules });
    report.signals.push(...found.signals);
    report.waiting += found.waiting.length;
    report.noOdds += found.noOdds.length;

    // 4. send: the new rounds first, then the tally. Nothing is sent when the backend was not reached.
    let sent = false;
    let version = base.baseVersion;
    if (!remoteDown) {
      let ok = true;
      for (let i = 0; i < applied.length && ok; i += 40) {
        const part = applied.slice(i, i + 40).map((card) => ({ leagueId: String(card.leagueId), week: card.week, matches: card.rows.map((row) => ({ home: row.home, away: row.away, ht: row.ht, ft: row.ft })) }));
        const answer = await request('POST', '/betking/results/weeks', { league: league.key, weeks: part });
        if (answer.status !== 200) { ok = false; log(`  [${league.key}] the new rounds were not stored (${answer.status} ${answer.body?.message || ''}).`); }
      }
      if (ok) {
        const answer = await request('PUT', `/betking/results/tally/${league.key}`, { tally, baseVersion: base.baseVersion });
        if (answer.status === 200) { sent = true; version = answer.body.version; } else log(`  [${league.key}] the tally was not saved (${answer.status} ${answer.body?.message || ''}). It is kept on this computer.`);
      }
    }
    writeJson(localFile, { baseVersion: version, unsent: !sent, savedAt: now().toISOString(), tally });
    report.leagues[league.key] = { source: base.source, added: applied.length, season: tally.season, week: tally.lastWeek, weeks: league.weeks, sent, signals: found.signals.length };
    log(`  [${league.key}] ${applied.length} new round(s); season ${tally.season}, week ${tally.lastWeek}/${league.weeks}; started from: ${base.source}; ${sent ? 'sent to the backend' : 'NOT sent'}.`);
  }

  // the verdict, on the terminal
  log('');
  if (report.signals.length) {
    log(`*** ${report.signals.length} SIGNAL(S) READY TO PLACE ***\u0007`);
    for (const signal of report.signals) for (const line of describeSignal(signal)) log(line);
  } else log('No signal this time.');
  if (report.waiting) log(`${report.waiting} option(s) have missed some seasons but not enough for their percentile yet.`);
  if (report.noOdds) log(`${report.noOdds} option(s) have missed 2+ seasons but have no percentile (the odds are not in the backend yet).`);
  if (report.failed.length) log(`NOT READ this time: ${report.failed.join(', ')}. Run again soon: the window keeps only about 30 minutes.`);
  writeJson(path.join(dir, 'last-run.json'), { at: now().toISOString(), ...report });
  return report;
}

module.exports = { runCycle, chooseBase };
