# G3 — Economic counterexample register and recovery-policy specifications

**Status: analysis and specifications for review. Nothing here is implemented or active.** Evidence: `evidence/econometrics/g3-reachability.json` (deterministic, pinned, recomputed by `tests/gwap-econometrics-g1-g5.test.mjs`) and `evidence/econometrics/g2-lifecycle.json`. Preserved unchanged: 750 G business entry, the 250 G Comeback top-up, zero recovery XP, Sponsored 20 / 10 / 5 G ceilings, one claim per rolling 24 h, 35 G per rolling 7 days. No award source was invented or activated.

## 1. Definitions

A founder is **permanently locked out** when no sequence of *permitted* actions can return them to a state that earns capital again: an owner who can operate (≥ 100 G) or a non-owner who can open (≥ 750 G). The analysis assumes perfect play and passed assessments, so a lockout found here is a **rule** lockout, not a skill outcome. Skill-limited founders are measured separately by simulation (G2) and are never described as rule-locked.

Method: exhaustive breadth-first search over the exact rule state (owner, capital, Origin headroom, grants used, cumulative granted, Comeback eligibility) for every owner below 100 G and every non-owner below 750 G permitted by the capital identity: **751,800 states per policy variant**. Witnesses are built from the real engine functions, never from formulas.

## 2. Structural facts (proved, not sampled)

| Fact | Evidence |
| --- | --- |
| Every one of the 32 Origin regime classes can score exactly 0 and exactly 2,500. | exhaustive enumeration of 81 paths × 2 regimes × 5 quests through `chainResult` + `scoreRegimeQuest` |
| A non-owner can never be rule-locked below 750 G. Their capital is Origin credits (plus any grant), so it never falls; whenever it is below 750 G the remaining Origin headroom exceeds 1,750 G. | capital identity (`v2_origin_reconciliation_issues`); search finds 0 non-owner lockouts in every variant |
| A founder who graduates with 0 G is not locked out: one replay can credit up to 2,500 G. | search; G2 `collapse-graduates` (all 10,000 opened with random replays) |
| Level 8–10 are unreachable under the approved awards (Phase D maximum 1,075 XP = Level 6; with the approved introductory Story 1,450 XP = Level 7). | `levelReachability` in G1 evidence; reported, rules not altered |

## 3. Counterexample register

| ID | Class | Counterexample | Reachable today? | Witness | Resolution path (founder decision) |
| --- | --- | --- | --- | --- | --- |
| **CE-1** | Permanent financial lockout | An **owner below 100 G whose Origin headroom cannot cover the gap** (e.g. Origin best already 2,500 G). Operating is refused (`insufficient_capital` for all three plans), an Origin replay credits 0, pause moves nothing, a second business is not allowed, and no recovery mechanic exists. | **Yes, under the implemented v2.1 rules.** 15,150 of 751,800 rule states. | Real engine: 2,500 G graduate opens (2,000 G), then 24 aggressive/balanced plans into weak markets (scheduled; 16 for flexible) reach 92 G; every implemented action then adds 0. G2: all 10,000 exhausted owners at 50 G stay below 100 G for 60 days. | Implement the approved D7 Comeback and the Sponsored terms (variant `approved-recovery-spec`: **0 lockouts**). Release blocker for any live business activation. |
| **CE-2** | Specification gap | The **asset-aware Comeback** wording ("verified available assets") combined with Sponsored opening only "after grants exhausted": an owner denied Comeback because the business counts as an asset has unused grants, so Sponsored never opens either. | Only if the asset rule is written that way; not implemented. 10,100 rule states. | search, variant `approved-recovery-spec+asset-denial` | Proposed fix: Sponsored opens when grants are exhausted **or Comeback is ineligible** (variant `proposed-sponsored-eligibility-fix`: **0 lockouts**). Needs approval. |
| **CE-3** | Progression lockout | A founder whose verified history predates the journal (or crossed it mid-run) stays below Level 5 for ever: replays are not first completions, and graduation needs five quest awards. | Yes, for any pre-journal founder, until G0 is applied. | Phase D suite (`mid-run`, `cross-policy`); G0 rehearsal shows reconciliation lifts them to 775 XP / Level 5 and they can open. | Separately authorized G0 apply on a verified restore (this sprint provides the rehearsal, not the authorization). |
| **CE-4** | Fail-closed lockout | A corrupt XP journal (`xp_review_required`) blocks every command that would pay an award, including the first profitable resolution; the founder can still pause or lose but never record a first profit. | Only after out-of-band damage. | Phase D suite (corrupt journal); dry run blocks the whole batch on the same defect. | FD-D3 ratified fail-closed. Needs an operator repair runbook and an alert (`integrity.reconciliation_exceptions`). |
| **CE-5** | Data-integrity lockout | A founder whose Origin credit chain fails `assertOriginEntitlement` (best ≠ total credited) cannot settle a replay; combined with CE-1 there is no route. | Only after damage or a legacy credit chain. | code path `origin_reconciliation_required` | Capital-chain reconciliation (not designed); detect with the existing capital reconciliation view. |
| **CE-6** | Conditional, test-only | A founder holding a non-Streetwear (legacy fixture) business can neither operate (template not approved) nor open Streetwear (one business per founder). | No: the fixture template cannot be opened in any hosted configuration. | `operatingPolicyFor` returns null for an unapproved template | Keep the fixture path test-only; never enable it where real founders exist. |

**Not counterexamples** (and why): a 100–749 G non-owner (Origin always has headroom; the gap is skill); a 0 G graduate (one replay can pay 2,500 G); an owner with 100–749 G (can operate; the 750 G entry applies only to opening, and v2.1 has one business).

## 4. Sponsored exploitation bounds (exact)

Computed by exhaustive dynamic programming over daily claim schedules (claims ≥ 24 h apart, 20 / 10 / 5 G by position in the trailing 7 days, ≤ 35 G per 7 days):

| Horizon | Maximum Sponsored G per founder |
| --- | ---: |
| 7 days | 35 |
| 30 days | 140 |
| 90 days | 370 |
| 365 days | 1,435 |

From 0 G, Sponsored alone needs at least **20 days** to reach 100 G (from 50 G: 9 days; from 80 G or more: 1 day). G2 confirms the shape: exhausted owners at 50 G recover after a median 216–288 hours depending on the assumed pass rate.

**Manufactured distress.** G2 `manufactured-distress+recovery` (deliberately buying into weak forecasts, assessments always passed) farms on average **155 G of Comeback and 7 G of Sponsored per founder in 60 days**. That is bounded by the 500 G lifetime Comeback cap and the 35 G weekly Sponsored cap, but it is real issuance obtained by losing on purpose. Abuse checks (the ratification's "no farming via deliberate losses") must be specified before activation; the exploit metric `exploit.loss_into_weak_forecast_share` is defined in the G5 contract.

## 5. Recovery-policy specifications (for review; not implemented)

### 5.1 Asset-aware Comeback (contract `comeback-v1`, proposed)

| Field | Specification |
| --- | --- |
| Trigger | cash < 100 G (`v2_capital_accounts.balance_g`), verified inside the founder transaction |
| Amount | top up to exactly 250 G; never more than `500 − cumulative granted` |
| Limits | at most 2 lifetime grants, 500 G cumulative, 7-day cooldown from the previous grant |
| Assessment | a verified educational assessment with score ≥ 80 %; a failed attempt pays 0 and may be retried after 24 h (proposal) |
| Asset rule | **Open question.** If business assets are counted, the denial must open Sponsored (CE-2). Proposal: assets do not deny Comeback in v2.1; abuse is handled by the loss-pattern checks below. |
| XP | 0, always |
| Abuse | a grant is refused if, in the 7 days before distress, more than a defined share of operations were the largest plan into a weak forecast (threshold to be pinned from G2 distributions, not guessed) |
| Ledger | new append-only grant receipt, capital identity extended by `+ grants`, idempotent per (founder, grant number) |

### 5.2 Sponsored performance scoring (contract `sponsored-v1`, proposed structure; numbers to be pinned)

| Field | Specification |
| --- | --- |
| Eligibility | cash < 100 G **and** (both Comeback grants used, or 500 G granted, **or Comeback ineligible**: CE-2 fix) |
| Ceilings | 20 / 10 / 5 G for the 1st / 2nd / 3rd successful claim in the trailing 7 days, then 0; 35 G per trailing 7 days; one successful claim per trailing 24 h |
| Score | `s ∈ [0, 100]` from a verified, server-scored educational assessment (no client score) |
| Payout curve (shape only) | `payout = 0` if `s < threshold`; otherwise `floor(ceiling × f(s))` with `f` monotone non-decreasing, `f(100) = 1`, integer G. **Threshold and `f` are not chosen here**; the G2 sweep shows recovery time is not very sensitive to the pass rate (median 216 h at 100 %, 288 h at 50 %), so the choice can favour learning quality. |
| XP | 0 |
| Failed claims | pay 0 and do not consume a ceiling position (proposal) |
| Idempotency | one receipt per (founder, claim window position), append-only |

### 5.3 Capital Bridge (design options; needs a decision before any code)

Finding: the rules cannot strand a 100–749 G **non-owner** (§2), so the bridge is about founders who cannot *improve their Origin best* (a skill plateau), not about exhausted rewards. G2 `low-capital-plateau`: a founder who never improves stays at 0 G; the experimental Comeback lifts them to 250 G, still below the 750 G entry. Options, none of which adds an award source by itself:

| Option | Mechanism | New G source? | Notes |
| --- | --- | --- | --- |
| A (recommended first) | Guided Origin replays: show the founder's weakest quest and its lesson, then replay. | No (Origin's 2,500 G ceiling) | Purely educational; measurable with `progression.level5_below_entry` |
| B | Bridge grant: one bounded grant that lifts a verified-plateau founder to 750 G. | **Yes**: needs explicit founder approval as a new award source | Must be proved non-exploitable (cannot be combined with Comeback to exceed a cap) |
| C | Lower-cost starter tier | Changes approved economics | Out of scope for v2.1 |

## 6. What was not proved

No zero-observed-failure result is claimed as proof. Skill outcomes (who will improve, who will pass an assessment) are not rules and are only simulated. Story Mode and educational side activities do not exist in this repository and were not modelled.
