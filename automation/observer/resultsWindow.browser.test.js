// Runs the REAL Results-window code in a real browser against a stand-in of the BetKing page (three layouts that broke the
// first version). Skipped when no browser can be started here (set PLAYWRIGHT_DRIVER to a playwright-core folder to force one).
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveLeagues } = require('./leagues');
const { createResultsWindow } = require('./resultsWindow');
const { build } = require('./mockBetKingPage');

function loadPlaywright() {
  try { return require(process.env.PLAYWRIGHT_DRIVER || 'playwright'); } catch (error) { return null; }
}

const layouts = { 'the window alone': {}, 'a Standings/Results menu also on the page': { inlineNav: true }, 'the window header outside its tabs': { headerOutside: true }, 'cards that appear 4 seconds after the window opens': { delayMs: 4000 }, 'BetKing first answering "issue loading data"': { errorUntilRefresh: true }, 'a page that only loads data for real mouse clicks, with the mouse blocked for the first 2.5 seconds': { strictClicks: true }, 'a closed copy of the window kept off-screen in the page': { ghostWindow: true } };

for (const [name, options] of Object.entries(layouts)) {
  test(`all four leagues read from a page with ${name}`, async (t) => {
    const playwright = loadPlaywright();
    let browser = null;
    try { browser = playwright ? await playwright.chromium.launch() : null; } catch (error) { browser = null; }
    if (!browser) return t.skip('no browser available here');
    try {
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
      await page.setContent(build(options));
      const reader = createResultsWindow({ page, listUrl: 'about:blank' });
      for (const league of resolveLeagues('epl,laliga,seriea,champions')) {
        const { cards } = await reader.readCards(league);
        assert.equal(cards.filter((card) => card.complete).length, 10, league.key);
        assert.equal(cards[0].rows.length, league.perRound, `${league.key} rows per round`);
      }
    } finally { await browser.close(); }
  });
}
