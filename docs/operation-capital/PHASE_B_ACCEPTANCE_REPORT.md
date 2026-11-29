# Operation Capital — Phase B acceptance report

**Exit status: COMPLETE — OWNER REVIEW REQUIRED.** Phase B (OC-A-001 D1, Origin scoring and capital) is implemented, integrated and verified in isolation. It is **implementation-ready, not activated**. Phase C has not been started and needs separate founder approval.

## 1. Baseline, head and protections

| Item | Value |
| --- | --- |
| Pinned baseline | `3e6fc4ce70830c280780c414e2d58a87b61ccec1`, verified equal to `origin/main` (merge of PR #60) |
| Branch | `integration/oc-phase-b` (created from the baseline; never force-pushed; remote branch never reset) |
| Deployment guard | `vercel.json` unchanged for `main` and the unified branch; this branch added in the first commit `1ccdec5` before any push |
| Code candidate | `5d646ff2c9758cd64ef4f92fa991f62843a70508` |
| Draft PR | #61, draft, base `main`, not merged |
| Vercel | no deployment exists for this branch or any of its SHAs (checked after each push and after PR creation) |
| Hosted systems | no live database, Neon branch, backup setting, bot, domain or hosted variable was touched; the only database used was a local disposable PostgreSQL cluster, now removed |

## 2. What was delivered

1. **Ten policies recorded.** `APPROVED_POLICY_REGISTER.md` is the founder's OC-A-001 text, byte-identical to the supplied register; `PHASE_B_ORIGIN_POLICY.md` §1 maps D1–D10 to their implementation status (D1 implemented and inactive; D2–D10 recorded, future). The consolidation register links to it.
2. **Regime-normalized policy.** `origin-v2-regime-normalized` with frozen, audited bounds, integer half-up scoring, fail-closed anomaly handling, and `origin-v1-draft` unchanged.
3. **Cross-version settlement.** One lifetime entitlement; grandfathered nominal best and issued total; in-progress runs finish under their stored policy; unknown or mismatched stored policy and disagreeing entitlement records fail closed; the ledger is never rewritten.
4. **Activation safeguards.** Default off, test-only opt-in, hard denial of every hosted environment.
5. **Evidence.** Actual-engine simulation, independent verifier and paired analysis with stored JSON outputs.
6. **Defect fixed.** The credit telemetry contract rejected the new policy version (see §4).

## 3. Verification summary (details: `PHASE_B_VERIFICATION.md`)

| Area | Result |
| --- | --- |
| 810 case/regime/path combinations vs the real engine | 810 / 810; regime alone determines payoffs (4,457,430 checks, 11,008 seeds) |
| 200,000 paired runs per strategy (actual engine) | completed; paired analysis reproduces the supplied harness exactly |
| Unit tests | 271 / 271 (baseline 234, +37) |
| PostgreSQL ledger / founder (fresh DB) | 1 / 1 and 43 / 43 |
| Concurrency, idempotency, rollback, isolation, resume, authentication, privacy, legacy invariance | covered by Phase B tests on both the memory twin and PostgreSQL |
| Migration compatibility | no SQL changed; apply / re-apply / rollback chain 20 / 20; populated restore passes with a normalized-policy credit |
| Financial reconciliation | zero discrepancies, zero duplicate credits, zero negative balances, zero cap violations in every Phase B test and in the restore drill |
| Chromium regression (local) | 17 pass; 4 WebKit-only tests cannot run locally |
| CI on the exact candidate | see §5 |

## 4. Integration defects and findings

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 1 | `origin_capital_credit_committed` telemetry allowed only `origin-v1-draft`; every normalized settlement was rejected and rolled back. Not visible without the full checkout. | High (blocked the feature) | **Fixed**, covered by tests, event contract documented |
| 2 | Package evidence was a "source-derived projection". Re-running on the real engine reproduced it exactly, and the package's recorded blob SHAs equal the baseline's. | Info | Closed |
| 3 | Normalization removes the worst-play windfall and lets perfect play reach 2,500 in every regime, but residual regime luck for a median path is 201 G and its spread is wider than under the draft (sd 45 vs 36). | Design observation | **Founder decision** (not changed) |
| 4 | Unlimited replays still reward grinding (random-path expected best of 25 = 1,841 G vs 1,335 G for one run). The cap bounds issuance but does not make scoring skill-only. | Design observation | Founder awareness (approved rule) |
| 5 | The client reads `approvalStatus` from the policy description, so the new policy would render as "approved" under the test-only activation. | Low | Open; fix with the activation decision |
| 6 | The shared `computeCredit` helper accepts any integer and caps it; huge values are unreachable because `scoreRun` bounds each quest to 0–500. | Info | Documented; legacy helper unchanged |
| 7 | The founder PostgreSQL suite assumes a fresh database; re-running it on one that already holds 003/004 fails two migration-order tests. | Low, pre-existing | Documented; CI uses a fresh service container |

No critical or high Phase B defect remains open.

## 5. Continuous integration

All workflows ran on the exact code candidate `5d646ff2c9758cd64ef4f92fa991f62843a70508` (PR #61 and the branch push). A job counts as passed only when it completed with `success`; none was skipped or cancelled.

| Workflow / job | Run | Result |
| --- | --- | --- |
| `GWAPOHOLICS CI` / `baseline` (`npm run check`, `npm test`) | 46224611822 (PR), 46224599075 (push) | success, success |
| `PostgreSQL ledger integration` / `postgres-ledger`, `postgres:17.12` service: ledger suite, founder suite incl. all Phase B tests, populated restore into a fresh database | 46224611848 | success; every step success |
| `Mobile browser smoke` / `mobile-engines`, pinned Playwright 1.56.1 image, Chromium and WebKit | 46224611996 | success; **35 / 35** tests pass, 0 failed, 0 cancelled, 0 skipped |

Documentation and evidence files were added after this SHA in separate commits that change no source, test, script, SQL or workflow file. The checks on the final head are listed on PR #61; they are not copied here because a commit cannot contain its own CI result.

## 6. Remaining blockers and unknowns

- **Not activated:** by design. A separately authorized change must decide where and how the policy is enabled; the current gate is local-test only.
- **Founder decisions:** whether 201 G of residual regime luck is acceptable; whether the pilot target (75 % of graduates able to afford the first business) should be remeasured with the current formula once real telemetry exists; handling of `approvalStatus` in the client.
- **Hosted rehearsal and backup recovery (issue #30)** remain unverified and unauthorized.
- **No physical-device, real-Telegram or cohort evidence** exists; none was claimed.
- **D2–D10** remain future work; D2, D7 and D8 contain mechanics the register itself says need review before implementation.
- **Local PostgreSQL 16** was used for most runs; CI runs 17; Preview runs 18.

## 7. Authorization statement

No economy activation, live database mutation, merge to `main`, Preview or production deployment, bot change, token issuance or Phase C work occurred. The deployment guard was preserved and extended to this branch only. The branch and PR remain open for owner review.
