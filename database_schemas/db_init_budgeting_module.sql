-- ============================================================
-- DOEZ CBS — Budgeting module
-- Depends on:
--   db_init_institution_module.sql  (institutions, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (BUDGET_STATUS, BUDGET_PERIOD_STATUS,
--                                    BUDGET_REVISION_TYPE,
--                                    BUDGET_CATEGORY_TYPE)
--   db_init_gl_module.sql           (chart_of_accounts)
--   db_init_transactions_module.sql (transactions)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_budgeting_module.sql
-- ============================================================

-- ============================================================
-- 1. BUDGET PERIODS (fiscal years / cycles per institution)
-- ============================================================
CREATE TABLE budget_periods (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id  UUID NOT NULL,

    name            VARCHAR(100) NOT NULL,
    period_start    DATE NOT NULL,
    period_end      DATE NOT NULL,

    status_code     VARCHAR(50) NOT NULL DEFAULT 'OPEN',
    status_domain   VARCHAR(50)
                    GENERATED ALWAYS AS ('BUDGET_PERIOD_STATUS') STORED,

    closed_at       TIMESTAMP,
    closed_by       UUID,

    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT budget_periods_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT budget_periods_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT budget_periods_fk_to_closed_by
        FOREIGN KEY (closed_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_budget_period_name UNIQUE (institution_id, name),

    CONSTRAINT chk_budget_period_dates CHECK (period_end >= period_start)
);

CREATE INDEX idx_budget_periods_inst   ON budget_periods(institution_id);
CREATE INDEX idx_budget_periods_status ON budget_periods(status_code);
CREATE INDEX idx_budget_periods_dates  ON budget_periods(period_start, period_end);

CREATE TRIGGER trg_budget_periods_updated
    BEFORE UPDATE ON budget_periods
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Prevent overlapping budget periods per institution
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE budget_periods
    ADD CONSTRAINT no_overlapping_budget_periods
    EXCLUDE USING gist (
        institution_id WITH =,
        daterange(period_start, period_end, '[]') WITH &&
    );

-- ============================================================
-- 2. BUDGET CATEGORIES (hierarchical)
-- ============================================================
CREATE TABLE budget_categories (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,
    parent_id             UUID,

    code                  VARCHAR(30) NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    category_type_code    VARCHAR(50) NOT NULL,
    category_type_domain  VARCHAR(50)
                          GENERATED ALWAYS AS ('BUDGET_CATEGORY_TYPE') STORED,

    sort_order            INT NOT NULL DEFAULT 0,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT budget_categories_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT budget_categories_fk_to_parent
        FOREIGN KEY (parent_id) REFERENCES budget_categories(id) ON DELETE RESTRICT,

    CONSTRAINT budget_categories_fk_to_type
        FOREIGN KEY (category_type_domain, category_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_budget_category_code UNIQUE (institution_id, code),

    CONSTRAINT chk_budget_category_no_self
        CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE INDEX idx_budget_categories_inst   ON budget_categories(institution_id);
CREATE INDEX idx_budget_categories_parent ON budget_categories(parent_id);
CREATE INDEX idx_budget_categories_type   ON budget_categories(category_type_code);

CREATE TRIGGER trg_budget_categories_updated
    BEFORE UPDATE ON budget_categories
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. BUDGETS (master record)
-- ============================================================
CREATE TABLE budgets (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id      UUID NOT NULL,
    budget_period_id    UUID NOT NULL,

    code                VARCHAR(30) NOT NULL,
    name                VARCHAR(150) NOT NULL,
    description         TEXT,

    currency_code       VARCHAR(5) NOT NULL,

    status_code         VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    status_domain       VARCHAR(50)
                        GENERATED ALWAYS AS ('BUDGET_STATUS') STORED,

    total_budgeted      NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (total_budgeted >= 0),
    total_actual        NUMERIC(20,4) NOT NULL DEFAULT 0,
    total_variance      NUMERIC(20,4)
                        GENERATED ALWAYS AS (total_budgeted - total_actual) STORED,

    submitted_at        TIMESTAMP,
    approved_at         TIMESTAMP,
    approved_by         UUID,
    closed_at           TIMESTAMP,

    created_by          UUID,
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT budgets_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT budgets_fk_to_period
        FOREIGN KEY (budget_period_id) REFERENCES budget_periods(id) ON DELETE RESTRICT,

    CONSTRAINT budgets_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT budgets_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT budgets_fk_to_approved_by
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT budgets_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_budget_code UNIQUE (institution_id, code)
);

CREATE INDEX idx_budgets_inst     ON budgets(institution_id);
CREATE INDEX idx_budgets_period   ON budgets(budget_period_id);
CREATE INDEX idx_budgets_status   ON budgets(status_code);
CREATE INDEX idx_budgets_created  ON budgets(created_at DESC);

CREATE TRIGGER trg_budgets_updated
    BEFORE UPDATE ON budgets
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. BUDGET REVISIONS (audit trail of amendments)
-- ============================================================
CREATE TABLE budget_revisions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    budget_id         UUID NOT NULL,

    revision_number   INT NOT NULL CHECK (revision_number > 0),

    revision_type_code   VARCHAR(50) NOT NULL,
    revision_type_domain VARCHAR(50)
                      GENERATED ALWAYS AS ('BUDGET_REVISION_TYPE') STORED,

    reason            TEXT NOT NULL,

    previous_total    NUMERIC(20,4) NOT NULL DEFAULT 0,
    new_total         NUMERIC(20,4) NOT NULL DEFAULT 0,

    revised_by        UUID NOT NULL,
    revised_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT budget_revisions_fk_to_budget
        FOREIGN KEY (budget_id) REFERENCES budgets(id) ON DELETE CASCADE,

    CONSTRAINT budget_revisions_fk_to_type
        FOREIGN KEY (revision_type_domain, revision_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT budget_revisions_fk_to_user
        FOREIGN KEY (revised_by) REFERENCES users(id) ON DELETE RESTRICT,

    CONSTRAINT uq_budget_revision_number UNIQUE (budget_id, revision_number)
);

CREATE INDEX idx_budget_revisions_budget ON budget_revisions(budget_id);
CREATE INDEX idx_budget_revisions_date   ON budget_revisions(revised_at DESC);

-- ============================================================
-- 5. BUDGET ALLOCATIONS (per category within a budget)
-- ============================================================
CREATE TABLE budget_allocations (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    budget_id             UUID NOT NULL,
    budget_category_id    UUID NOT NULL,

    allocated_amount      NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0),
    actual_amount         NUMERIC(20,4) NOT NULL DEFAULT 0,
    committed_amount      NUMERIC(20,4) NOT NULL DEFAULT 0,

    available_amount      NUMERIC(20,4)
                          GENERATED ALWAYS AS
                              (allocated_amount - actual_amount - committed_amount) STORED,

    notes                 TEXT,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT budget_allocations_fk_to_budget
        FOREIGN KEY (budget_id) REFERENCES budgets(id) ON DELETE CASCADE,

    CONSTRAINT budget_allocations_fk_to_category
        FOREIGN KEY (budget_category_id) REFERENCES budget_categories(id) ON DELETE RESTRICT,

    CONSTRAINT uq_budget_allocation UNIQUE (budget_id, budget_category_id)
);

CREATE INDEX idx_budget_alloc_budget   ON budget_allocations(budget_id);
CREATE INDEX idx_budget_alloc_category ON budget_allocations(budget_category_id);

CREATE TRIGGER trg_budget_allocations_updated
    BEFORE UPDATE ON budget_allocations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 6. BUDGET ALLOCATION LINES (per GL account within an allocation)
-- ============================================================
CREATE TABLE budget_allocation_lines (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    budget_allocation_id  UUID NOT NULL,
    gl_account_id         UUID NOT NULL,

    amount                NUMERIC(20,4) NOT NULL DEFAULT 0,
    notes                 TEXT,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT budget_allocation_lines_fk_to_allocation
        FOREIGN KEY (budget_allocation_id) REFERENCES budget_allocations(id) ON DELETE CASCADE,

    CONSTRAINT budget_allocation_lines_fk_to_gl
        FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,

    CONSTRAINT uq_budget_allocation_line
        UNIQUE (budget_allocation_id, gl_account_id)
);

CREATE INDEX idx_budget_alloc_lines_alloc ON budget_allocation_lines(budget_allocation_id);
CREATE INDEX idx_budget_alloc_lines_gl    ON budget_allocation_lines(gl_account_id);

CREATE TRIGGER trg_budget_allocation_lines_updated
    BEFORE UPDATE ON budget_allocation_lines
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 7. BUDGET TRANSACTIONS (actuals consumed against an allocation)
-- ============================================================
CREATE TABLE budget_transactions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    budget_allocation_id  UUID NOT NULL,
    transaction_id        UUID,

    amount                NUMERIC(20,4) NOT NULL,
    currency_code         VARCHAR(5) NOT NULL,

    narrative             VARCHAR(255),
    posted_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_reversal           BOOLEAN NOT NULL DEFAULT FALSE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT budget_transactions_fk_to_allocation
        FOREIGN KEY (budget_allocation_id) REFERENCES budget_allocations(id) ON DELETE RESTRICT,

    CONSTRAINT budget_transactions_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT budget_transactions_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT
);

CREATE INDEX idx_budget_txn_allocation ON budget_transactions(budget_allocation_id);
CREATE INDEX idx_budget_txn_txn        ON budget_transactions(transaction_id);
CREATE INDEX idx_budget_txn_posted     ON budget_transactions(posted_at DESC);

-- ============================================================
-- 8. TRIGGER: roll up budget_allocation_lines → budget_allocations.allocated_amount
-- ============================================================
CREATE OR REPLACE FUNCTION update_budget_allocation_from_lines()
RETURNS TRIGGER AS $$
DECLARE
    v_alloc_id UUID;
    v_total    NUMERIC(20,4);
BEGIN
    v_alloc_id := COALESCE(NEW.budget_allocation_id, OLD.budget_allocation_id);

    SELECT COALESCE(SUM(amount), 0)
      INTO v_total
      FROM budget_allocation_lines
     WHERE budget_allocation_id = v_alloc_id;

    UPDATE budget_allocations
       SET allocated_amount = v_total
     WHERE id = v_alloc_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_budget_alloc_lines_rollup
    AFTER INSERT OR UPDATE OR DELETE ON budget_allocation_lines
    FOR EACH ROW EXECUTE FUNCTION update_budget_allocation_from_lines();

-- ============================================================
-- 9. TRIGGER: roll up budget_allocations → budgets.total_budgeted
-- ============================================================
CREATE OR REPLACE FUNCTION update_budget_total()
RETURNS TRIGGER AS $$
DECLARE
    v_budget_id UUID;
    v_budgeted  NUMERIC(20,4);
    v_actual    NUMERIC(20,4);
BEGIN
    v_budget_id := COALESCE(NEW.budget_id, OLD.budget_id);

    SELECT COALESCE(SUM(allocated_amount), 0),
           COALESCE(SUM(actual_amount), 0)
      INTO v_budgeted, v_actual
      FROM budget_allocations
     WHERE budget_id = v_budget_id;

    UPDATE budgets
       SET total_budgeted = v_budgeted,
           total_actual   = v_actual
     WHERE id = v_budget_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_budget_allocations_rollup
    AFTER INSERT OR UPDATE OR DELETE ON budget_allocations
    FOR EACH ROW EXECUTE FUNCTION update_budget_total();

-- ============================================================
-- 10. TRIGGER: roll up budget_transactions → budget_allocations.actual_amount
-- ============================================================
CREATE OR REPLACE FUNCTION update_budget_allocation_actuals()
RETURNS TRIGGER AS $$
DECLARE
    v_alloc_id UUID;
    v_total    NUMERIC(20,4);
BEGIN
    v_alloc_id := COALESCE(NEW.budget_allocation_id, OLD.budget_allocation_id);

    SELECT COALESCE(SUM(
        CASE WHEN is_reversal THEN -amount ELSE amount END
    ), 0)
      INTO v_total
      FROM budget_transactions
     WHERE budget_allocation_id = v_alloc_id;

    UPDATE budget_allocations
       SET actual_amount = v_total
     WHERE id = v_alloc_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_budget_txn_rollup
    AFTER INSERT OR UPDATE OR DELETE ON budget_transactions
    FOR EACH ROW EXECUTE FUNCTION update_budget_allocation_actuals();

-- ============================================================
-- 11. TRIGGER: auto-assign revision_number on budget_revisions
-- ============================================================
CREATE OR REPLACE FUNCTION assign_budget_revision_number()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.revision_number IS NULL OR NEW.revision_number = 0 THEN
        SELECT COALESCE(MAX(revision_number), 0) + 1
          INTO NEW.revision_number
          FROM budget_revisions
         WHERE budget_id = NEW.budget_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_budget_revision_number
    BEFORE INSERT ON budget_revisions
    FOR EACH ROW EXECUTE FUNCTION assign_budget_revision_number();

-- ============================================================
-- 12. TRIGGER: guard approved / closed budgets
-- ============================================================
CREATE OR REPLACE FUNCTION guard_closed_budget()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status_code IN ('CLOSED','ARCHIVED') THEN
        IF NEW.total_budgeted <> OLD.total_budgeted
        OR NEW.currency_code  <> OLD.currency_code THEN
            RAISE EXCEPTION
                'Cannot modify a closed/archived budget (id=%)', OLD.id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_budgets_immutable
    BEFORE UPDATE ON budgets
    FOR EACH ROW EXECUTE FUNCTION guard_closed_budget();

-- ============================================================
-- 13. HELPER: recalculate actuals for a budget from GL
--     Sums signed_amount from general_ledger for the GL accounts
--     in this budget's allocation lines, within the period.
-- ============================================================
CREATE OR REPLACE FUNCTION recalculate_budget_actuals(p_budget_id UUID)
RETURNS NUMERIC AS $$
DECLARE
    v_period RECORD;
    v_alloc  RECORD;
    v_total  NUMERIC(20,4);
BEGIN
    SELECT bp.period_start, bp.period_end
      INTO v_period
      FROM budgets b
      JOIN budget_periods bp ON bp.id = b.budget_period_id
     WHERE b.id = p_budget_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Budget % not found', p_budget_id;
    END IF;

    v_total := 0;

    FOR v_alloc IN
        SELECT ba.id AS allocation_id,
               COALESCE(SUM(gl.signed_amount), 0) AS gl_sum
          FROM budget_allocations ba
          JOIN budget_allocation_lines bal ON bal.budget_allocation_id = ba.id
          LEFT JOIN general_ledger gl
                 ON gl.gl_account_id = bal.gl_account_id
                AND gl.entry_date BETWEEN v_period.period_start AND v_period.period_end
         WHERE ba.budget_id = p_budget_id
         GROUP BY ba.id
    LOOP
        UPDATE budget_allocations
           SET actual_amount = ABS(v_alloc.gl_sum)
         WHERE id = v_alloc.allocation_id;

        v_total := v_total + ABS(v_alloc.gl_sum);
    END LOOP;

    RETURN v_total;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 14. HELPER: check whether a budget allocation has headroom
-- ============================================================
CREATE OR REPLACE FUNCTION budget_has_headroom(
    p_budget_allocation_id UUID,
    p_amount               NUMERIC
)
RETURNS BOOLEAN AS $$
DECLARE
    v_available NUMERIC(20,4);
BEGIN
    SELECT available_amount INTO v_available
      FROM budget_allocations
     WHERE id = p_budget_allocation_id;

    IF v_available IS NULL THEN
        RETURN FALSE;
    END IF;

    RETURN v_available >= p_amount;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- DONE
-- ============================================================