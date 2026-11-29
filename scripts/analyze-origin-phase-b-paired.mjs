// Paired draft-vs-normalized analysis on the REAL quest engine, complementing scripts/simulate-origin-phase-b.mjs.
// It re-implements the same deterministic stream (xorshift seed 123456789, 200,000 paired runs per strategy) so the two
// scripts cross-check each other, then adds paired differences, percentiles, luck-vs-path decomposition and exact
// (non-sampled) path distributions. Synthetic strategies only: no player data, no beta telemetry.
//   node scripts/analyze-origin-phase-b-paired.mjs [--against simulation-actual-engine.json]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CASES } from "../cases.mjs";
import { chainResult, isShifted } from "../game-core.mjs";
import { REGIME_BOUNDS, scoreRegimeQuest } from "../server/v2/origin-regime-policy.mjs";
import { ORIGIN_POLICIES, scoreQuest } from "../server/v2/origin-policy.mjs";

const IDS = ["streaming-pivot", "brand-backlash", "supply-shock", "founder-runway", "inflation-trap"];
const N = 200000, SEED = 123456789;
const STRATEGIES = ["worst", "median", "oracle", "blind", "random"];
const draftPolicy = ORIGIN_POLICIES["origin-v1-draft"];

const walk = (quest, index = 0, prefix = []) => index === quest.stages.length ? [prefix]
  : quest.stages[index].options.flatMap((option) => walk(quest, index + 1, [...prefix, option.id]));

const rows = IDS.map((id) => {
  const quest = CASES.find((entry) => entry.id === id);
  const paths = walk(quest); assert.equal(paths.length, 81);
  const regimes = [false, true].map((shifted) => {
    let seed = 0; while (isShifted(quest, seed) !== shifted) seed += 1;
    const raw = paths.map((path) => chainResult(quest, path, seed).delta);
    const normalized = raw.map((value) => scoreRegimeQuest(id, value, shifted));
    const draft = raw.map((value) => scoreQuest(draftPolicy, id, value));
    const order = raw.map((_, index) => index).sort((a, b) => raw[a] - raw[b]);
    return { raw, normalized, draft, worst: order[0], median: order[40], best: order[80] };
  });
  const { min, max, shiftWhen, threshold } = quest.driver;
  let count = 0; for (let v = min; v <= max; v += 1) if (shiftWhen === "below" ? v < threshold : v >= threshold) count += 1;
  const p = count / (max - min + 1);
  let blind = 0;
  for (let i = 1; i < 81; i += 1) if ((1 - p) * regimes[0].raw[i] + p * regimes[1].raw[i] > (1 - p) * regimes[0].raw[blind] + p * regimes[1].raw[blind]) blind = i;
  return { id, quest, regimes, blind, p };
});

// ---- the shared deterministic Monte Carlo stream (identical consumption order to the harness) -------------------------
let rng = SEED;
const next = () => { rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5; return rng >>> 0; };
const draft = Object.fromEntries(STRATEGIES.map((k) => [k, new Uint16Array(N)]));
const norm = Object.fromEntries(STRATEGIES.map((k) => [k, new Uint16Array(N)]));
const shiftedCount = new Array(5).fill(0);
for (let i = 0; i < N; i += 1) {
  const seed = next();
  rows.forEach(({ quest, regimes, blind }, q) => {
    const shifted = isShifted(quest, seed); if (shifted) shiftedCount[q] += 1;
    const r = regimes[Number(shifted)];
    const picks = { worst: r.worst, median: r.median, oracle: r.best, blind, random: Math.floor(next() / 4294967296 * 81) };
    for (const k of STRATEGIES) { draft[k][i] += r.draft[picks[k]]; norm[k][i] += r.normalized[picks[k]]; }
  });
}

const round = (x, d = 2) => +x.toFixed(d);
function describe(values) {
  const hist = new Uint32Array(2501); let sum = 0, sq = 0;
  for (const v of values) { hist[v] += 1; sum += v; sq += v * v; }
  const n = values.length, mean = sum / n;
  const pct = (p) => { let c = 0; const target = Math.ceil(p * n); for (let i = 0; i <= 2500; i += 1) { c += hist[i]; if (c >= target) return i; } };
  const share = (predicate) => { let c = 0; for (let i = 0; i <= 2500; i += 1) if (predicate(i)) c += hist[i]; return round(100 * c / n, 3); };
  const bestOf = (k) => { let c = 0, previous = 0, e = 0; for (let i = 0; i <= 2500; i += 1) { c += hist[i]; const f = (c / n) ** k; e += i * (f - previous); previous = f; } return round(e); };
  return {
    min: pct(1 / n), p1: pct(.01), p5: pct(.05), p10: pct(.1), p25: pct(.25), p50: pct(.5), p75: pct(.75), p90: pct(.9), p95: pct(.95), p99: pct(.99), max: pct(1),
    mean: round(mean), sd: round(Math.sqrt(sq / n - mean * mean)),
    shareAtLeast750: share((v) => v >= 750), shareAtLeast1000: share((v) => v >= 1000), shareAtLeast2000: share((v) => v >= 2000), shareExactly2500: share((v) => v === 2500),
    expectedBestOfK: Object.fromEntries([1, 3, 10, 25].map((k) => [k, bestOf(k)]))
  };
}
function paired(a, b) {
  const diff = new Int32Array(N); let up = 0, same = 0, down = 0, sum = 0, sq = 0, hi = -Infinity, lo = Infinity;
  for (let i = 0; i < N; i += 1) { const d = b[i] - a[i]; diff[i] = d; sum += d; sq += d * d; if (d > 0) up += 1; else if (d < 0) down += 1; else same += 1; hi = Math.max(hi, d); lo = Math.min(lo, d); }
  const sorted = Int32Array.from(diff).sort(); const at = (p) => sorted[Math.min(N - 1, Math.ceil(p * N) - 1)];
  const mean = sum / N;
  return { meanDiff: round(mean), sdDiff: round(Math.sqrt(sq / N - mean * mean)), p10: at(.1), p50: at(.5), p90: at(.9), min: lo, max: hi,
    normalizedHigherPct: round(100 * up / N, 3), equalPct: round(100 * same / N, 3), normalizedLowerPct: round(100 * down / N, 3) };
}

// ---- exact (non-sampled) luck decomposition -------------------------------------------------------------------------------
function exactStrategyRange(pickOf) {
  // Score of a fixed per-quest path choice over every one of the 32 regime vectors (exact, probability-free).
  let low = Infinity, high = -Infinity;
  for (let mask = 0; mask < 32; mask += 1) {
    let total = 0; rows.forEach((row, q) => { const regime = row.regimes[(mask >> q) & 1]; total += regime.normalized[pickOf(row, regime, (mask >> q) & 1)]; });
    low = Math.min(low, total); high = Math.max(high, total);
  }
  return { lowestRegimeVector: low, highestRegimeVector: high, luckRange: high - low };
}
function exactRandomPathDistribution(mask) {
  // Five independent uniform-random paths under a FIXED regime vector: exact convolution, no sampling.
  let dist = new Float64Array(2501); dist[0] = 1;
  rows.forEach((row, q) => {
    const scores = row.regimes[(mask >> q) & 1].normalized; const out = new Float64Array(2501);
    for (let total = 0; total <= 2500; total += 1) if (dist[total]) for (const s of scores) if (total + s <= 2500) out[total + s] += dist[total] / 81;
    dist = out;
  });
  let mean = 0, sq = 0; for (let v = 0; v <= 2500; v += 1) { mean += v * dist[v]; sq += v * v * dist[v]; }
  const pct = (p) => { let c = 0; for (let v = 0; v <= 2500; v += 1) { c += dist[v]; if (c >= p) return v; } };
  return { mean: round(mean), sd: round(Math.sqrt(sq - mean * mean)), p10: pct(.1), p50: pct(.5), p90: pct(.9) };
}

const strategies = Object.fromEntries(STRATEGIES.map((k) => [k, { draft: describe(draft[k]), normalized: describe(norm[k]), paired: paired(draft[k], norm[k]) }]));
const output = {
  baseline: "3e6fc4ce70830c280780c414e2d58a87b61ccec1", engine: "repository cases.mjs + game-core.mjs (actual)", seed: SEED, pairedRunsPerStrategy: N,
  note: "Synthetic strategies on the real engine; not players and not beta telemetry. Random paths are not skill.",
  analyticShiftProbability: Object.fromEntries(rows.map((r) => [r.id, round(r.p, 4)])),
  empiricalShiftShareOverRuns: Object.fromEntries(rows.map((r, q) => [r.id, round(shiftedCount[q] / N, 4)])),
  strategies,
  luckDecomposition: {
    seedEffectOnFixedPaths_exact: {
      worst: exactStrategyRange((row, regime) => regime.worst),
      median: exactStrategyRange((row, regime) => regime.median),
      oracle: exactStrategyRange((row, regime) => regime.best),
      regimeBlindBest: exactStrategyRange((row) => row.blind)
    },
    pathEffectUnderFixedRegime_exact_randomPaths: {
      allUnshifted: exactRandomPathDistribution(0), allShifted: exactRandomPathDistribution(31), mixedTFTFT: exactRandomPathDistribution(0b10101)
    },
    interpretation: "Seed (regime) luck moves a fixed path by luckRange G; path choice moves a fixed regime by the random-path spread. The lifetime cap bounds issuance but does not make scoring skill-only."
  }
};

const against = process.argv.indexOf("--against");
if (against > 0) {
  const harness = JSON.parse(readFileSync(process.argv[against + 1], "utf8"));
  for (const k of STRATEGIES) {
    assert.equal(strategies[k].normalized.mean, harness.strategies[k].normalized.mean, `${k}: normalized mean matches the supplied harness`);
    assert.equal(strategies[k].draft.mean, harness.strategies[k].draft.mean, `${k}: draft mean matches the supplied harness`);
    assert.equal(strategies[k].normalized.p50, harness.strategies[k].normalized.p50);
    assert.equal(strategies[k].normalized.shareAtLeast750, harness.strategies[k].normalized.affordablePct);
    assert.equal(strategies[k].normalized.shareExactly2500, harness.strategies[k].normalized.perfectPct);
  }
  output.crossCheckAgainstSuppliedHarness = "identical means, medians, affordability and perfect-run shares";
}
console.log(JSON.stringify(output, null, 2));
