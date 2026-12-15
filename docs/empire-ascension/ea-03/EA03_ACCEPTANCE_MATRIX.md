# EA-03 — Acceptance matrix

Candidate: **`b890065`** (`b890065…` full SHA in §3). Statuses: PASS · PARTIAL · FAIL · BLOCKED · NOT EXECUTED · FOUNDER AUTHORIZATION REQUIRED. Implementation alone never earns PASS.

## 1. EA-03 gates

| Gate | Status | Evidence |
|---|---|---|
| EA03-G01 13 founder decisions implemented or accounted for | **PASS** | `EA03_FOUNDER_DECISION_IMPLEMENTATION.md`: 9 done (6 of them inactive behind test gates), 2 closed pending specification, 2 blocked with named dependencies |
| EA03-G02 Canonical recovery specifications restored | **PARTIAL** | Register built from every available source; EA-01A–D, RC, FR, TRA and seed-377 are absent from all branches and history (`EA03_CANONICAL_POLICY_REGISTER.md` §1) |
| EA03-G03 CE-13 remediated | **PASS** (test-gated) | 0 / 3,000 non-owner states; memory + PG service tests; DB trigger |
| EA03-G04 Legitimate pre-business recovery preserved | **PASS** (test-gated) | Origin replay always open, 2,500 G max run ≥ 750 G entry; UI route copy; no new lockout |
| EA03-G05 Artificial distress evidence improved without punishment | **PASS** (test-gated) | Forgery refused (memory + PG); honest max 11.78 % → 10.32 %; no penalty code exists |
| EA03-G06 Supplier risk disclosures | **PASS** (test-gated) | Engine-derived values; Chromium locally; CI Chromium + WebKit (§3) |
| EA03-G07 Flexible blocker accurately retained | **PASS** | 12.09 % / 7.50 % reported per cell; no aggregate; blocker open |
| EA03-G08 Story Mode against approved rules | **PARTIAL** | Ceilings and settlement verified; scoring unspecified → closed |
| EA03-G09 Capacity growth respects current distress | **PASS** (test-gated) | 8 required scenarios on memory + PG; browser test |
| EA03-G10 Offline operations bounded, exactly-once | **PARTIAL** | Contract verified with a labelled hypothetical; D8 semantics unspecified → disabled |
| EA03-G11 Migration 007 isolated rehearsal | **BLOCKED** | Neon API 401; no authorized rehearsal branch. Local disposable PG passes |
| EA03-G12 Lockfile and reproducibility | **PASS** | `package-lock.json`; `npm ci` clean install; CI `npm ci` on the candidate (§3) |
| EA03-G13 Authenticated deletion framework | **PARTIAL** | Verified on memory + PG; v1 tables not covered (DEL-01); retention schedule pending |
| EA03-G14 Complete founder lifecycle | **PARTIAL** | 20 of 22 steps verified (steps 18, 20–22 under test gates); 8 and 19 await specifications |
| EA03-G15 Final exact-candidate CI | **PASS** | §3 |
| EA03-G16 Production protections intact | **PASS** | `vercel.json` deploys off; every new capability refuses Vercel/production; nothing reachable from `api/` |

## 2. G01–G20 re-evaluation

| Gate | EA-02 | EA-03 | Change |
|---|---|---|---|
| G01 Repository reconciled | PASS | **PASS** | PR #45 supersession prepared; #44 retained |
| G02 Recovery integration | PARTIAL | **PARTIAL** | FD-03/FD-05 integrated; hosted activation still needs 007/008 rehearsal |
| G03 Contracts enforced | PASS (gated) | **PASS (gated)** | + business ownership |
| G04 No permanent deadlocks | PARTIAL | **PARTIAL** | non-owner states added; seed-377 still unavailable; live product has no recovery yet |
| G05 Supplier risk | FOUNDER AUTH | **BLOCKED** (retained by FD-02) | disclosure done; target still missed |
| G06 XP/capital reconciliation | BLOCKED | **BLOCKED** | Neon 401 |
| G07 Founder journey | PARTIAL | **PARTIAL** | 19 → 20 of 22 (step 18 added) |
| G08 Offline operations | BLOCKED | **PARTIAL** | contract built, execution disabled pending D8 |
| G09 Database integrity | PASS | **PASS** | + 008 triggers |
| G10 Migration/rollback rehearsals | PARTIAL | **PARTIAL** | local 007 + 008 pass; hosted blocked |
| G11 Offsite restore | BLOCKED | **BLOCKED** | issue #30 open |
| G12 Hosted connection resilience | NOT EXECUTED | **NOT EXECUTED** | needs hosted DB |
| G13 Security acceptance | PARTIAL | **PARTIAL** | CE-13 closed; DEL-01 open |
| G14 Exact-candidate CI | PASS (`f73320b`) | **PASS** (`b890065`) | §3 |
| G15 Automated mobile | PASS | **PASS** | Chromium + WebKit in CI |
| G16 iOS beta package | PARTIAL | **PARTIAL** | run sheet updated; deployment needs authorization |
| G17 Beta policies | PARTIAL | **PARTIAL** | 18+ and founder-only set; retention, support contact, DEL-01, legal review pending |
| G18 Production protections | PASS | **PASS** | |
| G19 Physical device | NOT EXECUTED | **NOT EXECUTED** | |
| G20 Final v2.1 authorization | FOUNDER AUTH | **FOUNDER AUTHORIZATION REQUIRED** | |

## 3. Exact-candidate CI

Candidate `b89006539126c1c5265237933fec44a039d7e2a2` (2026-12-15): **baseline success · postgres-ledger success (PostgreSQL, `npm ci`) · mobile-engines success (Chromium + WebKit, incl. `ea03-expansion.e2e.mjs`)**. The only later commit records this result and changes documentation alone.

Econometrics rerun on the candidate: run hash `5a7825ee…30dd5e`, identical to the committed evidence (HASH_MATCH).

So: **EA03-G15 PASS**, **G14 PASS**, **G15 PASS** (automated; not device evidence).
