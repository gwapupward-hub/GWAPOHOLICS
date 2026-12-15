// CANDIDATE (EA-03 FD-11) — founder account deletion. Inactive: test-only acknowledgement, no hosted entry point, and it
// needs draft migration 008 (v2_account_deletion_requests).
//
// Founder side (authenticated by the verified Telegram session, never by request data):
//   account_deletion_status · account_deletion_request (explicit confirmation phrase) · account_deletion_cancel
// One pending request per founder; a duplicate request returns the existing one. Requests are idempotent by requestId.
//
// Operator side (completeAccountDeletion): a server-side function with an operator reference, not an HTTP command. In
// one founder-locked transaction it removes the personal identifiers the v2 schema holds — the Telegram link and the
// Telegram-keyed command receipts — and records completion evidence. Removing the link revokes access: a still-valid
// session cookie no longer resolves to the founder, and a later login starts a new founder from 0 G.
//
// Economic records (capital, Origin, cycles, XP, recovery receipts) are append-only integrity records and STAY, keyed only
// by the founder's random UUID, which nothing links to a person once the Telegram link is gone. Backups still hold the
// link until they expire; the completion evidence records that expiry from the operator-supplied retention schedule,
// or "schedule_pending" while no schedule is approved. Nothing here stores a Telegram user ID, a name or initData.
import { createHash, randomUUID } from "node:crypto";

export const DELETION_CANDIDATE_ACK = "isolated-local-test-only";
export const DELETION_CONFIRMATION = "DELETE MY FOUNDER ACCOUNT";
export const DELETION_COMMANDS = Object.freeze(["account_deletion_status", "account_deletion_request", "account_deletion_cancel"]);
const DAY = 86_400_000;

export class DeletionError extends Error { constructor(code, status = 409) { super(code); this.code = code; this.status = status; } }
const fail = (code, status) => { throw new DeletionError(code, status); };

export function permitsAccountDeletionCandidate(env = process.env) {
  return env.NODE_ENV === "test" && env.GWAP_V2_ACCOUNT_DELETION_TEST_ONLY === DELETION_CANDIDATE_ACK && !env.VERCEL && !env.VERCEL_ENV;
}
const view = (r) => r && { requestId: r.requestId, status: r.status, requestedAt: r.requestedAt, resolvedAt: r.resolvedAt ?? null };

export async function executeDeletionCommand({ store, env = process.env, telegramUserId, command, requestId, confirmation, now = Date.now() } = {}) {
  if (!permitsAccountDeletionCandidate(env)) fail("not_found", 404);
  if (!/^[1-9][0-9]{0,18}$/.test(String(telegramUserId ?? ""))) fail("identity_required", 401);
  if (!DELETION_COMMANDS.includes(command)) fail("invalid_command", 400);
  if (!Number.isSafeInteger(now) || now < 0) fail("invalid_request", 400);
  const mutating = command !== "account_deletion_status";
  if (mutating && (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{1,96}$/.test(requestId))) fail("invalid_request", 400);
  if (command === "account_deletion_request" && confirmation !== DELETION_CONFIRMATION) fail("confirmation_required", 400);
  const hash = mutating ? createHash("sha256").update(JSON.stringify({ command, confirmation: confirmation ?? null })).digest("hex") : null;
  return store.transaction(String(telegramUserId), async (tx) => {
    if (mutating) { const prior = await tx.getReceipt(requestId, hash); if (prior) return prior; }
    const founder = await tx.findFounder();
    if (!founder) fail("not_enrolled", 404);
    const pending = (await tx.listDeletionRequests(founder.founderId)).find((r) => r.status === "pending") ?? null;
    if (command === "account_deletion_status") return { pending: view(pending), confirmationPhrase: DELETION_CONFIRMATION };
    let result;
    if (command === "account_deletion_request") {
      if (pending) result = { pending: view(pending), duplicate: true };
      else {
        const r = { requestId: randomUUID(), founderId: founder.founderId, status: "pending", confirmationVersion: 1, requestedAt: now };
        await tx.insertDeletionRequest(r);
        result = { pending: view(r), duplicate: false };
      }
    } else {
      if (!pending) fail("no_pending_request");
      await tx.resolveDeletionRequest({ requestId: pending.requestId, status: "cancelled", resolvedAt: now });
      result = { pending: null, cancelled: pending.requestId };
    }
    await tx.setReceipt(requestId, result, hash);
    return result;
  });
}

/**
 * Operator completion. `operatorRef` is an operator label (lowercase, no personal data). `backupRetentionDays` comes from
 * the approved retention schedule; when no schedule is approved it is null and the evidence says so.
 */
export async function completeAccountDeletion({ store, env = process.env, deletionRequestId, operatorRef, backupRetentionDays = null, now = Date.now() } = {}) {
  if (!permitsAccountDeletionCandidate(env)) fail("not_found", 404);
  if (typeof deletionRequestId !== "string" || !/^[0-9a-f-]{36}$/.test(deletionRequestId)) fail("invalid_request", 400);
  if (typeof operatorRef !== "string" || !/^[a-z0-9_-]{1,64}$/.test(operatorRef)) fail("operator_required", 403);
  if (backupRetentionDays !== null && !(Number.isSafeInteger(backupRetentionDays) && backupRetentionDays > 0 && backupRetentionDays <= 3650)) fail("invalid_retention", 400);
  return store.operatorTransaction(deletionRequestId, async (tx) => {
    const r = await tx.getDeletionRequest(deletionRequestId);
    if (!r) fail("request_not_found", 404);
    if (r.status !== "pending") fail("request_not_pending");
    const removed = await tx.removePersonalIdentifiers(r.founderId);
    const evidence = { telegramLinksRemoved: removed.telegramLinks, commandReceiptsRemoved: removed.commandReceipts, economicRecordsRetained: true,
      backupExpiry: backupRetentionDays === null ? "schedule_pending" : "scheduled" };
    const backupExpiresAt = backupRetentionDays === null ? null : now + backupRetentionDays * DAY;
    await tx.resolveDeletionRequest({ requestId: r.requestId, status: "completed", resolvedAt: now, operatorRef, removed: evidence, backupExpiresAt });
    return { requestId: r.requestId, status: "completed", completedAt: now, removed: evidence, backupExpiresAt };
  });
}
