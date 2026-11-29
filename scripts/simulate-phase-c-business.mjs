#!/usr/bin/env node
// Operation Capital Phase C: reproducible Streetwear & Resale simulations on the INTEGRATED economic engine.
// Every outcome is produced by the same functions the founder service calls (commitOpportunity, settleOpportunity,
// opportunityGate/gateStatus, openingDecision, milestoneIntent). Strategies see only what a player sees: the forecast,
// their balance, their supplier and the plan costs. No approved D3/D4 number is changed here.
//
//   node scripts/simulate-phase-c-business.mjs [--founders 10000] [--days 30] [--seed 20261129] [--service-check 12]
//
// ASSUMPTIONS (simulation inputs, NOT product policy): founders act as soon as an opportunity opens; "recession" is a
// stress distribution (weak 50 / normal 40 / strong 10) fed through the unchanged engine; "typical" opening capital is
// 1,360 G, the Phase B median-path mean (docs/operation-capital/evidence/paired-analysis.json); synthetic founders are not players.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { policy as SW, openingDecision, gateStatus, commitOpportunity, settleOpportunity, publicOpportunity, milestoneIntent, health } from "../server/v2/phase-c-economics.mjs";

const HOUR = 3_600_000, T0 = 1_800_000_000_000, ACTION_MS = 60_000, MAX_OPPORTUNITIES = 400;
const PLANS = ["conservative", "balanced", "aggressive"];
const planCost = (id) => SW.strategies[id].stock * SW.strategies[id].unitCostG + SW.strategies[id].overheadG;
const affordable = (id, balance) => balance >= Math.max(SW.minimumRiskBalanceG, planCost(id));
const unitsFor = (id, supplier, market) => Math.min(SW.strategies[id].stock, SW.strategies[id][supplier][SW.market.indexOf(market)], SW.capacity);
const netFor = (id, supplier, market) => unitsFor(id, supplier, market) * SW.strategies[id].priceG - planCost(id);
const largestAffordable = (balance, from) => PLANS.slice(0, from + 1).reverse().find((id) => affordable(id, balance)) ?? "pause";

/** Strategies use only player-visible information. */
export const STRATEGIES = Object.freeze({
  conservative: ({ balance }) => (affordable("conservative", balance) ? "conservative" : "pause"),
  aggressive: ({ balance }) => largestAffordable(balance, 2),
  adaptive: ({ balance, forecast }) => largestAffordable(balance, { weak: 0, normal: 1, strong: 2 }[forecast]),
  "adaptive-pause-weak": ({ balance, forecast }) => (forecast === "weak" ? "pause" : largestAffordable(balance, { normal: 1, strong: 2 }[forecast])),
  "protected-250": ({ balance, supplier }) => PLANS.slice().reverse().find((id) => affordable(id, balance) && balance + netFor(id, supplier, "weak") >= 250) ?? "pause",
  "protected-100": ({ balance, supplier }) => PLANS.slice().reverse().find((id) => affordable(id, balance) && balance + netFor(id, supplier, "weak") >= 100) ?? "pause",
  // Used only to size the FD-C1 question: wait for a strong forecast, then commit fully.
  "forecast-shopping": ({ balance, forecast, pausesInRow }) => (forecast !== "strong" && pausesInRow < 8 ? "pause" : largestAffordable(balance, 2))
});

const MARKET_BANDS = [[0, 25], [25, 75], [75, 100]];
export const REGIMES = Object.freeze({ baseline: [25, 50, 25], recession: [50, 40, 10] });

function mix(seed, founder, opportunity, salt) {
  let h = (seed + Math.imul(salt + 1, 0x9e3779b1) ^ Math.imul(founder + 1, 0x85ebca6b) ^ Math.imul(opportunity + 1, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Paired by (founder, opportunity number): every strategy sees the same dice for the same opportunity. */
export function rollsFor(seed, founder, opportunity, regime) {
  const weights = REGIMES[regime]; const u = mix(seed, founder, opportunity, 0);
  const index = u * 100 < weights[0] ? 0 : u * 100 < weights[0] + weights[1] ? 1 : 2;
  const [lo, hi] = MARKET_BANDS[index];
  return [lo + Math.floor(mix(seed, founder, opportunity, 2) * (hi - lo)), Math.floor(mix(seed, founder, opportunity, 1) * 100)];
}

export function runFounderPure({ seed, founder, regime, supplier, capitalG, strategy, days, pauseStartsCooldown = true }) {
  // A strategy is a name from STRATEGIES or (GwapEconometrics) a function of the same player-visible view.
  const decide = typeof strategy === "function" ? strategy : STRATEGIES[strategy];
  const opening = openingDecision({ graduated: true, level: 5, balanceG: capitalG, existingBusiness: false, supplier });
  let balance = opening.balanceAfterG, now = T0, state = { lastNumber: 0, lastResolvedAt: null, lastOperatedAts: [] }, pausesInRow = 0;
  const end = T0 + days * 24 * HOUR;
  const m = { operated: 0, paused: 0, blocked: 0, costG: 0, revenueG: 0, minBalance: balance, belowRisk: balance < 100, depleted: balance === 0, firstProfitOperated: null, firstProfitOpportunity: null, hoursToFirstProfit: null, openedOn: capitalG };
  for (let n = 0; n < MAX_OPPORTUNITIES; n += 1) {
    let status = gateStatus(state, now, { pauseStartsCooldown });
    if (!status.open) { now = status.availableAt; status = gateStatus(state, now, { pauseStartsCooldown }); }
    if (now >= end) break;
    const [marketRoll, forecastRoll] = rollsFor(seed, founder, state.lastNumber + 1, regime);
    const commitment = commitOpportunity({ founderId: "f", businessId: "b", gate: state, gateOptions: { pauseStartsCooldown }, existing: null, now, marketRoll, forecastRoll });
    const view = publicOpportunity(commitment);
    const choiceId = decide({ balance, forecast: view.forecast, supplier, pausesInRow, seed, founder, opportunity: commitment.number });
    if (choiceId === "pause" && !PLANS.some((id) => affordable(id, balance))) m.blocked += 1;
    const outcome = settleOpportunity({
      founderId: "f", businessId: "b", businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, supplier, capacity: SW.capacity,
      balanceG: balance, gate: state, gateOptions: { pauseStartsCooldown }, commitment, number: commitment.number, version: SW.version, choiceId, now
    });
    state = { lastNumber: outcome.number, lastResolvedAt: outcome.at, lastOperatedAts: outcome.kind === "operated" ? [outcome.at, ...state.lastOperatedAts].slice(0, 2) : state.lastOperatedAts };
    if (outcome.kind === "paused") { m.paused += 1; pausesInRow += 1; } else {
      pausesInRow = 0; m.operated += 1; m.costG += outcome.costG; m.revenueG += outcome.revenueG;
      const intent = milestoneIntent({ founderId: "f", businessId: "b", kind: "v2_first_positive_cashflow_cycle", sourceId: "s", netG: outcome.netG, priorProfitable: m.firstProfitOperated !== null });
      if (intent) { m.firstProfitOperated = m.operated; m.firstProfitOpportunity = outcome.number; m.hoursToFirstProfit = (outcome.at - T0) / HOUR; }
    }
    balance = outcome.balanceAfterG;
    m.minBalance = Math.min(m.minBalance, balance); m.belowRisk ||= balance < 100; m.depleted ||= balance === 0;
    now = outcome.at + ACTION_MS;
  }
  return { ...m, endBalance: balance, health: health(balance), netG: balance - opening.balanceAfterG };
}

const pct = (n, d) => +((100 * n) / d).toFixed(2);
const quantile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
function summarize(rows, { capitalG }) {
  const n = rows.length, sorted = (key) => rows.map((r) => r[key]).sort((a, b) => a - b), end = sorted("endBalance"), net = sorted("netG");
  const sum = (key) => rows.reduce((s, r) => s + r[key], 0);
  const profit5 = rows.filter((r) => r.firstProfitOperated !== null && r.firstProfitOperated <= 5).length;
  const profitAny = rows.filter((r) => r.firstProfitOperated !== null).length;
  const hours = rows.map((r) => r.hoursToFirstProfit).filter((h) => h !== null).sort((a, b) => a - b);
  return {
    founders: n,
    firstProfitWithin5OperatedPct: pct(profit5, n), firstProfitWithin30DaysPct: pct(profitAny, n), medianHoursToFirstProfit: hours.length ? quantile(hours, 0.5) : null,
    insolvencyEverBelow100Pct: pct(rows.filter((r) => r.belowRisk).length, n), insolvencyAtDay30Pct: pct(rows.filter((r) => r.endBalance < 100).length, n), depletedEverPct: pct(rows.filter((r) => r.depleted).length, n),
    endBalance: { min: end[0], p10: quantile(end, 0.1), p50: quantile(end, 0.5), p90: quantile(end, 0.9), max: end.at(-1), mean: +(sum("endBalance") / n).toFixed(2) },
    netOperatingG: { p10: quantile(net, 0.1), p50: quantile(net, 0.5), p90: quantile(net, 0.9), mean: +(sum("netG") / n).toFixed(2) },
    shareEndingAboveOpeningPct: pct(rows.filter((r) => r.netG > 0).length, n),
    meanOperated: +(sum("operated") / n).toFixed(2), meanPaused: +(sum("paused") / n).toFixed(2), meanBlockedPauses: +(sum("blocked") / n).toFixed(2),
    // Currency flows per founder (G): setup is a sink, operating cost is a sink, sales revenue is the only source.
    flowsPerFounderG: { setupSink: SW.setupCostG, operatingCostSink: +(sum("costG") / n).toFixed(2), salesRevenueSource: +(sum("revenueG") / n).toFixed(2), netIssuedByOperations: +((sum("revenueG") - sum("costG")) / n).toFixed(2) },
    capitalAfterOpeningG: capitalG - SW.setupCostG
  };
}

export const SCENARIOS = Object.freeze({
  regimes: Object.keys(REGIMES), suppliers: ["scheduled", "flexible"],
  capital: { minimum: SW.entryCapitalG, typical: 1360 }, strategies: Object.keys(STRATEGIES)
});

export function simulate({ founders = 10000, days = 30, seed = 20261129, pauseStartsCooldown = true, strategies = Object.keys(STRATEGIES) } = {}) {
  const cells = {};
  for (const regime of SCENARIOS.regimes) for (const supplier of SCENARIOS.suppliers) for (const [capitalName, capitalG] of Object.entries(SCENARIOS.capital)) for (const strategy of strategies) {
    const rows = [];
    for (let f = 0; f < founders; f += 1) rows.push(runFounderPure({ seed, founder: f, regime, supplier, capitalG, strategy, days, pauseStartsCooldown }));
    cells[`${regime}|${supplier}|${capitalName}|${strategy}`] = { regime, supplier, capital: capitalName, strategy, ...summarize(rows, { capitalG }) };
  }
  return cells;
}

/** Exact per-opportunity economics straight from the engine, for the report's reference table. */
export function referenceTable() {
  const out = {};
  for (const supplier of SCENARIOS.suppliers) for (const id of PLANS) {
    const nets = SW.market.map((market) => netFor(id, supplier, market));
    const weights = [25, 50, 25];
    out[`${supplier}|${id}`] = { costG: planCost(id), netByMarket: Object.fromEntries(SW.market.map((m, i) => [m, nets[i]])), expectedNetG: +(nets.reduce((s, v, i) => s + v * weights[i], 0) / 100).toFixed(2), unitsByMarket: Object.fromEntries(SW.market.map((m) => [m, unitsFor(id, supplier, m)])) };
  }
  return out;
}

/** FD-C1 evidence: the same dice and strategies under both pause interpretations. */
export function pauseInterpretationStudy({ founders = 5000, days = 30, seed = 20261129 } = {}) {
  const study = {};
  for (const strategy of ["adaptive-pause-weak", "forecast-shopping", "adaptive"]) for (const [name, pauseStartsCooldown] of [["A_pause_starts_wait", true], ["B_pause_free_no_wait", false]]) {
    const rows = []; for (let f = 0; f < founders; f += 1) rows.push(runFounderPure({ seed, founder: f, regime: "baseline", supplier: "scheduled", capitalG: SCENARIOS.capital.typical, strategy, days, pauseStartsCooldown }));
    const s = summarize(rows, { capitalG: SCENARIOS.capital.typical });
    study[`${strategy}|${name}`] = { meanNetOperatingG: s.netOperatingG.mean, p10: s.netOperatingG.p10, p90: s.netOperatingG.p90, meanOperated: s.meanOperated, meanPaused: s.meanPaused, insolvencyAtDay30Pct: s.insolvencyAtDay30Pct };
  }
  return study;
}

// ------------------------------------------------------------------------------------------------------------------
// Service-level differential: the same dice and decisions run through the REAL founder service and an in-memory store.
// ------------------------------------------------------------------------------------------------------------------
export async function runFounderThroughService({ seed, founder, regime, supplier, capitalG, strategy, days }) {
  const [{ createMemoryFounderStore }, { executeFounderCommand }, { harness }, suite, { seedWithRegimes }] = await Promise.all([
    import("../tests/support/memory-founder-store.mjs"), import("../server/v2/founder-service.mjs"), import("../tests/support/origin-play.mjs"),
    import("../tests/support/phase-c-suite.mjs"), import("../tests/support/phase-b-suite.mjs")
  ]);
  const store = createMemoryFounderStore({ commandBudget: { limit: 1e9, windowSeconds: 60 } });
  const uid = String(4400000000 + founder);
  const h = harness({ store, config: suite.phaseCConfig, telegramUserId: uid, seed: seedWithRegimes([true, false, true, false, true]), startAt: T0 - 1000 * HOUR });
  await h.playRun(suite.pickerForScore(capitalG)); await h.send("enter_hub");
  let n = 0;
  const call = (command, extra, now, rolls) => executeFounderCommand({ store, config: suite.phaseCConfig, telegramUserId: uid, command, requestId: `sim-${++n}`, now, levelProvider: async () => 5, marketRolls: () => rolls, ...extra });
  let snap = await call("business_open", { businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, choiceId: supplier }, T0 - 1);
  const decide = STRATEGIES[strategy], end = T0 + days * 24 * HOUR;
  let now = T0, pausesInRow = 0, operated = 0, paused = 0, firstProfit = null, belowRisk = snap.capital.balanceG < 100;
  for (let i = 0; i < MAX_OPPORTUNITIES; i += 1) {
    const gate = snap.hub.market.gate;
    if (!gate.open) now = gate.availableAt;
    if (now >= end) break;
    const number = i + 1;                                  // opportunity numbers are sequential and the snapshot history is capped, so count locally
    const rolls = rollsFor(seed, founder, number, regime);
    snap = await call("market_commit", { policyVersion: SW.version }, now, rolls);
    const open = snap.hub.market.opportunity;
    assert.equal(open.number, number, "the service numbers opportunities exactly as the engine does");
    const choiceId = decide({ balance: snap.capital.balanceG, forecast: open.forecast, supplier, pausesInRow });
    snap = await call("market_resolve", { choiceId, opportunityNumber: open.number, policyVersion: SW.version }, now);
    const row = snap.hub.market.history[0];
    if (row.kind === "paused") { paused += 1; pausesInRow += 1; } else { operated += 1; pausesInRow = 0; if (firstProfit === null && row.netG > 0) firstProfit = operated; }
    belowRisk ||= snap.capital.balanceG < 100;
    now += ACTION_MS;
  }
  return { operated, paused, endBalance: snap.capital.balanceG, firstProfitOperated: firstProfit, belowRisk };
}

export async function serviceDifferential({ perCell = 12, days = 30, seed = 20261129 } = {}) {
  let compared = 0;
  for (const strategy of Object.keys(STRATEGIES)) for (const supplier of SCENARIOS.suppliers) for (const [, capitalG] of Object.entries(SCENARIOS.capital)) for (const regime of SCENARIOS.regimes) {
    for (let f = 0; f < perCell; f += 1) {
      const pure = runFounderPure({ seed, founder: f, regime, supplier, capitalG, strategy, days });
      const real = await runFounderThroughService({ seed, founder: f, regime, supplier, capitalG, strategy, days });
      assert.deepEqual({ operated: real.operated, paused: real.paused, endBalance: real.endBalance, firstProfitOperated: real.firstProfitOperated, belowRisk: real.belowRisk },
        { operated: pure.operated, paused: pure.paused, endBalance: pure.endBalance, firstProfitOperated: pure.firstProfitOperated, belowRisk: pure.belowRisk }, `${strategy}|${supplier}|${capitalG}|${regime}|${f}`);
      compared += 1;
    }
  }
  return compared;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => { const i = process.argv.indexOf("--" + name); return i > 0 ? Number(process.argv[i + 1]) : fallback; };
  const founders = arg("founders", 10000), days = arg("days", 30), seed = arg("seed", 20261129), check = arg("service-check", 12);
  // The differential runs first so a disagreement between the engine and the service fails fast, before the long run.
  const differential = check > 0 ? await serviceDifferential({ perCell: check, days, seed }) : 0;
  const result = {
    baseline: "bfbf5fc9d7942857df5d626012fe4f37b6e202b9", engine: "server/v2/phase-c-economics.mjs (the module the founder service imports)",
    parameters: { foundersPerCell: founders, days, seed, scenarios: SCENARIOS, pauseDefault: "A: a pause starts the six-hour wait (policy.pauseStartsCooldown = true)" },
    assumptions: ["Founders act as soon as an opportunity opens (maximum cadence).", "Recession = weak 50 / normal 40 / strong 10 fed through the unchanged engine; forecast accuracy unchanged. Simulation stress only.", "Typical opening capital 1,360 G = Phase B median-path mean.", "Strategies see forecast, balance, supplier and plan costs only.", "Synthetic founders; not players; not beta telemetry."],
    referenceEconomics: referenceTable(),
    cells: simulate({ founders, days, seed }),
    pauseInterpretation: pauseInterpretationStudy({ founders: Math.min(founders, 5000), days, seed })
  };
  if (check > 0) result.serviceDifferential = { foundersComparedThroughRealService: differential, outcome: "identical operated/paused counts, ending balance, first-profit attempt and risk-floor breaches for every compared founder" };
  console.log(JSON.stringify(result, null, 2));
}
