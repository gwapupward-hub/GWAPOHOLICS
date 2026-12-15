// CANDIDATE (OC-E-001 E1-E3, EA-02B) — the transactional recovery service. Reachable through /api/v2/founder ONLY when
// loadV2Config() sets config.recovery, which needs Phase C, the migration 007 schema flag AND the isolated test
// acknowledgement below; every hosted environment (VERCEL, VERCEL_ENV) and every non-test NODE_ENV refuses it.
//
// The client may send only: command, requestId, kind, attemptId, answers. Identity comes from the verified session (the
// caller passes the Telegram identity), and every eligibility fact — balance, grant history, rolling Sponsored history,
// assessment ownership and score, retry state, discipline state, capital integrity — is read inside the founder's
// transaction from canonical records, including verified business ownership (EA-03 FD-03). The pure policy (recovery-policy-candidate.mjs) then decides. Capital credit,
// receipt and the assessment's use commit together or not at all. No XP is ever issued.
import { createHash, randomInt, randomUUID } from "node:crypto";
import { recoveryDecision } from "./recovery-policy-candidate.mjs";
import { indicatorFromDecisions, DISCIPLINE_WINDOW_MS } from "./recovery-discipline-candidate.mjs";
import { issueAssessment, publicQuestions, scoreAssessment, ASSESSMENT_VERSION, SUBMIT_WITHIN_MS, USE_WITHIN_MS, RETRY_AFTER_FAILURE_MS } from "./recovery-assessment-candidate.mjs";

export const RECOVERY_CANDIDATE_ACK = "isolated-local-test-only";
export const RECOVERY_COMMANDS = Object.freeze(["recovery_status", "recovery_assessment_start", "recovery_assessment_submit", "recovery_claim"]);
const DAY = 86_400_000, WEEK = 7 * DAY;

export class RecoveryError extends Error { constructor(code, status = 409) { super(code); this.code = code; this.status = status; } }
const fail = (code, status) => { throw new RecoveryError(code, status); };

export function permitsRecoveryCandidate(env = process.env) {
  return env.NODE_ENV === "test" && env.GWAP_V2_RECOVERY_CANDIDATE_TEST_ONLY === RECOVERY_CANDIDATE_ACK && !env.VERCEL && !env.VERCEL_ENV;
}

/** Facts derived from canonical records only. */
async function facts(tx, founder, now) {
  const [capital, receipts, results, decisions, integrity, businessOwner] = await Promise.all([
    tx.getCapital(founder.founderId), tx.listRecoveryReceipts(founder.founderId), tx.listAssessmentResults(founder.founderId),
    tx.listRecentDecisions(founder.founderId, now - DISCIPLINE_WINDOW_MS), tx.verifyCapitalIntegrity(founder.founderId), tx.ownsBusiness(founder.founderId)]);
  const history = receipts.map((r) => ({ founderId: founder.founderId, kind: r.kind, assessmentId: r.assessmentId, score: r.score, at: r.at,
    balanceBeforeG: r.balanceBeforeG, creditG: r.creditG, xp: 0, policyVersion: 1, economicDenial: r.economicDenial ?? null }));
  const discipline = indicatorFromDecisions(decisions);
  const disciplineVerified = results.some((r) => r.kind === "discipline" && r.passed && r.submittedAt > now - DISCIPLINE_WINDOW_MS);
  return { balanceG: capital.balanceG, history, results, discipline, disciplineVerified, integrity, businessOwner: businessOwner === true };
}
const lastFailed = (results, kind) => results.filter((r) => r.kind === kind && !r.passed).sort((a, b) => b.submittedAt - a.submittedAt)[0] ?? null;

function decide(founder, f, now, kind, assessment) {
  return recoveryDecision({ founderId: founder.founderId, balanceG: f.balanceG, now, kind, history: f.history, assessment,
    disciplineRequired: f.discipline.invertedForecastUse, integrityVerified: f.integrity === true, businessOwner: f.businessOwner,
    economicDenial: null /* reserved: no durable economic-denial source is approved, so the adapter never sets one */ });
}
/** Would the claim be allowed if a fresh passing assessment existed? Used to refuse issuing assessments that cannot pay. */
function preview(founder, f, now, kind) {
  return decide(founder, f, now, kind, { id: "preview", founderId: founder.founderId, kind, score: 100, verified: true, issuedAt: now, completedAt: now, retryAllowed: true, disciplineVerified: true });
}

async function start(tx, founder, now, kind, rng) {
  if (!["comeback", "sponsored", "discipline"].includes(kind)) fail("invalid_kind", 400);
  const f = await facts(tx, founder, now);
  if (f.balanceG >= 100) fail("not_distressed");
  if (kind !== "discipline") { const p = preview(founder, f, now, kind); if (!p.allowed) fail(p.reason); }
  const failed = lastFailed(f.results, kind);
  if (failed && now - failed.submittedAt < RETRY_AFTER_FAILURE_MS) fail("assessment_retry_cooldown");
  const open = (await tx.listOpenAssessments(founder.founderId, now)).find((a) => a.kind === kind);
  if (open) fail("assessment_in_progress");
  const ready = f.results.find((r) => r.kind === kind && r.passed && !r.used && now - r.submittedAt <= USE_WITHIN_MS);
  if (ready && kind !== "discipline") fail("assessment_ready");
  const assessment = { assessmentId: randomUUID(), founderId: founder.founderId, kind, version: ASSESSMENT_VERSION, questions: issueAssessment(kind, rng), issuedAt: now, expiresAt: now + SUBMIT_WITHIN_MS };
  await tx.insertAssessment(assessment);
  return { assessmentId: assessment.assessmentId, kind, expiresAt: assessment.expiresAt, questions: publicQuestions(assessment.questions) };
}

async function submit(tx, founder, now, attemptId, answers) {
  const a = await tx.getAssessment(attemptId);
  if (!a || a.founderId !== founder.founderId) fail("assessment_not_found", 404);
  if (await tx.getAssessmentResult(attemptId)) fail("assessment_already_submitted");
  if (now > a.expiresAt) fail("assessment_expired");
  let scored; try { scored = scoreAssessment(a.questions, answers); } catch { fail("invalid_answers", 400); }
  await tx.insertAssessmentResult({ assessmentId: a.assessmentId, founderId: founder.founderId, kind: a.kind, ...scored, submittedAt: now });
  return { assessmentId: a.assessmentId, kind: a.kind, score: scored.score, passed: scored.passed };
}

async function claim(tx, founder, now, kind, attemptId) {
  if (!["comeback", "sponsored"].includes(kind)) fail("invalid_kind", 400);
  const a = await tx.getAssessment(attemptId), r = a && await tx.getAssessmentResult(attemptId);
  if (!a || a.founderId !== founder.founderId || !r) fail("assessment_not_found", 404);
  if (a.kind !== kind) fail("assessment_kind_mismatch");
  if (r.used) fail("assessment_already_used");
  if (now - r.submittedAt > USE_WITHIN_MS) fail("assessment_stale");
  const f = await facts(tx, founder, now);
  const failedBefore = f.results.find((x) => x.kind === kind && !x.passed && x.submittedAt <= a.issuedAt && a.issuedAt - x.submittedAt < RETRY_AFTER_FAILURE_MS);
  const decision = decide(founder, f, now, kind, { id: a.assessmentId, founderId: founder.founderId, kind, score: r.score, verified: true,
    issuedAt: a.issuedAt, completedAt: r.submittedAt, retryAllowed: !failedBefore, disciplineVerified: f.disciplineVerified });
  if (!decision.allowed) fail(decision.reason);
  const balanceAfterG = await tx.creditCapital({ founderId: founder.founderId, deltaG: decision.creditG, now });
  if (balanceAfterG !== decision.balanceAfterG) throw new Error("recovery and capital balances disagree");
  await tx.insertRecoveryReceipt({ receiptId: randomUUID(), sequence: f.history.filter((h) => h.kind === kind).length + 1, ...decision.receipt });
  return { kind, creditG: decision.creditG, balanceAfterG, xp: 0 };
}

async function status(tx, founder, now) {
  const f = await facts(tx, founder, now);
  const grants = f.history.filter((h) => h.kind === "comeback"), sponsors = f.history.filter((h) => h.kind === "sponsored" && now - h.at < WEEK);
  return { balanceG: f.balanceG, distressed: f.balanceG < 100, businessOwner: f.businessOwner,
    // EA-03 FD-03: before a business exists, unlimited best-score-only Origin replay is the recovery route.
    originReplayRoute: f.balanceG < 100 && !f.businessOwner, disciplineBasis: f.discipline.basis, comeback: { grantsUsed: grants.length, grantedG: grants.reduce((s, h) => s + h.creditG, 0), lastGrantAt: grants.at(-1)?.at ?? null },
    sponsored: { claimsInLast7Days: sponsors.length, grantedInLast7DaysG: sponsors.reduce((s, h) => s + h.creditG, 0) },
    comebackPreview: preview(founder, f, now, "comeback").reason, sponsoredPreview: preview(founder, f, now, "sponsored").reason,
    disciplineLessonRequired: f.discipline.invertedForecastUse && !f.disciplineVerified, xp: 0,
    // EA-02B: everything the player UI needs to resume after a reload is derived here, so the client keeps no state.
    openAssessments: await Promise.all((await tx.listOpenAssessments(founder.founderId, now)).map(async ({ assessmentId }) => {
      const a = await tx.getAssessment(assessmentId);
      return { assessmentId, kind: a.kind, expiresAt: a.expiresAt, questions: publicQuestions(a.questions) }; })),
    readyAssessments: f.results.filter((r) => r.passed && !r.used && r.kind !== "discipline" && now - r.submittedAt <= USE_WITHIN_MS)
      .map((r) => ({ assessmentId: r.assessmentId, kind: r.kind, score: r.score, usableUntil: r.submittedAt + USE_WITHIN_MS })),
    retryAt: Object.fromEntries(["comeback", "sponsored", "discipline"].map((k) => { const x = lastFailed(f.results, k);
      return [k, x && now - x.submittedAt < RETRY_AFTER_FAILURE_MS ? x.submittedAt + RETRY_AFTER_FAILURE_MS : null]; })) };
}

export async function executeRecoveryCommand({ store, env = process.env, telegramUserId, command, requestId, kind, attemptId, answers, now = Date.now(), rng = randomInt } = {}) {
  if (!permitsRecoveryCandidate(env)) fail("not_found", 404);
  if (!/^[1-9][0-9]{0,18}$/.test(String(telegramUserId ?? ""))) fail("identity_required", 401);
  if (!RECOVERY_COMMANDS.includes(command)) fail("invalid_command", 400);
  if (!Number.isSafeInteger(now) || now < 0) fail("invalid_request", 400);
  const mutating = command !== "recovery_status";
  if (mutating && (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{1,96}$/.test(requestId))) fail("invalid_request", 400);
  if (attemptId !== undefined && (typeof attemptId !== "string" || !/^[0-9a-f-]{36}$/.test(attemptId))) fail("invalid_request", 400);
  const hash = mutating ? createHash("sha256").update(JSON.stringify({ command, kind: kind ?? null, attemptId: attemptId ?? null, answers: answers ?? null })).digest("hex") : null;
  return store.transaction(String(telegramUserId), async (tx) => {
    if (mutating) { const prior = await tx.getReceipt(requestId, hash); if (prior) return prior; }
    const founder = await tx.findFounder();
    if (!founder) fail("not_enrolled");
    let result;
    if (command === "recovery_status") return status(tx, founder, now);
    if (command === "recovery_assessment_start") result = await start(tx, founder, now, kind, rng);
    else if (command === "recovery_assessment_submit") result = await submit(tx, founder, now, attemptId, answers);
    else result = await claim(tx, founder, now, kind, attemptId);
    await tx.setReceipt(requestId, result, hash);
    return result;
  });
}
