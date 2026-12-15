// EA-03 FD-06 (Story Mode) and FD-08 (delegated operations): inactive candidates. These tests prove the approved
// ceilings and exactly-once mechanics, and that both stay closed while the unapproved semantics are null.
import test from "node:test";
import assert from "node:assert/strict";
import { STORY_POLICY, STORY_SCORING, storyAvailability, storyEntitlement, settleChapter } from "../server/v2/story-mode-candidate.mjs";
import { DELEGATED_POLICY, DELEGATED_SEMANTICS, delegatedAvailability, authorizeDelegated, executeDelegated, releaseDelegated, delegatedReport } from "../server/v2/delegated-operations-candidate.mjs";
import { policy as SW } from "../server/v2/phase-c-economics.mjs";

const TEST_SCORER = Object.freeze({ id: "test-only-not-canonical" });           // stands in for the pending approved scorer
const code = (c) => (e) => e.code === c;
const ev = (completionG, masteryG = 0) => ({ completed: completionG > 0 || masteryG > 0, completionG, mastered: masteryG > 0, masteryG });

test("FD-06: Story Mode stays closed until scoring is approved; D2 values are exact", () => {
  assert.equal(STORY_SCORING, null);
  assert.deepEqual(storyAvailability(), { available: false, reason: "story_scoring_unspecified" });
  assert.throws(() => settleChapter({ chapterId: "the-opportunity", receipts: [], evaluation: ev(100), originCreditedG: 0, sourceId: "r1" }), code("story_scoring_unspecified"));
  assert.deepEqual([...STORY_POLICY.chapters], ["the-opportunity", "the-negotiation", "the-setback", "the-comeback", "the-foundation"]);
  const p = STORY_POLICY;
  assert.deepEqual([p.completionMaxG, p.completionXp, p.masteryMaxG, p.masteryXp, p.chapterMaxG, p.chapterMaxXp, p.campaignMaxG, p.campaignMaxXp, p.combinedOriginStoryCeilingG],
    [100, 50, 50, 25, 150, 75, 750, 375, 3250]);
});

test("FD-06: improvement-only credit, XP once per kind, no duplicate rewards for equal or worse play", () => {
  const s = (receipts, evaluation, sourceId, originCreditedG = 0) => settleChapter({ chapterId: "the-setback", receipts, evaluation, originCreditedG, scoring: TEST_SCORER, sourceId });
  const r = [];
  r.push(...s(r, ev(60), "a"));
  assert.deepEqual(r.map((x) => [x.kind, x.creditG, x.xp]), [["completion", 60, 50]]);
  assert.deepEqual(s(r, ev(60), "b"), []);                                   // equal: nothing
  assert.deepEqual(s(r, ev(40), "c"), []);                                   // worse: nothing, no confiscation
  r.push(...s(r, ev(90, 30), "d"));
  assert.deepEqual(r.slice(1).map((x) => [x.kind, x.creditG, x.xp]), [["completion", 30, 0], ["mastery", 30, 25]]);
  r.push(...s(r, ev(100, 50), "e"));
  const e = storyEntitlement(r);
  assert.deepEqual([e.best["the-setback"].completionG, e.best["the-setback"].masteryG, e.totalG, e.totalXp], [100, 50, 150, 75]);
  assert.deepEqual(s(r, ev(100, 50), "f"), []);                              // chapter maxed
  assert.equal(new Set(r.map((x) => x.awardId)).size, r.length);
});

test("FD-06: campaign 750/375 and combined Origin+Story 3,250 G ceilings hold; invalid input fails closed", () => {
  let r = [];
  for (const c of STORY_POLICY.chapters) r.push(...settleChapter({ chapterId: c, receipts: r, evaluation: ev(100, 50), originCreditedG: 0, scoring: TEST_SCORER, sourceId: "x" }));
  const e = storyEntitlement(r);
  assert.deepEqual([e.totalG, e.totalXp], [750, 375]);
  // A founder with 2,500 G of Origin credit: the combined ceiling (3,250) binds before the campaign ceiling.
  r = [];
  for (const c of STORY_POLICY.chapters) r.push(...settleChapter({ chapterId: c, receipts: r, evaluation: ev(100, 50), originCreditedG: 2500, scoring: TEST_SCORER, sourceId: "y" }));
  assert.equal(storyEntitlement(r).totalG, 750);
  const capped = settleChapter({ chapterId: "the-opportunity", receipts: [], evaluation: ev(100), originCreditedG: 2500, scoring: TEST_SCORER, sourceId: "z" });
  assert.equal(capped[0].creditG, 100);
  const s = (evaluation, extra = {}) => () => settleChapter({ chapterId: "the-opportunity", receipts: [], evaluation, originCreditedG: 0, scoring: TEST_SCORER, sourceId: "q", ...extra });
  assert.throws(s({ completed: true, completionG: 101, mastered: false, masteryG: 0 }), code("invalid_evaluation"));
  assert.throws(s({ completed: false, completionG: 0, mastered: true, masteryG: 10 }), code("invalid_evaluation"));
  assert.throws(s(ev(10), { chapterId: "chapter-six" }), code("invalid_request"));
  assert.throws(s(ev(10), { originCreditedG: 2501 }), code("invalid_capital"));
  assert.throws(() => storyEntitlement([{ awardId: "a", chapterId: "the-opportunity", kind: "completion", creditG: 101, xp: 50 }]), code("invalid_history"));
  assert.throws(() => storyEntitlement([{ awardId: "a", chapterId: "the-opportunity", kind: "mastery", creditG: 10, xp: 25 }]), code("invalid_history"));
});

// ---- FD-08 delegated operations --------------------------------------------------------------------------------
const H = 3600000, T0 = 1_900_000_000_000;
const HYPOTHETICAL = Object.freeze({ costMode: "deduct", cancelRefund: true, expiryRefund: true, label: "test-only hypothetical; not approved" });
const auth = (over = {}) => authorizeDelegated({ semantics: HYPOTHETICAL, level: 6, completedCycles: 5, plan: "conservative", balanceG: 600, now: T0,
  expiresInMs: 12 * H, existing: null, delegatedAts: [], reservationId: "res-1", ...over });
const gate = (over = {}) => ({ lastNumber: 7, lastOperatedAts: [], lastResolvedAt: T0 - 7 * H, ...over });

test("FD-08: delegated execution is disabled while the D8 semantics are unspecified", () => {
  assert.equal(DELEGATED_SEMANTICS, null);
  assert.deepEqual(delegatedAvailability(), { available: false, reason: "delegated_semantics_unspecified" });
  assert.throws(() => authorizeDelegated({ level: 6, completedCycles: 5, plan: "conservative", balanceG: 600, now: T0, expiresInMs: H, existing: null, delegatedAts: [], reservationId: "r" }), code("delegated_semantics_unspecified"));
  assert.throws(() => executeDelegated({ reservation: {} }), code("delegated_semantics_unspecified"));
  assert.throws(() => releaseDelegated({ reservation: {} }), code("delegated_semantics_unspecified"));
  assert.deepEqual([DELEGATED_POLICY.minimumLevel, DELEGATED_POLICY.minimumCompletedCycles, DELEGATED_POLICY.maxDelegatedPerWindow, DELEGATED_POLICY.minimumRemainingG], [6, 5, 1, 100]);
});

test("FD-08: authorization enforces D8 eligibility, one-at-a-time, the rolling limit and the 100 G remainder", () => {
  const r = auth();
  assert.deepEqual([r.status, r.reservedG, r.expiresAt], ["authorized", 100, T0 + 12 * H]);
  assert.throws(() => auth({ level: 5 }), code("level_required"));
  assert.throws(() => auth({ completedCycles: 4 }), code("completed_cycles_required"));
  assert.throws(() => auth({ plan: "aggressive" }), code("plan_not_delegable"));
  assert.throws(() => auth({ existing: r }), code("authorization_exists"));
  assert.throws(() => auth({ delegatedAts: [T0 - 23 * H] }), code("delegated_limit"));
  assert.doesNotThrow(() => auth({ delegatedAts: [T0 - 25 * H] }));
  assert.throws(() => auth({ expiresInMs: 25 * H }), code("invalid_expiry"));
  assert.throws(() => auth({ balanceG: 199 }), code("insufficient_capital"));
});

test("FD-08: execution uses the online gate and settlement exactly once, with zero XP and no multiplier", () => {
  const r = auth();
  const base = { semantics: HYPOTHETICAL, founderId: "f-1", businessId: "b-1", supplier: "scheduled", capacity: SW.capacity, marketRoll: 50, forecastRoll: 10 };
  assert.throws(() => executeDelegated({ ...base, reservation: r, gate: gate({ lastResolvedAt: T0 - 2 * H }), now: T0, balanceG: 500 }), code("cycle_wait"));
  assert.throws(() => executeDelegated({ ...base, reservation: r, gate: gate({ lastOperatedAts: [T0 - 7 * H, T0 - 14 * H] }), now: T0, balanceG: 500 }), code("rolling_limit"));
  const done = executeDelegated({ ...base, reservation: r, gate: gate(), now: T0 + H, balanceG: 500 });
  const o = done.outcome, s = SW.strategies.conservative;
  assert.equal(done.xp, 0);
  assert.equal(o.balanceBeforeG, 600);                                    // the deducted reservation is added back for the engine
  assert.equal(o.revenueG, Math.min(s.stock, s.scheduled[1], SW.capacity) * s.priceG);
  assert.equal(o.netG, o.revenueG - 100);
  assert.throws(() => executeDelegated({ ...base, reservation: done.reservation, gate: gate(), now: T0 + H, balanceG: 500 }), code("already_settled"));
  assert.throws(() => executeDelegated({ ...base, reservation: r, gate: gate(), now: T0 + 13 * H, balanceG: 500 }), code("authorization_expired"));
  const report = delegatedReport([o]);
  assert.deepEqual([report.operations, report.revenueG, report.expensesG, report.netG, report.xp], [1, o.revenueG, 100, o.netG, 0]);
});

test("FD-08: cancellation and expiry release once and cannot follow settlement", () => {
  const r = auth();
  assert.deepEqual(releaseDelegated({ semantics: HYPOTHETICAL, reservation: r, now: T0 + H, reason: "cancelled" }).refundG, 100);
  assert.throws(() => releaseDelegated({ semantics: HYPOTHETICAL, reservation: r, now: T0 + H, reason: "expired" }), code("not_expired"));
  const x = releaseDelegated({ semantics: HYPOTHETICAL, reservation: r, now: T0 + 13 * H, reason: "expired" });
  assert.equal(x.reservation.status, "expired");
  assert.throws(() => releaseDelegated({ semantics: HYPOTHETICAL, reservation: x.reservation, now: T0 + 14 * H, reason: "cancelled" }), code("not_authorized"));
  const noRefund = { ...HYPOTHETICAL, cancelRefund: false };
  assert.equal(releaseDelegated({ semantics: noRefund, reservation: r, now: T0 + H, reason: "cancelled" }).refundG, 0);
});
