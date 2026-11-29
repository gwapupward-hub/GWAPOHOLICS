// GwapEconometrics Sprint 01: G1-G5 evidence is recomputed from the actual engines and compared with the pinned files.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { originRun, xorshift32, ORIGIN_STRATEGIES, regimeExtremes } from "../scripts/gwap-econometrics-origin.mjs";
import { businessCell, levelReachability } from "../scripts/gwap-econometrics-g1.mjs";
import { operate, runScenario, SCENARIOS } from "../scripts/gwap-econometrics-lifecycle.mjs";
import { runFounderPure } from "../scripts/simulate-phase-c-business.mjs";
import { runG3, routeExists, sponsoredMaximum } from "../scripts/gwap-econometrics-reachability.mjs";
import { betaPosterior, betaCdf, betaSf, betaQuantile, insolvencyPosterior, logGamma } from "../scripts/gwap-econometrics-bayes.mjs";
import { runG4 } from "../scripts/gwap-econometrics-g4.mjs";
import { validateEnvelope, envelopesFromG1Cell, assertComparable, METRIC_CATALOGUE } from "../scripts/gwap-econometrics-metrics-contract.mjs";

const evidence = (name) => JSON.parse(readFileSync(new URL(`../docs/operation-capital/evidence/${name}`, import.meta.url), "utf8"));

test("G1 Origin model: built only from the quest engine, it reproduces the pinned Phase B evidence exactly", () => {
  const pinned = evidence("simulation-actual-engine.json"), next = xorshift32(123456789), N = 200000;
  const sums = Object.fromEntries(ORIGIN_STRATEGIES.map((k) => [k, { total: 0, afford: 0, perfect: 0 }]));
  for (let i = 0; i < N; i++) { const r = originRun(next); for (const k of ORIGIN_STRATEGIES) { sums[k].total += r[k]; sums[k].afford += r[k] >= 750; sums[k].perfect += r[k] === 2500; } }
  for (const k of ORIGIN_STRATEGIES) {
    const p = pinned.strategies[k].normalized;
    assert.equal(+(sums[k].total / N).toFixed(2), p.mean, `${k} mean`);
    assert.equal(+((100 * sums[k].afford) / N).toFixed(3), p.affordablePct, `${k} affordable`);
    assert.equal(+((100 * sums[k].perfect) / N).toFixed(3), p.perfectPct, `${k} perfect`);
  }
  const ex = regimeExtremes();
  assert.equal(ex.length, 32);
  assert.ok(ex.every((r) => r.max === 2500 && r.min === 0), "every regime class spans 0..2,500");
});

test("G2 lifecycle operations loop is identical to the Phase C engine wrapper (2,400 paired founders)", () => {
  let n = 0;
  for (const strategy of ["conservative", "adaptive", "aggressive", "forecast-shopping"]) for (const supplier of ["scheduled", "flexible"]) for (let f = 0; f < 300; f++) {
    const a = operate({ seed: 20261129, founder: f, supplier, strategy, regime: "baseline", days: 30, balance: 250 });
    const b = runFounderPure({ seed: 20261129, founder: f, regime: "baseline", supplier, capitalG: 750, strategy, days: 30 });
    assert.deepEqual([a.endBalance, a.operated, a.paused, a.everBelow100, a.firstProfitAt !== null], [b.endBalance, b.operated, b.paused, b.belowRisk, b.firstProfitOperated !== null]);
    n++;
  }
  assert.equal(n, 2400);
});

test("G1 the known Flexible target miss reproduces exactly at 100,000 founders and stays a miss", () => {
  const g1 = evidence("econometrics/g1-monte-carlo.json");
  const pinned = g1.cells.find((c) => c.supplier === "flexible" && c.strategy === "adaptive" && c.openingCapitalG === 750);
  const again = businessCell({ supplier: "flexible", strategy: "adaptive", capitalG: 750, founders: g1.parameters.foundersPerCell, seed: g1.parameters.seed, days: g1.parameters.days });
  assert.deepEqual(again, pinned);
  assert.equal(again.insolvency.targetMet, false, "a synthetic miss is never relabelled as a pass");
  assert.ok(again.insolvency.bayes.probabilityAboveTarget > 0.999);
  assert.deepEqual(levelReachability(), g1.levelReachability);
  assert.equal(g1.levelReachability.maxLevel, 6);
  assert.ok(g1.cells.every((c) => c.founders === 100000), "every cohort is 100,000 founders");
});

test("G2 lifecycle scenarios reproduce exactly from their seed, and experimental recovery is labelled as such", () => {
  const g2 = evidence("econometrics/g2-lifecycle.json");
  for (const name of ["owner-below-100-origin-exhausted", "owner-below-100-grants-exhausted+sponsored", "non-owner-400G-random-replays"]) {
    const sc = SCENARIOS.find((s) => s.name === name), pinned = g2.scenarios.find((s) => s.scenario === name);
    assert.deepEqual(JSON.parse(JSON.stringify(runScenario(sc, { founders: g2.parameters.foundersPerScenario, seed: g2.parameters.seed }))), pinned, name);
  }
  assert.match(g2.experimentalAssumptions.activation, /NONE/);
  const exhausted = g2.scenarios.find((s) => s.scenario === "owner-below-100-origin-exhausted");
  assert.equal(exhausted.distress.ownersBelow100AtHorizon, exhausted.founders, "implemented policy: every exhausted owner below 100 G stays there");
});

test("G3 reachability is deterministic, pinned, and names the lockouts", () => {
  const g3 = runG3();
  assert.deepEqual(JSON.parse(JSON.stringify(g3)), evidence("econometrics/g3-reachability.json"));
  assert.ok(g3.variants["implemented-v2.1"].lockedOut > 0, "CE-1 exists under the implemented policy");
  assert.equal(g3.variants["approved-recovery-spec"].lockedOut, 0);
  assert.ok(g3.variants["approved-recovery-spec+asset-denial"].lockedOut > 0, "CE-2: asset denial without exhaustion closes Sponsored");
  assert.equal(g3.variants["proposed-sponsored-eligibility-fix"].lockedOut, 0);
  for (const w of g3.witnesses["CE-1"]) { assert.equal(w.lockedOut, true); assert.ok(w.endBalanceG < 100); assert.deepEqual(w.originReplayCredits, [0, 0, 0, 0]); }
  assert.equal(routeExists("implemented-v2.1", { owner: false, c: 0, h: 2500, g: 0, cum: 0 }), true, "a 0 G graduate always has an Origin route");
  assert.equal(routeExists("implemented-v2.1", { owner: true, c: 99, h: 0, g: 0, cum: 0 }), false);
  assert.deepEqual([sponsoredMaximum(7), sponsoredMaximum(30)], [35, 140]);
});

test("G4 Beta posteriors: both independent algorithms agree with pinned SciPy reference values", () => {
  const ref = evidence("econometrics/beta-reference-scipy.json");
  assert.equal(ref.rows.length, 54);
  for (const r of ref.rows) {
    const g = betaPosterior(r.failures, r.founders, { prior: r.prior });
    assert.ok(Math.abs(g.mean - r.mean) < 1e-15);
    assert.ok(Math.abs(g.credibleInterval95[0] - r.q025) < 1e-11 && Math.abs(g.credibleInterval95[1] - r.q975) < 1e-11, `${r.prior} ${r.failures}/${r.founders} interval`);
    assert.ok(Math.abs(g.probabilityAboveTarget - r.sfAtTarget) < 1e-10, `${r.prior} ${r.failures}/${r.founders} tail`);
    assert.ok(Math.abs(betaCdf(r.alpha, r.beta, 0.08) - r.cdfAt0_08) < 1e-10);
    if (r.prior === "uniform") {
      const u = insolvencyPosterior(r.failures, r.founders);
      assert.ok(Math.abs(u.probabilityAboveTarget - r.sfAtTarget) < 1e-10 && Math.abs(u.credibleInterval95[1] - r.q975) < 1e-10, "the integer-shape identity agrees too");
    }
  }
  assert.ok(Math.abs(logGamma(10) - Math.log(362880)) < 1e-12);
  assert.ok(Math.abs(betaCdf(1, 7, 0.3) - (1 - 0.7 ** 7)) < 1e-14 && Math.abs(betaCdf(3, 1, 0.4) - 0.4 ** 3) < 1e-14);
  assert.ok(Math.abs(betaSf(2, 2, 0.5) - 0.5) < 1e-14 && Math.abs(betaQuantile(2, 2, 0.5) - 0.5) < 1e-14);
  for (const bad of [[-1, 10], [11, 10], [1.5, 10]]) assert.throws(() => betaPosterior(...bad), RangeError);
  assert.throws(() => betaPosterior(1, 10, { prior: { alpha: 0, beta: 1 } }), RangeError);
});

test("G4 cell posteriors are a deterministic function of the pinned G1 counts, and SciPy agrees", () => {
  const g1 = evidence("econometrics/g1-monte-carlo.json"), g4 = evidence("econometrics/g4-bayesian.json"), x = evidence("econometrics/g4-scipy-crosscheck.json");
  assert.deepEqual(JSON.parse(JSON.stringify(runG4(g1))), g4);
  assert.equal(x.g4RunHash, g4.runHash); assert.equal(x.cellsChecked, 24); assert.ok(x.maxAbsoluteDifference < 1e-10);
  const four = Object.fromEntries(g4.ratifiedFourCells.map((c) => [c.cell, c]));
  assert.equal(four["scheduled|conservative|750"].band, "below-target"); assert.equal(four["scheduled|adaptive|750"].band, "below-target");
  assert.equal(four["flexible|conservative|750"].band, "monitor (5-8%)"); assert.equal(four["flexible|adaptive|750"].band, "review (>8%)");
  assert.ok(four["flexible|adaptive|750"].byPrior.uniform.probabilityAboveTarget > 0.999999);
});

test("G5 metric envelopes: denominators, versions, censoring, minimum sample, privacy; never pooled, never actionable", () => {
  const g1 = evidence("econometrics/g1-monte-carlo.json");
  const envelopes = g1.cells.flatMap((c) => envelopesFromG1Cell(c, g1));
  assert.equal(envelopes.length, g1.cells.length * 6);
  for (const e of envelopes) assert.equal(validateEnvelope(e), true);
  const e = envelopes[0];
  for (const broken of [{ ...e, action: "auto-adjust" }, { ...e, interpretation: "player evidence" }, { ...e, denominator: -1 }, { ...e, numerator: e.denominator + 1 },
    { ...e, privacy: { identifiers: "founder ids" } }, { ...e, metricId: "made.up" }, { ...e, cohort: { ...e.cohort, source: "both" } }]) assert.throws(() => validateEnvelope(broken));
  assert.ok(envelopes.some((x) => x.metricId === "capital.net_issuance_per_founder_day" && x.numerator < 0), "a negative flow is valid (distress-seeking loses money)");
  const real = { ...e, cohort: { ...e.cohort, source: "real" }, interpretation: "observed", minimumSample: 30, privacy: { identifiers: "none", kAnonymity: 20 } };
  assert.throws(() => validateEnvelope({ ...real, denominator: 12 }), /suppressed/);
  assert.equal(validateEnvelope({ ...real, denominator: 12, numerator: null, value: null, suppressed: true }), true);
  assert.throws(() => assertComparable(e, { ...real, denominator: 500, numerator: 1, value: 0.002 }), /never pooled/);
  assert.ok(Object.keys(METRIC_CATALOGUE).length >= 12);
});
