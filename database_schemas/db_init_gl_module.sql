-- ============================================================
-- DOEZ CBS — Accounting / General Ledger module
-- Depends on:
--   db_init_institution_module.sql  (institutions, branches, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (GL_ACCOUNT_CATEGORY,
--                                    GL_ACCOUNT_TYPE,
--                                    ACCOUNTING_PERIOD_STATUS,
--                                    JOURNAL_ENTRY_STATUS, DR_CR)
--   db_init_currencies_module.sql   (currencies)
--   db_init_transactions_module.sql (transactions)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_gl_module.sql
-- ============================================================

-- ============================================================
-- 1. CHART OF ACCOUNTS
--    Hierarchical GL account tree (self-referencing parent_id)
-- ============================================================
CREATE TABLE chart_of_accounts (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,
    parent_id             UUID,

    code                  VARCHAR(30) NOT NULL,
    name                  VARCHAR(200) NOT NULL,
    description           TEXT,

    account_category_code VARCHAR(50) NOT NULL,
    account_category_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('GL_ACCOUNT_CATEGORY') STORED,

    account_type_code     VARCHAR(50) NOT NULL,
    account_type_domain   VARCHAR(50)
                          GENERATED ALWAYS AS ('GL_ACCOUNT_TYPE') STORED,

    -- Natural side (for reporting: asset/expense are DEBIT-normal)
    normal_balance_code   VARCHAR(50) NOT NULL,
    normal_balance_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('DR_CR') STORED,

    currency_code         VARCHAR(5),
    is_postable           BOOLEAN NOT NULL DEFAULT TRUE,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT coa_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT coa_fk_to_parent
        FOREIGN KEY (parent_id) REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,

    CONSTRAINT coa_fk_to_category
        FOREIGN KEY (account_category_domain, account_category_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT coa_fk_to_type
        FOREIGN KEY (account_type_domain, account_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT coa_fk_to_normal_balance
        FOREIGN KEY (normal_balance_domain, normal_balance_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT coa_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_coa_code_per_inst UNIQUE (institution_id, code),

    CONSTRAINT chk_coa_no_self_parent
        CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE INDEX idx_coa_inst     ON chart_of_accounts(institution_id);
CREATE INDEX idx_coa_parent   ON chart_of_accounts(parent_id);
CREATE INDEX idx_coa_category ON chart_of_accounts(account_category_code);
CREATE INDEX idx_coa_type     ON chart_of_accounts(account_type_code);

CREATE TRIGGER trg_coa_updated
    BEFORE UPDATE ON chart_of_accounts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. ACCOUNTING PERIODS
-- ============================================================
CREATE TABLE accounting_periods (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id  UUID NOT NULL,

    name            VARCHAR(100) NOT NULL,
    period_start    DATE NOT NULL,
    period_end      DATE NOT NULL,

    status_code     VARCHAR(50) NOT NULL,
    status_domain   VARCHAR(50)
                    GENERATED ALWAYS AS ('ACCOUNTING_PERIOD_STATUS') STORED,

    opened_at       TIMESTAMP,
    closed_at       TIMESTAMP,

    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT accounting_periods_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT accounting_periods_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_accounting_period_name
        UNIQUE (institution_id, name),

    CONSTRAINT chk_accounting_period_dates
        CHECK (period_end >= period_start)
);

CREATE INDEX idx_accounting_periods_inst   ON accounting_periods(institution_id);
CREATE INDEX idx_accounting_periods_dates  ON accounting_periods(period_start, period_end);
CREATE INDEX idx_accounting_periods_status ON accounting_periods(status_code);

CREATE TRIGGER trg_accounting_periods_updated
    BEFORE UPDATE ON accounting_periods
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Prevent overlapping periods per institution
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE accounting_periods
    ADD CONSTRAINT no_overlapping_periods
    EXCLUDE USING gist (
        institution_id WITH =,
        daterange(period_start, period_end, '[]') WITH &&
    );

-- ============================================================
-- 3. JOURNAL ENTRIES
-- ============================================================
CREATE TABLE journal_entries (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id  UUID NOT NULL,
    branch_id       UUID,
    transaction_id  UUID,          -- nullable: manual entries have no txn

    entry_number    VARCHAR(30) NOT NULL,
    entry_date      DATE NOT NULL DEFAULT CURRENT_DATE,
    description     TEXT,

    status_code     VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    status_domain   VARCHAR(50)
                    GENERATED ALWAYS AS ('JOURNAL_ENTRY_STATUS') STORED,

    currency_code   VARCHAR(5) NOT NULL,

    posted_at       TIMESTAMP,
    posted_by       UUID,
    reversal_of     UUID,          -- self-ref: reversal entry
    is_reversal     BOOLEAN NOT NULL DEFAULT FALSE,

    created_by      UUID,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT journal_entries_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT journal_entries_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,

    CONSTRAINT journal_entries_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT journal_entries_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT journal_entries_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT journal_entries_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT journal_entries_fk_to_posted_by
        FOREIGN KEY (posted_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT journal_entries_fk_to_reversal_of
        FOREIGN KEY (reversal_of) REFERENCES journal_entries(id) ON DELETE RESTRICT,

    CONSTRAINT uq_journal_entry_number
        UNIQUE (institution_id, entry_number),

    CONSTRAINT chk_journal_entries_reversal
        CHECK ((is_reversal = FALSE AND reversal_of IS NULL)
            OR (is_reversal = TRUE  AND reversal_of IS NOT NULL))
);

CREATE INDEX idx_journal_entries_inst        ON journal_entries(institution_id);
CREATE INDEX idx_journal_entries_branch      ON journal_entries(branch_id);
CREATE INDEX idx_journal_entries_txn         ON journal_entries(transaction_id);
CREATE INDEX idx_journal_entries_status      ON journal_entries(status_code);
CREATE INDEX idx_journal_entries_date        ON journal_entries(entry_date DESC);
CREATE INDEX idx_journal_entries_posted_at   ON journal_entries(posted_at);

CREATE TRIGGER trg_journal_entries_updated
    BEFORE UPDATE ON journal_entries
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. JOURNAL ENTRY LINES
--    Each line is either DEBIT or CREDIT (never both).
-- ============================================================
CREATE TABLE journal_entry_lines (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_entry_id  UUID NOT NULL,
    gl_account_id     UUID NOT NULL,

    line_number       INT NOT NULL CHECK (line_number > 0),

    debit_amount      NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (debit_amount  >= 0),
    credit_amount     NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),

    -- Signed amount = debit − credit
    signed_amount     NUMERIC(20,4)
                      GENERATED ALWAYS AS (debit_amount - credit_amount) STORED,

    narrative         VARCHAR(255),
    cost_center       VARCHAR(100),

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT journal_entry_lines_fk_to_entry
        FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE CASCADE,

    CONSTRAINT journal_entry_lines_fk_to_gl_account
        FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,

    CONSTRAINT uq_journal_entry_line_number
        UNIQUE (journal_entry_id, line_number),

    -- Exactly one of debit/credit must be > 0
    CONSTRAINT chk_journal_line_one_side
        CHECK (
            (debit_amount > 0 AND credit_amount = 0) OR
            (debit_amount = 0 AND credit_amount > 0)
        )
);

CREATE INDEX idx_journal_entry_lines_entry     ON journal_entry_lines(journal_entry_id);
CREATE INDEX idx_journal_entry_lines_gl        ON journal_entry_lines(gl_account_id);

-- ============================================================
-- 5. GENERAL LEDGER
--    Immutable per-line posting record (one row per posted line)
-- ============================================================
CREATE TABLE general_ledger (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gl_account_id          UUID NOT NULL,
    journal_entry_line_id  UUID NOT NULL,
    journal_entry_id       UUID NOT NULL,

    posted_at              TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    entry_date             DATE NOT NULL,

    debit_amount           NUMERIC(20,4) NOT NULL DEFAULT 0,
    credit_amount          NUMERIC(20,4) NOT NULL DEFAULT 0,
    signed_amount          NUMERIC(20,4) NOT NULL,

    currency_code          VARCHAR(5) NOT NULL,
    narrative              VARCHAR(255),

    CONSTRAINT gl_fk_to_gl_account
        FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,

    CONSTRAINT gl_fk_to_journal_line
        FOREIGN KEY (journal_entry_line_id) REFERENCES journal_entry_lines(id) ON DELETE RESTRICT,

    CONSTRAINT gl_fk_to_journal_entry
        FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE RESTRICT,

    CONSTRAINT gl_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_gl_journal_line UNIQUE (journal_entry_line_id)
);

CREATE INDEX idx_gl_account     ON general_ledger(gl_account_id);
CREATE INDEX idx_gl_entry       ON general_ledger(journal_entry_id);
CREATE INDEX idx_gl_posted_at   ON general_ledger(posted_at DESC);
CREATE INDEX idx_gl_entry_date  ON general_ledger(entry_date DESC);

-- ============================================================
-- 6. OPENING BALANCES
-- ============================================================
CREATE TABLE opening_balances (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gl_account_id  UUID NOT NULL,
    period_id      UUID NOT NULL,

    debit_amount   NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (debit_amount  >= 0),
    credit_amount  NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),

    signed_amount  NUMERIC(20,4)
                   GENERATED ALWAYS AS (debit_amount - credit_amount) STORED,

    created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT opening_balances_fk_to_gl
        FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE CASCADE,

    CONSTRAINT opening_balances_fk_to_period
        FOREIGN KEY (period_id) REFERENCES accounting_periods(id) ON DELETE CASCADE,

    CONSTRAINT uq_opening_balance UNIQUE (gl_account_id, period_id),

    CONSTRAINT chk_opening_balance_one_side
        CHECK (
            (debit_amount > 0 AND credit_amount = 0) OR
            (debit_amount = 0 AND credit_amount > 0) OR
            (debit_amount = 0 AND credit_amount = 0)
        )
);

CREATE INDEX idx_opening_balances_gl     ON opening_balances(gl_account_id);
CREATE INDEX idx_opening_balances_period ON opening_balances(period_id);

CREATE TRIGGER trg_opening_balances_updated
    BEFORE UPDATE ON opening_balances
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 7. LEDGER BALANCES (running balance per GL account per period)
-- ============================================================
CREATE TABLE ledger_balances (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gl_account_id     UUID NOT NULL,
    period_id         UUID NOT NULL,

    opening_balance   NUMERIC(20,4) NOT NULL DEFAULT 0,
    total_debits      NUMERIC(20,4) NOT NULL DEFAULT 0,
    total_credits     NUMERIC(20,4) NOT NULL DEFAULT 0,
    balance           NUMERIC(20,4) NOT NULL DEFAULT 0,

    updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT ledger_balances_fk_to_gl
        FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE CASCADE,

    CONSTRAINT ledger_balances_fk_to_period
        FOREIGN KEY (period_id) REFERENCES accounting_periods(id) ON DELETE CASCADE,

    CONSTRAINT uq_ledger_balance UNIQUE (gl_account_id, period_id)
);

CREATE INDEX idx_ledger_balances_gl     ON ledger_balances(gl_account_id);
CREATE INDEX idx_ledger_balances_period ON ledger_balances(period_id);

CREATE TRIGGER trg_ledger_balances_updated
    BEFORE UPDATE ON ledger_balances
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 8. CLOSING BALANCES (frozen snapshot at period close)
-- ============================================================
CREATE TABLE closing_balances (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gl_account_id     UUID NOT NULL,
    period_id         UUID NOT NULL,

    debit_amount      NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (debit_amount  >= 0),
    credit_amount     NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),

    signed_amount     NUMERIC(20,4)
                      GENERATED ALWAYS AS (debit_amount - credit_amount) STORED,

    closed_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_by         UUID,

    CONSTRAINT closing_balances_fk_to_gl
        FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE CASCADE,

    CONSTRAINT closing_balances_fk_to_period
        FOREIGN KEY (period_id) REFERENCES accounting_periods(id) ON DELETE CASCADE,

    CONSTRAINT closing_balances_fk_to_user
        FOREIGN KEY (closed_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_closing_balance UNIQUE (gl_account_id, period_id)
);

CREATE INDEX idx_closing_balances_gl     ON closing_balances(gl_account_id);
CREATE INDEX idx_closing_balances_period ON closing_balances(period_id);

-- ============================================================
-- 9. ACCOUNTING ADJUSTMENTS
-- ============================================================
CREATE TABLE accounting_adjustments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id  UUID NOT NULL,
    period_id       UUID NOT NULL,

    adjustment_number VARCHAR(30) NOT NULL,
    reason          TEXT NOT NULL,

    status_code     VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    status_domain   VARCHAR(50)
                    GENERATED ALWAYS AS ('JOURNAL_ENTRY_STATUS') STORED,

    posted_at       TIMESTAMP,
    created_by      UUID,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT accounting_adjustments_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT accounting_adjustments_fk_to_period
        FOREIGN KEY (period_id) REFERENCES accounting_periods(id) ON DELETE RESTRICT,

    CONSTRAINT accounting_adjustments_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT accounting_adjustments_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_accounting_adjustment_number
        UNIQUE (institution_id, adjustment_number)
);

CREATE INDEX idx_accounting_adjustments_inst   ON accounting_adjustments(institution_id);
CREATE INDEX idx_accounting_adjustments_period ON accounting_adjustments(period_id);

CREATE TRIGGER trg_accounting_adjustments_updated
    BEFORE UPDATE ON accounting_adjustments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 10. ACCOUNTING ADJUSTMENT LINES
-- ============================================================
CREATE TABLE accounting_adjustment_lines (
    id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    accounting_adjustment_id   UUID NOT NULL,
    gl_account_id              UUID NOT NULL,

    line_number                INT NOT NULL CHECK (line_number > 0),

    debit_amount               NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (debit_amount  >= 0),
    credit_amount              NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),

    signed_amount              NUMERIC(20,4)
                               GENERATED ALWAYS AS (debit_amount - credit_amount) STORED,

    narrative                  VARCHAR(255),
    created_at                 TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT adj_lines_fk_to_adjustment
        FOREIGN KEY (accounting_adjustment_id) REFERENCES accounting_adjustments(id) ON DELETE CASCADE,

    CONSTRAINT adj_lines_fk_to_gl
        FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,

    CONSTRAINT uq_adj_line_number
        UNIQUE (accounting_adjustment_id, line_number),

    CONSTRAINT chk_adj_line_one_side
        CHECK (
            (debit_amount > 0 AND credit_amount = 0) OR
            (debit_amount = 0 AND credit_amount > 0)
        )
);

CREATE INDEX idx_adj_lines_adjustment ON accounting_adjustment_lines(accounting_adjustment_id);
CREATE INDEX idx_adj_lines_gl         ON accounting_adjustment_lines(gl_account_id);

-- ============================================================
-- 11. TRIGGER: enforce balanced journal entry (deferred)
--     Runs once per transaction at COMMIT, after all lines inserted.
-- ============================================================
CREATE OR REPLACE FUNCTION check_journal_entry_balanced()
RETURNS TRIGGER AS $$
DECLARE
    v_entry_id  UUID;
    v_debits    NUMERIC(20,4);
    v_credits   NUMERIC(20,4);
    v_status    VARCHAR(50);
BEGIN
    -- Which journal entry are we checking?
    v_entry_id := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);

    -- Skip if the entry is still a draft
    SELECT status_code INTO v_status
      FROM journal_entries
     WHERE id = v_entry_id;

    IF v_status IS NULL OR v_status NOT IN ('POSTED','APPROVED') THEN
        RETURN NULL;
    END IF;

    SELECT COALESCE(SUM(debit_amount),0), COALESCE(SUM(credit_amount),0)
      INTO v_debits, v_credits
      FROM journal_entry_lines
     WHERE journal_entry_id = v_entry_id;

    IF v_debits <> v_credits THEN
        RAISE EXCEPTION
            'Journal entry % is unbalanced: debits=%, credits=%',
            v_entry_id, v_debits, v_credits;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_journal_entry_balanced
    AFTER INSERT OR UPDATE ON journal_entry_lines
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION check_journal_entry_balanced();

-- ============================================================
-- 12. TRIGGER: post journal entry to GL + update ledger_balances
--     Fires when journal_entries.status → POSTED.
-- ============================================================
CREATE OR REPLACE FUNCTION post_journal_entry_to_gl()
RETURNS TRIGGER AS $$
DECLARE
    v_line          RECORD;
    v_period_id     UUID;
    v_debits        NUMERIC(20,4);
    v_credits       NUMERIC(20,4);
BEGIN
    -- Only act on transition into POSTED
    IF NEW.status_code <> 'POSTED' THEN
        RETURN NEW;
    END IF;

    IF OLD.status_code = 'POSTED' THEN
        RETURN NEW;                 -- already posted, nothing to do
    END IF;

    -- Find the accounting period covering entry_date
    SELECT id INTO v_period_id
      FROM accounting_periods
     WHERE institution_id = NEW.institution_id
       AND NEW.entry_date BETWEEN period_start AND period_end
     LIMIT 1;

    IF v_period_id IS NULL THEN
        RAISE EXCEPTION
            'No accounting period covers % for institution %',
            NEW.entry_date, NEW.institution_id;
    END IF;

    -- Period must be open
    IF (SELECT status_code FROM accounting_periods WHERE id = v_period_id) <> 'OPEN' THEN
        RAISE EXCEPTION 'Accounting period % is not OPEN', v_period_id;
    END IF;

    -- Balance check (also enforced by deferred trigger)
    SELECT COALESCE(SUM(debit_amount),0), COALESCE(SUM(credit_amount),0)
      INTO v_debits, v_credits
      FROM journal_entry_lines
     WHERE journal_entry_id = NEW.id;

    IF v_debits <> v_credits THEN
        RAISE EXCEPTION
            'Cannot post unbalanced journal entry % (debits=%, credits=%)',
            NEW.id, v_debits, v_credits;
    END IF;

    -- Insert GL rows for each line
    FOR v_line IN
        SELECT * FROM journal_entry_lines WHERE journal_entry_id = NEW.id
    LOOP
        INSERT INTO general_ledger
            (gl_account_id, journal_entry_line_id, journal_entry_id,
             posted_at, entry_date,
             debit_amount, credit_amount, signed_amount,
             currency_code, narrative)
        VALUES
            (v_line.gl_account_id, v_line.id, NEW.id,
             CURRENT_TIMESTAMP, NEW.entry_date,
             v_line.debit_amount, v_line.credit_amount, v_line.signed_amount,
             NEW.currency_code, v_line.narrative);

        -- Upsert running ledger_balances
        INSERT INTO ledger_balances
            (gl_account_id, period_id, opening_balance,
             total_debits, total_credits, balance)
        VALUES
            (v_line.gl_account_id, v_period_id, 0,
             v_line.debit_amount, v_line.credit_amount,
             v_line.signed_amount)
        ON CONFLICT (gl_account_id, period_id) DO UPDATE
            SET total_debits  = ledger_balances.total_debits  + EXCLUDED.total_debits,
                total_credits = ledger_balances.total_credits + EXCLUDED.total_credits,
                balance       = ledger_balances.balance       + EXCLUDED.balance,
                updated_at    = CURRENT_TIMESTAMP;
    END LOOP;

    -- Stamp posted_at / posted_by (posted_by set by caller)
    NEW.posted_at := COALESCE(NEW.posted_at, CURRENT_TIMESTAMP);

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entries_post
    BEFORE UPDATE ON journal_entries
    FOR EACH ROW EXECUTE FUNCTION post_journal_entry_to_gl();

-- ============================================================
-- 13. TRIGGER: make posted journal entries immutable
-- ============================================================
CREATE OR REPLACE FUNCTION guard_posted_journal_entry()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status_code = 'POSTED' THEN
        -- Only allow status flip (e.g. to REVERSED) and updated_at
        IF NEW.entry_date      <> OLD.entry_date
        OR NEW.institution_id  <> OLD.institution_id
        OR NEW.currency_code   <> OLD.currency_code
        OR NEW.entry_number    <> OLD.entry_number THEN
            RAISE EXCEPTION
                'Cannot modify a posted journal entry (id=%)', OLD.id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entries_immutable
    BEFORE UPDATE ON journal_entries
    FOR EACH ROW EXECUTE FUNCTION guard_posted_journal_entry();

-- ============================================================
-- 14. TRIGGER: freeze lines of a posted entry
-- ============================================================
CREATE OR REPLACE FUNCTION guard_posted_journal_entry_lines()
RETURNS TRIGGER AS $$
DECLARE
    v_status VARCHAR(50);
    v_entry  UUID;
BEGIN
    v_entry := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);

    SELECT status_code INTO v_status
      FROM journal_entries WHERE id = v_entry;

    IF v_status = 'POSTED' THEN
        RAISE EXCEPTION
            'Cannot modify lines of a POSTED journal entry (%)', v_entry;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entry_lines_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON journal_entry_lines
    FOR EACH ROW EXECUTE FUNCTION guard_posted_journal_entry_lines();

-- ============================================================
-- DONE
-- ============================================================