// TEST SUPPORT ONLY: in-memory twin of the draft migration 007 recovery tables, layered on the in-memory founder store
// so recovery commands share its per-founder serialisation and its all-or-nothing rollback.
import { recoveryDecision } from "../../server/v2/recovery-policy-candidate.mjs";

const violation = (name) => Object.assign(new Error(`violates ${name}`), { code: "23514" });

export function createMemoryRecoveryStore(founderStore) {
  const rec = () => { const db = founderStore.db; db.recovery ??= { assessments: [], results: [], receipts: [] }; return db.recovery; };
  const copy = (v) => structuredClone(v);
  return {
    transaction(uid, fn) {
      return founderStore.transaction(uid, (tx) => {
        const db = () => founderStore.db;
        const used = (id) => rec().receipts.some((r) => r.assessmentId === id);
        return fn({
          findFounder: tx.findFounder, getCapital: tx.getCapital, creditCapital: tx.creditCapital, getReceipt: tx.getReceipt, setReceipt: tx.setReceipt,
          async listRecoveryReceipts(founderId) { return copy(rec().receipts.filter((r) => r.founderId === founderId).sort((a, b) => a.at - b.at)); },
          async listAssessmentResults(founderId) { return rec().results.filter((r) => r.founderId === founderId).map((r) => ({ ...copy(r), used: used(r.assessmentId) })); },
          async listOpenAssessments(founderId, now) { return copy(rec().assessments.filter((a) => a.founderId === founderId && a.expiresAt >= now && !rec().results.some((r) => r.assessmentId === a.assessmentId))); },
          async getAssessment(id) { return copy(rec().assessments.find((a) => a.assessmentId === id) ?? null); },
          async getAssessmentResult(id) { const r = rec().results.find((x) => x.assessmentId === id); return r ? { ...copy(r), used: used(id) } : null; },
          async insertAssessment(a) {
            if (rec().assessments.some((x) => x.assessmentId === a.assessmentId) || !(a.expiresAt > a.issuedAt)) throw violation("v2_recovery_assessments");
            rec().assessments.push(copy(a));
          },
          async insertAssessmentResult(r) {
            const a = rec().assessments.find((x) => x.assessmentId === r.assessmentId);
            if (!a || a.founderId !== r.founderId || a.kind !== r.kind || rec().results.some((x) => x.assessmentId === r.assessmentId) || r.submittedAt > a.expiresAt || r.passed !== (r.score >= 80)) throw violation("v2_recovery_assessment_results");
            rec().results.push(copy(r));
          },
          async insertRecoveryReceipt(r) {
            const result = rec().results.find((x) => x.assessmentId === r.assessmentId);
            if (!result || result.founderId !== r.founderId || result.kind !== r.kind || !result.passed || result.score !== r.score || used(r.assessmentId) || r.xp !== 0) throw violation("v2_recovery_receipt_source");
            const history = [...rec().receipts.filter((x) => x.founderId === r.founderId).sort((a, b) => a.at - b.at), r];
            if (rec().receipts.some((x) => x.founderId === r.founderId && x.kind === r.kind && x.sequence === r.sequence)) throw violation("v2_recovery_receipts_sequence");
            // The twin of the 008 guard (FD-03): a Comeback receipt needs a business owned by the same founder.
            if (r.kind === "comeback" && !db().businesses.has(r.founderId)) throw violation("v2_comeback_requires_business");
            // The twin of the 007 guard: the whole history, new receipt included, must be one the policy itself could produce.
            const check = recoveryDecision({ founderId: r.founderId, balanceG: 100, now: r.at, kind: "comeback", history, integrityVerified: true, businessOwner: true, assessment: null });
            if (check.reason === "invalid_history" || check.reason === "invalid_input") throw violation("v2_recovery_receipt_guard");
            rec().receipts.push(copy(r));
          },
          async listRecentDecisions(founderId, since) {
            const business = db().businesses.get(founderId);
            if (!business) return [];
            const commitments = db().commitments.get(business.businessId) ?? [];
            return (db().resolutions.get(business.businessId) ?? []).filter((r) => r.founderId === founderId && r.resolvedAt >= since)
              .map((r) => ({ forecast: commitments.find((c) => c.number === r.number).forecast, choice: r.choiceId, ...(Number.isSafeInteger(r.balanceAtResolutionG) ? { balanceG: r.balanceAtResolutionG } : {}) }));
          },
          async ownsBusiness(founderId) { return db().businesses.has(founderId);
          },
          async verifyCapitalIntegrity(founderId) {
            const d = db(), credits = d.ledger.filter((l) => l.founderId === founderId).reduce((s, l) => s + l.creditDeltaG, 0);
            const business = d.businesses.get(founderId), cycles = d.cycles.get(founderId) ?? [];
            const recovery = rec().receipts.filter((r) => r.founderId === founderId).reduce((s, r) => s + r.creditG, 0);
            const upgrades = (d.upgrades.get(founderId) ?? []).reduce((s, u) => s + u.costG, 0);   // twin of the 004/007 identity: - upgrades
            return d.capital.get(founderId).balanceG === credits - (business?.setupCostG ?? 0) + cycles.reduce((s, c) => s + c.netG, 0) - upgrades + recovery;
          }
        });
      });
    }
  };
}
