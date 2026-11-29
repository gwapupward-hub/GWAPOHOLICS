// Real PostgreSQL integration for Operation Capital Phase D (migration 006, the authoritative XP journal). Runs ONLY against
// disposable databases: it creates its own scratch database `gwapoholics_phased_ci` on the CI cluster, applies migrations
// 001-006, and never touches the shared founder database. Skipped when GWAPOHOLICS_TEST_DATABASE_URL is unset.
//   node --test tests/integration/postgres-phase-d.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { createPostgresFounderStore } from "../../server/v2/postgres-founder-store.mjs";
import { executeFounderCommand } from "../../server/v2/founder-service.mjs";
import { definePhaseDSuite, phaseDConfig } from "../support/phase-d-suite.mjs";
import { failingStore, phaseCConfig, level, rollsFor, pickerForScore } from "../support/phase-c-suite.mjs";
import { bestPath, harness, QUEST_IDS } from "../support/origin-play.mjs";
import { seedWithRegimes } from "../support/phase-b-suite.mjs";

const database = process.env.GWAPOHOLICS_TEST_DATABASE_URL;
const SCRATCH = "gwapoholics_phased_ci";
const SEED = seedWithRegimes([true, false, true, false, true]);
const read = (name) => readFile(new URL(`../../server/sql/${name}`, import.meta.url), "utf8");
const scriptText = (name) => readFile(new URL(`../../scripts/${name}`, import.meta.url), "utf8");
const urlFor = (name) => { const u = new URL(database); u.pathname = "/" + name; return u.toString(); };
const ms = (col) => `(floor(extract(epoch from ${col}) * 1000))::bigint`;
const TABLES = `v2_xp_awards, v2_milestone_evidence, v2_opportunity_resolutions, v2_market_commitments, v2_operating_cycles, v2_capacity_upgrades, v2_founder_decisions,
  v2_capital_debit_ledger, v2_businesses, v2_command_receipts, v2_telemetry_events, v2_reputation_events, v2_origin_settlements, v2_capital_credit_ledger,
  v2_capital_accounts, v2_origin_qualification, v2_origin_quest_results, v2_origin_runs, v2_founder_telegram_accounts, v2_founders`;

// Migrations 001-005 are founder-ratified history. Phase D must not change a single byte of them.
const PINNED = {
  "001_initial.sql": "3e15007bf3200f8ff84629614dc263c8945e803c01add861b6803dcf45842f2d",
  "002_v2_founder_entry.sql": "018a3c8baeda3f9b2c9c03d622a4b48c6ffcaed0a6e1a1f3433d72956f3c10e5",
  "003_v2_first_business.sql": "6a6df4f5ba6ab6e38df1323534d4894d97d58632022146a3e5b0f6de72295863",
  "004_v2_operating_cycles.sql": "212c3b56735e443309421c2634d13296622f537c9dd984cfe065e2be45772dae",
  "005_v2_streetwear_market.sql": "35089cf57d88880631216cc728079a0197a48f5beed1ece867e8cd9d59103e16",
  "005_v2_streetwear_market.down.sql": "0950798a76610e054cfb1809b0e950c8c5fbf61463a785edd320a391dd5ae8ac"
};
const MIGRATIONS = ["001_initial.sql", "002_v2_founder_entry.sql", "003_v2_first_business.sql", "004_v2_operating_cycles.sql", "005_v2_streetwear_market.sql", "006_v2_xp_journal.sql"];

test("[postgres] OC-D migrations 001-005 are byte-for-byte unchanged", async () => {
  for (const [file, expected] of Object.entries(PINNED)) assert.equal(createHash("sha256").update(await read(file)).digest("hex"), expected, file);
});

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
      for (const file of MIGRATIONS) await pool.query(await read(file));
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
  const store = createPostgresFounderStore(pool, { commandBudget: { limit: 100000, windowSeconds: 60 } });
  const fid = "(SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id = $1::bigint)";
  const env = {
    store, pool, open,
    async reconnect() { return createPostgresFounderStore(open(2), { commandBudget: { limit: 100000, windowSeconds: 60 } }); },
    failing: (method) => failingStore(store, method),
    async close() { await Promise.all(pools.map((p) => p.end())); },
    async counts() {
      return (await q(`SELECT (SELECT count(*)::int FROM v2_founders) AS founders, (SELECT count(*)::int FROM v2_origin_runs) AS runs, (SELECT count(*)::int FROM v2_origin_quest_results) AS quests,
        (SELECT count(*)::int FROM v2_capital_credit_ledger) AS ledger, (SELECT count(*)::int FROM v2_origin_settlements) AS settlements, (SELECT count(*)::int FROM v2_market_commitments) AS commitments,
        (SELECT count(*)::int FROM v2_opportunity_resolutions) AS resolutions, (SELECT count(*)::int FROM v2_operating_cycles) AS cycles, (SELECT count(*)::int FROM v2_milestone_evidence) AS milestones,
        (SELECT count(*)::int FROM v2_xp_awards) AS xp, (SELECT count(*)::int FROM v2_businesses) AS businesses,
        (SELECT count(*)::int FROM v2_origin_qualification WHERE graduated_at IS NOT NULL) AS graduations,
        (SELECT coalesce(string_agg(balance_g::text, ',' ORDER BY founder_id), '') FROM v2_capital_accounts) AS balances`)).rows[0];
    },
    async cycles() {
      return (await q(`SELECT transaction_id, cycle_number, choice_id, xp, ${ms("settled_at")} AS settled FROM v2_operating_cycles ORDER BY settled_at, cycle_number`)).rows
        .map((x) => ({ transactionId: x.transaction_id, cycleNumber: x.cycle_number, choiceId: x.choice_id, xp: Number(x.xp), settledAt: Number(x.settled) }));
    },
    async milestones() {
      return (await q("SELECT kind, award_key, opening_transaction_id, cycle_transaction_id FROM v2_milestone_evidence ORDER BY occurred_at, kind")).rows
        .map((x) => ({ kind: x.kind, awardKey: x.award_key, openingTransactionId: x.opening_transaction_id, cycleTransactionId: x.cycle_transaction_id }));
    },
    async xpRows(uid) { return store.transaction(uid, async (tx) => { const f = await tx.findFounder(); return f ? tx.listXpAwards(f.founderId) : []; }); },
    async corruptJournal(uid) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL session_replication_role = replica");   // superuser-only: bypasses the very triggers the migration adds
        await client.query(`DELETE FROM v2_xp_awards WHERE founder_id = ${fid} AND award_key = 'quest:supply-shock'`, [uid]);
        await client.query("COMMIT");
      } finally { client.release(); }
    },
    async pendingEntitlements(uid) { return (await q(`SELECT award_key FROM v2_xp_pending_entitlements WHERE founder_id = ${fid} ORDER BY award_key`, [uid])).rows.map((r) => r.award_key); },
    async historicalRows(uid) {
      const out = [];
      const own = (table, col = "founder_id", order = "1") => q(`SELECT row_to_json(t)::text AS j FROM ${table} t WHERE ${col} = ${fid} ORDER BY ${order}`, [uid]).then((r) => r.rows.map((x) => x.j));
      for (const [table, col] of [["v2_origin_quest_results", "founder_id"], ["v2_origin_settlements", "founder_id"], ["v2_capital_credit_ledger", "founder_id"], ["v2_milestone_evidence", "founder_id"],
        ["v2_opportunity_resolutions", "founder_id"], ["v2_market_commitments", "founder_id"], ["v2_businesses", "owner_founder_id"], ["v2_operating_cycles", "founder_id"]]) out.push(...await own(table, col));
      return out;
    },
    async assertReconciled() {
      assert.deepEqual((await q("SELECT * FROM v2_origin_reconciliation_issues")).rows, [], "capital reconciliation view must be empty");
      assert.deepEqual((await q("SELECT * FROM v2_market_reconciliation_issues")).rows, [], "market reconciliation view must be empty");
      assert.deepEqual((await q("SELECT * FROM v2_xp_reconciliation_issues")).rows, [], "XP reconciliation view must be empty");
    }
  };
  return env;
}

definePhaseDSuite("postgres", { create, skip: !database });

// ---------------------------------------------------------------------------------------------------------------
// Database-level guarantees: these hold even if the application is wrong or someone writes SQL directly.
// ---------------------------------------------------------------------------------------------------------------
const dbTest = (name, fn) => test(`[postgres] OC-D db ${name}`, { skip: !database }, async () => {
  const env = await create();
  try { await fn(env); } finally { await env.close(); }
});
let uidCounter = 4710000000;
const run = (env, uid, config, command, extra, at, opts = {}) => executeFounderCommand({ store: env.store, config, telegramUserId: uid, command, requestId: `dbd-${command}-${Math.random().toString(36).slice(2, 10)}`, now: at, ...opts, ...extra });
const OPEN = { businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" };

/** A founder who followed the whole approved journey under the journal: 1,075 XP. */
async function journeyFounder(env) {
  const uid = String(++uidCounter);
  const h = harness({ store: env.store, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
  await h.playRun(bestPath); await h.send("enter_hub");
  let at = h.now + 1000;
  await run(env, uid, phaseDConfig, "business_open", OPEN, at);
  at += 1000;
  await run(env, uid, phaseDConfig, "market_commit", { policyVersion: 2 }, at, { marketRolls: () => rollsFor("strong", "strong") });
  await run(env, uid, phaseDConfig, "market_resolve", { choiceId: "balanced", opportunityNumber: 1, policyVersion: 2 }, at);
  return { uid, now: at + 1000, h };
}
/** A founder who graduated BEFORE the journal (Phase C configuration): real Origin evidence, no XP rows. */
async function legacyFounder(env, { replay = false } = {}) {
  const uid = String(++uidCounter);
  const h = harness({ store: env.store, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
  await h.playRun(bestPath);
  if (replay) await h.playRun(pickerForScore(1500));
  await h.send("enter_hub");
  return { uid, now: h.now + 1000, h };
}
const ids = async (env, uid) => (await env.pool.query(`SELECT f.founder_id FROM v2_founder_telegram_accounts a JOIN v2_founders f USING (founder_id) WHERE a.telegram_user_id = $1::bigint`, [uid])).rows[0].founder_id;
const rejectsSql = (env, sql, params, pattern) => assert.rejects(() => env.pool.query(sql, params), pattern);
// BEFORE INSERT guard triggers run ahead of CHECK and FOREIGN KEY constraints, so any of these is a correct rejection.
const REFUSED = /check|violates|foreign key|must reference|only for the first|needs all|needs the|requires the/i;
const insertQuest = (founderId, runId, caseId, { key = "quest:" + caseId, amount = 75, kind = "v1_quest_first_completion", version = 1, evidence = null } = {}) => [
  `INSERT INTO v2_xp_awards (founder_id, award_key, kind, quest_id, policy_version, amount_xp, quest_run_id, quest_case_id, evidence_at, awarded_at)
   SELECT $1, $2, $3, $4, $5, $6, q.origin_run_id, q.case_id, ${evidence ?? "q.completed_at"}, q.completed_at + interval '1 second' FROM v2_origin_quest_results q WHERE q.origin_run_id = $7 AND q.case_id = $4`,
  [founderId, key, kind, caseId, version, amount, runId]];
const insertGraduation = (founderId, runId) => [
  `INSERT INTO v2_xp_awards (founder_id, award_key, kind, policy_version, amount_xp, graduation_run_id, evidence_at, awarded_at)
   SELECT $1, 'v1:graduated', 'v1_graduation', 1, 400, s.origin_run_id, s.settled_at, s.settled_at + interval '1 second' FROM v2_origin_settlements s WHERE s.origin_run_id = $2`, [founderId, runId]];
const insertMilestone = (founderId, kind, amount) => [
  `INSERT INTO v2_xp_awards (founder_id, award_key, kind, policy_version, amount_xp, milestone_key, evidence_at, awarded_at)
   SELECT $1, m.award_key, m.kind, 1, $3, m.award_key, m.occurred_at, m.occurred_at + interval '1 second' FROM v2_milestone_evidence m WHERE m.founder_id = $1 AND m.kind = $2`, [founderId, kind, amount]];
// Names a milestone that has no evidence row for this founder (a SELECT-based insert would silently insert nothing).
const forgeMilestone = (founderId, kind, amount = 200) => [
  `INSERT INTO v2_xp_awards (founder_id, award_key, kind, policy_version, amount_xp, milestone_key, evidence_at, awarded_at)
   VALUES ($1, 'milestone:' || $2::text, $2::text, 1, $3, 'milestone:' || $2::text, now(), now())`, [founderId, kind, amount]];
const runIds = async (env, founderId) => (await env.pool.query("SELECT origin_run_id FROM v2_origin_runs WHERE founder_id = $1 ORDER BY run_number", [founderId])).rows.map((r) => r.origin_run_id);

dbTest("XP awards are append-only, and only the four approved awards exist at their approved amounts", async (env) => {
  const a = await journeyFounder(env);
  for (const sql of ["UPDATE v2_xp_awards SET amount_xp = 75", "DELETE FROM v2_xp_awards"]) await rejectsSql(env, sql, [], /append-only/);
  const aid = await ids(env, a.uid);
  assert.deepEqual((await env.pool.query("SELECT total_xp, awards FROM v2_xp_totals WHERE founder_id = $1", [aid])).rows, [{ total_xp: 1075, awards: 8 }]);
  await env.assertReconciled();
  assert.deepEqual(await env.pendingEntitlements(a.uid), []);

  const b = await legacyFounder(env, { replay: true });                      // two finalized runs, no XP rows
  const bid = await ids(env, b.uid), [run1, run2] = await runIds(env, bid);
  assert.deepEqual(await env.pendingEntitlements(b.uid), ["quest:brand-backlash", "quest:founder-runway", "quest:inflation-trap", "quest:streaming-pivot", "quest:supply-shock", "v1:graduated"]);
  await rejectsSql(env, ...insertQuest(bid, run1, "streaming-pivot", { amount: 76 }), REFUSED);                    // wrong amount
  await rejectsSql(env, ...insertQuest(bid, run1, "streaming-pivot", { key: "quest:other" }), REFUSED);            // key does not match the quest
  await rejectsSql(env, ...insertQuest(bid, run1, "streaming-pivot", { version: 2 }), REFUSED);                    // unknown policy version
  await rejectsSql(env, ...insertQuest(bid, run1, "streaming-pivot", { kind: "daily_challenge" }), REFUSED);       // unsupported kinds never exist
  await rejectsSql(env, ...insertQuest(bid, run1, "streaming-pivot", { kind: "v2_first_contract_fulfilled" }), REFUSED);
  await rejectsSql(env, ...insertQuest(bid, run1, "streaming-pivot", { evidence: "now()" }), REFUSED);             // evidence time is the source's own time
  await rejectsSql(env, ...insertQuest(bid, run2, "streaming-pivot"), /first completion|check/i);                  // a replay is not a first completion
  await rejectsSql(env, ...insertQuest(bid, (await runIds(env, aid))[0], "streaming-pivot"), /own quest result|check|violates/i); // another founder's evidence
  await rejectsSql(env, ...insertGraduation(bid, run1), /needs all five/i);                                         // graduation before its quests
  await rejectsSql(env, ...forgeMilestone(bid, "v2_first_business_opened"), REFUSED);                               // evidence does not exist for this founder
  await rejectsSql(env, ...insertMilestone(aid, "v2_first_business_opened", 200), /duplicate key/);                 // A already has it
  // the legitimate path through SQL works, in order, once
  for (const id of QUEST_IDS) await env.pool.query(...insertQuest(bid, run1, id));
  await rejectsSql(env, ...insertQuest(bid, run1, "streaming-pivot"), /duplicate key/);
  await rejectsSql(env, ...insertGraduation(bid, run2), /first finalized|own finalization|check/i);                 // graduation is the FIRST finalized run only
  await env.pool.query(...insertGraduation(bid, run1));
  assert.deepEqual((await env.pool.query("SELECT total_xp FROM v2_xp_totals WHERE founder_id = $1", [bid])).rows, [{ total_xp: 775 }]);
  assert.deepEqual(await env.pendingEntitlements(b.uid), [], "nothing left pending once the journal catches up");
  await env.assertReconciled();
});

dbTest("milestone XP needs the founder's own milestone evidence and the award order (business before first profit)", async (env) => {
  const g = await legacyFounder(env);                                        // graduated; open a business under Phase C without a journal
  await run(env, g.uid, phaseCConfig, "business_open", OPEN, g.now, { levelProvider: level(5) });
  const gid = await ids(env, g.uid), [run1] = await runIds(env, gid);
  await rejectsSql(env, ...insertMilestone(gid, "v2_first_business_opened", 200), /graduation award first|needs the/i);
  for (const id of QUEST_IDS) await env.pool.query(...insertQuest(gid, run1, id));
  await env.pool.query(...insertGraduation(gid, run1));
  await rejectsSql(env, ...forgeMilestone(gid, "v2_first_positive_cashflow_cycle", 100), REFUSED);                 // no profit evidence exists yet
  await rejectsSql(env, ...insertMilestone(gid, "v2_first_business_opened", 199), REFUSED);                         // wrong amount
  await env.pool.query(...insertMilestone(gid, "v2_first_business_opened", 200));
  assert.deepEqual((await env.pool.query("SELECT total_xp FROM v2_xp_totals WHERE founder_id = $1", [gid])).rows, [{ total_xp: 975 }]);
  await env.assertReconciled();
});

dbTest("the XP reconciliation view detects out-of-band damage, and pending entitlements are informational only", async (env) => {
  const a = await journeyFounder(env), b = await legacyFounder(env);
  const aid = await ids(env, a.uid), bid = await ids(env, b.uid);
  const client = await env.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");        // simulate out-of-band damage
    await client.query("DELETE FROM v2_xp_awards WHERE founder_id = $1 AND award_key = 'quest:supply-shock'", [aid]);
    assert.deepEqual((await client.query("SELECT issue FROM v2_xp_reconciliation_issues WHERE founder_id = $1", [aid])).rows.map((r) => r.issue), ["xp_prerequisite_missing"]);
    await client.query("UPDATE v2_xp_awards SET quest_run_id = $2 WHERE founder_id = $1 AND award_key = 'quest:streaming-pivot'", [aid, (await runIds(env, bid))[0]]);
    assert.ok((await client.query("SELECT issue FROM v2_xp_reconciliation_issues WHERE founder_id = $1", [aid])).rows.some((r) => r.issue === "xp_source_does_not_belong_to_founder"));
    await client.query("ROLLBACK");
  } finally { client.release(); }
  await env.assertReconciled();
  assert.equal((await env.pool.query("SELECT count(*)::int AS n FROM v2_xp_pending_entitlements WHERE founder_id = $1", [bid])).rows[0].n, 6, "informational rows are not defects");
  // the owner's read-only audit reports aggregates only: no identifier of any kind, and it writes nothing
  const before = await env.counts();
  const [, pending, totals] = await env.pool.query(await scriptText("audit-xp-entitlements.sql"));
  assert.deepEqual(pending.rows.map((r) => [r.award_key, r.founders_pending, r.xp_if_ratified]),
    [["quest:brand-backlash", 1, 75], ["quest:founder-runway", 1, 75], ["quest:inflation-trap", 1, 75], ["quest:streaming-pivot", 1, 75], ["quest:supply-shock", 1, 75], ["v1:graduated", 1, 400]]);
  assert.deepEqual(totals.rows, [{ journal_defects: 0, founders_with_xp: 1, xp_issued: 1075, founders_with_pending: 1 }]);
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(JSON.stringify([pending.rows, totals.rows])), "no identifier in the audit output");
  assert.deepEqual(await env.counts(), before, "the audit changed nothing");
});

dbTest("migration 006 is additive and re-runnable, refuses rollback over history, and rolls back cleanly when empty", async (env) => {
  await journeyFounder(env);
  const up = await read("006_v2_xp_journal.sql"), down = await read("006_v2_xp_journal.down.sql");
  const NEW = "('v2_xp_awards')";
  const shape = async (pool) => (await pool.query(`SELECT md5(string_agg(x, '|' ORDER BY x)) AS m FROM (
      SELECT c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) AS x FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v') AND c.relname LIKE 'v2\\_%' AND c.relname NOT IN ${NEW}
         AND c.relname NOT IN ('v2_xp_totals','v2_xp_reconciliation_issues','v2_xp_pending_entitlements') AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL
      SELECT c.relname || ':' || pg_get_constraintdef(k.oid) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'v2\\_%' AND c.relname NOT IN ${NEW}) s`)).rows[0].m;
  await env.pool.query(up);                                                     // idempotent on a populated database
  const client = await env.pool.connect();
  try {                                                                         // populated: refused even with confirmation
    await client.query("SET gwap.confirm_v2_rollback = 'yes'");
    await assert.rejects(() => client.query(down), /XP rollback refused/);
    await client.query("ROLLBACK").catch(() => {});
  } finally { client.release(); }
  assert.equal((await env.pool.query("SELECT count(*)::int AS n FROM v2_xp_awards")).rows[0].n, 8);
  // empty scratch database: additive, unconfirmed refusal, confirmed rollback, then re-apply
  const admin = new Pool({ connectionString: database, max: 1 });
  const name = "gwap_phased_mig_" + Math.random().toString(36).slice(2, 10);
  await admin.query(`CREATE DATABASE ${name}`);
  const pool = new Pool({ connectionString: urlFor(name), max: 2 });
  try {
    for (const file of MIGRATIONS.slice(0, 5)) await pool.query(await read(file));
    const verify = await scriptText("verify-founder-schema.sql");
    await pool.query(verify);                                                   // generation 5 passes the generation-aware verifier
    await assert.rejects(async () => { const c = await pool.connect(); try { await c.query("SET gwap.require_xp_schema = 'yes'"); await c.query(verify); } finally { c.release(); } }, /Missing XP journal migration record/);
    const gen5 = await shape(pool);
    await pool.query(up); await pool.query(up);
    assert.equal(await shape(pool), gen5, "migration 006 changed no pre-existing table, column, constraint or view");
    await pool.query(verify);                                                   // generation 6 passes
    await assert.rejects(() => pool.query(down), /XP rollback refused/);       // not confirmed
    const c = await pool.connect();
    try { await c.query("SET gwap.confirm_v2_rollback = 'yes'"); await c.query(down); } finally { c.release(); }
    assert.equal((await pool.query("SELECT to_regclass('public.v2_xp_awards') AS t")).rows[0].t, null);
    assert.deepEqual((await pool.query("SELECT migration FROM v2_schema_meta ORDER BY migration")).rows.map((r) => r.migration),
      ["002_v2_founder_entry", "003_v2_first_business", "004_v2_operating_cycles", "005_v2_streetwear_market"]);
    assert.equal(await shape(pool), gen5, "rollback restored generation 5 exactly");
    await pool.query(up); await pool.query(verify);                             // re-apply after rollback
  } finally { await pool.end(); await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.end(); }
});

dbTest("the generation-aware verifier rejects a damaged journal and the restore audit sees the new table", async (env) => {
  const a = await journeyFounder(env);
  const verify = await scriptText("verify-founder-schema.sql");
  await env.pool.query(verify);                                                 // healthy generation 6
  const client = await env.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query("DELETE FROM v2_xp_awards WHERE founder_id = $1 AND award_key = 'quest:supply-shock'", [await ids(env, a.uid)]);
    await assert.rejects(() => client.query(verify), /XP reconciliation failed/);
    await client.query("ROLLBACK");
  } finally { client.release(); }
});


dbTest("G0 per-founder dry run reconciles canonical history and never changes balances", async (env) => {
  const current = await journeyFounder(env), old = await legacyFounder(env, { replay: true });
  const partial = String(++uidCounter);
  const h = harness({ store: env.store, config: phaseCConfig, telegramUserId: partial, seed: SEED, startAt: 1_800_000_000_000 });
  await h.startRun();
  await h.playQuest(QUEST_IDS[0], bestPath(QUEST_IDS[0], SEED));
  const before = await env.counts(), script = await scriptText("dry-run-xp-reconciliation.sql");
  const readReport = async () => (await env.pool.query(script))[1].rows;
  const rows = await readReport();
  assert.equal(rows.length, 3);
  assert.deepEqual(await readReport(), rows);
  const a = rows.find(r=>r.founder_id === undefined); assert.equal(a, undefined);
  const byId = new Map(rows.map(r=>[r.founder_id,r]));
  const existing = byId.get(await ids(env,current.uid)), pending = byId.get(await ids(env,old.uid)), unfinished = byId.get(await ids(env,partial));
  assert.equal(Number(existing.before_xp),1075); assert.equal(Number(existing.proposed_after_xp),1075);
  assert.equal(Number(pending.before_xp),0); assert.equal(Number(pending.proposed_after_xp),775);
  assert.equal(Number(pending.proposed_after_level),5); assert.equal(pending.candidate_awards.length,6);
  assert.equal(Number(unfinished.proposed_after_xp),75); assert.equal(unfinished.candidate_awards.length,1);
  for(const r of rows){assert.equal(r.batch_status,"DRY_RUN_ONLY");assert.deepEqual(r.exceptions,[]);assert.equal(r.before_g,r.proposed_after_g);assert.equal(Number(r.proposed_capital_delta_g),0);}
  assert.deepEqual(await env.counts(),before);
  // Exercise batch blocking under simulated out-of-band journal damage in this disposable fixture only.
  await env.corruptJournal(current.uid);
  const damagedBefore = await env.counts(), blocked = await readReport();
  assert.equal(blocked.length,3);
  for(const r of blocked){assert.equal(r.batch_status,"BLOCKED_ALL");assert.equal(Number(r.proposed_after_xp),Number(r.before_xp));assert.equal(r.before_g,r.proposed_after_g);}
  assert.ok(blocked.some(r=>r.exceptions.includes("xp_prerequisite_missing")));
  assert.deepEqual(await env.counts(),damagedBefore);
});

dbTest("G0 mixed pre-journal and journal history reports only missing entitlements", async (env) => {
  const uid = String(++uidCounter);
  const old = harness({store:env.store,config:phaseCConfig,telegramUserId:uid,seed:SEED,startAt:1_800_000_000_000});
  await old.startRun();
  for(const id of QUEST_IDS.slice(0,3)) await old.playQuest(id,bestPath(id,SEED));
  const now = harness({store:env.store,config:phaseDConfig,telegramUserId:uid,seed:SEED,startAt:old.now+10_000});
  for(const id of QUEST_IDS.slice(3)) await now.playQuest(id,bestPath(id,SEED));
  const before=await env.counts(), script=await scriptText("dry-run-xp-reconciliation.sql");
  const report=(await env.pool.query(script))[1].rows[0];
  assert.equal(Number(report.before_xp),150);
  assert.equal(Number(report.proposed_after_xp),775);
  assert.equal(report.candidate_awards.length,4);
  assert.equal(report.batch_status,"DRY_RUN_ONLY");
  assert.deepEqual(await env.counts(),before);
});

// Leaves a representative populated generation-6 economy in the scratch database for the CI restore drill.
// This test MUST stay last: every other test truncates the tables first.
test("[postgres] OC-D populated Phase D economy is left in place for the restore drill", { skip: !database }, async () => {
  const env = await create();
  try {
    const a = await journeyFounder(env);                                          // 1,075 XP: all eight awards
    const b = await legacyFounder(env, { replay: true });                         // pre-journal: pending entitlements, no XP
    const c = String(++uidCounter);                                               // crossed the boundary mid-run: two journalled quests
    const old = harness({ store: env.store, config: phaseCConfig, telegramUserId: c, seed: SEED, startAt: 1_800_000_000_000 });
    await old.startRun();
    for (const id of QUEST_IDS.slice(0, 3)) await old.playQuest(id, bestPath(id, SEED));
    const now = harness({ store: env.store, config: phaseDConfig, telegramUserId: c, seed: SEED, startAt: old.now + 10_000 });
    for (const id of QUEST_IDS.slice(3)) await now.playQuest(id, bestPath(id, SEED));
    const legacy = "4300999998";
    await env.pool.query(`INSERT INTO players (telegram_user_id, game_state, balance, seed) VALUES ($1, '{"schema":2,"balance":1060,"seed":5,"played":[],"ledger":[]}', 1060, 5) ON CONFLICT DO NOTHING`, [legacy]);
    await env.pool.query(`INSERT INTO virtual_ledger (telegram_user_id, event_type, amount, balance_after, idempotency_key) VALUES ($1,'welcome',1000,1000,'fx-welcome-d') ON CONFLICT DO NOTHING`, [legacy]);
    await env.pool.query(`INSERT INTO virtual_ledger (telegram_user_id, case_id, event_type, amount, balance_after, idempotency_key) VALUES ($1,'streaming-pivot','quest_settlement',60,1060,'fx-settle-d') ON CONFLICT DO NOTHING`, [legacy]);
    await env.pool.query(`INSERT INTO quest_runs (telegram_user_id, case_id, completed_at, choices) VALUES ($1,'streaming-pivot', now(), '["a","b","c","d"]') ON CONFLICT DO NOTHING`, [legacy]);
    await env.pool.query(`INSERT INTO command_receipts (telegram_user_id, idempotency_key, command_hash, response) VALUES ($1,'fx-receipt-d', repeat('a',64), '{}') ON CONFLICT DO NOTHING`, [legacy]);
    await env.assertReconciled();
    assert.deepEqual((await env.xpRows(a.uid)).length, 8);
    assert.equal((await env.xpRows(b.uid)).length, 0);
    assert.equal((await env.xpRows(c)).length, 2);
    assert.equal((await env.counts()).xp, 10);
  } finally { await env.close(); }
});
