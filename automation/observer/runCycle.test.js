const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveLeagues } = require('./leagues');
const { runCycle, chooseBase } = require('./runCycle');
const { newTally } = require('./tally');
const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'rules-of-engagement', 'rules.json'), 'utf8'));

const [epl] = resolveLeagues('epl');
const dirOf = () => fs.mkdtempSync(path.join(os.tmpdir(), 'run-'));
const silent = () => {};
const [A, B] = epl.teams;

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

// the backend, in memory: the same rules as the real routes (versioned tally, repeatable weeks)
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

test('two runs: the second starts from the backend, adds the new rounds and signals what is missed and still open', async () => {
  const backend = fakeBackend({ percentiles: { epl: { percentiles: { [A]: { 'CS_6-0': 10, 'CS_5-0': 30, 'CS_4-0': 10 } } } } });
  const first = await runCycle({ leagues: [epl], readLeague: async () => cards('S1', 1, 38), request: backend.request, dir: dirOf(), rules, log: silent });
  assert.equal(first.signals.length, 0);
  // season 2 as a second run of the same folder... but with a FRESH folder, to prove the tally comes from the backend
  const dir2 = dirOf();
  await runCycle({ leagues: [epl], readLeague: async () => cards('S2', 1, 38), request: backend.request, dir: dir2, rules, log: silent });
  assert.equal(backend.state.tallies.epl.tally.teams[A].missed['CS_6-0'], 2, 'run 2 started from run 1 through the backend (its folder was empty): two seasons counted');
});

test('a clean pair of seasons then a third begun: missed 2 -> signal at band 0, waiting at band 1, and a hit option is left out', async () => {
  const backend = fakeBackend({ percentiles: { epl: { percentiles: { [A]: { 'CS_6-0': 10, 'CS_5-0': 30, 'CS_4-0': 10 } } } } });
  const dir = dirOf();
  const season = (id) => async () => cards(id, 1, 38);
  await runCycle({ leagues: [epl], readLeague: season('S1'), request: backend.request, dir, rules, log: silent });
  await runCycle({ leagues: [epl], readLeague: season('S2'), request: backend.request, dir, rules, log: silent });
  const lines = [];
  const report = await runCycle({ leagues: [epl], readLeague: async () => cards('S3', 1, 5, { [`2|${A}`]: { ht: [0, 0], ft: [4, 0] } }), request: backend.request, dir, rules, log: (line) => lines.push(line) });
  const keys = report.signals.map((s) => `${s.team}|${s.optionId}`);
  assert.ok(keys.includes(`${A}|CS_6-0`), 'missed 2 seasons, percentile 10 (band 0 needs 2), still open');
  assert.ok(!keys.includes(`${A}|CS_5-0`), 'percentile 30 is band 1: needs 3 seasons');
  assert.ok(!keys.includes(`${A}|CS_4-0`), 'a 4-0 already showed up this season');
  assert.equal(report.signals.find((s) => s.optionId === 'CS_6-0').stake, 500);
  assert.ok(lines.some((line) => /SIGNAL/.test(line)));
  assert.equal(backend.state.weeks.size, 38 + 38 + 5);
});

test('the same window read twice adds nothing the second time', async () => {
  const backend = fakeBackend();
  const dir = dirOf();
  const read = async () => cards('S1', 1, 10);
  const one = await runCycle({ leagues: [epl], readLeague: read, request: backend.request, dir, rules, log: silent });
  const two = await runCycle({ leagues: [epl], readLeague: read, request: backend.request, dir, rules, log: silent });
  assert.equal(one.leagues.epl.added, 10);
  assert.equal(two.leagues.epl.added, 0);
});

test('backend down: the run still works from the local copy, sends nothing, and the next run sends it', async () => {
  const backend = fakeBackend();
  const dir = dirOf();
  backend.state.down = true;
  const down = await runCycle({ leagues: [epl], readLeague: async () => cards('S1', 1, 6), request: backend.request, dir, rules, log: silent });
  assert.equal(down.leagues.epl.sent, false);
  backend.state.down = false;
  const up = await runCycle({ leagues: [epl], readLeague: async () => cards('S1', 1, 12), request: backend.request, dir, rules, log: silent });
  assert.equal(up.leagues.epl.sent, true);
  assert.equal(up.leagues.epl.added, 6, 'only weeks 7-12 were new: the local copy had 1-6');
  assert.equal(backend.state.tallies.epl.tally.lastWeek, 12);
});

test('a league that cannot be read is reported and left alone; the others still go through', async () => {
  const backend = fakeBackend();
  const [, laliga] = resolveLeagues('epl,laliga');
  const report = await runCycle({ leagues: [epl, laliga], readLeague: async (league) => { if (league.key === 'laliga') throw new Error('no league tab on the page'); return cards('S1', 1, 3); }, request: backend.request, dir: dirOf(), rules, log: silent });
  assert.deepEqual(report.failed, ['laliga']);
  assert.equal(report.leagues.epl.sent, true);
});

test('the morning wipe: an emptied backend means the old local copy is not used', () => {
  const stale = { baseVersion: 7, unsent: false, tally: { ...newTally(epl), season: 5 } };
  assert.equal(chooseBase({ league: epl, remote: null, remoteDown: false, local: stale }).tally.season, 0);
  assert.equal(chooseBase({ league: epl, remote: { version: 3, tally: { ...newTally(epl), season: 2 } }, remoteDown: false, local: { baseVersion: 2, unsent: true, tally: { ...newTally(epl), season: 9 } } }).tally.season, 2, 'the backend is newer than the unsent copy: the backend wins');
});

test('the percentile bands read as the owner says them: 0-16 = 2 seasons, 17-24 = 3, 25-32 = 4 ...', () => {
  const { bandRange } = require('./signals');
  const { ruleFor } = require('./rulesEngine');
  assert.deepEqual([0, 1, 2, 3].map((band) => bandRange(band, rules)), ['0-16', '17-24', '25-32', '33-40']);
  for (const [percentile, seasons, range] of [[10, 2, '0-16'], [16, 2, '0-16'], [17, 3, '17-24'], [24, 3, '17-24'], [25, 4, '25-32'], [32, 4, '25-32'], [33, 5, '33-40']]) {
    const rule = ruleFor(percentile, rules);
    assert.equal(rule.seasons, seasons, `percentile ${percentile}`);
    assert.equal(require('./signals').bandRange(rule.band, rules), range);
  }
});

test('the big teams\' 6-0 is capped at 10 seasons in the three domestic leagues, never in Champions, and other teams are not capped', () => {
  const { computeSignals, describeSignal } = require('./signals');
  const makeTally = (league, team, missed) => { const t = newTally(league); t.season = 11; t.lastWeek = 5; t.current = { closed: false }; t.teams[team] = { missed: { 'CS_6-0': missed }, pending: ['CS_6-0'] }; return t; };
  const run = (league, team, missed, percentile) => computeSignals({ tally: makeTally(league, team, missed), league, percentiles: { [team]: { 'CS_6-0': percentile } }, rules });
  const [laligaLeague] = resolveLeagues('laliga');
  const [champions] = resolveLeagues('champions');
  // percentile 400 would need 2 + ceil(384 / 8) = 50 seasons; a listed team needs only 10
  const liv = run(epl, 'LIV', 10, 400);
  assert.equal(liv.signals.length, 1);
  assert.equal(liv.signals[0].seasons, 10);
  assert.match(describeSignal(liv.signals[0]).join('\n'), /CONDITION: percentile 400 is in the 392-400 range|CONDITION: percentile 400 is in the \d+-\d+ range, which needs 10/);
  assert.match(describeSignal(liv.signals[0]).join('\n'), /capped at 10 seasons/);
  assert.equal(run(epl, 'LIV', 9, 400).signals.length, 0, '9 seasons is not enough');
  assert.equal(run(epl, 'EVE', 10, 400).signals.length, 0, 'Everton is not a listed team: it needs its full band');
  assert.equal(run(laligaLeague, 'RMA', 10, 400).signals.length, 1);
  assert.equal(run(champions, 'RMA', 10, 400).signals.length, 0, 'Champions is excluded from the special rule');
  // a low percentile needs fewer seasons than the cap: the lower number wins
  assert.equal(run(epl, 'ARS', 2, 10).signals.length, 1);
});
