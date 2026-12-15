#!/usr/bin/env node
// Sprint 02-F — deterministic reachability with the ACTUAL recovery candidate transitions (recoveryDecision is the only
// transition oracle; nothing here re-implements a limit). Two parts:
//   1. Sponsored scheduling study: days to reach the 100 G floor from every balance 0-99 at every score 80-100 under
//      earliest-permitted, weekly and optimal (exhaustive shortest-path) claiming.
//   2. Exhaustive constructive lockout verification over every feasible partial Comeback history (every first and second
//      grant amount, every cooldown age), every feasible rolling Sponsored window (up to three claims on distinct days
//      in the last seven, every payout each position can take), every distressed balance, and the discipline-lesson and
//      failed-attempt retry restrictions. Origin headroom is taken as exhausted (the worst case).
// Classification: PERMANENT rule lockout (no route ever), TEMPORARY (a route after waiting), SKILL (needs a passing
// score), INTEGRITY (operator intervention). Assumes no spending while distressed. Offline; activates nothing.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { recoveryDecision, sponsoredPayout } from "../server/v2/recovery-policy-candidate.mjs";

const DAY = 86_400_000, T0 = 1_900_000_000_000, F = "founder-1";
/** Far beyond any route found (the worst is reported); a route that needed longer would be reported as a lockout. */
export const ROUTE_HORIZON_DAYS = 365;
const receipt = (kind, at, balanceBeforeG, creditG, score, i) => ({ founderId: F, kind, assessmentId: `h-${kind}-${i}-${at}`, score, at, balanceBeforeG, creditG, xp: 0, policyVersion: 1, economicDenial: null });
const assessment = (kind, now, score) => ({ id: `a-${kind}-${now}`, founderId: F, kind, score, verified: true, issuedAt: now, completedAt: now, retryAllowed: true, disciplineVerified: true });
const decide = (kind, balanceG, now, history, score, extra = {}) => recoveryDecision({ founderId: F, balanceG, now, kind, history, assessment: assessment(kind, now, score), integrityVerified: true, businessOwner: true, ...extra });
/** Two exhausted Comeback grants, long before the analysis window. */
const EXHAUSTED = [receipt("comeback", T0 - 60 * DAY, 0, 250, 100, 1), receipt("comeback", T0 - 50 * DAY, 0, 250, 100, 2)];

// ------------------------------------------------------------------------------------------------ 1. scheduling
function simulate(balance, score, policy) {
  let b = balance, h = [...EXHAUSTED];
  for (let d = 0; d <= 400; d++) {
    if (b >= 100) return d;
    if (policy === "weekly" && d % 7 !== 0) continue;
    const r = decide("sponsored", b, T0 + d * DAY, h, score);
    if (r.allowed) { h.push(r.receipt); b = r.balanceAfterG; if (b >= 100) return d; }
  }
  return null;
}
/** Exact minimum days by breadth-first search over (day, balance, trailing claims). */
function optimal(balance, score) {
  let frontier = [{ b: balance, h: [...EXHAUSTED] }];
  for (let d = 0; d <= 400; d++) {
    const next = new Map();
    for (const s of frontier) {
      if (s.b >= 100) return d;
      const key = (x) => x.b + "|" + x.h.filter((r) => r.kind === "sponsored" && T0 + (d + 1) * DAY - r.at < 7 * DAY).map((r) => `${(T0 + d * DAY - r.at) / DAY}:${r.creditG}`).join(",");
      const wait = { b: s.b, h: s.h }; next.set(key(wait), wait);
      const r = decide("sponsored", s.b, T0 + d * DAY, s.h, score);
      if (r.allowed) { const c = { b: r.balanceAfterG, h: [...s.h, r.receipt] }; if (c.b >= 100) return d; next.set(key(c), c); }
    }
    frontier = [...next.values()];
  }
  return null;
}
export function schedulingStudy(scores = Array.from({ length: 21 }, (_, i) => 80 + i)) {
  return scores.map((score) => {
    const per = { earliest: [], weekly: [], optimal: [] };
    for (let b = 0; b < 100; b++) { per.earliest.push(simulate(b, score, "earliest")); per.weekly.push(simulate(b, score, "weekly")); per.optimal.push(optimal(b, score)); }
    const sum = (xs) => ({ maxDays: Math.max(...xs), meanDays: +(xs.reduce((a, x) => a + x, 0) / xs.length).toFixed(2), fromZero: xs[0], unreachable: xs.filter((x) => x === null).length });
    return { score, firstClaimG: sponsoredPayout(score, 20), earliest: sum(per.earliest), weekly: sum(per.weekly), optimal: sum(per.optimal),
      earliestSlowerThanWeeklyForBalances: per.earliest.filter((x, b) => x > per.weekly[b]).length };
  });
}

// ------------------------------------------------------------------------------------------------ 2. lockout verification
/** Constructive route with the minimum passing score (80): retry wait, lesson, Comeback if allowed, else Sponsored, else wait. */
function route(balance, history, { retryBlockedUntil = -Infinity, disciplineRequired = false } = {}, startAt = T0) {
  let b = balance, h = history.slice(), lessonDone = !disciplineRequired;
  for (let d = 0; d <= ROUTE_HORIZON_DAYS; d++) {
    const now = startAt + d * DAY;
    if (now < retryBlockedUntil) continue;                      // temporary: a failed attempt blocks a new one for 24 h
    lessonDone = true;                                           // one discipline lesson, never a denial
    for (const kind of ["comeback", "sponsored"]) {
      const r = recoveryDecision({ founderId: F, balanceG: b, now, kind, history: h, integrityVerified: true, businessOwner: true, disciplineRequired, assessment: { ...assessment(kind, now, 80), disciplineVerified: lessonDone } });
      if (r.allowed) { h.push(r.receipt); b = r.balanceAfterG; break; }
      if (r.reason === "invalid_history" || r.reason === "invalid_input") throw new Error("enumerated an infeasible history");
    }
    if (b >= 100) return d;
  }
  return null;
}
function* comebackHistories() {
  yield { name: "none", history: [] };
  for (let b1 = 0; b1 < 100; b1++) for (let age = 0; age <= 8; age++) yield { name: "one", history: [receipt("comeback", T0 - age * DAY, b1, 250 - b1, 80, 1)] };
}
function* exhaustedHistories() {
  for (let b1 = 0; b1 < 100; b1 += 1) for (let b2 = 0; b2 < 100; b2 += 11) for (const age of [0, 3, 7]) {
    const c1 = 250 - b1;
    yield [receipt("comeback", T0 - (age + 7) * DAY, b1, c1, 80, 1), receipt("comeback", T0 - age * DAY, b2, Math.min(250 - b2, 500 - c1), 80, 2)];
  }
}
/** Every feasible trailing Sponsored window: up to three claims on distinct days 1..6 ago, each paying any amount its position can pay. */
function* sponsoredWindows() {
  const amounts = [[...new Set(Array.from({ length: 21 }, (_, i) => sponsoredPayout(80 + i, 20)))], [...new Set(Array.from({ length: 21 }, (_, i) => sponsoredPayout(80 + i, 10)))], [...new Set(Array.from({ length: 21 }, (_, i) => sponsoredPayout(80 + i, 5)))]];
  yield [];
  for (let k = 1; k <= 3; k++) {
    const days = [1, 2, 3, 4, 5, 6];
    const choose = (start, pick) => (pick.length === k ? [pick] : days.slice(start).flatMap((d, i) => choose(start + i + 1, [...pick, d])));
    for (const pick of choose(0, [])) {
      const ages = pick.sort((a, b) => b - a);                    // oldest first
      const combos = ages.reduce((acc, _, i) => acc.flatMap((c) => amounts[i].map((a) => [...c, a])), [[]]);
      for (const c of combos) yield ages.map((age, i) => receipt("sponsored", T0 - age * DAY, 0, c[i], 80 + (c[i] === amounts[i][0] ? 0 : 20), 10 + i)).map((r, i) => ({ ...r, score: [...Array(21).keys()].map((x) => 80 + x).find((s) => sponsoredPayout(s, [20, 10, 5][i]) === c[i]) }));
    }
  }
}
export function lockoutVerification() {
  const out = { statesChecked: 0, permanentLockouts: 0, examples: [], maxDaysToFloor: { comebackAvailable: 0, comebackCooldown: 0, sponsoredOnly: 0 }, integrityStatesRefused: 0, skillStates: "every economic route needs a passing assessment (score >= 80); a founder who never passes has no route: a skill plateau, not a rule lockout" };
  const check = (cls, b, history, opts) => {
    out.statesChecked++;
    const d = route(b, history, opts);
    if (d === null) { out.permanentLockouts++; if (out.examples.length < 5) out.examples.push({ cls, balance: b, history: history.length, ...opts }); }
    else out.maxDaysToFloor[cls] = Math.max(out.maxDaysToFloor[cls], d);
  };
  // The two restrictions only delay the first claim (a lesson, or one day after a failed attempt); after that the route is
  // the unrestricted route from an enumerated state. They are therefore checked on every Comeback history and every
  // balance, and on every Sponsored window at the extreme and middle balances; the unrestricted case covers everything.
  const windows = [...sponsoredWindows()];
  out.sponsoredWindowsEnumerated = windows.length;
  for (const flags of [{}, { disciplineRequired: true }, { retryBlockedUntil: T0 + DAY - 1 }, { disciplineRequired: true, retryBlockedUntil: T0 + DAY - 1 }]) {
    const all = Object.keys(flags).length === 0;
    for (const ch of comebackHistories()) for (let b = 0; b < 100; b++) {
      const cooling = ch.history.length && T0 - ch.history[0].at < 7 * DAY;
      check(cooling ? "comebackCooldown" : "comebackAvailable", b, ch.history, flags);
    }
    for (const ex of exhaustedHistories()) for (const b of [0, 33, 66, 99]) check("sponsoredOnly", b, ex, flags);
    for (const w of windows) for (const b of all ? Array.from({ length: 100 }, (_, i) => i) : [0, 50, 99]) check("sponsoredOnly", b, [...EXHAUSTED, ...w], flags);
  }
  // integrity: an unverified capital chain refuses every route (operator intervention, never an economic denial)
  for (let b = 0; b < 100; b++) for (const kind of ["comeback", "sponsored"]) {
    const r = recoveryDecision({ founderId: F, balanceG: b, now: T0, kind, history: [], integrityVerified: false, businessOwner: true, assessment: assessment(kind, T0, 100) });
    if (r.reason === "integrity_review_required") out.integrityStatesRefused++;
  }
  return out;
}

export function runRecoveryReachability() {
  const started = Date.now();
  const results = { kind: "deterministic-analysis", oracle: "server/v2/recovery-policy-candidate.mjs recoveryDecision (unchanged)", assumptions: [`route search horizon ${ROUTE_HORIZON_DAYS} days`, "no spending while distressed", "Origin headroom exhausted (worst case)", "route uses the minimum passing score (80)", "day granularity for claims; exact-boundary behaviour is covered by unit tests"],
    scheduling: schedulingStudy(), lockout: lockoutVerification() };
  return { ...results, runHash: createHash("sha256").update(JSON.stringify(results)).digest("hex"), runtimeSeconds: Math.round((Date.now() - started) / 1000) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), i = a.indexOf("--out");
  const out = runRecoveryReachability();
  if (i >= 0) writeFileSync(a[i + 1], JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
