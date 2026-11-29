// Independent verification of the frozen origin-v2-regime-normalized bounds against the REAL v1 quest engine.
// It does not reuse scripts/simulate-origin-phase-b.mjs: paths are enumerated recursively, results come from both
// chainResult and resolvedPath, and the scoring formula is re-implemented with BigInt as the reference.
//   node scripts/verify-origin-phase-b-engine.mjs            # prints a JSON evidence summary
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { CASES } from "../cases.mjs";
import { chainResult, isShifted, resolvedPath } from "../game-core.mjs";
import { REGIME_BOUNDS, scoreRegimeQuest } from "../server/v2/origin-regime-policy.mjs";
import { ORIGIN_POLICIES, scoreQuest } from "../server/v2/origin-policy.mjs";

export const QUEST_IDS = ["streaming-pivot", "brand-backlash", "supply-shock", "founder-runway", "inflation-trap"];
const EDGE_SEEDS = [0, 1, 2, 7, 2 ** 31 - 1, 2 ** 31, 2 ** 32 - 2, 2 ** 32 - 1];

function enumeratePaths(quest) {
  const walk = (index, prefix) => index === quest.stages.length
    ? [prefix]
    : quest.stages[index].options.flatMap((option) => walk(index + 1, [...prefix, option.id]));
  return walk(0, []);
}
const referenceScore = (raw, min, max) => {
  const span = BigInt(max - min);
  return Number((2n * 500n * BigInt(raw - min) + span) / (2n * span));
};

export function verifyEngine({ sequentialSeeds = 10000, randomSeeds = 1000 } = {}) {
  let state = 20261129;
  const nextSeed = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state; };
  const seeds = [...EDGE_SEEDS, ...Array.from({ length: sequentialSeeds }, (_, i) => i), ...Array.from({ length: randomSeeds }, nextSeed)];

  const summary = { combinations: 0, regimeSeedPathChecks: 0, seedsScanned: seeds.length, shiftedSeedShare: {}, bounds: {}, scoredRaws: 0 };
  for (const id of QUEST_IDS) {
    const quest = CASES.find((entry) => entry.id === id);
    assert.ok(quest, `quest ${id} exists`);
    const paths = enumeratePaths(quest);
    assert.equal(paths.length, 81, `${id}: four stages x three... = 81 paths`);
    const reference = { false: null, true: null };
    let shiftedSeeds = 0;
    for (const seed of seeds) {
      const shifted = isShifted(quest, seed);
      if (shifted) shiftedSeeds += 1;
      const deltas = paths.map((path) => {
        const viaChain = chainResult(quest, path, seed).delta;
        const viaSteps = resolvedPath(quest, path, seed).reduce((sum, step) => sum + step.delta, 0);
        assert.equal(viaChain, viaSteps, "chainResult and resolvedPath agree");
        return viaChain;
      });
      if (!reference[shifted]) { reference[shifted] = deltas; summary.combinations += 81; continue; }
      // Regime alone must determine every payoff: any other seed in the same regime reproduces the vector exactly.
      assert.deepEqual(deltas, reference[shifted], `${id} regime ${shifted}: seed ${seed} changed a payoff`);
      summary.regimeSeedPathChecks += 81;
    }
    summary.shiftedSeedShare[id] = +(shiftedSeeds / seeds.length).toFixed(4);
    const regimes = {};
    for (const shifted of [false, true]) {
      const raw = reference[shifted];
      assert.ok(raw, `${id}: both regimes are reachable by a seed`);
      const min = Math.min(...raw), max = Math.max(...raw);
      assert.deepEqual({ min, max }, REGIME_BOUNDS[id][shifted ? "shifted" : "unshifted"], `${id} frozen bounds match the engine`);
      assert.ok(max > min, "span is positive");
      for (let value = min; value <= max; value += 1) {
        const score = scoreRegimeQuest(id, value, shifted);
        assert.equal(score, referenceScore(value, min, max), `${id} rounding at ${value}`);
        assert.ok(score >= 0 && score <= 500);
        summary.scoredRaws += 1;
      }
      assert.equal(scoreRegimeQuest(id, min, shifted), 0);
      assert.equal(scoreRegimeQuest(id, max, shifted), 500);
      assert.throws(() => scoreRegimeQuest(id, min - 1, shifted), /outside audited/);
      assert.throws(() => scoreRegimeQuest(id, max + 1, shifted), /outside audited/);
      const order = raw.map((value, index) => [value, index]).sort((a, b) => a[0] - b[0]);
      let prior = -1;
      for (const [value] of order) { const score = scoreRegimeQuest(id, value, shifted); assert.ok(score >= prior, "monotonic"); prior = score; }
      regimes[shifted ? "shifted" : "unshifted"] = { min, max, distinctRawOutcomes: new Set(raw).size };
    }
    summary.bounds[id] = regimes;
    // Historical compatibility: the unchanged draft bounds are exactly the union of the two audited regimes.
    const draft = ORIGIN_POLICIES["origin-v1-draft"].rawBounds[id];
    assert.deepEqual(draft, {
      min: Math.min(regimes.unshifted.min, regimes.shifted.min),
      max: Math.max(regimes.unshifted.max, regimes.shifted.max)
    }, `${id}: draft union bounds unchanged`);
  }
  assert.equal(summary.combinations / 81, 10, "ten quest/regime pairs");
  // 810 case/regime/path combinations = 5 quests x 2 regimes x 81 paths.
  assert.equal(summary.combinations, 810);
  // A full run spans 0..2500 in every one of the 32 regime vectors.
  for (let mask = 0; mask < 32; mask += 1) {
    let lowest = 0, highest = 0;
    QUEST_IDS.forEach((id, index) => {
      const regime = REGIME_BOUNDS[id][(mask >> index) & 1 ? "shifted" : "unshifted"];
      lowest += scoreRegimeQuest(id, regime.min, Boolean((mask >> index) & 1));
      highest += scoreRegimeQuest(id, regime.max, Boolean((mask >> index) & 1));
    });
    assert.equal(lowest, 0); assert.equal(highest, 2500);
  }
  // The draft scorer is untouched: its scores for the same raw values still use its clamped union bounds.
  const draftPolicy = ORIGIN_POLICIES["origin-v1-draft"];
  assert.equal(scoreQuest(draftPolicy, "streaming-pivot", -430), 0);
  assert.equal(scoreQuest(draftPolicy, "streaming-pivot", 580), 500);
  assert.equal(scoreQuest(draftPolicy, "streaming-pivot", 9999), 500);
  return summary;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify({ verifiedAgainst: "repository cases.mjs + game-core.mjs (actual engine)", ...verifyEngine() }, null, 2));
}
