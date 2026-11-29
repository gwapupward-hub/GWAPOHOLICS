// TEST SUPPORT: Operation Capital Phase C behavioural suite (OC-A-001 D3/D4) against the REAL service.
// Runs on the in-memory twin AND on real PostgreSQL (migration 005). Everything is test-only and hosted-denied.
import test from "node:test";
import assert from "node:assert/strict";
import { CASES } from "../../cases.mjs";
import { isShifted } from "../../game-core.mjs";
import { loadV2Config } from "../../server/v2/config.mjs";
import { executeFounderCommand, FounderError } from "../../server/v2/founder-service.mjs";
import { REGIME_POLICY_VERSION, scoreRegimeQuest } from "../../server/v2/origin-regime-policy.mjs";
import { policy as SW } from "../../server/v2/phase-c-economics.mjs";
import { QUEST_IDS, allPaths, bestPath, harness } from "./origin-play.mjs";
import { seedWithRegimes } from "./phase-b-suite.mjs";

export const H = 3_600_000;
export const phaseCEnv = Object.freeze({
  GWAP_V2_FOUNDER_HUB: "1", GWAP_V2_ORIGIN_POLICY: REGIME_POLICY_VERSION, GWAP_V2_ANALYTICS_KEY: "a".repeat(48),
  GWAP_V2_FIRST_BUSINESS_SCHEMA: "1", GWAP_V2_OPERATIONS_SCHEMA: "1", GWAP_V2_MARKET_SCHEMA: "1",
  NODE_ENV: "test", GWAP_V2_PHASE_B_TEST_ONLY: "isolated-local-test-only", GWAP_V2_PHASE_C_TEST_ONLY: "isolated-local-test-only"
});
export const phaseCConfig = loadV2Config(phaseCEnv);
const SEED = seedWithRegimes([true, false, true, false, true]);
const questOf = (id) => CASES.find((q) => q.id === id);

/** Exact market/forecast rolls (0-99) for a desired actual market and forecast. */
export function rollsFor(market, forecast) {
  const marketRoll = { weak: 0, normal: 50, strong: 90 }[market];
  const names = ["weak", "normal", "strong"], alternatives = names.filter((n) => n !== market);
  const forecastRoll = forecast === market ? 0 : forecast === alternatives[0] ? 70 : 85;
  assert.ok(forecast === market || alternatives.includes(forecast));
  return [marketRoll, forecastRoll];
}
/** Origin path picker whose five quest scores sum to exactly `target` for SEED (dynamic programming over real engine results). */
export function pickerForScore(target, seed = SEED) {
  const per = QUEST_IDS.map((id) => allPaths(id, seed).map(({ path, delta }) => ({ path, score: scoreRegimeQuest(id, delta, isShifted(questOf(id), seed)) })));
  const layers = [new Map([[0, null]])];
  for (let q = 0; q < 5; q += 1) {
    const next = new Map();
    for (const [sum] of layers[q]) for (const cand of per[q]) { const total = sum + cand.score; if (!next.has(total)) next.set(total, { prev: sum, cand }); }
    layers.push(next);
  }
  assert.ok(layers[5].has(target), `score ${target} unreachable`);
  const picks = []; let sum = target;
  for (let q = 5; q >= 1; q -= 1) { const step = layers[q].get(sum); picks[q - 1] = step.cand.path; sum = step.prev; }
  return (id) => picks[QUEST_IDS.indexOf(id)];
}

export const level = (n) => async () => n;
let counter = 0;
const rid = (p = "pc") => `${p}-${++counter}-${Math.random().toString(36).slice(2, 8)}`;

export function definePhaseCSuite(label, factory) {
  const t = (name, fn, extra = {}) => test(`[${label}] OC-C ${name}`, { skip: factory.skip, ...extra }, async () => {
    const env = await factory.create();
    try { await fn(env); } finally { await env.close(); }
  });
  let uidCounter = 4300000000;
  const nextUid = () => String(++uidCounter);

  const cmd = (env, uid, command, extra = {}, now, opts = {}) => executeFounderCommand({
    store: opts.store ?? env.store, config: opts.config ?? phaseCConfig, telegramUserId: uid, command, requestId: extra.requestId ?? rid(command),
    now, levelProvider: "levelProvider" in opts ? opts.levelProvider : level(5), marketRolls: opts.marketRolls, ...extra
  });
  const reject = (code, run) => assert.rejects(run, (e) => e instanceof FounderError && e.code === code, code);

  /** Graduates a founder with exactly `balance` G of verified Origin capital and enters the hub. Returns the time cursor. */
  async function founder(env, { balance = 2500, uid = nextUid() } = {}) {
    const h = harness({ store: env.store, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
    await h.playRun(balance === 2500 ? bestPath : pickerForScore(balance));
    await h.send("enter_hub");
    return { uid, now: h.now + 1000 };
  }
  async function opened(env, { balance = 2500, supplier = "scheduled" } = {}) {
    const f = await founder(env, { balance });
    const snap = await cmd(env, f.uid, "business_open", { businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, choiceId: supplier }, f.now);
    return { ...f, now: f.now + 1000, snap };
  }
  /** Commit with fixed rolls, resolve, return the receipt row. */
  async function play(env, f, choiceId, market, forecast = market) {
    const rolls = rollsFor(market, forecast);
    const committed = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now, { marketRolls: () => rolls });
    const number = committed.hub.market.opportunity.number;
    const resolved = await cmd(env, f.uid, "market_resolve", { choiceId, opportunityNumber: number, policyVersion: 2 }, f.now);
    return resolved.hub.market.history[0];
  }
  const balanceOf = async (env, uid) => (await cmd(env, uid, "snapshot", {}, 1_900_000_000_000)).capital.balanceG;
  const expected = (choiceId, supplier, market) => {
    const o = SW.strategies[choiceId], units = Math.min(o.stock, o[supplier][SW.market.indexOf(market)], SW.capacity);
    return { units, cost: o.stock * o.unitCostG + o.overheadG, revenue: units * o.priceG };
  };

  // ---------------------------------------------------------------- opening (D3)
  t("opening requires graduation, level 5, one business, 750 G, and debits exactly 500 G leaving 250 G", async (env) => {
    // 749 G: refused, and nothing is written
    const poor = await founder(env, { balance: 749 });
    const before = await env.counts();
    await reject("insufficient_capital", () => cmd(env, poor.uid, "business_open", { businessTypeId: SW.businessTypeId, templateVersion: 2, choiceId: "scheduled" }, poor.now));
    assert.deepEqual(await env.counts(), before);
    assert.equal(await balanceOf(env, poor.uid), 749);
    // level gate: 4, unknown, throwing, non-integer all fail closed
    const f = await founder(env, { balance: 750 });
    for (const [name, provider] of [["level 4", level(4)], ["no provider", undefined], ["null", async () => null], ["fraction", level(5.5)], ["string", async () => "5"],
      ["throws", async () => { throw new Error("journal unavailable"); }]]) {
      await reject("level_required", () => cmd(env, f.uid, "business_open", { businessTypeId: SW.businessTypeId, templateVersion: 2, choiceId: "flexible" }, f.now, { levelProvider: provider }));
    }
    assert.equal(await balanceOf(env, f.uid), 750, "refused openings never debit");
    await reject("invalid_supplier_choice", () => cmd(env, f.uid, "business_open", { businessTypeId: SW.businessTypeId, templateVersion: 2, choiceId: "cheapest" }, f.now));
    // exactly 750 G at level 5 opens: debit 500, reserve 250
    const snap = await cmd(env, f.uid, "business_open", { businessTypeId: SW.businessTypeId, templateVersion: 2, choiceId: "flexible" }, f.now);
    assert.equal(snap.capital.balanceG, 250);
    assert.equal(snap.hub.business.setupCostG, 500); assert.equal(snap.hub.business.minimumOperatingReserveG, 250); assert.equal(snap.hub.business.version, 2);
    assert.equal(snap.hub.business.decision.choiceId, "flexible");
    const [debit] = await env.debits();
    assert.deepEqual([debit.amountG, debit.reserveG, debit.balanceAfterG], [500, 250, 250]);
    await reject("already_open", () => cmd(env, f.uid, "business_open", { businessTypeId: SW.businessTypeId, templateVersion: 2, choiceId: "flexible" }, f.now + 1000));
    assert.equal(await balanceOf(env, f.uid), 250);
    await env.assertReconciled();
  });

  t("graduation is verified inside the transaction, and a disabled or hosted configuration offers nothing", async (env) => {
    const f = await founder(env, { balance: 800 });
    await env.clearGraduation(f.uid);
    await reject("not_graduated", () => cmd(env, f.uid, "business_open", { businessTypeId: SW.businessTypeId, templateVersion: 2, choiceId: "scheduled" }, f.now));
    const g = await founder(env, { balance: 800 });
    for (const hosted of [{ VERCEL: "1" }, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "production" }, { NODE_ENV: "production" }, { GWAP_V2_PHASE_C_TEST_ONLY: "1" }, { GWAP_V2_MARKET_SCHEMA: "0" }]) {
      const cfg = loadV2Config({ ...phaseCEnv, ...hosted });
      assert.equal(cfg.phaseC, null, JSON.stringify(hosted));
      await reject("offer_unavailable", () => cmd(env, g.uid, "business_open", { businessTypeId: SW.businessTypeId, templateVersion: 2, choiceId: "scheduled" }, g.now, { config: cfg }));
    }
    assert.equal(await balanceOf(env, g.uid), 800);
  });

  t("two connections racing to open create exactly one business and one debit", async (env) => {
    const f = await founder(env, { balance: 800 });
    const other = await env.reconnect();
    const open = (store) => cmd(env, f.uid, "business_open", { businessTypeId: SW.businessTypeId, templateVersion: 2, choiceId: "scheduled" }, f.now, { store });
    const outcomes = await Promise.allSettled([open(env.store), open(other), open(env.store), open(other)]);
    assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
    assert.equal((await env.debits()).length, 1);
    assert.equal(await balanceOf(env, f.uid), 300);
    assert.equal((await env.milestones()).length, 1);
    await env.assertReconciled();
  });

  t("opening writes durable milestone evidence, no XP and a first-company event", async (env) => {
    const f = await opened(env, { balance: 900 });
    const [m] = await env.milestones(), [debit] = await env.debits();
    assert.deepEqual([m.kind, m.awardKey, m.openingTransactionId, m.cycleTransactionId], ["v2_first_business_opened", "milestone:v2_first_business_opened", debit.transactionId, null]);
    assert.equal("xp" in m, false);
    assert.ok((await env.telemetry()).some((e) => e.eventName === "first_company_opened"));
    assert.equal(f.snap.hub.operations, null, "the legacy per-cycle XP panel never appears for Streetwear");
    assert.ok(!JSON.stringify(f.snap).toLowerCase().includes("\"xp\""), "no XP is issued or exposed");
  });

  // ---------------------------------------------------------------- market commitments (D4)
  t("a market is committed once, shows only its forecast, and is never rerolled by refresh, retry or clock change", async (env) => {
    const f = await opened(env);
    let drawn = 0;
    const marketRolls = () => { drawn += 1; return rollsFor("strong", "weak"); };
    const requestId = rid("commit");
    const first = await cmd(env, f.uid, "market_commit", { policyVersion: 2, requestId }, f.now, { marketRolls });
    const refreshed = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now - 10 * H, { marketRolls });
    const later = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now + 99 * H, { marketRolls });
    const retried = await cmd(env, f.uid, "market_commit", { policyVersion: 2, requestId }, f.now + 5, { marketRolls });
    assert.equal(drawn, 1, "entropy is drawn exactly once");
    assert.deepEqual(retried, first, "a retried request returns the committed response");
    for (const snap of [first, refreshed, later]) { assert.equal(snap.hub.market.opportunity.number, 1); assert.equal(snap.hub.market.opportunity.forecast, "weak"); }
    assert.deepEqual((await env.commitments()).map((c) => [c.number, c.market, c.forecast]), [[1, "strong", "weak"]]);
    assert.ok(Object.keys(first.hub.market.opportunity).every((k) => !["market", "actual", "roll", "marketRoll", "demand"].includes(k)));
  });

  t("the actual market is invisible before resolution: snapshots with the same forecast are identical whatever the market", async (env) => {
    const views = [];
    for (const market of ["weak", "normal", "strong"]) {
      const f = await opened(env);
      const snap = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now, { marketRolls: () => rollsFor(market, "normal") });
      const { opportunity, gate, health, eligibility, terms, warnings } = snap.hub.market;
      views.push(JSON.stringify({ opportunity, health, eligibility, terms, warnings, gateOpen: gate.open }));
      const text = JSON.stringify(snap);
      assert.equal(/"market":"(weak|normal|strong)"/.test(text), false, "no actual-market value anywhere in the snapshot");
      const keys = new Set(); const walk = (v) => { if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { keys.add(k); walk(x); } }; walk(snap.hub.market);
      for (const key of ["actual", "marketRoll", "forecastRoll", "roll", "demand", "demandTable", "entropy", "scheduled", "flexible"]) assert.equal(keys.has(key), false, `market view leaks key ${key}`);
      assert.equal("market" in snap.hub.market.opportunity, false);
    }
    assert.equal(new Set(views).size, 1, "no observable difference before the opportunity is consumed");
  });

  t("the revealed receipt shows the market only after the decision, with costs, revenue and write-down", async (env) => {
    const f = await opened(env);
    const row = await play(env, f, "balanced", "strong", "normal");
    assert.deepEqual([row.market, row.forecast, row.kind, row.unitsSold, row.unsoldUnits, row.costG, row.revenueG, row.netG], ["strong", "normal", "operated", 10, 0, 150, 240, 90]);
    assert.equal(row.balanceAfterG, row.balanceBeforeG + 90);
  });

  // ---------------------------------------------------------------- settlement arithmetic through the service
  for (const supplier of ["scheduled", "flexible"]) {
    t(`${supplier} supplier: all 9 plan/market outcomes settle exactly and reconcile`, async (env) => {
      let f = await opened(env, { supplier });
      let balance = 2000;
      for (const choiceId of ["conservative", "balanced", "aggressive"]) {
        for (const market of ["weak", "normal", "strong"]) {
          const row = await play(env, f, choiceId, market, "normal");
          const e = expected(choiceId, supplier, market);
          assert.deepEqual([row.unitsSold, row.costG, row.revenueG], [e.units, e.cost, e.revenue], `${supplier} ${choiceId} ${market}`);
          assert.equal(row.unsoldUnits, SW.strategies[choiceId].stock - e.units);
          balance += e.revenue - e.cost;
          assert.equal(row.balanceAfterG, balance);
          f = { ...f, now: f.now + 13 * H };
        }
      }
      assert.equal(await balanceOf(env, f.uid), balance);
      assert.ok((await env.cycles()).every((c) => c.xp === 0 && c.supplier === supplier && c.policyVersion === 2));
      assert.deepEqual((await env.cycles()).map((c) => c.cycleNumber), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
      await env.assertReconciled();
    });
  }

  t("a pause is free, consumes the opportunity without a reroll, makes no sale and issues no XP", async (env) => {
    const f = await opened(env, { balance: 1000 });
    const row = await play(env, f, "pause", "strong", "weak");
    assert.deepEqual([row.kind, row.choiceId, row.costG, row.revenueG, row.netG, row.market], ["paused", "pause", null, null, 0, "strong"]);
    assert.equal(await balanceOf(env, f.uid), 500);
    assert.equal((await env.cycles()).length, 0, "no fake sale or operating receipt");
    assert.equal((await env.resolutions()).length, 1);
    await reject("cycle_wait", () => cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now + 6 * H - 1));
    const next = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now + 6 * H, { marketRolls: () => rollsFor("weak", "weak") });
    assert.equal(next.hub.market.opportunity.number, 2);
    await env.assertReconciled();
  });

  t("a pause at zero or low capital is always allowed, while risk-bearing plans are blocked below 100 G", async (env) => {
    const f = await opened(env, { balance: 750 });          // 250 G after opening
    let cursor = f, last;
    for (let i = 0; i < 24; i += 1) {                        // repeated weak-market conservative runs lose 12 G each
      const snap = await cmd(env, cursor.uid, "market_commit", { policyVersion: 2 }, cursor.now, { marketRolls: () => rollsFor("weak", "weak") });
      const number = snap.hub.market.opportunity.number;
      try { last = await cmd(env, cursor.uid, "market_resolve", { choiceId: "conservative", opportunityNumber: number, policyVersion: 2 }, cursor.now); }
      catch (e) { assert.equal(e.code, "insufficient_capital"); break; }
      cursor = { ...cursor, now: cursor.now + 13 * H };
    }
    assert.ok(last.capital.balanceG < 100, "drove the founder below the 100 G risk floor");
    const snap = await cmd(env, cursor.uid, "snapshot", {}, cursor.now + 1);
    assert.ok(snap.hub.market.warnings.some((w) => w.id === "operations_blocked"));
    assert.equal(snap.hub.market.health.status, "insolvent");
    const open = snap.hub.market.opportunity;
    await reject("insufficient_capital", () => cmd(env, cursor.uid, "market_resolve", { choiceId: "conservative", opportunityNumber: open.number, policyVersion: 2 }, cursor.now));
    assert.equal((await cmd(env, cursor.uid, "snapshot", {}, cursor.now + 2)).hub.market.opportunity.number, open.number, "a refused plan does not consume the opportunity");
    const paused = await cmd(env, cursor.uid, "market_resolve", { choiceId: "pause", opportunityNumber: open.number, policyVersion: 2 }, cursor.now + 3);
    assert.equal(paused.hub.market.history[0].kind, "paused");
    await env.assertReconciled();
  });

  // ---------------------------------------------------------------- cooldown, rolling limit
  t("six-hour cooldown and two completed operations per rolling 24 hours, to the millisecond", async (env) => {
    const f = await opened(env);
    const t0 = f.now;
    await play(env, { ...f, now: t0 }, "conservative", "normal");
    await reject("cycle_wait", () => cmd(env, f.uid, "market_commit", { policyVersion: 2 }, t0 + 6 * H - 1));
    await play(env, { ...f, now: t0 + 6 * H }, "conservative", "normal");
    await reject("cycle_wait", () => cmd(env, f.uid, "market_commit", { policyVersion: 2 }, t0 + 11 * H + 1));        // the second operation started its own six-hour wait
    // third operation: refused by the rolling limit until the FIRST cycle is exactly 24 h old
    await reject("rolling_limit", () => cmd(env, f.uid, "market_commit", { policyVersion: 2 }, t0 + 24 * H - 1));
    const third = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, t0 + 24 * H, { marketRolls: () => rollsFor("normal", "normal") });
    assert.equal(third.hub.market.opportunity.number, 3);
    assert.deepEqual((await env.cycles()).map((c) => c.cycleNumber), [1, 2]);
  });

  t("pauses never count toward the two-per-24-hours limit but do start the six-hour wait", async (env) => {
    const f = await opened(env);
    const t0 = f.now;
    await play(env, { ...f, now: t0 }, "conservative", "normal");            // completed #1
    await play(env, { ...f, now: t0 + 6 * H }, "pause", "normal");           // pause
    await play(env, { ...f, now: t0 + 12 * H }, "conservative", "normal");   // completed #2
    await reject("rolling_limit", () => cmd(env, f.uid, "market_commit", { policyVersion: 2 }, t0 + 18 * H));
    await play(env, { ...f, now: t0 + 24 * H }, "pause", "weak");            // #1 aged out, so a pause fits; completed #2 still in window
    await reject("cycle_wait", () => cmd(env, f.uid, "market_commit", { policyVersion: 2 }, t0 + 24 * H + 6 * H - 1));
    assert.equal((await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, t0 + 30 * H, { marketRolls: () => rollsFor("normal", "normal") })).hub.market.opportunity.number, 5);
    assert.equal((await env.cycles()).length, 2);
  });

  // ---------------------------------------------------------------- replay protection, stale and cross-account requests
  t("stale, duplicate, wrong-version and cross-account resolutions are rejected without consuming anything", async (env) => {
    const a = await opened(env), b = await opened(env);
    const snap = await cmd(env, a.uid, "market_commit", { policyVersion: 2 }, a.now, { marketRolls: () => rollsFor("normal", "normal") });
    const n = snap.hub.market.opportunity.number;
    for (const bad of [{ opportunityNumber: n + 1, policyVersion: 2 }, { opportunityNumber: n - 1, policyVersion: 2 }, { opportunityNumber: n, policyVersion: 1 }, { opportunityNumber: String(n), policyVersion: 2 }]) {
      await reject("cycle_changed", () => cmd(env, a.uid, "market_resolve", { choiceId: "balanced", ...bad }, a.now));
    }
    await reject("cycle_changed", () => cmd(env, b.uid, "market_resolve", { choiceId: "balanced", opportunityNumber: n, policyVersion: 2 }, b.now));   // B has no commitment
    await reject("invalid_choice", () => cmd(env, a.uid, "market_resolve", { choiceId: "reckless", opportunityNumber: n, policyVersion: 2 }, a.now));
    assert.equal((await env.resolutions()).length, 0);
    const done = await cmd(env, a.uid, "market_resolve", { choiceId: "balanced", opportunityNumber: n, policyVersion: 2 }, a.now);
    await reject("cycle_changed", () => cmd(env, a.uid, "market_resolve", { choiceId: "balanced", opportunityNumber: n, policyVersion: 2 }, a.now + 1));
    assert.equal(await balanceOf(env, a.uid), done.capital.balanceG);
    assert.equal((await env.cycles()).length, 1);
    await env.assertReconciled();
  });

  t("a retried resolution returns the original receipt; reusing its request id for another choice is a conflict", async (env) => {
    const f = await opened(env);
    const snap = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now, { marketRolls: () => rollsFor("strong", "strong") });
    const input = { choiceId: "aggressive", opportunityNumber: snap.hub.market.opportunity.number, policyVersion: 2, requestId: rid("resolve") };
    const first = await cmd(env, f.uid, "market_resolve", input, f.now);
    assert.deepEqual(await cmd(env, f.uid, "market_resolve", input, f.now + 3 * H), first);
    await reject("request_id_conflict", () => cmd(env, f.uid, "market_resolve", { ...input, choiceId: "conservative" }, f.now));
    await reject("request_id_conflict", () => cmd(env, f.uid, "market_resolve", { ...input, opportunityNumber: input.opportunityNumber + 1 }, f.now));
    assert.equal((await env.cycles()).length, 1);
  });

  t("racing resolutions across connections settle exactly once", async (env) => {
    const f = await opened(env);
    const other = await env.reconnect();
    const snap = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now, { marketRolls: () => rollsFor("normal", "normal") });
    const n = snap.hub.market.opportunity.number;
    const resolve = (store, choiceId) => cmd(env, f.uid, "market_resolve", { choiceId, opportunityNumber: n, policyVersion: 2 }, f.now, { store });
    const outcomes = await Promise.allSettled([resolve(env.store, "balanced"), resolve(other, "aggressive"), resolve(env.store, "conservative"), resolve(other, "pause")]);
    assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
    assert.equal((await env.resolutions()).length, 1);
    assert.ok((await env.cycles()).length <= 1);
    await env.assertReconciled();
  });

  t("racing commits across connections create one commitment", async (env) => {
    const f = await opened(env);
    const other = await env.reconnect();
    let drawn = 0;
    const commit = (store) => cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now, { store, marketRolls: () => { drawn += 1; return rollsFor("weak", "weak"); } });
    const results = await Promise.allSettled([commit(env.store), commit(other), commit(env.store), commit(other)]);
    assert.ok(results.every((r) => r.status === "fulfilled"));
    assert.equal((await env.commitments()).length, 1);
    assert.equal(drawn, 1);
  });

  // ---------------------------------------------------------------- atomicity
  t("a failure after settlement rolls back capital, receipt and resolution; the retry sees the SAME market", async (env) => {
    const f = await opened(env);
    const rolls = rollsFor("strong", "weak");
    const snap = await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now, { marketRolls: () => rolls });
    const n = snap.hub.market.opportunity.number;
    const balance = await balanceOf(env, f.uid);
    for (const failing of ["setReceipt", "recordMilestoneEvidence", "insertOpportunityResolution", "recordCycle"]) {
      const broken = env.failing(failing);
      await assert.rejects(() => cmd(env, f.uid, "market_resolve", { choiceId: "balanced", opportunityNumber: n, policyVersion: 2 }, f.now, { store: broken }), /injected/);
      assert.equal(await balanceOf(env, f.uid), balance, `${failing}: capital restored`);
      assert.equal((await env.cycles()).length, 0); assert.equal((await env.resolutions()).length, 0);
      assert.equal((await env.milestones()).length, 1, "only the opening milestone exists");
      assert.deepEqual((await env.commitments()).map((c) => [c.number, c.market, c.forecast]), [[n, "strong", "weak"]]);
    }
    const ok = await cmd(env, f.uid, "market_resolve", { choiceId: "balanced", opportunityNumber: n, policyVersion: 2 }, f.now);
    assert.equal(ok.hub.market.history[0].market, "strong", "the committed market survived every failed attempt");
    assert.equal(ok.capital.balanceG, balance + 90);
    await env.assertReconciled();
  });

  // ---------------------------------------------------------------- milestone evidence
  t("first-profit evidence follows earlier losses, is written once, references the receipt and issues no XP", async (env) => {
    let f = await opened(env);
    await play(env, f, "balanced", "weak");                                   // loss  -54
    f = { ...f, now: f.now + 6 * H };
    await play(env, f, "balanced", "weak");                                   // loss  -54
    assert.equal((await env.milestones()).length, 1, "losses create no profit evidence");
    f = { ...f, now: f.now + 18 * H };
    const row = await play(env, f, "conservative", "normal");                 // first profit +10
    const evidence = await env.milestones();
    assert.deepEqual(evidence.map((m) => m.kind), ["v2_first_business_opened", "v2_first_positive_cashflow_cycle"]);
    assert.equal(evidence[1].cycleTransactionId, row.transactionId);
    f = { ...f, now: f.now + 6 * H };
    await play(env, f, "balanced", "strong");                                 // a later profit
    assert.equal((await env.milestones()).length, 2, "the milestone is awarded to the first profitable cycle only");
    assert.ok((await env.cycles()).every((c) => c.xp === 0));
    assert.ok((await env.telemetry()).some((e) => e.eventName === "first_operating_loss"));
    await env.assertReconciled();
  });

  // ---------------------------------------------------------------- integrity under corruption, compatibility
  t("corrupted market history fails closed and never reaches a settlement", async (env) => {
    const f = await opened(env);
    await cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now, { marketRolls: () => rollsFor("normal", "normal") });
    await env.corruptTwoOpenCommitments(f.uid);
    const before = await balanceOf(env, f.uid);
    await reject("market_review_required", () => cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now + 99 * H));
    await reject("market_review_required", () => cmd(env, f.uid, "market_resolve", { choiceId: "balanced", opportunityNumber: 1, policyVersion: 2 }, f.now));
    const snap = await cmd(env, f.uid, "snapshot", {}, f.now);
    assert.equal(snap.hub.market.gate.reviewRequired, true);
    assert.equal(snap.hub.market.opportunity, null);
    assert.equal(snap.capital.balanceG, before);
  });

  t("Origin entitlement and unlimited replays are untouched after a business exists; legacy records stay byte-identical", async (env) => {
    const legacy = env.legacy ? await (async () => { await env.legacy.seed("4300999001"); return env.legacy.fingerprint(); })() : null;
    const f = await opened(env, { balance: 1800 });
    await play(env, f, "balanced", "normal");
    const h = harness({ store: env.store, config: phaseCConfig, telegramUserId: f.uid, seed: SEED, startAt: f.now + 100 * H });
    await h.playRun(pickerForScore(1500));                                    // lower replay: zero credit
    await h.playRun(pickerForScore(2100));                                    // higher replay: only the improvement is credited
    const snap = await h.snapshot();
    assert.equal(snap.origin.personalBestScoreG, 2100);
    assert.equal(snap.origin.lifetimeCreditedG, 2100);
    assert.equal(snap.capital.balanceG, 2100 - 500 + 18);
    assert.ok(snap.hub.business, "ownership is never reset by a replay");
    assert.equal((await env.cycles()).length, 1);
    await env.assertReconciled();
    if (legacy !== null) assert.equal(await env.legacy.fingerprint(), legacy);
  });

  t("legacy v1 fixture businesses and the old operate command are unchanged by the Phase C configuration", async (env) => {
    const cfg = loadV2Config({ ...phaseCEnv });
    const f = await founder(env, { balance: 2500 });
    await reject("offer_unavailable", () => cmd(env, f.uid, "business_open", { businessTypeId: "barbershop", templateVersion: 1, choiceId: "scheduled" }, f.now, { config: cfg }));
    await reject("cycle_closed", () => cmd(env, f.uid, "operate", { choiceId: "small", cycleNumber: 1, policyVersion: 1 }, f.now, { config: cfg }));
    await reject("market_unavailable", () => cmd(env, f.uid, "market_commit", { policyVersion: 2 }, f.now));
  });
}

/** Wraps a store so one named transaction method throws, to prove atomic rollback on a real or in-memory store. */
export function failingStore(store, method) {
  return {
    get db() { return store.db; },
    transaction: (uid, fn) => store.transaction(uid, (tx) => fn(new Proxy(tx, {
      get: (target, prop) => (prop === method ? async () => { throw new Error(`injected failure in ${method}`); } : target[prop])
    })))
  };
}
