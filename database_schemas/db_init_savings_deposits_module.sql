-- ============================================================
-- DOEZ CBS — Savings / Deposits module
-- Depends on:
--   db_init_institution_module.sql  (institutions, branches, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (DEPOSIT_PRODUCT_TYPE,
--                                    FIXED_DEPOSIT_STATUS,
--                                    DEPOSIT_WITHDRAWAL_TYPE,
--                                    INTEREST_ACCRUAL_STATUS,
--                                    INTEREST_COMPOUNDING_FREQUENCY)
--   db_init_currencies_module.sql   (currencies)
--   db_init_accounts_module.sql     (accounts, account_balances)
--   db_init_transactions_module.sql (transactions)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_savings_deposits_module.sql
-- ============================================================

-- ============================================================
-- 1. DEPOSIT PRODUCTS
--    Catalogue of savings & deposit products offered by an institution
-- ============================================================
CREATE TABLE deposit_products (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id           UUID NOT NULL,

    code                     VARCHAR(30)  NOT NULL,
    name                     VARCHAR(150) NOT NULL,
    description              TEXT,

    product_type_code        VARCHAR(50) NOT NULL,
    product_type_domain      VARCHAR(50)
                             GENERATED ALWAYS AS ('DEPOSIT_PRODUCT_TYPE') STORED,

    currency_code            VARCHAR(5) NOT NULL,

    -- Pricing
    interest_rate            NUMERIC(10,6) NOT NULL DEFAULT 0 CHECK (interest_rate >= 0),
    interest_method_code     VARCHAR(50) NOT NULL DEFAULT 'SIMPLE',
    interest_method_domain   VARCHAR(50)
                             GENERATED ALWAYS AS ('LOAN_INTEREST_METHOD') STORED,

    compounding_frequency_code VARCHAR(50) NOT NULL DEFAULT 'MONTHLY',
    compounding_frequency_domain VARCHAR(50)
                             GENERATED ALWAYS AS ('INTEREST_COMPOUNDING_FREQUENCY') STORED,

    -- Rules
    minimum_balance          NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (minimum_balance >= 0),
    minimum_opening_amount   NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (minimum_opening_amount >= 0),
    maximum_balance          NUMERIC(20,4) CHECK (maximum_balance >= 0),

    -- Terms (for term products; NULL for call / savings)
    default_term_months      INT CHECK (default_term_months IS NULL OR default_term_months > 0),
    min_term_months          INT CHECK (min_term_months IS NULL OR min_term_months > 0),
    max_term_months          INT CHECK (max_term_months IS NULL OR max_term_months > 0),

    -- Early withdrawal
    early_withdrawal_allowed BOOLEAN NOT NULL DEFAULT TRUE,
    early_withdrawal_penalty_rate NUMERIC(10,6)
                             CHECK (early_withdrawal_penalty_rate >= 0),

    -- Dormancy / lifecycle
    dormancy_days            INT NOT NULL DEFAULT 365 CHECK (dormancy_days >= 0),
    auto_renew               BOOLEAN NOT NULL DEFAULT FALSE,

    -- GL linkage (where the deposit liability is booked)
    gl_liability_account_id  UUID,

    is_active                BOOLEAN NOT NULL DEFAULT TRUE,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT deposit_products_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT deposit_products_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT deposit_products_fk_to_type
        FOREIGN KEY (product_type_domain, product_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT deposit_products_fk_to_method
        FOREIGN KEY (interest_method_domain, interest_method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT deposit_products_fk_to_compounding
        FOREIGN KEY (compounding_frequency_domain, compounding_frequency_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT deposit_products_fk_to_gl
        FOREIGN KEY (gl_liability_account_id) REFERENCES chart_of_accounts(id) ON DELETE SET NULL,

    CONSTRAINT uq_deposit_product_code UNIQUE (institution_id, code),

    CONSTRAINT chk_deposit_product_terms
        CHECK (min_term_months IS NULL OR max_term_months IS NULL
            OR max_term_months >= min_term_months),

    CONSTRAINT chk_deposit_product_balance
        CHECK (maximum_balance IS NULL OR maximum_balance >= minimum_balance)
);

CREATE INDEX idx_deposit_products_inst ON deposit_products(institution_id);
CREATE INDEX idx_deposit_products_type ON deposit_products(product_type_code);

CREATE TRIGGER trg_deposit_products_updated
    BEFORE UPDATE ON deposit_products
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. DEPOSIT TERMS
--    Term / rate combinations offered by a product
--    (e.g. 3 / 6 / 12 / 24 months, each with its own rate)
-- ============================================================
CREATE TABLE deposit_terms (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    deposit_product_id UUID NOT NULL,

    term_months        INT NOT NULL CHECK (term_months > 0),
    interest_rate      NUMERIC(10,6) NOT NULL CHECK (interest_rate >= 0),

    minimum_amount     NUMERIC(20,4) CHECK (minimum_amount >= 0),

    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT deposit_terms_fk_to_product
        FOREIGN KEY (deposit_product_id) REFERENCES deposit_products(id) ON DELETE CASCADE,

    CONSTRAINT uq_deposit_term UNIQUE (deposit_product_id, term_months)
);

CREATE INDEX idx_deposit_terms_product ON deposit_terms(deposit_product_id);

CREATE TRIGGER trg_deposit_terms_updated
    BEFORE UPDATE ON deposit_terms
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. SAVINGS INTEREST RATES
--    Tiered rates for savings products (min/max balance bands)
-- ============================================================
CREATE TABLE savings_interest_rates (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    deposit_product_id UUID NOT NULL,

    tier_min_balance   NUMERIC(20,4) NOT NULL CHECK (tier_min_balance >= 0),
    tier_max_balance   NUMERIC(20,4) CHECK (tier_max_balance IS NULL OR tier_max_balance > 0),
    rate               NUMERIC(10,6) NOT NULL CHECK (rate >= 0),

    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT savings_rates_fk_to_product
        FOREIGN KEY (deposit_product_id) REFERENCES deposit_products(id) ON DELETE CASCADE,

    CONSTRAINT uq_savings_rate_tier UNIQUE (deposit_product_id, tier_min_balance),

    CONSTRAINT chk_savings_rate_band
        CHECK (tier_max_balance IS NULL OR tier_max_balance > tier_min_balance)
);

CREATE INDEX idx_savings_rates_product ON savings_interest_rates(deposit_product_id);

CREATE TRIGGER trg_savings_interest_rates_updated
    BEFORE UPDATE ON savings_interest_rates
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. FIXED DEPOSITS
--    One row per fixed deposit certificate, linked to an account
-- ============================================================
CREATE TABLE fixed_deposits (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id        UUID NOT NULL,
    branch_id             UUID,
    client_id             UUID NOT NULL,
    account_id            UUID NOT NULL,           -- the FD's own savings-like account
    source_account_id     UUID,                    -- where principal came from
    deposit_product_id    UUID NOT NULL,

    certificate_number    VARCHAR(30) NOT NULL,

    currency_code         VARCHAR(5)  NOT NULL,

    principal_amount      NUMERIC(20,4) NOT NULL CHECK (principal_amount > 0),
    interest_rate         NUMERIC(10,6) NOT NULL CHECK (interest_rate >= 0),
    term_months           INT NOT NULL CHECK (term_months > 0),

    start_date            DATE NOT NULL DEFAULT CURRENT_DATE,
    maturity_date         DATE NOT NULL,
    maturity_instruction_code VARCHAR(50) NOT NULL DEFAULT 'CREDIT_TO_ACCOUNT',
    maturity_instruction_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('MATURITY_INSTRUCTION') STORED,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('FIXED_DEPOSIT_STATUS') STORED,

    -- Running totals
    accrued_interest      NUMERIC(20,4) NOT NULL DEFAULT 0,
    paid_interest         NUMERIC(20,4) NOT NULL DEFAULT 0,
    premature_withdrawal_penalty NUMERIC(20,4) NOT NULL DEFAULT 0,

    -- Lifecycle
    closed_at             TIMESTAMP,
    closed_by             UUID,
    rolled_over_from_id   UUID,                    -- if this FD came from a renewal
    auto_renew            BOOLEAN NOT NULL DEFAULT FALSE,

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT fixed_deposits_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT fixed_deposits_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,

    CONSTRAINT fixed_deposits_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE RESTRICT,

    CONSTRAINT fixed_deposits_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,

    CONSTRAINT fixed_deposits_fk_to_source_account
        FOREIGN KEY (source_account_id) REFERENCES accounts(id) ON DELETE SET NULL,

    CONSTRAINT fixed_deposits_fk_to_product
        FOREIGN KEY (deposit_product_id) REFERENCES deposit_products(id) ON DELETE RESTRICT,

    CONSTRAINT fixed_deposits_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT fixed_deposits_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT fixed_deposits_fk_to_maturity_instruction
        FOREIGN KEY (maturity_instruction_domain, maturity_instruction_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT fixed_deposits_fk_to_closed_by
        FOREIGN KEY (closed_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT fixed_deposits_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT fixed_deposits_fk_to_rollover
        FOREIGN KEY (rolled_over_from_id) REFERENCES fixed_deposits(id) ON DELETE SET NULL,

    -- Business rules
    CONSTRAINT uq_fixed_deposit_cert UNIQUE (institution_id, certificate_number),

    CONSTRAINT chk_fixed_deposit_dates
        CHECK (maturity_date > start_date),

    CONSTRAINT chk_fixed_deposit_interest
        CHECK (accrued_interest >= 0 AND paid_interest >= 0)
);

CREATE INDEX idx_fixed_deposits_inst    ON fixed_deposits(institution_id);
CREATE INDEX idx_fixed_deposits_branch  ON fixed_deposits(branch_id);
CREATE INDEX idx_fixed_deposits_client  ON fixed_deposits(client_id);
CREATE INDEX idx_fixed_deposits_account ON fixed_deposits(account_id);
CREATE INDEX idx_fixed_deposits_product ON fixed_deposits(deposit_product_id);
CREATE INDEX idx_fixed_deposits_status  ON fixed_deposits(status_code);
CREATE INDEX idx_fixed_deposits_maturity ON fixed_deposits(maturity_date);

CREATE TRIGGER trg_fixed_deposits_updated
    BEFORE UPDATE ON fixed_deposits
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Only one active FD per account
CREATE UNIQUE INDEX uq_fd_active_account
    ON fixed_deposits(account_id)
    WHERE status_code IN ('ACTIVE','MATURED','PENDING_RENEWAL');

-- ============================================================
-- 5. FIXED DEPOSIT INTEREST
--    Time series of accruals for a fixed deposit
-- ============================================================
CREATE TABLE fixed_deposit_interest (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    fixed_deposit_id  UUID NOT NULL,

    accrual_date      DATE NOT NULL,
    rate              NUMERIC(10,6) NOT NULL CHECK (rate >= 0),
    principal_base    NUMERIC(20,4) NOT NULL CHECK (principal_base > 0),
    accrued_amount    NUMERIC(20,4) NOT NULL CHECK (accrued_amount >= 0),
    cumulative_amount NUMERIC(20,4) NOT NULL DEFAULT 0,

    is_posted         BOOLEAN NOT NULL DEFAULT FALSE,
    journal_entry_id  UUID,
    transaction_id    UUID,

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fd_interest_fk_to_fd
        FOREIGN KEY (fixed_deposit_id) REFERENCES fixed_deposits(id) ON DELETE CASCADE,

    CONSTRAINT fd_interest_fk_to_journal
        FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE SET NULL,

    CONSTRAINT fd_interest_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT uq_fd_interest_date UNIQUE (fixed_deposit_id, accrual_date)
);

CREATE INDEX idx_fd_interest_fd     ON fixed_deposit_interest(fixed_deposit_id);
CREATE INDEX idx_fd_interest_date   ON fixed_deposit_interest(accrual_date DESC);

-- ============================================================
-- 6. SAVINGS INTEREST ACCRUALS
--    Time series of accruals for a savings / call account
-- ============================================================
CREATE TABLE savings_interest_accruals (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id        UUID NOT NULL,

    accrual_date      DATE NOT NULL,
    principal_base    NUMERIC(20,4) NOT NULL CHECK (principal_base >= 0),
    rate_applied      NUMERIC(10,6) NOT NULL CHECK (rate_applied >= 0),
    amount            NUMERIC(20,4) NOT NULL CHECK (amount >= 0),

    is_capitalized    BOOLEAN NOT NULL DEFAULT FALSE,
    capitalized_at    TIMESTAMP,

    is_posted         BOOLEAN NOT NULL DEFAULT FALSE,
    journal_entry_id  UUID,
    transaction_id    UUID,

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT savings_accruals_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,

    CONSTRAINT savings_accruals_fk_to_journal
        FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE SET NULL,

    CONSTRAINT savings_accruals_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT uq_savings_accrual_date UNIQUE (account_id, accrual_date)
);

CREATE INDEX idx_savings_accruals_account ON savings_interest_accruals(account_id);
CREATE INDEX idx_savings_accruals_date    ON savings_interest_accruals(accrual_date DESC);
CREATE INDEX idx_savings_accruals_capital ON savings_interest_accruals(account_id)
    WHERE is_capitalized = FALSE;

-- ============================================================
-- 7. DEPOSIT WITHDRAWALS
--    Full or partial withdrawals from FDs (incl. premature)
-- ============================================================
CREATE TABLE deposit_withdrawals (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    fixed_deposit_id      UUID,                 -- NULL for savings-only withdrawals
    account_id            UUID NOT NULL,        -- account that received the payout
    transaction_id        UUID,

    withdrawal_type_code  VARCHAR(50) NOT NULL,
    withdrawal_type_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('DEPOSIT_WITHDRAWAL_TYPE') STORED,

    principal_amount      NUMERIC(20,4) NOT NULL CHECK (principal_amount > 0),
    interest_amount       NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (interest_amount >= 0),
    penalty_amount        NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (penalty_amount >= 0),

    net_amount            NUMERIC(20,4)
                          GENERATED ALWAYS AS (
                              principal_amount + interest_amount - penalty_amount
                          ) STORED,

    currency_code         VARCHAR(5) NOT NULL,
    withdrawn_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    withdrawn_by          UUID,
    notes                 TEXT,

    CONSTRAINT deposit_withdrawals_fk_to_fd
        FOREIGN KEY (fixed_deposit_id) REFERENCES fixed_deposits(id) ON DELETE RESTRICT,

    CONSTRAINT deposit_withdrawals_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,

    CONSTRAINT deposit_withdrawals_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT deposit_withdrawals_fk_to_type
        FOREIGN KEY (withdrawal_type_domain, withdrawal_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT deposit_withdrawals_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT deposit_withdrawals_fk_to_user
        FOREIGN KEY (withdrawn_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT chk_withdrawal_net_positive
        CHECK (net_amount >= 0)
);

CREATE INDEX idx_deposit_withdrawals_fd      ON deposit_withdrawals(fixed_deposit_id);
CREATE INDEX idx_deposit_withdrawals_account ON deposit_withdrawals(account_id);
CREATE INDEX idx_deposit_withdrawals_date    ON deposit_withdrawals(withdrawn_at DESC);

-- ============================================================
-- 8. TRIGGER: roll up FD interest from accruals
-- ============================================================
CREATE OR REPLACE FUNCTION update_fd_accrued_interest()
RETURNS TRIGGER AS $$
DECLARE
    v_fd_id  UUID;
    v_sum    NUMERIC(20,4);
BEGIN
    v_fd_id := COALESCE(NEW.fixed_deposit_id, OLD.fixed_deposit_id);

    SELECT COALESCE(SUM(accrued_amount),0)
      INTO v_sum
      FROM fixed_deposit_interest
     WHERE fixed_deposit_id = v_fd_id;

    UPDATE fixed_deposits
       SET accrued_interest = v_sum
     WHERE id = v_fd_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_fd_interest_rollup
    AFTER INSERT OR UPDATE OR DELETE ON fixed_deposit_interest
    FOR EACH ROW EXECUTE FUNCTION update_fd_accrued_interest();

-- ============================================================
-- 9. TRIGGER: FD maturity detection
--    Marks an FD as MATURED once maturity_date has been reached
--    and status is still ACTIVE.
-- ============================================================
CREATE OR REPLACE FUNCTION mark_fd_matured()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status_code = 'ACTIVE' AND NEW.maturity_date <= CURRENT_DATE THEN
        NEW.status_code := 'MATURED';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_fd_maturity
    BEFORE UPDATE ON fixed_deposits
    FOR EACH ROW EXECUTE FUNCTION mark_fd_matured();

-- ============================================================
-- 10. HELPER: accrue one day of interest for a fixed deposit
-- ============================================================
CREATE OR REPLACE FUNCTION accrue_fd_daily_interest(p_fd_id UUID, p_date DATE DEFAULT CURRENT_DATE)
RETURNS NUMERIC AS $$
DECLARE
    v_fd       RECORD;
    v_daily    NUMERIC(20,4);
    v_prev     NUMERIC(20,4);
BEGIN
    SELECT * INTO v_fd FROM fixed_deposits WHERE id = p_fd_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Fixed deposit % not found', p_fd_id;
    END IF;

    IF v_fd.status_code NOT IN ('ACTIVE','MATURED') THEN
        RETURN 0;
    END IF;

    v_daily := ROUND(
        v_fd.principal_amount * v_fd.interest_rate / 365.0,
        4
    );

    -- Carry-forward cumulative
    SELECT COALESCE(cumulative_amount, 0)
      INTO v_prev
      FROM fixed_deposit_interest
     WHERE fixed_deposit_id = p_fd_id
     ORDER BY accrual_date DESC
     LIMIT 1;

    INSERT INTO fixed_deposit_interest
        (fixed_deposit_id, accrual_date, rate, principal_base,
         accrued_amount, cumulative_amount)
    VALUES
        (p_fd_id, p_date, v_fd.interest_rate, v_fd.principal_amount,
         v_daily, v_prev + v_daily)
    ON CONFLICT (fixed_deposit_id, accrual_date) DO NOTHING;

    RETURN v_daily;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 11. HELPER: accrue one day of interest for a savings account
--     Applies tiered rates from savings_interest_rates when present.
-- ============================================================
CREATE OR REPLACE FUNCTION accrue_savings_daily_interest(
    p_account_id UUID,
    p_date       DATE DEFAULT CURRENT_DATE
)
RETURNS NUMERIC AS $$
DECLARE
    v_balance   NUMERIC(20,4);
    v_product   UUID;
    v_tier      RECORD;
    v_rate      NUMERIC(10,6);
    v_daily     NUMERIC(20,4);
BEGIN
    -- Current available balance
    SELECT available_balance INTO v_balance
      FROM account_balances
     WHERE account_id = p_account_id;

    IF v_balance IS NULL OR v_balance <= 0 THEN
        RETURN 0;
    END IF;

    -- Find product via accounts → account_products
    SELECT ap.id INTO v_product
      FROM accounts a
      JOIN account_products ap ON ap.id = a.account_product_id
     WHERE a.id = p_account_id;

    IF v_product IS NULL THEN
        RETURN 0;
    END IF;

    -- Find the applicable tier
    SELECT rate INTO v_rate
      FROM savings_interest_rates
     WHERE deposit_product_id = v_product
       AND is_active = TRUE
       AND v_balance >= tier_min_balance
       AND (tier_max_balance IS NULL OR v_balance <= tier_max_balance)
     ORDER BY tier_min_balance DESC
     LIMIT 1;

    IF v_rate IS NULL THEN
        RETURN 0;
    END IF;

    v_daily := ROUND(v_balance * v_rate / 365.0, 4);

    INSERT INTO savings_interest_accruals
        (account_id, accrual_date, principal_base, rate_applied, amount)
    VALUES
        (p_account_id, p_date, v_balance, v_rate, v_daily)
    ON CONFLICT (account_id, accrual_date) DO NOTHING;

    RETURN v_daily;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 12. HELPER: mature a fixed deposit
--     - Transfers principal + interest to the client's account
--       (or rolls over into a new FD) per maturity_instruction.
--     - Records a deposit_withdrawal of type MATURITY.
-- ============================================================
CREATE OR REPLACE FUNCTION mature_fixed_deposit(p_fd_id UUID)
RETURNS UUID AS $$
DECLARE
    v_fd          RECORD;
    v_new_fd_id   UUID;
    v_wd_id       UUID;
BEGIN
    SELECT * INTO v_fd FROM fixed_deposits WHERE id = p_fd_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Fixed deposit % not found', p_fd_id;
    END IF;
    IF v_fd.status_code <> 'MATURED' THEN
        RAISE EXCEPTION 'Fixed deposit % is not MATURED (current: %)', p_fd_id, v_fd.status_code;
    END IF;

    IF v_fd.maturity_instruction_code = 'ROLLOVER_PRINCIPAL'
       OR v_fd.maturity_instruction_code = 'ROLLOVER_PRINCIPAL_AND_INTEREST' THEN

        INSERT INTO fixed_deposits
            (institution_id, branch_id, client_id, account_id, source_account_id,
             deposit_product_id, certificate_number, currency_code,
             principal_amount, interest_rate, term_months,
             start_date, maturity_date, maturity_instruction_code,
             status_code, rolled_over_from_id, auto_renew, created_by)
        VALUES
            (v_fd.institution_id, v_fd.branch_id, v_fd.client_id, v_fd.account_id,
             v_fd.source_account_id, v_fd.deposit_product_id,
             v_fd.certificate_number || '-R', v_fd.currency_code,
             v_fd.principal_amount
                + CASE WHEN v_fd.maturity_instruction_code = 'ROLLOVER_PRINCIPAL_AND_INTEREST'
                       THEN v_fd.accrued_interest ELSE 0 END,
             v_fd.interest_rate, v_fd.term_months,
             CURRENT_DATE, (CURRENT_DATE + (v_fd.term_months || ' months')::INTERVAL)::DATE,
             v_fd.maturity_instruction_code, 'ACTIVE', v_fd.id, v_fd.auto_renew,
             v_fd.created_by)
        RETURNING id INTO v_new_fd_id;

        UPDATE fixed_deposits
           SET status_code = 'ROLLED_OVER',
               closed_at   = CURRENT_TIMESTAMP
         WHERE id = v_fd.id;

        RETURN v_new_fd_id;
    END IF;

    -- Otherwise: pay out principal + interest into the client's account
    INSERT INTO deposit_withdrawals
        (fixed_deposit_id, account_id, withdrawal_type_code,
         principal_amount, interest_amount, penalty_amount,
         currency_code, withdrawn_by)
    VALUES
        (v_fd.id, v_fd.account_id, 'MATURITY',
         v_fd.principal_amount, v_fd.accrued_interest, 0,
         v_fd.currency_code, v_fd.created_by)
    RETURNING id INTO v_wd_id;

    UPDATE fixed_deposits
       SET status_code    = 'CLOSED',
           paid_interest  = v_fd.accrued_interest,
           closed_at      = CURRENT_TIMESTAMP
     WHERE id = v_fd.id;

    RETURN v_wd_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- DONE
-- ============================================================