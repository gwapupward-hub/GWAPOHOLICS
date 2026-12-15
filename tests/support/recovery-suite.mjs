// TEST SUPPORT: the Sprint 02 recovery candidate (Comeback, Sponsored, Recovery Discipline) through the REAL founder
// service for gameplay and the candidate recovery service for recovery, on the in-memory twin AND real PostgreSQL with
// draft migration 007. Inactive candidate: test-only environment, nothing reaches the API.
import test from "node:test";
import assert from "node:assert/strict";
import { executeFounderCommand } from "../../server/v2/founder-service.mjs";
import { executeRecoveryCommand, RecoveryError } from "../../server/v2/recovery-service-candidate.mjs";
import { _answerKey, _answersWithWrong, QUESTION_BANK } from "../../server/v2/recovery-assessment-candidate.mjs";
import { level, phaseCConfig, pickerForScore, rollsFor } from "./phase-c-suite.mjs";
import { harness } from "./origin-play.mjs";
import { seedWithRegimes } from "./phase-b-suite.mjs";

export const RECOVERY_ENV = Object.freeze({ NODE_ENV: "test", GWAP_V2_RECOVERY_CANDIDATE_TEST_ONLY: "isolated-local-test-only" });
const SEED = seedWithRegimes([true, false, true, false, true]);
const H = 3_600_000, DAY = 24 * H, MIN = 60_000;
const OPEN = { businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" };
let counter = 0;
const rid = (p) => `${p}-${++counter}-${Math.random().toString(36).slice(2, 8)}`;

export function defineRecoverySuite(label, factory) {
  const t = (name, fn) => test(`[${label}] S02 recovery ${name}`, { skip: factory.skip }, async () => { const env = await factory.create(); try { await fn(env); } finally { await env.close(); } });
  let uidCounter = 4800000000;
  const play = (env, uid, command, extra, now, opts = {}) => executeFounderCommand({ store: env.founderStore, config: phaseCConfig, telegramUserId: uid, command, requestId: rid(command), now, levelProvider: level(5), ...opts, ...extra });
  const rec = (env, uid, command, extra, now, opts = {}) => executeRecoveryCommand({ store: opts.store ?? env.recoveryStore, env: opts.env ?? RECOVERY_ENV, telegramUserId: uid, command, requestId: extra?.requestId ?? rid(command), now, ...extra });
  const code = (c) => (e) => e instanceof RecoveryError && e.code === c;

  /** A graduate with exactly `balance` G who opens and (optionally) falls below 100 G through real operations. */
  const LOSSES = [["aggressive", "weak", "weak"], ["balanced", "weak", "weak"], ["conservative", "weak", "weak"]];   // 250 -> 157 -> 103 -> 91 G
  async function owner(env, { balance = 750, losses = LOSSES, open = true } = {}) {
    const uid = String(++uidCounter);
    const h = harness({ store: env.founderStore, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
    await h.playRun(pickerForScore(balance)); await h.send("enter_hub");
    let now = h.now + 1000;
    if (open) { await play(env, uid, "business_open", OPEN, now); now += 1000; now = await operate(env, uid, now, losses); }
    return { uid, now };
  }
  /** Each entry: [choice, actual market, forecast]. Returns the time after the last resolution. */
  async function operate(env, uid, now, ops) {
    for (const [choiceId, market, forecast] of ops) {
      const c = await play(env, uid, "market_commit", { policyVersion: 2 }, now, { marketRolls: () => rollsFor(market, forecast) });
      await play(env, uid, "market_resolve", { choiceId, opportunityNumber: c.hub.market.opportunity.number, policyVersion: 2 }, now);
      now += 25 * H;
    }
    return now;
  }
  const balanceOf = async (env, uid, now) => (await rec(env, uid, "recovery_status", {}, now)).balanceG;
  /** Start and answer an assessment with `wrong` incorrect answers. */
  async function assess(env, uid, kind, now, wrong = 0) {
    const s = await rec(env, uid, "recovery_assessment_start", { kind }, now);
    const r = await rec(env, uid, "recovery_assessment_submit", { attemptId: s.assessmentId, answers: _answersWithWrong(await env.issuedAll(s.assessmentId), wrong) }, now + MIN);
    return { ...s, ...r };
  }

  t("is unreachable outside the acknowledged isolated test environment", async (env) => {
    const o = await owner(env);
    for (const bad of [{}, { NODE_ENV: "test" }, { ...RECOVERY_ENV, VERCEL: "1" }, { ...RECOVERY_ENV, VERCEL_ENV: "preview" }, { ...RECOVERY_ENV, NODE_ENV: "production" }, { ...RECOVERY_ENV, GWAP_V2_RECOVERY_CANDIDATE_TEST_ONLY: "1" }]) {
      await assert.rejects(() => rec(env, o.uid, "recovery_status", {}, o.now, { env: bad }), code("not_found"));
    }
    await assert.rejects(() => rec(env, o.uid, "recovery_grant", {}, o.now), code("invalid_command"));
    await assert.rejects(() => rec(env, "not-a-user", "recovery_status", {}, o.now), code("identity_required"));
  });

  t("Comeback: server-scored assessment, 24 h retry after a failure, top-up to exactly 250 G, zero XP, idempotent, single use", async (env) => {
    const o = await owner(env);
    const before = await balanceOf(env, o.uid, o.now);
    assert.equal(before, 91, "three real losses into weak markets, stepping down plans as capital shrinks: 250 -> 157 -> 103 -> 91 G");
    // the client view never carries the answer
    const s0 = await rec(env, o.uid, "recovery_assessment_start", { kind: "comeback" }, o.now);
    assert.equal(s0.questions.length, 10);
    const text = JSON.stringify(s0);
    assert.ok(!/correct|o0|o1|o2|o3|answerKey/i.test(text), "no answer, canonical option id or key in the client view");
    assert.ok(s0.questions.every((q) => q.options.map((x) => x.id).join() === "a,b,c,d"));
    const failed = await rec(env, o.uid, "recovery_assessment_submit", { attemptId: s0.assessmentId, answers: _answersWithWrong(await env.issuedAll(s0.assessmentId), 3) }, o.now + MIN);
    assert.deepEqual([failed.score, failed.passed], [70, false]);
    await assert.rejects(() => rec(env, o.uid, "recovery_assessment_start", { kind: "comeback" }, o.now + MIN + DAY - 1), code("assessment_retry_cooldown"));
    const t1 = o.now + MIN + DAY;
    const pass = await assess(env, o.uid, "comeback", t1, 2);
    assert.deepEqual([pass.score, pass.passed], [80, true], "80% is the minimum pass");
    const requestId = rid("claim");
    const c = await rec(env, o.uid, "recovery_claim", { kind: "comeback", attemptId: pass.assessmentId, requestId }, t1 + 2 * MIN);
    assert.deepEqual(c, { kind: "comeback", creditG: 250 - before, balanceAfterG: 250, xp: 0 });
    assert.deepEqual(await rec(env, o.uid, "recovery_claim", { kind: "comeback", attemptId: pass.assessmentId, requestId }, t1 + 3 * MIN), c, "a retry returns the stored result");
    await assert.rejects(() => rec(env, o.uid, "recovery_claim", { kind: "comeback", attemptId: pass.assessmentId }, t1 + 3 * MIN), (e) => e.code === "assessment_already_used" || e.code === "not_distressed");
    assert.equal(await balanceOf(env, o.uid, t1 + 4 * MIN), 250);
    assert.equal(await env.integrity(o.uid), true, "capital identity including recovery reconciles");
    assert.equal(await env.receiptCount(o.uid), 1);
    // the 750 G business-entry requirement is separate: nothing here opens a second door
    assert.equal((await rec(env, o.uid, "recovery_status", {}, t1 + 5 * MIN)).xp, 0);
  });

  t("cooldown, two lifetime grants, then Sponsored on the approved curve, 24 h spacing and the rolling-week limits", async (env) => {
    const o = await owner(env);
    let now = o.now;
    const grant = async () => { const p = await assess(env, o.uid, "comeback", now); return rec(env, o.uid, "recovery_claim", { kind: "comeback", attemptId: p.assessmentId }, now + 2 * MIN); };
    const g1 = await grant(); assert.equal(g1.creditG, 159);
    const firstGrantAt = now;
    now = await operate(env, o.uid, now + DAY, LOSSES);   // back below 100 G within the week
    assert.ok((await balanceOf(env, o.uid, now)) < 100);
    if (now - firstGrantAt < 7 * DAY) await assert.rejects(() => rec(env, o.uid, "recovery_assessment_start", { kind: "comeback" }, now), code("comeback_cooldown"));
    now = Math.max(now, firstGrantAt + 7 * DAY + 2 * MIN);
    const g2 = await grant(); assert.equal(g2.balanceAfterG, 250); assert.equal(g2.creditG, 159);
    now = await operate(env, o.uid, now + DAY, LOSSES);
    now += 8 * DAY;
    await assert.rejects(() => rec(env, o.uid, "recovery_assessment_start", { kind: "comeback" }, now), code("comeback_exhausted"));
    const st = await rec(env, o.uid, "recovery_status", {}, now);
    assert.equal(st.comeback.grantsUsed, 2); assert.ok(st.comeback.grantedG <= 500); assert.equal(st.sponsoredPreview, "eligible");
    // Sponsored lifts a founder only to the floor: each claim is followed by a real conservative loss to fall below 100 G
    // again, so the rolling-window positions are exercised honestly. 1st at 80 % -> floor(20 x 20 / 40) = 10 G;
    // 2nd at 90 % -> floor(10 x 30 / 40) = 7 G; 3rd at 100 % -> 5 G; a 4th inside the same seven days pays 0.
    const claim = async (score, at) => { const p = await assess(env, o.uid, "sponsored", at, (100 - score) / 10); return rec(env, o.uid, "recovery_claim", { kind: "sponsored", attemptId: p.assessmentId }, at + 2 * MIN); };
    const b0 = await balanceOf(env, o.uid, now);
    assert.equal(b0, 91);
    const c1 = await claim(80, now); assert.deepEqual([c1.creditG, c1.balanceAfterG], [10, 101]);
    await assert.rejects(() => rec(env, o.uid, "recovery_assessment_start", { kind: "sponsored" }, now + 3 * MIN), code("not_distressed"), "Sponsored stops at the floor");
    await operate(env, o.uid, now + 10 * MIN, [["conservative", "weak", "weak"]]);                   // 101 -> 89
    await assert.rejects(() => rec(env, o.uid, "recovery_assessment_start", { kind: "sponsored" }, now + DAY - 1), code("sponsored_cooldown"));
    const c2 = await claim(90, now + DAY + 2 * MIN); assert.deepEqual([c2.creditG, c2.balanceAfterG], [7, 96]);
    const c3 = await claim(100, now + 2 * DAY + 4 * MIN); assert.deepEqual([c3.creditG, c3.balanceAfterG], [5, 101]);
    await operate(env, o.uid, now + 2 * DAY + 20 * MIN, [["conservative", "weak", "weak"]]);          // 101 -> 89
    await assert.rejects(() => rec(env, o.uid, "recovery_assessment_start", { kind: "sponsored" }, now + 3 * DAY + 6 * MIN), code("sponsored_weekly_limit"));
    // the oldest claim leaves the window exactly seven days later; the next claim is then the third position again (5 G)
    const c4 = await claim(100, now + 7 * DAY + 3 * MIN); assert.equal(c4.creditG, 5);
    assert.equal(await env.integrity(o.uid), true);
  });

  t("assessment ownership, freshness, kind and shape are verified; a client cannot supply balance, score or history", async (env) => {
    const a = await owner(env), b = await owner(env);
    const s = await rec(env, a.uid, "recovery_assessment_start", { kind: "comeback" }, a.now);
    const key = _answerKey(await env.issuedAll(s.assessmentId));
    await assert.rejects(() => rec(env, b.uid, "recovery_assessment_submit", { attemptId: s.assessmentId, answers: key }, a.now + MIN), code("assessment_not_found"));
    await assert.rejects(() => rec(env, a.uid, "recovery_assessment_submit", { attemptId: s.assessmentId, answers: { nope: "a" } }, a.now + MIN), code("invalid_answers"));
    await assert.rejects(() => rec(env, a.uid, "recovery_assessment_submit", { attemptId: s.assessmentId, answers: key }, a.now + 31 * MIN), code("assessment_expired"));
    const later = a.now + DAY;   // expired attempts do not block a new one, and an expired attempt is not a failure
    const p = await assess(env, a.uid, "comeback", later);
    await assert.rejects(() => rec(env, a.uid, "recovery_claim", { kind: "sponsored", attemptId: p.assessmentId }, later + 2 * MIN), code("assessment_kind_mismatch"));
    await assert.rejects(() => rec(env, a.uid, "recovery_claim", { kind: "comeback", attemptId: p.assessmentId }, later + MIN + 61 * MIN), code("assessment_stale"));
    await assert.rejects(() => rec(env, b.uid, "recovery_claim", { kind: "comeback", attemptId: p.assessmentId }, later + 2 * MIN), code("assessment_not_found"));
    // unknown fields are not read: the claim pays what canonical records say, not what the caller claims
    const p2 = await assess(env, a.uid, "comeback", later + 3 * H);
    const c = await executeRecoveryCommand({ store: env.recoveryStore, env: RECOVERY_ENV, telegramUserId: a.uid, command: "recovery_claim", requestId: rid("x"), kind: "comeback", attemptId: p2.assessmentId, now: later + 3 * H + 2 * MIN, balanceG: 0, score: 100, history: [], creditG: 999 });
    assert.equal(c.creditG, 159);
  });

  t("Recovery Discipline: inverted forecast use requires one lesson (never a denial); honest losses do not", async (env) => {
    // adversarial: two plans larger than conservative into WEAK forecasts and a pause on a normal one, inside seven days
    const adv = await owner(env, { losses: [["aggressive", "weak", "weak"], ["pause", "normal", "normal"], ["balanced", "weak", "weak"], ["conservative", "weak", "weak"]] });
    assert.ok((await balanceOf(env, adv.uid, adv.now)) < 100);
    const st = await rec(env, adv.uid, "recovery_status", {}, adv.now);
    assert.equal(st.disciplineLessonRequired, true);
    const p = await assess(env, adv.uid, "comeback", adv.now);
    await assert.rejects(() => rec(env, adv.uid, "recovery_claim", { kind: "comeback", attemptId: p.assessmentId }, adv.now + 2 * MIN), code("discipline_lesson_required"));
    const lesson = await assess(env, adv.uid, "discipline", adv.now + 3 * MIN);
    assert.equal(lesson.passed, true);
    assert.ok((await env.issuedAll(lesson.assessmentId)).every((q) => QUESTION_BANK.find((b) => b.id === q.questionId).topics.some((x) => x === "weak-market" || x === "risk")), "the lesson is about weak-market risk");
    // the same passed assessment is still fresh: no second assessment is needed (and none may be started while it is)
    await assert.rejects(() => rec(env, adv.uid, "recovery_assessment_start", { kind: "comeback" }, adv.now + 10 * MIN), code("assessment_ready"));
    const c = await rec(env, adv.uid, "recovery_claim", { kind: "comeback", attemptId: p.assessmentId }, adv.now + 12 * MIN);
    assert.equal(c.balanceAfterG, 250, "after the lesson the grant is paid in full: no penalty, no reduced amount");
    // honest: aggressive plans whose NORMAL forecasts turned out weak (legitimate financial mistakes)
    const honest = await owner(env, { losses: [["aggressive", "weak", "normal"], ["balanced", "weak", "normal"], ["conservative", "weak", "normal"]] });
    assert.equal((await rec(env, honest.uid, "recovery_status", {}, honest.now)).disciplineLessonRequired, false);
    const q = await assess(env, honest.uid, "comeback", honest.now);
    assert.equal((await rec(env, honest.uid, "recovery_claim", { kind: "comeback", attemptId: q.assessmentId }, honest.now + 2 * MIN)).balanceAfterG, 250);
  });

  t("all-or-nothing: an injected failure at the receipt or capital write leaves capital and the assessment untouched", async (env) => {
    const o = await owner(env);
    const p = await assess(env, o.uid, "comeback", o.now);
    for (const method of ["insertRecoveryReceipt", "creditCapital", "setReceipt"]) {
      await assert.rejects(() => rec(env, o.uid, "recovery_claim", { kind: "comeback", attemptId: p.assessmentId }, o.now + 2 * MIN, { store: env.failing(method) }), /injected/);
      assert.equal(await balanceOf(env, o.uid, o.now + 2 * MIN), 91, `${method}: capital unchanged`);
      assert.equal(await env.receiptCount(o.uid), 0);
    }
    assert.equal((await rec(env, o.uid, "recovery_claim", { kind: "comeback", attemptId: p.assessmentId }, o.now + 3 * MIN)).balanceAfterG, 250);
  });

  t("racing claims on two connections pay exactly once", async (env) => {
    const o = await owner(env);
    const p = await assess(env, o.uid, "comeback", o.now);
    const other = await env.reconnect();
    const go = (store) => rec(env, o.uid, "recovery_claim", { kind: "comeback", attemptId: p.assessmentId }, o.now + 2 * MIN, { store });
    const out = await Promise.allSettled([go(env.recoveryStore), go(other), go(other), go(env.recoveryStore)]);
    assert.equal(out.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(await env.receiptCount(o.uid), 1);
    assert.equal(await balanceOf(env, o.uid, o.now + 3 * MIN), 250);
  });

  t("integrity refusals are not economic denials: a damaged capital chain needs an operator, and opens no Sponsored route", async (env) => {
    const o = await owner(env);
    await env.damageCapital(o.uid);
    const st = await rec(env, o.uid, "recovery_status", {}, o.now);
    assert.equal(st.comebackPreview, "integrity_review_required");
    assert.equal(st.sponsoredPreview, "integrity_review_required");
    await assert.rejects(() => rec(env, o.uid, "recovery_assessment_start", { kind: "comeback" }, o.now), code("integrity_review_required"));
  });

  t("EA-03 FD-03 / CE-13: a 0 G graduate without a business gets no Comeback; best-score Origin replay is the route and still pays", async (env) => {
    const uid = String(++uidCounter);
    const h = harness({ store: env.founderStore, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
    await h.playRun(pickerForScore(0)); await h.send("enter_hub");
    const now = h.now + 1000;
    const st = await rec(env, uid, "recovery_status", {}, now);
    assert.equal(st.balanceG, 0); assert.equal(st.businessOwner, false); assert.equal(st.originReplayRoute, true);
    assert.equal(st.comebackPreview, "comeback_business_required"); assert.equal(st.sponsoredPreview, "origin_replay_available");
    await assert.rejects(() => rec(env, uid, "recovery_assessment_start", { kind: "comeback" }, now + MIN), code("comeback_business_required"));
    await assert.rejects(() => rec(env, uid, "recovery_assessment_start", { kind: "sponsored" }, now + 2 * MIN), code("origin_replay_available"));
    // The legitimate route is untouched: an improved replay is credited (best-score delta only), with no recovery receipt.
    h.advance(3 * MIN); const after = await h.playRun(pickerForScore(800));
    assert.equal(after.capital.balanceG, 800);
    const again = await rec(env, uid, "recovery_status", {}, h.now + 1000);
    assert.equal(again.distressed, false); assert.equal(again.comeback.grantsUsed, 0);
  });
}
