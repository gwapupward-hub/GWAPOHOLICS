# GWAPOHOLICS — Sprint 1 iPhone Telegram QA worksheet

**Status:** FOUNDER-REPORTED FULL GAMEPLAY PASS; independent Preview aggregate ledger checks PASS; fault-injection and release gates still OPEN  
**Test bot:** [@TestGwap_bot](https://t.me/TestGwap_bot)  
**Environment:** authenticated Vercel Preview linked to the private test bot (**never** `?demo=1`)  
**Android:** Deferred by founder decision; do not mark as verified.

## EA-03 v2.1 candidate — physical iPhone checks (NOT YET RUN)

**Candidate commit:** `b89006539126c1c5265237933fec44a039d7e2a2` (exact-commit CI: `docs/empire-ascension/ea-03/EA03_ACCEPTANCE_MATRIX.md`). **Status: NOT EXECUTED.** Automated Chromium/WebKit results are not device evidence.

Prerequisites (founder actions; none done): (1) authorize an isolated test deployment of exactly this commit; (2) set `GWAP_BETA_MODE=restricted` with 1–15 founder-approved IDs (18+, founder-only, no external invitations); (3) point the existing @TestGwap_bot at that deployment. The v2 candidate features below run only under their test flags, so the deployment owner must decide which flags that isolated deployment may set.

| # | Check on device | Expected | Result |
|---|---|---|---|
| E1 | Before opening a business, open the offer and read "Supplier risk in a weak market" | Scheduled marked recommended; both suppliers' weak-market losses shown; nothing pre-selected; no sideways scrolling | |
| E2 | Plan buttons show "worst case −X G" | values match the risk table for your supplier | |
| E3 | Capacity expansion panel (healthy owner, Level 6, 5 cycles, ≥ 100 G net) | tap once → cash −300 G, capacity 14, no XP; a second tap is not offered | |
| E4 | Same panel when below 250 G | lists every missing condition; nothing is charged | |
| E5 | A founder without a business, below 100 G | no Comeback lesson offered; Origin replay offered instead | |
| E6 | Kill Telegram mid-expansion and reopen | exactly one 300 G debit | |
| E7 | Steps 8 (Continue My Story) and 19 (offline operations) | not available (awaiting founder specification) — record as N/A, not FAIL | |

Evidence fields: tester alias, device and iOS version, Telegram version, deployment ID, commit SHA (must equal the candidate), UTC time. Never record Telegram IDs, `initData` or screenshots containing them.

## Read-only deployment baseline (2026-11-15)

Vercel project: `gwap-telegram-business-sim`. Latest inspected READY Preview deployment: `dpl_3xuNUweQitt1mnFzGM3xymxnw9zh`, commit `8ce4ef2baded429fee0de6de40076767c3fc8bfe`, branch `feat/v1-private-beta-release-candidate`, target Preview (`null`). The default branch currently has later changes. **Never assume the Preview contains all changes merged into main.** Re-verify deployed commit and bot-linked URL before executing any acceptance check. No production promotion under this worksheet.

## Evidence record (fill on device)

- Tester alias (not Telegram ID):
- Device type and iOS version:
- Telegram version:
- Preview URL (no token or query secrets):
- Deployment ID and commit SHA:
- UTC timestamp:
- Signed test-bot entry succeeds (PASS/FAIL):
- Evidence links (redacted):
- Critical issues / owner / next smallest action:

## Founder acceptance and independent verification (2026-11-15 ET)

Founder reported completing the entire `@TestGwap_bot` gameplay successfully, with no issues observed. Independent **read-only** Neon Preview aggregate SQL returned 5 distinct completed case IDs, 4 choices per completed case, 0 duplicate user-case run groups and 0 player/latest-ledger balance mismatches. This validates persistent gameplay state and aggregate financial integrity for the inspected Preview branch, not signed session failure modes or the exact device/build identity. Device, Telegram version and Vercel deployment SHA for the founder's session were not reported; leave those fields open.

**Claim discipline:** Do not mark reduced-motion, offline retry, second-device continuity, network fault-injection or backup restore as passed unless separately exercised.

## Five-quest playthrough matrix

For each quest: finish four decisions, check all visible scene transitions, narrator text, tap-to-complete, safe areas and balance; record resulting virtual G balance and any rendering issues.

| Quest ID | 4 decisions | Narration + props | Safe-area + reduced motion | Exactly-once settlement | Evidence |
|---|---|---|---|---|---|
| `streaming-pivot` | Founder-reported pass | Not separately documented | Not separately documented | No duplicates in read-only aggregate | Founder report / aggregate SQL |
| `brand-backlash` | Founder-reported pass | Not separately documented | Not separately documented | No duplicates in read-only aggregate | Founder report / aggregate SQL |
| `supply-shock` | Founder-reported pass | Not separately documented | Not separately documented | No duplicates in read-only aggregate | Founder report / aggregate SQL |
| `founder-runway` | Founder-reported pass | Not separately documented | Not separately documented | No duplicates in read-only aggregate | Founder report / aggregate SQL |
| `inflation-trap` | Founder-reported pass | Not separately documented | Not separately documented | No duplicates in read-only aggregate | Founder report / aggregate SQL |

## Persistence, error and security matrix

Use a separate disposable account/test fixture if reproducing lockout or destructive conditions; do not manipulate real beta-player balances.

- [ ] Force-close Telegram halfway through a quest; reopen and verify same decision and balance.
- [ ] Intermittent network during command: retry gives same result, not a second settlement.
- [ ] Expired session/logout: user is reauthenticated; progress remains attached to the same Telegram identity.
- [ ] Wrong/expired Telegram authentication is rejected; do not copy signed `initData` to evidence.
- [ ] Balance below 100 G: correct lockout and cooldown-based recovery, no repeat reward. Use approved isolated test data.
- [ ] Same-account second-device continuity where safely available (Android still deferred).
- [ ] No screen, response, URL, screenshot or logs expose bot token, session cookie, raw `initData`, database credentials or other private information.
- [ ] Poor-network/short-viewport/fallback accessibility conditions yield recoverable errors and usable controls.
- [ ] No suggestion that virtual G is cash, a released Solana token or withdrawable.

## Gate exit decision

- iPhone all-five quest gameplay: **FOUNDER-REPORTED PASS**; exact device/build metadata OPEN
- Server persistence and settlement: **aggregate SQL PASS** (five unique completed quests, four choices each, latest ledger balances match); explicit signed fault injection OPEN
- WAF legitimate signed post-cooldown check: PASS / FAIL / NOT RUN
- Deployed database TLS verification: PASS / FAIL / NOT RUN
- Isolated offsite restore: PASS / FAIL / NOT RUN
- Monitor incident notification owner: VERIFIED / UNVERIFIED
- Android QA: **DEFERRED — NOT VERIFIED**
- Founder staging approval: PENDING

**Do not call the game production-ready or change `@GwapoholicsBot`, `gwapoholics.ton`, mainnet assets or the production target based solely on this document.** Record failures and evidence in the [Sprint 1 issue](https://github.com/gwapupward-hub/GWAPOHOLICS/issues/28).
