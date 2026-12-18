-- ============================================================
-- DOEZ CBS — Branch / Cash Transfer module
-- Depends on:
--   db_init_institution_module.sql  (institutions, branches, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (BRANCH_TRANSFER_STATUS,
--                                    BRANCH_TRANSFER_TYPE,
--                                    BRANCH_TRANSFER_ITEM_TYPE,
--                                    BRANCH_SETTLEMENT_STATUS,
--                                    CASH_TRANSFER_DIRECTION)
--   db_init_currencies_module.sql   (currencies)
--   db_init_accounts_module.sql     (accounts)
--   db_init_transactions_module.sql (transactions)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_branch_transfer_module.sql
-- ============================================================

-- ============================================================
-- 1. BRANCH TRANSFERS (header)
-- ============================================================
CREATE TABLE branch_transfers (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id        UUID NOT NULL,
    from_branch_id        UUID NOT NULL,
    to_branch_id          UUID NOT NULL,

    transfer_number       VARCHAR(30) NOT NULL,

    transfer_type_code    VARCHAR(50) NOT NULL DEFAULT 'CASH',
    transfer_type_domain  VARCHAR(50)
                          GENERATED ALWAYS AS ('BRANCH_TRANSFER_TYPE') STORED,

    currency_code         VARCHAR(5) NOT NULL,

    -- Total value of the transfer (computed from items by trigger)
    total_amount          NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),

    status_code           VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('BRANCH_TRANSFER_STATUS') STORED,

    -- Lifecycle
    initiated_by          UUID NOT NULL,
    initiated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    approved_by           UUID,
    approved_at           TIMESTAMP,

    dispatched_at         TIMESTAMP,
    dispatched_by         UUID,

    received_at           TIMESTAMP,
    received_by           UUID,

    settled_at            TIMESTAMP,

    -- Optional GL/transaction linkage
    dispatch_transaction_id   UUID,
    receipt_transaction_id    UUID,
    gl_journal_entry_id       UUID,

    -- Metadata
    narrative             VARCHAR(255),
    notes                 TEXT,
    external_reference    VARCHAR(100),

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT branch_transfers_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT branch_transfers_fk_to_from_branch
        FOREIGN KEY (from_branch_id) REFERENCES branches(id) ON DELETE RESTRICT,

    CONSTRAINT branch_transfers_fk_to_to_branch
        FOREIGN KEY (to_branch_id) REFERENCES branches(id) ON DELETE RESTRICT,

    CONSTRAINT branch_transfers_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT branch_transfers_fk_to_type
        FOREIGN KEY (transfer_type_domain, transfer_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT branch_transfers_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT branch_transfers_fk_to_initiator
        FOREIGN KEY (initiated_by) REFERENCES users(id) ON DELETE RESTRICT,

    CONSTRAINT branch_transfers_fk_to_approver
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT branch_transfers_fk_to_dispatcher
        FOREIGN KEY (dispatched_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT branch_transfers_fk_to_receiver
        FOREIGN KEY (received_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT branch_transfers_fk_to_dispatch_txn
        FOREIGN KEY (dispatch_transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT branch_transfers_fk_to_receipt_txn
        FOREIGN KEY (receipt_transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT branch_transfers_fk_to_gl
        FOREIGN KEY (gl_journal_entry_id) REFERENCES journal_entries(id) ON DELETE SET NULL,

    -- Business rules
    CONSTRAINT uq_branch_transfer_number UNIQUE (institution_id, transfer_number),

    CONSTRAINT chk_branch_transfer_differs
        CHECK (from_branch_id <> to_branch_id)
);

CREATE INDEX idx_branch_transfers_inst        ON branch_transfers(institution_id);
CREATE INDEX idx_branch_transfers_from        ON branch_transfers(from_branch_id);
CREATE INDEX idx_branch_transfers_to          ON branch_transfers(to_branch_id);
CREATE INDEX idx_branch_transfers_status      ON branch_transfers(status_code);
CREATE INDEX idx_branch_transfers_type        ON branch_transfers(transfer_type_code);
CREATE INDEX idx_branch_transfers_initiated   ON branch_transfers(initiated_at DESC);
CREATE INDEX idx_branch_transfers_pending_rcv ON branch_transfers(to_branch_id)
    WHERE status_code IN ('DISPATCHED','IN_TRANSIT');

CREATE TRIGGER trg_branch_transfers_updated
    BEFORE UPDATE ON branch_transfers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. BRANCH TRANSFER ITEMS
--    Line items inside a transfer (cash denominations, valuables,
--    documents, etc.). total_amount on the header rolls up from here.
-- ============================================================
CREATE TABLE branch_transfer_items (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_transfer_id     UUID NOT NULL,

    item_type_code         VARCHAR(50) NOT NULL,
    item_type_domain       VARCHAR(50)
                           GENERATED ALWAYS AS ('BRANCH_TRANSFER_ITEM_TYPE') STORED,

    description            VARCHAR(255),

    -- For cash items: denomination & count. For non-cash: value only.
    currency_code          VARCHAR(5),
    denomination_value     NUMERIC(18,2) CHECK (denomination_value IS NULL OR denomination_value > 0),
    quantity               INT CHECK (quantity IS NULL OR quantity > 0),

    -- Amount for this line (auto-computed if denomination + quantity set)
    amount                 NUMERIC(20,4) NOT NULL CHECK (amount >= 0),

    -- For document/reference items
    reference              VARCHAR(150),

    notes                  TEXT,
    created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT branch_transfer_items_fk_to_transfer
        FOREIGN KEY (branch_transfer_id) REFERENCES branch_transfers(id) ON DELETE CASCADE,

    CONSTRAINT branch_transfer_items_fk_to_type
        FOREIGN KEY (item_type_domain, item_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT branch_transfer_items_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    -- Cash lines must have denomination and quantity
    CONSTRAINT chk_branch_item_cash
        CHECK (
            (item_type_code <> 'CASH')
         OR (denomination_value IS NOT NULL AND quantity IS NOT NULL
             AND currency_code IS NOT NULL)
        )
);

CREATE INDEX idx_branch_transfer_items_transfer ON branch_transfer_items(branch_transfer_id);
CREATE INDEX idx_branch_transfer_items_type     ON branch_transfer_items(item_type_code);

-- ============================================================
-- 3. BRANCH SETTLEMENTS
--    Settlement record capturing the final reconciliation between
--    the two branches and the inter-branch GL clearing account.
-- ============================================================
CREATE TABLE branch_settlements (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_transfer_id    UUID NOT NULL,

    settlement_number     VARCHAR(30) NOT NULL,

    settled_amount        NUMERIC(20,4) NOT NULL CHECK (settled_amount >= 0),
    short_amount          NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (short_amount >= 0),
    over_amount           NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (over_amount >= 0),
    variance              NUMERIC(20,4)
                          GENERATED ALWAYS AS (short_amount - over_amount) STORED,

    currency_code         VARCHAR(5) NOT NULL,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('BRANCH_SETTLEMENT_STATUS') STORED,

    settled_at            TIMESTAMP,
    settled_by            UUID,

    -- GL settlement
    gl_journal_entry_id   UUID,

    notes                 TEXT,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT branch_settlements_fk_to_transfer
        FOREIGN KEY (branch_transfer_id) REFERENCES branch_transfers(id) ON DELETE CASCADE,

    CONSTRAINT branch_settlements_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT branch_settlements_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT branch_settlements_fk_to_settler
        FOREIGN KEY (settled_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT branch_settlements_fk_to_gl
        FOREIGN KEY (gl_journal_entry_id) REFERENCES journal_entries(id) ON DELETE SET NULL,

    CONSTRAINT uq_branch_settlement_number UNIQUE (settlement_number),
    CONSTRAINT uq_branch_settlement_transfer UNIQUE (branch_transfer_id)
);

CREATE INDEX idx_branch_settlements_transfer ON branch_settlements(branch_transfer_id);
CREATE INDEX idx_branch_settlements_status   ON branch_settlements(status_code);
CREATE INDEX idx_branch_settlements_date     ON branch_settlements(settled_at DESC);

CREATE TRIGGER trg_branch_settlements_updated
    BEFORE UPDATE ON branch_settlements
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. TRIGGER: roll up branch_transfer_items.amount → branch_transfers.total_amount
-- ============================================================
CREATE OR REPLACE FUNCTION update_branch_transfer_total()
RETURNS TRIGGER AS $$
DECLARE
    v_transfer_id UUID;
    v_total       NUMERIC(20,4);
BEGIN
    v_transfer_id := COALESCE(NEW.branch_transfer_id, OLD.branch_transfer_id);

    SELECT COALESCE(SUM(amount), 0)
      INTO v_total
      FROM branch_transfer_items
     WHERE branch_transfer_id = v_transfer_id;

    UPDATE branch_transfers
       SET total_amount = v_total
     WHERE id = v_transfer_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_branch_transfer_items_rollup
    AFTER INSERT OR UPDATE OR DELETE ON branch_transfer_items
    FOR EACH ROW EXECUTE FUNCTION update_branch_transfer_total();

-- ============================================================
-- 5. TRIGGER: stamp lifecycle timestamps
-- ============================================================
CREATE OR REPLACE FUNCTION stamp_branch_transfer_dates()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status_code = 'APPROVED'
       AND OLD.status_code <> 'APPROVED'
       AND NEW.approved_at IS NULL THEN
        NEW.approved_at := CURRENT_TIMESTAMP;
    END IF;

    IF NEW.status_code = 'DISPATCHED'
       AND OLD.status_code <> 'DISPATCHED'
       AND NEW.dispatched_at IS NULL THEN
        NEW.dispatched_at := CURRENT_TIMESTAMP;
    END IF;

    IF NEW.status_code = 'RECEIVED'
       AND OLD.status_code <> 'RECEIVED'
       AND NEW.received_at IS NULL THEN
        NEW.received_at := CURRENT_TIMESTAMP;
    END IF;

    IF NEW.status_code = 'SETTLED'
       AND OLD.status_code <> 'SETTLED'
       AND NEW.settled_at IS NULL THEN
        NEW.settled_at := CURRENT_TIMESTAMP;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_branch_transfers_stamp_dates
    BEFORE UPDATE ON branch_transfers
    FOR EACH ROW EXECUTE FUNCTION stamp_branch_transfer_dates();

-- ============================================================
-- 6. TRIGGER: prevent financial field edits once DISPATCHED or later
-- ============================================================
CREATE OR REPLACE FUNCTION guard_dispatched_branch_transfer()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status_code IN ('DISPATCHED','IN_TRANSIT','RECEIVED','SETTLED','CANCELLED') THEN
        IF NEW.from_branch_id <> OLD.from_branch_id
        OR NEW.to_branch_id   <> OLD.to_branch_id
        OR NEW.currency_code  <> OLD.currency_code
        OR NEW.transfer_type_code <> OLD.transfer_type_code THEN
            RAISE EXCEPTION
                'Cannot modify a dispatched or settled branch transfer (id=%)',
                OLD.id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_branch_transfers_immutable
    BEFORE UPDATE ON branch_transfers
    FOR EACH ROW EXECUTE FUNCTION guard_dispatched_branch_transfer();

-- ============================================================
-- 7. TRIGGER: block item edits after DISPATCHED
-- ============================================================
CREATE OR REPLACE FUNCTION guard_dispatched_branch_transfer_items()
RETURNS TRIGGER AS $$
DECLARE
    v_status VARCHAR(50);
    v_transfer UUID;
BEGIN
    v_transfer := COALESCE(NEW.branch_transfer_id, OLD.branch_transfer_id);

    SELECT status_code INTO v_status
      FROM branch_transfers WHERE id = v_transfer;

    IF v_status IN ('DISPATCHED','IN_TRANSIT','RECEIVED','SETTLED') THEN
        RAISE EXCEPTION
            'Cannot modify items of a % branch transfer (%)', v_status, v_transfer;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_branch_transfer_items_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON branch_transfer_items
    FOR EACH ROW EXECUTE FUNCTION guard_dispatched_branch_transfer_items();

-- ============================================================
-- 8. TRIGGER: on RECEIVED, create the settlement row automatically
-- ============================================================
CREATE OR REPLACE FUNCTION auto_create_branch_settlement()
RETURNS TRIGGER AS $$
DECLARE
    v_settlement_number VARCHAR(30);
BEGIN
    -- Only act on transition into RECEIVED
    IF NEW.status_code <> 'RECEIVED' THEN
        RETURN NEW;
    END IF;
    IF OLD.status_code = 'RECEIVED' THEN
        RETURN NEW;
    END IF;

    -- Skip if a settlement already exists
    IF EXISTS (SELECT 1 FROM branch_settlements WHERE branch_transfer_id = NEW.id) THEN
        RETURN NEW;
    END IF;

    v_settlement_number := 'BS-' || LPAD(
        (COALESCE((SELECT COUNT(*) FROM branch_settlements), 0) + 1)::TEXT, 8, '0');

    INSERT INTO branch_settlements
        (branch_transfer_id, settlement_number, settled_amount,
         currency_code, status_code)
    VALUES
        (NEW.id, v_settlement_number, NEW.total_amount,
         NEW.currency_code, 'PENDING');

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_branch_transfers_auto_settlement
    BEFORE UPDATE ON branch_transfers
    FOR EACH ROW EXECUTE FUNCTION auto_create_branch_settlement();

-- ============================================================
-- 9. HELPER: create a branch transfer (header + items in one call)
-- ============================================================
CREATE OR REPLACE FUNCTION create_branch_transfer(
    p_institution_id  UUID,
    p_from_branch_id  UUID,
    p_to_branch_id    UUID,
    p_transfer_number VARCHAR,
    p_currency_code   VARCHAR,
    p_transfer_type   VARCHAR,
    p_initiated_by    UUID,
    p_narrative       VARCHAR DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_transfer_id UUID;
BEGIN
    INSERT INTO branch_transfers
        (institution_id, from_branch_id, to_branch_id,
         transfer_number, currency_code, transfer_type_code,
         status_code, initiated_by, narrative)
    VALUES
        (p_institution_id, p_from_branch_id, p_to_branch_id,
         p_transfer_number, p_currency_code, p_transfer_type,
         'DRAFT', p_initiated_by, p_narrative)
    RETURNING id INTO v_transfer_id;

    RETURN v_transfer_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 10. HELPER: add a cash item to a branch transfer
-- ============================================================
CREATE OR REPLACE FUNCTION add_branch_transfer_cash_item(
    p_branch_transfer_id UUID,
    p_currency_code      VARCHAR,
    p_denomination       NUMERIC,
    p_quantity           INT
)
RETURNS UUID AS $$
DECLARE
    v_item_id UUID;
    v_amount  NUMERIC(20,4);
BEGIN
    v_amount := p_denomination * p_quantity;

    INSERT INTO branch_transfer_items
        (branch_transfer_id, item_type_code, currency_code,
         denomination_value, quantity, amount)
    VALUES
        (p_branch_transfer_id, 'CASH', p_currency_code,
         p_denomination, p_quantity, v_amount)
    RETURNING id INTO v_item_id;

    RETURN v_item_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 11. HELPER: dispatch a branch transfer
-- ============================================================
CREATE OR REPLACE FUNCTION dispatch_branch_transfer(
    p_transfer_id UUID,
    p_dispatched_by UUID
)
RETURNS VOID AS $$
DECLARE
    v_transfer RECORD;
BEGIN
    SELECT * INTO v_transfer FROM branch_transfers WHERE id = p_transfer_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Branch transfer % not found', p_transfer_id;
    END IF;
    IF v_transfer.status_code NOT IN ('DRAFT','PENDING','APPROVED') THEN
        RAISE EXCEPTION 'Cannot dispatch transfer in status %', v_transfer.status_code;
    END IF;
    IF v_transfer.total_amount <= 0 THEN
        RAISE EXCEPTION 'Cannot dispatch an empty transfer (total_amount = %)',
            v_transfer.total_amount;
    END IF;

    UPDATE branch_transfers
       SET status_code   = 'DISPATCHED',
           dispatched_at = CURRENT_TIMESTAMP,
           dispatched_by = p_dispatched_by
     WHERE id = p_transfer_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 12. HELPER: receive a branch transfer
-- ============================================================
CREATE OR REPLACE FUNCTION receive_branch_transfer(
    p_transfer_id   UUID,
    p_received_by   UUID,
    p_notes         TEXT DEFAULT NULL
)
RETURNS VOID AS $$
BEGIN
    UPDATE branch_transfers
       SET status_code = 'RECEIVED',
           received_at = CURRENT_TIMESTAMP,
           received_by = p_received_by,
           notes       = COALESCE(p_notes, notes)
     WHERE id = p_transfer_id
       AND status_code IN ('DISPATCHED','IN_TRANSIT');
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 13. HELPER: settle a branch transfer
-- ============================================================
CREATE OR REPLACE FUNCTION settle_branch_transfer(
    p_settlement_id UUID,
    p_short_amount  NUMERIC,
    p_over_amount   NUMERIC,
    p_settled_by    UUID,
    p_notes         TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
    v_settlement RECORD;
BEGIN
    SELECT * INTO v_settlement FROM branch_settlements WHERE id = p_settlement_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Branch settlement % not found', p_settlement_id;
    END IF;
    IF v_settlement.status_code = 'SETTLED' THEN
        RAISE EXCEPTION 'Settlement % already settled', p_settlement_id;
    END IF;

    UPDATE branch_settlements
       SET short_amount = p_short_amount,
           over_amount  = p_over_amount,
           status_code  = 'SETTLED',
           settled_at   = CURRENT_TIMESTAMP,
           settled_by   = p_settled_by,
           notes        = COALESCE(p_notes, notes)
     WHERE id = p_settlement_id;

    -- Flip the branch_transfer to SETTLED
    UPDATE branch_transfers
       SET status_code = 'SETTLED',
           settled_at  = CURRENT_TIMESTAMP
     WHERE id = v_settlement.branch_transfer_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 14. VIEW: pending settlements (variance ≠ 0)
-- ============================================================
CREATE OR REPLACE VIEW v_branch_settlement_variances AS
SELECT
    bs.id                            AS settlement_id,
    bs.settlement_number,
    bt.transfer_number,
    bt.currency_code,
    bt.total_amount                  AS transfer_amount,
    bs.settled_amount,
    bs.short_amount,
    bs.over_amount,
    bs.variance,
    bs.status_code                   AS settlement_status,
    bt.status_code                   AS transfer_status,
    bt.from_branch_id,
    bt.to_branch_id,
    bt.initiated_at,
    bt.received_at
FROM branch_settlements bs
JOIN branch_transfers bt ON bt.id = bs.branch_transfer_id
WHERE bs.variance <> 0
   OR bs.status_code <> 'SETTLED';

-- ============================================================
-- DONE
-- ============================================================