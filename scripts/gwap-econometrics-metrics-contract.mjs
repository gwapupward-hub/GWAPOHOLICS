// GwapEconometrics G5 — the read-only metrics contract for the internal Economic Command Center.
// Every number the dashboard may show is a MetricEnvelope: it carries its numerator AND denominator, the exact policy and
// definition versions, the cohort and its source (synthetic model output or real telemetry, never both), the censoring
// rule, a minimum sample below which the value is suppressed, its statistical uncertainty, and privacy guarantees.
// Nothing here writes, schedules or adjusts anything: `action` is always "human-review-only".
import { betaPosterior } from "./gwap-econometrics-bayes.mjs";

export const CONTRACT_VERSION = 1;
export const SOURCES = Object.freeze(["synthetic", "real"]);
/** Real cohorts below this size are suppressed; synthetic cohorts must state their founder count exactly. */
export const MINIMUM_REAL_SAMPLE = 30, K_ANONYMITY = 20;

export const METRIC_CATALOGUE = Object.freeze({
  "supplier.insolvency.ever_below_100": { family: "supplier health", unit: "share", denominator: "founders who opened, followed for the stated horizon", target: "< 0.05; 0.05-0.08 monitor; > 0.08 review" },
  "supplier.depleted.ever_zero": { family: "supplier health", unit: "share", denominator: "founders who opened" },
  "capital.median_at_horizon": { family: "capital", unit: "G", denominator: "founders who opened" },
  "capital.net_issuance_per_founder_day": { family: "inflation", unit: "G/founder/day", denominator: "founder-days observed" },
  "capital.sinks_per_founder_day": { family: "inflation", unit: "G/founder/day", denominator: "founder-days observed" },
  "progression.first_profit_within_horizon": { family: "progression", unit: "share", denominator: "founders who opened" },
  "progression.level5_below_entry": { family: "progression", unit: "share", denominator: "graduates (775 XP, Level 5)" },
  "progression.funnel.origin_to_opening": { family: "progression", unit: "share", denominator: "graduates" },
  "recovery.use_within_7d_of_distress": { family: "recovery", unit: "share", denominator: "distress episodes", status: "inactive: no recovery mechanic exists" },
  "recovery.repeat_distress_within_7d": { family: "recovery", unit: "share", denominator: "recoveries", status: "inactive: no recovery mechanic exists" },
  "exploit.forecast_shopping_pause_share": { family: "exploit detection", unit: "share", denominator: "resolved opportunities" },
  "exploit.loss_into_weak_forecast_share": { family: "exploit detection", unit: "share", denominator: "operated opportunities with a weak forecast" },
  "integrity.reconciliation_exceptions": { family: "integrity", unit: "count", denominator: "founders in the dry run" }
});

/** Throws on anything that is not a well-formed, privacy-safe, read-only envelope. */
export function validateEnvelope(e) {
  const fail = (m) => { throw new Error("invalid metric envelope: " + m); };
  if (!e || e.contract !== CONTRACT_VERSION) fail("contract");
  if (!Object.hasOwn(METRIC_CATALOGUE, e.metricId)) fail("unknown metric " + e.metricId);
  if (!SOURCES.includes(e.cohort?.source)) fail("cohort.source must be synthetic or real");
  if (!e.cohort.policyVersions || typeof e.cohort.definition !== "string") fail("cohort versions and definition");
  if (!Number.isSafeInteger(e.denominator) || e.denominator < 0) fail("denominator");
  const unit = METRIC_CATALOGUE[e.metricId].unit;
  // Shares and counts are non-negative; flows (G per founder-day) may be negative, e.g. a loss-making strategy's net issuance.
  if (e.numerator !== null && (!Number.isFinite(e.numerator) || ((unit === "share" || unit === "count") && e.numerator < 0))) fail("numerator");
  if (METRIC_CATALOGUE[e.metricId].unit === "share" && e.numerator !== null && e.numerator > e.denominator) fail("share numerator exceeds denominator");
  if (!e.censoring || typeof e.censoring.rule !== "string" || !["complete", "right-censored", "not-applicable"].includes(e.censoring.status)) fail("censoring");
  const min = e.cohort.source === "real" ? MINIMUM_REAL_SAMPLE : 1;
  if (e.minimumSample < min) fail("minimum sample below contract floor");
  if (e.denominator < e.minimumSample && !e.suppressed) fail("an undersized cohort must be suppressed");
  if (e.suppressed && (e.numerator !== null || e.value !== null)) fail("a suppressed metric must not carry a value");
  if (e.privacy?.identifiers !== "none" || (e.cohort.source === "real" && e.privacy.kAnonymity < K_ANONYMITY)) fail("privacy");
  if (e.action !== "human-review-only") fail("metrics never drive automatic adjustment");
  if (e.cohort.source === "synthetic" && e.interpretation !== "model-output-not-player-evidence") fail("synthetic metrics must say they are not player evidence");
  return true;
}

/** Envelopes from one G1 cell (synthetic). */
export function envelopesFromG1Cell(cell, g1) {
  const cohort = { source: "synthetic", definition: `${cell.supplier}|${cell.strategy}|opening ${cell.openingCapitalG} G|${cell.days} days|${cell.regime}`,
    policyVersions: g1.engine, seed: g1.parameters.seed, runHash: g1.runHash };
  const common = { contract: CONTRACT_VERSION, cohort, minimumSample: 1, suppressed: false, privacy: { identifiers: "none", kAnonymity: null },
    action: "human-review-only", interpretation: "model-output-not-player-evidence", censoring: { status: "complete", rule: `every founder followed for exactly ${cell.days} days` } };
  const b = betaPosterior(cell.insolvency.everBelow100, cell.founders);
  return [
    { ...common, metricId: "supplier.insolvency.ever_below_100", numerator: cell.insolvency.everBelow100, denominator: cell.founders, value: cell.insolvency.rate,
      uncertainty: { method: "independent Beta-Binomial, uniform prior (Monte Carlo uncertainty only)", mean: b.mean, credibleInterval95: b.credibleInterval95, probabilityAboveTarget: b.probabilityAboveTarget } },
    { ...common, metricId: "supplier.depleted.ever_zero", numerator: cell.depletedEver, denominator: cell.founders, value: cell.depletedEver / cell.founders, uncertainty: null },
    { ...common, metricId: "progression.first_profit_within_horizon", numerator: cell.firstProfitableCycle.reached, denominator: cell.founders, value: cell.firstProfitableCycle.share, uncertainty: null },
    { ...common, metricId: "capital.median_at_horizon", numerator: cell.capitalAtDay.median, denominator: cell.founders, value: cell.capitalAtDay.median, uncertainty: null },
    { ...common, metricId: "capital.net_issuance_per_founder_day", numerator: cell.flowsTotalG.netIssuedByOperations, denominator: cell.founders * cell.days,
      value: cell.flowsTotalG.netIssuedByOperations / (cell.founders * cell.days), uncertainty: null },
    { ...common, metricId: "capital.sinks_per_founder_day", numerator: cell.flowsTotalG.operatingCostSink + cell.flowsTotalG.setupSink, denominator: cell.founders * cell.days,
      value: (cell.flowsTotalG.operatingCostSink + cell.flowsTotalG.setupSink) / (cell.founders * cell.days), uncertainty: null }
  ];
}

/** Real and synthetic cohorts are never pooled; two envelopes are comparable only with the same metric and definition version. */
export function assertComparable(a, b) {
  validateEnvelope(a); validateEnvelope(b);
  if (a.cohort.source !== b.cohort.source) throw new Error("synthetic and real cohorts are never pooled or compared as if identical");
  if (a.metricId !== b.metricId || JSON.stringify(a.cohort.policyVersions) !== JSON.stringify(b.cohort.policyVersions)) throw new Error("different metric or policy versions");
  return true;
}
