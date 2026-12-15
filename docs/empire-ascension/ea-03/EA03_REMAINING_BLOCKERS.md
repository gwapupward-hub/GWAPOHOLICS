# EA-03 — Remaining blockers and smallest actions

## 1. External / infrastructure (engineering cannot proceed without these)

| ID | Blocker | Gates | Smallest action (owner) |
|---|---|---|---|
| B1 | Neon API returns 401 (re-checked 2026-12-15, two read-only GETs) | G06, G10, G12, EA03-G11 | Give this session a working **read-only** Neon API credential; rerun one read-only project listing (founder) |
| B2 | No authorized rehearsal branch or least-privilege role | G06, G10, EA03-G11 | Separately authorize creating one rehearsal branch from Preview and a rehearsal role; provide its URL as `GWAP_HOSTED_REHEARSAL_DATABASE_URL` (founder) |
| B3 | B2 restore drill, issue #30 | G11 | Run the backup workflow against verified non-empty Preview, then restore `public` tables into a new empty database (operator, `EA03_INFRASTRUCTURE_ACCEPTANCE.md` §4) |
| B4 | Physical iPhone run | G19 | Authorize an isolated test deployment of the candidate; run `docs/IOS_QA_RUN_SHEET.md` EA-03 section (founder) |

## 2. Policy details (implementation is ready; values are missing)

| ID | Missing | Gates | Where the request is written |
|---|---|---|---|
| P1 | Story scoring, mastery thresholds, correction semantics (D2) | G07, EA03-G08, EA03-G14 | `EA03_STORY_MODE_SPECIFICATION.md` §2 |
| P2 | Delegated reservation, cancellation, expiry, timing, market commitment (D8) | G08, EA03-G10, EA03-G14 | `EA03_OFFLINE_OPERATIONS_REPORT.md` §2 |
| P3 | Retention periods | G17, EA03-G13 | `EA03_BETA_POLICY_PACK.md` §5 |
| P4 | Support contact | G17 | `EA03_BETA_POLICY_PACK.md` §8 |
| P5 | v1 table deletion or pseudonymization (DEL-01) | G13, G17, EA03-G13 | `EA03_BETA_POLICY_PACK.md` §6 |
| P6 | Original EA-01A–D / RC / FR / TRA / seed-377 documents | G04, EA03-G02 | `EA03_CANONICAL_POLICY_REGISTER.md` §1 |

## 3. Retained by founder decision (not engineering defects)

| ID | Item | Status |
|---|---|---|
| R1 | Flexible 750 G insolvency above 5 % (12.09 % Adaptive, 7.50 % Conservative) | Open release blocker until the target is met under approved rules or the founder revises the acceptance contract |
| R2 | Sponsored timing incentive (ML-01) | Accepted, monitored |

## 4. Founder authorizations (never taken by engineering)

Merge, any deployment, applying 007/008 anywhere hosted, closing PR #45, deleting branches, inviting testers, production flags, bot changes (issue #34).
