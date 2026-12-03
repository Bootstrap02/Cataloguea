const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { report, bandOf, rangeOf } = require('./percentileView');
const { ruleFor } = require('./rulesEngine');
const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'rules-of-engagement', 'rules.json'), 'utf8'));

test('the viewer uses exactly the same bands as the real rule, for the default scheme and for the old flat one', () => {
  const flat = { ...rules, firstBandUpTo: 16, firstBandWidth: 8, bandGrowth: 1 };
  for (const p of [3, 16, 16.5, 17, 20, 20.4, 24, 25, 38, 38.1, 40, 41, 69, 120.4, 121, 122, 400, 2260, 10000]) {
    assert.equal(bandOf(p, rules), ruleFor(p, rules).band, `percentile ${p}`);
    assert.equal(bandOf(p, flat), ruleFor(p, flat).band, `flat percentile ${p}`);
  }
  assert.deepEqual([0, 1, 2, 3, 4].map((b) => rangeOf(b, rules)), ['0-20', '20-38', '38-69', '69-121', '121-209']);
  assert.deepEqual([0, 1, 2].map((b) => rangeOf(b, flat)), ['0-16', '16-24', '24-32']);
});

test('the report counts team-options per band, compares the schemes, writes a CSV, and can show one team', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  fs.writeFileSync(path.join(dir, 'percentiles.json'), JSON.stringify({ pulledAt: 'now', leagues: { epl: { cycleId: 'c1', completedAt: 'x', percentiles: { ARS: { 'CS_6-0': 30, 'CS_5-0': 12, HTFT_1X: 20 }, LIV: { 'CS_6-0': 100 } } } } }));
  const text = report({ dir, rules }).join('\n');
  assert.match(text, /4 team x option percentiles/);
  assert.match(text, /band 0\s+0-20\s+needs 2\s+season\(s\): 2/, '12 and 20 are band 0');
  assert.match(text, /band 3\s+69-121\s+needs 5\s+season\(s\): 1/, 'the 100 falls in 69-121');
  assert.match(text, /HOW MUCH CAN SIGNAL IN ONE DAY/);
  assert.match(text, /NOW in rules.json \(20 \/ 18 \/ x1.7\)/);
  const csv = fs.readFileSync(path.join(dir, 'percentiles.csv'), 'utf8');
  assert.match(csv, /^league,team,team_name,option_id,option,percentile,range,seasons_needed/);
  assert.match(csv, /epl,ARS,"Arsenal",CS_6-0,.*,30,20-38,3/);
  assert.match(report({ dir, rules, team: 'ars' }).join('\n'), /ARS: every option/);
  assert.match(report({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'pv-')), rules })[0], /pull-odds/);
});
