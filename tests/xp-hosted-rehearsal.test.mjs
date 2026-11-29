// Sprint 02-A: the hosted rehearsal procedure's gates (pure; no network, no database) and the local guard's invariance.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  assertHostedTarget, authorizationDigest, evaluateServerFacts, HOSTED_ACK, HostedRehearsalRefused, neonGet, NEON_PROJECT_ID, PROTECTED_BRANCH_IDS,
  validateAuthorization, validateRollbackReceipt, verifyNeonIdentity, AUTHORIZATION_CONTRACT, MAX_CLOCK_SKEW_MS
} from "../scripts/xp-reconciliation-hosted-rehearsal.mjs";
import { assertRehearsalTarget, REHEARSAL_ACK, RehearsalRefused, _internals } from "../scripts/xp-reconciliation-rehearsal.mjs";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const H = "a".repeat(64);
const iso = (ms) => new Date(ms).toISOString();
function auth(over = {}) {
  const a = { contract: AUTHORIZATION_CONTRACT, version: 1, projectId: NEON_PROJECT_ID, branchId: "br-quiet-river-a1b2c3d4", parentBranchId: "br-red-star-bc7lzrr0",
    endpointId: "ep-calm-lake-a1b2c3d4", databaseName: "gwap_g0_restore_rehearsal", roleName: "gwap_xp_rehearsal",
    restore: { sourceKind: "b2-public-dump", dumpSha256: H, expectedFounders: 2, expectedStateHashes: Object.fromEntries(Object.keys(_internals.HASH_GROUPS).map((g) => [g, H])) },
    approval: { reference: "https://github.com/gwapupward-hub/GWAPOHOLICS/issues/30", approvedAt: iso(NOW - 3_600_000), notAfter: iso(NOW + 3_600_000) }, ...over };
  return { ...a, digest: authorizationDigest(a) };
}
const URL_OK = (a) => `postgresql://${a.roleName}@${a.endpointId}.c-2.us-east-2.aws.neon.tech/${a.databaseName}?sslmode=verify-full`;
const ENV = { GWAP_XP_HOSTED_REHEARSAL: HOSTED_ACK };
const refusedWith = (code, fn) => assert.throws(fn, (e) => e instanceof HostedRehearsalRefused && e.code === code, code);

test("S02-A the local-only rehearsal guard is byte-identical to Sprint 01 and still refuses every hosted target", async () => {
  const src = await readFile(new URL("../scripts/xp-reconciliation-rehearsal.mjs", import.meta.url));
  assert.equal(createHash("sha256").update(src).digest("hex"), "bae159d4aa9f9a2d61390edd5841e7bf0c1fb197e2fdcdeb464edbf7d9ee96b5");
  const a = auth();
  for (const env of [{ GWAP_XP_RECONCILIATION_REHEARSAL: REHEARSAL_ACK }, { GWAP_XP_RECONCILIATION_REHEARSAL: HOSTED_ACK }]) {
    assert.throws(() => assertRehearsalTarget({ env, connectionString: URL_OK(a) }), (e) => e instanceof RehearsalRefused && ["non_loopback_refused", "ack_required"].includes(e.code));
  }
  assert.notEqual(HOSTED_ACK, REHEARSAL_ACK);
});

test("S02-A authorization: digest-bound, project-pinned, protected branches refused, restore hashes and a short approval window required", () => {
  assert.equal(validateAuthorization(auth()).projectId, NEON_PROJECT_ID);
  const tampered = { ...auth(), roleName: "gwap_other_rehearsal" };
  refusedWith("authorization_tampered", () => validateAuthorization(tampered));
  refusedWith("wrong_project", () => validateAuthorization(auth({ projectId: "other-project-1" })));
  for (const b of PROTECTED_BRANCH_IDS) refusedWith("protected_branch_refused", () => validateAuthorization(auth({ branchId: b })));
  for (const d of ["neondb", "gwapoholics", "gwap_live", "Gwap_restore"]) refusedWith("database_name_refused", () => validateAuthorization(auth({ databaseName: d })));
  for (const r of ["neondb_owner", "gwap_owner", "gwap_app", "postgres"]) refusedWith("role_name_refused", () => validateAuthorization(auth({ roleName: r })));
  refusedWith("invalid_restore_source", () => validateAuthorization(auth({ restore: { ...auth().restore, expectedFounders: 0 } })));
  refusedWith("invalid_restore_source", () => validateAuthorization(auth({ restore: { ...auth().restore, sourceKind: "neon-branch" } })));
  const { journal, ...partial } = auth().restore.expectedStateHashes; void journal;
  refusedWith("invalid_restore_source", () => validateAuthorization(auth({ restore: { ...auth().restore, expectedStateHashes: partial } })));
  refusedWith("invalid_approval", () => validateAuthorization(auth({ approval: { ...auth().approval, reference: "https://example.com/approved" } })));
  refusedWith("invalid_approval", () => validateAuthorization(auth({ approval: { ...auth().approval, notAfter: iso(NOW + 100 * 3_600_000) } })));
  refusedWith("invalid_approval", () => validateAuthorization(auth({ approval: { ...auth().approval, approvedAt: "2026-11-29 11:00" } })));
});

test("S02-A environment and URL gates: own ack, no local variables, no deployed runtime or CI, direct Neon endpoint, TLS, exact database and role", () => {
  const a = auth();
  assert.deepEqual(assertHostedTarget({ env: ENV, connectionString: URL_OK(a), authorization: a }), { endpointId: a.endpointId });
  for (const ack of [undefined, "", REHEARSAL_ACK, HOSTED_ACK + " ", "isolated-local-test-only"]) refusedWith("ack_required", () => assertHostedTarget({ env: { GWAP_XP_HOSTED_REHEARSAL: ack }, connectionString: URL_OK(a), authorization: a }));
  refusedWith("mixed_mode_refused", () => assertHostedTarget({ env: { ...ENV, GWAP_XP_RECONCILIATION_REHEARSAL: REHEARSAL_ACK }, connectionString: URL_OK(a), authorization: a }));
  refusedWith("mixed_mode_refused", () => assertHostedTarget({ env: { ...ENV, GWAP_REHEARSAL_DATABASE_URL: "x" }, connectionString: URL_OK(a), authorization: a }));
  for (const e of [{ VERCEL: "1" }, { VERCEL_ENV: "preview" }, { NODE_ENV: "production" }]) refusedWith("hosted_runtime_refused", () => assertHostedTarget({ env: { ...ENV, ...e }, connectionString: URL_OK(a), authorization: a }));
  for (const e of [{ CI: "true" }, { GITHUB_ACTIONS: "true" }]) refusedWith("automation_refused", () => assertHostedTarget({ env: { ...ENV, ...e }, connectionString: URL_OK(a), authorization: a }));
  const swap = (from, to) => URL_OK(a).replace(from, to);
  refusedWith("not_neon_endpoint", () => assertHostedTarget({ env: ENV, connectionString: swap(/@[^/]+/, "@127.0.0.1:5432"), authorization: a }));
  refusedWith("not_neon_endpoint", () => assertHostedTarget({ env: ENV, connectionString: swap("neon.tech", "neon.tech.example.com"), authorization: a }));
  refusedWith("pooler_refused", () => assertHostedTarget({ env: ENV, connectionString: swap(a.endpointId, a.endpointId + "-pooler"), authorization: a }));
  refusedWith("endpoint_mismatch", () => assertHostedTarget({ env: ENV, connectionString: swap(a.endpointId, "ep-other-lake-a1b2c3d4"), authorization: a }));
  for (const q of ["?sslmode=require", "?sslmode=disable", ""]) refusedWith("tls_required", () => assertHostedTarget({ env: ENV, connectionString: swap("?sslmode=verify-full", q), authorization: a }));
  refusedWith("database_mismatch", () => assertHostedTarget({ env: ENV, connectionString: swap("/" + a.databaseName, "/neondb"), authorization: a }));
  refusedWith("role_mismatch", () => assertHostedTarget({ env: ENV, connectionString: swap(a.roleName + "@", "neondb_owner@"), authorization: a }));
});

function fakeNeon(a, over = {}) {
  const world = {
    project: { project: { id: NEON_PROJECT_ID } },
    branch: { branch: { id: a.branchId, parent_id: a.parentBranchId, default: false, primary: false, created_at: iso(NOW - 7_200_000) } },
    endpoints: { endpoints: [{ id: a.endpointId, branch_id: a.branchId, type: "read_write" }, { id: "ep-live-app-00000000", branch_id: PROTECTED_BRANCH_IDS[1], type: "read_write" }] },
    databases: { databases: [{ name: a.databaseName, owner_name: "gwap_restore_owner" }] },
    parentDatabases: { databases: [{ name: "neondb", owner_name: "neondb_owner" }] },
    roles: { roles: [{ name: a.roleName }, { name: "gwap_restore_owner" }] }, ...over };
  const calls = [];
  const get = async (path) => {
    calls.push(path);
    const p = `/projects/${a.projectId}`;
    const body = path === p ? world.project : path === `${p}/branches/${a.branchId}` ? world.branch : path === `${p}/endpoints` ? world.endpoints
      : path === `${p}/branches/${a.branchId}/databases` ? world.databases : path === `${p}/branches/${a.parentBranchId}/databases` ? world.parentDatabases
      : path === `${p}/branches/${a.branchId}/roles` ? world.roles : null;
    if (!body) throw new Error("unexpected path " + path);
    return { body, dateMs: NOW };
  };
  return { get, calls };
}

test("S02-A Neon identity: GET only; branch lineage, endpoint, non-inherited database and non-owner role are all verified", async () => {
  const a = auth(), ok = fakeNeon(a);
  assert.deepEqual(await verifyNeonIdentity(a, ok.get), { apiDateMs: NOW, branchCreatedAt: iso(NOW - 7_200_000) });
  const rejects = (code, over) => assert.rejects(() => verifyNeonIdentity(a, fakeNeon(a, over).get), (e) => e.code === code, code);
  await rejects("wrong_project", { project: { project: { id: "x" } } });
  await rejects("protected_branch_refused", { branch: { branch: { id: a.branchId, parent_id: a.parentBranchId, default: true } } });
  await rejects("lineage_mismatch", { branch: { branch: { id: a.branchId, parent_id: "br-other-parent-a1b2c3d4", default: false } } });
  await rejects("endpoint_unverified", { endpoints: { endpoints: [{ id: a.endpointId, branch_id: PROTECTED_BRANCH_IDS[1], type: "read_write" }] } });
  await rejects("endpoint_unverified", { endpoints: { endpoints: [{ id: a.endpointId, branch_id: a.branchId, type: "read_only" }] } });
  await rejects("database_unverified", { databases: { databases: [] } });
  await rejects("role_owns_database", { databases: { databases: [{ name: a.databaseName, owner_name: a.roleName }] } });
  await rejects("inherited_database_refused", { parentDatabases: { databases: [{ name: a.databaseName, owner_name: "x" }] } });
  await rejects("role_unverified", { roles: { roles: [] } });
  // the real client issues GET and nothing else, and refuses paths outside a project
  const seen = [];
  const get = neonGet({ apiKey: "dummy", fetchImpl: async (url, init) => { seen.push([url, init.method]); return { ok: true, json: async () => ({}), headers: new Map([["date", new Date(NOW).toUTCString()]]) }; } });
  await get(`/projects/${NEON_PROJECT_ID}/branches`);
  assert.deepEqual(seen, [[`https://console.neon.tech/api/v2/projects/${NEON_PROJECT_ID}/branches`, "GET"]]);
  await assert.rejects(() => get("/users/me"), (e) => e.code === "invalid_api_path");
  const failing = neonGet({ apiKey: "dummy", fetchImpl: async () => ({ ok: false, status: 401 }) });
  await assert.rejects(() => failing(`/projects/${NEON_PROJECT_ID}`), (e) => e.code === "neon_api_unverified");
});

const TABLES = _internals.LOCKED_TABLES;
function facts(over = {}) {
  return { database: "gwap_g0_restore_rehearsal", role: "gwap_xp_rehearsal", serverVersionNum: 180001, hostedSettings: 12,
    role_flags: { superuser: false, replication: false, bypassRls: false, createRole: false, createDb: false }, privilegedMemberships: [], ownsDatabase: false, otherClients: 0,
    serverMs: NOW, tables: TABLES.map((t) => ({ table: t, owner: false, privileges: { UPDATE: false, DELETE: false, TRUNCATE: false, TRIGGER: false, REFERENCES: false, SELECT: true, INSERT: t === "v2_xp_awards", MAINTAIN: true } })),
    triggers: [{ tbl: "v2_xp_awards", name: "v2_xp_award_source", enabled: "O" }, { tbl: "v2_xp_awards", name: "v2_xp_awards_append_only", enabled: "O" }],
    replicationRoleSettable: false, maxStoredMs: NOW - 60_000, founders: 2, ...over };
}
const codes = (f, opts = {}) => evaluateServerFacts(f, auth(), { localNowMs: NOW, apiDateMs: NOW, ...opts }).map((r) => r.code);

test("S02-A server audit: least privilege, trigger integrity, no other client, clocks within 5 s, nothing future-dated, the restore's founder count", () => {
  assert.deepEqual(codes(facts()), []);
  const priv = (table, p, v) => facts({ tables: facts().tables.map((t) => (t.table === table ? { ...t, privileges: { ...t.privileges, [p]: v } } : t)) });
  const cases = [
    [facts({ serverVersionNum: 160015 }), "server_version_unsupported"], [facts({ hostedSettings: 0 }), "not_hosted"],
    [facts({ database: "neondb" }), "database_mismatch"], [facts({ role: "neondb_owner" }), "role_mismatch"],
    ...["superuser", "replication", "bypassRls", "createRole", "createDb"].map((k) => [facts({ role_flags: { ...facts().role_flags, [k]: true } }), "role_too_privileged"]),
    [facts({ privilegedMemberships: ["neon_superuser"] }), "role_too_privileged"], [facts({ ownsDatabase: true }), "role_owns_database"],
    [facts({ tables: facts().tables.map((t, i) => (i === 0 ? { ...t, owner: true } : t)) }), "role_owns_table"],
    ...["UPDATE", "DELETE", "TRUNCATE", "TRIGGER", "REFERENCES"].map((p) => [priv("v2_capital_accounts", p, true), "forbidden_privilege"]),
    [priv("v2_capital_accounts", "INSERT", true), "forbidden_privilege"], [priv("v2_xp_awards", "INSERT", false), "missing_privilege"],
    [priv("players", "SELECT", false), "missing_privilege"], [priv("v2_origin_runs", "MAINTAIN", false), "missing_privilege"],
    [facts({ triggers: [{ tbl: "v2_xp_awards", name: "v2_xp_award_source", enabled: "D" }, { tbl: "v2_xp_awards", name: "v2_xp_awards_append_only", enabled: "O" }] }), "trigger_disabled"],
    [facts({ triggers: [{ tbl: "v2_xp_awards", name: "v2_xp_award_source", enabled: "R" }, { tbl: "v2_xp_awards", name: "v2_xp_awards_append_only", enabled: "O" }] }), "trigger_disabled"],
    [facts({ triggers: [{ tbl: "v2_xp_awards", name: "v2_xp_award_source", enabled: "O" }] }), "trigger_missing"],
    [facts({ replicationRoleSettable: true }), "trigger_bypass_possible"], [facts({ otherClients: 1 }), "application_connected"],
    [facts({ serverMs: NOW + MAX_CLOCK_SKEW_MS + 1 }), "clock_skew"], [facts({ maxStoredMs: NOW + 1 }), "future_dated_evidence"],
    [facts({ founders: 0 }), "restore_unverified"], [facts({ founders: 3 }), "restore_unverified"]
  ];
  for (const [f, code] of cases) assert.ok(codes(f).includes(code), `${code}: ${codes(f)}`);
  assert.ok(codes(facts(), { apiDateMs: NOW - MAX_CLOCK_SKEW_MS - 1 }).includes("clock_skew"));
  assert.ok(codes(facts(), { apiDateMs: NaN }).includes("clock_skew"), "an unverifiable API clock refuses");
  const future = auth({ approval: { ...auth().approval, approvedAt: iso(NOW + 60_000), notAfter: iso(NOW + 3_600_000) } });
  assert.ok(evaluateServerFacts(facts(), future, { localNowMs: NOW, apiDateMs: NOW }).some((r) => r.code === "future_dated_authorization"));
  const expired = auth({ approval: { ...auth().approval, approvedAt: iso(NOW - 7_200_000), notAfter: iso(NOW - 1) } });
  assert.ok(evaluateServerFacts(facts(), expired, { localNowMs: NOW, apiDateMs: NOW }).some((r) => r.code === "authorization_expired"));
});

test("S02-A apply needs a verified rollback drill for the same manifest digest and the same authorization", () => {
  const a = auth(), d = "b".repeat(64), ok = { contract: "oc-s02-a-hosted-rollback-drill", approvedDigest: d, authorizationDigest: a.digest, rolledBackVerified: true };
  validateRollbackReceipt(ok, { approvedDigest: d, authorization: a });
  for (const bad of [null, { ...ok, approvedDigest: "c".repeat(64) }, { ...ok, authorizationDigest: H }, { ...ok, rolledBackVerified: false }, { ...ok, contract: "x" }]) {
    refusedWith("rollback_drill_required", () => validateRollbackReceipt(bad, { approvedDigest: d, authorization: a }));
  }
});
