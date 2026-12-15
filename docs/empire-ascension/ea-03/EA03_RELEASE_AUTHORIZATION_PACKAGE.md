# EA-03 — Release authorization package (for later use)

**v2.1 is not release-ready.** This package lists what a release decision will need; it authorizes nothing.

## 1. Preconditions (all required)

1. **Hosted evidence:** G06, G10, G11, G12 and EA03-G11 at PASS — 007 and 008 rehearsed on an isolated branch with rollback verified, reconciliation clean, B2 restore into a new empty database matching aggregates.
2. **Policy:** P1 and P2 specified and implemented (or steps 8 and 19 explicitly scoped out of v2.1 by the founder); P3–P5 decided.
3. **Economy:** R1 resolved — Flexible meets < 5 % under approved rules, or the founder signs a revised acceptance contract.
4. **CI:** fresh exact-candidate CI on the merge candidate (historical runs do not count).
5. **Device:** G19 physical iPhone pass on that exact commit.
6. **Beta:** `EA03_BETA_POLICY_PACK.md` legally reviewed and signed off; allowlist of 1–15 founder-approved 18+ accounts; support contact live.
7. **Production:** separate founder approval under issue #34 for any production deploy or bot change.

## 2. Activation order (once authorized)

1. Apply 007 then 008 to the beta database only (never Preview/main without separate approval), with `gwap.confirm_v2_rollback` unset.
2. Deploy the exact candidate to the isolated beta target with the beta allowlist.
3. Enable flags one at a time and observe: Phase C/D (already gated) → recovery → expansion → deletion. Story Mode and delegated operations stay off until P1/P2 are implemented.
4. Watch: ledger mismatches (target 0), duplicate grants (0), recovery claim intervals (ML-01), lesson-flag share, Flexible vs Scheduled outcomes.

## 3. Rollback

Unset the candidate flags (all default off) and redeploy the previous build. Roll back 008, then 007, only while their tables hold no rows (`*.down.sql`, each requires `gwap.confirm_v2_rollback=yes` and refuses otherwise). Never delete ledger rows to roll back.

## 4. v2.2 readiness (assessment only)

Not ready to start. Prerequisites: a v2.1 release; real-founder observations replacing the synthetic player models; P1/P2 implemented (v2.2 would build on Story Mode and delegated operations); hosted reconciliation and backup gates closed.
