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

// cards newest first, as the Results window gives them. Every match is 1-1 (HT/FT 1X hits for nobody) unless `special` says otherwise.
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

test('two seasons then a third begun: 2 seasons are enough below percentile 20, 3 are needed above it, and a team that already had its 1X is left out', async () => {
  const dir = dirOf();
  const [T1, T2, T3] = [epl.teams[0], epl.teams[2], epl.teams[4]];
  savePercentiles(dir, { [T1]: { HTFT_1X: 10 }, [T2]: { HTFT_1X: 150 }, [T3]: { HTFT_1X: 10 } });
  await run(dir, cards('S1', 1, 38));
  await run(dir, cards('S2', 1, 38));
  const lines = [];
  const report = await run(dir, cards('S3', 1, 5, { [`2|${T3}`]: { ht: [1, 0], ft: [1, 1] } }), { log: (line) => lines.push(line) });
  const keys = report.signals.map((signal) => signal.team);
  assert.ok(keys.includes(T1), 'percentile 10 is below 20: 2 missed seasons are enough');
  assert.ok(!keys.includes(T2), 'percentile 150 needs 3 seasons and has only missed 2');
  assert.ok(!keys.includes(T3), 'T3 already had its 1X in week 2 of this season');
  assert.ok(lines.some((line) => /SIGNAL/.test(line)));
  assert.ok(lines.some((line) => /CONDITION: percentile 10 is below 20, which needs 2 completed season/.test(line)));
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

test('a window that does not show week 1 saves nothing; every new signal goes into paper-log.ndjson and later gets its outcome', async () => {
  const dir = dirOf();
  const T1 = epl.teams[0];
  const mid = await run(dir, cards('S1', 20, 29));
  assert.equal(mid.leagues.epl.added, 0, 'weeks 20-29 are not saved: week 1 was never seen');
  assert.ok(!fs.existsSync(path.join(dir, 'results-epl.ndjson')));
  savePercentiles(dir, { [T1]: { HTFT_1X: 10 } });
  await run(dir, cards('S1', 1, 38));
  await run(dir, cards('S2', 1, 38));
  const first = await run(dir, cards('S3', 1, 3));
  assert.ok(first.signals.some((signal) => signal.team === T1 && signal.isNew));
  const again = await run(dir, cards('S3', 1, 6));
  assert.ok(again.signals.some((signal) => signal.team === T1 && !signal.isNew), 'still a signal, but not logged twice');
  const read = () => fs.readFileSync(path.join(dir, 'paper-log.ndjson'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(read().filter((row) => row.event === 'FIRED' && row.team === T1).length, 1);
  assert.equal(read()[0].percentileRange, 'below 20');
  await run(dir, cards('S3', 1, 38));   // the season ends and T1 never had a 1X
  assert.ok(read().some((row) => row.event === 'MISS' && row.team === T1));
  const { paperReport } = require('./runCycle');
  assert.match(paperReport({ dir }).join('\n'), /1 fired, 0 HIT, 1 MISS/);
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

test('a signal tells the owner its percentile, which tier it is in and how many seasons it needed', () => {
  const { computeSignals, describeSignal } = require('./signals');
  const t = newTally(epl);
  t.season = 3; t.lastWeek = 5; t.current = { closed: false };
  t.teams[A] = { missed: { HTFT_1X: 3 }, pending: ['HTFT_1X'] };
  const high = computeSignals({ tally: t, league: epl, percentiles: { [A]: { HTFT_1X: 300 } }, rules });
  assert.equal(high.signals.length, 1);
  assert.match(describeSignal(high.signals[0]).join('\n'), /percentile 300 is 20 and above, which needs 3 completed season/);
  t.teams[A].missed.HTFT_1X = 2;
  assert.equal(computeSignals({ tally: t, league: epl, percentiles: { [A]: { HTFT_1X: 300 } }, rules }).signals.length, 0, '2 seasons are not enough above 20');
  assert.equal(computeSignals({ tally: t, league: epl, percentiles: { [A]: { HTFT_1X: 12 } }, rules }).signals.length, 1, 'but they are enough below 20');
});
