# EA-03 — Founder briefing

**Outcome: PARTIAL.** Every EA-03 task that could run without hosted credentials, a physical iPhone or missing policy values is implemented, tested and documented. v2.1 is **not** release-ready. Nothing was merged, deployed, activated, or written to any hosted database; no tester was invited; no economic parameter changed.

| | |
|---|---|
| Branch | `claude/gwapoholics-v2-sprint-1-0kr1uk` (deploys disabled in `vercel.json`) |
| Code candidate | `b890065` (implementation `2cd4ad0` + evidence/lockfile/tests `b890065`) |
| Exact-candidate CI | `b890065`: baseline, postgres-ledger, mobile-engines (Chromium + WebKit) all success |
| Companion reports | the 14 other `EA03_*.md` files in this folder |

## 1. Status by category

**Fully implemented and verified**
- FD-12 lockfile (`npm ci` in CI); FD-10 PR #45 supersession prepared, #44 retained (nothing closed or deleted); FD-04 timing incentive documented as monitored limitation ML-01.
- Production protections unchanged and re-verified.

**Implemented and verified, but inactive (test gates only)**
- **FD-03 / CE-13:** Comeback now requires owning a business (policy, service, DB trigger). 0 of 3,000 non-owner states reach it; owners unaffected. Pre-business founders are pointed to Origin replay.
- **FD-05:** each resolution records the real balance; forgeries are refused. Honest extra-lesson share 11.78 % → 10.32 %; adversary detection unchanged. No penalties.
- **FD-07:** capacity expansion (300 G, 10 → 14 units, D5 terms) judged on current health, never on past recovery. Healthy, distressed, recovered, short-capital, concurrent, duplicate, interrupted and unsettled cases pass on memory and PostgreSQL, plus a browser test.
- **FD-02 / FD-13:** engine-derived weak-market downside for both suppliers shown before the choice (Scheduled −12/−54/−93 G, Flexible −34/−78/−122 G), Scheduled recommended, nothing hidden or pre-selected; education-only recession guidance.
- **FD-11:** account deletion (request, confirm, cancel, operator completion, session revocation, evidence) on memory and PostgreSQL.
- Draft migration **008** (additive, rollback-guarded); 001–007 unchanged.

**Architecture built; closed pending your specification**
- **FD-06 Story Mode** (step 8): ceilings and improvement-only settlement enforced; scoring/mastery not specified, so it stays closed.
- **FD-08 offline operations** (step 19): bounded, exactly-once contract on the online engine; reservation/cancel/expiry semantics not specified, so execution stays disabled.

**Awaiting infrastructure**: Neon API still 401 (migration 007/008 rehearsal, hosted reconciliation, connection resilience); B2 restore drill (issue #30).

**Awaiting physical-device testing**: G19; run sheet updated (`docs/IOS_QA_RUN_SHEET.md`, EA-03 section).

**Awaiting founder authorization**: merge, deployment, hosted 007/008, closing PR #45, branch deletion, testers, G20.

## 2. Findings you should know

1. **The original EA-01A–D, RC/FR, TRA and seed-377 documents do not exist anywhere** in the repository or its history. The register uses every source that does exist and names what is missing.
2. **Sponsored is not a pre-business route under D7** (it opens only after Comeback is exhausted). The EA-03 brief lists it as one. I did not change the order (PD-04 below).
3. **DEL-01:** the v1 tables are keyed by Telegram ID and are outside the deletion framework.
4. **The Flexible 750 G blocker stays open:** 12.09 % (Adaptive) and 7.50 % (Conservative) below 100 G at day 30; target < 5 %.

## 3. Decisions and inputs needed (consolidated)

| ID | Needed | Unblocks |
|---|---|---|
| PD-01 | Story scoring, mastery thresholds, correction semantics | step 8 |
| PD-02 | Delegated reservation/cancel/expiry/timing/market commitment | step 19 |
| PD-03 | Retention periods; support contact; v1 deletion (DEL-01) | beta policy, deletion |
| PD-04 | Should Sponsored open for pre-business founders? (default: no change) | policy clarity |
| PD-05 | Flexible blocker: keep, or sign a revised acceptance contract | R1 / G05 |
| PD-06 | Provide the EA-01/RC/FR/TRA/seed-377 originals, if they exist elsewhere | EA03-G02 |

## 4. Next smallest action

Give this session a working read-only Neon API credential and rerun one read-only project listing. That starts the 007/008 isolated rehearsal path (which still needs a separately authorized rehearsal branch and role).
