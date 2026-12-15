// TEST SUPPORT ONLY. A transactional in-memory twin of server/v2/postgres-founder-store.mjs.
// It emulates the migration's uniqueness / immutability rules so service logic can be tested
// without a database. Real-database behaviour is proven in tests/integration/postgres-founder.test.mjs.
import { FounderError } from "../../server/v2/origin-engine.mjs";

const XP_KIND_ORDER = ["v1_quest_first_completion", "v1_graduation", "v2_first_business_opened", "v2_first_positive_cashflow_cycle"];
const XP_SOURCE_TYPES = { v1_quest_first_completion: "origin_quest_result", v1_graduation: "origin_finalization", v2_first_business_opened: "opening_milestone", v2_first_positive_cashflow_cycle: "first_profit_milestone" };
const XP_APPROVED = {
  v1_quest_first_completion: { amount: 75, key: null, quests: ["streaming-pivot", "brand-backlash", "supply-shock", "founder-runway", "inflation-trap"] },
  v1_graduation: { amount: 400, key: "v1:graduated", quests: [] },
  v2_first_business_opened: { amount: 200, key: "milestone:v2_first_business_opened", quests: [] },
  v2_first_positive_cashflow_cycle: { amount: 100, key: "milestone:v2_first_positive_cashflow_cycle", quests: [] }
};
function violation(name) { return Object.assign(new Error(`duplicate key value violates unique constraint "${name}"`), { code: "23505" }); }

export function createMemoryFounderStore({ commandBudget = { limit: 30, windowSeconds: 60 }, clock = () => Date.now() } = {}) {
  let db = {
    founders: new Map(), tgAccounts: new Map(), runs: new Map(), quests: [], qualification: new Map(), capital: new Map(),
    businesses: new Map(), cycles: new Map(), upgrades:new Map(), commitments: new Map(), resolutions: new Map(), milestones: [], xp: new Map(), ledger: [], settlements: [], reputation: [], telemetry: [], receipts: new Map(), legacyPlayers: new Set()
  };
  let queue = Promise.resolve();
  const copy = (v) => structuredClone(v);

  return {
    get db() { return db; },
    addLegacyPlayer(telegramUserId) { db.legacyPlayers.add(String(telegramUserId)); },
    transaction(telegramUserId, fn) {
      const uid = String(telegramUserId);
      const job = queue.then(async () => {
        const backup = copy(db);
        const founderIdOf = () => db.tgAccounts.get(uid) ?? null;
        const tx = {
          async hasLegacyV1Player() { return db.legacyPlayers.has(uid); },
          async findFounder() { const id = founderIdOf(); return id ? copy(db.founders.get(id)) : null; },
          async createFounder({ founderId, cohortKind, now }) {
            if (db.tgAccounts.has(uid)) throw violation("v2_founder_telegram_accounts_pkey");
            const founder = { founderId, cohortKind, sessionOrdinal: 1, lastSeenAt: now, enteredV2At: null, createdAt: now };
            db.founders.set(founderId, founder);
            db.tgAccounts.set(uid, founderId);
            db.qualification.set(founderId, { bestScoreG: 0, totalCreditedG: 0, bestRunId: null, finalizedRuns: 0, graduatedAt: null, revision: 0 });
            db.capital.set(founderId, { balanceG: 0 });
            return copy(founder);
          },
          async touchFounder({ founderId, sessionOrdinal, lastSeenAt }) { Object.assign(db.founders.get(founderId), { sessionOrdinal, lastSeenAt }); },
          async markEnteredV2({ founderId, now }) {
            const f = db.founders.get(founderId);
            if (f.enteredV2At !== null) throw new Error("Founder hub entry not recorded");
            f.enteredV2At = now;
          },
          async getQualification(founderId) { return copy(db.qualification.get(founderId)); },
          async getCapital(founderId) { return copy(db.capital.get(founderId)); },
          async getBusiness(founderId) { return copy(db.businesses.get(founderId) ?? null); },
          async openFirstBusiness({ founderId, businessId, offer, transactionId, decision, now }) {
            if (db.businesses.has(founderId)) throw violation("v2_first_business_per_founder");
            const capital = db.capital.get(founderId);
            if (capital.balanceG < offer.setupCostG + offer.minimumOperatingReserveG)
              throw new FounderError("insufficient_capital", "Capital below setup plus reserve", 409);
            capital.balanceG -= offer.setupCostG;
            db.businesses.set(founderId, { businessId, businessTypeId: offer.businessTypeId, version: offer.version,
              status: "operating", transactionId, decision, setupCostG: offer.setupCostG, minimumOperatingReserveG: offer.minimumOperatingReserveG,
              balanceAfterG: capital.balanceG, openedAt: now });
          },
          async getOperations(founderId) {
            const rows = db.cycles.get(founderId) ?? [];
            return { upgrades:copy(db.upgrades.get(founderId) ?? []), history: copy(rows.slice(-10).reverse()), totalXp: rows.reduce((n,r)=>n+r.xp,0), everProfitable: rows.some(r=>r.netG>0) };
          },
          async getOperatingTotals(founderId) {
            const rows = db.cycles.get(founderId) ?? [];
            return { settledCycles: rows.length, cumulativeNetG: rows.reduce((n, r) => n + r.netG, 0) };
          },
          async recordUpgrade(founderId,businessId,receipt) {
            const rows = db.upgrades.get(founderId) ?? [];
            if (db.businesses.get(founderId)?.businessId !== businessId || rows.some(r=>r.upgradeId===receipt.upgradeId))
              throw violation("upgrade_owner_or_id");
            db.upgrades.set(founderId,[...rows,copy(receipt)]);
          },
          async recordCycle(founderId,businessId,receipt) {
            const rows = db.cycles.get(founderId) ?? [];
            if (db.businesses.get(founderId)?.businessId !== businessId || rows.length+1 !== receipt.cycleNumber) throw violation("cycle_owner_or_number");
            rows.push(copy(receipt));
            db.cycles.set(founderId,rows);
          },
          // --- Operation Capital Phase C twin of migration 005 (same invariants, same method contract) ---
          async getMarketState(founderId, businessId) {
            const cycles = [...(db.cycles.get(founderId) ?? [])].filter(() => db.businesses.get(founderId)?.businessId === businessId);
            const commitments = db.commitments.get(businessId) ?? [], resolutions = db.resolutions.get(businessId) ?? [];
            const openRows = commitments.filter((c) => !resolutions.some((r) => r.number === c.number)).sort((a, b) => b.number - a.number);
            const operated = cycles.map((c) => c.settledAt).reverse().slice(0, 2);
            const times = [...resolutions.map((r) => r.resolvedAt), operated[0] ?? null].filter((v) => v !== null);
            return {
              open: openRows[0] ? copy(openRows[0]) : null, openCount: openRows.length,
              lastNumber: commitments.reduce((n, c) => Math.max(n, c.number), 0),
              lastResolvedAt: times.length ? Math.max(...times) : null,
              lastOperatedAts: operated, lastCycleNumber: cycles.length ? cycles.at(-1).cycleNumber : 0,
              everProfitable: cycles.some((c) => c.netG > 0)
            };
          },
          async insertMarketCommitment({ founderId, businessId, number, version, market, forecast, committedAt }) {
            const owner = db.businesses.get(founderId);
            if (!owner || owner.businessId !== businessId) throw violation("v2_market_commitments_business_owner_fkey");
            const list = db.commitments.get(businessId) ?? [], resolved = db.resolutions.get(businessId) ?? [];
            if (number !== list.reduce((n, c) => Math.max(n, c.number), 0) + 1) throw violation("v2_market_commitment_sequence");
            if (list.some((c) => !resolved.some((r) => r.number === c.number))) throw violation("v2_market_commitment_open");
            db.commitments.set(businessId, [...list, copy({ founderId, businessId, number, version, market, forecast, committedAt })]);
          },
          async insertOpportunityResolution({ founderId, businessId, number, version, kind, choiceId, operatingTransactionId, resolvedAt, nextAt, balanceAtResolutionG = null }) {
            const list = db.commitments.get(businessId) ?? [], resolved = db.resolutions.get(businessId) ?? [];
            const commitment = list.find((c) => c.number === number && c.founderId === founderId && c.version === version);
            if (!commitment || resolved.some((r) => r.number === number)) throw violation("v2_opportunity_resolutions_pkey");
            const cycle = operatingTransactionId ? (db.cycles.get(founderId) ?? []).find((c) => c.transactionId === operatingTransactionId) : null;
            if ((kind === "operated") !== Boolean(cycle) || (kind === "paused") !== (choiceId === "pause") || !(nextAt > resolvedAt)
                || (cycle && (cycle.settledAt !== resolvedAt || cycle.nextAt !== nextAt || cycle.choiceId !== choiceId))) throw violation("v2_opportunity_resolution_match");
            // Migration 008 guard: the balance at resolution is the authoritative balance the decision was made with.
            if (balanceAtResolutionG !== null && balanceAtResolutionG !== (cycle ? cycle.balanceBeforeG : db.capital.get(founderId).balanceG)) throw violation("v2_resolution_balance_match");
            db.resolutions.set(businessId, [...resolved, copy({ founderId, businessId, number, version, kind, choiceId, operatingTransactionId: operatingTransactionId ?? null, resolvedAt, nextAt, balanceAtResolutionG })]);
          },
          async listOpportunityHistory(founderId, businessId, limit) {
            const commitments = db.commitments.get(businessId) ?? [], cycles = db.cycles.get(founderId) ?? [];
            return (db.resolutions.get(businessId) ?? []).filter((r) => r.founderId === founderId).sort((a, b) => b.number - a.number).slice(0, limit).map((r) => {
              const c = commitments.find((x) => x.number === r.number), o = cycles.find((x) => x.transactionId === r.operatingTransactionId);
              return copy({
                opportunityNumber: r.number, kind: r.kind, choiceId: r.choiceId, transactionId: r.operatingTransactionId, resolvedAt: r.resolvedAt,
                market: c.market, forecast: c.forecast, supplier: o?.supplier ?? null, unitsSold: o?.unitsSold ?? null, unitPriceG: o?.unitPriceG ?? null,
                costG: o?.costG ?? null, revenueG: o?.revenueG ?? null, balanceBeforeG: o?.balanceBeforeG ?? null, balanceAfterG: o?.balanceAfterG ?? null
              });
            });
          },
          async recordMilestoneEvidence({ founderId, businessId, kind, awardKey, openingTransactionId, cycleTransactionId, policyReference, occurredAt }) {
            if (db.milestones.some((m) => m.founderId === founderId && m.awardKey === awardKey)) throw violation("v2_milestone_evidence_pkey");
            const business = db.businesses.get(founderId);
            if (!business || business.businessId !== businessId || awardKey !== "milestone:" + kind) throw violation("v2_milestone_evidence_fkey");
            if (kind === "v2_first_business_opened" ? business.transactionId !== openingTransactionId || cycleTransactionId
                : !(db.cycles.get(founderId) ?? []).some((c) => c.transactionId === cycleTransactionId && c.netG > 0) || openingTransactionId) throw violation("v2_milestone_evidence_source");
            db.milestones.push(copy({ founderId, businessId, kind, awardKey, openingTransactionId: openingTransactionId ?? null, cycleTransactionId: cycleTransactionId ?? null, policyReference, occurredAt }));
          },
          // --- Operation Capital Phase D twin of migration 006: same method contract, same guard, same ordering. ---
          async listXpAwards(founderId) {
            const rank = (k) => XP_KIND_ORDER.indexOf(k);
            return copy([...(db.xp.get(founderId) ?? [])].sort((a, b) => rank(a.kind) - rank(b.kind) || a.awardedAt - b.awardedAt || a.awardKey.localeCompare(b.awardKey)));
          },
          async getXpEvidence(founderId, { kind, questId, sourceId }) {
            const out = (at, first, source = sourceId) => copy({ founderId, kind, questId: questId ?? null, sourceType: XP_SOURCE_TYPES[kind], sourceId: source, evidenceAt: at, first });
            if (kind === "v1_quest_first_completion") {
              const q = db.quests.find((r) => r.founderId === founderId && r.caseId === questId && r.originRunId === sourceId);
              if (!q) return null;
              const earlier = db.quests.some((e) => e.founderId === founderId && e.caseId === questId && (e.completedAt < q.completedAt || (e.completedAt === q.completedAt && e.originRunId !== q.originRunId)));
              return out(q.completedAt, !earlier);
            }
            if (kind === "v1_graduation") {
              const s = db.settlements.find((r) => r.founderId === founderId && r.originRunId === sourceId);
              if (!s) return null;
              return out(s.settledAt, !db.settlements.some((o) => o.founderId === founderId && o.originRunId !== s.originRunId && o.settledAt <= s.settledAt));
            }
            const m = db.milestones.find((r) => r.founderId === founderId && r.kind === kind && (r.openingTransactionId ?? r.cycleTransactionId) === sourceId);
            return m ? out(m.occurredAt, true) : null;
          },
          async insertXpAward(a) {
            const rows = db.xp.get(a.founderId) ?? [];
            if (rows.some((r) => r.awardKey === a.awardKey)) throw violation("v2_xp_awards_pkey");
            const bad = () => Object.assign(new Error("check constraint violation"), { code: "23514" });
            const approved = XP_APPROVED[a.kind];
            if (!approved || a.policyVersion !== 1 || a.amount !== approved.amount || !(a.evidenceAt <= a.awardedAt)
                || a.awardKey !== (a.kind === "v1_quest_first_completion" ? "quest:" + a.questId : approved.key)
                || (a.kind === "v1_quest_first_completion") !== approved.quests.includes(a.questId)) throw bad();
            const evidence = await tx.getXpEvidence(a.founderId, { kind: a.kind, questId: a.questId, sourceId: a.sourceId });
            if (!evidence || evidence.evidenceAt !== a.evidenceAt || !evidence.first) throw bad();
            const has = (kind) => rows.some((r) => r.kind === kind);
            if (a.kind === "v1_graduation" && rows.filter((r) => r.kind === "v1_quest_first_completion").length !== 5) throw bad();
            if (a.kind === "v2_first_business_opened" && !has("v1_graduation")) throw bad();
            if (a.kind === "v2_first_positive_cashflow_cycle" && !has("v2_first_business_opened")) throw bad();
            db.xp.set(a.founderId, [...rows, copy({ ...a, sourceId: evidence.sourceId })]);
          },
          async getOpenRun(founderId) {
            const run = [...db.runs.values()].find((r) => r.founderId === founderId && r.status === "in_progress");
            return run ? copy(run) : null;
          },
          async createRun({ founderId, originRunId, policyVersion, seed, now }) {
            const mine = [...db.runs.values()].filter((r) => r.founderId === founderId);
            if (mine.some((r) => r.status === "in_progress")) throw violation("v2_one_open_origin_run_per_founder");
            const run = { originRunId, founderId, runNumber: mine.length + 1, policyVersion, seed, draft: null, startedAt: now, status: "in_progress", verifiedScoreG: null, finalizedAt: null };
            db.runs.set(originRunId, run);
            return copy(run);
          },
          async setDraft({ founderId, originRunId, draft }) {
            const run = db.runs.get(originRunId);
            if (!run || run.founderId !== founderId || run.status !== "in_progress") throw new Error("Open Origin run not found");
            run.draft = draft === null ? null : copy(draft);
          },
          async getRunResults({ founderId, originRunId }) {
            return db.quests.filter((q) => q.originRunId === originRunId && q.founderId === founderId)
              .sort((a, b) => a.completedAt - b.completedAt || a.caseId.localeCompare(b.caseId)).map(copy);
          },
          async insertQuestResult(row) {
            const run = db.runs.get(row.originRunId);
            if (!run || run.founderId !== row.founderId) throw new Error("foreign key violation");
            if (db.quests.some((q) => q.originRunId === row.originRunId && q.caseId === row.caseId)) throw violation("v2_origin_quest_results_pkey");
            db.quests.push(copy(row));
          },
          async finalizeRun({ founderId, originRunId, verifiedScoreG, finalizedAt }) {
            const run = db.runs.get(originRunId);
            if (!run || run.founderId !== founderId || run.status !== "in_progress") throw new Error("Origin run could not be finalized");
            Object.assign(run, { status: "finalized", draft: null, verifiedScoreG, finalizedAt });
          },
          async creditCapital({ founderId, deltaG }) { const c = db.capital.get(founderId); c.balanceG += deltaG; return c.balanceG; },
          async insertCapitalCredit(c) {
            if (db.ledger.some((l) => l.originRunId === c.originRunId)) throw violation("v2_capital_credit_ledger_origin_run_id_key");
            if (db.ledger.some((l) => l.founderId === c.founderId && l.idempotencyKey === c.idempotencyKey)) throw violation("v2_capital_credit_ledger_founder_id_idempotency_key_key");
            if (!(c.creditDeltaG > 0) || c.bestAfterG !== c.previousBestG + c.creditDeltaG || c.bestAfterG > c.verifiedScoreG) throw new Error("check constraint violation");
            db.ledger.push(copy(c));
          },
          async insertSettlement(s) {
            if (db.settlements.some((x) => x.originRunId === s.originRunId)) throw violation("v2_origin_settlements_pkey");
            if (db.settlements.some((x) => x.founderId === s.founderId && x.idempotencyKey === s.idempotencyKey)) throw violation("v2_origin_settlements_founder_id_idempotency_key_key");
            if ((s.outcome === "credited") !== (s.creditDeltaG > 0) || (s.outcome === "credited") !== (s.transactionId !== null)) throw new Error("check constraint violation");
            db.settlements.push(copy(s));
          },
          async recordFinalization({ founderId, bestScoreG, creditDeltaG, bestRunId, graduatedAt }) {
            const q = db.qualification.get(founderId);
            q.bestScoreG = bestScoreG;
            q.totalCreditedG += creditDeltaG;
            q.bestRunId = bestRunId ?? q.bestRunId;
            q.finalizedRuns += 1;
            q.graduatedAt = q.graduatedAt ?? graduatedAt;
            q.revision += 1;
          },
          async addReputationEvent(e) {
            if (db.reputation.some((x) => x.founderId === e.founderId && x.dedupeKey === e.dedupeKey)) throw violation("v2_reputation_events_founder_id_dedupe_key_key");
            db.reputation.push(copy(e));
          },
          async addTelemetryEvent(e) {
            if (db.telemetry.some((x) => x.dedupeKey === e.dedupeKey)) return false;
            db.telemetry.push(copy(e));
            return true;
          },
          async getLatestRun(founderId) {
            const mine = [...db.runs.values()].filter((r) => r.founderId === founderId).sort((a, b) => b.runNumber - a.runNumber);
            const run = mine.find((r) => r.status === "in_progress") ?? mine[0];
            return run ? { run: copy(run), results: await tx.getRunResults({ founderId, originRunId: run.originRunId }) } : null;
          },
          async listSettlements(founderId, limit) {
            return db.settlements.filter((s) => s.founderId === founderId)
              .map((s) => ({ ...copy(s), runNumber: db.runs.get(s.originRunId).runNumber }))
              .sort((a, b) => b.runNumber - a.runNumber).slice(0, limit);
          },
          async getReceipt(id, hash) {
            const found = db.receipts.get(`${uid}:${id}`);
            if (!found) return null;
            if (found.hash !== hash) throw new FounderError("request_id_conflict", "requestId reused for another command", 409);
            return copy(found.response);
          },
          async setReceipt(id, response, hash) {
            const cutoff = clock() - commandBudget.windowSeconds * 1000;
            const recent = [...db.receipts.entries()].filter(([k, v]) => k.startsWith(uid + ":") && v.at > cutoff).length;
            if (recent >= commandBudget.limit) throw new FounderError("rate_limited", "Command rate limit exceeded", 429);
            db.receipts.set(`${uid}:${id}`, { hash, response: copy(response), at: clock() });
          }
        };
        try {
          return await fn(tx);
        } catch (error) {
          db = backup; // rollback
          throw error;
        }
      });
      queue = job.catch(() => {});
      return job;
    }
  };
}
