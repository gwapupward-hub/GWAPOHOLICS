#!/usr/bin/env node
// Sprint 02-F (handoff "G2 rerun with candidate curves"): business owners through 90 days of operations with the ACTUAL
// recovery candidate as the only recovery oracle (server/v2/recovery-policy-candidate.mjs recoveryDecision, unchanged) and
// the actual discipline indicator (server/v2/recovery-discipline-candidate.mjs). The Sprint 01 G2 model paid every passed
// Sponsored claim its full ceiling; here a claim pays floor(ceiling*(score-60)/40) for the score actually drawn.
//
// ASSUMPTIONS (behaviour model, not player evidence):
//   * Owners start right after opening (250 G) with Origin headroom EXHAUSTED (worst case: no replay credit).
//   * An assessment has 10 questions; each is answered correctly with the profile's probability (strong 0.95, typical 0.85,
//     weak 0.70). Score = 10 x correct; >= 80 passes. A failure blocks a new attempt for 24 h. A flagged founder takes one
//     extra discipline lesson (another assessment) before claiming; it never denies.
//   * A recovery attempt is made at every opportunity while below 100 G; nothing is spent while distressed.
// Offline and synthetic. Activates nothing.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { operate } from "./gwap-econometrics-lifecycle.mjs";
import { G1_STRATEGIES, unit } from "./gwap-econometrics-g1.mjs";
import { STRATEGIES } from "./simulate-phase-c-business.mjs";
import { recoveryDecision } from "../server/v2/recovery-policy-candidate.mjs";
import { indicatorFromDecisions, DISCIPLINE_WINDOW_MS } from "../server/v2/recovery-discipline-candidate.mjs";

const DAY = 86_400_000, F = "founder";
export const PROFILES = Object.freeze({ strong: 0.95, typical: 0.85, weak: 0.7 });
const fnOf = (s) => { const v = G1_STRATEGIES[s]; return typeof v === "string" ? STRATEGIES[v] : v; };

function score(seed, founder, k, p) { let c = 0; for (let q = 0; q < 10; q++) c += unit(seed, founder, 10_000 + k * 10 + q, 57) < p; return c * 10; }

export function recoveryLifecycle({ seed, founder, supplier, strategy, regime = "baseline", profile = "typical", days = 90, balanceEvidence = false, businessOwner = true }) {
  const p = PROFILES[profile], base = fnOf(strategy), log = [], history = [];
  const r = { comebackG: 0, comebackGrants: 0, sponsoredG: 0, sponsoredClaims: 0, attempts: 0, failures: 0, disciplineLessons: 0, distressEpisodes: 0, recoveredEpisodes: 0,
    distressedDays: 0, maxSingleEpisodeDays: 0, invalid: 0, denials: {} };
  let k = 0, retryAt = -Infinity, since = null, lastPassAt = -Infinity;
  const recorder = (view) => { const c = base(view); log.push(balanceEvidence ? { at: view.now ?? null, forecast: view.forecast, choice: c, balanceG: view.balance } : { at: view.now ?? null, forecast: view.forecast, choice: c }); return c; };
  const onDistress = ({ now, balance }) => {
    if (since === null) { since = now; r.distressEpisodes++; }
    if (now < retryAt) return 0;
    const recent = log.slice(-12);                                        // the decisions of roughly the last seven days
    const disciplineRequired = indicatorFromDecisions(recent).invertedForecastUse;
    let lessonDone = !disciplineRequired;
    if (disciplineRequired) { r.disciplineLessons++; r.attempts++; const s = score(seed, founder, k++, p); if (s < 80) { r.failures++; retryAt = now + DAY; return 0; } lessonDone = true; }
    for (const kind of ["comeback", "sponsored"]) {
      const s = score(seed, founder, k++, p);
      const issuedAt = Math.max(now - 60_000, lastPassAt);
      const d = recoveryDecision({ founderId: F, balanceG: balance, now, kind, history, integrityVerified: true, businessOwner, disciplineRequired,
        assessment: { id: `a${k}`, founderId: F, kind, score: s, verified: true, issuedAt, completedAt: now, retryAllowed: true, disciplineVerified: lessonDone } });
      if (d.reason === "invalid_history" || d.reason === "invalid_input" || d.reason === "invalid_assessment") { r.invalid++; return 0; }
      if (["comeback_exhausted", "comeback_route_available", "not_distressed"].includes(d.reason)) continue;   // route not open: no attempt counted
      r.attempts++;
      if (d.reason === "assessment_failed") { r.failures++; retryAt = now + DAY; return 0; }
      if (!d.allowed) { r.denials[d.reason] = (r.denials[d.reason] ?? 0) + 1; continue; }
      history.push(d.receipt); lastPassAt = now;
      if (kind === "comeback") { r.comebackG += d.creditG; r.comebackGrants++; } else { r.sponsoredG += d.creditG; r.sponsoredClaims++; }
      if (d.balanceAfterG >= 100) { r.recoveredEpisodes++; const span = (now - since) / DAY; r.distressedDays += span; r.maxSingleEpisodeDays = Math.max(r.maxSingleEpisodeDays, span); since = null; }
      return d.creditG;
    }
    return 0;
  };
  const o = operate({ seed, founder, supplier, strategy: recorder, regime, days, balance: 250, onDistress });
  const end = 1_800_000_000_000 + days * DAY;
  if (since !== null) { const span = (end - since) / DAY; r.distressedDays += span; r.maxSingleEpisodeDays = Math.max(r.maxSingleEpisodeDays, span); }
  return { ...r, endBalance: o.endBalance, stuckAtHorizon: o.endBalance < 100, recoveryG: r.comebackG + r.sponsoredG };
}
void DISCIPLINE_WINDOW_MS;

const q = (xs, f) => { const s = xs.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil(f * s.length) - 1))]; };
export function runCohort(c, { founders, seed, balanceEvidence = false }) {
  const rows = Array.from({ length: founders }, (_, f) => recoveryLifecycle({ seed, founder: f, ...c, balanceEvidence }));
  const sum = (k) => rows.reduce((a, x) => a + x[k], 0), distressed = rows.filter((x) => x.distressEpisodes > 0);
  const denials = {}; for (const x of rows) for (const [d, n] of Object.entries(x.denials)) denials[d] = (denials[d] ?? 0) + n;
  return { ...c, founders, distressed: distressed.length, invalidTransitions: sum("invalid"),
    recoveryGPerFounder: { mean: +(sum("recoveryG") / founders).toFixed(2), p99: q(rows.map((x) => x.recoveryG), 0.99), max: Math.max(...rows.map((x) => x.recoveryG)) },
    sponsoredGPerFounder: { mean: +(sum("sponsoredG") / founders).toFixed(2), max: Math.max(...rows.map((x) => x.sponsoredG)) },
    comebackGrants: sum("comebackGrants"), sponsoredClaims: sum("sponsoredClaims"), attempts: sum("attempts"), failures: sum("failures"), disciplineLessons: sum("disciplineLessons"),
    lessonShareOfDistressed: distressed.length ? +(distressed.filter((x) => x.disciplineLessons > 0).length / distressed.length).toFixed(4) : null,
    recoveredEpisodeShare: sum("distressEpisodes") ? +(sum("recoveredEpisodes") / sum("distressEpisodes")).toFixed(4) : null,
    stuckAtHorizon: rows.filter((x) => x.stuckAtHorizon).length, maxSingleEpisodeDays: +Math.max(0, ...rows.map((x) => x.maxSingleEpisodeDays)).toFixed(2), denials };
}

export const COHORTS = [
  ...["scheduled", "flexible"].flatMap((supplier) => ["conservative", "adaptive", "aggressive", "novice"].flatMap((strategy) => ["baseline", "recession"].map((regime) => ({ supplier, strategy, regime, profile: "typical" })))),
  ...["strong", "weak"].map((profile) => ({ supplier: "flexible", strategy: "aggressive", regime: "recession", profile })),
  ...["scheduled", "flexible"].map((supplier) => ({ supplier, strategy: "adversarial-distress-seeking", regime: "baseline", profile: "strong", adversarial: true }))
];
export function runRecoveryLifecycle({ founders = 5000, seed = 20261129 } = {}) {
  const cohorts = COHORTS.map((c) => runCohort(c, { founders, seed }));
  const honest = cohorts.filter((c) => !c.adversarial), adv = cohorts.filter((c) => c.adversarial);
  const out = { kind: "synthetic-behaviour-model-not-player-evidence", seed, foundersPerCohort: founders, days: 90, oracle: "recoveryDecision (unchanged)",
    bounds: { comebackPerFounderMaxG: 500, sponsoredPerRolling7dMaxG: 35, sponsoredOver90dExactMaxG: 370 },   // 370: exact optimum, G3 register section 4
    cohorts,
    antiFarming: { adversaryMaxRecoveryG: Math.max(...adv.map((c) => c.recoveryGPerFounder.max)), honestMaxRecoveryG: Math.max(...honest.map((c) => c.recoveryGPerFounder.max)),
      adversaryLessonShare: adv.map((c) => c.lessonShareOfDistressed), honestLessonShareMax: Math.max(...honest.map((c) => c.lessonShareOfDistressed ?? 0)),
      invalidTransitions: cohorts.reduce((a, c) => a + c.invalidTransitions, 0) } };
  return { ...out, runHash: createHash("sha256").update(JSON.stringify(out)).digest("hex") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), i = a.indexOf("--out"), n = a.indexOf("--founders");
  const out = runRecoveryLifecycle(n >= 0 ? { founders: Number(a[n + 1]) } : {});
  if (i >= 0) writeFileSync(a[i + 1], JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
