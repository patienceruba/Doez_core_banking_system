-- ============================================================
-- DOEZ CBS — Transactions module
-- Depends on:
--   db_init_institution_module.sql  (institutions, branches, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (TRANSACTION_TYPE, TRANSACTION_CHANNEL,
--                                    TRANSACTION_STATUS, TRANSACTION_DIRECTION,
--                                    TRANSACTION_REFERENCE_TYPE,
--                                    APPROVAL_STATUS)
--   db_init_currencies_module.sql   (currencies)
--   db_init_accounts_module.sql     (accounts, account_balances,
--                                    account_balance_history)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_transactions_module.sql
-- ============================================================

-- ============================================================
-- 1. TRANSACTIONS
-- ============================================================
CREATE TABLE transactions (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id       UUID NOT NULL,
    branch_id            UUID,
    account_id           UUID NOT NULL,

    transaction_type_code VARCHAR(50) NOT NULL,
    transaction_type_domain VARCHAR(50)
                        GENERATED ALWAYS AS ('TRANSACTION_TYPE') STORED,

    channel_code         VARCHAR(50) NOT NULL,
    channel_domain       VARCHAR(50)
                        GENERATED ALWAYS AS ('TRANSACTION_CHANNEL') STORED,

    status_code          VARCHAR(50) NOT NULL,
    status_domain        VARCHAR(50)
                        GENERATED ALWAYS AS ('TRANSACTION_STATUS') STORED,

    direction_code       VARCHAR(50) NOT NULL,
    direction_domain     VARCHAR(50)
                        GENERATED ALWAYS AS ('TRANSACTION_DIRECTION') STORED,

    -- Money
    amount               NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    currency_code        VARCHAR(5) NOT NULL,

    -- Sign-adjusted amount for reporting convenience (populated by trigger)
    signed_amount        NUMERIC(20,4)
                        GENERATED ALWAYS AS (
                            CASE WHEN direction_code = 'DEBIT'
                                 THEN -amount ELSE amount END
                        ) STORED,

    -- Description / narrative
    narrative            VARCHAR(255),
    description          TEXT,

    -- Timing
    value_date           DATE NOT NULL DEFAULT CURRENT_DATE,
    posted_at            TIMESTAMP,
    created_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- People
    created_by           UUID,
    approved_by          UUID,

    -- Idempotency / duplicate protection
    external_reference   VARCHAR(100),

    -- FKs
    CONSTRAINT transactions_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT transactions_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,

    CONSTRAINT transactions_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,

    CONSTRAINT transactions_fk_to_type
        FOREIGN KEY (transaction_type_domain, transaction_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT transactions_fk_to_channel
        FOREIGN KEY (channel_domain, channel_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT transactions_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT transactions_fk_to_direction
        FOREIGN KEY (direction_domain, direction_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT transactions_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT transactions_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT transactions_fk_to_approved_by
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,

    -- Business rules
    CONSTRAINT uq_transactions_ext_ref
        UNIQUE (institution_id, external_reference)
);

CREATE INDEX idx_transactions_inst        ON transactions(institution_id);
CREATE INDEX idx_transactions_branch      ON transactions(branch_id);
CREATE INDEX idx_transactions_account     ON transactions(account_id);
CREATE INDEX idx_transactions_type        ON transactions(transaction_type_code);
CREATE INDEX idx_transactions_channel     ON transactions(channel_code);
CREATE INDEX idx_transactions_status      ON transactions(status_code);
CREATE INDEX idx_transactions_value_date  ON transactions(value_date DESC);
CREATE INDEX idx_transactions_created_at  ON transactions(created_at DESC);
CREATE INDEX idx_transactions_ext_ref     ON transactions(external_reference);

CREATE TRIGGER trg_transactions_updated
    BEFORE UPDATE ON transactions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. TRANSACTION REFERENCES
--    Free-form key/value references (cheque no, card no, batch id, …)
-- ============================================================
CREATE TABLE transaction_references (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id        UUID NOT NULL,

    reference_type_code   VARCHAR(50) NOT NULL,
    reference_type_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('TRANSACTION_REFERENCE_TYPE') STORED,

    reference_value       VARCHAR(255) NOT NULL,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT transaction_references_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,

    CONSTRAINT transaction_references_fk_to_type
        FOREIGN KEY (reference_type_domain, reference_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_transaction_reference
        UNIQUE (transaction_id, reference_type_code)
);

CREATE INDEX idx_transaction_references_txn  ON transaction_references(transaction_id);
CREATE INDEX idx_transaction_references_val  ON transaction_references(reference_value);

-- ============================================================
-- 3. TRANSACTION FEES
--    fee_type_id is a soft reference until the fees module is built.
-- ============================================================
CREATE TABLE transaction_fees (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id  UUID NOT NULL,

    -- FK added by fees module: REFERENCES fee_types(id)
    fee_type_id     UUID NOT NULL,
    fee_code        VARCHAR(50) NOT NULL,   -- snapshot of fee_type.code
    fee_name        VARCHAR(100) NOT NULL,  -- snapshot of fee_type.name

    amount          NUMERIC(20,4) NOT NULL CHECK (amount >= 0),
    currency_code   VARCHAR(5) NOT NULL,
    is_reversed     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT transaction_fees_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,

    CONSTRAINT transaction_fees_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT
);

CREATE INDEX idx_transaction_fees_txn     ON transaction_fees(transaction_id);
CREATE INDEX idx_transaction_fees_type    ON transaction_fees(fee_type_id);

-- ============================================================
-- 4. TRANSACTION APPROVALS
--    One row per approval step per transaction.
-- ============================================================
CREATE TABLE transaction_approvals (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id  UUID NOT NULL,
    approver_id     UUID NOT NULL,

    status_code     VARCHAR(50) NOT NULL,
    status_domain   VARCHAR(50)
                    GENERATED ALWAYS AS ('APPROVAL_STATUS') STORED,

    step_order      INT NOT NULL DEFAULT 1 CHECK (step_order > 0),
    comments        TEXT,
    acted_at        TIMESTAMP,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT transaction_approvals_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,

    CONSTRAINT transaction_approvals_fk_to_approver
        FOREIGN KEY (approver_id) REFERENCES users(id) ON DELETE RESTRICT,

    CONSTRAINT transaction_approvals_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_transaction_approval_step
        UNIQUE (transaction_id, step_order)
);

CREATE INDEX idx_transaction_approvals_txn       ON transaction_approvals(transaction_id);
CREATE INDEX idx_transaction_approvals_approver  ON transaction_approvals(approver_id);
CREATE INDEX idx_transaction_approvals_status    ON transaction_approvals(status_code);

-- ============================================================
-- 5. TRANSACTION REVERSALS
--    Links the original transaction to its reversal transaction.
-- ============================================================
CREATE TABLE transaction_reversals (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    original_transaction_id  UUID NOT NULL,
    reversal_transaction_id  UUID NOT NULL,

    reason                   TEXT NOT NULL,
    reversed_by              UUID NOT NULL,
    reversed_at              TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT transaction_reversals_fk_to_original
        FOREIGN KEY (original_transaction_id) REFERENCES transactions(id) ON DELETE RESTRICT,

    CONSTRAINT transaction_reversals_fk_to_reversal
        FOREIGN KEY (reversal_transaction_id) REFERENCES transactions(id) ON DELETE RESTRICT,

    CONSTRAINT transaction_reversals_fk_to_user
        FOREIGN KEY (reversed_by) REFERENCES users(id) ON DELETE RESTRICT,

    CONSTRAINT uq_transaction_reversal_original
        UNIQUE (original_transaction_id),

    CONSTRAINT chk_transaction_reversal_differs
        CHECK (original_transaction_id <> reversal_transaction_id)
);

CREATE INDEX idx_transaction_reversals_orig  ON transaction_reversals(original_transaction_id);
CREATE INDEX idx_transaction_reversals_rev   ON transaction_reversals(reversal_transaction_id);

-- ============================================================
-- 6. LINK account_balance_history.transaction_id → transactions
--    (deferred from the accounts module)
-- ============================================================
ALTER TABLE account_balance_history
    ADD CONSTRAINT account_balance_history_fk_to_transactions
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL;

-- ============================================================
-- 7. TRIGGER: post to account_balances + snapshot balance history
--    Fires when a transaction is marked POSTED or COMPLETED and
--    hasn't been posted yet (posted_at IS NULL).
-- ============================================================
CREATE OR REPLACE FUNCTION post_transaction_to_account()
RETURNS TRIGGER AS $$
DECLARE
    v_ledger NUMERIC(20,4);
    v_delta  NUMERIC(20,4);
BEGIN
    -- Only act on transitions to a posting status
    IF NEW.status_code NOT IN ('POSTED','COMPLETED') THEN
        RETURN NEW;
    END IF;

    -- Skip if already posted
    IF NEW.posted_at IS NOT NULL THEN
        RETURN NEW;
    END IF;

    -- Signed amount
    v_delta := CASE WHEN NEW.direction_code = 'DEBIT'
                    THEN -NEW.amount ELSE NEW.amount END;

    -- Update current balance
    UPDATE account_balances
       SET ledger_balance    = ledger_balance    + v_delta,
           available_balance = available_balance + v_delta,
           as_of             = CURRENT_TIMESTAMP
     WHERE account_id = NEW.account_id
     RETURNING ledger_balance INTO v_ledger;

    IF v_ledger IS NULL THEN
        RAISE EXCEPTION 'No account_balances row for account %', NEW.account_id;
    END IF;

    -- Snapshot into history
    INSERT INTO account_balance_history
        (account_id, balance, transaction_id, recorded_at)
    VALUES
        (NEW.account_id, v_ledger, NEW.id, CURRENT_TIMESTAMP);

    -- Stamp posted_at
    NEW.posted_at := CURRENT_TIMESTAMP;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_transactions_post
    BEFORE INSERT OR UPDATE ON transactions
    FOR EACH ROW EXECUTE FUNCTION post_transaction_to_account();

-- ============================================================
-- 8. TRIGGER: block edits to posted transactions
--    (immutability guard — only status/reversal-flip allowed)
-- ============================================================
CREATE OR REPLACE FUNCTION guard_posted_transaction()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.posted_at IS NOT NULL THEN
        -- Allow only status and updated_at to change
        IF NEW.amount          <> OLD.amount
        OR NEW.currency_code   <> OLD.currency_code
        OR NEW.account_id      <> OLD.account_id
        OR NEW.direction_code  <> OLD.direction_code
        OR NEW.value_date      <> OLD.value_date THEN
            RAISE EXCEPTION
                'Cannot modify financial fields of a posted transaction (id=%)', OLD.id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_transactions_immutable
    BEFORE UPDATE ON transactions
    FOR EACH ROW EXECUTE FUNCTION guard_posted_transaction();

-- ============================================================
-- DONE
-- ============================================================