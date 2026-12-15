#!/usr/bin/env node
// EA-03 evidence (offline, synthetic; activates nothing):
//   1. CE-13 remediation (FD-03): exhaustive check of the ACTUAL recoveryDecision for founders without a business.
//   2. Pre-business route (FD-03 / EA03-G04): Origin replay on the actual Origin model is the legitimate route below 100 G.
//   3. FD-05: discipline-lesson rate with recorded balance-at-resolution vs the trailing-pause rule, same seeds and cohorts.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { recoveryDecision } from "../server/v2/recovery-policy-candidate.mjs";
import { preBusinessComeback } from "./gwap-econometrics-flexible-alternatives.mjs";
import { COHORTS, runCohort } from "./gwap-econometrics-recovery-lifecycle.mjs";

const F = "founder", DAY = 86_400_000, WEEK = 7 * DAY, T0 = 1_800_000_000_000;
const assessment = (kind, now, score) => ({ id: `a-${kind}-${now}-${score}`, founderId: F, kind, score, verified: true, issuedAt: now - 60_000, completedAt: now, retryAllowed: true, disciplineVerified: true });
const grant = (at, before, total) => ({ founderId: F, assessmentId: `g-${at}`, kind: "comeback", at, balanceBeforeG: before, creditG: Math.min(250 - before, 500 - total), score: 100, xp: 0, policyVersion: 1, economicDenial: null });

/** Every balance below 100 G x grant history (none / one / two) x score x kind, for a founder WITHOUT a business. */
export function ce13Remediation() {
  const histories = { none: [], one: [grant(T0 - 2 * WEEK, 0, 0)], two: [grant(T0 - 3 * WEEK, 0, 0), grant(T0 - 2 * WEEK, 0, 250)] };
  const tally = {}; let states = 0, comebackAllowed = 0, sponsoredAllowedBeforeExhaustion = 0;
  for (const [h, history] of Object.entries(histories)) for (let b = 0; b < 100; b++) for (const score of [0, 70, 80, 90, 100]) for (const kind of ["comeback", "sponsored"]) {
    const d = recoveryDecision({ founderId: F, balanceG: b, now: T0, kind, history, integrityVerified: true, businessOwner: false, assessment: assessment(kind, T0, score) });
    states++; tally[`${h}:${kind}:${d.reason ?? "allowed"}`] = (tally[`${h}:${kind}:${d.reason ?? "allowed"}`] ?? 0) + 1;
    if (kind === "comeback" && d.allowed) comebackAllowed++;
    if (kind === "sponsored" && d.allowed && h !== "two") sponsoredAllowedBeforeExhaustion++;
  }
  // Control: the same states WITH a business still reach Comeback (the rule removes nothing from owners).
  let ownerComebackAllowed = 0;
  for (let b = 0; b < 100; b++) if (recoveryDecision({ founderId: F, balanceG: b, now: T0, kind: "comeback", history: [], integrityVerified: true, businessOwner: true, assessment: assessment("comeback", T0, 100) }).allowed) ownerComebackAllowed++;
  return { statesChecked: states, comebackAllowedWithoutBusiness: comebackAllowed, sponsoredAllowedBeforeExhaustionWithoutBusiness: sponsoredAllowedBeforeExhaustion,
    ownerComebackAllowedOf100: ownerComebackAllowed, decisionTally: tally };
}

/** Origin replay as the pre-business route: improvement-only credit, unlimited replays (actual Origin model via Sprint 02 study). */
export function preBusinessRoute(ce13 = ce13Remediation()) {
  const p = preBusinessComeback(), closed = ce13.comebackAllowedWithoutBusiness === 0;
  return { maximumSingleRunScoreG: p.maximumRunScoreG, entryCapitalG: 750, entryReachableByReplay: p.maximumRunScoreG >= 750,
    deliberateRouteEnablesEntryAfterFd03: closed ? 0 : null, capitalGainFromDeliberateRouteAfterFd03G: closed ? 0 : 250,
    honestProfiles: Object.fromEntries(Object.entries(p.profiles).map(([k, v]) => [k, { runs: v.runs, medianScoreG: v.medianScoreG, firstRunBelow100: v.honestFirstRunBelow100, firstRunBelowEntry: v.honestCannotEnter }])),
    classification: "A first run below 750 G is a skill plateau, not a rule lockout: replays are unlimited and any improvement is credited." };
}

/** FD-05: same cohorts and seeds; only the discipline basis changes. */
export function lessonRates({ founders = 5000, seed = 20261129 } = {}) {
  return COHORTS.map((c) => {
    const before = runCohort(c, { founders, seed }), after = runCohort(c, { founders, seed, balanceEvidence: true });
    return { supplier: c.supplier, strategy: c.strategy, regime: c.regime, profile: c.profile, adversarial: !!c.adversarial, distressed: before.distressed,
      lessonShareTrailingRule: before.lessonShareOfDistressed, lessonShareBalanceEvidence: after.lessonShareOfDistressed,
      stuckAtHorizonBefore: before.stuckAtHorizon, stuckAtHorizonAfter: after.stuckAtHorizon,
      recoveryGMaxBefore: before.recoveryGPerFounder.max, recoveryGMaxAfter: after.recoveryGPerFounder.max, invalidTransitions: before.invalidTransitions + after.invalidTransitions };
  });
}

export function runEa03Econometrics({ founders = 5000 } = {}) {
  let sourceCommit = null; try { sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { /* outside a checkout */ }
  const ce13 = ce13Remediation(), lessons = lessonRates({ founders }), honest = lessons.filter((x) => !x.adversarial), adv = lessons.filter((x) => x.adversarial);
  const results = { kind: "synthetic-model-not-player-evidence", seed: 20261129, foundersPerCohort: founders, policyChanged: false,
    ce13, preBusinessRoute: preBusinessRoute(ce13), lessonRates: lessons,
    lessonSummary: { honestMaxBefore: Math.max(...honest.map((x) => x.lessonShareTrailingRule ?? 0)), honestMaxAfter: Math.max(...honest.map((x) => x.lessonShareBalanceEvidence ?? 0)),
      adversarialBefore: adv.map((x) => x.lessonShareTrailingRule), adversarialAfter: adv.map((x) => x.lessonShareBalanceEvidence),
      invalidTransitions: lessons.reduce((a, x) => a + x.invalidTransitions, 0) } };
  return { ...results, runHash: createHash("sha256").update(JSON.stringify(results)).digest("hex"), sourceCommit };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), get = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const out = runEa03Econometrics({ founders: Number(get("--founders", 5000)) });
  if (get("--out")) writeFileSync(get("--out"), JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
