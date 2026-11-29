-- Operation Capital Phase C (OC-A-001 D3/D4): persistent market commitments, immutable opportunity
-- resolutions and milestone evidence for Streetwear & Resale. Additive: migrations 001-004 are untouched,
-- no existing table, constraint or view is altered, and the 004 reconciliation view keeps its meaning.
-- Run after 004, on a disposable database for development. No prices, no XP and no catalog rows are seeded.
BEGIN;
DO $migration$
BEGIN
  IF EXISTS (SELECT FROM v2_schema_meta WHERE migration = '005_v2_streetwear_market') THEN RETURN; END IF;
  IF NOT EXISTS (SELECT FROM v2_schema_meta WHERE migration = '004_v2_operating_cycles') THEN RAISE EXCEPTION 'Apply migration 004 first'; END IF;

  -- One server-committed market per opportunity. The actual market and the forecast are written once, before
  -- any decision, so a retry, refresh or clock change can never reroll them. opportunity_number counts every
  -- opportunity (operated or paused); it is deliberately distinct from v2_operating_cycles.cycle_number.
  CREATE TABLE v2_market_commitments (
    business_id UUID NOT NULL,
    founder_id UUID NOT NULL,
    opportunity_number INT NOT NULL CHECK (opportunity_number >= 1),
    policy_version INT NOT NULL CHECK (policy_version >= 1),
    market TEXT NOT NULL CHECK (market IN ('weak','normal','strong')),
    forecast TEXT NOT NULL CHECK (forecast IN ('weak','normal','strong')),
    committed_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (business_id, opportunity_number),
    FOREIGN KEY (business_id, founder_id) REFERENCES v2_businesses (business_id, owner_founder_id)
  );

  -- Exactly one immutable resolution per commitment. An operated resolution points at the existing operating
  -- receipt (which already carries cost, revenue and both balances); a pause has no receipt, no sale, no XP.
  CREATE TABLE v2_opportunity_resolutions (
    business_id UUID NOT NULL,
    founder_id UUID NOT NULL,
    opportunity_number INT NOT NULL,
    policy_version INT NOT NULL CHECK (policy_version >= 1),
    kind TEXT NOT NULL CHECK (kind IN ('operated','paused')),
    choice_id TEXT NOT NULL CHECK (choice_id IN ('conservative','balanced','aggressive','pause')),
    operating_transaction_id UUID UNIQUE REFERENCES v2_operating_cycles (transaction_id),
    resolved_at TIMESTAMPTZ NOT NULL,
    next_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (business_id, opportunity_number),
    FOREIGN KEY (business_id, opportunity_number) REFERENCES v2_market_commitments (business_id, opportunity_number),
    FOREIGN KEY (business_id, founder_id) REFERENCES v2_businesses (business_id, owner_founder_id),
    CHECK ((kind = 'operated') = (operating_transaction_id IS NOT NULL)),
    CHECK ((kind = 'paused') = (choice_id = 'pause')),
    CHECK (next_at > resolved_at)
  );

  -- Durable evidence for a later XP journal. It records THAT a milestone happened and which verified receipt
  -- proves it. It carries no XP amount and never touches any XP balance; Phase D decides awards.
  CREATE TABLE v2_milestone_evidence (
    founder_id UUID NOT NULL,
    business_id UUID NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('v2_first_business_opened','v2_first_positive_cashflow_cycle')),
    award_key TEXT NOT NULL,
    opening_transaction_id UUID REFERENCES v2_capital_debit_ledger (transaction_id),
    cycle_transaction_id UUID REFERENCES v2_operating_cycles (transaction_id),
    policy_reference TEXT NOT NULL CHECK (length(policy_reference) BETWEEN 1 AND 64),
    occurred_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (founder_id, award_key),
    FOREIGN KEY (business_id, founder_id) REFERENCES v2_businesses (business_id, owner_founder_id),
    CHECK (award_key = 'milestone:' || kind),
    CHECK ((kind = 'v2_first_business_opened') = (opening_transaction_id IS NOT NULL AND cycle_transaction_id IS NULL)),
    CHECK ((kind = 'v2_first_positive_cashflow_cycle') = (cycle_transaction_id IS NOT NULL AND opening_transaction_id IS NULL))
  );

  CREATE FUNCTION v2_market_commitment_guard() RETURNS trigger AS $$
  BEGIN
    IF NEW.opportunity_number <> COALESCE((SELECT max(opportunity_number) FROM v2_market_commitments WHERE business_id = NEW.business_id), 0) + 1 THEN
      RAISE EXCEPTION 'Opportunity numbers must be sequential per business' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM v2_market_commitments c WHERE c.business_id = NEW.business_id AND NOT EXISTS
        (SELECT 1 FROM v2_opportunity_resolutions r WHERE r.business_id = c.business_id AND r.opportunity_number = c.opportunity_number)) THEN
      RAISE EXCEPTION 'Resolve the open opportunity before committing the next' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;

  CREATE FUNCTION v2_opportunity_resolution_guard() RETURNS trigger AS $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM v2_market_commitments c WHERE c.business_id = NEW.business_id AND c.opportunity_number = NEW.opportunity_number
        AND c.founder_id = NEW.founder_id AND c.policy_version = NEW.policy_version AND c.committed_at <= NEW.resolved_at) THEN
      RAISE EXCEPTION 'Resolution must match its committed opportunity' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.kind = 'operated' AND NOT EXISTS (SELECT 1 FROM v2_operating_cycles c WHERE c.transaction_id = NEW.operating_transaction_id
        AND c.business_id = NEW.business_id AND c.founder_id = NEW.founder_id AND c.settled_at = NEW.resolved_at
        AND c.next_at = NEW.next_at AND c.policy_version = NEW.policy_version AND c.choice_id = NEW.choice_id) THEN
      RAISE EXCEPTION 'Operated resolution must match its operating receipt' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;

  CREATE FUNCTION v2_milestone_evidence_guard() RETURNS trigger AS $$
  BEGIN
    IF NEW.kind = 'v2_first_business_opened' THEN
      IF NOT EXISTS (SELECT 1 FROM v2_capital_debit_ledger d WHERE d.transaction_id = NEW.opening_transaction_id
          AND d.business_id = NEW.business_id AND d.founder_id = NEW.founder_id) THEN
        RAISE EXCEPTION 'Opening evidence must reference the business opening debit' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM v2_operating_cycles c WHERE c.transaction_id = NEW.cycle_transaction_id
          AND c.business_id = NEW.business_id AND c.founder_id = NEW.founder_id AND c.revenue_g > c.cost_g
          AND NOT EXISTS (SELECT 1 FROM v2_operating_cycles p WHERE p.business_id = c.business_id AND p.cycle_number < c.cycle_number AND p.revenue_g > p.cost_g)) THEN
      RAISE EXCEPTION 'Profit evidence must reference the first profitable operating receipt' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;

  CREATE TRIGGER v2_market_commitment_sequence BEFORE INSERT ON v2_market_commitments
    FOR EACH ROW EXECUTE FUNCTION v2_market_commitment_guard();
  CREATE TRIGGER v2_market_commitments_append_only BEFORE UPDATE OR DELETE ON v2_market_commitments
    FOR EACH ROW EXECUTE FUNCTION v2_reject_mutation();
  CREATE TRIGGER v2_opportunity_resolution_match BEFORE INSERT ON v2_opportunity_resolutions
    FOR EACH ROW EXECUTE FUNCTION v2_opportunity_resolution_guard();
  CREATE TRIGGER v2_opportunity_resolutions_append_only BEFORE UPDATE OR DELETE ON v2_opportunity_resolutions
    FOR EACH ROW EXECUTE FUNCTION v2_reject_mutation();
  CREATE TRIGGER v2_milestone_evidence_source BEFORE INSERT ON v2_milestone_evidence
    FOR EACH ROW EXECUTE FUNCTION v2_milestone_evidence_guard();
  CREATE TRIGGER v2_milestone_evidence_append_only BEFORE UPDATE OR DELETE ON v2_milestone_evidence
    FOR EACH ROW EXECUTE FUNCTION v2_reject_mutation();

  -- A separate reconciliation view: the existing capital identity (migration 004) is unchanged, because an
  -- operated opportunity settles through the existing operating receipt and a pause moves no capital.
  -- Every row returned is a defect. Expected result: zero rows.
  CREATE VIEW v2_market_reconciliation_issues AS
    SELECT c.founder_id, 'streetwear_cycle_without_resolution'::text AS issue FROM v2_operating_cycles c
      JOIN v2_businesses b ON b.business_id = c.business_id AND b.template_version = 2 AND b.business_type_id = 'online-fashion-shop'
      WHERE NOT EXISTS (SELECT 1 FROM v2_opportunity_resolutions r WHERE r.operating_transaction_id = c.transaction_id)
    UNION ALL
    SELECT c.founder_id, 'more_than_one_open_opportunity' FROM v2_market_commitments c
      WHERE NOT EXISTS (SELECT 1 FROM v2_opportunity_resolutions r WHERE r.business_id = c.business_id AND r.opportunity_number = c.opportunity_number)
      GROUP BY c.business_id, c.founder_id HAVING count(*) > 1
    UNION ALL
    SELECT b.owner_founder_id, 'streetwear_opening_milestone_missing' FROM v2_businesses b
      WHERE b.template_version = 2 AND b.business_type_id = 'online-fashion-shop'
        AND NOT EXISTS (SELECT 1 FROM v2_milestone_evidence m WHERE m.founder_id = b.owner_founder_id AND m.kind = 'v2_first_business_opened')
    UNION ALL
    SELECT DISTINCT c.founder_id, 'first_profit_milestone_missing' FROM v2_operating_cycles c
      JOIN v2_businesses b ON b.business_id = c.business_id AND b.template_version = 2 AND b.business_type_id = 'online-fashion-shop'
      WHERE c.revenue_g > c.cost_g
        AND NOT EXISTS (SELECT 1 FROM v2_milestone_evidence m WHERE m.founder_id = c.founder_id AND m.kind = 'v2_first_positive_cashflow_cycle');

  INSERT INTO v2_schema_meta (migration, contract_versions)
    VALUES ('005_v2_streetwear_market', '{"marketCommitment":1,"opportunityResolution":1,"milestoneEvidence":1}');
END;
$migration$;
COMMIT;
