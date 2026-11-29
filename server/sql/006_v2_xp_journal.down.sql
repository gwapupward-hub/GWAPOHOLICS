-- Rollback for 006. Refuses unless explicitly confirmed AND the XP journal is empty: awards are progression evidence
-- and are never silently discarded.
--   PGOPTIONS="-c gwap.confirm_v2_rollback=yes" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/sql/006_v2_xp_journal.down.sql
BEGIN;
LOCK TABLE v2_xp_awards IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF current_setting('gwap.confirm_v2_rollback', true) IS DISTINCT FROM 'yes' OR EXISTS (SELECT FROM v2_xp_awards) THEN
    RAISE EXCEPTION 'XP rollback refused: confirmation and an empty journal required';
  END IF;
END $$;
DROP VIEW v2_xp_pending_entitlements;
DROP VIEW v2_xp_reconciliation_issues;
DROP VIEW v2_xp_totals;
DROP TABLE v2_xp_awards;
DROP FUNCTION v2_xp_award_guard();
DELETE FROM v2_schema_meta WHERE migration = '006_v2_xp_journal';
COMMIT;
