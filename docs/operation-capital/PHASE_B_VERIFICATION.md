# Phase B — verification record

Baseline `3e6fc4ce70830c280780c414e2d58a87b61ccec1`. **Code candidate `5d646ff2c9758cd64ef4f92fa991f62843a70508`** on `integration/oc-phase-b`. Later commits on the branch are documentation and evidence files only (no source, test or workflow change). Results from earlier SHAs, including the consolidation run, are not reused.

## 1. Preflight

| Check | Result |
| --- | --- |
| `origin/main` is the pinned baseline | yes (merge of PR #60 by the founder, 28 Nov 22:35 UTC) |
| Baseline equals the previously verified code | yes; only a Story Mode roadmap document differs |
| `AGENTS.md` read | yes; Neon project, default-branch and backup-gate rules observed |
| Package integrity | zip CRC test passed; register inside equals the attached register byte-for-byte; handoff read |
| Applicator | run **unmodified** in a disposable worktree at the exact baseline on a `feature/operation-capital-phase-b-apply` branch; every source anchor matched; it refuses dirty trees, other baselines and non-feature branches |
| Port | changes copied to `integration/oc-phase-b`; the applicator's own `vercel.json` edit was **discarded** so the existing guard is untouched |
| Package source provenance | blob SHAs recorded by the package equal the real baseline blobs of `cases.mjs` and `game-core.mjs` |

## 2. Local results (disposable PostgreSQL 16.15; CI uses 17)

| Check | Command | Result |
| --- | --- | --- |
| Syntax | `npm run check` | pass (includes the new modules and scripts) |
| Unit | `node --test tests/*.test.mjs` | **271 / 271** pass, 0 skipped (baseline 234 + 37 new) |
| Exhaustive scoring against the real engine | `node scripts/verify-origin-phase-b-engine.mjs` | 810 combinations; 4,457,430 same-regime seed/path checks over 11,008 seeds; all bounds and rounding values verified |
| Supplied harness, actual engine | `node scripts/simulate-origin-phase-b.mjs` | 810 enumerated, 12,150 replicate checks, 200,000 paired runs × 5 strategies |
| Paired analysis | `node scripts/analyze-origin-phase-b-paired.mjs --against …` | identical to the harness for every compared statistic |
| PostgreSQL ledger | `node --test tests/integration/postgres-ledger.test.mjs` | 1 / 1 |
| PostgreSQL founder (fresh database) | `node --test tests/integration/postgres-founder.test.mjs` | **43 / 43** pass (28 existing + 15 Phase B), 0 skipped |
| Migrations 001→004 | scratch database | apply, re-apply, verifier at each generation, rollback 004→003→002, re-apply, rollback refused without confirmation: 20 / 20 steps ok; reconciliation view empty; **no SQL file changed** |
| Populated restore | dump of a generation-4 database holding a normalized-policy credit → new database | verifier `t\|t\|t\|t` and `0\|0\|0\|0\|0`; COPY audit identical |
| Chromium browser regression | `BROWSER_ENGINES=chromium node --test tests/browser/*.e2e.mjs` | 17 pass; 4 tests are WebKit-only and cannot launch here (WebKit not installed) |

Re-running the founder suite on a database that already holds migrations 003/004 fails two existing migration-order tests (37 and 43). This is the suite's existing assumption of a fresh database, which CI provides; it is not a Phase B change and passes on a recreated database.

## 3. What the Phase B tests cover (handoff §7)

| Requirement | Test |
| --- | --- |
| Exhaustive scoring, boundaries, rounding, overflow | `tests/v2-phase-b-scoring.test.mjs` (10) |
| Default off, malformed config, production and hosted denial even with overrides, disabled route makes no DB call, legacy path unchanged | `tests/v2-phase-b-activation.test.mjs` (8) |
| Client cannot inject score, seed, regime, bounds, balance or identity | activation tests (HTTP layer, 11 payloads) |
| Authentication: no, forged or expired cookie, wrong origin, header or content type | activation tests |
| Regime-resolved scoring with reproducible persisted evidence (version, seed, quest, path, raw, score) | service suite 1 |
| Worst = 0 and oracle = 2,500 in every regime vector | service suite 2 |
| Single lifetime entitlement across real runs; 2,500 never pays again | service suite 3 |
| Historical draft capital grandfathered; no second bucket; ledger row unchanged | service suite 4 |
| In-progress draft run finishes under its stored policy; reverse direction fails closed with no writes | service suite 5–6 |
| Corrupt entitlement refused, final quest rolled back, no partial grant | service suite 7 |
| Retried final command, conflicting request-id reuse | service suite 8 |
| Eight concurrent final commands over two connections credit once | service suite 9 |
| Zero-balance access, no partial-run capital | service suite 10 |
| Founder isolation; resume across reauthentication keeps run, seed and version; no reroll | service suite 12–13 |
| Invalid quest, choice, ordering and oversized input rejected without writes | service suite 14 |
| Privacy of snapshots and telemetry | service suite 11 |
| Legacy v1 rows byte-identical; no business appears | service suite 15 (PostgreSQL) |

The service suite runs on the in-memory twin and on PostgreSQL.

## 4. Continuous integration

CI evidence for the exact code candidate and for the final head is recorded in `PHASE_B_ACCEPTANCE_REPORT.md` §5 once the workflows finish. A skipped or cancelled job is not counted as a pass.

## 5. Not run, and why

| Not run | Reason |
| --- | --- |
| Hosted Neon rehearsal or any hosted database | not authorized; no live database was touched |
| Physical-device or real Telegram checks, cohorts | out of scope; consolidated end-of-v2.1 acceptance |
| WebKit locally | not installed here; covered by the pinned CI image |
| PostgreSQL 17/18 locally | local cluster is 16; CI runs 17 |
| Reconciliation under business spending (D3–D5) | Phase C code does not exist; the entitlement guard does not read the spendable balance, and the existing reconciliation view (migration 004, which already subtracts opening, operating and expansion amounts) still reports zero issues |
