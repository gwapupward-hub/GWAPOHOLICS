/**
 * HTTP controller for GET/POST /api/v2/founder (feature-flagged, default OFF).
 *
 * Identity is taken ONLY from the signed session cookie. The body may carry
 * command, requestId, caseId and choiceId and nothing else: a founder id, run
 * id, score, balance, event or timestamp supplied by a client is rejected.
 * EA-02B adds three recovery commands (KEYS below). They are reachable only when config.recovery is set AND the caller
 * passes a recovery store; api/v2/founder.js passes none, so no hosted deployment can reach them before migration 007
 * and the recovery policy are separately approved.
 */
import { parseSessionCookie } from "../session.mjs";
import { send, authorizedMutation, jsonBody, exactKeys } from "../http.mjs";
import { executeFounderCommand, FounderError } from "./founder-service.mjs";
import { executeRecoveryCommand, RecoveryError } from "./recovery-service-candidate.mjs";
import { RecoveryStoreError } from "./postgres-recovery-store-candidate.mjs";
import { betaAdmits } from "../beta-access.mjs";

const RECOVERY = ["recovery_assessment_start", "recovery_assessment_submit", "recovery_claim"];
const MUTATING = ["origin_start_run", "origin_start_quest", "origin_choose", "enter_hub", "business_open", "operate", "reinvest", "market_commit", "market_resolve", "capacity_upgrade", ...RECOVERY];
const KEYS = Object.freeze({
  market_commit: ["command", "requestId", "policyVersion"],
  market_resolve: ["command", "requestId", "choiceId", "opportunityNumber", "policyVersion"],
  reinvest: ["command", "requestId", "choiceId", "policyVersion"],
  capacity_upgrade: ["command", "requestId", "choiceId", "policyVersion"],
  operate: ["command", "requestId", "choiceId", "cycleNumber", "policyVersion"],
  business_open: ["command", "requestId", "businessTypeId", "templateVersion", "choiceId"],
  // EA-02B. A client names the kind, the attempt and its letter answers; it can never send a score, balance or history.
  recovery_assessment_start: ["command", "requestId", "kind"],
  recovery_assessment_submit: ["command", "requestId", "attemptId", "answers"],
  recovery_claim: ["command", "requestId", "kind", "attemptId"]
});

/**
 * One founder request: the gameplay snapshot, plus (when the isolated recovery candidate is enabled) the recovery
 * status derived from canonical records. A recovery command runs in its own founder-locked transaction and the
 * response carries the fresh snapshot, so the client never has to compute a balance.
 */
export async function runFounderRequest({ config, store, recoveryStore, env = process.env, telegramUserId, input, now, newSeed, levelProvider, marketRolls }) {
  let recovery;
  if (RECOVERY.includes(input.command)) {
    if (!config.recovery || !recoveryStore) throw new FounderError("not_found", "Not found", 404);
    const { command, requestId, kind, attemptId, answers } = input;
    recovery = await executeRecoveryCommand({ store: recoveryStore, env, telegramUserId, command, requestId, kind, attemptId, answers, now });
  }
  const founder = await executeFounderCommand({ store, config, telegramUserId, now, newSeed, levelProvider, marketRolls,
    ...(recovery === undefined ? input : { command: "snapshot" }) });
  if (config.recovery && recoveryStore && founder?.enrolled && founder.hub) {
    founder.hub.recoveryCenter = await executeRecoveryCommand({ store: recoveryStore, env, telegramUserId, command: "recovery_status", now });
  }
  return recovery === undefined ? { founder } : { founder, recovery };
}

function fail(res, error) {
  if (error instanceof RecoveryError || error instanceof RecoveryStoreError) {
    const status = error.code === "rate_limited" ? 429 : error.status;
    if (status === 429) res.setHeader("Retry-After", "60");
    send(res, status, { error: error.code });
    return;
  }
  if (error instanceof FounderError) {
    if (error.status === 429) res.setHeader("Retry-After", "60");
    send(res, error.status, { error: error.code });
    return;
  }
  if (error?.code === "23505") { send(res, 409, { error: "conflict" }); return; }
  // Never leak database, host or query details.
  send(res, 503, { error: "founder_service_unavailable" });
}

export async function handleFounder(req, res, { config, sessionSecret, previousSessionSecret, store, recoveryStore, env, betaAllowedUserIds = null, now = Date.now(), newSeed, levelProvider, marketRolls } = {}) {
  // Disabled feature: indistinguishable from a missing route, no cookie parsing, no database access.
  if (!config?.founderHubEnabled) { send(res, 404, { error: "not_found" }); return; }
  if (!["GET", "POST"].includes(req.method)) { send(res, 405, { error: "method_not_allowed" }); return; }
  if (!sessionSecret || !store) { send(res, 503, { error: "founder_service_unavailable" }); return; }

  let session;
  try {
    session = parseSessionCookie(req.headers?.cookie, { secret: sessionSecret, previousSecret: previousSessionSecret, now });
  } catch { send(res, 503, { error: "founder_service_unavailable" }); return; }
  if (!session) { send(res, 401, { error: "sign_in_required" }); return; }
  if (!betaAdmits(betaAllowedUserIds, session.userId)) { send(res, 403, { error: "beta_invite_required" }); return; }

  let input = { command: "snapshot" };
  if (req.method === "POST") {
    if (!authorizedMutation(req)) { send(res, 403, { error: "forbidden_origin" }); return; }
    try { input = await jsonBody(req, 2048); } catch { send(res, 400, { error: "invalid_request" }); return; }
    const keys = Object.hasOwn(KEYS, input?.command) ? KEYS[input.command] : ["command", "requestId", "caseId", "choiceId"];
    if (!exactKeys(input, keys) || !MUTATING.includes(input.command)) {
      send(res, 400, { error: "invalid_command" }); return;
    }
  }
  try {
    send(res, 200, await runFounderRequest({ config, store, recoveryStore, env, telegramUserId: session.userId, input, now, newSeed, levelProvider, marketRolls }));
  } catch (error) { fail(res, error); }
}
