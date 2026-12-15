// EA-03 (FD-02, FD-13) — supplier risk disclosure and education-only guidance. Pure; nothing here changes economics.
//
// The figures are derived from the approved OC-A-001 D4 table by the same settlement function the game uses
// (settleOpportunity), never typed in by hand, so a disclosure cannot drift from the engine. Only the WEAK-market
// outcome (the verified downside) is shown; the normal and strong demand rows stay undisclosed, and no open
// commitment's actual market is ever revealed. Scheduled is recommended for new and low-capital founders; Flexible is
// shown in full with its risk, never hidden or penalised.
import { policy as SW, settleOpportunity } from "./phase-c-economics.mjs";

const GATE = { lastNumber: 0, lastResolvedAt: null, lastOperatedAts: [] };
function weakOutcome(supplier, choiceId, balanceG) {
  return settleOpportunity({ founderId: "disclosure", businessId: "disclosure", businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion,
    supplier, capacity: SW.capacity, balanceG, gate: GATE, commitment: { founderId: "disclosure", businessId: "disclosure", number: 1, version: SW.version,
      committedAt: 0, market: "weak", forecast: "weak" }, number: 1, version: SW.version, choiceId, now: 0 });
}

/** Consecutive worst-case (weak-market) results of ONE plan, from the 250 G working reserve, until that plan is no longer affordable (D4). */
function worstRunFromReserve(supplier, choiceId) {
  let balance = SW.minimumOperatingReserveG, n = 0;
  const costG = SW.strategies[choiceId].stock * SW.strategies[choiceId].unitCostG + SW.strategies[choiceId].overheadG;
  while (balance >= Math.max(SW.minimumRiskBalanceG, costG) && n < 1000) { balance = weakOutcome(supplier, choiceId, balance).balanceAfterG; n++; }
  return { operations: n, balanceAfterG: balance };
}

export const SUPPLIER_RISK_VERSION = 1;
export const DOWNSIDE = Object.freeze(["scheduled", "flexible"].map((supplier) => Object.freeze({ supplier, plans: Object.freeze(Object.keys(SW.strategies).map((choiceId) => {
  const o = weakOutcome(supplier, choiceId, 10_000), run = worstRunFromReserve(supplier, choiceId);
  return Object.freeze({ choiceId, costG: o.costG, weakUnitsSold: o.unitsSold, weakRevenueG: o.revenueG, weakNetG: o.netG,
    worstCaseRunFromReserve: run.operations, balanceAfterWorstCaseRunG: run.balanceAfterG });
})) })));

const COPY = Object.freeze({
  recommendation: "Recommended for new founders: Scheduled. Its costs and weak-market sales are more predictable, so a bad week does less damage to your working capital.",
  flexibleRisk: "Flexible can sell more in strong markets but sells less in weak ones. In the modelled first 30 days at 750 G it ended below the 100 G floor more often than Scheduled (synthetic study, not a guarantee).",
  workingCapital: "Keep at least 250 G as working capital. Below 100 G no plan can be operated until you recover.",
  notAdvice: "These are game outcomes in virtual G with no cash value. Forecasts can be wrong and profit is never guaranteed."
});

/** Opening-decision disclosure. The founder still chooses freely; nothing is pre-selected or hidden. */
export function supplierRiskDisclosure() {
  return Object.freeze({ version: SUPPLIER_RISK_VERSION, recommended: "scheduled", copy: COPY, downside: DOWNSIDE });
}

/** Per-plan worst case for the founder's own supplier, shown on an open opportunity. */
export function worstCaseFor(supplier, choiceId) {
  return DOWNSIDE.find((d) => d.supplier === supplier)?.plans.find((p) => p.choiceId === choiceId)?.weakNetG ?? null;
}

/**
 * FD-13: education-only recession guidance. Uses only markets the founder has already seen revealed (resolved history,
 * newest first). It never restricts, rebalances or predicts; three or more weak markets among the last four resolved
 * operations triggers the lesson text.
 */
export function recessionGuidance(history) {
  const recent = (history ?? []).filter((h) => h.kind === "operated").slice(0, 4);
  if (recent.filter((h) => h.market === "weak").length < 3) return null;
  return Object.freeze({ id: "weak_market_streak", educationOnly: true,
    text: "Several recent markets were weak. Weak stretches happen. Smaller plans and pauses protect working capital; nothing here is a rule, and the next market is not predicted." });
}
