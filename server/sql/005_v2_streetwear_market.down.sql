-- Rollback for 005. Refuses unless explicitly confirmed AND every Phase C table is empty: market commitments,
-- resolutions and milestone evidence are economic and progression evidence and are never silently discarded.
--   PGOPTIONS="-c gwap.confirm_v2_rollback=yes" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/sql/005_v2_streetwear_market.down.sql
BEGIN;
LOCK TABLE v2_market_commitments, v2_opportunity_resolutions, v2_milestone_evidence IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF current_setting('gwap.confirm_v2_rollback', true) IS DISTINCT FROM 'yes'
     OR EXISTS (SELECT FROM v2_market_commitments) OR EXISTS (SELECT FROM v2_opportunity_resolutions) OR EXISTS (SELECT FROM v2_milestone_evidence) THEN
    RAISE EXCEPTION 'Market rollback refused: confirmation and empty Phase C history required';
  END IF;
END $$;
DROP VIEW v2_market_reconciliation_issues;
DROP TABLE v2_milestone_evidence;
DROP TABLE v2_opportunity_resolutions;
DROP TABLE v2_market_commitments;
DROP FUNCTION v2_milestone_evidence_guard();
DROP FUNCTION v2_opportunity_resolution_guard();
DROP FUNCTION v2_market_commitment_guard();
DELETE FROM v2_schema_meta WHERE migration = '005_v2_streetwear_market';
COMMIT;
