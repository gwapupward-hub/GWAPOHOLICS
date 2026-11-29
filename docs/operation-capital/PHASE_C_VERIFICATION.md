# Phase C — verification record

Baseline `bfbf5fc9d7942857df5d626012fe4f37b6e202b9` (= `origin/main`, merge of PR #61). **Code candidate `95b0f46328899c3bc10e18e8617ac8fa81921c68`** on `integration/oc-phase-c` (draft PR #62). Later commits are documentation and evidence files only. Results from earlier SHAs, including the Phase B and consolidation runs, are not reused. A skipped or cancelled job is never counted as a pass.

## 1. Preflight

| Check | Result |
| --- | --- |
| `origin/main` equals the stated baseline | yes |
| Branch ancestry | `24cc81b` is exactly one commit above the baseline; extended with normal fast-forward pushes only; never reset or force-pushed |
| CI on the supplied candidate `24cc81b` | `GWAPOHOLICS CI` / `baseline` succeeded (run 46226810651); the PostgreSQL and browser workflows run only on pull requests, so they were first run on this candidate by PR #62 |
| Vercel deployment protection | `vercel.json` covers `main` and the unified, Phase B and Phase C branches and is byte-identical to the branch the founder pushed. Vercel shows **no deployment** for this branch, any of its SHAs, or the project since the baseline, checked before the first push, after each push and after the pull request was opened. |
| `AGENTS.md` | read; no live database, Neon branch, credential, bot, domain or token was touched; disposable local PostgreSQL 16 and CI service containers only |

## 2. Local results

| Check | Command | Result |
| --- | --- | --- |
| Syntax | `npm run check` | pass (new modules and scripts included) |
| Unit | `node --test tests/*.test.mjs` | **312 / 312**, 0 skipped (the candidate had 272; +40: gate 7, service twin 22, HTTP 5, simulation 6) |
| Original domain contract | `tests/v2-phase-c-economics.test.mjs` | 150 assertions pass unchanged |
| PostgreSQL ledger | `postgres-ledger.test.mjs` | 1 / 1 |
| PostgreSQL founder (fresh database) | `postgres-founder.test.mjs` | 43 / 43 (unchanged by Phase C) |
| PostgreSQL Phase C (own scratch database, migrations 001–005) | `postgres-phase-c.test.mjs` | **30 / 30**: 22 behavioural tests shared with the memory twin + 8 database-level tests |
| Populated generation-5 restore | `pg_dump` → new database → `verify-restored-backup.sql` (market schema required) → COPY audit | verifier `t\|t\|t\|t` and `0\|0\|0\|0\|0`; source and restored COPY counts identical (2 founders, 2 businesses, 6 cycles, 10 commitments, 8 resolutions, 4 milestone evidence rows) |
| Migration 005 | apply, re-apply, refuse rollback unconfirmed, refuse rollback over history, confirmed rollback when empty, re-apply, catalogue of every pre-existing table unchanged | pass (database test) |
| Browser, Chromium | `BROWSER_ENGINES=chromium node --test tests/browser/*.e2e.mjs` | 19 pass; the 4 failures are WebKit-only tests that cannot launch here (WebKit is not installed) and pass in CI |
| Real-service simulation differential | `--service-check 12` | 672 / 672 founders identical to the engine |

The migration test needs `CREATE DATABASE`; the shared founder database is never used by Phase C. Re-running the founder suite on a database that already holds migrations 003/004 fails two ordering assumptions of that old suite; every run above used a freshly created database, as CI does.

## 3. Continuous integration on the exact candidate

All four checks completed with `success` on `95b0f46` (pull request #62 and branch push):

| Workflow / job | Run | Result |
| --- | --- | --- |
| `GWAPOHOLICS CI` / `baseline` (`npm run check`, `npm test`) | 46230734606 (PR), 46230731634 (push) | success, success |
| `PostgreSQL ledger integration` / `postgres-ledger` (`postgres:17`), **every step**: ledger suite, founder suite, generation-4 restore, **Phase C suite, generation-5 populated restore** | 46230734547 | success; all ten steps success |
| `Mobile browser smoke` / `mobile-engines`, pinned Playwright image, Chromium and WebKit | 46230734554 | success; **39 / 39**, 0 failed, 0 cancelled, 0 skipped (35 existing + the 4 new Phase C browser runs) |

The checks on the final documentation head are listed on pull request #62; a commit cannot contain its own CI result.

**A CI failure that was a real defect.** On the first pull-request run of `85c8e30`, `baseline` failed one unit test while the push run of the identical commit passed. The test forged a session cookie by changing the *last* base64url character of the 32-byte HMAC; that character carries two padding bits, so about 6 % of cookies (1,220 of 20,000 measured) remained valid and the "forged" request reached the store. The same construction existed in the **Phase B** activation test already on `main`. Both now change the first signature character (0 of 20,000 remain valid) and the identical commit family passed on the next run. The Phase B copy is a latent intermittent failure on `main` until this branch merges.

## 4. What the Phase C tests cover

| Requirement | Evidence |
| --- | --- |
| Opening needs graduation, Level ≥ 5 from a server-owned provider (missing, null, fractional, string, throwing and 4 all fail closed), one business, 750 G; debits exactly 500 G, leaves 250 G; 749 G refused with no write | service suite 1–2, HTTP suite |
| Racing opens (4 attempts over 2 connections) create one business and one debit | suite 3 (both stores) |
| Market committed once; refresh, retry, later or earlier clock and a second connection never reroll; entropy drawn once | suite 5, 17 |
| No pre-settlement disclosure: snapshots with the same forecast are identical whatever the hidden market; no market, roll, demand or supplier-economics key anywhere in the view | suite 6 |
| Supplier, plan and market arithmetic through the service: 2 suppliers × 3 plans × 3 markets settle exactly and reconcile | suite 8–9 |
| Pause is free, consumes the opportunity, makes no sale or receipt, and is allowed at low capital; plans are blocked below 100 G and when unaffordable without consuming the opportunity | suite 10–11 |
| Six-hour cooldown and two completed operations per rolling 24 hours, to the millisecond, including pre-existing cycles; pauses do not count toward the limit but do start the wait | suites 12–13, gate tests |
| Stale, duplicate, wrong-version and cross-account resolutions; retry returns the original receipt; request-id reuse is a conflict | suites 14–15 |
| Racing resolutions and commits across connections settle once | suites 16–17 |
| Rollback: a failure at receipt, resolution, cycle or milestone write restores capital and leaves the same committed market | suite 18 |
| First-profit evidence follows losses, is unique and references the receipt; no XP issued | suite 19 |
| Corrupted history fails closed and never settles | suite 20 |
| Origin entitlement and unlimited replays unchanged after a business exists; legacy v1 rows byte-identical; legacy `operate` unchanged | suites 21–22 |
| Authentication, origin, key allow-list; no client entropy, level, balance, capacity, XP or market field; hosted denial | HTTP suite |
| Database guarantees: append-only, sequential numbering, single open opportunity, resolution and receipt match, composite ownership, milestone source rules, no XP column, reconciliation view | database tests |
| Founder Hub, 320 px: requirements, forecast-only view, settlement with a lost response, six-hour wait, pause, level-4 refusal, no overflow, named controls | browser test (Chromium and WebKit in CI) |

## 5. Not run, and why

| Not run | Reason |
| --- | --- |
| Hosted Neon rehearsal; any hosted database | not authorized |
| Offsite backup retrieval, decryption and restore (issue #30) | not authorized; the backup workflow was **not** run |
| Physical iPhone or real Telegram client; player cohorts | out of scope |
| WebKit locally | not installed here; covered by the pinned CI image |
| PostgreSQL 18 | local cluster is 16; CI is 17; the Preview branch is 18 |
| D5 expansion, XP, recovery, delegated operations | not authorized in Phase C |
