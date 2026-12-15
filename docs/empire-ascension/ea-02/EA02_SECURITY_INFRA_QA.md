# EA-02E/F/G/H — Infrastructure, native readiness, security and verification evidence

**Branch:** `claude/gwapoholics-v2-sprint-1-0kr1uk`. Every result is labelled **CI** (GitHub Actions on the exact commit), **local** (this container) or **not executed**. Historical results are not reused.

## 1. Infrastructure and data integrity (EA-02E)

| Check | Result (2026-12-15) |
|---|---|
| Neon API identity, read-only `GET /api/v2/projects/square-mode-74279855` | **401**: the session's injected credential does not authenticate. Same as 2026-11-29. Not retried. |
| Preview game-data aggregate check (AGENTS.md) | **Not executed.** No working Neon credential and no database URL in this session. |
| B2 restore gate (#30) | **OPEN** (last updated 2026-11-18). The rejected restore exception stays rejected. |
| Final production gate (#34) | **OPEN.** |
| Migrations 001–006 | Unchanged; byte hashes pinned by tests (**CI** postgres-ledger passed on `e9259b0`). |
| Draft migration 007 | Apply, re-apply and confirmed-empty rollback exercised on disposable PostgreSQL (**CI** and **local** PG16). Applied to no hosted database. |
| Interrupted operations | **CI + local, memory and PostgreSQL**: injected failures at the receipt or capital write roll back capital and the lesson. Racing claims on two connections pay once. A retried request id replays the stored response and pays nothing. A new id cannot reuse a lesson (`tests/support/recovery-suite.mjs`, `tests/support/ea02-recovery-suite.mjs`). |
| Hosted connection resilience (G12) | **Not executed.** It needs a hosted database. |
| CI reproducibility | `pg` is pinned exactly (`8.23.1`), but **no lockfile** is committed, so transitive versions float between CI runs. Recommendation **SEC-07**. |

### Credentials required (names only; values are never requested in chat)
| Variable | Needed permission | Purpose |
|---|---|---|
| Neon API key (proxy-injected for `console.neon.tech`) | Read-only on project `square-mode-74279855` | B1 identity check, branch inventory. **Currently 401.** |
| `GWAP_HOSTED_REHEARSAL_DATABASE_URL` | Least-privilege rehearsal role (SELECT + MAINTAIN on reconciliation tables, INSERT on `v2_xp_awards`) on a **new** rehearsal branch only | Hosted XP reconciliation rehearsal (S02-A) |
| `GWAP_XP_HOSTED_REHEARSAL=isolated-neon-restore-rehearsal-only` | — (acknowledgement) | Arms the hosted rehearsal |
| `NEON_PREVIEW_BACKUP_DATABASE_URL`, `B2_BACKUP_KEY_ID`, `B2_BACKUP_APPLICATION_KEY`, `B2_BUCKET`, `B2_ENDPOINT`, `AGE_RECIPIENT` | Existing backup workflow secrets (read Preview, write B2) | Backup source for the B2 restore proof (#30) |
| `GWAP_BETA_MODE=restricted`, `GWAP_BETA_ALLOWED_IDS` | Server-only environment on the chosen beta deployment | Founder-only beta admission |

## 2. Native Telegram and iOS readiness (EA-02F)
- **PR #45 reconciled.** The deny-by-default allowlist now lives in `server/beta-access.mjs` on this branch. It gates `/api/session`, `/api/game` and `/api/v2/founder`; PR #45 left the founder API open. It is off unless `GWAP_BETA_MODE` is set and fails closed on any bad configuration (`tests/beta-access.test.mjs`, 6 tests).
- **Recovery UI** keeps no client state. A reload resumes the same lesson from the server, and a retried tap reuses its request id. Implicit form submission cannot reload the page. Lesson questions are labelled fieldsets for VoiceOver. Verified at 320 px with no horizontal overflow (`tests/browser/ea02-recovery.e2e.mjs`).
- **Automated mobile acceptance:** **CI** `mobile-engines` (Chromium and WebKit, iPhone-sized touch contexts) passed on `e9259b0`. Locally only Chromium runs; the four WebKit-only specs cannot launch here.
- **Not executed:** frame-rate (60 FPS) and memory profiling on a device, and real Telegram iOS WebView behaviour (keyboard, background/foreground, haptics). These need a physical iPhone; see `docs/IOS_QA_RUN_SHEET.md` and the beta pack checklist. **Automated browser evidence is not physical-device evidence.**
- No beta deployment and no tester invitation were made.

## 3. Security findings and remediation register (EA-02G)

| ID | Finding | Severity / exploitability | Status |
|---|---|---|---|
| SEC-01 | A cookie issued before an allowlist existed reached `/api/v2/founder`; PR #45 gated only v1 routes | Medium, if a beta ran on PR #45 | **Fixed** (`server/beta-access.mjs` + `server/v2/http.mjs`), regression test added |
| SEC-02 | **CE-13** Pre-business artificial distress: a first Origin run can score exactly 0 G, which qualifies the founder for a 250 G Comeback; a replay is then credited in full | Medium (economic; one time, bounded at 250 G, uses one of two lifetime grants; needs an 80% lesson pass) | **Open: founder decision FD-03.** No silent policy change. |
| SEC-03 | Telegram `initData` is replayable within its 1-hour validity if it leaks | Low (requires leaked launch data; matches Telegram's design) | Accepted; never log `initData` (AGENTS.md) |
| SEC-04 | Sessions are stateless: logout clears the cookie but a copied cookie stays valid until expiry (≤ 1 h). The beta allowlist is checked on every request, so a removed tester loses access immediately. | Low | Accepted for beta |
| SEC-05 | Recovery answers leak, forged balance/score/credit fields, cross-founder lesson use | — | **Verified absent:** exact key allowlists; positional letters only; the attempt is bound to the founder; tests on memory and PostgreSQL |
| SEC-06 | Feature-flag bypass into hosted environments | — | **Verified absent** for Phase B/C/D and recovery: every gate denies `VERCEL`/`VERCEL_ENV`/non-test `NODE_ENV`, and `api/v2/founder.js` passes no recovery store |
| SEC-07 | No lockfile (`package-lock.json`); transitive dependency drift | Low | Open recommendation (commit a lockfile with founder approval, since it changes build inputs) |
| SEC-08 | Production dependency audit | — | `npm audit --omit=dev` on a scratch lockfile of `pg@8.23.1`: **0 vulnerabilities** (local, 2026-12-15) |
| SEC-09 | Rate limiting | — | Per-founder command budget (30/60 s, PostgreSQL) covers recovery commands too (shared receipts). The Vercel WAF rule on `/api/session` was inspected on 2026-11-16; a 429 has not been demonstrated |

Already verified earlier and unchanged by EA-02:
- Telegram HMAC with `timingSafeEqual`, duplicate-field and age checks;
- HttpOnly / Secure / SameSite=Strict cookies with secret rotation;
- same-origin + custom header + JSON content type for every mutation;
- append-only ledger triggers;
- per-founder advisory locks;
- no hidden market or seed in any response.

## 4. Verification on the exact candidate (EA-02H)

| Suite | Where | Result |
|---|---|---|
| `npm run check` (syntax of every module) | local | pass |
| Unit + service suites `tests/*.test.mjs` | local, `84d780a` tree | **386 / 386 pass** |
| EA-02 recovery HTTP suite (memory) | local | 4 / 4 |
| Beta access suite | local | 6 / 6 |
| PostgreSQL recovery + EA-02 HTTP suite | local PG16 | 14 / 14 |
| PostgreSQL Phase C / Phase D / XP reconciliation / hosted-rehearsal core | local PG16 | 30 / 21 / 11 / 1 pass |
| PostgreSQL founder suite | local PG16 | 41 / 43. The two failures depend on state left in the shared local database by other suites; it does not run on a fresh CI database. **CI passes it.** |
| Browser suite, Chromium | local | 23 / 23 Chromium specs pass (incl. `ea02-recovery.e2e.mjs`); 4 WebKit-only specs cannot launch locally |
| **CI** baseline, postgres-ledger, mobile-engines (Chromium + WebKit) | GitHub Actions on `e9259b0` | **all success** |
| Performance (60 FPS), memory, long-session, physical network interruption | — | **not executed** (device-only) |

The final candidate commit and its CI result are in the founder briefing; that is the authoritative G14 record.

### Founder lifecycle profiles

| Profile | Evidence |
|---|---|
| First-time | Origin suites |
| Skilled | Oracle/blind Origin, scheduled-adaptive economics |
| Casual / inactive | Lifecycle simulations; the gates have no time-based decay |
| Distressed | EA-02 HTTP + browser recovery flow |
| Origin-exhausted | Sprint 02 reachability |
| Recovering owner | EA-02 return-to-operating test |
| Adversarial | Forged fields, cross-founder use, CE-13, Sprint 02 anti-farming |

All of this is automated or synthetic. **No real player evidence exists.**
