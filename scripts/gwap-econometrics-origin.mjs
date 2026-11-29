// GwapEconometrics: the Origin model, built ONLY from the actual quest engine (cases.mjs, game-core.mjs) and the
// normalised Phase B scoring (origin-regime-policy.mjs). Every one of the 81 decision paths of every quest is evaluated in
// both market regimes; a founder's run is the sum of the five normalised quest scores for the regime their server seed
// selects. Synthetic, offline, read-only: no API, database, award or policy change.
import { CASES } from "../cases.mjs";
import { isShifted, chainResult } from "../game-core.mjs";
import { REGIME_BOUNDS, scoreRegimeQuest } from "../server/v2/origin-regime-policy.mjs";

export const ORIGIN_STRATEGIES = Object.freeze(["worst", "median", "oracle", "blind", "random"]);

function buildTables() {
  const quests = CASES.filter((q) => Object.hasOwn(REGIME_BOUNDS, q.id));
  if (quests.length !== 5) throw new Error("expected five Origin quests");
  return quests.map((q) => {
    const paths = q.stages.reduce((acc, s) => acc.flatMap((x) => s.options.map((o) => [...x, o.id])), [[]]);
    const regimes = [false, true].map((shifted) => {
      let seed = 0; while (isShifted(q, seed) !== shifted) seed += 1;
      const raw = paths.map((p) => chainResult(q, p, seed).delta);
      const normalized = raw.map((x) => scoreRegimeQuest(q.id, x, shifted));
      const order = raw.map((_, i) => i).sort((a, b) => raw[a] - raw[b]);
      return { raw, normalized, worstIndex: order[0], medianIndex: order[40], bestIndex: order[80] };
    });
    const { min, max, shiftWhen, threshold } = q.driver;
    let count = 0; for (let v = min; v <= max; v++) if (shiftWhen === "below" ? v < threshold : v >= threshold) count++;
    const p = count / (max - min + 1);
    let blind = 0;
    for (let i = 1; i < 81; i++) if ((1 - p) * regimes[0].raw[i] + p * regimes[1].raw[i] > (1 - p) * regimes[0].raw[blind] + p * regimes[1].raw[blind]) blind = i;
    return { q, regimes, blind, paths: paths.length };
  });
}
export const ORIGIN_TABLES = buildTables();

/** The xorshift32 stream of the Phase B evidence script (seed 123456789), so results can be cross-checked exactly. */
export function xorshift32(seed) {
  let rng = seed >>> 0;
  return () => { rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5; return rng >>> 0; };
}

/**
 * One verified Origin run for every strategy at once, consuming the stream exactly as the Phase B evidence script:
 * one server seed, then one uniform path index per quest (used by "random"). Paired: every strategy sees the same seed.
 */
export function originRun(next) {
  const seed = next();
  const out = { worst: 0, median: 0, oracle: 0, blind: 0, random: 0 };
  for (const { q, regimes, blind } of ORIGIN_TABLES) {
    const r = regimes[Number(isShifted(q, seed))];
    const picks = { worst: r.worstIndex, median: r.medianIndex, oracle: r.bestIndex, blind, random: Math.floor((next() / 4294967296) * 81) };
    for (const k of ORIGIN_STRATEGIES) out[k] += r.normalized[picks[k]];
  }
  return out;
}

/** Exhaustive: the minimum and maximum achievable run score for each of the 2^5 regime combinations. */
export function regimeExtremes() {
  const rows = [];
  for (let mask = 0; mask < 32; mask++) {
    let min = 0, max = 0;
    ORIGIN_TABLES.forEach(({ regimes }, i) => { const n = regimes[(mask >> i) & 1].normalized; min += Math.min(...n); max += Math.max(...n); });
    rows.push({ mask, min, max });
  }
  return rows;
}
