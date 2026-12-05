const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveLeagues } = require('./leagues');
const { newTally, applyCards, actionable } = require('./tally');

const epl = resolveLeagues('epl')[0];
const champions = resolveLeagues('champions')[0];

// A round where every match is 1-1 (HT 0-0): no stake option hits. `special` = { 'ARS-NOT': { ht:[0,0], ft:[4,0] } } overrides a match.
function card(league, week, { leagueId = '100', special = {} } = {}, order = week) {
  const rows = [];
  for (let i = 0; i < league.teams.length; i += 2) {
    const home = league.teams[i];
    const away = league.teams[i + 1];
    rows.push({ home, away, ht: [0, 0], ft: [1, 1], ...(special[`${home}-${away}`] || {}) });
  }
  return { leagueId, week, rows, complete: true, order };
}
function season(league, { from = 1, leagueId = '100', special = {}, skip = [], orderBase = 0 } = {}) {
  const cards = [];
  for (let week = from; week <= league.weeks; week += 1) if (!skip.includes(week)) cards.push(card(league, week, { leagueId, special: special[week] || {} }, orderBase + week));
  return cards;
}
const first = epl.teams[0];
const second = epl.teams[1];
const key = `${first}-${second}`;

test('a clean season: an option that never hit is missed once, an option that hit is not carried', () => {
  const tally = newTally(epl);
  const { events } = applyCards(tally, epl, season(epl, { special: { 12: { [key]: { ht: [0, 0], ft: [4, 0] } } } }));
  assert.ok(events.some((event) => event.type === 'season-counted'));
  assert.equal(tally.teams[first].missed['CS_6-0'], 1);   // never a 6-0
  assert.equal(tally.teams[first].missed['CS_4-0'], undefined);   // hit a 4-0 in week 12: not missed
  assert.equal(tally.teams[second].missed['CS_0-4'], undefined);   // the other side lost 0-4 that day: it hit too
});

test('missed seasons add up while the chain is clean, and a hit resets only that option', () => {
  const tally = newTally(epl);
  applyCards(tally, epl, season(epl, { leagueId: '100' }));
  applyCards(tally, epl, season(epl, { leagueId: '101', orderBase: 100 }));
  assert.equal(tally.season, 2);
  assert.equal(tally.teams[first].missed['CS_4-0'], 2);
  applyCards(tally, epl, season(epl, { leagueId: '102', orderBase: 200, special: { 7: { [key]: { ht: [0, 0], ft: [4, 0] } } } }));
  assert.equal(tally.teams[first].missed['CS_4-0'], undefined);   // hit in season 3: back to zero
  assert.equal(tally.teams[first].missed['CS_6-0'], 3);
});

test('nothing is recorded until week 1 of a season is seen; a season with a missing week does not count', () => {
  const waiting = newTally(epl);
  const result = applyCards(waiting, epl, season(epl, { from: 5 }));
  assert.equal(result.added, 0, 'weeks 5-38 are ignored: the season was not seen from week 1');
  assert.equal(waiting.season, 0);
  assert.ok(result.events.every((event) => event.type === 'waiting'));
  const gappy = newTally(epl);
  applyCards(gappy, epl, season(epl, { skip: [20] }));
  assert.deepEqual(gappy.teams[first].missed, {});
});

test('after waiting, the next week 1 starts recording, and only from then on', () => {
  const tally = newTally(epl);
  applyCards(tally, epl, season(epl, { from: 30, leagueId: 'OLD' }));
  assert.equal(tally.season, 0);
  const result = applyCards(tally, epl, [card(epl, 1, { leagueId: 'NEW' }, 100), card(epl, 2, { leagueId: 'NEW' }, 101)]);
  assert.equal(result.added, 2);
  assert.equal(tally.season, 1);
  assert.equal(tally.current.partial, false);
});

test('an uncounted season in the middle breaks the chain: the next clean season starts again at 1', () => {
  const tally = newTally(epl);
  applyCards(tally, epl, season(epl, { leagueId: '100' }));
  applyCards(tally, epl, season(epl, { leagueId: '101', skip: [9], orderBase: 100 }));
  applyCards(tally, epl, season(epl, { leagueId: '102', orderBase: 200 }));
  assert.equal(tally.teams[first].missed['CS_4-0'], 1);
});

test('the same card read twice is skipped, and the tally survives a save and reload', () => {
  const tally = newTally(epl);
  const cards = season(epl).slice(0, 10);
  assert.equal(applyCards(tally, epl, cards).added, 10);
  const reloaded = JSON.parse(JSON.stringify(tally));
  assert.equal(applyCards(reloaded, epl, cards).added, 0);
  assert.equal(reloaded.lastWeek, 10);
});

test('a new league id with a higher week does NOT start a season: only week 1 does', () => {
  const tally = newTally(epl);
  applyCards(tally, epl, season(epl, { leagueId: '100' }).slice(0, 3));
  const result = applyCards(tally, epl, [card(epl, 8, { leagueId: '200' }, 50)]);
  assert.equal(result.added, 0);
  assert.equal(tally.season, 1);
  const next = applyCards(tally, epl, [card(epl, 1, { leagueId: '200' }, 60)]);
  assert.equal(next.added, 1);
  assert.equal(tally.season, 2);
});

test('the big teams\' 6-0 is remembered for the day, and the watch lists those who have none', () => {
  const { sixNilReport } = require('./runCycle');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'rules-of-engagement', 'rules.json'), 'utf8'));
  const tally = newTally(epl);
  const ars = epl.teams.indexOf('ARS');
  applyCards(tally, epl, season(epl, { special: { 12: { [`${epl.teams[ars - (ars % 2)]}-${epl.teams[ars - (ars % 2) + 1]}`]: { ht: [0, 0], ft: ars % 2 === 0 ? [6, 0] : [0, 6] } } } }));
  assert.equal(tally.teams.ARS.sixNil.count, 1);
  assert.equal(tally.teams.ARS.sixNil.week, 12);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'six-'));
  fs.writeFileSync(path.join(dir, 'tally-epl.json'), JSON.stringify({ baseVersion: 0, tally }));
  const text = sixNilReport({ dir, rules }).join('\n');
  assert.match(text, /WITHOUT a 6-0 win/);
  assert.match(text, /HAVE had a 6-0 win[^]*Arsenal/);
  assert.doesNotMatch(text.split('HAVE had')[0], /Arsenal/, 'Arsenal has one, so it is not in the "without" list');
  assert.match(text, /Liverpool \(Premier League\): no 6-0 yet, 1 of 10 completed seasons missed/);
  assert.doesNotMatch(text, /Champions/);
  assert.match(text, /Real Madrid/);
  assert.match(text, /Juventus/);
});

test('actionable = missed enough seasons AND not yet shown up in the season being played', () => {
  const tally = newTally(epl);
  applyCards(tally, epl, season(epl, { leagueId: '100' }));
  applyCards(tally, epl, season(epl, { leagueId: '101', orderBase: 100 }));
  applyCards(tally, epl, [card(epl, 1, { leagueId: '102', special: { [key]: { ht: [0, 0], ft: [4, 0] } } }, 200)]);   // season 3 begins, a 4-0 already shows up
  const list = actionable(tally, epl, { minMissed: 2 });
  assert.ok(list.some((item) => item.team === first && item.optionId === 'CS_6-0'));
  assert.ok(!list.some((item) => item.team === first && item.optionId === 'CS_4-0'));
  assert.equal(list[0].weeksLeft, 37);
});

test('Kings Champions: 36 teams, 35 weeks, a season completes at week 35', () => {
  assert.equal(champions.teams.length, 36);
  const tally = newTally(champions);
  const { events } = applyCards(tally, champions, season(champions));
  assert.equal(tally.lastWeek, 35);
  assert.ok(events.some((event) => event.type === 'season-complete'));
  assert.equal(Object.keys(tally.teams).length, 36);
  assert.ok(JSON.stringify(tally).length < 60000);
});
