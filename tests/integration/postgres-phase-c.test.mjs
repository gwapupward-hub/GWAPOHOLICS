// Real PostgreSQL integration for Operation Capital Phase C (migration 005). Runs ONLY against disposable databases:
// it creates its own scratch database `gwapoholics_phasec_ci` on the CI cluster, applies migrations 001-005, and
// never touches the shared founder database. Skipped when GWAPOHOLICS_TEST_DATABASE_URL is unset.
//   node --test tests/integration/postgres-phase-c.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { createPostgresFounderStore } from "../../server/v2/postgres-founder-store.mjs";
import { definePhaseCSuite, failingStore, phaseCConfig, level, rollsFor, pickerForScore } from "../support/phase-c-suite.mjs";
import { executeFounderCommand } from "../../server/v2/founder-service.mjs";
import { harness } from "../support/origin-play.mjs";
import { seedWithRegimes } from "../support/phase-b-suite.mjs";

const database = process.env.GWAPOHOLICS_TEST_DATABASE_URL;
const SCRATCH = "gwapoholics_phasec_ci";
const read = (name) => readFile(new URL(`../../server/sql/${name}`, import.meta.url), "utf8");
const scriptText = (name) => readFile(new URL(`../../scripts/${name}`, import.meta.url), "utf8");
const urlFor = (name) => { const u = new URL(database); u.pathname = "/" + name; return u.toString(); };
const ms = (col) => `(floor(extract(epoch from ${col}) * 1000))::bigint`;
const TABLES = `v2_milestone_evidence, v2_opportunity_resolutions, v2_market_commitments, v2_operating_cycles, v2_capacity_upgrades, v2_founder_decisions,
  v2_capital_debit_ledger, v2_businesses, v2_command_receipts, v2_telemetry_events, v2_reputation_events, v2_origin_settlements, v2_capital_credit_ledger,
  v2_capital_accounts, v2_origin_qualification, v2_origin_quest_results, v2_origin_runs, v2_founder_telegram_accounts, v2_founders`;

let prepared;
async function ensureScratch() {
  prepared ??= (async () => {
    const admin = new Pool({ connectionString: database, max: 1 });
    try {
      await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH}`);
      await admin.query(`CREATE DATABASE ${SCRATCH}`);
    } catch (error) { await admin.end(); assert.fail("needs CREATE DATABASE on the disposable cluster: " + error.message); }
    await admin.end();
    const pool = new Pool({ connectionString: urlFor(SCRATCH), max: 2 });
    try {
      assert.equal((await pool.query("SELECT current_database() AS n")).rows[0].n, SCRATCH, "refusing to run outside the scratch database");
      for (const file of ["001_initial.sql", "002_v2_founder_entry.sql", "003_v2_first_business.sql", "004_v2_operating_cycles.sql", "005_v2_streetwear_market.sql"]) await pool.query(await read(file));
    } finally { await pool.end(); }
  })();
  return prepared;
}

async function create() {
  await ensureScratch();
  const pools = [];
  const open = (max = 12) => { const p = new Pool({ connectionString: urlFor(SCRATCH), max, connectionTimeoutMillis: 5000 }); pools.push(p); return p; };
  const pool = open();
  await pool.query(`TRUNCATE ${TABLES} RESTART IDENTITY CASCADE`);
  const q = (text, params) => pool.query(text, params);
  const legacyIds = [];
  const store = createPostgresFounderStore(pool, { commandBudget: { limit: 100000, windowSeconds: 60 } });
  const env = {
    store, pool, open,
    async reconnect() { return createPostgresFounderStore(open(2), { commandBudget: { limit: 100000, windowSeconds: 60 } }); },
    failing: (method) => failingStore(store, method),
    async close() {
      for (const id of legacyIds) {
        await q("DELETE FROM command_receipts WHERE telegram_user_id=$1", [id]); await q("DELETE FROM virtual_ledger WHERE telegram_user_id=$1", [id]);
        await q("DELETE FROM quest_runs WHERE telegram_user_id=$1", [id]); await q("DELETE FROM players WHERE telegram_user_id=$1", [id]);
      }
      await Promise.all(pools.map((p) => p.end()));
    },
    async counts() {
      return (await q(`SELECT (SELECT count(*)::int FROM v2_founders) AS founders, (SELECT count(*)::int FROM v2_origin_runs) AS runs, (SELECT count(*)::int FROM v2_capital_credit_ledger) AS ledger,
        (SELECT count(*)::int FROM v2_origin_settlements) AS settlements, (SELECT count(*)::int FROM v2_market_commitments) AS commitments,
        (SELECT count(*)::int FROM v2_opportunity_resolutions) AS resolutions, (SELECT count(*)::int FROM v2_operating_cycles) AS cycles`)).rows[0];
    },
    async telemetry() {
      return (await q("SELECT event_name, properties FROM v2_telemetry_events ORDER BY occurred_at, event_id")).rows.map((x) => ({ eventName: x.event_name, properties: x.properties }));
    },
    async debits() {
      return (await q("SELECT transaction_id, amount_g, reserve_g, balance_after_g FROM v2_capital_debit_ledger ORDER BY occurred_at")).rows
        .map((x) => ({ transactionId: x.transaction_id, amountG: Number(x.amount_g), reserveG: Number(x.reserve_g), balanceAfterG: Number(x.balance_after_g) }));
    },
    async cycles() {
      return (await q(`SELECT transaction_id, cycle_number, policy_version, choice_id, supplier, units_sold, unit_price_g, cost_g, revenue_g, balance_before_g, balance_after_g, xp, ${ms("settled_at")} AS settled
        FROM v2_operating_cycles ORDER BY settled_at, cycle_number`)).rows.map((x) => ({ transactionId: x.transaction_id, cycleNumber: x.cycle_number, policyVersion: x.policy_version, choiceId: x.choice_id,
        supplier: x.supplier, unitsSold: Number(x.units_sold), unitPriceG: Number(x.unit_price_g), costG: Number(x.cost_g), revenueG: Number(x.revenue_g),
        balanceBeforeG: Number(x.balance_before_g), balanceAfterG: Number(x.balance_after_g), xp: Number(x.xp), settledAt: Number(x.settled) }));
    },
    async commitments() {
      return (await q(`SELECT opportunity_number, market, forecast, ${ms("committed_at")} AS at FROM v2_market_commitments ORDER BY committed_at, opportunity_number`)).rows
        .map((x) => ({ number: x.opportunity_number, market: x.market, forecast: x.forecast, committedAt: Number(x.at) }));
    },
    async resolutions() {
      return (await q(`SELECT opportunity_number, kind, choice_id, operating_transaction_id, ${ms("resolved_at")} AS at FROM v2_opportunity_resolutions ORDER BY resolved_at, opportunity_number`)).rows
        .map((x) => ({ number: x.opportunity_number, kind: x.kind, choiceId: x.choice_id, operatingTransactionId: x.operating_transaction_id, resolvedAt: Number(x.at) }));
    },
    async milestones() {
      return (await q("SELECT kind, award_key, opening_transaction_id, cycle_transaction_id FROM v2_milestone_evidence ORDER BY occurred_at, kind")).rows
        .map((x) => ({ kind: x.kind, awardKey: x.award_key, openingTransactionId: x.opening_transaction_id, cycleTransactionId: x.cycle_transaction_id }));
    },
    async founderIdFor(uid) { return (await q("SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id=$1", [uid])).rows[0]?.founder_id; },
    async clearGraduation(uid) { await q("UPDATE v2_origin_qualification SET graduated_at = NULL WHERE founder_id = (SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id=$1)", [uid]); },
    async corruptTwoOpenCommitments(uid) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL session_replication_role = replica");   // superuser-only: bypasses the very triggers the migration adds
        await client.query(`INSERT INTO v2_market_commitments (business_id, founder_id, opportunity_number, policy_version, market, forecast, committed_at)
          SELECT c.business_id, c.founder_id, c.opportunity_number + 1, c.policy_version, c.market, c.forecast, c.committed_at FROM v2_market_commitments c
           WHERE c.founder_id = (SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id=$1) ORDER BY c.opportunity_number DESC LIMIT 1`, [uid]);
        await client.query("COMMIT");
      } finally { client.release(); }
    },
    async assertReconciled() {
      assert.deepEqual((await q("SELECT * FROM v2_origin_reconciliation_issues")).rows, [], "capital reconciliation view must be empty");
      assert.deepEqual((await q("SELECT * FROM v2_market_reconciliation_issues")).rows, [], "market reconciliation view must be empty");
    },
    legacy: {
      async seed(uid) {
        legacyIds.push(uid);
        await q(`INSERT INTO players (telegram_user_id, game_state, balance, seed) VALUES ($1, '{"schema":2,"balance":1000,"seed":5,"played":[],"ledger":[]}', 1000, 5)`, [uid]);
        await q(`INSERT INTO virtual_ledger (telegram_user_id, event_type, amount, balance_after, idempotency_key) VALUES ($1, 'welcome', 1000, 1000, 'welcome-fixture')`, [uid]);
      },
      async fingerprint() {
        return (await q(`SELECT md5(concat_ws('|',
          (SELECT coalesce(string_agg(p::text, ','), '') FROM players p WHERE telegram_user_id IN (SELECT unnest($1::bigint[]))),
          (SELECT coalesce(string_agg(l::text, ','), '') FROM virtual_ledger l WHERE telegram_user_id IN (SELECT unnest($1::bigint[]))),
          (SELECT coalesce(string_agg(c::text, ','), '') FROM quest_runs c WHERE telegram_user_id IN (SELECT unnest($1::bigint[]))),
          (SELECT coalesce(string_agg(c::text, ','), '') FROM command_receipts c WHERE telegram_user_id IN (SELECT unnest($1::bigint[]))))) AS fp`, [legacyIds])).rows[0].fp;
      }
    }
  };
  return env;
}

definePhaseCSuite("postgres", { create, skip: !database });

// ---------------------------------------------------------------------------------------------------------------
// Database-level guarantees: these hold even if the application is wrong or someone writes SQL directly.
// ---------------------------------------------------------------------------------------------------------------
const SEED = seedWithRegimes([true, false, true, false, true]);
const dbTest = (name, fn) => test(`[postgres] OC-C db ${name}`, { skip: !database }, async () => {
  const env = await create();
  try { await fn(env); } finally { await env.close(); }
});
let uidCounter = 4310000000;
async function ownedBusiness(env, { resolved = false } = {}) {
  const uid = String(++uidCounter);
  const h = harness({ store: env.store, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
  await h.playRun((id) => pickerForScore(2000)(id));
  await h.send("enter_hub");
  const now = h.now + 1000;
  const run = (command, extra, at, opts = {}) => executeFounderCommand({ store: env.store, config: phaseCConfig, telegramUserId: uid, command, requestId: `db-${command}-${Math.random().toString(36).slice(2, 10)}`, now: at, levelProvider: level(5), ...opts, ...extra });
  await run("business_open", { businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" }, now);
  const ids = (await env.pool.query("SELECT business_id, owner_founder_id FROM v2_businesses WHERE owner_founder_id = (SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id=$1)", [uid])).rows[0];
  if (resolved) {
    await run("market_commit", { policyVersion: 2 }, now + 1000, { marketRolls: () => rollsFor("normal", "normal") });
    await run("market_resolve", { choiceId: "balanced", opportunityNumber: 1, policyVersion: 2 }, now + 1000);
  }
  return { uid, businessId: ids.business_id, founderId: ids.owner_founder_id, now: now + 2000, run };
}
const rejectsSql = (env, sql, params, pattern) => assert.rejects(() => env.pool.query(sql, params), pattern);
// BEFORE INSERT guard triggers run ahead of CHECK and FOREIGN KEY constraints, so any of these is a correct rejection.
const REFUSED = /check|violates|foreign key|must reference|must match|sequential|Resolve the open|first profitable/i;
const insertCommitment = (b, number, extra = {}) => ["INSERT INTO v2_market_commitments (business_id, founder_id, opportunity_number, policy_version, market, forecast, committed_at) VALUES ($1,$2,$3,$4,$5,$6, now())",
  [b.businessId, b.founderId, number, extra.version ?? 2, extra.market ?? "normal", extra.forecast ?? "normal"]];

dbTest("commitments, resolutions and milestone evidence are append-only", async (env) => {
  await ownedBusiness(env, { resolved: true });
  const updates = { v2_market_commitments: "market = 'weak'", v2_opportunity_resolutions: "choice_id = 'pause'", v2_milestone_evidence: "policy_reference = 'x'" };
  for (const [table, set] of Object.entries(updates)) {
    await rejectsSql(env, `UPDATE ${table} SET ${set}`, [], /append-only/);
    await rejectsSql(env, `DELETE FROM ${table}`, [], /append-only/);
  }
});

dbTest("opportunity numbers are sequential and only one opportunity may be open", async (env) => {
  const b = await ownedBusiness(env, { resolved: true });
  await rejectsSql(env, ...insertCommitment(b, 3), /sequential/);             // skips number 2
  await rejectsSql(env, ...insertCommitment(b, 1), /sequential|duplicate key/); // reuses number 1
  await rejectsSql(env, ...insertCommitment(b, 2, { market: "boom" }), REFUSED);        // not a market
  await env.pool.query(...insertCommitment(b, 2));
  await rejectsSql(env, ...insertCommitment(b, 3), /Resolve the open opportunity/);
});

dbTest("a resolution must match its commitment and its operating receipt; pauses carry no receipt", async (env) => {
  const b = await ownedBusiness(env, { resolved: true });
  await env.pool.query(...insertCommitment(b, 2));
  const res = (kind, choice, tx, version = 2, at = "now() + interval '1 hour'", next = "now() + interval '7 hours'") => [
    `INSERT INTO v2_opportunity_resolutions (business_id, founder_id, opportunity_number, policy_version, kind, choice_id, operating_transaction_id, resolved_at, next_at)
     VALUES ($1,$2,2,$3,$4,$5,$6,${at},${next})`, [b.businessId, b.founderId, version, kind, choice, tx]];
  const cycle = (await env.pool.query("SELECT transaction_id FROM v2_operating_cycles WHERE business_id=$1", [b.businessId])).rows[0].transaction_id;
  await rejectsSql(env, ...res("paused", "pause", cycle), REFUSED);                      // a pause cannot point at a receipt
  await rejectsSql(env, ...res("operated", "balanced", null), REFUSED);                   // an operation needs a receipt
  await rejectsSql(env, ...res("paused", "balanced", null), REFUSED);                     // kind and choice must agree
  await rejectsSql(env, ...res("paused", "pause", null, 3), /match its committed opportunity/);     // wrong policy version
  await rejectsSql(env, ...res("paused", "pause", null, 2, "now() + interval '1 hour'", "now() + interval '1 hour'"), REFUSED); // next_at must follow
  await rejectsSql(env, ...res("operated", "balanced", cycle), /duplicate key|operating receipt/);  // another opportunity's receipt cannot be reused
  await env.pool.query(...res("paused", "pause", null));
  await rejectsSql(env, ...res("paused", "pause", null), /duplicate key/);                          // exactly one resolution per commitment
});

dbTest("ownership is enforced by composite keys: another founder cannot attach evidence to this business", async (env) => {
  const a = await ownedBusiness(env, { resolved: true }), b = await ownedBusiness(env);
  await rejectsSql(env, "INSERT INTO v2_market_commitments (business_id, founder_id, opportunity_number, policy_version, market, forecast, committed_at) VALUES ($1,$2,2,2,'normal','normal', now())",
    [a.businessId, b.founderId], REFUSED);
  await rejectsSql(env, `INSERT INTO v2_milestone_evidence (founder_id, business_id, kind, award_key, cycle_transaction_id, policy_reference, occurred_at)
    SELECT $1, $2, 'v2_first_positive_cashflow_cycle', 'milestone:v2_first_positive_cashflow_cycle', transaction_id, 'OC-A-001:D3,D4', now() FROM v2_operating_cycles WHERE business_id=$2`, [b.founderId, a.businessId], REFUSED);
});

dbTest("milestone evidence needs a verified source, the FIRST profitable receipt, and is unique per founder; it has no XP column", async (env) => {
  const b = await ownedBusiness(env);
  const insert = (kind, opening, cycle, key = "milestone:" + kind) => ["INSERT INTO v2_milestone_evidence (founder_id, business_id, kind, award_key, opening_transaction_id, cycle_transaction_id, policy_reference, occurred_at) VALUES ($1,$2,$3,$4,$5,$6,'OC-A-001:D3,D4', now())",
    [b.founderId, b.businessId, kind, key, opening, cycle]];
  await rejectsSql(env, ...insert("v2_first_business_opened", null, null), REFUSED);
  await rejectsSql(env, ...insert("v2_first_business_opened", "00000000-0000-4000-8000-000000000000", null), REFUSED);
  await rejectsSql(env, ...insert("v2_first_business_opened", (await env.debits())[0].transactionId, null, "milestone:other"), REFUSED);
  await rejectsSql(env, ...insert("v2_first_business_opened", (await env.debits())[0].transactionId, null), /duplicate key/);     // already recorded at opening
  assert.equal((await env.pool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='v2_milestone_evidence' AND column_name ILIKE '%xp%'")).rows[0].n, 0);
  // a loss, then a profit, then another profit: only the first profitable receipt qualifies
  const at = b.now;
  const commit = (n, market, now) => b.run("market_commit", { policyVersion: 2 }, now, { marketRolls: () => rollsFor(market, market) });
  const decide = (n, choice, now) => b.run("market_resolve", { choiceId: choice, opportunityNumber: n, policyVersion: 2 }, now);
  await commit(1, "weak", at); await decide(1, "balanced", at);
  await commit(2, "strong", at + 7 * 3_600_000); await decide(2, "balanced", at + 7 * 3_600_000);
  await commit(3, "strong", at + 25 * 3_600_000); await decide(3, "balanced", at + 25 * 3_600_000);
  const [loss, first, second] = (await env.cycles()).map((c) => c.transactionId);
  assert.deepEqual((await env.milestones()).map((m) => m.cycleTransactionId).filter(Boolean), [first]);
  await rejectsSql(env, ...insert("v2_first_positive_cashflow_cycle", null, loss), /duplicate key|first profitable/);
  await rejectsSql(env, ...insert("v2_first_positive_cashflow_cycle", null, second), /duplicate key|first profitable/);
});

dbTest("the market reconciliation view detects an operated cycle without a resolution and a missing profit milestone", async (env) => {
  await ownedBusiness(env, { resolved: true });
  await env.assertReconciled();
  const client = await env.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");        // simulate out-of-band damage
    await client.query("DELETE FROM v2_milestone_evidence WHERE kind = 'v2_first_positive_cashflow_cycle'");
    await client.query("DELETE FROM v2_opportunity_resolutions");
    const issues = (await client.query("SELECT issue FROM v2_market_reconciliation_issues")).rows.map((r) => r.issue).sort();
    assert.deepEqual(issues, ["first_profit_milestone_missing", "streetwear_cycle_without_resolution"]);
    await client.query("ROLLBACK");
  } finally { client.release(); }
});

dbTest("migration 005 is additive and re-runnable, refuses rollback over history, and rolls back cleanly when empty", async (env) => {
  await ownedBusiness(env, { resolved: true });
  const up = await read("005_v2_streetwear_market.sql"), down = await read("005_v2_streetwear_market.down.sql");
  const NEW = "('v2_market_commitments','v2_opportunity_resolutions','v2_milestone_evidence')";
  const shape = async (pool) => (await pool.query(`SELECT md5(string_agg(x, '|' ORDER BY x)) AS m FROM (
      SELECT c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) AS x FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v') AND c.relname LIKE 'v2\\_%' AND c.relname NOT IN ${NEW}
         AND c.relname <> 'v2_market_reconciliation_issues' AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL
      SELECT c.relname || ':' || pg_get_constraintdef(k.oid) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'v2\\_%' AND c.relname NOT IN ${NEW}) s`)).rows[0].m;
  await env.pool.query(up);                                                     // idempotent on a populated database
  const client = await env.pool.connect();
  try {                                                                         // populated: refused even with confirmation
    await client.query("SET gwap.confirm_v2_rollback = 'yes'");
    await assert.rejects(() => client.query(down), /Market rollback refused/);
    await client.query("ROLLBACK").catch(() => {});
  } finally { client.release(); }
  assert.equal((await env.pool.query("SELECT count(*)::int AS n FROM v2_market_commitments")).rows[0].n, 1);
  // empty scratch database: additive, unconfirmed refusal, confirmed rollback, then re-apply
  const admin = new Pool({ connectionString: database, max: 1 });
  const name = "gwap_phasec_mig_" + Math.random().toString(36).slice(2, 10);
  await admin.query(`CREATE DATABASE ${name}`);
  const pool = new Pool({ connectionString: urlFor(name), max: 2 });
  try {
    for (const file of ["001_initial.sql", "002_v2_founder_entry.sql", "003_v2_first_business.sql", "004_v2_operating_cycles.sql"]) await pool.query(await read(file));
    const verify = await scriptText("verify-founder-schema.sql");
    await pool.query(verify);                                                   // generation 4 passes the generation-aware verifier
    await assert.rejects(async () => { const c = await pool.connect(); try { await c.query("SET gwap.require_market_schema = 'yes'"); await c.query(verify); } finally { c.release(); } }, /Missing market migration record/);
    const gen4 = await shape(pool);
    await pool.query(up); await pool.query(up);
    assert.equal(await shape(pool), gen4, "migration 005 changed no pre-existing table, column, constraint or view");
    await pool.query(verify);                                                   // generation 5 passes
    await assert.rejects(() => pool.query(down), /Market rollback refused/);   // not confirmed
    const c = await pool.connect();
    try { await c.query("SET gwap.confirm_v2_rollback = 'yes'"); await c.query(down); } finally { c.release(); }
    assert.equal((await pool.query("SELECT to_regclass('public.v2_market_commitments') AS t")).rows[0].t, null);
    assert.deepEqual((await pool.query("SELECT migration FROM v2_schema_meta ORDER BY migration")).rows.map((r) => r.migration), ["002_v2_founder_entry", "003_v2_first_business", "004_v2_operating_cycles"]);
    assert.equal(await shape(pool), gen4, "rollback restored generation 4 exactly");
    await pool.query(up); await pool.query(verify);                             // re-apply after rollback
  } finally { await pool.end(); await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.end(); }
});

// Leaves a representative populated generation-5 economy in the scratch database for the CI restore drill.
// This test MUST stay last: every other test truncates the tables first.
test("[postgres] OC-C populated Phase C economy is left in place for the restore drill", { skip: !database }, async () => {
  const env = await create();
  try {
    for (const supplier of ["scheduled", "flexible"]) {
      const uid = String(++uidCounter);
      const h = harness({ store: env.store, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
      await h.playRun(pickerForScore(1500)); await h.send("enter_hub");
      const run = (command, extra, at, opts = {}) => executeFounderCommand({ store: env.store, config: phaseCConfig, telegramUserId: uid, command, requestId: `fx-${command}-${Math.random().toString(36).slice(2, 10)}`, now: at, levelProvider: level(5), ...opts, ...extra });
      let at = h.now + 1000;
      await run("business_open", { businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: supplier }, at);
      for (const [choice, market] of [["balanced", "weak"], ["conservative", "normal"], ["pause", "strong"], ["aggressive", "strong"]]) {
        at += 13 * 3_600_000;
        const snap = await run("market_commit", { policyVersion: 2 }, at, { marketRolls: () => rollsFor(market, "normal") });
        await run("market_resolve", { choiceId: choice, opportunityNumber: snap.hub.market.opportunity.number, policyVersion: 2 }, at);
      }
      await run("market_commit", { policyVersion: 2 }, at + 30 * 3_600_000, { marketRolls: () => rollsFor("normal", "normal") });   // leaves one open opportunity
    }
    // A consistent legacy v1 trail, so the restore drill sees the same four populated v1 tables as a real archive.
    const legacy = "4300999999";
    await env.pool.query(`INSERT INTO players (telegram_user_id, game_state, balance, seed) VALUES ($1, '{"schema":2,"balance":1060,"seed":5,"played":[],"ledger":[]}', 1060, 5) ON CONFLICT DO NOTHING`, [legacy]);
    await env.pool.query(`INSERT INTO virtual_ledger (telegram_user_id, event_type, amount, balance_after, idempotency_key) VALUES ($1,'welcome',1000,1000,'fx-welcome') ON CONFLICT DO NOTHING`, [legacy]);
    await env.pool.query(`INSERT INTO virtual_ledger (telegram_user_id, case_id, event_type, amount, balance_after, idempotency_key) VALUES ($1,'streaming-pivot','quest_settlement',60,1060,'fx-settle') ON CONFLICT DO NOTHING`, [legacy]);
    await env.pool.query(`INSERT INTO quest_runs (telegram_user_id, case_id, completed_at, choices) VALUES ($1,'streaming-pivot', now(), '["a","b","c","d"]') ON CONFLICT DO NOTHING`, [legacy]);
    await env.pool.query(`INSERT INTO command_receipts (telegram_user_id, idempotency_key, command_hash, response) VALUES ($1,'fx-receipt', repeat('a',64), '{}') ON CONFLICT DO NOTHING`, [legacy]);
    await env.assertReconciled();
    assert.ok((await env.counts()).resolutions >= 8);
  } finally { await Promise.all([]); await env.close(); }
});
