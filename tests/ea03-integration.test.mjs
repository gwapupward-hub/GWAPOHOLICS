// EA-03: FD-07 expansion, FD-05 balance evidence and FD-02 disclosure on the in-memory twin. The same suite runs on real
// PostgreSQL with draft migrations 007 + 008 in tests/integration/postgres-recovery-candidate.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { loadV2Config } from "../server/v2/config.mjs";
import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { createMemoryRecoveryStore } from "./support/memory-recovery-store.mjs";
import { phaseCEnv } from "./support/phase-c-suite.mjs";
import { defineEa03Suite } from "./support/ea03-suite.mjs";
import { defineDeletionSuite } from "./support/ea03-deletion-suite.mjs";
import { createMemoryDeletionStore } from "./support/memory-deletion-store.mjs";

function create() {
  const founderStore = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  const recoveryStore = createMemoryRecoveryStore(founderStore);
  const fid = (uid) => founderStore.db.tgAccounts.get(String(uid));
  const deletionStore = createMemoryDeletionStore(founderStore);
  return { founderStore, recoveryStore, deletionStore, async close() {},
    async founderIdOf(uid) { return founderStore.db.tgAccounts.get(String(uid)) ?? null; },
    async receiptCountFor(uid) { return [...founderStore.db.receipts.keys()].filter((k) => k.startsWith(String(uid) + ":")).length; },
    async capitalOf(founderId) { return founderStore.db.capital.get(founderId).balanceG; },
    async issuedAll(id) { return structuredClone(founderStore.db.recovery.assessments.find((a) => a.assessmentId === id).questions); },
    async integrity(uid) { return recoveryStore.transaction(uid, (tx) => tx.verifyCapitalIntegrity(fid(uid))); } };
}

test("EA-03 FD-07 gate: expansion is off unless Phase C and its own isolated acknowledgement are both present", () => {
  const ack = { GWAP_V2_EXPANSION_TEST_ONLY: "isolated-local-test-only" };
  assert.ok(loadV2Config({ ...phaseCEnv, ...ack }).expansion?.enabled);
  assert.equal(loadV2Config(phaseCEnv).expansion, null);
  for (const extra of [{ VERCEL: "1" }, { VERCEL_ENV: "preview" }, { NODE_ENV: "production" }, { GWAP_V2_EXPANSION_TEST_ONLY: "1" }, { GWAP_V2_PHASE_C_TEST_ONLY: undefined }]) {
    assert.equal(loadV2Config({ ...phaseCEnv, ...ack, ...extra }).expansion, null, JSON.stringify(extra));
  }
});

defineEa03Suite("memory", { create: async () => create() });
defineDeletionSuite("memory", { create: async () => create() });
