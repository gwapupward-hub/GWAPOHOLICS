# EA-03 — Economic resilience report

All behaviour below is verified by automated tests on the in-memory store **and** real PostgreSQL (draft migrations 007 + 008). Everything runs only under the isolated test gates. Numbers from simulations are in `EA03_GWAPECONOMETRICS_REPORT.md`.

## 1. CE-13 reproduced and remediated (FD-03)

**Before (EA-02):** a founder scoring 0 G on the first Origin run could take a 250 G Comeback, then replay Origin for full credit.

**After:** `tests/support/recovery-suite.mjs` "EA-03 FD-03 / CE-13" (memory + PG):
1. A graduate with 0 G and no business: status shows `businessOwner: false`, `originReplayRoute: true`, Comeback `comeback_business_required`, Sponsored `origin_replay_available`.
2. Starting a Comeback or Sponsored lesson is refused with those codes.
3. An Origin replay scoring 800 G credits 800 G; 0 of 2 Comeback grants used — the founder can now open a business with both grants intact.
4. Defence in depth: on PostgreSQL the 008 trigger `v2_comeback_requires_business` refuses a forged Comeback receipt for a founder with no business.

## 2. Legitimate pre-business recovery preserved (EA03-G04)

| Route | Status |
|---|---|
| Unlimited Origin replay, improvement-only credit, 2,500 G ceiling | unchanged; max single run 2,500 G ≥ 750 G entry |
| Sponsored | for non-owners it stays closed until Comeback grants are exhausted or durable economic ineligibility is recorded (D7 order), so in practice a pre-business founder's route is Origin replay |
| Education | the Recovery Center now tells a pre-business founder that replaying the Origin is the way back (`founder-hub-view.mjs`; test in `ea03-candidates.test.mjs`) |

No permanent rule-based lockout is introduced: a non-owner's only denial is `comeback_business_required`, which ends the moment they own a business, and the Origin route is always open.

**Policy note for the founder:** the EA-03 brief lists Sponsored among pre-business routes. Under D7 Sponsored opens only after Comeback is exhausted or economically denied; a pre-business founder has neither. EA-03 did not change that order. If Sponsored should open for pre-business founders, that is a policy change (decision PD-04 in the briefing).

## 3. Sponsored recovery (FD-04)

Curve, ceilings (20/10/5 G), 35 G per rolling 7 days, 24 h between claims and zero XP are unchanged and enforced (`recovery-policy-candidate.test.mjs`, PG suite). **Monitored limitation ML-01:** claiming at the earliest permitted moment yields slightly more than weekly claiming (Sprint 02 scheduling study). Accepted by FD-04; monitor the claim-interval distribution once real founders exist.

## 4. Artificial distress (FD-05)

Each opportunity resolution now records the authoritative balance it was made with (`balance_at_resolution_g`, draft 008). The DB refuses any value that differs from the cycle's `balance_before_g` (operated) or the capital account (pause). The discipline indicator ignores only pauses actually made below 100 G (`basis: "balance_at_resolution"`); rows written before 008 fall back to the old rule. Max honest lesson share 11.78 % → 10.32 %; adversary detection unchanged. No penalty, restriction or confiscation exists anywhere.

## 5. Reachability with the integrated engine

| Check | Result |
|---|---|
| Owners: all feasible recovery states (Sprint 02, actual transitions, now with `businessOwner: true`) | 0 permanent lockouts in 1,099,133 states; script passes ownership explicitly, pinned evidence unchanged (`s02-financial-resilience.test.mjs`) |
| Non-owners: 3,000 states | Comeback never granted; Origin route always open |
| Owners after recovery | can expand under D5 (`ea03-suite.mjs` "recovered founder") |

## 6. Memory / PostgreSQL parity, concurrency, idempotency, rollback

Run per store: `ea03-suite.mjs` (7 tests), `ea03-deletion-suite.mjs` (4), recovery suites, and the 008 migration test. PG suite: 26/26 in `postgres-recovery-candidate.test.mjs`; all PG files 133/133 locally (PostgreSQL 16, sequential as in CI).

## 7. Supplier risk (FD-02 / FD-13)

Disclosure implemented (verified downside, Scheduled recommended, working-capital guidance, Flexible fully visible, nothing pre-selected). Recession guidance is education-only. **The Flexible 750 G blocker is retained** (Flexible + Adaptive 12.09 %, Flexible + Conservative 7.50 % — both above the 5 % target).
