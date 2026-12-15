// TEST SUPPORT (EA-03 FD-11): the account-deletion candidate on the in-memory twin AND real PostgreSQL (draft 008).
import test from "node:test";
import assert from "node:assert/strict";
import { executeFounderCommand } from "../../server/v2/founder-service.mjs";
import { executeDeletionCommand, completeAccountDeletion, DeletionError, DELETION_CONFIRMATION } from "../../server/v2/account-deletion-candidate.mjs";
import { phaseCConfig, pickerForScore } from "./phase-c-suite.mjs";
import { harness } from "./origin-play.mjs";
import { seedWithRegimes } from "./phase-b-suite.mjs";

export const DELETION_ENV = Object.freeze({ NODE_ENV: "test", GWAP_V2_ACCOUNT_DELETION_TEST_ONLY: "isolated-local-test-only" });
const SEED = seedWithRegimes([true, false, true, false, true]);
let counter = 0;
const rid = (p) => `${p}-${++counter}-${Math.random().toString(36).slice(2, 8)}`;
const code = (c) => (e) => e instanceof DeletionError && e.code === c;

export function defineDeletionSuite(label, factory) {
  const t = (name, fn) => test(`[${label}] EA-03 deletion ${name}`, { skip: factory.skip }, async () => { const env = await factory.create(); try { await fn(env); } finally { await env.close(); } });
  let uidCounter = 5600000000;
  const del = (env, uid, command, extra = {}, now = 1_900_000_000_000, opts = {}) =>
    executeDeletionCommand({ store: env.deletionStore, env: opts.env ?? DELETION_ENV, telegramUserId: uid, command, requestId: extra.requestId ?? rid(command), now, ...extra });
  async function founder(env) {
    const uid = String(++uidCounter);
    const h = harness({ store: env.founderStore, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
    await h.playRun(pickerForScore(900));
    return { uid };
  }

  t("is unreachable outside the acknowledged isolated test environment", async (env) => {
    const f = await founder(env);
    for (const bad of [{}, { NODE_ENV: "test" }, { ...DELETION_ENV, VERCEL: "1" }, { ...DELETION_ENV, VERCEL_ENV: "preview" }, { ...DELETION_ENV, NODE_ENV: "production" }]) {
      await assert.rejects(() => del(env, f.uid, "account_deletion_status", {}, undefined, { env: bad }), code("not_found"));
      await assert.rejects(() => completeAccountDeletion({ store: env.deletionStore, env: bad, deletionRequestId: "00000000-0000-4000-8000-000000000000", operatorRef: "ops" }), code("not_found"));
    }
  });

  t("request needs the exact confirmation; duplicates return the same pending request; retries replay; cancel resolves it", async (env) => {
    const f = await founder(env);
    await assert.rejects(() => del(env, f.uid, "account_deletion_request", { confirmation: "delete" }), code("confirmation_required"));
    const requestId = rid("r");
    const a = await del(env, f.uid, "account_deletion_request", { confirmation: DELETION_CONFIRMATION, requestId });
    assert.equal(a.pending.status, "pending"); assert.equal(a.duplicate, false);
    assert.deepEqual(await del(env, f.uid, "account_deletion_request", { confirmation: DELETION_CONFIRMATION, requestId }), a, "same requestId replays");
    const b = await del(env, f.uid, "account_deletion_request", { confirmation: DELETION_CONFIRMATION });
    assert.equal(b.duplicate, true); assert.equal(b.pending.requestId, a.pending.requestId);
    const c = await del(env, f.uid, "account_deletion_cancel");
    assert.equal(c.cancelled, a.pending.requestId);
    await assert.rejects(() => del(env, f.uid, "account_deletion_cancel"), code("no_pending_request"));
    assert.equal((await del(env, f.uid, "account_deletion_status")).pending, null);
    await assert.rejects(() => del(env, "5699999999", "account_deletion_status"), code("not_enrolled"));
  });

  t("operator completion removes the Telegram link and receipts, revokes access, keeps economic records, records evidence", async (env) => {
    const f = await founder(env);
    const before = await executeFounderCommand({ store: env.founderStore, config: phaseCConfig, telegramUserId: f.uid, command: "snapshot", now: 1_900_000_000_000 });
    assert.equal(before.capital.balanceG, 900);
    const founderId = await env.founderIdOf(f.uid);
    const req = (await del(env, f.uid, "account_deletion_request", { confirmation: DELETION_CONFIRMATION })).pending.requestId;
    await assert.rejects(() => completeAccountDeletion({ store: env.deletionStore, env: DELETION_ENV, deletionRequestId: req, operatorRef: "Ops Person" }), code("operator_required"));
    await assert.rejects(() => completeAccountDeletion({ store: env.deletionStore, env: DELETION_ENV, deletionRequestId: req, operatorRef: "ops", backupRetentionDays: 0 }), code("invalid_retention"));
    const done = await completeAccountDeletion({ store: env.deletionStore, env: DELETION_ENV, deletionRequestId: req, operatorRef: "ops-founder", now: 1_900_000_100_000 });
    assert.equal(done.status, "completed"); assert.equal(done.removed.telegramLinksRemoved, 1); assert.ok(done.removed.commandReceiptsRemoved >= 1);
    assert.equal(done.removed.backupExpiry, "schedule_pending"); assert.equal(done.backupExpiresAt, null);
    assert.equal(JSON.stringify(done).includes(f.uid), false, "no Telegram identifier in the evidence");
    assert.equal(await env.founderIdOf(f.uid), null, "the Telegram link is gone");
    assert.equal(await env.receiptCountFor(f.uid), 0, "Telegram-keyed command receipts are gone");
    assert.equal(await env.capitalOf(founderId), 900, "economic integrity records stay under the random founder UUID");
    const after = await executeFounderCommand({ store: env.founderStore, config: phaseCConfig, telegramUserId: f.uid, command: "snapshot", now: 1_900_000_200_000 });
    assert.equal(after.enrolled, false, "the old session no longer reaches the deleted founder");
    await assert.rejects(() => completeAccountDeletion({ store: env.deletionStore, env: DELETION_ENV, deletionRequestId: req, operatorRef: "ops" }), (e) => e instanceof DeletionError);
    await assert.rejects(() => completeAccountDeletion({ store: env.deletionStore, env: DELETION_ENV, deletionRequestId: "00000000-0000-4000-8000-00000000abcd", operatorRef: "ops" }), code("request_not_found"));
    // A later login is a new founder from 0 G; nothing is reattached.
    const h = harness({ store: env.founderStore, config: phaseCConfig, telegramUserId: f.uid, seed: SEED, startAt: 1_900_000_300_000 });
    const fresh = await h.send("origin_start_run");
    assert.equal(fresh.capital.balanceG, 0);
    assert.notEqual(await env.founderIdOf(f.uid), founderId);
  });

  t("a scheduled backup expiry is recorded from the operator-supplied retention period", async (env) => {
    const f = await founder(env);
    const req = (await del(env, f.uid, "account_deletion_request", { confirmation: DELETION_CONFIRMATION })).pending.requestId;
    const done = await completeAccountDeletion({ store: env.deletionStore, env: DELETION_ENV, deletionRequestId: req, operatorRef: "ops", backupRetentionDays: 30, now: 1_900_000_000_000 });
    assert.equal(done.removed.backupExpiry, "scheduled"); assert.equal(done.backupExpiresAt, 1_900_000_000_000 + 30 * 86_400_000);
  });
}
