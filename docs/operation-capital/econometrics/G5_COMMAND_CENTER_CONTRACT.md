# G5 — Economic Command Center: data contracts and read-only reporting architecture

**Status: design and contract only.** Contract code: `scripts/gwap-econometrics-metrics-contract.mjs` (validator, catalogue, synthetic adapters), tested by `tests/gwap-econometrics-g1-g5.test.mjs`. No dashboard, telemetry collection or autonomous adjustment is built or authorized.

## 1. Principles

1. **Read-only.** Every input is a read-only query (a restored copy or a read replica, `READ ONLY` transactions) or a pinned evidence file. The Command Center never writes to the economy.
2. **No autonomous adjustment.** Every metric envelope carries `action: "human-review-only"`; the validator rejects anything else.
3. **Synthetic and real are never pooled.** `cohort.source` is `synthetic` or `real`; `assertComparable` refuses any comparison across them. Synthetic envelopes must state `interpretation: "model-output-not-player-evidence"`.
4. **Every number has its denominator.** A share without a denominator, or with a numerator larger than its denominator, is invalid.
5. **Privacy by construction.** `privacy.identifiers` must be `"none"`. Real cohorts need k-anonymity ≥ 20 and are suppressed below 30 founders (`suppressed: true`, no value).
6. **Versions and censoring are explicit.** Each envelope pins the policy versions it was measured under and its censoring status (`complete`, `right-censored`, `not-applicable`) with the rule.

## 2. Metric envelope (contract version 1)

```json
{
  "contract": 1,
  "metricId": "supplier.insolvency.ever_below_100",
  "cohort": { "source": "synthetic", "definition": "flexible|adaptive|opening 750 G|30 days|baseline", "policyVersions": { "businessPolicyVersion": 2, "xpPolicyVersion": 1, "originPolicyVersion": "origin-v2-regime-normalized" }, "seed": 20261129, "runHash": "…" },
  "numerator": 12307, "denominator": 100000, "value": 0.12307,
  "censoring": { "status": "complete", "rule": "every founder followed for exactly 30 days" },
  "minimumSample": 1, "suppressed": false,
  "uncertainty": { "method": "independent Beta-Binomial, uniform prior (Monte Carlo uncertainty only)", "mean": 0.1231, "credibleInterval95": [0.121, 0.125], "probabilityAboveTarget": 1 },
  "privacy": { "identifiers": "none", "kAnonymity": null },
  "action": "human-review-only",
  "interpretation": "model-output-not-player-evidence"
}
```

(Values above are illustrative of the shape; the pinned values are in `evidence/econometrics/g1-monte-carlo.json`.)

## 3. Metric catalogue

| Family | Metric | Denominator | Notes |
| --- | --- | --- | --- |
| Supplier health | `supplier.insolvency.ever_below_100` | founders who opened, at the stated horizon | target < 5 %; 5–8 % monitor; > 8 % review (OC-D-002) |
| Supplier health | `supplier.depleted.ever_zero` | founders who opened | |
| Capital | `capital.median_at_horizon` | founders who opened | |
| Inflation | `capital.net_issuance_per_founder_day`, `capital.sinks_per_founder_day` | founder-days observed | operations are the only new source beyond Origin today |
| Progression | `progression.first_profit_within_horizon`, `progression.level5_below_entry`, `progression.funnel.origin_to_opening` | openers / graduates | Level 5 is reached by every graduate; capital is not |
| Recovery | `recovery.use_within_7d_of_distress`, `recovery.repeat_distress_within_7d` | distress episodes / recoveries | **inactive**: no recovery mechanic exists |
| Exploit detection | `exploit.forecast_shopping_pause_share`, `exploit.loss_into_weak_forecast_share` | resolved / weak-forecast operations | the manufactured-distress pattern (G3 §4) |
| Integrity | `integrity.reconciliation_exceptions` | founders in the dry run | from the G0 dry run; any non-zero blocks a batch |

Statistical uncertainty is attached per envelope (G4). Policy comparison panels may only compare envelopes with the same metric and source, and must show paired synthetic comparisons as dependent (shared dice), never as independent samples.

## 4. Reporting architecture

```
restored copy / read replica ──READ ONLY SQL──▶ aggregate views (counts only) ─┐
pinned synthetic evidence (G1, G2, G3, G4) ─────────────────────────────────────┼─▶ envelope builder ─▶ validateEnvelope ─▶ static dashboard
G0 dry run (redacted summary) ──────────────────────────────────────────────────┘        (rejects anything invalid)          (no write path)
```

Real telemetry is not collected yet (no authorized rollout). When it is: denominators come from cohort tables keyed by policy version and cohort day; incomplete observation is marked `right-censored`; repeats are counted per founder-episode, never per event.
