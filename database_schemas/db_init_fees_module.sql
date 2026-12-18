-- ============================================================
-- DOEZ CBS — Fees & Charges module
-- Depends on:
--   db_init_institution_module.sql       (institutions, users,
--                                         lookup_values, set_updated_at)
--   db_load_lookups.sql                  (FEE_CATEGORY, FEE_CALC_METHOD,
--                                         FEE_PRODUCT_TYPE, FEE_RULE_CONDITION_TYPE,
--                                         FEE_CHARGE_STATUS, FEE_EXEMPTION_TYPE,
--                                         FEE_WAIVER_REASON)
--   db_init_currencies_module.sql        (currencies)
--   db_init_gl_module.sql                (chart_of_accounts)
--   db_init_client_module.sql            (client)
--   db_init_accounts_module.sql          (accounts)
--   db_init_transactions_module.sql      (transactions)
--   db_init_loans_module.sql             (loan_fees)
--   db_init_payments_transfers_module.sql(payment_fees)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_fees_module.sql
-- ============================================================

-- ============================================================
-- 1. FEE TYPES (catalogue of fees an institution charges)
-- ============================================================
CREATE TABLE fee_types (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    code                  VARCHAR(30)  NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    category_code         VARCHAR(50) NOT NULL,
    category_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('FEE_CATEGORY') STORED,

    calculation_method_code VARCHAR(50) NOT NULL DEFAULT 'FLAT',
    calculation_method_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('FEE_CALC_METHOD') STORED,

    -- Defaults (can be overridden per product / rule)
    default_amount        NUMERIC(20,4) CHECK (default_amount >= 0),
    default_rate          NUMERIC(10,6) CHECK (default_rate >= 0),

    min_amount            NUMERIC(20,4) CHECK (min_amount >= 0),
    max_amount            NUMERIC(20,4) CHECK (max_amount >= 0),
    cap_amount            NUMERIC(20,4) CHECK (cap_amount >= 0),

    -- Accounting
    currency_code         VARCHAR(5) NOT NULL,
    gl_income_account_id  UUID,
    gl_tax_account_id     UUID,
    is_taxable            BOOLEAN NOT NULL DEFAULT FALSE,
    tax_rate              NUMERIC(10,6) CHECK (tax_rate >= 0),

    -- Behaviour
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    is_recurring          BOOLEAN NOT NULL DEFAULT FALSE,
    allow_waiver          BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT fee_types_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT fee_types_fk_to_category
        FOREIGN KEY (category_domain, category_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT fee_types_fk_to_calc_method
        FOREIGN KEY (calculation_method_domain, calculation_method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT fee_types_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT fee_types_fk_to_income_gl
        FOREIGN KEY (gl_income_account_id) REFERENCES chart_of_accounts(id) ON DELETE SET NULL,

    CONSTRAINT fee_types_fk_to_tax_gl
        FOREIGN KEY (gl_tax_account_id) REFERENCES chart_of_accounts(id) ON DELETE SET NULL,

    -- Business rules
    CONSTRAINT uq_fee_type_code UNIQUE (institution_id, code),

    CONSTRAINT chk_fee_type_amounts
        CHECK (min_amount IS NULL OR max_amount IS NULL OR max_amount >= min_amount),

    CONSTRAINT chk_fee_type_default
        CHECK (
            (calculation_method_code = 'FLAT'       AND default_amount IS NOT NULL)
         OR (calculation_method_code = 'PERCENTAGE' AND default_rate   IS NOT NULL)
         OR (calculation_method_code = 'TIERED')
         OR (calculation_method_code = 'EXPRESSION')
        )
);

CREATE INDEX idx_fee_types_inst     ON fee_types(institution_id);
CREATE INDEX idx_fee_types_category ON fee_types(category_code);
CREATE INDEX idx_fee_types_active   ON fee_types(is_active);

CREATE TRIGGER trg_fee_types_updated
    BEFORE UPDATE ON fee_types
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. FEE PRODUCTS
--    Attach a fee to a product (loan product, deposit product, etc.)
--    product_id is a soft polymorphic reference — product_type tells
--    us which table it points to.
-- ============================================================
CREATE TABLE fee_products (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    fee_type_id           UUID NOT NULL,

    product_type_code     VARCHAR(50) NOT NULL,
    product_type_domain   VARCHAR(50)
                          GENERATED ALWAYS AS ('FEE_PRODUCT_TYPE') STORED,

    product_id            UUID NOT NULL,        -- soft reference

    -- Override the fee_type defaults for this product
    amount_or_rate        NUMERIC(20,4) CHECK (amount_or_rate >= 0),
    is_percentage         BOOLEAN NOT NULL DEFAULT FALSE,

    min_amount            NUMERIC(20,4) CHECK (min_amount >= 0),
    max_amount            NUMERIC(20,4) CHECK (max_amount >= 0),

    is_mandatory          BOOLEAN NOT NULL DEFAULT TRUE,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fee_products_fk_to_fee_type
        FOREIGN KEY (fee_type_id) REFERENCES fee_types(id) ON DELETE CASCADE,

    CONSTRAINT fee_products_fk_to_type
        FOREIGN KEY (product_type_domain, product_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_fee_product UNIQUE (fee_type_id, product_type_code, product_id),

    CONSTRAINT chk_fee_product_amounts
        CHECK (min_amount IS NULL OR max_amount IS NULL OR max_amount >= min_amount)
);

CREATE INDEX idx_fee_products_fee     ON fee_products(fee_type_id);
CREATE INDEX idx_fee_products_product ON fee_products(product_type_code, product_id);

CREATE TRIGGER trg_fee_products_updated
    BEFORE UPDATE ON fee_products
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. FEE RULES
--    Conditional logic (JSONB) that decides when a fee applies
--    and how much. Higher priority wins.
-- ============================================================
CREATE TABLE fee_rules (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    fee_type_id            UUID NOT NULL,

    name                   VARCHAR(150) NOT NULL,
    description            TEXT,

    condition_type_code    VARCHAR(50) NOT NULL DEFAULT 'EXPRESSION',
    condition_type_domain  VARCHAR(50)
                           GENERATED ALWAYS AS ('FEE_RULE_CONDITION_TYPE') STORED,

    -- Structured condition for the app to evaluate
    condition              JSONB NOT NULL,

    -- Either a fixed amount, or a rate (if is_percentage = TRUE)
    amount_or_percentage   NUMERIC(20,4) NOT NULL CHECK (amount_or_percentage >= 0),
    is_percentage          BOOLEAN NOT NULL DEFAULT FALSE,

    min_amount             NUMERIC(20,4) CHECK (min_amount >= 0),
    max_amount             NUMERIC(20,4) CHECK (max_amount >= 0),
    cap_amount             NUMERIC(20,4) CHECK (cap_amount >= 0),

    priority               INT NOT NULL DEFAULT 100,
    is_active              BOOLEAN NOT NULL DEFAULT TRUE,

    valid_from             DATE,
    valid_to               DATE,

    created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fee_rules_fk_to_fee_type
        FOREIGN KEY (fee_type_id) REFERENCES fee_types(id) ON DELETE CASCADE,

    CONSTRAINT fee_rules_fk_to_condition_type
        FOREIGN KEY (condition_type_domain, condition_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT chk_fee_rules_dates
        CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);

CREATE INDEX idx_fee_rules_fee      ON fee_rules(fee_type_id);
CREATE INDEX idx_fee_rules_priority ON fee_rules(fee_type_id, priority);
CREATE INDEX idx_fee_rules_active   ON fee_rules(is_active);

CREATE TRIGGER trg_fee_rules_updated
    BEFORE UPDATE ON fee_rules
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. FEE CHARGES
--    Actual instances of a fee being charged. Append-only.
-- ============================================================
CREATE TABLE fee_charges (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id        UUID NOT NULL,
    fee_type_id           UUID NOT NULL,

    -- What was charged (all nullable — set the relevant one)
    client_id             UUID,
    account_id            UUID,
    loan_id               UUID,
    transaction_id        UUID,
    payment_order_id      UUID,
    transfer_id           UUID,

    -- Snapshot of what was charged
    fee_code              VARCHAR(30)  NOT NULL,
    fee_name              VARCHAR(150) NOT NULL,

    base_amount           NUMERIC(20,4),
    amount                NUMERIC(20,4) NOT NULL CHECK (amount >= 0),
    currency_code         VARCHAR(5) NOT NULL,

    -- Status
    status_code           VARCHAR(50) NOT NULL DEFAULT 'CHARGED',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('FEE_CHARGE_STATUS') STORED,

    charged_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    charged_by            UUID,

    -- Waiver
    is_waived             BOOLEAN NOT NULL DEFAULT FALSE,
    waived_at             TIMESTAMP,
    waived_by             UUID,
    waiver_reason_code    VARCHAR(50),
    waiver_reason_domain  VARCHAR(50)
                          GENERATED ALWAYS AS ('FEE_WAIVER_REASON') STORED,
    waiver_notes          TEXT,

    -- Reversal
    is_reversed           BOOLEAN NOT NULL DEFAULT FALSE,
    reversed_at           TIMESTAMP,
    reversed_by           UUID,
    reversal_reason       TEXT,

    -- Accounting linkages
    journal_entry_id      UUID,
    debit_transaction_id  UUID,

    notes                 TEXT,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT fee_charges_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT fee_charges_fk_to_fee_type
        FOREIGN KEY (fee_type_id) REFERENCES fee_types(id) ON DELETE RESTRICT,

    CONSTRAINT fee_charges_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE SET NULL,

    CONSTRAINT fee_charges_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL,

    CONSTRAINT fee_charges_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE SET NULL,

    CONSTRAINT fee_charges_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT fee_charges_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT fee_charges_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT fee_charges_fk_to_waiver_reason
        FOREIGN KEY (waiver_reason_domain, waiver_reason_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT fee_charges_fk_to_waived_by
        FOREIGN KEY (waived_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT fee_charges_fk_to_reversed_by
        FOREIGN KEY (reversed_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT fee_charges_fk_to_charged_by
        FOREIGN KEY (charged_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT fee_charges_fk_to_journal
        FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE SET NULL,

    CONSTRAINT fee_charges_fk_to_debit_transaction
        FOREIGN KEY (debit_transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    -- Consistency rules
    CONSTRAINT chk_fee_charge_some_target
        CHECK (
            client_id IS NOT NULL
         OR account_id IS NOT NULL
         OR loan_id IS NOT NULL
         OR transaction_id IS NOT NULL
         OR payment_order_id IS NOT NULL
         OR transfer_id IS NOT NULL
        ),

    CONSTRAINT chk_fee_charge_waiver
        CHECK (
            (is_waived = FALSE AND waived_at IS NULL AND waived_by IS NULL)
         OR (is_waived = TRUE  AND waived_at IS NOT NULL)
        ),

    CONSTRAINT chk_fee_charge_reversal
        CHECK (
            (is_reversed = FALSE AND reversed_at IS NULL)
         OR (is_reversed = TRUE  AND reversed_at IS NOT NULL)
        )
);

CREATE INDEX idx_fee_charges_inst      ON fee_charges(institution_id);
CREATE INDEX idx_fee_charges_type      ON fee_charges(fee_type_id);
CREATE INDEX idx_fee_charges_client    ON fee_charges(client_id);
CREATE INDEX idx_fee_charges_account   ON fee_charges(account_id);
CREATE INDEX idx_fee_charges_loan      ON fee_charges(loan_id);
CREATE INDEX idx_fee_charges_txn       ON fee_charges(transaction_id);
CREATE INDEX idx_fee_charges_payment   ON fee_charges(payment_order_id);
CREATE INDEX idx_fee_charges_transfer  ON fee_charges(transfer_id);
CREATE INDEX idx_fee_charges_status    ON fee_charges(status_code);
CREATE INDEX idx_fee_charges_charged   ON fee_charges(charged_at DESC);

CREATE TRIGGER trg_fee_charges_updated
    BEFORE UPDATE ON fee_charges
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 5. FEE EXEMPTIONS
--    Client-level (or client + fee_type) exemptions
-- ============================================================
CREATE TABLE fee_exemptions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    client_id             UUID NOT NULL,
    fee_type_id           UUID NOT NULL,

    exemption_type_code   VARCHAR(50) NOT NULL DEFAULT 'FULL',
    exemption_type_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('FEE_EXEMPTION_TYPE') STORED,

    -- If partial: what % is exempt (0–100)
    discount_rate         NUMERIC(10,6) CHECK (discount_rate >= 0 AND discount_rate <= 100),

    reason                TEXT NOT NULL,
    approved_by           UUID NOT NULL,
    approved_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    valid_from            DATE NOT NULL DEFAULT CURRENT_DATE,
    valid_to              DATE,

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fee_exemptions_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT fee_exemptions_fk_to_fee_type
        FOREIGN KEY (fee_type_id) REFERENCES fee_types(id) ON DELETE CASCADE,

    CONSTRAINT fee_exemptions_fk_to_type
        FOREIGN KEY (exemption_type_domain, exemption_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT fee_exemptions_fk_to_approver
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE RESTRICT,

    CONSTRAINT uq_fee_exemption UNIQUE (client_id, fee_type_id, valid_from),

    CONSTRAINT chk_fee_exemption_dates
        CHECK (valid_to IS NULL OR valid_to >= valid_from),

    CONSTRAINT chk_fee_exemption_discount
        CHECK (
            (exemption_type_code = 'FULL'    AND discount_rate IS NULL)
         OR (exemption_type_code = 'PARTIAL' AND discount_rate IS NOT NULL)
        )
);

CREATE INDEX idx_fee_exemptions_client ON fee_exemptions(client_id);
CREATE INDEX idx_fee_exemptions_type   ON fee_exemptions(fee_type_id);
CREATE INDEX idx_fee_exemptions_active ON fee_exemptions(is_active) WHERE is_active = TRUE;

CREATE TRIGGER trg_fee_exemptions_updated
    BEFORE UPDATE ON fee_exemptions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 6. CLOSE DEFERRED FKs
-- ============================================================
ALTER TABLE transaction_fees
    ADD CONSTRAINT transaction_fees_fk_to_fee_types
    FOREIGN KEY (fee_type_id) REFERENCES fee_types(id) ON DELETE RESTRICT;

ALTER TABLE loan_fees
    ADD CONSTRAINT loan_fees_fk_to_fee_types
    FOREIGN KEY (fee_type_id) REFERENCES fee_types(id) ON DELETE RESTRICT;

ALTER TABLE payment_fees
    ADD CONSTRAINT payment_fees_fk_to_fee_types
    FOREIGN KEY (fee_type_id) REFERENCES fee_types(id) ON DELETE RESTRICT;

-- ============================================================
-- 7. HELPER: is a client exempt from a fee type?
-- ============================================================
CREATE OR REPLACE FUNCTION is_client_exempt(
    p_client_id    UUID,
    p_fee_type_id  UUID
)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1
          FROM fee_exemptions
         WHERE client_id    = p_client_id
           AND fee_type_id  = p_fee_type_id
           AND is_active    = TRUE
           AND CURRENT_DATE BETWEEN valid_from
                                AND COALESCE(valid_to, '9999-12-31'::DATE)
           AND exemption_type_code = 'FULL'
    );
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 8. HELPER: get client exemption discount %
-- ============================================================
CREATE OR REPLACE FUNCTION get_client_exemption_rate(
    p_client_id    UUID,
    p_fee_type_id  UUID
)
RETURNS NUMERIC AS $$
    SELECT COALESCE(
        (SELECT discount_rate
           FROM fee_exemptions
          WHERE client_id    = p_client_id
            AND fee_type_id  = p_fee_type_id
            AND is_active    = TRUE
            AND CURRENT_DATE BETWEEN valid_from
                                 AND COALESCE(valid_to, '9999-12-31'::DATE)
            AND exemption_type_code = 'PARTIAL'
          ORDER BY approved_at DESC
          LIMIT 1),
        0
    );
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 9. HELPER: calculate a fee amount
--    Applies:
--      1. Fee-type default (FLAT or PERCENTAGE)
--      2. min / max clamp
--      3. cap
--      4. client exemption discount
-- ============================================================
CREATE OR REPLACE FUNCTION calculate_fee(
    p_fee_type_id  UUID,
    p_base_amount  NUMERIC,
    p_client_id    UUID DEFAULT NULL
)
RETURNS NUMERIC AS $$
DECLARE
    v_ft          RECORD;
    v_amount      NUMERIC(20,4);
    v_discount    NUMERIC(10,6) := 0;
    v_after_disc  NUMERIC(20,4);
BEGIN
    SELECT * INTO v_ft FROM fee_types WHERE id = p_fee_type_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Fee type % not found', p_fee_type_id;
    END IF;

    -- Full exemption
    IF p_client_id IS NOT NULL AND is_client_exempt(p_client_id, p_fee_type_id) THEN
        RETURN 0;
    END IF;

    -- Compute base fee
    IF v_ft.calculation_method_code = 'FLAT' THEN
        v_amount := COALESCE(v_ft.default_amount, 0);
    ELSIF v_ft.calculation_method_code = 'PERCENTAGE' THEN
        v_amount := ROUND(p_base_amount * COALESCE(v_ft.default_rate, 0), 4);
    ELSE
        -- TIERED / EXPRESSION: caller is expected to use fee_rules instead
        v_amount := COALESCE(v_ft.default_amount, 0);
    END IF;

    -- Clamp by min / max
    IF v_ft.min_amount IS NOT NULL AND v_amount < v_ft.min_amount THEN
        v_amount := v_ft.min_amount;
    END IF;
    IF v_ft.max_amount IS NOT NULL AND v_amount > v_ft.max_amount THEN
        v_amount := v_ft.max_amount;
    END IF;
    IF v_ft.cap_amount IS NOT NULL AND v_amount > v_ft.cap_amount THEN
        v_amount := v_ft.cap_amount;
    END IF;

    -- Apply partial exemption discount
    IF p_client_id IS NOT NULL THEN
        v_discount := get_client_exemption_rate(p_client_id, p_fee_type_id);
        IF v_discount > 0 THEN
            v_after_disc := ROUND(v_amount * (1 - v_discount / 100.0), 4);
            v_amount := v_after_disc;
        END IF;
    END IF;

    RETURN v_amount;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 10. HELPER: apply (charge) a fee
--     Creates a fee_charges row and returns its id.
-- ============================================================
CREATE OR REPLACE FUNCTION apply_fee(
    p_fee_type_id   UUID,
    p_institution_id UUID,
    p_base_amount   NUMERIC,
    p_currency_code VARCHAR,
    p_charged_by    UUID,
    p_client_id     UUID DEFAULT NULL,
    p_account_id    UUID DEFAULT NULL,
    p_loan_id       UUID DEFAULT NULL,
    p_transaction_id UUID DEFAULT NULL,
    p_payment_order_id UUID DEFAULT NULL,
    p_transfer_id   UUID DEFAULT NULL,
    p_notes         TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_ft       RECORD;
    v_amount   NUMERIC(20,4);
    v_charge_id UUID;
BEGIN
    SELECT * INTO v_ft FROM fee_types WHERE id = p_fee_type_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Fee type % not found', p_fee_type_id;
    END IF;

    v_amount := calculate_fee(p_fee_type_id, p_base_amount, p_client_id);

    INSERT INTO fee_charges
        (institution_id, fee_type_id,
         client_id, account_id, loan_id, transaction_id, payment_order_id, transfer_id,
         fee_code, fee_name,
         base_amount, amount, currency_code,
         status_code, charged_by, notes)
    VALUES
        (p_institution_id, p_fee_type_id,
         p_client_id, p_account_id, p_loan_id, p_transaction_id, p_payment_order_id, p_transfer_id,
         v_ft.code, v_ft.name,
         p_base_amount, v_amount, p_currency_code,
         CASE WHEN v_amount = 0 THEN 'WAIVED' ELSE 'CHARGED' END,
         p_charged_by, p_notes)
    RETURNING id INTO v_charge_id;

    RETURN v_charge_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 11. HELPER: waive a fee charge
-- ============================================================
CREATE OR REPLACE FUNCTION waive_fee_charge(
    p_fee_charge_id     UUID,
    p_waived_by         UUID,
    p_reason_code       VARCHAR,
    p_notes             TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
    v_charge RECORD;
    v_ft     RECORD;
BEGIN
    SELECT * INTO v_charge FROM fee_charges WHERE id = p_fee_charge_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Fee charge % not found', p_fee_charge_id;
    END IF;
    IF v_charge.is_waived THEN
        RAISE EXCEPTION 'Fee charge % is already waived', p_fee_charge_id;
    END IF;
    IF v_charge.is_reversed THEN
        RAISE EXCEPTION 'Cannot waive a reversed fee charge %', p_fee_charge_id;
    END IF;

    SELECT * INTO v_ft FROM fee_types WHERE id = v_charge.fee_type_id;
    IF NOT v_ft.allow_waiver THEN
        RAISE EXCEPTION 'Fee type % does not allow waiver', v_charge.fee_type_id;
    END IF;

    UPDATE fee_charges
       SET is_waived         = TRUE,
           waived_at         = CURRENT_TIMESTAMP,
           waived_by         = p_waived_by,
           waiver_reason_code = p_reason_code,
           waiver_notes      = p_notes,
           status_code       = 'WAIVED'
     WHERE id = p_fee_charge_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 12. HELPER: reverse a fee charge
-- ============================================================
CREATE OR REPLACE FUNCTION reverse_fee_charge(
    p_fee_charge_id     UUID,
    p_reversed_by       UUID,
    p_reason            TEXT
)
RETURNS VOID AS $$
BEGIN
    UPDATE fee_charges
       SET is_reversed     = TRUE,
           reversed_at     = CURRENT_TIMESTAMP,
           reversed_by     = p_reversed_by,
           reversal_reason = p_reason,
           status_code     = 'REVERSED'
     WHERE id = p_fee_charge_id
       AND is_reversed = FALSE
       AND is_waived   = FALSE;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 13. HELPER: find the best-matching fee_rule for a given context
--     The app supplies a JSONB context; this picks the highest-priority
--     active rule whose condition matches on the supplied keys.
-- ============================================================
CREATE OR REPLACE FUNCTION match_fee_rule(
    p_fee_type_id UUID,
    p_context     JSONB
)
RETURNS UUID AS $$
DECLARE
    v_rule_id UUID;
BEGIN
    SELECT id INTO v_rule_id
      FROM fee_rules
     WHERE fee_type_id = p_fee_type_id
       AND is_active   = TRUE
       AND (valid_from IS NULL OR valid_from <= CURRENT_DATE)
       AND (valid_to   IS NULL OR valid_to   >= CURRENT_DATE)
       AND condition <@ p_context        -- JSONB containment
     ORDER BY priority ASC, created_at DESC
     LIMIT 1;

    RETURN v_rule_id;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- DONE
-- ============================================================