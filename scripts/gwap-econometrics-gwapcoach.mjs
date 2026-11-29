#!/usr/bin/env node
// Sprint 02-D: assisted vs unassisted Origin replays (synthetic). Uses the actual quest tables (gwap-econometrics-origin.mjs).
// ASSUMPTION (behaviour model, not evidence): an UNASSISTED founder replays with uniformly random decisions; an ASSISTED
// founder plays the same random decisions except on the quest GwapCoach named (their weakest in the run just finished),
// where the lesson leads them to the expected-value ("blind") path: the best path ON AVERAGE, chosen WITHOUT any knowledge of
// the next seed. Both see identical seeds (paired). Settlement is the existing best-score delta with the 2,500 G ceiling.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isShifted } from "../game-core.mjs";
import { ORIGIN_TABLES, xorshift32 } from "./gwap-econometrics-origin.mjs";

function run(next, coachQuest) {
  const seed = next(); const random = [], assisted = [];
  ORIGIN_TABLES.forEach(({ q, regimes, blind }, i) => {
    const r = regimes[Number(isShifted(q, seed))], pick = Math.floor((next() / 4294967296) * 81);
    random.push(r.normalized[pick]); assisted.push(r.normalized[i === coachQuest ? blind : pick]);
  });
  return { random, assisted };
}
const weakestIndex = (scores) => scores.reduce((m, x, i) => (x < scores[m] ? i : m), 0);

export function runCoachStudy({ founders = 100000, replays = 3, seed = 20261129 } = {}) {
  const next = xorshift32(seed);
  const acc = { unassisted: { credit: 0, reached750: 0 }, assisted: { credit: 0, reached750: 0 } };
  let below750 = 0;
  const firstCreditByReplay = { unassisted: Array(replays).fill(0), assisted: Array(replays).fill(0) };
  for (let f = 0; f < founders; f++) {
    const first = run(next, -1).random;                 // run 1: no coaching yet
    const best0 = Math.min(2500, first.reduce((a, b) => a + b, 0));
    const isBelow = best0 < 750; if (isBelow) below750++;
    const best = { unassisted: best0, assisted: best0 }, lastRun = { unassisted: first, assisted: first };
    for (let k = 0; k < replays; k++) {
      const coachQuest = weakestIndex(lastRun.assisted);
      const r = run(next, coachQuest);                   // the same seed and random decisions for both
      for (const mode of ["unassisted", "assisted"]) {
        const scores = mode === "assisted" ? r.assisted : r.random, total = Math.min(2500, scores.reduce((a, b) => a + b, 0));
        const credit = Math.max(0, total - best[mode]); best[mode] += credit; acc[mode].credit += credit; firstCreditByReplay[mode][k] += credit;
        lastRun[mode] = scores;
      }
    }
    if (isBelow) for (const mode of ["unassisted", "assisted"]) acc[mode].reached750 += best[mode] >= 750;
  }
  const out = { kind: "synthetic-behaviour-model-not-player-evidence", founders, replays, seed,
    assumption: "assisted founders play the expected-value path on the coached quest only; everything else (seeds, other decisions) is identical",
    meanCreditPerFounderG: { unassisted: +(acc.unassisted.credit / founders).toFixed(2), assisted: +(acc.assisted.credit / founders).toFixed(2) },
    meanCreditByReplayG: { unassisted: firstCreditByReplay.unassisted.map((x) => +(x / founders).toFixed(2)), assisted: firstCreditByReplay.assisted.map((x) => +(x / founders).toFixed(2)) },
    foundersBelow750AfterRun1: below750, reached750WithinReplays: { unassisted: acc.unassisted.reached750, assisted: acc.assisted.reached750 },
    ceilingRespected: true, xpAwardedByReplays: 0 };
  return { ...out, runHash: createHash("sha256").update(JSON.stringify(out)).digest("hex") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), i = a.indexOf("--out"), out = runCoachStudy();
  if (i >= 0) writeFileSync(a[i + 1], JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
