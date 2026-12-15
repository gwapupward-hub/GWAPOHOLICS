# EA-02A — Repository reconciliation, implementation register and PR disposition

**Operation:** EMPIRE ASCENSION EA-02 · **Inspected:** 2026-12-15 · **Branch:** `claude/gwapoholics-v2-sprint-1-0kr1uk`
**Canonical baseline:** `main` at `6afac37` (merge of PR #67). Every finding below was read from GitHub (`gh api`) or `git` on this date.

## 1. Canonical baseline

| Item | Verified state |
|---|---|
| `main` head | `6afac37` → `3f1613b` (#66) → `be6a862` (#65) → `89e0be9` (#64) → `2af6ec1` (#63) → … |
| Open PRs | **#44** (draft, B2 evidence + Preview rollback scripts) and **#45** (draft, restricted iOS beta). Both are 157 commits behind `main`. |
| Deployment guard | `vercel.json` `git.deploymentEnabled` is `false` for `main`, every integration branch and (from EA-02 commit `84d780a`) this branch. |
| Session branch | Was fully merged into `main` (0 commits ahead). Fast-forwarded to `6afac37` before EA-02 work. |
| Migrations | 001–006 unchanged (pinned by tests). Draft 007 is on `main` but is applied by no script, workflow or runtime path. |

## 2. Where EA-01A–D, RC-01–07, FR-01–08, TRA and "seed-377" live

Every branch was searched (`git grep` across all remote refs and commit messages) for `EA-01`, `Empire Ascension`, `RC-0[1-7]`, `FR-0[1-8]`, `TRA` and `seed-377`/`seed 377`.

**Result: none of them exists in the repository on any branch, in any commit message or in any document.** The only hit for "377" is a count inside `discipline-indicator.json`, which is unrelated. EA-01A–D therefore exists **only in reports outside this repository**, or in a workspace that was never pushed. It cannot be verified, reproduced or merged from here.

Consequence for EA-02B: the "seed-377 deadlock" cannot be reproduced, because its seed, simulator and definition are not in the repository. EA-02 instead verified deadlock freedom on the code that exists:
- the Sprint 02 exhaustive reachability check (1,099,133 states, 0 permanent rule lockouts);
- the new end-to-end gameplay test, in which real distress is followed by recovery and a return to operating, over HTTP and on PostgreSQL.

The founder must supply the EA-01D artifacts (seed, simulator version, expected state), or confirm that the Sprint 02 recovery candidate supersedes them. This is decision **FD-01** in the founder briefing.

RC-01–RC-07 and FR-01–FR-08 are also undefined here. EA-02 treats the approved D7 recovery policy (`docs/operation-capital/APPROVED_POLICY_REGISTER.md`) and the Sprint 02 ratified candidate as the canonical recovery contract, and changes neither of them.

## 3. Do-not-merge instructions vs. actual merges

| PR | Description said | Actual | Actor |
|---|---|---|---|
| #63 Operation Capital Phase D | do not merge | merged 2026-11-29 12:16 | `gwapupward-hub` (owner) |
| #64 OC-D-002 GwapEconometrics | do not merge | merged 2026-11-29 17:59 | `gwapupward-hub` |
| #65 OC-E-001 Financial Resilience | draft, do not merge | merged 2026-11-29 19:49 | `gwapupward-hub` |
| #57, #58 (drafts) | do not merge | recorded merged 2026-11-28 22:35 | carried in by #60 (Operation Consolidation); no separate merge actor |
| #55 (draft) | — | recorded merged with #60 | same |
| #10 V1 secure API | — | merged into `feat/telegram-auth-and-ledger-foundation`, **not `main`** | `gwapupward-hub` |

**Reconciliation.** Each merge into `main` was made by the repository owner's account. The agent did not perform any of them. EA-02 treats the owner's merges as the canonical decision and does not revert them.
- **Safety:** none of the merged work is active in a hosted environment. Each module is gated by test-only acknowledgements that `VERCEL` and `VERCEL_ENV` refuse, and `main` does not deploy.
- **What remains open:** the merges did **not** approve migration 007, the Flexible threshold or any hosted activation. Those gates are still open (see the founder briefing).

## 4. Canonical implementation register (main + this branch)

| Area | Module(s) | State | Activation |
|---|---|---|---|
| v1 game | `game-core.mjs`, `server/game-service.mjs`, `api/game.js` | Live on Preview | Preview only |
| Telegram auth / sessions | `server/telegram-auth.mjs`, `server/session.mjs`, `api/session.js` | Live on Preview | Preview only |
| **Founder-only beta gate** | `server/beta-access.mjs` (EA-02, from PR #45) | Implemented, off unless `GWAP_BETA_MODE` is set | Needs configuration |
| Origin (D1) | `server/v2/origin-*.mjs`, `founder-service.mjs` | Implemented | `GWAP_V2_FOUNDER_HUB` (off) |
| Regime Origin policy (Phase B) | `origin-regime-policy.mjs` | Implemented | test-only ack |
| Streetwear & Resale (D3/D4, Phase C) | `phase-c-economics.mjs`, `market-view.mjs`, migration 005 | Implemented | test-only ack |
| XP journal (D6, Phase D) | `phase-d-xp.mjs`, migration 006 | Implemented | test-only ack |
| Historical XP reconciliation | `scripts/xp-reconciliation-*.mjs` | Local + hosted procedure | Hosted rehearsal BLOCKED |
| **Recovery (D7)** | `recovery-*-candidate.mjs`, draft 007, **now wired through `server/v2/http.mjs` and the Founder Hub (EA-02)** | Implemented end to end | test-only ack + schema flag; API passes no store |
| GwapCoach | `gwapcoach-candidate.mjs` | Pure prototype, not wired | none |
| Expansion (D5) | legacy `reinvest` path only (unapproved starter offer) | **Not implemented for Streetwear** | Blocked: D5 needs "no active recovery restriction", which D7 leaves undefined |
| Delegated / offline operations (D8) | — | **Not implemented** | Blocked: D8 reservation semantics "require explicit specification" |
| Story Mode chapters (D2) | — | **Not implemented** | Blocked: D2 scoring/mastery thresholds "not specified" |
| Internal reliability (D10) | — | Not implemented | Blocked: scoring functions need review |

## 5. Duplicates, obsolete paths and flags

- **Two recovery systems coexist by design.**
  - The v1 "learning check" recovery (`app.mjs` `#recovery-form`, `server/game-service.mjs` `recover`) belongs to the live v1 game.
  - The v2 D7 recovery is the founder-mode system.
  - Neither replaces the other; removing v1 recovery would change live Preview behaviour. No change.
- **Legacy operating-cycle path** (`operations.mjs`, `operate`/`reinvest`): reachable only with the *unapproved* illustrative starter offer, whose economics are `null` in every configuration, so it is unreachable in practice. Its tests still cover it. Recommended for removal once D5 is specified, because D5 will replace `reinvest` for Streetwear. Not removed now: removing it would change migration 004 semantics and the passing restore drills.
- **Flags** are consistent. Every v2 capability is a conjunction that adds a guard on top of the previous ones (`founderHubEnabled → business → operations → market → Phase C → Phase D / recovery`). No flag on its own is an approval flag, and every hosted marker denies. The EA-02 `config.recovery` follows the same rule. `tests/ea02-recovery-integration.test.mjs` verifies the denial matrix.

## 6. Recommended PR disposition (no PR was merged, closed or deleted)

| PR | Recommendation | Reason |
|---|---|---|
| **#45** restricted iOS beta | **Close as superseded after founder review.** | Its allowlist is reconciled onto `main` by EA-02 (`server/beta-access.mjs`), now covering `/api/v2/founder`, which #45 left open. Its new Vercel project / Neon database plan conflicts with "do not provision new infrastructure". Its `BOT_USERNAME=""` and banner copy are beta-deployment choices for the founder. Keep the branch for history. |
| **#44** B2 evidence + Preview rollback | **Keep open; re-base only when the B2 gate (#30) is worked.** | Operator scripts for an OPEN gate. 157 commits behind; no conflict with v2 code (scripts/docs only). |
| #49 daily challenge | Already closed, unmerged. Keep closed. | Outside v2.1 scope (daily challenge is a later, inactive XP source in D6). |
| #5 / #10 telegram-auth foundation | Already closed / merged into a side branch. No action. | Superseded by `main`'s auth. |
| Stale branches (`claude/...` before EA-02, `feat/v21-empire-completion`, `integration/v21-empire-main`, `docs/v2-1-story-mode-roadmap-20261128`) | Fully merged; safe to delete **with founder authorization**. | 0 commits ahead of `main`. |
| `manus/daily-challenge-expansion`, `chore/neon-ai-agent-setup`, `feat/telegram-auth-and-ledger-foundation` | Unmerged; archive, don't delete. | Hold unique commits. |
