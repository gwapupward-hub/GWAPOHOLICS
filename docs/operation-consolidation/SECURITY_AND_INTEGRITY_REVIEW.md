# Security and integrity review — unified Empire candidate

**28 Nov 2026 · code candidate `26af149`.** Method: static review of the merged diff against `main` (security-sensitive modules read in full), plus the automated suites listed in `CONSOLIDATION_REPORT.md`. This is **not** a penetration test, a device test or a review of the live Telegram, Vercel or Neon configuration. No secret, connection string, `initData`, Telegram user id or row-level data was read or recorded.

**Result: no critical or high finding in the reviewed scope.** Four medium and several low findings are listed below; none was fixed in this operation unless stated, because each needs a product or operations decision.

## 1. Checked and found sound

| Area | Evidence |
| --- | --- |
| Telegram `initData` validation | `server/telegram-auth.mjs` verifies the HMAC with the bot token and a freshness window; failures return a generic `invalid_telegram_launch`. Unchanged by the merge; covered by `tests/server-http.test.mjs`. |
| Session | `server/session.mjs`: `__Host-` cookie, `HttpOnly; Secure; SameSite=Strict`, ≤ 1 h, HMAC-SHA256 with `timingSafeEqual`, 32-byte minimum secret, optional previous-secret rotation, bounded cookie and token length, strict base64url grammar, BigInt-range check on the identity, no tokens in browser storage. |
| Logout | `/api/logout` requires same-origin and the request header, then clears the cookie. Settings and progress live server-side, so logout cannot delete progress (browser test: re-login preserves balance, ownership and XP). |
| CSRF / origin | Every mutation requires an `https` `Origin` equal to the host, header `x-gwap-request: 1` and `application/json`. |
| Authorization | The founder is derived only from the signed cookie. Client bodies carry command, request id and choice ids; unknown keys are rejected (`exactKeys` per command); bodies capped at 2 KB (`/api/v2/founder`) and 4 KB (`/api/game`). Flag off returns 404 with no body detail. |
| Idempotency and races | Per-founder advisory lock; request fingerprint includes `businessTypeId`/`templateVersion` or cycle parameters; unique opening, cycle and upgrade keys; PostgreSQL suite includes 12 competing opens and separate-pool settlement races (28/28 pass). |
| Financial integrity | DB CHECKs encode the arithmetic of every cycle and upgrade; append-only triggers on all journals; reconciliation view empty after suites and after the restore drill. |
| Telemetry and logs | HMAC-derived `analytics_key`, `source_ref`, `dedupe_key`; no founder or run UUID, Telegram id or `initData` in events. No `console.*` calls under `server/` or `api/`. |
| Dependencies | `package.json` runtime dependency is still only `pg@8.23.1`; the merge changes only the `check` script. No lockfile change. Tone.js is not a dependency. |
| Brand asset | `GWAPOHOLICS_512_single_path.svg` unchanged: SHA-256 `cd9243dc…f7cf`, 3,980 bytes, 512×512, one black path (unit test `official-logo`). |

## 2. Findings

| ID | Severity | Finding | Recommended action |
| --- | --- | --- | --- |
| S1 | Medium | `vercel.json` on this branch disables Git deployments for `main` and this branch. It is a deliberate guard so a draft PR cannot deploy, but merging it would leave `main` undeployed. | Remove the file's `deploymentEnabled` block in a separate founder-authorized commit at merge time. Tracked as D-merge in the handoff. |
| S2 | Medium | Player-facing failure copy in `app.mjs` `authFailureMessage()` names "Preview", the bot token and "an isolated test database". It discloses operational detail to end users and is wrong in production. | Generalize wording before any non-Preview exposure; keep operator detail in logs, not UI. |
| S3 | Medium | Two XP models are unreconciled (see `ECONOMIC_DECISION_REGISTER.md` C1). A future wiring of both could double-grant. | Founder decision D3 before any XP persistence work. |
| S4 | Medium | The Preview-oriented backup workflow cannot prove recoverability: offsite retrieval, decryption and populated offsite restore are not evidenced (issue #30 open). | Complete the restoration drill in `BACKUP_AND_MIGRATION_READINESS.md` before any real player data. |
| S5 | Low | `v2_businesses` has no append-only/immutable-owner trigger. The store never updates it, and composite foreign keys from journals block an owner change once history exists, but a privileged SQL user could still edit a fresh row. | Add an owner-immutability trigger in a later additive migration (005). |
| S6 | Low | `server/http.mjs` `handleGame` maps error classes to HTTP codes by regex on message text. A reworded message could change a 409 into a 503. | Replace with typed errors when `/api/game` is next touched. |
| S7 | Low | No application-level rate limit on `POST /api/session` (the founder command budget protects `/api/v2/founder`). Edge protection is described in `docs/SPRINT3_WAF_PROCEDURE.md` and was not re-verified. | Re-verify the WAF rule at the next Preview rehearsal. |
| S8 | Low | `audio-lab.html` is a static file served with the app; its localhost gate is client-side only. It loads nothing dangerous (no `vendor/tone.mjs` is committed) but is surface that does not need to ship. | Exclude from production output or keep behind the flag when audio work resumes. |
| S9 | Low | `experimental-tone-audio.yml` installs `tone@15` and `esbuild@0.25` as floating ranges. Mitigated: `--ignore-scripts`, actions pinned by SHA, artifact never deployed, runs only on dispatch or the old #58 branch name. | Pin exact versions with a lockfile before any adoption; delete the workflow if Tone is dropped. |
| S10 | Info | Migrations 003 and 004 rename and rebuild `v2_origin_reconciliation_issues` as a chain. Down scripts reverse it and were exercised, but the chain must be rolled back in strict order 004 → 003 → 002. | Documented in the readiness file; never re-apply 002 over 003/004. |

## 3. Integration-specific risks examined

- **Splash vs. authentication.** `SKIP INTRO` appears only after the authentication task resolves; the splash tracks the auth promise with a stale-attempt guard, so an old response cannot sign a newer attempt in (browser tests `splash gates game until verified login`, `authenticated players may skip … without bypassing session checks`, `retry without bypassing auth` pass on Chromium).
- **Signed-out state.** A manually signed-out player is not silently re-authenticated (`remoteStatus` starts as `signedOut`; bootstrap only auto-connects while `connecting`).
- **Audio and haptics.** `createAudioDirector` is constructed with the adapter `{ Tone: null, enabled: false }`; settlement cues fire only from confirmed receipts and are deduplicated by receipt id with bounded memory. `createSensoryLayer({ renderControls: false })` removes the old floating controls. No audio starts before a user gesture; the only `AudioContext` is created lazily in `sensory-layer.mjs`.
- **Local vs. CI differences.** Local PostgreSQL is 16.15; CI uses `postgres:17`; the Preview branch is 18. WebKit cannot run in this environment.
