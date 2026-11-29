#!/usr/bin/env node
// Sprint 02-A — OPERATOR-ONLY HOSTED (Neon) XP reconciliation REHEARSAL on a dedicated, restored, isolated copy.
//
// DISTINCT from the local-only rehearsal (scripts/xp-reconciliation-rehearsal.mjs), which is NOT changed and still refuses
// every hosted server. This procedure has its own acknowledgement, its own URL variable, and it refuses unless EVERY
// prerequisite is verified at run time; it never assumes one:
//   * a private, digest-bound authorization (0600) naming the Neon project, branch, parent branch, endpoint, database,
//     role, restore source and expected restored-state hashes, with an approval reference and a short validity window;
//   * the Neon API (GET only) confirms the project, a NON-default branch that is not main, Preview or the recovery branch,
//     its lineage (parent), its endpoint, the database on it (not inherited from the parent) and a role that does not own it;
//   * the server is hosted, is the named database and role, the role holds no superuser, replication, RLS-bypass, role
//     creation, database creation, privileged membership, ownership, UPDATE, DELETE, TRUNCATE, TRIGGER or REFERENCES and
//     cannot switch session_replication_role; every user trigger is enabled; no other client is connected;
//   * clocks agree (local, server and Neon API within 5 s); no stored timestamp and no approval is future-dated;
//   * the restored state equals the restore source's recorded hashes and holds non-empty game data;
//   * an apply needs a rollback-drill receipt for the SAME digest, and every result is re-verified on a fresh connection.
// It never moves capital, never mutates Neon (no branch, role, endpoint or setting is created or changed), and prints
// only counts, ordinals, hashes and digests. NOT RUN against any hosted database in Sprint 02 (no authorization exists).
//
//   GWAP_XP_HOSTED_REHEARSAL=isolated-neon-restore-rehearsal-only GWAP_HOSTED_REHEARSAL_DATABASE_URL=postgresql://<role>@ep-...neon.tech/<db>?sslmode=verify-full \
//     node scripts/xp-reconciliation-hosted-rehearsal.mjs preflight      --authorization private/auth.json
//     node scripts/xp-reconciliation-hosted-rehearsal.mjs plan           --authorization private/auth.json --manifest private/manifest.json
//     node scripts/xp-reconciliation-hosted-rehearsal.mjs rollback-drill --authorization private/auth.json --manifest private/manifest.json --approve <sha256> --receipt private/rollback.json
//     node scripts/xp-reconciliation-hosted-rehearsal.mjs apply          --authorization private/auth.json --manifest private/manifest.json --approve <sha256> --rollback-receipt private/rollback.json --receipt private/apply.json
//     node scripts/xp-reconciliation-hosted-rehearsal.mjs verify         --authorization private/auth.json --manifest private/manifest.json --receipt private/apply.json
import { createHash } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { buildManifest, manifestDigest, redactedSummary, MANIFEST_CONTRACT, REHEARSAL_ACK, _internals } from "./xp-reconciliation-rehearsal.mjs";

export const HOSTED_ACK = "isolated-neon-restore-rehearsal-only";
export const AUTHORIZATION_CONTRACT = "oc-s02-a-hosted-rehearsal-authorization";
export const NEON_PROJECT_ID = "square-mode-74279855";
/** main, the Telegram Mini App Preview branch and the prior recovery branch: never a rehearsal target. */
export const PROTECTED_BRANCH_IDS = Object.freeze(["br-red-star-bc7lzrr0", "br-billowing-sea-bcx8nhn7", "br-damp-scene-bc9ep85r"]);
export const MAX_CLOCK_SKEW_MS = 5000;
export const MAX_AUTHORIZATION_WINDOW_MS = 72 * 3_600_000;
const NEON_API = "https://console.neon.tech/api/v2";
const NEON_HOST = /^(ep-[a-z]+-[a-z]+-[a-z0-9]+)(-pooler)?\.[a-z0-9.-]+\.neon\.tech$/;
const DATABASE_NAME = /^gwap[a-z0-9_]*(rehearsal|restore)[a-z0-9_]*$/;
const HASH = /^[0-9a-f]{64}$/;
const APPROVAL_REF = /^https:\/\/github\.com\/gwapupward-hub\/GWAPOHOLICS\/issues\/[1-9][0-9]*$/;
const { LOCKED_TABLES, HASH_GROUPS, KIND_ORDER } = _internals;
const AMOUNT = { v1_quest_first_completion: 75, v1_graduation: 400, v2_first_business_opened: 200, v2_first_positive_cashflow_cycle: 100 };
const QUESTS = new Set(["streaming-pivot", "brand-backlash", "supply-shock", "founder-runway", "inflation-trap"]);
const JOURNAL_TRIGGERS = ["v2_xp_award_source", "v2_xp_awards_append_only"];
const PRIVILEGED_ROLES = ["neon_superuser", "pg_write_all_data", "pg_database_owner", "pg_execute_server_program", "pg_write_server_files", "pg_read_server_files", "pg_signal_backend", "pg_create_subscription"];
const FORBIDDEN_PRIVILEGES = ["UPDATE", "DELETE", "TRUNCATE", "TRIGGER", "REFERENCES"];

export class HostedRehearsalRefused extends Error { constructor(code, message) { super(message); this.code = code; } }
const refuse = (code, message) => { throw new HostedRehearsalRefused(code, message); };
const canonical = (v) => (Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v));
export const authorizationDigest = (a) => createHash("sha256").update(canonical({ ...a, digest: undefined })).digest("hex");
const parseTime = (s) => (typeof s === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(s) ? Date.parse(s) : NaN);

// ------------------------------------------------------------------------------------------------ 1. static gates
/** Authorization shape and self-consistency. Times are checked later against the verified clocks. */
export function validateAuthorization(a) {
  if (!a || a.contract !== AUTHORIZATION_CONTRACT || a.version !== 1) refuse("invalid_authorization", "Not a hosted rehearsal authorization");
  if (authorizationDigest(a) !== a.digest) refuse("authorization_tampered", "The authorization does not match its own digest");
  if (a.projectId !== NEON_PROJECT_ID) refuse("wrong_project", "The authorization names another Neon project");
  for (const k of ["branchId", "parentBranchId"]) if (!/^br-[a-z]+-[a-z]+-[a-z0-9]+$/.test(a[k] ?? "")) refuse("invalid_authorization", `Malformed ${k}`);
  if (PROTECTED_BRANCH_IDS.includes(a.branchId)) refuse("protected_branch_refused", "main, Preview and the recovery branch are never rehearsal targets");
  if (!/^ep-[a-z]+-[a-z]+-[a-z0-9]+$/.test(a.endpointId ?? "")) refuse("invalid_authorization", "Malformed endpointId");
  if (!DATABASE_NAME.test(a.databaseName ?? "") || a.databaseName === "neondb") refuse("database_name_refused", "The database must be a dedicated rehearsal or restore copy");
  if (!/^gwap_[a-z0-9_]*rehearsal[a-z0-9_]*$/.test(a.roleName ?? "")) refuse("role_name_refused", "The role must be a dedicated rehearsal role");
  const r = a.restore ?? {};
  if (r.sourceKind !== "b2-public-dump" || !HASH.test(r.dumpSha256 ?? "") || !Number.isSafeInteger(r.expectedFounders) || r.expectedFounders < 1) refuse("invalid_restore_source", "The restore source must be a hashed public-schema dump with non-empty game data");
  const groups = Object.keys(HASH_GROUPS);
  if (!r.expectedStateHashes || Object.keys(r.expectedStateHashes).sort().join() !== groups.slice().sort().join() || !groups.every((g) => HASH.test(r.expectedStateHashes[g]))) refuse("invalid_restore_source", "Expected restored-state hashes must cover every hash group");
  const p = a.approval ?? {};
  if (!APPROVAL_REF.test(p.reference ?? "")) refuse("invalid_approval", "The approval must reference a repository issue");
  const [at, until] = [parseTime(p.approvedAt), parseTime(p.notAfter)];
  if (!Number.isFinite(at) || !Number.isFinite(until) || until <= at || until - at > MAX_AUTHORIZATION_WINDOW_MS) refuse("invalid_approval", "The approval window must be a valid UTC interval of at most 72 hours");
  return a;
}

/** Environment and URL gates; any failure refuses before a connection is made. */
export function assertHostedTarget({ env = process.env, connectionString, authorization }) {
  if (env.GWAP_XP_HOSTED_REHEARSAL !== HOSTED_ACK) refuse("ack_required", "Hosted rehearsal acknowledgement missing or malformed");
  if (env.GWAP_XP_RECONCILIATION_REHEARSAL !== undefined || env.GWAP_REHEARSAL_DATABASE_URL !== undefined) refuse("mixed_mode_refused", "The local rehearsal variables must not be set for a hosted rehearsal");
  if (env.VERCEL || env.VERCEL_ENV || env.NODE_ENV === "production") refuse("hosted_runtime_refused", "Never from a deployed runtime");
  if (env.CI || env.GITHUB_ACTIONS) refuse("automation_refused", "Operator-run only; never from CI or a workflow");
  validateAuthorization(authorization);
  let url;
  try { url = new URL(connectionString); } catch { refuse("invalid_target", "Invalid hosted rehearsal database URL"); }
  if (!/^postgres(ql)?:$/.test(url.protocol)) refuse("invalid_target", "Not a PostgreSQL URL");
  const m = NEON_HOST.exec(url.hostname);
  if (!m) refuse("not_neon_endpoint", "The host is not a Neon compute endpoint");
  if (m[2]) refuse("pooler_refused", "Use the direct endpoint so the endpoint identity is unambiguous");
  if (m[1] !== authorization.endpointId) refuse("endpoint_mismatch", "The URL endpoint is not the authorized endpoint");
  if (url.searchParams.get("sslmode") !== "verify-full") refuse("tls_required", "sslmode=verify-full is required");
  if (decodeURIComponent(url.pathname.replace(/^\//, "")) !== authorization.databaseName) refuse("database_mismatch", "The URL database is not the authorized database");
  if (decodeURIComponent(url.username) !== authorization.roleName) refuse("role_mismatch", "The URL role is not the authorized role");
  return { endpointId: m[1] };
}

// ------------------------------------------------------------------------------------------------ 2. Neon identity (GET only)
/** The only Neon API client this procedure has: GET requests, nothing else. Credentials come from the proxy or NEON_API_KEY. */
export function neonGet({ fetchImpl = fetch, apiKey = process.env.NEON_API_KEY } = {}) {
  return async (path) => {
    if (!/^\/projects\/[a-z0-9-]+(\/[a-z0-9_-]+)*$/.test(path)) refuse("invalid_api_path", "Unexpected Neon API path");
    const res = await fetchImpl(NEON_API + path, { method: "GET", headers: { Accept: "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) } });
    if (!res.ok) refuse("neon_api_unverified", `Neon API GET failed (${res.status})`);
    return { body: await res.json(), dateMs: Date.parse(res.headers.get("date") ?? "") };
  };
}

export async function verifyNeonIdentity(authorization, get) {
  const p = `/projects/${authorization.projectId}`;
  const project = await get(p);
  if (project.body?.project?.id !== NEON_PROJECT_ID) refuse("wrong_project", "The Neon API did not confirm the project");
  const branch = (await get(`${p}/branches/${authorization.branchId}`)).body?.branch;
  if (!branch || branch.id !== authorization.branchId) refuse("branch_unverified", "The Neon API did not confirm the branch");
  if (branch.default || branch.primary || PROTECTED_BRANCH_IDS.includes(branch.id)) refuse("protected_branch_refused", "The branch is a default or protected branch");
  if (branch.parent_id !== authorization.parentBranchId) refuse("lineage_mismatch", "The branch's parent is not the authorized parent");
  const endpoints = (await get(`${p}/endpoints`)).body?.endpoints ?? [];
  const ep = endpoints.find((e) => e.id === authorization.endpointId);
  if (!ep || ep.branch_id !== authorization.branchId || ep.type !== "read_write") refuse("endpoint_unverified", "The endpoint is not the branch's read-write endpoint");
  if (endpoints.some((e) => e.id === authorization.endpointId && PROTECTED_BRANCH_IDS.includes(e.branch_id))) refuse("application_endpoint_refused", "The endpoint serves a protected branch");
  const dbs = (await get(`${p}/branches/${authorization.branchId}/databases`)).body?.databases ?? [];
  const db = dbs.find((d) => d.name === authorization.databaseName);
  if (!db) refuse("database_unverified", "The database does not exist on the branch");
  if (db.owner_name === authorization.roleName) refuse("role_owns_database", "The rehearsal role must not own the database");
  const parentDbs = (await get(`${p}/branches/${authorization.parentBranchId}/databases`)).body?.databases ?? [];
  if (parentDbs.some((d) => d.name === authorization.databaseName)) refuse("inherited_database_refused", "The database exists on the parent: it may hold inherited data, not the restore");
  const roles = (await get(`${p}/branches/${authorization.branchId}/roles`)).body?.roles ?? [];
  if (!roles.some((r) => r.name === authorization.roleName)) refuse("role_unverified", "The role does not exist on the branch");
  return { apiDateMs: project.dateMs, branchCreatedAt: branch.created_at ?? null };
}

// ------------------------------------------------------------------------------------------------ 3. server facts (read-only)
export async function collectServerFacts(client) {
  const { rows: [s] } = await client.query(`SELECT current_database() AS db, current_user AS usr, current_setting('server_version_num')::int AS ver,
      (SELECT count(*)::int FROM pg_settings WHERE name LIKE 'neon.%') AS neon_settings,
      r.rolsuper, r.rolreplication, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb,
      (SELECT coalesce(array_agg(b.rolname::text ORDER BY b.rolname), '{}'::text[]) FROM pg_roles b WHERE b.rolname <> current_user AND pg_has_role(current_user, b.oid, 'MEMBER')
         AND (b.rolsuper OR b.rolreplication OR b.rolbypassrls OR b.rolcreaterole OR b.rolname = ANY($1::text[]))) AS privileged_memberships,
      (SELECT d.datdba = r.oid FROM pg_database d WHERE d.datname = current_database()) AS owns_database,
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND usesysid IS NOT NULL
         AND (backend_type = 'client backend' OR backend_type IS NULL)) AS other_clients, -- another role's backend_type is hidden: counted (fail closed)
      (floor(extract(epoch FROM clock_timestamp()) * 1000))::bigint AS server_ms
    FROM pg_roles r WHERE r.rolname = current_user`, [PRIVILEGED_ROLES]);
  const privs = [...FORBIDDEN_PRIVILEGES, "SELECT", "INSERT", ...(s.ver >= 170000 ? ["MAINTAIN"] : [])];
  const tables = [];
  for (const t of LOCKED_TABLES) {
    const cols = privs.map((p, i) => `has_table_privilege(current_user, $1::regclass, '${p}') AS p${i}`).join(", ");
    const { rows: [x] } = await client.query(`SELECT (SELECT relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user) FROM pg_class WHERE oid = $1::regclass) AS owner, ${cols}`, [`public.${t}`]);
    tables.push({ table: t, owner: x.owner, privileges: Object.fromEntries(privs.map((p, i) => [p, x[`p${i}`]])) });
  }
  const triggers = (await client.query(`SELECT c.relname AS tbl, t.tgname AS name, t.tgenabled AS enabled FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace ORDER BY 1, 2`)).rows;
  // Can this role disable triggers for its session? It must not be able to.
  let replicationRoleSettable = false;
  await client.query("BEGIN");
  try { await client.query("SET LOCAL session_replication_role = replica"); replicationRoleSettable = true; } catch { /* expected */ } finally { await client.query("ROLLBACK"); }
  // The newest stored timestamp in every public table (aggregate only): no evidence may postdate the database clock.
  const tsCols = (await client.query(`SELECT c.table_name, c.column_name FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.data_type IN ('timestamp with time zone', 'timestamp without time zone', 'date') ORDER BY 1, 2`)).rows;
  let maxStoredMs = null;
  for (const { table_name: t, column_name: c } of tsCols) {
    if (!/^[a-z0-9_]+$/.test(t) || !/^[a-z0-9_]+$/.test(c)) refuse("unexpected_schema", "Unexpected identifier");
    const v = (await client.query(`SELECT (floor(extract(epoch FROM max("${c}")) * 1000))::bigint AS m FROM public."${t}"`)).rows[0].m;
    if (v !== null && (maxStoredMs === null || Number(v) > maxStoredMs)) maxStoredMs = Number(v);
  }
  const founders = Number((await client.query("SELECT count(*) AS n FROM public.v2_founders")).rows[0].n);
  return { database: s.db, role: s.usr, serverVersionNum: s.ver, hostedSettings: s.neon_settings, role_flags: { superuser: s.rolsuper, replication: s.rolreplication, bypassRls: s.rolbypassrls, createRole: s.rolcreaterole, createDb: s.rolcreatedb },
    privilegedMemberships: s.privileged_memberships, ownsDatabase: s.owns_database, otherClients: s.other_clients, serverMs: Number(s.server_ms), tables, triggers, replicationRoleSettable, maxStoredMs, founders };
}

/** Pure: every refusal the facts imply (empty means every prerequisite held). */
export function evaluateServerFacts(f, authorization, { localNowMs, apiDateMs }) {
  const out = [];
  const no = (code, message) => out.push({ code, message });
  if (f.serverVersionNum < 170000) no("server_version_unsupported", "PostgreSQL 17+ is required (MAINTAIN lets the role lock tables without write privileges)");
  if (!(f.hostedSettings > 0)) no("not_hosted", "The server is not a Neon compute");
  if (f.database !== authorization.databaseName) no("database_mismatch", "Connected to another database");
  if (f.role !== authorization.roleName) no("role_mismatch", "Connected as another role");
  for (const [k, v] of Object.entries(f.role_flags)) if (v) no("role_too_privileged", `The role has ${k}`);
  if (!Array.isArray(f.privilegedMemberships) || f.privilegedMemberships.length) no("role_too_privileged", "The role is a member of a privileged role");
  if (f.ownsDatabase) no("role_owns_database", "The role owns the database");
  for (const t of f.tables) {
    if (t.owner) no("role_owns_table", `The role owns ${t.table}`);
    for (const p of FORBIDDEN_PRIVILEGES) if (t.privileges[p]) no("forbidden_privilege", `${p} on ${t.table}`);
    if (!t.privileges.SELECT) no("missing_privilege", `SELECT on ${t.table}`);
    if (t.privileges.INSERT !== (t.table === "v2_xp_awards")) no(t.privileges.INSERT ? "forbidden_privilege" : "missing_privilege", `INSERT on ${t.table}`);
    if (f.serverVersionNum >= 170000 && !t.privileges.MAINTAIN) no("missing_privilege", `MAINTAIN on ${t.table} (needed to lock it)`);
  }
  for (const t of f.triggers) if (t.enabled !== "O" && t.enabled !== "A") no("trigger_disabled", `${t.tbl}.${t.name} is not enabled`);
  for (const name of JOURNAL_TRIGGERS) if (!f.triggers.some((t) => t.tbl === "v2_xp_awards" && t.name === name)) no("trigger_missing", `v2_xp_awards.${name}`);
  if (f.replicationRoleSettable) no("trigger_bypass_possible", "The role can set session_replication_role");
  if (f.otherClients !== 0) no("application_connected", "Another client is connected to the rehearsal database");
  if (!Number.isFinite(apiDateMs) || Math.abs(apiDateMs - localNowMs) > MAX_CLOCK_SKEW_MS) no("clock_skew", "Local clock and Neon API disagree (or the API time is unverified)");
  if (Math.abs(f.serverMs - localNowMs) > MAX_CLOCK_SKEW_MS) no("clock_skew", "Local clock and database clock disagree");
  const approvedAt = parseTime(authorization.approval.approvedAt), notAfter = parseTime(authorization.approval.notAfter);
  if (approvedAt > f.serverMs) no("future_dated_authorization", "The approval is dated in the future");
  if (notAfter <= f.serverMs) no("authorization_expired", "The approval window has closed");
  if (f.maxStoredMs !== null && f.maxStoredMs > f.serverMs) no("future_dated_evidence", "Stored evidence is dated after the database clock");
  if (f.founders < 1 || f.founders !== authorization.restore.expectedFounders) no("restore_unverified", "Founder count is empty or differs from the restore source");
  return out;
}

/** Full preflight on `client` (outside any transaction). Throws on the first refusal list that is not empty. */
export async function preflight(client, authorization, { get, now = Date.now }) {
  const neon = await verifyNeonIdentity(authorization, get);
  const facts = await collectServerFacts(client);
  const refusals = evaluateServerFacts(facts, authorization, { localNowMs: now(), apiDateMs: neon.apiDateMs });
  if (refusals.length) { const e = new HostedRehearsalRefused(refusals[0].code, refusals.map((r) => r.code).join(",")); e.refusals = refusals; throw e; }
  return { facts, neon };
}

// ------------------------------------------------------------------------------------------------ 4. manifest-bound apply
function validateManifest(manifest, approvedDigest) {
  if (!manifest || manifest.contract !== MANIFEST_CONTRACT) refuse("invalid_manifest", "Not an XP reconciliation manifest");
  if (manifestDigest(manifest) !== manifest.digest) refuse("manifest_tampered", "The manifest does not match its own digest");
  if (approvedDigest !== manifest.digest) refuse("approval_mismatch", "The approved digest does not match this manifest");
  if (manifest.batchStatus !== "DRY_RUN_ONLY") refuse("batch_blocked", "The batch has unresolved exceptions; nothing may be applied");
  for (const a of manifest.awards) {
    if (!a.kind || AMOUNT[a.kind] !== a.amountXp || a.sourceCount !== 1) refuse("invalid_manifest", "A candidate award is not one of the approved awards");
    if (a.kind === KIND_ORDER[0] && !QUESTS.has(a.awardKey.slice(6))) refuse("invalid_manifest", "Unknown quest");
  }
  for (const f of manifest.founders) if (f.capitalDeltaG !== 0 || f.beforeG !== f.afterG) refuse("invalid_manifest", "A manifest may never move capital");
}
export function assertCloneMatches(manifest, authorization) {
  for (const g of Object.keys(HASH_GROUPS)) if (manifest.stateHashes[g] !== authorization.restore.expectedStateHashes[g]) refuse("clone_mismatch", `Restored state differs from the restore source: ${g}`);
  if (manifest.database !== authorization.databaseName) refuse("database_mismatch", "The manifest was planned on another database");
}

/**
 * Same order as the local apply: founder advisory locks, EXCLUSIVE table locks, recompute the manifest under the locks and
 * require the approved digest, insert through the journal's own guards, check every postcondition, commit. `drill` rolls
 * the whole transaction back after the postconditions instead of committing.
 */
export async function applyUnderLocks(client, { manifest, approvedDigest, drill = false, hooks = {} }) {
  validateManifest(manifest, approvedDigest);
  await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  try {
    await client.query("SET LOCAL lock_timeout = '15s'");
    await client.query("SET LOCAL statement_timeout = '120s'");
    const uids = (await client.query(`SELECT a.telegram_user_id::text AS uid FROM public.v2_founder_telegram_accounts a WHERE a.founder_id = ANY($1::uuid[]) ORDER BY a.telegram_user_id`,
      [manifest.founders.map((f) => f.founderId)])).rows.map((r) => r.uid);
    for (const uid of uids) await client.query("SELECT pg_advisory_xact_lock(hashtextextended('gwap:v2:founder:' || $1::text, 0))", [uid]);
    await client.query(`LOCK TABLE ${LOCKED_TABLES.map((t) => "public." + t).join(", ")} IN EXCLUSIVE MODE`);
    const live = await buildManifest(client);
    if (live.digest !== approvedDigest) refuse("stale_manifest", "The database no longer matches the approved manifest");
    const journalBefore = Number((await client.query("SELECT count(*) AS n FROM public.v2_xp_awards")).rows[0].n);
    let inserted = 0;
    for (const a of manifest.awards) {
      const quest = a.kind === KIND_ORDER[0], graduation = a.kind === KIND_ORDER[1];
      await client.query(`INSERT INTO public.v2_xp_awards (founder_id, award_key, kind, quest_id, policy_version, amount_xp, quest_run_id, quest_case_id,
          graduation_run_id, milestone_key, evidence_at, awarded_at)
        VALUES ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, $10::timestamptz, GREATEST(transaction_timestamp(), $10::timestamptz))`,
        [a.founderId, a.awardKey, a.kind, quest ? a.awardKey.slice(6) : null, a.amountXp, quest ? a.sourceId : null, quest ? a.awardKey.slice(6) : null,
          graduation ? a.sourceId : null, quest || graduation ? null : a.awardKey, a.evidenceAt]);
      inserted += 1;
      if (hooks.afterInsert) await hooks.afterInsert(inserted);
    }
    const after = await buildManifest(client);
    const n = async (v) => Number((await client.query(`SELECT count(*) AS n FROM public.${v}`)).rows[0].n);
    const [issues, pending, journalAfter] = [await n("v2_xp_reconciliation_issues"), await n("v2_xp_pending_entitlements"), await n("v2_xp_awards")];
    if (issues !== 0 || pending !== 0 || after.awards.length !== 0 || after.batchStatus !== "DRY_RUN_ONLY") refuse("postcondition_failed", "Reconciliation did not reach zero pending and zero issues");
    if (journalAfter !== journalBefore + manifest.awards.length) refuse("postcondition_failed", "Unexpected journal row count");
    for (const g of Object.keys(HASH_GROUPS)) if (g !== "journal" && after.stateHashes[g] !== manifest.stateHashes[g]) refuse("postcondition_failed", `Non-journal state changed: ${g}`);
    const expected = new Map(manifest.founders.map((f) => [f.founderId, f.afterXp]));
    for (const f of after.founders) if (expected.get(f.founderId) !== f.beforeXp) refuse("postcondition_failed", "A founder total differs from the approved manifest");
    const result = { approvedDigest, inserted, journalBefore, journalAfter, stateHashesBefore: manifest.stateHashes, stateHashesAfter: after.stateHashes, postDigest: after.digest };
    if (drill) { await client.query("ROLLBACK"); return { ...result, committed: false }; }
    if (hooks.beforeCommit) await hooks.beforeCommit();
    await client.query("COMMIT");
    return { ...result, committed: true };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

/** Independent verification on a FRESH connection: never the connection that did the work. */
export async function independentState(pool) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const m = await buildManifest(c);
    const journal = Number((await c.query("SELECT count(*) AS n FROM public.v2_xp_awards")).rows[0].n);
    const issues = Number((await c.query("SELECT count(*) AS n FROM public.v2_xp_reconciliation_issues")).rows[0].n);
    await c.query("COMMIT");
    return { digest: m.digest, stateHashes: m.stateHashes, pendingAwards: m.awards.length, batchStatus: m.batchStatus, journal, issues };
  } finally { c.release(); }
}
export function checkRolledBack(before, after) {
  for (const g of Object.keys(HASH_GROUPS)) if (after.stateHashes[g] !== before.stateHashes[g]) refuse("rollback_unverified", `State changed after the rollback drill: ${g}`);
  if (after.digest !== before.digest) refuse("rollback_unverified", "The manifest changed after the rollback drill");
}
export function checkApplied(manifest, receipt, after) {
  if (after.pendingAwards !== 0 || after.issues !== 0 || after.batchStatus !== "DRY_RUN_ONLY") refuse("verification_failed", "Pending awards or issues remain");
  if (after.journal !== receipt.journalBefore + manifest.awards.length) refuse("verification_failed", "Journal row count differs");
  for (const g of Object.keys(HASH_GROUPS)) if (g !== "journal" && after.stateHashes[g] !== manifest.stateHashes[g]) refuse("verification_failed", `Non-journal state changed: ${g}`);
  if (after.stateHashes.journal !== receipt.stateHashesAfter.journal) refuse("verification_failed", "Journal differs from the applied receipt");
}
export function validateRollbackReceipt(r, { approvedDigest, authorization }) {
  if (!r || r.contract !== "oc-s02-a-hosted-rollback-drill" || r.approvedDigest !== approvedDigest || r.authorizationDigest !== authorization.digest || r.rolledBackVerified !== true)
    refuse("rollback_drill_required", "Apply needs a verified rollback drill for this manifest and this authorization");
}

// ------------------------------------------------------------------------------------------------ CLI
async function readPrivate(file) {
  const s = await stat(file);
  if ((s.mode & 0o077) !== 0) refuse("private_file_exposed", "Private operator files must be mode 0600");
  return JSON.parse(await readFile(file, "utf8"));
}
const writePrivate = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });

async function main(argv) {
  const [mode, ...rest] = argv;
  const opt = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };
  if (!opt("--authorization")) refuse("usage", "--authorization <private file> is required");
  const authorization = await readPrivate(opt("--authorization"));
  const connectionString = process.env.GWAP_HOSTED_REHEARSAL_DATABASE_URL;
  assertHostedTarget({ connectionString, authorization });
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString, max: 2 }), get = neonGet();
  const withClient = async (fn) => { const c = await pool.connect(); try { return await fn(c); } finally { c.release(); } };
  const approved = () => { const d = opt("--approve"); if (!/^[0-9a-f]{64}$/.test(d ?? "")) refuse("usage", "--approve <sha256> is required"); return d; };
  try {
    const pre = await withClient((c) => preflight(c, authorization, { get }));
    const base = { mode, authorizationDigest: authorization.digest, founders: pre.facts.founders, serverVersionNum: pre.facts.serverVersionNum, triggers: pre.facts.triggers.length, preflight: "passed" };
    if (mode === "preflight") { console.log(JSON.stringify(base)); return 0; }
    if (mode === "plan") {
      if (!opt("--manifest")) refuse("usage", "plan needs --manifest <private file>");
      const manifest = await withClient(async (c) => { await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"); try { return await buildManifest(c); } finally { await c.query("COMMIT"); } });
      assertCloneMatches(manifest, authorization);
      await writePrivate(opt("--manifest"), manifest);
      console.log(JSON.stringify({ ...base, digest: manifest.digest, cloneVerified: true, ...redactedSummary(manifest) }));
      return manifest.batchStatus === "DRY_RUN_ONLY" ? 0 : 4;
    }
    const manifest = await readPrivate(opt("--manifest") ?? refuse("usage", "--manifest <private file> is required"));
    assertCloneMatches(manifest, authorization);
    if (mode === "rollback-drill") {
      const approvedDigest = approved(), before = await independentState(pool);
      const drill = await withClient((c) => applyUnderLocks(c, { manifest, approvedDigest, drill: true }));
      const after = await independentState(pool);
      checkRolledBack(before, after);
      const receipt = { contract: "oc-s02-a-hosted-rollback-drill", version: 1, approvedDigest, authorizationDigest: authorization.digest, wouldInsert: drill.inserted, rolledBackVerified: true, stateHashes: after.stateHashes };
      if (opt("--receipt")) await writePrivate(opt("--receipt"), receipt);
      console.log(JSON.stringify({ ...base, approvedDigest, wouldInsert: drill.inserted, rolledBackVerified: true }));
      return 0;
    }
    if (mode === "apply") {
      const approvedDigest = approved();
      validateRollbackReceipt(await readPrivate(opt("--rollback-receipt") ?? refuse("rollback_drill_required", "--rollback-receipt is required")), { approvedDigest, authorization });
      const receipt = await withClient((c) => applyUnderLocks(c, { manifest, approvedDigest }));
      checkApplied(manifest, receipt, await independentState(pool));
      const out = { contract: "oc-s02-a-hosted-apply-receipt", version: 1, authorizationDigest: authorization.digest, independentlyVerified: true, ...receipt };
      if (opt("--receipt")) await writePrivate(opt("--receipt"), out);
      console.log(JSON.stringify({ ...base, approvedDigest, inserted: receipt.inserted, independentlyVerified: true }));
      return 0;
    }
    if (mode === "verify") {
      const receipt = await readPrivate(opt("--receipt") ?? refuse("usage", "--receipt <apply receipt> is required"));
      checkApplied(manifest, receipt, await independentState(pool));
      console.log(JSON.stringify({ ...base, verified: true }));
      return 0;
    }
    refuse("usage", "mode must be preflight, plan, rollback-drill, apply or verify");
  } finally { await pool.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
    const refused = error instanceof HostedRehearsalRefused;
    console.error(JSON.stringify({ refused: refused ? error.code : "error", refusals: refused ? (error.refusals ?? []).map((r) => r.code) : undefined, message: refused ? error.message : "Hosted rehearsal failed; any transaction was rolled back" }));
    process.exitCode = refused ? 3 : 1;
  });
}
export const _hostedInternals = { REHEARSAL_ACK, PRIVILEGED_ROLES, FORBIDDEN_PRIVILEGES, JOURNAL_TRIGGERS };
