#!/usr/bin/env node
// OC-D-002 G0 — OPERATOR-ONLY, manifest-bound XP reconciliation REHEARSAL for a disposable restored copy.
//
// This is not a production procedure and is not authorized for any hosted database. It refuses to run unless every
// gate holds: the exact rehearsal acknowledgement, no hosted/production environment, a loopback database host, and a
// database whose name says it is a rehearsal or restore copy. It never moves capital, never reads or converts legacy
// cycle XP, never bypasses the journal's immutable insert guards, and blocks the whole batch on any exception.
//
//   GWAP_XP_RECONCILIATION_REHEARSAL=isolated-disposable-restore-only GWAP_REHEARSAL_DATABASE_URL=postgresql://...@127.0.0.1/..._restore \
//     node scripts/xp-reconciliation-rehearsal.mjs plan   --manifest private/manifest.json
//     node scripts/xp-reconciliation-rehearsal.mjs apply  --manifest private/manifest.json --approve <sha256> [--receipt private/receipt.json]
//     node scripts/xp-reconciliation-rehearsal.mjs verify
//
// The manifest and receipt contain founder and source identifiers: they are PRIVATE operator evidence (written 0600)
// and must never be published. Every console line is redacted (ordinals and counts only).
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export const REHEARSAL_ACK = "isolated-disposable-restore-only";
export const MANIFEST_CONTRACT = "oc-d-002-g0-xp-reconciliation-manifest";
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const DATABASE_NAME = /^gwap[a-z0-9_]*(rehearsal|restore)[a-z0-9_]*$/;
const KIND_ORDER = ["v1_quest_first_completion", "v1_graduation", "v2_first_business_opened", "v2_first_positive_cashflow_cycle"];
const kindOf = (key) => (key.startsWith("quest:") ? KIND_ORDER[0] : key === "v1:graduated" ? KIND_ORDER[1] : key === "milestone:v2_first_business_opened" ? KIND_ORDER[2] : key === "milestone:v2_first_positive_cashflow_cycle" ? KIND_ORDER[3] : null);
const QUESTS = new Set(["streaming-pivot", "brand-backlash", "supply-shock", "founder-runway", "inflation-trap"]);
const AMOUNT = { v1_quest_first_completion: 75, v1_graduation: 400, v2_first_business_opened: 200, v2_first_positive_cashflow_cycle: 100 };
// Writers are quiesced on every table the reconciliation reads or must leave byte-identical.
const LOCKED_TABLES = ["v2_xp_awards", "v2_origin_runs", "v2_origin_quest_results", "v2_origin_settlements", "v2_origin_qualification", "v2_milestone_evidence",
  "v2_capital_accounts", "v2_capital_credit_ledger", "v2_capital_debit_ledger", "v2_businesses", "v2_operating_cycles", "v2_market_commitments",
  "v2_opportunity_resolutions", "v2_founder_decisions", "v2_capacity_upgrades", "v2_command_receipts", "v2_founder_telegram_accounts",
  "players", "quest_runs", "virtual_ledger", "command_receipts"];
// Hash groups: everything except the journal must be byte-identical before and after an apply.
const HASH_GROUPS = {
  capital: ["v2_capital_accounts", "v2_capital_credit_ledger", "v2_capital_debit_ledger"],
  origin: ["v2_origin_runs", "v2_origin_quest_results", "v2_origin_settlements", "v2_origin_qualification"],
  business: ["v2_businesses", "v2_founder_decisions", "v2_operating_cycles", "v2_capacity_upgrades", "v2_market_commitments", "v2_opportunity_resolutions", "v2_milestone_evidence"],
  legacy: ["players", "quest_runs", "virtual_ledger", "command_receipts"],
  receipts: ["v2_command_receipts"],
  journal: ["v2_xp_awards"]
};

export class RehearsalRefused extends Error { constructor(code, message) { super(message); this.code = code; } }
const refuse = (code, message) => { throw new RehearsalRefused(code, message); };

/** Every gate is independent; any failure refuses before a connection is made. */
export function assertRehearsalTarget({ env = process.env, connectionString }) {
  if (env.GWAP_XP_RECONCILIATION_REHEARSAL !== REHEARSAL_ACK) refuse("ack_required", "Rehearsal acknowledgement missing or malformed");
  if (env.VERCEL || env.VERCEL_ENV || env.NODE_ENV === "production") refuse("hosted_refused", "Hosted or production environment");
  let url;
  try { url = new URL(connectionString); } catch { refuse("invalid_target", "Invalid rehearsal database URL"); }
  if (!/^postgres(ql)?:$/.test(url.protocol)) refuse("invalid_target", "Not a PostgreSQL URL");
  if (!LOOPBACK.has(url.hostname)) refuse("non_loopback_refused", "Only a loopback (disposable local or CI service) database is allowed");
  const name = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!DATABASE_NAME.test(name)) refuse("database_name_refused", "The database name must identify a rehearsal or restore copy");
  return name;
}

/**
 * Server-side second gate, because a loopback URL can be a tunnel: the server itself must not look hosted (no Neon
 * settings) and the database it actually serves must pass the same name rule as the URL.
 */
export async function assertDisposableServer(client) {
  const { rows: [r] } = await client.query("SELECT current_database() AS name, (SELECT count(*) FROM pg_settings WHERE name LIKE 'neon.%') AS hosted");
  if (Number(r.hosted) > 0) refuse("hosted_server_refused", "The server exposes hosted (Neon) settings");
  if (!DATABASE_NAME.test(r.name)) refuse("database_name_refused", "The connected database is not a rehearsal or restore copy");
}

let dryRunText;
async function dryRunStatement() {
  dryRunText ??= (async () => {
    const sql = await readFile(new URL("./dry-run-xp-reconciliation.sql", import.meta.url), "utf8");
    const start = sql.indexOf("WITH canonical AS"), end = sql.lastIndexOf("COMMIT;");
    if (start < 0 || end < start) throw new Error("dry-run statement not found");
    return sql.slice(start, end).trim().replace(/;$/, "");
  })();
  return dryRunText;
}

async function stateHashes(client) {
  const out = {};
  for (const [group, tables] of Object.entries(HASH_GROUPS)) {
    const parts = [];
    for (const table of tables) {
      const r = await client.query(`SELECT '${table}:' || count(*) || ':' || md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS h FROM public.${table} t`);
      parts.push(r.rows[0].h);
    }
    out[group] = createHash("sha256").update(parts.join("\n")).digest("hex");
  }
  return out;
}

const canonical = (value) => (Array.isArray(value) ? `[${value.map(canonical).join(",")}]`
  : value && typeof value === "object" ? `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}` : JSON.stringify(value));
export const manifestDigest = (manifest) => createHash("sha256").update(canonical({ ...manifest, digest: undefined })).digest("hex");

/** Runs the dry-run statement on `client` (inside whatever transaction it holds) and returns the manifest. */
export async function buildManifest(client) {
  const [{ rows: [db] }, { rows }] = [await client.query("SELECT current_database() AS name"), await client.query(await dryRunStatement())];
  const founders = rows.map((r) => ({
    founderId: r.founder_id, beforeXp: Number(r.before_xp), beforeLevel: Number(r.before_level), proposedDeltaXp: Number(r.proposed_delta_xp),
    afterXp: Number(r.proposed_after_xp), afterLevel: Number(r.proposed_after_level), beforeG: Number(r.before_g), afterG: Number(r.proposed_after_g),
    capitalDeltaG: Number(r.proposed_capital_delta_g), exceptions: r.exceptions, batchStatus: r.batch_status
  }));
  const awards = rows.flatMap((r) => r.candidate_awards.map((a) => ({ founderId: r.founder_id, awardKey: a.key, kind: kindOf(a.key), amountXp: a.amount, sourceId: a.source, evidenceAt: a.evidence_at, sourceCount: a.source_count })))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.founderId.localeCompare(b.founderId) || a.awardKey.localeCompare(b.awardKey));
  const statuses = new Set(founders.map((f) => f.batchStatus));
  const batchStatus = founders.length === 0 ? "DRY_RUN_ONLY" : statuses.size === 1 ? [...statuses][0] : "BLOCKED_ALL";
  const manifest = { contract: MANIFEST_CONTRACT, version: 1, xpPolicyVersion: 1, database: db.name, batchStatus, founders, awards, stateHashes: await stateHashes(client) };
  return { ...manifest, digest: manifestDigest(manifest) };
}

function validateAwards(manifest) {
  for (const a of manifest.awards) {
    if (!a.kind || AMOUNT[a.kind] !== a.amountXp || a.sourceCount !== 1) refuse("invalid_manifest", "A candidate award is not one of the approved awards");
    if (a.kind === KIND_ORDER[0] && !QUESTS.has(a.awardKey.slice(6))) refuse("invalid_manifest", "Unknown quest");
  }
  for (const f of manifest.founders) if (f.capitalDeltaG !== 0 || f.beforeG !== f.afterG) refuse("invalid_manifest", "A manifest may never move capital");
}

/**
 * The all-or-nothing apply. Locking order (deadlock-free with the founder service, which takes the founder advisory lock
 * first): (1) founder advisory locks in stable order, (2) EXCLUSIVE table locks that quiesce every writer, (3) recompute
 * the manifest under those locks and require the approved digest, (4) insert through the journal's own guards in award
 * order, (5) verify, (6) commit. Any failure rolls back the entire batch.
 */
export async function applyManifest(pool, { manifest, approvedDigest, hooks = {} }) {
  if (!manifest || manifest.contract !== MANIFEST_CONTRACT) refuse("invalid_manifest", "Not an XP reconciliation manifest");
  if (manifestDigest(manifest) !== manifest.digest) refuse("manifest_tampered", "The manifest does not match its own digest");
  if (approvedDigest !== manifest.digest) refuse("approval_mismatch", "The approved digest does not match this manifest");
  if (manifest.batchStatus !== "DRY_RUN_ONLY") refuse("batch_blocked", "The batch has unresolved exceptions; nothing may be applied");
  validateAwards(manifest);
  const client = await pool.connect();
  try {
    await assertDisposableServer(client);
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await client.query("SET LOCAL lock_timeout = '15s'");
    const uids = (await client.query(`SELECT a.telegram_user_id::text AS uid FROM public.v2_founder_telegram_accounts a
        WHERE a.founder_id = ANY($1::uuid[]) ORDER BY a.telegram_user_id`, [manifest.founders.map((f) => f.founderId)])).rows.map((r) => r.uid);
    for (const uid of uids) await client.query("SELECT pg_advisory_xact_lock(hashtextextended('gwap:v2:founder:' || $1::text, 0))", [uid]);
    await client.query(`LOCK TABLE ${LOCKED_TABLES.map((t) => "public." + t).join(", ")} IN EXCLUSIVE MODE`);
    if (hooks.afterLock) await hooks.afterLock();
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
    const issues = Number((await client.query("SELECT count(*) AS n FROM public.v2_xp_reconciliation_issues")).rows[0].n);
    const pending = Number((await client.query("SELECT count(*) AS n FROM public.v2_xp_pending_entitlements")).rows[0].n);
    const journalAfter = Number((await client.query("SELECT count(*) AS n FROM public.v2_xp_awards")).rows[0].n);
    if (issues !== 0 || pending !== 0 || after.awards.length !== 0 || after.batchStatus !== "DRY_RUN_ONLY") refuse("postcondition_failed", "Reconciliation did not reach zero pending and zero issues");
    if (journalAfter !== journalBefore + manifest.awards.length) refuse("postcondition_failed", "Unexpected journal row count");
    for (const group of Object.keys(HASH_GROUPS)) if (group !== "journal" && after.stateHashes[group] !== manifest.stateHashes[group]) refuse("postcondition_failed", `Non-journal state changed: ${group}`);
    const expected = new Map(manifest.founders.map((f) => [f.founderId, f.afterXp]));
    for (const f of after.founders) if (expected.get(f.founderId) !== f.beforeXp) refuse("postcondition_failed", "A founder total differs from the approved manifest");
    if (hooks.beforeCommit) await hooks.beforeCommit();
    await client.query("COMMIT");
    return { contract: "oc-d-002-g0-xp-reconciliation-receipt", version: 1, approvedDigest, inserted, journalBefore, journalAfter, stateHashesBefore: manifest.stateHashes, stateHashesAfter: after.stateHashes, postDigest: after.digest };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Counts and ordinal labels only: safe to print or attach to a report. Never contains an identifier. */
export function redactedSummary(manifest) {
  const order = new Map([...manifest.founders].sort((a, b) => a.founderId.localeCompare(b.founderId)).map((f, i) => [f.founderId, `founder-${String(i + 1).padStart(3, "0")}`]));
  return {
    batchStatus: manifest.batchStatus, founders: manifest.founders.length, candidateAwards: manifest.awards.length,
    proposedXp: manifest.awards.reduce((s, a) => s + a.amountXp, 0), capitalDeltaG: manifest.founders.reduce((s, f) => s + f.capitalDeltaG, 0),
    awardsByKind: Object.fromEntries(KIND_ORDER.map((k) => [k, manifest.awards.filter((a) => a.kind === k).length])),
    exceptions: [...new Set(manifest.founders.flatMap((f) => f.exceptions))].sort(),
    perFounder: [...manifest.founders].sort((a, b) => order.get(a.founderId).localeCompare(order.get(b.founderId))).map((f) => ({
      founder: order.get(f.founderId), beforeXp: f.beforeXp, beforeLevel: f.beforeLevel, afterXp: f.afterXp, afterLevel: f.afterLevel,
      candidates: manifest.awards.filter((a) => a.founderId === f.founderId).length, exceptions: f.exceptions, capitalDeltaG: f.capitalDeltaG
    })),
    stateHashes: manifest.stateHashes
  };
}

async function main(argv) {
  const [mode, ...rest] = argv;
  const opt = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };
  const connectionString = process.env.GWAP_REHEARSAL_DATABASE_URL;
  assertRehearsalTarget({ connectionString });
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString, max: 2 });
  try {
    if (mode === "plan" || mode === "verify") {
      const client = await pool.connect();
      let manifest;
      try {
        await assertDisposableServer(client);
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        manifest = await buildManifest(client);
        await client.query("COMMIT");
      } finally { client.release(); }
      if (mode === "plan") {
        const out = opt("--manifest");
        if (!out) refuse("usage", "plan needs --manifest <private file>");
        await writeFile(out, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
      }
      console.log(JSON.stringify({ mode, digest: manifest.digest, ...redactedSummary(manifest) }));
      return manifest.batchStatus === "DRY_RUN_ONLY" ? 0 : 4;
    }
    if (mode === "apply") {
      const file = opt("--manifest"), approvedDigest = opt("--approve");
      if (!file || !/^[0-9a-f]{64}$/.test(approvedDigest ?? "")) refuse("usage", "apply needs --manifest <file> --approve <sha256>");
      const manifest = JSON.parse(await readFile(file, "utf8"));
      const receipt = await applyManifest(pool, { manifest, approvedDigest });
      const out = opt("--receipt");
      if (out) await writeFile(out, JSON.stringify(receipt, null, 2) + "\n", { mode: 0o600 });
      console.log(JSON.stringify({ mode, approvedDigest, inserted: receipt.inserted, journalBefore: receipt.journalBefore, journalAfter: receipt.journalAfter,
        nonJournalStateUnchanged: Object.keys(HASH_GROUPS).filter((g) => g !== "journal").every((g) => receipt.stateHashesBefore[g] === receipt.stateHashesAfter[g]) }));
      return 0;
    }
    refuse("usage", "mode must be plan, apply or verify");
  } finally { await pool.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
    console.error(JSON.stringify({ refused: error instanceof RehearsalRefused ? error.code : "error", message: error instanceof RehearsalRefused ? error.message : "Rehearsal failed; the transaction was rolled back" }));
    process.exitCode = error instanceof RehearsalRefused ? 3 : 1;
  });
}
export const _internals = { LOCKED_TABLES, HASH_GROUPS, KIND_ORDER, fileURLToPath };
