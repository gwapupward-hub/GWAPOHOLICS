# G0 — Historical XP reconciliation: dry run and rehearsal verification

**Status: verified on disposable local and CI databases only. No production or hosted apply is authorized or was performed.** Phase E2–E5 remain gated until this reconciliation is independently verified on an isolated restored copy and separately approved.

## 1. What was delivered

| Component | File | Role |
| --- | --- | --- |
| Dry run | `scripts/dry-run-xp-reconciliation.sql` | Read-only (`REPEATABLE READ READ ONLY`) per-founder report: XP and level before/after, candidate awards with their canonical source, exceptions, unchanged capital, `DRY_RUN_ONLY` or `BLOCKED_ALL`. |
| Rehearsal | `scripts/xp-reconciliation-rehearsal.mjs` | Operator-only `plan` / `apply` / `verify`, manifest-bound and all-or-nothing. |
| Restore rehearsal | `scripts/rehearse-ci-xp-reconciliation.sh` | Dump → fresh restore → plan → apply → verify → stale-rerun refusal → second restore proves rollback by restore. Runs in CI after the generation-6 restore. |
| Tests | `tests/integration/postgres-xp-reconciliation.test.mjs` (10), `tests/integration/postgres-phase-d.test.mjs` (2 dry-run tests from the candidate) | Real PostgreSQL. |

### Changes to the candidate's dry run (review findings)

| # | Finding | Change |
| --- | --- | --- |
| R1 | Damaged milestone evidence (a first-profit row pointing at a loss, or an opening row with the wrong debit) was not detected; out-of-band damage bypasses the insert guards. | New `invalid_milestone_evidence` defect mirroring `v2_milestone_evidence_guard`. |
| R2 | A capital-chain defect (e.g. a finalized run without a settlement) did not block the batch. | `v2_origin_reconciliation_issues` rows now block the batch as `capital_*` exceptions. |
| R3 | The apply needed the exact same entitlement logic. | The rehearsal executes the dry-run statement verbatim (between `BEGIN` and `COMMIT`), so they cannot disagree. |

## 2. Rehearsal gates (all independent, all required)

`GWAP_XP_RECONCILIATION_REHEARSAL=isolated-disposable-restore-only` exactly; no `VERCEL`, `VERCEL_ENV` or `NODE_ENV=production`; a **loopback** host (`127.0.0.1`, `localhost`, `::1`); a database name matching `gwap…(rehearsal|restore)…`; the connection comes only from `GWAP_REHEARSAL_DATABASE_URL` (never `DATABASE_URL`). Refusals tested: 7 malformed acknowledgements, 4 hosted variants, 5 non-loopback hosts including a Neon endpoint, 6 database names, 3 invalid URLs.

## 3. Apply procedure

1. Refuse unless the manifest matches its own digest, the operator's `--approve` digest matches, the batch is `DRY_RUN_ONLY`, every award is one of the four approved kinds at its approved amount with exactly one source, and no founder's capital would move.
2. `BEGIN` (read committed), `lock_timeout = 15s`.
3. Founder advisory locks (the founder service's own key) in ascending Telegram-identity order, then `LOCK TABLE … IN EXCLUSIVE MODE` on every table that is read or must stay byte-identical (journal, Origin, capital, business, market, receipts, legacy). This order is deadlock-free with the service, which takes the founder lock first.
4. Recompute the manifest under those locks; refuse `stale_manifest` unless its digest equals the approved digest.
5. Insert every award through the normal `INSERT` (the migration-006 guard and append-only triggers are never bypassed), in award order (quests, graduation, opening, first profit); `awarded_at = greatest(transaction time, evidence time)`.
6. Postconditions: zero XP reconciliation issues, zero pending entitlements, a fresh dry run with no candidates, journal count = before + manifest awards, every founder's total = the manifest's after-XP, and the capital, Origin, business, legacy and receipt hash groups byte-identical.
7. `COMMIT`. Any failure → `ROLLBACK` of the entire batch.

The manifest and receipt carry founder and source identifiers. They are **private operator evidence** (written `0600`), never printed. Console output is redacted to ordinals, counts and hashes.

## 4. Results (local PostgreSQL 16; CI PostgreSQL 17, see the sprint report)

### Representative population: per-founder dry run (redacted)

| Founder class | XP before | Level before | Candidates | XP after | Level after | Capital Δ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Journalled (full journey) | 1,075 | 6 | 0 | 1,075 | 6 | 0 |
| Pre-journal: graduated, opened, loss then first profit | 0 | 1 | 8 | 1,075 | 6 | 0 |
| Pre-journal: two finalized runs (replay) | 0 | 1 | 6 | 775 | 5 | 0 |
| Crossed the boundary mid-run | 150 | 2 | 4 | 775 | 5 | 0 |
| Pre-journal **0 G collapse** graduate | 0 | 1 | 6 | 775 | 5 | 0 (stays 0 G) |
| Pre-journal unfinished run, collapse band | 0 | 1 | 2 | 150 | 2 | 0 |
| **Zero entitlement** (enrolled, no evidence) | 0 | 1 | 0 | 0 | 1 | 0 |

Totals: 7 founders, 28 candidate awards, 3,400 XP, 0 G capital change. Every hashed table group is byte-identical before and after the dry run, and the dry run is deterministic (identical digest twice).

### Exceptions: each one blocks the whole batch

| Damage (disposable fixture, written under `session_replication_role = replica`) | Exception | Result |
| --- | --- | --- |
| Two runs complete the same quest at the same instant | `ambiguous_first_source` | `BLOCKED_ALL`; apply refused; nothing changed; the innocent founder's XP unchanged |
| A journal award points at a replay | `journal_source_mismatch` (and `xp_not_first_completion`) | same |
| A finalized run lost a quest result | `invalid_finalized_run_evidence` | same |
| A graduated qualification without a settlement | `qualification_without_finalization` (and `capital_finalized_run_without_settlement`) | same |
| First-profit evidence points at a loss | `invalid_milestone_evidence` | same |
| A graduation award without its quests | `xp_prerequisite_missing` | same |

### Apply, rollback, idempotency, concurrency

| Check | Result |
| --- | --- |
| Wrong approval digest / edited manifest / re-digested forgery with an unapproved amount | refused (`approval_mismatch`, `manifest_tampered`, `invalid_manifest`), nothing written |
| Injected failure after 7 of 28 inserts, and at the commit point | whole batch rolled back; database digest identical to the approved state |
| Real apply | 28 rows inserted through the guards; journal +28; capital, Origin, business, legacy and receipts byte-identical; all reconciliation and pending views empty |
| Immutable receipts | `UPDATE` / `DELETE` on the journal rejected (append-only) |
| Idempotent rerun | the next plan has 0 candidates; the old manifest is refused as stale; an empty manifest applies as a no-op |
| Lockout resolved | reconciled pre-journal and mid-run founders read 775 XP / Level 5 and can open a business through the journal (+200 XP) |
| Writer quiescence | a founder command on another connection waits while the batch holds its locks, then completes on top of the reconciled journal (quest 4 → 300 XP; finishing the run now pays graduation → 775 XP, resolving FD-D2) |
| Stale plan | a plan taken before a later quest completion is refused; nothing written |
| Two operators racing one approved manifest | exactly one commits; the other is refused as stale |
| Restore rehearsal (local, on the populated generation-6 fixture) | plan 10 awards / 1,400 XP / 3 founders / capital Δ 0 → apply → verify 0 candidates → rerun refused as stale (exit 3) → second restore reproduces the exact pre-apply state, journal included |
| Mutation checks | removing the stale-manifest check or the founder locks makes the suite fail (2 tests each) |

## 5. Limits

Synthetic fixtures only; no hosted data was read. Exclusive table locks quiesce the whole economy for the batch, which is acceptable for a rehearsal on a restore but needs a maintenance window plan for any authorized real run. Advisory locks scale with the number of founders in the manifest (PostgreSQL's shared lock table); a real population needs batching by founder ranges, each still all-or-nothing, or a verified quiesced maintenance mode. The manifest digest binds the database name, so a manifest planned on one restore cannot be applied to another.
