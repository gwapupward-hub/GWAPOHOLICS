// EA-02B: the recovery candidate through the REAL founder HTTP controller (/api/v2/founder). The same suite runs on real
// PostgreSQL with draft migration 007 in tests/integration/postgres-recovery-candidate.test.mjs. Test-only: config.recovery
// is null in every hosted environment and api/v2/founder.js passes no recovery store.
import test from "node:test";
import assert from "node:assert/strict";
import { loadV2Config } from "../server/v2/config.mjs";
import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { createMemoryRecoveryStore } from "./support/memory-recovery-store.mjs";
import { phaseCEnv } from "./support/phase-c-suite.mjs";
import { RECOVERY_ENV, config, distressedFounder, defineEa02RecoverySuite } from "./support/ea02-recovery-suite.mjs";

function create() {
  const founderStore = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  const recoveryStore = createMemoryRecoveryStore(founderStore);
  return { founderStore, recoveryStore, async close() {},
    async issuedAll(id) { return structuredClone(founderStore.db.recovery.assessments.find((a) => a.assessmentId === id).questions); } };
}

test("EA-02B gate: recovery is test-only, hosted-denied and invisible when off", async () => {
  assert.ok(config.recovery?.enabled);
  for (const extra of [{ VERCEL: "1" }, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "production" }, { NODE_ENV: "production" },
    { GWAP_V2_RECOVERY_SCHEMA: "0" }, { GWAP_V2_RECOVERY_CANDIDATE_TEST_ONLY: "yes" }, { GWAP_V2_PHASE_C_TEST_ONLY: undefined }]) {
    assert.equal(loadV2Config({ ...RECOVERY_ENV, ...extra }).recovery, null, JSON.stringify(extra));
  }
  const s = await distressedFounder(create());
  const off = loadV2Config(phaseCEnv);
  const snap = await s.call("GET", undefined, { config: off });
  assert.equal(snap.statusCode, 200);
  assert.equal(snap.json.founder.hub.recoveryCenter, undefined);
  const start = await s.post({ command: "recovery_assessment_start", kind: "comeback" }, { config: off });
  assert.deepEqual([start.statusCode, start.json], [404, { error: "not_found" }]);
  // Enabled config but no recovery store (exactly what api/v2/founder.js passes): still unreachable.
  const noStore = await s.post({ command: "recovery_assessment_start", kind: "comeback" }, { recoveryStore: undefined });
  assert.equal(noStore.statusCode, 404);
});

defineEa02RecoverySuite("memory", { create: async () => create() });
