#!/usr/bin/env node
// Sprint 02-B: derive a candidate Recovery Discipline indicator from simulated decision histories (actual engine).
// Indicator, measured at a founder's FIRST fall below 100 G, over the trailing 7 days of operated opportunities:
//   riskyIntoWeak = operated opportunities where the forecast was weak AND the plan was larger than conservative.
// The consequence of a flag is an additional lesson, never a denial. Offline and synthetic.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { operate } from "./gwap-econometrics-lifecycle.mjs";
import { G1_STRATEGIES } from "./gwap-econometrics-g1.mjs";
import { STRATEGIES } from "./simulate-phase-c-business.mjs";
import { indicatorFromDecisions } from "../server/v2/recovery-discipline-candidate.mjs";
export { indicatorFromDecisions };

const DAY = 86_400_000, T0 = 1_800_000_000_000;
export const HONEST = ["conservative", "adaptive", "aggressive", "novice"], ADVERSARIAL = ["adversarial-distress-seeking"];
const fnOf = (s) => { const v = G1_STRATEGIES[s]; return typeof v === "string" ? STRATEGIES[v] : v; };

export function indicatorAtFirstDistress({ seed, founder, supplier, strategy, days = 30, balance = 250 }) {
  const log = []; let first = null;
  const base = fnOf(strategy);
  const recorder = (view) => { const c = base(view); log.push({ i: view.opportunity, forecast: view.forecast, choice: c, balance: view.balance }); return c; };
  // The lifecycle loop calls the strategy once per opportunity; the hook fires at the next opportunity after a fall below 100 G.
  operate({ seed, founder, supplier, strategy: recorder, days, balance, onDistress: ({ now }) => { if (first === null) first = { now, decisions: log.length }; return 0; } });
  if (first === null) return null;
  // Opportunities open roughly every 6 hours; take the decisions of the trailing 7 days (at most 28 opportunities).
  const window = log.slice(Math.max(0, first.decisions - 28), first.decisions);
  return indicatorFromDecisions(window);
}

export function runDiscipline({ founders = 10000, seed = 20261129 } = {}) {
  const cohorts = [];
  for (const supplier of ["scheduled", "flexible"]) for (const strategy of [...HONEST, ...ADVERSARIAL]) {
    const hist = {}; let distressed = 0, inverted = 0;
    for (let f = 0; f < founders; f++) {
      const r = indicatorAtFirstDistress({ seed, founder: f, supplier, strategy });
      if (!r) continue; distressed++; hist[r.risky] = (hist[r.risky] ?? 0) + 1; inverted += Number(r.invertedForecastUse);
    }
    const atLeast = (k) => Object.entries(hist).filter(([x]) => Number(x) >= k).reduce((s, [, n]) => s + n, 0);
    cohorts.push({ supplier, strategy, adversarial: ADVERSARIAL.includes(strategy), founders, distressed, riskyIntoWeakHistogram: hist,
      invertedForecastUse: { flagged: inverted, shareOfDistressed: distressed ? +(inverted / distressed).toFixed(4) : null },
      flaggedAtThreshold: Object.fromEntries([1, 2, 3, 4, 5, 6].map((k) => [k, { flagged: atLeast(k), shareOfDistressed: distressed ? +(atLeast(k) / distressed).toFixed(4) : null }])) });
  }
  const out = { kind: "synthetic-model-not-player-evidence", seed, foundersPerCohort: founders, horizonDays: 30, openingCapitalG: 750,
    indicator: "operated opportunities in the 7 days before the first fall below 100 G where the forecast was weak and the plan was larger than conservative", cohorts };
  return { ...out, runHash: createHash("sha256").update(JSON.stringify(out)).digest("hex") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), i = a.indexOf("--out");
  const out = runDiscipline({ founders: Number(a[a.indexOf("--founders") + 1] || 10000) });
  if (i >= 0) writeFileSync(a[i + 1], JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
