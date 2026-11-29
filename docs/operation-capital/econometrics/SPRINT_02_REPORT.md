# Sprint 02: Operation Financial Resilience, acceptance report

Branch `integration/oc-financial-resilience` · draft PR #65 · baseline `89e0be9` · owner candidate `3c026f5`. Everything here is **inactive, isolated and synthetic**.

- No production merge or deployment.
- No hosted or live database mutation.
- No XP or capital issued, and no Telegram bot change.
- No token, Stars, withdrawals or later-phase activation.
- Migrations 001–006 are byte-unchanged (pinned hashes in tests).
- The local rehearsal guard is byte-unchanged (pinned sha256).
- The approved reward curve, the Comeback terms and every economic parameter are unchanged.

## 0. Verdict

| Gate | Result |
| --- | --- |
| Exact-candidate CI | See section 1. Recorded on the pushed head. |
| S02-A hosted rehearsal | **Blocked, explicitly.** The procedure is built and tested locally. Neon API identity is unverified (401). No branch, role, restore or authorization exists. See `S02_A_HOSTED_REHEARSAL.md`. |
| S02-B Comeback engine | Built as an inactive candidate. Memory and PostgreSQL suites pass. Draft migration 007 is ready for review. |
| S02-C Sponsored | Approved curve, 20/10/5 positions, 24 h spacing, 35 G per rolling 7 days, zero XP. All enforced in policy and in the 007 trigger. Scheduling incentive found (section 4). |
| S02-D GwapCoach | Isolated prototype. No new G or XP. Regime-independent, and it never names an unchosen option. |
| S02-E Supplier risk | **830 G** is the lowest opening capital at which both responsible Flexible strategies are below 5% at 100k founders (observed, and upper 95% bound). Existing parameters unchanged. A new threshold needs separate approval. |
| S02-F Verification | 0 permanent rule lockouts across 1,099,133 enumerated states (deterministic, not Monte Carlo). 0 invalid transitions in 100,000 lifecycle paths. One indicator defect found and fixed. |
| Release | **Not release-ready.** The Flexible 750 G miss (CE-7) remains a release blocker, and hosted reconciliation is not rehearsed. |

## 1. Exact-candidate CI evidence

CI results are recorded in the PR #65 body against the exact pushed head SHA. They include:
- unit, browser and PostgreSQL workflows, including the two new PostgreSQL steps;
- the owner's `paired-capital-sweep` job (28 cells, 10k founders, `releaseReady=false`, `policyChanged=false`).

The local reproduction of the CI sweep (`capital-sweep-10k.json`) is byte-identical to the CI log: sha256 `de3605e1…23d4`.

## 2. S02-A Progression integrity

See `S02_A_HOSTED_REHEARSAL.md`.

**Summary.** A distinct hosted procedure exists, with:
- its own acknowledgement and URL variable;
- a digest-bound 0600 authorization;
- GET-only Neon lineage, endpoint, database and role checks;
- a least-privilege server audit;
- clock-skew, future-dated-evidence and clone-hash checks;
- a mandatory rollback drill and independent verification on a fresh connection.

The local guard is untouched.

**Blocker B1–B5.** The next owner action is a working read-only Neon credential.

## 3. S02-B/C Recovery contracts and draft migration 007

### 3.1 Contracts (inactive candidate)

| Contract | File | Key rules |
| --- | --- | --- |
| Policy (owner, unchanged) | `server/v2/recovery-policy-candidate.mjs` | `recoveryDecision` replays and validates the full receipt history. Comeback: below 100 G, top-up to 250 G, 7-day cooldown, ≤ 2 grants and ≤ 500 G. Sponsored opens only for exhausted Comeback or the reserved `economic_ineligibility`, never for cooldown, failure or integrity. Payout `floor(ceiling*(s-60)/40)`. 0 XP. |
| Assessment | `recovery-assessment-candidate.mjs` | Server-issued 10 questions from a 25-question bank. Shuffled options are exposed as positional letters only; canonical ids never leave the server. Score = 10 × correct; pass at 80. Submit within 30 min, use within 60 min, retry after 24 h. Single use. |
| Discipline | `recovery-discipline-candidate.mjs` | "Inverted forecast use" within 7 days: ≥ 2 larger-than-conservative plans into weak forecasts, no operation on a non-weak one, and ≥ 1 voluntary pause on one. **A flag costs one extra lesson and never denies.** Trailing forced pauses are ignored (fix CE-9). |
| Service | `recovery-service-candidate.mjs` | Gated to `NODE_ENV=test` plus an explicit acknowledgement plus no Vercel. Commands: status, start, submit, claim. Idempotent through command receipts with fingerprints. A request-id conflict is refused. Integrity is checked inside the transaction. |
| Stores | `postgres-recovery-store-candidate.mjs`, `tests/support/memory-recovery-store.mjs` | Same per-founder advisory lock as the founder service, so recovery and gameplay serialize. No live pool factory. |

### 3.2 Draft migration 007 (review)

Additive tables: `v2_recovery_assessments`, `v2_recovery_assessment_results` and `v2_recovery_receipts`.

**Guards and checks**
- Composite foreign keys bind each receipt to its own assessment, founder and kind.
- `assessment_id UNIQUE` makes an assessment single-use.
- Score is constrained to 80–100. No XP column exists.
- The BEFORE INSERT guard enforces, even with application code bypassed:
  - a fresh passed assessment, at most 60 min old;
  - Comeback limits, cooldown, exact top-up and sequence;
  - Sponsored eligibility (NULL-safe), 24 h spacing, the active-position ceiling, the exact payout, the 35 G cap and sequence.
- Append-only triggers on all three tables.

**Views**
- The capital-identity view adds recovery credits.
- `v2_recovery_reconciliation_issues` lists defects; zero rows are expected.

**Rollback**
- Refused unless confirmed and the tables are empty.
- Restores the migration-004 view definition exactly (tested).

**Defect fixed during review.** `economic_denial = …` was NULL-unsafe and accepted Sponsored before exhaustion. It is now `IS NOT DISTINCT FROM`.

**Tests**
- `tests/recovery-service-candidate.test.mjs`: 9/9 (memory store).
- `tests/integration/postgres-recovery-candidate.test.mjs`: 11/11. Covers forged receipts, append-only tables, apply, re-apply, rollback and pinned hashes.
- Both stores pass the same suite: retry, cooldown, two grants, the Sponsored 20/10/5 series with re-distress, the weekly limit and expiry, ownership, freshness and kind, injected failures at three points (atomic), racing claims (one wins), integrity refusal, and zero XP.

**Not approved for any hosted database.**

## 4. S02-C Sponsored scheduling incentive and recovery times

The analysis uses `recovery-reachability.json` (runHash `8b29689d…a7`). The actual `recoveryDecision` is the only oracle. It assumes Origin is exhausted and nothing is spent while distressed. Figures are days to reach 100 G from every balance 0–99, shown as max / mean.

| Score | 1st claim G | Earliest permitted | Weekly | Optimal | Balances where earliest is slower than weekly |
| ---: | ---: | --- | --- | --- | ---: |
| 80 | 10 | 100 / 44.03 | 63 / 31.5 | 46 / 21.26 | 75 |
| 84 | 12 | 65 / 27.98 | 56 / 25.76 | 37 / 16.69 | 58 |
| 88 | 14 | 64 / 26.06 | 49 / 21.56 | 33 / 13.95 | 62 |
| 90 | 15 | 63 / 25.42 | 42 / 19.95 | 29 / 13.11 | 64 |
| 92 | 16 | 44 / 18.52 | 42 / 18.48 | 26 / 11.56 | 44 |
| 95 | 17 | 44 / 18.08 | 35 / 17.15 | 25 / 10.98 | 49 |
| 100 | 20 | 35 / 13.05 | 28 / 14 | 19 / 8.45 | 30 |

Scores are multiples of 10 with a 10-question assessment, so only 80, 90 and 100 occur. The other rows are the curve's integer domain. All 21 scores are in the evidence file.

**Finding CE-8 (scheduling incentive).** Under the rolling-position rule, claiming at the earliest permitted moment is slower than claiming weekly for most balances. For example, at score 80 the worst case is 100 days for earliest-permitted versus 63 for weekly. The reason: daily claims keep the 2nd and 3rd positions occupied, so the ceiling stays at 10 or 5 G. An optimal schedule is about 2× faster still.

This rewards knowing the rule rather than skill. It is not a lockout: every balance is reachable under all three schedules. The curve was **not** modified. Options for the owner are in section 10.

## 5. S02-D GwapCoach

**Prototype:** `server/v2/gwapcoach-candidate.mjs`.

**Input:** the five verified quest results of one finalized run.

**Output**
- The weakest quest, with its published lesson and the verdict for the band reached.
- The founder's own choices, with the risk label shown before choosing.
- Reflection prompts and the next action: "replay the full Origin run".
- The settlement rule: best-score delta, 2,500 G lifetime ceiling, no new XP.

**It never echoes:**
- outcome text or cash deltas, because 6 options shift with the market regime;
- unchosen options;
- seeds, regimes, rankings or guarantees.

It takes no seed input. Tests enforce all of this.

**Synthetic evidence** (`gwapcoach-replay-100k.json`, runHash `c6f27bab…0c`). Paired seeds, 3 replays, 100,000 founders.

The behaviour model, an **assumption**: an assisted founder plays the expected-value path on the coached quest only.

| | Unassisted | Assisted |
| --- | ---: | ---: |
| Mean replay credit per founder (3 replays) | 270.16 G | 439.54 G |
| By replay | 148.41 / 73.83 / 47.92 | 283.21 / 99.32 / 57.01 |

- Below 750 G after run 1: 1,359 founders. All 1,359 reached 750 G within 3 replays in both arms.
- Credit stays inside the 2,500 G ceiling. Replays award 0 XP.

This is a model, not player evidence. Real effect requires observation before any adjustment.

## 6. S02-E Supplier risk optimization (capital sensitivity, Bayesian and paired regression)

**Initial sweep** (owner CI job, reproduced byte-identically): 7 capital levels × Scheduled/Flexible × Conservative/Adaptive, 10,000 founders per cell, seed 20261129, 30 days. Values are failure rates in %.

| Cell | 750 | 850 | 950 | 1050 | 1150 | 1250 | 1360 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Scheduled conservative | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| Scheduled adaptive | 1.34 | 0.15 | 0.03 | 0.00 | 0.00 | 0.00 | 0.00 |
| Flexible conservative | 7.58 | 1.27 | 0.14 | 0.05 | 0.01 | 0.00 | 0.00 |
| Flexible adaptive | 12.23 | 3.60 | 1.12 | 0.37 | 0.08 | 0.03 | 0.01 |

**Refinement at 100,000 paired founders per cell**, Flexible, 750–850 G in steps of 10. Both runs started from source `402ea04` (clean). Run hashes: conservative `06a57607…`, adaptive `a8616671…`.

Paired = discordant founders versus the same founder at 750 G (worse / better). Posterior = Beta(1,1).

| Capital | Conservative rate (95% CrI) | P(>5%) | Adaptive rate (95% CrI) | P(>5%) | Adaptive discordance w/b |
| ---: | --- | ---: | --- | ---: | --- |
| 770 | 5.279% (5.142–5.419) | 1.00 | 9.304% (9.126–9.486) | 1.00 | 440 / 3222 |
| **780** | **4.494% (4.367–4.624)** | 4.5e-14 | 8.263% | 1.00 | 326 / 4149 |
| 810 | 2.672% | ≈0 | 5.728% (5.586–5.874) | 1.00 | 163 / 6521 |
| 820 | 2.249% | ≈0 | 5.097% (4.962–5.235) | 0.92 | 133 / 7122 |
| **830** | 1.903% | ≈0 | **4.474% (4.348–4.604)** | 4.4e-15 | 49 / 7661 |
| 850 | 1.302% | ≈0 | 3.487% | ≈0 | 8 / 8607 |

- Jeffreys priors agree to 4 decimal places. Exact McNemar p ≈ 0 for every non-baseline cell.
- No cell deteriorates by more than 0.5 pp, so `blockPendingReview` is false everywhere.
- Adaptive has a small set of founders who succeed at 750 G but fail at a higher capital (the "worse" column). They are path-dependent, not a regression.

**Answer.** Under the unchanged parameters, the lowest opening capital at which both responsible Flexible strategies are below 5% is **830 G**. Conservative alone needs 780 G. This is a candidate only: adopting any new threshold, or any other remedy, needs separate approval. The existing Flexible miss at 750 G remains a release blocker.

**Exact-candidate regression.** `tests/s02-financial-resilience.test.mjs` recomputes the 750 and 830 G cells at 100k at HEAD and requires deep equality with the pinned file.

## 7. S02-F Financial resilience verification

### 7.1 Deterministic reachability

The enumeration uses the actual candidate transitions (`scripts/gwap-econometrics-recovery-reachability.mjs`) and covers 1,099,133 states:
- every partial Comeback history (first grant 0–99 G at every cooldown age 0–8 days) and exhausted histories;
- all 6,337 feasible rolling Sponsored windows (up to 3 claims on distinct days with every payout each position can take);
- every distressed balance 0–99 G;
- the discipline-lesson and failed-attempt restrictions, alone and combined.

The route search uses the minimum passing score (80) and a 365-day horizon.

| Class | Result |
| --- | --- |
| Permanent rule lockout | **0** in the enumerated space. This is deterministic, not Monte Carlo. Assumptions: Origin exhausted, no spending while distressed, day granularity (exact boundaries are unit-tested). |
| Temporary cooldown | Comeback available: ≤ 1 day to the floor. Inside the Comeback cooldown: ≤ 7 days. Sponsored-only: ≤ 117 days at score 80 with earliest-permitted claiming. |
| Skill plateau | Every economic route needs a passing assessment. A founder who never scores ≥ 80 has no route. This is a skill state, not a rule lockout; GwapCoach and the lesson bank are the remedy. |
| Integrity | All 200 integrity-unverified states are refused with `integrity_review_required`. These need operator intervention, never an economic denial. |

### 7.2 Lifecycle rerun with the actual candidate (G2 handoff)

From `recovery-lifecycle-5k.json` (runHash `6fbdab1a…28`): 20 cohorts × 5,000 owners × 90 days, starting at 250 G after opening, with Origin exhausted.

The assessment model is an **assumption**: 10 questions, each answered correctly with probability 0.95 (strong), 0.85 (typical) or 0.70 (weak).

- **Invalid transitions: 0** across 100,000 paths. The oracle never had to refuse an infeasible history.
- **Bounds hold for every founder:**
  - Comeback ≤ 500 G.
  - Sponsored ≤ 215 G in 90 days, against an exact optimum of 370.
  - Total ≤ 571 G.
- **Baseline market:** recovered-episode share 97–100%, stuck at 90 days ≤ 2.1%.
- **Recession:** most owners stay below 100 G at 90 days even with recovery. For example, 4,812 of 5,000 for Flexible conservative. The behaviour model resumes operating straight after each recovery in a negative-expectation market, so small Sponsored payouts cannot offset structural losses.

  This is a **market and behaviour state, not a rule lockout**: a route reopens every day. It is an educational finding (pausing in a recession preserves capital) and a decision item, not a parameter change.
- **Assessment failures** scale with the profile. The weak profile in recession had 256,633 failed attempts, each followed by a 24 h wait. No failure ever denied a later route.

### 7.3 Anti-farming and adversarial loss sequences

| | Honest (all cohorts) | Adversary (manufactured distress, strong scorer) |
| --- | ---: | ---: |
| Max recovery G per founder in 90 days | 571 | 569 |
| Mean recovery G in the baseline market | 2.09–95.49 | 443.43 (scheduled), 485.48 (flexible) |
| Discipline lesson share among distressed | ≤ 11.78% (novice, recession); 0% for conservative and adaptive | 95.8% (scheduled), 90.3% (flexible) |

**Conclusions**
- Manufactured distress cannot extract more than the exact bounds: 500 G Comeback lifetime and ≤ 35 G per rolling 7 days.
- Each recovery unit costs the adversary a fresh passed assessment, and in about 90% of cases a lesson.
- The adversary's gain is non-transferable educational G that it then loses again by design.

The 10k discipline study (`discipline-indicator.json`) is consistent: conservative, adaptive and aggressive honest founders are flagged at 0% at first distress; adversaries at 89.1% (scheduled) and 51.6% (flexible).

### 7.4 Concurrency, rollback, duplicate prevention

These are covered by the shared recovery suite on both stores and by 007:
- racing claims: exactly one wins;
- the same request id replays idempotently, while a conflicting fingerprint is refused;
- injected failures in receipt insert, capital credit and command receipt roll everything back;
- an assessment is single-use (UNIQUE plus guard);
- the 007 rollback is guarded.

For the hosted rehearsal: drill rollback, injected failure, stale-manifest refusal, and verification on a fresh connection.

## 8. Counterexample register (update to G3)

| ID | Status after Sprint 02 |
| --- | --- |
| CE-1 Permanent financial lockout (owner < 100 G, Origin exhausted) | **Resolved in the candidate.** 0 permanent lockouts with the actual transitions (section 7.1). Still reachable in product code until a recovery mechanic is approved and activated. |
| CE-2 Asset-denial gap | Closed by ratification: Sponsored opens for exhausted Comeback **or** reserved `economic_ineligibility`. The enum is reserved and no denial source is approved, so the path is unreachable today (tested). |
| CE-3 Pre-journal progression | Unchanged. Needs the hosted G0 apply. Blocked (S02-A). |
| CE-4 / CE-5 Integrity fail-closed | Recovery also fails closed on integrity (`integrity_review_required`). Needs operator intervention; no automatic path. |
| CE-6 Fixture template | Unchanged, test-only. |
| **CE-7** Flexible 750 G miss | **Open release blocker.** Candidate remedy: 830 G (section 6). Needs approval. |
| **CE-8** Sponsored scheduling incentive | New. Earliest-permitted claiming is slower than weekly; optimal is about 2× faster. Not a lockout. Decision needed (section 10). |
| **CE-9** Discipline flag on forced pauses | New and **fixed**. Pauses after the last operation (below the floor, where nothing is affordable) were counted, which flagged up to 31% of honest distressed founders in recession. Now ignored. The 10k first-distress evidence is byte-identical after the fix. |
| **CE-10** Residual honest lesson rate | New. Forced pauses from an earlier episode inside the 7-day window still count: up to 11.8% of honest founders (novice, recession) get one extra lesson, never a denial. An exact fix needs the balance at each resolution (a later additive data contract); 001–006 are not altered. |
| **CE-11** Skill plateau | New classification. No route without a passing score. Education, not a rule change. |
| **CE-12** Recession non-viability with recovery | New. A behaviour and market state. Recovery cannot offset sustained negative expectation. |

## 9. Security findings (Sprint 02)

1. Assessment answer leak: canonical option ids would have revealed the answer, so positional letters are now used. Uniformity is tested over 2,000 issues.
2. 007 NULL-unsafe Sponsored eligibility: fixed (section 3.2).
3. The hosted procedure cannot be run from CI, Vercel or with local variables set. It refuses pooler hosts, non-verify-full TLS, the protected branches, inherited databases, role or database ownership, privileged membership, UPDATE, DELETE, TRUNCATE, TRIGGER or REFERENCES, settable `session_replication_role`, disabled triggers, other clients, clock skew and future-dated evidence.
4. Roles created in the Neon console are members of `neon_superuser` and are therefore refused. A rehearsal role must be created with SQL (B3).
5. Neither GwapCoach nor any recovery output contains a seed, regime, unchosen option, delta, Telegram ID or founder ID. Evidence files contain aggregates only.

## 10. Remaining decisions (owner)

1. **CE-7 / threshold.** Adopt 830 G (or 780 G for Conservative only), another remedy, or keep the blocker. Separate approval is required.
2. **CE-8.** Accept the rolling-position incentive, or approve a curve or position change. The curve is frozen until approved.
3. **CE-10.** Approve an additive data contract recording the balance at resolution, or accept the residual lesson rate.
4. **CE-12.** Educational recession guidance (GwapCoach content) versus any economic change. Observe before adjusting.
5. **Migration 007.** Review the draft. It is not approved for any hosted database.
6. **S02-A.** Provide B1–B5 (credential, dedicated branch and restore, SQL-created least-privilege role, restore hashes, authorization).

## 11. Next smallest executable action

**Owner:** restore a working read-only Neon API credential for the operator session (S02-A B1). Then repeat the single read-only branch listing to confirm the project inventory before any rehearsal branch is requested.

## 12. Evidence index

| File | runHash (prefix) |
| --- | --- |
| `capital-sweep-10k.json` | file sha256 `de3605e1` (matches CI) |
| `threshold-refinement-flexible-conservative-100k.json` | `06a57607` |
| `threshold-refinement-flexible-adaptive-100k.json` | `a8616671` |
| `recovery-reachability.json` | `8b29689d` |
| `discipline-indicator.json` | as pinned; reproduced identically after CE-9 |
| `recovery-lifecycle-5k.json` | `6fbdab1a` |
| `gwapcoach-replay-100k.json` | `c6f27bab` |
