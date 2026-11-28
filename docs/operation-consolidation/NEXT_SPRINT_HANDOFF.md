# Next sprint handoff

**28 Nov 2026 · from Operation Consolidation (candidate `26af149`, PR #60 draft).** The candidate is consolidated and verified in isolation; v2.1 is not complete. Ranked by what unblocks the most.

## 1. Recommended next sprint: "Decide, rehearse, harden"

| Rank | Work | Owner | Why now |
| --- | --- | --- | --- |
| 1 | Founder decisions D1 (Origin numbers, seed regime), D2 (starter business package), D3 (XP model), D4 (failure/recovery) — see `ECONOMIC_DECISION_REGISTER.md` | Founder | Without D2 no business can open anywhere; D1 changes how fast capital is earned. |
| 2 | Approved isolated Neon rehearsal of 003/004 and restore drill (issue #30 categories 4–6) | Founder + engineering | The only way to evidence recoverability and hosted migration safety. |
| 3 | Merge-prep change set (separate authorization): drop the `vercel.json` guard, generalize `authFailureMessage` copy (S1, S2), decide on `audio-lab.html` and the experimental workflow (S8, S9) | Engineering | Removes the known merge hazards. |
| 4 | Additive migration 005: owner-immutability trigger on `v2_businesses` (S5); typed errors in `handleGame` (S6) | Engineering | Closes the lows. |
| 5 | Wire the chosen XP model with award keys; implement the approved failure/recovery rule | Engineering | Needs D3/D4. |
| 6 | One consolidated physical acceptance pass (`FINAL_QA_PLAN.md`) | QA + founder | After 1–5. |

## 2. Authorization boundaries (unchanged)

Merging PR #60, production or Preview deployment, any hosted database change, Neon branch reset or deletion, bot or BotFather changes, DNS, public announcements, invitations, tokens, Stars and marketplace work each need separate explicit founder authorization.

## 3. PR disposition

| PR | Disposition |
| --- | --- |
| #55 | Superseded by #60 for integration. It stays open and untouched. Reason it could not merge: #56 (opening splash) landed on main after #55 was cut, creating conflicts in `app.mjs`, `index.html`, `package.json`. |
| #57 | Included unchanged in #60 (textually clean). |
| #58 | Included unchanged in #60 as inert code; Tone.js not installed. |
| #49 | **Not integrated.** Daily challenge, leaderboard, achievement notifications, an auto-merge script and a dev server bound to `0.0.0.0` are outside the v2.1 consolidation scope, and the auto-merge script conflicts with the rule that merges need founder authorization. Founder to choose: keep for a later retention sprint (rebase after D1–D4), split, or close. Not closed by this operation. |

## 4. Tone.js follow-up recommendation (research only; nothing installed)

| Question | Assessment |
| --- | --- |
| Advantages | Scheduling accuracy, richer synthesis and sample handling than the current hand-rolled Web Audio scheduler. |
| Cost | A bundle build of the full library is large (hundreds of KB uncompressed); a tree-shaken subset must be measured before any decision. Measure on the experimental workflow artifact, not guessed. |
| Telegram iOS WebView | Unverified. Requires a physical iPhone test of context unlock, interruption and background suspension. |
| Gesture rules | Audio must start only after a user gesture; the current layer already calls `resume()` synchronously in the gesture. |
| Memory and CPU | Unmeasured; must be profiled against the 16 s opening and the ambient layer on a mid-range phone. |
| Lifecycle | Must stop on `visibilitychange: hidden` and dispose all nodes; the director already disposes safely and bounds its dedupe memory. |
| Flags and fallback | Keep `enabled:false` by default behind a server flag; native Web Audio remains the fallback. |
| Licensing and supply chain | Tone.js is MIT; pin exact versions and a lockfile, disable lifecycle scripts, and review transitive packages before adoption. |
| Recommendation | Do not adopt now. Revisit after the physical acceptance pass shows whether native audio is insufficient. |

## 5. Retention, failure and interoperability notes (assessment only)

Retention loops (daily challenge, streaks, comeback) exist only in #49 and are unevaluated. Failure and recovery is the largest gap in the core loop (D4). GwapScore, GNS, optional TON Connect, Deal Room and collectibles have no code and must not be activated; their prerequisites are an approved XP/score model and an identity decision that does not depend on a wallet.
