# EA-03 — Offline (delegated) operations (FD-08)

**Status: inactive contract implemented and tested; execution disabled.** `DELEGATED_SEMANTICS = null` in `server/v2/delegated-operations-candidate.mjs`; every authorize, execute and release call refuses with `delegated_semantics_unspecified`. It is not wired into the founder service, API or UI.

## 1. Approved (D8 + D4) and enforced by the contract

| Rule | Enforcement |
|---|---|
| Level 6 and 5 completed cycles | `level_required`, `completed_cycles_required` |
| Explicit opt-in for ONE conservative or balanced operation | `plan_not_delegable` for aggressive; one authorization at a time (`authorization_exists`) |
| At most 1 delegated cycle per rolling 24 h, inside the 2-cycle limit | `delegated_limit`; execution goes through the online `opportunityGate` (`rolling_limit`) |
| 6 h wait still applies | online gate (`cycle_wait`) |
| Cost reserved or deducted at scheduling, ≥ 100 G remaining | `insufficient_capital` |
| Authorization expires within 24 h; no renewal, no backlog | `invalid_expiry`; expired reservations cannot execute (`authorization_expired`) |
| Exactly once | a settled reservation refuses again (`already_settled`); release after settlement refuses (`not_authorized`) |
| Same engine as online | `commitOpportunity` + `settleOpportunity` from `phase-c-economics.mjs`; no multiplier, no elapsed-time income |
| Zero XP, no reinvestment | `xp: 0`; nothing schedules a follow-up |
| Return summary | `delegatedReport(outcomes)`: operations, revenue, expenses, net, units sold, write-downs, capital change — from settled outcomes only |

Tests: `tests/ea03-candidates.test.mjs` (4 FD-08 tests), using a test-only hypothetical labelled "not approved".

## 2. Not approved — founder must specify

D8: "Reservation/cancellation/expiry semantics require explicit specification."

1. **Reserve or deduct** at authorization.
2. **Cancellation** — allowed until when, and what is returned.
3. **Expiry** — what is returned if the window closes unused.
4. **Execution time** — at the earliest eligible moment, at a founder-chosen time, or at the end of the window.
5. **Market commitment** — at authorization (founder sees the forecast) or at execution (founder delegates without a forecast).
6. **Duration** — exact authorization length within the 24 h maximum.

## 3. After specification

Additive migration (`v2_delegated_reservations`, append-only state transitions like `v2_account_deletion_requests`), a server-side executor that runs inside the founder lock on the next authenticated request or a scheduled job, reconnection reconciliation (settle due reservations before building the snapshot), the return-report screen, and memory + PG + browser tests. Journey step 19 stays **awaiting policy details** until then.
