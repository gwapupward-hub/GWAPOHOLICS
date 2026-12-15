# EA-03 — Canonical policy register (version 3, 2026-12-15)

This register says which policy text the EA-03 code follows, where that text lives, and what is still missing. Nothing in it was invented: where no approved source exists, the gap is named and the code stays closed.

## 1. Source search (Workstream A)

Searched: every file and the full history of every branch in `gwapupward-hub/GWAPOHOLICS`, PR bodies #44–#67, and `docs/`. Search terms: `EA-01`, `FR-0`, `RC-0`, `TRA`, `seed-377`, `seed 377`, `377`.

| Requested source | Found? | Consequence |
|---|---|---|
| EA-01A – EA-01D specifications | **No** | Cannot be reconciled. Not declared canonical; not fabricated. |
| FR-01 – FR-08, RC-01 – RC-07 | **No** | Only the recovery requirements restated in the EA-03 brief are enforced (section 3). |
| TRA assessment specification | **No** | The assessment windows in the EA-03 brief (30 min submit, 60 min use, 24 h retry) are enforced by `server/v2/recovery-assessment-candidate.mjs`. |
| Seed-377 reproduction evidence | **No** | Not reproducible. The exhaustive reachability check (1,099,133 states, Sprint 02) and the EA-03 non-owner check (section 5 of the economic report) stand in for it; neither is a substitute for the missing evidence. |
| Operation Capital D1–D10 | **Yes** | `docs/operation-capital/APPROVED_POLICY_REGISTER.md` (OC-A-001) |
| Sprint 02 recovery contracts | **Yes** | `docs/operation-capital/econometrics/SPRINT_02_RATIFICATION.md`, `G3_COUNTEREXAMPLE_REGISTER_AND_RECOVERY_SPECS.md` |
| Founder decision register FD-01 – FD-13 | **Yes** | `docs/empire-ascension/ea-02/EA02_FOUNDER_BRIEFING.md` §5; approvals in the EA-03 brief |

**Missing requirements that only the founder can supply:** the text of EA-01A–D, FR-01–08, RC-01–07 and TRA, and the seed-377 seed, horizon and expected trace. If they differ from section 3, the code must be re-checked against them.

## 2. Precedence

1. A founder decision in the EA-03 brief (FD-02 – FD-13 as approved there).
2. OC-A-001 D1–D10, except where a later founder decision replaces a clause (marked below).
3. Sprint 02 ratified contracts, only where neither 1 nor 2 speaks.

Older Sprint 02 text never overrides 1 or 2.

## 3. Canonical requirements and where they are enforced

| ID | Requirement | Source | Enforced in | Test |
|---|---|---|---|---|
| R-01 | Comeback only below 100 G | EA-03 brief; D7 | `recovery-policy-candidate.mjs` `not_distressed` | `recovery-policy-candidate.test.mjs` |
| R-02 | Top-up to 250 G, no partial grant | EA-03 brief; D7 | `creditG = min(250 − balance, 500 − total)`; receipt guard 007 | same + PG suite |
| R-03 | **Verified business ownership for Comeback** | **FD-03** (replaces "existing founder" ambiguity) | `comeback_business_required`; DB trigger `v2_comeback_requires_business` (draft 008); memory guard | `recovery-suite.mjs` "EA-03 FD-03 / CE-13", PG 008 test |
| R-04 | Finite, durable denial predicates | EA-03 brief | Every denial reason is a pure function of stored receipts, balance, ownership and time | reachability (Sprint 02) |
| R-05 | Two lifetime grants, 500 G cumulative, 7-day cooldown | D7 | policy + receipt guard | policy + PG |
| R-06 | Sponsored 20/10/5 G, 35 G per rolling 7 days, 24 h between claims, curve frozen | EA-03 brief; FD-04 (accept, monitor) | policy `sponsoredPayout`, history check | policy + PG |
| R-07 | Zero recovery XP | D7 | receipts `xp = 0`, DB check | all suites |
| R-08 | Assessment 30 min submit / 60 min use / 24 h retry; score ≥ 80 | EA-03 brief | `recovery-assessment-candidate.mjs` | `ea02-recovery-integration.test.mjs` |
| R-09 | Atomic evidence revalidation; server-generated, founder-, version- and history-bound evidence | EA-03 brief | claim re-reads assessment and history inside the founder lock; receipt guard re-checks | PG concurrency tests |
| R-10 | Verified asset/obligation evidence only; no invented valuations, no liquidation | EA-03 brief | ownership read from `v2_businesses`; no valuation code exists | code review |
| R-11 | Artificial distress → education only | EA-03 brief; FD-05 | discipline adds one lesson, never denies or charges | `recovery-discipline` tests |
| R-12 | Balance-at-resolution evidence | **FD-05** | `balance_at_resolution_g` (draft 008) + trigger `v2_resolution_balance_match`; memory twin | `ea03-suite.mjs` FD-05 |
| R-13 | 750 G business entry; Scheduled recommended; Flexible disclosed, not hidden | D3; **FD-02** | `supplier-risk.mjs`, `market-view.mjs`, `founder-hub-view.mjs` | `ea03-suite.mjs` FD-02, `ea03-expansion.e2e.mjs` |
| R-14 | Insolvency bands: < 5 % target, 5–8 % monitoring, > 8 % review; four cells separate | EA-03 brief | econometrics reports (cell-level only) | report |
| R-15 | Capacity expansion: 300 G, +4 (10→14), Level 6, ≥ 5 settled cycles, ≥ 100 G cumulative net, ≥ 250 G after | D5 | `server/v2/expansion.mjs` | `ea03-suite.mjs` |
| R-16 | Expansion blocked by **current** financial distress, not by past recovery | **FD-07** (replaces D5 "no active recovery restriction") | `financial_distress` = D7 health ≠ healthy | `ea03-suite.mjs` "recovered founder" |
| R-17 | Story Mode: 5 chapters, 100 G/50 XP + 50 G/25 XP, 150/75 per chapter, 750/375 campaign, combined Origin + Story 3,250 G | D2, D6 | `story-mode-candidate.mjs` | `ea03-candidates.test.mjs` |
| R-18 | Story scoring and mastery thresholds | **Unspecified** (D2) | `STORY_SCORING = null` → closed | same |
| R-19 | Delegated operations: Level 6, 5 cycles, one conservative/balanced op, 1 per 24 h inside the 2-cycle limit, ≥ 100 G remaining, ≤ 24 h authorization, no renewal or backlog, same engine, zero XP | D8; **FD-08** | `delegated-operations-candidate.mjs` | `ea03-candidates.test.mjs` |
| R-20 | Delegated reservation / cancellation / expiry / timing semantics | **Unspecified** (D8) | `DELEGATED_SEMANTICS = null` → closed | same |
| R-21 | Beta: founder-only, approved accounts, 18+, not public, no invitations | **FD-11** | `server/beta-access.mjs` (allowlist); age is a policy attestation (no age data is collected) | `beta-access.test.mjs` |
| R-22 | Account deletion with identity, confirmation, duplicate protection, operator authorization, session revocation, PII removal, record treatment, backup expiry, evidence | **FD-11** | `account-deletion-candidate.mjs`, draft 008 | `ea03-deletion-suite.mjs` (memory + PG) |
| R-23 | Retention periods | **Unspecified** (no source found) | configurable `backupRetentionDays`; proposal in `EA03_BETA_POLICY_PACK.md` | deletion suite |
| R-24 | Support contact | **Unspecified** (founder to confirm) | none invented | — |
| R-25 | Migration 007 only on an isolated rehearsal branch | **FD-09** | no script applies SQL automatically | — |

## 4. Superseded text

| Old text | Replaced by | Why |
|---|---|---|
| D7 "existing founder below 100 G" (read by Sprint 02 as any founder) | R-03 (business owner) | CE-13 |
| D5 "no active recovery restriction" | R-16 (current health) | FD-07; the old clause was undefined |
| Discipline "trailing pause" rule as the only basis | R-12 when every decision carries a recorded balance; the old rule remains the fallback for rows written before 008 | FD-05 |

## 5. Version history

| Version | Date | Change |
|---|---|---|
| 1 | 2026-11 | OC-A-001 D1–D10 approved |
| 2 | 2026-11-29 | Sprint 02 ratified recovery contracts |
| 3 | 2026-12-15 | EA-03: FD-02/03/04/05/07/08/09/11/12/13 applied; missing sources recorded |
