// INACTIVE CANDIDATE — PostgreSQL adapter for the recovery candidate (draft migration 007). Disposable databases only:
// it is not exported to api/, not used by the founder service and has no live-pool factory. Every transaction takes the
// SAME per-identity advisory lock as the founder service, so recovery and gameplay for one founder are serialised.
const TS = (n) => `('epoch'::timestamptz + ($${n}::bigint * interval '1 millisecond'))`;
const MS = (col, alias) => `(floor(extract(epoch from ${col}) * 1000))::bigint AS ${alias}`;
const num = (v) => (v === null || v === undefined ? null : Number(v));
export class RecoveryStoreError extends Error { constructor(code) { super(code); this.code = code; this.status = 409; } }

export function createPostgresRecoveryStore(pool, { commandBudget = { limit: 30, windowSeconds: 60 }, resolutionBalanceSchema = false } = {}) {
  if (!pool || typeof pool.connect !== "function") throw new Error("Database pool required");
  return {
    async transaction(telegramUserId, fn) {
      if (!/^[1-9][0-9]{0,18}$/.test(String(telegramUserId))) throw new Error("Invalid player ID");
      const uid = String(telegramUserId), client = await pool.connect(), q = (t, p) => client.query(t, p);
      let began = false;
      try {
        await q("BEGIN"); began = true;
        await q("SELECT pg_advisory_xact_lock(hashtextextended('gwap:v2:founder:' || $1::text, 0))", [uid]);
        const tx = {
          async findFounder() {
            const r = await q("SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id = $1::bigint", [uid]);
            return r.rows[0] ? { founderId: r.rows[0].founder_id } : null;
          },
          async getCapital(founderId) { return { balanceG: num((await q("SELECT balance_g FROM v2_capital_accounts WHERE founder_id = $1", [founderId])).rows[0].balance_g) }; },
          async creditCapital({ founderId, deltaG, now }) {
            const r = await q(`UPDATE v2_capital_accounts SET balance_g = balance_g + $2, revision = revision + 1, updated_at = ${TS(3)} WHERE founder_id = $1 RETURNING balance_g`, [founderId, deltaG, now]);
            if (r.rowCount !== 1) throw new Error("Capital account not found");
            return num(r.rows[0].balance_g);
          },
          async getReceipt(id, hash) {
            const r = await q("SELECT response, command_hash FROM v2_command_receipts WHERE telegram_user_id = $1::bigint AND idempotency_key = $2", [uid, id]);
            if (!r.rows.length) return null;
            if (r.rows[0].command_hash !== hash) throw new RecoveryStoreError("request_id_conflict");
            return r.rows[0].response;
          },
          async setReceipt(id, response, hash) {
            const budget = await q("SELECT count(*)::int AS n FROM v2_command_receipts WHERE telegram_user_id = $1::bigint AND created_at > now() - make_interval(secs => $2)", [uid, commandBudget.windowSeconds]);
            if (budget.rows[0].n >= commandBudget.limit) throw new RecoveryStoreError("rate_limited");
            await q("INSERT INTO v2_command_receipts (telegram_user_id, idempotency_key, command_hash, response) VALUES ($1::bigint, $2, $3, $4::jsonb)", [uid, id, hash, JSON.stringify(response)]);
          },
          async listRecoveryReceipts(founderId) {
            const r = await q(`SELECT kind, assessment_id, score, balance_before_g, credit_g, economic_denial, sequence, ${MS("occurred_at", "at")}
              FROM v2_recovery_receipts WHERE founder_id = $1 ORDER BY occurred_at, kind, sequence`, [founderId]);
            return r.rows.map((x) => ({ kind: x.kind, assessmentId: x.assessment_id, score: x.score, balanceBeforeG: x.balance_before_g, creditG: x.credit_g, economicDenial: x.economic_denial, sequence: x.sequence, at: num(x.at) }));
          },
          async listAssessmentResults(founderId) {
            const r = await q(`SELECT x.assessment_id, x.kind, x.correct, x.total, x.score, x.passed, ${MS("x.submitted_at", "submitted")},
                EXISTS (SELECT 1 FROM v2_recovery_receipts r WHERE r.assessment_id = x.assessment_id) AS used
              FROM v2_recovery_assessment_results x WHERE x.founder_id = $1`, [founderId]);
            return r.rows.map((x) => ({ assessmentId: x.assessment_id, founderId, kind: x.kind, correct: x.correct, total: x.total, score: x.score, passed: x.passed, submittedAt: num(x.submitted), used: x.used }));
          },
          async listOpenAssessments(founderId, now) {
            const r = await q(`SELECT a.assessment_id, a.kind FROM v2_recovery_assessments a WHERE a.founder_id = $1 AND a.expires_at >= ${TS(2)}
              AND NOT EXISTS (SELECT 1 FROM v2_recovery_assessment_results x WHERE x.assessment_id = a.assessment_id)`, [founderId, now]);
            return r.rows.map((x) => ({ assessmentId: x.assessment_id, kind: x.kind }));
          },
          async getAssessment(id) {
            const r = await q(`SELECT assessment_id, founder_id, kind, question_set_version, questions, ${MS("issued_at", "issued")}, ${MS("expires_at", "expires")} FROM v2_recovery_assessments WHERE assessment_id = $1`, [id]);
            const x = r.rows[0];
            return x ? { assessmentId: x.assessment_id, founderId: x.founder_id, kind: x.kind, version: x.question_set_version, questions: x.questions, issuedAt: num(x.issued), expiresAt: num(x.expires) } : null;
          },
          async getAssessmentResult(id) {
            const r = await q(`SELECT x.assessment_id, x.founder_id, x.kind, x.score, x.passed, ${MS("x.submitted_at", "submitted")},
                EXISTS (SELECT 1 FROM v2_recovery_receipts r WHERE r.assessment_id = x.assessment_id) AS used FROM v2_recovery_assessment_results x WHERE x.assessment_id = $1`, [id]);
            const x = r.rows[0];
            return x ? { assessmentId: x.assessment_id, founderId: x.founder_id, kind: x.kind, score: x.score, passed: x.passed, submittedAt: num(x.submitted), used: x.used } : null;
          },
          async insertAssessment(a) {
            await q(`INSERT INTO v2_recovery_assessments (assessment_id, founder_id, kind, question_set_version, questions, issued_at, expires_at) VALUES ($1, $2, $3, $4, $5::jsonb, ${TS(6)}, ${TS(7)})`,
              [a.assessmentId, a.founderId, a.kind, a.version, JSON.stringify(a.questions), a.issuedAt, a.expiresAt]);
          },
          async insertAssessmentResult(r) {
            await q(`INSERT INTO v2_recovery_assessment_results (assessment_id, founder_id, kind, correct, total, score, passed, submitted_at) VALUES ($1, $2, $3, $4, $5, $6, $7, ${TS(8)})`,
              [r.assessmentId, r.founderId, r.kind, r.correct, r.total, r.score, r.passed, r.submittedAt]);
          },
          async insertRecoveryReceipt(r) {
            await q(`INSERT INTO v2_recovery_receipts (receipt_id, founder_id, kind, sequence, assessment_id, policy_version, score, balance_before_g, credit_g, economic_denial, occurred_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, ${TS(11)})`,
              [r.receiptId, r.founderId, r.kind, r.sequence, r.assessmentId, r.policyVersion, r.score, r.balanceBeforeG, r.creditG, r.economicDenial, r.at]);
          },
          async listRecentDecisions(founderId, since) {
            const r = await q(`SELECT c.forecast, r.choice_id${resolutionBalanceSchema ? ", r.balance_at_resolution_g" : ""} FROM v2_opportunity_resolutions r
                JOIN v2_market_commitments c ON c.business_id = r.business_id AND c.opportunity_number = r.opportunity_number
              WHERE r.founder_id = $1 AND r.resolved_at >= ${TS(2)} ORDER BY r.opportunity_number`, [founderId, since]);
            return r.rows.map((x) => (x.balance_at_resolution_g == null ? { forecast: x.forecast, choice: x.choice_id } : { forecast: x.forecast, choice: x.choice_id, balanceG: num(x.balance_at_resolution_g) }));
          },
          async ownsBusiness(founderId) {
            return (await q("SELECT EXISTS (SELECT 1 FROM v2_businesses WHERE owner_founder_id = $1) AS owner", [founderId])).rows[0].owner === true;
          },
          async verifyCapitalIntegrity(founderId) {
            const r = await q(`SELECT NOT EXISTS (SELECT 1 FROM v2_origin_reconciliation_issues WHERE founder_id = $1)
              AND NOT EXISTS (SELECT 1 FROM v2_recovery_reconciliation_issues WHERE founder_id = $1) AS ok`, [founderId]);
            return r.rows[0].ok;
          }
        };
        const out = await fn(tx);
        await q("COMMIT"); began = false;
        return out;
      } catch (e) {
        if (began) { try { await q("ROLLBACK"); } catch { /* ignore */ } }
        throw e;
      } finally { client.release(); }
    }
  };
}
