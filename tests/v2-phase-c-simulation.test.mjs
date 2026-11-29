import test from "node:test";
import assert from "node:assert/strict";
import { simulate, referenceTable, runFounderPure, pauseInterpretationStudy, serviceDifferential, STRATEGIES, rollsFor } from "../scripts/simulate-phase-c-business.mjs";

test("the simulation is deterministic for a fixed seed and differs for another", () => {
  const a = simulate({ founders: 30, days: 10, seed: 7 }), b = simulate({ founders: 30, days: 10, seed: 7 }), c = simulate({ founders: 30, days: 10, seed: 8 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.equal(Object.keys(a).length, 2 * 2 * 2 * Object.keys(STRATEGIES).length);
});

test("reference economics are exactly the approved D4 arithmetic", () => {
  const t = referenceTable();
  assert.deepEqual(t["scheduled|conservative"].netByMarket, { weak: -12, normal: 10, strong: 32 });
  assert.deepEqual(t["scheduled|balanced"].netByMarket, { weak: -54, normal: 18, strong: 90 });
  assert.deepEqual(t["scheduled|aggressive"].netByMarket, { weak: -93, normal: 23, strong: 110 });
  assert.deepEqual(t["flexible|conservative"].netByMarket, { weak: -34, normal: 10, strong: 32 });
  assert.deepEqual(t["flexible|balanced"].netByMarket, { weak: -78, normal: 18, strong: 90 });
  assert.deepEqual(t["flexible|aggressive"].netByMarket, { weak: -122, normal: 52, strong: 110 });
  assert.deepEqual([t["scheduled|aggressive"].unitsByMarket.strong, t["flexible|aggressive"].unitsByMarket.strong], [10, 10], "capacity 10 caps a 12-unit stock");
  assert.deepEqual(Object.values(t).map((x) => x.costG), [100, 150, 180, 100, 150, 180]);
});

test("simulated founders never go negative, never exceed two operations per rolling day, and conserve capital", () => {
  for (const strategy of Object.keys(STRATEGIES)) for (const regime of ["baseline", "recession"]) for (let f = 0; f < 25; f += 1) {
    const r = runFounderPure({ seed: 11, founder: f, regime, supplier: f % 2 ? "flexible" : "scheduled", capitalG: f % 3 ? 750 : 1360, strategy, days: 12 });
    assert.ok(r.endBalance >= 0 && r.minBalance >= 0, `${strategy} ${regime} ${f}`);
    assert.equal(r.endBalance, (f % 3 ? 750 : 1360) - 500 + r.revenueG - r.costG, "capital identity: opening - setup + revenue - cost");
    assert.ok(r.operated <= 2 * 12 + 1, "at most two completed operations per day");
  }
});

test("dice are paired by opportunity number, so strategies are compared on identical markets", () => {
  for (let n = 1; n <= 5; n += 1) assert.deepEqual(rollsFor(5, 3, n, "baseline"), rollsFor(5, 3, n, "baseline"));
  const share = (regime) => { let weak = 0; for (let f = 0; f < 4000; f += 1) if (rollsFor(1, f, 1, regime)[0] < 25) weak += 1; return weak / 4000; };
  assert.ok(Math.abs(share("baseline") - 0.25) < 0.03); assert.ok(Math.abs(share("recession") - 0.5) < 0.03);
});

test("FD-C1 evidence: free pauses with no wait would make forecast-shopping far more profitable than the proposed rule", () => {
  const s = pauseInterpretationStudy({ founders: 300, days: 10, seed: 3 });
  assert.ok(s["forecast-shopping|B_pause_free_no_wait"].meanNetOperatingG > 1.3 * s["forecast-shopping|A_pause_starts_wait"].meanNetOperatingG);
  assert.equal(s["adaptive|A_pause_starts_wait"].meanNetOperatingG, s["adaptive|B_pause_free_no_wait"].meanNetOperatingG, "a never-pausing strategy is unaffected by the interpretation");
});

test("the same dice and decisions give identical results through the real founder service", async () => {
  const compared = await serviceDifferential({ perCell: 1, days: 8, seed: 3 });
  assert.equal(compared, 7 * 2 * 2 * 2);
});
