-- GWAPOHOLICS Operation Capital Phase D: READ-ONLY aggregate review of verified history that predates the XP journal.
-- It returns counts only, never a founder, player, run, receipt, source or Telegram identifier, and it changes nothing:
-- no XP is awarded, converted, combined with legacy cycle XP or backfilled by anything in this repository. Each pending
-- row is a founder decision (FD-D1) that needs a separately authorized, reviewed procedure.
-- Run only against a disposable database or a restored copy:  psql -X -v ON_ERROR_STOP=1 "$DATABASE_URL" -f scripts/audit-xp-entitlements.sql
BEGIN TRANSACTION READ ONLY;
SELECT award_key, count(*)::int AS founders_pending, (count(*) * min(amount_xp))::int AS xp_if_ratified
  FROM public.v2_xp_pending_entitlements GROUP BY award_key ORDER BY award_key;
SELECT (SELECT count(*)::int FROM public.v2_xp_reconciliation_issues) AS journal_defects,
       (SELECT count(*)::int FROM public.v2_xp_totals) AS founders_with_xp,
       (SELECT coalesce(sum(total_xp), 0)::int FROM public.v2_xp_totals) AS xp_issued,
       (SELECT count(DISTINCT founder_id)::int FROM public.v2_xp_pending_entitlements) AS founders_with_pending;
COMMIT;
