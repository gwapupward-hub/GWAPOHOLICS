-- Operation Capital Phase D (OC-A-001 D6): the authoritative, append-only founder XP journal.
-- Additive: migrations 001-005 are untouched; no existing table, constraint or view changes. Legacy
-- v2_operating_cycles.xp (the per-cycle XP of the superseded Phase 2.1-C fixture) is NOT read, converted or
-- combined: this journal is the only XP of record from this migration on. Nothing is awarded here, no XP is
-- backfilled, and historical founders are only REPORTED (v2_xp_pending_entitlements) for a founder decision.
-- Run after 005, on a disposable database for development.
BEGIN;
DO $migration$
BEGIN
  IF EXISTS (SELECT FROM v2_schema_meta WHERE migration = '006_v2_xp_journal') THEN RETURN; END IF;
  IF NOT EXISTS (SELECT FROM v2_schema_meta WHERE migration = '005_v2_streetwear_market') THEN RAISE EXCEPTION 'Apply migration 005 first'; END IF;

  -- One immutable row per award. The primary key makes a second award for the same founder and key impossible, so
  -- retries and concurrent requests cannot pay twice. The CHECK fixes key, amount and source family per (policy
  -- version, kind): an award can only exist as one of the eight approved awards, at its approved amount.
  CREATE TABLE v2_xp_awards (
    founder_id UUID NOT NULL REFERENCES v2_founders (founder_id),
    award_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('v1_quest_first_completion','v1_graduation','v2_first_business_opened','v2_first_positive_cashflow_cycle')),
    quest_id TEXT,
    policy_version INT NOT NULL CHECK (policy_version = 1),
    amount_xp INT NOT NULL,
    quest_run_id UUID,
    quest_case_id TEXT,
    graduation_run_id UUID,
    milestone_key TEXT,
    evidence_at TIMESTAMPTZ NOT NULL,
    awarded_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (founder_id, award_key),
    CHECK (evidence_at <= awarded_at),
    CHECK (
      (kind = 'v1_quest_first_completion' AND amount_xp = 75
        AND quest_id IN ('streaming-pivot','brand-backlash','supply-shock','founder-runway','inflation-trap')
        AND award_key = 'quest:' || quest_id AND quest_run_id IS NOT NULL AND quest_case_id = quest_id
        AND graduation_run_id IS NULL AND milestone_key IS NULL)
      OR (kind = 'v1_graduation' AND amount_xp = 400 AND quest_id IS NULL AND award_key = 'v1:graduated'
        AND graduation_run_id IS NOT NULL AND quest_run_id IS NULL AND quest_case_id IS NULL AND milestone_key IS NULL)
      OR (kind = 'v2_first_business_opened' AND amount_xp = 200 AND quest_id IS NULL AND award_key = 'milestone:v2_first_business_opened'
        AND milestone_key = award_key AND quest_run_id IS NULL AND quest_case_id IS NULL AND graduation_run_id IS NULL)
      OR (kind = 'v2_first_positive_cashflow_cycle' AND amount_xp = 100 AND quest_id IS NULL AND award_key = 'milestone:v2_first_positive_cashflow_cycle'
        AND milestone_key = award_key AND quest_run_id IS NULL AND quest_case_id IS NULL AND graduation_run_id IS NULL)
    ),
    -- Canonical sources: the persisted quest result, the finalization receipt, and the Phase C milestone evidence.
    FOREIGN KEY (quest_run_id, quest_case_id) REFERENCES v2_origin_quest_results (origin_run_id, case_id),
    FOREIGN KEY (graduation_run_id) REFERENCES v2_origin_settlements (origin_run_id),
    FOREIGN KEY (founder_id, milestone_key) REFERENCES v2_milestone_evidence (founder_id, award_key)
  );

  -- Ownership, "first" and prerequisite validation. Foreign keys prove the source exists; this proves it belongs to
  -- the same founder, is the founder's FIRST such event, is the exact event that is being paid for, and that the
  -- award order (quests, graduation, business, first profit) was respected.
  CREATE FUNCTION v2_xp_award_guard() RETURNS trigger AS $$
  DECLARE src_founder UUID; src_at TIMESTAMPTZ; quests INT;
  BEGIN
    IF NEW.kind = 'v1_quest_first_completion' THEN
      SELECT q.founder_id, q.completed_at INTO src_founder, src_at FROM v2_origin_quest_results q
        WHERE q.origin_run_id = NEW.quest_run_id AND q.case_id = NEW.quest_case_id;
      IF src_founder IS DISTINCT FROM NEW.founder_id OR src_at IS DISTINCT FROM NEW.evidence_at THEN
        RAISE EXCEPTION 'Quest XP must reference this founder''s own quest result' USING ERRCODE = 'check_violation';
      END IF;
      IF EXISTS (SELECT 1 FROM v2_origin_quest_results q WHERE q.founder_id = NEW.founder_id AND q.case_id = NEW.quest_case_id
          AND (q.completed_at < src_at OR (q.completed_at = src_at AND q.origin_run_id <> NEW.quest_run_id))) THEN
        RAISE EXCEPTION 'Quest XP is only for the first completion of that quest' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NEW.kind = 'v1_graduation' THEN
      SELECT s.founder_id, s.settled_at INTO src_founder, src_at FROM v2_origin_settlements s WHERE s.origin_run_id = NEW.graduation_run_id;
      IF src_founder IS DISTINCT FROM NEW.founder_id OR src_at IS DISTINCT FROM NEW.evidence_at THEN
        RAISE EXCEPTION 'Graduation XP must reference this founder''s own finalization' USING ERRCODE = 'check_violation';
      END IF;
      IF EXISTS (SELECT 1 FROM v2_origin_settlements s WHERE s.founder_id = NEW.founder_id AND s.origin_run_id <> NEW.graduation_run_id
          AND s.settled_at <= src_at) THEN
        RAISE EXCEPTION 'Graduation XP is only for the first finalized run' USING ERRCODE = 'check_violation';
      END IF;
      SELECT count(*) INTO quests FROM v2_xp_awards a WHERE a.founder_id = NEW.founder_id AND a.kind = 'v1_quest_first_completion';
      IF quests <> 5 THEN RAISE EXCEPTION 'Graduation XP needs all five quest awards first' USING ERRCODE = 'check_violation'; END IF;
    ELSE
      SELECT m.founder_id, m.occurred_at INTO src_founder, src_at FROM v2_milestone_evidence m
        WHERE m.founder_id = NEW.founder_id AND m.award_key = NEW.milestone_key AND m.kind = NEW.kind;
      IF src_founder IS NULL OR src_at IS DISTINCT FROM NEW.evidence_at THEN
        RAISE EXCEPTION 'Milestone XP must reference this founder''s own milestone evidence' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.kind = 'v2_first_business_opened' AND NOT EXISTS (SELECT 1 FROM v2_xp_awards a WHERE a.founder_id = NEW.founder_id AND a.kind = 'v1_graduation') THEN
        RAISE EXCEPTION 'Business XP needs the graduation award first' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.kind = 'v2_first_positive_cashflow_cycle' AND NOT EXISTS (SELECT 1 FROM v2_xp_awards a WHERE a.founder_id = NEW.founder_id AND a.kind = 'v2_first_business_opened') THEN
        RAISE EXCEPTION 'First-profit XP needs the business award first' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;

  CREATE TRIGGER v2_xp_award_source BEFORE INSERT ON v2_xp_awards FOR EACH ROW EXECUTE FUNCTION v2_xp_award_guard();
  CREATE TRIGGER v2_xp_awards_append_only BEFORE UPDATE OR DELETE ON v2_xp_awards FOR EACH ROW EXECUTE FUNCTION v2_reject_mutation();

  -- Derived, never cached: the total is always the sum of at most eight immutable rows.
  CREATE VIEW v2_xp_totals AS
    SELECT founder_id, sum(amount_xp)::int AS total_xp, count(*)::int AS awards FROM v2_xp_awards GROUP BY founder_id;

  -- Every row is a defect. Expected result: zero rows. Independent of G, of the capital ledger and of legacy cycle XP.
  CREATE VIEW v2_xp_reconciliation_issues AS
    SELECT a.founder_id, 'xp_prerequisite_missing'::text AS issue FROM v2_xp_awards a
      WHERE (a.kind = 'v1_graduation' AND (SELECT count(*) FROM v2_xp_awards q WHERE q.founder_id = a.founder_id AND q.kind = 'v1_quest_first_completion') <> 5)
         OR (a.kind = 'v2_first_business_opened' AND NOT EXISTS (SELECT 1 FROM v2_xp_awards g WHERE g.founder_id = a.founder_id AND g.kind = 'v1_graduation'))
         OR (a.kind = 'v2_first_positive_cashflow_cycle' AND NOT EXISTS (SELECT 1 FROM v2_xp_awards b WHERE b.founder_id = a.founder_id AND b.kind = 'v2_first_business_opened'))
    UNION ALL
    SELECT a.founder_id, 'xp_source_does_not_belong_to_founder' FROM v2_xp_awards a
      LEFT JOIN v2_origin_quest_results q ON q.origin_run_id = a.quest_run_id AND q.case_id = a.quest_case_id
      LEFT JOIN v2_origin_settlements s ON s.origin_run_id = a.graduation_run_id
      WHERE (a.kind = 'v1_quest_first_completion' AND q.founder_id IS DISTINCT FROM a.founder_id)
         OR (a.kind = 'v1_graduation' AND s.founder_id IS DISTINCT FROM a.founder_id)
    UNION ALL
    SELECT a.founder_id, 'xp_not_first_completion' FROM v2_xp_awards a
      JOIN v2_origin_quest_results q ON q.origin_run_id = a.quest_run_id AND q.case_id = a.quest_case_id
      WHERE a.kind = 'v1_quest_first_completion' AND EXISTS (SELECT 1 FROM v2_origin_quest_results e
        WHERE e.founder_id = a.founder_id AND e.case_id = a.quest_case_id AND e.completed_at < q.completed_at)
    UNION ALL
    SELECT founder_id, 'xp_total_exceeds_policy_maximum' FROM v2_xp_totals WHERE total_xp > 1075;

  -- INFORMATIONAL, not a defect: verified sources that have no award because the event predates the journal. These are
  -- the historical entitlements that need a founder decision; nothing here is ever awarded automatically.
  CREATE VIEW v2_xp_pending_entitlements AS
    SELECT q.founder_id, 'quest:' || q.case_id AS award_key, 75 AS amount_xp FROM v2_origin_quest_results q
      WHERE NOT EXISTS (SELECT 1 FROM v2_origin_quest_results e WHERE e.founder_id = q.founder_id AND e.case_id = q.case_id AND e.completed_at < q.completed_at)
        AND NOT EXISTS (SELECT 1 FROM v2_xp_awards a WHERE a.founder_id = q.founder_id AND a.award_key = 'quest:' || q.case_id)
    UNION ALL
    SELECT o.founder_id, 'v1:graduated', 400 FROM v2_origin_qualification o
      WHERE o.graduated_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM v2_xp_awards a WHERE a.founder_id = o.founder_id AND a.award_key = 'v1:graduated')
    UNION ALL
    SELECT m.founder_id, m.award_key, CASE m.kind WHEN 'v2_first_business_opened' THEN 200 ELSE 100 END FROM v2_milestone_evidence m
      WHERE NOT EXISTS (SELECT 1 FROM v2_xp_awards a WHERE a.founder_id = m.founder_id AND a.award_key = m.award_key);

  INSERT INTO v2_schema_meta (migration, contract_versions) VALUES ('006_v2_xp_journal', '{"xpJournal":1}');
END;
$migration$;
COMMIT;
