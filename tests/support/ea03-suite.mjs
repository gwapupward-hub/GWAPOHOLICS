// TEST SUPPORT (EA-03): FD-07 capacity expansion, FD-05 balance-at-resolution evidence and FD-02 supplier disclosure
// through the REAL founder service, on the in-memory twin AND real PostgreSQL with draft migrations 007 + 008.
// Test-only configuration; nothing here is reachable from a hosted entry point.
import test from "node:test";
import assert from "node:assert/strict";
import { executeFounderCommand, FounderError } from "../../server/v2/founder-service.mjs";
import { executeRecoveryCommand } from "../../server/v2/recovery-service-candidate.mjs";
import { _answersWithWrong } from "../../server/v2/recovery-assessment-candidate.mjs";
import { settleOpportunity, policy as SW } from "../../server/v2/phase-c-economics.mjs";
import { DOWNSIDE } from "../../server/v2/supplier-risk.mjs";
import { level, phaseCConfig, pickerForScore, rollsFor } from "./phase-c-suite.mjs";
import { harness } from "./origin-play.mjs";
import { seedWithRegimes } from "./phase-b-suite.mjs";
import { RECOVERY_ENV } from "./recovery-suite.mjs";

const SEED = seedWithRegimes([true, false, true, false, true]);
const H = 3_600_000, MIN = 60_000;
const OPEN = { businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" };
const UPGRADE = { choiceId: "streetwear-capacity-14", policyVersion: 1 };
export const ea03Config = Object.freeze({ ...phaseCConfig, expansion: Object.freeze({ enabled: true }) });
let counter = 0;
const rid = (p) => `${p}-${++counter}-${Math.random().toString(36).slice(2, 8)}`;
const WIN = ["aggressive", "strong", "strong"];      // scheduled: min(12, 12, capacity 10) x 29 - 180 = +110 G
const LOSS = ["aggressive", "weak", "weak"];         // scheduled: 3 x 29 - 180 = -93 G

export function defineEa03Suite(label, factory) {
  const t = (name, fn) => test(`[${label}] EA-03 ${name}`, { skip: factory.skip }, async () => { const env = await factory.create(); try { await fn(env); } finally { await env.close(); } });
  let uidCounter = 5300000000;
  const play = (env, uid, command, extra, now, opts = {}) => executeFounderCommand({ store: opts.store ?? env.founderStore, config: opts.config ?? ea03Config, telegramUserId: uid, command,
    requestId: opts.requestId ?? rid(command), now, levelProvider: level(opts.level ?? 6), ...extra });
  const rec = (env, uid, command, extra, now) => executeRecoveryCommand({ store: env.recoveryStore, env: RECOVERY_ENV, telegramUserId: uid, command, requestId: rid(command), now, ...extra });
  const code = (c) => (e) => e instanceof FounderError && e.code === c;

  async function founder(env, balance) {
    const uid = String(++uidCounter);
    const h = harness({ store: env.founderStore, config: phaseCConfig, telegramUserId: uid, seed: SEED, startAt: 1_800_000_000_000 });
    await h.playRun(pickerForScore(balance)); await h.send("enter_hub");
    let now = h.now + 1000;
    await play(env, uid, "business_open", OPEN, now, { level: 5 });
    return { uid, now: now + 1000 };
  }
  async function operate(env, uid, now, ops, opts) {
    let last;
    for (const [choiceId, market, forecast] of ops) {
      const c = await play(env, uid, "market_commit", { policyVersion: 2, marketRolls: () => rollsFor(market, forecast) }, now, opts);
      last = await play(env, uid, "market_resolve", { choiceId, opportunityNumber: c.hub.market.opportunity.number, policyVersion: 2 }, now, opts);
      now += 25 * H;
    }
    return { now, last };
  }
  const expansion = async (env, uid, now, lvl = 6) => (await play(env, uid, "snapshot", {}, now, { level: lvl })).hub.market.expansion;

  t("FD-07 healthy expansion: D5 terms, one 300 G debit, capacity 14 used by settlement, zero XP, idempotent", async (env) => {
    const f = await founder(env, 1000);                                                      // 500 G after opening
    let { now } = await operate(env, f.uid, f.now, [WIN, WIN, WIN, WIN]);
    let ex = await expansion(env, f.uid, now);
    assert.deepEqual([...ex.reasons], ["settled_cycles_required"]); assert.equal(ex.eligible, false); assert.equal(ex.capacity, 10);
    ({ now } = await operate(env, f.uid, now, [WIN]));                                       // 5 cycles, +550 G net, 1,050 G
    assert.deepEqual([...(await expansion(env, f.uid, now, 5)).reasons], ["level_required"]);
    ex = await expansion(env, f.uid, now);
    assert.equal(ex.eligible, true); assert.equal(ex.xp, 0);
    const requestId = rid("upgrade");
    const a = await play(env, f.uid, "capacity_upgrade", UPGRADE, now, { requestId });
    assert.equal(a.capital.balanceG, 750); assert.equal(a.hub.market.terms.capacity, 14);
    const replay = await play(env, f.uid, "capacity_upgrade", UPGRADE, now + 1000, { requestId });
    assert.equal(replay.capital.balanceG, 750, "a retried request replays its receipt and pays nothing");
    await assert.rejects(() => play(env, f.uid, "capacity_upgrade", UPGRADE, now + 2000), code("already_expanded"));
    // Capacity 14 is the D4 formula's capacity now: aggressive in a strong market sells all 12 units (348 - 180 = +168 G).
    const r = await operate(env, f.uid, now + 25 * H, [WIN]);
    assert.equal(r.last.hub.market.history[0].unitsSold, 12); assert.equal(r.last.capital.balanceG, 918);
    if (env.integrity) assert.equal(await env.integrity(f.uid), true, "capital identity holds: - upgrades");
  });

  t("FD-07 distressed and short-capital founders are refused with every missing condition; nothing is charged", async (env) => {
    const f = await founder(env, 750);                                                       // 250 G after opening
    let { now } = await operate(env, f.uid, f.now, [WIN, WIN, WIN, LOSS, LOSS]);              // 250 +330 -186 = 394 G, net +144
    const ex = await expansion(env, f.uid, now);
    assert.deepEqual([...ex.reasons], ["insufficient_capital"]);
    await assert.rejects(() => play(env, f.uid, "capacity_upgrade", UPGRADE, now), code("insufficient_capital"));
    ({ now } = await operate(env, f.uid, now, [LOSS, LOSS, LOSS]));                            // 394 -93 -93 -93 = 115 G: vulnerable
    const d = await expansion(env, f.uid, now);
    assert.deepEqual([...d.reasons], ["cumulative_profit_required", "financial_distress", "insufficient_capital"]);
    const snap = await play(env, f.uid, "snapshot", {}, now);
    assert.equal(snap.capital.balanceG, 115);
  });

  t("FD-07 an open (unsettled) opportunity blocks expansion; wrong terms are refused", async (env) => {
    const f = await founder(env, 1000);
    const { now } = await operate(env, f.uid, f.now, [WIN, WIN, WIN, WIN, WIN]);
    await play(env, f.uid, "market_commit", { policyVersion: 2, marketRolls: () => rollsFor("normal", "normal") }, now);
    assert.deepEqual([...(await expansion(env, f.uid, now)).reasons], ["unsettled_operation"]);
    await assert.rejects(() => play(env, f.uid, "capacity_upgrade", UPGRADE, now), code("unsettled_operation"));
    await assert.rejects(() => play(env, f.uid, "capacity_upgrade", { ...UPGRADE, policyVersion: 2 }, now), code("upgrade_unavailable"));
    await assert.rejects(() => play(env, f.uid, "capacity_upgrade", UPGRADE, now, { config: phaseCConfig }), code("expansion_unavailable"));
  });

  t("FD-07 a recovered founder (Comeback received) can expand once the same D5 terms are met", async (env) => {
    const f = await founder(env, 750);
    let { now } = await operate(env, f.uid, f.now, [LOSS, ["balanced", "weak", "weak"], ["conservative", "weak", "weak"]]);   // 250 -> 91 G
    const s = await rec(env, f.uid, "recovery_assessment_start", { kind: "comeback" }, now);
    const r = await rec(env, f.uid, "recovery_assessment_submit", { attemptId: s.assessmentId, answers: _answersWithWrong(await env.issuedAll(s.assessmentId), 0) }, now + MIN);
    assert.equal(r.passed, true);
    assert.equal((await rec(env, f.uid, "recovery_claim", { kind: "comeback", attemptId: s.assessmentId }, now + 2 * MIN)).balanceAfterG, 250);
    ({ now } = await operate(env, f.uid, now + 25 * H, [WIN, WIN, WIN]));                    // 250 + 330 = 580 G, net -159 + 330 = +171
    const ex = await expansion(env, f.uid, now);
    assert.equal(ex.eligible, true, "past recovery help is not a condition");
    const a = await play(env, f.uid, "capacity_upgrade", UPGRADE, now);
    assert.equal(a.capital.balanceG, 280);
    if (env.integrity) assert.equal(await env.integrity(f.uid), true);
  });

  t("FD-07 concurrency and interruption: racing upgrades pay once; an injected failure leaves no debit", async (env) => {
    const f = await founder(env, 1000);
    const { now } = await operate(env, f.uid, f.now, [WIN, WIN, WIN, WIN, WIN]);
    const failing = { transaction: (uid, fn) => env.founderStore.transaction(uid, (tx) => fn(new Proxy(tx, { get: (x, p) => (p === "recordUpgrade" ? async () => { throw new Error("injected failure in recordUpgrade"); } : x[p]) }))) };
    await assert.rejects(() => play(env, f.uid, "capacity_upgrade", UPGRADE, now, { store: failing }), /injected failure/);
    assert.equal((await play(env, f.uid, "snapshot", {}, now)).capital.balanceG, 1050, "rolled back: no debit, no receipt");
    const results = await Promise.allSettled([1, 2, 3].map((i) => play(env, f.uid, "capacity_upgrade", UPGRADE, now + i, { store: env.racingStore?.() ?? env.founderStore })));
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal((await play(env, f.uid, "snapshot", {}, now + 10)).capital.balanceG, 750);
  });

  t("FD-05 every resolution records the authoritative balance it was made with; the indicator uses it", async (env) => {
    const f = await founder(env, 750);
    const { now } = await operate(env, f.uid, f.now, [LOSS, ["pause", "normal", "normal"]]);
    const decisions = await env.recoveryStore.transaction(f.uid, async (tx) => tx.listRecentDecisions((await tx.findFounder()).founderId, 0));
    assert.deepEqual(decisions.map((d) => [d.choice, d.balanceG]), [["aggressive", 250], ["pause", 157]]);
    const st = await rec(env, f.uid, "recovery_status", {}, now);
    assert.equal(st.disciplineBasis, "balance_at_resolution");
    // The store/database guard refuses a forged balance even when the service is bypassed (memory twin and draft 008 trigger).
    const c = await play(env, f.uid, "market_commit", { policyVersion: 2, marketRolls: () => rollsFor("normal", "normal") }, now);
    const number = c.hub.market.opportunity.number;
    await assert.rejects(() => env.founderStore.transaction(f.uid, async (tx) => {
      const { founderId } = await tx.findFounder(), business = await tx.getBusiness(founderId);
      await tx.insertOpportunityResolution({ founderId, businessId: business.businessId, number, version: 2, kind: "paused", choiceId: "pause",
        operatingTransactionId: null, resolvedAt: now, nextAt: now + 6 * H, balanceAtResolutionG: 999 });
    }), /v2_resolution_balance_match|does not match/);
  });

  t("FD-02 disclosure equals the engine's weak-market settlement and reveals no other market row", async () => {
    for (const { supplier, plans } of DOWNSIDE) for (const p of plans) {
      const o = settleOpportunity({ founderId: "x", businessId: "y", businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, supplier, capacity: SW.capacity,
        balanceG: 10_000, gate: { lastNumber: 0, lastResolvedAt: null, lastOperatedAts: [] }, number: 1, version: SW.version, choiceId: p.choiceId, now: 0,
        commitment: { founderId: "x", businessId: "y", number: 1, version: SW.version, committedAt: 0, market: "weak", forecast: "weak" } });
      assert.deepEqual([o.unitsSold, o.netG], [p.weakUnitsSold, p.weakNetG]);
      assert.equal(SW.strategies[p.choiceId][supplier][0], p.weakUnitsSold, "the weak row only");
    }
    const text = JSON.stringify(DOWNSIDE);
    for (const k of ["normal", "strong", "demand"]) assert.equal(text.includes(k), false);
  });
}
