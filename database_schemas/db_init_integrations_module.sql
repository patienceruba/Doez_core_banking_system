-- ============================================================
-- DOEZ CBS — Integration / External Systems module
-- Depends on:
--   db_init_institution_module.sql  (institutions, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (INTEGRATION_PROVIDER_TYPE,
--                                    INTEGRATION_STATUS,
--                                    INTEGRATION_LOG_STATUS,
--                                    WEBHOOK_STATUS,
--                                    WEBHOOK_EVENT_TYPE,
--                                    API_CLIENT_STATUS,
--                                    API_LOG_STATUS,
--                                    HTTP_METHOD,
--                                    CREDENTIAL_TYPE)
--   db_init_transactions_module.sql (transactions)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_integrations_module.sql
-- ============================================================

-- ============================================================
-- 1. INTEGRATION PROVIDERS
--    Catalogue of external systems (Core Banking, MNO, PSP,
--    Credit Bureau, Regulator, etc.)
-- ============================================================
CREATE TABLE integration_providers (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID,               -- NULL = global provider

    code                  VARCHAR(30)  NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    provider_type_code    VARCHAR(50) NOT NULL,
    provider_type_domain  VARCHAR(50)
                          GENERATED ALWAYS AS ('INTEGRATION_PROVIDER_TYPE') STORED,

    base_url              VARCHAR(500),
    docs_url              VARCHAR(500),
    contact_email         VARCHAR(100),
    contact_phone         VARCHAR(30),

    country_code          VARCHAR(5),

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT integration_providers_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT integration_providers_fk_to_type
        FOREIGN KEY (provider_type_domain, provider_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT integration_providers_fk_to_creator
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX uq_integration_provider_code_global
    ON integration_providers(code) WHERE institution_id IS NULL;
CREATE UNIQUE INDEX uq_integration_provider_code_per_inst
    ON integration_providers(institution_id, code) WHERE institution_id IS NOT NULL;

CREATE INDEX idx_integration_providers_inst ON integration_providers(institution_id);
CREATE INDEX idx_integration_providers_type ON integration_providers(provider_type_code);

CREATE TRIGGER trg_integration_providers_updated
    BEFORE UPDATE ON integration_providers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. INTEGRATIONS
--    A configured connection between the institution and a
--    provider. One provider can have multiple integrations
--    (e.g. sandbox, production, or different services).
-- ============================================================
CREATE TABLE integrations (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,
    provider_id           UUID NOT NULL,

    code                  VARCHAR(50)  NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    direction             VARCHAR(20) NOT NULL DEFAULT 'OUTBOUND',
                          -- INBOUND, OUTBOUND, BIDIRECTIONAL

    -- Optional endpoint overrides
    base_url              VARCHAR(500),
    timeout_seconds       INT NOT NULL DEFAULT 30 CHECK (timeout_seconds > 0),
    retry_max_attempts    INT NOT NULL DEFAULT 3 CHECK (retry_max_attempts >= 0),
    retry_backoff_seconds INT NOT NULL DEFAULT 60 CHECK (retry_backoff_seconds >= 0),

    -- Optional: rate limit per minute
    rate_limit_per_minute INT CHECK (rate_limit_per_minute IS NULL OR rate_limit_per_minute > 0),

    status_code           VARCHAR(50) NOT NULL DEFAULT 'INACTIVE',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('INTEGRATION_STATUS') STORED,

    -- Testing / activation
    last_health_check_at  TIMESTAMP,
    last_health_ok        BOOLEAN,
    last_error_message    TEXT,

    -- Optional: metadata for provider-specific config
    config                JSONB,

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT integrations_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT integrations_fk_to_provider
        FOREIGN KEY (provider_id) REFERENCES integration_providers(id) ON DELETE RESTRICT,

    CONSTRAINT integrations_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT integrations_fk_to_creator
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_integration_code UNIQUE (institution_id, code),

    CONSTRAINT chk_integration_direction
        CHECK (direction IN ('INBOUND','OUTBOUND','BIDIRECTIONAL'))
);

CREATE INDEX idx_integrations_inst     ON integrations(institution_id);
CREATE INDEX idx_integrations_provider ON integrations(provider_id);
CREATE INDEX idx_integrations_status   ON integrations(status_code);
CREATE INDEX idx_integrations_active   ON integrations(is_active) WHERE is_active = TRUE;

CREATE TRIGGER trg_integrations_updated
    BEFORE UPDATE ON integrations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. INTEGRATION CREDENTIALS
--    Key/value credentials for an integration (API keys, secrets,
--    OAuth client IDs, certs). Encrypted at rest by the app.
-- ============================================================
CREATE TABLE integration_credentials (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    integration_id        UUID NOT NULL,

    credential_key        VARCHAR(100) NOT NULL,

    -- Encrypted value (app encrypts before write)
    credential_value      TEXT NOT NULL,

    credential_type_code  VARCHAR(50) NOT NULL DEFAULT 'API_KEY',
    credential_type_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('CREDENTIAL_TYPE') STORED,

    is_encrypted          BOOLEAN NOT NULL DEFAULT TRUE,

    -- Expiry (for certs, tokens with TTL)
    valid_from            TIMESTAMP,
    expires_at            TIMESTAMP,

    last_rotated_at       TIMESTAMP,
    rotated_by            UUID,

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT integration_credentials_fk_to_integration
        FOREIGN KEY (integration_id) REFERENCES integrations(id) ON DELETE CASCADE,

    CONSTRAINT integration_credentials_fk_to_type
        FOREIGN KEY (credential_type_domain, credential_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT integration_credentials_fk_to_rotator
        FOREIGN KEY (rotated_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_integration_credential UNIQUE (integration_id, credential_key),

    CONSTRAINT chk_integration_credential_dates
        CHECK (expires_at IS NULL OR valid_from IS NULL OR expires_at >= valid_from)
);

CREATE INDEX idx_integration_credentials_integration ON integration_credentials(integration_id);
CREATE INDEX idx_integration_credentials_active
    ON integration_credentials(integration_id)
    WHERE is_active = TRUE;
CREATE INDEX idx_integration_credentials_expiry
    ON integration_credentials(expires_at)
    WHERE expires_at IS NOT NULL;

CREATE TRIGGER trg_integration_credentials_updated
    BEFORE UPDATE ON integration_credentials
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. INTEGRATION LOGS
--    Append-only log of every request/response exchanged with an
--    external system. Pays attention to size + redaction.
-- ============================================================
CREATE TABLE integration_logs (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    integration_id        UUID NOT NULL,

    -- Correlation
    correlation_id        VARCHAR(100),
    request_id            VARCHAR(100),

    -- HTTP details
    method_code           VARCHAR(50),
    method_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('HTTP_METHOD') STORED,
    endpoint              VARCHAR(500),

    -- Payloads (may be redacted for secrets)
    request_payload       JSONB,
    response_payload      JSONB,

    -- HTTP status + timing
    http_status_code      INT CHECK (http_status_code IS NULL OR http_status_code BETWEEN 100 AND 599),
    duration_ms           INT CHECK (duration_ms IS NULL OR duration_ms >= 0),

    -- Status
    status_code           VARCHAR(50) NOT NULL DEFAULT 'SUCCESS',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('INTEGRATION_LOG_STATUS') STORED,

    error_code            VARCHAR(50),
    error_message         TEXT,

    -- Retry tracking
    attempt_number        INT NOT NULL DEFAULT 1 CHECK (attempt_number > 0),
    is_retry              BOOLEAN NOT NULL DEFAULT FALSE,

    -- Link back to the business object
    entity_type           VARCHAR(50),
    entity_id             UUID,
    transaction_id        UUID,

    logged_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT integration_logs_fk_to_integration
        FOREIGN KEY (integration_id) REFERENCES integrations(id) ON DELETE CASCADE,

    CONSTRAINT integration_logs_fk_to_method
        FOREIGN KEY (method_domain, method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT integration_logs_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT integration_logs_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL
);

CREATE INDEX idx_integration_logs_integration ON integration_logs(integration_id);
CREATE INDEX idx_integration_logs_status      ON integration_logs(status_code);
CREATE INDEX idx_integration_logs_logged_at   ON integration_logs(logged_at DESC);
CREATE INDEX idx_integration_logs_correlation ON integration_logs(correlation_id);
CREATE INDEX idx_integration_logs_entity      ON integration_logs(entity_type, entity_id);
CREATE INDEX idx_integration_logs_txn         ON integration_logs(transaction_id);

-- Partial index for failures (alerting / retry queue)
CREATE INDEX idx_integration_logs_failures
    ON integration_logs(integration_id, logged_at DESC)
    WHERE status_code IN ('FAILED','TIMEOUT','RATE_LIMITED');

-- ============================================================
-- 5. WEBHOOKS
--    Outbound webhooks registered by an integration or an external
--    consumer to receive events from the CBS.
-- ============================================================
CREATE TABLE webhooks (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,
    integration_id        UUID,

    code                  VARCHAR(50) NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    url                   VARCHAR(500) NOT NULL,
    method_code           VARCHAR(50) NOT NULL DEFAULT 'POST',
    method_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('HTTP_METHOD') STORED,

    -- Event subscription (list of event types)
    event_type_code       VARCHAR(50) NOT NULL,
    event_type_domain     VARCHAR(50)
                          GENERATED ALWAYS AS ('WEBHOOK_EVENT_TYPE') STORED,
    events                JSONB NOT NULL DEFAULT '[]'::jsonb,  -- ["payment.completed","loan.approved"]

    -- Security
    secret                VARCHAR(255),        -- HMAC signing key
    custom_headers        JSONB,               -- {"Authorization": "Bearer xxx"}

    -- Delivery policy
    max_attempts          INT NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
    timeout_seconds       INT NOT NULL DEFAULT 15 CHECK (timeout_seconds > 0),
    rate_limit_per_minute INT CHECK (rate_limit_per_minute IS NULL OR rate_limit_per_minute > 0),

    status_code           VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('WEBHOOK_STATUS') STORED,

    -- Health
    last_triggered_at     TIMESTAMP,
    last_success_at       TIMESTAMP,
    last_failure_at       TIMESTAMP,
    consecutive_failures  INT NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),

    -- Auto-disable after N consecutive failures
    auto_disable_after    INT NOT NULL DEFAULT 20 CHECK (auto_disable_after >= 0),

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT webhooks_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT webhooks_fk_to_integration
        FOREIGN KEY (integration_id) REFERENCES integrations(id) ON DELETE CASCADE,

    CONSTRAINT webhooks_fk_to_method
        FOREIGN KEY (method_domain, method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT webhooks_fk_to_event_type
        FOREIGN KEY (event_type_domain, event_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT webhooks_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT webhooks_fk_to_creator
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_webhook_code UNIQUE (institution_id, code)
);

CREATE INDEX idx_webhooks_inst       ON webhooks(institution_id);
CREATE INDEX idx_webhooks_integration ON webhooks(integration_id);
CREATE INDEX idx_webhooks_status     ON webhooks(status_code);
CREATE INDEX idx_webhooks_event_type ON webhooks(event_type_code);

CREATE TRIGGER trg_webhooks_updated
    BEFORE UPDATE ON webhooks
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 6. INTEGRATION TRANSACTIONS
--    Maps a business transaction to an external system reference.
--    One transaction may appear in multiple integrations
--    (e.g. core banking + regulator reporting).
-- ============================================================
CREATE TABLE integration_transactions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    integration_id        UUID NOT NULL,

    transaction_id        UUID,                -- link to internal transaction
    external_reference    VARCHAR(150),        -- ID in the external system

    direction             VARCHAR(20) NOT NULL DEFAULT 'OUTBOUND'
                          CHECK (direction IN ('INBOUND','OUTBOUND')),

    -- Payload snapshot for reconciliation
    payload               JSONB,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('INTEGRATION_LOG_STATUS') STORED,

    error_message         TEXT,
    attempt_count         INT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    last_attempt_at       TIMESTAMP,
    completed_at          TIMESTAMP,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT integration_transactions_fk_to_integration
        FOREIGN KEY (integration_id) REFERENCES integrations(id) ON DELETE CASCADE,

    CONSTRAINT integration_transactions_fk_to_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE SET NULL,

    CONSTRAINT integration_transactions_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    -- A given external reference must be unique per integration
    CONSTRAINT uq_integration_transaction_ref
        UNIQUE (integration_id, external_reference)
);

CREATE INDEX idx_integration_txns_integration ON integration_transactions(integration_id);
CREATE INDEX idx_integration_txns_transaction ON integration_transactions(transaction_id);
CREATE INDEX idx_integration_txns_status      ON integration_transactions(status_code);
CREATE INDEX idx_integration_txns_ext_ref     ON integration_transactions(external_reference);

CREATE TRIGGER trg_integration_transactions_updated
    BEFORE UPDATE ON integration_transactions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 7. API CLIENTS
--    External consumers of the CBS API (partner apps, regulator,
--    reporting tools). Each client authenticates with an API key
--    or OAuth secret.
-- ============================================================
CREATE TABLE api_clients (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    code                  VARCHAR(50) NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    -- Public key (safe to expose)
    api_key               VARCHAR(100) NOT NULL UNIQUE,

    -- Secret (hashed by app; only shown once at creation)
    api_secret_hash       TEXT NOT NULL,

    -- Permissions and scopes (list of strings)
    scopes                JSONB NOT NULL DEFAULT '[]'::jsonb,

    -- Whitelist of IPs/CIDRs (empty = allow all)
    allowed_ips           JSONB,

    -- Rate limiting
    rate_limit_per_minute INT CHECK (rate_limit_per_minute IS NULL OR rate_limit_per_minute > 0),

    status_code           VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('API_CLIENT_STATUS') STORED,

    -- Usage tracking
    last_used_at          TIMESTAMP,
    last_used_ip          VARCHAR(45),

    -- Expiry
    expires_at            TIMESTAMP,

    -- Webhook delivery of events (optional)
    callback_url          VARCHAR(500),

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT api_clients_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT api_clients_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT api_clients_fk_to_creator
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_api_client_code UNIQUE (institution_id, code)
);

CREATE INDEX idx_api_clients_inst    ON api_clients(institution_id);
CREATE INDEX idx_api_clients_status  ON api_clients(status_code);
CREATE INDEX idx_api_clients_api_key ON api_clients(api_key);

CREATE TRIGGER trg_api_clients_updated
    BEFORE UPDATE ON api_clients
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 8. API LOGS
--    Append-only request log for every call made to the CBS API.
-- ============================================================
CREATE TABLE api_logs (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    api_client_id         UUID NOT NULL,

    -- Correlation
    request_id            VARCHAR(100),
    correlation_id        VARCHAR(100),

    -- HTTP details
    method_code           VARCHAR(50),
    method_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('HTTP_METHOD') STORED,
    endpoint              VARCHAR(500) NOT NULL,
    query_string          TEXT,

    -- Caller
    ip_address            VARCHAR(45),
    user_agent            VARCHAR(500),

    -- Response
    status_code           INT NOT NULL CHECK (status_code BETWEEN 100 AND 599),
    response_size_bytes   BIGINT CHECK (response_size_bytes IS NULL OR response_size_bytes >= 0),

    -- Timing
    requested_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    response_at           TIMESTAMP,
    duration_ms           INT CHECK (duration_ms IS NULL OR duration_ms >= 0),

    -- Aggregate status (from HTTP code)
    status_log_code       VARCHAR(50) NOT NULL DEFAULT 'SUCCESS',
    status_log_domain     VARCHAR(50)
                          GENERATED ALWAYS AS ('API_LOG_STATUS') STORED,

    error_code            VARCHAR(50),
    error_message         TEXT,

    -- Optional request payload (redacted)
    request_payload       JSONB,
    response_payload      JSONB,

    CONSTRAINT api_logs_fk_to_client
        FOREIGN KEY (api_client_id) REFERENCES api_clients(id) ON DELETE CASCADE,

    CONSTRAINT api_logs_fk_to_method
        FOREIGN KEY (method_domain, method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT api_logs_fk_to_status
        FOREIGN KEY (status_log_domain, status_log_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE INDEX idx_api_logs_client      ON api_logs(api_client_id);
CREATE INDEX idx_api_logs_requested   ON api_logs(requested_at DESC);
CREATE INDEX idx_api_logs_status      ON api_logs(status_log_code);
CREATE INDEX idx_api_logs_endpoint    ON api_logs(endpoint);
CREATE INDEX idx_api_logs_correlation ON api_logs(correlation_id);

-- Partial index: errors only
CREATE INDEX idx_api_logs_errors
    ON api_logs(api_client_id, requested_at DESC)
    WHERE status_log_code IN ('CLIENT_ERROR','SERVER_ERROR','RATE_LIMITED');

-- ============================================================
-- 9. TRIGGER: stamp duration_ms from requested_at/response_at
-- ============================================================
CREATE OR REPLACE FUNCTION stamp_api_log_duration()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.response_at IS NOT NULL AND NEW.duration_ms IS NULL THEN
        NEW.duration_ms := EXTRACT(EPOCH FROM (NEW.response_at - NEW.requested_at)) * 1000;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_api_logs_stamp_duration
    BEFORE INSERT OR UPDATE ON api_logs
    FOR EACH ROW EXECUTE FUNCTION stamp_api_log_duration();

-- ============================================================
-- 10. TRIGGER: derive api_logs.status_log_code from HTTP status
-- ============================================================
CREATE OR REPLACE FUNCTION classify_api_log_status()
RETURNS TRIGGER AS $$
BEGIN
    NEW.status_log_code := CASE
        WHEN NEW.status_code BETWEEN 200 AND 299 THEN 'SUCCESS'
        WHEN NEW.status_code BETWEEN 300 AND 399 THEN 'REDIRECT'
        WHEN NEW.status_code = 401               THEN 'UNAUTHORIZED'
        WHEN NEW.status_code = 403               THEN 'FORBIDDEN'
        WHEN NEW.status_code = 429               THEN 'RATE_LIMITED'
        WHEN NEW.status_code BETWEEN 400 AND 499 THEN 'CLIENT_ERROR'
        WHEN NEW.status_code BETWEEN 500 AND 599 THEN 'SERVER_ERROR'
        ELSE 'UNKNOWN'
    END;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_api_logs_classify
    BEFORE INSERT OR UPDATE ON api_logs
    FOR EACH ROW EXECUTE FUNCTION classify_api_log_status();

-- ============================================================
-- 11. TRIGGER: update api_clients.last_used_at on each log
-- ============================================================
CREATE OR REPLACE FUNCTION touch_api_client_usage()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE api_clients
       SET last_used_at = NEW.requested_at,
           last_used_ip = NEW.ip_address
     WHERE id = NEW.api_client_id;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_api_logs_touch_client
    AFTER INSERT ON api_logs
    FOR EACH ROW EXECUTE FUNCTION touch_api_client_usage();

-- ============================================================
-- 12. TRIGGER: update webhooks health on delivery result
--     (Delivery result is recorded by inserting into api_logs or
--      by the app directly via a webhook_delivery table — for now
--      we track it directly on the webhook via helper function.)
-- ============================================================
CREATE OR REPLACE FUNCTION record_webhook_attempt(
    p_webhook_id   UUID,
    p_success      BOOLEAN
)
RETURNS VOID AS $$
BEGIN
    UPDATE webhooks
       SET last_triggered_at = CURRENT_TIMESTAMP,
           last_success_at   = CASE WHEN p_success THEN CURRENT_TIMESTAMP ELSE last_success_at END,
           last_failure_at   = CASE WHEN NOT p_success THEN CURRENT_TIMESTAMP ELSE last_failure_at END,
           consecutive_failures = CASE WHEN p_success THEN 0 ELSE consecutive_failures + 1 END,
           status_code = CASE
               WHEN NOT p_success AND consecutive_failures + 1 >= auto_disable_after
                    THEN 'DISABLED'
               ELSE status_code
           END
     WHERE id = p_webhook_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 13. HELPER: check integration health and update last_health_*
-- ============================================================
CREATE OR REPLACE FUNCTION record_integration_health(
    p_integration_id UUID,
    p_ok             BOOLEAN,
    p_error_message  TEXT DEFAULT NULL
)
RETURNS VOID AS $$
BEGIN
    UPDATE integrations
       SET last_health_check_at = CURRENT_TIMESTAMP,
           last_health_ok       = p_ok,
           last_error_message   = CASE WHEN p_ok THEN NULL ELSE p_error_message END,
           status_code = CASE
               WHEN p_ok THEN 'ACTIVE'
               WHEN NOT p_ok AND status_code = 'ACTIVE' THEN 'DEGRADED'
               ELSE status_code
           END
     WHERE id = p_integration_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 14. HELPER: log an integration call
-- ============================================================
CREATE OR REPLACE FUNCTION log_integration_call(
    p_integration_id  UUID,
    p_method_code     VARCHAR,
    p_endpoint        VARCHAR,
    p_http_status     INT,
    p_request_payload JSONB DEFAULT NULL,
    p_response_payload JSONB DEFAULT NULL,
    p_duration_ms     INT DEFAULT NULL,
    p_correlation_id  VARCHAR DEFAULT NULL,
    p_entity_type     VARCHAR DEFAULT NULL,
    p_entity_id       UUID DEFAULT NULL,
    p_transaction_id  UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_log_id UUID;
    v_status VARCHAR(50);
BEGIN
    v_status := CASE
        WHEN p_http_status IS NULL             THEN 'FAILED'
        WHEN p_http_status BETWEEN 200 AND 299 THEN 'SUCCESS'
        WHEN p_http_status = 429               THEN 'RATE_LIMITED'
        WHEN p_http_status BETWEEN 400 AND 499 THEN 'FAILED'
        WHEN p_http_status BETWEEN 500 AND 599 THEN 'FAILED'
        ELSE 'UNKNOWN'
    END;

    INSERT INTO integration_logs
        (integration_id, correlation_id, method_code, endpoint,
         request_payload, response_payload,
         http_status_code, duration_ms, status_code,
         entity_type, entity_id, transaction_id)
    VALUES
        (p_integration_id, p_correlation_id, p_method_code, p_endpoint,
         p_request_payload, p_response_payload,
         p_http_status, p_duration_ms, v_status,
         p_entity_type, p_entity_id, p_transaction_id)
    RETURNING id INTO v_log_id;

    RETURN v_log_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 15. HELPER: get active credentials for an integration
-- ============================================================
CREATE OR REPLACE FUNCTION get_active_credentials(p_integration_id UUID)
RETURNS TABLE (
    credential_key   VARCHAR,
    credential_value TEXT,
    credential_type  VARCHAR,
    expires_at       TIMESTAMP
) AS $$
    SELECT credential_key, credential_value, credential_type_code, expires_at
      FROM integration_credentials
     WHERE integration_id = p_integration_id
       AND is_active = TRUE
       AND (valid_from IS NULL OR valid_from <= CURRENT_TIMESTAMP)
       AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
     ORDER BY credential_key;
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 16. HELPER: find webhooks subscribed to an event type
-- ============================================================
CREATE OR REPLACE FUNCTION find_webhooks_for_event(
    p_institution_id UUID,
    p_event_code     VARCHAR
)
RETURNS TABLE (
    webhook_id   UUID,
    code         VARCHAR,
    url          VARCHAR,
    method_code  VARCHAR,
    secret       VARCHAR
) AS $$
    SELECT id, code, url, method_code, secret
      FROM webhooks
     WHERE institution_id = p_institution_id
       AND status_code = 'ACTIVE'
       AND is_active = TRUE
       AND (
            event_type_code = p_event_code
         OR events @> to_jsonb(ARRAY[p_event_code])
       );
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 17. HELPER: validate an API client request
--     Returns TRUE if the client is active, not expired, and the
--     supplied IP (if any) is allowed.
-- ============================================================
CREATE OR REPLACE FUNCTION validate_api_client(
    p_api_key    VARCHAR,
    p_ip_address VARCHAR DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_client RECORD;
    v_ip_ok  BOOLEAN;
BEGIN
    SELECT * INTO v_client
      FROM api_clients
     WHERE api_key = p_api_key
       AND is_active = TRUE
       AND status_code = 'ACTIVE'
       AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP);

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    -- IP whitelist check (empty array = allow all)
    IF v_client.allowed_ips IS NULL
       OR jsonb_array_length(v_client.allowed_ips) = 0 THEN
        v_ip_ok := TRUE;
    ELSE
        v_ip_ok := v_client.allowed_ips @> to_jsonb(ARRAY[p_ip_address]);
    END IF;

    IF NOT v_ip_ok THEN
        RETURN NULL;
    END IF;

    RETURN v_client.id;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 18. VIEW: integration health dashboard
-- ============================================================
CREATE OR REPLACE VIEW v_integration_health AS
SELECT
    i.id                     AS integration_id,
    i.institution_id,
    i.code,
    i.name,
    p.name                   AS provider_name,
    p.provider_type_code,
    i.status_code,
    i.is_active,
    i.last_health_check_at,
    i.last_health_ok,
    i.last_error_message,
    -- Last 24h call counts
    (SELECT COUNT(*)
       FROM integration_logs il
      WHERE il.integration_id = i.id
        AND il.logged_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours') AS calls_24h,
    (SELECT COUNT(*)
       FROM integration_logs il
      WHERE il.integration_id = i.id
        AND il.status_code = 'FAILED'
        AND il.logged_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours') AS failures_24h,
    (SELECT ROUND(AVG(il.duration_ms))
       FROM integration_logs il
      WHERE il.integration_id = i.id
        AND il.logged_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours') AS avg_duration_ms_24h
FROM integrations i
JOIN integration_providers p ON p.id = i.provider_id;

-- ============================================================
-- 19. VIEW: API usage summary per client
-- ============================================================
CREATE OR REPLACE VIEW v_api_usage_summary AS
SELECT
    c.id                        AS api_client_id,
    c.institution_id,
    c.code,
    c.name,
    c.status_code,
    c.last_used_at,
    c.last_used_ip,
    -- Last 24h
    (SELECT COUNT(*)
       FROM api_logs al
      WHERE al.api_client_id = c.id
        AND al.requested_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours') AS requests_24h,
    (SELECT COUNT(*)
       FROM api_logs al
      WHERE al.api_client_id = c.id
        AND al.status_log_code IN ('CLIENT_ERROR','SERVER_ERROR','RATE_LIMITED')
        AND al.requested_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours') AS errors_24h,
    (SELECT ROUND(AVG(al.duration_ms))
       FROM api_logs al
      WHERE al.api_client_id = c.id
        AND al.requested_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours') AS avg_duration_ms_24h
FROM api_clients c;

-- ============================================================
-- 20. VIEW: unhealthy webhooks
-- ============================================================
CREATE OR REPLACE VIEW v_unhealthy_webhooks AS
SELECT
    w.id            AS webhook_id,
    w.institution_id,
    w.code,
    w.name,
    w.url,
    w.status_code,
    w.consecutive_failures,
    w.auto_disable_after,
    w.last_triggered_at,
    w.last_success_at,
    w.last_failure_at
FROM webhooks w
WHERE w.status_code IN ('ACTIVE','SUSPENDED','DISABLED')
  AND w.consecutive_failures > 0
ORDER BY w.consecutive_failures DESC;

-- ============================================================
-- DONE
-- ============================================================