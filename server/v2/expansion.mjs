// EA-03 (FD-07) — Streetwear & Resale capacity expansion. Pure domain; the founder service settles it atomically.
//
// OC-A-001 D5 terms, unchanged: one 300 G upgrade, +4 capacity (10 -> 14), Level 6+, at least five settled cycles, at least
// 100 G cumulative net operating profit, at least 250 G remaining after the upgrade. No guaranteed returns, no XP (D6 lists
// no expansion award).
//
// FD-07 replaces D5's undefined "no active recovery restriction" with a CURRENT financial-distress assessment from
// canonical records: the D7 health state must be healthy (>= 250 G), and no market opportunity may be committed but
// unresolved (an unsettled economic operation). Receiving Comeback or Sponsored assistance in the past is not a
// condition at all, so a recovered founder who meets the terms can expand. No new threshold is introduced: 250 G is the
// D5 remaining-balance term and the D7 healthy boundary.
import { policy as SW, health } from "./phase-c-economics.mjs";

export const expansionPolicy = Object.freeze({
  reference: "OC-A-001:D5;EA-03:FD-07", version: 1, upgradeId: "streetwear-capacity-14", costG: 300, extraCapacity: 4,
  minimumLevel: 6, minimumSettledCycles: 5, minimumCumulativeNetG: 100, minimumBalanceAfterG: 250
});
const E = expansionPolicy;

/** Capacity from the stored upgrade receipts. Any receipt other than the single approved upgrade fails closed. */
export function capacityOf(upgrades) {
  if (!Array.isArray(upgrades) || upgrades.length > 1) throw Object.assign(new Error("invalid_history"), { code: "invalid_history" });
  for (const u of upgrades) if (u.upgradeId !== E.upgradeId || u.extraCapacity !== E.extraCapacity || u.costG !== E.costG) throw Object.assign(new Error("invalid_history"), { code: "invalid_history" });
  return SW.capacity + upgrades.length * E.extraCapacity;
}

const whole = (n) => Number.isSafeInteger(n) && n >= 0;

/**
 * Every condition is evaluated and reported, so the player sees all that is missing at once. `reasons` is ordered and
 * stable; the first one is the error a command returns. A missing or unknown level is never treated as met.
 */
export function expansionDecision({ level, balanceG, settledCycles, cumulativeNetG, upgrades, openOpportunity }) {
  if (!whole(balanceG) || !whole(settledCycles) || !Number.isSafeInteger(cumulativeNetG) || typeof openOpportunity !== "boolean") {
    throw Object.assign(new Error("invalid_capital"), { code: "invalid_capital" });
  }
  const capacity = capacityOf(upgrades);
  const reasons = [];
  if (capacity > SW.capacity) reasons.push("already_expanded");
  if (!Number.isSafeInteger(level) || level < E.minimumLevel) reasons.push("level_required");
  if (settledCycles < E.minimumSettledCycles) reasons.push("settled_cycles_required");
  if (cumulativeNetG < E.minimumCumulativeNetG) reasons.push("cumulative_profit_required");
  const status = health(balanceG);
  if (status !== "healthy") reasons.push("financial_distress");
  if (openOpportunity) reasons.push("unsettled_operation");
  if (balanceG - E.costG < E.minimumBalanceAfterG) reasons.push("insufficient_capital");
  return Object.freeze({
    eligible: reasons.length === 0, reasons: Object.freeze(reasons), capacity, capacityAfter: capacity + (reasons.length ? 0 : E.extraCapacity),
    health: status, balanceBeforeG: balanceG, balanceAfterG: reasons.length ? balanceG : balanceG - E.costG, xp: 0,
    progress: Object.freeze({ level: Number.isSafeInteger(level) ? level : null, settledCycles, cumulativeNetG })
  });
}
