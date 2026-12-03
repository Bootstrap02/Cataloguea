const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { report, bandOf, rangeOf } = require('./percentileView');
const { ruleFor } = require('./rulesEngine');
const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'rules-of-engagement', 'rules.json'), 'utf8'));

test('the viewer uses exactly the same bands as the real rule, for width 8 and for another width', () => {
  for (const p of [3, 16, 16.5, 17, 24, 25, 40, 41, 120.4, 400]) assert.equal(bandOf(p, rules, rules.bandWidth), ruleFor(p, rules).band, `percentile ${p}`);
  assert.deepEqual([0, 1, 2].map((b) => rangeOf(b, rules, 12)), ['0-16', '17-28', '29-40']);
  assert.deepEqual([0, 1, 2].map((b) => rangeOf(b, rules, 8)), ['0-16', '17-24', '25-32']);
});

test('the report counts team-options per band for both widths, writes a CSV, and can show one team', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  fs.writeFileSync(path.join(dir, 'percentiles.json'), JSON.stringify({ pulledAt: 'now', leagues: { epl: { cycleId: 'c1', completedAt: 'x', percentiles: { ARS: { 'CS_6-0': 30, 'CS_5-0': 12, HTFT_1X: 20 }, LIV: { 'CS_6-0': 100 } } } } }));
  const text = report({ dir, rules }).join('\n');
  assert.match(text, /4 team x option percentiles/);
  assert.match(text, /0-16 \(2 seasons\): 1/);
  assert.match(text, /width 12/);
  const csv = fs.readFileSync(path.join(dir, 'percentiles.csv'), 'utf8');
  assert.match(csv, /^league,team,team_name,option_id,option,percentile,range_w8,seasons_w8,range_w12,seasons_w12/);
  assert.match(csv, /epl,ARS,"Arsenal",CS_6-0,.*,30,25-32,4,29-40,4/);
  assert.match(report({ dir, rules, team: 'ars' }).join('\n'), /ARS: every option/);
  assert.match(report({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'pv-')), rules })[0], /pull-odds/);
});
