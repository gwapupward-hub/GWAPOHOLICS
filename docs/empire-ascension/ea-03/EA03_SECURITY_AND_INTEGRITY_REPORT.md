# EA-03 — Security, integrity and repository report

Internal review of the EA-03 changes (independent external review is not a beta prerequisite, per founder decision). Every remediation has a regression test.

## 1. Findings

| ID | Severity | Finding | Status | Regression test |
|---|---|---|---|---|
| CE-13 | Medium (economic) | A founder could score 0 on the first Origin run, claim a 250 G Comeback with no business, then replay Origin for full credit | **Fixed** in policy, service, memory guard and DB trigger `v2_comeback_requires_business` (draft 008). 0 of 3,000 non-owner states reach Comeback | `recovery-suite.mjs` "EA-03 FD-03 / CE-13" (memory + PG), PG 008 test, `ea03-candidates.test.mjs` |
| SEC-E3-01 | Medium | Balance-at-resolution evidence could be forged to dodge the discipline lesson | **Prevented**: trigger `v2_resolution_balance_match` (operated rows must equal the cycle's `balance_before_g`; pauses must equal the capital account) and the memory twin's check | `ea03-suite.mjs` FD-05 (999 G forgery refused, memory + PG) |
| SEC-E3-02 | Medium | Expansion could be double-charged by retries or races | **Prevented**: founder advisory lock, `requestId` receipt replay, unique upgrade per business, debit rolled back on failure | `ea03-suite.mjs` concurrency/interruption |
| SEC-E3-03 | Low | Client-side economic manipulation of expansion | **Prevented**: the HTTP allowlist for `capacity_upgrade` accepts only `command`, `requestId`, `choiceId`, `policyVersion`; cost and capacity are server constants | `ea03-expansion.e2e.mjs` (payload keys asserted), `v2-phase-d-activation.test.mjs` |
| SEC-E3-04 | Low | Hidden market leak through the new disclosure | **Prevented**: disclosure holds only the weak-market row computed by the engine; no normal/strong/demand data | `ea03-suite.mjs` FD-02 |
| SEC-E3-05 | Low | Deletion abuse (deleting another founder, replay, PII in evidence) | **Prevented**: identity from the verified session only; exact confirmation phrase; idempotent receipts; operator reference required; evidence holds no Telegram ID | `ea03-deletion-suite.mjs` (memory + PG) |
| DEL-01 | Medium (privacy) | v1 tables keyed by Telegram ID are outside the deletion candidate | **Open** — founder decision (beta pack §6) | — |
| SEC-07 | Low (supply chain) | No lockfile | **Fixed** (FD-12): `package-lock.json` v3, 14 packages with integrity hashes; postgres CI uses `npm ci`; `npm audit --omit=dev`: 0 vulnerabilities (2026-12-15) | CI on the candidate |
| ML-01 | Info | Sponsored timing incentive (earliest claims slightly better) | **Accepted and monitored** (FD-04) | Sprint 02 scheduling study |

Unchanged from EA-02 and still true: Telegram `initData` HMAC check server-side; HttpOnly session; founder-only allowlist; every candidate gate refuses Vercel/production environments; no hosted entry point passes a recovery, expansion or deletion store.

## 2. Activation protections (G18 / EA03-G16)

| Protection | Evidence |
|---|---|
| Deploys disabled for `main` and this branch | `vercel.json` `git.deploymentEnabled` |
| Expansion needs Phase C gates + `GWAP_V2_EXPANSION_TEST_ONLY`; refused when `VERCEL`/`VERCEL_ENV` set | `server/v2/config.mjs`; `ea03-integration.test.mjs` gate test |
| Deletion needs `NODE_ENV=test` + `GWAP_V2_ACCOUNT_DELETION_TEST_ONLY`; refused on Vercel | `account-deletion-candidate.mjs`; deletion suite gate test |
| Story Mode and delegated operations closed by `null` specifications | `ea03-candidates.test.mjs` |
| Migrations are never applied automatically | no script or workflow applies `server/sql/*` to a hosted database |

## 3. Integrity guarantees retested

Exactly-once settlement, append-only ledgers, receipt replay, advisory-lock serialization and rollback on injected failure: full PostgreSQL suite (sequential, as in CI) 133/133 locally on PostgreSQL 16; CI runs PostgreSQL 17.

## 4. Repository and PR disposition (FD-10)

Read-only checks with `gh api` on 2026-12-15. Nothing was closed, merged or deleted.

| PR | State | Disposition |
|---|---|---|
| #44 `ops/b2-restore-proof-and-preview-rollback-20261118` | open, draft | **Retain** (FD-10). Holds the B2 restore proof work for issue #30. |
| #45 `release/ios-restricted-beta-20261118` | open, draft; 10 commits ahead of `main`, 157 behind | **Ready for supersession — close only with founder authorization.** See below. |

PR #45 hunk-by-hunk:

| PR #45 change | In the canonical branch? |
|---|---|
| `server/beta-access.mjs` allowlist parser + `tests/beta-access.test.mjs` | **Yes** (EA-02 `e9259b0`), extended to `/api/v2/founder` |
| Allowlist enforced in `api/session.js`, `api/game.js`, `server/http.mjs` | **Yes** |
| Demo query bypass only on localhost (`explicitDemo = localPreview && …`) | **Yes** (`app.mjs:43`) |
| `BOT_USERNAME = ""` (stop linking to @TestGwap_bot) | **No — intentionally.** EA-03 requires preserving the existing testing bot. |
| "PRIVATE IOS BETA" status label and restricted-beta gate copy | **No.** Cosmetic; can be added under `GWAP_BETA_MODE=restricted` if the founder wants it. |
| `docs/CONTROLLED_IOS_BETA_20261118.md` | **No.** Preserved on the PR #45 branch; do not delete that branch until the founder decides whether to copy this document. |

Branch deletion: none performed. A branch may be deleted only after its unique commits are merged or their content is confirmed elsewhere, and its evidence is preserved.
