# Phase D — verification record

Baseline `bfbf5fc9d7942857df5d626012fe4f37b6e202b9` (= `origin/main`, unchanged). **Code candidate `933ea6a3d41fae1a46c0c60407c1bc53853321c9`** on `integration/oc-phase-d` (draft PR #63, base `main`, unmerged). Later commits are documentation and evidence only. Results from earlier SHAs are not reused. A skipped or cancelled job is never counted as a pass. Machine-readable summary: `evidence/phase-d-verification.json`.

## 1. Preflight

| Check | Result |
| --- | --- |
| `origin/main` equals the stated baseline | yes, re-read before the push |
| Ancestry | the founder's candidate `a60638e` and the verified Phase C parent `91881744` are both ancestors of the candidate; the push was a fast-forward; nothing was reset or force-pushed |
| PR #62 (Phase C) | draft, unmerged, untouched |
| Founder candidate CI | `GWAPOHOLICS CI` / `baseline` succeeded on `a60638e` (run 46234640580) |
| Deployment suppression, independent | `vercel.json` is byte-identical to the founder's candidate and covers `main`, the unified branch and the Phase B, C and D branches. The Vercel deployment list (project `prj_CHWo…`) shows **no deployment** for the project since the baseline, for the branch, or for `933ea6a`, checked **before the push, after the push (once GitHub had created the run) and after the pull request was opened**. The draft PR was opened only after these checks. |
| Hosted systems | None touched: no hosted database or Neon branch, backup object, credential, bot, domain, token, Vercel variable or workflow run. Only a local disposable PostgreSQL 16 cluster (removed afterwards) and the CI service containers were used. |

## 2. Local results

| Check | Command | Result |
| --- | --- | --- |
| Syntax | `npm run check` | pass |
| Unit | `node --test tests/*.test.mjs` | **342 / 342**, 0 skipped (313 at the candidate; +29: service 12, activation 9, view 4, Phase C refinements 4) |
| Founder's D6 contract | `tests/v2-phase-d-xp.test.mjs` | 109 assertions, unchanged and passing |
| PostgreSQL ledger / founder | fresh `gwapoholics_ci` | 1 / 1 and 43 / 43 (unchanged by Phase D) |
| PostgreSQL Phase C | own scratch database, migrations 001–005 | 30 / 30 |
| PostgreSQL Phase D | own scratch database, migrations 001–006 | **19 / 19**: byte-for-byte pin of 001–005; the 12 shared behavioural tests; 5 database-level tests; the populated fixture |
| Browser, Chromium | `BROWSER_ENGINES=chromium node --test tests/browser/*.e2e.mjs` | 22 pass; the 4 failures are the WebKit-only tests that cannot launch here (WebKit is not installed) and pass in CI |
| Mutation checks | five deliberate defects against the Phase D service suite | **all five killed** (replays paying, a dropped first-profit award, an honoured injected level, swallowed journal corruption, history gaps treated as corruption) |
| Populated generation-6 restore | `pg_dump` → new database → `verify-restored-backup.sql` with every generation required → COPY audit | verifier `t\|t\|t\|t` and `0\|0\|0\|0\|0`; source and restored COPY counts identical (3 founders, 20 quest results, 4 settlements, 2 milestone rows, **10 XP awards**); a generation-6 audit of an archive without the journal table **fails**; journal defects 0 |

## 3. Continuous integration on the exact candidate

All four checks completed with `success` on `933ea6a`:

| Workflow / job | Run | Result |
| --- | --- | --- |
| `GWAPOHOLICS CI` / `baseline` (`npm run check`, `npm test`) | 46237419284 (push), 46237491620 (pull request) | success, success |
| `PostgreSQL ledger integration` / `postgres-ledger` (`postgres:17`), **every step**: ledger, founder, generation-4 restore, Phase C suite, generation-5 restore, **Phase D suite, generation-6 restore** | 46237491619 | success; all twelve steps success |
| `Mobile browser smoke` / `mobile-engines`, pinned Playwright image, Chromium and WebKit | 46237491588 | success; **45 / 45**, 0 failed, 0 cancelled, **0 skipped** (39 before, plus 3 Phase D tests per engine) |

The checks on the final documentation head are listed on pull request #63; a commit cannot contain its own CI result.

## 4. What the Phase D tests cover

| Requirement | Evidence |
| --- | --- |
| Full journey 0 → 375 → 775 (Level 5, Founder) → 975 → 1,075 (Level 6, Operator), first profit after a loss and a pause | service suite 1 (memory and PostgreSQL); browser test 2 (Chromium and WebKit) |
| Levels 1–30 exact; every XP total 0–23,500; ceiling 30; every valid journal prefix; nothing above Level 6 reachable | activation tests 4–5 |
| Duplicate and unauthorized awards pay nothing: replays, retries, repeated operations, pauses, losses, unsupported kinds, an award command, client fields | service suite 2–3; activation test 7 |
| Level only from the journal; injected providers ignored; a pre-journal graduate cannot open; no graduation shortcut | service suite 4 |
| Business eligibility = Level 5 **and** every D3 prerequisite (graduation, 750 G, one business); 0 G graduation still pays 400 XP but cannot open | service suite (0 G) |
| Atomicity at every award point; the committed market survives a failed first-profit award | service suite 5 |
| Racing connections: opening, resolution and final quest decision each pay once | service suite 6 |
| Corrupt journal fails closed: no number, no level, no opening, no settlement | service suite 7; PostgreSQL damaged-journal verifier test |
| Evidence integrity: append-only, wrong amount, wrong key, unknown policy, unsupported kind, wrong evidence time, replay as "first", another founder's source, out-of-order awards, duplicates | PostgreSQL database tests |
| Historical preservation: every pre-journal row byte-identical; no conversion; entitlements reported; cross-policy replays; mid-run crossing | service suite 8–9 and cross-policy test; PostgreSQL pending-entitlement tests |
| Migration 006 additive, re-runnable, refuses rollback unconfirmed and over history, rolls back when empty, re-applies; 001–005 pinned by SHA-256; no pre-existing catalogue object changed | PostgreSQL database test |
| Authentication and boundary: forged, expired, foreign-secret, wrong-origin and header-less requests never reach or write; a real session earns once; hosted denial | activation tests 1–3, 7–9 |
| Privacy: no UUID, Telegram identifier, source, transaction or award key beyond the policy constants in the progression section | service suite 10; view test |
| Reconciliation: capital, market and XP views empty after every journey | `assertReconciled` in every suite |
| Phase C refinements: disclosure verbatim, figures proven against all 10,000 roll pairs, supplier copy against the approved arithmetic, no hidden-market leak (page identical for weak/normal/strong), flexible-supplier figures pinned | refinement tests; Phase C browser test at 320 px |
| Origin experience and Founder Hub at 320 px; accessible names; no horizontal overflow; journal off = no XP wording | browser tests |

## 5. Not run, and why

| Not run | Reason |
| --- | --- |
| Hosted Neon rehearsal; any hosted database | not authorized |
| Offsite backup retrieval, decryption and restore (issue #30); the backup workflow | not authorized; **not run** |
| Physical iPhone, real Telegram, player cohorts | out of scope |
| WebKit locally | not installed here; covered by the pinned CI image |
| PostgreSQL 18 | local cluster is 16, CI is 17, the Preview branch is 18 |
| Daily and weekly XP, contracts, Story Mode, recovery, D5 expansion, Phase E | not authorized in Phase D |
