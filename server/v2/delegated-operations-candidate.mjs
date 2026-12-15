// INACTIVE CANDIDATE (EA-03 FD-08) — Operation Momentum delegated (offline) operations.
//
// Approved (OC-A-001 D8 + D4), enforced here: Level 6 and five completed cycles; explicit opt-in for ONE conservative or
// balanced operation; at most one delegated cycle in a rolling 24 h, inside the total two-completed-cycle limit; the
// six-hour wait still applies; the cost is reserved or deducted at scheduling with at least 100 G remaining; a single
// authorization expires within 24 h, never renews and never accrues a backlog; exactly-once settlement through the SAME
// settlement function as online play (settleOpportunity) — no multiplier, no elapsed-time earnings, no reinvestment, no
// XP; losses are possible; the return report itemises revenue, expenses and net.
//
// NOT approved (D8: "Reservation/cancellation/expiry semantics require explicit specification"): whether the cost is
// reserved or deducted, what a cancellation or an expiry returns, when within the window execution happens, and whether
// the market is committed at authorization or at execution. DELEGATED_SEMANTICS is null, so every function refuses to
// authorize or execute; tests pass an explicitly labelled hypothetical to exercise the machinery. Execution stays OFF.
import { policy as SW, opportunityGate, commitOpportunity, settleOpportunity } from "./phase-c-economics.mjs";

export const DELEGATED_POLICY = Object.freeze({ reference: "OC-A-001:D8", version: 1, minimumLevel: 6, minimumCompletedCycles: 5, plans: Object.freeze(["conservative", "balanced"]),
  maxDelegatedPerWindow: 1, windowMs: SW.windowMs, authorizationMaxMs: SW.windowMs, minimumRemainingG: SW.minimumRiskBalanceG });
export const DELEGATED_SEMANTICS = null;      // pending: reservation vs deduction, cancellation, expiry, execution timing, market commitment
const D = DELEGATED_POLICY;
const reject = (code) => { throw Object.assign(new Error(code), { code }); };
const whole = (n) => Number.isSafeInteger(n) && n >= 0;
const costOf = (plan) => SW.strategies[plan].stock * SW.strategies[plan].unitCostG + SW.strategies[plan].overheadG;

export function delegatedAvailability(semantics = DELEGATED_SEMANTICS) {
  return Object.freeze(semantics ? { available: true, reason: null } : { available: false, reason: "delegated_semantics_unspecified" });
}

/** Founder opt-in. Returns the reservation record to persist; nothing settles here. */
export function authorizeDelegated({ semantics = DELEGATED_SEMANTICS, level, completedCycles, plan, balanceG, now, expiresInMs, existing, delegatedAts, reservationId }) {
  if (!semantics) reject("delegated_semantics_unspecified");
  if (!Number.isSafeInteger(level) || level < D.minimumLevel) reject("level_required");
  if (!whole(completedCycles) || completedCycles < D.minimumCompletedCycles) reject("completed_cycles_required");
  if (!D.plans.includes(plan)) reject("plan_not_delegable");
  if (!whole(balanceG) || !whole(now) || !Array.isArray(delegatedAts)) reject("invalid_request");
  if (existing && existing.status === "authorized" && existing.expiresAt > now) reject("authorization_exists");          // one at a time, no backlog
  if (delegatedAts.filter((t) => t > now - D.windowMs).length >= D.maxDelegatedPerWindow) reject("delegated_limit");
  if (!whole(expiresInMs) || expiresInMs <= 0 || expiresInMs > D.authorizationMaxMs) reject("invalid_expiry");
  const reservedG = costOf(plan);
  if (balanceG - reservedG < D.minimumRemainingG) reject("insufficient_capital");
  return Object.freeze({ reservationId, plan, reservedG, mode: semantics.costMode, status: "authorized", authorizedAt: now, expiresAt: now + expiresInMs, settlement: null });
}

/**
 * Executes an authorized reservation at most once, through the online gate and settlement. `gate` is the canonical gate
 * snapshot (so the 6 h wait and the two-cycle limit are the online ones); market rolls come from the server.
 */
export function executeDelegated({ semantics = DELEGATED_SEMANTICS, reservation, gate, now, founderId, businessId, supplier, capacity, balanceG, marketRoll, forecastRoll }) {
  if (!semantics) reject("delegated_semantics_unspecified");
  if (!reservation || reservation.status !== "authorized") reject(reservation?.status === "settled" ? "already_settled" : "not_authorized");
  if (now > reservation.expiresAt) reject("authorization_expired");
  const number = opportunityGate(gate, now);                                     // throws cycle_wait / rolling_limit like online play
  const commitment = commitOpportunity({ founderId, businessId, gate, existing: null, now, marketRoll, forecastRoll });
  // With a deducted cost the balance already excludes it; settlement sees the pre-debit balance so the engine is identical.
  const before = reservation.mode === "deduct" ? balanceG + reservation.reservedG : balanceG;
  const outcome = settleOpportunity({ founderId, businessId, businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, supplier, capacity,
    balanceG: before, gate, commitment, number, version: SW.version, choiceId: reservation.plan, now });
  return Object.freeze({ reservation: Object.freeze({ ...reservation, status: "settled", settlement: outcome.number }), outcome, xp: 0 });
}

/** Cancellation and expiry release the reservation per the (pending) semantics; nothing is ever paid twice. */
export function releaseDelegated({ semantics = DELEGATED_SEMANTICS, reservation, now, reason }) {
  if (!semantics) reject("delegated_semantics_unspecified");
  if (!reservation || reservation.status !== "authorized") reject("not_authorized");
  if (reason === "expired" && now <= reservation.expiresAt) reject("not_expired");
  if (!["cancelled", "expired"].includes(reason)) reject("invalid_request");
  const refundG = reservation.mode === "deduct" ? (semantics[reason === "cancelled" ? "cancelRefund" : "expiryRefund"] ? reservation.reservedG : 0) : 0;
  return Object.freeze({ reservation: Object.freeze({ ...reservation, status: reason }), refundG });
}

/** Return-to-game summary from settled outcomes only (never from elapsed time). */
export function delegatedReport(outcomes) {
  const ops = outcomes.filter((o) => o.kind === "operated");
  const sum = (k) => ops.reduce((n, o) => n + o[k], 0);
  return Object.freeze({ operations: ops.length, revenueG: sum("revenueG"), expensesG: sum("costG"), netG: sum("netG"), unitsSold: sum("unitsSold"),
    unsoldWrittenDown: sum("unsoldUnits"), capitalChangeG: sum("netG"), xp: 0,
    lines: ops.map((o) => ({ number: o.number, plan: o.choiceId, market: o.market, revenueG: o.revenueG, costG: o.costG, netG: o.netG })) });
}
