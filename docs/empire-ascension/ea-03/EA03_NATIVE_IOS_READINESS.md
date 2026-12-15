# EA-03 — Native iOS and gameplay acceptance readiness

**Automated evidence only. No physical iPhone has run this candidate; G19 stays pending.** No test deployment was made and no tester invited.

## 1. 22-step founder journey (re-verified)

Legend: **V** automated test on the candidate · **V-gated** verified, runs only under test gates · **I** architecture verified, execution closed pending policy · **D** device-only evidence still needed.

| # | Step | Status | Evidence |
|---|---|---|---|
| 1–7 | Opening → identity → Origin → five quests → completion → starting capital → pathway | V | unchanged from EA-02 (`EA02_FOUNDER_BRIEFING.md` §2), re-run on the candidate |
| 8 | **Continue My Story** | **I** | `story-mode-candidate.mjs`; scoring unspecified (`EA03_STORY_MODE_SPECIFICATION.md`) |
| 9 | Replay Origin | V | Phase B/C suites; also the pre-business recovery route (FD-03) |
| 10–17 | Build My Empire → eligibility → first business → supplier (now with risk disclosure) → inventory → operations → P&L → XP | V / V-gated | Phase C/D suites; `ea03-expansion.e2e.mjs` FD-02 |
| 18 | **Capacity growth** | **V-gated** | `ea03-suite.mjs` (memory + PG), `ea03-expansion.e2e.mjs` |
| 19 | **Offline operations** | **I** | `delegated-operations-candidate.mjs`; D8 semantics unspecified |
| 20–22 | Distress → recovery → sustainable operations | V-gated | EA-02 suites; FD-03 adds the business-owner rule; recovered founder can expand (step 18) |

19 of 22 verified (18 and 20–22 under test gates); steps 8 and 19 await policy details.

## 2. Automated mobile and browser runs

| Suite | Local (this session) | CI |
|---|---|---|
| All 10 browser suites (`tests/browser/*.e2e.mjs`: opening, secure Telegram auth, Origin, full season, Phase C incl. lost-response recovery, Phase D, settings/accessibility, mobile engines, EA-02 recovery, EA-03), mostly at 320 × 640 with touch and reduced motion. Audio lifecycle is covered by unit tests (`audio-director`, `tone-adapter`), not in a browser | 25/25 Chromium tests pass; the 4 WebKit-only tests cannot run locally (WebKit not installed here) | Chromium + WebKit: see `EA03_ACCEPTANCE_MATRIX.md` (mobile-engines job on the candidate) |
| New `ea03-expansion.e2e.mjs` (2 tests per engine) | 2/2 Chromium | Chromium + WebKit in CI |
| Economic concurrency, idempotency, interruption | memory + PG suites | postgres-ledger job |

Performance: no new animation was added; the new panels are static HTML. The 60 FPS target was not re-measured in EA-03.

## 3. Physical iPhone package

`docs/IOS_QA_RUN_SHEET.md` now has an **EA-03 candidate section** listing the exact commit, the device checks for steps 8/18/19 and the new panels, and the evidence fields. Running it needs:
1. Founder authorization for an isolated test deployment of the candidate (no deployment was made).
2. The beta allowlist (`GWAP_BETA_MODE=restricted`, 1–15 founder-approved IDs) on that deployment.
3. The existing @TestGwap_bot pointed at that deployment (no new bot).
