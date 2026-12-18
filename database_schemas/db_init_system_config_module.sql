-- ============================================================
-- DOEZ CBS — System Configuration module
-- Depends on:
--   db_init_institution_module.sql  (institutions, branches, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (SEQUENCE_SCOPE, REFERENCE_CATEGORY,
--                                    CONFIG_VALUE_TYPE, DAY_OF_WEEK,
--                                    BUSINESS_DATE_STATUS,
--                                    HOLIDAY_TYPE)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_system_config_module.sql
-- ============================================================

-- ============================================================
-- 1. SEQUENCES
--    Atomic number generators (account numbers, loan numbers, etc.)
--    Supports prefix + suffix + optional year/month segment.
-- ============================================================
CREATE TABLE sequences (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID,               -- NULL = global sequence

    code                  VARCHAR(50) NOT NULL,     -- machine name, e.g. 'ACCOUNT_NUMBER'
    name                  VARCHAR(150) NOT NULL,    -- human label
    description           TEXT,

    scope_code            VARCHAR(50) NOT NULL DEFAULT 'GLOBAL',
    scope_domain          VARCHAR(50)
                          GENERATED ALWAYS AS ('SEQUENCE_SCOPE') STORED,

    prefix                VARCHAR(20) NOT NULL DEFAULT '',
    suffix                VARCHAR(20) NOT NULL DEFAULT '',

    -- Format: {INSTITUTION NUMBER}{prefix}{year?}{month?}{day?}{padded_seq}{suffix}
    include_year          BOOLEAN NOT NULL DEFAULT FALSE,
    include_month         BOOLEAN NOT NULL DEFAULT FALSE,
    include_day           BOOLEAN NOT NULL DEFAULT FALSE,

    current_value         BIGINT NOT NULL DEFAULT 0 CHECK (current_value >= 0),
    increment_by          INT NOT NULL DEFAULT 1 CHECK (increment_by > 0),
    padding_length        INT NOT NULL DEFAULT 6 CHECK (padding_length BETWEEN 1 AND 20),
    reset_period_code     VARCHAR(50) NOT NULL DEFAULT 'NEVER',
                          -- NEVER, ANNUAL, MONTHLY, DAILY

    last_reset_at         TIMESTAMP,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT sequences_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT sequences_fk_to_scope
        FOREIGN KEY (scope_domain, scope_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

-- Unique code per institution (NULL institution = global)
CREATE UNIQUE INDEX uq_sequence_code_global
    ON sequences(code) WHERE institution_id IS NULL;
CREATE UNIQUE INDEX uq_sequence_code_per_inst
    ON sequences(institution_id, code) WHERE institution_id IS NOT NULL;

CREATE INDEX idx_sequences_inst ON sequences(institution_id);

CREATE TRIGGER trg_sequences_updated
    BEFORE UPDATE ON sequences
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. REFERENCE DATA
--    General-purpose reference values that don't fit the
--    lookup_values pattern (e.g. country codes, region codes,
--    currency symbols, bank codes).
-- ============================================================
CREATE TABLE reference_data (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID,               -- NULL = global

    category_code         VARCHAR(50) NOT NULL,
    category_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('REFERENCE_CATEGORY') STORED,

    code                  VARCHAR(50) NOT NULL,
    value                 VARCHAR(255) NOT NULL,
    description           TEXT,

    parent_id             UUID,               -- hierarchical values

    sort_order            INT NOT NULL DEFAULT 0,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    -- Rich metadata for advanced cases
    metadata              JSONB,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT reference_data_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT reference_data_fk_to_category
        FOREIGN KEY (category_domain, category_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT reference_data_fk_to_parent
        FOREIGN KEY (parent_id) REFERENCES reference_data(id) ON DELETE RESTRICT,

    CONSTRAINT chk_reference_data_no_self
        CHECK (parent_id IS NULL OR parent_id <> id)
);

-- Unique code per (institution, category)
CREATE UNIQUE INDEX uq_reference_data_global
    ON reference_data(category_code, code)
    WHERE institution_id IS NULL;
CREATE UNIQUE INDEX uq_reference_data_per_inst
    ON reference_data(institution_id, category_code, code)
    WHERE institution_id IS NOT NULL;

CREATE INDEX idx_reference_data_inst     ON reference_data(institution_id);
CREATE INDEX idx_reference_data_category ON reference_data(category_code);
CREATE INDEX idx_reference_data_parent   ON reference_data(parent_id);

CREATE TRIGGER trg_reference_data_updated
    BEFORE UPDATE ON reference_data
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. SYSTEM PARAMETERS (global key/value)
--    Sensitive or global settings that apply across all institutions.
-- ============================================================
CREATE TABLE system_parameters (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    key                   VARCHAR(100) NOT NULL UNIQUE,
    value                 TEXT,
    description           TEXT,

    value_type_code       VARCHAR(50) NOT NULL DEFAULT 'STRING',
    value_type_domain     VARCHAR(50)
                          GENERATED ALWAYS AS ('CONFIG_VALUE_TYPE') STORED,

    -- Optional validation
    allowed_values        JSONB,              -- for SELECT / LIST types
    validation_regex      VARCHAR(500),
    min_value             NUMERIC(20,4),
    max_value             NUMERIC(20,4),

    is_encrypted          BOOLEAN NOT NULL DEFAULT FALSE,
    is_editable           BOOLEAN NOT NULL DEFAULT TRUE,
    is_public             BOOLEAN NOT NULL DEFAULT FALSE,   -- exposed to app frontend?

    category              VARCHAR(50),        -- grouping for admin UI

    updated_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT system_parameters_fk_to_type
        FOREIGN KEY (value_type_domain, value_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT system_parameters_fk_to_updater
        FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_system_parameters_category ON system_parameters(category);

CREATE TRIGGER trg_system_parameters_updated
    BEFORE UPDATE ON system_parameters
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. SYSTEM SETTINGS (per-institution key/value)
-- ============================================================
CREATE TABLE system_settings (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    key                   VARCHAR(100) NOT NULL,
    value                 TEXT,
    description           TEXT,

    value_type_code       VARCHAR(50) NOT NULL DEFAULT 'STRING',
    value_type_domain     VARCHAR(50)
                          GENERATED ALWAYS AS ('CONFIG_VALUE_TYPE') STORED,

    allowed_values        JSONB,
    validation_regex      VARCHAR(500),
    min_value             NUMERIC(20,4),
    max_value             NUMERIC(20,4),

    is_encrypted          BOOLEAN NOT NULL DEFAULT FALSE,
    is_editable           BOOLEAN NOT NULL DEFAULT TRUE,
    is_public             BOOLEAN NOT NULL DEFAULT FALSE,

    category              VARCHAR(50),

    updated_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT system_settings_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT system_settings_fk_to_type
        FOREIGN KEY (value_type_domain, value_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT system_settings_fk_to_updater
        FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_system_setting UNIQUE (institution_id, key)
);

CREATE INDEX idx_system_settings_inst     ON system_settings(institution_id);
CREATE INDEX idx_system_settings_category ON system_settings(category);

CREATE TRIGGER trg_system_settings_updated
    BEFORE UPDATE ON system_settings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 5. HOLIDAYS (per-institution)
-- ============================================================
CREATE TABLE holidays (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    holiday_date          DATE NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    holiday_type_code     VARCHAR(50) NOT NULL DEFAULT 'PUBLIC',
    holiday_type_domain   VARCHAR(50)
                          GENERATED ALWAYS AS ('HOLIDAY_TYPE') STORED,

    -- If TRUE, no operations at all; if FALSE, non-cash only
    is_full_closure       BOOLEAN NOT NULL DEFAULT TRUE,
    is_recurring          BOOLEAN NOT NULL DEFAULT FALSE,  -- e.g. New Year's Day

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT holidays_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT holidays_fk_to_type
        FOREIGN KEY (holiday_type_domain, holiday_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT holidays_fk_to_creator
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_holiday UNIQUE (institution_id, holiday_date, name)
);

CREATE INDEX idx_holidays_inst ON holidays(institution_id);
CREATE INDEX idx_holidays_date ON holidays(holiday_date);

CREATE TRIGGER trg_holidays_updated
    BEFORE UPDATE ON holidays
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 6. WORKING DAYS (per-institution day-of-week config)
-- ============================================================
CREATE TABLE working_days (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    day_of_week_code      VARCHAR(50) NOT NULL,
    day_of_week_domain    VARCHAR(50)
                          GENERATED ALWAYS AS ('DAY_OF_WEEK') STORED,

    day_of_week_number    INT NOT NULL CHECK (day_of_week_number BETWEEN 0 AND 6),
                          -- 0=Sunday, 6=Saturday (PostgreSQL DOW)

    is_working            BOOLEAN NOT NULL DEFAULT TRUE,
    opening_time          TIME,
    closing_time          TIME,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT working_days_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT working_days_fk_to_day
        FOREIGN KEY (day_of_week_domain, day_of_week_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_working_day UNIQUE (institution_id, day_of_week_number),

    CONSTRAINT chk_working_day_times
        CHECK (closing_time IS NULL OR opening_time IS NULL
            OR closing_time > opening_time)
);

CREATE INDEX idx_working_days_inst ON working_days(institution_id);
CREATE INDEX idx_working_days_day  ON working_days(day_of_week_number);

CREATE TRIGGER trg_working_days_updated
    BEFORE UPDATE ON working_days
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 7. BUSINESS DATES
--    Tracks the "current business date" per institution / branch.
--    This is what drives EOD / BOD processing.
-- ============================================================
CREATE TABLE business_dates (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,
    branch_id             UUID,               -- NULL = institution-level

    current_date          DATE NOT NULL,
    previous_date         DATE,               -- last business date before current

    status_code           VARCHAR(50) NOT NULL DEFAULT 'OPEN',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('BUSINESS_DATE_STATUS') STORED,

    opened_at             TIMESTAMP,
    opened_by             UUID,
    closed_at             TIMESTAMP,
    closed_by             UUID,

    eod_started_at        TIMESTAMP,
    eod_completed_at      TIMESTAMP,
    eod_run_by            UUID,

    notes                 TEXT,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT business_dates_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT business_dates_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,

    CONSTRAINT business_dates_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT business_dates_fk_to_opener
        FOREIGN KEY (opened_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT business_dates_fk_to_closer
        FOREIGN KEY (closed_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT business_dates_fk_to_eod_runner
        FOREIGN KEY (eod_run_by) REFERENCES users(id) ON DELETE SET NULL
);

-- One business-date row per (institution, branch) — NULL branch means institution-wide
CREATE UNIQUE INDEX uq_business_date_inst
    ON business_dates(institution_id)
    WHERE branch_id IS NULL;
CREATE UNIQUE INDEX uq_business_date_branch
    ON business_dates(institution_id, branch_id)
    WHERE branch_id IS NOT NULL;

CREATE INDEX idx_business_dates_inst   ON business_dates(institution_id);
CREATE INDEX idx_business_dates_branch ON business_dates(branch_id);
CREATE INDEX idx_business_dates_status ON business_dates(status_code);

CREATE TRIGGER trg_business_dates_updated
    BEFORE UPDATE ON business_dates
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 8. HELPER: get the next value from a sequence
--    Atomically increments and returns the formatted number.
-- ============================================================
CREATE OR REPLACE FUNCTION next_sequence_value(
    p_institution_id UUID,
    p_code           VARCHAR
)
RETURNS VARCHAR AS $$
DECLARE
    v_seq       RECORD;
    v_new_value BIGINT;
    v_inst_num  TEXT := '';
    v_year      TEXT := '';
    v_month     TEXT := '';
    v_day       TEXT := '';
    v_padded    TEXT;
    v_result    TEXT;
BEGIN
    -- Lock the row for atomic update
    SELECT * INTO v_seq
      FROM sequences
     WHERE code = p_code
       AND is_active = TRUE
       AND (institution_id = p_institution_id OR institution_id IS NULL)
     ORDER BY institution_id NULLS LAST
     LIMIT 1
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sequence % not found for institution %',
            p_code, p_institution_id;
    END IF;

    -- Retrieve institution code/number if applicable
    IF p_institution_id IS NOT NULL THEN
        SELECT COALESCE(code, '') INTO v_inst_num FROM institutions WHERE id = p_institution_id;
    ELSIF v_seq.institution_id IS NOT NULL THEN
        SELECT COALESCE(code, '') INTO v_inst_num FROM institutions WHERE id = v_seq.institution_id;
    END IF;
    IF v_inst_num IS NULL THEN
        v_inst_num := '';
    END IF;

    -- Reset logic
    IF v_seq.reset_period_code = 'ANNUAL'
       AND (v_seq.last_reset_at IS NULL
            OR EXTRACT(YEAR FROM v_seq.last_reset_at)
               <> EXTRACT(YEAR FROM CURRENT_DATE)) THEN
        v_new_value := v_seq.increment_by;
        UPDATE sequences
           SET current_value = v_new_value,
               last_reset_at = CURRENT_TIMESTAMP
         WHERE id = v_seq.id;
    ELSIF v_seq.reset_period_code = 'MONTHLY'
       AND (v_seq.last_reset_at IS NULL
            OR date_trunc('month', v_seq.last_reset_at)
               <> date_trunc('month', CURRENT_DATE)) THEN
        v_new_value := v_seq.increment_by;
        UPDATE sequences
           SET current_value = v_new_value,
               last_reset_at = CURRENT_TIMESTAMP
         WHERE id = v_seq.id;
    ELSIF v_seq.reset_period_code = 'DAILY'
       AND (v_seq.last_reset_at IS NULL
            OR v_seq.last_reset_at::DATE <> CURRENT_DATE) THEN
        v_new_value := v_seq.increment_by;
        UPDATE sequences
           SET current_value = v_new_value,
               last_reset_at = CURRENT_TIMESTAMP
         WHERE id = v_seq.id;
    ELSE
        v_new_value := v_seq.current_value + v_seq.increment_by;
        UPDATE sequences
           SET current_value = v_new_value
         WHERE id = v_seq.id;
    END IF;

    -- Build formatted number
    IF v_seq.include_year  THEN v_year  := TO_CHAR(CURRENT_DATE, 'YYYY'); END IF;
    IF v_seq.include_month THEN v_month := TO_CHAR(CURRENT_DATE, 'MM');   END IF;
    IF v_seq.include_day   THEN v_day   := TO_CHAR(CURRENT_DATE, 'DD');   END IF;

    v_padded := LPAD(v_new_value::TEXT, v_seq.padding_length, '0');

    v_result := v_inst_num || v_seq.prefix || v_year || v_month || v_day || v_padded || v_seq.suffix;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 9. HELPER: is a given date a business day for an institution?
-- ============================================================
CREATE OR REPLACE FUNCTION is_business_day(
    p_institution_id UUID,
    p_date           DATE
)
RETURNS BOOLEAN AS $$
DECLARE
    v_dow            INT;
    v_is_working     BOOLEAN;
    v_is_holiday     BOOLEAN;
BEGIN
    v_dow := EXTRACT(DOW FROM p_date)::INT;

    -- Check working_days config
    SELECT is_working INTO v_is_working
      FROM working_days
     WHERE institution_id = p_institution_id
       AND day_of_week_number = v_dow;

    -- If no config, default to Mon–Fri
    IF v_is_working IS NULL THEN
        v_is_working := v_dow BETWEEN 1 AND 5;
    END IF;

    IF NOT v_is_working THEN
        RETURN FALSE;
    END IF;

    -- Check holidays
    SELECT EXISTS (
        SELECT 1 FROM holidays
         WHERE institution_id = p_institution_id
           AND holiday_date   = p_date
           AND is_full_closure = TRUE
    ) INTO v_is_holiday;

    RETURN NOT v_is_holiday;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 10. HELPER: get the next business day on or after a date
-- ============================================================
CREATE OR REPLACE FUNCTION next_business_day(
    p_institution_id UUID,
    p_from_date      DATE DEFAULT CURRENT_DATE
)
RETURNS DATE AS $$
DECLARE
    v_date DATE := p_from_date;
    v_i    INT := 0;
BEGIN
    WHILE v_i < 366 LOOP
        IF is_business_day(p_institution_id, v_date) THEN
            RETURN v_date;
        END IF;
        v_date := v_date + INTERVAL '1 day';
        v_i := v_i + 1;
    END LOOP;

    RAISE EXCEPTION 'No business day found within 366 days from %', p_from_date;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 11. HELPER: add N business days to a date
-- ============================================================
CREATE OR REPLACE FUNCTION add_business_days(
    p_institution_id UUID,
    p_from_date      DATE,
    p_days           INT
)
RETURNS DATE AS $$
DECLARE
    v_date    DATE := p_from_date;
    v_remaining INT := ABS(p_days);
    v_step    INT := CASE WHEN p_days >= 0 THEN 1 ELSE -1 END;
BEGIN
    -- If starting on a business day, count from the next one
    IF NOT is_business_day(p_institution_id, v_date) THEN
        v_date := v_date + (v_step || ' day')::INTERVAL;
    END IF;

    WHILE v_remaining > 0 LOOP
        v_date := v_date + (v_step || ' day')::INTERVAL;
        IF is_business_day(p_institution_id, v_date) THEN
            v_remaining := v_remaining - 1;
        END IF;
    END LOOP;

    RETURN v_date;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 12. HELPER: get the current business date for an institution/branch
-- ============================================================
CREATE OR REPLACE FUNCTION current_business_date(
    p_institution_id UUID,
    p_branch_id      UUID DEFAULT NULL
)
RETURNS DATE AS $$
DECLARE
    v_date DATE;
BEGIN
    -- Try branch-specific first
    IF p_branch_id IS NOT NULL THEN
        SELECT current_date INTO v_date
          FROM business_dates
         WHERE institution_id = p_institution_id
           AND branch_id      = p_branch_id
         LIMIT 1;

        IF v_date IS NOT NULL THEN
            RETURN v_date;
        END IF;
    END IF;

    -- Fall back to institution-level
    SELECT current_date INTO v_date
      FROM business_dates
     WHERE institution_id = p_institution_id
       AND branch_id IS NULL
     LIMIT 1;

    -- Default to today if no row exists
    RETURN COALESCE(v_date, CURRENT_DATE);
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 13. HELPER: get a system setting (with type coercion to TEXT)
-- ============================================================
CREATE OR REPLACE FUNCTION get_system_setting(
    p_institution_id UUID,
    p_key            VARCHAR,
    p_default        TEXT DEFAULT NULL
)
RETURNS TEXT AS $$
DECLARE
    v_value TEXT;
BEGIN
    -- Institution-specific first
    SELECT value INTO v_value
      FROM system_settings
     WHERE institution_id = p_institution_id
       AND key = p_key
     LIMIT 1;

    -- Fall back to global parameter
    IF v_value IS NULL THEN
        SELECT value INTO v_value
          FROM system_parameters
         WHERE key = p_key
         LIMIT 1;
    END IF;

    RETURN COALESCE(v_value, p_default);
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 14. HELPER: get a reference value by category + code
-- ============================================================
CREATE OR REPLACE FUNCTION get_reference_value(
    p_institution_id UUID,
    p_category_code  VARCHAR,
    p_code           VARCHAR
)
RETURNS VARCHAR AS $$
DECLARE
    v_value VARCHAR;
BEGIN
    SELECT value INTO v_value
      FROM reference_data
     WHERE category_code = p_category_code
       AND code          = p_code
       AND is_active     = TRUE
       AND (institution_id = p_institution_id OR institution_id IS NULL)
     ORDER BY institution_id NULLS LAST
     LIMIT 1;

    RETURN v_value;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 15. TRIGGER: auto-create default working_days for a new institution
-- ============================================================
CREATE OR REPLACE FUNCTION seed_working_days_for_institution()
RETURNS TRIGGER AS $$
BEGIN
    -- Mon–Fri working, Sat/Sun non-working
    INSERT INTO working_days
        (institution_id, day_of_week_code, day_of_week_number, is_working)
    VALUES
        (NEW.id, 'MONDAY',    1, TRUE),
        (NEW.id, 'TUESDAY',   2, TRUE),
        (NEW.id, 'WEDNESDAY', 3, TRUE),
        (NEW.id, 'THURSDAY',  4, TRUE),
        (NEW.id, 'FRIDAY',    5, TRUE),
        (NEW.id, 'SATURDAY',  6, FALSE),
        (NEW.id, 'SUNDAY',    0, FALSE)
    ON CONFLICT (institution_id, day_of_week_number) DO NOTHING;

    -- Initial business_date = today, status OPEN
    INSERT INTO business_dates
        (institution_id, current_date, status_code, opened_at)
    VALUES
        (NEW.id, CURRENT_DATE, 'OPEN', CURRENT_TIMESTAMP);

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_institutions_seed_config
    AFTER INSERT ON institutions
    FOR EACH ROW EXECUTE FUNCTION seed_working_days_for_institution();

-- Backfill for existing institutions
INSERT INTO working_days (institution_id, day_of_week_code, day_of_week_number, is_working)
SELECT i.id, d.code, d.num, d.working
  FROM institutions i
  CROSS JOIN (VALUES
      ('MONDAY', 1, TRUE), ('TUESDAY', 2, TRUE), ('WEDNESDAY', 3, TRUE),
      ('THURSDAY', 4, TRUE), ('FRIDAY', 5, TRUE),
      ('SATURDAY', 6, FALSE), ('SUNDAY', 0, FALSE)
  ) AS d(code, num, working)
ON CONFLICT (institution_id, day_of_week_number) DO NOTHING;

INSERT INTO business_dates (institution_id, current_date, status_code, opened_at)
SELECT i.id, CURRENT_DATE, 'OPEN', CURRENT_TIMESTAMP
  FROM institutions i
ON CONFLICT (institution_id) WHERE branch_id IS NULL DO NOTHING;

-- ============================================================
-- 16. SEED common global parameters
-- ============================================================
INSERT INTO system_parameters (key, value, description, value_type_code, category, is_public)
VALUES
    ('SYSTEM_NAME',              'Doez CBS',              'System display name',            'STRING',  'BRANDING', TRUE),
    ('SYSTEM_VERSION',           '1.0.0',                 'Current system version',         'STRING',  'SYSTEM',   TRUE),
    ('DEFAULT_TIMEZONE',         'Africa/Kigali',         'Default timezone',               'STRING',  'SYSTEM',   TRUE),
    ('DEFAULT_CURRENCY',         'RWF',                   'Default reporting currency',     'STRING',  'FINANCE',  TRUE),
    ('DEFAULT_LANGUAGE',         'EN',                    'Default UI language',            'STRING',  'BRANDING', TRUE),
    ('PASSWORD_MIN_LENGTH',      '8',                     'Minimum password length',        'INTEGER', 'SECURITY', FALSE),
    ('PASSWORD_EXPIRY_DAYS',     '90',                    'Password expiry (days)',         'INTEGER', 'SECURITY', FALSE),
    ('SESSION_TIMEOUT_MINUTES',  '30',                    'Idle session timeout',           'INTEGER', 'SECURITY', FALSE),
    ('MAX_LOGIN_ATTEMPTS',       '5',                     'Max failed login attempts',      'INTEGER', 'SECURITY', FALSE),
    ('2FA_REQUIRED_ROLES',       'ADMIN',                 'Roles that must use 2FA',        'STRING',  'SECURITY', FALSE),
    ('ENABLE_AUDIT_LOGGING',     'true',                  'Enable system-wide audit trail', 'BOOLEAN', 'AUDIT',    FALSE),
    ('AUDIT_RETENTION_DAYS',     '2555',                  'Audit retention (7 years)',      'INTEGER', 'AUDIT',    FALSE),
    ('NOTIFICATION_BATCH_SIZE',  '100',                   'Notifications per batch',        'INTEGER', 'SYSTEM',   FALSE),
    ('BACKUP_FREQUENCY',         'DAILY',                 'Backup schedule',                'STRING',  'SYSTEM',   FALSE),
    ('EOD_AUTO_RUN_TIME',        '23:59',                 'Automatic EOD run time',         'STRING',  'OPERATIONS', FALSE),
    ('MAINTENANCE_MODE',         'false',                 'System-wide maintenance mode',   'BOOLEAN', 'SYSTEM',   FALSE)
ON CONFLICT (key) DO NOTHING;

-- ============================================================
-- 17. SEED common global sequences
-- ============================================================
INSERT INTO sequences
    (code, name, prefix, padding_length, include_year, reset_period_code)
VALUES
    ('ACCOUNT_NUMBER',     'Account Number',     'ACC',   8, FALSE, 'NEVER'),
    ('CLIENT_NUMBER',      'Client Number',      'C',     8, FALSE, 'NEVER'),
    ('LOAN_NUMBER',        'Loan Number',        'LN',    8, TRUE,  'ANNUAL'),
    ('FD_CERTIFICATE',     'Fixed Deposit Cert', 'FD',    8, TRUE,  'ANNUAL'),
    ('TRANSACTION_NUMBER', 'Transaction Number', 'TXN',  10, TRUE,  'DAILY'),
    ('JOURNAL_ENTRY',      'Journal Entry',      'JE',    8, TRUE,  'ANNUAL'),
    ('PAYMENT_ORDER',      'Payment Order',      'PO',    8, TRUE,  'ANNUAL'),
    ('TRANSFER_NUMBER',    'Transfer Number',    'TRF',   8, TRUE,  'ANNUAL'),
    ('BRANCH_TRANSFER',    'Branch Transfer',    'BT',    8, TRUE,  'ANNUAL'),
    ('BUDGET_CODE',        'Budget Code',        'BUD',   6, TRUE,  'ANNUAL'),
    ('CHEQUE_NUMBER',      'Cheque Number',      '',     10, FALSE, 'NEVER')
ON CONFLICT (code) WHERE institution_id IS NULL DO NOTHING;

-- ============================================================
-- 18. SEED common reference categories
-- ============================================================
INSERT INTO reference_data (category_code, code, value, sort_order)
VALUES
    -- Countries (subset)
    ('COUNTRY', 'RW', 'Rwanda',     1),
    ('COUNTRY', 'KE', 'Kenya',      2),
    ('COUNTRY', 'UG', 'Uganda',     3),
    ('COUNTRY', 'TZ', 'Tanzania',   4),
    ('COUNTRY', 'BI', 'Burundi',    5),
    ('COUNTRY', 'US', 'United States', 6),
    ('COUNTRY', 'GB', 'United Kingdom', 7),

    -- Provinces of Rwanda
    ('RW_PROVINCE', 'KGL', 'Kigali City',     1),
    ('RW_PROVINCE', 'STH', 'Southern Province', 2),
    ('RW_PROVINCE', 'WST', 'Western Province',  3),
    ('RW_PROVINCE', 'NTH', 'Northern Province', 4),
    ('RW_PROVINCE', 'EST', 'Eastern Province',  5)
ON CONFLICT (category_code, code) WHERE institution_id IS NULL DO NOTHING;

-- ============================================================
-- DONE
-- ============================================================