# Operation Capital Phase B — Origin policy `origin-v2-regime-normalized`

**Status: design approved (OC-A-001 D1) · implementation ready and verified in isolation · NOT activated.** Phase B is Origin scoring and capital only. Nothing here authorizes activation, a merge, a deployment, a migration on a hosted database, or Phase C.

- **Baseline:** `3e6fc4ce70830c280780c414e2d58a87b61ccec1` (verified equal to `origin/main` on 29 Nov 2026).
- **Founder record:** `APPROVED_POLICY_REGISTER.md` is byte-identical to the register supplied for this phase (SHA-256 `fa4da4c975d5189f72a1555a24ff516f668f87e92b2e0e0d93221631db880ca9`). It is the founder's text and is not edited.
- **Engine provenance:** bounds were derived from `cases.mjs` blob `ca8c1259ffeea117d015a8830b06d54b096e31b0` and `game-core.mjs` blob `edd3b3f159213b571a9223dbfcf344577d578027`. These are the exact blobs at the baseline, and neither file is modified by Phase B.

## 1. The ten approved policies and what Phase B does with them

| ID | Policy (summary of OC-A-001) | Phase B status |
| --- | --- | --- |
| D1 | Origin scoring: 500 G per quest, 2,500 G lifetime, regime-specific bounds, round half up, full-run credit `max(0, min(S,2500) − best)`, unlimited replays | **Implemented, runtime-inactive** |
| D2 | Hybrid Story Mode, five introductory chapters, 3,250 G combined ceiling | Recorded; future work; exact thresholds still need review |
| D3 | First enterprise: Streetwear & Resale (`online-fashion-shop`), 500 G setup, 250 G reserve, ≥ Level 5, ≥ 750 G | Recorded; future (Phase C); template stays inactive |
| D4 | Operations: stock 12 G, three plans, demand tables, six-hour cooldown, two cycles per 24 h | Recorded; future (Phase C) |
| D5 | One 300 G expansion (+4 capacity) | Recorded; future |
| D6 | One account-level XP journal, level curve, ranks | Recorded; **no XP change in Phase B** |
| D7 | Financial health states and recovery grants | Recorded; future (Phase E) |
| D8 | Delegated operations ("Operation Momentum") | Recorded; semantics need specification first |
| D9 | Integrity rules (locks, idempotency, no reroll, reconciliation) | Preserved and re-tested for the Origin path |
| D10 | Internal reliability weights | Recorded; future |

The approved evaluation targets (for example ≥ 75 % of graduates able to afford the first business) are design targets. They are not measured performance.

## 2. Frozen regime bounds (audited from the real engine)

Raw outcome is the sum of the four decision deltas for one quest. Whether a run sees the *shifted* or *unshifted* evidence regime is `isShifted(quest, seed)` on the server-stored seed. The audit enumerated all 81 four-choice paths in both regimes (5 quests × 2 regimes × 81 = **810 combinations**).

| Quest | Unshifted min / max | Shifted min / max |
| --- | --- | --- |
| streaming-pivot | −430 / 480 | −320 / 580 |
| brand-backlash | −400 / 550 | −400 / 550 |
| supply-shock | −910 / 620 | −910 / 700 |
| founder-runway | −890 / 660 | −320 / 730 |
| inflation-trap | −960 / 600 | −960 / 640 |

**Regime alone determines payoffs.** In `game-core.mjs` the seed reaches a payoff only through `resolveChoice → isShifted`; `driverValue` feeds the displayed evidence only. This was confirmed empirically: for 11,008 seeds (0–9,999, 1,000 pseudo-random uint32 values and the edge seeds 0, 1, 2, 7, 2³¹−1, 2³¹, 2³²−2, 2³²−1) every one of the 81 paths returned the identical result within a regime (4,457,430 checks). No additional seed effect exists, so no block was needed.

The unchanged draft's union bounds equal `min`/`max` over the two regimes for every quest, which is why a regime-normalized score can be compared with a draft score in the same nominal G units.

## 3. Scoring rule

`score = floor((2·500·(raw − min) + span) / (2·span))`, `span = max − min > 0`, using safe integers. 0 and 500 are reachable in every regime, the score is monotone in the raw outcome, and a complete run spans 0–2,500 in all 32 regime vectors. An unknown quest, a non-boolean regime, a non-integer raw outcome or one outside the audited regime range throws. These are treated as integrity anomalies: they are never clamped away. Every integer raw value in every range was checked against a BigInt reference implementation.

## 4. Settlement and the version transition

- Credit is `max(0, min(S, 2500) − B)` and the new credited best is `max(B, min(S, 2500))`. A single lifetime entitlement spans policy versions; there are no per-version buckets.
- The final quest, run completion, best update, ledger row, immutable receipt and telemetry commit in the existing founder transaction. Retried identical commands return the committed response, a reused request id with another choice is rejected, and concurrent finalizations credit once (tested on separate connections).
- **Transition decision (implemented as proposed):** the nominal historical credited best and lifetime issued total are grandfathered as they are. Completed draft runs keep their draft scores. An **in-progress run finishes under the policy stored with it**; new runs start under the active policy. There is no re-score, no deduction and no second allowance. A stored policy that is neither the active one nor the active policy's grandfathered predecessor fails closed (`policy_changed`).
- **Fail-closed guard:** before settling under the normalized policy, the stored best and total credited amount must agree and lie within 0–2,500. If they do not, settlement is refused (`origin_reconciliation_required`) and rolls back; the ledger is never rewritten.
- Worked examples verified in tests: 650, 400, 1100, 950, 1600 → +650, 0, +450, 0, +500 (1,600 total); historical best 2,000 with a new score of 1,900 → 0 and 2,300 → +300; a prior 2,500 never pays again.

## 5. Activation safeguards

The policy is *design-approved* in its metadata, but configuration does not rely on that value. `loadV2Config` activates it only when `NODE_ENV === "test"`, `GWAP_V2_PHASE_B_TEST_ONLY === "isolated-local-test-only"` (exact match) and neither `VERCEL` nor `VERCEL_ENV` is set. Otherwise the reason is `policy_inactive`. The draft's acknowledgement flag never unlocks it. Verified: default off, malformed values, every `VERCEL_ENV`, `VERCEL=1` and `NODE_ENV=production` are all denied; a disabled feature returns a bare 404 with no database call; the business registry, operating policy and starter offer stay off. No hosted environment variable was changed.

## 6. Change inventory

| Area | Change |
| --- | --- |
| `server/v2/origin-regime-policy.mjs` (new) | policy version, frozen bounds, scoring, entitlement guard, activation predicate |
| `server/v2/origin-policy.mjs` | registers the new policy, `scoreQuest(…, shifted)` routing, `policyForStoredRun` |
| `server/v2/origin-engine.mjs` | passes `isShifted(quest, seed)` to scoring |
| `server/v2/config.mjs` | activation gate |
| `server/v2/founder-service.mjs`, `hub-view.mjs` | stored-policy resolution, entitlement guard |
| `server/v2/telemetry-contract.mjs` | credit event accepts the new `policyVersion` (**defect fix**) |
| `package.json` | syntax check covers the new modules and scripts |
| Tests and scripts | `tests/v2-phase-b-*.test.mjs`, `tests/support/phase-b-suite.mjs`, `tests/operation-capital-b.test.mjs`, PostgreSQL wiring, three evidence scripts |
| Not changed | `cases.mjs`, `game-core.mjs`, every SQL file, workflows, hosted configuration, XP, businesses, client code |

No migration is required: `v2_origin_runs` already stores `policy_version` (text, ≤ 64) and the seed; `v2_origin_quest_results` stores path, raw result and score, so every score is reproducible from version, seed, quest and path (verified by test).

## 7. Defect found during integration

The supplied package was written without a full checkout and had never run end to end. The first service run failed with `Invalid telemetry property: policyVersion`: the `origin_capital_credit_committed` event allowed only `origin-v1-draft`, so every normalized settlement was rejected and rolled back. The enum now also accepts `origin-v2-regime-normalized`, and the event-contract document was updated.

## 8. Decisions made without founder guidance

1. Naming: kept the suggested `origin-v2-regime-normalized`.
2. Branch: `integration/oc-phase-b`, because the handoff's `feature/operation-capital-phase-b*` prefix was used only for the disposable worktree in which the unmodified applicator ran.
3. The applicator's own `vercel.json` edit was dropped when porting so the existing guard stayed exactly as committed.
4. Out-of-range engine results are rejected, not clamped, for the new policy (the draft keeps clamping).
5. The client still reads `approvalStatus` from the policy description; it would show the new policy as approved under the test-only activation. No UI change was made.
6. The disposable PostgreSQL version was 16; CI uses 17.
