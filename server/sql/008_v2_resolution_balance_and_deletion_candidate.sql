-- DRAFT — EA-03 (FD-05, FD-11). NOT APPROVED FOR ANY HOSTED DATABASE. Disposable local and CI databases only.
-- Requires migration 007 (draft). Migrations 001-007 are untouched; every statement here is additive.
--
-- 1. FD-05 balance-at-resolution evidence. v2_opportunity_resolutions gains a nullable balance_at_resolution_g: the
--    authoritative capital balance the decision was made with (before that resolution's net). Legacy rows stay NULL and
--    the discipline indicator then keeps its previous rule. A guard verifies every non-NULL value against the canonical
--    record inside the inserting transaction: an operated resolution must match its operating receipt's balance_before_g,
--    a pause must match the capital account (a pause moves no capital). It is never client data.
-- 2. FD-03 Comeback requires verified business ownership: a Comeback receipt is rejected unless the same founder owns a
--    business row, even when application code is bypassed (CE-13).
-- 3. FD-11 account deletion requests. A founder-authenticated request, an operator-completed deletion and its completion
--    evidence. Completion removes the Telegram link and the Telegram-keyed command receipts (the only personal
--    identifiers in the v2 schema); the founder's economic records stay, keyed only by a random UUID. Nothing here stores
--    a Telegram user ID, a name or Telegram initData.
BEGIN;
DO $migration$
BEGIN
  IF EXISTS (SELECT FROM v2_schema_meta WHERE migration = '008_v2_resolution_balance_and_deletion_candidate') THEN RETURN; END IF;
  IF NOT EXISTS (SELECT FROM v2_schema_meta WHERE migration = '007_v2_recovery_candidate') THEN RAISE EXCEPTION 'Apply migration 007 first'; END IF;

  ALTER TABLE v2_opportunity_resolutions ADD COLUMN balance_at_resolution_g BIGINT CHECK (balance_at_resolution_g >= 0);

  CREATE FUNCTION v2_resolution_balance_guard() RETURNS trigger AS $$
  DECLARE expected BIGINT;
  BEGIN
    IF NEW.balance_at_resolution_g IS NULL THEN RETURN NEW; END IF;
    IF NEW.kind = 'operated' THEN
      SELECT balance_before_g INTO expected FROM v2_operating_cycles WHERE transaction_id = NEW.operating_transaction_id;
    ELSE
      SELECT balance_g INTO expected FROM v2_capital_accounts WHERE founder_id = NEW.founder_id;
    END IF;
    IF expected IS DISTINCT FROM NEW.balance_at_resolution_g THEN
      RAISE EXCEPTION 'Balance at resolution does not match the canonical record' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;
  CREATE TRIGGER v2_resolution_balance_match BEFORE INSERT ON v2_opportunity_resolutions
    FOR EACH ROW EXECUTE FUNCTION v2_resolution_balance_guard();

  CREATE FUNCTION v2_comeback_business_guard() RETURNS trigger AS $$
  BEGIN
    IF NEW.kind = 'comeback' AND NOT EXISTS (SELECT 1 FROM v2_businesses WHERE owner_founder_id = NEW.founder_id) THEN
      RAISE EXCEPTION 'Comeback requires a business owned by the founder' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;
  CREATE TRIGGER v2_comeback_requires_business BEFORE INSERT ON v2_recovery_receipts
    FOR EACH ROW EXECUTE FUNCTION v2_comeback_business_guard();

  CREATE TABLE v2_account_deletion_requests (
    request_id UUID PRIMARY KEY,
    founder_id UUID NOT NULL REFERENCES v2_founders (founder_id),
    status TEXT NOT NULL CHECK (status IN ('pending', 'cancelled', 'completed')),
    confirmation_version INT NOT NULL CHECK (confirmation_version = 1),
    requested_at TIMESTAMPTZ NOT NULL,
    resolved_at TIMESTAMPTZ,
    operator_ref TEXT CHECK (operator_ref ~ '^[a-z0-9_-]{1,64}$'),
    removed JSONB CHECK (removed IS NULL OR jsonb_typeof(removed) = 'object'),
    backup_expires_at TIMESTAMPTZ,
    CHECK ((status = 'pending') = (resolved_at IS NULL)),
    CHECK ((status = 'completed') = (operator_ref IS NOT NULL AND removed IS NOT NULL)),
    CHECK (resolved_at IS NULL OR resolved_at >= requested_at)
  );
  CREATE UNIQUE INDEX v2_one_pending_deletion_per_founder ON v2_account_deletion_requests (founder_id) WHERE status = 'pending';
  CREATE UNIQUE INDEX v2_one_completed_deletion_per_founder ON v2_account_deletion_requests (founder_id) WHERE status = 'completed';

  -- Only pending -> cancelled and pending -> completed; resolved requests are immutable evidence and are never deleted.
  CREATE FUNCTION v2_deletion_request_transition() RETURNS trigger AS $$
  BEGIN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Deletion evidence is append-only' USING ERRCODE = 'check_violation'; END IF;
    IF OLD.status <> 'pending' OR NEW.status = 'pending' OR NEW.request_id <> OLD.request_id OR NEW.founder_id <> OLD.founder_id
       OR NEW.requested_at <> OLD.requested_at OR NEW.confirmation_version <> OLD.confirmation_version THEN
      RAISE EXCEPTION 'Invalid deletion request transition' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;
  CREATE TRIGGER v2_deletion_request_transition BEFORE UPDATE OR DELETE ON v2_account_deletion_requests
    FOR EACH ROW EXECUTE FUNCTION v2_deletion_request_transition();

  INSERT INTO v2_schema_meta (migration, contract_versions)
    VALUES ('008_v2_resolution_balance_and_deletion_candidate', '{"resolutionBalance":1,"comebackOwnership":1,"accountDeletion":1,"draft":true}');
END;
$migration$;
COMMIT;
