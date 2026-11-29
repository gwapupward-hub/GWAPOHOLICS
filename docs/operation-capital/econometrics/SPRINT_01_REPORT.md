# GwapEconometrics Sprint 01 — Operation Progression Integrity & Economic Intelligence

**Exit status: ENGINEERING FOUNDATION COMPLETE — OWNER REVIEW REQUIRED. Nothing is activated.** Branch `integration/oc-phase-d-reconciliation-econometrics`, draft PR #64 (unmerged), base `main` = `2af6ec1` (the owner's merge of PR #63). No merge, deployment, hosted database access or mutation, real XP or capital issuance, bot change, token, Stars conversion, withdrawal or later-phase activation occurred. Phase E2–E5 remain gated.

## 1. Exact candidate and CI

| Item | Value |
| --- | --- |
| Starting candidate | `5f75ee4` (all four checks green on arrival; re-verified, not reused) |
| Code candidate | `dc1f0b1d5296043db144c4aa46386c2e00d4c358` (later commits are documentation only) |
| Ancestry | `main` → `106c924` → `5f75ee4` → this sprint; fast-forward pushes only |
| Deployment suppression | `vercel.json` disables this branch (unchanged by this sprint); Vercel lists **no deployment** for the project since the baseline, checked before each push |
| Migrations 001–006 | byte-identical (001–005 SHA-256 pinned by test; 006 unchanged since the Phase D candidate) |
| `postgres-ledger` (PostgreSQL 17) on `dc1f0b1` | **success, all 14 steps**, including the new G0 suite and the restore rehearsal (run 46287319591) |
| `baseline` on `dc1f0b1` (check + 354 unit tests, including the 100,000-founder recomputation) | **success** (push 46287315835, pull request 46287319716) |
| `mobile-engines` on `dc1f0b1` (Chromium and WebKit) | **success, 45 / 45, 0 skipped** (run 46287319520) |

## 2. Local verification (code candidate)

| Suite | Result |
| --- | --- |
| `npm run check` | pass |
| Unit (`node --test tests/*.test.mjs`) | **354 / 354** (346 on arrival; +8 econometrics, of which 1 was added to Phase D files) |
| PostgreSQL ledger / founder / Phase C / Phase D / **G0 reconciliation** | 1 / 43 / 30 / 21 / **11**, all pass |
| G0 restore rehearsal (local mode of the CI script) | 10 awards, 1,400 XP, 3 founders, capital Δ 0; stale rerun refused; restore reproduces the pre-apply state |
| Browser, Chromium | Phase C and Phase D tests pass (WebKit runs in CI) |
| Mutation checks | G0: removing the stale-manifest check or the founder locks fails the suite |

## 3. Development completion matrix

| Track | Item | Status | Evidence |
| --- | --- | --- | --- |
| G0 | Dry run (hardened: milestone and capital defects block the batch) | **Done** | `G0_RECONCILIATION_VERIFICATION.md` |
| G0 | Fixtures: pre-journal, mid-run, replay, collapse, 0 G, ties, mismatch, missing settlement, invalid milestone, corruption, zero-entitlement | **Done** | 7 classes + 6 damage cases |
| G0 | Operator-only, manifest-bound, atomic rehearsal apply; rollback, concurrency, immutable receipts, idempotency | **Done** | 11 PostgreSQL tests |
| G0 | Backup-restore rehearsal and rollback by restore | **Done** (CI and local) | `rehearse-ci-xp-reconciliation.sh` |
| G0 | Authorized apply on a real restored copy | **Not done: not authorized** | founder decision |
| G1 | 100,000 paths × 24 cohorts on the actual engine; Origin cohorts | **Done** | `G1_G2_SIMULATION_RESULTS.md` |
| G2 | Lifecycle with distress, exhausted Origin/grants, adversarial, sweeps | **Done (simulator; recovery experimental)** | same |
| G3 | Exhaustive lockout search + engine witnesses; counterexample register | **Done** | `G3_COUNTEREXAMPLE_REGISTER_AND_RECOVERY_SPECS.md` |
| G3 | Capital Bridge, asset-aware Comeback, Sponsored scoring contracts | **Prepared for review** (no code) | same, §5 |
| G4 | Beta posteriors validated against SciPy; prior sensitivity | **Done** | `G4_BAYESIAN_REPORT.md` |
| G4 | Hierarchical model | **Designed; not run (no real data)** | same, §4 |
| G5 | Metric envelope contract + validator; reporting architecture | **Done (contract)**; dashboard not built | `G5_COMMAND_CENTER_CONTRACT.md` |
| Copy | "XP = verified learning attempt; capital = performance outcome." | **Done** (progression view) | Phase D view tests |
| Security | Findings S1–S10 | **Reported; S1 mitigated** | `SECURITY_AND_INTEGRITY_FINDINGS.md` |

## 4. Headline findings

1. **Permanent financial lockout exists under the implemented rules (CE-1).** An owner below 100 G whose Origin headroom cannot cover the gap has no permitted action that adds capital. Proved over 751,800 exact states and witnessed with the real engine (2,500 G graduate → 24 losses → 92 G → every action refused or credits 0). G2: all 10,000 such owners stay below 100 G for 60 days. **The approved D7 Comeback and Sponsored terms remove every such state; nothing may be activated for real founders until a recovery route exists.**
2. **A specification gap (CE-2).** If the asset-aware Comeback denies owners with business assets, Sponsored (which opens only "after grants exhausted") never opens for them: 10,100 lockout states. Fix proposed: open Sponsored when Comeback is ineligible.
3. **No non-owner can be rule-locked below 750 G.** The capital identity leaves Origin headroom above 1,750 G whenever such a founder is below entry, and every Origin regime class can score 2,500. The Capital Bridge is about skill plateaus, not rules.
4. **The flexible supplier at minimum capital misses the target:** conservative 7.50 % (monitor band), adaptive 12.09 % (review band), P(p > 5 %) ≈ 1. This is a release blocker, not reclassified. Scheduled: 0.00 % and 1.36 %.
5. **Recovery does not fix structurally losing play** (recession, aggressive flexible: 94.4 % still below 100 G after experimental grants), and **manufactured distress farms recovery** (≈ 162 G per founder in 60 days in the adversarial scenario, bounded by the caps).
6. **Sponsored bounds are exact:** at most 35 G per 7 days, 140 per 30 days, 1,435 per year; from 0 G at least 20 days to reach 100 G.
7. **Levels 7–10 are unreachable** under the approved awards (maximum 1,075 XP = Level 6), and Level 6 says nothing about financial health (23 % of scheduled aggressive players are Level 6 and below 100 G).

## 5. Outstanding blockers

| # | Blocker | Owner |
| --- | --- | --- |
| B1 | No recovery mechanic exists (CE-1): every live business activation is blocked. | Founder decision on D7 / Sponsored contracts, then implementation |
| B2 | Flexible supplier above target at minimum capital (FD-C8 follow-through). | Founder: disclosure, eligibility or economics decision |
| B3 | Historical XP reconciliation not applied (CE-3); E2–E5 gated on independent verification on an isolated restored copy. | Separately authorized rehearsal on a Neon restore |
| B4 | Sponsored scoring curve and threshold, asset rule, abuse thresholds not pinned. | Founder |
| B5 | No real telemetry; G4 hierarchical model cannot be fitted. | Authorized rollout |
| B6 | Database roles must be verified to lack superuser / replication (S3) before any real apply. | Operator |

## 6. Founder decisions requested

| ID | Decision | Recommendation |
| --- | --- | --- |
| FD-E1 | Approve the Comeback contract (`comeback-v1`, G3 §5.1) including the asset rule. | Do not count business assets in v2.1; handle abuse with loss-pattern checks. |
| FD-E2 | Sponsored eligibility: also open when Comeback is ineligible (CE-2 fix). | Approve. |
| FD-E3 | Pin the Sponsored threshold and payout curve `f(s)`. | Choose for learning quality; G2 shows recovery time is insensitive to pass rate. |
| FD-E4 | Capital Bridge option A (guided replays, no new source) vs B (bridge grant, new source). | A first; measure `progression.level5_below_entry`. |
| FD-E5 | Authorize the G0 rehearsal on an isolated Neon restore (not production). | Approve, with the S3 role check first. |
| FD-E6 | Release tolerance for "material deterioration" of supplier insolvency. | Fix it now, before any change (OC-D-002). |

## 7. Next smallest executable development action

**Write the versioned `comeback-v1` contract as a pure, inactive domain module with its own append-only receipt migration draft (007) and the capital-identity extension, tested on the memory twin only, after FD-E1/FD-E2 are answered.** It is the single change that turns CE-1 from a permanent lockout into a bounded recovery route, and G3's search will verify it mechanically (the `approved-recovery-spec` variant already shows 0 lockouts).

## 8. Deliverables index

| Deliverable | File |
| --- | --- |
| Exact-candidate CI evidence | this report §1 and PR #64 |
| Reconciliation verification report | `G0_RECONCILIATION_VERIFICATION.md` |
| Seeded simulation results | `G1_G2_SIMULATION_RESULTS.md`, `evidence/econometrics/g1-monte-carlo.json`, `g2-lifecycle.json` |
| Bayesian statistical report | `G4_BAYESIAN_REPORT.md`, `g4-bayesian.json`, `g4-scipy-crosscheck.json`, `beta-reference-scipy.json` |
| Economic counterexample register and recovery-policy specifications | `G3_COUNTEREXAMPLE_REGISTER_AND_RECOVERY_SPECS.md`, `g3-reachability.json` |
| Security and integrity findings | `SECURITY_AND_INTEGRITY_FINDINGS.md` |
| Dashboard contracts | `G5_COMMAND_CENTER_CONTRACT.md` |
| Completion matrix, blockers, decisions, next action | this report §3, §5–§7 |
