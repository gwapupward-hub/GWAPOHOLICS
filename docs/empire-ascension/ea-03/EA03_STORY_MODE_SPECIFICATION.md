# EA-03 — Story Mode "From Nothing to Everything" (FD-06)

**Status: architecture implemented and tested; closed pending founder specification.** `STORY_SCORING = null` in `server/v2/story-mode-candidate.mjs`, so `storyAvailability()` returns `story_scoring_unspecified` and `settleChapter` refuses. Nothing is reachable from the founder service, the API or the UI.

## 1. What is approved and enforced (D2, D6)

| Rule | Value | Enforced by |
|---|---|---|
| Chapters | The Opportunity, The Negotiation, The Setback, The Comeback, The Foundation | `STORY_POLICY.chapters` |
| First verified completion | up to 100 G and 50 XP | `completionMaxG`, `completionXp` |
| Mastery | up to 50 additional G and 25 XP | `masteryMaxG`, `masteryXp` |
| Per chapter | 150 G / 75 XP | `storyEntitlement` refuses histories above it |
| Campaign | 750 G / 375 XP | same, plus the credit cap in `settleChapter` |
| Combined Origin + Story capital | 3,250 G (business revenue and recovery excluded) | `settleChapter` caps by `3250 − originCreditedG − storyTotal` |
| Equal or worse replay | earns nothing; nothing is taken back | improvement-only credit, never negative |
| XP | once per chapter per kind; later improvements earn G only | `xp = completed ? 0 : 50`, `mastered ? 0 : 25` |
| Branches | share one lifetime entitlement per chapter | entitlement keyed by chapter, not branch |
| Award keys | distinct, deterministic: `story:<chapter>:<completion|mastery>:<sourceId>` | duplicate keys make the history invalid |
| Mastery without completion | impossible | `invalid_evaluation` / `invalid_history` |

Tests: `tests/ea03-candidates.test.mjs` — "Story Mode stays closed", "improvement-only credit…", "campaign 750/375 and combined 3,250 G ceilings…".

## 2. What is NOT approved (founder specification needed)

D2 says: "Exact scoring and mastery thresholds are not specified; return for review before implementation." EA-03 says not to invent them. The engine therefore accepts an evaluation only from an approved scorer. The founder must specify, per chapter:

1. **Skill inputs** — which decisions are scored (the brief lists financial literacy, negotiation, opportunity recognition, resource management, risk assessment, decisions under pressure, resilience).
2. **Completion amount** — how a verified result maps to 0–100 G (e.g. score bands, or a formula like Origin's best-score delta).
3. **Mastery threshold and amount** — what counts as mastery and how it maps to 0–50 G.
4. **Correction semantics** — whether a later correction to a scored run can reduce a future entitlement (the current code never reduces credit already paid).
5. **Randomness and disclosure** — whether chapters use seeded regimes like Origin, and what the player may see beforehand (GwapCoach rules already forbid disclosing future seeds or outcomes).

## 3. Remaining work after the specification

| Step | Size | Notes |
|---|---|---|
| Scorer module per chapter | M | Pure, deterministic, server-only, same pattern as `origin-policy.mjs` |
| Storage | M | Additive migration: `v2_story_runs`, `v2_story_awards` (append-only, unique award key), XP via the existing journal |
| Service commands | M | `story_start`, `story_answer`, `story_finalize` behind a test gate, mirroring Origin |
| UI | M | "Continue My Story" already exists as a pathway; it needs chapter screens |
| Tests | M | Memory + PG twins, concurrency, idempotency, ceilings |

Until then, journey step 8 (Continue My Story) stays **awaiting policy details**.
