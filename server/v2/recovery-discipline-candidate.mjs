// INACTIVE CANDIDATE (OC-E-001 E1 Recovery Discipline). Derived from simulated decision distributions
// (scripts/gwap-econometrics-discipline.mjs): over the 7 days before a claim, "inverted forecast use" means at least two
// operations larger than conservative into WEAK forecasts, no operation on a normal or strong forecast, and at least one
// pause on one. The consequence of a flag is ONE additional lesson before the claim; it never denies, delays beyond the
// lesson, accuses, or bans. Legitimate losses (forecasts that turned out wrong, conservative plans, honest aggression)
// do not match the pattern.
//
// Decisions are in chronological order. Pauses AFTER the founder's last operation are ignored: below the 100 G risk floor
// no plan is affordable, so those pauses are forced, not choices (Sprint 02-F lifecycle rerun found that counting them
// flagged honest founders after their first distress).
//
// EA-03 (FD-05, CE-10): when EVERY decision in the window carries its authoritative balance at resolution
// (`balanceG`, migration 008), a pause is excluded exactly when it was forced: the balance was below the 100 G risk floor,
// which is also the cost of the cheapest plan, so no operation was possible. Pauses with 100 G or more are real choices
// wherever they occur. Without complete evidence (legacy rows) the trailing-pause rule above still applies.
export const DISCIPLINE_WINDOW_MS = 7 * 86_400_000;
export const FORCED_PAUSE_BELOW_G = 100;
const hasBalance = (d) => Number.isSafeInteger(d.balanceG) && d.balanceG >= 0;
export function indicatorFromDecisions(all) {
  const evidenced = all.length > 0 && all.every(hasBalance);
  const decisions = evidenced
    ? all.filter((d) => !(d.choice === "pause" && d.balanceG < FORCED_PAUSE_BELOW_G))
    : all.slice(0, all.findLastIndex((d) => d.choice !== "pause") + 1);
  const risky = decisions.filter((d) => d.forecast === "weak" && d.choice !== "conservative" && d.choice !== "pause").length;
  const nonWeakOperated = decisions.filter((d) => d.forecast !== "weak" && d.choice !== "pause").length;
  const nonWeakPaused = decisions.filter((d) => d.forecast !== "weak" && d.choice === "pause").length;
  return { basis: evidenced ? "balance_at_resolution" : "trailing_pause_rule", risky, nonWeakOperated, nonWeakPaused, invertedForecastUse: risky >= 2 && nonWeakOperated === 0 && nonWeakPaused >= 1 };
}
