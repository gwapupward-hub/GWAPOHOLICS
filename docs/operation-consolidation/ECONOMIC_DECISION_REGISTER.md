# Economic decision register — Operation Consolidation

**28 Nov 2026 · candidate `26af149` · isolated development only.** Nothing here approves, activates or changes economics. Server authority, replay and capital rules are the founder-approved canon in `docs/V2_ZERO_TO_EMPIRE_ECONOMY.md` §1; this register records what the code does with them and what is still open.

## 1. Approved by the founder (canon)

| Rule | Where it holds in code |
| --- | --- |
| New Origin players start at 0 G; capital is earned through verified Origin play. | `postgres-founder-store.mjs` creates the account at 0; `v2_capital_accounts.balance_g` has no seed credit. |
| Origin replays are unlimited, also after a business exists. | `origin_start_run` has no replay counter or business check. |
| Only an improvement over the previously credited eligible best earns G: `credit = max(0, eligible_verified_score − previous_credited_best)`. Equal or lower = 0. | Settlement computed inside the founder transaction; `v2_origin_settlements` is append-only; tested in unit and PostgreSQL suites. |
| Replays never reset ownership, capital, XP, progression or committed transactions. | Journals are append-only (trigger `v2_reject_mutation`); no reset command exists. |
| All economic operations are server-authoritative. | Client sends command, request id and choice ids only; the server derives the founder from the signed session cookie. |
| Virtual G has no cash value and is not withdrawable or exchangeable. | No transfer, payout or exchange code path; Solana/TON/Stars are not wired. |
| Capital identity: `capital = Origin credits − opening costs + operating revenue − operating expenses − upgrade costs`. | View `v2_origin_reconciliation_issues` (migration 004) checks exactly this; 0 issues after the PostgreSQL suites and after the restore drill. |

## 2. Implemented safeguards (verified on this candidate)

Per-founder advisory lock; request-id idempotency receipts with a fingerprint over command and parameters; append-only ledgers (Origin credit, opening debit, supplier decision, operating cycles, upgrades); composite foreign keys `(business_id, owner_founder_id)`; one business per founder (unique `owner_founder_id`, constraint `v2_first_business_per_founder`); a deferred FK forcing the opening debit to exist by commit; cycle checks `revenue = units × price` and `after = before − cost + revenue`; units sold ≤ min(stock, supplier demand, installed capacity); cooldown; cycle number must equal the next expected number; XP only on cycle 1; one expansion per id; insufficient-capital rejections before any write; rollback scripts refuse when economic history exists and require `gwap.confirm_v2_rollback=yes`.

## 3. Experimental or draft numbers (NOT approved; never to be activated silently)

| Item | Value in code or doc | Gate that keeps it dormant |
| --- | --- | --- |
| Origin policy `origin-v1-draft` | 500 G per quest, 2,500 G lifetime cap | Requires `GWAP_V2_ORIGIN_POLICY` **and** `GWAP_V2_ALLOW_UNAPPROVED_POLICY=isolated-preview-only`; refused when `VERCEL_ENV=production`. |
| Illustrative business prices | stall 250 / online shop 500 / barbershop 850 G; reserves 75 / 150 / 250 | Shown only with `GWAP_V2_SHOW_ILLUSTRATIVE_ECONOMICS`; never in production. |
| Business templates | all `inactive`, `purchasable:false`, economics `unapproved` | `approvedStarterOffer()` needs exactly one active, purchasable, approved template; **none exists**, so no business can open anywhere. |
| Operating policy, upgrade price, first-cycle XP, cooldown | test fixtures only (e.g. 60 s cooldown, 7 XP, 9 G for +2 capacity) | Policy loads only from an approved template. |

## 4. Conflicting or unreconciled

| # | Conflict | Consequence | Needed |
| --- | --- | --- | --- |
| C1 | **Two XP models.** `server/v2-xp-policy.mjs` (main, PR #47): 75 XP per first quest, 400 on graduation, 200 first business, 100 first positive cash-flow cycle, 160 first contract, level thresholds, unique award keys. #55 stores XP on operating-cycle receipts (cycle 1 only, regardless of profit). The #47 module is not wired to persistence. | If both were ever wired, first-business XP could be minted twice and level gates could disagree. | Founder picks one model (D3). |
| C2 | Unlimited replays reward the best seed, not only skill (`docs/V2_1A_SEED_VARIANCE.md`: luck ≤ 54–109 pts for skilled play, up to 230 worst case). | A player can farm toward the 2,500 G cap by replaying; cap bounds it, variance decides how fast. | Founder chooses seed regime A–D (D1). |
| C3 | #47 says the older "hideout" draft economy must be reconciled before any v2 supply of G. | No hideout code is present on this branch. | Confirm retired (D3 note). |

## 5. Missing (not designed or not approved)

Approved starter template and operating terms; upgrade price curve; failure and recovery policy when capital cannot cover costs (the cycle is simply rejected; there is no comeback mechanic); retention and balance targets; reliability or consequence events; second business, contracts, hiring; any link from XP level to gated functions; economy telemetry thresholds.

## 6. Founder decisions

| ID | Decision | Options and trade-offs | Recommendation |
| --- | --- | --- | --- |
| D1 | Origin numbers and seed regime | (a) approve 500 G/2,500 G cap as is, fastest, keeps seed luck; (b) fixed audited seed per attempt, fairer, less replay variety; (c) server-issued seed per attempt with a best-of rule, current draft; (d) re-tune after pilot data, slower but evidence based. | Decide the seed regime first (b or c), then approve numbers; do not approve until then. |
| D2 | One starter business and its terms | Approve setup, reserve, stock, prices, supplier demand, cadence, first-cycle XP and upgrade as one versioned package, or keep dormant. | Approve one package, tuned from the synthetic arithmetic plus the pilot. |
| D3 | XP model | Keep #47 (account-level, anti-farming, award keys) and drop cycle XP; or keep cycle XP and retire #47. | Keep #47's award keys and map cycle 1 to its first-positive-cash-flow award. |
| D4 | Failure and recovery | Allow bounded recovery grant; allow selling/closing; or nothing. | Decide before any invited cohort; unaddressed insolvency is a retention risk. |
| D5 | Tone.js and audio | Stay presentation-only on native Web Audio (default) or adopt Tone later. | Stay native until the follow-up in `NEXT_SPRINT_HANDOFF.md` is reviewed. |

Nothing in this register changes the 2,500 G cap or any fixture price.

## Subsequent founder decision — OC-A-001
All ten design policies were approved. See [approved policy register](../operation-capital/APPROVED_POLICY_REGISTER.md). The above historical draft values and open decisions remain as provenance; no runtime activation is authorized. Phase B is confined to Origin.

## Phase C implementation note (29 Nov 2026)
D3 and D4 are implemented as an isolated, test-only integration (`docs/operation-capital/PHASE_C_INTEGRATION.md`). No value was changed and nothing is activated. Open questions raised by the simulation (pause boundary, supplier asymmetry, forecast value, minimum-capital fragility) are listed there as FD-C1 to FD-C8.

## Phase D implementation note (29 Nov 2026)
D6 is implemented as an isolated, test-only authoritative XP journal (`docs/operation-capital/PHASE_D_INTEGRATION.md`). It resolves conflict C1 in the founder's favour: the account-level journal with unique award keys is the only XP of record, and the legacy per-cycle XP column is never read, converted or combined. No value was changed and nothing is activated. Open questions about founders whose verified history predates the journal are listed there as FD-D1 to FD-D6.
