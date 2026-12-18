-- ============================================================
-- DOEZ CBS — Payments & Transfers module
-- Depends on:
--   db_init_institution_module.sql  (institutions, branches, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (PAYMENT_CHANNEL, PAYMENT_STATUS,
--                                    PAYMENT_ORDER_TYPE, TRANSFER_TYPE,
--                                    TRANSFER_STATUS, PAYMENT_PROVIDER_TYPE,
--                                    BENEFICIARY_TYPE)
--   db_init_currencies_module.sql   (currencies)
--   db_init_client_module.sql       (client)
--   db_init_accounts_module.sql     (accounts)
--   db_init_transactions_module.sql (transactions)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_payments_transfers_module.sql
-- ============================================================

-- ============================================================
-- 1. PAYMENT CHANNELS (SWIFT, RTGS, ACH, mobile money, card, …)
-- ============================================================
CREATE TABLE payment_channels (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    channel_code          VARCHAR(50) NOT NULL,
    channel_domain        VARCHAR(50) GENERATED ALWAYS AS ('PAYMENT_CHANNEL') STORED,

    code                  VARCHAR(30) NOT NULL UNIQUE,
    name                  VARCHAR(100) NOT NULL,
    description           TEXT,

    is_instant            BOOLEAN NOT NULL DEFAULT FALSE,
    is_cross_border       BOOLEAN NOT NULL DEFAULT FALSE,
    requires_approval     BOOLEAN NOT NULL DEFAULT TRUE,
    settlement_days       INT NOT NULL DEFAULT 0 CHECK (settlement_days >= 0),

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT payment_channels_fk_to_domain
        FOREIGN KEY (channel_domain, channel_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE TRIGGER trg_payment_channels_updated
    BEFORE UPDATE ON payment_channels
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. PAYMENT PROVIDERS (banks, MNOs, PSPs, aggregators)
-- ============================================================
CREATE TABLE payment_providers (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID,                -- NULL = global provider

    code                  VARCHAR(30)  NOT NULL,
    name                  VARCHAR(150) NOT NULL,

    provider_type_code    VARCHAR(50) NOT NULL,
    provider_type_domain  VARCHAR(50)
                          GENERATED ALWAYS AS ('PAYMENT_PROVIDER_TYPE') STORED,

    country_code          VARCHAR(5),
    swift_bic             VARCHAR(20),
    routing_number        VARCHAR(30),
    contact_email         VARCHAR(100),
    contact_phone         VARCHAR(30),

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT payment_providers_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT payment_providers_fk_to_type
        FOREIGN KEY (provider_type_domain, provider_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX uq_payment_provider_code_global
    ON payment_providers(code) WHERE institution_id IS NULL;
CREATE UNIQUE INDEX uq_payment_provider_code_per_inst
    ON payment_providers(institution_id, code) WHERE institution_id IS NOT NULL;

CREATE INDEX idx_payment_providers_inst ON payment_providers(institution_id);
CREATE INDEX idx_payment_providers_type ON payment_providers(provider_type_code);

CREATE TRIGGER trg_payment_providers_updated
    BEFORE UPDATE ON payment_providers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. EXTERNAL PAYMENT ACCOUNTS
--    A client's stored credentials/identifier at an external provider
-- ============================================================
CREATE TABLE external_payment_accounts (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id             UUID NOT NULL,
    provider_id           UUID NOT NULL,

    account_identifier    VARCHAR(100) NOT NULL,  -- IBAN, mobile no, card token, …
    account_name          VARCHAR(150),
    currency_code         VARCHAR(5),

    is_default            BOOLEAN NOT NULL DEFAULT FALSE,
    is_verified           BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at           TIMESTAMP,

    metadata              JSONB,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT ext_pay_accounts_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT ext_pay_accounts_fk_to_provider
        FOREIGN KEY (provider_id) REFERENCES payment_providers(id) ON DELETE RESTRICT,

    CONSTRAINT ext_pay_accounts_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_ext_pay_account
        UNIQUE (client_id, provider_id, account_identifier)
);

CREATE INDEX idx_ext_pay_accounts_client   ON external_payment_accounts(client_id);
CREATE INDEX idx_ext_pay_accounts_provider ON external_payment_accounts(provider_id);

CREATE UNIQUE INDEX uq_ext_pay_account_default
    ON external_payment_accounts(client_id, provider_id)
    WHERE is_default = TRUE;

CREATE TRIGGER trg_ext_pay_accounts_updated
    BEFORE UPDATE ON external_payment_accounts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. PAYMENT ORDERS
-- ============================================================
CREATE TABLE payment_orders (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id        UUID NOT NULL,
    branch_id             UUID,
    account_id            UUID NOT NULL,          -- source account (debit)

    order_number          VARCHAR(30) NOT NULL,
    order_type_code       VARCHAR(50) NOT NULL,
    order_type_domain     VARCHAR(50)
                          GENERATED ALWAYS AS ('PAYMENT_ORDER_TYPE') STORED,

    payment_channel_id    UUID NOT NULL,

    beneficiary_name      VARCHAR(150) NOT NULL,
    beneficiary_account   VARCHAR(100),
    beneficiary_bank      VARCHAR(150),
    beneficiary_details   JSONB,

    external_payment_account_id UUID,

    amount                NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    currency_code         VARCHAR(5) NOT NULL,
    fee_amount            NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
    total_amount          NUMERIC(20,4)
                          GENERATED ALWAYS AS (amount + fee_amount) STORED,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('PAYMENT_STATUS') STORED,

    scheduled_for         TIMESTAMP,
    submitted_at          TIMESTAMP,
    completed_at          TIMESTAMP,
    failed_at             TIMESTAMP,
    failure_reason        TEXT,

    transaction_id        UUID,
    provider_reference    VARCHAR(100),

    external_reference    VARCHAR(100),

    created_by            UUID,
    approved_by           UUID,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT payment_orders_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT payment_orders_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,

    CONSTRAINT payment_orders_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,

    CONSTRAINT payment_orders_fk_to_type
        FOREIGN KEY (order_type_domain, order_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT payment_orders_fk_to_channel
        FOREIGN KEY (payment_channel_id) REFERENCES payment_channels(id) ON DELETE RESTRICT,

    CONSTRAINT payment_orders_fk_to_ext_account
        FOREIGN KEY (external_payment_account_id)
        REFERENCES external_payment_accounts(id) ON DELETE SET NULL,

    CONSTRAINT payment_orders_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT payment_orders_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT payment_orders_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT payment_orders_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT payment_orders_fk_to_approved_by
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_payment_order_number UNIQUE (institution_id, order_number)
);

CREATE UNIQUE INDEX uq_payment_order_ext_ref
    ON payment_orders(institution_id, external_reference)
    WHERE external_reference IS NOT NULL;

CREATE INDEX idx_payment_orders_inst      ON payment_orders(institution_id);
CREATE INDEX idx_payment_orders_branch    ON payment_orders(branch_id);
CREATE INDEX idx_payment_orders_account   ON payment_orders(account_id);
CREATE INDEX idx_payment_orders_channel   ON payment_orders(payment_channel_id);
CREATE INDEX idx_payment_orders_status    ON payment_orders(status_code);
CREATE INDEX idx_payment_orders_created   ON payment_orders(created_at DESC);
CREATE INDEX idx_payment_orders_scheduled ON payment_orders(scheduled_for);

CREATE TRIGGER trg_payment_orders_updated
    BEFORE UPDATE ON payment_orders
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 5. PAYMENT STATUS HISTORY (append-only audit trail)
-- ============================================================
CREATE TABLE payment_status_history (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_order_id  UUID NOT NULL,

    from_status_code  VARCHAR(50),
    to_status_code    VARCHAR(50) NOT NULL,

    status_domain     VARCHAR(50) GENERATED ALWAYS AS ('PAYMENT_STATUS') STORED,

    changed_by        UUID,
    reason            TEXT,
    changed_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT payment_status_history_fk_to_order
        FOREIGN KEY (payment_order_id) REFERENCES payment_orders(id) ON DELETE CASCADE,

    CONSTRAINT payment_status_history_fk_to_status
        FOREIGN KEY (status_domain, to_status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT payment_status_history_fk_to_user
        FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_payment_status_history_order ON payment_status_history(payment_order_id);
CREATE INDEX idx_payment_status_history_date  ON payment_status_history(changed_at DESC);

-- ============================================================
-- 6. PAYMENT FEES (soft FK on fee_type_id until fees module lands)
-- ============================================================
CREATE TABLE payment_fees (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_order_id  UUID NOT NULL,

    fee_type_id       UUID NOT NULL,     -- FK added by fees module
    fee_code          VARCHAR(50)  NOT NULL,
    fee_name          VARCHAR(100) NOT NULL,

    amount            NUMERIC(20,4) NOT NULL CHECK (amount >= 0),
    currency_code     VARCHAR(5) NOT NULL,
    is_waived         BOOLEAN NOT NULL DEFAULT FALSE,
    waived_at         TIMESTAMP,
    waived_by         UUID,
    waived_reason     TEXT,

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT payment_fees_fk_to_order
        FOREIGN KEY (payment_order_id) REFERENCES payment_orders(id) ON DELETE CASCADE,

    CONSTRAINT payment_fees_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT payment_fees_fk_to_waiver
        FOREIGN KEY (waived_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_payment_fees_order ON payment_fees(payment_order_id);
CREATE INDEX idx_payment_fees_type  ON payment_fees(fee_type_id);

-- ============================================================
-- 7. TRANSFERS
-- ============================================================
CREATE TABLE transfers (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id    UUID NOT NULL,
    from_account_id   UUID NOT NULL,
    to_account_id     UUID,           -- NULL = external transfer

    amount            NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    currency_code     VARCHAR(5) NOT NULL,

    transfer_type_code   VARCHAR(50) NOT NULL,
    transfer_type_domain VARCHAR(50)
                      GENERATED ALWAYS AS ('TRANSFER_TYPE') STORED,

    status_code       VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    status_domain     VARCHAR(50)
                      GENERATED ALWAYS AS ('TRANSFER_STATUS') STORED,

    transaction_id    UUID,
    counterparty_transaction_id UUID,

    scheduled_for     TIMESTAMP,
    completed_at      TIMESTAMP,
    failure_reason    TEXT,

    external_reference VARCHAR(100),
    created_by        UUID,
    approved_by       UUID,

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT transfers_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT transfers_fk_to_from
        FOREIGN KEY (from_account_id) REFERENCES accounts(id) ON DELETE RESTRICT,

    CONSTRAINT transfers_fk_to_to
        FOREIGN KEY (to_account_id) REFERENCES accounts(id) ON DELETE RESTRICT,

    CONSTRAINT transfers_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT transfers_fk_to_type
        FOREIGN KEY (transfer_type_domain, transfer_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT transfers_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT transfers_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT transfers_fk_to_cp_transaction
        FOREIGN KEY (counterparty_transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT transfers_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT transfers_fk_to_approved_by
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT chk_transfer_differs
        CHECK (to_account_id IS NULL OR from_account_id <> to_account_id)
);

CREATE UNIQUE INDEX uq_transfers_ext_ref
    ON transfers(institution_id, external_reference)
    WHERE external_reference IS NOT NULL;

CREATE INDEX idx_transfers_inst      ON transfers(institution_id);
CREATE INDEX idx_transfers_from      ON transfers(from_account_id);
CREATE INDEX idx_transfers_to        ON transfers(to_account_id);
CREATE INDEX idx_transfers_type      ON transfers(transfer_type_code);
CREATE INDEX idx_transfers_status    ON transfers(status_code);
CREATE INDEX idx_transfers_created   ON transfers(created_at DESC);
CREATE INDEX idx_transfers_scheduled ON transfers(scheduled_for);

CREATE TRIGGER trg_transfers_updated
    BEFORE UPDATE ON transfers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 8. INTERNAL TRANSFERS
-- ============================================================
CREATE TABLE internal_transfers (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transfer_id       UUID NOT NULL,

    same_institution  BOOLEAN NOT NULL DEFAULT TRUE,
    same_branch       BOOLEAN NOT NULL DEFAULT FALSE,
    notes             TEXT,

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT internal_transfers_fk_to_transfer
        FOREIGN KEY (transfer_id) REFERENCES transfers(id) ON DELETE CASCADE,

    CONSTRAINT uq_internal_transfer UNIQUE (transfer_id)
);

CREATE INDEX idx_internal_transfers_transfer ON internal_transfers(transfer_id);

-- ============================================================
-- 9. EXTERNAL TRANSFERS
-- ============================================================
CREATE TABLE external_transfers (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transfer_id                 UUID NOT NULL,

    external_payment_account_id UUID,
    provider_id                 UUID,

    beneficiary_name            VARCHAR(150),
    beneficiary_reference       VARCHAR(100),
    provider_reference          VARCHAR(100),

    batch_reference             VARCHAR(50),

    created_at                  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at                  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT external_transfers_fk_to_transfer
        FOREIGN KEY (transfer_id) REFERENCES transfers(id) ON DELETE CASCADE,

    CONSTRAINT external_transfers_fk_to_ext_account
        FOREIGN KEY (external_payment_account_id)
        REFERENCES external_payment_accounts(id) ON DELETE SET NULL,

    CONSTRAINT external_transfers_fk_to_provider
        FOREIGN KEY (provider_id) REFERENCES payment_providers(id) ON DELETE SET NULL,

    CONSTRAINT uq_external_transfer UNIQUE (transfer_id)
);

-- ============================================================
-- 10. RECURRING INTERNAL STANDING ORDERS
-- ============================================================
CREATE TABLE standing_orders (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
    from_account_id       UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    to_account_id         UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,

    amount                NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    currency_code         VARCHAR(5) NOT NULL REFERENCES currencies(code),
    frequency_code        VARCHAR(20) NOT NULL,
    schedule_day          INT NOT NULL,
    start_date            DATE NOT NULL,
    end_date              DATE,
    next_execution_date   DATE NOT NULL,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'PENDING_APPROVAL',
    status_domain         VARCHAR(50) NOT NULL DEFAULT 'STANDING_ORDER_STATUS',
    failure_reason        TEXT,
    last_executed_at      TIMESTAMP,
    execution_count       INT NOT NULL DEFAULT 0,

    external_reference    VARCHAR(100),
    notes                 TEXT,
    created_by            UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_by           UUID REFERENCES users(id) ON DELETE SET NULL,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_standing_order_schedule CHECK (
        (frequency_code = 'WEEKLY' AND schedule_day BETWEEN 0 AND 6) OR
        (frequency_code = 'MONTHLY' AND schedule_day BETWEEN 1 AND 31)
    ),
    CONSTRAINT chk_standing_order_dates CHECK (end_date IS NULL OR end_date >= start_date),
    CONSTRAINT chk_standing_order_accounts CHECK (from_account_id <> to_account_id)
);

CREATE INDEX idx_standing_orders_institution_status ON standing_orders(institution_id, status_code);
CREATE INDEX idx_standing_orders_due ON standing_orders(status_code, next_execution_date);

CREATE TRIGGER trg_standing_orders_updated
    BEFORE UPDATE ON standing_orders
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE standing_order_executions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    standing_order_id     UUID NOT NULL REFERENCES standing_orders(id) ON DELETE CASCADE,
    scheduled_date        DATE NOT NULL,
    status_code           VARCHAR(30) NOT NULL DEFAULT 'PROCESSING',
    transfer_id           UUID REFERENCES transfers(id) ON DELETE SET NULL,
    debit_transaction_id  UUID REFERENCES transactions(id) ON DELETE SET NULL,
    credit_transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
    fee_amount            NUMERIC(20,4) NOT NULL DEFAULT 0,
    failure_reason        TEXT,
    attempted_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at          TIMESTAMP,

    CONSTRAINT uq_standing_order_execution_date UNIQUE (standing_order_id, scheduled_date)
);

CREATE INDEX idx_standing_order_executions_order_date
    ON standing_order_executions(standing_order_id, scheduled_date DESC);

CREATE INDEX idx_external_transfers_transfer ON external_transfers(transfer_id);
CREATE INDEX idx_external_transfers_provider ON external_transfers(provider_id);

CREATE TRIGGER trg_external_transfers_updated
    BEFORE UPDATE ON external_transfers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 10. TRIGGER: auto-log payment order status changes
-- ============================================================
CREATE OR REPLACE FUNCTION log_payment_status_change()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO payment_status_history
            (payment_order_id, from_status_code, to_status_code, changed_by)
        VALUES
            (NEW.id, NULL, NEW.status_code, NEW.created_by);
    ELSIF TG_OP = 'UPDATE'
          AND NEW.status_code IS DISTINCT FROM OLD.status_code THEN
        INSERT INTO payment_status_history
            (payment_order_id, from_status_code, to_status_code, changed_by)
        VALUES
            (NEW.id, OLD.status_code, NEW.status_code,
             COALESCE(NEW.approved_by, NEW.created_by));
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_payment_orders_status_history
    AFTER INSERT OR UPDATE ON payment_orders
    FOR EACH ROW EXECUTE FUNCTION log_payment_status_change();

-- ============================================================
-- 11. TRIGGER: roll up payment_fees.amount into payment_orders.fee_amount
-- ============================================================
CREATE OR REPLACE FUNCTION update_payment_order_fee_total()
RETURNS TRIGGER AS $$
DECLARE
    v_order_id UUID;
    v_total    NUMERIC(20,4);
BEGIN
    v_order_id := COALESCE(NEW.payment_order_id, OLD.payment_order_id);

    SELECT COALESCE(SUM(CASE WHEN is_waived THEN 0 ELSE amount END), 0)
      INTO v_total
      FROM payment_fees
     WHERE payment_order_id = v_order_id;

    UPDATE payment_orders
       SET fee_amount = v_total
     WHERE id = v_order_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_payment_fees_rollup
    AFTER INSERT OR UPDATE OR DELETE ON payment_fees
    FOR EACH ROW EXECUTE FUNCTION update_payment_order_fee_total();

-- ============================================================
-- 12. TRIGGER: stamp submitted_at / completed_at / failed_at
-- ============================================================
CREATE OR REPLACE FUNCTION stamp_payment_order_dates()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status_code = 'SUBMITTED'
       AND OLD.status_code <> 'SUBMITTED'
       AND NEW.submitted_at IS NULL THEN
        NEW.submitted_at := CURRENT_TIMESTAMP;
    END IF;

    IF NEW.status_code IN ('COMPLETED','SETTLED')
       AND OLD.status_code NOT IN ('COMPLETED','SETTLED')
       AND NEW.completed_at IS NULL THEN
        NEW.completed_at := CURRENT_TIMESTAMP;
    END IF;

    IF NEW.status_code = 'FAILED'
       AND OLD.status_code <> 'FAILED'
       AND NEW.failed_at IS NULL THEN
        NEW.failed_at := CURRENT_TIMESTAMP;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_payment_orders_stamp_dates
    BEFORE UPDATE ON payment_orders
    FOR EACH ROW EXECUTE FUNCTION stamp_payment_order_dates();

-- ============================================================
-- 13. TRIGGER: make finalised payment orders immutable
-- ============================================================
CREATE OR REPLACE FUNCTION guard_completed_payment_order()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status_code IN ('COMPLETED','SETTLED','CANCELLED','REVERSED') THEN
        IF NEW.amount                <> OLD.amount
        OR NEW.currency_code         <> OLD.currency_code
        OR NEW.account_id            <> OLD.account_id
        OR NEW.payment_channel_id    <> OLD.payment_channel_id THEN
            RAISE EXCEPTION
                'Cannot modify financial fields of a finalised payment order (id=%)',
                OLD.id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_payment_orders_immutable
    BEFORE UPDATE ON payment_orders
    FOR EACH ROW EXECUTE FUNCTION guard_completed_payment_order();

-- ============================================================
-- 14. TRIGGER: auto-create internal_transfers row when applicable
-- ============================================================
CREATE OR REPLACE FUNCTION classify_transfer()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.to_account_id IS NOT NULL THEN
        INSERT INTO internal_transfers (transfer_id, same_institution)
        VALUES (NEW.id, TRUE)
        ON CONFLICT (transfer_id) DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_transfers_classify
    AFTER INSERT ON transfers
    FOR EACH ROW EXECUTE FUNCTION classify_transfer();

-- ============================================================
-- 15. TRIGGER: post a transfer to account_balances on COMPLETED
-- ============================================================
CREATE OR REPLACE FUNCTION post_transfer_to_accounts()
RETURNS TRIGGER AS $$
BEGIN
    -- Only act on transition into COMPLETED
    IF NEW.status_code <> 'COMPLETED' THEN
        RETURN NEW;
    END IF;
    IF OLD.status_code = 'COMPLETED' THEN
        RETURN NEW;
    END IF;

    -- Debit source account
    UPDATE account_balances
       SET ledger_balance    = ledger_balance    - NEW.amount,
           available_balance = available_balance - NEW.amount,
           as_of             = CURRENT_TIMESTAMP
     WHERE account_id = NEW.from_account_id;

    -- Credit destination account (if internal)
    IF NEW.to_account_id IS NOT NULL THEN
        UPDATE account_balances
           SET ledger_balance    = ledger_balance    + NEW.amount,
               available_balance = available_balance + NEW.amount,
               as_of             = CURRENT_TIMESTAMP
         WHERE account_id = NEW.to_account_id;
    END IF;

    NEW.completed_at := COALESCE(NEW.completed_at, CURRENT_TIMESTAMP);

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_transfers_post_to_accounts
    BEFORE UPDATE ON transfers
    FOR EACH ROW EXECUTE FUNCTION post_transfer_to_accounts();

-- ============================================================
-- 16. HELPER: submit a payment order
-- ============================================================
CREATE OR REPLACE FUNCTION submit_payment_order(
    p_payment_order_id UUID,
    p_user_id          UUID
)
RETURNS VOID AS $$
DECLARE
    v_order RECORD;
BEGIN
    SELECT * INTO v_order FROM payment_orders WHERE id = p_payment_order_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment order % not found', p_payment_order_id;
    END IF;
    IF v_order.status_code NOT IN ('DRAFT','PENDING') THEN
        RAISE EXCEPTION 'Payment order % cannot be submitted from status %',
            p_payment_order_id, v_order.status_code;
    END IF;

    UPDATE payment_orders
       SET status_code  = 'SUBMITTED',
           submitted_at = CURRENT_TIMESTAMP
     WHERE id = p_payment_order_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 17. HELPER: complete a payment order
-- ============================================================
CREATE OR REPLACE FUNCTION complete_payment_order(
    p_payment_order_id UUID,
    p_provider_reference VARCHAR DEFAULT NULL
)
RETURNS VOID AS $$
BEGIN
    UPDATE payment_orders
       SET status_code        = 'COMPLETED',
           completed_at       = CURRENT_TIMESTAMP,
           provider_reference = COALESCE(p_provider_reference, provider_reference)
     WHERE id = p_payment_order_id
       AND status_code IN ('SUBMITTED','APPROVED','PROCESSING');
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 18. HELPER: fail a payment order
-- ============================================================
CREATE OR REPLACE FUNCTION fail_payment_order(
    p_payment_order_id UUID,
    p_reason           TEXT
)
RETURNS VOID AS $$
BEGIN
    UPDATE payment_orders
       SET status_code    = 'FAILED',
           failed_at      = CURRENT_TIMESTAMP,
           failure_reason = p_reason
     WHERE id = p_payment_order_id
       AND status_code NOT IN ('COMPLETED','SETTLED','CANCELLED','REVERSED');
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 19. HELPER: initiate an internal transfer
-- ============================================================
CREATE OR REPLACE FUNCTION initiate_internal_transfer(
    p_institution_id     UUID,
    p_from_account_id    UUID,
    p_to_account_id      UUID,
    p_amount             NUMERIC,
    p_currency_code      VARCHAR,
    p_created_by         UUID
)
RETURNS UUID AS $$
DECLARE
    v_transfer_id UUID;
BEGIN
    INSERT INTO transfers
        (institution_id, from_account_id, to_account_id,
         amount, currency_code, transfer_type_code,
         status_code, created_by)
    VALUES
        (p_institution_id, p_from_account_id, p_to_account_id,
         p_amount, p_currency_code, 'INTERNAL',
         'PENDING', p_created_by)
    RETURNING id INTO v_transfer_id;

    RETURN v_transfer_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- DONE
-- ============================================================