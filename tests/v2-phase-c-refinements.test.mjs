import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { executeFounderCommand } from "../server/v2/founder-service.mjs";
import { founderHubPage } from "../founder-hub-view.mjs";
import { commitOpportunity, policy as SW } from "../server/v2/phase-c-economics.mjs";
import { bestPath, harness } from "./support/origin-play.mjs";
import { seedWithRegimes } from "./support/phase-b-suite.mjs";
import { level, phaseCConfig, rollsFor } from "./support/phase-c-suite.mjs";

// Phase C refinements ratified by the founder (FD-C2 market-probability disclosure, FD-C8 supplier-risk disclosure),
// verified against the engine and the real service. Nothing here changes an approved number.
const SEED = seedWithRegimes([true, false, true, false, true]), START = 1_800_000_000_000;
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const OPEN = (choiceId) => ({ businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, choiceId });

/** One founder, one committed (unresolved) opportunity with the given hidden market and visible forecast. */
async function committed({ supplier = "scheduled", market = "normal", forecast = "normal", uid = "4900000001" } = {}) {
  const store = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  const h = harness({ store, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: START });
  await h.playRun(bestPath); await h.send("enter_hub");
  const run = (command, extra, now, opts = {}) => executeFounderCommand({ store, config: phaseCConfig, telegramUserId: uid, command, requestId: `r-${command}-${Math.random().toString(36).slice(2, 9)}`, now, levelProvider: level(5), ...opts, ...extra });
  const t = h.now + 1000;
  const opening = await run("business_open", OPEN(supplier), t);
  const snap = await run("market_commit", { policyVersion: 2 }, t + 1000, { marketRolls: () => rollsFor(market, forecast) });
  return { opening, snap, run, t: t + 1000 };
}
const normalise = (html) => html.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "UUID").replace(/F-[0-9A-F]{8}/g, "F-X").replace(/receipt [0-9a-f]{8}/g, "receipt X");

test("the market-intelligence disclosure is rendered verbatim and its numbers are exactly the engine's", async () => {
  const { snap } = await committed();
  const html = founderHubPage(snap, { name: "Ada" });
  const note = /<details class="fh-note"><summary>Market intelligence<\/summary><p>([^<]+)<\/p><\/details>/.exec(html);
  assert.ok(note, "the disclosure is present in the market panel");
  assert.equal(note[1], "Baseline market probabilities: weak 25%, normal 50%, strong 25%. Forecast accuracy: 70%; each incorrect signal has a 15% chance given the actual market. The actual market remains hidden until you settle or pause. Profit is not guaranteed.");
  // every (market roll, forecast roll) pair through the real engine: 10,000 outcomes
  const gate = { lastNumber: 0, lastResolvedAt: null, lastOperatedAts: [] };
  const marketCount = { weak: 0, normal: 0, strong: 0 }, given = { weak: {}, normal: {}, strong: {} };
  for (let m = 0; m < 100; m += 1) for (let f = 0; f < 100; f += 1) {
    const c = commitOpportunity({ founderId: "f-1", businessId: "b-1", existing: null, gate, now: START, marketRoll: m, forecastRoll: f });
    marketCount[c.market] += 1; given[c.market][c.forecast] = (given[c.market][c.forecast] ?? 0) + 1;
  }
  const pct = (n, of) => (100 * n) / of;
  assert.deepEqual([pct(marketCount.weak, 10000), pct(marketCount.normal, 10000), pct(marketCount.strong, 10000)], [25, 50, 25], "disclosed 25 / 50 / 25");
  for (const m of ["weak", "normal", "strong"]) {
    const total = marketCount[m];
    assert.equal(pct(given[m][m], total), 70, `forecast accuracy given ${m}`);
    for (const other of ["weak", "normal", "strong"].filter((x) => x !== m)) assert.equal(pct(given[m][other], total), 15, `each incorrect signal given ${m}`);
  }
});

test("no hidden market is disclosed before settlement: the page is identical whatever the actual market", async () => {
  const pages = [];
  for (const market of ["weak", "normal", "strong"]) {
    const { snap, opening } = await committed({ market, forecast: "normal", uid: "4900000002" });
    const body = JSON.stringify(snap);
    assert.ok(!/"market":"/.test(body), "no actual-market value in the response");
    assert.ok(!/"marketRoll"|"forecastRoll"|"demand"|"roll"/.test(body));
    assert.deepEqual(Object.keys(snap.hub.market.opportunity).sort(), ["canPause", "disclosure", "forecast", "number", "strategies", "version"]);
    const html = founderHubPage(snap, { name: "Ada" });
    const visible = text(html.replace(/<details class="fh-note">.*?<\/details>/gs, ""));
    assert.ok(!/turned out/i.test(visible) && !/ strong| weak/i.test(visible.replace(/Streetwear/g, "")), "no market word outside the disclosure and the forecast");
    pages.push(normalise(html));
    assert.ok(opening.hub.business);
  }
  assert.equal(pages[0], pages[1]); assert.equal(pages[1], pages[2]);
  // settlement reveals it, and only then
  const { run, t } = await committed({ market: "strong", forecast: "weak", uid: "4900000003" });
  const done = await run("market_resolve", { choiceId: "conservative", opportunityNumber: 1, policyVersion: 2 }, t);
  assert.equal(done.hub.market.history[0].market, "strong");
  assert.match(text(founderHubPage(done)), /The market turned out strong \(forecast weak\)/);
});

test("the supplier-risk disclosure is shown before the choice and matches the engine's economics", async () => {
  const store = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  const h = harness({ store, config: phaseCConfig, telegramUserId: "4900000004", seed: SEED, startAt: START });
  await h.playRun(bestPath); await h.send("enter_hub");
  const snap = await executeFounderCommand({ store, config: phaseCConfig, telegramUserId: "4900000004", command: "snapshot", now: h.now + 1000, levelProvider: level(5) });
  const options = snap.hub.openingOffer.supplierDecision.options;
  assert.deepEqual(options.map((o) => o.id), ["scheduled", "flexible"]);
  assert.equal(options[0].detail, "Recommended for new and low-capital founders. More protection in weak markets and higher expected returns for conservative and balanced plans under baseline conditions. Your choice is fixed in v2.1.");
  assert.equal(options[1].detail, "Higher downside risk in weak markets, with higher expected returns for the aggressive plan under baseline conditions. Not recommended for low-capital founders. Your choice is fixed in v2.1.");
  const rendered = text(founderHubPage(snap));
  assert.match(rendered, /Recommended for new and low-capital founders\./); assert.match(rendered, /Not recommended for low-capital founders\./);
  // the claims, checked against the approved arithmetic
  const w = { weak: 0.25, normal: 0.5, strong: 0.25 };
  const net = (supplier, plan, market) => {
    const o = SW.strategies[plan], units = Math.min(o.stock, o[supplier][SW.market.indexOf(market)], SW.capacity);
    return units * o.priceG - (o.stock * o.unitCostG + o.overheadG);
  };
  const expected = (supplier, plan) => SW.market.reduce((s, m) => s + w[m] * net(supplier, plan, m), 0);
  for (const plan of ["conservative", "balanced", "aggressive"]) assert.ok(net("scheduled", plan, "weak") > net("flexible", plan, "weak"), `${plan}: more protection in weak markets with the scheduled supplier`);
  assert.deepEqual(["conservative", "balanced", "aggressive"].map((p) => expected("scheduled", p)), [10, 18, 15.75]);
  assert.deepEqual(["conservative", "balanced", "aggressive"].map((p) => expected("flexible", p)), [4.5, 12, 23]);
  assert.ok(expected("scheduled", "conservative") > expected("flexible", "conservative") && expected("scheduled", "balanced") > expected("flexible", "balanced"));
  assert.ok(expected("flexible", "aggressive") > expected("scheduled", "aggressive"));
});

test("the outstanding flexible-supplier insolvency finding is recorded exactly as measured, and no approved economics changed", async () => {
  const sim = JSON.parse(await readFile(new URL("../docs/operation-capital/evidence/phase-c-simulation.json", import.meta.url), "utf8"));
  const cell = (key) => sim.cells[key].insolvencyEverBelow100Pct;
  assert.equal(cell("baseline|scheduled|minimum|conservative"), 0);
  assert.equal(cell("baseline|flexible|minimum|conservative"), 7.58, "above the 5% target");
  assert.equal(cell("baseline|flexible|minimum|adaptive"), 12.23, "above the 5% target");
  assert.ok(cell("baseline|flexible|minimum|conservative") > 5 && cell("baseline|flexible|minimum|adaptive") > 5);
  // the approved numbers are unchanged
  assert.deepEqual([SW.setupCostG, SW.minimumOperatingReserveG, SW.entryCapitalG, SW.minimumLevel, SW.capacity, SW.cooldownMs, SW.maxCompletedCycles, SW.windowMs, SW.minimumRiskBalanceG],
    [500, 250, 750, 5, 10, 6 * 3600000, 2, 24 * 3600000, 100]);
  assert.deepEqual(Object.entries(SW.strategies).map(([id, o]) => [id, o.stock * o.unitCostG + o.overheadG]), [["conservative", 100], ["balanced", 150], ["aggressive", 180]]);
});
