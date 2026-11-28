# Operation Consolidation — report

**28 Nov 2026 · branch `integration/v21-unified-empire` · draft PR #60 · exact code candidate `26af14902a49fa075b9c011a41cb568456133a8b`.** Commits after that SHA are documentation only. Scope: isolated development and verification. Nothing was merged to `main`, deployed, promoted, or applied to any hosted database, bot or domain.

## 1. Provenance and preflight

| Item | Verified value |
| --- | --- |
| `main` at branch point | `ac8937f16f3f6c9e9a09942dc1f91351fe3fb2fa` |
| #55 head (Empire operations + settings, built from #53 and #54) | `44c64ea7a3a82d3a48d4ad32ff1da891bc3cc533` |
| #57 head (ASCENDANCY opening) | `f754fa4` |
| #58 head (experimental audio director) | `3c73bf87082916478c94fdb886565d3d29117d95` |
| Unified diff vs `main` | 52 commits, 66 files, +2,857 / −248; PR #60 reports `mergeable_state: clean` |

**Dependency graph.** `main` already contains #52 and #56. #53 (settings) and #54 (empire) were merged into #55's branch instead of into `main`, because #52 reached `main` before #53/#54 reached its feature branch. #55 therefore carried settings and Empire work that `main` lacked. #57 touches only `opening-splash.{css,mjs}` and its tests; #58 adds new audio files and wires them in `app.mjs`.

**Why #55 could not merge.** #56 (opening splash) landed on `main` after #55 was cut. A trial merge conflicts in exactly three files — `app.mjs`, `index.html`, `package.json` — and GitHub reported the PR as not mergeable. No other reason was found.

**Integration sequence.** `main` → #55 → #57 → #58, history preserved as merge commits. #49 not merged. No blanket "ours/theirs" resolution.

**Security-sensitive components touched:** `app.mjs` authentication path, `server/v2/{http,founder-service,postgres-founder-store,operations,config}.mjs`, migrations 003/004, backup and restore verification scripts, workflows.

## 2. Conflict register

| # | File | Competing behaviors | Resolution | Reason | Regression coverage |
| --- | --- | --- | --- | --- | --- |
| 1 | `app.mjs` imports | #56: `createOpeningSplash`; #55: `syncTelegramFrame`, player-settings functions, `logoutTelegramSession` | Union | Independent features | `npm run check`, unit, browser |
| 2 | `app.mjs` `authenticatePlayer` | #56: stale-attempt guard, `splash.track`, asset warm-up. #55: failure classification (`authFailureMessage`), `setManualSignout(false)`, background `loadFounder()` | Both kept | Complementary; one prevents stale replies, the other explains failures and honors sign-out | browser: splash gates login, retry without bypass, signout/re-login |
| 3 | `app.mjs` failure screen | #56: `boot-auth-gate` class; #55: escaped message and `remoteFailure` text | Both | Same element, different attributes | `secure-telegram`, splash browser tests |
| 4 | `app.mjs` bootstrap | #56 splash construction; #55 `connecting` guard so a signed-out player is not silently re-authenticated | Both | Preserves sign-out intent | `settings-accessibility` signout test |
| 5 | `index.html` | #56 `opening-splash.css`; #55 fonts, `player-settings.css`, `telegram-fullscreen.css`. #55 no longer mounts the floating sensory controls | Union, **`sensory.css` link omitted** | `createSensoryLayer({ renderControls: false })` removes the overlay it styled | sensory and settings tests |
| 6 | `package.json` `check` | Different `node --check` lists | Union (46 entries) | Every module must be syntax-checked | `npm run check` |
| 7 | `app.mjs` sensory construction (#58) | #58's `createSensoryLayer()` line was stale base text | Kept #55's `renderControls:false` and `loadPlayerSettings()`; added #58's inert audio director | Not a real change | `audio-director`, `tone-adapter` tests |
| 8 | `package.json` (#58) | Added `audio-director.mjs`, `tone-adapter.mjs` | Union | — | `npm run check` |

**Integration defect (not a textual conflict).** After the merge the first-company browser test failed in Chromium while it passed on #55's head. Cause: the test resized a mobile-emulated page to 320×640 while the authentication gate was still booting; with the merged CSS this left the page at 1.23× scale and Playwright's tap landed ~120 px off. The app was not at fault (`elementFromPoint` and a raw touch both hit the Founder tab). Fix: create the context at launch size (commit `26af149`). WebKit is covered by CI.

## 3. Product consolidation

- **Gameplay chain:** Founder Entry → First Business → Operations → Growth is complete as code and gated as a unit. Everything after Origin is dormant until an approved business template exists (`approvedStarterOffer()`), which none does. Gaps are listed in `V2_1_COMPLETION_MATRIX.md`.
- **ASCENDANCY preserved:** `opening-splash.{css,mjs}` unchanged from #57; skip is revealed only after authentication resolves; stale responses are ignored; reduced-motion renders a static alternative; the official silhouette asset is byte-identical (SHA-256 `cd9243dc…f7cf`).
- **Audio and haptics:** presentation layer only; receipts deduplicate cues with bounded memory; disposal is safe; no autoplay; native Web Audio fallback. The Tone adapter is inert and Tone.js is not installed.
- **Settings:** music, effects, haptics, notifications, privacy, terms, logout. Logout clears the session cookie only; progress is server-side.

## 4. Deployment guard

Vercel deploys any non-`main` branch on push, including draft-PR branches. `vercel.json` therefore sets `git.deploymentEnabled` to `false` for this branch and for `main`, committed **before** the first push. After the push and again after PR creation, Vercel's deployment list for the project showed no deployment for this branch or SHA (the newest remained the unrelated docs-branch deployments). The guard changes no branch protection or workflow security rule. **It must be removed in a separate authorized change before merging** or `main` will stop deploying (S1).

## 5. Verification evidence

### 5.1 New, on this candidate

| Check | Environment | Result |
| --- | --- | --- |
| `npm run check` | local Node | pass |
| Unit tests (`node --test tests/*.test.mjs`) | local | 234 / 234 pass, 0 skipped |
| PostgreSQL ledger + founder suites | local PostgreSQL 16.15, disposable cluster | 1 / 1 and 28 / 28 pass |
| Migrations 001→004, idempotent re-apply, rollback chain, re-apply, rollback refusal with data | local disposable | pass |
| Populated dump → fresh database restore, reconciliation, COPY audit | local disposable | pass, identical counts, 0 discrepancies |
| Generation-aware schema verifier (v1-only, 002, 003, 004, fail-closed) | local disposable | pass |
| Chromium browser suites | local, Playwright Chromium | 17 pass; 4 WebKit-only tests cannot run locally (WebKit not installed) |
| CI `baseline` (`npm run check`, `npm test`) | GitHub Actions, run 46195735553 | success |
| CI `postgres-ledger` incl. populated restore step | GitHub Actions, `postgres:17.12`, run 46195735540 | success |
| CI `mobile-engines`, Chromium and WebKit, pinned Playwright 1.56.1 image | GitHub Actions, run 46195735609 | 35 / 35 pass, 0 fail, 0 cancelled, 0 skipped |
| CI `baseline` on push | run 46195662344 | success |

### 5.2 Historical, not re-established by this operation

Results quoted in earlier PR descriptions and `docs/V2_1A_SPRINT2_HANDOFF.md` (for example 28/28 founder tests on PostgreSQL 18.6, restore on 18.7, the read-only Preview inspection of 19 Nov) are historical. This operation re-ran the equivalent suites on the merged code; it did not touch Neon.

### 5.3 Limitations

No physical-device, Telegram-client, 60 FPS or Android result exists; mocked Telegram and mocked APIs only. Local PostgreSQL is 16; CI is 17; Preview is 18. Offsite backup recoverability (issue #30) is unverified.

## 6. Disposition of the other source PRs

| PR | Disposition |
| --- | --- |
| #55, #57, #58 | Integrated into #60; left open and unmodified. |
| #49 | Not integrated (see `NEXT_SPRINT_HANDOFF.md` §3). |

## 7. Architecture decisions made without founder guidance

1. Merge order #55 → #57 → #58, as merge commits, to keep provenance.
2. Omit `sensory.css` because its controls are no longer mounted.
3. Keep both authentication behaviors (#56 guard and #55 messaging).
4. Commit the deployment guard in `vercel.json` before the first push.
5. Fix the failing test by changing the test's setup rather than the product CSS, because the product behaved correctly (evidence above).
6. Leave #49 out, and do not close any PR.
7. Document, not fix, security findings S1–S10 because each needs a product or operations decision.

## 8. Exit criteria

Met: verified state and provenance; conflicts resolved and documented; ASCENDANCY and settings preserved; replay and settlement protections intact (suites pass); migrations verified on disposable databases; audio isolated and inert; no unapproved economics activated; regression suites pass on the exact candidate in CI; no production mutation; draft PR created with no deployment; next sprint defined.

Not met by design (founder gates): approved economics (D1–D4), hosted rehearsal, offsite recovery evidence, physical acceptance. v2.1 is **not** declared complete.
