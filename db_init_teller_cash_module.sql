-- ============================================================
-- DOEZ CBS — Teller / Cash Management module
-- Depends on:
--   db_init_institution_module.sql  (institutions, branches, users,
--                                    employees, lookup_values, set_updated_at)
--   db_load_lookups.sql             (TELLER_SESSION_STATUS,
--                                    CASH_TRANSACTION_DIRECTION,
--                                    CASH_TRANSFER_STATUS,
--                                    CASH_COUNT_STATUS,
--                                    CASH_DISCREPANCY_TYPE,
--                                    CASH_ACCOUNT_TYPE)
--   db_init_currencies_module.sql   (currencies)
--   db_init_transactions_module.sql (transactions)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_teller_cash_module.sql
-- ============================================================

-- ============================================================
-- 1. VAULTS (branch-level cash vaults)
-- ============================================================
CREATE TABLE vaults (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,
    branch_id             UUID NOT NULL,

    code                  VARCHAR(20) NOT NULL,
    name                  VARCHAR(100) NOT NULL,

    currency_code         VARCHAR(5) NOT NULL,
    balance               NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (balance >= 0),

    gl_account_id         UUID,      -- optional linkage to chart_of_accounts

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT vaults_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT vaults_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT,

    CONSTRAINT vaults_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT vaults_fk_to_gl
        FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE SET NULL,

    CONSTRAINT uq_vault_code UNIQUE (branch_id, code)
);

CREATE INDEX idx_vaults_inst   ON vaults(institution_id);
CREATE INDEX idx_vaults_branch ON vaults(branch_id);

CREATE TRIGGER trg_vaults_updated
    BEFORE UPDATE ON vaults
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. TELLERS (till definition — one row per physical till)
-- ============================================================
CREATE TABLE tellers (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id UUID NOT NULL,
    branch_id      UUID NOT NULL,
    employee_id    UUID NOT NULL,

    till_number    VARCHAR(20) NOT NULL,
    currency_code  VARCHAR(5)  NOT NULL,

    is_active      BOOLEAN NOT NULL DEFAULT TRUE,

    created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT tellers_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT tellers_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT,

    CONSTRAINT tellers_fk_to_employee
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT,

    CONSTRAINT tellers_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_teller_till UNIQUE (branch_id, till_number)
);

CREATE INDEX idx_tellers_inst     ON tellers(institution_id);
CREATE INDEX idx_tellers_branch   ON tellers(branch_id);
CREATE INDEX idx_tellers_employee ON tellers(employee_id);

CREATE TRIGGER trg_tellers_updated
    BEFORE UPDATE ON tellers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. TELLER SESSIONS (open → close cycle for one till)
-- ============================================================
CREATE TABLE teller_sessions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teller_id         UUID NOT NULL,
    opened_by         UUID,

    -- Opening
    opened_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    opening_balance   NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (opening_balance >= 0),

    -- Closing
    closed_at         TIMESTAMP,
    closed_by         UUID,
    closing_balance   NUMERIC(20,4) CHECK (closing_balance IS NULL OR closing_balance >= 0),

    -- System-computed movement (updated by triggers)
    total_cash_in     NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (total_cash_in  >= 0),
    total_cash_out    NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (total_cash_out >= 0),
    expected_balance  NUMERIC(20,4)
                      GENERATED ALWAYS AS (opening_balance + total_cash_in - total_cash_out) STORED,

    -- Discrepancy
    discrepancy       NUMERIC(20,4),   -- closing_balance - expected_balance
    discrepancy_notes TEXT,

    status_code       VARCHAR(50) NOT NULL DEFAULT 'OPEN',
    status_domain     VARCHAR(50)
                      GENERATED ALWAYS AS ('TELLER_SESSION_STATUS') STORED,

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT teller_sessions_fk_to_teller
        FOREIGN KEY (teller_id) REFERENCES tellers(id) ON DELETE RESTRICT,

    CONSTRAINT teller_sessions_fk_to_opener
        FOREIGN KEY (opened_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT teller_sessions_fk_to_closer
        FOREIGN KEY (closed_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT teller_sessions_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT chk_teller_session_dates
        CHECK (closed_at IS NULL OR closed_at >= opened_at)
);

CREATE INDEX idx_teller_sessions_teller ON teller_sessions(teller_id);
CREATE INDEX idx_teller_sessions_status ON teller_sessions(status_code);
CREATE INDEX idx_teller_sessions_opened ON teller_sessions(opened_at DESC);

-- Only one OPEN session per teller
CREATE UNIQUE INDEX uq_teller_session_open
    ON teller_sessions(teller_id)
    WHERE status_code = 'OPEN';

CREATE TRIGGER trg_teller_sessions_updated
    BEFORE UPDATE ON teller_sessions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. CASH ACCOUNTS
--    Per-teller-session cash position (one row per session/currency)
-- ============================================================
CREATE TABLE cash_accounts (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teller_session_id UUID NOT NULL,
    teller_id         UUID NOT NULL,
    branch_id         UUID NOT NULL,

    currency_code     VARCHAR(5) NOT NULL,
    balance           NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (balance >= 0),

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT cash_accounts_fk_to_session
        FOREIGN KEY (teller_session_id) REFERENCES teller_sessions(id) ON DELETE CASCADE,

    CONSTRAINT cash_accounts_fk_to_teller
        FOREIGN KEY (teller_id) REFERENCES tellers(id) ON DELETE RESTRICT,

    CONSTRAINT cash_accounts_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE RESTRICT,

    CONSTRAINT cash_accounts_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_cash_account_session_currency
        UNIQUE (teller_session_id, currency_code)
);

CREATE INDEX idx_cash_accounts_session ON cash_accounts(teller_session_id);
CREATE INDEX idx_cash_accounts_teller  ON cash_accounts(teller_id);

CREATE TRIGGER trg_cash_accounts_updated
    BEFORE UPDATE ON cash_accounts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 5. CASH TRANSACTIONS
--    Movement of physical cash in/out of a cash account
-- ============================================================
CREATE TABLE cash_transactions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cash_account_id   UUID NOT NULL,
    transaction_id    UUID,           -- optional link to a customer transaction

    direction_code    VARCHAR(50) NOT NULL,
    direction_domain  VARCHAR(50)
                      GENERATED ALWAYS AS ('CASH_TRANSACTION_DIRECTION') STORED,

    amount            NUMERIC(20,4) NOT NULL CHECK (amount > 0),

    -- Signed amount for reporting: CASH_IN positive, CASH_OUT negative
    signed_amount     NUMERIC(20,4)
                      GENERATED ALWAYS AS (
                          CASE WHEN direction_code = 'CASH_IN' THEN amount ELSE -amount END
                      ) STORED,

    narrative         VARCHAR(255),
    performed_by      UUID,
    created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT cash_transactions_fk_to_cash_account
        FOREIGN KEY (cash_account_id) REFERENCES cash_accounts(id) ON DELETE CASCADE,

    CONSTRAINT cash_transactions_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT cash_transactions_fk_to_direction
        FOREIGN KEY (direction_domain, direction_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT cash_transactions_fk_to_user
        FOREIGN KEY (performed_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_cash_transactions_account   ON cash_transactions(cash_account_id);
CREATE INDEX idx_cash_transactions_txn       ON cash_transactions(transaction_id);
CREATE INDEX idx_cash_transactions_created   ON cash_transactions(created_at DESC);

-- ============================================================
-- 6. CASH TRANSFERS (between two cash accounts, or till ↔ vault)
-- ============================================================
CREATE TABLE cash_transfers (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    from_cash_account_id   UUID NOT NULL,
    to_cash_account_id     UUID NOT NULL,

    amount                 NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    currency_code          VARCHAR(5) NOT NULL,

    status_code            VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    status_domain          VARCHAR(50)
                           GENERATED ALWAYS AS ('CASH_TRANSFER_STATUS') STORED,

    requested_by           UUID,
    requested_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    approved_by            UUID,
    approved_at            TIMESTAMP,

    transferred_at         TIMESTAMP,
    notes                  TEXT,

    CONSTRAINT cash_transfers_fk_to_from
        FOREIGN KEY (from_cash_account_id) REFERENCES cash_accounts(id) ON DELETE RESTRICT,

    CONSTRAINT cash_transfers_fk_to_to
        FOREIGN KEY (to_cash_account_id) REFERENCES cash_accounts(id) ON DELETE RESTRICT,

    CONSTRAINT cash_transfers_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT cash_transfers_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT cash_transfers_fk_to_requester
        FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT cash_transfers_fk_to_approver
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT chk_cash_transfer_differs
        CHECK (from_cash_account_id <> to_cash_account_id)
);

CREATE INDEX idx_cash_transfers_from   ON cash_transfers(from_cash_account_id);
CREATE INDEX idx_cash_transfers_to     ON cash_transfers(to_cash_account_id);
CREATE INDEX idx_cash_transfers_status ON cash_transfers(status_code);
CREATE INDEX idx_cash_transfers_date   ON cash_transfers(requested_at DESC);

-- ============================================================
-- 7. CASH COUNTS (physical count of a till or vault)
-- ============================================================
CREATE TABLE cash_counts (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Target can be a teller_session OR a vault (exactly one must be set)
    teller_session_id UUID,
    vault_id          UUID,

    currency_code     VARCHAR(5) NOT NULL,

    counted_by        UUID,
    counted_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    total_amount      NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),

    -- Expected amount at the time of counting (snapshot)
    expected_amount   NUMERIC(20,4) NOT NULL DEFAULT 0,
    variance          NUMERIC(20,4)
                      GENERATED ALWAYS AS (total_amount - expected_amount) STORED,

    status_code       VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    status_domain     VARCHAR(50)
                      GENERATED ALWAYS AS ('CASH_COUNT_STATUS') STORED,

    notes             TEXT,
    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT cash_counts_fk_to_session
        FOREIGN KEY (teller_session_id) REFERENCES teller_sessions(id) ON DELETE CASCADE,

    CONSTRAINT cash_counts_fk_to_vault
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,

    CONSTRAINT cash_counts_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT cash_counts_fk_to_user
        FOREIGN KEY (counted_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT cash_counts_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT chk_cash_count_target
        CHECK (
            (teller_session_id IS NOT NULL AND vault_id IS NULL) OR
            (teller_session_id IS NULL AND vault_id IS NOT NULL)
        )
);

CREATE INDEX idx_cash_counts_session ON cash_counts(teller_session_id);
CREATE INDEX idx_cash_counts_vault   ON cash_counts(vault_id);
CREATE INDEX idx_cash_counts_date    ON cash_counts(counted_at DESC);

CREATE TRIGGER trg_cash_counts_updated
    BEFORE UPDATE ON cash_counts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 8. CASH DENOMINATIONS (breakdown of one cash count)
-- ============================================================
CREATE TABLE cash_denominations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cash_count_id       UUID NOT NULL,

    currency_code       VARCHAR(5) NOT NULL,
    denomination_value  NUMERIC(18,2) NOT NULL CHECK (denomination_value > 0),
    type_code           VARCHAR(50) NOT NULL,   -- NOTES / COINS
    quantity            INT NOT NULL CHECK (quantity >= 0),

    -- Line total = value × quantity
    line_total          NUMERIC(20,4)
                        GENERATED ALWAYS AS (denomination_value * quantity) STORED,

    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT cash_denominations_fk_to_count
        FOREIGN KEY (cash_count_id) REFERENCES cash_counts(id) ON DELETE CASCADE,

    CONSTRAINT cash_denominations_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_cash_count_denom
        UNIQUE (cash_count_id, currency_code, denomination_value, type_code)
);

CREATE INDEX idx_cash_denominations_count ON cash_denominations(cash_count_id);

-- ============================================================
-- 9. CASH SHORTAGES (discrepancy < 0)
-- ============================================================
CREATE TABLE cash_shortages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cash_count_id   UUID NOT NULL,
    amount          NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    reason          TEXT,
    reported_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reported_by     UUID,
    resolved_at     TIMESTAMP,
    resolved_by     UUID,
    resolution_notes TEXT,

    CONSTRAINT cash_shortages_fk_to_count
        FOREIGN KEY (cash_count_id) REFERENCES cash_counts(id) ON DELETE CASCADE,

    CONSTRAINT cash_shortages_fk_to_reporter
        FOREIGN KEY (reported_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT cash_shortages_fk_to_resolver
        FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_cash_shortage UNIQUE (cash_count_id)
);

CREATE INDEX idx_cash_shortages_count    ON cash_shortages(cash_count_id);
CREATE INDEX idx_cash_shortages_resolved ON cash_shortages(resolved_at);

-- ============================================================
-- 10. CASH OVERAGES (discrepancy > 0)
-- ============================================================
CREATE TABLE cash_overages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cash_count_id   UUID NOT NULL,
    amount          NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    reason          TEXT,
    reported_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reported_by     UUID,
    resolved_at     TIMESTAMP,
    resolved_by     UUID,
    resolution_notes TEXT,

    CONSTRAINT cash_overages_fk_to_count
        FOREIGN KEY (cash_count_id) REFERENCES cash_counts(id) ON DELETE CASCADE,

    CONSTRAINT cash_overages_fk_to_reporter
        FOREIGN KEY (reported_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT cash_overages_fk_to_resolver
        FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_cash_overage UNIQUE (cash_count_id)
);

CREATE INDEX idx_cash_overages_count    ON cash_overages(cash_count_id);
CREATE INDEX idx_cash_overages_resolved ON cash_overages(resolved_at);

-- ============================================================
-- 11. TRIGGER: roll up cash_transactions into cash_accounts.balance
-- ============================================================
CREATE OR REPLACE FUNCTION apply_cash_transaction_to_account()
RETURNS TRIGGER AS $$
DECLARE
    v_account UUID;
    v_delta   NUMERIC(20,4);
BEGIN
    v_account := COALESCE(NEW.cash_account_id, OLD.cash_account_id);

    IF TG_OP = 'INSERT' THEN
        v_delta := CASE WHEN NEW.direction_code = 'CASH_IN'
                        THEN NEW.amount ELSE -NEW.amount END;

        UPDATE cash_accounts
           SET balance = balance + v_delta
         WHERE id = v_account;

    ELSIF TG_OP = 'UPDATE' THEN
        -- Reverse old, apply new
        UPDATE cash_accounts
           SET balance = balance
                       - CASE WHEN OLD.direction_code = 'CASH_IN'
                              THEN OLD.amount ELSE -OLD.amount END
                       + CASE WHEN NEW.direction_code = 'CASH_IN'
                              THEN NEW.amount ELSE -NEW.amount END
         WHERE id = v_account;

    ELSIF TG_OP = 'DELETE' THEN
        v_delta := CASE WHEN OLD.direction_code = 'CASH_IN'
                        THEN -OLD.amount ELSE OLD.amount END;

        UPDATE cash_accounts
           SET balance = balance + v_delta
         WHERE id = v_account;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cash_transactions_apply
    AFTER INSERT OR UPDATE OR DELETE ON cash_transactions
    FOR EACH ROW EXECUTE FUNCTION apply_cash_transaction_to_account();

-- ============================================================
-- 12. TRIGGER: roll up cash_transactions into teller_sessions totals
-- ============================================================
CREATE OR REPLACE FUNCTION update_teller_session_totals()
RETURNS TRIGGER AS $$
DECLARE
    v_account   UUID;
    v_session   UUID;
BEGIN
    v_account := COALESCE(NEW.cash_account_id, OLD.cash_account_id);

    SELECT teller_session_id INTO v_session
      FROM cash_accounts
     WHERE id = v_account;

    IF v_session IS NULL THEN
        RETURN NULL;
    END IF;

    UPDATE teller_sessions
       SET total_cash_in  = COALESCE((
               SELECT SUM(ct.amount)
                 FROM cash_transactions ct
                 JOIN cash_accounts ca ON ca.id = ct.cash_account_id
                WHERE ca.teller_session_id = v_session
                  AND ct.direction_code = 'CASH_IN'
           ), 0),
           total_cash_out = COALESCE((
               SELECT SUM(ct.amount)
                 FROM cash_transactions ct
                 JOIN cash_accounts ca ON ca.id = ct.cash_account_id
                WHERE ca.teller_session_id = v_session
                  AND ct.direction_code = 'CASH_OUT'
           ), 0)
     WHERE id = v_session;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cash_transactions_session_totals
    AFTER INSERT OR UPDATE OR DELETE ON cash_transactions
    FOR EACH ROW EXECUTE FUNCTION update_teller_session_totals();

-- ============================================================
-- 13. TRIGGER: sum denominations into cash_counts.total_amount
-- ============================================================
CREATE OR REPLACE FUNCTION update_cash_count_total()
RETURNS TRIGGER AS $$
DECLARE
    v_count_id UUID;
    v_total    NUMERIC(20,4);
BEGIN
    v_count_id := COALESCE(NEW.cash_count_id, OLD.cash_count_id);

    SELECT COALESCE(SUM(line_total), 0)
      INTO v_total
      FROM cash_denominations
     WHERE cash_count_id = v_count_id;

    UPDATE cash_counts
       SET total_amount = v_total
     WHERE id = v_count_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cash_denominations_rollup
    AFTER INSERT OR UPDATE OR DELETE ON cash_denominations
    FOR EACH ROW EXECUTE FUNCTION update_cash_count_total();

-- ============================================================
-- 14. TRIGGER: auto-create shortage/overage when a count is CONFIRMED
-- ============================================================
CREATE OR REPLACE FUNCTION create_shortage_or_overage()
RETURNS TRIGGER AS $$
BEGIN
    -- Only act on transition into CONFIRMED
    IF NEW.status_code <> 'CONFIRMED' THEN
        RETURN NEW;
    END IF;
    IF OLD.status_code = 'CONFIRMED' THEN
        RETURN NEW;   -- already processed
    END IF;

    IF NEW.variance < 0 THEN
        INSERT INTO cash_shortages
            (cash_count_id, amount, reported_by)
        VALUES
            (NEW.id, ABS(NEW.variance), NEW.counted_by)
        ON CONFLICT (cash_count_id) DO NOTHING;

    ELSIF NEW.variance > 0 THEN
        INSERT INTO cash_overages
            (cash_count_id, amount, reported_by)
        VALUES
            (NEW.id, NEW.variance, NEW.counted_by)
        ON CONFLICT (cash_count_id) DO NOTHING;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cash_count_discrepancy
    BEFORE UPDATE ON cash_counts
    FOR EACH ROW EXECUTE FUNCTION create_shortage_or_overage();

-- ============================================================
-- 15. TRIGGER: apply cash_transfer to both cash_accounts on COMPLETED
-- ============================================================
CREATE OR REPLACE FUNCTION apply_cash_transfer()
RETURNS TRIGGER AS $$
BEGIN
    -- Only act on transition into COMPLETED
    IF NEW.status_code <> 'COMPLETED' THEN
        RETURN NEW;
    END IF;
    IF OLD.status_code = 'COMPLETED' THEN
        RETURN NEW;
    END IF;

    -- Debit source, credit destination
    UPDATE cash_accounts
       SET balance = balance - NEW.amount
     WHERE id = NEW.from_cash_account_id;

    UPDATE cash_accounts
       SET balance = balance + NEW.amount
     WHERE id = NEW.to_cash_account_id;

    -- Also record two cash_transactions for a full audit trail
    INSERT INTO cash_transactions
        (cash_account_id, direction_code, amount, narrative, performed_by)
    VALUES
        (NEW.from_cash_account_id, 'CASH_OUT', NEW.amount,
         'Cash transfer #' || NEW.id::TEXT, NEW.approved_by),
        (NEW.to_cash_account_id,   'CASH_IN',  NEW.amount,
         'Cash transfer #' || NEW.id::TEXT, NEW.approved_by);

    NEW.transferred_at := COALESCE(NEW.transferred_at, CURRENT_TIMESTAMP);

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cash_transfer_apply
    BEFORE UPDATE ON cash_transfers
    FOR EACH ROW EXECUTE FUNCTION apply_cash_transfer();

-- ============================================================
-- 16. HELPER: open a teller session
-- ============================================================
CREATE OR REPLACE FUNCTION open_teller_session(
    p_teller_id        UUID,
    p_opening_balance  NUMERIC,
    p_currency_code    VARCHAR(5),
    p_opened_by        UUID
)
RETURNS UUID AS $$
DECLARE
    v_session_id UUID;
    v_branch_id  UUID;
BEGIN
    -- Fetch teller details
    SELECT branch_id INTO v_branch_id FROM tellers WHERE id = p_teller_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Teller % not found', p_teller_id;
    END IF;

    -- Create session
    INSERT INTO teller_sessions
        (teller_id, opened_by, opening_balance, status_code)
    VALUES
        (p_teller_id, p_opened_by, p_opening_balance, 'OPEN')
    RETURNING id INTO v_session_id;

    -- Create cash_account with the opening balance
    INSERT INTO cash_accounts
        (teller_session_id, teller_id, branch_id, currency_code, balance)
    VALUES
        (v_session_id, p_teller_id, v_branch_id, p_currency_code, p_opening_balance);

    RETURN v_session_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 17. HELPER: close a teller session
-- ============================================================
CREATE OR REPLACE FUNCTION close_teller_session(
    p_session_id       UUID,
    p_closing_balance  NUMERIC,
    p_closed_by        UUID,
    p_notes            TEXT DEFAULT NULL
)
RETURNS NUMERIC AS $$
DECLARE
    v_session  RECORD;
    v_expected NUMERIC(20,4);
    v_variance NUMERIC(20,4);
BEGIN
    SELECT * INTO v_session FROM teller_sessions WHERE id = p_session_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Teller session % not found', p_session_id;
    END IF;

    IF v_session.status_code <> 'OPEN' THEN
        RAISE EXCEPTION 'Session % is not OPEN (current: %)',
            p_session_id, v_session.status_code;
    END IF;

    v_expected := v_session.opening_balance
                + v_session.total_cash_in
                - v_session.total_cash_out;
    v_variance := p_closing_balance - v_expected;

    UPDATE teller_sessions
       SET closed_at        = CURRENT_TIMESTAMP,
           closed_by        = p_closed_by,
           closing_balance  = p_closing_balance,
           discrepancy      = v_variance,
           discrepancy_notes= p_notes,
           status_code      = 'CLOSED'
     WHERE id = p_session_id;

    RETURN v_variance;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- DONE
-- ============================================================