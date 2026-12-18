-- ============================================================
-- DOEZ CBS — Reporting module
-- Depends on:
--   db_init_institution_module.sql  (institutions, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (REPORT_CATEGORY, REPORT_FORMAT,
--                                    REPORT_FREQUENCY, REPORT_LOG_STATUS,
--                                    REPORT_PARAMETER_TYPE,
--                                    REPORT_SCHEDULE_STATUS,
--                                    REPORT_OUTPUT_CHANNEL)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_reporting_module.sql
-- ============================================================

-- ============================================================
-- 1. REPORT DEFINITIONS
--    Catalogue of reports available in the system.
-- ============================================================
CREATE TABLE report_definitions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID,           -- NULL = built-in / global report

    code                  VARCHAR(50)  NOT NULL,
    name                  VARCHAR(200) NOT NULL,
    description           TEXT,

    category_code         VARCHAR(50) NOT NULL,
    category_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('REPORT_CATEGORY') STORED,

    -- Default output format
    default_format_code   VARCHAR(50) NOT NULL DEFAULT 'PDF',
    default_format_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('REPORT_FORMAT') STORED,

    -- Query / generator
    source_type           VARCHAR(50) NOT NULL DEFAULT 'SQL',
                          -- SQL, STORED_PROC, EXTERNAL_API
    source_reference      TEXT,        -- the query or proc name

    -- Access control
    required_permission   VARCHAR(100),
    is_public             BOOLEAN NOT NULL DEFAULT FALSE,

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    version               INT NOT NULL DEFAULT 1 CHECK (version > 0),

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT report_definitions_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT report_definitions_fk_to_category
        FOREIGN KEY (category_domain, category_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT report_definitions_fk_to_format
        FOREIGN KEY (default_format_domain, default_format_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT report_definitions_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

-- Unique code per institution (NULL institution = global)
CREATE UNIQUE INDEX uq_report_def_code_global
    ON report_definitions(code) WHERE institution_id IS NULL;
CREATE UNIQUE INDEX uq_report_def_code_per_inst
    ON report_definitions(institution_id, code) WHERE institution_id IS NOT NULL;

CREATE INDEX idx_report_definitions_inst     ON report_definitions(institution_id);
CREATE INDEX idx_report_definitions_category ON report_definitions(category_code);
CREATE INDEX idx_report_definitions_active   ON report_definitions(is_active);

CREATE TRIGGER trg_report_definitions_updated
    BEFORE UPDATE ON report_definitions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. REPORT PARAMETERS
--    Declares the input parameters a report accepts.
--    Order matters (position drives UI layout and CLI binding).
-- ============================================================
CREATE TABLE report_parameters (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_definition_id   UUID NOT NULL,

    name                   VARCHAR(100) NOT NULL,       -- machine name
    label                  VARCHAR(200) NOT NULL,       -- human label
    description            TEXT,

    parameter_type_code    VARCHAR(50) NOT NULL,
    parameter_type_domain  VARCHAR(50)
                           GENERATED ALWAYS AS ('REPORT_PARAMETER_TYPE') STORED,

    position               INT NOT NULL DEFAULT 1 CHECK (position > 0),

    is_required            BOOLEAN NOT NULL DEFAULT TRUE,
    default_value          TEXT,

    -- Validation
    validation_regex       VARCHAR(500),
    min_value              NUMERIC(20,4),
    max_value              NUMERIC(20,4),
    lookup_domain          VARCHAR(50),       -- if type = LOOKUP, which domain?

    -- For SELECT / MULTI_SELECT: a JSONB list of options
    options                JSONB,

    created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT report_parameters_fk_to_report
        FOREIGN KEY (report_definition_id) REFERENCES report_definitions(id) ON DELETE CASCADE,

    CONSTRAINT report_parameters_fk_to_type
        FOREIGN KEY (parameter_type_domain, parameter_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_report_parameter_name UNIQUE (report_definition_id, name),
    CONSTRAINT uq_report_parameter_pos  UNIQUE (report_definition_id, position),

    CONSTRAINT chk_report_param_range
        CHECK (max_value IS NULL OR min_value IS NULL OR max_value >= min_value)
);

CREATE INDEX idx_report_parameters_report ON report_parameters(report_definition_id);

CREATE TRIGGER trg_report_parameters_updated
    BEFORE UPDATE ON report_parameters
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. REPORT SCHEDULES
--    Scheduled executions (cron-based) of a report.
-- ============================================================
CREATE TABLE report_schedules (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id         UUID NOT NULL,
    report_definition_id   UUID NOT NULL,

    name                   VARCHAR(150) NOT NULL,
    description            TEXT,

    -- Scheduling
    cron_expression        VARCHAR(100) NOT NULL,   -- standard 5-field cron
    timezone               VARCHAR(50) NOT NULL DEFAULT 'UTC',
    frequency_code         VARCHAR(50) NOT NULL DEFAULT 'DAILY',
    frequency_domain       VARCHAR(50)
                           GENERATED ALWAYS AS ('REPORT_FREQUENCY') STORED,

    -- Execution context
    parameter_values       JSONB,                    -- {param_name: value}
    format_code            VARCHAR(50) NOT NULL DEFAULT 'PDF',
    format_domain          VARCHAR(50)
                           GENERATED ALWAYS AS ('REPORT_FORMAT') STORED,

    -- Recipients: array of {type: 'EMAIL'|'USER'|'ROLE', value: '...'}
    recipients             JSONB NOT NULL DEFAULT '[]'::jsonb,

    -- Delivery channel
    delivery_channel_code  VARCHAR(50) NOT NULL DEFAULT 'EMAIL',
    delivery_channel_domain VARCHAR(50)
                           GENERATED ALWAYS AS ('REPORT_OUTPUT_CHANNEL') STORED,

    -- Lifecycle
    status_code            VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    status_domain          VARCHAR(50)
                           GENERATED ALWAYS AS ('REPORT_SCHEDULE_STATUS') STORED,

    last_run_at            TIMESTAMP,
    next_run_at            TIMESTAMP,

    created_by             UUID,
    created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT report_schedules_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT report_schedules_fk_to_report
        FOREIGN KEY (report_definition_id) REFERENCES report_definitions(id) ON DELETE CASCADE,

    CONSTRAINT report_schedules_fk_to_frequency
        FOREIGN KEY (frequency_domain, frequency_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT report_schedules_fk_to_format
        FOREIGN KEY (format_domain, format_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT report_schedules_fk_to_channel
        FOREIGN KEY (delivery_channel_domain, delivery_channel_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT report_schedules_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT report_schedules_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_report_schedules_inst        ON report_schedules(institution_id);
CREATE INDEX idx_report_schedules_report      ON report_schedules(report_definition_id);
CREATE INDEX idx_report_schedules_status      ON report_schedules(status_code);
CREATE INDEX idx_report_schedules_next_run    ON report_schedules(next_run_at)
    WHERE status_code = 'ACTIVE';

CREATE TRIGGER trg_report_schedules_updated
    BEFORE UPDATE ON report_schedules
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. REPORT LOGS
--    Every execution of a report (manual or scheduled) writes one
--    row here. Append-only.
-- ============================================================
CREATE TABLE report_logs (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id         UUID NOT NULL,
    report_definition_id   UUID NOT NULL,
    report_schedule_id     UUID,            -- NULL if manually triggered

    -- Execution context
    triggered_by           UUID,            -- NULL = system/scheduler
    triggered_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    parameter_values       JSONB,
    format_code            VARCHAR(50) NOT NULL,

    -- Status
    status_code            VARCHAR(50) NOT NULL DEFAULT 'RUNNING',
    status_domain          VARCHAR(50)
                           GENERATED ALWAYS AS ('REPORT_LOG_STATUS') STORED,

    -- Result
    output_path            VARCHAR(500),
    output_size_bytes      BIGINT CHECK (output_size_bytes IS NULL OR output_size_bytes >= 0),
    row_count              BIGINT CHECK (row_count IS NULL OR row_count >= 0),

    -- Timing
    started_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at           TIMESTAMP,
    duration_ms            INT CHECK (duration_ms IS NULL OR duration_ms >= 0),

    error_message          TEXT,

    -- Delivery
    delivered_at           TIMESTAMP,
    delivery_status        VARCHAR(50),
    delivery_notes         TEXT,

    created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT report_logs_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT report_logs_fk_to_report
        FOREIGN KEY (report_definition_id) REFERENCES report_definitions(id) ON DELETE RESTRICT,

    CONSTRAINT report_logs_fk_to_schedule
        FOREIGN KEY (report_schedule_id) REFERENCES report_schedules(id) ON DELETE SET NULL,

    CONSTRAINT report_logs_fk_to_triggered_by
        FOREIGN KEY (triggered_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT report_logs_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE INDEX idx_report_logs_inst          ON report_logs(institution_id);
CREATE INDEX idx_report_logs_report        ON report_logs(report_definition_id);
CREATE INDEX idx_report_logs_schedule      ON report_logs(report_schedule_id);
CREATE INDEX idx_report_logs_status        ON report_logs(status_code);
CREATE INDEX idx_report_logs_triggered_at  ON report_logs(triggered_at DESC);
CREATE INDEX idx_report_logs_user          ON report_logs(triggered_by);

-- Partial index for running / failed reports (dashboard/alerting)
CREATE INDEX idx_report_logs_active
    ON report_logs(status_code, triggered_at DESC)
    WHERE status_code IN ('RUNNING','FAILED');

-- ============================================================
-- 5. TRIGGER: auto-stamp completed_at and duration_ms
-- ============================================================
CREATE OR REPLACE FUNCTION stamp_report_log_completion()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status_code IN ('SUCCESS','FAILED','CANCELLED')
       AND OLD.status_code = 'RUNNING'
       AND NEW.completed_at IS NULL THEN
        NEW.completed_at := CURRENT_TIMESTAMP;
        NEW.duration_ms  := EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - NEW.started_at)) * 1000;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_report_logs_stamp_completion
    BEFORE UPDATE ON report_logs
    FOR EACH ROW EXECUTE FUNCTION stamp_report_log_completion();

-- ============================================================
-- 6. TRIGGER: on successful schedule run, roll next_run_at
-- ============================================================
CREATE OR REPLACE FUNCTION update_schedule_last_run()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.report_schedule_id IS NOT NULL
       AND NEW.status_code IN ('SUCCESS','FAILED')
       AND (OLD.status_code IS DISTINCT FROM NEW.status_code) THEN
        UPDATE report_schedules
           SET last_run_at = NEW.triggered_at
         WHERE id = NEW.report_schedule_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_report_logs_update_schedule
    AFTER UPDATE ON report_logs
    FOR EACH ROW EXECUTE FUNCTION update_schedule_last_run();

-- ============================================================
-- 7. HELPER: start a manual report run
-- ============================================================
CREATE OR REPLACE FUNCTION start_report_run(
    p_institution_id      UUID,
    p_report_code         VARCHAR,
    p_parameter_values    JSONB,
    p_format_code         VARCHAR,
    p_triggered_by        UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_report_id UUID;
    v_log_id    UUID;
BEGIN
    -- Find the report (institution-specific first, then global)
    SELECT id INTO v_report_id
      FROM report_definitions
     WHERE code = p_report_code
       AND is_active = TRUE
       AND (institution_id = p_institution_id OR institution_id IS NULL)
     ORDER BY institution_id NULLS LAST
     LIMIT 1;

    IF v_report_id IS NULL THEN
        RAISE EXCEPTION 'Report % not found (or inactive) for institution %',
            p_report_code, p_institution_id;
    END IF;

    INSERT INTO report_logs
        (institution_id, report_definition_id,
         triggered_by, parameter_values, format_code,
         status_code, started_at)
    VALUES
        (p_institution_id, v_report_id,
         p_triggered_by, p_parameter_values, p_format_code,
         'RUNNING', CURRENT_TIMESTAMP)
    RETURNING id INTO v_log_id;

    RETURN v_log_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 8. HELPER: finish a report run
-- ============================================================
CREATE OR REPLACE FUNCTION finish_report_run(
    p_log_id            UUID,
    p_status_code       VARCHAR,           -- SUCCESS | FAILED | CANCELLED
    p_output_path       VARCHAR DEFAULT NULL,
    p_row_count         BIGINT DEFAULT NULL,
    p_output_size_bytes BIGINT DEFAULT NULL,
    p_error_message     TEXT   DEFAULT NULL
)
RETURNS VOID AS $$
BEGIN
    UPDATE report_logs
       SET status_code       = p_status_code,
           output_path       = COALESCE(p_output_path, output_path),
           row_count         = COALESCE(p_row_count, row_count),
           output_size_bytes = COALESCE(p_output_size_bytes, output_size_bytes),
           error_message     = COALESCE(p_error_message, error_message)
     WHERE id = p_log_id
       AND status_code = 'RUNNING';
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 9. HELPER: get the parameter signature of a report
-- ============================================================
CREATE OR REPLACE FUNCTION get_report_parameters(p_report_code VARCHAR)
RETURNS TABLE (
    name            VARCHAR,
    label           VARCHAR,
    parameter_type  VARCHAR,
    is_required     BOOLEAN,
    default_value   TEXT,
    position        INT
) AS $$
    SELECT rp.name, rp.label, rp.parameter_type_code,
           rp.is_required, rp.default_value, rp.position
      FROM report_parameters rp
      JOIN report_definitions rd ON rd.id = rp.report_definition_id
     WHERE rd.code = p_report_code
     ORDER BY rp.position;
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 10. HELPER: validate parameter values against parameter definitions
--     Returns NULL if OK, or an error message.
-- ============================================================
CREATE OR REPLACE FUNCTION validate_report_parameters(
    p_report_code      VARCHAR,
    p_parameter_values JSONB
)
RETURNS TEXT AS $$
DECLARE
    v_param RECORD;
    v_value TEXT;
BEGIN
    FOR v_param IN
        SELECT rp.*
          FROM report_parameters rp
          JOIN report_definitions rd ON rd.id = rp.report_definition_id
         WHERE rd.code = p_report_code
    LOOP
        v_value := p_parameter_values ->> v_param.name;

        IF v_value IS NULL THEN
            IF v_param.is_required AND v_param.default_value IS NULL THEN
                RETURN 'Required parameter missing: ' || v_param.name;
            END IF;
            CONTINUE;
        END IF;

        IF v_param.validation_regex IS NOT NULL THEN
            IF v_value !~ v_param.validation_regex THEN
                RETURN 'Parameter ' || v_param.name || ' fails validation regex';
            END IF;
        END IF;

        IF v_param.parameter_type_code IN ('NUMBER','DECIMAL','INTEGER') THEN
            BEGIN
                IF v_param.min_value IS NOT NULL
                   AND v_value::NUMERIC < v_param.min_value THEN
                    RETURN 'Parameter ' || v_param.name || ' below minimum';
                END IF;
                IF v_param.max_value IS NOT NULL
                   AND v_value::NUMERIC > v_param.max_value THEN
                    RETURN 'Parameter ' || v_param.name || ' above maximum';
                END IF;
            EXCEPTION WHEN OTHERS THEN
                RETURN 'Parameter ' || v_param.name || ' is not a valid number';
            END;
        END IF;
    END LOOP;

    RETURN NULL;   -- OK
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 11. HELPER: compute the next run time from a cron expression
--     Simple forward scan; for full cron support, use a scheduler in the app.
-- ============================================================
CREATE OR REPLACE FUNCTION next_cron_run(
    p_cron     VARCHAR,
    p_from     TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)
RETURNS TIMESTAMP AS $$
DECLARE
    v_parts     TEXT[];
    v_minute    TEXT;
    v_hour      TEXT;
    v_day       TEXT;
    v_month     TEXT;
    v_dow       TEXT;
    v_candidate TIMESTAMP;
    v_found     BOOLEAN := FALSE;
BEGIN
    v_parts  := regexp_split_to_array(p_cron, '\s+');
    IF array_length(v_parts, 1) <> 5 THEN
        RAISE EXCEPTION 'Cron expression must have 5 fields, got %', p_cron;
    END IF;

    v_minute := v_parts[1];
    v_hour   := v_parts[2];
    v_day    := v_parts[3];
    v_month  := v_parts[4];
    v_dow    := v_parts[5];

    v_candidate := date_trunc('minute', p_from) + INTERVAL '1 minute';

    -- Naive forward scan (max 366 days out — good enough for daily/weekly crons)
    FOR i IN 1..527040 LOOP
        IF (
            (v_minute = '*' OR EXTRACT(MINUTE FROM v_candidate)::INT = v_minute::INT) AND
            (v_hour   = '*' OR EXTRACT(HOUR   FROM v_candidate)::INT = v_hour::INT)   AND
            (v_day    = '*' OR EXTRACT(DAY    FROM v_candidate)::INT = v_day::INT)    AND
            (v_month  = '*' OR EXTRACT(MONTH  FROM v_candidate)::INT = v_month::INT)  AND
            (v_dow    = '*' OR EXTRACT(DOW    FROM v_candidate)::INT = v_dow::INT)
        ) THEN
            RETURN v_candidate;
        END IF;

        v_candidate := v_candidate + INTERVAL '1 minute';
    END LOOP;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 12. VIEW: scheduled reports due to run
-- ============================================================
CREATE OR REPLACE VIEW v_due_report_schedules AS
SELECT
    rs.id                AS schedule_id,
    rs.name              AS schedule_name,
    rs.institution_id,
    rd.code              AS report_code,
    rd.name              AS report_name,
    rs.cron_expression,
    rs.parameter_values,
    rs.format_code,
    rs.recipients,
    rs.last_run_at,
    rs.next_run_at,
    rs.status_code
FROM report_schedules rs
JOIN report_definitions rd ON rd.id = rs.report_definition_id
WHERE rs.status_code = 'ACTIVE'
  AND (rs.next_run_at IS NULL OR rs.next_run_at <= CURRENT_TIMESTAMP);

-- ============================================================
-- 13. VIEW: recent report runs
-- ============================================================
CREATE OR REPLACE VIEW v_recent_report_runs AS
SELECT
    rl.id                    AS log_id,
    rl.institution_id,
    rd.code                  AS report_code,
    rd.name                  AS report_name,
    rl.status_code,
    rl.format_code,
    rl.triggered_at,
    rl.completed_at,
    rl.duration_ms,
    rl.row_count,
    rl.output_size_bytes,
    rl.output_path,
    rl.error_message,
    u.username               AS triggered_by_username,
    rs.name                  AS schedule_name
FROM report_logs rl
JOIN report_definitions rd ON rd.id = rl.report_definition_id
LEFT JOIN report_schedules rs ON rs.id = rl.report_schedule_id
LEFT JOIN users u ON u.id = rl.triggered_by
ORDER BY rl.triggered_at DESC;

-- ============================================================
-- 14. VIEW: report performance (avg duration by report)
-- ============================================================
CREATE OR REPLACE VIEW v_report_performance AS
SELECT
    rl.institution_id,
    rd.code                    AS report_code,
    rd.name                    AS report_name,
    COUNT(*)                   AS total_runs,
    COUNT(*) FILTER (WHERE rl.status_code = 'SUCCESS')   AS success_count,
    COUNT(*) FILTER (WHERE rl.status_code = 'FAILED')    AS failure_count,
    ROUND(AVG(rl.duration_ms))::INT                      AS avg_duration_ms,
    MAX(rl.duration_ms)                                  AS max_duration_ms,
    MAX(rl.triggered_at)                                 AS last_run_at
FROM report_logs rl
JOIN report_definitions rd ON rd.id = rl.report_definition_id
WHERE rl.status_code IN ('SUCCESS','FAILED','CANCELLED')
GROUP BY rl.institution_id, rd.code, rd.name;

-- ============================================================
-- 15. SEED a couple of example reports
-- ============================================================
INSERT INTO report_definitions
    (institution_id, code, name, description, category_code, default_format_code)
VALUES
    (NULL, 'TRIAL_BALANCE',  'Trial Balance',      'Trial balance per GL period',
     'ACCOUNTING', 'PDF'),
    (NULL, 'ACCOUNT_STMT',   'Account Statement',  'Client account statement',
     'CUSTOMER', 'PDF'),
    (NULL, 'LOAN_PORTFOLIO', 'Loan Portfolio',     'Loan book by status / product',
     'LENDING', 'XLSX'),
    (NULL, 'CASH_POSITION',  'Cash Position',      'Cash balances by branch / till',
     'OPERATIONS', 'XLSX'),
    (NULL, 'AUDIT_TRAIL',    'Audit Trail',        'System audit log export',
     'COMPLIANCE', 'CSV');

INSERT INTO report_parameters
    (report_definition_id, name, label, parameter_type_code, position,
     is_required, default_value)
VALUES
    ((SELECT id FROM report_definitions WHERE code = 'TRIAL_BALANCE'),
     'period_id', 'Accounting Period', 'UUID', 1, TRUE, NULL),
    ((SELECT id FROM report_definitions WHERE code = 'TRIAL_BALANCE'),
     'include_zero_balances', 'Include Zero Balances', 'BOOLEAN', 2, FALSE, 'false'),

    ((SELECT id FROM report_definitions WHERE code = 'ACCOUNT_STMT'),
     'account_id', 'Account', 'UUID', 1, TRUE, NULL),
    ((SELECT id FROM report_definitions WHERE code = 'ACCOUNT_STMT'),
     'from_date', 'From Date', 'DATE', 2, TRUE, NULL),
    ((SELECT id FROM report_definitions WHERE code = 'ACCOUNT_STMT'),
     'to_date', 'To Date', 'DATE', 3, TRUE, NULL),

    ((SELECT id FROM report_definitions WHERE code = 'LOAN_PORTFOLIO'),
     'as_of_date', 'As Of Date', 'DATE', 1, TRUE, NULL),
    ((SELECT id FROM report_definitions WHERE code = 'LOAN_PORTFOLIO'),
     'status', 'Loan Status', 'LOOKUP', 2, FALSE, NULL);

-- ============================================================
-- DONE
-- ============================================================