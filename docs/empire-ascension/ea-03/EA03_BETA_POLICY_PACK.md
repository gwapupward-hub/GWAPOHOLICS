# EA-03 — Founder-only beta policy pack (FD-11)

**Draft for founder review. Not legal advice; needs qualified legal review before any public use.** Supersedes `docs/empire-ascension/ea-02/EA02_BETA_POLICY_PACK.md` where they differ. Items marked **[FOUNDER]** need founder input; nothing was invented for them.

## 1. Scope and eligibility (approved: FD-11)
- The initial beta is **founder-only**: restricted to founder-approved Telegram accounts, not publicly reachable, with **no external invitations**.
- Participants must be **18 or older**. The game collects no birth date; eligibility is the founder's attestation for each approved account. No minor may be added to the allowlist.
- Access is enforced server-side by `server/beta-access.mjs` (deny-by-default allowlist, 1–15 IDs, checked on `/api/session`, `/api/game` and `/api/v2/founder`). The allowlist values are deployment secrets and never appear in code, logs or this repository.

## 2. Virtual currency
- **G is virtual, server-authoritative and has no cash value.** It cannot be bought, sold, transferred, withdrawn or exchanged for money, crypto or Telegram Stars. No token exists or is planned in v2.1.
- Business results are game outcomes. Forecasts can be wrong and profit is never guaranteed (shown in the market panel and the supplier-risk panel).

## 3. Privacy (what the beta stores)
| Data | Where | Why |
|---|---|---|
| Telegram user ID | `v2_founder_telegram_accounts` (link only); v1 `players` and related v1 tables | identify the founder's session |
| Game state (capital, Origin results, business, cycles, XP, recovery receipts) | v2 tables, keyed by a random founder UUID | server-authoritative play |
| Idempotency receipts | `v2_command_receipts` (keyed by Telegram ID) | prevent double settlement |
| Pseudonymous telemetry | `v2_telemetry_events` (hashed analytics key) | funnel and economy measurement |
Never stored in the database: Telegram names or usernames (shown on screen only), raw `initData`, phone numbers, payment data.

## 4. Consent
Before first play the founder-approved participant is told (in onboarding copy, to be reviewed): what is stored (§3), that G has no value (§2), that the beta may be reset, how to request deletion (§6), and how to report problems (§8). Participation is voluntary and can stop at any time.

## 5. Data retention — **proposal for founder approval** (no prior schedule was found)
| Record | Proposed period | Control |
|---|---|---|
| Live beta database rows | until deletion request, or **[FOUNDER]** days after the beta closes | operator procedure |
| Encrypted offsite backups (B2) | **[FOUNDER]** days (suggest the existing B2 Object Lock period, so deletion evidence matches it) | `backupRetentionDays` in `completeAccountDeletion` |
| Pseudonymous telemetry | **[FOUNDER]** | not yet automated |
| Deletion completion evidence | for as long as the economic records it describes | stored in `v2_account_deletion_requests` (no personal identifier) |
Until approved, completion evidence records `backupExpiry: "schedule_pending"`.

## 6. Account deletion (implemented as an inactive candidate)
Founder side (authenticated Telegram session; request data never names the account): `account_deletion_status`, `account_deletion_request` (requires the exact phrase **DELETE MY FOUNDER ACCOUNT**), `account_deletion_cancel`. One pending request per founder; duplicates return the same request; retries replay.

Operator side: `completeAccountDeletion({ deletionRequestId, operatorRef, backupRetentionDays })` — an authorized operator reference is required. In one founder-locked transaction it:
1. removes the Telegram link (revokes access: an existing session no longer resolves; a new login starts a new founder at 0 G);
2. removes Telegram-keyed v2 command receipts;
3. **keeps** append-only economic integrity records, which are keyed only by the random founder UUID and no longer linked to a person;
4. records completion evidence (counts removed, operator reference, backup expiry) with no Telegram ID.

Verified on memory and PostgreSQL: `tests/support/ea03-deletion-suite.mjs`. Requires draft migration 008. **Gap DEL-01:** v1 tables (`players`, `quest_runs`, `command_receipts`, `virtual_ledger`) are keyed by Telegram ID and are not yet covered; a founder decision is needed on deleting or pseudonymizing v1 rows before any participant's v1 data exists on a beta database. Never run deletion on Preview or `main` data without separately documented founder approval (AGENTS.md).

## 7. Security
Server-side Telegram signature check, HttpOnly session, per-founder advisory locks, idempotency, append-only ledgers, deny-by-default beta allowlist, deploys disabled for `main` and engineering branches. Findings: `EA03_SECURITY_AND_INTEGRITY_REPORT.md`.

## 8. Incidents and support
- **Support contact: [FOUNDER]** — none is invented. Until confirmed, participants report through the founder directly.
- Incident steps: stop the beta deployment (unset the beta flags, or pause the Vercel project), preserve logs without secrets, record the incident, notify affected participants via the support contact, review before re-enabling.

## 9. Founder checklist before the first participant
- [ ] Approve §5 retention periods.
- [ ] Confirm the support contact (§8).
- [ ] Decide DEL-01 (v1 rows).
- [ ] Apply draft 008 only on the beta database, after the isolated rehearsal.
- [ ] Legal review of this pack.
