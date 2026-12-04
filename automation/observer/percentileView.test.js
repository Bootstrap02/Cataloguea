const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { report } = require('./percentileView');
const rules = JSON.parse(fs.readFileSync(path.join(__dirname, 'rules-of-engagement', 'rules.json'), 'utf8'));

test('the viewer lists every team\'s HT/FT 1X percentile with the seasons it needs, writes a CSV, and can show one team', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-'));
  fs.writeFileSync(path.join(dir, 'percentiles.json'), JSON.stringify({ pulledAt: 'now', leagues: { epl: { cycleId: 'c1', completedAt: 'x', percentiles: { ARS: { HTFT_1X: 12.3 }, LIV: { HTFT_1X: 80 }, EVE: { HTFT_1X: 19.9 } } } } }));
  const text = report({ dir, rules }).join('\n');
  assert.match(text, /3 teams/);
  assert.match(text, /ARS\s+Arsenal\s+12.3\s+below 20\s+-> 2 seasons/);
  assert.match(text, /LIV\s+Liverpool\s+80\s+20 and above\s+-> 3 seasons/);
  assert.match(text, /2 of 3 teams are below 20/);
  const csv = fs.readFileSync(path.join(dir, 'percentiles.csv'), 'utf8');
  assert.match(csv, /^league,team,team_name,percentile,seasons_needed/);
  assert.match(csv, /epl,LIV,"Liverpool",80,3/);
  const one = report({ dir, rules, team: 'liv' }).join('\n');
  assert.match(one, /Liverpool/);
  assert.doesNotMatch(one, /Arsenal/);
  assert.match(report({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'pv-')), rules })[0], /pull-odds/);
});
