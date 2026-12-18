-- ============================================================
-- DOEZ CBS — Notifications module
-- Depends on:
--   db_init_institution_module.sql  (institutions, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (NOTIFICATION_CHANNEL,
--                                    NOTIFICATION_STATUS,
--                                    NOTIFICATION_PRIORITY,
--                                    NOTIFICATION_CATEGORY,
--                                    NOTIFICATION_RECIPIENT_TYPE,
--                                    NOTIFICATION_LANGUAGE)
--   db_init_client_module.sql       (client)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_notifications_module.sql
-- ============================================================

-- ============================================================
-- 1. NOTIFICATION CHANNELS
--    SMS, Email, Push, WhatsApp, In-App, Webhook, etc.
-- ============================================================
CREATE TABLE notification_channels (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    channel_code          VARCHAR(50) NOT NULL,
    channel_domain        VARCHAR(50)
                          GENERATED ALWAYS AS ('NOTIFICATION_CHANNEL') STORED,

    code                  VARCHAR(30) NOT NULL UNIQUE,
    name                  VARCHAR(100) NOT NULL,
    description           TEXT,

    -- Behaviour
    is_instant            BOOLEAN NOT NULL DEFAULT TRUE,
    supports_attachments  BOOLEAN NOT NULL DEFAULT FALSE,
    supports_html         BOOLEAN NOT NULL DEFAULT FALSE,
    max_length            INT CHECK (max_length IS NULL OR max_length > 0),

    -- Integration
    provider              VARCHAR(100),      -- e.g. 'Twilio', 'SendGrid'
    provider_config       JSONB,

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT notification_channels_fk_to_domain
        FOREIGN KEY (channel_domain, channel_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE TRIGGER trg_notification_channels_updated
    BEFORE UPDATE ON notification_channels
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. NOTIFICATION TEMPLATES
--    Named templates per (channel, language). Supports variable
--    substitution via {{placeholder}} syntax.
-- ============================================================
CREATE TABLE notification_templates (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID,              -- NULL = global template

    code                  VARCHAR(50) NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    channel_id            UUID NOT NULL,

    category_code         VARCHAR(50) NOT NULL DEFAULT 'TRANSACTIONAL',
    category_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('NOTIFICATION_CATEGORY') STORED,

    language_code         VARCHAR(50) NOT NULL DEFAULT 'EN',
    language_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('NOTIFICATION_LANGUAGE') STORED,

    subject_template      VARCHAR(255),
    body_template         TEXT NOT NULL,

    -- Default priority for this template
    priority_code         VARCHAR(50) NOT NULL DEFAULT 'NORMAL',
    priority_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('NOTIFICATION_PRIORITY') STORED,

    -- Placeholder metadata (which variables the template expects)
    variables             JSONB,

    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    version               INT NOT NULL DEFAULT 1 CHECK (version > 0),

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT notification_templates_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT notification_templates_fk_to_channel
        FOREIGN KEY (channel_id) REFERENCES notification_channels(id) ON DELETE RESTRICT,

    CONSTRAINT notification_templates_fk_to_category
        FOREIGN KEY (category_domain, category_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT notification_templates_fk_to_language
        FOREIGN KEY (language_domain, language_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT notification_templates_fk_to_priority
        FOREIGN KEY (priority_domain, priority_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT notification_templates_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    -- One unique template per (institution, code, channel, language)
    CONSTRAINT uq_notification_template
        UNIQUE (institution_id, code, channel_id, language_code)
);

CREATE INDEX idx_notification_templates_inst     ON notification_templates(institution_id);
CREATE INDEX idx_notification_templates_channel  ON notification_templates(channel_id);
CREATE INDEX idx_notification_templates_code     ON notification_templates(code);
CREATE INDEX idx_notification_templates_category ON notification_templates(category_code);

CREATE TRIGGER trg_notification_templates_updated
    BEFORE UPDATE ON notification_templates
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. NOTIFICATIONS
--    One row per notification to be sent (queued / sent / failed).
--    Recipient is polymorphic: user_id or client_id.
-- ============================================================
CREATE TABLE notifications (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id        UUID NOT NULL,
    template_id           UUID,

    -- Channel-specific info
    channel_id            UUID NOT NULL,

    -- Recipient
    recipient_type_code   VARCHAR(50) NOT NULL DEFAULT 'USER',
    recipient_type_domain VARCHAR(50)
                          GENERATED ALWAYS AS ('NOTIFICATION_RECIPIENT_TYPE') STORED,

    user_id               UUID,
    client_id             UUID,

    -- Destination (email address, phone number, device token, URL)
    destination           VARCHAR(255) NOT NULL,

    -- Rendered content
    subject               VARCHAR(255),
    body                  TEXT NOT NULL,

    -- Payload that was used to render the template
    variables             JSONB,

    -- Optional linkage back to the source event
    entity_type           VARCHAR(50),
    entity_id             UUID,

    category_code         VARCHAR(50) NOT NULL DEFAULT 'TRANSACTIONAL',
    category_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('NOTIFICATION_CATEGORY') STORED,

    priority_code         VARCHAR(50) NOT NULL DEFAULT 'NORMAL',
    priority_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('NOTIFICATION_PRIORITY') STORED,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'QUEUED',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('NOTIFICATION_STATUS') STORED,

    -- Scheduling
    scheduled_for         TIMESTAMP,
    expires_at            TIMESTAMP,

    -- Delivery attempt tracking
    attempt_count         INT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    max_attempts          INT NOT NULL DEFAULT 3 CHECK (max_attempts > 0),
    last_attempt_at       TIMESTAMP,
    next_attempt_at       TIMESTAMP,
    sent_at               TIMESTAMP,
    delivered_at          TIMESTAMP,
    read_at               TIMESTAMP,
    failed_at             TIMESTAMP,
    failure_reason        TEXT,

    -- Provider reference for reconciliation
    provider_reference    VARCHAR(100),

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT notifications_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT notifications_fk_to_template
        FOREIGN KEY (template_id) REFERENCES notification_templates(id) ON DELETE SET NULL,

    CONSTRAINT notifications_fk_to_channel
        FOREIGN KEY (channel_id) REFERENCES notification_channels(id) ON DELETE RESTRICT,

    CONSTRAINT notifications_fk_to_recipient_type
        FOREIGN KEY (recipient_type_domain, recipient_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT notifications_fk_to_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT notifications_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE SET NULL,

    CONSTRAINT notifications_fk_to_category
        FOREIGN KEY (category_domain, category_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT notifications_fk_to_priority
        FOREIGN KEY (priority_domain, priority_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT notifications_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT notifications_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    -- Business rules
    CONSTRAINT chk_notifications_recipient
        CHECK (
            (recipient_type_code = 'USER'   AND user_id   IS NOT NULL) OR
            (recipient_type_code = 'CLIENT' AND client_id IS NOT NULL) OR
            (recipient_type_code = 'EXTERNAL')
        )
);

CREATE INDEX idx_notifications_inst       ON notifications(institution_id);
CREATE INDEX idx_notifications_template   ON notifications(template_id);
CREATE INDEX idx_notifications_channel    ON notifications(channel_id);
CREATE INDEX idx_notifications_user       ON notifications(user_id);
CREATE INDEX idx_notifications_client     ON notifications(client_id);
CREATE INDEX idx_notifications_status     ON notifications(status_code);
CREATE INDEX idx_notifications_category   ON notifications(category_code);
CREATE INDEX idx_notifications_created    ON notifications(created_at DESC);
CREATE INDEX idx_notifications_scheduled  ON notifications(scheduled_for);
CREATE INDEX idx_notifications_entity     ON notifications(entity_type, entity_id);

-- Queue index: pending notifications that are ready to send
CREATE INDEX idx_notifications_queue
    ON notifications(scheduled_for, priority_code, created_at)
    WHERE status_code IN ('QUEUED','RETRYING');

CREATE TRIGGER trg_notifications_updated
    BEFORE UPDATE ON notifications
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. NOTIFICATION LOGS
--    Append-only delivery attempt log (one row per attempt).
-- ============================================================
CREATE TABLE notification_logs (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_id   UUID NOT NULL,
    channel_id        UUID,

    -- Attempt-level info
    attempt_number    INT NOT NULL CHECK (attempt_number > 0),

    status_code       VARCHAR(50) NOT NULL,
    status_domain     VARCHAR(50)
                      GENERATED ALWAYS AS ('NOTIFICATION_STATUS') STORED,

    -- Provider interaction
    provider          VARCHAR(100),
    provider_reference VARCHAR(100),
    request_payload   JSONB,
    response_payload  JSONB,

    -- Error info
    error_code        VARCHAR(50),
    error_message     TEXT,

    -- Timing
    attempted_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at      TIMESTAMP,
    duration_ms       INT CHECK (duration_ms IS NULL OR duration_ms >= 0),

    -- Cost tracking (for SMS in particular)
    cost_amount       NUMERIC(20,4) CHECK (cost_amount IS NULL OR cost_amount >= 0),
    cost_currency     VARCHAR(5),

    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT notification_logs_fk_to_notification
        FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE,

    CONSTRAINT notification_logs_fk_to_channel
        FOREIGN KEY (channel_id) REFERENCES notification_channels(id) ON DELETE SET NULL,

    CONSTRAINT notification_logs_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT notification_logs_fk_to_currency
        FOREIGN KEY (cost_currency) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_notification_log_attempt
        UNIQUE (notification_id, attempt_number)
);

CREATE INDEX idx_notification_logs_notification ON notification_logs(notification_id);
CREATE INDEX idx_notification_logs_status       ON notification_logs(status_code);
CREATE INDEX idx_notification_logs_attempted    ON notification_logs(attempted_at DESC);

-- ============================================================
-- 5. TRIGGER: keep notifications counters in sync
-- ============================================================
CREATE OR REPLACE FUNCTION update_notification_from_log()
RETURNS TRIGGER AS $$
DECLARE
    v_notification_id UUID;
    v_max_attempt     INT;
    v_last_status     VARCHAR(50);
BEGIN
    v_notification_id := COALESCE(NEW.notification_id, OLD.notification_id);

    -- Latest attempt for this notification
    SELECT attempt_number, status_code
      INTO v_max_attempt, v_last_status
      FROM notification_logs
     WHERE notification_id = v_notification_id
     ORDER BY attempt_number DESC
     LIMIT 1;

    UPDATE notifications
       SET attempt_count    = COALESCE(v_max_attempt, 0),
           last_attempt_at  = (SELECT MAX(attempted_at)
                                FROM notification_logs
                               WHERE notification_id = v_notification_id),
           status_code = CASE
               WHEN v_last_status IS NULL THEN status_code
               WHEN v_last_status IN ('SENT','DELIVERED','READ') THEN v_last_status
               WHEN v_last_status = 'FAILED' AND attempt_count + 1 >= max_attempts
                    THEN 'FAILED'
               WHEN v_last_status = 'FAILED' THEN 'RETRYING'
               ELSE v_last_status
           END,
           sent_at = CASE
               WHEN v_last_status IN ('SENT','DELIVERED','READ') AND sent_at IS NULL
                    THEN CURRENT_TIMESTAMP
               ELSE sent_at
           END,
           delivered_at = CASE
               WHEN v_last_status = 'DELIVERED' AND delivered_at IS NULL
                    THEN CURRENT_TIMESTAMP
               ELSE delivered_at
               END,
           failed_at = CASE
               WHEN v_last_status = 'FAILED' AND failed_at IS NULL
                    THEN CURRENT_TIMESTAMP
               ELSE failed_at
               END
     WHERE id = v_notification_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_notification_logs_update_counters
    AFTER INSERT OR UPDATE OR DELETE ON notification_logs
    FOR EACH ROW EXECUTE FUNCTION update_notification_from_log();

-- ============================================================
-- 6. HELPER: render a template with variables
--     Replaces {{key}} placeholders. Missing keys become empty strings.
-- ============================================================
CREATE OR REPLACE FUNCTION render_template(
    p_template TEXT,
    p_variables JSONB
)
RETURNS TEXT AS $$
DECLARE
    v_result TEXT := p_template;
    v_key    TEXT;
    v_value  TEXT;
    v_regex  TEXT := '\{\{\s*([a-zA-Z0-9_]+)\s*\}\}';
    v_matches TEXT[];
    v_match   TEXT;
BEGIN
    IF p_template IS NULL OR p_variables IS NULL THEN
        RETURN p_template;
    END IF;

    -- Iterate over keys present in the JSONB variables
    FOR v_key, v_value IN
        SELECT key, value
          FROM jsonb_each_text(p_variables)
    LOOP
        v_result := REPLACE(v_result, '{{' || v_key || '}}',  v_value);
        v_result := REPLACE(v_result, '{{ ' || v_key || ' }}', v_value);
    END LOOP;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ============================================================
-- 7. HELPER: queue a notification from a template code
-- ============================================================
CREATE OR REPLACE FUNCTION queue_notification(
    p_institution_id     UUID,
    p_template_code      VARCHAR,
    p_channel_code       VARCHAR,
    p_language_code      VARCHAR,
    p_recipient_type     VARCHAR,
    p_destination        VARCHAR,
    p_variables          JSONB,
    p_user_id            UUID DEFAULT NULL,
    p_client_id          UUID DEFAULT NULL,
    p_entity_type        VARCHAR DEFAULT NULL,
    p_entity_id          UUID DEFAULT NULL,
    p_scheduled_for      TIMESTAMP DEFAULT NULL,
    p_created_by         UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_template   RECORD;
    v_channel_id UUID;
    v_subject    TEXT;
    v_body       TEXT;
    v_notification_id UUID;
BEGIN
    -- Find the channel
    SELECT id INTO v_channel_id
      FROM notification_channels
     WHERE code = p_channel_code AND is_active = TRUE;

    IF v_channel_id IS NULL THEN
        RAISE EXCEPTION 'Active notification channel % not found', p_channel_code;
    END IF;

    -- Find the template
    SELECT * INTO v_template
      FROM notification_templates
     WHERE code          = p_template_code
       AND channel_id    = v_channel_id
       AND language_code = p_language_code
       AND is_active     = TRUE
       AND (institution_id = p_institution_id OR institution_id IS NULL)
     ORDER BY institution_id NULLS LAST
     LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Template % for channel % / language % not found',
            p_template_code, p_channel_code, p_language_code;
    END IF;

    -- Render subject & body
    v_subject := render_template(v_template.subject_template, p_variables);
    v_body    := render_template(v_template.body_template,    p_variables);

    INSERT INTO notifications
        (institution_id, template_id, channel_id,
         recipient_type_code, user_id, client_id, destination,
         subject, body, variables,
         entity_type, entity_id,
         category_code, priority_code, status_code,
         scheduled_for, created_by)
    VALUES
        (p_institution_id, v_template.id, v_channel_id,
         p_recipient_type, p_user_id, p_client_id, p_destination,
         v_subject, v_body, p_variables,
         p_entity_type, p_entity_id,
         v_template.category_code, v_template.priority_code, 'QUEUED',
         COALESCE(p_scheduled_for, CURRENT_TIMESTAMP), p_created_by)
    RETURNING id INTO v_notification_id;

    RETURN v_notification_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 8. HELPER: log a delivery attempt
-- ============================================================
CREATE OR REPLACE FUNCTION log_notification_attempt(
    p_notification_id    UUID,
    p_status_code        VARCHAR,
    p_provider_reference VARCHAR DEFAULT NULL,
    p_response_payload   JSONB DEFAULT NULL,
    p_error_code         VARCHAR DEFAULT NULL,
    p_error_message      TEXT DEFAULT NULL,
    p_duration_ms        INT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_next_attempt INT;
    v_channel_id   UUID;
    v_log_id       UUID;
BEGIN
    -- Determine the next attempt number
    SELECT COALESCE(MAX(attempt_number), 0) + 1
      INTO v_next_attempt
      FROM notification_logs
     WHERE notification_id = p_notification_id;

    -- Fetch the channel
    SELECT channel_id INTO v_channel_id
      FROM notifications
     WHERE id = p_notification_id;

    INSERT INTO notification_logs
        (notification_id, channel_id, attempt_number,
         status_code, provider_reference, response_payload,
         error_code, error_message, duration_ms, completed_at)
    VALUES
        (p_notification_id, v_channel_id, v_next_attempt,
         p_status_code, p_provider_reference, p_response_payload,
         p_error_code, p_error_message, p_duration_ms,
         CURRENT_TIMESTAMP)
    RETURNING id INTO v_log_id;

    RETURN v_log_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 9. HELPER: get pending notifications ready to send
-- ============================================================
CREATE OR REPLACE FUNCTION get_pending_notifications(
    p_limit INT DEFAULT 100
)
RETURNS TABLE (
    notification_id   UUID,
    institution_id    UUID,
    channel_code      VARCHAR,
    destination       VARCHAR,
    subject           VARCHAR,
    body              TEXT,
    priority_code     VARCHAR,
    attempt_count     INT
) AS $$
    SELECT n.id, n.institution_id, c.code, n.destination,
           n.subject, n.body, n.priority_code, n.attempt_count
      FROM notifications n
      JOIN notification_channels c ON c.id = n.channel_id
     WHERE n.status_code IN ('QUEUED','RETRYING')
       AND COALESCE(n.scheduled_for, n.created_at) <= CURRENT_TIMESTAMP
       AND (n.expires_at IS NULL OR n.expires_at > CURRENT_TIMESTAMP)
       AND n.attempt_count < n.max_attempts
     ORDER BY
       CASE n.priority_code
           WHEN 'URGENT' THEN 1
           WHEN 'HIGH'   THEN 2
           WHEN 'NORMAL' THEN 3
           WHEN 'LOW'    THEN 4
           ELSE 5
       END,
       n.created_at ASC
     LIMIT p_limit;
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 10. HELPER: mark a notification as read (for in-app / push)
-- ============================================================
CREATE OR REPLACE FUNCTION mark_notification_read(p_notification_id UUID)
RETURNS VOID AS $$
BEGIN
    UPDATE notifications
       SET status_code = 'READ',
           read_at     = CURRENT_TIMESTAMP
     WHERE id = p_notification_id
       AND status_code IN ('SENT','DELIVERED');
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 11. HELPER: cancel a queued notification
-- ============================================================
CREATE OR REPLACE FUNCTION cancel_notification(
    p_notification_id UUID,
    p_reason          TEXT DEFAULT NULL
)
RETURNS VOID AS $$
BEGIN
    UPDATE notifications
       SET status_code    = 'CANCELLED',
           failure_reason = COALESCE(p_reason, 'Cancelled by system')
     WHERE id = p_notification_id
       AND status_code IN ('QUEUED','RETRYING','SCHEDULED');
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 12. VIEW: notification delivery summary per template/channel
-- ============================================================
CREATE OR REPLACE VIEW v_notification_stats AS
SELECT
    n.institution_id,
    t.code                     AS template_code,
    t.name                     AS template_name,
    c.code                     AS channel_code,
    c.name                     AS channel_name,
    n.category_code,
    COUNT(*)                   AS total_notifications,
    COUNT(*) FILTER (WHERE n.status_code = 'QUEUED')     AS queued,
    COUNT(*) FILTER (WHERE n.status_code = 'SENT')       AS sent,
    COUNT(*) FILTER (WHERE n.status_code = 'DELIVERED')  AS delivered,
    COUNT(*) FILTER (WHERE n.status_code = 'READ')       AS read,
    COUNT(*) FILTER (WHERE n.status_code = 'FAILED')     AS failed,
    COUNT(*) FILTER (WHERE n.status_code = 'RETRYING')   AS retrying,
    COUNT(*) FILTER (WHERE n.status_code = 'CANCELLED')  AS cancelled,
    AVG(n.attempt_count)::NUMERIC(10,2)                  AS avg_attempts
FROM notifications n
LEFT JOIN notification_templates t ON t.id = n.template_id
JOIN notification_channels c ON c.id = n.channel_id
GROUP BY n.institution_id, t.code, t.name, c.code, c.name, n.category_code;

-- ============================================================
-- 13. VIEW: user inbox (in-app notifications)
-- ============================================================
CREATE OR REPLACE VIEW v_user_inbox AS
SELECT
    n.id                  AS notification_id,
    n.user_id,
    n.subject,
    n.body,
    n.priority_code,
    n.category_code,
    n.status_code,
    n.created_at,
    n.sent_at,
    n.read_at,
    c.code                AS channel_code,
    n.entity_type,
    n.entity_id
FROM notifications n
JOIN notification_channels c ON c.id = n.channel_id
WHERE n.user_id IS NOT NULL
  AND n.status_code IN ('SENT','DELIVERED','READ')
ORDER BY n.created_at DESC;

-- ============================================================
-- 14. VIEW: failed notifications needing attention
-- ============================================================
CREATE OR REPLACE VIEW v_failed_notifications AS
SELECT
    n.id                  AS notification_id,
    n.institution_id,
    n.destination,
    n.subject,
    c.code                AS channel_code,
    n.status_code,
    n.attempt_count,
    n.max_attempts,
    n.last_attempt_at,
    n.failure_reason,
    n.created_at
FROM notifications n
JOIN notification_channels c ON c.id = n.channel_id
WHERE n.status_code IN ('FAILED','RETRYING')
  AND n.attempt_count >= 1
ORDER BY n.last_attempt_at DESC NULLS LAST;

-- ============================================================
-- DONE
-- ============================================================