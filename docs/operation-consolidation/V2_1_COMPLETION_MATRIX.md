# v2.1 completion matrix and roadmap reconciliation

**28 Nov 2026 · code candidate `26af149`.** No percentages are used. v2.1 is **not** declared complete by this consolidation; it is consolidated.

| Status | Meaning here |
| --- | --- |
| VERIFIED | Behavior is covered by automated tests that passed on this candidate (local and/or CI), in the environments named. No device claim. |
| IMPLEMENTED | Code is present and unit-tested, but a decision, flag, approved data or a hosted/device check is still needed before it counts as done. |
| PARTIAL | Part of the scope exists; named gaps remain. |
| BLOCKED | Cannot proceed without a founder decision or an external gate. |
| NOT STARTED | No code. |
| DEFERRED | Intentionally postponed by founder direction. |

## 1. Roadmap A–F

| Release | Status | What is in the candidate | What is still open |
| --- | --- | --- | --- |
| **A · Founder Entry** (Origin, identity, capital) | IMPLEMENTED (core VERIFIED) | Server-issued identity, five cinematic Origin quests, delta-only capital settlement, unlimited replays, Founder Hub behind `GWAP_V2_FOUNDER_HUB`; unit, PostgreSQL and Chromium browser tests pass. | Origin numbers and seed regime unapproved (D1); hosted rehearsal; physical devices. |
| **B · First Business** | IMPLEMENTED, BLOCKED on D2 | One starter business, setup debit plus reserve, supplier decision, ownership, recovery of a lost response; 12-way concurrent open test passes. | No approved template, so no business can open in any environment. |
| **C · Business Operations** | IMPLEMENTED, BLOCKED on D2 | Inventory choice, bounded demand, cost/revenue receipt, cooldown, reconnect-safe receipts. | Operating terms are fixtures; real policy not approved. |
| **D · Growth and Consequences** | PARTIAL | First-cycle XP, history, one capacity expansion. | XP model conflict (D3); no failure/recovery policy (D4); no reliability or consequence events; one upgrade only. |
| **E · Player Refinement** | VERIFIED for the web client in Chromium; WebKit via CI | Settings (music, effects, haptics, notifications, privacy, terms, logout), Escape/focus handling, logout without progress loss, ASCENDANCY opening, reduced-motion path. | Physical iPhone/Android checks DEFERRED to the single end-of-v2.1 acceptance; Android deferred. |
| **F · Integration and Readiness** | PARTIAL | Guarded migrations 001–004, generation-aware verifier, local and CI populated restore, consolidation branch. | Neon rehearsal not run; offsite recoverability categories 4–6 unverified (#30). |

## 2. Feature detail

| Feature | Status | Notes |
| --- | --- | --- |
| V1 cinematic qualification | VERIFIED (Chromium); WebKit in CI | Demo and authenticated flows. |
| Telegram session, logout | VERIFIED (unit, Chromium) | Mocked Telegram only; no physical Telegram claim. |
| ASCENDANCY opening (Act I Origin, Act II Ascendancy "FROM CONCRETE TO CROWN", Act III Secure Entry, ~16 s) | VERIFIED for logic, timing and auth interplay | Skip appears only after auth resolves; stale auth responses ignored; reduced-motion static alternative; exact logo untouched. No 60 FPS or device claim. |
| Settings and privacy surface | VERIFIED (Chromium); WebKit in CI | No unsupported guarantees in copy. |
| Haptics and synthesized audio | IMPLEMENTED | Native Web Audio, gesture-gated, receipt-deduplicated; device behavior unverified. |
| Adaptive audio director | IMPLEMENTED, experimental, inert | Presentation layer only; `Tone: null, enabled: false`. |
| Tone.js runtime | NOT STARTED (by decision) | Follow-up recommendation in `NEXT_SPRINT_HANDOFF.md`. |
| Migrations 003/004 | VERIFIED on disposable PostgreSQL | Hosted rehearsal NOT STARTED. |
| Backup recoverability | PARTIAL / BLOCKED | See `BACKUP_AND_MIGRATION_READINESS.md`. |
| Retention loop, daily challenge, leaderboard, achievement notifications (#49) | NOT STARTED on this branch | #49 not integrated. |
| Failure and comeback mechanics | NOT STARTED | D4. |
| GwapScore, GNS, optional TON Connect, Deal Room, collectibles, v2.2 interfaces | NOT STARTED | Not implemented or activated; see readiness note below. |
| Solana/TON issuance, Stars conversion, real-value exchange, marketplace | DEFERRED (inactive) | No code path. |

## 3. Critical path to a v2.1 acceptance candidate

1. Founder decisions D1 (Origin numbers/seed), D2 (starter business and terms), D3 (XP), D4 (failure/recovery).
2. Approved isolated Neon rehearsal of 003/004 and the restore drill (closes issue #30).
3. Remove the deployment guard and generalize player copy (S1, S2) in a separately authorized change.
4. Private-bot closed-alpha build, then the single consolidated physical acceptance (`FINAL_QA_PLAN.md`).

## 4. v2.2 interface readiness (assessed, not implemented)

The candidate already provides stable seams: append-only journals with receipt ids, a reconciliation view, versioned contracts (`versions.mjs`), reserved telemetry names, and a template registry. Missing before any v2.2 work: an approved XP model (D3) so GwapScore inputs are defined; a wallet-free account identity decision for GNS/TON Connect; a contract for Deal Room counterparties. None is started.
