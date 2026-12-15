# EA-03 — Infrastructure acceptance (FD-09, FD-12, issue #30)

## 1. Neon (re-checked 2026-12-15)

| Check | Result |
|---|---|
| Read-only API `GET /api/v2/projects/square-mode-74279855` | **401** |
| Read-only API `GET /api/v2/projects?limit=1` | **401** |
| Connector connected / CLI installed / CLI authenticated / skills + MCP installed (AGENTS.md acceptance checks) | proxy route present but **not authenticated**; CLI not used; skills/MCP not installed in this session |

Steps 1–11 of the EA-03 Neon procedure therefore did not start. No project, branch, role or database was created, read or changed. Read-only API access would not authorize writes in any case.

## 2. Migration 007 and draft 008 (local disposable PostgreSQL 16; CI PostgreSQL 17)

| Check | Result | Where |
|---|---|---|
| 001–006 → 007 → 008 apply on a scratch database | pass | `postgres-recovery-candidate.test.mjs` |
| Re-apply 007 and 008 (idempotent) | pass | same |
| 008 rollback refused while deletion requests or balance evidence exist | pass | "draft 008 is additive…" |
| 008 rollback on an empty 008 restores the exact pre-008 table shape | pass | same |
| 007 up/down files byte-identical to the approved draft | pass (sha256 `1316bcfe…e72c` / `59537f57…96ed`) | same |
| Rollback requires `gwap.confirm_v2_rollback=yes` | pass | 007 and 008 down scripts |

**Isolated hosted rehearsal (FD-09): BLOCKED** — needs (a) a working read-only Neon API credential, (b) a separately authorized rehearsal branch, and (c) a least-privilege rehearsal role whose URL is provided as `GWAP_HOSTED_REHEARSAL_DATABASE_URL`. Procedure and refusal rules: `docs/operation-capital/econometrics/S02_A_HOSTED_REHEARSAL.md`. 008 should be rehearsed together with 007 on the same branch.

## 3. Historical XP / capital reconciliation and connection resilience

Locally verified (`postgres-xp-reconciliation.test.mjs` 11/11; `scripts/rehearse-ci-xp-reconciliation.sh` in CI). Hosted run and hosted disconnect/reconnect test: **BLOCKED** on §2.

## 4. Backblaze B2 restore (issue #30)

**BLOCKED / OPEN.** This session has no B2 keys, no `age` identity and no workflow-dispatch authorization. The rejected restore exception stays rejected. Operator steps (unchanged from AGENTS.md):
1. Run the backup workflow; it must verify the intended Preview endpoint and **non-empty** public game data before uploading.
2. Confirm the object, its encryption (`age` recipient) and Object Lock retention in B2.
3. Restore only the `public` game tables into a **new, empty, dedicated** database (not Preview, not `main`, not the Neon Auth schema).
4. Compare aggregate counts (players, quest runs, ledger, receipts; v2 capital, XP journal, recovery receipts, capacity upgrades) with the source at backup time. Aggregates only — no row-level data in evidence.

## 5. Dependency reproducibility (FD-12)

`package-lock.json` committed (lockfileVersion 3; `pg@8.23.1` exact plus 13 transitive packages with integrity hashes; `pg-cloudflare` optional). Generated in a clean directory so no locally installed tool leaked into it. `npm ci` in a clean directory installs exactly `pg@8.23.1`. `.github/workflows/postgres-ledger.yml` now uses `npm ci`. No runtime, dependency version or infrastructure changed.
