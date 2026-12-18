-- ============================================================
-- DOEZ CBS — Currencies module
-- Run after db_init_institution_module.sql AND db_load_lookups.sql
-- Must be run from the directory containing csv/
-- ============================================================

-- ============================================================
-- 1. CURRENCIES
-- ============================================================
CREATE TABLE currencies (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(5)   NOT NULL UNIQUE,
    name            VARCHAR(100) NOT NULL,
    symbol          VARCHAR(5),
    decimal_places  SMALLINT NOT NULL DEFAULT 2
                    CHECK (decimal_places BETWEEN 0 AND 4),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TRIGGER trg_currencies_updated
    BEFORE UPDATE ON currencies
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. LOAD currencies from CSV (tab-separated)
-- ============================================================
CREATE TEMP TABLE _cur_stage (
    code VARCHAR(5),
    name VARCHAR(100)
);

\copy _cur_stage FROM 'csv/CURRENCIES_CODE_AND_COUNTRY.CSV' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')

INSERT INTO currencies (code, name)
SELECT UPPER(TRIM(code)), TRIM(name)
  FROM _cur_stage
 WHERE code IS NOT NULL
   AND TRIM(code) <> ''
ON CONFLICT (code) DO NOTHING;

DROP TABLE _cur_stage;

-- Optionally deactivate historical/special codes
UPDATE currencies
   SET is_active = FALSE
 WHERE code IN ('INV','ACU','AFA','AON','AOR','ARY','ATS','BEF','BGL','BRR',
                'CSK','CYP','DEM','ECS','EEK','ESP','FIM','FRF','GHC','GRD',
                'GWP','IEP','ITL','LTL','LUF','LVL','MGF','MLF','MZM','NLG',
                'PTE','ROL','RUR','SDD','SIT','SKK','SRG','TJR','TMM','TPE',
                'TRL','UAK','XEU','YUM','ZAL','ZRN','ZRZ');

-- ============================================================
-- 3. LINK institutions.currency_code → currencies.code
-- ============================================================
ALTER TABLE institutions
    ADD CONSTRAINT institutions_fk_to_currencies
    FOREIGN KEY (currency_code)
    REFERENCES currencies(code)
    ON DELETE RESTRICT;

-- ============================================================
-- 4. CURRENCY DENOMINATIONS
-- ============================================================
CREATE TABLE currency_denominations (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    currency_code       VARCHAR(5)    NOT NULL,
    denomination_value  NUMERIC(18,2) NOT NULL CHECK (denomination_value > 0),
    type_code           VARCHAR(50)   NOT NULL,
    type_domain         VARCHAR(50)   GENERATED ALWAYS AS ('DENOMINATION_TYPE') STORED,
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT currency_denominations_fk_to_currencies
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE CASCADE,
    CONSTRAINT currency_denominations_fk_to_type
        FOREIGN KEY (type_domain, type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,
    CONSTRAINT uq_currency_denomination
        UNIQUE (currency_code, denomination_value, type_code)
);
CREATE INDEX idx_currency_denominations_code ON currency_denominations(currency_code);
CREATE TRIGGER trg_currency_denominations_updated
    BEFORE UPDATE ON currency_denominations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 5. CURRENCY RATES
-- ============================================================
CREATE TABLE currency_rates (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    base_currency_code    VARCHAR(5)    NOT NULL,
    target_currency_code  VARCHAR(5)    NOT NULL,
    rate                  NUMERIC(20,8) NOT NULL CHECK (rate > 0),
    effective_date        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT currency_rates_fk_to_base
        FOREIGN KEY (base_currency_code) REFERENCES currencies(code),
    CONSTRAINT currency_rates_fk_to_target
        FOREIGN KEY (target_currency_code) REFERENCES currencies(code),
    CONSTRAINT uq_currency_rate_pair_date
        UNIQUE (base_currency_code, target_currency_code, effective_date),
    CONSTRAINT chk_currency_rate_pair_differs
        CHECK (base_currency_code <> target_currency_code)
);
CREATE INDEX idx_currency_rates_base   ON currency_rates(base_currency_code);
CREATE INDEX idx_currency_rates_target ON currency_rates(target_currency_code);
CREATE INDEX idx_currency_rates_date   ON currency_rates(effective_date DESC);
CREATE TRIGGER trg_currency_rates_updated
    BEFORE UPDATE ON currency_rates
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 6. EXCHANGE RATE HISTORY
-- ============================================================
CREATE TABLE exchange_rate_history (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    currency_rate_id   UUID NOT NULL,
    rate               NUMERIC(20,8) NOT NULL CHECK (rate > 0),
    recorded_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT exchange_rate_history_fk_to_currency_rates
        FOREIGN KEY (currency_rate_id) REFERENCES currency_rates(id) ON DELETE CASCADE
);
CREATE INDEX idx_exchange_rate_history_rate_id    ON exchange_rate_history(currency_rate_id);
CREATE INDEX idx_exchange_rate_history_recorded_at ON exchange_rate_history(recorded_at DESC);

CREATE OR REPLACE FUNCTION log_currency_rate_change()
RETURNS TRIGGER AS $$
BEGIN
    IF (TG_OP = 'INSERT') OR (TG_OP = 'UPDATE' AND NEW.rate <> OLD.rate) THEN
        INSERT INTO exchange_rate_history (currency_rate_id, rate) VALUES (NEW.id, NEW.rate);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_currency_rates_history
    AFTER INSERT OR UPDATE ON currency_rates
    FOR EACH ROW EXECUTE FUNCTION log_currency_rate_change();

-- ============================================================
-- 7. HELPER: get latest rate
-- ============================================================
CREATE OR REPLACE FUNCTION get_latest_rate(p_base VARCHAR(5), p_target VARCHAR(5))
RETURNS NUMERIC AS $$
    SELECT rate FROM currency_rates
     WHERE base_currency_code = p_base AND target_currency_code = p_target
     ORDER BY effective_date DESC LIMIT 1;
$$ LANGUAGE sql STABLE;