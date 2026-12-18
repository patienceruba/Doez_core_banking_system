-- ============================================================
-- DOEZ CBS — Accounts module
-- Depends on:
--   db_init_institution_module.sql  (institutions, branches, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (ACCOUNT_TYPE, ACCOUNT_STATUS,
--                                    ACCOUNT_HOLDER_ROLE,
--                                    ACCOUNT_LIMIT_TYPE,
--                                    ACCOUNT_LIMIT_PERIOD)
--   db_init_currencies_module.sql   (currencies)
--   db_init_client_module.sql       (client)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_accounts_module.sql
-- ============================================================

-- ============================================================
-- 1. ACCOUNT PRODUCTS
--    Catalogue of products offered by an institution
--    (e.g. "Classic Savings", "Premium Current Account")
-- ============================================================
CREATE TABLE account_products (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    account_type_code     VARCHAR(50) NOT NULL,
    account_type_domain   VARCHAR(50) GENERATED ALWAYS AS ('ACCOUNT_TYPE') STORED,

    code                  VARCHAR(30) NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    -- Product pricing / rules
    currency_code         VARCHAR(5),
    interest_rate         NUMERIC(10,6) CHECK (interest_rate >= 0),
    minimum_balance       NUMERIC(18,2) CHECK (minimum_balance >= 0),
    overdraft_allowed     BOOLEAN NOT NULL DEFAULT FALSE,
    overdraft_limit       NUMERIC(18,2) CHECK (overdraft_limit >= 0),

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT account_products_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT account_products_fk_to_type
        FOREIGN KEY (account_type_domain, account_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT account_products_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_account_product_code_per_inst
        UNIQUE (institution_id, code)
);

CREATE INDEX idx_account_products_inst  ON account_products(institution_id);
CREATE INDEX idx_account_products_type  ON account_products(account_type_code);

CREATE TRIGGER trg_account_products_updated
    BEFORE UPDATE ON account_products
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. ACCOUNTS
-- ============================================================
CREATE TABLE accounts (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id        UUID NOT NULL,
    branch_id             UUID,

    account_number        VARCHAR(30) NOT NULL,
    account_type_code     VARCHAR(50) NOT NULL,
    account_type_domain   VARCHAR(50) GENERATED ALWAYS AS ('ACCOUNT_TYPE') STORED,

    account_product_id    UUID,
    currency_code         VARCHAR(5) NOT NULL,

    status_code           VARCHAR(50) NOT NULL,
    status_domain         VARCHAR(50) GENERATED ALWAYS AS ('ACCOUNT_STATUS') STORED,

    -- Lifecycle
    opened_date           DATE NOT NULL DEFAULT CURRENT_DATE,
    closed_date           DATE,

    -- Metadata
    opened_by             UUID,
    closed_by             UUID,
    notes                 TEXT,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT accounts_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT accounts_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,

    CONSTRAINT accounts_fk_to_product
        FOREIGN KEY (account_product_id) REFERENCES account_products(id) ON DELETE RESTRICT,

    CONSTRAINT accounts_fk_to_type
        FOREIGN KEY (account_type_domain, account_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT accounts_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT accounts_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT accounts_fk_to_opened_by
        FOREIGN KEY (opened_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT accounts_fk_to_closed_by
        FOREIGN KEY (closed_by) REFERENCES users(id) ON DELETE SET NULL,

    -- Business rules
    CONSTRAINT uq_account_number_per_inst UNIQUE (institution_id, account_number),

    CONSTRAINT chk_accounts_dates
        CHECK (closed_date IS NULL OR closed_date >= opened_date)
);

CREATE INDEX idx_accounts_inst       ON accounts(institution_id);
CREATE INDEX idx_accounts_branch     ON accounts(branch_id);
CREATE INDEX idx_accounts_product    ON accounts(account_product_id);
CREATE INDEX idx_accounts_type       ON accounts(account_type_code);
CREATE INDEX idx_accounts_status     ON accounts(status_code);
CREATE INDEX idx_accounts_currency   ON accounts(currency_code);
CREATE INDEX idx_accounts_number     ON accounts(account_number);

CREATE TRIGGER trg_accounts_updated
    BEFORE UPDATE ON accounts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. ACCOUNT BALANCES (current — 1:1 with accounts)
-- ============================================================
CREATE TABLE account_balances (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id        UUID NOT NULL,

    ledger_balance    NUMERIC(20,4) NOT NULL DEFAULT 0,
    available_balance NUMERIC(20,4) NOT NULL DEFAULT 0,
    blocked_amount    NUMERIC(20,4) NOT NULL DEFAULT 0,

    as_of             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT account_balances_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,

    CONSTRAINT uq_account_balance UNIQUE (account_id),

    CONSTRAINT chk_account_balances_amounts
        CHECK (blocked_amount >= 0)
);

CREATE TRIGGER trg_account_balances_updated
    BEFORE UPDATE ON account_balances
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. ACCOUNT BALANCE HISTORY (time series)
--    transaction_id will get an FK once the transactions module
--    is created. Until then, treat it as a soft reference.
-- ============================================================
CREATE TABLE account_balance_history (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id        UUID NOT NULL,

    balance           NUMERIC(20,4) NOT NULL,

    -- Soft reference to transactions(id); FK added later
    transaction_id    UUID,

    recorded_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT account_balance_history_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE INDEX idx_abh_account       ON account_balance_history(account_id);
CREATE INDEX idx_abh_transaction   ON account_balance_history(transaction_id);
CREATE INDEX idx_abh_recorded_at   ON account_balance_history(recorded_at DESC);

-- ============================================================
-- 5. ACCOUNT HOLDERS (customer ↔ account links)
-- ============================================================
CREATE TABLE account_holders (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id           UUID NOT NULL,
    client_id            UUID NOT NULL,

    holder_role_code     VARCHAR(50) NOT NULL DEFAULT 'PRIMARY',
    holder_role_domain   VARCHAR(50) GENERATED ALWAYS AS ('ACCOUNT_HOLDER_ROLE') STORED,

    added_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    removed_at           TIMESTAMP,

    CONSTRAINT account_holders_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,

    CONSTRAINT account_holders_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE RESTRICT,

    CONSTRAINT account_holders_fk_to_role
        FOREIGN KEY (holder_role_domain, holder_role_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_account_holder UNIQUE (account_id, client_id, holder_role_code)
);

CREATE INDEX idx_account_holders_account ON account_holders(account_id);
CREATE INDEX idx_account_holders_client  ON account_holders(client_id);

-- Only one primary holder per account
CREATE UNIQUE INDEX uq_account_primary_holder
    ON account_holders(account_id)
    WHERE holder_role_code = 'PRIMARY' AND removed_at IS NULL;

-- ============================================================
-- 6. ACCOUNT SIGNATORIES (who can sign on the account)
-- ============================================================
CREATE TABLE account_signatories (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id     UUID NOT NULL,
    client_id      UUID NOT NULL,
    signing_order  INT NOT NULL DEFAULT 1 CHECK (signing_order > 0),
    added_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT account_signatories_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,

    CONSTRAINT account_signatories_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE RESTRICT,

    CONSTRAINT uq_account_signatory UNIQUE (account_id, client_id),
    CONSTRAINT uq_account_signing_order UNIQUE (account_id, signing_order)
);

CREATE INDEX idx_account_signatories_account ON account_signatories(account_id);
CREATE INDEX idx_account_signatories_client  ON account_signatories(client_id);

-- ============================================================
-- 7. ACCOUNT LIMITS
--    Per-account daily/monthly limits on withdrawals, transfers, etc.
-- ============================================================
CREATE TABLE account_limits (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id         UUID NOT NULL,

    limit_type_code    VARCHAR(50) NOT NULL,
    limit_type_domain  VARCHAR(50) GENERATED ALWAYS AS ('ACCOUNT_LIMIT_TYPE') STORED,

    period_code        VARCHAR(50) NOT NULL,
    period_domain      VARCHAR(50) GENERATED ALWAYS AS ('ACCOUNT_LIMIT_PERIOD') STORED,

    limit_amount       NUMERIC(20,4) NOT NULL CHECK (limit_amount > 0),
    currency_code      VARCHAR(5),
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,

    created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT account_limits_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,

    CONSTRAINT account_limits_fk_to_type
        FOREIGN KEY (limit_type_domain, limit_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT account_limits_fk_to_period
        FOREIGN KEY (period_domain, period_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT account_limits_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_account_limit UNIQUE (account_id, limit_type_code, period_code)
);

CREATE INDEX idx_account_limits_account ON account_limits(account_id);

CREATE TRIGGER trg_account_limits_updated
    BEFORE UPDATE ON account_limits
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 8. ACCOUNT FREEZES
-- ============================================================
CREATE TABLE account_freezes (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id   UUID NOT NULL,
    reason       TEXT NOT NULL,
    frozen_by    UUID,
    frozen_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    released_by  UUID,
    released_at  TIMESTAMP,

    CONSTRAINT account_freezes_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,

    CONSTRAINT account_freezes_fk_to_frozen_by
        FOREIGN KEY (frozen_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT account_freezes_fk_to_released_by
        FOREIGN KEY (released_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT chk_account_freezes_dates
        CHECK (released_at IS NULL OR released_at >= frozen_at)
);

CREATE INDEX idx_account_freezes_account ON account_freezes(account_id);
CREATE INDEX idx_account_freezes_active  ON account_freezes(account_id)
    WHERE released_at IS NULL;

-- Only one active freeze per account at a time
CREATE UNIQUE INDEX uq_account_active_freeze
    ON account_freezes(account_id)
    WHERE released_at IS NULL;

-- ============================================================
-- 9. ACCOUNT BLOCKS (partial amounts held)
-- ============================================================
CREATE TABLE account_blocks (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id   UUID NOT NULL,
    amount       NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    reason       TEXT NOT NULL,
    blocked_by   UUID,
    blocked_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    released_by  UUID,
    released_at  TIMESTAMP,

    CONSTRAINT account_blocks_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,

    CONSTRAINT account_blocks_fk_to_blocked_by
        FOREIGN KEY (blocked_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT account_blocks_fk_to_released_by
        FOREIGN KEY (released_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT chk_account_blocks_dates
        CHECK (released_at IS NULL OR released_at >= blocked_at)
);

CREATE INDEX idx_account_blocks_account ON account_blocks(account_id);
CREATE INDEX idx_account_blocks_active  ON account_blocks(account_id)
    WHERE released_at IS NULL;

-- ============================================================
-- 10. ACCOUNT CLOSURES (1:1 with accounts)
-- ============================================================
CREATE TABLE account_closures (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id     UUID NOT NULL,
    requested_by   UUID,
    reason         TEXT NOT NULL,
    requested_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    approved_by    UUID,
    approved_at    TIMESTAMP,
    closed_at      TIMESTAMP,

    CONSTRAINT account_closures_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,

    CONSTRAINT account_closures_fk_to_requester
        FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT account_closures_fk_to_approver
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_account_closure UNIQUE (account_id),

    CONSTRAINT chk_account_closures_dates
        CHECK (closed_at IS NULL OR closed_at >= requested_at)
);

CREATE INDEX idx_account_closures_account ON account_closures(account_id);

-- ============================================================
-- DONE
-- ============================================================