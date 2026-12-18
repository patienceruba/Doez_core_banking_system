-- ============================================================
-- DOEZ CBS — Security module
-- Depends on:
--   db_init_institution_module.sql  (users, institutions,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (SECURITY_EVENT_TYPE,
--                                    SECURITY_EVENT_SEVERITY,
--                                    TWO_FACTOR_METHOD,
--                                    TWO_FACTOR_STATUS,
--                                    SESSION_STATUS,
--                                    ACCESS_ACTION,
--                                    PASSWORD_CHANGE_REASON)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_security_module.sql
-- ============================================================

-- ============================================================
-- 1. PASSWORD HISTORY
--    Every password a user has ever had, so you can enforce
--    "cannot reuse last N passwords" policies.
-- ============================================================
CREATE TABLE password_history (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id               UUID NOT NULL,

    password_hash         TEXT NOT NULL,

    change_reason_code    VARCHAR(50) NOT NULL DEFAULT 'USER_INITIATED',
    change_reason_domain  VARCHAR(50)
                          GENERATED ALWAYS AS ('PASSWORD_CHANGE_REASON') STORED,

    changed_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    changed_by            UUID,               -- NULL = user changed own

    changed_from_ip       VARCHAR(45),
    changed_from_agent    VARCHAR(500),

    -- Flag the currently-active password (denormalised for speed)
    is_current            BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT password_history_fk_to_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,

    CONSTRAINT password_history_fk_to_reason
        FOREIGN KEY (change_reason_domain, change_reason_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT password_history_fk_to_actor
        FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_password_history_user    ON password_history(user_id);
CREATE INDEX idx_password_history_changed ON password_history(user_id, changed_at DESC);

-- Only one current password per user
CREATE UNIQUE INDEX uq_password_history_current
    ON password_history(user_id)
    WHERE is_current = TRUE;

-- ============================================================
-- 2. USER SESSIONS
--    Active / historical login sessions. Backs idle timeout,
--    forced logout, "where am I logged in?" features.
-- ============================================================
CREATE TABLE user_sessions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id               UUID NOT NULL,

    session_token         VARCHAR(255) NOT NULL UNIQUE,

    -- Optional refresh token for long-lived sessions
    refresh_token         VARCHAR(255) UNIQUE,

    -- Client info
    ip_address            VARCHAR(45),
    user_agent            VARCHAR(500),
    device_type_code      VARCHAR(50),
    device_fingerprint    VARCHAR(100),

    -- Network context
    institution_id        UUID,
    branch_id             UUID,

    -- Lifecycle
    created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_activity_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at            TIMESTAMP NOT NULL,
    ended_at              TIMESTAMP,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('SESSION_STATUS') STORED,

    -- End reason
    end_reason            VARCHAR(100),       -- 'LOGOUT','TIMEOUT','ADMIN_KILL','PASSWORD_CHANGE','CONCURRENT_LIMIT'
    ended_by              UUID,

    -- MFA verification status of this session
    is_mfa_verified       BOOLEAN NOT NULL DEFAULT FALSE,
    mfa_verified_at       TIMESTAMP,

    CONSTRAINT user_sessions_fk_to_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,

    CONSTRAINT user_sessions_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE SET NULL,

    CONSTRAINT user_sessions_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,

    CONSTRAINT user_sessions_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT user_sessions_fk_to_ender
        FOREIGN KEY (ended_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT chk_user_sessions_dates
        CHECK (expires_at > created_at)
);

CREATE INDEX idx_user_sessions_user     ON user_sessions(user_id);
CREATE INDEX idx_user_sessions_token    ON user_sessions(session_token);
CREATE INDEX idx_user_sessions_status   ON user_sessions(status_code);
CREATE INDEX idx_user_sessions_expires  ON user_sessions(expires_at)
    WHERE status_code = 'ACTIVE';
CREATE INDEX idx_user_sessions_activity ON user_sessions(last_activity_at DESC);

-- Fast lookup for "who is online right now"
CREATE INDEX idx_user_sessions_active
    ON user_sessions(user_id, last_activity_at DESC)
    WHERE status_code = 'ACTIVE';

-- ============================================================
-- 3. TWO FACTOR AUTH
--    Each user's 2FA configuration (TOTP, SMS, email, etc.)
-- ============================================================
CREATE TABLE two_factor_auth (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id               UUID NOT NULL,

    method_code           VARCHAR(50) NOT NULL,
    method_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('TWO_FACTOR_METHOD') STORED,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('TWO_FACTOR_STATUS') STORED,

    -- Encrypted TOTP secret / encrypted phone number / etc.
    secret                TEXT,

    -- Backup codes (hashed) — one-time use
    backup_codes          JSONB,              -- ["hash1","hash2",...]

    -- Optional: verified phone/email the OTP was sent to
    destination           VARCHAR(255),

    -- Lifecycle
    enrolled_at           TIMESTAMP,
    enabled_at            TIMESTAMP,
    disabled_at           TIMESTAMP,
    disabled_by           UUID,
    disable_reason        TEXT,

    last_used_at          TIMESTAMP,
    use_count             INT NOT NULL DEFAULT 0 CHECK (use_count >= 0),

    -- Preferred method flag (a user may have several methods)
    is_primary            BOOLEAN NOT NULL DEFAULT FALSE,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT two_factor_auth_fk_to_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,

    CONSTRAINT two_factor_auth_fk_to_method
        FOREIGN KEY (method_domain, method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT two_factor_auth_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT two_factor_auth_fk_to_disabler
        FOREIGN KEY (disabled_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_two_factor_user_method UNIQUE (user_id, method_code)
);

CREATE INDEX idx_two_factor_auth_user     ON two_factor_auth(user_id);
CREATE INDEX idx_two_factor_auth_status   ON two_factor_auth(status_code);
CREATE INDEX idx_two_factor_auth_primary  ON two_factor_auth(user_id)
    WHERE is_primary = TRUE;

CREATE TRIGGER trg_two_factor_auth_updated
    BEFORE UPDATE ON two_factor_auth
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. SECURITY EVENTS
--    Append-only log of security-relevant events: login
--    failures, password changes, role changes, lockouts, etc.
-- ============================================================
CREATE TABLE security_events (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id               UUID,                -- NULL for anonymous events
    username_attempted    VARCHAR(50),         -- for failed login tracking

    event_type_code       VARCHAR(50) NOT NULL,
    event_type_domain     VARCHAR(50)
                          GENERATED ALWAYS AS ('SECURITY_EVENT_TYPE') STORED,

    severity_code         VARCHAR(50) NOT NULL DEFAULT 'INFO',
    severity_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('SECURITY_EVENT_SEVERITY') STORED,

    -- Context
    ip_address            VARCHAR(45),
    user_agent            VARCHAR(500),
    session_id            UUID,

    -- Rich event-specific payload (JSONB)
    details               JSONB,

    -- Human-readable summary
    description           TEXT,

    -- Location (optional, from IP geolocation)
    country_code          VARCHAR(5),
    city                  VARCHAR(100),

    occurred_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT security_events_fk_to_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT security_events_fk_to_session
        FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE SET NULL,

    CONSTRAINT security_events_fk_to_type
        FOREIGN KEY (event_type_domain, event_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT security_events_fk_to_severity
        FOREIGN KEY (severity_domain, severity_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE INDEX idx_security_events_user      ON security_events(user_id);
CREATE INDEX idx_security_events_type      ON security_events(event_type_code);
CREATE INDEX idx_security_events_severity  ON security_events(severity_code);
CREATE INDEX idx_security_events_occurred  ON security_events(occurred_at DESC);
CREATE INDEX idx_security_events_ip        ON security_events(ip_address);
CREATE INDEX idx_security_events_username  ON security_events(username_attempted);

-- Fast scan for warnings/critical events
CREATE INDEX idx_security_events_alert
    ON security_events(occurred_at DESC)
    WHERE severity_code IN ('WARNING','ERROR','CRITICAL');

-- ============================================================
-- 5. ACCESS LOGS
--    Fine-grained audit of resource access (read/write/delete
--    of specific entities by specific users).
-- ============================================================
CREATE TABLE access_logs (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id               UUID NOT NULL,
    session_id            UUID,

    -- HTTP / action context
    method_code           VARCHAR(50),
    method_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('HTTP_METHOD') STORED,

    endpoint              VARCHAR(500),
    action_code           VARCHAR(50) NOT NULL,
    action_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('ACCESS_ACTION') STORED,

    -- Target resource
    resource              VARCHAR(100) NOT NULL,   -- table / entity name
    resource_id           UUID,                    -- specific row id
    institution_id        UUID,

    -- Outcome
    is_successful         BOOLEAN NOT NULL DEFAULT TRUE,
    http_status_code      INT CHECK (http_status_code IS NULL OR http_status_code BETWEEN 100 AND 599),
    error_message         TEXT,

    -- Request metadata
    ip_address            VARCHAR(45),
    user_agent            VARCHAR(500),

    -- Timing
    accessed_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    duration_ms           INT CHECK (duration_ms IS NULL OR duration_ms >= 0),

    -- Before/after snapshot for data-modifying actions (optional)
    old_value             JSONB,
    new_value             JSONB,

    CONSTRAINT access_logs_fk_to_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,

    CONSTRAINT access_logs_fk_to_session
        FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE SET NULL,

    CONSTRAINT access_logs_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE SET NULL,

    CONSTRAINT access_logs_fk_to_method
        FOREIGN KEY (method_domain, method_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT access_logs_fk_to_action
        FOREIGN KEY (action_domain, action_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE INDEX idx_access_logs_user        ON access_logs(user_id);
CREATE INDEX idx_access_logs_session     ON access_logs(session_id);
CREATE INDEX idx_access_logs_resource    ON access_logs(resource, resource_id);
CREATE INDEX idx_access_logs_accessed    ON access_logs(accessed_at DESC);
CREATE INDEX idx_access_logs_action      ON access_logs(action_code);
CREATE INDEX idx_access_logs_inst        ON access_logs(institution_id);

-- Fast "who touched this record?" lookup
CREATE INDEX idx_access_logs_resource_timeline
    ON access_logs(resource, resource_id, accessed_at DESC);

-- Fast failure scan
CREATE INDEX idx_access_logs_failures
    ON access_logs(accessed_at DESC)
    WHERE is_successful = FALSE;

-- ============================================================
-- 6. TRIGGER: keep only one "current" password history per user
-- ============================================================
CREATE OR REPLACE FUNCTION maintain_current_password()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.is_current = TRUE THEN
        UPDATE password_history
           SET is_current = FALSE
         WHERE user_id = NEW.user_id
           AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
           AND is_current = TRUE;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_password_history_current
    BEFORE INSERT OR UPDATE ON password_history
    FOR EACH ROW EXECUTE FUNCTION maintain_current_password();

-- ============================================================
-- 7. TRIGGER: auto-log password changes into security_events
-- ============================================================
CREATE OR REPLACE FUNCTION log_password_change_event()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO security_events
        (user_id, event_type_code, severity_code,
         ip_address, user_agent,
         details, description)
    VALUES
        (NEW.user_id, 'PASSWORD_CHANGE', 'INFO',
         NEW.changed_from_ip, NEW.changed_from_agent,
         jsonb_build_object('reason', NEW.change_reason_code,
                            'changed_by', NEW.changed_by),
         'Password changed');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_password_history_event
    AFTER INSERT ON password_history
    FOR EACH ROW EXECUTE FUNCTION log_password_change_event();

-- ============================================================
-- 8. TRIGGER: auto-log 2FA status changes into security_events
-- ============================================================
CREATE OR REPLACE FUNCTION log_2fa_change_event()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO security_events
            (user_id, event_type_code, severity_code,
             details, description)
        VALUES
            (NEW.user_id, 'MFA_ENROLLED', 'INFO',
             jsonb_build_object('method', NEW.method_code),
             'MFA method enrolled: ' || NEW.method_code);
    ELSIF TG_OP = 'UPDATE' AND NEW.status_code <> OLD.status_code THEN
        INSERT INTO security_events
            (user_id, event_type_code, severity_code,
             details, description)
        VALUES
            (NEW.user_id,
             CASE WHEN NEW.status_code = 'ACTIVE'  THEN 'MFA_ENABLED'
                  WHEN NEW.status_code = 'DISABLED' THEN 'MFA_DISABLED'
                  ELSE 'MFA_STATUS_CHANGED' END,
             CASE WHEN NEW.status_code = 'DISABLED' THEN 'WARNING' ELSE 'INFO' END,
             jsonb_build_object('method', NEW.method_code,
                                'from_status', OLD.status_code,
                                'to_status',   NEW.status_code),
             'MFA status changed for ' || NEW.method_code);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_two_factor_auth_events
    AFTER INSERT OR UPDATE ON two_factor_auth
    FOR EACH ROW EXECUTE FUNCTION log_2fa_change_event();

-- ============================================================
-- 9. TRIGGER: auto-log session lifecycle into security_events
-- ============================================================
CREATE OR REPLACE FUNCTION log_session_event()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO security_events
            (user_id, session_id, ip_address, user_agent,
             event_type_code, severity_code, description)
        VALUES
            (NEW.user_id, NEW.id, NEW.ip_address, NEW.user_agent,
             'SESSION_STARTED', 'INFO', 'User logged in');
    ELSIF TG_OP = 'UPDATE' AND NEW.status_code <> OLD.status_code THEN
        INSERT INTO security_events
            (user_id, session_id, ip_address, user_agent,
             event_type_code, severity_code, description, details)
        VALUES
            (NEW.user_id, NEW.id, NEW.ip_address, NEW.user_agent,
             CASE NEW.status_code
                 WHEN 'EXPIRED'  THEN 'SESSION_EXPIRED'
                 WHEN 'REVOKED'  THEN 'SESSION_REVOKED'
                 WHEN 'ENDED'    THEN 'SESSION_ENDED'
                 ELSE 'SESSION_STATUS_CHANGED'
             END,
             CASE WHEN NEW.status_code = 'REVOKED' THEN 'WARNING' ELSE 'INFO' END,
             'Session ' || NEW.status_code,
             jsonb_build_object('reason', NEW.end_reason,
                                'ended_by', NEW.ended_by));
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_user_sessions_events
    AFTER INSERT OR UPDATE ON user_sessions
    FOR EACH ROW EXECUTE FUNCTION log_session_event();

-- ============================================================
-- 10. HELPER: create a new user session
-- ============================================================
CREATE OR REPLACE FUNCTION create_user_session(
    p_user_id       UUID,
    p_session_token VARCHAR,
    p_ip_address    VARCHAR DEFAULT NULL,
    p_user_agent    VARCHAR DEFAULT NULL,
    p_ttl_minutes   INT DEFAULT 30,
    p_institution_id UUID DEFAULT NULL,
    p_branch_id     UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_session_id UUID;
BEGIN
    INSERT INTO user_sessions
        (user_id, session_token, ip_address, user_agent,
         institution_id, branch_id, expires_at, status_code, last_activity_at)
    VALUES
        (p_user_id, p_session_token, p_ip_address, p_user_agent,
         p_institution_id, p_branch_id,
         CURRENT_TIMESTAMP + (p_ttl_minutes || ' minutes')::INTERVAL,
         'ACTIVE', CURRENT_TIMESTAMP)
    RETURNING id INTO v_session_id;

    RETURN v_session_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 11. HELPER: touch a session (heartbeat)
-- ============================================================
CREATE OR REPLACE FUNCTION touch_user_session(
    p_session_token VARCHAR,
    p_extension_minutes INT DEFAULT 30
)
RETURNS BOOLEAN AS $$
DECLARE
    v_updated INT;
BEGIN
    UPDATE user_sessions
       SET last_activity_at = CURRENT_TIMESTAMP,
           expires_at       = CURRENT_TIMESTAMP + (p_extension_minutes || ' minutes')::INTERVAL
     WHERE session_token = p_session_token
       AND status_code   = 'ACTIVE'
       AND expires_at    > CURRENT_TIMESTAMP;

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated > 0;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 12. HELPER: end a session
-- ============================================================
CREATE OR REPLACE FUNCTION end_user_session(
    p_session_token VARCHAR,
    p_reason        VARCHAR DEFAULT 'LOGOUT',
    p_ended_by      UUID DEFAULT NULL
)
RETURNS BOOLEAN AS $$
DECLARE
    v_updated INT;
BEGIN
    UPDATE user_sessions
       SET status_code = 'ENDED',
           ended_at    = CURRENT_TIMESTAMP,
           end_reason  = p_reason,
           ended_by    = p_ended_by
     WHERE session_token = p_session_token
       AND status_code   = 'ACTIVE';

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated > 0;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 13. HELPER: revoke all sessions for a user
-- ============================================================
CREATE OR REPLACE FUNCTION revoke_all_user_sessions(
    p_user_id    UUID,
    p_reason     VARCHAR DEFAULT 'ADMIN_KILL',
    p_revoked_by UUID DEFAULT NULL
)
RETURNS INT AS $$
DECLARE
    v_count INT;
BEGIN
    UPDATE user_sessions
       SET status_code = 'REVOKED',
           ended_at    = CURRENT_TIMESTAMP,
           end_reason  = p_reason,
           ended_by    = p_revoked_by
     WHERE user_id     = p_user_id
       AND status_code = 'ACTIVE';

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 14. HELPER: validate a session token
-- ============================================================
CREATE OR REPLACE FUNCTION validate_session_token(p_session_token VARCHAR)
RETURNS UUID AS $$
    SELECT id
      FROM user_sessions
     WHERE session_token = p_session_token
       AND status_code   = 'ACTIVE'
       AND expires_at    > CURRENT_TIMESTAMP
     LIMIT 1;
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 15. HELPER: has a user reused one of their last N passwords?
-- ============================================================
CREATE OR REPLACE FUNCTION is_password_reused(
    p_user_id          UUID,
    p_new_password_hash TEXT,
    p_history_depth    INT DEFAULT 5
)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1
          FROM password_history
         WHERE user_id = p_user_id
           AND password_hash = p_new_password_hash
         ORDER BY changed_at DESC
         LIMIT p_history_depth
    );
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 16. HELPER: record a password change
-- ============================================================
CREATE OR REPLACE FUNCTION record_password_change(
    p_user_id          UUID,
    p_new_password_hash TEXT,
    p_reason           VARCHAR DEFAULT 'USER_INITIATED',
    p_changed_by       UUID DEFAULT NULL,
    p_ip               VARCHAR DEFAULT NULL,
    p_agent            VARCHAR DEFAULT NULL,
    p_history_depth    INT DEFAULT 5
)
RETURNS UUID AS $$
DECLARE
    v_history_id UUID;
BEGIN
    -- Enforce no-reuse policy
    IF is_password_reused(p_user_id, p_new_password_hash, p_history_depth) THEN
        RAISE EXCEPTION 'Password was used within the last % changes', p_history_depth;
    END IF;

    INSERT INTO password_history
        (user_id, password_hash, change_reason_code,
         changed_by, changed_from_ip, changed_from_agent, is_current)
    VALUES
        (p_user_id, p_new_password_hash, p_reason,
         p_changed_by, p_ip, p_agent, TRUE)
    RETURNING id INTO v_history_id;

    -- Also update the users.password_hash (source of truth for auth)
    UPDATE users
       SET password_hash = p_new_password_hash
     WHERE id = p_user_id;

    RETURN v_history_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 17. HELPER: log a security event
-- ============================================================
CREATE OR REPLACE FUNCTION log_security_event(
    p_user_id         UUID,
    p_event_type      VARCHAR,
    p_severity        VARCHAR DEFAULT 'INFO',
    p_ip_address      VARCHAR DEFAULT NULL,
    p_user_agent      VARCHAR DEFAULT NULL,
    p_session_id      UUID DEFAULT NULL,
    p_details         JSONB DEFAULT NULL,
    p_description     TEXT DEFAULT NULL,
    p_username_attempted VARCHAR DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_event_id UUID;
BEGIN
    INSERT INTO security_events
        (user_id, username_attempted,
         event_type_code, severity_code,
         ip_address, user_agent, session_id,
         details, description)
    VALUES
        (p_user_id, p_username_attempted,
         p_event_type, p_severity,
         p_ip_address, p_user_agent, p_session_id,
         p_details, p_description)
    RETURNING id INTO v_event_id;

    RETURN v_event_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 18. HELPER: count recent failed logins for a username/IP
--    Used to trigger lockout after N attempts.
-- ============================================================
CREATE OR REPLACE FUNCTION count_recent_failed_logins(
    p_username VARCHAR,
    p_ip       VARCHAR DEFAULT NULL,
    p_minutes  INT DEFAULT 15
)
RETURNS INT AS $$
    SELECT COUNT(*)
      FROM security_events
     WHERE event_type_code = 'LOGIN_FAILED'
       AND occurred_at >= CURRENT_TIMESTAMP - (p_minutes || ' minutes')::INTERVAL
       AND (username_attempted = p_username
            OR (p_ip IS NOT NULL AND ip_address = p_ip));
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 19. HELPER: is an account currently locked out?
-- ============================================================
CREATE OR REPLACE FUNCTION is_account_locked(
    p_username    VARCHAR,
    p_max_attempts INT DEFAULT 5,
    p_window_min  INT DEFAULT 15,
    p_lockout_min INT DEFAULT 30
)
RETURNS BOOLEAN AS $$
DECLARE
    v_failures INT;
    v_last_lock TIMESTAMP;
BEGIN
    -- Check for a recent lockout event
    SELECT MAX(occurred_at)
      INTO v_last_lock
      FROM security_events
     WHERE username_attempted = p_username
       AND event_type_code = 'ACCOUNT_LOCKED'
       AND occurred_at >= CURRENT_TIMESTAMP - (p_lockout_min || ' minutes')::INTERVAL;

    IF v_last_lock IS NOT NULL THEN
        RETURN TRUE;
    END IF;

    -- Count recent failures
    SELECT COUNT_recent_failed_logins(p_username, NULL, p_window_min) INTO v_failures;

    RETURN v_failures >= p_max_attempts;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 20. HELPER: log an access event
-- ============================================================
CREATE OR REPLACE FUNCTION log_access(
    p_user_id       UUID,
    p_action        VARCHAR,
    p_resource      VARCHAR,
    p_resource_id   UUID DEFAULT NULL,
    p_session_id    UUID DEFAULT NULL,
    p_institution_id UUID DEFAULT NULL,
    p_method_code   VARCHAR DEFAULT NULL,
    p_endpoint      VARCHAR DEFAULT NULL,
    p_ip_address    VARCHAR DEFAULT NULL,
    p_user_agent    VARCHAR DEFAULT NULL,
    p_is_successful BOOLEAN DEFAULT TRUE,
    p_http_status   INT DEFAULT 200,
    p_duration_ms   INT DEFAULT NULL,
    p_error_message TEXT DEFAULT NULL,
    p_old_value     JSONB DEFAULT NULL,
    p_new_value     JSONB DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_id UUID;
BEGIN
    INSERT INTO access_logs
        (user_id, session_id, institution_id,
         method_code, endpoint, action_code,
         resource, resource_id,
         is_successful, http_status_code, error_message,
         ip_address, user_agent, duration_ms,
         old_value, new_value)
    VALUES
        (p_user_id, p_session_id, p_institution_id,
         p_method_code, p_endpoint, p_action,
         p_resource, p_resource_id,
         p_is_successful, p_http_status, p_error_message,
         p_ip_address, p_user_agent, p_duration_ms,
         p_old_value, p_new_value)
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 21. HELPER: expire stale sessions
--    Typically called by a scheduled job (every few minutes).
-- ============================================================
CREATE OR REPLACE FUNCTION expire_stale_sessions()
RETURNS INT AS $$
DECLARE
    v_count INT;
BEGIN
    UPDATE user_sessions
       SET status_code = 'EXPIRED',
           ended_at    = CURRENT_TIMESTAMP,
           end_reason  = 'TIMEOUT'
     WHERE status_code = 'ACTIVE'
       AND expires_at <= CURRENT_TIMESTAMP;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 22. VIEW: active sessions
-- ============================================================
CREATE OR REPLACE VIEW v_active_sessions AS
SELECT
    us.id                    AS session_id,
    us.user_id,
    u.username,
    u.email,
    us.ip_address,
    us.user_agent,
    us.device_type_code,
    us.institution_id,
    us.branch_id,
    us.created_at,
    us.last_activity_at,
    us.expires_at,
    us.is_mfa_verified,
    us.status_code
FROM user_sessions us
JOIN users u ON u.id = us.user_id
WHERE us.status_code = 'ACTIVE'
  AND us.expires_at > CURRENT_TIMESTAMP
ORDER BY us.last_activity_at DESC;

-- ============================================================
-- 23. VIEW: recent security alerts
-- ============================================================
CREATE OR REPLACE VIEW v_recent_security_alerts AS
SELECT
    se.id,
    se.user_id,
    u.username,
    se.username_attempted,
    se.event_type_code,
    se.severity_code,
    se.ip_address,
    se.description,
    se.details,
    se.occurred_at
FROM security_events se
LEFT JOIN users u ON u.id = se.user_id
WHERE se.severity_code IN ('WARNING','ERROR','CRITICAL')
ORDER BY se.occurred_at DESC;

-- ============================================================
-- 24. VIEW: user security posture summary
-- ============================================================
CREATE OR REPLACE VIEW v_user_security_posture AS
SELECT
    u.id                AS user_id,
    u.username,
    u.email,
    u.is_active,
    -- Password
    (SELECT MAX(changed_at)
       FROM password_history
      WHERE user_id = u.id)                                AS last_password_change,
    -- 2FA
    EXISTS (SELECT 1 FROM two_factor_auth
             WHERE user_id = u.id AND status_code = 'ACTIVE') AS has_2fa,
    (SELECT COUNT(*) FROM two_factor_auth
      WHERE user_id = u.id AND status_code = 'ACTIVE')      AS mfa_method_count,
    -- Sessions
    (SELECT COUNT(*) FROM user_sessions
      WHERE user_id = u.id
        AND status_code = 'ACTIVE'
        AND expires_at > CURRENT_TIMESTAMP)                 AS active_session_count,
    -- Failed logins (last 24h)
    (SELECT COUNT(*) FROM security_events
      WHERE username_attempted = u.username
        AND event_type_code = 'LOGIN_FAILED'
        AND occurred_at >= CURRENT_TIMESTAMP - INTERVAL '24 hours') AS failed_logins_24h,
    -- Last login
    (SELECT MAX(login_at) FROM login_history WHERE user_id = u.id) AS last_login_at
FROM users u
ORDER BY u.username;

-- ============================================================
-- DONE
-- ============================================================