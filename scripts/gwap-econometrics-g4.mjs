#!/usr/bin/env node
// GwapEconometrics G4 — independent Beta posteriors for every pinned G1 cell under three transparent priors.
// The cells are SYNTHETIC model output: a posterior here describes Monte Carlo uncertainty about the model's own rate
// given its assumptions, never evidence about players. Cells share paired random numbers, so they are NOT independent
// of one another: no pairwise effect, difference or pooled estimate may be computed from these marginal posteriors.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { betaPosterior, PRIORS } from "./gwap-econometrics-bayes.mjs";

export function runG4(g1) {
  const cells = g1.cells.map((c) => {
    const f = c.insolvency.everBelow100, n = c.founders;
    const byPrior = Object.fromEntries(Object.keys(PRIORS).map((p) => { const b = betaPosterior(f, n, { prior: p });
      return [p, { mean: b.mean, credibleInterval95: b.credibleInterval95, probabilityAboveTarget: b.probabilityAboveTarget, probabilityAboveReview: b.probabilityAboveReview }]; }));
    const band = c.insolvency.rate < 0.05 ? "below-target" : c.insolvency.rate <= 0.08 ? "monitor (5-8%)" : "review (>8%)";
    const sensitivity = Math.max(...Object.values(byPrior).map((x) => x.mean)) - Math.min(...Object.values(byPrior).map((x) => x.mean));
    return { cell: `${c.supplier}|${c.strategy}|${c.openingCapitalG}`, failures: f, founders: n, observedRate: f / n, band, byPrior, priorSensitivityOfMean: sensitivity };
  });
  const out = { kind: "synthetic-model-uncertainty-not-player-evidence", source: { g1RunHash: g1.runHash, foundersPerCell: g1.parameters.foundersPerCell, seed: g1.parameters.seed },
    priors: PRIORS, target: 0.05, review: 0.08,
    caveats: ["Independent cells; paired dice make cells dependent, so no difference between cells is estimated here.",
      "Synthetic counts have no observation error, censoring or behaviour model error; a narrow interval is not confidence about players.",
      "Real-player posteriors must use real counts only and must never pool with these."],
    ratifiedFourCells: cells.filter((c) => /^(scheduled|flexible)\|(conservative|adaptive)\|750$/.test(c.cell)), cells };
  return { ...out, runHash: createHash("sha256").update(JSON.stringify(out)).digest("hex") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), get = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const g1 = JSON.parse(readFileSync(get("--g1") ?? "docs/operation-capital/evidence/econometrics/g1-monte-carlo.json", "utf8"));
  const out = runG4(g1);
  if (get("--out")) writeFileSync(get("--out"), JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
