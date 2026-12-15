// TEST SUPPORT (EA-02B): the recovery candidate through the REAL founder HTTP controller (/api/v2/founder), on the
// in-memory twin AND on real PostgreSQL with draft migration 007.
// Distress is reached by real market operations, recovery by a server-scored lesson and a founder-bound claim, and the
// founder then returns to operating. Everything is test-only: config.recovery is null in every hosted environment and
// api/v2/founder.js passes no recovery store.
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { issueSessionCookie } from "../../server/session.mjs";
import { handleFounder } from "../../server/v2/http.mjs";
import { loadV2Config } from "../../server/v2/config.mjs";
import { _answerKey, _answersWithWrong } from "../../server/v2/recovery-assessment-candidate.mjs";
import { harness } from "./origin-play.mjs";
import { phaseCEnv, pickerForScore, rollsFor } from "./phase-c-suite.mjs";
import { seedWithRegimes } from "./phase-b-suite.mjs";
import { recoveryPanel } from "../../founder-hub-view.mjs";

const SECRET = "r".repeat(48), H = 3_600_000, MIN = 60_000, DAY = 24 * H;
const SEED = seedWithRegimes([true, false, true, false, true]);
export const RECOVERY_ENV = Object.freeze({ ...phaseCEnv, GWAP_V2_RECOVERY_SCHEMA: "1", GWAP_V2_RECOVERY_CANDIDATE_TEST_ONLY: "isolated-local-test-only" });
export const config = loadV2Config(RECOVERY_ENV);
let uidCounter = 5900000000, n = 0;

function req(method, body, uid, now) {
  const headers = { host: "app.example.test", origin: "https://app.example.test", "x-gwap-request": "1", "content-type": "application/json",
    cookie: issueSessionCookie(uid, { secret: SECRET, now }).split(";")[0] };
  return Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, headers });
}
function res() {
  const headers = {};
  return { statusCode: 200, body: "", headers, setHeader(k, v) { headers[k.toLowerCase()] = v; }, end(b = "") { this.body = b; }, get json() { return JSON.parse(this.body); } };
}

/** A graduate at 750 G whose Streetwear business falls below 100 G through real operations, driven over HTTP. */
export async function distressedFounder(env, { cfg = config } = {}) {
  const { founderStore, recoveryStore } = env;
  const uid = String(++uidCounter);
  const h = harness({ store: founderStore, config: cfg, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
  await h.playRun(pickerForScore(750)); await h.send("enter_hub");
  const s = { founderStore, recoveryStore, uid, now: h.now + 1000, rolls: null };
  s.call = async (method, body, extra = {}) => {
    const out = res();
    await handleFounder(req(method, body, uid, s.now), out, { config: cfg, sessionSecret: SECRET, store: founderStore, recoveryStore, env: RECOVERY_ENV,
      now: s.now, levelProvider: async () => 5, marketRolls: () => s.rolls, ...extra });
    return out;
  };
  s.post = (body, extra) => s.call("POST", { requestId: `ea02-${++n}`, ...body }, extra);
  s.operate = async (choiceId, market, forecast) => {
    s.rolls = rollsFor(market, forecast);
    const committed = await s.post({ command: "market_commit", policyVersion: 2 });
    assert.equal(committed.statusCode, 200, committed.body);
    const number = (await s.call("GET")).json.founder.hub.market.opportunity.number;
    const out = await s.post({ command: "market_resolve", choiceId, opportunityNumber: number, policyVersion: 2 });
    assert.equal(out.statusCode, 200, out.body);
    s.now += 12 * H + MIN;   // two completed operations per rolling 24 h
    return out.json.founder;
  };
  assert.equal((await s.post({ command: "business_open", businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" })).statusCode, 200);
  s.now += MIN;
  // 250 -> 157 -> 103 -> 91 G: aggressive, balanced and conservative plans into weak markets (the suite's honest loss path).
  for (const plan of ["aggressive", "balanced", "conservative"]) await s.operate(plan, "weak", "weak");
  return s;
}
export { req, res, SECRET };

export function defineEa02RecoverySuite(label, factory) {
  const t = (name, fn) => test(`[${label}] EA-02B${name}`, { skip: factory.skip }, async () => { const env = await factory.create(); try { await fn(env); } finally { await env.close(); } });
  t(" gameplay: distress -> server-scored lesson -> Comeback to 250 G -> back to operating, over HTTP", async (env) => {
    const s = await distressedFounder(env);
    let snap = (await s.call("GET")).json.founder;
    assert.equal(snap.capital.balanceG, 91);
    const rc = snap.hub.recoveryCenter;
    assert.equal(rc.distressed, true); assert.equal(rc.comebackPreview, "eligible"); assert.equal(rc.sponsoredPreview, "comeback_route_available");
    assert.equal(rc.disciplineLessonRequired, false, "honest losses never require the discipline lesson");
    assert.match(recoveryPanel(rc), /data-action="fh-recovery-start" data-kind="comeback"/);
    assert.doesNotMatch(recoveryPanel(rc), /data-kind="sponsored"/);

    // A client can never send a balance, a score, a credit or someone else's founder id.
    for (const forged of [{ command: "recovery_claim", kind: "comeback", attemptId: "00000000-0000-4000-8000-000000000000", creditG: 500 },
      { command: "recovery_assessment_submit", attemptId: "00000000-0000-4000-8000-000000000000", answers: {}, score: 100 },
      { command: "recovery_assessment_start", kind: "comeback", balanceG: 0 }, { command: "recovery_grant", kind: "comeback" }]) {
      const out = await s.post(forged);
      assert.deepEqual([out.statusCode, out.json], [400, { error: "invalid_command" }], JSON.stringify(forged));
    }

    const start = await s.post({ command: "recovery_assessment_start", kind: "comeback" });
    assert.equal(start.statusCode, 200);
    assert.doesNotMatch(start.body, /correctOptionId|"o[0-3]"/, "no answer or canonical option id reaches the client");
    const attemptId = start.json.recovery.assessmentId;
    const open = start.json.founder.hub.recoveryCenter.openAssessments;
    assert.deepEqual(open.map((a) => [a.assessmentId, a.kind, a.questions.length]), [[attemptId, "comeback", 10]]);
    assert.deepEqual(open[0].questions, start.json.recovery.questions, "a reload resumes the same lesson");
    assert.match(recoveryPanel(start.json.founder.hub.recoveryCenter), /fh-recovery-submit/);

    s.now += 5 * MIN;
    const submit = await s.post({ command: "recovery_assessment_submit", attemptId, answers: _answersWithWrong(await env.issuedAll(attemptId), 1) });
    assert.deepEqual([submit.statusCode, submit.json.recovery.score, submit.json.recovery.passed], [200, 90, true]);
    const ready = submit.json.founder.hub.recoveryCenter.readyAssessments;
    assert.deepEqual(ready.map((a) => [a.assessmentId, a.kind, a.score]), [[attemptId, "comeback", 90]]);
    assert.match(recoveryPanel(submit.json.founder.hub.recoveryCenter), /data-action="fh-recovery-claim" data-kind="comeback"/);

    const claimBody = { command: "recovery_claim", requestId: `ea02-claim-${++n}`, kind: "comeback", attemptId };
    const claim = await s.call("POST", claimBody);
    assert.equal(claim.statusCode, 200, claim.body);
    assert.deepEqual(claim.json.recovery, { kind: "comeback", creditG: 159, balanceAfterG: 250, xp: 0 });
    assert.equal(claim.json.founder.capital.balanceG, 250, "the snapshot in the same response shows the credited balance");
    // A retried tap (same request id) is answered from the receipt and pays nothing more; a new id cannot reuse the lesson.
    const retry = await s.call("POST", claimBody);
    assert.deepEqual(retry.json.recovery, claim.json.recovery);
    const again = await s.post({ command: "recovery_claim", kind: "comeback", attemptId });
    assert.deepEqual([again.statusCode, again.json], [409, { error: "assessment_already_used" }]);
    snap = (await s.call("GET")).json.founder;
    assert.equal(snap.capital.balanceG, 250);
    assert.equal(snap.hub.recoveryCenter.distressed, false);
    assert.deepEqual(snap.hub.recoveryCenter.readyAssessments, []);
    assert.equal(snap.hub.recoveryCenter.xp, 0);

    // Return to sustainable operations: the recovered founder can take the next real opportunity.
    s.now += 6 * H;
    const after = await s.operate("conservative", "normal", "normal");
    assert.equal(after.capital.balanceG, 260, "conservative/scheduled in a normal market nets +10 G");
    assert.equal(after.hub.market.history[0].kind, "operated");
  });

  t(": a failed lesson shows the 24 h retry time; the client keeps no recovery state", async (env) => {
    const s = await distressedFounder(env);
    const start = await s.post({ command: "recovery_assessment_start", kind: "comeback" });
    const attemptId = start.json.recovery.assessmentId;
    s.now += MIN;
    const failed = await s.post({ command: "recovery_assessment_submit", attemptId, answers: _answersWithWrong(await env.issuedAll(attemptId), 3) });
    assert.deepEqual([failed.json.recovery.score, failed.json.recovery.passed], [70, false]);
    const rc = failed.json.founder.hub.recoveryCenter;
    assert.equal(rc.retryAt.comeback, s.now + DAY);
    assert.match(recoveryPanel(rc), /retake the Comeback lesson after/);
    assert.doesNotMatch(recoveryPanel(rc), /data-kind="comeback"/);
    const early = await s.post({ command: "recovery_assessment_start", kind: "comeback" });
    assert.deepEqual([early.statusCode, early.json], [409, { error: "assessment_retry_cooldown" }]);
    s.now += DAY;
    const later = await s.post({ command: "recovery_assessment_start", kind: "comeback" });
    assert.equal(later.statusCode, 200);
    s.now += MIN;
    const id2 = later.json.recovery.assessmentId;
    await s.post({ command: "recovery_assessment_submit", attemptId: id2, answers: _answerKey(await env.issuedAll(id2)) });
    const claim = await s.post({ command: "recovery_claim", kind: "comeback", attemptId: id2 });
    assert.equal(claim.json.recovery.balanceAfterG, 250);
  });

  t(": another founder's lesson cannot be submitted or claimed through the session", async (env) => {
    const a = await distressedFounder(env);
    const start = await a.post({ command: "recovery_assessment_start", kind: "comeback" });
    const attemptId = start.json.recovery.assessmentId;
    // A second founder in the SAME database, signed in with their own session.
    const bob = String(++uidCounter);
    const h = harness({ store: a.founderStore, config, telegramUserId: bob, seed: SEED, startAt: a.now });
    await h.playRun(pickerForScore(50)); await h.send("enter_hub");
    for (const body of [{ command: "recovery_assessment_submit", attemptId, answers: _answerKey(await env.issuedAll(attemptId)) }, { command: "recovery_claim", kind: "comeback", attemptId }]) {
      const r2 = res();
      await handleFounder(req("POST", { requestId: `ea02-x-${++n}`, ...body }, bob, h.now + MIN), r2,
        { config, sessionSecret: SECRET, store: a.founderStore, recoveryStore: a.recoveryStore, env: RECOVERY_ENV, now: h.now + MIN });
      assert.deepEqual([r2.statusCode, r2.json], [404, { error: "assessment_not_found" }]);
    }
  });
}
