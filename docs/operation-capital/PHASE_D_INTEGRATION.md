# Operation Capital Phase D — integration record (D6, the authoritative XP journal)

**Status: implemented and verified in isolation, test-only, NOT activated.** Authorization is limited to OC-A-001 D6. D5 expansion, Story Mode, recovery grants, daily and weekly XP, delegated operations and Phase E are untouched and inactive. Baseline `bfbf5fc9d7942857df5d626012fe4f37b6e202b9` (= `origin/main`). Branch `integration/oc-phase-d`, extended from the founder's candidate `a60638e` with fast-forward pushes only; never reset or force-pushed. Draft pull request #62 (Phase C) is unmerged and untouched.

## 1. What is integrated

| Layer | Delivered |
| --- | --- |
| Domain | `server/v2/phase-d-xp.mjs` (the founder's pure module, **unchanged**; its 109-assertion contract still passes) and `server/v2-xp-policy.mjs` (thresholds, ceiling). |
| Persistence | Additive migration `006_v2_xp_journal` (§3); the same store contract in PostgreSQL and the in-memory twin: `listXpAwards`, `getXpEvidence`, `insertXpAward`. |
| Service | `awardXp` is called from four settlement paths only (§4). There is no award command. |
| Configuration | `config.phaseD`, a conjunction of independent gates (§5). |
| Level | With the journal on, `journalLevelProvider` is the only level source; an injected provider is ignored. |
| Interface | A sanitised `progression` snapshot section, rendered in the Origin experience and the Founder Hub (§7). |
| Tooling | Schema verifier, backup COPY audit, `db-check`, restore drill, backup generation detector and CI workflow learn generation 6; a read-only entitlement audit. |

## 2. Data-contract review (before any change)

| Existing record | Phase D use |
| --- | --- |
| `v2_origin_quest_results` (PK run + case, `completed_at`) | Quest evidence; first completion is "no earlier row for this founder and quest", whatever the run or policy version. |
| `v2_origin_settlements` (PK run, `settled_at`) | Graduation evidence, including a verified score of 0 G (an outcome of `no_improvement`, no credit, still graduated). |
| `v2_milestone_evidence` (PK founder + award key, no XP column) | Business and first-profit evidence, read back by the store; the evidence row already carries the receipt reference. |
| `v2_operating_cycles.xp` (legacy per-cycle XP of the superseded first-sprint fixture) | **Never read, converted or combined.** Streetwear cycles write 0. |
| `v2_capital_*` ledgers | Untouched; XP and G are independent. Capital identity unchanged. |

## 3. Migration 006

Additive. Migrations 001–005 (and the 005 rollback) are byte-for-byte unchanged, pinned by SHA-256 in `tests/integration/postgres-phase-d.test.mjs`; the catalogue comparison shows no pre-existing table, column, constraint or view changed.

| Object | Guarantee |
| --- | --- |
| `v2_xp_awards` | One immutable row per award; `PRIMARY KEY (founder_id, award_key)` makes a second award for the same key impossible. A CHECK fixes, per `(policy version, kind)`, the award key, the amount (75 / 400 / 200 / 100) and the source family; unsupported kinds cannot exist. |
| Canonical sources | Composite FKs to the quest result `(run, case)`, the settlement (run) and the milestone evidence `(founder, award key)`. |
| `v2_xp_award_guard` | Ownership (the source belongs to this founder), exact evidence time, first completion, first finalized run, and award order (five quests, then graduation, then business, then first profit). |
| Append-only | `UPDATE` and `DELETE` are rejected by trigger. |
| Views | `v2_xp_totals`; `v2_xp_reconciliation_issues` (expected zero rows: missing prerequisite, foreign source, not a first completion, total above 1,075); `v2_xp_pending_entitlements` (informational, see §6). |
| Rollback | Refuses unless `gwap.confirm_v2_rollback=yes` **and** the journal is empty; verified populated and empty. |

## 4. Award processing

Inside the founder transaction (per-identity advisory lock), after the event's own settlement writes and before the receipt is stored:

| Event | Where | Amount | Evidence read back from |
| --- | --- | ---: | --- |
| First completion of an Origin quest | `chooseCommand`, after the quest result | 75 each (375) | the quest result row |
| First graduation (first finalized run, any score including 0 G) | `settleFinalizedRun`, after settlement and finalization | 400 | the settlement row |
| First Streetwear opening | `openStreetwear`, after the milestone evidence | 200 | the milestone evidence row |
| First profitable operation, even after losses | `marketResolve`, after the milestone evidence | 100 | the milestone evidence row |

Replays, purchases, repeated operations, losses, pauses, recovery and every other event pay nothing: they are never first completions, never produce milestone evidence, and `planAward` refuses every unsupported kind. A retry returns the stored receipt; the PK backstops racing connections; any failure at any write rolls back the whole command (tested at all four award points).

**Failure classes.** (a) A replay is not an error and pays nothing. (b) An event whose prerequisites predate the journal (a *history gap*) pays nothing and is only reported. (c) A journal that is corrupt or inconsistent, or a source that does not verify, fails the whole command closed with `xp_review_required`, so gameplay never settles on top of an untrusted journal.

## 5. Activation

`config.phaseD` exists only when **every** condition holds: Phase C is enabled (which itself needs the founder hub, the first-business, operations and market schema flags, `NODE_ENV=test` and the exact Phase C opt-in), the normalised Origin policy is loaded (the exact Phase B opt-in), `GWAP_V2_XP_SCHEMA=1`, the exact opt-in `GWAP_V2_PHASE_D_TEST_ONLY=isolated-local-test-only`, and none of `VERCEL`, `VERCEL_ENV`, `VERCEL_ENV=production`. Removing any one gate, or any malformed value, leaves it `null`. The hosted entry `api/v2/founder.js` is unchanged: it cannot supply a level or entropy and does not know the journal. With it off, every snapshot and every rendered page is byte-identical to Phase C. `vercel.json` is unchanged and covers `main`, the unified branch and the Phase B, C and D branches.

## 6. Historical compatibility and the entitlements that need a founder decision

Nothing is converted, combined, backfilled or manufactured. A founder whose verified Origin, business or profit history predates the journal keeps every row byte-identical and stays at 0 XP, **Level 1**, so cannot reach the Level 5 the opening requires. `v2_xp_pending_entitlements` lists exactly which approved awards each such founder would be owed, and `scripts/audit-xp-entitlements.sql` reports aggregate counts only (no identifier). A founder who crosses the boundary mid-run earns only the events that happen under the journal, and earns no graduation XP because its prerequisites predate it.

| ID | Question | Recommendation |
| --- | --- | --- |
| **FD-D1** | How should historical entitlements be settled, given that those founders cannot reach Level 5 until they are? | Approve a one-time, separately authorized, idempotent procedure that writes journal rows only for verified canonical evidence, rehearsed first on an isolated Neon branch. Phase D deliberately provides none. |
| FD-D2 | A founder who crosses the boundary mid-run earns quest XP for later quests but no graduation XP, because graduation requires the five quest *awards*. Should graduation instead require five verified quest *results*? | Decide together with FD-D1; the simplest consistent rule is "entitlements are settled by one procedure, never piecemeal". |
| FD-D3 | A corrupt journal rolls back the gameplay command that would have paid it. Should gameplay instead settle and the award be queued? | Keep fail-closed until real data exists; queueing needs a repair workflow and a new table. |
| FD-D4 | Quest XP is paid for any first completion, including the `collapse` band. | Confirm (it matches "first completion of each unique Origin quest"). |
| FD-D5 | Legacy per-cycle XP (`v2_operating_cycles.xp`) is retired and never converted. | Confirm, closing conflict C1 of the consolidation register. |
| FD-D6 | Ranks above Level 10 are not approved; the view shows "Unranked". Only Levels 1–6 are reachable by the approved awards. | Approve ranks before any later award is activated. |

## 7. Interface

The Origin gate and run page show `LEVEL n · RANK · XP`. A quest result shows `+75 XP · total` (the final quest shows only its own reward, because the server has already graduated); the graduation panel shows `+400 XP · 775 TOTAL`; replays show "XP is earned once … Replays add none" and never a reward. The Founder Hub adds a progression section: level, rank, total XP, a labelled progress bar to the next level, the eight verified accomplishments, business eligibility (origin, Level 5, 750 G) and locked labels (expansion, delegated operations, challenges: "Not available in this build", with no level, price or date). Every value is rendered from the sanitised server section (no founder, run, receipt or Telegram identifier, no award key beyond the policy constant), every string is escaped, an unavailable journal shows a message and no number, and layouts were checked at 320 px.

## 8. Phase C refinements (FD-C2, FD-C8)

The ratified market-intelligence disclosure is rendered verbatim and its figures (25 / 50 / 25, 70 %, 15 % per incorrect signal) are proven against all 10,000 engine roll pairs; the supplier-risk copy appears before the choice and is checked against the approved arithmetic (scheduled +10 / +18 / +15.75 G; flexible +4.5 / +12 / +23 G expected). The hidden market never appears in the response body or the panel. **Outstanding, not changed:** at minimum entry capital the flexible supplier still exceeds the < 5 % responsible-insolvency target (7.58 % conservative, 12.23 % adaptive; scheduled 0 % and 1.34 %), as ratified in FD-C8. The figures are pinned to the evidence file by a test; no approved economic number changed.

## 9. Change inventory

New: migration 006 and its rollback, `progression-view.mjs`, `audit-xp-entitlements.sql`, the Phase D suites (`phase-d-suite`, service, activation, view, refinements, PostgreSQL, browser). Modified: `config.mjs`, `founder-service.mjs`, `postgres-founder-store.mjs`, `hub-view.mjs`, `founder-hub-view.mjs`, `styles.css`, the memory twin, `verify-founder-schema.sql`, `audit-backup-copy.mjs`, `db-check.mjs`, `verify-ci-empire-restore.sh`, `postgres-ledger.yml`, `preview-backup.yml` (one `WHEN` branch, its own commit), `package.json`, the Phase C browser test. **Not changed:** `phase-d-xp.mjs`, `v2-xp-policy.mjs`, `phase-c-economics.mjs`, migrations 001–005, `api/v2/founder.js`, `vercel.json`, `cases.mjs`, `game-core.mjs`, any hosted configuration.
