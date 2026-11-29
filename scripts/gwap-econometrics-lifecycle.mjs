#!/usr/bin/env node
// GwapEconometrics G2 — founder lifecycle simulation: Origin → graduation → business entry → operations → first profit →
// financial distress → recovery → growth. Offline, synthetic, read-only.
//
// IMPLEMENTED policy (product code) and EXPERIMENTAL scenario assumptions are kept apart in every result:
//   implemented: Origin scoring and improvement-only credit (2,500 G ceiling), Level 5 at 775 XP, 750 G entry and 500 G
//                setup, the Phase C market engine, the 100 G risk floor, free pause, six-hour wait, two per rolling 24 h,
//                XP awards 75/400/200/100, Origin replays remain available to business owners.
//   EXPERIMENTAL (OC-A-001 D7 and OC-D-002 Sponsored terms, NOT implemented, NOT active): Comeback top-up to 250 G when
//                cash < 100 G, at most two lifetime grants and 500 G cumulative, seven-day cooldown; Sponsored claims
//                after grants are exhausted, < 100 G, one per rolling 24 h, 20/10/5 G ceilings for the 1st/2nd/3rd claim
//                in a rolling 7 days, at most 35 G per rolling 7 days, 0 XP. The assessment that gates both is NOT
//                specified: it is modelled as an independent pass with probability `assessPass`, and a passed Sponsored
//                claim pays its full ceiling (an upper bound, because the performance curve is not pinned).
//   Story Mode is approved policy but has no engine in this repository; it is not modelled and awards nothing.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { policy as SW, gateStatus, commitOpportunity, publicOpportunity, settleOpportunity, openingDecision, milestoneIntent } from "../server/v2/phase-c-economics.mjs";
import { levelFromXp } from "../server/v2-xp-policy.mjs";
import { rollsFor, STRATEGIES } from "./simulate-phase-c-business.mjs";
import { G1_STRATEGIES, unit } from "./gwap-econometrics-g1.mjs";
import { originRun, xorshift32 } from "./gwap-econometrics-origin.mjs";

const HOUR = 3_600_000, DAY = 24 * HOUR, T0 = 1_800_000_000_000, ACTION_MS = 60_000, MAX_OPPORTUNITIES = 1000;
const ORIGIN_CAP = 2500;
const SPONSORED = Object.freeze({ ceilings: [20, 10, 5], weeklyCapG: 35, windowMs: 7 * DAY, spacingMs: DAY });
const COMEBACK = Object.freeze({ topUpToG: 250, maxGrants: 2, cumulativeCapG: 500, cooldownMs: 7 * DAY });
const strategyFn = (s) => { const v = G1_STRATEGIES[s] ?? s; return typeof v === "string" ? STRATEGIES[v] : v; };
const founderSeed = (seed, founder) => (Math.floor(unit(seed, founder, 0, 91) * 4294967295) | 1) >>> 0;

/**
 * The operations loop, identical to runFounderPure (same engine calls, same paired dice, same cadence) plus a hook that
 * may inject capital while the founder cannot operate. With no hook it reproduces runFounderPure exactly (tested).
 */
export function operate({ seed, founder, supplier, strategy, regime = "baseline", days, balance, onDistress }) {
  const decide = strategyFn(strategy);
  let now = T0, state = { lastNumber: 0, lastResolvedAt: null, lastOperatedAts: [] }, pausesInRow = 0;
  const end = T0 + days * DAY;
  const m = { operated: 0, paused: 0, costG: 0, revenueG: 0, firstProfitAt: null, everBelow100: balance < 100, minBalance: balance };
  for (let n = 0; n < MAX_OPPORTUNITIES; n++) {
    let status = gateStatus(state, now);
    if (!status.open) { now = status.availableAt; status = gateStatus(state, now); }
    if (now >= end) break;
    if (balance < SW.minimumRiskBalanceG && onDistress) balance += onDistress({ now, balance });
    const [marketRoll, forecastRoll] = rollsFor(seed, founder, state.lastNumber + 1, regime);
    const commitment = commitOpportunity({ founderId: "f", businessId: "b", gate: state, existing: null, now, marketRoll, forecastRoll });
    const choiceId = decide({ balance, forecast: publicOpportunity(commitment).forecast, supplier, pausesInRow, seed, founder, opportunity: commitment.number });
    const outcome = settleOpportunity({ founderId: "f", businessId: "b", businessTypeId: SW.businessTypeId, templateVersion: SW.templateVersion, supplier, capacity: SW.capacity,
      balanceG: balance, gate: state, commitment, number: commitment.number, version: SW.version, choiceId, now });
    state = { lastNumber: outcome.number, lastResolvedAt: outcome.at, lastOperatedAts: outcome.kind === "operated" ? [outcome.at, ...state.lastOperatedAts].slice(0, 2) : state.lastOperatedAts };
    if (outcome.kind === "paused") { m.paused++; pausesInRow++; } else {
      pausesInRow = 0; m.operated++; m.costG += outcome.costG; m.revenueG += outcome.revenueG;
      if (milestoneIntent({ founderId: "f", businessId: "b", kind: "v2_first_positive_cashflow_cycle", sourceId: "s", netG: outcome.netG, priorProfitable: m.firstProfitAt !== null })) m.firstProfitAt = outcome.at;
    }
    balance = outcome.balanceAfterG;
    m.minBalance = Math.min(m.minBalance, balance); m.everBelow100 ||= balance < 100;
    now = outcome.at + ACTION_MS;
  }
  return { ...m, endBalance: balance };
}

/** One founder through the whole lifecycle. `start` optionally injects a state (e.g. an owner at 50 G with Origin exhausted). */
export function founderLifecycle(sc, seed, founder) {
  const rng = xorshift32(founderSeed(seed, founder));
  const r = { graduated: true, startCapitalG: 0, eligibleAtFirstGraduation: false, preEntryReplays: 0, opened: false, owner: false,
    originCreditG: 0, comebackG: 0, comebackGrants: 0, sponsoredG: 0, sponsoredClaims: 0, distressReplayCreditG: 0, distressReplays: 0, assessmentFailures: 0,
    capitalAfterOpeningG: null, distressEpisodes: 0, recoveredEpisodes: 0, hoursToFirstRecovery: null, repeatDistressWithin7d: 0, stuckAtHorizon: false, endCapitalG: 0, xp: 775, firstProfit: false,
    setupSinkG: 0, operatingCostG: 0, revenueG: 0 };
  let best, capital;
  const replay = (skill) => { const s = originRun(rng)[skill]; const credit = Math.max(0, Math.min(s, ORIGIN_CAP) - best); best += credit; return credit; };
  // Grants already used in an injected start state are history, not issuance in this run: they count toward the limits only.
  let priorGrants = 0, priorGrantedG = 0;
  if (sc.start) {
    best = sc.start.originBestG; capital = sc.start.capitalG; r.owner = r.opened = Boolean(sc.start.owner);
    priorGrants = sc.start.comebackGrants ?? 0; priorGrantedG = sc.start.comebackG ?? 0; if (r.owner) r.xp = 975;
    r.eligibleAtFirstGraduation = !r.owner && capital >= SW.entryCapitalG;
  } else {
    best = 0; capital = replay(sc.originSkill); r.originCreditG = capital;
    r.eligibleAtFirstGraduation = capital >= SW.entryCapitalG;
  }
  if (!r.owner) while (capital < SW.entryCapitalG && r.preEntryReplays < sc.patience) { const c = replay(sc.replaySkill); capital += c; r.originCreditG += c; r.preEntryReplays++; }
  const grantsUsed = () => priorGrants + r.comebackGrants, grantedG = () => priorGrantedG + r.comebackG;
  r.startCapitalG = capital;
  const recovery = sc.recovery ?? "none", assessPass = sc.assessPass ?? 0.8;
  if (!r.owner) {
    // A non-owner below 100 G may (experimentally) receive a Comeback top-up; it still cannot open below 750 G.
    if (capital < 100 && recovery !== "none" && unit(seed, founder, 1, 33) < assessPass) { const g = COMEBACK.topUpToG - capital; capital += g; r.comebackG += g; r.comebackGrants++; }
    if (capital >= SW.entryCapitalG) {
      const opening = openingDecision({ graduated: true, level: levelFromXp(775), balanceG: capital, existingBusiness: false, supplier: sc.supplier });
      capital = opening.balanceAfterG; r.setupSinkG = SW.setupCostG; r.opened = r.owner = true; r.xp = 975;
    }
  }
  if (!r.owner) { r.endCapitalG = capital; return r; }
  r.capitalAfterOpeningG = capital;
  let lastComebackAt = -Infinity, lastSponsoredAt = -Infinity, sponsoredLog = [], nextReplayAt = -Infinity, distressSince = null, lastRecoveredAt = -Infinity, attempt = 0;
  const onDistress = ({ now, balance }) => {
    if (distressSince === null) { distressSince = now; r.distressEpisodes++; if (now - lastRecoveredAt < 7 * DAY) r.repeatDistressWithin7d++; }
    let added = 0;
    // implemented: an Origin replay (improvement-only credit), at most one per day while distressed
    if (sc.distressReplays && best < ORIGIN_CAP && now >= nextReplayAt) { const c = replay(sc.replaySkill); added += c; r.distressReplayCreditG += c; r.distressReplays++; nextReplayAt = now + DAY; }
    const pass = () => unit(seed, founder, 1000 + attempt++, 34) < assessPass;
    if (balance + added < 100 && recovery !== "none" && grantsUsed() < COMEBACK.maxGrants && grantedG() < COMEBACK.cumulativeCapG && now >= lastComebackAt + COMEBACK.cooldownMs) {
      if (pass()) { const g = Math.min(COMEBACK.topUpToG - (balance + added), COMEBACK.cumulativeCapG - grantedG()); added += g; r.comebackG += g; r.comebackGrants++; lastComebackAt = now; }
      else { r.assessmentFailures++; lastComebackAt = now - COMEBACK.cooldownMs + DAY; }   // retry tomorrow
    }
    const exhausted = grantsUsed() >= COMEBACK.maxGrants || grantedG() >= COMEBACK.cumulativeCapG;
    if (balance + added < 100 && recovery === "comeback+sponsored" && exhausted && now >= lastSponsoredAt + SPONSORED.spacingMs) {
      sponsoredLog = sponsoredLog.filter((x) => x.at > now - SPONSORED.windowMs);
      const k = sponsoredLog.length, ceiling = SPONSORED.ceilings[k] ?? 0, used = sponsoredLog.reduce((s, x) => s + x.g, 0);
      const g = Math.min(ceiling, SPONSORED.weeklyCapG - used);
      if (g > 0) {
        lastSponsoredAt = now;
        if (pass()) { added += g; r.sponsoredG += g; r.sponsoredClaims++; sponsoredLog.push({ at: now, g }); } else r.assessmentFailures++;
      }
    }
    if (balance + added >= 100) { r.recoveredEpisodes++; if (r.hoursToFirstRecovery === null) r.hoursToFirstRecovery = (now - distressSince) / HOUR; distressSince = null; lastRecoveredAt = now; }
    return added;
  };
  const o = operate({ seed, founder, supplier: sc.supplier, strategy: sc.strategy, regime: sc.regime, days: sc.days, balance: capital, onDistress });
  r.operatingCostG = o.costG; r.revenueG = o.revenueG; r.firstProfit = o.firstProfitAt !== null; if (r.firstProfit) r.xp = 1075;
  r.endCapitalG = o.endBalance; r.stuckAtHorizon = o.endBalance < 100;
  if (o.everBelow100 && r.distressEpisodes === 0) r.distressEpisodes = 1;   // fell below 100 G after its last opportunity
  return r;
}

const q = (s, p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
export function runScenario(sc, { founders, seed }) {
  const rows = Array.from({ length: founders }, (_, f) => founderLifecycle(sc, seed, f));
  const n = rows.length, count = (fn) => rows.filter(fn).length, sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  const end = rows.map((r) => r.endCapitalG).sort((a, b) => a - b);
  const owners = rows.filter((r) => r.owner), rec = rows.map((r) => r.hoursToFirstRecovery).filter((h) => h !== null).sort((a, b) => a - b);
  const levels = {}; for (const r of rows) levels[levelFromXp(r.xp)] = (levels[levelFromXp(r.xp)] ?? 0) + 1;
  return {
    scenario: sc.name, description: sc.description, inputs: { ...sc, name: undefined, description: undefined }, founders: n,
    funnel: { graduated: n, eligibleAtFirstGraduation: count((r) => r.eligibleAtFirstGraduation), opened: count((r) => r.opened), firstProfitLevel6: count((r) => r.firstProfit),
      level5WithoutBusiness: count((r) => !r.owner), level5BelowEntryAtHorizon: count((r) => !r.owner && r.endCapitalG < SW.entryCapitalG) },
    distress: { ownersEverBelow100: count((r) => r.owner && (r.distressEpisodes > 0)), episodes: sum("distressEpisodes"), recovered: sum("recoveredEpisodes"),
      medianHoursToFirstRecovery: rec.length ? q(rec, 0.5) : null, repeatWithin7DaysOfRecovery: sum("repeatDistressWithin7d"), ownersBelow100AtHorizon: count((r) => r.owner && r.stuckAtHorizon) },
    recoveryUse: { comebackGrants: sum("comebackGrants"), comebackG: sum("comebackG"), sponsoredClaims: sum("sponsoredClaims"), sponsoredG: sum("sponsoredG"),
      distressOriginReplays: sum("distressReplays"), distressOriginCreditG: sum("distressReplayCreditG"), assessmentFailures: sum("assessmentFailures") },
    issuanceG: { originCredits: sum("originCreditG") + sum("distressReplayCreditG"), operatingRevenue: sum("revenueG"), comebackExperimental: sum("comebackG"), sponsoredExperimental: sum("sponsoredG") },
    sinksG: { setup: sum("setupSinkG"), operatingCost: sum("operatingCostG") },
    capitalAtHorizon: { p10: q(end, 0.1), median: q(end, 0.5), p90: q(end, 0.9), mean: +(end.reduce((a, b) => a + b, 0) / n).toFixed(2), zero: end.filter((x) => x === 0).length },
    growth: { ownersEndingAboveCapitalAfterOpening: owners.filter((r) => r.endCapitalG > r.capitalAfterOpeningG).length, owners: owners.length },
    levelsAtHorizon: levels
  };
}

const base = { originSkill: "median", replaySkill: "median", patience: 3, supplier: "scheduled", strategy: "adaptive", regime: "baseline", days: 60, recovery: "none", distressReplays: true, assessPass: 0.8 };
const exhaustedOwner = { owner: true, capitalG: 50, originBestG: 2500 };
export const SCENARIOS = [
  { ...base, name: "baseline-origin-to-profit", description: "Median Origin play, three replays if below entry, scheduled supplier, adaptive plans. Implemented policy only." },
  { ...base, name: "novice", originSkill: "random", replaySkill: "random", strategy: "novice", description: "Uniformly random Origin paths and business decisions. Implemented policy only." },
  { ...base, name: "collapse-graduates", originSkill: "worst", replaySkill: "random", strategy: "conservative", description: "First run collapses to 0 G; replays are random. Implemented policy only." },
  { ...base, name: "low-capital-plateau", originSkill: "worst", replaySkill: "worst", patience: 10, description: "Never improves on 0 G. Implemented policy only: cannot reach entry." },
  { ...base, name: "low-capital-plateau+comeback", originSkill: "worst", replaySkill: "worst", patience: 10, recovery: "comeback", description: "As above with the EXPERIMENTAL Comeback top-up: 250 G, still below 750 G entry." },
  { ...base, name: "flexible-adaptive-novice-origin", originSkill: "random", replaySkill: "random", supplier: "flexible", description: "Random Origin capital, flexible supplier, adaptive plans. Implemented policy only." },
  { ...base, name: "repeated-losses-recession", supplier: "flexible", strategy: "aggressive", regime: "recession", description: "Recession stress (weak 50%) with aggressive flexible plans. Implemented policy only." },
  { ...base, name: "repeated-losses-recession+recovery", supplier: "flexible", strategy: "aggressive", regime: "recession", recovery: "comeback+sponsored", description: "As above with EXPERIMENTAL Comeback and Sponsored." },
  { ...base, name: "owner-below-100-origin-exhausted", start: exhaustedOwner, description: "Owner at 50 G, Origin best 2,500 (nothing left to earn). Implemented policy only." },
  { ...base, name: "owner-below-100-origin-exhausted+comeback", start: exhaustedOwner, recovery: "comeback", description: "As above with the EXPERIMENTAL Comeback." },
  { ...base, name: "owner-below-100-grants-exhausted+sponsored", start: { ...exhaustedOwner, comebackGrants: 2, comebackG: 500 }, recovery: "comeback+sponsored", description: "Origin and both grants exhausted; EXPERIMENTAL Sponsored only." },
  ...[0.5, 1].map((p) => ({ ...base, name: `owner-below-100-grants-exhausted+sponsored@assess${p}`, start: { ...exhaustedOwner, comebackGrants: 2, comebackG: 500 }, recovery: "comeback+sponsored", assessPass: p, description: `Sweep: assessment pass probability ${p}.` })),
  { ...base, name: "manufactured-distress+recovery", start: { owner: true, capitalG: 2000, originBestG: 2500 }, strategy: "adversarial-distress-seeking", recovery: "comeback+sponsored", assessPass: 1, description: "ADVERSARIAL: deliberately loses into weak forecasts to farm EXPERIMENTAL recovery (assessment always passed: worst case)." },
  { ...base, name: "non-owner-400G-random-replays", start: { owner: false, capitalG: 400, originBestG: 400 }, replaySkill: "random", patience: 3, description: "A 100-749 G non-owner. Capital = Origin best by the capital identity, so Origin always has headroom." },
  ...[0, 1, 10].map((k) => ({ ...base, name: `novice-patience-${k}`, originSkill: "random", replaySkill: "random", patience: k, strategy: "novice", description: `Sweep: ${k} pre-entry replays.` }))
];

export function runG2({ founders = 10000, seed = 20261129 } = {}) {
  const started = Date.now();
  const scenarios = SCENARIOS.map((sc) => runScenario(sc, { founders, seed }));
  const results = { kind: "synthetic-model-output-not-player-telemetry", parameters: { foundersPerScenario: founders, seed, horizonDays: 60 },
    implementedPolicy: "Origin, graduation XP, 750 G entry, Phase C market engine, 100 G floor, Origin replays for owners.",
    experimentalAssumptions: { comeback: COMEBACK, sponsored: SPONSORED, assessment: "independent pass with probability assessPass; a passed Sponsored claim pays its full ceiling (upper bound)", activation: "NONE: these mechanics do not exist in product code" },
    notModelled: ["Story Mode (no engine exists)", "Educational side activities (not built)", "a second business or closing a business (not allowed in v2.1)"],
    scenarios };
  return { ...results, runHash: createHash("sha256").update(JSON.stringify(results)).digest("hex"), runtimeSeconds: Math.round((Date.now() - started) / 1000) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), get = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const out = runG2({ founders: Number(get("--founders", 10000)), seed: Number(get("--seed", 20261129)) });
  const file = get("--out", null);
  if (file) writeFileSync(file, JSON.stringify(out, null, 2) + "\n"); else console.log(JSON.stringify(out, null, 2));
}
