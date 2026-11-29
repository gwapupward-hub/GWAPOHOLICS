import test from "node:test";
import assert from "node:assert/strict";
import { policy, nextOpportunity, opportunityGate, gateStatus, commitOpportunity, settleOpportunity } from "../server/v2/phase-c-economics.mjs";

const H = 3_600_000, MIN = 60_000;
const code = (fn) => { try { return { value: fn() }; } catch (e) { return { code: e.code }; } };
const snapshot = (history) => ({
  lastNumber: history.length, lastResolvedAt: history.at(-1)?.at ?? null,
  lastOperatedAts: history.filter((h) => h.kind === "operated").map((h) => h.at).reverse().slice(0, 2)
});
let seed = 20261129; const rand = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };

test("the bounded snapshot gate is equivalent to the full-history gate, including every boundary instant", () => {
  let compared = 0;
  for (let trial = 0; trial < 400; trial += 1) {
    const history = []; let t = 1000 * H;
    for (let i = 0, n = rand(9); i < n; i += 1) {
      t += policy.cooldownMs + [0, 1, MIN, H, 6 * H, 17 * H, 18 * H][rand(7)];
      history.push({ number: i + 1, kind: rand(3) === 0 ? "paused" : "operated", at: t });
    }
    const probes = new Set([t, t + 1, t + 6 * H - 1, t + 6 * H, t + 6 * H + 1, t + 24 * H - 1, t + 24 * H, t + 48 * H]);
    for (const h of history) { probes.add(h.at + 24 * H - 1); probes.add(h.at + 24 * H); probes.add(h.at + 24 * H + 1); probes.add(h.at + 6 * H); }
    for (const now of probes) {
      if (now < t) continue;
      const full = code(() => nextOpportunity(history, now)), snap = code(() => opportunityGate(snapshot(history), now));
      assert.deepEqual(snap, full, `trial ${trial} now=${now}`); compared += 1;
    }
  }
  assert.ok(compared > 3000);
});

test("exact rolling-window boundary: a completed cycle exactly 24 h old no longer counts, one a millisecond younger does", () => {
  const a = 1000 * H, b = a + 6 * H;
  const state = { lastNumber: 2, lastResolvedAt: b, lastOperatedAts: [b, a] };
  assert.equal(opportunityGate(state, a + 24 * H), 3);
  assert.equal(code(() => opportunityGate(state, a + 24 * H - 1)).code, "rolling_limit");
  assert.equal(gateStatus(state, a + 24 * H - 1).availableAt, a + 24 * H);
  assert.equal(gateStatus(state, a + 24 * H).open, true);
});

test("cooldown boundary: six hours to the millisecond, from either a completed cycle or a pause", () => {
  const at = 1000 * H;
  for (const kind of ["operated", "paused"]) {
    const state = { lastNumber: 1, lastResolvedAt: at, lastOperatedAts: kind === "operated" ? [at] : [] };
    assert.equal(code(() => opportunityGate(state, at + 6 * H - 1)).code, "cycle_wait");
    assert.equal(opportunityGate(state, at + 6 * H), 2);
  }
});

test("pauses never count toward the two completed cycles in 24 h", () => {
  const t0 = 1000 * H;
  const state = { lastNumber: 5, lastResolvedAt: t0 + 18 * H, lastOperatedAts: [t0 + 12 * H] };
  assert.equal(opportunityGate(state, t0 + 24 * H), 6, "three pauses and one completed cycle leave room for another");
});

test("FD-C1 alternative (pause is free and does not start the wait) is analysable but is not the policy default", () => {
  const at = 1000 * H;
  const state = { lastNumber: 1, lastResolvedAt: at, lastOperatedAts: [] };
  assert.equal(policy.pauseStartsCooldown, true);
  assert.equal(code(() => opportunityGate(state, at + 1)).code, "cycle_wait");
  assert.equal(opportunityGate(state, at + 1, { pauseStartsCooldown: false }), 2);
  const afterOperation = { lastNumber: 1, lastResolvedAt: at, lastOperatedAts: [at] };
  assert.equal(code(() => opportunityGate(afterOperation, at + 1, { pauseStartsCooldown: false })).code, "cycle_wait", "completed cycles always start the wait");
});

test("a corrupted or inconsistent snapshot fails closed", () => {
  const now = 2000 * H;
  const bad = [
    null, {}, { lastNumber: -1, lastResolvedAt: null, lastOperatedAts: [] }, { lastNumber: 1.5, lastResolvedAt: 1, lastOperatedAts: [] },
    { lastNumber: 1, lastResolvedAt: null, lastOperatedAts: [] },
    { lastNumber: 1, lastResolvedAt: now + 1, lastOperatedAts: [] }, { lastNumber: 1, lastResolvedAt: 10, lastOperatedAts: [20] },
    { lastNumber: 2, lastResolvedAt: 100, lastOperatedAts: [50, 90] }, { lastNumber: 1, lastResolvedAt: 100, lastOperatedAts: [10, 20, 30] },
    { lastNumber: 1, lastResolvedAt: 100, lastOperatedAts: "x" }, { lastNumber: 1, lastResolvedAt: "100", lastOperatedAts: [] }
  ];
  for (const state of bad) assert.ok(["history_unavailable", "invalid_history"].includes(code(() => opportunityGate(state, now)).code), JSON.stringify(state));
  assert.equal(code(() => opportunityGate({ lastNumber: 0, lastResolvedAt: null, lastOperatedAts: [] }, -1)).code, "invalid_server_time");
  assert.equal(code(() => opportunityGate({ lastNumber: 0, lastResolvedAt: null, lastOperatedAts: [] }, Number.MAX_SAFE_INTEGER * 2)).code, "invalid_server_time");
});

test("commit and settle accept the snapshot gate and behave exactly as with a full history", () => {
  const now = 3000 * H, who = { founderId: "f1", businessId: "b1" };
  const gate = { lastNumber: 0, lastResolvedAt: null, lastOperatedAts: [] };
  const commitment = commitOpportunity({ ...who, gate, existing: null, now, marketRoll: 60, forecastRoll: 10 });
  assert.equal(commitment.number, 1);
  const terms = { ...who, businessTypeId: policy.businessTypeId, templateVersion: 2, supplier: "scheduled", capacity: 10, balanceG: 250, gate, commitment, number: 1, version: 2, now };
  const operated = settleOpportunity({ ...terms, choiceId: "balanced" });
  assert.deepEqual([operated.unitsSold, operated.revenueG, operated.costG, operated.netG, operated.balanceAfterG], [7, 168, 150, 18, 268]);
  assert.equal(settleOpportunity({ ...terms, choiceId: "pause" }).balanceAfterG, 250);
  assert.equal(code(() => settleOpportunity({ ...terms, choiceId: "balanced", number: 2 })).code, "cycle_changed");
});
