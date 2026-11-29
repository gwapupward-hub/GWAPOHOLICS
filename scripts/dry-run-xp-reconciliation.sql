-- OC-D-002 dry-run ONLY. Private operator evidence on a restored disposable database.
-- Never use production or share founder IDs. No writes, no legacy XP or capital-derived entitlements.
-- The statement between BEGIN and COMMIT is also executed verbatim by scripts/xp-reconciliation-rehearsal.mjs inside
-- its locked apply transaction, so the dry run and the rehearsal can never disagree about what is owed.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH canonical AS (
 SELECT founder_id, 'quest:'||case_id AS award_key, 75 AS amount_xp,
        origin_run_id::text AS source_id, completed_at AS evidence_at
 FROM public.v2_origin_quest_results
 WHERE case_id IN ('streaming-pivot','brand-backlash','supply-shock','founder-runway','inflation-trap')
 UNION ALL
 SELECT founder_id,'v1:graduated',400,origin_run_id::text,settled_at FROM public.v2_origin_settlements
 UNION ALL
 SELECT founder_id,award_key,CASE kind WHEN 'v2_first_business_opened' THEN 200 ELSE 100 END,
        award_key,occurred_at FROM public.v2_milestone_evidence
 WHERE kind IN ('v2_first_business_opened','v2_first_positive_cashflow_cycle')
), ranked AS (
 SELECT *, dense_rank() OVER (PARTITION BY founder_id,award_key ORDER BY evidence_at) AS r
 FROM canonical
), first_sources AS (
 SELECT founder_id,award_key,min(amount_xp) AS amount_xp,min(source_id) AS source_id,
        min(evidence_at) AS evidence_at,count(*) AS ties
 FROM ranked WHERE r=1 GROUP BY founder_id,award_key
), existing AS (
 SELECT founder_id,award_key,amount_xp,evidence_at,
        coalesce(quest_run_id::text,graduation_run_id::text,milestone_key) AS source_id
 FROM public.v2_xp_awards
), defects AS (
 SELECT founder_id,issue FROM public.v2_xp_reconciliation_issues
 UNION ALL SELECT founder_id,issue FROM public.v2_market_reconciliation_issues
 UNION ALL SELECT founder_id,'capital_'||issue FROM public.v2_origin_reconciliation_issues
 UNION ALL SELECT s.founder_id,'invalid_finalized_run_evidence' FROM public.v2_origin_settlements s
 LEFT JOIN public.v2_origin_runs r ON r.origin_run_id=s.origin_run_id AND r.founder_id=s.founder_id
 WHERE r.status IS DISTINCT FROM 'finalized' OR
 (SELECT count(*) FROM public.v2_origin_quest_results q WHERE q.origin_run_id=s.origin_run_id
 AND q.founder_id=s.founder_id AND q.completed_at<=s.settled_at
 AND q.case_id IN ('streaming-pivot','brand-backlash','supply-shock','founder-runway','inflation-trap'))<>5
 UNION ALL SELECT m.founder_id,'invalid_milestone_evidence' FROM public.v2_milestone_evidence m
 WHERE (m.kind='v2_first_business_opened' AND NOT EXISTS (SELECT 1 FROM public.v2_capital_debit_ledger d
   WHERE d.transaction_id=m.opening_transaction_id AND d.business_id=m.business_id AND d.founder_id=m.founder_id))
 OR (m.kind='v2_first_positive_cashflow_cycle' AND NOT EXISTS (SELECT 1 FROM public.v2_operating_cycles c
   WHERE c.transaction_id=m.cycle_transaction_id AND c.business_id=m.business_id AND c.founder_id=m.founder_id AND c.revenue_g>c.cost_g
   AND NOT EXISTS (SELECT 1 FROM public.v2_operating_cycles p WHERE p.business_id=c.business_id AND p.cycle_number<c.cycle_number AND p.revenue_g>p.cost_g)))
 UNION ALL SELECT founder_id,'ambiguous_first_source' FROM first_sources WHERE ties<>1
 UNION ALL SELECT e.founder_id,'journal_source_mismatch' FROM existing e
 LEFT JOIN first_sources s USING(founder_id,award_key)
 WHERE s.award_key IS NULL OR e.source_id IS DISTINCT FROM s.source_id
 OR e.evidence_at IS DISTINCT FROM s.evidence_at OR e.amount_xp<>s.amount_xp
 UNION ALL SELECT s.founder_id,'graduation_missing_quest_evidence' FROM first_sources s
 WHERE s.award_key='v1:graduated' AND
 (SELECT count(*) FROM first_sources q WHERE q.founder_id=s.founder_id AND q.award_key LIKE 'quest:%' AND q.evidence_at<=s.evidence_at)<>5
 UNION ALL SELECT s.founder_id,'milestone_missing_prior_evidence' FROM first_sources s
 WHERE s.award_key LIKE 'milestone:%' AND NOT EXISTS (
 SELECT 1 FROM first_sources p WHERE p.founder_id=s.founder_id AND p.evidence_at<=s.evidence_at
 AND p.award_key=CASE WHEN s.award_key='milestone:v2_first_business_opened' THEN 'v1:graduated' ELSE 'milestone:v2_first_business_opened' END)
 UNION ALL SELECT q.founder_id,'qualification_without_finalization' FROM public.v2_origin_qualification q
 WHERE q.graduated_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM first_sources s WHERE s.founder_id=q.founder_id AND s.award_key='v1:graduated')
 UNION ALL SELECT s.founder_id,'finalization_without_qualification' FROM first_sources s
 WHERE s.award_key='v1:graduated' AND NOT EXISTS (SELECT 1 FROM public.v2_origin_qualification q WHERE q.founder_id=s.founder_id AND q.graduated_at IS NOT NULL)
), pending AS (
 SELECT s.* FROM first_sources s LEFT JOIN existing e USING(founder_id,award_key)
 WHERE e.award_key IS NULL
), report AS (
 SELECT f.founder_id,coalesce(t.total_xp,0) AS before_xp,
 coalesce((SELECT sum(p.amount_xp) FROM pending p WHERE p.founder_id=f.founder_id),0) AS proposed_delta_xp,
 a.balance_g AS before_g,
 coalesce((SELECT jsonb_agg(jsonb_build_object('key',p.award_key,'amount',p.amount_xp,'source',p.source_id,'evidence_at',p.evidence_at,'source_count',p.ties) ORDER BY p.award_key) FROM pending p WHERE p.founder_id=f.founder_id),'[]'::jsonb) AS candidate_awards,
 coalesce((SELECT jsonb_agg(d.issue ORDER BY d.issue) FROM defects d WHERE d.founder_id=f.founder_id),'[]'::jsonb) AS exceptions
 FROM public.v2_founders f LEFT JOIN public.v2_xp_totals t USING(founder_id)
 LEFT JOIN public.v2_capital_accounts a USING(founder_id)
), gate AS (SELECT NOT EXISTS (SELECT 1 FROM defects) AS clean)
SELECT founder_id,before_xp,
 (SELECT max(l) FROM generate_series(1,30) l WHERE 25*(l-1)^2+75*(l-1)<=before_xp) AS before_level,
 proposed_delta_xp,candidate_awards,exceptions,
 CASE WHEN clean THEN before_xp+proposed_delta_xp ELSE before_xp END AS proposed_after_xp,
 (SELECT max(l) FROM generate_series(1,30) l WHERE 25*(l-1)^2+75*(l-1)<=CASE WHEN clean THEN before_xp+proposed_delta_xp ELSE before_xp END) AS proposed_after_level,
 before_g,before_g AS proposed_after_g,0 AS proposed_capital_delta_g,
 CASE WHEN clean THEN 'DRY_RUN_ONLY' ELSE 'BLOCKED_ALL' END AS batch_status
FROM report CROSS JOIN gate ORDER BY founder_id;
COMMIT;
