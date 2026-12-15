# EA-02I — Founder-only beta policy pack (DRAFT for founder review)

**Status:** working draft. **Not legal advice and not independently reviewed.** Nothing here is published, live or approved. It covers the founder-only iOS beta of v2.1 in the Telegram Mini App. It extends `docs/LEGAL_DISCLOSURES_DRAFT.md`, which was written for v1 and still says "you begin with 1,000 G". In v2.1 every founder begins Origin at **0 G**.

Items marked **[FOUNDER]** are decisions this pack deliberately does not make. Items marked **[FACT]** are checked against the code on `main`/this branch.

## 1. Eligibility and age
- **[FOUNDER]** Minimum age, parental-consent rule and permitted countries. No threshold is invented here. Telegram's own terms are not a substitute.
- Beta admission is technical as well as written. With `GWAP_BETA_MODE=restricted`, only the Telegram IDs in the server-only `GWAP_BETA_ALLOWED_IDS` (1–15) can sign in or use `/api/game` and `/api/v2/founder`. **[FACT: `server/beta-access.mjs`, `tests/beta-access.test.mjs`]**
- Testers confirm eligibility and consent (section 3) before their ID is added.

## 2. Privacy notice (beta)
What the beta stores **[FACT]**:
- the Telegram numeric user ID, which keys every record;
- founder progress: Origin runs and decisions, quest results, best score, capital ledger, business, market commitments and resolutions, XP journal, recovery lessons, answers' scores and receipts;
- command idempotency receipts.

It also stores pseudonymous analytics events, **only** when `GWAP_V2_ANALYTICS_KEY` is set; the founder ID is HMAC-hashed and the Telegram ID is not stored in events.

Sessions use a signed, HttpOnly, Secure, SameSite=Strict cookie that lasts at most one hour **[FACT: `server/session.mjs`]**. Display names from Telegram are not persisted by the v2 founder service.

**[FOUNDER]** The following must be confirmed by an audit of the hosted configuration, not assumed:
- hosting and backup providers and their regions (Vercel, Neon, Backblaze B2 for Preview);
- the support contact;
- retention periods.

Do not claim "no personal data", "never shared" or "automatically erased" (see `LEGAL_DISCLOSURES_DRAFT.md`).

## 3. Consent (tester agreement, draft)
The tester confirms that they:
1. are eligible under section 1;
2. understand this is a **pre-release test** that may contain defects, data loss or resets announced in advance;
3. understand that virtual G has no value (section 4);
4. agree that gameplay records listed in section 2 are stored for the beta;
5. may withdraw at any time and request deletion (section 6);
6. will not share screenshots containing other people's data, Telegram launch data, cookies or tokens.

## 4. Virtual currency disclosure (required wording)
> **G is a virtual, in-game score.** It is not money or cryptocurrency, has no cash value, and cannot be bought, sold, transferred, withdrawn, redeemed or exchanged. No token exists. Telegram Stars are not accepted or converted.

**[FACT]** No code path converts G to anything. Withdrawals, Stars, tokens and real-money exchange are absent, and EA-02 activates none of them.

## 5. Gameplay and economic disclaimers
- The scenarios are fictional education and entertainment, not financial, investment or legal advice.
- Market forecasts can be wrong and profit is never guaranteed. Unsold stock is written down. Losses are possible and are part of play. **[FACT: disclosure shown before every plan, `phase-c-economics.mjs` `publicOpportunity`]**
- Recovery (Comeback, Sponsored) is limited and needs a passed lesson. It never gives XP, and it never sells or takes anything the founder owns. **[FACT: recovery panel copy]**
- "Insolvent" and "depleted" are game labels, not legal bankruptcy (D7).

## 6. Data retention and account deletion
- **[FOUNDER]** Retention period for beta records after the beta ends.
- **Deletion procedure (operator):**
  1. Remove the tester's ID from `GWAP_BETA_ALLOWED_IDS`. Access ends on the next request, including existing cookies **[FACT: tested]**.
  2. Delete that founder's rows on the beta database only, using a reviewed script run in a transaction. Ledger tables are append-only by trigger (`v2_reject_mutation`), so deletion needs an operator-only procedure. **None exists yet.** This is a blocker before any tester data exists.
  3. Encrypted backups keep data until their rotation; tell the tester this.
- Never run deletions on Preview or `main` data without separately documented founder approval (AGENTS.md).

## 7. Feedback and incident reporting
- Feedback goes to a founder-controlled Telegram chat or form **[FOUNDER: channel]**. Record device, iOS and Telegram versions and a UTC time. **Never** record `initData`, cookies, tokens or Telegram IDs (AGENTS.md rule 4).
- Incidents (data loss, wrong balance, someone else's data, security): stop the beta by setting `GWAP_BETA_MODE` to any non-`restricted` value. Every surface then returns 503 **[FACT: fail-closed]**. Then follow `docs/PRIVATE_BETA_MONITORING.md`.

## 8. Known limitations (as of this branch)
- Story Mode chapters (D2), expansion (D5), delegated/offline operations (D8) and internal reliability (D10) are not implemented. Their founder specifications are incomplete.
- Recovery, the Streetwear business and the XP journal run only in isolated test configurations. Hosted activation needs migrations 005–007 approved and applied, which has not happened.
- The Flexible supplier misses the <5% insolvency target at 750 G (CE-7).
- Physical-device acceptance is pending (G19).

## 9. Beta onboarding (draft, for invited founders)
1. Open the beta bot link you were sent inside Telegram on your iPhone.
2. Watch the opening, then play the five Origin quests. Your capital is your verified Origin score.
3. Replay Origin at any time; only a new personal best adds G.
4. At 750 G, Level 5 and with all quests done, open Streetwear & Resale and choose a supplier (Scheduled is recommended for new founders).
5. If cash falls below 100 G, open Recovery in the Founder Hub, pass the lesson and claim your Comeback.

## 10. Founder testing checklist
Use `docs/IOS_QA_RUN_SHEET.md` for device steps, plus these v2.1 checks:
- [ ] First launch at 0 G; five quests; score settles once; replay below the best pays 0 G.
- [ ] Founder Hub shows capital, next step and goals; no dead-end screen.
- [ ] Open the business at 750 G; forecast shown, actual market hidden until settlement.
- [ ] Lose to below 100 G; the recovery panel explains routes; lesson → claim → 250 G; no XP added.
- [ ] Force-close during a lesson; reopen; the same lesson resumes (server-held).
- [ ] Airplane mode during a claim; retry; balance credited exactly once.
- [ ] Safe areas, 320 px width, reduced motion, VoiceOver labels on lesson questions.

## 11. Rollback procedure
1. **Stop access:** set `GWAP_BETA_MODE` to anything except `restricted`, or remove all IDs. Every route fails closed with 503.
2. **Disable features:** unset `GWAP_V2_FOUNDER_HUB`. `/api/v2/founder` then behaves like a missing route.
3. **Code rollback:** redeploy the previous beta deployment through Vercel's rollback. Never touch the production project.
4. **Data rollback:** only through the reviewed restore procedures (`docs/B2_*`), into a new empty database, never into live Preview or `main`.

## 12. Release authorization checklist (beta)
- [ ] Founder approves sections 1, 2, 6 and 7 ([FOUNDER] items).
- [ ] An existing authorized beta environment is chosen. **No new Neon project, bot or Vercel project** without separate approval.
- [ ] Migrations needed for the chosen scope are approved and rehearsed on an isolated branch (005–007 as applicable).
- [ ] `GWAP_BETA_MODE=restricted` and the tester list are configured; the 403 for an uninvited ID is verified.
- [ ] The CE-7 decision is made (FD-02).
- [ ] An operator deletion procedure exists and is rehearsed (section 6).
- [ ] Physical iPhone run sheet passed and recorded (G19).
- [ ] Founder written go-ahead to invite testers (G20).
