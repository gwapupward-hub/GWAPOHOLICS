import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { definePhaseDSuite } from "./support/phase-d-suite.mjs";
import { failingStore } from "./support/phase-c-suite.mjs";

// In-memory twin of migrations 005-006 and the PostgreSQL store; the SAME suite runs on real PostgreSQL in tests/integration.
const KIND_RANK = ["v1_quest_first_completion", "v1_graduation", "v2_first_business_opened", "v2_first_positive_cashflow_cycle"];
function create() {
  const store = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  const db = () => store.db;
  const flat = (map) => [...map.values()].flat();
  const founderIdOf = (uid) => db().tgAccounts.get(String(uid));
  return {
    store, async reconnect() { return store; }, async close() {},
    failing: (method) => failingStore(store, method),
    async counts() {
      const d = db();
      return { founders: d.founders.size, runs: d.runs.size, quests: d.quests.length, ledger: d.ledger.length, settlements: d.settlements.length, commitments: flat(d.commitments).length,
        resolutions: flat(d.resolutions).length, cycles: flat(d.cycles).length, milestones: d.milestones.length, xp: flat(d.xp).length, businesses: d.businesses.size,
        graduations: [...d.qualification.values()].filter((q) => q.graduatedAt).length, balances: [...d.capital.values()].map((c) => c.balanceG).join(",") };
    },
    async cycles() { return structuredClone(flat(db().cycles)); },
    async milestones() { return structuredClone(db().milestones); },
    async xpRows(uid) { return store.transaction(uid, async (tx) => { const f = await tx.findFounder(); return f ? tx.listXpAwards(f.founderId) : []; }); },
    founderIdOf: async (uid) => founderIdOf(uid),
    async corruptJournal(uid) {
      const id = founderIdOf(uid);
      db().xp.set(id, db().xp.get(id).filter((r) => r.awardKey !== "quest:supply-shock"));
    },
    async pendingEntitlements(uid) {
      const d = db(), id = founderIdOf(uid), awarded = new Set((d.xp.get(id) ?? []).map((r) => r.awardKey)), out = [];
      for (const q of d.quests.filter((r) => r.founderId === id)) {
        const earlier = d.quests.some((e) => e.founderId === id && e.caseId === q.caseId && (e.completedAt < q.completedAt || (e.completedAt === q.completedAt && e.originRunId !== q.originRunId)));
        if (!earlier && !awarded.has("quest:" + q.caseId)) out.push("quest:" + q.caseId);
      }
      if (d.qualification.get(id)?.graduatedAt && !awarded.has("v1:graduated")) out.push("v1:graduated");
      for (const m of d.milestones.filter((r) => r.founderId === id)) if (!awarded.has(m.awardKey)) out.push(m.awardKey);
      return out.sort();
    },
    async historicalRows(uid) {
      const d = db(), id = founderIdOf(uid), own = (rows) => rows.filter((r) => r.founderId === id).map((r) => JSON.stringify(r));
      return [...own(d.quests), ...own(d.settlements), ...own(d.ledger), ...own(d.milestones), ...own(flat(d.resolutions)), ...own(flat(d.commitments)),
        ...(d.businesses.has(id) ? [JSON.stringify(d.businesses.get(id))] : []), ...flat(d.cycles).filter((c) => d.businesses.get(id)?.businessId).map((c) => JSON.stringify(c))];
    },
    async assertReconciled() {
      const d = db();
      for (const [founderId, cap] of d.capital) {
        const credits = d.ledger.filter((l) => l.founderId === founderId).reduce((s, l) => s + l.creditDeltaG, 0);
        const business = d.businesses.get(founderId), cycles = d.cycles.get(founderId) ?? [];
        const expected = credits - (business?.setupCostG ?? 0) + cycles.reduce((s, c) => s + c.netG, 0);
        if (cap.balanceG !== expected || cap.balanceG < 0) throw new Error(`capital reconciliation mismatch ${cap.balanceG} vs ${expected}`);
        const rows = d.xp.get(founderId) ?? [];
        if (new Set(rows.map((r) => r.awardKey)).size !== rows.length) throw new Error("duplicate XP award key");
        if (rows.reduce((s, r) => s + r.amount, 0) > 1075) throw new Error("XP exceeds the approved maximum");
        for (const r of rows) {
          if (r.kind === "v1_quest_first_completion" && !d.quests.some((q) => q.founderId === founderId && q.originRunId === r.sourceId && q.caseId === r.questId)) throw new Error("quest award without its result");
          if (r.kind === "v1_graduation" && !d.settlements.some((s) => s.founderId === founderId && s.originRunId === r.sourceId)) throw new Error("graduation award without its settlement");
          if (KIND_RANK.indexOf(r.kind) > 1 && !d.milestones.some((m) => m.founderId === founderId && m.awardKey === r.awardKey)) throw new Error("milestone award without its evidence");
        }
      }
    }
  };
}
definePhaseDSuite("memory", { create: async () => create() });
