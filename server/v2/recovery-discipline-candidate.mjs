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
export const DISCIPLINE_WINDOW_MS = 7 * 86_400_000;
export function indicatorFromDecisions(all) {
  const decisions = all.slice(0, all.findLastIndex((d) => d.choice !== "pause") + 1);
  const risky = decisions.filter((d) => d.forecast === "weak" && d.choice !== "conservative" && d.choice !== "pause").length;
  const nonWeakOperated = decisions.filter((d) => d.forecast !== "weak" && d.choice !== "pause").length;
  const nonWeakPaused = decisions.filter((d) => d.forecast !== "weak" && d.choice === "pause").length;
  return { risky, nonWeakOperated, nonWeakPaused, invertedForecastUse: risky >= 2 && nonWeakOperated === 0 && nonWeakPaused >= 1 };
}
