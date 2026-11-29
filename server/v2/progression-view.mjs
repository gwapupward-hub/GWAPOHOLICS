import { CASES } from "../../cases.mjs";
import { policy as SW } from "./phase-c-economics.mjs";

/**
 * OC-A-001 D6 — the player-visible progression section, built ONLY from the validated journal view
 * (phase-d-xp.progressionView) plus facts the snapshot already holds. It never carries a founder id, a source id, a
 * receipt, an award key, a Telegram identifier or any legacy cycle XP, and it is rebuilt on the server for every read.
 * Locked opportunities are labels only: nothing here activates, prices or schedules a later phase.
 */
const QUEST_TITLES = Object.freeze(Object.fromEntries(CASES.map((q) => [q.id, q.title])));
const QUEST_ORDER = Object.freeze(["streaming-pivot", "brand-backlash", "supply-shock", "founder-runway", "inflation-trap"]);

const LOCKED = Object.freeze([
  Object.freeze({ id: "expansion", label: "Business expansion" }),
  Object.freeze({ id: "delegation", label: "Delegated operations" }),
  Object.freeze({ id: "challenges", label: "Daily and weekly challenges" })
].map((x) => Object.freeze({ ...x, status: "locked", note: "Not available in this build." })));

export function buildProgressionView({ progression, graduated, balanceG, hasBusiness }) {
  if (!progression || progression.unavailable) {
    return { contract: 1, available: false, message: "Your progression is being reviewed. Your capital and receipts are unaffected." };
  }
  const earned = new Map(progression.awards.map((a) => [a.awardKey, a]));
  const row = (id, label, detail, xp) => ({ id, label, detail, xp, earned: earned.has(id) });
  const accomplishments = [
    ...QUEST_ORDER.map((id) => row("quest:" + id, "Origin quest completed", QUEST_TITLES[id] ?? id, 75)),
    row("v1:graduated", "Origin graduation", "Finished all five quests", 400),
    row("milestone:v2_first_business_opened", "First business opened", "Streetwear & Resale", 200),
    row("milestone:v2_first_positive_cashflow_cycle", "First profitable operation", "Your first operation that made money", 100)
  ];
  const levelMet = progression.level >= SW.minimumLevel;
  const requirements = [
    { id: "origin", label: "Finish all five Origin quests", met: Boolean(graduated) },
    { id: "level", label: `Reach founder Level ${SW.minimumLevel}`, met: levelMet, current: progression.level, required: SW.minimumLevel },
    { id: "capital", label: `Hold ${SW.entryCapitalG} G in cash`, met: balanceG >= SW.entryCapitalG, currentG: balanceG, requiredG: SW.entryCapitalG }
  ];
  return {
    contract: 1, available: true, policyVersion: progression.policyVersion,
    totalXp: progression.totalXp, level: progression.level, rank: progression.rank ?? "Unranked", levelCap: 30,
    nextLevelXp: progression.nextLevelXp, xpToNext: progression.xpToNext, progressPercent: progression.progressPercent,
    accomplishments,
    businessEligibility: { status: hasBusiness ? "open" : requirements.every((r) => r.met) ? "eligible" : "locked", requirements },
    locked: LOCKED,
    // FD-D4 ratified copy (OC-D-002), verbatim. It describes the two separate ledgers; it changes no rule.
    message: "XP = verified learning attempt; capital = performance outcome.",
    note: "Progress points are earned once per verified accomplishment. Replays, repeated operations and purchases never add more."
  };
}
