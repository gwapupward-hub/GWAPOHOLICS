#!/usr/bin/env node
// GwapEconometrics G3 — deterministic state reachability and permanent-lockout analysis. Offline, read-only.
//
// A founder is LOCKED OUT when no sequence of permitted actions can ever return them to a state where capital can be
// earned again: an owner who can operate (>= 100 G) or a non-owner who can open (>= 750 G). Every claim here is either an
// exhaustive search over a finite exact state space or a witness built from the real engine functions; nothing is
// inferred from "no failure observed". Recovery mechanics are evaluated as POLICY VARIANTS (specifications), never as
// implemented behaviour.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { policy as SW, openingDecision, gateStatus, commitOpportunity, settleOpportunity } from "../server/v2/phase-c-economics.mjs";
import { computeCredit, getOriginPolicy } from "../server/v2/origin-policy.mjs";
import { REGIME_POLICY_VERSION } from "../server/v2/origin-regime-policy.mjs";
import { regimeExtremes } from "./gwap-econometrics-origin.mjs";

const ORIGIN_CAP = 2500, FLOOR = SW.minimumRiskBalanceG, ENTRY = SW.entryCapitalG;
export const POLICY_VARIANTS = Object.freeze({
  "implemented-v2.1": { comeback: false, sponsored: false, description: "What the code does today: no recovery mechanic exists." },
  "approved-recovery-spec": { comeback: true, sponsored: "after-grants-exhausted", assetDenial: false, description: "OC-A-001 D7 Comeback plus OC-D-002 Sponsored, as written, no asset denial." },
  "approved-recovery-spec+asset-denial": { comeback: true, sponsored: "after-grants-exhausted", assetDenial: true, description: "As written, where the asset-aware Comeback rule denies an owner whose business assets are counted." },
  "proposed-sponsored-eligibility-fix": { comeback: true, sponsored: "after-grants-exhausted-or-comeback-ineligible", assetDenial: true, description: "PROPOSAL for review: Sponsored also opens when Comeback is ineligible, not only when exhausted." }
});

/**
 * Exhaustive search on the exact rule state (owner, capital, Origin headroom, grants used, cumulative granted, Comeback
 * eligibility). Origin replays credit any improvement up to the remaining headroom; Comeback tops up to 250 G (two
 * lifetime grants, 500 G cumulative); Sponsored adds <= 35 G per rolling seven days while below 100 G. The search
 * assumes perfect play and passed assessments, so a FALSE result is a rule-level lockout, not a skill outcome.
 */
export function routeExists(variant, start) {
  const v = POLICY_VARIANTS[variant];
  const seen = new Set(), queue = [start];
  while (queue.length) {
    const s = queue.shift(), key = `${s.owner}|${s.c}|${s.h}|${s.g}|${s.cum}`;
    if (seen.has(key)) continue; seen.add(key);
    if (s.owner ? s.c >= FLOOR : s.c >= ENTRY) return true;
    const next = [];
    if (s.h > 0) { const x = Math.min(s.h, (s.owner ? FLOOR : ENTRY) - s.c); next.push({ ...s, c: s.c + x, h: s.h - x }); }
    const comebackEligible = v.comeback && s.c < FLOOR && s.g < 2 && s.cum < 500 && !(v.assetDenial && s.owner);
    if (comebackEligible) { const x = Math.min(250 - s.c, 500 - s.cum); next.push({ ...s, c: s.c + x, g: s.g + 1, cum: s.cum + x }); }
    const exhausted = s.g >= 2 || s.cum >= 500;
    const sponsoredOpen = s.c < FLOOR && (v.sponsored === "after-grants-exhausted" ? exhausted : v.sponsored === "after-grants-exhausted-or-comeback-ineligible" ? (exhausted || !comebackEligible) : false);
    if (sponsoredOpen) { let c = s.c; for (const g of [20, 10, 5]) if (c < FLOOR) c += g; next.push({ ...s, c }); }   // one rolling week of claims, each only while below 100 G
    queue.push(...next);
  }
  return false;
}

/** Every owner below the floor and every non-owner below entry, for every headroom, grant count and eligibility. */
export function exhaustiveLockouts(variant) {
  const counter = { checked: 0, lockedOut: 0, examples: [] };
  for (const owner of [true, false]) for (let c = 0; c < (owner ? FLOOR : ENTRY); c++) for (let h = 0; h <= ORIGIN_CAP; h++) for (const [g, cum] of [[0, 0], [1, 250], [2, 500]]) {
    // Capital identity: a non-owner's capital is Origin credits plus grants, so best = c - cum and h = 2500 - best.
    if (!owner && h !== ORIGIN_CAP - (c - cum)) continue;
    if (!owner && c - cum < 0) continue;
    counter.checked++;
    if (!routeExists(variant, { owner, c, h, g, cum })) { counter.lockedOut++; if (counter.examples.length < 3) counter.examples.push({ owner, capitalG: c, originHeadroomG: h, grantsUsed: g, grantedG: cum }); }
  }
  return counter;
}

/** Exact maximum Sponsored issuance over a horizon (daily claims, >= 24 h apart, 20/10/5 by position in the trailing 7 days, <= 35 G per 7 days). */
export function sponsoredMaximum(days) {
  const ceilings = [20, 10, 5];
  let best = new Map([["", 0]]);                                     // trailing 6 days of amounts claimed (0 = none), joined
  for (let d = 0; d < days; d++) {
    const next = new Map();
    for (const [key, total] of best) {
      const window = key ? key.split(",").map(Number) : [];
      const k = window.filter((x) => x > 0).length, used = window.reduce((s, x) => s + x, 0);
      for (const claim of [0, Math.min(ceilings[k] ?? 0, 35 - used)]) {
        if (claim < 0) continue;
        const w = [...window, claim].slice(-6), nk = w.join(","), nt = total + claim;
        if ((next.get(nk) ?? -1) < nt) next.set(nk, nt);
      }
    }
    best = next;
  }
  return Math.max(...best.values());
}
/** Fewest days for Sponsored alone to lift a founder from `capital` to the 100 G floor (claims only while below it). */
export function sponsoredDaysToFloor(capital) {
  const ceilings = [20, 10, 5];
  let frontier = [{ c: capital, window: [] }];
  for (let d = 1; d <= 60; d++) {
    const next = [];
    for (const s of frontier) {
      const k = s.window.filter((x) => x > 0).length, used = s.window.reduce((a, b) => a + b, 0);
      const g = s.c < FLOOR ? Math.min(ceilings[k] ?? 0, 35 - used) : 0;
      for (const claim of g > 0 ? [0, g] : [0]) {
        const c = s.c + claim; if (c >= FLOOR) return d;
        next.push({ c, window: [...s.window, claim].slice(-6) });
      }
    }
    const dedupe = new Map(); for (const s of next) { const k = s.c + "|" + s.window.join(","); dedupe.set(k, s); } frontier = [...dedupe.values()];
  }
  return null;
}

/**
 * CE-1 witness from the REAL engine: a perfect Origin (2,500 G, nothing left to earn), the opening, then aggressive
 * plans into weak markets until the balance is below 100 G. Then every implemented action is tried and none adds capital.
 */
export function witnessExhaustedOwnerLockout(supplier = "scheduled") {
  const opening = openingDecision({ graduated: true, level: 5, balanceG: ORIGIN_CAP, existingBusiness: false, supplier });
  let balance = opening.balanceAfterG, now = 1_800_000_000_000, state = { lastNumber: 0, lastResolvedAt: null, lastOperatedAts: [] };
  const steps = [];
  while (balance >= FLOOR) {
    let st = gateStatus(state, now); if (!st.open) now = st.availableAt;
    const commitment = commitOpportunity({ founderId: "f", businessId: "b", gate: state, existing: null, now, marketRoll: 0, forecastRoll: 0 });   // weak market, weak forecast
    const plan = ["aggressive", "balanced", "conservative"].find((id) => balance >= Math.max(FLOOR, SW.strategies[id].stock * SW.strategies[id].unitCostG + SW.strategies[id].overheadG));
    const o = settleOpportunity({ founderId: "f", businessId: "b", businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, supplier, capacity: SW.capacity, balanceG: balance, gate: state, commitment, number: commitment.number, version: SW.version, choiceId: plan, now });
    steps.push({ plan, market: o.market, netG: o.netG, balanceAfterG: o.balanceAfterG });
    balance = o.balanceAfterG; state = { lastNumber: o.number, lastResolvedAt: o.at, lastOperatedAts: [o.at, ...state.lastOperatedAts].slice(0, 2) }; now = o.at + 60_000;
  }
  // Every implemented way to gain capital, attempted from the end state:
  const origin = getOriginPolicy(REGIME_POLICY_VERSION);
  const replayCredits = [0, 750, 1500, 2500].map((score) => computeCredit(origin, { verifiedScoreG: score, previousBestG: ORIGIN_CAP }).creditDeltaG);
  const operate = {};
  for (const plan of ["conservative", "balanced", "aggressive"]) {
    let st = gateStatus(state, now); if (!st.open) now = st.availableAt;
    const commitment = commitOpportunity({ founderId: "f", businessId: "b", gate: state, existing: null, now, marketRoll: 90, forecastRoll: 0 });
    try { settleOpportunity({ founderId: "f", businessId: "b", businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, supplier, capacity: SW.capacity, balanceG: balance, gate: state, commitment, number: commitment.number, version: SW.version, choiceId: plan, now }); operate[plan] = "allowed"; }
    catch (e) { operate[plan] = e.code ?? e.message; }
  }
  return { supplier, openingBalanceG: opening.balanceAfterG, steps: steps.length, endBalanceG: balance, lossPath: steps.map((s) => s.netG), originReplayCredits: replayCredits, operateAttempts: operate,
    otherImplementedSources: "none: pause moves no capital, a second business is not allowed, no recovery mechanic exists", lockedOut: replayCredits.every((c) => c === 0) && Object.values(operate).every((x) => x !== "allowed") };
}

export function runG3() {
  const variants = Object.fromEntries(Object.keys(POLICY_VARIANTS).map((v) => [v, { ...POLICY_VARIANTS[v], ...exhaustiveLockouts(v) }]));
  const ex = regimeExtremes();
  const results = {
    kind: "deterministic-analysis",
    originHeadroom: { regimeClasses: ex.length, minimumOfMaximumRunScore: Math.min(...ex.map((r) => r.max)), note: "Every one of the 32 regime classes can score 2,500, so a founder with headroom can always (with perfect play) be credited all of it." },
    nonOwnerIdentity: "A non-owner's capital is Origin credits (plus any grant): it never falls, so c = best + grants and headroom = 2,500 - best > 1,750 whenever c < 750. No non-owner can be rule-locked below 750 G; the gap is skill, not rules.",
    variants,
    sponsoredBounds: { maxIssuanceG: { days7: sponsoredMaximum(7), days30: sponsoredMaximum(30), days90: sponsoredMaximum(90), days365: sponsoredMaximum(365) },
      daysToFloorFrom: Object.fromEntries([0, 25, 50, 65, 80, 99].map((c) => [c, sponsoredDaysToFloor(c)])) },
    witnesses: { "CE-1": [witnessExhaustedOwnerLockout("scheduled"), witnessExhaustedOwnerLockout("flexible")] }
  };
  return { ...results, runHash: createHash("sha256").update(JSON.stringify(results)).digest("hex") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), i = args.indexOf("--out");
  const out = runG3();
  if (i >= 0) writeFileSync(args[i + 1], JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
