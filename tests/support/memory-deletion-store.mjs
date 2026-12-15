// In-memory twin of draft migration 008's account-deletion table, built on the memory founder store (same lock/rollback).
const violation = (name) => Object.assign(new Error(`violates ${name}`), { code: "23514" });
const copy = (v) => structuredClone(v);

export function createMemoryDeletionStore(founderStore) {
  const list = () => { founderStore.db.deletions ??= []; return founderStore.db.deletions; };
  const common = {
    async listDeletionRequests(founderId) { return copy(list().filter((r) => r.founderId === founderId)); },
    async getDeletionRequest(id) { return copy(list().find((r) => r.requestId === id) ?? null); },
    async insertDeletionRequest(r) {
      if (list().some((x) => x.founderId === r.founderId && x.status === "pending")) throw violation("v2_one_pending_deletion_per_founder");
      list().push({ ...copy(r), resolvedAt: null });
    },
    async resolveDeletionRequest({ requestId, status, resolvedAt, operatorRef = null, removed = null, backupExpiresAt = null }) {
      const r = list().find((x) => x.requestId === requestId);
      if (!r || r.status !== "pending" || !["cancelled", "completed"].includes(status)) throw violation("v2_deletion_request_transition");
      Object.assign(r, { status, resolvedAt, operatorRef, removed: copy(removed), backupExpiresAt });
    }
  };
  return {
    transaction(uid, fn) {
      return founderStore.transaction(uid, (tx) => fn({ ...common, findFounder: tx.findFounder, getReceipt: tx.getReceipt, setReceipt: tx.setReceipt }));
    },
    operatorTransaction(deletionRequestId, fn) {
      const r = list().find((x) => x.requestId === deletionRequestId);
      const uid = r ? [...founderStore.db.tgAccounts.entries()].find(([, f]) => f === r.founderId)?.[0] ?? "0" : "0";
      return founderStore.transaction(uid, () => fn({ ...common,
        async removePersonalIdentifiers(founderId) {
          const db = founderStore.db, entry = [...db.tgAccounts.entries()].find(([, f]) => f === founderId);
          if (!entry) throw new Error("Founder has no Telegram link to remove");
          db.tgAccounts.delete(entry[0]);
          const keys = [...db.receipts.keys()].filter((k) => k.startsWith(entry[0] + ":"));
          for (const k of keys) db.receipts.delete(k);
          return { telegramLinks: 1, commandReceipts: keys.length };
        } }));
    }
  };
}
