# EA-03 — Capacity growth (FD-07)

**Status: implemented end to end (service, both stores, HTTP allowlist, UI) and verified on memory and PostgreSQL; inactive.** It runs only when every Phase C test gate holds **and** `GWAP_V2_EXPANSION_TEST_ONLY=isolated-local-test-only`; Vercel/production environments refuse it (`server/v2/config.mjs`).

## 1. Rule (D5, with FD-07 replacing the undefined recovery clause)

| Condition | Value | Reason code |
|---|---|---|
| Not already expanded | one upgrade per business | `already_expanded` |
| Level | ≥ 6 | `level_required` |
| Settled operating cycles | ≥ 5 | `settled_cycles_required` |
| Cumulative net operating profit | ≥ 100 G | `cumulative_profit_required` |
| **Current** financial health | D7 healthy (≥ 250 G) | `financial_distress` |
| No open, unresolved opportunity | — | `unsettled_operation` |
| Cash after paying 300 G | ≥ 250 G | `insufficient_capital` |

Effect: 300 G debit, capacity 10 → 14, zero XP. **Receiving Comeback or Sponsored help in the past is not a condition.** No threshold, price or limit was invented: every number is D5's.

Code: `server/v2/expansion.mjs` (pure decision), `founder-service.mjs` `businessExpand` (debit → balance check → `recordUpgrade` in one founder-locked transaction), `capacityFor` (settlement uses 14 after the upgrade), `phase-c-economics.mjs` (accepts capacity 10 or 14 only), `market-view.mjs` / `founder-hub-view.mjs` (`expansionPanel` lists every missing condition).

## 2. Verification (all on memory and PostgreSQL unless noted)

| Required scenario | Result | Test |
|---|---|---|
| Healthy expansion | 1,050 → 750 G, capacity 14; next strong aggressive cycle sells 12 units (918 G); capital identity holds | `ea03-suite.mjs` "healthy expansion" |
| Distressed denial | at 115 G: `cumulative_profit_required`, `financial_distress`, `insufficient_capital`; nothing charged | "distressed and short-capital" |
| Insufficient working capital | at 394 G: only `insufficient_capital` | same |
| Recovered founder | Comeback to 250 G, then operates back to 580 G, expands to 280 G | "recovered founder" |
| Concurrent requests | exactly one debit | "concurrency…" |
| Duplicate request | same `requestId` replays the receipt, no second charge; a new request gets `already_expanded` | "healthy expansion" |
| Interrupted settlement | injected `recordUpgrade` failure rolls back the debit | "concurrency and injected failure" |
| Unsettled obligation | open opportunity → `unsettled_operation` | "unsettled opportunity, wrong version, config off" |
| Real browser | panel, tap, 750 G, capacity 14, client sends no amounts (Chromium locally; Chromium + WebKit in CI) | `tests/browser/ea03-expansion.e2e.mjs` |

Commands: `node --test tests/ea03-integration.test.mjs` (memory) · `GWAPOHOLICS_TEST_DATABASE_URL=… node --test tests/integration/postgres-recovery-candidate.test.mjs` (PG).

## 3. Open item

D9 says reconciliation must include expansion. The memory twin's `verifyCapitalIntegrity` now subtracts upgrade costs, and on PostgreSQL the reconciliation views (`v2_origin_reconciliation_issues`, `v2_recovery_reconciliation_issues`) report no issue after an upgrade (asserted in the healthy-expansion test). Hosted reconciliation remains blocked with the rest of G06.
