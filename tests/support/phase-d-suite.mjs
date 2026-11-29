// TEST SUPPORT: Operation Capital Phase D behavioural suite (OC-A-001 D6, authoritative XP journal) against the REAL
// service. It runs on the in-memory twin AND on real PostgreSQL (migration 006). Everything is test-only and hosted-denied.
//
// Environment contract (`factory.create()` returns it): store, reconnect(), close(), failing(method), counts(),
// cycles(), milestones(), xpRows(uid), corruptJournal(uid), pendingEntitlements(uid), historicalRows(uid),
// founderIdOf(uid), assertReconciled().
import test from "node:test";
import assert from "node:assert/strict";
import { loadV2Config } from "../../server/v2/config.mjs";
import { executeFounderCommand, FounderError } from "../../server/v2/founder-service.mjs";
import { policy as SW } from "../../server/v2/phase-c-economics.mjs";
import { xpThreshold } from "../../server/v2-xp-policy.mjs";
import { QUEST_IDS, bestPath, harness } from "./origin-play.mjs";
import { seedWithRegimes } from "./phase-b-suite.mjs";
import { config as draftConfig } from "./founder-suite.mjs";
import { H, level, phaseCConfig, phaseCEnv, pickerForScore, rollsFor } from "./phase-c-suite.mjs";

export const phaseDEnv = Object.freeze({ ...phaseCEnv, GWAP_V2_XP_SCHEMA: "1", GWAP_V2_PHASE_D_TEST_ONLY: "isolated-local-test-only" });
export const phaseDConfig = loadV2Config(phaseDEnv);
if (!phaseDConfig.phaseD?.enabled) throw new Error("Phase D test configuration did not enable the journal");
const SEED = seedWithRegimes([true, false, true, false, true]);
const START = 1_800_000_000_000;
const KIND_ORDER = ["v1_quest_first_completion", "v1_graduation", "v2_first_business_opened", "v2_first_positive_cashflow_cycle"];
const AMOUNTS = { v1_quest_first_completion: 75, v1_graduation: 400, v2_first_business_opened: 200, v2_first_positive_cashflow_cycle: 100 };

let counter = 0;
const rid = (p = "pd") => `${p}-${++counter}-${Math.random().toString(36).slice(2, 8)}`;

/** Wraps a store so insertXpAward throws for one award kind only (every other write is real). */
export function failingKind(store, kind) {
  return {
    get db() { return store.db; },
    transaction: (uid, fn) => store.transaction(uid, (tx) => fn(new Proxy(tx, {
      get: (target, prop) => (prop === "insertXpAward"
        ? async (award) => { if (award.kind === kind) throw new Error(`injected failure in insertXpAward(${kind})`); return target.insertXpAward(award); }
        : target[prop])
    })))
  };
}

export function definePhaseDSuite(label, factory) {
  const t = (name, fn, extra = {}) => test(`[${label}] OC-D ${name}`, { skip: factory.skip, ...extra }, async () => {
    const env = await factory.create();
    try { await fn(env); } finally { await env.close(); }
  });
  let uidCounter = 4700000000;
  const nextUid = () => String(++uidCounter);

  const cmd = (env, uid, command, extra = {}, now, opts = {}) => executeFounderCommand({
    store: opts.store ?? env.store, config: opts.config ?? phaseDConfig, telegramUserId: uid, command, requestId: extra.requestId ?? rid(command),
    now, levelProvider: opts.levelProvider, marketRolls: opts.marketRolls, ...extra
  });
  const reject = (code, run) => assert.rejects(run, (e) => e instanceof FounderError && e.code === code, code);
  const OPEN = { businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, choiceId: "scheduled" };

  /** Plays one full Origin run for a new founder under `config` and enters the hub. */
  async function founder(env, { balance = 2500, uid = nextUid(), config = phaseDConfig } = {}) {
    const h = harness({ store: env.store, config, telegramUserId: uid, seed: SEED, startAt: START });
    await h.playRun(balance === 2500 ? bestPath : pickerForScore(balance));
    await h.send("enter_hub");
    return { uid, now: h.now + 1000, h };
  }
  async function opened(env, options = {}) {
    const f = await founder(env, options);
    // Under the Phase C configuration there is no journal, so (as in Phase C) a server-owned level provider is injected.
    const snap = await cmd(env, f.uid, "business_open", OPEN, f.now, { config: options.config, levelProvider: options.config ? level(5) : undefined });
    return { ...f, now: f.now + 1000, snap };
  }
  async function play(env, f, choiceId, market, forecast = market, opts = {}) {
    const rolls = rollsFor(market, forecast);
    const committed = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now, { marketRolls: () => rolls, config: opts.config, store: opts.store });
    const number = committed.hub.market.opportunity.number;
    const resolved = await cmd(env, f.uid, "market_resolve", { choiceId, opportunityNumber: number, policyVersion: 2 }, f.now, { config: opts.config, store: opts.store });
    return resolved;
  }
  const total = async (env, uid) => (await env.xpRows(uid)).reduce((s, r) => s + r.amount, 0);
  const keys = async (env, uid) => (await env.xpRows(uid)).map((r) => r.awardKey);
  const snapshot = (env, uid, now = START + 900 * H) => cmd(env, uid, "snapshot", {}, now);

  // ------------------------------------------------------------------ the approved journey
  t("journey: 0 XP, five quests 375, graduation 775 (Level 5), first business 975, first profitable cycle 1,075 (Level 6)", async (env) => {
    const uid = nextUid();
    const h = harness({ store: env.store, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: START });
    let snap = await h.startRun();
    assert.deepEqual([snap.progression.totalXp, snap.progression.level, snap.progression.rank], [0, 1, "Beginner"]);
    assert.equal(snap.progression.businessEligibility.status, "locked");
    const expectedTotals = [75, 150, 225, 300, 775];            // the fifth quest and the graduation settle in one transaction
    const expectedLevels = [1, 2, 2, 3, 5];
    for (const [i, id] of QUEST_IDS.entries()) {
      snap = await h.playQuest(id, bestPath(id, SEED));
      assert.equal(snap.progression.totalXp, expectedTotals[i], `after quest ${i + 1}`);
      assert.equal(snap.progression.level, expectedLevels[i]);
      assert.equal(await total(env, uid), expectedTotals[i]);
    }
    assert.deepEqual([snap.progression.rank, snap.progression.nextLevelXp, snap.progression.xpToNext], ["Founder", xpThreshold(6), xpThreshold(6) - 775]);
    assert.equal(snap.progression.accomplishments.filter((a) => a.earned).length, 6);
    snap = await h.send("enter_hub");
    assert.equal(snap.progression.businessEligibility.status, "eligible");
    assert.ok(snap.progression.businessEligibility.requirements.every((r) => r.met));

    let f = { uid, now: h.now + 1000 };
    snap = await cmd(env, uid, "business_open", OPEN, f.now);
    assert.deepEqual([snap.progression.totalXp, snap.progression.level, snap.progression.businessEligibility.status], [975, 5, "open"]);
    f = { ...f, now: f.now + 1000 };

    await play(env, f, "balanced", "weak");                                 // a loss: -54 G, no XP
    assert.equal(await total(env, uid), 975);
    f = { ...f, now: f.now + 6 * H };
    await play(env, f, "pause", "normal");                                  // a pause: no XP
    assert.equal(await total(env, uid), 975);
    f = { ...f, now: f.now + 18 * H };
    snap = await play(env, f, "conservative", "normal");                    // first profit AFTER earlier losses: +10 G, +100 XP
    assert.equal(snap.hub.market.history[0].netG, 10);
    assert.deepEqual([snap.progression.totalXp, snap.progression.level, snap.progression.rank], [1075, 6, "Operator"]);
    assert.equal(snap.progression.progressPercent, Math.floor((100 * (1075 - xpThreshold(6))) / (xpThreshold(7) - xpThreshold(6))));
    f = { ...f, now: f.now + 12 * H };
    snap = await play(env, f, "balanced", "strong");                        // a later profit: still 1,075
    assert.equal(snap.progression.totalXp, 1075);

    const rows = await env.xpRows(uid);
    assert.deepEqual(rows.map((r) => r.kind), [...Array(5).fill(KIND_ORDER[0]), KIND_ORDER[1], KIND_ORDER[2], KIND_ORDER[3]]);
    assert.deepEqual(rows.map((r) => r.amount), [75, 75, 75, 75, 75, 400, 200, 100]);
    assert.ok(rows.every((r) => r.policyVersion === 1 && r.evidenceAt <= r.awardedAt));
    assert.equal(new Set(rows.map((r) => r.awardKey)).size, 8);
    assert.deepEqual((await env.milestones()).map((m) => m.kind), ["v2_first_business_opened", "v2_first_positive_cashflow_cycle"]);
    assert.ok((await env.cycles()).every((c) => c.xp === 0), "no cycle carries XP: the journal is the only XP of record");
    assert.deepEqual(await env.pendingEntitlements(uid), []);
    await env.assertReconciled();
  });

  t("replays, retries, repeated operations, pauses and losses never add XP", async (env) => {
    const f = await opened(env);
    const uid = f.uid;
    assert.equal(await total(env, uid), 975);
    // Origin replays (better and worse) after graduation: no quest, graduation or milestone XP
    const h = harness({ store: env.store, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: f.now + 100 * H });
    await h.playRun(pickerForScore(1500));
    await h.playRun(bestPath);
    assert.equal(await total(env, uid), 975, "replays are free of XP");
    // a retry of every awarding command returns the stored receipt and writes nothing
    const g = { uid, now: f.now + 200 * H };
    const requestId = rid("same");
    const rolls = rollsFor("normal", "normal");
    const committed = await cmd(env, uid, "market_commit", { policyVersion: 2 }, g.now, { marketRolls: () => rolls });
    const body = { requestId, choiceId: "conservative", opportunityNumber: committed.hub.market.opportunity.number, policyVersion: 2 };
    const first = await cmd(env, uid, "market_resolve", body, g.now);
    const again = await cmd(env, uid, "market_resolve", body, g.now);
    assert.deepEqual(again, first);
    assert.equal(await total(env, uid), 1075, "exactly one first-profit award");
    for (let i = 1; i <= 4; i += 1) {
      const next = { uid, now: g.now + i * 25 * H };
      await play(env, next, i % 2 ? "balanced" : "pause", "strong");
    }
    assert.equal(await total(env, uid), 1075, "repeated operations pay nothing more");
    await reject("request_id_conflict", () => cmd(env, uid, "market_commit", { requestId, policyVersion: 2 }, g.now));
    assert.equal((await env.xpRows(uid)).length, 8);
    await env.assertReconciled();
  });

  t("there is no award command, and unsupported event kinds, fields and clients cannot create XP", async (env) => {
    const f = await opened(env);
    for (const command of ["award_xp", "grant_xp", "xp_award", "level_up", "set_level", "claim_daily", "claim_weekly", "recovery_grant"]) {
      await reject("invalid_command", () => cmd(env, f.uid, command, { choiceId: "x" }, f.now));
    }
    assert.equal(await total(env, f.uid), 975);
    // the pure planner refuses every kind that is not one of the four approved awards
    const { planAward } = await import("../../server/v2/phase-d-xp.mjs");
    for (const kind of ["daily_challenge", "weekly_review", "contract_fulfilled", "story_completed", "origin_replay", "purchase", "recovery_grant", "operating_cycle", "pause", "upgrade", "v2_first_contract_fulfilled"]) {
      assert.throws(() => planAward({ founderId: "f-1", rows: [], evidence: { founderId: "f-1", kind, sourceType: "x", sourceId: "s-1", evidenceAt: 1 }, now: 2 }), /unsupported_xp_event|invalid_xp_evidence/);
    }
  });

  t("graduation pays its 400 XP even when the verified Origin score is 0 G, and quest XP does not depend on the quest band", async (env) => {
    const f = await founder(env, { balance: 0 });                             // five completed quests, verified score 0 G: no credit, still graduated
    const snap = await snapshot(env, f.uid);
    assert.equal(snap.capital.balanceG, 0);
    assert.equal(snap.origin.graduation.status, "graduated");
    assert.equal((await env.counts()).ledger, 0, "no capital was credited");
    assert.deepEqual([snap.progression.totalXp, snap.progression.level], [775, 5]);
    assert.deepEqual((await env.xpRows(f.uid)).map((r) => r.amount), [75, 75, 75, 75, 75, 400]);
    // Level 5 without capital still cannot open: the opening needs every prerequisite, not XP alone
    assert.equal(snap.progression.businessEligibility.status, "locked");
    assert.deepEqual(snap.progression.businessEligibility.requirements.map((r) => r.met), [true, true, false]);
    await reject("insufficient_capital", () => cmd(env, f.uid, "business_open", OPEN, f.now));
    assert.equal(await total(env, f.uid), 775);
    await env.assertReconciled();
  });

  // ------------------------------------------------------------------ authoritative level provider
  t("the level comes only from the journal: injected providers are ignored, a graduate without XP cannot open, nothing shortcuts graduation", async (env) => {
    // graduated BEFORE the journal existed (Phase C configuration): no XP, whatever a caller injects
    const legacy = await founder(env, { config: phaseCConfig });
    assert.equal((await snapshot(env, legacy.uid)).progression.level, 1);
    for (const provider of [level(30), level(5), async () => 99, undefined]) {
      await reject("level_required", () => cmd(env, legacy.uid, "business_open", OPEN, legacy.now, { levelProvider: provider }));
    }
    assert.equal((await snapshot(env, legacy.uid)).capital.balanceG, 2500, "refusals never debit");
    // a journalled graduate opens even if a caller injects a LOW level: the injected provider is not consulted
    const real = await founder(env);
    const snap = await cmd(env, real.uid, "business_open", OPEN, real.now, { levelProvider: level(1) });
    assert.equal(snap.hub.business.version, 2);
    // fewer than 700 XP (four quests) never reaches Level 5 and there is no way to graduate without the fifth
    const partial = nextUid();
    const h = harness({ store: env.store, config: phaseDConfig, telegramUserId: partial, seed: SEED, startAt: START });
    await h.startRun();
    for (const id of QUEST_IDS.slice(0, 4)) await h.playQuest(id, bestPath(id, SEED));
    assert.equal(await total(env, partial), 300);
    await reject("not_graduated", () => cmd(env, partial, "enter_hub", {}, h.now + 1000));
  });

  // ------------------------------------------------------------------ atomicity
  t("the award and its gameplay settlement commit together or not at all (every award point)", async (env) => {
    // quest
    const uid = nextUid();
    const h = harness({ store: env.store, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: START });
    await h.startRun();
    await cmd(env, uid, "origin_start_quest", { caseId: QUEST_IDS[0] }, h.now + 1000);
    const path = bestPath(QUEST_IDS[0], SEED);
    for (const [i, choiceId] of path.slice(0, 3).entries()) await cmd(env, uid, "origin_choose", { caseId: QUEST_IDS[0], choiceId }, h.now + 2000 + i);
    const before = await env.counts();
    await assert.rejects(() => cmd(env, uid, "origin_choose", { caseId: QUEST_IDS[0], choiceId: path[3] }, h.now + 9000, { store: failingKind(env.store, "v1_quest_first_completion") }), /injected/);
    assert.deepEqual(await env.counts(), before, "no quest result, no award");
    const ok = await cmd(env, uid, "origin_choose", { caseId: QUEST_IDS[0], choiceId: path[3] }, h.now + 9500);
    assert.equal(ok.progression.totalXp, 75, "the draft survived the failure, so the same choice now succeeds");
    h.advance(20_000);

    // graduation: the fifth quest, the settlement and the capital credit all roll back together
    for (const id of QUEST_IDS.slice(1, 4)) await h.playQuest(id, bestPath(id, SEED));
    assert.equal(await total(env, uid), 300);
    await cmd(env, uid, "origin_start_quest", { caseId: QUEST_IDS[4] }, h.now + 20_000);
    const last = bestPath(QUEST_IDS[4], SEED);
    for (const [i, choiceId] of last.slice(0, 3).entries()) await cmd(env, uid, "origin_choose", { caseId: QUEST_IDS[4], choiceId }, h.now + 21_000 + i);
    const mid = await env.counts();
    await assert.rejects(() => cmd(env, uid, "origin_choose", { caseId: QUEST_IDS[4], choiceId: last[3] }, h.now + 30_000, { store: failingKind(env.store, "v1_graduation") }), /injected/);
    assert.deepEqual(await env.counts(), mid, "quest result, settlement, credit and both awards rolled back");
    assert.equal((await snapshot(env, uid)).capital.balanceG, 0);
    const done = await cmd(env, uid, "origin_choose", { caseId: QUEST_IDS[4], choiceId: last[3] }, h.now + 31_000);
    assert.deepEqual([done.progression.totalXp, done.capital.balanceG > 0], [775, true]);

    // business and first profit
    await cmd(env, uid, "enter_hub", {}, h.now + 40_000);
    const pre = await env.counts(), balance = (await snapshot(env, uid)).capital.balanceG;
    await assert.rejects(() => cmd(env, uid, "business_open", OPEN, h.now + 41_000, { store: failingKind(env.store, "v2_first_business_opened") }), /injected/);
    assert.deepEqual(await env.counts(), pre, "no business, no debit, no milestone");
    assert.equal((await snapshot(env, uid)).capital.balanceG, balance);
    await cmd(env, uid, "business_open", OPEN, h.now + 42_000);
    const f = { uid, now: h.now + 50_000 };
    const committed = await cmd(env, uid, "market_commit", { policyVersion: 2 }, f.now, { marketRolls: () => rollsFor("strong", "strong") });
    const n = committed.hub.market.opportunity.number, held = (await snapshot(env, uid)).capital.balanceG, cyclesBefore = (await env.cycles()).length;
    await assert.rejects(() => cmd(env, uid, "market_resolve", { choiceId: "balanced", opportunityNumber: n, policyVersion: 2 }, f.now, { store: failingKind(env.store, "v2_first_positive_cashflow_cycle") }), /injected/);
    assert.equal((await snapshot(env, uid)).capital.balanceG, held, "capital restored");
    assert.equal((await env.cycles()).length, cyclesBefore);
    assert.equal((await env.milestones()).length, 1, "only the opening milestone");
    const resolved = await cmd(env, uid, "market_resolve", { choiceId: "balanced", opportunityNumber: n, policyVersion: 2 }, f.now);
    assert.deepEqual([resolved.progression.totalXp, resolved.progression.level], [1075, 6], "the committed market survived the failure");
    await env.assertReconciled();
  });

  // ------------------------------------------------------------------ concurrency
  t("racing connections award each approved XP exactly once", async (env) => {
    const f = await founder(env, { balance: 2500 });
    const other = await env.reconnect();
    const open = (store) => cmd(env, f.uid, "business_open", OPEN, f.now, { store });
    const outcomes = await Promise.allSettled([open(env.store), open(other), open(env.store), open(other)]);
    assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
    assert.equal(await total(env, f.uid), 975);
    // racing resolutions of one committed profitable opportunity pay the first-profit award once
    const g = { uid: f.uid, now: f.now + 5000 };
    const committed = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, g.now, { marketRolls: () => rollsFor("strong", "strong") });
    const resolve = (store) => cmd(env, f.uid, "market_resolve", { choiceId: "balanced", opportunityNumber: committed.hub.market.opportunity.number, policyVersion: 2 }, g.now, { store });
    const races = await Promise.allSettled([resolve(env.store), resolve(other), resolve(other), resolve(env.store)]);
    assert.equal(races.filter((o) => o.status === "fulfilled").length, 1);
    assert.equal(await total(env, f.uid), 1075);
    assert.equal((await env.xpRows(f.uid)).length, 8);
    // racing the final decision of a first quest pays 75 XP once
    const uid = nextUid(), h = harness({ store: env.store, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: START });
    await h.startRun();
    const id = QUEST_IDS[0], path = bestPath(id, SEED);
    await cmd(env, uid, "origin_start_quest", { caseId: id }, h.now + 1000);
    for (const [i, choiceId] of path.slice(0, 3).entries()) await cmd(env, uid, "origin_choose", { caseId: id, choiceId }, h.now + 2000 + i);
    const final = (store) => cmd(env, uid, "origin_choose", { caseId: id, choiceId: path[3] }, h.now + 9000, { store });
    const finals = await Promise.allSettled([final(env.store), final(other), final(other), final(env.store)]);
    assert.equal(finals.filter((o) => o.status === "fulfilled").length, 1);
    assert.equal(await total(env, uid), 75);
    await env.assertReconciled();
  });

  // ------------------------------------------------------------------ fail-closed journal
  t("a corrupt or inconsistent journal fails closed: no level, no opening, no settlement, no number", async (env) => {
    const f = await opened(env);
    const committed = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now, { marketRolls: () => rollsFor("strong", "strong") });
    await env.corruptJournal(f.uid);                                          // a graduation award without its five quest awards
    const snap = await snapshot(env, f.uid, f.now + 1000);
    assert.deepEqual(snap.progression, { contract: 1, available: false, message: snap.progression.message });
    assert.ok(!/\d/.test(snap.progression.message), "no number is shown for a journal that cannot be trusted");
    const balance = snap.capital.balanceG, cycles = (await env.cycles()).length, milestones = (await env.milestones()).length;
    await reject("xp_review_required", () => cmd(env, f.uid, "market_resolve", { choiceId: "balanced", opportunityNumber: committed.hub.market.opportunity.number, policyVersion: 2 }, f.now + 1000));
    assert.equal((await snapshot(env, f.uid, f.now + 2000)).capital.balanceG, balance, "the settlement rolled back with the failed award");
    assert.equal((await env.cycles()).length, cycles); assert.equal((await env.milestones()).length, milestones);
    // an unopened founder with a corrupt journal cannot open either: the provider returns no level
    const g = await founder(env);
    await env.corruptJournal(g.uid);
    await reject("level_required", () => cmd(env, g.uid, "business_open", OPEN, g.now));
    assert.equal((await snapshot(env, g.uid)).capital.balanceG, 2500);
  });

  // ------------------------------------------------------------------ historical compatibility
  t("pre-journal history is preserved, never converted, never invented, and is reported as pending entitlements", async (env) => {
    const g = await opened(env, { config: phaseCConfig });                    // graduated and opened with NO journal
    const profit = await play(env, g, "conservative", "normal", "normal", { config: phaseCConfig });
    assert.equal(profit.hub.market.history[0].netG, 10);
    const before = await env.historicalRows(g.uid);
    assert.equal(await total(env, g.uid), 0);
    const pendingBefore = await env.pendingEntitlements(g.uid);
    assert.deepEqual(pendingBefore, ["milestone:v2_first_business_opened", "milestone:v2_first_positive_cashflow_cycle", "quest:brand-backlash", "quest:founder-runway",
      "quest:inflation-trap", "quest:streaming-pivot", "quest:supply-shock", "v1:graduated"]);
    // enabling the journal changes nothing historical and awards nothing automatically
    const read = await snapshot(env, g.uid, g.now + 1000);
    assert.deepEqual([read.progression.totalXp, read.progression.level, read.progression.rank], [0, 1, "Beginner"]);
    assert.deepEqual(await env.historicalRows(g.uid), before);
    // new play under the journal: replays and repeated operations still pay nothing for events that were not first
    const h = harness({ store: env.store, config: phaseDConfig, telegramUserId: g.uid, seed: SEED, startAt: g.now + 100 * H });
    await h.playRun(pickerForScore(1500));
    await play(env, { uid: g.uid, now: g.now + 200 * H }, "balanced", "strong");
    assert.equal(await total(env, g.uid), 0, "XP is never manufactured for pre-journal events");
    const after = await env.historicalRows(g.uid);
    for (const row of before) assert.ok(after.includes(row), "every historical row is byte-identical");
    assert.deepEqual(await env.pendingEntitlements(g.uid), pendingBefore, "the entitlements remain pending for the founder's decision");
    await env.assertReconciled();
  });

  t("replays across Origin policy versions never pay: first completion is by founder and quest, not by policy", async (env) => {
    const uid = nextUid();
    const old = harness({ store: env.store, config: draftConfig, telegramUserId: uid, seed: 7, startAt: START });       // the unapproved draft policy of the first sprint
    await old.playRun(bestPath); await old.send("enter_hub");
    assert.equal(await total(env, uid), 0);
    const before = await env.historicalRows(uid);
    const pending = await env.pendingEntitlements(uid);
    assert.deepEqual(pending, ["quest:brand-backlash", "quest:founder-runway", "quest:inflation-trap", "quest:streaming-pivot", "quest:supply-shock", "v1:graduated"]);
    // the same founder now replays under the normalised policy with the journal on: nothing is a first completion
    const now = harness({ store: env.store, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: old.now + 1000 });
    await now.playRun(bestPath);
    assert.equal(await total(env, uid), 0);
    assert.deepEqual(await env.pendingEntitlements(uid), pending);
    for (const row of before) assert.ok((await env.historicalRows(uid)).includes(row));
    await reject("level_required", () => cmd(env, uid, "business_open", OPEN, now.now + 1000));
    await env.assertReconciled();
  });

  t("a founder who crossed the journal boundary mid-run earns only the events that happened under it", async (env) => {
    const uid = nextUid();
    const old = harness({ store: env.store, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: START });
    await old.startRun();
    for (const id of QUEST_IDS.slice(0, 3)) await old.playQuest(id, bestPath(id, SEED));
    const now = harness({ store: env.store, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: old.now + 10_000 });
    for (const id of QUEST_IDS.slice(3)) await now.playQuest(id, bestPath(id, SEED));
    assert.deepEqual(await keys(env, uid), ["quest:founder-runway", "quest:inflation-trap"]);
    assert.equal(await total(env, uid), 150, "two journalled quests, and NO graduation award: its prerequisites predate the journal");
    const snap = await now.snapshot();
    assert.deepEqual([snap.progression.totalXp, snap.progression.level], [150, 2]);
    assert.deepEqual(await env.pendingEntitlements(uid), ["quest:brand-backlash", "quest:streaming-pivot", "quest:supply-shock", "v1:graduated"]);
    await now.send("enter_hub");
    await reject("level_required", () => cmd(env, uid, "business_open", OPEN, now.now + 1000));
  });

  // ------------------------------------------------------------------ privacy and the disabled configuration
  t("the progression view is sanitised, and a disabled journal leaves every earlier snapshot unchanged", async (env) => {
    const f = await opened(env);
    const snap = await snapshot(env, f.uid, f.now + 1000);
    const text = JSON.stringify(snap.progression);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(text), "no UUID (founder, run or transaction)");
    assert.ok(!text.includes(f.uid) && !/telegram|founderId|sourceId|transactionId|awardKey|idempot|seed/i.test(text));
    assert.deepEqual(Object.keys(snap.progression).sort(), ["accomplishments", "available", "businessEligibility", "contract", "level", "levelCap", "locked", "message", "nextLevelXp",
      "note", "policyVersion", "progressPercent", "rank", "totalXp", "xpToNext"]);
    assert.ok(snap.progression.locked.every((x) => x.status === "locked" && /^Not available/.test(x.note)));
    assert.equal(snap.progression.levelCap, 30);
    assert.equal(snap.progression.message, "XP = verified learning attempt; capital = performance outcome.", "FD-D4 ratified copy, verbatim");
    // the same founder read through the Phase C configuration shows no progression at all and writes no XP
    const dark = await snapshot(env, f.uid, f.now + 2000);
    const off = await cmd(env, f.uid, "snapshot", {}, f.now + 2000, { config: phaseCConfig });
    assert.ok(!("progression" in off));
    assert.ok("progression" in dark);
    const solo = await founder(env, { config: phaseCConfig });
    assert.equal((await env.xpRows(solo.uid)).length, 0, "a configuration without the journal never writes it");
  });
}
