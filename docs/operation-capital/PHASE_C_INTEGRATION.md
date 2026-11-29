# Operation Capital Phase C — integration record (D3 first enterprise, D4 operations)

**Status: implemented and verified in isolation, test-only, NOT activated.** Authorization is limited to OC-A-001 D3 and D4. Phase D, D5 expansion, XP issuance and every later phase are untouched. Baseline `bfbf5fc9d7942857df5d626012fe4f37b6e202b9` (= `origin/main`, the merge of PR #61). Branch `integration/oc-phase-c`, extended from the founder's candidate `24cc81b` and never reset or force-pushed.

## 1. What is integrated

| Layer | Delivered |
| --- | --- |
| Domain | `server/v2/phase-c-economics.mjs` (the founder's pure module), extended with a bounded snapshot gate. All 150 original assertions still pass unchanged. |
| Registry and config | `phase-c-registry.mjs` (versioned template, status `test_only`); `config.phaseC` built only by a conjunction of gates (§3). |
| Persistence | Additive migration `005_v2_streetwear_market` (§4) and the same store contract in PostgreSQL and the in-memory twin. |
| Service | Opening, `market_commit`, `market_resolve`, milestone evidence (§5). |
| API | `POST /api/v2/founder` accepts two new commands with exact key sets; the Vercel entry (`api/v2/founder.js`) is **unchanged**, so production has no level provider and no entropy source for Phase C. |
| Interface | Founder Hub opening requirements, forecast-only market panel, plan and pause controls, receipts (§6). |
| Evidence | Behavioural suite on both stores, PostgreSQL-only database tests, browser test, reproducible simulations (§8). |

## 2. Review of the domain candidate

The module is arithmetically correct against the approved register (costs 100 / 150 / 180, demand tables, `min(stock, demand, capacity)`, forecast odds 70 / 15 / 15, market odds 25 / 50 / 25). Findings:

| # | Finding | Resolution |
| --- | --- | --- |
| R1 | The gate required the **whole** history on every command, which is unbounded and cannot be queried safely. | Added `opportunityGate(snapshot)`; proven equivalent to the full-history gate over 400 random timelines and every boundary instant (`tests/v2-phase-c-gate.test.mjs`). The original functions remain. |
| R2 | The gate's "last number" means *resolved* opportunities. A committed-but-unresolved opportunity would have made the settle check expect number + 1 and reject every legitimate resolution. | `gateInput()` subtracts the open commitment and fails closed on any inconsistency (two open, open is not the newest). |
| R3 | The pause interpretation was a hard-wired behaviour, not a visible parameter. | Made explicit as `policy.pauseStartsCooldown = true` (the candidate's behaviour). The service never overrides it. See escalation FD-C1. |
| R4 | Nothing connected a pause to storage or kept "opportunity number" apart from the legacy `cycle_number`. | Two tables (§4). Operated opportunities reuse the existing receipt; pauses create none. |
| R5 | `commitOpportunity` cannot persist or draw entropy. | By design. The service draws two server-side `randomInt(100)` values once, injectable only by server code. |
| R6 | At capacity 10 the aggressive plan buys 12 units, so at least two units (24 G) are always written down. | Approved numbers (D4/D5 "stock max 12"). **Not changed.** Recorded as an observation. |
| R7 | Level fixtures in the candidate are test-only; no authoritative level exists until Phase D. | A server-owned provider interface; no provider in production, so opening fails closed. |

## 3. Activation: independent gates, all required

`config.phaseC` exists only when **every** condition holds: founder hub flag, first-business, operations and `GWAP_V2_MARKET_SCHEMA` schema flags, `NODE_ENV === "test"`, `GWAP_V2_PHASE_C_TEST_ONLY === "isolated-local-test-only"` (exact), and none of `VERCEL`, `VERCEL_ENV`, `VERCEL_ENV=production`. There is no approval enum to flip. Verified: default off, hub only, malformed opt-in, every Vercel variable, production, schema flag off. With no `phaseC`: opening returns `offer_unavailable`, market commands return `market_unavailable`, the snapshot has no market section. The hosted API entry cannot supply a level provider or entropy at all.

## 4. Migration 005 — contract

Additive. Migrations 001–004 are byte-identical; no pre-existing table, column, constraint or view changes (asserted by comparing the catalogue before and after). The 004 capital identity is unchanged: an operated opportunity settles through the existing `v2_operating_cycles` receipt, and a pause moves no capital.

| Object | Guarantee |
| --- | --- |
| `v2_market_commitments` | One row per opportunity, written once with the actual market and the forecast; owner-composite FK to `v2_businesses`; sequential numbering and "only one open opportunity" enforced by trigger; append-only. |
| `v2_opportunity_resolutions` | Exactly one immutable resolution per commitment; `kind` operated or paused; an operated row must match its operating receipt (founder, business, time, wait, version, choice); a pause carries no receipt; append-only. |
| `v2_milestone_evidence` | `v2_first_business_opened` (references the opening debit) and `v2_first_positive_cashflow_cycle` (references the **first** profitable receipt, which may follow losses); `PRIMARY KEY (founder_id, award_key)`; no XP column; append-only. |
| `v2_market_reconciliation_issues` | Detects a Streetwear cycle without a resolution, more than one open opportunity, a missing opening milestone and a missing first-profit milestone. Expected: zero rows. |
| Rollback | `005_…down.sql` refuses unless `gwap.confirm_v2_rollback=yes` **and** all three tables are empty; verified on populated and empty databases. |

Rolling-limit and cooldown are computed in the service from bounded primary-key queries (last resolution time, last two completed cycle times) that include completed cycles recorded **before** this policy.

## 5. Service behaviour

- **Opening (D3).** Inside the founder transaction and before any debit: hub entered, `graduatedAt` set, authoritative level ≥ 5 (a missing, throwing, null, fractional or string provider result fails closed), no existing business, supplier valid. The store then repeats the 750 G check atomically with the 500 G debit, so two racing opens produce one business and one debit. The supplier is persisted with the opening and is never switchable.
- **`market_commit`.** Creates the next opportunity once. Refresh, retry, a different clock or a second connection return the same row; entropy is drawn exactly once. A closed gate refuses with `cycle_wait` or `rolling_limit` and the snapshot carries the next opening time.
- **`market_resolve`.** Validates the opportunity number and policy version (stale or cross-account requests get `cycle_changed` and consume nothing), checks affordability **before** any write, then writes capital, receipt, resolution and any milestone evidence in one transaction. Any failure rolls the whole command back and the same market is still committed.
- **Fingerprint.** Includes command, choice, opportunity number and policy version, so reusing a request id for anything else is `request_id_conflict`.
- **Privacy.** The snapshot exposes the forecast, plan costs and warnings; the actual market of an open opportunity, the demand tables, the dice and all identifiers never appear. A resolved receipt reveals the market. Proven by comparing snapshots across different hidden markets with the same forecast.
- **XP.** None is issued, shown or stored. The legacy per-cycle XP panel never renders for this business.

## 6. Founder Hub

Opening terms list every requirement with its state (Origin complete, level, 750 G). The market panel shows the forecast and its disclosure, three plans with stock, cost and price, a free pause with its consequence stated, risk warnings (reserve guide below 250 G, operations blocked below 100 G, weak-forecast guidance), the 24-hour operation count, the next opening time, and the receipt history including unsold-stock write-down. Controls have accessible names and focus moves to the new heading or receipt. The panel renders only when the server sends `hub.market`.

## 7. Tooling touched

`verify-founder-schema.sql`, `audit-backup-copy.mjs`, `verify-ci-empire-restore.sh` and `db-check.mjs` learn schema generation 5 (a COPY audit that silently ignored the new tables would under-verify a backup). **`.github/workflows/preview-backup.yml` gains one `WHEN` branch in its generation detector.** It is detection only (no secret, bucket, schedule, retention or credential change) and is a separate commit so it can be reviewed or reverted on its own. `postgres-ledger.yml` gains a Phase C test step and a generation-5 restore step on its own scratch database.

## 8. Decisions that need the founder (escalated, not decided)

| ID | Ambiguity | Why it is material | Implemented default | Recommendation |
| --- | --- | --- | --- | --- |
| **FD-C1** | **Pause boundary.** The register says "free pause" and "six-hour minimum between completed cycles" but not whether a pause starts the wait. | If a pause is free *and* starts no wait, a founder can pause until the forecast says "strong". Simulation: that strategy earns 1.94× more (+3,474 against +1,795 G in 30 days) than the same strategy when a pause starts the wait (`PHASE_C_SIMULATION_REPORT.md` §5). | The candidate's reading: a pause consumes the opportunity, starts the same six-hour wait, and never counts as a completed operation. It is a named policy field, disclosed to the player, and changeable in one place. | Ratify the implemented reading, or specify the alternative. Do not leave it implicit. |
| FD-C2 | Whether market odds (25 / 50 / 25) and forecast accuracy (70 %) may be shown to players. | Disclosure changes how well players can plan. | Not shown; only "forecasts can be wrong". | Decide with the D4 disclosure copy. |
| FD-C3 | Level 5 depends on an XP journal that does not exist until Phase D. | Opening cannot happen anywhere real until then. | Fail closed without a provider. | Keep Phase C closed until D supplies a provider; do not add a shortcut. |
| FD-C4 | Is the first opportunity available immediately after opening, and does opening start a wait? | Affects the first session. | Available immediately; opening starts no wait. | Confirm. |
| FD-C5 | A forecast is revealed (committed) before the founder decides, and may be held open indefinitely. | An open opportunity blocks the next one but never expires. | Never expires; no reroll. | Confirm or add an expiry rule. |
| FD-C6 | 250 G is both the reserve line and exactly what minimum entry capital leaves after the 500 G debit. | A founder at minimum capital is already at the warning line; a fully reserve-protected rule never operates. | Warnings are guidance only. | Decide if 250 G should remain the guide at minimum entry. |
| FD-C7 | Forecast information makes forecast-aware play very profitable (see the simulation). | Faster capital than D5 and later phases may assume. | Unchanged. | Review with the pilot, not by changing numbers now. |
| **FD-C8** | **Supplier asymmetry.** The supplier is chosen once at opening and framed as a story choice ("Reserve a delivery slot" or "Order when you need stock"), yet the two have different economics: flexible has lower weak- and normal-market demand and no strong-market advantage (capacity caps at 10). | Flexible is worse for the conservative and balanced plans (expected +4.5 and +12 against +10 and +18) and better only for the aggressive plan (+23 against +15.75). At minimum capital it raised insolvency from 0 % to 7.58 % for the same conservative strategy, so it breaks the < 5 % responsible-insolvency target. | Unchanged. No switching, no economic disclosure. | Decide whether the choice must disclose its economics, and whether the < 5 % target applies to both suppliers. |

## 9. Change inventory

New: `phase-c-registry.mjs`, `market-view.mjs`, migration 005 and its rollback, the Phase C suites, `simulate-phase-c-business.mjs`, the browser test. Modified: `phase-c-economics.mjs` (gate), `config.mjs`, `founder-service.mjs`, `hub-view.mjs`, `http.mjs`, both stores, the client, the hub view, `app.mjs`, `styles.css`, the verification scripts, `postgres-ledger.yml`, `preview-backup.yml` (one `WHEN`), `package.json` (syntax checks). **Not changed:** `cases.mjs`, `game-core.mjs`, migrations 001–004, the Origin policies, `api/v2/founder.js`, `vercel.json`, any hosted configuration.
