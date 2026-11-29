// INACTIVE CANDIDATE (OC-E-001 E4, working name GwapCoach). Not imported by the API or the founder service.
// From a founder's canonical, persisted quest results of one finalized Origin run, find the weakest verified quest and
// explain it using ONLY what the founder already saw and that does not depend on the market regime: the quest's
// published lesson and verdict for the band reached, and the founder's own choices with the risk label shown before
// choosing. Outcome text and cash deltas are regime-dependent for some options, so they are never echoed. Then guide them to replay a FULL Origin run, settled by the existing best-score delta.
// It never reveals a seed, a market regime, an unchosen option, a raw cash-flow delta, a ranking of options or any path
// that would guarantee a reward, and it creates no new G, no XP and no change to the 2,500 G ceiling.
import { CASES } from "../../cases.mjs";

const QUEST_ORDER = Object.freeze(["streaming-pivot", "brand-backlash", "supply-shock", "founder-runway", "inflation-trap"]);
const MAX_QUEST_SCORE_G = 500;
const BANDS = new Set(["collapse", "rough", "steady", "strong"]);
const REFLECTION = Object.freeze([
  "Which of your earlier choices in this quest made the later ones harder?",
  "What did the situation tell you before you chose, and did your choice use it?",
  "If you replay, what would you look for first?"
]);

export function coachFromRun(results) {
  if (!Array.isArray(results) || results.length !== 5) throw new RangeError("coach needs the five verified quest results of one finalized run");
  const ids = results.map((r) => r.caseId);
  if (new Set(ids).size !== 5 || !ids.every((id) => QUEST_ORDER.includes(id))) throw new RangeError("unknown or duplicate quest");
  for (const r of results) if (!Number.isSafeInteger(r.questScoreG) || r.questScoreG < 0 || r.questScoreG > MAX_QUEST_SCORE_G || !Array.isArray(r.path) || !BANDS.has(r.band)) throw new RangeError("invalid quest result");
  for (const r of results) {
    const q = CASES.find((c) => c.id === r.caseId);
    if (r.path.length !== q.stages.length || !r.path.every((id, i) => q.stages[i].options.some((o) => o.id === id))) throw new RangeError("path does not match the quest");
  }
  const weakest = results.slice().sort((a, b) => a.questScoreG - b.questScoreG || QUEST_ORDER.indexOf(a.caseId) - QUEST_ORDER.indexOf(b.caseId))[0];
  const quest = CASES.find((q) => q.id === weakest.caseId);
  if (weakest.path.length !== quest.stages.length) throw new RangeError("path does not match the quest");
  const yourDecisions = weakest.path.map((choiceId, i) => {
    const option = quest.stages[i].options.find((o) => o.id === choiceId);
    if (!option) throw new RangeError("path contains an option the quest does not have");
    return { round: i + 1, youChose: option.label, riskShownBeforeChoosing: option.risk };
  });
  return {
    contract: 1,
    weakestQuest: { title: quest.title, yourScoreG: weakest.questScoreG, outOfG: MAX_QUEST_SCORE_G, band: weakest.band, verdict: quest.verdicts[weakest.band] ?? null },
    lesson: quest.takeaway,
    yourDecisions,
    reflect: REFLECTION,
    next: { action: "replay_full_origin_run", label: "Replay the full Origin run",
      rule: "A replay pays only the amount above your best verified score, up to the 2,500 G lifetime ceiling. It awards no new XP, and a lower score never costs you." },
    disclaimer: "Coaching is general. Markets and outcomes can be different next time; nothing here guarantees a score."
  };
}
