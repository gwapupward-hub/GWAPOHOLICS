// OC-D-002 G0: historical XP reconciliation dry run and the operator-only rehearsal apply, on real PostgreSQL.
// Disposable only: creates its own scratch database `gwapoholics_g0_rehearsal_ci` (migrations 001-006) on the CI cluster.
// No identifier is ever printed. Skipped when GWAPOHOLICS_TEST_DATABASE_URL is unset.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { createPostgresFounderStore } from "../../server/v2/postgres-founder-store.mjs";
import { executeFounderCommand } from "../../server/v2/founder-service.mjs";
import { applyManifest, assertDisposableServer, assertRehearsalTarget, buildManifest, manifestDigest, redactedSummary, REHEARSAL_ACK, RehearsalRefused } from "../../scripts/xp-reconciliation-rehearsal.mjs";
import { phaseDConfig } from "../support/phase-d-suite.mjs";
import { phaseCConfig, level, rollsFor, pickerForScore } from "../support/phase-c-suite.mjs";
import { bestPath, worstPath, harness, QUEST_IDS } from "../support/origin-play.mjs";
import { seedWithRegimes } from "../support/phase-b-suite.mjs";

const database = process.env.GWAPOHOLICS_TEST_DATABASE_URL;
const SCRATCH = "gwapoholics_g0_rehearsal_ci";
const SEED = seedWithRegimes([true, false, true, false, true]);
const H = 3_600_000;
const urlFor = (name) => { const u = new URL(database); u.pathname = "/" + name; return u.toString(); };
const read = (name) => readFile(new URL(`../../server/sql/${name}`, import.meta.url), "utf8");
const TABLES = `v2_xp_awards, v2_milestone_evidence, v2_opportunity_resolutions, v2_market_commitments, v2_operating_cycles, v2_capacity_upgrades, v2_founder_decisions,
  v2_capital_debit_ledger, v2_businesses, v2_command_receipts, v2_telemetry_events, v2_reputation_events, v2_origin_settlements, v2_capital_credit_ledger,
  v2_capital_accounts, v2_origin_qualification, v2_origin_quest_results, v2_origin_runs, v2_founder_telegram_accounts, v2_founders, command_receipts, virtual_ledger, quest_runs, players`;
const OPEN = { businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" };

// ---------------------------------------------------------------------------------------------------- gates (pure)
test("G0 rehearsal refuses every target that is not an explicitly acknowledged, loopback, rehearsal-named copy", () => {
  const ok = "postgresql://u:p@127.0.0.1:5432/gwapoholics_g0_rehearsal_ci";
  const env = { GWAP_XP_RECONCILIATION_REHEARSAL: REHEARSAL_ACK };
  assert.equal(assertRehearsalTarget({ env, connectionString: ok }), "gwapoholics_g0_rehearsal_ci");
  const refusedWith = (code, args) => assert.throws(() => assertRehearsalTarget(args), (e) => e instanceof RehearsalRefused && e.code === code, code);
  for (const ack of [undefined, "", "1", "yes", REHEARSAL_ACK.toUpperCase(), REHEARSAL_ACK + " ", "isolated-local-test-only"]) refusedWith("ack_required", { env: { GWAP_XP_RECONCILIATION_REHEARSAL: ack }, connectionString: ok });
  for (const hosted of [{ VERCEL: "1" }, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "production" }, { NODE_ENV: "production" }]) refusedWith("hosted_refused", { env: { ...env, ...hosted }, connectionString: ok });
  for (const host of ["ep-cool-forest-123456.us-east-2.aws.neon.tech", "db.example.com", "10.0.0.5", "0.0.0.0", "127.0.0.2"]) refusedWith("non_loopback_refused", { env, connectionString: `postgresql://u:p@${host}:5432/gwapoholics_g0_rehearsal_ci` });
  for (const name of ["neondb", "gwapoholics", "gwapoholics_ci", "main", "gwapoholics_restore_ci; DROP", "production_restore"]) refusedWith("database_name_refused", { env, connectionString: `postgresql://u:p@127.0.0.1:5432/${encodeURIComponent(name)}` });
  for (const bad of ["", "not a url", "mysql://127.0.0.1/gwap_restore"]) refusedWith("invalid_target", { env, connectionString: bad });
});

// ---------------------------------------------------------------------------------------------------- fixtures
let prepared;
async function ensureScratch() {
  prepared ??= (async () => {
    const admin = new Pool({ connectionString: database, max: 1 });
    try { await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH}`); await admin.query(`CREATE DATABASE ${SCRATCH}`); } finally { await admin.end(); }
    const pool = new Pool({ connectionString: urlFor(SCRATCH), max: 2 });
    try {
      assert.equal((await pool.query("SELECT current_database() AS n")).rows[0].n, SCRATCH);
      for (const f of ["001_initial", "002_v2_founder_entry", "003_v2_first_business", "004_v2_operating_cycles", "005_v2_streetwear_market", "006_v2_xp_journal"]) await pool.query(await read(f + ".sql"));
    } finally { await pool.end(); }
  })();
  return prepared;
}
let uidCounter = 4720000000;
async function create() {
  await ensureScratch();
  const pools = [];
  const open = (max = 10) => { const p = new Pool({ connectionString: urlFor(SCRATCH), max }); pools.push(p); return p; };
  const pool = open();
  await pool.query(`TRUNCATE ${TABLES} RESTART IDENTITY CASCADE`);
  const store = createPostgresFounderStore(pool, { commandBudget: { limit: 100000, windowSeconds: 60 } });
  const env = {
    pool, store, open,
    async close() { await Promise.all(pools.map((p) => p.end())); },
    async founderId(uid) { return (await pool.query("SELECT founder_id FROM v2_founder_telegram_accounts WHERE telegram_user_id = $1::bigint", [uid])).rows[0].founder_id; },
    async runIds(uid) { return (await pool.query("SELECT origin_run_id FROM v2_origin_runs WHERE founder_id = $1 ORDER BY run_number", [await env.founderId(uid)])).rows.map((r) => r.origin_run_id); },
    async damage(sql, params) {
      const c = await pool.connect();
      try { await c.query("BEGIN"); await c.query("SET LOCAL session_replication_role = replica"); await c.query(sql, params); await c.query("COMMIT"); } finally { c.release(); }
    },
    async manifest() {
      const c = await pool.connect();
      try { await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"); const m = await buildManifest(c); await c.query("COMMIT"); return m; } finally { c.release(); }
    },
    async xp(uid) { return Number((await pool.query("SELECT coalesce(sum(amount_xp),0) AS n FROM v2_xp_awards WHERE founder_id = $1", [await env.founderId(uid)])).rows[0].n); },
    async balance(uid) { return Number((await pool.query("SELECT balance_g FROM v2_capital_accounts WHERE founder_id = $1", [await env.founderId(uid)])).rows[0].balance_g); }
  };
  return env;
}
const dbTest = (name, fn) => test(`[postgres] G0 ${name}`, { skip: !database }, async () => {
  const env = await create();
  try { await fn(env); } finally { await env.close(); }
});
const cmd = (env, uid, config, command, extra, now, opts = {}) => executeFounderCommand({ store: opts.store ?? env.store, config, telegramUserId: uid, command, requestId: `g0-${command}-${Math.random().toString(36).slice(2, 10)}`, now, ...opts, ...extra });

/** Graduate (and optionally operate) under a configuration. Returns the uid and a time cursor. */
async function graduate(env, { config = phaseCConfig, pick = bestPath, replay = null, business = false, ops = [] } = {}) {
  const uid = String(++uidCounter);
  const h = harness({ store: env.store, config, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
  await h.playRun(pick);
  if (replay) await h.playRun(replay);
  await h.send("enter_hub");
  let at = h.now + 1000;
  const lp = config === phaseCConfig ? { levelProvider: level(5) } : {};
  if (business) { await cmd(env, uid, config, "business_open", OPEN, at, lp); at += 1000; }
  for (const [choiceId, market] of ops) {
    const c = await cmd(env, uid, config, "market_commit", { policyVersion: 2 }, at, { marketRolls: () => rollsFor(market, market) });
    await cmd(env, uid, config, "market_resolve", { choiceId, opportunityNumber: c.hub.market.opportunity.number, policyVersion: 2 }, at);
    at += 25 * H;
  }
  return { uid, at };
}
async function partialRun(env, { config = phaseCConfig, quests = 2, pick = worstPath } = {}) {
  const uid = String(++uidCounter);
  const h = harness({ store: env.store, config, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
  await h.startRun();
  for (const id of QUEST_IDS.slice(0, quests)) await h.playQuest(id, pick(id, SEED));
  return { uid, h };
}
async function crossed(env) {
  const { uid, h } = await partialRun(env, { quests: 3, pick: bestPath });
  const now = harness({ store: env.store, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: h.now + 10_000 });
  for (const id of QUEST_IDS.slice(3)) await now.playQuest(id, bestPath(id, SEED));
  return { uid };
}
/** The representative population: every founder class the ratification names, including a zero-entitlement founder. */
async function population(env) {
  const p = {};
  p.journalled = await graduate(env, { config: phaseDConfig, business: true, ops: [["balanced", "strong"]] });                 // 1,075 already
  p.preJournalFull = await graduate(env, { business: true, ops: [["balanced", "weak"], ["conservative", "normal"]] });          // loss, then first profit
  p.replay = await graduate(env, { replay: pickerForScore(1500) });                                                            // two finalized runs
  p.crossed = await crossed(env);                                                                                               // 150 already
  p.zeroCapital = await graduate(env, { pick: pickerForScore(0) });                                                            // collapse, 0 G
  p.unfinished = await partialRun(env, { quests: 2 });                                                                         // collapse band, run open
  p.zero = (await partialRun(env, { quests: 0 }));                                                                              // enrolled, no evidence
  return p;
}
const EXPECTED = {
  journalled: { beforeXp: 1075, beforeLevel: 6, afterXp: 1075, afterLevel: 6, candidates: 0 },
  preJournalFull: { beforeXp: 0, beforeLevel: 1, afterXp: 1075, afterLevel: 6, candidates: 8 },
  replay: { beforeXp: 0, beforeLevel: 1, afterXp: 775, afterLevel: 5, candidates: 6 },
  crossed: { beforeXp: 150, beforeLevel: 2, afterXp: 775, afterLevel: 5, candidates: 4 },
  zeroCapital: { beforeXp: 0, beforeLevel: 1, afterXp: 775, afterLevel: 5, candidates: 6 },
  unfinished: { beforeXp: 0, beforeLevel: 1, afterXp: 150, afterLevel: 2, candidates: 2 },
  zero: { beforeXp: 0, beforeLevel: 1, afterXp: 0, afterLevel: 1, candidates: 0 }
};
async function byClass(env, p, manifest) {
  const out = {};
  for (const [name, f] of Object.entries(p)) {
    const id = await env.founderId(f.uid);
    const row = manifest.founders.find((r) => r.founderId === id);
    out[name] = { beforeXp: row.beforeXp, beforeLevel: row.beforeLevel, afterXp: row.afterXp, afterLevel: row.afterLevel, candidates: manifest.awards.filter((a) => a.founderId === id).length, capitalDeltaG: row.capitalDeltaG, beforeG: row.beforeG, afterG: row.afterG };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- dry run
dbTest("dry run over every founder class: exact before/after XP and level, zero-entitlement founders included, nothing mutated", async (env) => {
  const p = await population(env);
  const first = await env.manifest(), second = await env.manifest();
  assert.equal(first.digest, second.digest, "the dry run is deterministic");
  assert.equal(first.batchStatus, "DRY_RUN_ONLY");
  assert.equal(first.founders.length, 7);
  const rows = await byClass(env, p, first);
  for (const [name, expected] of Object.entries(EXPECTED)) {
    const { capitalDeltaG, beforeG, afterG, ...got } = rows[name];
    assert.deepEqual(got, expected, name);
    assert.equal(capitalDeltaG, 0, name); assert.equal(beforeG, afterG, name);
  }
  assert.equal(rows.zeroCapital.beforeG, 0, "a 0 G graduate is reconciled to Level 5 and stays at 0 G");
  assert.deepEqual(redactedSummary(first).awardsByKind, { v1_quest_first_completion: 5 + 5 + 5 + 3 + 2, v1_graduation: 4, v2_first_business_opened: 1, v2_first_positive_cashflow_cycle: 1 });
  assert.equal(first.awards.reduce((s, a) => s + a.amountXp, 0), 1075 + 775 + 625 + 775 + 150);
  // the summary is safe to publish: ordinals and counts only
  const text = JSON.stringify(redactedSummary(first));
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(text) && !text.includes(p.zero.uid), "no identifier in the redacted summary");
  // nothing changed: every hashed table group is byte-identical, and the legacy cycle XP column was never read into a proposal
  assert.deepEqual((await env.manifest()).stateHashes, first.stateHashes);
  assert.ok(first.awards.every((a) => [75, 400, 200, 100].includes(a.amountXp) && a.sourceCount === 1));
});

const damageCases = [
  ["equal-timestamp ambiguity between two runs", "ambiguous_first_source", async (env) => {
    const f = await graduate(env, { replay: bestPath });
    const [r1, r2] = await env.runIds(f.uid);
    await env.damage(`UPDATE v2_origin_quest_results q SET completed_at = (SELECT completed_at FROM v2_origin_quest_results WHERE origin_run_id = $1 AND case_id = 'streaming-pivot')
      WHERE q.origin_run_id = $2 AND q.case_id = 'streaming-pivot'`, [r1, r2]);
  }],
  ["a journal award that points at a replay instead of the first completion", "journal_source_mismatch", async (env) => {
    const f = await graduate(env, { config: phaseDConfig, replay: bestPath });
    const [, r2] = await env.runIds(f.uid);
    await env.damage("UPDATE v2_xp_awards SET quest_run_id = $2 WHERE founder_id = $1 AND award_key = 'quest:brand-backlash'", [await env.founderId(f.uid), r2]);
  }],
  ["a finalized settlement whose run lost a quest result", "invalid_finalized_run_evidence", async (env) => {
    const f = await graduate(env);
    const [r1] = await env.runIds(f.uid);
    await env.damage("DELETE FROM v2_origin_quest_results WHERE origin_run_id = $1 AND case_id = 'supply-shock'", [r1]);
  }],
  ["a graduated qualification with no finalized settlement", "qualification_without_finalization", async (env) => {
    const f = await graduate(env, { pick: pickerForScore(0) });
    await env.damage("DELETE FROM v2_origin_settlements WHERE founder_id = $1", [await env.founderId(f.uid)]);
  }],
  ["first-profit evidence that points at a loss", "invalid_milestone_evidence", async (env) => {
    const f = await graduate(env, { business: true, ops: [["balanced", "weak"], ["conservative", "normal"]] });
    const id = await env.founderId(f.uid);
    await env.damage(`UPDATE v2_milestone_evidence SET cycle_transaction_id = (SELECT transaction_id FROM v2_operating_cycles WHERE founder_id = $1 AND revenue_g < cost_g LIMIT 1)
      WHERE founder_id = $1 AND kind = 'v2_first_positive_cashflow_cycle'`, [id]);
  }],
  ["a corrupted journal (a graduation award without its quests)", "xp_prerequisite_missing", async (env) => {
    const f = await graduate(env, { config: phaseDConfig });
    await env.damage("DELETE FROM v2_xp_awards WHERE founder_id = $1 AND award_key = 'quest:supply-shock'", [await env.founderId(f.uid)]);
  }]
];
for (const [name, issue, damage] of damageCases) {
  dbTest(`one unresolved exception blocks the entire batch and nothing is applied: ${name}`, async (env) => {
    const clean = await graduate(env, { replay: pickerForScore(1500) });           // an innocent founder who is owed 775 XP
    await damage(env);
    const m = await env.manifest();
    assert.equal(m.batchStatus, "BLOCKED_ALL");
    assert.ok(m.founders.every((f) => f.batchStatus === "BLOCKED_ALL" && f.afterXp === f.beforeXp && f.capitalDeltaG === 0), "no founder's proposal advances while any exception exists");
    assert.ok(m.founders.some((f) => f.exceptions.includes(issue)), `${issue} is reported`);
    const before = m.stateHashes, cleanXp = await env.xp(clean.uid);
    await assert.rejects(() => applyManifest(env.pool, { manifest: m, approvedDigest: m.digest }), (e) => e instanceof RehearsalRefused && e.code === "batch_blocked");
    assert.deepEqual((await env.manifest()).stateHashes, before, "refused: nothing changed");
    assert.equal(await env.xp(clean.uid), cleanXp);
  });
}

dbTest("the server-side gate refuses a database whose real name is not a rehearsal copy, whatever the URL said", async (env) => {
  const c = await env.pool.connect();
  try { await assertDisposableServer(c); } finally { c.release(); }   // the scratch database passes
  const other = new Pool({ connectionString: database, max: 1 });     // the shared CI database (gwapoholics_ci) does not
  try {
    const c2 = await other.connect();
    try { await assert.rejects(() => assertDisposableServer(c2), (e) => e instanceof RehearsalRefused && e.code === "database_name_refused"); } finally { c2.release(); }
    const m = await env.manifest();
    await assert.rejects(() => applyManifest(other, { manifest: m, approvedDigest: m.digest }), (e) => e.code === "database_name_refused");
  } finally { await other.end(); }
});

// ---------------------------------------------------------------------------------------------------- apply rehearsal
dbTest("apply: manifest-bound, all-or-nothing, through the journal's own guards; capital and legacy byte-identical; idempotent rerun", async (env) => {
  const p = await population(env);
  const legacy = String(++uidCounter);
  await env.pool.query(`INSERT INTO players (telegram_user_id, game_state, balance, seed) VALUES ($1, '{"schema":2,"balance":1000,"seed":5,"played":[],"ledger":[]}', 1000, 5)`, [legacy]);
  await env.pool.query(`INSERT INTO virtual_ledger (telegram_user_id, event_type, amount, balance_after, idempotency_key) VALUES ($1, 'welcome', 1000, 1000, 'g0-welcome')`, [legacy]);
  const m = await env.manifest();
  const balances = Object.fromEntries(await Promise.all(Object.entries(p).map(async ([k, f]) => [k, await env.balance(f.uid)])));
  // tampering and wrong approvals are refused before any write
  await assert.rejects(() => applyManifest(env.pool, { manifest: m, approvedDigest: "0".repeat(64) }), (e) => e.code === "approval_mismatch");
  const forged = structuredClone(m); forged.awards[0].amountXp = 750;
  await assert.rejects(() => applyManifest(env.pool, { manifest: forged, approvedDigest: m.digest }), (e) => e.code === "manifest_tampered");
  const reDigested = { ...forged, digest: manifestDigest(forged) };
  await assert.rejects(() => applyManifest(env.pool, { manifest: reDigested, approvedDigest: reDigested.digest }), (e) => e.code === "invalid_manifest");
  // an injected failure after some inserts rolls the whole batch back
  await assert.rejects(() => applyManifest(env.pool, { manifest: m, approvedDigest: m.digest, hooks: { afterInsert: (n) => { if (n === 7) throw new Error("injected"); } } }), /injected/);
  assert.equal((await env.manifest()).digest, m.digest, "rolled back: the database is exactly the approved state again");
  await assert.rejects(() => applyManifest(env.pool, { manifest: m, approvedDigest: m.digest, hooks: { beforeCommit: () => { throw new Error("injected at commit"); } } }), /injected at commit/);
  assert.equal((await env.manifest()).digest, m.digest);
  // the real apply
  const receipt = await applyManifest(env.pool, { manifest: m, approvedDigest: m.digest });
  assert.equal(receipt.inserted, m.awards.length);
  assert.equal(receipt.journalAfter, receipt.journalBefore + m.awards.length);
  for (const g of ["capital", "origin", "business", "legacy", "receipts"]) assert.equal(receipt.stateHashesAfter[g], receipt.stateHashesBefore[g], g);
  for (const [name, expected] of Object.entries(EXPECTED)) assert.equal(await env.xp(p[name].uid), expected.afterXp, name);
  for (const [name, f] of Object.entries(p)) assert.equal(await env.balance(f.uid), balances[name], `${name}: capital unchanged`);
  for (const v of ["v2_xp_reconciliation_issues", "v2_xp_pending_entitlements", "v2_origin_reconciliation_issues", "v2_market_reconciliation_issues"]) {
    assert.equal(Number((await env.pool.query(`SELECT count(*) AS n FROM ${v}`)).rows[0].n), 0, v);
  }
  // the receipts are the journal's immutable rows
  await assert.rejects(() => env.pool.query("UPDATE v2_xp_awards SET amount_xp = amount_xp"), /append-only/);
  await assert.rejects(() => env.pool.query("DELETE FROM v2_xp_awards"), /append-only/);
  // idempotent rerun: nothing left to do, the old manifest is stale, and an empty manifest is a no-op
  const again = await env.manifest();
  assert.equal(again.awards.length, 0); assert.equal(again.batchStatus, "DRY_RUN_ONLY");
  await assert.rejects(() => applyManifest(env.pool, { manifest: m, approvedDigest: m.digest }), (e) => e.code === "stale_manifest");
  const noop = await applyManifest(env.pool, { manifest: again, approvedDigest: again.digest });
  assert.equal(noop.inserted, 0);
  assert.deepEqual((await env.manifest()).stateHashes, again.stateHashes);
  // the lockout is resolved: a pre-journal graduate and the mid-run founder now reach Level 5 and can open through the journal
  for (const name of ["replay", "crossed"]) {
    const snap = await cmd(env, p[name].uid, phaseDConfig, "snapshot", {}, 1_900_000_000_000);
    assert.deepEqual([snap.progression.totalXp, snap.progression.level], [775, 5], name);
  }
  const opened = await cmd(env, p.replay.uid, phaseDConfig, "business_open", OPEN, 1_900_000_002_000);
  assert.equal(opened.progression.totalXp, 975, "the journal now pays the opening award on top of the reconciled history");
});

dbTest("apply quiesces writers: a founder command waits for the batch and then sees the reconciled journal; a state change after planning is refused", async (env) => {
  const { uid, h } = await partialRun(env, { quests: 3, pick: bestPath });     // mid-run, pre-journal; quests 4 and 5 still to play
  const m = await env.manifest();
  assert.equal(m.awards.length, 3);
  let locked, release; const lockedP = new Promise((r) => { locked = r; }), releaseP = new Promise((r) => { release = r; });
  const applying = applyManifest(env.pool, { manifest: m, approvedDigest: m.digest, hooks: { afterLock: async () => { locked(); await releaseP; } } });
  await lockedP;
  // while the batch holds its locks, the founder plays quest 4 on another connection: it must wait, not interleave
  const other = createPostgresFounderStore(env.open(2), { commandBudget: { limit: 100000, windowSeconds: 60 } });
  const play = (async () => {
    await cmd(env, uid, phaseDConfig, "origin_start_quest", { caseId: QUEST_IDS[3] }, h.now + 50_000, { store: other });
    let last;
    for (const choiceId of bestPath(QUEST_IDS[3], SEED)) last = await cmd(env, uid, phaseDConfig, "origin_choose", { caseId: QUEST_IDS[3], choiceId }, h.now + 60_000, { store: other });
    return last;
  })();
  const raced = await Promise.race([play.then(() => "finished"), new Promise((r) => setTimeout(() => r("waiting"), 600))]);
  assert.equal(raced, "waiting", "the founder command is blocked by the batch locks");
  release();
  const receipt = await applying;
  assert.equal(receipt.inserted, 3);
  const after = await play;
  assert.equal(after.progression.totalXp, 300, "quest 4 is paid on top of the three reconciled quests");
  // finishing the run now pays graduation, because its five quest awards finally exist (FD-D2 resolved by reconciliation)
  let last;
  await cmd(env, uid, phaseDConfig, "origin_start_quest", { caseId: QUEST_IDS[4] }, h.now + 70_000);
  for (const choiceId of bestPath(QUEST_IDS[4], SEED)) last = await cmd(env, uid, phaseDConfig, "origin_choose", { caseId: QUEST_IDS[4], choiceId }, h.now + 80_000);
  assert.deepEqual([last.progression.totalXp, last.progression.level], [775, 5]);
  // a plan taken before a later change is stale and is refused without writing
  const f = await partialRun(env, { quests: 1, pick: bestPath });
  const stalePlan = await env.manifest();
  await cmd(env, f.uid, phaseCConfig, "origin_start_quest", { caseId: QUEST_IDS[1] }, f.h.now + 5_000);
  for (const choiceId of bestPath(QUEST_IDS[1], SEED)) await cmd(env, f.uid, phaseCConfig, "origin_choose", { caseId: QUEST_IDS[1], choiceId }, f.h.now + 6_000);
  const changed = (await env.manifest()).stateHashes;
  await assert.rejects(() => applyManifest(env.pool, { manifest: stalePlan, approvedDigest: stalePlan.digest }), (e) => e.code === "stale_manifest");
  assert.deepEqual((await env.manifest()).stateHashes, changed);
  // two operators racing the same approved manifest: exactly one batch commits
  const plan = await env.manifest();
  const results = await Promise.allSettled([applyManifest(env.open(2), { manifest: plan, approvedDigest: plan.digest }), applyManifest(env.open(2), { manifest: plan, approvedDigest: plan.digest })]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(results.some((r) => r.status === "rejected" && r.reason.code === "stale_manifest"));
  assert.equal((await env.manifest()).awards.length, 0);
});
