# Phase B — simulation report (actual repository engine)

**Mode: actual checkout engine.** This replaces the package's "source-derived projection" result. Scores come from the repository's own `cases.mjs`, `game-core.mjs` (`isShifted`, `chainResult`) and the shipped policy modules, at baseline `3e6fc4ce70830c280780c414e2d58a87b61ccec1`. All strategies are synthetic. They are not players, and nothing here is beta telemetry or production data.

## 1. Reproduce

```
node scripts/simulate-origin-phase-b.mjs            > docs/operation-capital/evidence/simulation-actual-engine.json   # supplied harness, no --projection
node scripts/analyze-origin-phase-b-paired.mjs --against docs/operation-capital/evidence/simulation-actual-engine.json > docs/operation-capital/evidence/paired-analysis.json
node scripts/verify-origin-phase-b-engine.mjs       > docs/operation-capital/evidence/engine-verification.json
```

Fixed xorshift seed `123456789`. Both simulation scripts run in under a second. Evidence files are stored beside this report.

## 2. Validity checks

| Check | Result |
| --- | --- |
| Case/regime/path combinations enumerated against the real engine | **810 / 810** |
| Same-regime seed replicates in the supplied harness | 12,150 / 12,150 identical |
| Independent verifier: seeds scanned × 81 paths | 11,008 seeds, **4,457,430** identical-payoff checks, incl. seeds 0, 2³¹, 2³²−1 |
| Frozen bounds equal engine min/max (10 regimes) | yes; 0 and 500 reachable in all ten |
| Rounding equals BigInt reference at every integer raw value | yes |
| Monotonic within each regime; full run spans 0–2,500 in all 32 regime vectors | yes |
| Draft union bounds equal the min/max over both regimes | yes |
| Paired analysis (independent re-implementation of the same stream) vs supplied harness | identical means, medians, ≥ 750 G share and 2,500 share for all five strategies |
| Supplied package's projection evidence vs actual engine | identical strategy summaries and bounds |

## 3. Results — 200,000 paired runs per strategy (same seeds and paths for both policies)

"Draft" is the unchanged `origin-v1-draft` scoring; "Normalized" is `origin-v2-regime-normalized`.

| Strategy | Draft mean | Normalized mean | Normalized min / p10 / p50 / p90 / max | ≥ 750 G | ≥ 2,000 G | = 2,500 G |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| Deliberate worst | 100.69 | **0** | 0 / 0 / 0 / 0 / 0 | 0 % | 0 % | 0 % |
| Median path | 1,367.87 | 1,359.78 | 1,250 / 1,300 / 1,369 / 1,421 / 1,451 | 100 % | 0 % | 0 % |
| Oracle (best path) | 2,428.14 | **2,500** | 2,500 in every run | 100 % | 100 % | 100 % |
| Regime-blind best | 2,399.77 | 2,465.38 | 2,425 / 2,437 / 2,462 / 2,495 / 2,500 | 100 % | 100 % | 4.565 % |
| Random path | 1,343.97 | 1,335.13 | 179 / 994 / 1,337 / 1,674 / 2,351 | 98.64 % | 0.442 % | 0 % |

**Expected best of 1 / 3 / 10 / 25 complete runs** (independent attempts, empirical distribution):

| Strategy | Draft | Normalized |
| --- | --- | --- |
| Median path | 1,367.87 / 1,398.85 / 1,423.78 / 1,437.94 | 1,359.78 / 1,397.46 / 1,423.65 / 1,436.70 |
| Regime-blind best | 2,399.77 / 2,416.97 / 2,437.37 / 2,440.94 | 2,465.38 / 2,483.34 / 2,495.18 / 2,498.40 |
| Random path | 1,343.97 / 1,554.19 / 1,720.48 / 1,818.86 | 1,335.13 / 1,558.23 / 1,735.84 / 1,841.15 |

**Paired differences (normalized − draft, per run):** worst −100.69; median −8.09 (sd 53.05; higher in 42.7 % of runs, lower in 57.3 %); oracle +71.86 (higher in 98.7 %, equal in 1.3 %, never lower); regime-blind +65.60; random −8.84 (higher 47.3 %, lower 52.3 %). Full distributions (p1–p99, sd, paired percentiles) are in `evidence/paired-analysis.json`.

## 4. What the numbers say

1. **The worst-play windfall is gone.** Under the draft, a run that picks the worst option every time still earned about 101 G on average; under the normalized policy it earns 0.
2. **Perfect play is reachable in every regime.** The oracle path scores exactly 2,500 under all 32 regime vectors; under the draft it averaged 2,428, short of the cap.
3. **Regime luck is not removed for a fixed decision path.** A median-quality path ranges from 1,250 to 1,451 G across regime vectors (exact range **201 G**), with a standard deviation of 45 versus 36 under the draft. A regime-blind best path ranges 2,425–2,500 (75 G). Seed luck is therefore smaller than the spread between a worst and an oracle path (0–2,500), but it is not zero. Whether 201 G of residual luck is acceptable is a founder call; the approved formula was not changed.
4. **Path choice dominates.** For random paths under one fixed regime vector the exact distribution (convolution of the 81-path score sets, no sampling) is mean ≈ 1,299–1,349, sd ≈ 259–266, p10–p90 ≈ 956–1,682. Decision quality, not the seed, drives the result.
5. **Unlimited replays still reward grinding.** A random-path player's expected best rises from 1,335 G (one run) to 1,841 G over 25 runs, slightly more than under the draft (+22 G). The 2,500 G lifetime cap bounds issuance; it does not prove skill-only scoring. Replay rights, cap and formula were deliberately left unchanged.
6. **Shift frequencies.** Empirical regime shares over the 200,000 runs (0.2365, 0.4659, 0.4288, 0.4995, 0.3000 for the five quests) match the analytic shares the harness assumes (0.2381, 0.4667, 0.4286, 0.5000, 0.3000).

## 5. Affordability target (pilot hypothesis only)

The approved target is that at least 75 % of graduates can afford the first business. Phase B only reads that as "reach the D3 entry cash of 750 G (500 G setup + 250 G reserve)". Median-path, oracle and regime-blind strategies reach it in 100 % of runs and random paths in 98.64 %, so the synthetic strategies are comfortably above 75 %. This is not evidence about real players: no beta data exists, and the target must be re-measured against real telemetry. No value was adjusted. No adjustment is proposed beyond the founder question in point 3.

## 6. Limitations

Strategies are synthetic and choose paths with full knowledge of the payoffs (worst, median, oracle) or none (random); real players are neither. Best-of-k assumes independent attempts. The Phase A business simulations are not a substitute for this analysis and were not reused. The harness uses uint32 seeds drawn from a deterministic generator, whereas production seeds come from `crypto.randomBytes`; the hash that maps seed to regime is the same, and the empirical shift shares match the analytic ones.
