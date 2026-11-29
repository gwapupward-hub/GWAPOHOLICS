import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { definePhaseCSuite, failingStore } from "./support/phase-c-suite.mjs";

// In-memory twin of migration 005 and the PostgreSQL store; the SAME suite runs on real PostgreSQL in tests/integration.
function create() {
  const store = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  const db = () => store.db;
  const flat = (map) => [...map.values()].flat();
  const env = {
    store, async reconnect() { return store; }, async close() {},
    failing: (method) => failingStore(store, method),
    async counts() { const d = db(); return { founders: d.founders.size, runs: d.runs.size, ledger: d.ledger.length, settlements: d.settlements.length, commitments: flat(d.commitments).length, resolutions: flat(d.resolutions).length, cycles: flat(d.cycles).length }; },
    async telemetry() { return structuredClone(db().telemetry); },
    async debits() { return [...db().businesses.values()].map((b) => ({ transactionId: b.transactionId, amountG: b.setupCostG, reserveG: b.minimumOperatingReserveG, balanceAfterG: b.balanceAfterG })); },
    async cycles() { return structuredClone(flat(db().cycles)); },
    async commitments() { return structuredClone(flat(db().commitments)).sort((a, b) => a.number - b.number); },
    async resolutions() { return structuredClone(flat(db().resolutions)).sort((a, b) => a.number - b.number); },
    async milestones() { return structuredClone(db().milestones); },
    async clearGraduation(uid) { db().qualification.get(db().tgAccounts.get(String(uid))).graduatedAt = null; },
    async corruptTwoOpenCommitments(uid) {
      const founderId = db().tgAccounts.get(String(uid)), business = db().businesses.get(founderId);
      const list = db().commitments.get(business.businessId);
      db().commitments.set(business.businessId, [...list, { ...list.at(-1), number: list.at(-1).number + 1 }]);
    },
    async assertReconciled() {
      const d = db();
      for (const [founderId, cap] of d.capital) {
        const credits = d.ledger.filter((l) => l.founderId === founderId).reduce((s, l) => s + l.creditDeltaG, 0);
        const business = d.businesses.get(founderId), cycles = d.cycles.get(founderId) ?? [];
        const expected = credits - (business?.setupCostG ?? 0) + cycles.reduce((s, c) => s + c.netG, 0);
        if (cap.balanceG !== expected || cap.balanceG < 0) throw new Error(`reconciliation mismatch ${cap.balanceG} vs ${expected}`);
        if (business) {
          const resolutions = d.resolutions.get(business.businessId) ?? [], commitments = d.commitments.get(business.businessId) ?? [];
          if (cycles.some((c) => !resolutions.some((r) => r.operatingTransactionId === c.transactionId))) throw new Error("cycle without resolution");
          if (commitments.filter((c) => !resolutions.some((r) => r.number === c.number)).length > 1) throw new Error("more than one open opportunity");
          if (!d.milestones.some((m) => m.founderId === founderId && m.kind === "v2_first_business_opened")) throw new Error("opening milestone missing");
          if (cycles.some((c) => c.netG > 0) && !d.milestones.some((m) => m.founderId === founderId && m.kind === "v2_first_positive_cashflow_cycle")) throw new Error("profit milestone missing");
        }
        if (cap.balanceG > 2500 + 10_000) throw new Error("implausible balance");
      }
    }
  };
  return env;
}
definePhaseCSuite("memory", { create: async () => create() });
