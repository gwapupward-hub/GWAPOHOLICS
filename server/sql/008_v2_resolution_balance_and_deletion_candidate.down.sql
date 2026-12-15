-- Rollback for DRAFT 008. Refuses unless explicitly confirmed, no deletion request exists and no resolution carries a
-- balance (dropping the column would destroy evidence).
--   PGOPTIONS="-c gwap.confirm_v2_rollback=yes" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/sql/008_v2_resolution_balance_and_deletion_candidate.down.sql
BEGIN;
LOCK TABLE v2_account_deletion_requests, v2_opportunity_resolutions IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF current_setting('gwap.confirm_v2_rollback', true) IS DISTINCT FROM 'yes'
     OR EXISTS (SELECT FROM v2_account_deletion_requests)
     OR EXISTS (SELECT FROM v2_opportunity_resolutions WHERE balance_at_resolution_g IS NOT NULL) THEN
    RAISE EXCEPTION 'Migration 008 rollback refused: confirmation, no deletion requests and no balance evidence required';
  END IF;
END $$;
DROP TABLE v2_account_deletion_requests;
DROP FUNCTION v2_deletion_request_transition();
DROP TRIGGER v2_comeback_requires_business ON v2_recovery_receipts;
DROP FUNCTION v2_comeback_business_guard();
DROP TRIGGER v2_resolution_balance_match ON v2_opportunity_resolutions;
DROP FUNCTION v2_resolution_balance_guard();
ALTER TABLE v2_opportunity_resolutions DROP COLUMN balance_at_resolution_g;
DELETE FROM v2_schema_meta WHERE migration = '008_v2_resolution_balance_and_deletion_candidate';
COMMIT;
