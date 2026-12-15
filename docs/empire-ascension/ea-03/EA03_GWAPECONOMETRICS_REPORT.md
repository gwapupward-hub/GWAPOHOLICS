# EA-03 — GwapEconometrics report

**Evidence class: synthetic simulation of the unchanged engine with assumed player models. No real player data exists.** `policyChanged: false`.

| | |
|---|---|
| Script | `scripts/gwap-econometrics-ea03.mjs` |
| Evidence | `docs/empire-ascension/ea-03/evidence/ea03-econometrics-5k.json` |
| Run hash | `5a7825ee12054905a062a6c487f4fdc7feda1722a018cad87d9e1b54d930dd5e` (hash excludes `sourceCommit`) |
| Source | run on `2cd4ad0` plus the then-uncommitted script, which is committed unchanged in the EA-03 evidence commit; rerun on the candidate to confirm the hash (§5) |
| Seeds | lifecycle 20261129 (5,000 founders × 20 cohorts × 2 bases); Origin xorshift32 123456789 (100,000 runs per profile) |
| Reproduce | `node scripts/gwap-econometrics-ea03.mjs --founders 5000 --out ea03.json` (~8 min) |

## 1. CE-13 remediation (FD-03) — exhaustive, actual `recoveryDecision`

Every balance 0–99 G × grant history (none, one, two) × lesson score (0, 70, 80, 90, 100) × kind, for a founder **without** a business: **3,000 states**.

| Result | Count |
|---|---|
| Comeback allowed without a business | **0** |
| Sponsored allowed without a business before Comeback exhaustion | **0** |
| Control: owners with empty history, balances 0–99, score 100 → Comeback allowed | **100 / 100** |

Deliberate-zero route after FD-03: **enables entry for 0 founders, 0 G gained** (was +250 G, one grant, in EA-02).

## 2. Pre-business recovery route (EA03-G04)

Origin model, 100,000 runs per profile: the maximum single-run score is **2,500 G ≥ 750 G entry**, and replays are unlimited with improvement-only credit. So every pre-business founder has a rule-based path to the 750 G entry; a founder who has not reached it is on a **skill plateau, not a rule lockout**. Honest first runs below 100 G: 0 in every profile. First runs below 750 G: random-play profile 1,343 / 100,000; all other profiles 0. (Synthetic Origin player profiles.)

## 3. FD-05 — discipline lesson rate, trailing-pause rule vs recorded balance

Same cohorts and seeds; only the basis changes. Share of distressed founders who are asked for one extra lesson (a lesson, never a denial):

| Cohort (typical skill unless noted) | Distressed | Trailing rule | Balance evidence |
|---|---|---|---|
| Scheduled aggressive, baseline | 1,298 | 0.54 % | **0 %** |
| Scheduled aggressive, recession | 5,000 | 7.50 % | **0 %** |
| Scheduled novice, baseline | 509 | 1.77 % | 1.77 % |
| Scheduled novice, recession | 4,995 | 7.43 % | 6.81 % |
| Flexible aggressive, baseline | 1,959 | 0.87 % | **0 %** |
| Flexible aggressive, recession | 5,000 | 3.70 % | **0 %** |
| Flexible aggressive, recession (strong / weak skill) | 5,000 / 5,000 | 3.20 % / 4.68 % | **0 % / 0 %** |
| Flexible novice, baseline | 1,762 | 3.46 % | 3.01 % |
| Flexible novice, recession | 5,000 | **11.78 %** | **10.32 %** |
| Conservative and adaptive cohorts (all) | — | 0 % | 0 % |
| **Adversarial distress-seeking** (Scheduled / Flexible) | 5,000 / 5,000 | 95.8 % / 90.3 % | **95.8 % / 90.3 %** |

Reading: every flag on the aggressive cohorts came from forced pauses below 100 G and is gone. The remaining honest flags are novices who genuinely used the forecast backwards (the indicator's purpose). Detection of the adversary is unchanged. Highest honest share: **11.78 % → 10.32 %**. 0 invalid transitions.

Side effect (fewer failed extra lessons → slightly different recovery timing): founders still below 100 G at day 90 change by at most 7 per 5,000 in any cohort, in both directions; the maximum recovery received by any founder in a cohort moves between −12 G (Flexible novice recession 534 → 522) and +7 G (adversarial Scheduled 513 → 520), always within the Sprint 02 bounds (500 G Comeback plus at most 370 G Sponsored in 90 days).

## 4. Supplier risk (FD-02) — unchanged cells, now disclosed

No engine value changed, so the EA-02 100,000-founder cells stand (`ea02-flexible-alternatives-100k.json`, run hash `f2c7b5c0…c201c3`): Flexible + Adaptive **12.09 %** (11.89–12.29), Flexible + Conservative **7.50 %** (7.33–7.66), Scheduled + Adaptive 1.36 %, Scheduled + Conservative 0 %. Bands: Flexible + Adaptive is in **review (> 8 %)**, Flexible + Conservative in **monitoring (5–8 %)**, both Scheduled cells at **target**. Cells are reported separately; no aggregate is used.

What FD-02 changes: the founder now sees each plan's verified weak-market loss before choosing (Scheduled −12/−54/−93 G; Flexible −34/−78/−122 G for conservative/balanced/aggressive). That makes the EA-02 A3 rule ("never risk the last 100 G", 0 % insolvency in simulation) something a founder can actually apply. Whether founders do is a behavioural question that needs real observation; it is **not** assumed here. **The Flexible blocker stays open.**

## 5. Verification still to run on the candidate

Rerun the script on the final candidate and compare the run hash (it excludes the commit id, so identical code must give an identical hash). Result recorded in `EA03_ACCEPTANCE_MATRIX.md`.

## 6. Counterexample register (delta to Sprint 02 / EA-02)

| ID | Status after EA-03 |
|---|---|
| CE-7 Flexible 750 G miss | **Open** (blocker retained; disclosed) |
| CE-8 Sponsored timing incentive | **Accepted, monitored** (ML-01, FD-04) |
| CE-10 residual lesson flags | **Reduced** 11.78 % → 10.32 % max honest; remainder is genuine forecast inversion |
| CE-12 recession losses | **Education only** (FD-13) |
| CE-13 pre-business Comeback | **Closed** (0 / 3,000 states) |
| Seed-377 | **Not reproducible** (no source) |
