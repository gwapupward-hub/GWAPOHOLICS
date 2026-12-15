# EA-02B/C — Economic resilience and GwapEconometrics report

**Evidence class.** Everything below is a **synthetic simulation** of the unchanged v2.1 engine, using assumed player strategies. **No real player data exists.** No economic parameter, reward curve or policy value was changed (`policyChanged: false` in every evidence file).

## 1. Recovery in actual gameplay (EA-02B)

The Sprint 02 recovery candidate is now reachable through the real founder API, both stores and the Founder Hub. It still runs only behind the test gates. The steps below are verified on memory and on PostgreSQL by `tests/support/ea02-recovery-suite.mjs`:

1. A founder graduates at 750 G and opens a Scheduled business.
2. The founder makes losing decisions into weak markets and falls to 91 G.
3. The Recovery Center shows a Comeback route.
4. The founder starts a 10-question lesson, passes at 80% or more, and claims.
5. The claim pays **159 G** (top-up to 250 G) with **0 XP**.
6. The same request id replays the stored response and pays nothing. A new id is refused with `assessment_already_used`.
7. The founder operates conservatively again and ends at 260 G (return to sustainable operation).
8. A failed lesson shows `retryAt` = failure time + 24 h. Another founder's lesson id returns 404 `assessment_not_found`.
9. In a real browser (`tests/browser/ea02-recovery.e2e.mjs`, 320 px wide), requests carry only answer letters. Balance, score and credit fields are never sent by the client.

**Seed-377 deadlock.** No artifact describing it exists in the repository, its history or any branch (`EA02_REPOSITORY_RECONCILIATION.md`), so it cannot be reproduced. The equivalent property was verified directly instead: across all 1,099,133 feasible recovery states (Sprint 02, `recovery-reachability.json`), no permanent rule-based lockout exists. That is exhaustive state enumeration, not sampling. Founder decision FD-01 asks for the original document.

## 2. CE-7 — Flexible supplier at 750 G: alternatives that keep 750 G entry

Script `scripts/gwap-econometrics-flexible-alternatives.mjs`, seed 20261129, 30 days, **100,000 founders per cell**.
- Source commit `4fa6da5` (clean tree).
- Evidence: `docs/operation-capital/evidence/econometrics/ea02-flexible-alternatives-100k.json`.
- Run hash `f2c7b5c0d650f3e4c4abcec8752a038915888ffeaa862f09c107ead57c7201c3`.

Failure means the founder is below the 100 G floor at day 30. The target is < 5% with the upper 95% bound below 5%. All comparisons are paired, same founder seeds, against the A0 baseline (Flexible + Adaptive).

| Cell | Failures / 100k | Rate (95% CrI, uniform prior) | Mean end G | First profit ≤ 30 d | Paired vs A0 (worse / better) | Target |
|---|---|---|---|---|---|---|
| A0 Flexible + Adaptive (baseline) | 12,086 | 12.09% (11.89–12.29) | 1,389 | 97.9% | — | **miss** |
| A0 Flexible + Conservative | 7,495 | 7.50% (7.33–7.66) | 508 | 99.9% | 2,927 / 7,518 | **miss** |
| A1 Scheduled + Adaptive (guidance) | 1,362 | 1.36% (1.29–1.44) | 1,728 | 99.8% | 26 / 10,750 | met |
| A1 Scheduled + Conservative (guidance) | 0 | 0% (0–0.004) | 850 | 100% | 0 / 12,086 | met |
| A2 Flexible, pause on weak forecast (education) | 5,191 | 5.19% (5.06–5.33) | 2,034 | 98.9% | 299 / 7,194 | **miss (narrowly)** |
| A3 Flexible, never risk the last 100 G (education) | 0 | 0% (0–0.004) | 1,013 | 75.2% | 0 / 12,086 | met* |
| A4 Flexible, keep 250 G reserve | 0 | 0% | 250 | 0% | — | degenerate: never operates |

Every paired difference has exact McNemar p ≈ 0. No cell deteriorates against the baseline, so no 0.5-point block is triggered. The 10,000-founder smoke run agreed with every 100k cell to within its interval.

**Constraints that come with each alternative:**
- **A1 (recommend Scheduled to new owners).** Needs no parameter change, only guidance copy. Founders who still choose Flexible keep the 12% risk.
- **A2.** This is what the current lesson already teaches, and it still misses the target.
- **A3.** Needs the founder to know the worst-case net of the chosen plan in a weak market. **The market panel does not show this today**: the demand table is deliberately hidden. A3 is reachable only as an educated rule of thumb, or by showing a worst-case figure. Showing it would be a disclosure change, so it is a founder decision.
- **Raise Flexible opening capital to 830 G** (Sprint 02 sweep). Meets the target for both strategies, but it is a new economic parameter.
- **Keep the blocker.**

**Engineering read.** A1 is the only remedy that needs neither a parameter change nor a disclosure change. It leaves Flexible above target for anyone who picks it anyway, so it fixes the product default but not the supplier. The choice is FD-02.

## 3. CE-13 — Pre-business Comeback (new, open)

The Origin model (xorshift32 seed 123456789, 100,000 runs per profile, same evidence file) shows:
- Every regime can produce a run score of exactly **0 G**.
- No honest first run in any profile falls below 100 G. The random profile's minimum is 282 G.
- Comeback as drafted (D7: "existing founder below 100 G") does not require a business.

So a founder can **throw the first Origin run**, then:
1. take a 250 G Comeback grant;
2. replay Origin for full best-score credit.

That gives +250 G of capital, using 1 of the 2 lifetime grants and 250 of the 500 G cap. It happens at most once, because without a business the balance cannot fall below 100 G again.

| Profile | Honest founders who cannot reach 750 G | ...of whom the exploit lets enter |
|---|---|---|
| Median, oracle, blind | 0 | 0 |
| Random play | 1,343 / 100k | 1,281 |

The route is bounded, but it rewards deliberately failing a learning attempt, which contradicts "Capital = performance outcome". Recommendation (FD-03): read "existing founder" as **business owner**. Policy text is unchanged until the founder decides.

## 4. Counterexample register (current)

| ID | Item | Class | Status |
|---|---|---|---|
| CE-1 | Permanent lockout (owner < 100 G, Origin exhausted) | Rule-based | Resolved in candidate (exhaustive); live only after activation |
| CE-2 | Asset-denial gap | Rule-based | Closed by ratification; path unreachable today (tested) |
| CE-3 | Pre-journal progression | Data | Needs hosted G0 apply (blocked B1/B2) |
| CE-4/5 | Integrity fail-closed | Operator intervention | By design |
| CE-6 | Fixture template | Test-only | — |
| CE-7 | Flexible 750 G miss | Engine behaviour (synthetic) | **Open release blocker**, FD-02 |
| CE-8 | Sponsored scheduling incentive | Rule interaction | FD-04 |
| CE-9 | Discipline flag on forced pauses | Defect | Fixed (Sprint 02) |
| CE-10 | Residual honest lesson rate ≤ 11.8% | Data contract | FD-05 |
| CE-11 | Skill plateau (no passing score) | Skill | Education |
| CE-12 | Recession non-viability with recovery | Behaviour / market | FD-13 |
| **CE-13** | Pre-business deliberate-zero Comeback | Rule-based exploit (bounded) | **New, open**, FD-03 |
| — | Seed-377 deadlock | Unverifiable hypothesis | No artifact; FD-01 |

## 5. Evidence classification

| Class | Items |
|---|---|
| Confirmed engine behaviour (tests on the candidate) | Recovery contract values, idempotency, zero XP, cooldowns, founder binding, gameplay recovery path |
| Synthetic simulation | All rates above, Sprint 02 sweeps, lifecycle and anti-farming studies |
| Statistical assumptions | Player strategy models; Beta posteriors with uniform and Jeffreys priors; independent founders |
| Real player observations | **None** |
| Unverified hypotheses | Seed-377 deadlock; whether real founders follow Scheduled guidance |

## 6. Reproduce

```sh
node scripts/gwap-econometrics-flexible-alternatives.mjs --founders 100000 --out /tmp/alt.json   # ~6 min
node --test tests/ea02-recovery-integration.test.mjs
GWAPOHOLICS_TEST_DATABASE_URL=postgresql://... node --test tests/integration/postgres-recovery-candidate.test.mjs
```
