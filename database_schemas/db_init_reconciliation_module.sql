-- ============================================================
-- DOEZ CBS — Reconciliation module
-- Depends on:
--   db_init_institution_module.sql  (institutions, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (RECONCILIATION_SOURCE,
--                                    RECONCILIATION_STATUS,
--                                    RECONCILIATION_BATCH_STATUS,
--                                    RECONCILIATION_ITEM_STATUS,
--                                    RECONCILIATION_MATCH_TYPE,
--                                    RECONCILIATION_EXCEPTION_TYPE,
--                                    RECONCILIATION_EXCEPTION_STATUS)
--   db_init_accounts_module.sql     (accounts)
--   db_init_gl_module.sql           (chart_of_accounts, journal_entries)
--   db_init_transactions_module.sql (transactions)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_reconciliation_module.sql
-- ============================================================

-- ============================================================
-- 1. RECONCILIATION RULES
--    Define matching criteria for a given source/account pair.
-- ============================================================
CREATE TABLE reconciliation_rules (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    code                  VARCHAR(30)  NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    -- What is being reconciled (bank statement, MNO statement, card network, …)
    source_code           VARCHAR(50) NOT NULL,
    source_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('RECONCILIATION_SOURCE') STORED,

    -- Matching logic (JSONB to allow complex conditions)
    -- Example: {"match_on": ["reference", "amount"], "tolerance": 0.01}
    matching_criteria     JSONB NOT NULL,

    -- Amount tolerance (absolute + percentage)
    tolerance_amount      NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (tolerance_amount >= 0),
    tolerance_percent     NUMERIC(10,6) NOT NULL DEFAULT 0 CHECK (tolerance_percent >= 0),

    -- Date window in days
    date_tolerance_days   INT NOT NULL DEFAULT 3 CHECK (date_tolerance_days >= 0),

    -- Auto-match if criteria met exactly (no tolerance)
    auto_match_exact      BOOLEAN NOT NULL DEFAULT TRUE,

    -- Amount direction must match
    require_same_direction BOOLEAN NOT NULL DEFAULT TRUE,

    priority              INT NOT NULL DEFAULT 100,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT reconciliation_rules_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT reconciliation_rules_fk_to_source
        FOREIGN KEY (source_domain, source_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT reconciliation_rules_fk_to_creator
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_reconciliation_rule_code UNIQUE (institution_id, code)
);

CREATE INDEX idx_recon_rules_inst   ON reconciliation_rules(institution_id);
CREATE INDEX idx_recon_rules_source ON reconciliation_rules(source_code);
CREATE INDEX idx_recon_rules_prio   ON reconciliation_rules(priority);

CREATE TRIGGER trg_reconciliation_rules_updated
    BEFORE UPDATE ON reconciliation_rules
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. RECONCILIATION ACCOUNTS
--    A pairing of an internal account / GL account with an external
--    source account. This is what gets reconciled over time.
-- ============================================================
CREATE TABLE reconciliation_accounts (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    code                  VARCHAR(30)  NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    source_code           VARCHAR(50) NOT NULL,
    source_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('RECONCILIATION_SOURCE') STORED,

    -- Internal side
    account_id            UUID,
    gl_account_id         UUID,

    -- External side
    external_source       VARCHAR(100),        -- bank name, MNO, PSP
    external_account_ref  VARCHAR(100),        -- IBAN, mobile no, merchant id
    currency_code         VARCHAR(5) NOT NULL,

    -- Default rule for this account
    default_rule_id       UUID,

    -- Last successful reconciliation
    last_reconciled_at    TIMESTAMP,
    last_reconciled_balance NUMERIC(20,4),

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT recon_accounts_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT recon_accounts_fk_to_source
        FOREIGN KEY (source_domain, source_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT recon_accounts_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL,

    CONSTRAINT recon_accounts_fk_to_gl
        FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE SET NULL,

    CONSTRAINT recon_accounts_fk_to_rule
        FOREIGN KEY (default_rule_id) REFERENCES reconciliation_rules(id) ON DELETE SET NULL,

    CONSTRAINT recon_accounts_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT recon_accounts_fk_to_creator
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_recon_account_code UNIQUE (institution_id, code),

    -- At least one internal account must be set
    CONSTRAINT chk_recon_account_target
        CHECK (account_id IS NOT NULL OR gl_account_id IS NOT NULL)
);

CREATE INDEX idx_recon_accounts_inst    ON reconciliation_accounts(institution_id);
CREATE INDEX idx_recon_accounts_source  ON reconciliation_accounts(source_code);
CREATE INDEX idx_recon_accounts_account ON reconciliation_accounts(account_id);
CREATE INDEX idx_recon_accounts_gl      ON reconciliation_accounts(gl_account_id);

CREATE TRIGGER trg_reconciliation_accounts_updated
    BEFORE UPDATE ON reconciliation_accounts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. RECONCILIATION BATCHES
--    A single reconciliation run for one account + period.
-- ============================================================
CREATE TABLE reconciliation_batches (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,
    reconciliation_account_id UUID NOT NULL,

    batch_number          VARCHAR(30) NOT NULL,

    batch_date            DATE NOT NULL DEFAULT CURRENT_DATE,
    period_start          DATE NOT NULL,
    period_end            DATE NOT NULL,

    -- Opening / closing balances
    opening_balance       NUMERIC(20,4) NOT NULL DEFAULT 0,
    closing_balance       NUMERIC(20,4) NOT NULL DEFAULT 0,

    -- Counters (updated by triggers / app)
    total_items           INT NOT NULL DEFAULT 0 CHECK (total_items >= 0),
    matched_items         INT NOT NULL DEFAULT 0 CHECK (matched_items >= 0),
    unmatched_items       INT NOT NULL DEFAULT 0 CHECK (unmatched_items >= 0),
    exception_count       INT NOT NULL DEFAULT 0 CHECK (exception_count >= 0),

    -- Total value matched vs unmatched
    matched_amount        NUMERIC(20,4) NOT NULL DEFAULT 0,
    unmatched_amount      NUMERIC(20,4) NOT NULL DEFAULT 0,
    variance_amount       NUMERIC(20,4) NOT NULL DEFAULT 0,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('RECONCILIATION_BATCH_STATUS') STORED,

    started_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at          TIMESTAMP,
    reconciled_at         TIMESTAMP,

    reconciled_by         UUID,
    notes                 TEXT,

    -- Import file reference
    source_file_name      VARCHAR(255),
    source_file_hash      VARCHAR(64),

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT recon_batches_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT recon_batches_fk_to_account
        FOREIGN KEY (reconciliation_account_id)
        REFERENCES reconciliation_accounts(id) ON DELETE RESTRICT,

    CONSTRAINT recon_batches_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT recon_batches_fk_to_user
        FOREIGN KEY (reconciled_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_recon_batch_number UNIQUE (institution_id, batch_number),

    CONSTRAINT chk_recon_batch_dates
        CHECK (period_end >= period_start),

    CONSTRAINT chk_recon_batch_counters
        CHECK (matched_items + unmatched_items <= total_items)
);

CREATE INDEX idx_recon_batches_inst    ON reconciliation_batches(institution_id);
CREATE INDEX idx_recon_batches_account ON reconciliation_batches(reconciliation_account_id);
CREATE INDEX idx_recon_batches_status  ON reconciliation_batches(status_code);
CREATE INDEX idx_recon_batches_date    ON reconciliation_batches(batch_date DESC);

-- Only one in-flight batch per reconciliation_account at a time
CREATE UNIQUE INDEX uq_recon_batch_in_flight
    ON reconciliation_batches(reconciliation_account_id)
    WHERE status_code IN ('DRAFT','IMPORTING','MATCHING');

CREATE TRIGGER trg_reconciliation_batches_updated
    BEFORE UPDATE ON reconciliation_batches
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. RECONCILIATION ITEMS
--    Individual lines imported from the external statement and
--    internal ledger lines considered in this batch.
-- ============================================================
CREATE TABLE reconciliation_items (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reconciliation_batch_id UUID NOT NULL,

    -- Is this an internal or external item?
    item_source_code      VARCHAR(50) NOT NULL,   -- INTERNAL / EXTERNAL
    item_source_domain    VARCHAR(50)
                          GENERATED ALWAYS AS ('RECONCILIATION_ITEM_SOURCE') STORED,

    -- External identification
    source_reference      VARCHAR(100),           -- bank ref, MNO ref
    source_date           DATE NOT NULL,
    value_date            DATE,

    -- For internal items: link to the transaction
    transaction_id        UUID,

    -- Amount (positive = credit, negative = debit; signed convention)
    amount                NUMERIC(20,4) NOT NULL,
    currency_code         VARCHAR(5) NOT NULL,

    description           TEXT,

    -- Matching state
    status_code           VARCHAR(50) NOT NULL DEFAULT 'UNMATCHED',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('RECONCILIATION_ITEM_STATUS') STORED,

    matched_at            TIMESTAMP,

    -- Raw payload from the import (for audit)
    raw_payload           JSONB,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT recon_items_fk_to_batch
        FOREIGN KEY (reconciliation_batch_id)
        REFERENCES reconciliation_batches(id) ON DELETE CASCADE,

    CONSTRAINT recon_items_fk_to_item_source
        FOREIGN KEY (item_source_domain, item_source_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT recon_items_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT recon_items_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT recon_items_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE INDEX idx_recon_items_batch       ON reconciliation_items(reconciliation_batch_id);
CREATE INDEX idx_recon_items_status      ON reconciliation_items(status_code);
CREATE INDEX idx_recon_items_source_ref  ON reconciliation_items(source_reference);
CREATE INDEX idx_recon_items_txn         ON reconciliation_items(transaction_id);
CREATE INDEX idx_recon_items_date        ON reconciliation_items(source_date);

CREATE TRIGGER trg_reconciliation_items_updated
    BEFORE UPDATE ON reconciliation_items
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 5. RECONCILIATION MATCHES
--    Links one internal item to one external item.
-- ============================================================
CREATE TABLE reconciliation_matches (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reconciliation_batch_id UUID NOT NULL,

    internal_item_id      UUID NOT NULL,
    external_item_id      UUID NOT NULL,

    match_type_code       VARCHAR(50) NOT NULL DEFAULT 'EXACT',
    match_type_domain     VARCHAR(50)
                          GENERATED ALWAYS AS ('RECONCILIATION_MATCH_TYPE') STORED,

    -- Scoring/confidence (0.00 to 1.00)
    confidence            NUMERIC(5,4) NOT NULL DEFAULT 1.0
                          CHECK (confidence >= 0 AND confidence <= 1),

    -- Whether it was auto-matched or manual
    matched_by            UUID,
    matched_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- Amount difference (should normally be 0)
    amount_difference     NUMERIC(20,4) NOT NULL DEFAULT 0,

    notes                 TEXT,

    CONSTRAINT recon_matches_fk_to_batch
        FOREIGN KEY (reconciliation_batch_id)
        REFERENCES reconciliation_batches(id) ON DELETE CASCADE,

    CONSTRAINT recon_matches_fk_to_internal
        FOREIGN KEY (internal_item_id) REFERENCES reconciliation_items(id) ON DELETE CASCADE,

    CONSTRAINT recon_matches_fk_to_external
        FOREIGN KEY (external_item_id) REFERENCES reconciliation_items(id) ON DELETE CASCADE,

    CONSTRAINT recon_matches_fk_to_type
        FOREIGN KEY (match_type_domain, match_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT recon_matches_fk_to_user
        FOREIGN KEY (matched_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_recon_match_internal UNIQUE (internal_item_id),
    CONSTRAINT uq_recon_match_external UNIQUE (external_item_id),

    CONSTRAINT chk_recon_match_differs
        CHECK (internal_item_id <> external_item_id)
);

CREATE INDEX idx_recon_matches_batch    ON reconciliation_matches(reconciliation_batch_id);
CREATE INDEX idx_recon_matches_internal ON reconciliation_matches(internal_item_id);
CREATE INDEX idx_recon_matches_external ON reconciliation_matches(external_item_id);
CREATE INDEX idx_recon_matches_type     ON reconciliation_matches(match_type_code);

-- ============================================================
-- 6. RECONCILIATION EXCEPTIONS
--    Items that couldn't be matched, or that matched with a
--    discrepancy (amount, date, direction).
-- ============================================================
CREATE TABLE reconciliation_exceptions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reconciliation_batch_id UUID NOT NULL,

    reconciliation_item_id UUID,            -- NULL = batch-level exception

    exception_type_code   VARCHAR(50) NOT NULL,
    exception_type_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('RECONCILIATION_EXCEPTION_TYPE') STORED,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'OPEN',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('RECONCILIATION_EXCEPTION_STATUS') STORED,

    amount                NUMERIC(20,4),
    currency_code         VARCHAR(5),

    description           TEXT,
    reason                TEXT,

    -- Resolution
    resolved_by           UUID,
    resolved_at           TIMESTAMP,
    resolution_notes      TEXT,

    -- Optional link to an adjustment that fixed this
    adjustment_id         UUID,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT recon_exceptions_fk_to_batch
        FOREIGN KEY (reconciliation_batch_id)
        REFERENCES reconciliation_batches(id) ON DELETE CASCADE,

    CONSTRAINT recon_exceptions_fk_to_item
        FOREIGN KEY (reconciliation_item_id)
        REFERENCES reconciliation_items(id) ON DELETE CASCADE,

    CONSTRAINT recon_exceptions_fk_to_type
        FOREIGN KEY (exception_type_domain, exception_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT recon_exceptions_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT recon_exceptions_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT recon_exceptions_fk_to_resolver
        FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_recon_exceptions_batch    ON reconciliation_exceptions(reconciliation_batch_id);
CREATE INDEX idx_recon_exceptions_item     ON reconciliation_exceptions(reconciliation_item_id);
CREATE INDEX idx_recon_exceptions_status   ON reconciliation_exceptions(status_code);
CREATE INDEX idx_recon_exceptions_type     ON reconciliation_exceptions(exception_type_code);
CREATE INDEX idx_recon_exceptions_open     ON reconciliation_exceptions(reconciliation_batch_id)
    WHERE status_code = 'OPEN';

CREATE TRIGGER trg_reconciliation_exceptions_updated
    BEFORE UPDATE ON reconciliation_exceptions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 7. RECONCILIATION ADJUSTMENTS
--    Journal entries posted to fix an exception (bank charges not
--    booked, interest not accrued, timing differences, etc.)
-- ============================================================
CREATE TABLE reconciliation_adjustments (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reconciliation_exception_id UUID,       -- NULL = standalone adjustment
    reconciliation_batch_id UUID NOT NULL,

    adjustment_number     VARCHAR(30) NOT NULL,

    journal_entry_id      UUID,
    transaction_id        UUID,

    amount                NUMERIC(20,4) NOT NULL,
    currency_code         VARCHAR(5) NOT NULL,

    description           TEXT NOT NULL,
    reason                TEXT,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('RECONCILIATION_ADJUSTMENT_STATUS') STORED,

    adjusted_by           UUID,
    adjusted_at           TIMESTAMP,
    posted_at             TIMESTAMP,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT recon_adjustments_fk_to_exception
        FOREIGN KEY (reconciliation_exception_id)
        REFERENCES reconciliation_exceptions(id) ON DELETE SET NULL,

    CONSTRAINT recon_adjustments_fk_to_batch
        FOREIGN KEY (reconciliation_batch_id)
        REFERENCES reconciliation_batches(id) ON DELETE RESTRICT,

    CONSTRAINT recon_adjustments_fk_to_journal
        FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE SET NULL,

    CONSTRAINT recon_adjustments_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT recon_adjustments_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT recon_adjustments_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT recon_adjustments_fk_to_user
        FOREIGN KEY (adjusted_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_recon_adjustment_number UNIQUE (adjustment_number)
);

CREATE INDEX idx_recon_adjustments_exception ON reconciliation_adjustments(reconciliation_exception_id);
CREATE INDEX idx_recon_adjustments_batch     ON reconciliation_adjustments(reconciliation_batch_id);
CREATE INDEX idx_recon_adjustments_status    ON reconciliation_adjustments(status_code);
CREATE INDEX idx_recon_adjustments_journal   ON reconciliation_adjustments(journal_entry_id);

CREATE TRIGGER trg_reconciliation_adjustments_updated
    BEFORE UPDATE ON reconciliation_adjustments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Add the deferred FK from exceptions.adjustment_id
ALTER TABLE reconciliation_exceptions
    ADD CONSTRAINT recon_exceptions_fk_to_adjustment
    FOREIGN KEY (adjustment_id) REFERENCES reconciliation_adjustments(id)
    ON DELETE SET NULL;

-- ============================================================
-- 8. RECONCILIATION LOGS (append-only events per batch)
-- ============================================================
CREATE TABLE reconciliation_logs (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reconciliation_batch_id UUID NOT NULL,

    event_type            VARCHAR(50) NOT NULL,
    message               TEXT,
    details               JSONB,

    actor_id              UUID,
    logged_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT recon_logs_fk_to_batch
        FOREIGN KEY (reconciliation_batch_id)
        REFERENCES reconciliation_batches(id) ON DELETE CASCADE,

    CONSTRAINT recon_logs_fk_to_actor
        FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_recon_logs_batch  ON reconciliation_logs(reconciliation_batch_id);
CREATE INDEX idx_recon_logs_date   ON reconciliation_logs(logged_at DESC);

-- ============================================================
-- 9. TRIGGER: recompute batch counters from items/matches/exceptions
-- ============================================================
CREATE OR REPLACE FUNCTION refresh_reconciliation_counters()
RETURNS TRIGGER AS $$
DECLARE
    v_batch_id UUID;
    v_total    INT;
    v_matched  INT;
    v_unmatched INT;
    v_exceptions INT;
    v_matched_amt NUMERIC(20,4);
    v_unmatched_amt NUMERIC(20,4);
BEGIN
    v_batch_id := COALESCE(NEW.reconciliation_batch_id, OLD.reconciliation_batch_id);

    -- Items
    SELECT COUNT(*),
           COUNT(*) FILTER (WHERE status_code = 'MATCHED'),
           COUNT(*) FILTER (WHERE status_code = 'UNMATCHED'),
           COALESCE(SUM(amount) FILTER (WHERE status_code = 'MATCHED' AND item_source_code = 'EXTERNAL'), 0),
           COALESCE(SUM(amount) FILTER (WHERE status_code = 'UNMATCHED' AND item_source_code = 'EXTERNAL'), 0)
      INTO v_total, v_matched, v_unmatched, v_matched_amt, v_unmatched_amt
      FROM reconciliation_items
     WHERE reconciliation_batch_id = v_batch_id;

    -- Exceptions (open only)
    SELECT COUNT(*)
      INTO v_exceptions
      FROM reconciliation_exceptions
     WHERE reconciliation_batch_id = v_batch_id
       AND status_code = 'OPEN';

    UPDATE reconciliation_batches
       SET total_items      = v_total,
           matched_items    = v_matched,
           unmatched_items  = v_unmatched,
           exception_count  = v_exceptions,
           matched_amount   = v_matched_amt,
           unmatched_amount = v_unmatched_amt,
           variance_amount  = v_unmatched_amt
     WHERE id = v_batch_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_recon_items_refresh
    AFTER INSERT OR UPDATE OR DELETE ON reconciliation_items
    FOR EACH ROW EXECUTE FUNCTION refresh_reconciliation_counters();

CREATE TRIGGER trg_recon_exceptions_refresh
    AFTER INSERT OR UPDATE OR DELETE ON reconciliation_exceptions
    FOR EACH ROW EXECUTE FUNCTION refresh_reconciliation_counters();

-- ============================================================
-- 10. TRIGGER: mark items MATCHED when a match is created
-- ============================================================
CREATE OR REPLACE FUNCTION mark_items_matched()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE reconciliation_items
           SET status_code = 'MATCHED',
               matched_at  = CURRENT_TIMESTAMP
         WHERE id IN (NEW.internal_item_id, NEW.external_item_id);
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE reconciliation_items
           SET status_code = 'UNMATCHED',
               matched_at  = NULL
         WHERE id IN (OLD.internal_item_id, OLD.external_item_id);
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_recon_matches_mark_items
    AFTER INSERT OR DELETE ON reconciliation_matches
    FOR EACH ROW EXECUTE FUNCTION mark_items_matched();

-- ============================================================
-- 11. TRIGGER: auto-create an exception when a match has amount difference
-- ============================================================
CREATE OR REPLACE FUNCTION auto_exception_on_match_difference()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT'
       AND NEW.amount_difference <> 0 THEN
        INSERT INTO reconciliation_exceptions
            (reconciliation_batch_id, reconciliation_item_id,
             exception_type_code, status_code, amount, description)
        VALUES
            (NEW.reconciliation_batch_id, NEW.external_item_id,
             'AMOUNT_MISMATCH', 'OPEN', NEW.amount_difference,
             'Matched with amount difference of ' || NEW.amount_difference);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_recon_matches_auto_exception
    AFTER INSERT ON reconciliation_matches
    FOR EACH ROW EXECUTE FUNCTION auto_exception_on_match_difference();

-- ============================================================
-- 12. TRIGGER: log batch status transitions
-- ============================================================
CREATE OR REPLACE FUNCTION log_reconciliation_batch_change()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO reconciliation_logs
            (reconciliation_batch_id, event_type, message, actor_id)
        VALUES (NEW.id, 'CREATED', 'Batch created', NEW.reconciled_by);
    ELSIF TG_OP = 'UPDATE' AND NEW.status_code <> OLD.status_code THEN
        INSERT INTO reconciliation_logs
            (reconciliation_batch_id, event_type, message, actor_id)
        VALUES (NEW.id, 'STATUS_CHANGE',
                'Status changed from ' || OLD.status_code || ' to ' || NEW.status_code,
                NEW.reconciled_by);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_recon_batches_log
    AFTER INSERT OR UPDATE ON reconciliation_batches
    FOR EACH ROW EXECUTE FUNCTION log_reconciliation_batch_change();

-- ============================================================
-- 13. HELPER: create a batch (DRAFT)
-- ============================================================
CREATE OR REPLACE FUNCTION start_reconciliation_batch(
    p_institution_id         UUID,
    p_recon_account_id       UUID,
    p_batch_number           VARCHAR,
    p_period_start           DATE,
    p_period_end             DATE,
    p_source_file_name       VARCHAR DEFAULT NULL,
    p_created_by             UUID    DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_batch_id UUID;
BEGIN
    INSERT INTO reconciliation_batches
        (institution_id, reconciliation_account_id,
         batch_number, period_start, period_end,
         status_code, source_file_name, reconciled_by)
    VALUES
        (p_institution_id, p_recon_account_id,
         p_batch_number, p_period_start, p_period_end,
         'DRAFT', p_source_file_name, p_created_by)
    RETURNING id INTO v_batch_id;

    RETURN v_batch_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 14. HELPER: add an item to a batch
-- ============================================================
CREATE OR REPLACE FUNCTION add_reconciliation_item(
    p_batch_id         UUID,
    p_item_source      VARCHAR,      -- INTERNAL / EXTERNAL
    p_source_reference VARCHAR,
    p_source_date      DATE,
    p_amount           NUMERIC,
    p_currency_code    VARCHAR,
    p_transaction_id   UUID DEFAULT NULL,
    p_description      TEXT DEFAULT NULL,
    p_raw_payload      JSONB DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_item_id UUID;
BEGIN
    INSERT INTO reconciliation_items
        (reconciliation_batch_id, item_source_code,
         source_reference, source_date, transaction_id,
         amount, currency_code, description, raw_payload,
         status_code)
    VALUES
        (p_batch_id, p_item_source,
         p_source_reference, p_source_date, p_transaction_id,
         p_amount, p_currency_code, p_description, p_raw_payload,
         'UNMATCHED')
    RETURNING id INTO v_item_id;

    RETURN v_item_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 15. HELPER: match two items
-- ============================================================
CREATE OR REPLACE FUNCTION match_reconciliation_items(
    p_batch_id           UUID,
    p_internal_item_id   UUID,
    p_external_item_id   UUID,
    p_match_type         VARCHAR DEFAULT 'EXACT',
    p_matched_by         UUID    DEFAULT NULL,
    p_notes              TEXT    DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_match_id    UUID;
    v_int_amount  NUMERIC(20,4);
    v_ext_amount  NUMERIC(20,4);
    v_diff        NUMERIC(20,4);
BEGIN
    SELECT amount INTO v_int_amount FROM reconciliation_items WHERE id = p_internal_item_id;
    SELECT amount INTO v_ext_amount FROM reconciliation_items WHERE id = p_external_item_id;

    IF v_int_amount IS NULL OR v_ext_amount IS NULL THEN
        RAISE EXCEPTION 'Both items must exist';
    END IF;

    v_diff := v_int_amount - v_ext_amount;

    INSERT INTO reconciliation_matches
        (reconciliation_batch_id, internal_item_id, external_item_id,
         match_type_code, matched_by, amount_difference, notes)
    VALUES
        (p_batch_id, p_internal_item_id, p_external_item_id,
         p_match_type, p_matched_by, v_diff, p_notes)
    RETURNING id INTO v_match_id;

    RETURN v_match_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 16. HELPER: auto-match pass on a batch
--     Greedy matching by (reference, amount) with tolerance
--     from the reconciliation rule.
-- ============================================================
CREATE OR REPLACE FUNCTION auto_match_reconciliation_batch(p_batch_id UUID)
RETURNS INT AS $$
DECLARE
    v_batch   RECORD;
    v_rule    RECORD;
    v_ext     RECORD;
    v_int     RECORD;
    v_matches INT := 0;
BEGIN
    SELECT rb.*,
           ra.default_rule_id,
           ra.currency_code AS recon_currency
      INTO v_batch
      FROM reconciliation_batches rb
      JOIN reconciliation_accounts ra ON ra.id = rb.reconciliation_account_id
     WHERE rb.id = p_batch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Batch % not found', p_batch_id;
    END IF;

    IF v_batch.default_rule_id IS NULL THEN
        RAISE EXCEPTION 'No default rule for reconciliation account of batch %', p_batch_id;
    END IF;

    SELECT * INTO v_rule FROM reconciliation_rules WHERE id = v_batch.default_rule_id;

    -- For each external item, find a matching internal item
    FOR v_ext IN
        SELECT * FROM reconciliation_items
         WHERE reconciliation_batch_id = p_batch_id
           AND item_source_code = 'EXTERNAL'
           AND status_code = 'UNMATCHED'
         ORDER BY source_date, id
    LOOP
        -- Find best internal match: same amount (± tolerance), closest date
        SELECT * INTO v_int
          FROM reconciliation_items ri
         WHERE ri.reconciliation_batch_id = p_batch_id
           AND ri.item_source_code = 'INTERNAL'
           AND ri.status_code = 'UNMATCHED'
           AND ABS(ri.amount - v_ext.amount) <= v_rule.tolerance_amount
           AND ABS(ri.source_date - v_ext.source_date) <= v_rule.date_tolerance_days
         ORDER BY ABS(ri.amount - v_ext.amount),
                  ABS(ri.source_date - v_ext.source_date)
         LIMIT 1;

        IF FOUND THEN
            PERFORM match_reconciliation_items(
                p_batch_id, v_int.id, v_ext.id,
                CASE WHEN v_int.amount = v_ext.amount THEN 'EXACT' ELSE 'TOLERANCE' END,
                NULL, 'Auto-matched'
            );
            v_matches := v_matches + 1;
        END IF;
    END LOOP;

    -- Raise an exception for every remaining unmatched external item
    INSERT INTO reconciliation_exceptions
        (reconciliation_batch_id, reconciliation_item_id,
         exception_type_code, status_code, amount, currency_code,
         description)
    SELECT p_batch_id, ri.id,
           'UNMATCHED_EXTERNAL', 'OPEN', ri.amount, ri.currency_code,
           'External item had no matching internal transaction'
      FROM reconciliation_items ri
     WHERE ri.reconciliation_batch_id = p_batch_id
       AND ri.item_source_code = 'EXTERNAL'
       AND ri.status_code = 'UNMATCHED';

    -- Raise an exception for every remaining unmatched internal item
    INSERT INTO reconciliation_exceptions
        (reconciliation_batch_id, reconciliation_item_id,
         exception_type_code, status_code, amount, currency_code,
         description)
    SELECT p_batch_id, ri.id,
           'UNMATCHED_INTERNAL', 'OPEN', ri.amount, ri.currency_code,
           'Internal item had no matching external record'
      FROM reconciliation_items ri
     WHERE ri.reconciliation_batch_id = p_batch_id
       AND ri.item_source_code = 'INTERNAL'
       AND ri.status_code = 'UNMATCHED';

    RETURN v_matches;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 17. HELPER: mark batch as balanced (no open exceptions)
-- ============================================================
CREATE OR REPLACE FUNCTION complete_reconciliation_batch(
    p_batch_id    UUID,
    p_reconciled_by UUID
)
RETURNS BOOLEAN AS $$
DECLARE
    v_open_exceptions INT;
BEGIN
    SELECT COUNT(*) INTO v_open_exceptions
      FROM reconciliation_exceptions
     WHERE reconciliation_batch_id = p_batch_id
       AND status_code = 'OPEN';

    IF v_open_exceptions > 0 THEN
        UPDATE reconciliation_batches
           SET status_code = 'EXCEPTIONS_PENDING',
               completed_at = CURRENT_TIMESTAMP
         WHERE id = p_batch_id;
        RETURN FALSE;
    END IF;

    UPDATE reconciliation_batches
       SET status_code    = 'RECONCILED',
           completed_at   = CURRENT_TIMESTAMP,
           reconciled_at  = CURRENT_TIMESTAMP,
           reconciled_by  = p_reconciled_by
     WHERE id = p_batch_id;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 18. VIEW: open exceptions summary
-- ============================================================
CREATE OR REPLACE VIEW v_open_reconciliation_exceptions AS
SELECT
    re.id                AS exception_id,
    re.reconciliation_batch_id,
    rb.batch_number,
    ra.code              AS recon_account_code,
    ra.name              AS recon_account_name,
    re.reconciliation_item_id,
    re.exception_type_code,
    re.status_code,
    re.amount,
    re.currency_code,
    re.description,
    re.created_at,
    re.resolved_at
FROM reconciliation_exceptions re
JOIN reconciliation_batches rb ON rb.id = re.reconciliation_batch_id
JOIN reconciliation_accounts ra ON ra.id = rb.reconciliation_account_id
WHERE re.status_code = 'OPEN'
ORDER BY re.created_at DESC;

-- ============================================================
-- 19. VIEW: batch reconciliation status
-- ============================================================
CREATE OR REPLACE VIEW v_reconciliation_batch_summary AS
SELECT
    rb.id                AS batch_id,
    rb.institution_id,
    rb.batch_number,
    ra.code              AS recon_account_code,
    ra.name              AS recon_account_name,
    rb.batch_date,
    rb.period_start,
    rb.period_end,
    rb.status_code,
    rb.total_items,
    rb.matched_items,
    rb.unmatched_items,
    rb.exception_count,
    rb.matched_amount,
    rb.unmatched_amount,
    rb.variance_amount,
    rb.started_at,
    rb.completed_at,
    rb.reconciled_at
FROM reconciliation_batches rb
JOIN reconciliation_accounts ra ON ra.id = rb.reconciliation_account_id;

-- ============================================================
-- DONE
-- ============================================================