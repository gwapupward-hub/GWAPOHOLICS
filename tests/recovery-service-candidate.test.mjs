import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { createMemoryRecoveryStore } from "./support/memory-recovery-store.mjs";
import { defineRecoverySuite } from "./support/recovery-suite.mjs";

// In-memory twin of the draft migration 007; the SAME suite runs on real PostgreSQL in tests/integration.
function create() {
  const founderStore = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  const recoveryStore = createMemoryRecoveryStore(founderStore);
  const fid = (uid) => founderStore.db.tgAccounts.get(String(uid));
  return {
    founderStore, recoveryStore, async close() {}, async reconnect() { return recoveryStore; },
    failing: (method) => ({ transaction: (uid, fn) => recoveryStore.transaction(uid, (tx) => fn(new Proxy(tx, { get: (t, p) => (p === method ? async () => { throw new Error(`injected failure in ${method}`); } : t[p]) }))) }),
    async issuedAll(id) { return structuredClone(founderStore.db.recovery.assessments.find((a) => a.assessmentId === id).questions); },
    async integrity(uid) { return recoveryStore.transaction(uid, (tx) => tx.verifyCapitalIntegrity(fid(uid))); },
    async receiptCount(uid) { return (founderStore.db.recovery?.receipts ?? []).filter((r) => r.founderId === fid(uid)).length; },
    async damageCapital(uid) { founderStore.db.capital.get(fid(uid)).balanceG += 1; }
  };
}
defineRecoverySuite("memory", { create: async () => create() });
