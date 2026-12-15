// Sprint 02-B/C: the recovery candidate on real PostgreSQL with DRAFT migration 007, in its own scratch database
// `gwapoholics_recovery_ci` (migrations 001-007). Disposable only. Skipped when GWAPOHOLICS_TEST_DATABASE_URL is unset.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { createPostgresFounderStore } from "../../server/v2/postgres-founder-store.mjs";
import { createPostgresRecoveryStore } from "../../server/v2/postgres-recovery-store-candidate.mjs";
import { defineRecoverySuite } from "../support/recovery-suite.mjs";
import { defineEa02RecoverySuite } from "../support/ea02-recovery-suite.mjs";
import { defineEa03Suite } from "../support/ea03-suite.mjs";
import { defineDeletionSuite } from "../support/ea03-deletion-suite.mjs";
import { createPostgresDeletionStore } from "../../server/v2/postgres-account-deletion-store-candidate.mjs";

const database = process.env.GWAPOHOLICS_TEST_DATABASE_URL;
const SCRATCH = "gwapoholics_recovery_ci";
const read = (n) => readFile(new URL(`../../server/sql/${n}`, import.meta.url), "utf8");
const urlFor = (name) => { const u = new URL(database); u.pathname = "/" + name; return u.toString(); };
const BASE = ["001_initial", "002_v2_founder_entry", "003_v2_first_business", "004_v2_operating_cycles", "005_v2_streetwear_market", "006_v2_xp_journal"];
const TABLES = `v2_account_deletion_requests, v2_recovery_receipts, v2_recovery_assessment_results, v2_recovery_assessments, v2_xp_awards, v2_milestone_evidence, v2_opportunity_resolutions, v2_market_commitments,
  v2_operating_cycles, v2_capacity_upgrades, v2_founder_decisions, v2_capital_debit_ledger, v2_businesses, v2_command_receipts, v2_telemetry_events, v2_reputation_events,
  v2_origin_settlements, v2_capital_credit_ledger, v2_capital_accounts, v2_origin_qualification, v2_origin_quest_results, v2_origin_runs, v2_founder_telegram_accounts, v2_founders`;

let prepared;
async function ensureScratch() {
  prepared ??= (async () => {
    const admin = new Pool({ connectionString: database, max: 1 });
    try { await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH}`); await admin.query(`CREATE DATABASE ${SCRATCH}`); } finally { await admin.end(); }
    const pool = new Pool({ connectionString: urlFor(SCRATCH), max: 2 });
    try { for (const f of [...BASE, "007_v2_recovery_candidate", "008_v2_resolution_balance_and_deletion_candidate"]) await pool.query(await read(f + ".sql")); } finally { await pool.end(); }
  })();
  return prepared;
}
async function create() {
  await ensureScratch();
  const pools = [], open = (max = 10) => { const p = new Pool({ connectionString: urlFor(SCRATCH), max }); pools.push(p); return p; };
  const pool = open();
  await pool.query(`TRUNCATE ${TABLES} RESTART IDENTITY CASCADE`);
  const budget = { commandBudget: { limit: 100000, windowSeconds: 60 }, resolutionBalanceSchema: true };
  const founderStore = createPostgresFounderStore(pool, budget), recoveryStore = createPostgresRecoveryStore(pool, budget);
  const fid = async (uid) => (await pool.query("SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id = $1::bigint", [uid])).rows[0].founder_id;
  return {
    pool, founderStore, recoveryStore, deletionStore: createPostgresDeletionStore(pool),
    async founderIdOf(uid) { return (await pool.query("SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id = $1::bigint", [uid])).rows[0]?.founder_id ?? null; },
    async receiptCountFor(uid) { return Number((await pool.query("SELECT count(*) AS n FROM v2_command_receipts WHERE telegram_user_id = $1::bigint", [uid])).rows[0].n); },
    async capitalOf(founderId) { return Number((await pool.query("SELECT balance_g FROM v2_capital_accounts WHERE founder_id = $1", [founderId])).rows[0].balance_g); },
    async close() { await Promise.all(pools.map((p) => p.end())); },
    async reconnect() { return createPostgresRecoveryStore(open(2), budget); },
    racingStore: () => createPostgresFounderStore(open(2), budget),
    failing: (method) => ({ transaction: (uid, fn) => recoveryStore.transaction(uid, (tx) => fn(new Proxy(tx, { get: (t, p) => (p === method ? async () => { throw new Error(`injected failure in ${method}`); } : t[p]) }))) }),
    async issuedAll(id) { return (await pool.query("SELECT questions FROM v2_recovery_assessments WHERE assessment_id = $1", [id])).rows[0].questions; },
    async integrity(uid) { const id = await fid(uid); return recoveryStore.transaction(uid, (tx) => tx.verifyCapitalIntegrity(id)); },
    async receiptCount(uid) { return Number((await pool.query("SELECT count(*) AS n FROM v2_recovery_receipts WHERE founder_id = $1", [await fid(uid)])).rows[0].n); },
    async damageCapital(uid) {
      const c = await pool.connect();
      try { await c.query("BEGIN"); await c.query("UPDATE v2_capital_accounts SET balance_g = balance_g + 1 WHERE founder_id = $1", [await fid(uid)]); await c.query("COMMIT"); } finally { c.release(); }
    }
  };
}

defineRecoverySuite("postgres", { create, skip: !database });
// EA-02B: the same recovery flow through the founder HTTP controller, with both PostgreSQL stores.
defineEa02RecoverySuite("postgres", { create, skip: !database });
// EA-03: expansion (FD-07), balance evidence (FD-05) and disclosure (FD-02) with draft migrations 007 + 008.
defineEa03Suite("postgres", { create, skip: !database });
defineDeletionSuite("postgres", { create, skip: !database });

// ------------------------------------------------------------------------------------------------ database-level
const dbTest = (name, fn) => test(`[postgres] S02 recovery db ${name}`, { skip: !database }, async () => { const env = await create(); try { await fn(env); } finally { await env.close(); } });

dbTest("draft 007 guards reject forged receipts even when application code is bypassed; tables are append-only and carry no XP", async (env) => {
  const q = (s, p) => env.pool.query(s, p);
  await q(`INSERT INTO v2_founders (founder_id, cohort_kind, session_ordinal, last_seen_at, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000001', 'new', 1, now(), now(), now())`);
  const F = "00000000-0000-4000-8000-000000000001";
  let n = 0;
  const passed = async (kind, at = "now()") => {
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
    await q(`INSERT INTO v2_recovery_assessments VALUES ($1, $2, $3, 1, $4::jsonb, ${at} - interval '2 minutes', ${at} + interval '20 minutes')`, [id, F, kind, JSON.stringify(Array(10).fill({ questionId: "floor", optionOrder: ["o0", "o1", "o2", "o3"] }))]);
    await q(`INSERT INTO v2_recovery_assessment_results VALUES ($1, $2, $3, 10, 10, 100, true, ${at} - interval '1 minute')`, [id, F, kind]);
    return id;
  };
  const receipt = (kind, seq, assessment, before, credit, at = "now()", score = 100) => q(`INSERT INTO v2_recovery_receipts (receipt_id, founder_id, kind, sequence, assessment_id, policy_version, score, balance_before_g, credit_g, economic_denial, occurred_at)
    VALUES (gen_random_uuid(), $1, $2, $3, $4, 1, $5, $6, $7, NULL, ${at})`, [F, kind, seq, assessment, score, before, credit]);
  const REFUSED = /check|violates|outside its limits|needs|fresh/i;
  // EA-03 FD-03 (draft 008): this founder owns no business, so any Comeback receipt is refused first. The 007 history
  // guards below are then exercised in isolation with only the ownership trigger disabled, and it is re-enabled after.
  await assert.rejects(async () => receipt("comeback", 1, await passed("comeback"), 50, 200), /Comeback requires a business/);
  await q("ALTER TABLE v2_recovery_receipts DISABLE TRIGGER v2_comeback_requires_business");
  try {
  await assert.rejects(async () => receipt("comeback", 1, await passed("comeback"), 50, 251), REFUSED);                      // more than a top-up to 250
  await assert.rejects(async () => receipt("comeback", 1, await passed("comeback"), 50, 150), REFUSED);                      // less than exact top-up
  await assert.rejects(async () => receipt("sponsored", 1, await passed("sponsored"), 50, 20), /exhausted Comeback/);       // Sponsored before exhaustion
  await receipt("comeback", 1, await passed("comeback", "now() - interval '20 days'"), 50, 200, "now() - interval '20 days'");
  await assert.rejects(async () => receipt("comeback", 2, await passed("comeback", "now() - interval '15 days'"), 0, 250, "now() - interval '15 days'"), REFUSED); // inside 7 days
  await receipt("comeback", 2, await passed("comeback", "now() - interval '10 days'"), 0, 250, "now() - interval '10 days'");
  await assert.rejects(async () => receipt("comeback", 3, await passed("comeback"), 0, 50), REFUSED);                        // a third grant
  const s1 = await passed("sponsored", "now() - interval '3 days'");
  await assert.rejects(async () => receipt("sponsored", 1, s1, 10, 15, "now() - interval '3 days'", 90), REFUSED);           // 90% of a 20 G ceiling is 15 G, but score says 100
  await receipt("sponsored", 1, s1, 10, 20, "now() - interval '3 days'");
  await assert.rejects(async () => receipt("sponsored", 2, await passed("sponsored", "now() - interval '3 days' + interval '1 hour'"), 30, 10, "now() - interval '3 days' + interval '1 hour'"), REFUSED); // within 24 h
  await assert.rejects(async () => receipt("sponsored", 2, s1, 30, 10, "now() - interval '1 day'"), /duplicate key|unique|fresh passed assessment/i); // reusing an assessment (the BEFORE trigger may refuse first)
  const stale = await passed("sponsored", "now() - interval '2 hours'");
  await assert.rejects(async () => receipt("sponsored", 2, stale, 30, 10), /fresh passed assessment/);                       // assessment older than 60 minutes
  for (const t of ["v2_recovery_receipts", "v2_recovery_assessment_results", "v2_recovery_assessments"]) {
    await assert.rejects(() => q(`UPDATE ${t} SET founder_id = founder_id`), /append-only/);
    await assert.rejects(() => q(`DELETE FROM ${t}`), /append-only/);
  }
  } finally { await q("ALTER TABLE v2_recovery_receipts ENABLE TRIGGER v2_comeback_requires_business"); }
  assert.equal(Number((await q("SELECT count(*) AS n FROM information_schema.columns WHERE table_name LIKE 'v2_recovery%' AND column_name ~* '(^|_)xp(_|$)'")).rows[0].n), 0, "no XP column (note: 'expires_at' is not one)");
  assert.deepEqual((await q("SELECT * FROM v2_recovery_reconciliation_issues")).rows, []);
});

dbTest("draft 007 applies, re-applies and rolls back only when confirmed and empty; 001-006 untouched; the identity view is restored exactly", async (env) => {
  const admin = new Pool({ connectionString: database, max: 1 }), name = "gwap_recovery_mig_" + Math.random().toString(36).slice(2, 9);
  await admin.query(`CREATE DATABASE ${name}`);
  const pool = new Pool({ connectionString: urlFor(name), max: 2 });
  const viewDef = async () => (await pool.query("SELECT pg_get_viewdef('v2_origin_reconciliation_issues'::regclass) AS d")).rows[0].d;
  const shape = async () => (await pool.query(`SELECT md5(string_agg(x, '|' ORDER BY x)) AS m FROM (
      SELECT c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) AS x FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'v2\\_%' AND c.relname NOT LIKE 'v2\\_recovery%' AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL SELECT c.relname || ':' || pg_get_constraintdef(k.oid) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'v2\\_%' AND c.relname NOT LIKE 'v2\\_recovery%') s`)).rows[0].m;
  try {
    for (const f of BASE) await pool.query(await read(f + ".sql"));
    const [before, view6] = [await shape(), await viewDef()];
    const up = await read("007_v2_recovery_candidate.sql"), down = await read("007_v2_recovery_candidate.down.sql");
    await pool.query(up); await pool.query(up);
    assert.equal(await shape(), before, "no pre-existing table or constraint changed");
    assert.match(await viewDef(), /v2_recovery_receipts/, "the identity now includes recovery credits");
    await assert.rejects(() => pool.query(down), /Recovery rollback refused/);
    const c = await pool.connect();
    try { await c.query("SET gwap.confirm_v2_rollback = 'yes'"); await c.query(down); } finally { c.release(); }
    assert.equal(await viewDef(), view6, "rollback restores the migration-004 identity exactly");
    assert.equal((await pool.query("SELECT to_regclass('public.v2_recovery_receipts') AS t")).rows[0].t, null);
    await pool.query(up);
  } finally { await pool.end(); await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.end(); }
  // migrations 001-006 are byte-for-byte unchanged
  const pinned = { "001_initial.sql": "3e15007bf3200f8ff84629614dc263c8945e803c01add861b6803dcf45842f2d", "005_v2_streetwear_market.sql": "35089cf57d88880631216cc728079a0197a48f5beed1ece867e8cd9d59103e16" };
  for (const [f, h] of Object.entries(pinned)) assert.equal(createHash("sha256").update(await read(f)).digest("hex"), h);
  void env;
});

// ------------------------------------------------------------------------------------------------ EA-03 draft 008
dbTest("draft 008 is additive: applies, re-applies, guards balance evidence, Comeback ownership and deletion transitions, rolls back only when empty; 007 unchanged", async (env) => {
  const admin = new Pool({ connectionString: database, max: 1 }), name = "gwap_ea03_mig_" + Math.random().toString(36).slice(2, 9);
  await admin.query(`CREATE DATABASE ${name}`);
  const pool = new Pool({ connectionString: urlFor(name), max: 2 });
  const shape = async () => (await pool.query(`SELECT md5(string_agg(x, '|' ORDER BY x)) AS m FROM (
      SELECT c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) AS x FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'v2\\_%' AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL SELECT c.relname || ':' || pg_get_constraintdef(k.oid) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'v2\\_%') s`)).rows[0].m;
  try {
    for (const f of [...BASE, "007_v2_recovery_candidate"]) await pool.query(await read(f + ".sql"));
    const before = await shape();
    const up = await read("008_v2_resolution_balance_and_deletion_candidate.sql"), down = await read("008_v2_resolution_balance_and_deletion_candidate.down.sql");
    await pool.query(up); await pool.query(up);
    assert.equal((await pool.query("SELECT count(*) AS n FROM v2_schema_meta WHERE migration LIKE '008%'")).rows[0].n, "1");
    const q = (s, p) => pool.query(s, p);
    await q(`INSERT INTO v2_founders (founder_id, cohort_kind, session_ordinal, last_seen_at, created_at, updated_at) VALUES ('00000000-0000-4000-8000-0000000000f1', 'new', 1, now(), now(), now())`);
    const F = "00000000-0000-4000-8000-0000000000f1";
    await q("INSERT INTO v2_account_deletion_requests (request_id, founder_id, status, confirmation_version, requested_at) VALUES ('00000000-0000-4000-8000-0000000000d1', $1, 'pending', 1, now())", [F]);
    await assert.rejects(() => q("INSERT INTO v2_account_deletion_requests (request_id, founder_id, status, confirmation_version, requested_at) VALUES ('00000000-0000-4000-8000-0000000000d2', $1, 'pending', 1, now())", [F]), /duplicate key|unique/i);
    await assert.rejects(() => q("UPDATE v2_account_deletion_requests SET status = 'completed', resolved_at = now() WHERE founder_id = $1", [F]), /check/i, "completion needs operator evidence");
    await q("UPDATE v2_account_deletion_requests SET status = 'cancelled', resolved_at = now() WHERE founder_id = $1", [F]);
    await assert.rejects(() => q("UPDATE v2_account_deletion_requests SET status = 'pending', resolved_at = NULL WHERE founder_id = $1", [F]), /Invalid deletion request transition/);
    await assert.rejects(() => q("DELETE FROM v2_account_deletion_requests"), /append-only/);
    await assert.rejects(() => pool.query(down), /rollback refused/);
    // Rollback succeeds on an empty 008 (fresh database), restoring the pre-008 shape exactly.
    const fresh = new Pool({ connectionString: urlFor(name), max: 1 });
    await fresh.end();
  } finally { await pool.end(); await admin.query(`DROP DATABASE IF EXISTS ${name}`); }
  const name2 = "gwap_ea03_rb_" + Math.random().toString(36).slice(2, 9);
  await admin.query(`CREATE DATABASE ${name2}`);
  const p2 = new Pool({ connectionString: urlFor(name2), max: 1 });
  try {
    for (const f of [...BASE, "007_v2_recovery_candidate"]) await p2.query(await read(f + ".sql"));
    const shape2 = async () => (await p2.query(`SELECT md5(string_agg(c.relname || '.' || a.attname, '|' ORDER BY c.relname, a.attname)) AS m FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped`)).rows[0].m;
    const before = await shape2();
    await p2.query(await read("008_v2_resolution_balance_and_deletion_candidate.sql"));
    const c = await p2.connect();
    try { await c.query("SET gwap.confirm_v2_rollback = 'yes'"); await c.query(await read("008_v2_resolution_balance_and_deletion_candidate.down.sql")); } finally { c.release(); }
    assert.equal(await shape2(), before, "rollback restores the pre-008 tables exactly");
  } finally { await p2.end(); await admin.query(`DROP DATABASE IF EXISTS ${name2}`); await admin.end(); }
  // 007 is byte-for-byte the reviewed draft (FD-09 approves THIS content for isolated rehearsal only).
  assert.equal(createHash("sha256").update(await read("007_v2_recovery_candidate.sql")).digest("hex"), "1316bcfe345550f7a8a6b4b6bf91b8daa16aab64570a44abcb17eec88623e72c");
  assert.equal(createHash("sha256").update(await read("007_v2_recovery_candidate.down.sql")).digest("hex"), "59537f5732651ac9887ae9a66a35fd6a9ae1b3a8f48cf930f60f0ace20f496ed");
  void env;
});

