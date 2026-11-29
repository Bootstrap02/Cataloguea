// CATALOGUEA RESULTS RECORDER, ONE RUN. You start it, it does one complete cycle, and it ends.
//   node results-run.js                       all four leagues (epl, laliga, seriea, champions)
//   node results-run.js --league epl,laliga   only some leagues
//   node results-run.js --headless            no browser window
//   node results-run.js --no-sync             no backend: uses and saves only the copy kept on this computer
//   node results-run.js --wipe                the morning wipe: deletes every stored result and tally in the backend (asks first), then stops
// One run: ask the backend for the tallies and the percentiles (while the browser opens BetKing), read each league's Results
// window, add the new rounds, judge the signals, send the new rounds and the tallies to the backend, print the verdict, end.
// Start it again within about 30 minutes: the Results window keeps only the last 10 rounds. It never bets, types or logs in.
process.env.AUTOMATION_MODE = 'betking-live';
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');
const { createBetKingLiveConfig } = require('./automation/betkingLiveConfig');
const { resolveLeagues } = require('./automation/observer/leagues');
const { createResultsWindow } = require('./automation/observer/resultsWindow');
const { createHttp } = require('./automation/observer/oddsTransfer');
const { runCycle } = require('./automation/observer/runCycle');
const { loadRules } = require('./automation/observer/signalCheck');
const { argValue, createLog, loadBackend, launchBrowser, listUrlFor } = require('./automation/observer/runtime');

async function main() {
  const argv = process.argv;
  const dir = path.join(__dirname, 'automation', 'artifacts', 'observer');
  fs.mkdirSync(dir, { recursive: true });
  const log = createLog(dir, 'results-run');
  const backend = loadBackend(__dirname, argv);
  const request = backend ? createHttp({ url: backend.url, key: backend.key }) : null;

  if (argv.includes('--wipe')) {
    if (!request) { console.error('No backend is set up (npm run laliga:sync-setup).'); process.exit(1); }
    const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await terminal.question('This deletes EVERY stored result and tally in the backend. Type YES to continue: ')).trim();
    terminal.close();
    if (answer !== 'YES') { console.log('Nothing was deleted.'); return; }
    const done = await request('DELETE', '/betking/results?confirm=yes');
    console.log(done.status === 200 ? `Wiped: ${done.body.weeksDeleted} stored rounds and ${done.body.talliesDeleted} tallies deleted.` : `The wipe failed (${done.status} ${done.body?.message || ''}).`);
    for (const file of fs.readdirSync(dir)) if (/^tally-.*\.json$/.test(file)) fs.rmSync(path.join(dir, file));   // the copies kept here are of the old day too
    return;
  }

  const config = createBetKingLiveConfig(process.env);
  const leagues = resolveLeagues(argValue(argv, '--league') || process.env.OBSERVER_LEAGUES);
  if (!leagues.length) { console.error('No such league. Use: epl, laliga, seriea, champions'); process.exit(1); }
  const headless = argv.includes('--headless') || process.env.OBSERVER_HEADLESS === 'yes';
  const rules = loadRules(path.join(__dirname, 'automation', 'observer', 'rules-of-engagement', 'rules.json'));
  if (!backend) log('No backend is set up (npm run laliga:sync-setup): this run uses only the copy kept on this computer, and there are no percentiles.');

  const evidenceDir = path.join(dir, 'evidence');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const saveEvidence = async (name, text) => { try { fs.writeFileSync(path.join(evidenceDir, `${name}.txt`), `${text}\n`); } catch (error) { /* evidence only */ } };
  const { context } = await launchBrowser({ config, account: (argValue(argv, '--account') || 'observer').replace(/[^a-z0-9_-]/gi, ''), headless });
  try {
    const page = context.pages()[0] || await context.newPage();
    const listUrl = listUrlFor(config);
    await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((error) => log(`  page load problem: ${error.message}`));
    await page.waitForTimeout(2500);
    const reader = createResultsWindow({ page, log, listUrl, evidence: saveEvidence });
    const readLeague = async (league) => {
      try { return (await reader.readCards(league)).cards; } catch (first) {
        log(`  [${league.key}] ${String(first.message).split('\n')[0]}; reloading the page and trying once more.`);
        await reader.reloadList();
        return (await reader.readCards(league)).cards;
      }
    };
    log(`Results run: ${leagues.map((league) => league.key).join(', ')}.`);
    await runCycle({ leagues, readLeague, request, dir, rules, log });
  } finally { await context.close().catch(() => {}); }
}

main().catch((error) => { console.error(`The run stopped: ${error.message}`); process.exit(1); });
