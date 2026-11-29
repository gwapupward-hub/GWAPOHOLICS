# G1 / G2 — seeded simulation results

**All results are synthetic model output, not player evidence.** Engines: the Phase C business engine (`runFounderPure` and the functions the founder service calls) and an Origin model built only from `cases.mjs`, `game-core.mjs` and the normalised Phase B scoring (it reproduces the pinned Phase B evidence exactly). No approved number was changed. Evidence: `evidence/econometrics/g1-monte-carlo.json` (run hash `d1e07b33…`) and `g2-lifecycle.json`; both are recomputed in part by `tests/gwap-econometrics-g1-g5.test.mjs`.

| Item | G1 | G2 |
| --- | --- | --- |
| Command | `node scripts/gwap-econometrics-g1.mjs --founders 100000` | `node scripts/gwap-econometrics-lifecycle.mjs --founders 10000` |
| Seed / horizon | 20261129 / 30 days | 20261129 / 60 days |
| Scale | 24 cohorts × **100,000** founders (2.4 M paths) + 5 Origin strategies × 100,000 × 10 runs | 19 scenarios × 10,000 founders |
| Policy versions | business policy 2, template 2 (`online-fashion-shop`), XP policy 1, Origin `origin-v2-regime-normalized` | same |
| Source commit | `851ed17` (modules loaded at start; see provenance note in the JSON) | `9745dc5` code, pinned in `dc1f0b1` |
| Runtime | 1,353 s | 170 s |

Assumptions (G1): founders act as soon as an opportunity opens; 1,360 G is the Phase B median-path mean; `novice` (uniform among pause and every affordable plan) and `adversarial-distress-seeking` (largest plan into weak forecasts, otherwise pause) are synthetic strategies defined for this study; paired dice make cells dependent.

## 1. G1 — business cohorts at minimum entry capital (750 G, 250 G after opening)

| Supplier | Strategy | Insolvency (ever < 100 G) | Median capital, day 30 | p10 | First profit by day 30 | Mean net G | Ending above opening |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Scheduled | conservative | **0.00 %** (0) | 850 | 696 | 100.00 % | +600 | 100.0 % |
| Scheduled | adaptive | **1.36 %** (1,362) | 1,742 | 1,235 | 99.84 % | +1,478 | 98.6 % |
| Scheduled | aggressive | 24.66 % | 1,079 | 92 | 98.48 % | +760 | 74.5 % |
| Scheduled | novice | 9.00 % | 1,016 | 246 | 99.43 % | +729 | 90.0 % |
| Scheduled | adversarial forecast-shopping | 1.41 % | 2,046 | 1,433 | 99.73 % | +1,773 | 98.6 % |
| Scheduled | adversarial distress-seeking | 98.49 % | 91 | 88 | 77.30 % | −156 | 0.3 % |
| Flexible | conservative | **7.50 %** (7,495) | 520 | 234 | 99.91 % | +258 | 89.3 % |
| Flexible | adaptive | **12.09 %** (12,086) | 1,492 | 94 | 97.90 % | +1,139 | 87.9 % |
| Flexible | aggressive | 38.10 % | 1,282 | 74 | 93.79 % | +907 | 61.8 % |
| Flexible | novice | 32.14 % | 830 | 78 | 96.00 % | +523 | 67.2 % |
| Flexible | adversarial forecast-shopping | 6.36 % | 2,158 | 1,322 | 98.10 % | +1,805 | 93.6 % |
| Flexible | adversarial distress-seeking | 99.78 % | 90 | 58 | 62.87 % | −166 | 0.1 % |

At typical capital (1,360 G) every non-adversarial cell is ≤ 1.2 % insolvent (flexible aggressive 1.18 %, scheduled aggressive 0.44 %, flexible novice 0.42 %; all others ≤ 0.01 %). Capital was never depleted to exactly 0 G in any cell (a plan cannot be bought below its cost, so balances stop above zero). The median first profit is the first operated cycle in every non-adversarial cell.

**Supplier health against the ratified targets (OC-D-002):** scheduled conservative and adaptive are below 5 %; **flexible conservative is in the 5–8 % monitor band and flexible adaptive is above 8 % (review)**. These remain target misses and release blockers for the flexible supplier at minimum capital. They are not reclassified. The 100,000-founder rates agree with the pinned 10,000-founder Phase C figures (7.58 % and 12.23 %) to within Monte Carlo error.

**Issuance and sinks (per founder, 30 days, minimum capital):** operations are the only new G source beyond Origin. Scheduled adaptive issues +1,478 G net (10,024 revenue − 8,545 operating cost), plus a 500 G setup sink at opening; scheduled conservative +600 G; the adversarial forecast-shopper issues the most (+1,773 G scheduled, +1,805 G flexible). Pausing until the forecast is strong is therefore still the most profitable pattern under FD-C1's pause rule. It is legal, but it is an inflation lever to watch (`exploit.forecast_shopping_pause_share`).

**XP-to-capital divergence.** XP is fixed by milestones (975 at opening, 1,075 = Level 6 after the first profit) while capital varies widely, so the two diverge by design: in scheduled aggressive play 23,147 of 100,000 founders reached Level 6 *and* ended below 100 G; flexible adaptive 9,988. Level 6 is therefore not a signal of financial health.

**Level reachability (exact).** Approved award totals: 0, 75, 150, 225, 300, 375, 775, 975, 1,075 XP → Levels 1, 1, 2, 2, 3, 3, 5, 5, 6. Level 7 needs 1,350 XP (275 short), Level 8 1,750, Level 9 2,200, Level 10 2,700: **unreachable under the current awards** (Level 7 only with the approved but unimplemented introductory Story ceiling of 1,450 XP). Reported, not altered.

## 2. G1 — Origin and business-entry eligibility (100,000 founders per strategy)

| Origin strategy | First run: median G | First run ≥ 750 G | Best of 3 ≥ 750 G | Best of 10 ≥ 750 G | Level 5 below entry after one run |
| --- | ---: | ---: | ---: | ---: | ---: |
| oracle | 2,500 | 100 % | 100 % | 100 % | 0 |
| blind (expected-value) | 2,462 | 100 % | 100 % | 100 % | 0 |
| median | 1,369 | 100 % | 100 % | 100 % | 0 |
| random | 1,338 | 98.69 % | 99.999 % | 100 % | 1,308 |
| worst (collapse) | 0 | 0 % | 0 % | 0 % | 100,000 |

Every graduate is Level 5 (775 XP). Capital is a separate outcome: a founder who always collapses is Level 5 with 0 G for ever (the "Level 5 below entry" population). A random player who replays three times reaches 750 G in 99.999 % of cases.

## 3. G2 — founder lifecycle (10,000 founders per scenario, 60 days)

Implemented policy unless marked **EXPERIMENTAL** (Comeback and Sponsored exist only in the simulator; their assessment is modelled as a pass with probability 0.8 and a passed Sponsored claim pays its full ceiling, an upper bound).

| Scenario | Opened | Level 6 | Owners ever < 100 G | Owners < 100 G at day 60 | Comeback G | Sponsored G | Median capital, day 60 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline (median Origin, scheduled, adaptive) | 10,000 | 10,000 | 0 | 0 | 0 | 0 | 3,844 |
| Novice (random Origin and decisions) | 10,000 | 10,000 | 17 | 0 | 0 | 0 | 2,416 |
| Collapse graduates (0 G, then random replays) | 10,000 | 10,000 | 0 | 0 | 0 | 0 | 2,039 |
| Low-capital plateau (never improves) | 0 | 0 | — | — | 0 | 0 | 0 |
| Low-capital plateau + Comeback (EXP.) | 0 | 0 | — | — | 2,007,500 | 0 | 250 |
| Flexible adaptive, random Origin | 10,000 | 10,000 | 25 | 0 | 0 | 0 | 3,401 |
| Repeated losses: recession, flexible aggressive | 10,000 | 9,969 | 9,986 | **9,948** | 0 | 0 | 85 |
| … + Comeback and Sponsored (EXP.) | 10,000 | 10,000 | 9,986 | 9,436 | 3,342,806 | 987,915 | 86 |
| Owner at 50 G, Origin exhausted | 10,000 | 0 | 10,000 | **10,000** | 0 | 0 | 50 |
| … + Comeback (EXP.) | 10,000 | 10,000 | 10,000 | 2 | 2,021,315 | 0 | 3,220 |
| Owner at 50 G, Origin and grants exhausted + Sponsored (EXP.) | 10,000 | 10,000 | 10,000 | 1 | 0 | 592,675 | 2,351 |
| … assessment pass 0.5 / 1.0 | 10,000 | 10,000 | 10,000 | 2 / 1 | 0 | 606,300 / 585,315 | 2,262 / 2,385 |
| Manufactured distress + recovery (adversarial, always passes) | 10,000 | 10,000 | 6,219 | 1,441 | 1,550,813 | 70,300 | 154 |
| Non-owner at 400 G, random replays | 10,000 | 10,000 | 0 | 0 | 0 | 0 | 3,831 |
| Novice, 0 / 1 / 10 pre-entry replays | 9,854 / 9,999 / 10,000 | same | 17 | 0 | 0 | 0 | 2,404 / 2,416 / 2,416 |

Readings:

1. **The implemented rules strand every Origin-exhausted owner below 100 G** (10,000 / 10,000 for 60 days). This is counterexample CE-1 (G3), now observed as well as proved.
2. **Experimental recovery would remove that lockout**: with Comeback, 2 of 10,000 remain below 100 G at day 60; with Sponsored only, a median 216–288 hours to recover depending on the pass rate.
3. **Recovery does not rescue a structurally losing strategy**: under recession stress with aggressive flexible plans, 99.5 % end below 100 G, and still 94.4 % with every experimental grant, after 334 G of Comeback and 99 G of Sponsored per founder. Recovery funds are spent on the same losing plans. Abuse and coaching rules matter more than grant size.
4. **Manufactured distress pays**: an adversary who loses on purpose collected about 155 G Comeback and 7 G Sponsored per founder (G3 §4 bounds).
5. **Business entry is not a rule barrier**: random Origin play with even one replay opens in 99.99 % of cases; only founders who never improve stay below 750 G (the Capital Bridge question in G3 §5.3).

Not modelled: Story Mode (no engine exists in this repository), educational side activities, a second business or closing a business (not allowed in v2.1).
