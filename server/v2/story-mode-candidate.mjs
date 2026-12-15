// INACTIVE CANDIDATE (EA-03 FD-06) — Story Mode "From Nothing to Everything": chapter entitlement and settlement.
//
// Approved (OC-A-001 D2 + D6), implemented here exactly:
//   five introductory chapters — The Opportunity, The Negotiation, The Setback, The Comeback, The Foundation;
//   first verified completion up to 100 G and 50 XP; mastery up to 50 additional G and 25 XP; at most 150 G / 75 XP per
//   chapter and 750 G / 375 XP campaign-wide; equal or worse replays earn nothing; branches share one lifetime entitlement
//   per chapter; distinct completion and mastery award keys; no confiscation of unrelated capital (credits are never
//   negative); combined Origin + Story capital ceiling 3,250 G (excludes business revenue and recovery).
//
// NOT approved (D2: "Exact scoring and mastery thresholds are not specified; return for review before implementation"):
//   how a chapter's verified play becomes a completion amount (0-100 G), what counts as mastery, and the mastery amount.
//   STORY_SCORING is therefore null and storyAvailability() is closed. The settlement below accepts an evaluation only
//   from an approved scorer; tests inject a clearly labelled test scorer. No threshold is invented here.
export const STORY_POLICY = Object.freeze({
  reference: "OC-A-001:D2,D6", version: 1,
  chapters: Object.freeze(["the-opportunity", "the-negotiation", "the-setback", "the-comeback", "the-foundation"]),
  completionMaxG: 100, completionXp: 50, masteryMaxG: 50, masteryXp: 25, chapterMaxG: 150, chapterMaxXp: 75,
  campaignMaxG: 750, campaignMaxXp: 375, combinedOriginStoryCeilingG: 3250
});
export const STORY_SCORING = null;            // pending founder approval of scoring formulas and mastery thresholds (D2)

export function storyAvailability(scoring = STORY_SCORING) {
  return Object.freeze(scoring ? { available: true, reason: null } : { available: false, reason: "story_scoring_unspecified" });
}

const P = STORY_POLICY;
const reject = (code) => { throw Object.assign(new Error(code), { code }); };
const whole = (n, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= 0 && n <= max;

/** Lifetime entitlement per chapter from the immutable award receipts (newest state wins; any inconsistency fails closed). */
export function storyEntitlement(receipts) {
  if (!Array.isArray(receipts)) reject("invalid_history");
  const best = Object.fromEntries(P.chapters.map((c) => [c, { completionG: 0, masteryG: 0, completed: false, mastered: false }]));
  const keys = new Set(); let totalG = 0, totalXp = 0;
  for (const r of receipts) {
    if (!r || !P.chapters.includes(r.chapterId) || !["completion", "mastery"].includes(r.kind) || !whole(r.creditG) || !whole(r.xp) || keys.has(r.awardId)) reject("invalid_history");
    keys.add(r.awardId);
    const b = best[r.chapterId];
    if (r.kind === "completion") { if (r.xp !== (b.completed ? 0 : P.completionXp)) reject("invalid_history"); b.completionG += r.creditG; b.completed = true; }
    else { if (!b.completed || r.xp !== (b.mastered ? 0 : P.masteryXp)) reject("invalid_history"); b.masteryG += r.creditG; b.mastered = true; }
    totalG += r.creditG; totalXp += r.xp;
    if (b.completionG > P.completionMaxG || b.masteryG > P.masteryMaxG || totalG > P.campaignMaxG || totalXp > P.campaignMaxXp) reject("invalid_history");
  }
  return { best, totalG, totalXp };
}

/**
 * One verified chapter result -> at most two award receipts (completion, mastery). `evaluation` must come from the
 * approved scorer: { completed: boolean, completionG: 0..100, mastered: boolean, masteryG: 0..50 }. Only the improvement
 * over the chapter's lifetime best is credited, capped by the campaign ceiling and the combined Origin + Story ceiling.
 */
export function settleChapter({ chapterId, receipts, evaluation, originCreditedG, scoring = STORY_SCORING, sourceId }) {
  if (!scoring) reject("story_scoring_unspecified");
  if (!P.chapters.includes(chapterId) || typeof sourceId !== "string" || !/^[A-Za-z0-9_-]{1,96}$/.test(sourceId)) reject("invalid_request");
  const e = evaluation;
  if (!e || typeof e.completed !== "boolean" || typeof e.mastered !== "boolean" || !whole(e.completionG, P.completionMaxG) || !whole(e.masteryG, P.masteryMaxG)
    || (e.mastered && !e.completed) || (!e.completed && e.completionG > 0) || (!e.mastered && e.masteryG > 0)) reject("invalid_evaluation");
  if (!whole(originCreditedG, 2500)) reject("invalid_capital");
  const { best, totalG } = storyEntitlement(receipts);
  const b = best[chapterId];
  let room = Math.min(P.campaignMaxG - totalG, P.combinedOriginStoryCeilingG - originCreditedG - totalG);
  const out = [];
  if (e.completed) {
    const creditG = Math.max(0, Math.min(e.completionG - b.completionG, room)), xp = b.completed ? 0 : P.completionXp;
    if (creditG > 0 || xp > 0) { out.push({ awardId: `story:${chapterId}:completion:${sourceId}`, chapterId, kind: "completion", creditG, xp, sourceId }); room -= creditG; }
  }
  if (e.mastered) {
    const creditG = Math.max(0, Math.min(e.masteryG - b.masteryG, room)), xp = b.mastered ? 0 : P.masteryXp;
    if (creditG > 0 || xp > 0) out.push({ awardId: `story:${chapterId}:mastery:${sourceId}`, chapterId, kind: "mastery", creditG, xp, sourceId });
  }
  return Object.freeze(out.map(Object.freeze));
}
