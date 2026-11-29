# Operation Capital — Phase D acceptance report

**Exit status: COMPLETE — OWNER REVIEW REQUIRED.** OC-A-001 D6 (the authoritative XP journal) is integrated into the real founder service, both stores, the authenticated API and the Origin experience and Founder Hub, and verified on the exact candidate. It is **implementation-ready, test-only and not activated**: it cannot be activated in any hosted environment, and no XP exists anywhere outside disposable test databases. Phase E, D5 expansion, Story Mode, recovery and daily or weekly XP are untouched.

## 1. Identity and protections

| Item | Value |
| --- | --- |
| Baseline | `bfbf5fc9d7942857df5d626012fe4f37b6e202b9`, verified equal to `origin/main` |
| Branch | `integration/oc-phase-d`, extended from the founder's candidate `a60638e` over the verified Phase C parent `91881744`; fast-forward pushes only; never reset or force-pushed |
| Code candidate | `933ea6a3d41fae1a46c0c60407c1bc53853321c9` (later commits are documentation and evidence only) |
| Draft pull request | #63, draft, base `main`, **not merged**. PR #62 (Phase C) is also unmerged and untouched. |
| Deployment guard | `vercel.json` unchanged. Vercel shows no deployment for the project since the baseline, the branch or the SHA, checked before the push, after the push and after the pull request was opened. |
| Hosted systems | None touched (no database, Neon branch, backup object or workflow run, credential, bot, domain, token or hosted variable). |

## 2. Mission checklist

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Preflight: main, ancestry, candidate, guards, CI; data-contract review | Done | `PHASE_D_VERIFICATION.md` §1; `PHASE_D_INTEGRATION.md` §2 |
| 2 | Phase C refinements verified, economics preserved, outstanding target documented | Done | integration §8; refinement tests; Phase C browser test |
| 3 | Migration 006: additive, immutable, unique, versioned, canonical sources, ownership, reconciliation, guarded rollback; 001–005 byte-for-byte; generation-6 tooling | Done | integration §3; PostgreSQL database tests; SHA-256 pin |
| 4 | Exactly-once award processing in the settlement transaction | Done | integration §4; service suites on both stores |
| 5 | Historical compatibility; no conversion; ambiguous entitlements escalated | Done | integration §6 (FD-D1 to FD-D6); entitlement audit |
| 6 | Authoritative level provider; threshold and ceiling; Level 5 plus every D3 prerequisite; fail closed | Done | service suite 4, 7; level-boundary tests |
| 7 | Sanitised progression in the Origin experience and Founder Hub | Done | integration §7; view tests; browser tests |
| 8 | Default-off, hosted-denied, Phase B and C guards preserved; no public award command | Done | activation tests |
| 9 | Exhaustive verification and the full journey, Chromium and WebKit, exact-SHA CI | Done | `PHASE_D_VERIFICATION.md` |
| 10 | This report | Done | this file |

## 3. Verification summary (details in `PHASE_D_VERIFICATION.md`)

All four checks succeeded on `933ea6a`: `baseline` (check and 342 unit tests), `postgres-ledger` on PostgreSQL 17 with the new Phase D suite and the **generation-6 populated restore** (all twelve steps), and `mobile-engines` (Chromium and WebKit, **45 / 45**, none skipped). Reconciliation discrepancies, duplicate awards, over-maximum totals and XP issued outside the approved awards are zero in every test and in the restore drill.

## 4. The approved journey, as executed

| Event | XP | Level (rank) |
| --- | ---: | --- |
| Start | 0 | 1 (Beginner) |
| Five first quest completions | +75 each | 2–3 |
| First graduation (also at a verified 0 G) | +400 → 775 | **5 (Founder)**, threshold 700 |
| First Streetwear opening | +200 → 975 | 5 |
| First profitable operation, after a loss and a pause | +100 → **1,075** | **6 (Operator)**, threshold 1,000 |
| Replays, retries, later profits, losses, pauses | 0 | unchanged |

## 5. Defects found and resolved

| # | Defect | Severity | Status |
| --- | --- | --- | --- |
| 1 | The first draft of migration 006 had an unbalanced parenthesis in the reconciliation view. | Low (found on the first apply) | Fixed before any commit |
| 2 | A test forging a milestone award with a `SELECT`-based `INSERT` silently inserted zero rows and would have reported a false "missing rejection". | Medium (test integrity) | Replaced with an explicit `VALUES` forgery; positive controls assert one row |
| 3 | Test SQL used evidence times later than `now()` (the fixtures are dated 2027), tripping the `evidence_at <= awarded_at` check on legitimate inserts. | Low (test) | Awards now follow their evidence by one second |
| 4 | The Phase C browser assertion forbade the word "strong" anywhere in the market panel; the founder-ratified disclosure legitimately contains it, and WebKit's `innerText` of a collapsed `<details>` is not guaranteed to omit it. | Medium (would have failed or hidden a leak) | The no-leak proof now inspects the response body and the panel without the disclosure |
| 5 | An accessible-name check read `innerText`, which is empty for controls inside a collapsed `<details>`, flagging a labelled button. | Low (test) | Uses `textContent` |
| 6 | The hosted-entry static test matched "xp" inside "export". | Low (test) | Word-boundary match |
| 7 | Carried over from Phase C: the forged-cookie construction in the Phase B activation test on `main` is intermittently valid (about 6 %). | Medium (test integrity) | Already fixed on the Phase C branch and copied into the Phase D tests; **`main` carries the intermittent test until Phase C merges** |

No critical or high Phase D defect remains open.

## 6. Decisions the founder must make (not decided here)

| ID | Question | Recommendation |
| --- | --- | --- |
| **FD-D1** | Founders whose verified history predates the journal stay at 0 XP, Level 1, and cannot open a business. How are their entitlements settled? | A separately authorized, idempotent, reviewed procedure that writes journal rows only for verified canonical evidence, rehearsed first on an isolated Neon branch. None is provided. |
| FD-D2 | A founder who crosses the boundary mid-run earns quest XP for later quests but no graduation XP (graduation requires the five quest awards). | Decide with FD-D1; settle entitlements in one procedure, never piecemeal. |
| FD-D3 | A corrupt journal rolls back the command that would have paid it. Queue the award instead? | Keep fail-closed until real data exists. |
| FD-D4 | Quest XP is paid for any first completion, including the `collapse` band. | Confirm. |
| FD-D5 | Legacy per-cycle XP is retired and never converted (closes conflict C1). | Confirm. |
| FD-D6 | Ranks above Level 10 are not approved; the view shows "Unranked". | Approve before any later award is activated. |
| FD-C8 (carried) | At minimum entry capital the flexible supplier remains above the < 5 % insolvency target (7.58 % conservative, 12.23 % adaptive). | Unchanged and documented; decide whether the target binds both suppliers or the choice needs stronger disclosure. |

## 7. Limitations and unknowns

Synthetic founders, not players or telemetry; local PostgreSQL 16 against CI 17 against Preview 18; WebKit only in CI; no physical-device or real-Telegram evidence; no hosted Neon rehearsal, so **how many real founders hold pre-journal history is unknown** (the audit script reports it on a copy); offsite backup recoverability (issue #30) remains unverified and the backup workflow was not run; the one-line change to `preview-backup.yml` is detection-only but touches a backup file and should be reviewed on its own commit; mutation checks were run against the memory-twin suite (the same suite runs on PostgreSQL, but the mutants were not re-run there); the progression copy has not had a content or accessibility review beyond automated checks.

## 8. Gates before any activation

1. Founder answers to FD-D1 to FD-D6 and the carried FD-C8.
2. A separately authorized, isolated Neon rehearsal of migrations 003–006 and the restore drill (issue #30).
3. A separately authorized change that removes the Vercel guard and decides how the test-only gate is replaced. None of this is authorized now.
4. The physical-device and real-Telegram acceptance already planned for the end of v2.1.

## 9. Authorization statement

No economy activation, live database mutation, merge, Preview or production deployment, bot change, token issuance, D5 expansion, Story Mode, recovery grant, daily or weekly XP, or Phase E work occurred. Only disposable local and CI databases were used. Deployment guards were preserved, the draft PR remains open and unmerged, and no existing branch was reset or force-pushed. **I did not advance beyond Phase D.**
