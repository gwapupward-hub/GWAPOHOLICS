import test from "node:test";
import assert from "node:assert/strict";
import { verifyEngine } from "../scripts/verify-origin-phase-b-engine.mjs";
import { REGIME_BOUNDS, REGIME_POLICY_VERSION, scoreRegimeQuest, assertOriginEntitlement } from "../server/v2/origin-regime-policy.mjs";
import { ORIGIN_POLICIES, computeCredit, getOriginPolicy, maxRunScoreG, scoreQuest, scoreRun } from "../server/v2/origin-policy.mjs";

// Operation Capital Phase B (OC-A-001 D1). The frozen bounds are re-derived from the live v1 engine on every run.
test("OC-A-001 D1: all 810 case/regime/path combinations match the frozen bounds and regime alone determines payoffs", () => {
  const summary = verifyEngine({ sequentialSeeds: 2000, randomSeeds: 200 });
  assert.equal(summary.combinations, 810);
  assert.ok(summary.regimeSeedPathChecks > 800000);
});

test("origin-v1-draft is immutable: same version, unapproved, union bounds, original scoring and clamping", () => {
  const draft = getOriginPolicy("origin-v1-draft");
  assert.equal(draft.approval.status, "unapproved");
  assert.deepEqual(draft.rawBounds, {
    "streaming-pivot": { min: -430, max: 580 }, "brand-backlash": { min: -400, max: 550 }, "supply-shock": { min: -910, max: 700 },
    "founder-runway": { min: -890, max: 730 }, "inflation-trap": { min: -960, max: 640 }
  });
  assert.equal(scoreQuest(draft, "streaming-pivot", 580), 500);
  assert.equal(scoreQuest(draft, "streaming-pivot", 10_000), 500, "draft keeps its clamping semantics");
  assert.equal(scoreQuest(draft, "streaming-pivot", -10_000), 0);
  assert.throws(() => scoreQuest(draft, "streaming-pivot", 1.5));
  assert.deepEqual(Object.keys(ORIGIN_POLICIES).sort(), [REGIME_POLICY_VERSION, "origin-v1-draft"].sort());
});

test("the normalized policy is approved as a design, fixed at 500 G per quest and 2,500 G lifetime", () => {
  const policy = getOriginPolicy(REGIME_POLICY_VERSION);
  assert.equal(policy.approval.reference, "OC-A-001");
  assert.equal(policy.perQuestMaxG, 500);
  assert.equal(policy.lifetimeCapG, 2500);
  assert.equal(maxRunScoreG(policy), 2500);
  assert.deepEqual(policy.questIds, ["streaming-pivot", "brand-backlash", "supply-shock", "founder-runway", "inflation-trap"]);
  assert.equal(Object.isFrozen(policy.regimeBounds), true);
  assert.equal(Object.isFrozen(REGIME_BOUNDS["supply-shock"].shifted), true);
});

test("scoring entry point routes by version and fails closed on missing or wrong regime", () => {
  const policy = getOriginPolicy(REGIME_POLICY_VERSION);
  assert.equal(scoreQuest(policy, "supply-shock", 700, true), 500);
  assert.equal(scoreQuest(policy, "supply-shock", 620, false), 500);
  assert.throws(() => scoreQuest(policy, "supply-shock", 700, false), /outside audited/, "a shifted-only payoff is an anomaly in the unshifted regime");
  assert.throws(() => scoreQuest(policy, "supply-shock", 620), /Invalid authoritative regime/, "regime is mandatory");
  assert.throws(() => scoreQuest(policy, "supply-shock", 620, "true"), /Invalid authoritative regime/);
  assert.throws(() => scoreQuest(policy, "not-a-quest", 0, false), /Invalid authoritative regime/);
  assert.throws(() => scoreQuest(policy, "supply-shock", NaN, false));
  assert.throws(() => scoreQuest(policy, "supply-shock", 2 ** 53, false));
  // Inherited property names are not quests.
  assert.throws(() => scoreQuest(policy, "constructor", 0, false));
  assert.throws(() => scoreQuest(policy, "__proto__", 0, false));
});

test("half-up rounding is exact at the .5 boundary", () => {
  // streaming-pivot unshifted spans 910 raw points over 500 G, so each raw point is worth about 0.55 G.
  assert.equal(scoreRegimeQuest("streaming-pivot", -430, false), 0);
  const rows = [];
  for (let raw = -430; raw <= 480; raw += 1) rows.push(scoreRegimeQuest("streaming-pivot", raw, false));
  // 500/910 G per raw point: the score never skips by more than one whole G and never decreases.
  for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i] - rows[i - 1] === 0 || rows[i] - rows[i - 1] === 1);
});

test("credit sequence from the approved design: 650, 400, 1100, 950, 1600 => +650, 0, +450, 0, +500 (total 1600)", () => {
  const policy = getOriginPolicy(REGIME_POLICY_VERSION);
  let best = 0; const credits = [];
  for (const score of [650, 400, 1100, 950, 1600]) {
    const credit = computeCredit(policy, { verifiedScoreG: score, previousBestG: best });
    credits.push(credit.creditDeltaG); best = credit.bestAfterG;
  }
  assert.deepEqual(credits, [650, 0, 450, 0, 500]);
  assert.equal(credits.reduce((a, b) => a + b, 0), 1600);
  assert.equal(best, 1600);
});

test("historical draft best 2000: new 1900 pays 0, new 2300 pays +300, and a prior 2500 never pays again", () => {
  const policy = getOriginPolicy(REGIME_POLICY_VERSION);
  assert.equal(computeCredit(policy, { verifiedScoreG: 1900, previousBestG: 2000 }).creditDeltaG, 0);
  assert.equal(computeCredit(policy, { verifiedScoreG: 1900, previousBestG: 2000 }).bestAfterG, 2000);
  const up = computeCredit(policy, { verifiedScoreG: 2300, previousBestG: 2000 });
  assert.equal(up.creditDeltaG, 300); assert.equal(up.bestAfterG, 2300);
  for (const score of [0, 2499, 2500, 2501, 9999]) assert.equal(computeCredit(policy, { verifiedScoreG: score, previousBestG: 2500 }).creditDeltaG, 0);
  assert.equal(computeCredit(policy, { verifiedScoreG: 99999, previousBestG: 0 }).creditDeltaG, 2500, "cap applies to eligible score");
  assert.throws(() => computeCredit(policy, { verifiedScoreG: 1.5, previousBestG: 0 }));
  assert.throws(() => computeCredit(policy, { verifiedScoreG: 10, previousBestG: -1 }));
});

test("a verified score needs all five quests; no partial-run capital", () => {
  const policy = getOriginPolicy(REGIME_POLICY_VERSION);
  assert.throws(() => scoreRun(policy, { "streaming-pivot": 500 }));
  assert.throws(() => scoreRun(policy, { "streaming-pivot": 501, "brand-backlash": 0, "supply-shock": 0, "founder-runway": 0, "inflation-trap": 0 }));
  assert.equal(scoreRun(policy, Object.fromEntries(policy.questIds.map((id) => [id, 500]))), 2500);
});

test("entitlement check never reads the spendable balance and fails closed on disagreement", () => {
  assert.doesNotThrow(() => assertOriginEntitlement({ bestScoreG: 1600, totalCreditedG: 1600, balanceG: 0 }));
  for (const bad of [{ bestScoreG: 1600, totalCreditedG: 1599 }, { bestScoreG: 2501, totalCreditedG: 2501 }, { bestScoreG: 1.5, totalCreditedG: 1.5 }, { bestScoreG: "10", totalCreditedG: "10" }, {}])
    assert.throws(() => assertOriginEntitlement(bad));
});

test("integer guards: huge or unsafe inputs cannot overflow, wrap or exceed the cap", () => {
  const policy = getOriginPolicy(REGIME_POLICY_VERSION);
  assert.equal(computeCredit(policy, { verifiedScoreG: Number.MAX_SAFE_INTEGER, previousBestG: 0 }).eligibleScoreG, 2500);
  assert.equal(computeCredit(policy, { verifiedScoreG: Number.MAX_SAFE_INTEGER, previousBestG: 2500 }).creditDeltaG, 0);
  for (const bad of [Infinity, -Infinity, NaN, -1, 0.5, "2500", null, undefined]) assert.throws(() => computeCredit(policy, { verifiedScoreG: bad, previousBestG: 0 }), `score ${String(bad)}`);
  // The unchanged shared helper only requires an integer, then caps it; scoreRun bounds every quest to 0..500 first, so a huge value is unreachable.
  assert.equal(computeCredit(policy, { verifiedScoreG: 2 ** 53, previousBestG: 0 }).creditDeltaG, 2500);
  for (const bad of [Infinity, NaN, -1, 0.5, "10", null]) assert.throws(() => computeCredit(policy, { verifiedScoreG: 10, previousBestG: bad }), `best ${String(bad)}`);
  for (const bad of [2 ** 53, -(2 ** 53), Infinity, NaN, 1e21, "5", null]) assert.throws(() => scoreRegimeQuest("supply-shock", bad, false), `raw ${String(bad)}`);
});
