import { createHash, randomInt, randomUUID } from "node:crypto";
import { FounderError, applyChoice, finishQuest, generateRunSeed, isChainComplete, startQuest } from "./origin-engine.mjs";
import { computeCredit, scoreBand, scoreRun, questScoreBand, policyForStoredRun } from "./origin-policy.mjs";
import { assertOriginEntitlement, REGIME_POLICY_VERSION } from "./origin-regime-policy.mjs";
import { buildFounderSnapshot, buildNotEnrolledSnapshot } from "./hub-view.mjs";
import { buildTelemetryEvent, utcDay } from "./telemetry-contract.mjs";
import { buildReputationEvent } from "./reputation-contract.mjs";
import { classifyCapital, entryCapitalThresholdG, SUPPLIER_DECISION } from "./business-templates.mjs";
import { GOAL_LADDER_VERSION, GOAL_DEFINITIONS } from "./goals.mjs";

import { operatingPolicyFor, settleCycle } from "./operations.mjs";
import { policy as SW, openingDecision, opportunityGate, commitOpportunity, settleOpportunity, milestoneIntent } from "./phase-c-economics.mjs";
import { gateInput } from "./market-view.mjs";
import { planAward, validateJournal, progressionView, journalLevelProvider } from "./phase-d-xp.mjs";
import { expansionPolicy, expansionDecision, capacityOf } from "./expansion.mjs";

export { FounderError };

/**
 * Server-authoritative Founder / Origin command service (Sprint 1).
 *
 * The client may send only: command, requestId, caseId, choiceId. It can never
 * send a score, a run id, a founder id, a balance or an event. Identity comes
 * from the verified session; every score is recomputed here from the stored
 * decisions and the server-issued seed.
 *
 * Store contract: store.transaction(telegramUserId, fn) must serialize all work
 * for that Telegram identity (per-player lock) and commit/rollback atomically.
 */
export const SESSION_GAP_MS = 30 * 60 * 1000;
const PRESENCE_WRITE_INTERVAL_MS = 60 * 1000;
export const COMMANDS = Object.freeze(["snapshot", "origin_start_run", "origin_start_quest", "origin_choose", "enter_hub", "business_open", "operate", "reinvest", "market_commit", "market_resolve", "capacity_upgrade"]);

function requireIdentity(userId) {
  if (!/^[1-9][0-9]{0,18}$/.test(String(userId || ""))) throw new FounderError("identity_required", "Valid Telegram identity required", 401);
  return String(userId);
}
function requireId(value, name, max = 96) {
  if (typeof value !== "string" || !value.length || value.length > max || !/^[a-zA-Z0-9_-]+$/.test(value)) {
    throw new FounderError("invalid_request", "Invalid " + name, 400);
  }
  return value;
}

async function emit(ctx, name, { sourceId = null, properties, dedupeParts = [] }) {
  if (!ctx.config.analyticsKey) return false; // privacy fail-closed: no key, no analytics
  const f = ctx.founder;
  const event = buildTelemetryEvent({
    name, eventId: randomUUID(), founderId: f.founderId, secret: ctx.config.analyticsKey,
    occurredAt: ctx.now, cohortDay: utcDay(f.createdAt), cohortKind: f.cohortKind, sourceId, properties, dedupeParts
  });
  return ctx.tx.addTelemetryEvent(event);
}

async function recordPresence(ctx) {
  const f = ctx.founder;
  const gap = ctx.now - f.lastSeenAt;
  if (f.sessionOrdinal === 0 || gap >= SESSION_GAP_MS) {
    const ordinal = f.sessionOrdinal + 1;
    await ctx.tx.touchFounder({ founderId: f.founderId, sessionOrdinal: ordinal, lastSeenAt: ctx.now, now: ctx.now });
    f.sessionOrdinal = ordinal;
    f.lastSeenAt = ctx.now;
    await emit(ctx, "session_started", {
      properties: { sessionOrdinal: ordinal }, dedupeParts: [ordinal]
    });
  } else if (gap >= PRESENCE_WRITE_INTERVAL_MS) {
    await ctx.tx.touchFounder({ founderId: f.founderId, sessionOrdinal: f.sessionOrdinal, lastSeenAt: ctx.now, now: ctx.now });
    f.lastSeenAt = ctx.now;
  }
}

async function loadBundle(ctx) {
  const { tx, founder } = ctx;
  const qualification = await tx.getQualification(founder.founderId);
  const capital = await tx.getCapital(founder.founderId);
  const latest = await tx.getLatestRun(founder.founderId);
  const settlements = await tx.listSettlements(founder.founderId, 10);
  const business = ctx.config.businessSchemaEnabled && founder.enteredV2At ? await tx.getBusiness(founder.founderId) : null;
  const streetwear = isStreetwear(business);
  // The legacy operations journal and the Streetwear market never share a panel.
  const operations = business && !streetwear && ctx.config.operationsSchemaEnabled ? await tx.getOperations(founder.founderId) : null;
  let market = null;
  if (ctx.config.phaseC?.enabled && founder.enteredV2At) {
    market = { now: ctx.now, state: null, history: [], levelMet: null };
    if (streetwear) {
      market.state = await tx.getMarketState(founder.founderId, business.businessId);
      market.history = await tx.listOpportunityHistory(founder.founderId, business.businessId, 10);
      market.capacity = SW.capacity;
      if (ctx.config.expansion?.enabled) {
        try { market.expansion = await expansionFacts(ctx, market.state); market.capacity = market.expansion.capacity; }
        catch { market.expansion = { reviewRequired: true }; }
      }
    } else if (!business) market.levelMet = await readLevel(ctx).then((level) => (level === null ? null : level >= SW.minimumLevel));
  }
  return { founder, qualification, capital, latest, settlements, business, operations, market, progression: await readProgression(ctx) };
}

/**
 * OC-A-001 D6. The journal is the only XP of record. Every read is validated, so a missing, corrupt or inconsistent
 * journal never produces a level or a number: the view says it is unavailable and every dependent gate fails closed.
 */
async function readProgression(ctx) {
  if (!ctx.config.phaseD?.enabled) return null;
  try { return progressionView(ctx.founder.founderId, await ctx.tx.listXpAwards(ctx.founder.founderId)); }
  catch { return { unavailable: true }; }
}

const XP_HISTORY_GAPS = new Set(["quests_required", "graduation_required", "business_required"]);
const xpReviewRequired = () => new FounderError("xp_review_required", "Progression requires review", 409);

/**
 * Pays one approved award for one verified event, inside the founder transaction that settles the event itself.
 * The source is re-read from canonical, founder-owned records (never from request data). A replay is not an error and
 * pays nothing; an event whose earlier history predates the journal pays nothing and is only reported
 * (v2_xp_pending_entitlements); a corrupt journal or a source that does not verify fails the whole command closed.
 * There is no public award command: this function is reachable only from the settlement paths below.
 */
async function awardXp(ctx, { kind, questId = null, sourceId }) {
  if (!ctx.config.phaseD?.enabled) return;
  const { tx, founder, now } = ctx;
  const evidence = await tx.getXpEvidence(founder.founderId, { kind, questId, sourceId });
  if (!evidence) throw xpReviewRequired();
  if (!evidence.first) return;
  const rows = await tx.listXpAwards(founder.founderId);
  try { validateJournal(founder.founderId, rows); } catch { throw xpReviewRequired(); }
  let plan;
  try { plan = planAward({ founderId: founder.founderId, rows, evidence: { ...evidence, questId }, now }); }
  catch (error) { if (XP_HISTORY_GAPS.has(error?.code)) return; throw xpReviewRequired(); }
  if (plan.receipt) await tx.insertXpAward(plan.receipt);
}

const isStreetwear = (business) => Boolean(business && business.businessTypeId === SW.businessTypeId && business.version === SW.templateVersion);

/** The authoritative level comes from a server-owned provider (Phase D). Missing, throwing or non-integer = unknown. */
async function readLevel(ctx) {
  if (typeof ctx.levelProvider !== "function") return null;
  try {
    const level = await ctx.levelProvider({ tx: ctx.tx, founderId: ctx.founder.founderId, now: ctx.now });
    return Number.isSafeInteger(level) ? level : null;
  } catch { return null; }
}

const PHASE_C_ERRORS = Object.freeze({
  origin_required: ["not_graduated", "Complete all five Origin quests first", 409],
  level_required: ["level_required", "Reach the required founder level first", 409],
  already_open_or_unknown: ["already_open", "Your first business is already open", 409],
  insufficient_capital: ["insufficient_capital", "Insufficient capital for this action", 409],
  invalid_supplier: ["invalid_supplier_choice", "Choose a supplier schedule", 400],
  cycle_wait: ["cycle_wait", "The next opportunity is not open yet", 409],
  rolling_limit: ["rolling_limit", "Two operations are already complete in the last 24 hours", 409],
  cycle_changed: ["cycle_changed", "This opportunity has changed. Review the latest one", 409],
  invalid_choice: ["invalid_choice", "That decision is not available", 409],
  business_terms_mismatch: ["market_unavailable", "Market operations are unavailable", 409],
  invalid_server_time: ["invalid_request", "Invalid server time", 400],
  invalid_history: ["market_review_required", "Market history requires review", 409],
  history_unavailable: ["market_review_required", "Market history requires review", 409],
  invalid_commitment: ["market_review_required", "Market history requires review", 409],
  invalid_capital: ["market_review_required", "Market history requires review", 409],
  invalid_server_entropy: ["market_review_required", "Market history requires review", 409]
});
/** Pure-domain rejections become typed, client-safe errors; anything unexpected stays an internal error. */
function phaseCError(error) {
  if (error instanceof FounderError) return error;
  const row = Object.hasOwn(PHASE_C_ERRORS, error?.code) ? PHASE_C_ERRORS[error.code] : null;
  return row ? new FounderError(row[0], row[1], row[2]) : error;
}

function capitalStatusOf(config, balanceG) {
  return classifyCapital(balanceG, entryCapitalThresholdG({ showIllustrativeEconomics: config.showIllustrativeEconomics }));
}

async function snapshotOf(ctx, { impression = false } = {}) {
  const bundle = await loadBundle(ctx);
  if (impression && ctx.founder.enteredV2At && bundle.qualification.graduatedAt) {
    await emit(ctx, "founder_goal_viewed", {
      properties: { goalsVersion: GOAL_LADDER_VERSION, goalCount: GOAL_DEFINITIONS.length, basis: "server_snapshot" },
      dedupeParts: [ctx.founder.sessionOrdinal, GOAL_LADDER_VERSION]
    });
  }
  return buildFounderSnapshot({ config: ctx.config, bundle });
}

async function enroll(ctx) {
  const cohortKind = (await ctx.tx.hasLegacyV1Player()) ? "legacy_v1" : "new";
  const founder = await ctx.tx.createFounder({ founderId: randomUUID(), cohortKind, now: ctx.now });
  ctx.founder = founder;
  await emit(ctx, "founder_first_login", { properties: { cohortKind }, dedupeParts: [] });
  await emit(ctx, "session_started", {
    properties: { sessionOrdinal: founder.sessionOrdinal }, dedupeParts: [founder.sessionOrdinal]
  });
}

async function startRun(ctx, newSeed) {
  if (!ctx.founder) await enroll(ctx);
  else await recordPresence(ctx);
  const open = await ctx.tx.getOpenRun(ctx.founder.founderId);
  if (open) throw new FounderError("run_already_open", "Finish your current Origin run first", 409);
  await ctx.tx.createRun({
    founderId: ctx.founder.founderId, originRunId: randomUUID(), policyVersion: ctx.config.policy.version,
    seed: newSeed(), now: ctx.now
  });
}

async function requireOpenRun(ctx) {
  const run = await ctx.tx.getOpenRun(ctx.founder.founderId);
  if (!run) throw new FounderError("no_open_run", "Start an Origin run first", 409);
  if (!policyForStoredRun(ctx.config.policy, run.policyVersion)) throw new FounderError("policy_changed", "This run belongs to a different scoring policy", 409);
  return run;
}

async function startQuestCommand(ctx, caseId) {
  requireId(caseId, "caseId", 60);
  await recordPresence(ctx);
  const run = await requireOpenRun(ctx);
  const results = await ctx.tx.getRunResults({ founderId: ctx.founder.founderId, originRunId: run.originRunId });
  const draft = startQuest({ policy: policyForStoredRun(ctx.config.policy, run.policyVersion), results, draft: run.draft, caseId });
  await ctx.tx.setDraft({ founderId: ctx.founder.founderId, originRunId: run.originRunId, draft });
}

async function chooseCommand(ctx, caseId, choiceId) {
  requireId(caseId, "caseId", 60);
  requireId(choiceId, "choiceId", 60);
  await recordPresence(ctx);
  const { config, tx } = ctx;
  const run = await requireOpenRun(ctx);
  const policy = policyForStoredRun(config.policy, run.policyVersion);
  if (!run.draft) throw new FounderError("quest_not_started", "Start this scenario first", 409);
  const draft = applyChoice({ policy, draft: run.draft, caseId, choiceId });
  if (!isChainComplete(policy, draft)) {
    await tx.setDraft({ founderId: ctx.founder.founderId, originRunId: run.originRunId, draft });
    return;
  }

  // The quest is complete: score it on the server, then (if it is the fifth)
  // finalize the run and settle capital in this same transaction.
  const done = finishQuest({ policy, seed: run.seed, caseId, path: draft.path });
  await tx.insertQuestResult({ originRunId: run.originRunId, founderId: ctx.founder.founderId, ...done, completedAt: ctx.now });
  await awardXp(ctx, { kind: "v1_quest_first_completion", questId: caseId, sourceId: run.originRunId });
  await tx.setDraft({ founderId: ctx.founder.founderId, originRunId: run.originRunId, draft: null });
  const results = await tx.getRunResults({ founderId: ctx.founder.founderId, originRunId: run.originRunId });
  await emit(ctx, "origin_quest_completed", {
    sourceId: run.originRunId,
    properties: {
      questId: caseId, runNumber: run.runNumber, questOrder: results.length, scoreBand: questScoreBand(policy, done.questScoreG)
    },
    dedupeParts: [caseId]
  });
  if (results.length < policy.questIds.length) return;
  await settleFinalizedRun(ctx, run, results);
}

/** Single-transaction finalization + settlement. Called exactly once per run. */
async function settleFinalizedRun(ctx, run, results) {
  const { tx, config, founder, now } = ctx;
  const policy = policyForStoredRun(config.policy, run.policyVersion);
  if (!policy) throw new FounderError("policy_changed", "Origin policy unavailable", 409);
  const questScores = Object.fromEntries(results.map((r) => [r.caseId, r.questScoreG]));
  const verifiedScoreG = scoreRun(policy, questScores);
  const qualification = await tx.getQualification(founder.founderId);
  if (config.policy.version === REGIME_POLICY_VERSION) {
    try { assertOriginEntitlement(qualification); } catch { throw new FounderError("origin_reconciliation_required", "Origin credit history requires review", 409); }
  }
  const credit = computeCredit(policy, { verifiedScoreG, previousBestG: qualification.bestScoreG });
  const idempotencyKey = `origin-settle:${run.originRunId}`;
  const wasGraduated = Boolean(qualification.graduatedAt);

  await tx.finalizeRun({ founderId: founder.founderId, originRunId: run.originRunId, verifiedScoreG, finalizedAt: now });

  let transactionId = null;
  if (credit.creditDeltaG > 0) {
    transactionId = randomUUID();
    const balanceAfterG = await tx.creditCapital({ founderId: founder.founderId, deltaG: credit.creditDeltaG, now });
    await tx.insertCapitalCredit({
      transactionId, founderId: founder.founderId, originRunId: run.originRunId, verifiedScoreG,
      previousBestG: qualification.bestScoreG, creditDeltaG: credit.creditDeltaG, bestAfterG: credit.bestAfterG,
      balanceAfterG, policyVersion: policy.version, idempotencyKey, occurredAt: now
    });
  }
  await tx.insertSettlement({
    originRunId: run.originRunId, founderId: founder.founderId, verifiedScoreG,
    previousBestG: qualification.bestScoreG, creditDeltaG: credit.creditDeltaG, bestAfterG: credit.bestAfterG,
    outcome: credit.outcome, transactionId, policyVersion: policy.version, idempotencyKey, settledAt: now
  });
  await tx.recordFinalization({
    founderId: founder.founderId, bestScoreG: credit.bestAfterG, creditDeltaG: credit.creditDeltaG,
    bestRunId: credit.creditDeltaG > 0 ? run.originRunId : null, graduatedAt: now, now
  });

  if (!wasGraduated) await awardXp(ctx, { kind: "v1_graduation", sourceId: run.originRunId });

  await tx.addReputationEvent({ founderId: founder.founderId, ...buildReputationEvent({
    eventId: randomUUID(), type: "origin_run_finalized", subjectRef: run.originRunId, policyVersion: policy.version,
    payload: { originRunId: run.originRunId, runNumber: run.runNumber, verifiedScoreG, questScoresG: questScores, policyVersion: policy.version },
    occurredAt: now, dedupeKey: `origin_run_finalized:${run.originRunId}`
  }) });
  if (!wasGraduated) {
    await tx.addReputationEvent({ founderId: founder.founderId, ...buildReputationEvent({
      eventId: randomUUID(), type: "origin_graduated", subjectRef: run.originRunId, policyVersion: policy.version,
      payload: { originRunId: run.originRunId, runNumber: run.runNumber, verifiedScoreG, policyVersion: policy.version },
      occurredAt: now, dedupeKey: `origin_graduated:${founder.founderId}`
    }) });
  }

  await emit(ctx, "origin_run_finalized", {
    sourceId: run.originRunId,
    properties: { runNumber: run.runNumber, scoreBand: scoreBand(policy, verifiedScoreG), isReplay: run.runNumber > 1 },
    dedupeParts: []
  });
  await emit(ctx, "origin_capital_credit_committed", {
    sourceId: run.originRunId,
    properties: {
      runNumber: run.runNumber, outcome: credit.outcome, scoreG: verifiedScoreG,
      previousBestG: qualification.bestScoreG, creditDeltaG: credit.creditDeltaG, policyVersion: policy.version
    },
    dedupeParts: []
  });
}

async function enterHubCommand(ctx) {
  await recordPresence(ctx);
  const qualification = await ctx.tx.getQualification(ctx.founder.founderId);
  if (!qualification.graduatedAt) throw new FounderError("not_graduated", "Complete all five Origin quests first", 409);
  if (ctx.founder.enteredV2At) return;
  await ctx.tx.markEnteredV2({ founderId: ctx.founder.founderId, now: ctx.now });
  ctx.founder.enteredV2At = ctx.now;
  const capital = await ctx.tx.getCapital(ctx.founder.founderId);
  await emit(ctx, "founder_entered_v2", {
    properties: { capitalStatus: capitalStatusOf(ctx.config, capital.balanceG) },
    dedupeParts: []
  });
}

async function openFirstBusiness(ctx, businessTypeId, templateVersion, choiceId) {
  if (businessTypeId === SW.businessTypeId && templateVersion === SW.templateVersion) return openStreetwear(ctx, choiceId);
  const offer = ctx.config.starterOffer;
  if (!ctx.config.businessSchemaEnabled || !offer || offer.businessTypeId !== businessTypeId || offer.version !== templateVersion)
    throw new FounderError("offer_unavailable", "The opening terms are unavailable. Refresh your business offer.", 409);
  if (!SUPPLIER_DECISION.options.some(option => option.id === choiceId))
    throw new FounderError("invalid_supplier_choice", "Choose a supplier schedule", 400);
  const { founderId, enteredV2At } = ctx.founder;
  if (!enteredV2At) throw new FounderError("hub_required", "Enter the Founder Hub first", 409);
  if (await ctx.tx.getBusiness(founderId)) throw new FounderError("already_open", "Your first business is already open", 409);
  const businessId = randomUUID();
  await ctx.tx.openFirstBusiness({ founderId, businessId, offer, transactionId: randomUUID(), decision: { id: randomUUID(), version: SUPPLIER_DECISION.version, choiceId }, now: ctx.now });
  await emit(ctx, "first_company_opened", { properties: {}, sourceId: businessId });
}

async function manageBusiness(ctx, command, choiceId, cycleNumber, policyVersion) {
  if (!ctx.config.operationsSchemaEnabled || !ctx.founder.enteredV2At) throw new FounderError("cycle_closed", "Operations unavailable", 409);
  const founderId = ctx.founder.founderId;
  const business = await ctx.tx.getBusiness(founderId);
  const policy = operatingPolicyFor(business, ctx.config.operatingPolicy);
  if (!policy) throw new FounderError("cycle_closed", "Operating terms unavailable", 409);
  const state = await ctx.tx.getOperations(founderId);
  const capital = await ctx.tx.getCapital(founderId);
  if (command === "reinvest") {
    const offer = policy.upgrade;
    if (!offer || policy.version !== policyVersion || offer.id !== choiceId || !state.history.length)
      throw new FounderError("upgrade_unavailable", "Review the current expansion terms", 409);
    if (state.upgrades.some(u => u.upgradeId === offer.id))
      throw new FounderError("already_upgraded", "This expansion is already saved", 409);
    if (capital.balanceG < offer.costG) throw new FounderError("insufficient_capital", "Insufficient capital for expansion", 409);
    const balanceAfterG = await ctx.tx.creditCapital({ founderId, deltaG: -offer.costG, now: ctx.now });
    await ctx.tx.recordUpgrade(founderId,business.businessId,{ transactionId:randomUUID(), upgradeId:offer.id, policyVersion,
      costG:offer.costG, extraCapacity:offer.extraCapacity, balanceBeforeG:capital.balanceG, balanceAfterG, occurredAt:ctx.now });
    return;
  }
  const receipt = settleCycle({ business, policy, upgrades: state.upgrades, previous: state.history[0], capitalG: capital.balanceG,
    choiceId, cycleNumber, policyVersion, now: ctx.now });
  const balance = await ctx.tx.creditCapital({ founderId, deltaG: receipt.netG, now: ctx.now });
  if (balance !== receipt.balanceAfterG) throw new Error("Cycle and capital balances disagree");
  await ctx.tx.recordCycle(founderId, business.businessId, { ...receipt, transactionId: randomUUID() });
  if (receipt.netG < 0) await emit(ctx, "first_operating_loss", { properties: {} });
}


/**
 * OC-A-001 D3. Graduation, level, ownership and capital are all checked inside this founder transaction BEFORE the
 * debit; the store repeats the capital check atomically with the debit itself. The XP journal (Phase D, when enabled) pays the opening award in this same transaction.
 */
async function openStreetwear(ctx, supplier) {
  const { tx, founder, config, now } = ctx;
  if (!config.phaseC?.enabled || !config.businessSchemaEnabled)
    throw new FounderError("offer_unavailable", "The opening terms are unavailable. Refresh your business offer.", 409);
  if (!founder.enteredV2At) throw new FounderError("hub_required", "Enter the Founder Hub first", 409);
  const qualification = await tx.getQualification(founder.founderId);
  const existing = await tx.getBusiness(founder.founderId);
  const capital = await tx.getCapital(founder.founderId);
  const level = await readLevel(ctx);
  let decision;
  try {
    decision = openingDecision({ graduated: Boolean(qualification.graduatedAt), level, balanceG: capital.balanceG, existingBusiness: Boolean(existing), supplier });
  } catch (error) { throw phaseCError(error); }
  const businessId = randomUUID(), transactionId = randomUUID();
  await tx.openFirstBusiness({
    founderId: founder.founderId, businessId, transactionId, now,
    offer: { businessTypeId: decision.businessTypeId, version: decision.templateVersion, setupCostG: decision.setupCostG, minimumOperatingReserveG: decision.reserveG },
    decision: { id: randomUUID(), version: SUPPLIER_DECISION.version, choiceId: supplier }
  });
  const intent = milestoneIntent({ founderId: founder.founderId, businessId, kind: "v2_first_business_opened", sourceId: transactionId });
  await tx.recordMilestoneEvidence({
    founderId: founder.founderId, businessId, kind: intent.kind, awardKey: intent.awardKey, openingTransactionId: transactionId,
    cycleTransactionId: null, policyReference: intent.policyReference, occurredAt: now
  });
  await awardXp(ctx, { kind: "v2_first_business_opened", sourceId: transactionId });
  await emit(ctx, "first_company_opened", { properties: {}, sourceId: businessId });
}

async function requireStreetwear(ctx) {
  if (!ctx.config.phaseC?.enabled || !ctx.founder.enteredV2At) throw new FounderError("market_unavailable", "Market operations are unavailable", 409);
  const business = await ctx.tx.getBusiness(ctx.founder.founderId);
  if (!isStreetwear(business)) throw new FounderError("market_unavailable", "Market operations are unavailable", 409);
  const state = await ctx.tx.getMarketState(ctx.founder.founderId, business.businessId);
  let gate;
  try { gate = gateInput(state); } catch (error) { throw phaseCError(error); }
  return { business, state, gate };
}

/** Commits the next market once, server-side. A retry or refresh returns the same commitment and never rerolls it. */
async function marketCommit(ctx, policyVersion, marketRolls) {
  const { tx, founder, now } = ctx;
  const { business, state, gate } = await requireStreetwear(ctx);
  if (policyVersion !== SW.version) throw new FounderError("cycle_changed", "This opportunity has changed. Review the latest one", 409);
  if (state.open) return;
  const rolls = marketRolls ? await marketRolls() : [randomInt(100), randomInt(100)];
  let commitment;
  try {
    commitment = commitOpportunity({ founderId: founder.founderId, businessId: business.businessId, gate, existing: null, now, marketRoll: rolls?.[0], forecastRoll: rolls?.[1] });
  } catch (error) { throw phaseCError(error); }
  await tx.insertMarketCommitment({
    founderId: founder.founderId, businessId: business.businessId, number: commitment.number, version: commitment.version,
    market: commitment.market, forecast: commitment.forecast, committedAt: now
  });
}

/**
 * Resolves the single open opportunity: pause, or operate with one of the three approved plans. Capital, the
 * operating receipt, the immutable resolution and any milestone evidence commit together or not at all.
 */
async function marketResolve(ctx, choiceId, opportunityNumber, policyVersion) {
  const { tx, founder, now } = ctx;
  const { business, state, gate } = await requireStreetwear(ctx);
  if (!state.open || policyVersion !== SW.version || opportunityNumber !== state.open.number)
    throw new FounderError("cycle_changed", "This opportunity has changed. Review the latest one", 409);
  const capital = await tx.getCapital(founder.founderId);
  let outcome;
  try {
    outcome = settleOpportunity({
      founderId: founder.founderId, businessId: business.businessId, businessTypeId: business.businessTypeId, templateVersion: business.version,
      supplier: business.decision.choiceId, capacity: await capacityFor(ctx), balanceG: capital.balanceG, gate, commitment: state.open,
      number: opportunityNumber, version: policyVersion, choiceId, now
    });
  } catch (error) { throw phaseCError(error); }

  if (outcome.kind === "paused") {
    await tx.insertOpportunityResolution({
      founderId: founder.founderId, businessId: business.businessId, number: outcome.number, version: outcome.version, kind: "paused",
      choiceId: "pause", operatingTransactionId: null, resolvedAt: outcome.at, nextAt: outcome.nextAt, balanceAtResolutionG: outcome.balanceBeforeG
    });
    return;
  }
  const balance = await tx.creditCapital({ founderId: founder.founderId, deltaG: outcome.netG, now });
  if (balance !== outcome.balanceAfterG) throw new Error("Opportunity and capital balances disagree");
  const transactionId = randomUUID();
  await tx.recordCycle(founder.founderId, business.businessId, {
    transactionId, cycleNumber: state.lastCycleNumber + 1, policyVersion: outcome.version, choiceId: outcome.choiceId, supplier: outcome.supplier,
    unitsSold: outcome.unitsSold, unitPriceG: outcome.unitPriceG, costG: outcome.costG, revenueG: outcome.revenueG, netG: outcome.netG,
    balanceBeforeG: outcome.balanceBeforeG, balanceAfterG: outcome.balanceAfterG, xp: 0, settledAt: outcome.at, nextAt: outcome.nextAt
  });
  await tx.insertOpportunityResolution({
    founderId: founder.founderId, businessId: business.businessId, number: outcome.number, version: outcome.version, kind: "operated",
    choiceId: outcome.choiceId, operatingTransactionId: transactionId, resolvedAt: outcome.at, nextAt: outcome.nextAt, balanceAtResolutionG: outcome.balanceBeforeG
  });
  // First profit may follow earlier losses. The evidence is a receipt reference; the journal (Phase D) alone decides any award.
  const intent = milestoneIntent({ founderId: founder.founderId, businessId: business.businessId, kind: "v2_first_positive_cashflow_cycle", sourceId: transactionId, netG: outcome.netG, priorProfitable: state.everProfitable });
  if (intent) {
    await tx.recordMilestoneEvidence({
      founderId: founder.founderId, businessId: business.businessId, kind: intent.kind, awardKey: intent.awardKey,
      openingTransactionId: null, cycleTransactionId: transactionId, policyReference: intent.policyReference, occurredAt: now
    });
    await awardXp(ctx, { kind: "v2_first_positive_cashflow_cycle", sourceId: transactionId });
  }
  if (outcome.netG < 0) await emit(ctx, "first_operating_loss", { properties: {} });
}

/** Streetwear capacity from canonical upgrade receipts; without the expansion gate it is the D3 capacity. */
async function capacityFor(ctx) {
  if (!ctx.config.expansion?.enabled) return SW.capacity;
  try { return capacityOf((await ctx.tx.getOperations(ctx.founder.founderId)).upgrades); } catch { throw new FounderError("market_review_required", "Market history requires review", 409); }
}

/** EA-03 FD-07. Every eligibility fact comes from canonical founder-owned records inside this transaction. */
async function expansionFacts(ctx, state) {
  const { tx, founder } = ctx;
  const [ops, totals, capital, level] = await Promise.all([tx.getOperations(founder.founderId), tx.getOperatingTotals(founder.founderId), tx.getCapital(founder.founderId), readLevel(ctx)]);
  return expansionDecision({ level, balanceG: capital.balanceG, settledCycles: totals.settledCycles, cumulativeNetG: totals.cumulativeNetG,
    upgrades: ops.upgrades, openOpportunity: Boolean(state?.open) });
}

const EXPANSION_ERRORS = Object.freeze({
  already_expanded: "This business is already expanded", level_required: "Reach Level 6 first", settled_cycles_required: "Settle at least five operating cycles first",
  cumulative_profit_required: "Earn at least 100 G cumulative net operating profit first", financial_distress: "Restore a healthy balance (250 G or more) first",
  unsettled_operation: "Resolve the open opportunity first", insufficient_capital: "You need 300 G for the upgrade and 250 G left afterwards"
});

/** D5 expansion: one 300 G debit and one immutable upgrade receipt, together or not at all. No XP. */
async function businessExpand(ctx, choiceId, policyVersion) {
  if (!ctx.config.expansion?.enabled) throw new FounderError("expansion_unavailable", "Expansion is unavailable", 409);
  const { business, state } = await requireStreetwear(ctx);
  if (choiceId !== expansionPolicy.upgradeId || policyVersion !== expansionPolicy.version) throw new FounderError("upgrade_unavailable", "Review the current expansion terms", 409);
  let decision;
  try { decision = await expansionFacts(ctx, state); } catch { throw new FounderError("market_review_required", "Market history requires review", 409); }
  if (!decision.eligible) { const r = decision.reasons[0]; throw new FounderError(r, EXPANSION_ERRORS[r], 409); }
  const { founderId } = ctx.founder;
  const balanceAfterG = await ctx.tx.creditCapital({ founderId, deltaG: -expansionPolicy.costG, now: ctx.now });
  if (balanceAfterG !== decision.balanceAfterG) throw new Error("Expansion and capital balances disagree");
  await ctx.tx.recordUpgrade(founderId, business.businessId, { transactionId: randomUUID(), upgradeId: expansionPolicy.upgradeId, policyVersion: expansionPolicy.version,
    costG: expansionPolicy.costG, extraCapacity: expansionPolicy.extraCapacity, balanceBeforeG: decision.balanceBeforeG, balanceAfterG, occurredAt: ctx.now });
}

export async function executeFounderCommand({
  store, config, telegramUserId, command, requestId, caseId, choiceId, businessTypeId, templateVersion, cycleNumber, policyVersion, opportunityNumber, now = Date.now(), newSeed = generateRunSeed, levelProvider, marketRolls
} = {}) {
  if (!config?.founderHubEnabled) throw new FounderError("not_found", "Not found", 404);
  const uid = requireIdentity(telegramUserId);
  if (!store || typeof store.transaction !== "function") throw new FounderError("service_unavailable", "Authoritative store unavailable", 503);
  if (!COMMANDS.includes(command)) throw new FounderError("invalid_command", "Unknown command", 400);
  if (!Number.isSafeInteger(now) || now < 0) throw new FounderError("invalid_request", "Invalid server time", 400);
  const mutating = command !== "snapshot";
  if (mutating) {
    requestId = requireId(requestId, "requestId", 96);
    if (!config.policy && command.startsWith("origin_")) throw new FounderError("origin_unavailable", "Origin qualification is not open", 409);
  }
  const hash = mutating
    ? createHash("sha256").update(JSON.stringify({ command, caseId: caseId ?? null, choiceId: choiceId ?? null, ...(command === "business_open" ? { businessTypeId, templateVersion } : {}), ...(["operate","reinvest"].includes(command) ? { cycleNumber, policyVersion } : {}), ...(command === "capacity_upgrade" ? { policyVersion } : {}), ...(command === "market_commit" ? { policyVersion } : {}), ...(command === "market_resolve" ? { opportunityNumber, policyVersion } : {}) })).digest("hex")
    : null;

  return store.transaction(uid, async (tx) => {
    if (mutating) {
      const receipt = await tx.getReceipt(requestId, hash);
      if (receipt) return receipt;
    }
    // With the journal active its provider is the ONLY level source: an injected provider is ignored, so no fixture,
    // shortcut or caller-supplied level can reach the opening gate.
    const ctx = { tx, config, now, levelProvider: config.phaseD?.enabled ? journalLevelProvider : levelProvider, founder: await tx.findFounder() };

    if (command === "snapshot") {
      if (!ctx.founder) return buildNotEnrolledSnapshot({ config });
      await recordPresence(ctx);
      return snapshotOf(ctx, { impression: true });
    }

    if (command === "origin_start_run") await startRun(ctx, newSeed);
    else {
      if (!ctx.founder) throw new FounderError("not_enrolled", "Start your Origin first", 409);
      if (command === "origin_start_quest") await startQuestCommand(ctx, caseId);
      else if (command === "origin_choose") await chooseCommand(ctx, caseId, choiceId);
      else if (command === "business_open") await openFirstBusiness(ctx, businessTypeId, templateVersion, choiceId);
      else if (command === "operate" || command === "reinvest") await manageBusiness(ctx, command, choiceId, cycleNumber, policyVersion);
      else if (command === "market_commit") await marketCommit(ctx, policyVersion, marketRolls);
      else if (command === "market_resolve") await marketResolve(ctx, choiceId, opportunityNumber, policyVersion);
      else if (command === "capacity_upgrade") await businessExpand(ctx, choiceId, policyVersion);
      else await enterHubCommand(ctx);
    }
    const result = await snapshotOf(ctx, { impression: command === "enter_hub" });
    await tx.setReceipt(requestId, result, hash);
    return result;
  });
}
