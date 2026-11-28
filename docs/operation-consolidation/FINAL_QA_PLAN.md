# Final QA plan — consolidated end-of-v2.1 acceptance

**28 Nov 2026.** Physical-device and comprehensive acceptance testing is consolidated into one pass at the end of v2.1, on one release candidate, in the **private test bot only**. Android physical testing is deferred by founder direction and must be marked deferred, not passed. Nothing below has been run on a physical device.

## 1. Entry criteria

- Founder decisions D1–D4 recorded and the approved policy version stamped on the candidate.
- Isolated Neon rehearsal completed with redacted evidence (`BACKUP_AND_MIGRATION_READINESS.md` §4); issue #30 evidence in categories 4–6.
- Deployment guard removed and player-facing copy generalized in a separately authorized change (S1, S2).
- All automated suites green on the exact candidate SHA, with skipped or cancelled checks counted as not passed.

## 2. Automated gates (every candidate)

| Gate | Command / workflow | Pass condition |
| --- | --- | --- |
| Syntax | `npm run check` | exit 0 |
| Unit | `npm test` | 0 fail, 0 skipped |
| Ledger and founder on PostgreSQL | `postgres-ledger` workflow | all pass, populated restore step passes |
| Browser, Chromium and WebKit | `mobile-engines` workflow (pinned Playwright image) | every test passes in both engines |
| Brand | `tests/official-logo.test.mjs` | SHA-256 and single-path checks pass |

## 3. Physical acceptance (single pass)

Record tester alias, platform, OS, Telegram version, deployment SHA and URL, policy version, time and outcome per row; mark deferred devices explicitly.

| Area | Checks |
| --- | --- |
| Identity | Launch from the intended test bot only; complete five quests; compare the award with the server receipt; close midway and resume. |
| Opening | Run ASCENDANCY on iPhone; verify skip appears only after sign-in; reduced-motion on; no overflow at the smallest supported width; measure frame pacing with a real profiler before any 60 FPS claim. |
| Business | Review setup and reserve; decline once; confirm one starter and supplier; cut the connection after submission, relaunch, verify one business, one debit, the same decision. |
| Operations | Profit, loss, cooldown, rejected unaffordable choice and expansion; retry from a second session; compare receipts, G and XP on both devices; replay equal, lower and higher scores and confirm only the improvement credits. |
| Audio and haptics | Strings change through decisions; success cue only after confirmed gains; silent and haptic opt-outs; interruption by call or app switch; no autoplay before a tap. |
| Settings | Toggles persist after relaunch; logout cancel, failed logout then retry, relaunch and verify identity, balance, ownership, XP and history. |
| Accessibility | VoiceOver (iOS) and TalkBack (Android, deferred) read scenes and confirmations; keyboard focus order and Escape in dialogs; enlarged text. |
| Recovery | Expired session mid-flow shows a safe message and changes nothing; offline then online. |

## 4. Exit

Defect list classified critical/high/medium/low; no open critical or high; reconciliation view empty on the rehearsal database; founder signs the acceptance record. Any production merge, deployment, database change, bot change or DNS change needs its own explicit authorization.
