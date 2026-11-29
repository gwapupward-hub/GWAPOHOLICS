#!/usr/bin/env node
// GwapEconometrics G1 — seeded Monte Carlo foundation on the ACTUAL canonical engines (Phase C business engine via
// runFounderPure; Origin quest engine via gwap-econometrics-origin.mjs). Offline, synthetic, read-only: no API, database,
// award, telemetry or policy change. Synthetic founders are model outputs, never player observations.
//
//   node scripts/gwap-econometrics-g1.mjs [--founders 100000] [--seed 20261129] [--days 30] [--out file.json]
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { runFounderPure, STRATEGIES } from "./simulate-phase-c-business.mjs";
import { policy as SW } from "../server/v2/phase-c-economics.mjs";
import { XP_POLICY_VERSION, levelFromXp, xpThreshold } from "../server/v2-xp-policy.mjs";
import { REGIME_POLICY_VERSION } from "../server/v2/origin-regime-policy.mjs";
import { insolvencyPosterior } from "./gwap-econometrics-bayes.mjs";
import { originRun, xorshift32, ORIGIN_STRATEGIES, regimeExtremes } from "./gwap-econometrics-origin.mjs";

const PLANS = ["conservative", "balanced", "aggressive"];
const cost = (id) => SW.strategies[id].stock * SW.strategies[id].unitCostG + SW.strategies[id].overheadG;
const affordable = (id, balance) => balance >= Math.max(SW.minimumRiskBalanceG, cost(id));
/** Deterministic unit hash, paired by (seed, founder, opportunity). */
export function unit(seed, founder, opportunity, salt) {
  let h = (seed ^ Math.imul(salt + 7, 0x27d4eb2d) ^ Math.imul(founder + 1, 0x165667b1) ^ Math.imul(opportunity + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/**
 * Business strategies. The first three and forecast-shopping are the Phase C engine's; the two below are SYNTHETIC
 * ASSUMPTIONS for this study, not modelled players: "novice" picks uniformly among the pause and every affordable plan,
 * ignoring the forecast; "distress-seeking" deliberately buys the largest plan into weak forecasts and pauses otherwise,
 * to manufacture losses (the adversarial pattern a recovery reward could invite).
 */
export const G1_STRATEGIES = Object.freeze({
  conservative: "conservative", adaptive: "adaptive", aggressive: "aggressive",
  novice: ({ balance, seed, founder, opportunity }) => { const options = ["pause", ...PLANS.filter((id) => affordable(id, balance))]; return options[Math.floor(unit(seed, founder, opportunity, 1) * options.length)]; },
  "adversarial-forecast-shopping": "forecast-shopping",
  "adversarial-distress-seeking": ({ balance, forecast }) => (forecast === "weak" ? (PLANS.slice().reverse().find((id) => affordable(id, balance)) ?? "pause") : "pause")
});
const strategyFn = (s) => (typeof s === "string" ? STRATEGIES[s] ?? s : s);

const sortedQ = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
const round = (x, d = 4) => +x.toFixed(d);

export function businessCell({ supplier, strategy, capitalG, founders, seed, days }) {
  const fn = strategyFn(G1_STRATEGIES[strategy]);
  const end = new Int32Array(founders), firstProfitAt = new Int16Array(founders).fill(-1);
  let insolvent = 0, depleted = 0, below100AtEnd = 0, endAboveOpening = 0, revenue = 0, opCost = 0, operated = 0, paused = 0, l6 = 0, l6Below100 = 0, l5AboveOpening = 0;
  for (let f = 0; f < founders; f++) {
    const r = runFounderPure({ seed, founder: f, regime: "baseline", supplier, capitalG, strategy: fn, days });
    if (!Number.isSafeInteger(r.endBalance) || r.endBalance < 0) throw new Error("capital invariant violated");
    if (r.revenueG - r.costG !== r.netG) throw new Error("flow identity violated");
    end[f] = r.endBalance;
    insolvent += r.belowRisk; depleted += r.depleted; below100AtEnd += r.endBalance < 100; endAboveOpening += r.netG > 0;
    revenue += r.revenueG; opCost += r.costG; operated += r.operated; paused += r.paused;
    if (r.firstProfitOperated !== null) { firstProfitAt[f] = r.firstProfitOperated; l6 += 1; l6Below100 += r.endBalance < 100; }
    else if (r.endBalance >= capitalG - SW.setupCostG) l5AboveOpening += 1;
  }
  const e = Array.from(end).sort((a, b) => a - b);
  const fp = Array.from(firstProfitAt).filter((x) => x >= 0).sort((a, b) => a - b);
  const hist = {}; for (const x of fp) { const k = x >= 10 ? "10+" : String(x); hist[k] = (hist[k] ?? 0) + 1; }
  return {
    supplier, strategy, openingCapitalG: capitalG, founders, regime: "baseline", days,
    insolvency: { everBelow100: insolvent, rate: round(insolvent / founders), targetMet: insolvent / founders < 0.05, bayes: insolvencyPosterior(insolvent, founders) },
    depletedEver: depleted, below100AtDay: below100AtEnd,
    capitalAtDay: { p1: sortedQ(e, 0.01), p5: sortedQ(e, 0.05), p10: sortedQ(e, 0.1), p25: sortedQ(e, 0.25), median: sortedQ(e, 0.5), p75: sortedQ(e, 0.75), p90: sortedQ(e, 0.9), p95: sortedQ(e, 0.95), p99: sortedQ(e, 0.99), mean: round(e.reduce((s, x) => s + x, 0) / founders, 2) },
    firstProfitableCycle: { reached: fp.length, share: round(fp.length / founders), medianOperatedCycle: fp.length ? sortedQ(fp, 0.5) : null, histogramByOperatedCycle: hist },
    flowsTotalG: { setupSink: founders * SW.setupCostG, operatingCostSink: opCost, salesRevenueSource: revenue, netIssuedByOperations: revenue - opCost },
    viability: { shareEndingAboveOpening: round(endAboveOpening / founders), meanNetG: round((revenue - opCost) / founders, 2), meanOperated: round(operated / founders, 2), meanPaused: round(paused / founders, 2) },
    xpCapitalDivergence: { reachedLevel6: l6, level6WithCapitalBelow100: l6Below100, level5WithoutProfitButCapitalAtOrAboveOpening: l5AboveOpening }
  };
}

export function originCohorts({ runs, seed }) {
  const next = xorshift32(seed);
  const best = Object.fromEntries(ORIGIN_STRATEGIES.map((k) => [k, { first: [], best3: [], best10: [] }]));
  for (let i = 0; i < runs; i++) {
    const rs = Array.from({ length: 10 }, () => originRun(next));
    for (const k of ORIGIN_STRATEGIES) {
      const scores = rs.map((r) => r[k]);
      best[k].first.push(scores[0]); best[k].best3.push(Math.max(...scores.slice(0, 3))); best[k].best10.push(Math.max(...scores));
    }
  }
  const summarize = (xs) => { const s = xs.slice().sort((a, b) => a - b), n = s.length, at = s.filter((x) => x >= SW.entryCapitalG).length;
    return { n, median: sortedQ(s, 0.5), p10: sortedQ(s, 0.1), p90: sortedQ(s, 0.9), mean: round(s.reduce((a, b) => a + b, 0) / n, 2), atOrAboveEntry: at, shareAtOrAboveEntry: round(at / n), level5BelowEntry: n - at, zeroCapital: s.filter((x) => x === 0).length }; };
  return Object.fromEntries(ORIGIN_STRATEGIES.map((k) => [k, { firstRun: summarize(best[k].first), bestOf3: summarize(best[k].best3), bestOf10: summarize(best[k].best10) }]));
}

export function levelReachability() {
  const awards = [75, 75, 75, 75, 75, 400, 200, 100];
  const totals = awards.reduce((acc, a, i) => [...acc, acc[i] + a], [0]);
  return { approvedAwardsXp: awards, cumulativeTotals: totals, levels: totals.map(levelFromXp), maxXp: 1075, maxLevel: levelFromXp(1075),
    unreachableUnderCurrentAwards: [7, 8, 9, 10].map((l) => ({ level: l, thresholdXp: xpThreshold(l), shortfallXp: xpThreshold(l) - 1075 })),
    withApprovedIntroductoryStoryCeiling: { maxXp: 1450, maxLevel: levelFromXp(1450), note: "Story is approved as policy but not implemented; it awards nothing in this repository." } };
}

function sourceCommit() {
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain", "--", "scripts", "server", "cases.mjs", "game-core.mjs"], { encoding: "utf8" }).trim() !== "";
    return { sha, dirtyEngineOrScripts: dirty };
  } catch { return { sha: null, dirtyEngineOrScripts: null }; }
}

export function runG1({ founders = 100000, seed = 20261129, days = 30, originRuns = 100000, originSeed = 20261129 } = {}) {
  if (!Number.isSafeInteger(founders) || founders < 1 || founders > 100000) throw new RangeError("founders must be 1..100000");
  const started = Date.now(), cells = [];
  for (const supplier of ["scheduled", "flexible"]) for (const capitalG of [SW.entryCapitalG, 1360]) for (const strategy of Object.keys(G1_STRATEGIES)) {
    cells.push(businessCell({ supplier, strategy, capitalG, founders, seed, days }));
  }
  const results = {
    kind: "synthetic-model-output-not-player-telemetry",
    engine: { businessPolicyVersion: SW.version, templateVersion: SW.templateVersion, businessTypeId: SW.businessTypeId, xpPolicyVersion: XP_POLICY_VERSION, originPolicyVersion: REGIME_POLICY_VERSION },
    parameters: { foundersPerCell: founders, seed, days, regime: "baseline (25/50/25), forecast accuracy 70%", openingCapitalG: [SW.entryCapitalG, 1360], originRunsPerStrategy: originRuns, originSeed },
    assumptions: [
      "Founders act as soon as an opportunity opens (maximum cadence).",
      "1,360 G is the Phase B median-path mean, used as a 'typical' opening capital.",
      "novice and adversarial-distress-seeking are synthetic strategies defined in this script, not observed behaviour.",
      "Business cells start at Level 5 with 975 XP (775 Origin + 200 opening); a first profitable operation adds 100 XP (Level 6).",
      "Paired random numbers: every strategy and capital level in a cell family sees the same markets, so cross-cell differences are dependent comparisons."
    ],
    cells, origin: originCohorts({ runs: originRuns, seed: originSeed }), originRegimeExtremes: regimeExtremes(), levelReachability: levelReachability(),
    targets: { insolvencyBelow: 0.05, monitorBand: [0.05, 0.08], reviewAbove: 0.08, note: "OC-D-002: the <5% target and the regression gate are separate; a synthetic miss is a target miss, never an acceptance." }
  };
  const runHash = createHash("sha256").update(JSON.stringify(results)).digest("hex");
  return { ...results, runHash, source: sourceCommit(), runtimeSeconds: Math.round((Date.now() - started) / 1000) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), get = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const out = runG1({ founders: Number(get("--founders", 100000)), seed: Number(get("--seed", 20261129)), days: Number(get("--days", 30)), originRuns: Number(get("--origin-runs", 100000)) });
  const file = get("--out", null);
  if (file) writeFileSync(file, JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
