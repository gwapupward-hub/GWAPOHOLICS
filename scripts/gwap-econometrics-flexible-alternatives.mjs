#!/usr/bin/env node
// EA-02C: alternatives to the Flexible-supplier 750 G target miss (CE-7) that KEEP the approved 750 G entry and change no
// economic parameter. Every alternative is a player-visible decision rule (education or guidance) or a supplier choice,
// evaluated on the unchanged engine with the same seed and founder pairing as the Sprint 02 sweep (founder i sees the
// same markets in every cell), at 750 G, against the Flexible + Adaptive baseline. Offline and synthetic. Also sizes
// CE-13 (pre-business Comeback reached by a deliberately failed first Origin run) on the actual Origin model.
//   node scripts/gwap-econometrics-flexible-alternatives.mjs [--founders 100000] [--out file.json]
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { runFounderPure } from "./simulate-phase-c-business.mjs";
import { policy } from "../server/v2/phase-c-economics.mjs";
import { pairedRegression } from "./gwap-econometrics-paired-risk.mjs";
import { betaPosterior } from "./gwap-econometrics-bayes.mjs";
import { exactMcNemar } from "./gwap-econometrics-threshold-refinement.mjs";
import { ORIGIN_STRATEGIES, originRun, regimeExtremes, xorshift32 } from "./gwap-econometrics-origin.mjs";

/** [id, supplier, strategy, what it represents]. All at the approved 750 G entry. */
export const ALTERNATIVES = Object.freeze([
  ["A0-baseline-flexible-adaptive", "flexible", "adaptive", "Status quo: Flexible, plan size follows the forecast (responsible baseline)"],
  ["A0-flexible-conservative", "flexible", "conservative", "Status quo: Flexible, always the conservative plan"],
  ["A1-guidance-scheduled-adaptive", "scheduled", "adaptive", "Supplier guidance followed: Scheduled (already recommended in the opening disclosure)"],
  ["A1-guidance-scheduled-conservative", "scheduled", "conservative", "Supplier guidance followed: Scheduled, conservative plan"],
  ["A2-education-pause-weak", "flexible", "adaptive-pause-weak", "Education: Flexible, pause on weak forecasts, otherwise forecast-sized"],
  ["A3-education-protect-100", "flexible", "protected-100", "Education: Flexible, largest plan whose weak-market loss keeps cash at 100 G or more"],
  ["A4-education-protect-250", "flexible", "protected-250", "Education: Flexible, largest plan whose weak-market loss keeps the 250 G reserve"]
]);

const sourceNow = () => { try { return { sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), dirty: execFileSync("git", ["status", "--porcelain", "--", "scripts", "server"], { encoding: "utf8" }).trim() !== "" }; } catch { return null; } };

export function flexibleAlternatives({ founders = 100000, seed = 20261129, days = 30, capitalG = policy.entryCapitalG } = {}) {
  if (capitalG !== policy.entryCapitalG) throw new RangeError("alternatives are evaluated at the approved entry capital only");
  const baseline = new Uint8Array(founders); let baselineFailures = 0;
  const cells = [];
  for (const [id, supplier, strategy, description] of ALTERNATIVES) {
    let failures = 0, worse = 0, better = 0, firstProfit = 0, endSum = 0, netSum = 0, operated = 0, atDay30Below = 0;
    for (let f = 0; f < founders; f++) {
      const r = runFounderPure({ founder: f, seed, days, regime: "baseline", supplier, strategy, capitalG });
      if (!Number.isSafeInteger(r.endBalance) || r.endBalance < 0 || r.revenueG - r.costG !== r.netG) throw new Error("economy invariant");
      const x = Number(r.belowRisk); failures += x; firstProfit += Number(r.firstProfitOperated !== null);
      endSum += r.endBalance; netSum += r.netG; operated += r.operated; atDay30Below += Number(r.endBalance < 100);
      if (cells.length === 0) baseline[f] = x; else { worse += Number(x === 1 && baseline[f] === 0); better += Number(x === 0 && baseline[f] === 1); }
    }
    if (cells.length === 0) baselineFailures = failures;
    const uniform = betaPosterior(failures, founders), jeffreys = betaPosterior(failures, founders, { prior: "jeffreys" });
    cells.push({ id, description, supplier, strategy, capitalG, founders, failures, rate: failures / founders,
      belowFloorAtDay30: atDay30Below, firstProfitWithin30Days: firstProfit,
      meanEndBalanceG: +(endSum / founders).toFixed(2), meanNetOperatingG: +(netSum / founders).toFixed(2), meanOperated: +(operated / founders).toFixed(3),
      pairedVsBaseline: cells.length === 0 ? null : { ...pairedRegression({ n: founders, worse, better, baselineFailures, candidateFailures: failures }), exactMcNemarP: exactMcNemar(worse, better) },
      posterior: { uniform: { mean: uniform.mean, credibleInterval95: uniform.credibleInterval95, probabilityAboveTarget: uniform.probabilityAboveTarget },
        jeffreys: { mean: jeffreys.mean, credibleInterval95: jeffreys.credibleInterval95 } },
      meetsTargetWithUpper95BelowTarget: uniform.credibleInterval95[1] < 0.05 });
  }
  return cells;
}

/**
 * CE-13: Comeback is available to any founder below 100 G, including one who has never opened a business. A first Origin
 * run can score exactly 0 in every regime (exhaustive), so a founder can enter distress on purpose, pass the lesson, take
 * 250 G, then replay: Origin credit is the improvement over the previous best (0), so the replay pays in full on top.
 * Measured here: how often an HONEST first run is below 100 G (the legitimate pre-business route), and the capital and
 * entry effect of the deliberate route for each Origin play profile. Comeback limits (2 grants, 500 G) still hold.
 */
export function preBusinessComeback({ runs = 100000, seed = 123456789 } = {}) {
  const extremes = regimeExtremes();
  const next = xorshift32(seed);
  const scores = Object.fromEntries(ORIGIN_STRATEGIES.map((k) => [k, []]));
  for (let i = 0; i < runs; i++) { const o = originRun(next); for (const k of ORIGIN_STRATEGIES) scores[k].push(o[k]); }
  const profiles = {};
  for (const k of ORIGIN_STRATEGIES.filter((x) => x !== "worst")) {
    const a = scores[k].sort((x, y) => x - y), n = a.length, q = (p) => a[Math.min(n - 1, Math.ceil(p * n) - 1)];
    profiles[k] = { runs: n, minScoreG: a[0], medianScoreG: q(0.5), maxScoreG: a[n - 1],
      honestFirstRunBelow100: a.filter((x) => x < 100).length,
      honestCannotEnter: a.filter((x) => x < 750).length,
      deliberateRouteEnablesEntry: a.filter((x) => x < 750 && x + 250 >= 750).length,
      capitalGainFromDeliberateRouteG: 250 };
  }
  return { minimumRunScoreEveryRegimeG: Math.max(...extremes.map((e) => e.min)), maximumRunScoreG: Math.max(...extremes.map((e) => e.max)), profiles,
    note: "One pre-business grant at most: without a business the balance cannot fall below 100 G again. It consumes one of the two lifetime grants and 250 of the 500 G cap." };
}

export function runEa02Economics({ founders = 100000 } = {}) {
  const sourceAtStart = sourceNow();
  const results = { kind: "synthetic-model-not-player-evidence", seed: 20261129, days: 30, foundersPerCell: founders, capitalG: policy.entryCapitalG,
    flexibleAlternatives: flexibleAlternatives({ founders }), preBusinessComeback: preBusinessComeback(), policyChanged: false };
  return { ...results, runHash: createHash("sha256").update(JSON.stringify(results)).digest("hex"), sourceAtStart };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), get = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const out = runEa02Economics({ founders: Number(get("--founders", 100000)) });
  if (get("--out")) writeFileSync(get("--out"), JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
