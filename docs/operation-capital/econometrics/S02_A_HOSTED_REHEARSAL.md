# S02-A: Hosted isolated restore rehearsal (procedure and blocker)

**Status: BLOCKED. Nothing was run against any hosted database.** Every database in this sprint was a local or CI disposable one. Neon was not mutated: no branch, role, endpoint or setting was created or changed, and no SQL was sent to Neon.

## 1. What exists now

| Item | File | State |
| --- | --- | --- |
| Local-only rehearsal guard (Sprint 01 G0) | `scripts/xp-reconciliation-rehearsal.mjs` | **Unchanged.** A test pins its sha256 (`bae159d4…96b5`) and proves it still refuses a Neon host under either acknowledgement. |
| Hosted rehearsal procedure (new, separate) | `scripts/xp-reconciliation-hosted-rehearsal.mjs` | Ready for review. It has never connected to a hosted database. |
| Pure gate tests | `tests/xp-hosted-rehearsal.test.mjs` | 6/6 |
| Server audit and apply-core tests (local PostgreSQL 16; CI PostgreSQL 17) | `tests/integration/postgres-hosted-rehearsal.test.mjs` | 1/1 locally. Added to `postgres-ledger.yml`. The CI result is in the PR body. |

## 2. Procedure

The procedure has its own acknowledgement (`GWAP_XP_HOSTED_REHEARSAL=isolated-neon-restore-rehearsal-only`) and its own URL variable (`GWAP_HOSTED_REHEARSAL_DATABASE_URL`). It refuses to run if either local rehearsal variable is set, and it refuses any deployed runtime, CI job or GitHub Actions workflow. If any prerequisite below cannot be verified, it refuses and changes nothing.

1. **Authorization.** A private file (mode 0600, checked) that binds its own digest to:
   - Neon project `square-mode-74279855`, a branch ID, its parent branch ID, its endpoint, a `gwap…rehearsal|restore` database and a `gwap_…rehearsal…` role. The main, Preview and recovery branch IDs are refused.
   - The restore source: a B2 public-schema dump sha256, the expected founder count (≥ 1) and the expected restored-state hashes for all six hash groups.
   - An approval reference to a repository issue, with a UTC window of at most 72 hours.
2. **URL gates.** The host must be a Neon direct endpoint (pooler refused) equal to the authorized endpoint. `sslmode=verify-full` is required, and the database and role must be exactly the authorized ones.
3. **Neon identity, GET only.** The API client cannot send any other method. Checks:
   - The project matches.
   - The branch exists, is not default or primary and is not protected.
   - Its `parent_id` equals the authorized parent (lineage).
   - The endpoint is that branch's `read_write` endpoint and serves no protected branch.
   - The database exists on the branch, is **absent from the parent** (so no inherited data), and is not owned by the rehearsal role.
   - The role exists.
4. **Server audit**, as the rehearsal role:
   - PostgreSQL 17 or later (`MAINTAIN` lets the role take the EXCLUSIVE locks without write privileges), and Neon settings present.
   - Exact database and role.
   - The role has no superuser, replication, RLS bypass, CREATEROLE or CREATEDB, and no membership in a privileged role (`neon_superuser`, `pg_write_all_data`, `pg_database_owner`, …).
   - The role owns neither the database nor any table.
   - On every reconciliation table: SELECT and MAINTAIN only, plus INSERT on `v2_xp_awards` only. No UPDATE, DELETE, TRUNCATE, TRIGGER or REFERENCES.
   - The role cannot set `session_replication_role`, and every user trigger is enabled, including both journal guards.
   - No other client is connected. Another role's hidden backend counts as connected (fail closed).
5. **Clocks and evidence.**
   - Local clock, database clock and the Neon API `Date` header agree within 5 s.
   - The approval is not future-dated and has not expired.
   - No timestamp in any public table is later than the database clock.
   - The founder count equals the restore source's.
6. **Clone check.** The plan's state hashes must equal the restore source's recorded hashes, journal included.
7. **Rollback drill** (`rollback-drill`): runs the full apply under the same locks and postconditions, then rolls back. A fresh connection then verifies that every hash and the manifest digest are unchanged. This writes a private drill receipt.
8. **Apply** (`apply`): needs the drill receipt for the same manifest digest and authorization. It uses the same lock order as the local apply:
   1. Founder advisory locks.
   2. EXCLUSIVE locks on the table set.
   3. Recompute the manifest under the locks and require the approved digest.
   4. Insert through the journal's own guards.
   5. Check postconditions, then commit.

   A fresh connection then independently confirms zero pending awards, zero issues, the exact journal count and unchanged non-journal hashes. `verify` repeats that check later.

Every console line holds counts, ordinals, hashes and digests only. Manifests and receipts are private, mode 0600.

## 3. Verified locally

- **Least-privilege role on local PostgreSQL 16:** refused only for `server_version_unsupported` and `not_hosted`. Every privilege, ownership, membership, trigger, client, clock and evidence check passed.
- **Each failure detected separately:** a second client, UPDATE or TRUNCATE grants, a disabled journal trigger, a future-dated row, and a superuser (which can also set `session_replication_role`).
- **Apply as that role on PostgreSQL 16:** fails closed with `permission denied` (EXCLUSIVE locks need write privileges before PostgreSQL 17), and nothing changes.
- **On PostgreSQL 17 (CI):** the role is granted `MAINTAIN` and is refused only for `not_hosted`. The role then completes a rollback drill itself (locks, journal-guarded inserts, postconditions, rollback), verified on a fresh connection. This is the same privilege shape the hosted role needs.
- **Drill and an injected mid-batch failure:** both roll back, verified on a fresh connection.
- **Agreement with the local core:** the local `applyManifest` accepts the same manifest.
- **Real apply:** verified independently, and a rerun of the same manifest is refused as stale.

## 4. Blocker (explicit)

| # | Prerequisite | State | Owner action |
| --- | --- | --- | --- |
| B1 | Neon API identity | **Unverified.** A single read-only `GET /api/v2/projects/square-mode-74279855/branches` on 2026-11-29 returned **401** ("supplied credentials do not pass authentication"). It was not retried. | Supply a working read-only Neon API credential to the operator session. |
| B2 | Dedicated rehearsal branch and database restored from the B2 dump | Does not exist. | Founder approval, then create the branch and restore only `public` game tables into a new empty database (AGENTS.md rule 7). |
| B3 | Least-privilege role | Does not exist. Roles created in the Neon console join `neon_superuser`, which the audit refuses. | Create it with SQL (`CREATE ROLE … NOSUPERUSER …`). Grant SELECT and MAINTAIN on the reconciliation tables and INSERT on `v2_xp_awards` only. Do not let it own the database. |
| B4 | Restore source hashes and founder count | Not produced. Gate issue #30 is **OPEN**. | Produce them from a verified, non-empty B2 dump. |
| B5 | Authorization file | None. | Founder writes it after B1–B4. |

**Next smallest executable action (owner):** restore a working read-only Neon API credential (B1). Then rerun the single GET listing above to confirm the branch inventory. Nothing else may run until B2–B5 exist and are approved.
