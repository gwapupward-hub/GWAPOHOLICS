import { policy as SW, gateStatus, publicOpportunity, health } from "./phase-c-economics.mjs";
import { supplierRiskDisclosure, worstCaseFor, recessionGuidance } from "./supplier-risk.mjs";
import { expansionPolicy } from "./expansion.mjs";

/**
 * Store state -> pure gate input. A committed-but-unresolved opportunity is the newest commitment, so the
 * resolved count the gate needs is one lower. Any inconsistency throws (fail closed) instead of being repaired.
 */
export function gateInput(state) {
  if (!state || state.openCount > 1 || (state.open && state.open.number !== state.lastNumber)) {
    throw Object.assign(new Error("invalid_history"), { code: "invalid_history" });
  }
  return { lastNumber: state.open ? state.open.number - 1 : state.lastNumber, lastResolvedAt: state.lastResolvedAt, lastOperatedAts: state.lastOperatedAts };
}

const GUIDANCE = Object.freeze({
  reserve: "Your cash is below the 250 G working-reserve guide. This is a warning, not a rule.",
  blocked: "Risk-bearing operations are blocked below 100 G. You can still pause and wait.",
  weakForecast: "A weak forecast can be wrong. A smaller plan or a pause may be safer; this is guidance, not a rule."
});

/**
 * Player-visible Streetwear & Resale view. It exposes the FORECAST of an open opportunity and the costs of each
 * plan, and reveals a market only after its opportunity is resolved. The actual market of an open commitment, the
 * demand tables, the entropy and every identifier never appear here.
 */
export function buildMarketView({ config, bundle }) {
  if (!config.phaseC?.enabled || !bundle.market) return null;
  const { qualification, capital, business } = bundle;
  const { state, history, levelMet, now } = bundle.market;
  const owned = Boolean(business);
  let gate, opportunity = null, review = false;
  if (state) {
    try {
      const status = gateStatus(gateInput(state), now);
      opportunity = state.open ? publicOpportunity(state.open) : null;
      gate = { open: status.open, reason: status.reason, availableAt: status.availableAt };
    } catch {
      review = true; gate = { open: false, reason: "review_required", availableAt: null };
    }
  }
  const operatedInWindow = state ? state.lastOperatedAts.filter((t) => t > now - SW.windowMs).length : 0;
  const balanceG = capital.balanceG;
  const supplier = owned ? business.decision.choiceId : null;
  // EA-03 FD-02: each plan's verified worst case (weak market) for the founder's own supplier. Never the open market itself.
  const strategies = opportunity ? opportunity.strategies.map((s) => ({ ...s, affordable: balanceG >= Math.max(SW.minimumRiskBalanceG, s.costG), worstCaseNetG: worstCaseFor(supplier, s.id) })) : [];
  const warnings = [];
  if (owned && balanceG < 250) warnings.push({ id: "reserve_low", text: GUIDANCE.reserve });
  if (owned && balanceG < SW.minimumRiskBalanceG) warnings.push({ id: "operations_blocked", text: GUIDANCE.blocked });
  if (opportunity?.forecast === "weak") warnings.push({ id: "weak_forecast", text: GUIDANCE.weakForecast });
  const recession = owned ? recessionGuidance(history) : null;
  if (recession) warnings.push({ id: recession.id, text: recession.text, educationOnly: true });
  const ex = bundle.market.expansion;
  return {
    contract: 1, policyVersion: SW.version,
    template: { businessTypeId: SW.businessTypeId, version: SW.templateVersion, name: SW.name },
    terms: {
      setupCostG: SW.setupCostG, reserveG: SW.minimumOperatingReserveG, entryCapitalG: SW.entryCapitalG, minimumLevel: SW.minimumLevel,
      capacity: bundle.market.capacity ?? SW.capacity, cooldownHours: SW.cooldownMs / 3600000, maxCompletedPerWindow: SW.maxCompletedCycles, windowHours: SW.windowMs / 3600000,
      minimumRiskBalanceG: SW.minimumRiskBalanceG,
      pause: "Pausing is free. It uses this opportunity, so it is not rerolled, and it starts the same six-hour wait. It does not count as a completed operation."
    },
    eligibility: {
      graduated: Boolean(qualification.graduatedAt), levelMet, balanceG, hasBusiness: owned,
      meetsEntryCapital: balanceG >= SW.entryCapitalG
    },
    supplier,
    supplierRisk: supplierRiskDisclosure(),
    expansion: !owned || !ex ? null : ex.reviewRequired ? { reviewRequired: true } : {
      upgradeId: expansionPolicy.upgradeId, policyVersion: expansionPolicy.version, costG: expansionPolicy.costG, extraCapacity: expansionPolicy.extraCapacity,
      requirements: { minimumLevel: expansionPolicy.minimumLevel, minimumSettledCycles: expansionPolicy.minimumSettledCycles, minimumCumulativeNetG: expansionPolicy.minimumCumulativeNetG, minimumBalanceAfterG: expansionPolicy.minimumBalanceAfterG },
      eligible: ex.eligible, reasons: ex.reasons, progress: ex.progress, capacity: ex.capacity, xp: 0
    },
    opportunity: opportunity && { ...opportunity, strategies },
    gate: gate ? { ...gate, completedInWindow: operatedInWindow, reviewRequired: review } : null,
    health: owned ? { status: health(balanceG), balanceG } : null,
    warnings,
    history: history.map((h) => ({
      opportunityNumber: h.opportunityNumber, kind: h.kind, choiceId: h.choiceId, market: h.market, forecast: h.forecast, resolvedAt: h.resolvedAt,
      supplier: h.supplier, unitsSold: h.unitsSold, unitPriceG: h.unitPriceG, costG: h.costG, revenueG: h.revenueG,
      netG: h.kind === "operated" ? h.revenueG - h.costG : 0, unsoldUnits: h.kind === "operated" ? SW.strategies[h.choiceId].stock - h.unitsSold : 0,
      balanceBeforeG: h.balanceBeforeG, balanceAfterG: h.balanceAfterG, transactionId: h.transactionId
    }))
  };
}
