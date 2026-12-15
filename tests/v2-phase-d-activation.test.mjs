import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { issueSessionCookie } from "../server/session.mjs";
import { handleFounder } from "../server/v2/http.mjs";
import { loadV2Config } from "../server/v2/config.mjs";
import { COMMANDS } from "../server/v2/founder-service.mjs";
import { planAward, progressionView, journalLevelProvider, permitsPhaseD } from "../server/v2/phase-d-xp.mjs";
import { buildProgressionView } from "../server/v2/progression-view.mjs";
import { XP_LEVEL_CAP, levelFromXp, xpThreshold } from "../server/v2-xp-policy.mjs";
import { phaseCEnv } from "./support/phase-c-suite.mjs";
import { phaseDConfig, phaseDEnv } from "./support/phase-d-suite.mjs";
import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { bestPath } from "./support/origin-play.mjs";
import { seedWithRegimes } from "./support/phase-b-suite.mjs";

const ON = "isolated-local-test-only";

// ------------------------------------------------------------------------------------------------ activation gates
test("Phase D is off by default and every independent gate is required", () => {
  assert.equal(loadV2Config({}).phaseD, null);
  assert.equal(loadV2Config(phaseCEnv).phaseD, null, "Phase B and C alone never enable the journal");
  assert.ok(loadV2Config(phaseCEnv).phaseC?.enabled, "and Phase C stays exactly as it was");
  assert.deepEqual(phaseDConfig.phaseD, { enabled: true, policyVersion: 1 });
  // remove each gate in turn, from every layer
  const removals = [["GWAP_V2_PHASE_D_TEST_ONLY"], ["GWAP_V2_XP_SCHEMA"], ["GWAP_V2_PHASE_C_TEST_ONLY"], ["GWAP_V2_PHASE_B_TEST_ONLY"], ["GWAP_V2_MARKET_SCHEMA"],
    ["GWAP_V2_OPERATIONS_SCHEMA"], ["GWAP_V2_FIRST_BUSINESS_SCHEMA"], ["GWAP_V2_FOUNDER_HUB"], ["GWAP_V2_ORIGIN_POLICY"], ["NODE_ENV"]];
  for (const [name] of removals) {
    const env = { ...phaseDEnv }; delete env[name];
    assert.equal(loadV2Config(env).phaseD, null, `without ${name}`);
  }
});

test("only the exact local-test opt-ins activate it; hosted, production and malformed values never do", () => {
  for (const bad of ["1", "true", "yes", ON + " ", ON.toUpperCase(), "isolated-preview-only", ""]) {
    assert.equal(loadV2Config({ ...phaseDEnv, GWAP_V2_PHASE_D_TEST_ONLY: bad }).phaseD, null, `opt-in ${JSON.stringify(bad)}`);
  }
  for (const bad of ["0", "true", "yes", "", "2"]) assert.equal(loadV2Config({ ...phaseDEnv, GWAP_V2_XP_SCHEMA: bad }).phaseD, null, `schema flag ${JSON.stringify(bad)}`);
  for (const nodeEnv of ["production", "development", "preview", "Test", ""]) assert.equal(loadV2Config({ ...phaseDEnv, NODE_ENV: nodeEnv }).phaseD, null, `NODE_ENV ${nodeEnv}`);
  for (const hosted of [{ VERCEL: "1" }, { VERCEL: "0" }, { VERCEL_ENV: "production" }, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "development" }, { VERCEL_ENV: "" , VERCEL: "1" }]) {
    const cfg = loadV2Config({ ...phaseDEnv, ...hosted });
    assert.equal(cfg.phaseD, null, JSON.stringify(hosted));
    assert.equal(cfg.phaseC, null, "and the earlier guards still deny hosted Phase C");
    assert.equal(cfg.policy, null, "and the earlier guards still deny the hosted Phase B policy");
  }
  // an ordinary key can never stand in for the opt-in (the pure predicate agrees with the config)
  assert.equal(permitsPhaseD({ ...phaseDEnv }), true);
  assert.equal(permitsPhaseD({ ...phaseDEnv, VERCEL_ENV: "preview" }), false);
  assert.equal(permitsPhaseD(undefined), false);
});

test("the hosted API entry, the deployment guard and the command list gained nothing", async () => {
  const entry = await readFile(new URL("../api/v2/founder.js", import.meta.url), "utf8");
  assert.ok(!/levelProvider|marketRolls|phase-d|\bxp\b|journal/i.test(entry), "the hosted entry cannot supply a level or entropy and does not know the journal");
  const guard = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  for (const branch of ["main", "integration/v21-unified-empire", "integration/oc-phase-b", "integration/oc-phase-c", "integration/oc-phase-d"]) {
    assert.equal(guard.git.deploymentEnabled[branch], false, branch);
  }
  assert.ok(!COMMANDS.some((c) => /xp|award|level|grant|claim|recovery/i.test(c)), "no public award command exists");
  assert.deepEqual(COMMANDS, ["snapshot", "origin_start_run", "origin_start_quest", "origin_choose", "enter_hub", "business_open", "operate", "reinvest", "market_commit", "market_resolve", "capacity_upgrade"]); // EA-03 FD-07: the approved D5 expansion, zero XP
});

// ------------------------------------------------------------------------------------------------ level boundaries
test("level thresholds are exact for every level 1 to 30 and every XP total from 0 to the cap maps to exactly one level", () => {
  assert.equal(XP_LEVEL_CAP, 30);
  for (let L = 1; L <= 30; L += 1) {
    const n = L - 1, T = 25 * n * n + 75 * n;
    assert.equal(xpThreshold(L), T);
    assert.equal(levelFromXp(T), L, `threshold of level ${L}`);
    if (L > 1) { assert.equal(levelFromXp(T - 1), L - 1, `one below level ${L}`); assert.ok(xpThreshold(L) > xpThreshold(L - 1)); }
    assert.equal(levelFromXp(T + 1), L);
  }
  assert.deepEqual([xpThreshold(5), xpThreshold(6), xpThreshold(30)], [700, 1000, 23200]);
  let level = 1;
  for (let xp = 0; xp <= 23_500; xp += 1) {
    while (level < 30 && xp >= xpThreshold(level + 1)) level += 1;
    assert.equal(levelFromXp(xp), level, `xp ${xp}`);
  }
  assert.equal(levelFromXp(10_000_000), 30, "the Level 30 ceiling holds");
  for (const bad of [-1, 1.5, NaN, Infinity, "5", null, undefined, 1e12]) assert.throws(() => levelFromXp(bad), RangeError);
  for (const bad of [0, 31, 1.5, NaN, "5", null]) assert.throws(() => xpThreshold(bad), RangeError);
});

test("every valid journal prefix yields the approved total, level, rank and progress; nothing above Level 6 is reachable", () => {
  const F = "founder-1";
  const steps = [
    ...["streaming-pivot", "brand-backlash", "supply-shock", "founder-runway", "inflation-trap"].map((questId, i) => ({ kind: "v1_quest_first_completion", questId, sourceType: "origin_quest_result", sourceId: "run-" + i })),
    { kind: "v1_graduation", sourceType: "origin_finalization", sourceId: "run-0" },
    { kind: "v2_first_business_opened", sourceType: "opening_milestone", sourceId: "tx-open" },
    { kind: "v2_first_positive_cashflow_cycle", sourceType: "first_profit_milestone", sourceId: "tx-profit" }
  ];
  const totals = [75, 150, 225, 300, 375, 775, 975, 1075], levels = [1, 2, 2, 3, 3, 5, 5, 6];
  const ranks = ["Beginner", "Student", "Student", "Apprentice", "Apprentice", "Founder", "Founder", "Operator"];
  let rows = [], at = 1000, lastPercent = -1;
  assert.deepEqual([progressionView(F, []).totalXp, progressionView(F, []).level, progressionView(F, []).rank], [0, 1, "Beginner"]);
  steps.forEach((step, i) => {
    const plan = planAward({ founderId: F, rows, evidence: { founderId: F, questId: undefined, ...step, evidenceAt: at }, now: at });
    assert.equal(plan.reason, "awarded");
    rows = [...rows, plan.receipt]; at += 1000;
    const view = progressionView(F, rows);
    assert.deepEqual([view.totalXp, view.level, view.rank], [totals[i], levels[i], ranks[i]], `after ${step.kind}`);
    assert.ok(view.progressPercent >= 0 && view.progressPercent <= 100);
    assert.equal(view.xpToNext, xpThreshold(view.level + 1) - view.totalXp);
    assert.ok(!JSON.stringify(view).includes("run-") && !JSON.stringify(view).includes("tx-") && !JSON.stringify(view).includes(F), "no source or founder identifier");
    lastPercent = view.progressPercent;
  });
  assert.equal(lastPercent, Math.floor((100 * 75) / 350));
  // the same event twice pays nothing; every other kind is refused
  assert.equal(planAward({ founderId: F, rows, evidence: { founderId: F, ...steps[0], evidenceAt: at }, now: at }).reason, "already_awarded");
  assert.ok(totals.at(-1) < xpThreshold(7), "the whole approved journal ends inside Level 6");
});

test("the journal level provider fails closed on anything that is not a validated journal", async () => {
  const F = "founder-1";
  const tx = (impl) => ({ listXpAwards: impl });
  assert.equal(await journalLevelProvider({ tx: undefined, founderId: F }), null);
  assert.equal(await journalLevelProvider({ tx: {}, founderId: F }), null);
  assert.equal(await journalLevelProvider({ tx: tx(async () => { throw new Error("db down"); }), founderId: F }), null);
  assert.equal(await journalLevelProvider({ tx: tx(async () => null), founderId: F }), null);
  assert.equal(await journalLevelProvider({ tx: tx(async () => []), founderId: F }), 1);
  const forged = [{ founderId: F, kind: "v1_graduation", questId: null, sourceType: "origin_finalization", sourceId: "run-1", evidenceAt: 1, awardKey: "v1:graduated", amount: 400, policyVersion: 1, awardedAt: 2 }];
  assert.equal(await journalLevelProvider({ tx: tx(async () => forged), founderId: F }), null, "graduation without its quests is not a journal");
  assert.equal(await journalLevelProvider({ tx: tx(async () => [{ ...forged[0], founderId: "other" }]), founderId: F }), null, "another founder's rows are not this founder's journal");
  assert.equal(await journalLevelProvider({ tx: tx(async () => [{ ...forged[0], amount: 4000, kind: "v1_graduation" }]), founderId: F }), null, "an inflated amount is not a journal");
  assert.deepEqual(buildProgressionView({ progression: { unavailable: true } }), { contract: 1, available: false, message: "Your progression is being reviewed. Your capital and receipts are unaffected." });
  assert.equal(buildProgressionView({ progression: null }).available, false);
});

// ------------------------------------------------------------------------------------------------ HTTP boundary
const SECRET = "h".repeat(48), NOW = 1_800_000_000_000, UID = "5400000001";
const cookie = (uid) => issueSessionCookie(uid, { secret: SECRET, now: NOW }).split(";")[0];
const req = (body, headers = {}) => Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
  method: "POST", headers: { host: "app.example.test", origin: "https://app.example.test", "x-gwap-request": "1", "content-type": "application/json", cookie: cookie(UID), ...headers }
});
const res = () => ({ statusCode: 200, body: "", setHeader() {}, end(b = "") { this.body = b; }, get json() { return JSON.parse(this.body); } });
const spy = () => { const calls = []; return { calls, transaction: (...a) => { calls.push(a); throw new Error("database must not be touched"); } }; };

test("a client cannot award, claim or set XP or a level; every such request is refused before the database", async () => {
  const forbidden = [{ xp: 500 }, { award: "milestone:v2_first_business_opened" }, { awardKey: "v1:graduated" }, { kind: "v1_graduation" }, { amount: 400 }, { amountXp: 400 },
    { level: 30 }, { rank: "Mogul" }, { totalXp: 9999 }, { sourceId: "x" }, { evidenceAt: 1 }, { questId: "streaming-pivot" }, { progression: {} }, { journal: [] }, { policyVersion: 1, xp: 1 }];
  for (const command of ["origin_choose", "market_commit", "market_resolve", "business_open", "enter_hub"]) {
    for (const extra of forbidden) {
      const store = spy(), out = res();
      await handleFounder(req({ command, requestId: "r-" + Math.random().toString(36).slice(2, 8), caseId: "streaming-pivot", choiceId: "balanced", policyVersion: 2, opportunityNumber: 1, ...extra }), out, { config: phaseDConfig, sessionSecret: SECRET, now: NOW, store });
      assert.equal(out.statusCode, 400, `${command} ${JSON.stringify(extra)}`);
      assert.equal(store.calls.length, 0);
    }
  }
  for (const command of ["award_xp", "grant_xp", "set_level", "claim_daily", "claim_weekly", "recovery_grant", "xp"]) {
    const store = spy(), out = res();
    await handleFounder(req({ command, requestId: "r-1" }), out, { config: phaseDConfig, sessionSecret: SECRET, now: NOW, store });
    assert.equal(out.statusCode, 400, command); assert.equal(store.calls.length, 0);
  }
});

test("without a session the journal is unreachable, and a hosted configuration serves nothing", async () => {
  for (const headers of [{ cookie: undefined }, { cookie: "" }]) {
    const store = spy(), out = res();
    await handleFounder(req({ command: "snapshot" }, headers), out, { config: phaseDConfig, sessionSecret: SECRET, now: NOW, store });
    assert.ok([401, 405].includes(out.statusCode) || out.statusCode === 400, "unauthenticated: " + out.statusCode); assert.equal(store.calls.length, 0);
  }
  const hostedStore = spy(), hosted = res();
  await handleFounder(Object.assign(req({}), { method: "GET" }), hosted, { config: loadV2Config({}), sessionSecret: SECRET, now: NOW, store: hostedStore });
  assert.equal(hosted.statusCode, 404); assert.equal(hostedStore.calls.length, 0);
});

test("over HTTP an authenticated session earns the journal's XP once, and a forged, expired or foreign session earns nothing", async () => {
  const SEED = seedWithRegimes([true, false, true, false, true]);
  const store = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  const tampered = (value) => { const at = value.lastIndexOf(".") + 1; return value.slice(0, at) + (value[at] === "A" ? "B" : "A") + value.slice(at + 1); };
  const post = (body, headers = {}, at = NOW) => ({ r: req({ requestId: "h-" + Math.random().toString(36).slice(2, 10), ...body }, headers), at });
  const send = async (body, headers = {}, at = NOW) => {
    const { r } = post(body, headers), out = res();
    await handleFounder(r, out, { config: phaseDConfig, sessionSecret: SECRET, now: at, store, newSeed: () => SEED });
    return out;
  };
  assert.equal((await send({ command: "origin_start_run" })).statusCode, 200);
  assert.equal((await send({ command: "origin_start_quest", caseId: "streaming-pivot" })).statusCode, 200);
  const path = bestPath("streaming-pivot", SEED);
  // none of these may reach the service, let alone award anything
  for (const headers of [{ cookie: tampered(cookie(UID)) }, { cookie: issueSessionCookie(UID, { secret: SECRET, now: NOW - 4_000_000 }).split(";")[0] }, { cookie: issueSessionCookie(UID, { secret: "z".repeat(48), now: NOW }).split(";")[0] }, { origin: "https://evil.example" }, { "x-gwap-request": "0" }]) {
    const out = await send({ command: "origin_choose", caseId: "streaming-pivot", choiceId: path[0] }, headers);
    assert.ok([401, 403].includes(out.statusCode), `${JSON.stringify(Object.keys(headers))} ${out.statusCode}`);
  }
  assert.equal(store.db.quests.length, 0); assert.equal(store.db.xp.size, 0);
  let out;
  for (const choiceId of path) out = await send({ command: "origin_choose", caseId: "streaming-pivot", choiceId });
  assert.equal(out.statusCode, 200);
  assert.deepEqual([out.json.founder.progression.totalXp, out.json.founder.progression.level], [75, 1]);
  // a different founder's session sees only its own (empty) journal
  const other = res();
  const readOnly = Object.assign(Readable.from([]), { method: "GET", headers: { host: "app.example.test", origin: "https://app.example.test", "x-gwap-request": "1", cookie: cookie("5400000002") } });
  await handleFounder(readOnly, other, { config: phaseDConfig, sessionSecret: SECRET, now: NOW, store });
  assert.ok(other.statusCode === 200 && !other.json.founder.progression, "an unenrolled identity has no journal to read");
  assert.equal([...store.db.xp.values()].flat().length, 1);
});
