-- DRAFT — Operation Financial Resilience (OC-E-001 E1-E3) recovery candidate. NOT APPROVED FOR ANY HOSTED DATABASE.
-- Disposable local and CI databases only. Migrations 001-006 are untouched.
--
-- Additive tables: canonical server-issued assessments, their immutable results, and founder-bound recovery receipts.
-- The one non-additive statement replaces the capital-identity view so that recovery credits are part of the identity
-- (capital = Origin credits - opening debits + operating net - upgrades + recovery credits); the rollback restores the
-- migration-004 definition exactly. No XP column exists anywhere: recovery never pays XP.
BEGIN;
DO $migration$
BEGIN
  IF EXISTS (SELECT FROM v2_schema_meta WHERE migration = '007_v2_recovery_candidate') THEN RETURN; END IF;
  IF NOT EXISTS (SELECT FROM v2_schema_meta WHERE migration = '006_v2_xp_journal') THEN RAISE EXCEPTION 'Apply migration 006 first'; END IF;

  CREATE TABLE v2_recovery_assessments (
    assessment_id UUID PRIMARY KEY,
    founder_id UUID NOT NULL REFERENCES v2_founders (founder_id),
    kind TEXT NOT NULL CHECK (kind IN ('comeback', 'sponsored', 'discipline')),
    question_set_version INT NOT NULL CHECK (question_set_version = 1),
    questions JSONB NOT NULL CHECK (jsonb_typeof(questions) = 'array' AND jsonb_array_length(questions) = 10),
    issued_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    UNIQUE (assessment_id, founder_id, kind),
    CHECK (expires_at > issued_at AND expires_at <= issued_at + interval '30 minutes')
  );
  CREATE TABLE v2_recovery_assessment_results (
    assessment_id UUID PRIMARY KEY,
    founder_id UUID NOT NULL,
    kind TEXT NOT NULL,
    correct INT NOT NULL CHECK (correct BETWEEN 0 AND 10),
    total INT NOT NULL CHECK (total = 10),
    score INT NOT NULL CHECK (score = correct * 10),
    passed BOOLEAN NOT NULL,
    submitted_at TIMESTAMPTZ NOT NULL,
    CHECK (passed = (score >= 80)),
    FOREIGN KEY (assessment_id, founder_id, kind) REFERENCES v2_recovery_assessments (assessment_id, founder_id, kind),
    UNIQUE (assessment_id, founder_id, kind)
  );
  CREATE TABLE v2_recovery_receipts (
    receipt_id UUID PRIMARY KEY,
    founder_id UUID NOT NULL REFERENCES v2_founders (founder_id),
    kind TEXT NOT NULL CHECK (kind IN ('comeback', 'sponsored')),
    sequence INT NOT NULL CHECK (sequence >= 1),
    assessment_id UUID NOT NULL UNIQUE,
    policy_version INT NOT NULL CHECK (policy_version = 1),
    score INT NOT NULL CHECK (score BETWEEN 80 AND 100),
    balance_before_g INT NOT NULL CHECK (balance_before_g BETWEEN 0 AND 99),
    credit_g INT NOT NULL CHECK (credit_g BETWEEN 1 AND 250),
    economic_denial TEXT CHECK (economic_denial IS NULL OR economic_denial = 'economic_ineligibility'),
    occurred_at TIMESTAMPTZ NOT NULL,
    UNIQUE (founder_id, kind, sequence),
    FOREIGN KEY (assessment_id, founder_id, kind) REFERENCES v2_recovery_assessment_results (assessment_id, founder_id, kind),
    CHECK (kind <> 'comeback' OR (sequence <= 2 AND credit_g <= 250 - balance_before_g)),
    CHECK (kind <> 'sponsored' OR credit_g <= 20)
  );

  -- Database-level twin of the policy: the receipt's own assessment passed and is fresh, and the founder's grant and
  -- Sponsored histories stay inside every approved limit even if application code were wrong.
  CREATE FUNCTION v2_recovery_receipt_guard() RETURNS trigger AS $$
  DECLARE r RECORD; grants INT; granted INT; last_grant TIMESTAMPTZ; last_sponsor TIMESTAMPTZ; active INT; active_sum INT; ceiling INT; payout INT;
  BEGIN
    SELECT * INTO r FROM v2_recovery_assessment_results WHERE assessment_id = NEW.assessment_id;
    IF NOT r.passed OR r.score <> NEW.score OR r.submitted_at > NEW.occurred_at OR NEW.occurred_at - r.submitted_at > interval '60 minutes' THEN
      RAISE EXCEPTION 'Recovery receipt needs its own fresh passed assessment' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('gwap:v2:recovery:' || NEW.founder_id::text, 0));
    SELECT count(*), coalesce(sum(credit_g), 0), max(occurred_at) INTO grants, granted, last_grant FROM v2_recovery_receipts WHERE founder_id = NEW.founder_id AND kind = 'comeback';
    IF NEW.kind = 'comeback' THEN
      IF grants >= 2 OR granted + NEW.credit_g > 500 OR NEW.credit_g <> least(250 - NEW.balance_before_g, 500 - granted) OR NEW.sequence <> grants + 1
         OR (last_grant IS NOT NULL AND NEW.occurred_at - last_grant < interval '7 days') THEN
        RAISE EXCEPTION 'Comeback outside its limits' USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      -- NULL-safe: a plain '=' against a NULL denial would make this whole test NULL and silently accept the receipt.
      IF NOT (grants >= 2 OR granted >= 500 OR NEW.economic_denial IS NOT DISTINCT FROM 'economic_ineligibility') THEN
        RAISE EXCEPTION 'Sponsored needs exhausted Comeback grants or durable economic ineligibility' USING ERRCODE = 'check_violation';
      END IF;
      SELECT max(occurred_at) INTO last_sponsor FROM v2_recovery_receipts WHERE founder_id = NEW.founder_id AND kind = 'sponsored';
      SELECT count(*), coalesce(sum(credit_g), 0) INTO active, active_sum FROM v2_recovery_receipts
        WHERE founder_id = NEW.founder_id AND kind = 'sponsored' AND NEW.occurred_at - occurred_at < interval '7 days';
      ceiling := CASE active WHEN 0 THEN 20 WHEN 1 THEN 10 WHEN 2 THEN 5 ELSE 0 END;
      payout := CASE WHEN NEW.score < 80 THEN 0 ELSE floor(ceiling * (NEW.score - 60) / 40.0)::int END;
      IF (last_sponsor IS NOT NULL AND NEW.occurred_at - last_sponsor < interval '24 hours') OR NEW.credit_g <> least(35 - active_sum, payout)
         OR NEW.sequence <> (SELECT count(*) + 1 FROM v2_recovery_receipts WHERE founder_id = NEW.founder_id AND kind = 'sponsored') THEN
        RAISE EXCEPTION 'Sponsored outside its limits' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;
  CREATE TRIGGER v2_recovery_receipt_source BEFORE INSERT ON v2_recovery_receipts FOR EACH ROW EXECUTE FUNCTION v2_recovery_receipt_guard();
  CREATE TRIGGER v2_recovery_assessments_append_only BEFORE UPDATE OR DELETE ON v2_recovery_assessments FOR EACH ROW EXECUTE FUNCTION v2_reject_mutation();
  CREATE TRIGGER v2_recovery_results_append_only BEFORE UPDATE OR DELETE ON v2_recovery_assessment_results FOR EACH ROW EXECUTE FUNCTION v2_reject_mutation();
  CREATE TRIGGER v2_recovery_receipts_append_only BEFORE UPDATE OR DELETE ON v2_recovery_receipts FOR EACH ROW EXECUTE FUNCTION v2_reject_mutation();

  -- Capital identity, extended by recovery credits (same columns and issue names as migration 004).
  CREATE OR REPLACE VIEW v2_origin_reconciliation_issues AS
    SELECT founder_id, issue FROM v2_opening_reconciliation_issues WHERE issue <> 'balance_differs_from_net_ledger'
    UNION ALL
    SELECT a.founder_id, 'balance_differs_from_net_ledger'::text FROM v2_capital_accounts a
      WHERE a.balance_g <> COALESCE((SELECT SUM(credit_delta_g) FROM v2_capital_credit_ledger WHERE founder_id = a.founder_id), 0)
        - COALESCE((SELECT SUM(amount_g) FROM v2_capital_debit_ledger WHERE founder_id = a.founder_id), 0)
        + COALESCE((SELECT SUM(revenue_g - cost_g) FROM v2_operating_cycles WHERE founder_id = a.founder_id), 0)
        - COALESCE((SELECT SUM(cost_g) FROM v2_capacity_upgrades WHERE founder_id = a.founder_id), 0)
        + COALESCE((SELECT SUM(credit_g) FROM v2_recovery_receipts WHERE founder_id = a.founder_id), 0);

  -- Every row is a defect. Expected: zero rows.
  CREATE VIEW v2_recovery_reconciliation_issues AS
    SELECT founder_id, 'comeback_limit_exceeded'::text AS issue FROM v2_recovery_receipts WHERE kind = 'comeback'
      GROUP BY founder_id HAVING count(*) > 2 OR sum(credit_g) > 500
    UNION ALL
    SELECT a.founder_id, 'sponsored_rolling_week_exceeded' FROM v2_recovery_receipts a
      WHERE a.kind = 'sponsored' AND (SELECT sum(b.credit_g) FROM v2_recovery_receipts b WHERE b.founder_id = a.founder_id AND b.kind = 'sponsored'
        AND b.occurred_at <= a.occurred_at AND a.occurred_at - b.occurred_at < interval '7 days') > 35
    UNION ALL
    SELECT r.founder_id, 'receipt_without_passed_assessment' FROM v2_recovery_receipts r
      LEFT JOIN v2_recovery_assessment_results x ON x.assessment_id = r.assessment_id WHERE x.passed IS DISTINCT FROM true;

  INSERT INTO v2_schema_meta (migration, contract_versions) VALUES ('007_v2_recovery_candidate', '{"recoveryCandidate":1,"draft":true}');
END;
$migration$;
COMMIT;
