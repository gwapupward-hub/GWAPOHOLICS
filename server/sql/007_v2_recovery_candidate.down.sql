-- Rollback for DRAFT 007. Refuses unless explicitly confirmed AND no assessment or receipt exists. Restores the
-- migration-004 capital-identity view exactly.
--   PGOPTIONS="-c gwap.confirm_v2_rollback=yes" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/sql/007_v2_recovery_candidate.down.sql
BEGIN;
LOCK TABLE v2_recovery_receipts, v2_recovery_assessment_results, v2_recovery_assessments IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF current_setting('gwap.confirm_v2_rollback', true) IS DISTINCT FROM 'yes'
     OR EXISTS (SELECT FROM v2_recovery_receipts) OR EXISTS (SELECT FROM v2_recovery_assessment_results) OR EXISTS (SELECT FROM v2_recovery_assessments) THEN
    RAISE EXCEPTION 'Recovery rollback refused: confirmation and empty recovery tables required';
  END IF;
END $$;
CREATE OR REPLACE VIEW v2_origin_reconciliation_issues AS
  SELECT founder_id,issue FROM v2_opening_reconciliation_issues WHERE issue <> 'balance_differs_from_net_ledger'
  UNION ALL
  SELECT a.founder_id,'balance_differs_from_net_ledger'::text FROM v2_capital_accounts a
    WHERE a.balance_g <> COALESCE((SELECT SUM(credit_delta_g) FROM v2_capital_credit_ledger WHERE founder_id=a.founder_id),0)
      - COALESCE((SELECT SUM(amount_g) FROM v2_capital_debit_ledger WHERE founder_id=a.founder_id),0)
      + COALESCE((SELECT SUM(revenue_g-cost_g) FROM v2_operating_cycles WHERE founder_id=a.founder_id),0)
      - COALESCE((SELECT SUM(cost_g) FROM v2_capacity_upgrades WHERE founder_id=a.founder_id),0);
DROP VIEW v2_recovery_reconciliation_issues;
DROP TABLE v2_recovery_receipts;
DROP TABLE v2_recovery_assessment_results;
DROP TABLE v2_recovery_assessments;
DROP FUNCTION v2_recovery_receipt_guard();
DELETE FROM v2_schema_meta WHERE migration = '007_v2_recovery_candidate';
COMMIT;
