# Backup, recovery and migration readiness

**28 Nov 2026 · code candidate `26af149`.** Read-only assessment plus local disposable-database evidence. No Neon branch, database, backup configuration, credential, bucket or object was read, created, changed or deleted by this operation. No secret, connection string, `age` identity or backup metadata appears here.

## 1. Evidence categories (kept separate on purpose)

A valid schema, empty tables or a successful upload is **not** recoverability proof (`AGENTS.md` rule 6; issue #30 remains **OPEN**).

| # | Category | Status | Evidence and limit |
| --- | --- | --- | --- |
| 1 | Local PostgreSQL dump → fresh database restore of a populated game schema | **VERIFIED (new, local)** | Disposable PostgreSQL 16.15 cluster. Source held synthetic data from the founder suite: 7 players, 6 quests, 13 ledger rows, 55 receipts and the full v2 schema (2 founders, 1 business, 2 cycles, 1 upgrade). `pg_dump --schema=public` → new empty database → `verify-restored-backup.sql` reported `t\|t\|t\|t` and `0\|0\|0\|0\|0`; `audit-backup-copy.mjs` counts identical for source and re-dumped restore. The CI job `postgres-ledger` repeats this on `postgres:17` (result on PR #60). |
| 2 | GitHub backup workflow success | **Historical, not re-run** | `preview-backup.yml` was changed by #55 (schema-generation aware). Its earlier runs are not new evidence for this candidate; this operation did not trigger it. |
| 3 | Encrypted upload to off-site storage | **Historical, not re-run** | Upload steps exist in the workflow; no bucket, key or object was touched here. |
| 4 | Retrieval and checksum of the offsite object | **NOT VERIFIED** | Not performed. |
| 5 | Decryption of the retrieved object | **NOT VERIFIED** | Not performed; requires the owner-held `age` identity. |
| 6 | Populated offsite restore into a new empty dedicated database with reconciliation | **NOT VERIFIED / BLOCKED** | Blocked on issue #30 and on a Preview source that holds nonempty public game data. |

## 2. Schema generations

The backup workflow and `scripts/verify-founder-schema.sql` classify the database as generation 1 (v1 only), 2, 3 or 4 by `v2_schema_meta`. Verified on a scratch database this session:

| State | `verify-founder-schema.sql` | Notes |
| --- | --- | --- |
| v1 only (001) | exit 0, notice `v1-only schema` | Matches the Preview branch as last inspected (v1 tables, no v2 marker). |
| after 002 / 003 / 004 | exit 0 with 13 / 15 / 17 table counts | Row counts are printed as aggregates only. |
| operations schema required but absent | **fails closed** (exit 3, `Missing founder schema marker`) | `gwap.require_operations_schema=yes` is set by the restore drill. |

## 3. Migrations 001 → 004 on disposable databases

| Step | Result |
| --- | --- |
| Forward 001, 002, 003, 004 | all apply |
| Re-apply 002, 003, 004 | idempotent (guarded by `v2_schema_meta`) |
| Rollback 004 → 003 → 002 on an empty database with `gwap.confirm_v2_rollback=yes` | succeeds; verifier returns to the previous generation each time |
| Re-apply 002 → 004 after rollback | succeeds; reconciliation view empty |
| Rollback without the confirmation setting | refused |
| Rollback with economic history present | refused (checked this session on the populated disposable database: both 004 and 003 down scripts raise an exception and leave the schema intact) |

Rules that stay in force: additive migrations only; **never edit an applied migration**; never apply 002 over 003/004; roll back strictly 004, 003, 002; disposable databases only.

## 4. Neon rehearsal plan (prepared, NOT executed, requires founder approval)

Project `gwapoholics-v1-preview` / `square-mode-74279855`. Default branch `main` (`br-red-star-bc7lzrr0`) is out of scope for writes of any kind. Candidate source: Preview branch `br-billowing-sea-bcx8nhn7`.

1. **Read-only identity check** on the intended branch with the aggregate query in `AGENTS.md` (counts only). Record database name, PostgreSQL version and whether `v2_schema_meta` exists. Stop if the branch is not the intended one or if the tables are empty when data is expected.
2. **Isolation.** Ask for approval to create a temporary branch and a **new empty dedicated database**. A fresh branch copies data, so it is not proof of emptiness; check counts in the new database before use.
3. **Rehearse in order** on the isolated database only: 002 → verify → 003 → verify → 004 → verify, using the generation-aware verifier.
4. Run the PostgreSQL integration suites against the isolated database via `GWAPOHOLICS_TEST_DATABASE_URL` (value never committed or logged).
5. **Rollback rehearsal** on an empty copy: 004 → 003 → 002 with the confirmation setting.
6. **Restore drill** (issue #30): dump `public` tables only, restore into a second new empty database, run `verify-restored-backup.sql` and `audit-backup-copy.mjs`, compare counts.
7. **Cleanup** of temporary branches only after explicit approval; produce redacted evidence (counts, versions, pass/fail) for the PR.

Prerequisites outstanding: founder approval of the isolated branch/database; Preview source with nonempty public game data; owner availability for the `age` identity (categories 4–6).

## 5. Blockers

| Blocker | Type |
| --- | --- |
| Offsite recoverability categories 4–6 not evidenced; issue #30 open | Acceptance blocker for real players |
| No approved Neon rehearsal | Pre-merge decision for 003/004 against any hosted database |
| Local verification used PostgreSQL 16; Preview runs 18 | Limitation, closed by the CI `postgres:17` run and by the rehearsal |
