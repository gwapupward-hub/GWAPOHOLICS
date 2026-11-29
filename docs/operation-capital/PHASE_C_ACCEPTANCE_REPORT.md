# Operation Capital — Phase C acceptance report

**Exit status: COMPLETE — OWNER REVIEW REQUIRED.** OC-A-001 D3 (first enterprise) and D4 (operations) are integrated into the real founder service, PostgreSQL store, authenticated API and Founder Hub, and verified on the exact candidate. The integration is **implementation-ready, test-only and not activated**; it cannot be activated in any hosted environment, and the one input it needs to open a business in production (an authoritative founder level) does not exist until Phase D. D5, Phase D and every later phase are untouched.

## 1. Identity and protections

| Item | Value |
| --- | --- |
| Baseline | `bfbf5fc9d7942857df5d626012fe4f37b6e202b9`, verified equal to `origin/main` (merge of PR #61) |
| Branch | `integration/oc-phase-c`, extended from the founder's candidate `24cc81b`; fast-forward pushes only; never reset or force-pushed |
| Code candidate | `95b0f46328899c3bc10e18e8617ac8fa81921c68` (later commits are documentation and evidence only) |
| Draft pull request | #62, draft, base `main`, **not merged** |
| Deployment guard | `vercel.json` unchanged (covers `main` and the unified, Phase B and Phase C branches). Vercel shows no deployment for this branch, its SHAs or the project since the baseline, verified before the first push, after each push and after the pull request was opened. |
| Hosted systems | No live database, Neon branch, backup object, credential, bot, domain, token or hosted variable was touched. Only a local disposable PostgreSQL 16 cluster (since removed) and CI service containers were used. |

## 2. Mission checklist

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Verify main, ancestry, candidate, CI, Vercel protection | Done | `PHASE_C_VERIFICATION.md` §1 |
| 2 | Read the register and continuation specification | Done | register byte-identical to Phase B; continuation read in full |
| 3 | Review the domain for defects and compatibility | Done | `PHASE_C_INTEGRATION.md` §2 (R1–R7); two gate defects fixed, pause reading made explicit |
| 4 | Additive migration for commitments, consumed opportunities, immutable resolutions | Done | migration 005 + guarded rollback; 001–004 untouched; catalogue comparison |
| 5 | Versioned Streetwear template in an isolated test-only configuration; hosted denial | Done | `phase-c-registry.mjs`, `config.phaseC`; 6 hosted/malformed variants denied |
| 6 | Enforce graduation, Level 5, ownership, 750 G, 500 G debit, 250 G left | Done | all inside the founder transaction before the debit; level fails closed |
| 7 | Server-generated, persisted markets and forecasts; no client entropy; no pre-settlement disclosure | Done | one draw, persisted; snapshot-equality proof across hidden markets; 17 injection payloads rejected |
| 8 | Suppliers, plans, costs, revenue, write-down, pause, six-hour cooldown, two per rolling 24 h | Done | 18 supplier/plan/market outcomes through the service; boundaries to the millisecond |
| 9 | Atomic settlement, unique receipts, replay protection, fingerprinting, concurrency, rollback | Done | two-connection races, injected failures at four write points, request-id conflicts |
| 10 | Durable first-business and first-profit evidence, no XP, no level bypass | Done | `v2_milestone_evidence`; no XP column; evidence follows earlier losses |
| 11 | Founder Hub integration | Done | opening requirements, forecast-only panel, receipts; Chromium and WebKit tests at 320 px |
| 12 | Reproducible simulations on the integrated engine | Done | 56 cells × 10,000 founders; 672 founders identical through the real service; `PHASE_C_SIMULATION_REPORT.md` |
| 13 | Unit, PostgreSQL, authentication, authorization, concurrency, idempotency, migration, populated restore, reconciliation, Chromium/WebKit | Done | 312 unit; PostgreSQL 1 + 43 + 30; generation-5 restore; CI 39 browser tests |
| 14 | This report with SHA, CI, results, defects, limitations, gates | Done | this file |

## 3. Verification summary (details in `PHASE_C_VERIFICATION.md`)

All four checks succeeded on `95b0f46`: `baseline` (check and 312 unit tests), `postgres-ledger` on PostgreSQL 17 with the new Phase C suite and the **generation-5 populated restore** step, and `mobile-engines` (Chromium and WebKit, 39 / 39, none skipped). Reconciliation discrepancies, duplicate credits or settlements, negative balances and XP issued are zero in every Phase C test and in the restore drill.

## 4. Economic results (details in `PHASE_C_SIMULATION_REPORT.md`; no value was changed)

- **Per opportunity** the approved numbers give expected nets of +10 / +18 / +15.75 G (scheduled supplier, conservative / balanced / aggressive) and +4.5 / +12 / +23 G (flexible).
- **Baseline markets, 30 days, maximum cadence:** scheduled conservative play ends +599 G on average with 0 % ever below the 100 G floor; forecast-aware play ends +1,475 G (minimum capital) to +1,495 G (typical capital) and is below the floor in 1.34 % of minimum-capital runs.
- **First profit within five completed operations:** ≥ 93 % for every strategy that operates (scheduled) and ≥ 75 % (flexible); a founder who refuses to risk below 250 G at minimum capital never operates.
- **Insolvency target (< 5 %):** met for the scheduled supplier; **not met for the flexible supplier at minimum capital** (conservative 7.58 %, adaptive 12.23 %). Protected strategies reach 0 % in every recession cell but earn little or nothing.
- **Recession stress** (weak 50 %): conservative scheduled play is insolvent in 5.15 % of minimum-capital runs; flexible in 99.3 %. A stress case, not a forecast.
- **Currency:** operations are the only new source of G beyond Origin: about +1,500 G per forecast-aware founder per 30 days, against a 2,500 G lifetime Origin ceiling.

## 5. Defects found and resolved

| # | Defect | Severity | Status |
| --- | --- | --- | --- |
| 1 | The candidate gate needed the full history on every command (unbounded). | High (design) | Fixed: bounded snapshot gate, proven equivalent over 400 random timelines and every boundary instant |
| 2 | The gate's last-number meant "resolved", so an open commitment would have made every legitimate resolution fail. | High (would have blocked settlement) | Fixed and tested (`gateInput`) |
| 3 | Pause interpretation was hard-wired and invisible. | Medium | Made an explicit, disclosed policy field; escalated (FD-C1) |
| 4 | Plan buttons rendered "Stock 6, Pay 100 G, Sell At 22 G Each" (CSS capitalised every word). | Low | Found by the browser test; fixed |
| 5 | **Forged-cookie tests were intermittent (about 6 %).** One failed in CI on this branch; the same construction was merged to `main` in Phase B. | Medium (test integrity) | Fixed in both files; measured 1,220 / 20,000 before and 0 / 20,000 after. **`main` carries the intermittent Phase B test until this branch or the fix is merged.** |
| 6 | A simulation differential harness numbered opportunities from the capped (10-row) history and disagreed with the engine. | Low (harness, not product) | Fixed; 672 / 672 now identical |
| 7 | The backup COPY audit would have ignored the new tables, silently under-verifying a generation-5 backup. | Medium | Fixed in the audit, verifier, restore script and (one `WHEN` branch) the backup workflow's generation detector |

No critical or high Phase C defect remains open.

## 6. Decisions the founder must make (not decided here)

| ID | Question | Recommendation |
| --- | --- | --- |
| **FD-C1** | **Does a pause start the six-hour wait?** Implemented: yes, a pause consumes the opportunity and starts the same wait, never counts as a completed operation, and is disclosed to the player. If a pause were free *and* waitless, forecast-shopping would earn 1.94× more (+3,474 vs +1,795 G in 30 days). | Ratify the implemented reading. This is the proposed interpretation in the continuation specification; it is the more restrictive one, so it needs an explicit yes. |
| FD-C2 | May the 25 / 50 / 25 market odds and 70 % forecast accuracy be shown? | Decide with the disclosure copy. |
| FD-C3 | Level 5 needs the Phase D XP journal. | Keep opening closed until a real provider exists. |
| FD-C4 / C5 | Is the first opportunity available immediately? May an open forecast be held indefinitely? | Confirm; consider an expiry. |
| FD-C6 | 250 G is both the reserve guide and exactly what minimum entry leaves. | Decide whether it stays a guide. |
| FD-C7 | Forecast information makes forecast-aware play very profitable (+1,500 G/month). | Review with pilot data, not by changing numbers now. |
| **FD-C8** | The supplier choice is framed as story but carries economics, and breaks the < 5 % insolvency target for flexible at minimum capital. | Decide whether to disclose it and whether the target applies to both. |

## 7. Limitations and unknowns

Synthetic strategies and a stress distribution of my choosing, not players or telemetry; local PostgreSQL 16 against CI 17 against Preview 18; WebKit only in CI; no physical-device or real-Telegram evidence; no hosted Neon rehearsal; offsite backup recoverability (issue #30) remains unverified and the backup workflow was not run; the one-line change to `preview-backup.yml` is detection-only but touches a backup file and should be reviewed on its own commit; recovery (D7) does not exist, so a founder below 100 G can only replay Origin or pause.

## 8. Gates before any activation

1. Founder ratification of FD-C1 and answers to FD-C2 to FD-C8.
2. Phase D: an authoritative XP journal and level provider (D6), and a decision on how its awards reference the milestone evidence.
3. A separately authorized, isolated Neon rehearsal of migrations 003–005 and the restore drill (issue #30).
4. A separately authorized change that removes the Vercel guard and decides how the test-only gate is replaced. None of this is authorized now.
5. The physical-device and real-Telegram acceptance already planned for the end of v2.1.

## 9. Authorization statement

No economy activation, live database mutation, merge, Preview or production deployment, bot change, token issuance, D5 implementation, XP issuance or Phase D work occurred. Deployment guards were preserved. The draft PR remains open for owner review. **I did not advance beyond Phase C.**
