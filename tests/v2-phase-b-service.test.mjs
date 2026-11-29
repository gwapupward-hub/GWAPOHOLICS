import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { definePhaseBSuite } from "./support/phase-b-suite.mjs";

// In-memory twin of the PostgreSQL store; the SAME suite runs against real PostgreSQL in tests/integration.
function create() {
  const store = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  return {
    store,
    async reconnect() { return store; },
    async close() {},
    async counts() {
      const d = store.db;
      return { founders: d.founders.size, runs: d.runs.size, questResults: d.quests.length, ledger: d.ledger.length, settlements: d.settlements.length, reputation: d.reputation.length, telemetry: d.telemetry.length };
    },
    async ledgerRows() { return structuredClone(store.db.ledger); },
    async telemetry() { return structuredClone(store.db.telemetry); },
    async founderIdFor(uid) { return store.db.tgAccounts.get(String(uid)); },
    async assertReconciled() {
      const d = store.db;
      for (const [founderId, cap] of d.capital) {
        const credits = d.ledger.filter((l) => l.founderId === founderId).reduce((s, l) => s + l.creditDeltaG, 0);
        const q = d.qualification.get(founderId);
        if (cap.balanceG !== credits || q.totalCreditedG !== credits) throw new Error("reconciliation mismatch");
        const best = Math.max(0, ...d.ledger.filter((l) => l.founderId === founderId).map((l) => l.bestAfterG));
        if (q.bestScoreG !== best || best > 2500) throw new Error("best score mismatch");
      }
    }
  };
}
definePhaseBSuite("memory", { create: async () => create() });
