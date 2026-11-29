# Phase C handoff — for owner review only

**Phase C is not started and is not authorized.** This note exists so the owner can decide whether to authorize it after reviewing Phase B. Nothing here is implemented.

## What Phase C would cover (OC-A-001 sequencing)

Starter business only: D3 (Streetwear & Resale on the existing `online-fashion-shop` id, 500 G setup, 250 G reserve, minimum Level 5, 750 G entry cash, capacity 10) and D4 (operations: stock 12 G, three plans, demand tables, forecast accuracy, six-hour cooldown, two cycles per rolling 24 h, no carry-over stock).

## Preconditions Phase B leaves in place

- Origin capital is correct and verified in isolation; a founder who earns 750 G or more can be modelled against the entry cash.
- The ledger identity and migration 004 reconciliation already subtract opening, operating and expansion amounts, and the Phase B entitlement guard reads best score and total credited amount, never the spendable balance.
- Telemetry accepts `policyVersion` for both Origin policies.

## Open items the owner must resolve first

1. **Phase B acceptance** and the activation question: the normalized policy is runtime-inactive. A later, separately authorized change must decide how and where it is enabled; the current gate is test-only and denies every hosted environment by design.
2. **XP model (D6 / earlier D3 in the consolidation register).** The approved single account-level journal replaces the per-cycle XP in the Empire code. Phase C must not ship the old first-cycle XP. Phase D owns the journal; Phase C needs a decision on whether the first business award waits for Phase D.
3. **Level 5 requirement.** D3 requires Level 5; Level 5 comes from the XP journal (Phase D). Phase C therefore depends on the XP decision above.
4. **Business template approval.** `online-fashion-shop` must move from inactive to approved with the D3/D4 numbers as one versioned package; the registry is untouched in Phase B.
5. **Hosted rehearsal** of migrations 003/004 and the restore drill (issue #30) remain unauthorized and unverified.
6. **Residual regime luck** (see the simulation report, 201 G for a median path) and whether it is acceptable before businesses depend on Origin capital.

## Not authorized by Phase B

Business activation, XP changes, recovery grants, Story missions, delegated operations, reliability scoring, any hosted configuration, deployment, merge, bot, domain or token change. Do not begin Phase C until the founder approves it.
