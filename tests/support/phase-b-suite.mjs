// TEST SUPPORT: Operation Capital Phase B behavioural suite. Run against the in-memory twin AND real PostgreSQL.
// The normalized policy is exercised only through the explicit local-test opt-in (see origin-regime-policy.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { CASES } from "../../cases.mjs";
import { chainResult, isShifted } from "../../game-core.mjs";
import { loadV2Config } from "../../server/v2/config.mjs";
import { executeFounderCommand, FounderError } from "../../server/v2/founder-service.mjs";
import { REGIME_POLICY_VERSION, scoreRegimeQuest } from "../../server/v2/origin-regime-policy.mjs";
import { getOriginPolicy, scoreQuest } from "../../server/v2/origin-policy.mjs";
import { config as draftConfig } from "./founder-suite.mjs";
import { QUEST_IDS, bestPath, harness, medianPath, worstPath } from "./origin-play.mjs";

export const phaseBConfig = loadV2Config({
  GWAP_V2_FOUNDER_HUB: "1", GWAP_V2_ORIGIN_POLICY: REGIME_POLICY_VERSION, GWAP_V2_ANALYTICS_KEY: "a".repeat(48),
  NODE_ENV: "test", GWAP_V2_PHASE_B_TEST_ONLY: "isolated-local-test-only"
});
const draftPolicy = getOriginPolicy("origin-v1-draft");
const questOf = (id) => CASES.find((entry) => entry.id === id);

/** First seed whose regime vector (per quest, in canonical order) satisfies `wanted`. */
export function seedWithRegimes(wanted) {
  for (let seed = 0; seed < 200000; seed += 1) {
    if (QUEST_IDS.every((id, index) => isShifted(questOf(id), seed) === wanted[index])) return seed;
  }
  throw new Error("no seed with the requested regime vector");
}
export const MIXED_SEED = seedWithRegimes([true, false, true, false, true]);
export const ALL_UNSHIFTED_SEED = seedWithRegimes([false, false, false, false, false]);
export const ALL_SHIFTED_SEED = seedWithRegimes([true, true, true, true, true]);

/** Expected whole-run score for a path picker under each policy (recomputed from the real engine). */
export function expectedScore(pick, seed, policyVersion) {
  return QUEST_IDS.reduce((sum, id) => {
    const quest = questOf(id);
    const raw = chainResult(quest, pick(id, seed), seed).delta;
    return sum + (policyVersion === REGIME_POLICY_VERSION ? scoreRegimeQuest(id, raw, isShifted(quest, seed)) : scoreQuest(draftPolicy, id, raw));
  }, 0);
}

export function definePhaseBSuite(label, factory) {
  const t = (name, fn) => test(`[${label}] OC-B ${name}`, { skip: factory.skip }, async () => {
    const env = await factory.create();
    try { await fn(env); } finally { await env.close(); }
  });
  let clock = 0;
  const hx = (env, cfg, { seed = MIXED_SEED, uid = "4200000001" } = {}) =>
    harness({ store: env.store, config: cfg, telegramUserId: uid, seed, startAt: 1_800_000_000_000 + (clock += 1) * 7_200_000 });
  const balanceOf = async (h) => (await h.snapshot()).capital.balanceG;
  const evidence = async (env) => {
    if (env.pool) {
      const r = await env.pool.query(`SELECT r.policy_version, r.seed, q.case_id, q.path, q.raw_delta, q.quest_score_g
        FROM v2_origin_quest_results q JOIN v2_origin_runs r ON r.origin_run_id = q.origin_run_id ORDER BY q.completed_at, q.case_id`);
      return r.rows.map((x) => ({ policyVersion: x.policy_version, seed: Number(x.seed), caseId: x.case_id, path: x.path, rawDelta: x.raw_delta, questScoreG: x.quest_score_g }));
    }
    const d = env.store.db;
    return d.quests.map((q) => ({ policyVersion: d.runs.get(q.originRunId).policyVersion, seed: Number(d.runs.get(q.originRunId).seed), caseId: q.caseId, path: q.path, rawDelta: q.rawDelta, questScoreG: q.questScoreG }));
  };
  const corruptEntitlement = async (env, uid) => {
    const founderId = await env.founderIdFor(uid);
    if (env.pool) await env.pool.query("UPDATE v2_origin_qualification SET total_credited_g = total_credited_g + 1 WHERE founder_id = $1", [founderId]);
    else env.store.db.qualification.get(founderId).totalCreditedG += 1;
  };
  const credits = async (env) => (await env.ledgerRows()).map((r) => r.creditDeltaG);

  t("a normalized run resolves the regime from the stored seed and persists evidence that reproduces every score", async (env) => {
    const h = hx(env, phaseBConfig);
    const done = await h.playRun(bestPath);
    assert.equal(done.capital.balanceG, 2500);
    const [row, ...rest] = await env.ledgerRows();
    assert.equal(rest.length, 0);
    assert.equal(row.policyVersion, REGIME_POLICY_VERSION); assert.equal(row.verifiedScoreG, 2500); assert.equal(row.creditDeltaG, 2500); assert.equal(row.bestAfterG, 2500);
    const rows = await evidence(env);
    assert.equal(rows.length, 5);
    for (const e of rows) {
      const quest = questOf(e.caseId);
      assert.equal(e.policyVersion, REGIME_POLICY_VERSION); assert.equal(e.seed, MIXED_SEED);
      assert.equal(chainResult(quest, e.path, e.seed).delta, e.rawDelta, "path + seed reproduce the raw outcome");
      assert.equal(scoreRegimeQuest(e.caseId, e.rawDelta, isShifted(quest, e.seed)), e.questScoreG, "version + regime reproduce the score");
      assert.equal(e.questScoreG, 500);
    }
    await env.assertReconciled();
  });

  t("worst play in every regime scores 0, oracle 2,500, and the score is monotone in path quality", async (env) => {
    for (const [seed, uid] of [[ALL_UNSHIFTED_SEED, "4200000011"], [ALL_SHIFTED_SEED, "4200000012"], [MIXED_SEED, "4200000013"]]) {
      const worst = await hx(env, phaseBConfig, { seed, uid }).playRun(worstPath);
      assert.equal(worst.capital.balanceG, 0, `worst play at seed ${seed} earns nothing`);
      const median = await hx(env, phaseBConfig, { seed, uid }).playRun(medianPath);
      assert.equal(median.capital.balanceG, expectedScore(medianPath, seed, REGIME_POLICY_VERSION));
      const best = await hx(env, phaseBConfig, { seed, uid }).playRun(bestPath);
      assert.equal(best.capital.balanceG, 2500);
    }
    await env.assertReconciled();
  });

  t("credits equal max(0, min(S,2500) - best) across real runs, one lifetime entitlement, and a prior 2,500 never pays again", async (env) => {
    const uid = "4200000021";
    const plan = [[medianPath, ALL_UNSHIFTED_SEED], [worstPath, ALL_SHIFTED_SEED], [bestPath, MIXED_SEED], [bestPath, ALL_SHIFTED_SEED], [medianPath, MIXED_SEED]];
    let best = 0;
    for (const [pick, seed] of plan) {
      const score = expectedScore(pick, seed, REGIME_POLICY_VERSION);
      const before = await credits(env);
      const snap = await hx(env, phaseBConfig, { seed, uid }).playRun(pick);
      const paid = (await credits(env)).slice(before.length);
      const expected = Math.max(0, Math.min(score, 2500) - best);
      assert.deepEqual(paid, expected > 0 ? [expected] : [], `score ${score} against best ${best}`);
      best = Math.max(best, Math.min(score, 2500));
      assert.equal(snap.capital.balanceG, best, "balance equals the single lifetime entitlement");
    }
    assert.equal(best, 2500);
    assert.equal((await credits(env)).reduce((a, b) => a + b, 0), 2500);
    await env.assertReconciled();
  });

  t("historical draft capital is grandfathered: the new policy pays only the improvement over the nominal best, never a second bucket", async (env) => {
    const uid = "4200000031";
    const seedA = ALL_UNSHIFTED_SEED, seedB = MIXED_SEED;
    const draftScore = expectedScore(medianPath, seedA, "origin-v1-draft");
    assert.ok(draftScore > 0 && draftScore < 2500);
    const afterDraft = await hx(env, draftConfig, { seed: seedA, uid }).playRun(medianPath);
    assert.equal(afterDraft.capital.balanceG, draftScore);
    const first = (await env.ledgerRows())[0];
    assert.equal(first.policyVersion, "origin-v1-draft");
    // A lower or equal normalized run pays nothing and cannot reduce the historical best or balance.
    const lowerRun = await hx(env, phaseBConfig, { seed: seedB, uid }).playRun(worstPath);
    assert.equal(lowerRun.capital.balanceG, draftScore);
    assert.deepEqual(await credits(env), [draftScore]);
    // A higher normalized run pays exactly the difference.
    const higher = await hx(env, phaseBConfig, { seed: seedB, uid }).playRun(bestPath);
    assert.equal(higher.capital.balanceG, 2500);
    assert.deepEqual(await credits(env), [draftScore, 2500 - draftScore]);
    assert.deepEqual((await env.ledgerRows()).map((r) => r.policyVersion), ["origin-v1-draft", REGIME_POLICY_VERSION]);
    // Historical ledger row is unchanged (append-only), and the cap now blocks any further issuance.
    assert.deepEqual((await env.ledgerRows())[0], first);
    await hx(env, phaseBConfig, { seed: ALL_SHIFTED_SEED, uid }).playRun(bestPath);
    assert.equal((await credits(env)).length, 2);
    assert.equal((await hx(env, phaseBConfig, { uid }).snapshot()).capital.balanceG, 2500);
    await env.assertReconciled();
  });

  t("an in-progress draft run finishes under its stored policy after the active policy changes", async (env) => {
    const uid = "4200000041", seed = ALL_UNSHIFTED_SEED;
    const draftHarness = hx(env, draftConfig, { seed, uid });
    await draftHarness.startRun();
    await draftHarness.playQuest(QUEST_IDS[0], bestPath(QUEST_IDS[0], seed));
    await draftHarness.playQuest(QUEST_IDS[1], bestPath(QUEST_IDS[1], seed));
    const resumed = hx(env, phaseBConfig, { seed, uid });
    const midSnapshot = await resumed.snapshot();
    assert.equal(midSnapshot.origin.openRun.runNumber, 1, "the open draft run is still presented under the new configuration");
    for (const id of QUEST_IDS.slice(2)) await resumed.playQuest(id, bestPath(id, seed));
    const [row] = await env.ledgerRows();
    assert.equal(row.policyVersion, "origin-v1-draft", "settled under the policy the run was started with");
    assert.equal(row.verifiedScoreG, expectedScore(bestPath, seed, "origin-v1-draft"));
    assert.equal(row.creditDeltaG, row.verifiedScoreG);
    await env.assertReconciled();
  });

  t("the reverse direction fails closed: the draft configuration cannot resume a normalized run, and nothing is written", async (env) => {
    const uid = "4200000051";
    const started = hx(env, phaseBConfig, { uid });
    await started.startRun();
    const before = await env.counts();
    const attempt = hx(env, draftConfig, { uid });
    await assert.rejects(() => attempt.send("origin_start_quest", { caseId: QUEST_IDS[0] }), (error) => error instanceof FounderError && error.code === "policy_changed");
    assert.deepEqual(await env.counts(), before);
  });

  t("a disagreeing entitlement record fails closed, rolls the final quest back and never rewrites the ledger", async (env) => {
    const uid = "4200000061";
    await hx(env, phaseBConfig, { seed: ALL_UNSHIFTED_SEED, uid }).playRun(medianPath);
    const afterFirst = { counts: await env.counts(), credits: await credits(env), evidence: (await evidence(env)).length };
    await corruptEntitlement(env, uid);
    const h = hx(env, phaseBConfig, { seed: MIXED_SEED, uid });
    await h.startRun();
    for (const id of QUEST_IDS.slice(0, 4)) await h.playQuest(id, bestPath(id, MIXED_SEED));
    const last = QUEST_IDS[4], path = bestPath(last, MIXED_SEED);
    await h.send("origin_start_quest", { caseId: last });
    for (const choiceId of path.slice(0, -1)) await h.send("origin_choose", { caseId: last, choiceId });
    await assert.rejects(() => h.send("origin_choose", { caseId: last, choiceId: path.at(-1) }),
      (error) => error instanceof FounderError && error.code === "origin_reconciliation_required");
    assert.deepEqual(await credits(env), afterFirst.credits, "no credit issued");
    assert.equal((await env.counts()).settlements, afterFirst.counts.settlements, "no settlement written");
    assert.equal((await evidence(env)).length, afterFirst.evidence + 4, "the failed final quest left no partial result");
  });

  t("a retried final command returns the committed response; reusing its request id for another choice is rejected", async (env) => {
    const uid = "4200000071", seed = MIXED_SEED;
    const h = hx(env, phaseBConfig, { seed, uid });
    await h.startRun();
    for (const id of QUEST_IDS.slice(0, 4)) await h.playQuest(id, bestPath(id, seed));
    const last = QUEST_IDS[4], path = bestPath(last, seed);
    await h.send("origin_start_quest", { caseId: last });
    for (const choiceId of path.slice(0, -1)) await h.send("origin_choose", { caseId: last, choiceId });
    const finalInput = { caseId: last, choiceId: path.at(-1), requestId: "oc-b-final-1" };
    const first = await h.send("origin_choose", finalInput);
    const retried = await h.send("origin_choose", finalInput);
    assert.deepEqual(retried, first);
    assert.deepEqual(await credits(env), [2500]);
    const other = questOf(last).stages.at(-1).options.map((o) => o.id).find((id) => id !== path.at(-1));
    await assert.rejects(() => h.send("origin_choose", { ...finalInput, choiceId: other }), (error) => error instanceof FounderError && error.code === "request_id_conflict");
    assert.deepEqual(await credits(env), [2500]);
    assert.equal(await balanceOf(h), 2500);
    await env.assertReconciled();
  });

  t("concurrent final commands across connections credit exactly once", async (env) => {
    const uid = "4200000081", seed = MIXED_SEED;
    const other = await env.reconnect();
    const h = hx(env, phaseBConfig, { seed, uid });
    await h.startRun();
    for (const id of QUEST_IDS.slice(0, 4)) await h.playQuest(id, bestPath(id, seed));
    const last = QUEST_IDS[4], path = bestPath(last, seed);
    await h.send("origin_start_quest", { caseId: last });
    for (const choiceId of path.slice(0, -1)) await h.send("origin_choose", { caseId: last, choiceId });
    const final = (store, n) => executeFounderCommand({ store, config: phaseBConfig, telegramUserId: uid, command: "origin_choose", caseId: last, choiceId: path.at(-1),
      requestId: `oc-b-race-${n}`, now: 1_900_000_000_000 + n, newSeed: () => seed });
    const outcomes = await Promise.allSettled(Array.from({ length: 8 }, (_, n) => final(n % 2 ? env.store : other, n)));
    assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1, "one finalization wins");
    assert.deepEqual(await credits(env), [2500]);
    assert.equal((await env.counts()).settlements, 1);
    await env.assertReconciled();
  });

  t("zero-balance Origin access is unchanged and a partial run earns nothing", async (env) => {
    const uid = "4200000091", seed = MIXED_SEED;
    const h = hx(env, phaseBConfig, { seed, uid });
    const before = await h.snapshot();
    assert.equal(before.capital.balanceG, 0); assert.equal(before.origin.available, true);
    await h.startRun();
    for (const id of QUEST_IDS.slice(0, 4)) await h.playQuest(id, bestPath(id, seed));
    assert.equal(await balanceOf(h), 0, "no capital before the whole run is verified");
    assert.deepEqual(await credits(env), []);
    await h.playQuest(QUEST_IDS[4], bestPath(QUEST_IDS[4], seed));
    assert.equal(await balanceOf(h), 2500);
  });

  t("clients never receive bounds, seeds, regimes or raw payoffs; telemetry carries only the policy version and bands", async (env) => {
    const h = hx(env, phaseBConfig, { uid: "4200000101" });
    const done = await h.playRun(medianPath);
    const text = JSON.stringify(done);
    for (const forbidden of ["regimeBounds", "rawBounds", "rawDelta", "\"seed\"", "shifted", "unshifted"]) assert.equal(text.includes(forbidden), false, `snapshot leaks ${forbidden}`);
    assert.equal(done.origin.policy.version, REGIME_POLICY_VERSION);
    const events = JSON.stringify(await env.telemetry());
    for (const forbidden of ["rawDelta", "\"seed\"", "regimeBounds", "4200000101"]) assert.equal(events.includes(forbidden), false, `telemetry leaks ${forbidden}`);
  });

  t("founders are isolated: one founder\'s credits, seed and run never touch another\'s", async (env) => {
    const a = hx(env, phaseBConfig, { seed: MIXED_SEED, uid: "4200000121" }), b = hx(env, phaseBConfig, { seed: ALL_SHIFTED_SEED, uid: "4200000122" });
    await Promise.all([a.playRun(bestPath), b.playRun(worstPath)]);
    assert.equal(await balanceOf(a), 2500); assert.equal(await balanceOf(b), 0);
    const ledger = await env.ledgerRows();
    assert.equal(ledger.length, 1);
    assert.equal(new Set((await evidence(env)).map((e) => e.seed)).size, 2, "each founder keeps their own server-issued seed");
    await env.assertReconciled();
  });

  t("resume keeps the stored run, seed and version across reconnects; a new seed offer cannot reroll an open run", async (env) => {
    const uid = "4200000131", first = ALL_UNSHIFTED_SEED;
    const h = hx(env, phaseBConfig, { seed: first, uid });
    await h.startRun();
    await h.playQuest(QUEST_IDS[0], bestPath(QUEST_IDS[0], first));
    const reauth = hx(env, phaseBConfig, { seed: ALL_SHIFTED_SEED, uid }); // a different server seed is on offer after re-authentication
    await assert.rejects(() => reauth.startRun(), (error) => error instanceof FounderError && error.code === "run_already_open");
    for (const id of QUEST_IDS.slice(1)) await reauth.playQuest(id, bestPath(id, first));
    assert.ok((await evidence(env)).every((e) => e.seed === first && e.policyVersion === REGIME_POLICY_VERSION), "every quest scored under the original seed and version");
    assert.equal(await balanceOf(reauth), expectedScore(bestPath, first, REGIME_POLICY_VERSION));
    await env.assertReconciled();
  });

  t("invalid quest, choice, ordering and client score attempts are rejected without writes", async (env) => {
    const uid = "4200000141", h = hx(env, phaseBConfig, { uid });
    await h.startRun();
    const before = await env.counts();
    const reject = (code, run) => assert.rejects(run, (error) => error instanceof FounderError && error.code === code);
    await reject("unknown_quest", () => h.send("origin_start_quest", { caseId: "not-a-quest" }));
    await reject("quest_not_started", () => h.send("origin_choose", { caseId: QUEST_IDS[0], choiceId: "anything" }));
    await h.send("origin_start_quest", { caseId: QUEST_IDS[0] });
    await reject("invalid_choice", () => h.send("origin_choose", { caseId: QUEST_IDS[0], choiceId: "not-a-choice" }));
    await reject("invalid_request", () => h.send("origin_choose", { caseId: QUEST_IDS[0], choiceId: "x".repeat(200) }));
    assert.deepEqual({ ...await env.counts(), telemetry: 0 }, { ...before, telemetry: 0 }, "no result, ledger or settlement written");
    assert.deepEqual(await credits(env), []);
  });

  t("legacy v1 records are byte-identical after normalized runs and no business appears", async (env) => {
    if (!env.pool) return; // legacy tables exist only in the PostgreSQL schema
    await env.legacy.seed("4200000111");
    const before = await env.legacy.fingerprint();
    await hx(env, phaseBConfig, { uid: "4200000112" }).playRun(bestPath);
    assert.equal(await env.legacy.fingerprint(), before);
    assert.equal((await env.pool.query("SELECT count(*)::int AS n FROM v2_businesses")).rows[0].n, 0);
  });
}
