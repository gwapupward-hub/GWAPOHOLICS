#!/usr/bin/env node
// Sprint 02-E: refine the Flexible opening-capital threshold candidates at 100,000 paired founders per cell.
// Same engine, seed and pairing as gwap-econometrics-capital-sweep.mjs (founder i sees the same markets at every capital
// level), so each candidate is compared with 750 G founder-by-founder. Offline and synthetic. Changes no policy.
//   node scripts/gwap-econometrics-threshold-refinement.mjs --strategy conservative --founders 100000 --out file.json
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { runFounderPure } from "./simulate-phase-c-business.mjs";
import { policy } from "../server/v2/phase-c-economics.mjs";
import { pairedRegression } from "./gwap-econometrics-paired-risk.mjs";
import { betaPosterior } from "./gwap-econometrics-bayes.mjs";

export const REFINEMENT_GRID = Object.freeze([750, 760, 770, 780, 790, 800, 810, 820, 830, 840, 850]);

/** Exact two-sided McNemar test (binomial on the discordant pairs, p = 1/2). */
export function exactMcNemar(worse, better) {
  const n = worse + better; if (n === 0) return 1;
  const k = Math.min(worse, better);
  let logC = 0, tail = 0;
  for (let i = 0; i <= k; i++) { if (i > 0) logC += Math.log(n - i + 1) - Math.log(i); tail += Math.exp(logC - n * Math.LN2); }
  return Math.min(1, 2 * tail);
}

const sourceNow = () => { try { return { sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), dirty: execFileSync("git", ["status", "--porcelain", "--", "scripts", "server"], { encoding: "utf8" }).trim() !== "" }; } catch { return null; } };
export function refine({ supplier = "flexible", strategy, founders = 100000, seed = 20261129, days = 30, grid = REFINEMENT_GRID } = {}) {
  if (grid[0] !== policy.entryCapitalG) throw new RangeError("grid must start at the 750 G entry baseline");
  const sourceAtStart = sourceNow();   // taken BEFORE the run, when the modules are loaded
  const baseline = new Uint8Array(founders); let baselineFailures = 0;
  const cells = [];
  for (const capitalG of grid) {
    let failures = 0, worse = 0, better = 0, firstProfit = 0;
    for (let f = 0; f < founders; f++) {
      const r = runFounderPure({ founder: f, seed, days, regime: "baseline", supplier, strategy, capitalG });
      if (!Number.isSafeInteger(r.endBalance) || r.endBalance < 0 || r.revenueG - r.costG !== r.netG) throw new Error("economy invariant");
      const x = Number(r.belowRisk); failures += x; firstProfit += Number(r.firstProfitOperated !== null);
      if (capitalG === grid[0]) baseline[f] = x; else { worse += Number(x === 1 && baseline[f] === 0); better += Number(x === 0 && baseline[f] === 1); }
    }
    if (capitalG === grid[0]) baselineFailures = failures;
    const uniform = betaPosterior(failures, founders), jeffreys = betaPosterior(failures, founders, { prior: "jeffreys" });
    cells.push({ supplier, strategy, capitalG, reserveAfterOpeningG: capitalG - policy.setupCostG, founders, failures, rate: failures / founders, firstProfit,
      paired: { ...pairedRegression({ n: founders, worse, better, baselineFailures, candidateFailures: failures }), exactMcNemarP: exactMcNemar(worse, better) },
      posterior: { uniform: { mean: uniform.mean, credibleInterval95: uniform.credibleInterval95, probabilityAboveTarget: uniform.probabilityAboveTarget },
        jeffreys: { mean: jeffreys.mean, credibleInterval95: jeffreys.credibleInterval95, probabilityAboveTarget: jeffreys.probabilityAboveTarget } },
      meetsTargetObserved: failures / founders < 0.05, meetsTargetWithUpper95BelowTarget: uniform.credibleInterval95[1] < 0.05 });
  }
  const results = { kind: "synthetic-model-not-player-evidence", supplier, strategy, seed, days, foundersPerCell: founders, grid, cells, policyChanged: false };
  return { ...results, runHash: createHash("sha256").update(JSON.stringify(results)).digest("hex"), sourceAtStart };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), get = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const out = refine({ strategy: get("--strategy"), founders: Number(get("--founders", 100000)) });
  if (get("--out")) writeFileSync(get("--out"), JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
