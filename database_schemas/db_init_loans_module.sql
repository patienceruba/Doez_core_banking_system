-- ============================================================
-- DOEZ CBS — Loan Management module
-- Depends on:
--   db_init_institution_module.sql
--   db_load_lookups.sql
--   db_init_currencies_module.sql
--   db_init_client_module.sql
--   db_init_documents_module.sql
--   db_init_accounts_module.sql
--   db_init_transactions_module.sql
--   db_init_gl_module.sql
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_loans_module.sql
-- ============================================================

-- ============================================================
-- 1. LOAN PRODUCTS
-- ============================================================
CREATE TABLE loan_products (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    code                  VARCHAR(30)  NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    currency_code         VARCHAR(5)   NOT NULL,

    interest_method_code  VARCHAR(50)  NOT NULL,
    interest_method_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('LOAN_INTEREST_METHOD') STORED,

    interest_rate         NUMERIC(10,6) NOT NULL CHECK (interest_rate >= 0),
    penalty_rate          NUMERIC(10,6) CHECK (penalty_rate >= 0),

    min_amount            NUMERIC(20,4) NOT NULL CHECK (min_amount > 0),
    max_amount            NUMERIC(20,4) NOT NULL CHECK (max_amount > 0),
    min_term_months       INT NOT NULL CHECK (min_term_months > 0),
    max_term_months       INT NOT NULL CHECK (max_term_months > 0),

    grace_period_months   INT NOT NULL DEFAULT 0 CHECK (grace_period_months >= 0),
    repayment_frequency_code VARCHAR(50) NOT NULL DEFAULT 'MONTHLY',

    requires_collateral   BOOLEAN NOT NULL DEFAULT FALSE,
    requires_guarantor    BOOLEAN NOT NULL DEFAULT FALSE,

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_products_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT loan_products_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT loan_products_fk_to_interest_method
        FOREIGN KEY (interest_method_domain, interest_method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_loan_product_code UNIQUE (institution_id, code),

    CONSTRAINT chk_loan_product_amounts CHECK (max_amount >= min_amount),
    CONSTRAINT chk_loan_product_terms   CHECK (max_term_months >= min_term_months)
);

CREATE INDEX idx_loan_products_inst ON loan_products(institution_id);

CREATE TRIGGER trg_loan_products_updated
    BEFORE UPDATE ON loan_products
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. LOAN APPLICATIONS
-- ============================================================
CREATE TABLE loan_applications (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id        UUID NOT NULL,
    branch_id             UUID,
    client_id             UUID NOT NULL,
    loan_product_id       UUID NOT NULL,

    application_number    VARCHAR(30) NOT NULL,

    requested_amount      NUMERIC(20,4) NOT NULL CHECK (requested_amount > 0),
    requested_term_months INT NOT NULL CHECK (requested_term_months > 0),
    requested_rate        NUMERIC(10,6) CHECK (requested_rate >= 0),
    purpose               TEXT,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('LOAN_APPLICATION_STATUS') STORED,

    submitted_at          TIMESTAMP,
    decided_at            TIMESTAMP,
    created_by            UUID,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_apps_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT loan_apps_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,

    CONSTRAINT loan_apps_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE RESTRICT,

    CONSTRAINT loan_apps_fk_to_product
        FOREIGN KEY (loan_product_id) REFERENCES loan_products(id) ON DELETE RESTRICT,

    CONSTRAINT loan_apps_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT loan_apps_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_loan_application_number UNIQUE (institution_id, application_number)
);

CREATE INDEX idx_loan_apps_inst    ON loan_applications(institution_id);
CREATE INDEX idx_loan_apps_client  ON loan_applications(client_id);
CREATE INDEX idx_loan_apps_product ON loan_applications(loan_product_id);
CREATE INDEX idx_loan_apps_status  ON loan_applications(status_code);

CREATE TRIGGER trg_loan_applications_updated
    BEFORE UPDATE ON loan_applications
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. LOAN APPLICATION DOCUMENTS
-- ============================================================
CREATE TABLE loan_application_documents (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_application_id UUID NOT NULL,
    document_type_id    UUID NOT NULL,
    document_id         UUID,
    file_path           VARCHAR(500),
    is_verified         BOOLEAN NOT NULL DEFAULT FALSE,
    verified_by         UUID,
    verified_at         TIMESTAMP,
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_app_docs_fk_to_application
        FOREIGN KEY (loan_application_id) REFERENCES loan_applications(id) ON DELETE CASCADE,

    CONSTRAINT loan_app_docs_fk_to_type
        FOREIGN KEY (document_type_id) REFERENCES document_types(id) ON DELETE RESTRICT,

    CONSTRAINT loan_app_docs_fk_to_document
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL,

    CONSTRAINT loan_app_docs_fk_to_verifier
        FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_app_docs_app  ON loan_application_documents(loan_application_id);
CREATE INDEX idx_loan_app_docs_type ON loan_application_documents(document_type_id);

-- ============================================================
-- 4. LOAN APPROVALS
-- ============================================================
CREATE TABLE loan_approvals (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_application_id UUID NOT NULL,
    approver_id         UUID NOT NULL,

    step_order          INT NOT NULL DEFAULT 1 CHECK (step_order > 0),

    decision_code       VARCHAR(50) NOT NULL,
    decision_domain     VARCHAR(50)
                        GENERATED ALWAYS AS ('LOAN_APPROVAL_DECISION') STORED,

    comments            TEXT,
    decided_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_approvals_fk_to_application
        FOREIGN KEY (loan_application_id) REFERENCES loan_applications(id) ON DELETE CASCADE,

    CONSTRAINT loan_approvals_fk_to_approver
        FOREIGN KEY (approver_id) REFERENCES users(id) ON DELETE RESTRICT,

    CONSTRAINT loan_approvals_fk_to_decision
        FOREIGN KEY (decision_domain, decision_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_loan_approval_step UNIQUE (loan_application_id, step_order)
);

CREATE INDEX idx_loan_approvals_app ON loan_approvals(loan_application_id);

-- ============================================================
-- 5. LOANS
-- ============================================================
CREATE TABLE loans (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id        UUID NOT NULL,
    branch_id             UUID,
    client_id             UUID NOT NULL,
    loan_product_id       UUID NOT NULL,
    loan_application_id   UUID,
    account_id            UUID NOT NULL,
    disbursement_account_id UUID,

    loan_number           VARCHAR(30) NOT NULL,

    currency_code         VARCHAR(5) NOT NULL,

    principal_amount      NUMERIC(20,4) NOT NULL CHECK (principal_amount > 0),
    interest_rate         NUMERIC(10,6) NOT NULL CHECK (interest_rate >= 0),
    interest_method_code  VARCHAR(50) NOT NULL,
    interest_method_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('LOAN_INTEREST_METHOD') STORED,

    term_months           INT NOT NULL CHECK (term_months > 0),
    repayment_frequency_code VARCHAR(50) NOT NULL DEFAULT 'MONTHLY',

    status_code           VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('LOAN_STATUS') STORED,

    disbursement_date     DATE,
    maturity_date         DATE,

    -- Running totals (kept in sync by triggers)
    total_principal_paid  NUMERIC(20,4) NOT NULL DEFAULT 0,
    total_interest_paid   NUMERIC(20,4) NOT NULL DEFAULT 0,
    total_fees_paid       NUMERIC(20,4) NOT NULL DEFAULT 0,
    total_penalty_paid    NUMERIC(20,4) NOT NULL DEFAULT 0,
    outstanding_principal NUMERIC(20,4) NOT NULL DEFAULT 0,
    outstanding_interest  NUMERIC(20,4) NOT NULL DEFAULT 0,
    days_past_due         INT NOT NULL DEFAULT 0,

    closed_at             TIMESTAMP,
    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loans_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT loans_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,

    CONSTRAINT loans_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE RESTRICT,

    CONSTRAINT loans_fk_to_product
        FOREIGN KEY (loan_product_id) REFERENCES loan_products(id) ON DELETE RESTRICT,

    CONSTRAINT loans_fk_to_application
        FOREIGN KEY (loan_application_id) REFERENCES loan_applications(id) ON DELETE SET NULL,

    CONSTRAINT loans_fk_to_account
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,

    CONSTRAINT loans_fk_to_disbursement_account
        FOREIGN KEY (disbursement_account_id) REFERENCES accounts(id) ON DELETE SET NULL,

    CONSTRAINT loans_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT loans_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT loans_fk_to_interest_method
        FOREIGN KEY (interest_method_domain, interest_method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT loans_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_loan_number UNIQUE (institution_id, loan_number)
);

CREATE INDEX idx_loans_inst       ON loans(institution_id);
CREATE INDEX idx_loans_branch     ON loans(branch_id);
CREATE INDEX idx_loans_client     ON loans(client_id);
CREATE INDEX idx_loans_product    ON loans(loan_product_id);
CREATE INDEX idx_loans_account    ON loans(account_id);
CREATE INDEX idx_loans_status     ON loans(status_code);
CREATE INDEX idx_loans_maturity   ON loans(maturity_date);
CREATE INDEX idx_loans_dpd        ON loans(days_past_due DESC);

CREATE TRIGGER trg_loans_updated
    BEFORE UPDATE ON loans
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 6. LOAN DISBURSEMENTS (may be tranched)
-- ============================================================
CREATE TABLE loan_disbursements (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id                 UUID NOT NULL,
    amount                  NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    disbursed_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    disbursed_by            UUID,
    disbursement_account_id UUID,
    transaction_id          UUID,
    notes                   TEXT,

    CONSTRAINT loan_disbursements_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_disbursements_fk_to_user
        FOREIGN KEY (disbursed_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT loan_disbursements_fk_to_account
        FOREIGN KEY (disbursement_account_id) REFERENCES accounts(id) ON DELETE SET NULL,

    CONSTRAINT loan_disbursements_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_disb_loan ON loan_disbursements(loan_id);

-- ============================================================
-- 7. LOAN PAYMENT SCHEDULES (header)
-- ============================================================
CREATE TABLE loan_payment_schedules (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id           UUID NOT NULL,
    generated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    total_installments INT NOT NULL CHECK (total_installments > 0),
    is_current        BOOLEAN NOT NULL DEFAULT TRUE,
    notes             TEXT,

    CONSTRAINT loan_schedules_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE
);

CREATE INDEX idx_loan_schedules_loan ON loan_payment_schedules(loan_id);
CREATE UNIQUE INDEX uq_loan_current_schedule
    ON loan_payment_schedules(loan_id) WHERE is_current = TRUE;

-- ============================================================
-- 8. LOAN SCHEDULE LINES
-- ============================================================
CREATE TABLE loan_schedule_lines (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_payment_schedule_id UUID NOT NULL,

    installment_number    INT NOT NULL CHECK (installment_number > 0),
    due_date              DATE NOT NULL,

    principal_due         NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (principal_due >= 0),
    interest_due          NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (interest_due >= 0),
    fees_due              NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (fees_due >= 0),

    principal_paid        NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (principal_paid >= 0),
    interest_paid         NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (interest_paid >= 0),
    fees_paid             NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (fees_paid >= 0),
    penalty_paid          NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (penalty_paid >= 0),

    status_code           VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('LOAN_SCHEDULE_LINE_STATUS') STORED,

    paid_at               TIMESTAMP,

    CONSTRAINT loan_sched_lines_fk_to_schedule
        FOREIGN KEY (loan_payment_schedule_id)
        REFERENCES loan_payment_schedules(id) ON DELETE CASCADE,

    CONSTRAINT loan_sched_lines_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_loan_schedule_installment
        UNIQUE (loan_payment_schedule_id, installment_number)
);

CREATE INDEX idx_loan_sched_lines_sched ON loan_schedule_lines(loan_payment_schedule_id);
CREATE INDEX idx_loan_sched_lines_due   ON loan_schedule_lines(due_date);
CREATE INDEX idx_loan_sched_lines_status ON loan_schedule_lines(status_code);

-- ============================================================
-- 9. LOAN REPAYMENTS
-- ============================================================
CREATE TABLE loan_repayments (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id           UUID NOT NULL,
    transaction_id    UUID,

    amount            NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    currency_code     VARCHAR(5) NOT NULL,

    paid_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    value_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    channel_code      VARCHAR(50),

    notes             TEXT,
    created_by        UUID,

    CONSTRAINT loan_repayments_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE RESTRICT,

    CONSTRAINT loan_repayments_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT loan_repayments_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT loan_repayments_fk_to_creator
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_repayments_loan ON loan_repayments(loan_id);
CREATE INDEX idx_loan_repayments_txn  ON loan_repayments(transaction_id);
CREATE INDEX idx_loan_repayments_date ON loan_repayments(paid_at DESC);

-- ============================================================
-- 10. LOAN REPAYMENT ALLOCATIONS
--     Each repayment is split across schedule lines
-- ============================================================
CREATE TABLE loan_repayment_allocations (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_repayment_id      UUID NOT NULL,
    loan_schedule_line_id  UUID NOT NULL,

    principal_paid         NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (principal_paid >= 0),
    interest_paid          NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (interest_paid >= 0),
    fees_paid              NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (fees_paid >= 0),
    penalty_paid           NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (penalty_paid >= 0),

    created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_alloc_fk_to_repayment
        FOREIGN KEY (loan_repayment_id) REFERENCES loan_repayments(id) ON DELETE CASCADE,

    CONSTRAINT loan_alloc_fk_to_schedule_line
        FOREIGN KEY (loan_schedule_line_id) REFERENCES loan_schedule_lines(id) ON DELETE RESTRICT,

    CONSTRAINT uq_loan_repayment_line
        UNIQUE (loan_repayment_id, loan_schedule_line_id)
);

CREATE INDEX idx_loan_alloc_repay  ON loan_repayment_allocations(loan_repayment_id);
CREATE INDEX idx_loan_alloc_line   ON loan_repayment_allocations(loan_schedule_line_id);

-- ============================================================
-- 10A. CLIENT-AUTHORIZED AUTOMATIC LOAN REPAYMENT MANDATES
-- ============================================================
CREATE TABLE loan_auto_repayment_mandates (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,
    client_id             UUID NOT NULL,
    currency_code         VARCHAR(5) NOT NULL,
    funding_account_id    UUID NOT NULL,
    status_code           VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                          CHECK (status_code IN ('ACTIVE', 'REVOKED')),
    consent_reference     VARCHAR(200) NOT NULL,
    authorized_by         UUID,
    authorized_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_by            UUID,
    revoked_at            TIMESTAMP,
    created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_loan_auto_repayment_mandate_client_currency
        UNIQUE (institution_id, client_id, currency_code)
);

CREATE INDEX idx_auto_repayment_mandate_account
    ON loan_auto_repayment_mandates(funding_account_id, status_code);

CREATE TABLE loan_auto_repayment_mandate_events (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mandate_id            UUID NOT NULL,
    action_code           VARCHAR(20) NOT NULL,
    funding_account_id    UUID,
    consent_reference     VARCHAR(200),
    reason                TEXT,
    performed_by          UUID,
    created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT loan_auto_repayment_event_fk_mandate
        FOREIGN KEY (mandate_id) REFERENCES loan_auto_repayment_mandates(id) ON DELETE CASCADE
);

CREATE INDEX idx_auto_repayment_mandate_events
    ON loan_auto_repayment_mandate_events(mandate_id, created_at);

-- ============================================================
-- 11. LOAN FEES (per loan, snapshot from fee_types)
-- ============================================================
CREATE TABLE loan_fees (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id         UUID NOT NULL,

    -- FK added when fees module lands: REFERENCES fee_types(id)
    fee_type_id     UUID NOT NULL,
    fee_code        VARCHAR(50) NOT NULL,
    fee_name        VARCHAR(100) NOT NULL,

    amount          NUMERIC(20,4) NOT NULL CHECK (amount >= 0),
    currency_code   VARCHAR(5) NOT NULL,
    charged_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_waived       BOOLEAN NOT NULL DEFAULT FALSE,
    waived_at       TIMESTAMP,
    waived_by       UUID,
    waived_reason   TEXT,
    transaction_id  UUID,

    CONSTRAINT loan_fees_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_fees_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT loan_fees_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT loan_fees_fk_to_waiver
        FOREIGN KEY (waived_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_fees_loan     ON loan_fees(loan_id);
CREATE INDEX idx_loan_fees_type     ON loan_fees(fee_type_id);

-- ============================================================
-- 12. LOAN INTEREST (rate history)
-- ============================================================
CREATE TABLE loan_interest (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id        UUID NOT NULL,

    rate           NUMERIC(10,6) NOT NULL CHECK (rate >= 0),
    method_code    VARCHAR(50) NOT NULL,
    method_domain  VARCHAR(50)
                   GENERATED ALWAYS AS ('LOAN_INTEREST_METHOD') STORED,

    effective_date DATE NOT NULL,
    reason         TEXT,
    created_by     UUID,
    created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_interest_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_interest_fk_to_method
        FOREIGN KEY (method_domain, method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT loan_interest_fk_to_user
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_loan_interest_effective UNIQUE (loan_id, effective_date)
);

CREATE INDEX idx_loan_interest_loan ON loan_interest(loan_id);

-- ============================================================
-- 13. LOAN INTEREST ACCRUALS
--     Daily/monthly accrued interest per loan
-- ============================================================
CREATE TABLE loan_interest_accruals (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id           UUID NOT NULL,

    accrual_date      DATE NOT NULL,
    principal_base    NUMERIC(20,4) NOT NULL CHECK (principal_base >= 0),
    rate              NUMERIC(10,6) NOT NULL CHECK (rate >= 0),
    amount            NUMERIC(20,4) NOT NULL CHECK (amount >= 0),

    is_posted         BOOLEAN NOT NULL DEFAULT FALSE,
    journal_entry_id  UUID,

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_accruals_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_accruals_fk_to_journal
        FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE SET NULL,

    CONSTRAINT uq_loan_accrual_date UNIQUE (loan_id, accrual_date)
);

CREATE INDEX idx_loan_accruals_loan ON loan_interest_accruals(loan_id);
CREATE INDEX idx_loan_accruals_date ON loan_interest_accruals(accrual_date DESC);

-- ============================================================
-- 14. LOAN RESCHEDULES (schedule regeneration events)
-- ============================================================
CREATE TABLE loan_reschedules (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id             UUID NOT NULL,
    old_schedule_id     UUID,
    new_schedule_id     UUID,

    reason              TEXT NOT NULL,
    approved_by         UUID,
    rescheduled_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_reschedules_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_reschedules_fk_to_old
        FOREIGN KEY (old_schedule_id) REFERENCES loan_payment_schedules(id) ON DELETE SET NULL,

    CONSTRAINT loan_reschedules_fk_to_new
        FOREIGN KEY (new_schedule_id) REFERENCES loan_payment_schedules(id) ON DELETE SET NULL,

    CONSTRAINT loan_reschedules_fk_to_user
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_reschedules_loan ON loan_reschedules(loan_id);

-- ============================================================
-- 15. LOAN RESTRUCTURES
-- ============================================================
CREATE TABLE loan_restructures (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id            UUID NOT NULL,

    restructure_type_code VARCHAR(50) NOT NULL,
    restructure_type_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('LOAN_RESTRUCTURE_TYPE') STORED,

    reason             TEXT NOT NULL,

    old_rate           NUMERIC(10,6),
    new_rate           NUMERIC(10,6),
    old_term_months    INT,
    new_term_months    INT,
    capitalized_interest NUMERIC(20,4) DEFAULT 0,

    approved_by        UUID,
    restructured_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_restructures_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_restructures_fk_to_type
        FOREIGN KEY (restructure_type_domain, restructure_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT loan_restructures_fk_to_user
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_restructures_loan ON loan_restructures(loan_id);

-- ============================================================
-- 16. LOAN SETTLEMENTS (early payoff)
-- ============================================================
CREATE TABLE loan_settlements (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id           UUID NOT NULL,
    settlement_date   DATE NOT NULL DEFAULT CURRENT_DATE,
    settlement_amount NUMERIC(20,4) NOT NULL CHECK (settlement_amount > 0),
    outstanding_at_settlement NUMERIC(20,4) NOT NULL CHECK (outstanding_at_settlement >= 0),
    penalty_amount    NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (penalty_amount >= 0),
    waived_amount     NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (waived_amount >= 0),
    settled_by        UUID,
    transaction_id    UUID,
    notes             TEXT,
    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_settlements_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_settlements_fk_to_user
        FOREIGN KEY (settled_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT loan_settlements_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT uq_loan_settlement UNIQUE (loan_id)
);

CREATE INDEX idx_loan_settlements_loan ON loan_settlements(loan_id);

-- ============================================================
-- 17. LOAN WRITE-OFFS
-- ============================================================
CREATE TABLE loan_write_offs (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id           UUID NOT NULL,
    amount            NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    reason            TEXT NOT NULL,
    approved_by       UUID,
    written_off_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_write_offs_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE RESTRICT,

    CONSTRAINT loan_write_offs_fk_to_user
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_write_offs_loan ON loan_write_offs(loan_id);

-- ============================================================
-- 18. LOAN WRITE-OFF RECOVERIES
-- ============================================================
CREATE TABLE loan_write_off_recoveries (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_write_off_id UUID NOT NULL,
    amount            NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    recovered_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    recovered_by      UUID,
    transaction_id    UUID,
    notes             TEXT,

    CONSTRAINT loan_wo_recoveries_fk_to_write_off
        FOREIGN KEY (loan_write_off_id) REFERENCES loan_write_offs(id) ON DELETE CASCADE,

    CONSTRAINT loan_wo_recoveries_fk_to_user
        FOREIGN KEY (recovered_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT loan_wo_recoveries_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_wo_rec_write_off ON loan_write_off_recoveries(loan_write_off_id);

-- ============================================================
-- 19. LOAN PENALTIES
-- ============================================================
CREATE TABLE loan_penalties (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id               UUID NOT NULL,
    loan_schedule_line_id UUID,

    amount                NUMERIC(20,4) NOT NULL CHECK (amount > 0),
    reason                VARCHAR(255) NOT NULL,
    applied_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_waived             BOOLEAN NOT NULL DEFAULT FALSE,
    waived_at             TIMESTAMP,
    waived_by             UUID,
    transaction_id        UUID,

    CONSTRAINT loan_penalties_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_penalties_fk_to_schedule_line
        FOREIGN KEY (loan_schedule_line_id) REFERENCES loan_schedule_lines(id) ON DELETE SET NULL,

    CONSTRAINT loan_penalties_fk_to_waiver
        FOREIGN KEY (waived_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT loan_penalties_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_penalties_loan ON loan_penalties(loan_id);
CREATE INDEX idx_loan_penalties_line ON loan_penalties(loan_schedule_line_id);

-- ============================================================
-- 20. LOAN GUARANTORS
-- ============================================================
CREATE TABLE loan_guarantors (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id           UUID NOT NULL,
    client_id         UUID NOT NULL,
    guaranteed_amount NUMERIC(20,4) NOT NULL CHECK (guaranteed_amount > 0),
    relationship_code VARCHAR(50),
    notes             TEXT,
    added_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_guarantors_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_guarantors_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE RESTRICT,

    CONSTRAINT uq_loan_guarantor UNIQUE (loan_id, client_id)
);

CREATE INDEX idx_loan_guarantors_loan   ON loan_guarantors(loan_id);
CREATE INDEX idx_loan_guarantors_client ON loan_guarantors(client_id);

-- ============================================================
-- 21. LOAN COLLATERALS
-- ============================================================
CREATE TABLE loan_collaterals (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_id            UUID NOT NULL,

    collateral_type_code VARCHAR(50) NOT NULL,
    collateral_type_domain VARCHAR(50)
                        GENERATED ALWAYS AS ('LOAN_COLLATERAL_TYPE') STORED,

    description        TEXT NOT NULL,
    estimated_value    NUMERIC(20,4) CHECK (estimated_value >= 0),
    currency_code      VARCHAR(5),

    location           VARCHAR(255),
    document_id        UUID,
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    released_at        TIMESTAMP,

    created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT loan_collaterals_fk_to_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,

    CONSTRAINT loan_collaterals_fk_to_type
        FOREIGN KEY (collateral_type_domain, collateral_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT loan_collaterals_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT loan_collaterals_fk_to_document
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL
);

CREATE INDEX idx_loan_collaterals_loan ON loan_collaterals(loan_id);
CREATE INDEX idx_loan_collaterals_type ON loan_collaterals(collateral_type_code);

CREATE TRIGGER trg_loan_collaterals_updated
    BEFORE UPDATE ON loan_collaterals
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 22. TRIGGER: update schedule line paid amounts from allocations
-- ============================================================
CREATE OR REPLACE FUNCTION update_schedule_line_from_allocation()
RETURNS TRIGGER AS $$
DECLARE
    v_line_id UUID;
    v_total_principal NUMERIC(20,4);
    v_total_interest  NUMERIC(20,4);
    v_total_fees      NUMERIC(20,4);
    v_total_penalty   NUMERIC(20,4);
    v_principal_due   NUMERIC(20,4);
    v_interest_due    NUMERIC(20,4);
    v_fees_due        NUMERIC(20,4);
BEGIN
    v_line_id := COALESCE(NEW.loan_schedule_line_id, OLD.loan_schedule_line_id);

    SELECT COALESCE(SUM(principal_paid),0),
           COALESCE(SUM(interest_paid),0),
           COALESCE(SUM(fees_paid),0),
           COALESCE(SUM(penalty_paid),0)
      INTO v_total_principal, v_total_interest, v_total_fees, v_total_penalty
      FROM loan_repayment_allocations
     WHERE loan_schedule_line_id = v_line_id;

    SELECT principal_due, interest_due, fees_due
      INTO v_principal_due, v_interest_due, v_fees_due
      FROM loan_schedule_lines
     WHERE id = v_line_id;

    UPDATE loan_schedule_lines
       SET principal_paid = v_total_principal,
           interest_paid  = v_total_interest,
           fees_paid      = v_total_fees,
           penalty_paid   = v_total_penalty,
           status_code    = CASE
               WHEN v_total_principal >= v_principal_due
                AND v_total_interest  >= v_interest_due
                AND v_total_fees      >= v_fees_due
                 THEN 'PAID'
               WHEN v_total_principal = 0
                AND v_total_interest  = 0
                AND v_total_fees      = 0
                 THEN 'PENDING'
               ELSE 'PARTIALLY_PAID'
           END,
           paid_at = CASE
               WHEN v_total_principal >= v_principal_due
                AND v_total_interest  >= v_interest_due
                AND v_total_fees      >= v_fees_due
                 THEN CURRENT_TIMESTAMP
               ELSE NULL
           END
     WHERE id = v_line_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_schedule_line_from_allocation
    AFTER INSERT OR UPDATE OR DELETE ON loan_repayment_allocations
    FOR EACH ROW EXECUTE FUNCTION update_schedule_line_from_allocation();

-- ============================================================
-- 23. TRIGGER: update loan totals from repayment allocations
-- ============================================================
CREATE OR REPLACE FUNCTION update_loan_totals_from_allocation()
RETURNS TRIGGER AS $$
DECLARE
    v_loan_id  UUID;
    v_p        NUMERIC(20,4);
    v_i        NUMERIC(20,4);
    v_f        NUMERIC(20,4);
    v_pen      NUMERIC(20,4);
BEGIN
    SELECT loan_id INTO v_loan_id
      FROM loan_repayments
     WHERE id = COALESCE(NEW.loan_repayment_id, OLD.loan_repayment_id);

    SELECT COALESCE(SUM(a.principal_paid),0),
           COALESCE(SUM(a.interest_paid),0),
           COALESCE(SUM(a.fees_paid),0),
           COALESCE(SUM(a.penalty_paid),0)
      INTO v_p, v_i, v_f, v_pen
      FROM loan_repayment_allocations a
      JOIN loan_repayments r ON r.id = a.loan_repayment_id
     WHERE r.loan_id = v_loan_id;

    UPDATE loans
       SET total_principal_paid = v_p,
           total_interest_paid  = v_i,
           total_fees_paid      = v_f,
           total_penalty_paid   = v_pen,
           outstanding_principal = principal_amount - v_p
     WHERE id = v_loan_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_loan_totals_from_allocation
    AFTER INSERT OR UPDATE OR DELETE ON loan_repayment_allocations
    FOR EACH ROW EXECUTE FUNCTION update_loan_totals_from_allocation();

-- ============================================================
-- 24. HELPER: generate flat schedule (equal principal + interest)
--     Real production would use more sophisticated methods.
-- ============================================================
CREATE OR REPLACE FUNCTION generate_flat_schedule(
    p_loan_id        UUID,
    p_installments   INT
)
RETURNS UUID AS $$
DECLARE
    v_loan          RECORD;
    v_schedule_id   UUID;
    v_principal_per NUMERIC(20,4);
    v_interest_total NUMERIC(20,4);
    v_interest_per  NUMERIC(20,4);
    v_i             INT;
    v_due           DATE;
BEGIN
    SELECT * INTO v_loan FROM loans WHERE id = p_loan_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Loan % not found', p_loan_id;
    END IF;

    -- Mark previous schedules non-current
    UPDATE loan_payment_schedules
       SET is_current = FALSE
     WHERE loan_id = p_loan_id AND is_current = TRUE;

    INSERT INTO loan_payment_schedules (loan_id, total_installments, is_current)
    VALUES (p_loan_id, p_installments, TRUE)
    RETURNING id INTO v_schedule_id;

    v_principal_per  := ROUND(v_loan.principal_amount / p_installments, 4);
    v_interest_total := ROUND(v_loan.principal_amount * v_loan.interest_rate
                              * (v_loan.term_months / 12.0), 4);
    v_interest_per   := ROUND(v_interest_total / p_installments, 4);
    v_due            := v_loan.disbursement_date;

    FOR v_i IN 1..p_installments LOOP
        v_due := v_due + INTERVAL '1 month';

        INSERT INTO loan_schedule_lines
            (loan_payment_schedule_id, installment_number, due_date,
             principal_due, interest_due)
        VALUES
            (v_schedule_id, v_i, v_due::DATE,
             CASE WHEN v_i = p_installments
                  THEN v_loan.principal_amount - v_principal_per * (p_installments - 1)
                  ELSE v_principal_per END,
             CASE WHEN v_i = p_installments
                  THEN v_interest_total - v_interest_per * (p_installments - 1)
                  ELSE v_interest_per END);
    END LOOP;

    RETURN v_schedule_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 25. HELPER: allocate a repayment to schedule lines (FIFO)
--     Returns the repayment id.
-- ============================================================
CREATE OR REPLACE FUNCTION allocate_repayment_fifo(
    p_loan_repayment_id UUID
)
RETURNS VOID AS $$
DECLARE
    v_loan_id  UUID;
    v_remaining NUMERIC(20,4);
    v_line     RECORD;
    v_apply_p  NUMERIC(20,4);
    v_apply_i  NUMERIC(20,4);
    v_apply_f  NUMERIC(20,4);
    v_apply_pen NUMERIC(20,4);
BEGIN
    SELECT loan_id, amount INTO v_loan_id, v_remaining
      FROM loan_repayments WHERE id = p_loan_repayment_id;

    -- Allocate penalties → fees → interest → principal, oldest due first
    FOR v_line IN
        SELECT lsl.*
          FROM loan_schedule_lines lsl
          JOIN loan_payment_schedules lps ON lps.id = lsl.loan_payment_schedule_id
         WHERE lps.loan_id = v_loan_id
           AND lps.is_current = TRUE
           AND lsl.status_code <> 'PAID'
         ORDER BY lsl.due_date, lsl.installment_number
    LOOP
        EXIT WHEN v_remaining <= 0;

        v_apply_pen := LEAST(v_remaining,
            GREATEST(0, (SELECT COALESCE(SUM(amount),0) FROM loan_penalties
                          WHERE loan_schedule_line_id = v_line.id AND NOT is_waived)
                        - v_line.penalty_paid));
        v_remaining := v_remaining - v_apply_pen;

        v_apply_f := LEAST(v_remaining, v_line.fees_due - v_line.fees_paid);
        v_remaining := v_remaining - v_apply_f;

        v_apply_i := LEAST(v_remaining, v_line.interest_due - v_line.interest_paid);
        v_remaining := v_remaining - v_apply_i;

        v_apply_p := LEAST(v_remaining, v_line.principal_due - v_line.principal_paid);
        v_remaining := v_remaining - v_apply_p;

        IF v_apply_pen + v_apply_f + v_apply_i + v_apply_p > 0 THEN
            INSERT INTO loan_repayment_allocations
                (loan_repayment_id, loan_schedule_line_id,
                 principal_paid, interest_paid, fees_paid, penalty_paid)
            VALUES
                (p_loan_repayment_id, v_line.id,
                 v_apply_p, v_apply_i, v_apply_f, v_apply_pen);
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- DONE
-- ============================================================