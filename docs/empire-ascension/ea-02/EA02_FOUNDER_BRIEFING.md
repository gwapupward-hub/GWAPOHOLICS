# EA-02 — Founder briefing and acceptance package

**Outcome: PARTIAL.** All engineering work that could run without hosted credentials or founder decisions is done and verified on the exact candidate. What remains is three infrastructure gates (they need a working Neon credential and the B2 drill), physical-device testing, and the decisions listed in section 5.

**A sprint result is not a release authorization.** Nothing was merged, deployed, activated, or written to any hosted database. No tester was invited.

| | |
|---|---|
| Branch | `claude/gwapoholics-v2-sprint-1-0kr1uk` (deploys disabled in `vercel.json`) |
| Base | `main` @ `6afac37` (merge of PR #67) |
| Candidate | `f73320b` (code); see G14 |
| Companion reports | `EA02_REPOSITORY_RECONCILIATION.md`, `EA02_ECONOMIC_REPORT.md`, `EA02_SECURITY_INFRA_QA.md`, `EA02_BETA_POLICY_PACK.md` (this folder) |

## 1. What changed in EA-02

| Commit | Change |
|---|---|
| `84d780a` | **Recovery in actual gameplay.** The inactive recovery candidate is wired through `/api/v2/founder` (`runFounderRequest`), both stores and a Founder Hub Recovery Center (lesson → Comeback/Sponsored claim). It only runs when every Phase C/D test gate **and** `GWAP_V2_RECOVERY_SCHEMA=1` **and** the recovery candidate acknowledgement are set; hosted entry points pass no recovery store. |
| `e9259b0` | **PR #45 reconciled.** Founder-only allowlist (`server/beta-access.mjs`) now covers the v2 founder API as well as the v1 routes. CI for postgres and mobile now also runs on pushes to this branch. |
| `4fa6da5` | **Flexible 750 G alternatives** study and the pre-business Comeback finding (CE-13). |
| docs commit | This package. |

No economic parameter, migration 001–007 file, reward curve, or policy value changed.

## 2. Founder journey verification (22 steps)

Legend: **V** verified by automated test on the candidate · **P** partial · **S** blocked on an unspecified approved-policy item · **D** device-only.

| # | Step | Status | Evidence / blocker |
|---|---|---|---|
| 1 | Cinematic opening | V | `opening-splash.test.mjs`, `opening-splash.e2e.mjs`, `cinematic-view.test.mjs` |
| 2 | Founder identity | V | `v2-founder-service.test.mjs`, `secure-telegram.e2e.mjs` |
| 3 | Origin introduction | V | `founder-origin.e2e.mjs` |
| 4 | Five Origin quests | V | `v2-origin-policy.test.mjs`, `v2-phase-b-*.test.mjs` |
| 5 | Origin completion | V | as above |
| 6 | Starting capital (0 G start, best-score delta, 2,500 G ceiling) | V | `v2-phase-b-scoring.test.mjs`, `v2-exchange-policy.test.mjs` |
| 7 | Pathway selection | V | `v2-phase-d-view.test.mjs` |
| 8 | Continue My Story | **S** | D2: scoring and mastery thresholds unspecified (FD-06) |
| 9 | Replay Origin | V | best-score-only crediting tests, Phase B/C suites |
| 10 | Build My Empire | V | `phase-c-streetwear.e2e.mjs` |
| 11 | Business eligibility (750 G) | V | `v2-phase-c-gate.test.mjs` |
| 12 | First business | V | `v2-phase-c-service.test.mjs` |
| 13 | Supplier selection | V | Phase C service/HTTP |
| 14 | Inventory | V | Phase C service + PG suites |
| 15 | Operations | V | `v2-operations.test.mjs`, Phase C |
| 16 | P&L settlement | V | Phase C + PG ledger |
| 17 | XP progression | V | `v2-phase-d-xp.test.mjs`, `phase-d-progression.e2e.mjs` |
| 18 | Capacity growth | **S** | D5 requires "no active recovery restriction", which D7 leaves undefined (FD-07) |
| 19 | Offline operations | **S** | D8 delegated/offline operations need specification (FD-08). Not built. |
| 20 | Financial distress | V | `ea02-recovery-integration.test.mjs` (`distressedFounder` → 91 G) |
| 21 | Bankruptcy recovery | V (test-gated) | Same suite + `ea02-recovery.e2e.mjs` (lesson → Comeback to 250 G, zero XP, idempotent) on memory and PostgreSQL |
| 22 | Back to sustainable operations | V (test-gated) | Same suite: operate after recovery to 260 G |

Steps 20–22 run only under the test gates. Making them live needs FD-02/FD-03 and migration 007 approval.

## 3. Consolidated acceptance matrix G01–G20

| Gate | Status | Basis |
|---|---|---|
| G01 Repository reconciled | **PASS** | `EA02_REPOSITORY_RECONCILIATION.md`. The EA-01A–D, RC/FR and seed-377 artifacts are absent everywhere (FD-01). |
| G02 EA-01D recovery integration | **PARTIAL** | Integrated in service, API, stores and UI behind test gates. Hosted activation needs migration 007 and decisions. The EA-01D spec itself is unavailable. |
| G03 Contracts enforced | **PASS** (test-gated) | Below-100 eligibility, top-up to 250, 80% pass, 7-day cooldown, 2 grants / 500 G, Sponsored 20/10/5, 35 G per 7 days, 24 h, zero XP: memory + PG suites |
| G04 No permanent deadlocks | **PARTIAL** | 0 permanent lockouts across 1,099,133 exhaustive states with the actual transitions (Sprint 02). Seed-377 cannot be reproduced (FD-01). Live product has no recovery until activated. |
| G05 Supplier risk | **FOUNDER AUTHORIZATION REQUIRED** | Flexible 750 G still misses < 5%. Alternatives quantified (`EA02_ECONOMIC_REPORT.md`); choice is FD-02. |
| G06 XP / capital reconciliation | **BLOCKED** | Locally verified; hosted rehearsal needs a Neon credential (B1). |
| G07 Founder journey | **PARTIAL** | 19/22 steps verified; 3 blocked on unspecified policy (section 2). |
| G08 Offline operations | **BLOCKED** | D8 unspecified (FD-08). |
| G09 Database integrity | **PASS** (disposable DBs) | Append-only triggers, idempotency, advisory locks, rollback injection: CI postgres-ledger |
| G10 Migration / rollback rehearsals | **PARTIAL** | Disposable PG passes; hosted rehearsal blocked (B1) |
| G11 Offsite restore | **BLOCKED** | Issue #30 open; needs backup secrets and a drill. The rejected exception stays rejected. |
| G12 Hosted connection resilience | **NOT EXECUTED** | Needs a hosted database (B1) |
| G13 Security acceptance | **PARTIAL** | Internal review done; one fix (SEC-01). CE-13 open (FD-03). Low findings accepted or recommended. |
| G14 Exact-candidate CI | **PASS** | `f73320b`: baseline, postgres-ledger, mobile-engines all success |
| G15 Automated mobile | **PASS** on CI (Chromium + WebKit) | mobile-engines job on the candidate |
| G16 iOS beta package | **PARTIAL** | Allowlist, checklist and run sheet ready; deployment target and tester IDs need founder action |
| G17 Beta policies | **PARTIAL** | Drafted (`EA02_BETA_POLICY_PACK.md`). Not legal advice. Age, retention and support contact need founder input; no deletion procedure exists yet. |
| G18 Production protections | **PASS** | `vercel.json` deploys off for main and this branch; every gate refuses Vercel/production; recovery unreachable from `api/` entry points (tests) |
| G19 Physical device | **NOT EXECUTED — pending founder iPhone run** | `docs/IOS_QA_RUN_SHEET.md` |
| G20 Final v2.1 authorization | **FOUNDER AUTHORIZATION REQUIRED** | |

**G14 final CI record:** candidate `f73320bc961faa4a9ef19aa6a07e035093b9a930`: baseline, postgres-ledger (PostgreSQL), mobile-engines (Chromium + WebKit) all `success` (2026-12-15). The only later commit records this result and changes documentation alone.

## 4. Blocker register

| ID | Blocker | Unblocks | Owner action |
|---|---|---|---|
| B1 | Neon API credential returns 401 (re-checked 2026-12-15) | G06, G10, G12 | Provide a working read-only Neon API credential to the operator session |
| B2 | Hosted rehearsal branch + `GWAP_HOSTED_REHEARSAL_DATABASE_URL` | G06, G10 | Create a separately authorized rehearsal branch and least-privilege role (procedure: `S02_A_HOSTED_REHEARSAL.md`) |
| B3 | B2 restore drill (issue #30) | G11 | Run the backup workflow with verified Preview source, then restore into a new empty database |
| B4 | Physical iPhone run | G19 | Founder runs `docs/IOS_QA_RUN_SHEET.md` on a test deployment |
| B5 | Unspecified policy items D2, D5 restriction, D8 | G07, G08 | FD-06 to FD-08 |
| B6 | No operator account-deletion procedure | G17 | FD-11 |

## 5. Founder decision register

| ID | Decision | Options (engineering recommendation in **bold**) |
|---|---|---|
| FD-01 | EA-01A–D / RC / FR / TRA / seed-377 specs are not in any repository location | **Provide the documents** so they can be checked against the implementation, or accept the Sprint 02 contracts as canonical |
| FD-02 | CE-7 Flexible 750 G miss | Raise Flexible-only opening capital (830 G), guide Scheduled for new owners, teach protect-100, show worst-case outcomes, or keep the blocker. Numbers in the economic report. |
| FD-03 | CE-13 pre-business Comeback | **Require a business ("existing founder" = business owner)** for Comeback, or accept the bounded one-time exploit |
| FD-04 | CE-8 Sponsored timing incentive | Accept, or change the position rule (curve stays frozen) |
| FD-05 | CE-10 residual lesson flag | **Approve an additive balance-at-resolution field**, or accept up to 11.8% extra lessons |
| FD-06 | D2 Story Mode scoring / mastery thresholds | Specify |
| FD-07 | D5 "active recovery restriction" | Define (e.g. Comeback cooldown window) or drop the clause |
| FD-08 | D8 delegated / offline operations | Specify, or move out of v2.1 |
| FD-09 | Draft migration 007 | Approve for an isolated hosted rehearsal (never Preview/main without a further approval) |
| FD-10 | PR dispositions | Close #45 as superseded; keep #44; delete merged branches (see reconciliation report) |
| FD-11 | Beta policy inputs | Minimum age, retention period, support contact, deletion procedure |
| FD-12 | Commit a lockfile (SEC-07) | **Yes** |
| FD-13 | CE-12 recession guidance | **Educational GwapCoach content only**; observe before any economic change |

## 6. Release authorization package (for later use)

Release needs **all** of:
1. G04, G05, G06, G10, G11 at PASS on hosted evidence; G07 and G08 resolved or scoped out by the founder.
2. FD-02, FD-03, FD-09 decided; migration 007 applied first to an isolated rehearsal branch with rollback verified.
3. Fresh exact-candidate CI on the merge candidate (historical runs do not count).
4. G19 physical-device pass.
5. Issue #34 founder approval for any production deploy or bot change.
6. Beta pack signed off; `GWAP_BETA_MODE=restricted` with 1–15 founder-approved IDs on the beta deployment.

Rollback: unset the recovery and Phase flags (all default off), redeploy the previous build; migration 007 rollback only while its recovery tables are empty (`server/sql/007_v2_recovery_candidate.down.sql`, requires `gwap.confirm_v2_rollback=yes`).

## 7. v2.2 readiness (assessment only, nothing built)

v2.2 should not start until v2.1 has a release. The prerequisites are already visible:
- Recovery must be live and observed with real founders. The current evidence is all synthetic.
- Policy items D2, D5 and D8 must be specified, because v2.2 would build on Story Mode, expansion and delegated operations.
- The hosted reconciliation and backup gates must be closed.
- Real player observations must replace the assumed player models used throughout GwapEconometrics.

## 7a. Smallest next action

Give the operator session a working read-only Neon API credential and rerun the single read-only project/branch listing. That one step unblocks B1 and starts G06, G10 and G12.
