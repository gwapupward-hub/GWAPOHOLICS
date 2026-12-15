// CANDIDATE (EA-03 FD-11) PostgreSQL store for account deletion. Needs draft migration 008. Uses the SAME per-founder
// advisory lock as the founder store, so a deletion never interleaves with a gameplay command for that founder.
const TS = (n) => `to_timestamp($${n}::double precision / 1000)`;
const MS = (col, as) => `(extract(epoch FROM ${col}) * 1000)::bigint AS ${as}`;
const num = (v) => (v === null || v === undefined ? null : Number(v));
const row = (r) => ({ requestId: r.request_id, founderId: r.founder_id, status: r.status, requestedAt: num(r.requested), resolvedAt: num(r.resolved) });
const lock = (q, uid) => q("SELECT pg_advisory_xact_lock(hashtextextended('gwap:v2:founder:' || $1::text, 0))", [uid]);

export function createPostgresDeletionStore(pool) {
  if (!pool || typeof pool.connect !== "function") throw new Error("Database pool required");
  async function run(work) {
    const client = await pool.connect(), q = (t, p) => client.query(t, p);
    let began = false;
    try { await q("BEGIN"); began = true; const out = await work(q); await q("COMMIT"); return out; }
    catch (e) { if (began) await q("ROLLBACK").catch(() => {}); throw e; }
    finally { client.release(); }
  }
  const common = (q) => ({
    async listDeletionRequests(founderId) {
      return (await q(`SELECT request_id, founder_id, status, ${MS("requested_at", "requested")}, ${MS("resolved_at", "resolved")}
        FROM v2_account_deletion_requests WHERE founder_id = $1 ORDER BY requested_at`, [founderId])).rows.map(row);
    },
    async getDeletionRequest(id) {
      const r = await q(`SELECT request_id, founder_id, status, ${MS("requested_at", "requested")}, ${MS("resolved_at", "resolved")}
        FROM v2_account_deletion_requests WHERE request_id = $1`, [id]);
      return r.rows[0] ? row(r.rows[0]) : null;
    },
    async insertDeletionRequest(r) {
      await q(`INSERT INTO v2_account_deletion_requests (request_id, founder_id, status, confirmation_version, requested_at) VALUES ($1, $2, 'pending', $3, ${TS(4)})`,
        [r.requestId, r.founderId, r.confirmationVersion, r.requestedAt]);
    },
    async resolveDeletionRequest({ requestId, status, resolvedAt, operatorRef = null, removed = null, backupExpiresAt = null }) {
      const r = await q(`UPDATE v2_account_deletion_requests SET status = $2, resolved_at = ${TS(3)}, operator_ref = $4, removed = $5::jsonb,
          backup_expires_at = CASE WHEN $6::double precision IS NULL THEN NULL ELSE to_timestamp($6::double precision / 1000) END
        WHERE request_id = $1 AND status = 'pending'`, [requestId, status, resolvedAt, operatorRef, removed === null ? null : JSON.stringify(removed), backupExpiresAt]);
      if (r.rowCount !== 1) throw new Error("Deletion request is not pending");
    }
  });
  return {
    /** Founder-side transaction: locked by the session's Telegram identity, like every founder command. */
    async transaction(telegramUserId, fn) {
      const uid = String(telegramUserId);
      if (!/^[1-9][0-9]{0,18}$/.test(uid)) throw new Error("Invalid player ID");
      return run(async (q) => {
        await lock(q, uid);
        return fn({ ...common(q),
          async findFounder() { const r = await q("SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id = $1::bigint", [uid]); return r.rows[0] ? { founderId: r.rows[0].founder_id } : null; },
          async getReceipt(id, hash) {
            const r = await q("SELECT response, command_hash FROM v2_command_receipts WHERE telegram_user_id = $1::bigint AND idempotency_key = $2", [uid, id]);
            if (!r.rows.length) return null;
            if (r.rows[0].command_hash !== hash) throw Object.assign(new Error("request_id_conflict"), { code: "request_id_conflict", status: 409 });
            return r.rows[0].response;
          },
          async setReceipt(id, response, hash) {
            await q("INSERT INTO v2_command_receipts (telegram_user_id, idempotency_key, command_hash, response) VALUES ($1::bigint, $2, $3, $4::jsonb)", [uid, id, hash, JSON.stringify(response)]);
          } });
      });
    },
    /** Operator transaction: resolves the founder's Telegram identity INSIDE the database and takes the same lock. */
    async operatorTransaction(deletionRequestId, fn) {
      return run(async (q) => {
        const link = await q(`SELECT a.telegram_user_id::text AS uid FROM v2_account_deletion_requests d
          JOIN v2_founder_telegram_accounts a ON a.founder_id = d.founder_id WHERE d.request_id = $1`, [deletionRequestId]);
        if (link.rows[0]) await lock(q, link.rows[0].uid);
        return fn({ ...common(q),
          async removePersonalIdentifiers(founderId) {
            const linkRow = await q("DELETE FROM v2_founder_telegram_accounts WHERE founder_id = $1 RETURNING telegram_user_id", [founderId]);
            if (linkRow.rowCount !== 1) throw new Error("Founder has no Telegram link to remove");
            const receipts = await q("DELETE FROM v2_command_receipts WHERE telegram_user_id = $1", [linkRow.rows[0].telegram_user_id]);
            return { telegramLinks: linkRow.rowCount, commandReceipts: receipts.rowCount };
          } });
      });
    }
  };
}
