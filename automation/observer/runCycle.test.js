const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveLeagues } = require('./leagues');
const { runCycle, uploadAll, pullAll, pullPercentiles, clearLocal, unsentCounts } = require('./runCycle');
const { newTally } = require('./tally');
const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'rules-of-engagement', 'rules.json'), 'utf8'));

const [epl] = resolveLeagues('epl');
const dirOf = () => fs.mkdtempSync(path.join(os.tmpdir(), 'run-'));
const silent = () => {};
const [A] = epl.teams;
const key = `${A}-${epl.teams[1]}`;

// cards newest first, as the Results window gives them. Every match is 1-1 (nothing hits) unless `special` says otherwise.
function cards(leagueId, from, to, special = {}) {
  const out = [];
  for (let week = from; week <= to; week += 1) {
    const rows = [];
    for (let i = 0; i < epl.teams.length; i += 2) rows.push({ home: epl.teams[i], away: epl.teams[i + 1], ht: [0, 0], ft: [1, 1], ...(special[`${week}|${epl.teams[i]}`] || {}) });
    out.unshift({ leagueId, week, rows, complete: true });
  }
  return out;
}
const run = (dir, read, extra = {}) => runCycle({ leagues: [epl], readLeague: async () => read, dir, rules, log: silent, ...extra });
const savePercentiles = (dir, percentiles) => fs.writeFileSync(path.join(dir, 'percentiles.json'), JSON.stringify({ pulledAt: 'test', leagues: { epl: { cycleId: 'c1', percentiles } } }));

// the backend, in memory: versioned tally, repeatable weeks, percentiles
function fakeBackend({ percentiles = {} } = {}) {
  const state = { tallies: {}, weeks: new Map(), down: false, calls: [] };
  const request = async (method, url, body) => {
    state.calls.push(`${method} ${url}`);
    if (state.down) return { status: 0, body: { message: 'no answer' } };
    if (method === 'GET' && url === '/betking/results') return { status: 200, body: { ok: true, leagues: Object.fromEntries(Object.entries(state.tallies).map(([k, v]) => [k, { version: v.version, tally: v.tally }])) } };
    if (method === 'GET' && url === '/betking/odds/percentiles') return { status: 200, body: { ok: true, leagues: percentiles } };
    if (method === 'POST' && url === '/betking/results/weeks') { for (const item of body.weeks) state.weeks.set(`${body.league}|${item.leagueId}|${item.week}`, item); return { status: 200, body: { ok: true } }; }
    if (method === 'PUT') {
      const league = url.split('/').pop();
      const version = state.tallies[league]?.version || 0;
      if (body.baseVersion !== version) return { status: 409, body: { message: 'stale', version } };
      state.tallies[league] = { version: version + 1, tally: body.tally };
      return { status: 200, body: { ok: true, version: version + 1 } };
    }
    return { status: 404, body: {} };
  };
  return { state, request };
}

test('a run saves everything on this computer and never needs the backend', async () => {
  const dir = dirOf();
  const report = await run(dir, cards('S1', 1, 10));
  assert.equal(report.leagues.epl.added, 10);
  assert.ok(fs.existsSync(path.join(dir, 'tally-epl.json')));
  assert.equal(fs.readFileSync(path.join(dir, 'results-epl.ndjson'), 'utf8').trim().split('\n').length, 10);
  assert.equal(report.unsent.epl, 10);
  const again = await run(dir, cards('S1', 1, 12));
  assert.equal(again.leagues.epl.added, 2, 'only weeks 11 and 12 are new');
  assert.equal(fs.readFileSync(path.join(dir, 'results-epl.ndjson'), 'utf8').trim().split('\n').length, 12);
  assert.equal((await run(dir, cards('S1', 1, 12))).leagues.epl.added, 0);
});

test('two seasons then a third begun: signal at band 0, waiting at band 1, and a hit option is left out (percentiles saved on this computer)', async () => {
  const dir = dirOf();
  savePercentiles(dir, { [A]: { 'CS_6-0': 10, 'CS_5-0': 30, 'CS_4-0': 10 } });
  await run(dir, cards('S1', 1, 38));
  await run(dir, cards('S2', 1, 38));
  const lines = [];
  const report = await run(dir, cards('S3', 1, 5, { [`2|${A}`]: { ht: [0, 0], ft: [4, 0] } }), { log: (line) => lines.push(line) });
  const keys = report.signals.map((s) => `${s.team}|${s.optionId}`);
  assert.ok(keys.includes(`${A}|CS_6-0`), 'missed 2 seasons, percentile 10 (band 0 needs 2), still open');
  assert.ok(!keys.includes(`${A}|CS_5-0`), 'percentile 30 is band 1: needs 3 seasons');
  assert.ok(!keys.includes(`${A}|CS_4-0`), 'a 4-0 already showed up this season');
  assert.equal(report.signals.find((s) => s.optionId === 'CS_6-0').stake, 500);
  assert.ok(lines.some((line) => /SIGNAL/.test(line)));
});

test('without saved percentiles there is no signal, only a count and a hint', async () => {
  const dir = dirOf();
  await run(dir, cards('S1', 1, 38));
  await run(dir, cards('S2', 1, 38));
  const lines = [];
  const report = await run(dir, cards('S3', 1, 3), { log: (line) => lines.push(line) });
  assert.equal(report.signals.length, 0);
  assert.ok(report.noOdds > 0);
  assert.ok(lines.some((line) => /pull-odds/.test(line)));
});

test('a window that does not show week 1 saves nothing, and every signal is written to signals-log.ndjson', async () => {
  const dir = dirOf();
  const mid = await run(dir, cards('S1', 20, 29));
  assert.equal(mid.leagues.epl.added, 0, 'weeks 20-29 are not saved: week 1 was never seen');
  assert.ok(!fs.existsSync(path.join(dir, 'results-epl.ndjson')));
  savePercentiles(dir, { [A]: { 'CS_6-0': 10 } });
  await run(dir, cards('S1', 1, 38));
  await run(dir, cards('S2', 1, 38));
  const report = await run(dir, cards('S3', 1, 3));
  assert.ok(report.signals.length >= 1);
  const lines = fs.readFileSync(path.join(dir, 'signals-log.ndjson'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const row = lines.find((entry) => entry.optionId === 'CS_6-0' && entry.team === A);
  assert.equal(row.percentileRange, '0-20');
  assert.equal(row.seasonsNeeded, 2);
  assert.equal(row.stake, 500);
});

test('upload (the U key) sends only the rounds the backend does not have, and the tally; a second upload sends nothing new', async () => {
  const dir = dirOf();
  const backend = fakeBackend();
  await run(dir, cards('S1', 1, 10));
  assert.equal(backend.state.calls.length, 0, 'the run itself made no backend call');
  const first = await uploadAll({ leagues: [epl], request: backend.request, dir, log: silent });
  assert.equal(first.sent, 10);
  assert.equal(backend.state.weeks.size, 10);
  assert.equal(backend.state.tallies.epl.tally.lastWeek, 10);
  await run(dir, cards('S1', 1, 14));
  assert.equal(unsentCounts(dir, [epl]).epl, 4);
  const second = await uploadAll({ leagues: [epl], request: backend.request, dir, log: silent });
  assert.equal(second.sent, 4);
  assert.equal(backend.state.weeks.size, 14);
  assert.equal(backend.state.tallies.epl.version, 2);
  assert.equal(unsentCounts(dir, [epl]).epl, 0);
});

test('upload when the backend is down changes nothing, and works later', async () => {
  const dir = dirOf();
  const backend = fakeBackend();
  await run(dir, cards('S1', 1, 6));
  backend.state.down = true;
  const failed = await uploadAll({ leagues: [epl], request: backend.request, dir, log: silent });
  assert.equal(failed.sent, 0);
  assert.equal(unsentCounts(dir, [epl]).epl, 6);
  backend.state.down = false;
  assert.equal((await uploadAll({ leagues: [epl], request: backend.request, dir, log: silent })).sent, 6);
});

test('a conflict (another laptop saved, or the backend was wiped) is reported, and --force overwrites', async () => {
  const dir = dirOf();
  const backend = fakeBackend();
  await run(dir, cards('S1', 1, 5));
  await uploadAll({ leagues: [epl], request: backend.request, dir, log: silent });
  backend.state.tallies.epl = { version: 7, tally: { ...newTally(epl), season: 4 } };   // another computer saved in the meantime
  await run(dir, cards('S1', 1, 8));
  const refused = await uploadAll({ leagues: [epl], request: backend.request, dir, log: silent });
  assert.deepEqual(refused.conflicts, ['epl']);
  assert.equal(backend.state.tallies.epl.tally.season, 4, 'nothing was overwritten');
  const forced = await uploadAll({ leagues: [epl], request: backend.request, dir, log: silent, force: true });
  assert.equal(forced.conflicts.length, 0);
  assert.equal(backend.state.tallies.epl.tally.lastWeek, 8);
});

test('pull makes this computer the backend\'s copy (a new laptop), then the next upload sends only new rounds', async () => {
  const backend = fakeBackend();
  const dirA = dirOf();
  await run(dirA, cards('S1', 1, 9));
  await uploadAll({ leagues: [epl], request: backend.request, dir: dirA, log: silent });
  const dirB = dirOf();   // the other laptop: nothing saved
  await pullAll({ leagues: [epl], request: backend.request, dir: dirB, log: silent });
  const next = await run(dirB, cards('S1', 1, 12));
  assert.equal(next.leagues.epl.added, 3, 'weeks 10-12 only: 1-9 came from the backend');
  const sent = await uploadAll({ leagues: [epl], request: backend.request, dir: dirB, log: silent });
  assert.equal(sent.sent, 3);
  assert.equal(backend.state.tallies.epl.tally.lastWeek, 12);
});

test('pull-odds saves the percentiles here, and the wipe removes results but keeps them', async () => {
  const dir = dirOf();
  const backend = fakeBackend({ percentiles: { epl: { cycleId: 'c9', completedAt: 'x', percentiles: { [A]: { 'CS_6-0': 12 } } } } });
  const pulled = await pullPercentiles({ request: backend.request, dir, log: silent });
  assert.deepEqual(pulled.leagues, ['epl']);
  await run(dir, cards('S1', 1, 4));
  assert.ok(clearLocal(dir) >= 3);
  assert.ok(!fs.existsSync(path.join(dir, 'tally-epl.json')));
  assert.ok(fs.existsSync(path.join(dir, 'percentiles.json')));
});

test('a league that cannot be read is reported and left alone; the others are still saved', async () => {
  const dir = dirOf();
  const [, laliga] = resolveLeagues('epl,laliga');
  const report = await runCycle({ leagues: [epl, laliga], readLeague: async (league) => { if (league.key === 'laliga') throw new Error('no league tab on the page'); return cards('S1', 1, 3); }, dir, rules, log: silent });
  assert.deepEqual(report.failed, ['laliga']);
  assert.ok(fs.existsSync(path.join(dir, 'tally-epl.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'tally-laliga.json')));
});

test('the percentile bands grow: 0-20 = 2 seasons, 20-38 = 3, 38-69 = 4, 69-121 = 5 ... (scheme B in rules.json)', () => {
  const { bandRange } = require('./signals');
  const { ruleFor } = require('./rulesEngine');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((band) => bandRange(band, rules)), ['0-20', '20-38', '38-69', '69-121', '121-209', '209-359']);
  for (const [percentile, seasons, range, stake] of [[10, 2, '0-20', 500], [20, 2, '0-20', 500], [20.1, 3, '20-38', 1000], [38, 3, '20-38', 1000], [38.5, 4, '38-69', 1500], [69, 4, '38-69', 1500], [70, 5, '69-121', 2000], [121, 5, '69-121', 2000], [122, 6, '121-209', 2500], [2260, 11, '1788-3044', 2500]]) {
    const rule = ruleFor(percentile, rules);
    assert.equal(rule.seasons, seasons, `percentile ${percentile}`);
    assert.equal(rule.bandRange, range, `percentile ${percentile}`);
    assert.equal(rule.stake, stake, `percentile ${percentile}`);
    assert.equal(require('./signals').bandRange(rule.band, rules), range);
  }
});

test('the big teams\' 6-0 is capped at 10 seasons in the three domestic leagues, never in Champions, and other teams are not capped', () => {
  const { computeSignals, describeSignal } = require('./signals');
  const makeTally = (league, team, missed) => { const t = newTally(league); t.season = 11; t.lastWeek = 5; t.current = { closed: false }; t.teams[team] = { missed: { 'CS_6-0': missed }, pending: ['CS_6-0'] }; return t; };
  const run = (league, team, missed, percentile) => computeSignals({ tally: makeTally(league, team, missed), league, percentiles: { [team]: { 'CS_6-0': percentile } }, rules });
  const [laligaLeague] = resolveLeagues('laliga');
  const [champions] = resolveLeagues('champions');
  // percentile 2260 (a typical 6-0) sits in band 9 and would need 11 seasons; a listed team needs only 10
  const liv = run(epl, 'LIV', 10, 2260);
  assert.equal(liv.signals.length, 1);
  assert.equal(liv.signals[0].seasons, 10);
  assert.match(describeSignal(liv.signals[0]).join('\n'), /CONDITION: percentile 2260 is in the 1788-3044 range|CONDITION: percentile 2260 is in the \d+-\d+ range, which needs 10/);
  assert.match(describeSignal(liv.signals[0]).join('\n'), /capped at 10 seasons/);
  assert.equal(run(epl, 'LIV', 9, 2260).signals.length, 0, '9 seasons is not enough');
  assert.equal(run(epl, 'EVE', 10, 2260).signals.length, 0, 'Everton is not a listed team: it needs its full band');
  assert.equal(run(laligaLeague, 'RMA', 10, 2260).signals.length, 1);
  assert.equal(run(champions, 'RMA', 10, 2260).signals.length, 0, 'Champions is excluded from the special rule');
  // a low percentile needs fewer seasons than the cap: the lower number wins
  assert.equal(run(epl, 'ARS', 2, 10).signals.length, 1);
});

// ---------- season reports: what the owner reads at the end of every season ----------
const { statusReport } = require('./runCycle');

test('at the end of a season the run says how many team-options never happened that season, and the streaks', async () => {
  const dir = dirOf();
  const lines = [];
  await run(dir, cards('S1', 1, 38), { log: (line) => lines.push(line) });
  const report = lines.find((line) => /SEASON 1 REPORT/.test(line));
  assert.ok(report, 'a season report is printed when the season ends');
  assert.match(report, /COUNTED \(1 counted season in a row\)/);
  assert.match(report, /\d+ of 440 team-options never happened this season/);
  assert.match(report, /missed 1 season in a row: \d+ \| 2 seasons: 0 \| 3 or more: 0/);
  const count = Number(/(\d+) of 440/.exec(report)[1]);
  assert.ok(count > 300, 'every match here is 1-1, so almost every option missed');
});

test('two seasons in a row: the second report shows streaks of 2, and the standing line shows the chain', async () => {
  const dir = dirOf();
  const lines = [];
  await run(dir, cards('S1', 1, 38));
  await run(dir, cards('S2', 1, 38), { log: (line) => lines.push(line) });
  const report = lines.find((line) => /SEASON 2 REPORT/.test(line));
  assert.match(report, /COUNTED \(2 counted seasons in a row\)/);
  assert.match(report, /2 seasons: [1-9]\d*/);
  const standingLine = lines.find((line) => /counted seasons in a row: 2/.test(line));
  assert.ok(standingLine, 'the end-of-run standing shows 2 counted seasons in a row');
});

test('a season with missing weeks says exactly which weeks were never seen and that the streaks start again', async () => {
  const dir = dirOf();
  const lines = [];
  await run(dir, cards('S1', 1, 38));
  const incomplete = [...cards('S2', 25, 38), ...cards('S2', 1, 10)];   // newest first, like the window: weeks 11-24 are missing
  await run(dir, incomplete, { log: (line) => lines.push(line) });
  const report = lines.find((line) => /SEASON 2 REPORT/.test(line));
  assert.match(report, /NOT counted, weeks 11-24 were never seen/);
  assert.match(report, /start again from the next clean season/);
});

test('status shows the same numbers from the saved files, and says how far options are from a signal', async () => {
  const dir = dirOf();
  const [T1] = epl.teams;
  savePercentiles(dir, { [T1]: { HTFT_1X: 10 } });
  await run(dir, cards('S1', 1, 38));
  await run(dir, cards('S2', 1, 38));
  await run(dir, cards('S3', 1, 3));
  const text = statusReport({ dir, leagues: [epl], rules }).join('\n');
  assert.match(text, /epl: season 3, week 3\/38 \| counted seasons in a row: 2/);
  assert.match(text, /2 seasons: [1-9]\d*/);
  assert.match(text, /signals now: \d+ \| 1 season away from a signal: \d+/);
});
