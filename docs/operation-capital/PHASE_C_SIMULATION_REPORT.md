# Phase C — business simulations on the integrated economic engine

**What ran.** `node scripts/simulate-phase-c-business.mjs --founders 10000 --service-check 12` (24 min 25 s). Every outcome comes from the functions the founder service imports (`commitOpportunity`, `settleOpportunity`, the gate, `openingDecision`, `milestoneIntent`), so it tests the integrated engine, not a copy of its formulas. Seed `20261129`; dice are paired by `(founder, opportunity number)`, so every strategy faces the same markets. **No approved D3/D4 number was changed**, and none is proposed for change here; findings go to the founder (`PHASE_C_INTEGRATION.md` §8). Evidence: `evidence/phase-c-simulation.json` (56 cells × 10,000 founders, plus the reference table and the pause study).

**Differential.** Before the long run, 672 founders (every strategy, supplier, capital and regime) were driven through the **real founder service** with an in-memory store, using the same dice and decisions, and compared with the engine: identical operated and paused counts, ending balance, first-profit attempt and risk-floor breaches for all 672. The service also numbers opportunities and settles exactly as the engine does.

## 1. Inputs and assumptions (simulation only, not policy)

- 30 days; founders act as soon as an opportunity opens (maximum cadence, so up to two completed operations per rolling day).
- **Baseline** markets 25 / 50 / 25 and forecast accuracy 70 % (approved). **Recession** is a stress distribution, weak 50 / normal 40 / strong 10, fed through the unchanged engine; it is not an approved parameter.
- **Minimum** capital 750 G (leaves 250 G after the 500 G setup). **Typical** capital 1,360 G, the Phase B median-path mean (`evidence/paired-analysis.json`).
- Both suppliers. Strategies see only the forecast, their balance, their supplier and the plan costs: **conservative**, **aggressive** (largest affordable), **adaptive** (plan sized to the forecast), **adaptive-pause-weak**, **protected-250** and **protected-100** (largest plan whose weak-market worst case keeps the balance at or above 250 G or 100 G), and **forecast-shopping** (pause until the forecast is strong, at most 8 in a row).
- Synthetic founders are not players and this is not beta telemetry.

## 2. Engine reference table (exact, from the engine)

| Supplier, plan | Cost | Net if weak / normal / strong | Expected net (25/50/25) |
| --- | ---: | --- | ---: |
| Scheduled, conservative | 100 | −12 / +10 / +32 | +10.00 |
| Scheduled, balanced | 150 | −54 / +18 / +90 | +18.00 |
| Scheduled, aggressive | 180 | −93 / +23 / +110 | +15.75 |
| Flexible, conservative | 100 | −34 / +10 / +32 | +4.50 |
| Flexible, balanced | 150 | −78 / +18 / +90 | +12.00 |
| Flexible, aggressive | 180 | −122 / +52 / +110 | +23.00 |

Capacity 10 caps every strong-market sale at 10 units, so the 12-unit aggressive stock always wastes at least two units (24 G).

## 3. Baseline markets (30 days, 10,000 founders per cell)

First profit = first profitable completed operation, counted over the first five completed operations. "Ever < 100" is the share that at any time fell below the 100 G risk floor.

| Capital, supplier | Strategy | First profit ≤ 5 ops | Ever < 100 G | Day-30 balance p10 / p50 / p90 | Mean net | Ops / pauses |
| --- | --- | ---: | ---: | --- | ---: | --- |
| Minimum, scheduled | conservative | 99.93 % | 0 % | 696 / 850 / 1,004 | +599 | 60 / 0 |
| | adaptive | 99.80 % | 1.34 % | 1,234 / 1,732 / 2,236 | +1,475 | 59 / 1 |
| | aggressive | 98.42 % | 25.02 % | 92 / 1,079 / 1,891 | +756 | 49 / 23 |
| | protected-250 | 0 % | 0 % | 250 / 250 / 250 | 0 | 0 / 120 |
| | protected-100 | 93.84 % | 0 % | 103 / 1,021 / 1,871 | +705 | 45 / 30 |
| Minimum, flexible | conservative | 99.93 % | 7.58 % | 234 / 520 / 762 | +257 | 57 / 5 |
| | adaptive | 97.86 % | 12.23 % | 94 / 1,480 / 2,086 | +1,135 | 54 / 12 |
| | protected-100 | 75.29 % | 0 % | 110 / 702 / 2,384 | +756 | 34 / 53 |
| Typical, scheduled | conservative | 99.93 % | 0 % | 1,306 / 1,460 / 1,614 | +599 | 60 / 0 |
| | adaptive | 99.93 % | 0 % | 1,867 / 2,346 / 2,847 | +1,495 | 60 / 0 |
| | aggressive | 99.93 % | 0.42 % | 1,080 / 1,805 / 2,530 | +941 | 60 / 0 |
| Typical, flexible | conservative | 99.93 % | 0 % | 888 / 1,130 / 1,372 | +270 | 60 / 0 |
| | adaptive | 99.93 % | 0.01 % | 1,564 / 2,132 / 2,704 | +1,276 | 60 / 0 |

## 4. Recession stress

| Capital, supplier | Strategy | First profit ≤ 5 ops | Ever < 100 G | Day-30 p50 | Mean net |
| --- | --- | ---: | ---: | ---: | ---: |
| Minimum, scheduled | conservative | 96.87 % | 5.15 % | 322 | +70 |
| | adaptive | 95.96 % | 53.47 % | 99 | +54 |
| | protected-100 | 74.29 % | **0 %** | 103 | −145 |
| | protected-250 | 0 % | **0 %** | 250 | 0 |
| Minimum, flexible | conservative | 96.87 % | 99.30 % | 86 | −165 |
| | protected-100 | 49.72 % | **0 %** | 128 | −129 |
| Typical, scheduled | conservative | 96.87 % | 0 % | 932 | +72 |
| | adaptive-pause-weak | 99.84 % | 0.30 % | 1,227 | +366 |
| Typical, flexible | conservative | 96.87 % | 21.71 % | 272 | −573 |
| | adaptive-pause-weak | 99.84 % | 5.37 % | 1,042 | +179 |

## 5. The pause boundary (FD-C1) — quantified

Same dice, typical capital, scheduled supplier, 30 days, 5,000 founders.

| Strategy | A: a pause starts the six-hour wait (implemented) | B: pause is free and starts no wait |
| --- | ---: | ---: |
| adaptive (never pauses) | +1,498 | +1,498 (unaffected) |
| adaptive-pause-weak | +1,863 | +2,118 |
| **forecast-shopping** | **+1,795** | **+3,474** (1.94× A) |

If a pause starts no wait, a founder can pause until the forecast reads "strong", which nearly doubles the return of the same strategy and defeats the intent of "consumed rather than rerolled". The implemented reading (A) is the more conservative one and is the only one the player is told about; it still leaves forecast-shopping slightly ahead of plain adaptive play (+1,795 vs +1,498), so the wait is a brake, not a block. This is evidence for the founder's decision, not a change.

## 6. Currency flows (per founder, 30 days, baseline, typical capital)

| Case | Setup sink | Operating-cost sink | Sales-revenue source | Net issued by operations |
| --- | ---: | ---: | ---: | ---: |
| Scheduled, adaptive | 500 | 8,653 | 10,148 | **+1,495** |
| Scheduled, conservative | 500 | 6,000 | 6,599 | +599 |
| Flexible, conservative | 500 | 6,000 | 6,270 | +270 |
| Recession, scheduled, conservative | 500 | 6,000 | 6,072 | +72 |

Operations are the only new source of G beyond Origin. A forecast-aware founder who operates at maximum cadence creates about 1,500 G a month from one business, against a lifetime Origin ceiling of 2,500 G.

## 7. Against the approved evaluation targets (design targets, not measured performance)

| Target | Result | Reading |
| --- | --- | --- |
| ≥ 75 % of graduates can afford the first business (750 G) | Phase B actual-engine strategies reach ≥ 750 G in 100 % (median, oracle, blind) and 98.64 % (random) of runs | Met by synthetic strategies; pilot hypothesis only. Not re-measured here. |
| ≥ 70 % reach first profit within five attempts | ≥ 93 % for every strategy that operates in baseline markets (scheduled), ≥ 75 % flexible; protected-250 at minimum capital never operates (0 %) | Met for baseline. Not met by a founder who refuses to risk below 250 G at minimum capital (FD-C6). |
| Responsible baseline insolvency < 5 % | Scheduled: conservative 0 %, adaptive 1.34 %, protected 0 %. **Flexible at minimum capital: conservative 7.58 %, adaptive 12.23 %** | **Met for the scheduled supplier; not met for the flexible supplier at minimum capital.** |
| Protected recession strategy insolvency < 5 % | protected-100 and protected-250: 0 % in every recession cell | Met, at the cost of earning little or nothing (mean net −145 to 0 at minimum capital). |
| No permanently excluded players | At minimum capital a founder who falls below 100 G can still pause, and the opportunity gate keeps opening | Recovery (D7) is not built in Phase C. A founder below 100 G with no way to earn capital has only Origin replays. |

## 8. Findings for the founder (nothing was changed)

1. **Supplier choice is economically asymmetric but is presented as a story choice.** Flexible demand is lower in weak and normal markets and is capped by capacity 10 in strong markets, so flexible is worse for the conservative and balanced plans (expected +4.5 and +12 against +10 and +18) and better only for the aggressive plan (+23 against +15.75). It is chosen once, at opening, with no switching, and was the difference between 0 % and 7.58 % insolvency at minimum capital (FD-C8).
2. **Information is valuable.** A 70 %-accurate forecast shown before the decision turns a +10 G conservative edge into +1,500 G a month for forecast-aware play (FD-C7).
3. **Minimum entry capital is fragile.** 750 G leaves exactly the 250 G reserve guide, and a founder who treats that guide as a rule never operates (FD-C6).
4. **The recession stress is severe for the flexible supplier** (conservative play is insolvent in 99.3 % of minimum-capital runs). This is a stress case, not a forecast of real markets.

## 9. Limitations

Strategies are synthetic and either ignore or fully trust the forecast; real players do neither. Maximum cadence overstates activity for casual players. Recession weights are an assumption. The day-30 horizon says nothing about D5 expansion, recovery grants or XP. The differential proves the engine and the service agree; it does not prove the economy is well balanced. Affordability comes from Phase B and is not re-measured.
