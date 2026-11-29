// Sprint 02-A: the hosted rehearsal's server audit and its manifest-bound apply core on real PostgreSQL, in its own scratch
// database `gwap_hosted_rehearsal_ci` with a throwaway least-privilege role. Disposable only. The server is not Neon, so
// the full preflight MUST refuse here (not_hosted, plus server_version_unsupported on PostgreSQL 16): that refusal is part
// of what is tested. CI runs PostgreSQL 17, where the role holds MAINTAIN and completes a rollback drill itself. Skipped when GWAPOHOLICS_TEST_DATABASE_URL is unset.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Pool, Client } from "pg";
import { createPostgresFounderStore } from "../../server/v2/postgres-founder-store.mjs";
import { executeFounderCommand } from "../../server/v2/founder-service.mjs";
import { applyManifest, buildManifest, _internals } from "../../scripts/xp-reconciliation-rehearsal.mjs";
import {
  applyUnderLocks, assertCloneMatches, authorizationDigest, checkApplied, checkRolledBack, collectServerFacts, evaluateServerFacts, independentState, AUTHORIZATION_CONTRACT, NEON_PROJECT_ID
} from "../../scripts/xp-reconciliation-hosted-rehearsal.mjs";
import { phaseCConfig, level, rollsFor } from "../support/phase-c-suite.mjs";
import { bestPath, harness } from "../support/origin-play.mjs";
import { seedWithRegimes } from "../support/phase-b-suite.mjs";

const database = process.env.GWAPOHOLICS_TEST_DATABASE_URL;
const SCRATCH = "gwap_hosted_rehearsal_ci";
const ROLE = "gwap_xp_rehearsal_ci_" + Math.random().toString(36).slice(2, 8);
const ROLE_PASSWORD = "disposable-ci-only";
const SEED = seedWithRegimes([true, false, true, false, true]);
const urlFor = (name, user) => { const u = new URL(database); u.pathname = "/" + name; if (user) { u.username = user; u.password = ROLE_PASSWORD; } return u.toString(); };
const read = (n) => readFile(new URL(`../../server/sql/${n}`, import.meta.url), "utf8");
const DAY = 86_400_000, H = 3_600_000;

async function populate(pool) {
  const store = createPostgresFounderStore(pool, { commandBudget: { limit: 100000, windowSeconds: 60 } });
  const startAt = Date.now() - 20 * DAY;                         // past-dated evidence only
  let uid = 4730000000;
  for (const business of [false, true]) {
    const id = String(++uid), h = harness({ store, config: phaseCConfig, telegramUserId: id, seed: SEED, startAt });
    await h.playRun(bestPath); await h.send("enter_hub");
    let at = h.now + 1000;
    const cmd = (command, extra, opts = {}) => executeFounderCommand({ store, config: phaseCConfig, telegramUserId: id, command, requestId: `s02a-${command}-${Math.random().toString(36).slice(2, 10)}`, now: at, ...opts, ...extra });
    if (business) {
      await cmd("business_open", { businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" }, { levelProvider: level(5) }); at += 1000;
      const c = await cmd("market_commit", { policyVersion: 2 }, { marketRolls: () => rollsFor("strong", "strong") });
      await cmd("market_resolve", { choiceId: "balanced", opportunityNumber: c.hub.market.opportunity.number, policyVersion: 2 });
      at += 25 * H;
    }
  }
}
function authFor(manifest, founders) {
  const a = { contract: AUTHORIZATION_CONTRACT, version: 1, projectId: NEON_PROJECT_ID, branchId: "br-quiet-river-a1b2c3d4", parentBranchId: "br-red-star-bc7lzrr0",
    endpointId: "ep-calm-lake-a1b2c3d4", databaseName: SCRATCH, roleName: ROLE,
    restore: { sourceKind: "b2-public-dump", dumpSha256: "a".repeat(64), expectedFounders: founders, expectedStateHashes: manifest.stateHashes },
    approval: { reference: "https://github.com/gwapupward-hub/GWAPOHOLICS/issues/30", approvedAt: new Date(Date.now() - H).toISOString(), notAfter: new Date(Date.now() + H).toISOString() } };
  return { ...a, digest: authorizationDigest(a) };
}

test("[postgres] S02-A hosted rehearsal: server audit, least-privilege role, drill rollback and independent verification", { skip: !database }, async () => {
  const admin = new Pool({ connectionString: database, max: 1 });
  await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH}`); await admin.query(`CREATE DATABASE ${SCRATCH}`);
  let owner = new Pool({ connectionString: urlFor(SCRATCH), max: 4 });
  try {
    for (const f of ["001_initial", "002_v2_founder_entry", "003_v2_first_business", "004_v2_operating_cycles", "005_v2_streetwear_market", "006_v2_xp_journal"]) await owner.query(await read(f + ".sql"));
    await populate(owner);
    await owner.query(`CREATE ROLE ${ROLE} LOGIN PASSWORD '${ROLE_PASSWORD}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
    await owner.query(`GRANT USAGE ON SCHEMA public TO ${ROLE}; GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${ROLE}; GRANT INSERT ON public.v2_xp_awards TO ${ROLE}`);
    // PostgreSQL 17+ (CI, Neon): MAINTAIN lets the role take the EXCLUSIVE locks with no write privilege. 16 has no MAINTAIN.
    const ver = Number((await owner.query("SHOW server_version_num")).rows[0].server_version_num), maintain = ver >= 170000;
    if (maintain) await owner.query(`GRANT MAINTAIN ON TABLE ${_internals.LOCKED_TABLES.map((t) => "public." + t).join(", ")} TO ${ROLE}`);
    const plan = async (pool) => { const c = await pool.connect(); try { await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"); const m = await buildManifest(c); await c.query("COMMIT"); return m; } finally { c.release(); } };
    const manifest = await plan(owner);
    const founders = Number((await owner.query("SELECT count(*) AS n FROM v2_founders")).rows[0].n);
    assert.ok(manifest.awards.length > 0 && manifest.batchStatus === "DRY_RUN_ONLY" && founders === 2);
    const authorization = authFor(manifest, founders);
    assertCloneMatches(manifest, authorization);
    assert.throws(() => assertCloneMatches(manifest, { ...authorization, restore: { ...authorization.restore, expectedStateHashes: { ...manifest.stateHashes, capital: "0".repeat(64) } } }), (e) => e.code === "clone_mismatch");

    // ---- the audit as the least-privilege role, alone on the database
    await owner.end();
    const audit = async () => {
      const c = new Client({ connectionString: urlFor(SCRATCH, ROLE) }); await c.connect();
      try { const f = await collectServerFacts(c); const r = evaluateServerFacts(f, authorization, { localNowMs: f.serverMs, apiDateMs: f.serverMs }); return { f, codes: r.map((x) => x.code), messages: r.map((x) => x.message) }; } finally { await c.end(); }
    };
    const base = await audit();
    assert.deepEqual([...new Set(base.codes)].sort(), maintain ? ["not_hosted"] : ["not_hosted", "server_version_unsupported"], "only the hosted prerequisites fail: " + base.messages.join("; "));
    assert.equal(base.f.replicationRoleSettable, false); assert.equal(base.f.otherClients, 0); assert.equal(base.f.founders, 2);
    assert.ok(base.f.maxStoredMs <= base.f.serverMs);
    assert.ok(base.f.triggers.some((t) => t.tbl === "v2_xp_awards" && t.name === "v2_xp_award_source" && t.enabled === "O"));

    owner = new Pool({ connectionString: urlFor(SCRATCH), max: 4 });
    const asOwner = async (sql) => { await owner.query(sql); };
    const withOwnerIdle = async (fn) => { await owner.end(); try { return await fn(); } finally { owner = new Pool({ connectionString: urlFor(SCRATCH), max: 4 }); } };
    // another client on the database is detected
    const other = new Client({ connectionString: urlFor(SCRATCH) }); await other.connect();
    try { assert.ok((await audit()).codes.includes("application_connected")); } finally { await other.end(); }
    // forbidden privileges, a disabled trigger and future-dated evidence are each detected
    await asOwner(`GRANT UPDATE, TRUNCATE ON public.v2_capital_accounts TO ${ROLE}`);
    assert.ok((await withOwnerIdle(audit)).codes.includes("forbidden_privilege"));
    await asOwner(`REVOKE UPDATE, TRUNCATE ON public.v2_capital_accounts FROM ${ROLE}`);
    await asOwner("ALTER TABLE public.v2_xp_awards DISABLE TRIGGER v2_xp_awards_append_only");
    assert.ok((await withOwnerIdle(audit)).codes.includes("trigger_disabled"));
    await asOwner("ALTER TABLE public.v2_xp_awards ENABLE TRIGGER v2_xp_awards_append_only");
    await asOwner("BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.v2_founders SET last_seen_at = now() + interval '1 day' WHERE founder_id = (SELECT min(founder_id::text)::uuid FROM public.v2_founders); COMMIT");
    const future = await withOwnerIdle(audit);
    assert.ok(future.codes.includes("future_dated_evidence"));
    await asOwner("BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.v2_founders SET last_seen_at = now() - interval '1 day'; COMMIT");
    // a superuser connection is refused on role grounds and could bypass triggers
    const su = new Client({ connectionString: urlFor(SCRATCH) }); await su.connect();
    try { const f = await collectServerFacts(su); assert.equal(f.replicationRoleSettable, true); assert.ok(evaluateServerFacts(f, authorization, { localNowMs: f.serverMs, apiDateMs: f.serverMs }).some((r) => r.code === "role_too_privileged")); } finally { await su.end(); }

    // ---- the apply core as the least-privilege role: on 17+ it completes a drill; on 16 EXCLUSIVE locks need write privileges, so it fails closed.
    const m2 = await plan(owner);
    const rolePool = new Pool({ connectionString: urlFor(SCRATCH, ROLE), max: 2 });
    try {
      const c = await rolePool.connect();
      try {
        if (maintain) {
          // the least-privilege role itself completes the drill: locks, journal-guarded inserts, postconditions, then rollback
          const before = await independentState(owner);
          const drill = await applyUnderLocks(c, { manifest: m2, approvedDigest: m2.digest, drill: true });
          assert.equal(drill.committed, false); assert.equal(drill.inserted, m2.awards.length);
          checkRolledBack(before, await independentState(owner));
        } else await assert.rejects(() => applyUnderLocks(c, { manifest: m2, approvedDigest: m2.digest }), /permission denied/);
      } finally { c.release(); }
    } finally { await rolePool.end(); }
    assert.equal((await plan(owner)).digest, m2.digest, "nothing changed");
    // Drill (owner connection stands in for a PostgreSQL 17 MAINTAIN grant): postconditions hold, then everything rolls back,
    // verified on a fresh connection.
    const before = await independentState(owner);
    const drill = await (async () => { const c = await owner.connect(); try { return await applyUnderLocks(c, { manifest: m2, approvedDigest: m2.digest, drill: true }); } finally { c.release(); } })();
    assert.equal(drill.committed, false); assert.equal(drill.inserted, m2.awards.length);
    checkRolledBack(before, await independentState(owner));
    // an injected failure mid-batch rolls back too
    await assert.rejects(async () => { const c = await owner.connect(); try { await applyUnderLocks(c, { manifest: m2, approvedDigest: m2.digest, hooks: { afterInsert: (n) => { if (n === 2) throw new Error("injected"); } } }); } finally { c.release(); } }, /injected/);
    checkRolledBack(before, await independentState(owner));
    // the local procedure accepts the same manifest (rolled back at commit): the two cores agree
    await assert.rejects(() => applyManifest(owner, { manifest: m2, approvedDigest: m2.digest, hooks: { beforeCommit: () => { throw new Error("stop before commit"); } } }), /stop before commit/);
    checkRolledBack(before, await independentState(owner));
    // the real apply, independently verified; a rerun of the same manifest is stale
    const receipt = await (async () => { const c = await owner.connect(); try { return await applyUnderLocks(c, { manifest: m2, approvedDigest: m2.digest }); } finally { c.release(); } })();
    assert.equal(receipt.committed, true);
    const after = await independentState(owner);
    checkApplied(m2, receipt, after);
    assert.throws(() => checkApplied(m2, { ...receipt, journalBefore: receipt.journalBefore + 1 }, after), (e) => e.code === "verification_failed");
    await assert.rejects(async () => { const c = await owner.connect(); try { await applyUnderLocks(c, { manifest: m2, approvedDigest: m2.digest }); } finally { c.release(); } }, (e) => e.code === "stale_manifest");
    assert.equal(after.issues, 0); assert.equal(after.pendingAwards, 0);
  } finally {
    await owner.end().catch(() => {});
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
    await admin.query(`DROP ROLE IF EXISTS ${ROLE}`);
    await admin.end();
  }
});
