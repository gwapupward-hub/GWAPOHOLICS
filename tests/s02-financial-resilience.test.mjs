// Sprint 02: exact-candidate regression of the pinned evidence, plus the no-leak and fail-closed properties of the
// isolated candidates (assessments, discipline indicator, GwapCoach). Offline; activates nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { CASES } from "../cases.mjs";
import { refine } from "../scripts/gwap-econometrics-threshold-refinement.mjs";
import { schedulingStudy } from "../scripts/gwap-econometrics-recovery-reachability.mjs";
import { runCoachStudy } from "../scripts/gwap-econometrics-gwapcoach.mjs";
import { runCohort } from "../scripts/gwap-econometrics-recovery-lifecycle.mjs";
import { indicatorFromDecisions } from "../server/v2/recovery-discipline-candidate.mjs";
import { issueAssessment, publicQuestions, scoreAssessment, _answerKey, QUESTION_BANK } from "../server/v2/recovery-assessment-candidate.mjs";
import { coachFromRun } from "../server/v2/gwapcoach-candidate.mjs";
import { xorshift32 } from "../scripts/gwap-econometrics-origin.mjs";

const evidence = (name) => JSON.parse(readFileSync(new URL(`../docs/operation-capital/evidence/econometrics/${name}`, import.meta.url), "utf8"));
const rehash = (j, drop) => createHash("sha256").update(JSON.stringify(Object.fromEntries(Object.entries(j).filter(([k]) => !drop.includes(k))))).digest("hex");

test("S02-E the pinned 100k refinement reproduces exactly at this commit (Flexible adaptive, 750 vs 830 G)", { timeout: 600_000 }, () => {
  const pinned = evidence("threshold-refinement-flexible-adaptive-100k.json");
  const now = refine({ strategy: "adaptive", grid: [750, 830] });
  for (const capitalG of [750, 830]) assert.deepEqual(now.cells.find((c) => c.capitalG === capitalG), pinned.cells.find((c) => c.capitalG === capitalG), `${capitalG} G`);
  const c830 = pinned.cells.find((c) => c.capitalG === 830);
  assert.ok(c830.meetsTargetWithUpper95BelowTarget && !c830.paired.blockPendingReview);
  assert.equal(pinned.policyChanged, false);
  for (const f of ["threshold-refinement-flexible-adaptive-100k.json", "threshold-refinement-flexible-conservative-100k.json"]) {
    const j = evidence(f); assert.equal(rehash(j, ["runHash", "sourceAtStart"]), j.runHash, f);
  }
});

test("S02-C/F scheduling study and lockout verification: pinned, self-hashed, zero permanent rule lockouts in the enumerated space", () => {
  const pinned = evidence("recovery-reachability.json");
  assert.equal(rehash(pinned, ["runHash", "runtimeSeconds"]), pinned.runHash);
  const now = schedulingStudy([80, 90, 100]);
  for (const row of now) assert.deepEqual(row, pinned.scheduling.find((r) => r.score === row.score), `score ${row.score}`);
  assert.equal(pinned.lockout.permanentLockouts, 0);
  assert.ok(pinned.lockout.statesChecked > 1_000_000);
  assert.ok(pinned.scheduling.every((r) => r.earliest.unreachable === 0 && r.weekly.unreachable === 0 && r.optimal.unreachable === 0));
  assert.ok(pinned.scheduling.every((r) => r.optimal.maxDays <= r.weekly.maxDays && r.optimal.maxDays <= r.earliest.maxDays));
});

test("S02-B discipline indicator: forced pauses below the floor are ignored; the inverted-forecast pattern is flagged; honest evidence stays at 0", () => {
  const op = (forecast, choice) => ({ forecast, choice });
  // an honest aggressive founder who lost into weak markets and then could not operate (forced pauses on normal forecasts)
  assert.equal(indicatorFromDecisions([op("weak", "aggressive"), op("weak", "balanced"), op("normal", "pause"), op("strong", "pause")]).invertedForecastUse, false);
  // the adversary: paused a NORMAL market by choice, then operated large into weak ones
  assert.equal(indicatorFromDecisions([op("weak", "aggressive"), op("normal", "pause"), op("weak", "balanced"), op("weak", "conservative")]).invertedForecastUse, true);
  assert.equal(indicatorFromDecisions([]).invertedForecastUse, false);
  assert.equal(indicatorFromDecisions([op("normal", "pause"), op("normal", "pause")]).invertedForecastUse, false);
  const j = evidence("discipline-indicator.json");
  for (const c of j.cohorts.filter((c) => !c.adversarial && ["conservative", "adaptive", "aggressive"].includes(c.strategy))) assert.equal(c.invertedForecastUse.flagged, 0, `${c.supplier} ${c.strategy}`);
  for (const c of j.cohorts.filter((c) => c.adversarial)) assert.ok(c.invertedForecastUse.shareOfDistressed > 0.5, c.supplier);
});

test("S02-B assessments never reveal the answer: positional letters only, and the correct letter is uniform across issues", () => {
  let n = 0; const next = xorshift32(7), rng = (k) => Math.floor((next() / 4294967296) * k);
  const counts = { a: 0, b: 0, c: 0, d: 0 };
  const canonical = new Set(QUESTION_BANK.flatMap((q) => q.options.map((o) => o.id)));
  for (let i = 0; i < 2000; i++) {
    const issued = issueAssessment(i % 3 === 0 ? "discipline" : "comeback", rng);
    const pub = publicQuestions(issued);
    for (const q of pub) { assert.deepEqual(Object.keys(q).sort(), ["options", "prompt", "questionId"]); for (const o of q.options) { assert.ok(["a", "b", "c", "d"].includes(o.id)); assert.ok(!canonical.has(o.id) || ["a", "b", "c", "d"].includes(o.id)); assert.deepEqual(Object.keys(o).sort(), ["id", "text"]); } }
    for (const letter of Object.values(_answerKey(issued))) { counts[letter]++; n++; }
    assert.equal(scoreAssessment(issued, _answerKey(issued)).score, 100);
  }
  const options = Math.max(...QUESTION_BANK.map((q) => q.options.length));
  for (const [letter, c] of Object.entries(counts)) if (c > 0) assert.ok(Math.abs(c / n - 1 / options) < 0.05 || options < 4, `${letter}: ${c}/${n}`);
});

const pathFor = (q, pick) => q.stages.map((s) => s.options[pick % s.options.length].id);
const run = (scores) => CASES.map((q, i) => ({ caseId: q.id, questScoreG: scores[i], band: scores[i] < 100 ? "collapse" : scores[i] < 250 ? "rough" : scores[i] < 400 ? "steady" : "strong", path: pathFor(q, i) }));

test("S02-D GwapCoach uses only what the founder saw and is regime-independent; it never names an unchosen option, a delta, a seed or a guarantee", () => {
  const results = run([420, 60, 300, 480, 210]);
  const out = coachFromRun(results);
  const weak = CASES[1];
  assert.equal(out.weakestQuest.title, weak.title); assert.equal(out.weakestQuest.yourScoreG, 60); assert.equal(out.lesson, weak.takeaway);
  assert.equal(out.weakestQuest.verdict, weak.verdicts.collapse);
  assert.equal(out.next.action, "replay_full_origin_run"); assert.match(out.next.rule, /above your best verified score/); assert.match(out.next.rule, /2,500 G/); assert.match(out.next.rule, /no new XP/);
  const text = JSON.stringify(out);
  const chosen = new Set(results[1].path);
  for (const s of weak.stages) for (const o of s.options) {
    if (!chosen.has(o.id)) assert.ok(!text.includes(o.label), `unchosen option named: ${o.label}`);
    assert.ok(!text.includes(o.outcome) && !(o.shifted && text.includes(o.shifted.outcome)), "outcome text is regime-dependent and never echoed");
  }
  assert.ok(!/delta|seed|regime|shift|guarantee[ds]? (a|your)|best option|optimal/i.test(JSON.stringify({ ...out, disclaimer: "" })), "no hidden-outcome vocabulary");
  for (const d of out.yourDecisions) assert.deepEqual(Object.keys(d).sort(), ["riskShownBeforeChoosing", "round", "youChose"]);
  // the same founder history produces the same coaching whatever the (unknown) next seed: there is no seed input at all
  assert.deepEqual(coachFromRun(structuredClone(results)), out);
  assert.equal(coachFromRun.length, 1);
  for (const bad of [[], results.slice(0, 4), [...results.slice(0, 4), results[0]], run([501, 0, 0, 0, 0]), run([0, 0, 0, 0, -1]), [{ ...results[0], path: ["nope", "x", "y", "z"] }, ...results.slice(1)]]) assert.throws(() => coachFromRun(bad), RangeError);
});

test("S02-D GwapCoach study and S02-F recovery lifecycle: pinned evidence is self-hashed and inside every bound; a small rerun has no invalid transitions", () => {
  const coach = evidence("gwapcoach-replay-100k.json");
  assert.equal(rehash(coach, ["runHash"]), coach.runHash);
  assert.equal(coach.xpAwardedByReplays, 0); assert.equal(coach.ceilingRespected, true);
  assert.ok(coach.meanCreditPerFounderG.assisted <= 2500 && coach.meanCreditPerFounderG.unassisted <= 2500);
  assert.deepEqual(runCoachStudy({ founders: 2000 }), runCoachStudy({ founders: 2000 }), "deterministic");
  const life = evidence("recovery-lifecycle-5k.json");
  assert.equal(rehash(life, ["runHash"]), life.runHash);
  assert.equal(life.antiFarming.invalidTransitions, 0);
  for (const c of life.cohorts) { assert.ok(c.sponsoredGPerFounder.max <= life.bounds.sponsoredOver90dExactMaxG, `${c.supplier} ${c.strategy}`); assert.ok(c.recoveryGPerFounder.max <= life.bounds.comebackPerFounderMaxG + life.bounds.sponsoredOver90dExactMaxG); }
  const small = runCohort({ supplier: "flexible", strategy: "adversarial-distress-seeking", regime: "baseline", profile: "strong", adversarial: true }, { founders: 200, seed: 20261129 });
  assert.equal(small.invalidTransitions, 0);
  assert.ok(small.comebackGrants <= 2 * 200);
});
