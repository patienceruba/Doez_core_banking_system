-- ============================================================
-- DOEZ CBS — Approvals / Workflow module
-- Depends on:
--   db_init_institution_module.sql  (institutions, roles, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (APPROVAL_ENTITY_TYPE,
--                                    APPROVAL_REQUEST_STATUS,
--                                    APPROVAL_DECISION,
--                                    APPROVAL_WORKFLOW_STATUS,
--                                    APPROVAL_STEP_STATUS)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_approvals_module.sql
-- ============================================================

-- ============================================================
-- 1. APPROVAL WORKFLOWS
--    Named, reusable workflow template. One active workflow
--    per (institution, entity_type) is the typical setup.
-- ============================================================
CREATE TABLE approval_workflows (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,

    code                  VARCHAR(30)  NOT NULL,
    name                  VARCHAR(150) NOT NULL,
    description           TEXT,

    entity_type_code      VARCHAR(50) NOT NULL,
    entity_type_domain    VARCHAR(50)
                          GENERATED ALWAYS AS ('APPROVAL_ENTITY_TYPE') STORED,

    -- Behaviour flags
    auto_approve_below    NUMERIC(20,4) CHECK (auto_approve_below >= 0),
    allow_self_approval   BOOLEAN NOT NULL DEFAULT FALSE,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('APPROVAL_WORKFLOW_STATUS') STORED,

    created_by            UUID,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT approval_workflows_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT approval_workflows_fk_to_entity_type
        FOREIGN KEY (entity_type_domain, entity_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT approval_workflows_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT approval_workflows_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_approval_workflow_code
        UNIQUE (institution_id, code)
);

CREATE INDEX idx_approval_workflows_inst ON approval_workflows(institution_id);
CREATE INDEX idx_approval_workflows_type ON approval_workflows(entity_type_code);

-- Only one active workflow per (institution, entity_type)
CREATE UNIQUE INDEX uq_approval_workflow_active
    ON approval_workflows(institution_id, entity_type_code)
    WHERE is_active = TRUE;

CREATE TRIGGER trg_approval_workflows_updated
    BEFORE UPDATE ON approval_workflows
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. APPROVAL WORKFLOW STEPS
--    Ordered steps within a workflow. Each step is assigned to
--    a role (any user with that role can act).
-- ============================================================
CREATE TABLE approval_workflow_steps (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    approval_workflow_id     UUID NOT NULL,

    step_order               INT NOT NULL CHECK (step_order > 0),
    name                     VARCHAR(100) NOT NULL,
    description              TEXT,

    role_id                  UUID NOT NULL,

    -- Optional: amount threshold above which this step is required
    min_amount               NUMERIC(20,4) CHECK (min_amount >= 0),
    max_amount               NUMERIC(20,4) CHECK (max_amount >= 0),

    -- If TRUE, rejection at this step immediately rejects the request
    -- If FALSE, rejection bounces it back to the previous step
    is_final                 BOOLEAN NOT NULL DEFAULT TRUE,

    -- If TRUE, this step can be skipped if not required
    is_optional              BOOLEAN NOT NULL DEFAULT FALSE,

    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT approval_workflow_steps_fk_to_workflow
        FOREIGN KEY (approval_workflow_id)
        REFERENCES approval_workflows(id) ON DELETE CASCADE,

    CONSTRAINT approval_workflow_steps_fk_to_role
        FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT,

    CONSTRAINT uq_approval_workflow_step_order
        UNIQUE (approval_workflow_id, step_order),

    CONSTRAINT chk_approval_step_amounts
        CHECK (max_amount IS NULL OR min_amount IS NULL OR max_amount >= min_amount)
);

CREATE INDEX idx_approval_workflow_steps_workflow ON approval_workflow_steps(approval_workflow_id);
CREATE INDEX idx_approval_workflow_steps_role     ON approval_workflow_steps(role_id);

CREATE TRIGGER trg_approval_workflow_steps_updated
    BEFORE UPDATE ON approval_workflow_steps
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. APPROVAL REQUESTS
--    An instance of a workflow run against a specific entity.
--    entity_type + entity_id are polymorphic (soft reference).
-- ============================================================
CREATE TABLE approval_requests (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    institution_id        UUID NOT NULL,
    approval_workflow_id  UUID NOT NULL,

    entity_type_code      VARCHAR(50) NOT NULL,
    entity_type_domain    VARCHAR(50)
                          GENERATED ALWAYS AS ('APPROVAL_ENTITY_TYPE') STORED,

    entity_id             UUID NOT NULL,       -- soft polymorphic reference

    -- Optional snapshot of the subject's key field for reporting
    amount                NUMERIC(20,4) CHECK (amount IS NULL OR amount >= 0),
    currency_code         VARCHAR(5),

    requested_by          UUID NOT NULL,
    requested_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    request_narrative     TEXT,

    status_code           VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    status_domain         VARCHAR(50)
                          GENERATED ALWAYS AS ('APPROVAL_REQUEST_STATUS') STORED,

    -- Current position in the workflow
    current_step_order    INT,

    -- Terminal timestamps
    completed_at          TIMESTAMP,
    cancelled_at          TIMESTAMP,
    cancelled_by          UUID,
    cancellation_reason   TEXT,

    -- Idempotency / duplicate protection
    external_reference    VARCHAR(100),

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT approval_requests_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT approval_requests_fk_to_workflow
        FOREIGN KEY (approval_workflow_id) REFERENCES approval_workflows(id) ON DELETE RESTRICT,

    CONSTRAINT approval_requests_fk_to_entity_type
        FOREIGN KEY (entity_type_domain, entity_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT approval_requests_fk_to_requester
        FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE RESTRICT,

    CONSTRAINT approval_requests_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT approval_requests_fk_to_cancelled_by
        FOREIGN KEY (cancelled_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT approval_requests_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT
);

CREATE INDEX idx_approval_requests_inst        ON approval_requests(institution_id);
CREATE INDEX idx_approval_requests_workflow    ON approval_requests(approval_workflow_id);
CREATE INDEX idx_approval_requests_entity      ON approval_requests(entity_type_code, entity_id);
CREATE INDEX idx_approval_requests_status      ON approval_requests(status_code);
CREATE INDEX idx_approval_requests_requester   ON approval_requests(requested_by);
CREATE INDEX idx_approval_requests_created     ON approval_requests(requested_at DESC);

-- Only one in-flight request per (entity_type, entity_id)
CREATE UNIQUE INDEX uq_approval_request_pending
    ON approval_requests(entity_type_code, entity_id)
    WHERE status_code IN ('PENDING','IN_PROGRESS','ESCALATED');

-- Prevent duplicate submissions with the same external ref
CREATE UNIQUE INDEX uq_approval_request_ext_ref
    ON approval_requests(institution_id, external_reference)
    WHERE external_reference IS NOT NULL;

CREATE TRIGGER trg_approval_requests_updated
    BEFORE UPDATE ON approval_requests
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. APPROVAL ACTIONS
--    Append-only log of every decision made on a request.
--    One action per (request, step).
-- ============================================================
CREATE TABLE approval_actions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    approval_request_id   UUID NOT NULL,
    step_id               UUID NOT NULL,       -- refers to a template step

    actor_id              UUID NOT NULL,

    decision_code         VARCHAR(50) NOT NULL,
    decision_domain       VARCHAR(50)
                          GENERATED ALWAYS AS ('APPROVAL_DECISION') STORED,

    step_status_code      VARCHAR(50) NOT NULL,
    step_status_domain    VARCHAR(50)
                          GENERATED ALWAYS AS ('APPROVAL_STEP_STATUS') STORED,

    comments              TEXT,
    acted_at              TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- If a step is skipped/delegated, track who/why
    delegated_to          UUID,
    skip_reason           TEXT,

    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT approval_actions_fk_to_request
        FOREIGN KEY (approval_request_id) REFERENCES approval_requests(id) ON DELETE CASCADE,

    CONSTRAINT approval_actions_fk_to_step
        FOREIGN KEY (step_id) REFERENCES approval_workflow_steps(id) ON DELETE RESTRICT,

    CONSTRAINT approval_actions_fk_to_actor
        FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE RESTRICT,

    CONSTRAINT approval_actions_fk_to_delegate
        FOREIGN KEY (delegated_to) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT approval_actions_fk_to_decision
        FOREIGN KEY (decision_domain, decision_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT approval_actions_fk_to_step_status
        FOREIGN KEY (step_status_domain, step_status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    -- One action per request per step
    CONSTRAINT uq_approval_action_step
        UNIQUE (approval_request_id, step_id)
);

CREATE INDEX idx_approval_actions_request ON approval_actions(approval_request_id);
CREATE INDEX idx_approval_actions_step    ON approval_actions(step_id);
CREATE INDEX idx_approval_actions_actor   ON approval_actions(actor_id);
CREATE INDEX idx_approval_actions_date    ON approval_actions(acted_at DESC);

-- ============================================================
-- 5. AUTHORIZATION LIMITS
--    Per-role maximum amount the role can approve for a given
--    transaction type (consulted by the application before allowing
--    an approval, and by the DB via helper functions).
-- ============================================================
CREATE TABLE authorization_limits (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id           UUID NOT NULL,
    role_id                  UUID NOT NULL,

    transaction_type_code    VARCHAR(50) NOT NULL,
    transaction_type_domain  VARCHAR(50)
                             GENERATED ALWAYS AS ('TRANSACTION_TYPE') STORED,

    currency_code            VARCHAR(5),

    max_amount               NUMERIC(20,4) NOT NULL CHECK (max_amount >= 0),
    min_amount               NUMERIC(20,4) NOT NULL DEFAULT 0 CHECK (min_amount >= 0),

    -- If TRUE, this is a hard cap regardless of any other role
    is_hard_limit            BOOLEAN NOT NULL DEFAULT TRUE,

    is_active                BOOLEAN NOT NULL DEFAULT TRUE,

    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT authorization_limits_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT authorization_limits_fk_to_role
        FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,

    CONSTRAINT authorization_limits_fk_to_type
        FOREIGN KEY (transaction_type_domain, transaction_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT authorization_limits_fk_to_currency
        FOREIGN KEY (currency_code) REFERENCES currencies(code) ON DELETE RESTRICT,

    CONSTRAINT uq_authorization_limit
        UNIQUE (institution_id, role_id, transaction_type_code, currency_code),

    CONSTRAINT chk_authorization_limit_amounts
        CHECK (max_amount >= min_amount)
);

CREATE INDEX idx_authorization_limits_inst  ON authorization_limits(institution_id);
CREATE INDEX idx_authorization_limits_role  ON authorization_limits(role_id);
CREATE INDEX idx_authorization_limits_type  ON authorization_limits(transaction_type_code);

CREATE TRIGGER trg_authorization_limits_updated
    BEFORE UPDATE ON authorization_limits
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 6. TRIGGER: validate an approval action before insert
--    - request must be in a non-terminal status
--    - step must be the current pending step (order enforcement)
--    - actor must not be the original requester unless allowed
--    - actor must hold the required role
-- ============================================================
CREATE OR REPLACE FUNCTION validate_approval_action()
RETURNS TRIGGER AS $$
DECLARE
    v_req      RECORD;
    v_step     RECORD;
    v_workflow RECORD;
    v_user_has_role BOOLEAN;
    v_current_order INT;
BEGIN
    SELECT * INTO v_req FROM approval_requests WHERE id = NEW.approval_request_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Approval request % not found', NEW.approval_request_id;
    END IF;

    IF v_req.status_code IN ('APPROVED','REJECTED','CANCELLED','EXPIRED') THEN
        RAISE EXCEPTION 'Cannot act on a terminal approval request (status=%)',
            v_req.status_code;
    END IF;

    SELECT * INTO v_step FROM approval_workflow_steps WHERE id = NEW.step_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Workflow step % not found', NEW.step_id;
    END IF;

    IF v_step.approval_workflow_id <> v_req.approval_workflow_id THEN
        RAISE EXCEPTION 'Step % does not belong to workflow %',
            NEW.step_id, v_req.approval_workflow_id;
    END IF;

    -- Enforce step order: the step being acted on must be the current one
    v_current_order := COALESCE(v_req.current_step_order, 0);

    IF v_step.step_order > v_current_order THEN
        -- Allow if it IS the next pending step (v_current_order + 1)
        IF v_step.step_order <> v_current_order + 1 THEN
            RAISE EXCEPTION 'Cannot act on step % before step %',
                v_step.step_order, v_current_order + 1;
        END IF;
    ELSIF v_step.step_order < v_current_order THEN
        RAISE EXCEPTION 'Step % has already been acted on', v_step.step_order;
    END IF;

    -- Self-approval check
    SELECT * INTO v_workflow FROM approval_workflows
     WHERE id = v_req.approval_workflow_id;

    IF NOT v_workflow.allow_self_approval
       AND NEW.actor_id = v_req.requested_by THEN
        RAISE EXCEPTION 'Self-approval is not allowed for workflow %',
            v_workflow.code;
    END IF;

    -- Role check: does the actor hold the required role?
    SELECT EXISTS (
        SELECT 1
          FROM user_roles ur
         WHERE ur.user_id = NEW.actor_id
           AND ur.role_id = v_step.role_id
    ) INTO v_user_has_role;

    IF NOT v_user_has_role THEN
        RAISE EXCEPTION 'User % does not hold the required role for step %',
            NEW.actor_id, v_step.step_order;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_approval_actions_validate
    BEFORE INSERT ON approval_actions
    FOR EACH ROW EXECUTE FUNCTION validate_approval_action();

-- ============================================================
-- 7. TRIGGER: progress the request when an action is inserted
-- ============================================================
CREATE OR REPLACE FUNCTION progress_approval_request()
RETURNS TRIGGER AS $$
DECLARE
    v_req          RECORD;
    v_step         RECORD;
    v_max_step     INT;
    v_next_step    INT;
    v_any_rejected BOOLEAN;
    v_new_status   VARCHAR(50);
BEGIN
    SELECT * INTO v_req FROM approval_requests WHERE id = NEW.approval_request_id;
    SELECT * INTO v_step FROM approval_workflow_steps WHERE id = NEW.step_id;

    -- Highest step order in this workflow
    SELECT COALESCE(MAX(step_order), 0)
      INTO v_max_step
      FROM approval_workflow_steps
     WHERE approval_workflow_id = v_req.approval_workflow_id;

    -- If the request already reached the max step order, complete it
    IF NEW.decision_code = 'APPROVED' THEN
        -- Look for the next step in the workflow
        SELECT MIN(step_order)
          INTO v_next_step
          FROM approval_workflow_steps
         WHERE approval_workflow_id = v_req.approval_workflow_id
           AND step_order > v_step.step_order;

        IF v_next_step IS NULL THEN
            -- No more steps → request is APPROVED
            UPDATE approval_requests
               SET status_code        = 'APPROVED',
                   current_step_order = v_max_step,
                   completed_at       = CURRENT_TIMESTAMP
             WHERE id = NEW.approval_request_id;
        ELSE
            UPDATE approval_requests
               SET status_code        = 'IN_PROGRESS',
                   current_step_order = v_step.step_order
             WHERE id = NEW.approval_request_id;
        END IF;

    ELSIF NEW.decision_code = 'REJECTED' THEN
        IF v_step.is_final THEN
            UPDATE approval_requests
               SET status_code        = 'REJECTED',
                   current_step_order = v_step.step_order,
                   completed_at       = CURRENT_TIMESTAMP
             WHERE id = NEW.approval_request_id;
        ELSE
            -- Bounce back: reset current_step to the previous step
            UPDATE approval_requests
               SET status_code        = 'PENDING',
                   current_step_order = GREATEST(v_step.step_order - 1, 0)
             WHERE id = NEW.approval_request_id;
        END IF;

    ELSIF NEW.decision_code IN ('SKIPPED','DEFERRED') THEN
        -- No status change to the request; keep current_step_order at the step acted on
        UPDATE approval_requests
           SET current_step_order = v_step.step_order
         WHERE id = NEW.approval_request_id;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_approval_actions_progress
    AFTER INSERT ON approval_actions
    FOR EACH ROW EXECUTE FUNCTION progress_approval_request();

-- ============================================================
-- 8. TRIGGER: on request creation, initialise current_step_order
-- ============================================================
CREATE OR REPLACE FUNCTION init_approval_request()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.current_step_order IS NULL THEN
        NEW.current_step_order := 0;   -- ready to act on step 1
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_approval_requests_init
    BEFORE INSERT ON approval_requests
    FOR EACH ROW EXECUTE FUNCTION init_approval_request();

-- ============================================================
-- 9. HELPER: pick the active workflow for an entity type + amount
-- ============================================================
CREATE OR REPLACE FUNCTION pick_workflow(
    p_institution_id UUID,
    p_entity_type    VARCHAR,
    p_amount         NUMERIC DEFAULT NULL
)
RETURNS UUID AS $$
    SELECT id
      FROM approval_workflows
     WHERE institution_id   = p_institution_id
       AND entity_type_code = p_entity_type
       AND is_active        = TRUE
       AND status_code      = 'ACTIVE'
       AND (auto_approve_below IS NULL OR p_amount IS NULL
            OR p_amount >= auto_approve_below)
     ORDER BY auto_approve_below ASC NULLS FIRST
     LIMIT 1;
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 10. HELPER: does a user hold the role required for a step?
-- ============================================================
CREATE OR REPLACE FUNCTION user_can_act_on_step(
    p_user_id UUID,
    p_step_id UUID
)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1
          FROM approval_workflow_steps s
          JOIN user_roles ur ON ur.role_id = s.role_id
         WHERE s.id = p_step_id
           AND ur.user_id = p_user_id
    );
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 11. HELPER: current pending step (or NULL if complete)
-- ============================================================
CREATE OR REPLACE FUNCTION current_pending_step(p_request_id UUID)
RETURNS UUID AS $$
DECLARE
    v_req   RECORD;
    v_step  UUID;
BEGIN
    SELECT * INTO v_req FROM approval_requests WHERE id = p_request_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Request % not found', p_request_id;
    END IF;

    IF v_req.status_code IN ('APPROVED','REJECTED','CANCELLED','EXPIRED') THEN
        RETURN NULL;
    END IF;

    SELECT id INTO v_step
      FROM approval_workflow_steps
     WHERE approval_workflow_id = v_req.approval_workflow_id
       AND step_order = COALESCE(v_req.current_step_order, 0) + 1
     LIMIT 1;

    RETURN v_step;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================
-- 12. HELPER: submit a request for approval (workflow auto-picked)
-- ============================================================
CREATE OR REPLACE FUNCTION submit_approval_request(
    p_institution_id     UUID,
    p_entity_type        VARCHAR,
    p_entity_id          UUID,
    p_amount             NUMERIC,
    p_currency_code      VARCHAR,
    p_requested_by       UUID,
    p_narrative          TEXT DEFAULT NULL,
    p_external_reference VARCHAR DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_workflow_id  UUID;
    v_request_id   UUID;
    v_auto_below   NUMERIC(20,4);
BEGIN
    v_workflow_id := pick_workflow(p_institution_id, p_entity_type, p_amount);

    IF v_workflow_id IS NULL THEN
        RAISE EXCEPTION 'No active approval workflow for institution %, entity type %',
            p_institution_id, p_entity_type;
    END IF;

    -- Auto-approve if amount is below the workflow's threshold
    SELECT auto_approve_below INTO v_auto_below
      FROM approval_workflows WHERE id = v_workflow_id;

    INSERT INTO approval_requests
        (institution_id, approval_workflow_id,
         entity_type_code, entity_id,
         amount, currency_code,
         requested_by, request_narrative,
         status_code, current_step_order,
         external_reference,
         completed_at)
    VALUES
        (p_institution_id, v_workflow_id,
         p_entity_type, p_entity_id,
         p_amount, p_currency_code,
         p_requested_by, p_narrative,
         CASE WHEN v_auto_below IS NOT NULL AND p_amount < v_auto_below
              THEN 'APPROVED' ELSE 'PENDING' END,
         0,
         p_external_reference,
         CASE WHEN v_auto_below IS NOT NULL AND p_amount < v_auto_below
              THEN CURRENT_TIMESTAMP ELSE NULL END)
    RETURNING id INTO v_request_id;

    RETURN v_request_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 13. HELPER: record an approval action
-- ============================================================
CREATE OR REPLACE FUNCTION record_approval_action(
    p_request_id UUID,
    p_step_id    UUID,
    p_actor_id   UUID,
    p_decision   VARCHAR,
    p_comments   TEXT DEFAULT NULL,
    p_delegated_to UUID DEFAULT NULL,
    p_skip_reason TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_action_id UUID;
BEGIN
    INSERT INTO approval_actions
        (approval_request_id, step_id, actor_id,
         decision_code, step_status_code,
         comments, delegated_to, skip_reason)
    VALUES
        (p_request_id, p_step_id, p_actor_id,
         p_decision,
         CASE p_decision
             WHEN 'APPROVED' THEN 'APPROVED'
             WHEN 'REJECTED' THEN 'REJECTED'
             WHEN 'SKIPPED'  THEN 'SKIPPED'
             WHEN 'DEFERRED' THEN 'PENDING'
             ELSE 'PENDING'
         END,
         p_comments, p_delegated_to, p_skip_reason)
    RETURNING id INTO v_action_id;

    RETURN v_action_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 14. HELPER: cancel a request
-- ============================================================
CREATE OR REPLACE FUNCTION cancel_approval_request(
    p_request_id UUID,
    p_cancelled_by UUID,
    p_reason     TEXT
)
RETURNS VOID AS $$
BEGIN
    UPDATE approval_requests
       SET status_code         = 'CANCELLED',
           cancelled_at        = CURRENT_TIMESTAMP,
           cancelled_by        = p_cancelled_by,
           cancellation_reason = p_reason
     WHERE id = p_request_id
       AND status_code NOT IN ('APPROVED','REJECTED','CANCELLED');
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 15. HELPER: check that a user can approve an amount for a type
--     Uses authorization_limits across all of the user's roles.
-- ============================================================
CREATE OR REPLACE FUNCTION user_can_approve_amount(
    p_user_id               UUID,
    p_institution_id        UUID,
    p_transaction_type_code VARCHAR,
    p_amount                NUMERIC,
    p_currency_code         VARCHAR DEFAULT NULL
)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1
          FROM authorization_limits al
          JOIN user_roles ur ON ur.role_id = al.role_id
         WHERE ur.user_id           = p_user_id
           AND al.institution_id    = p_institution_id
           AND al.transaction_type_code = p_transaction_type_code
           AND al.is_active         = TRUE
           AND p_amount            <= al.max_amount
           AND p_amount            >= al.min_amount
           AND (p_currency_code IS NULL
                OR al.currency_code IS NULL
                OR al.currency_code = p_currency_code)
    );
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 16. VIEW: pending approvals per user (actionable queue)
-- ============================================================
CREATE OR REPLACE VIEW v_pending_approvals AS
SELECT
    ar.id                   AS request_id,
    ar.institution_id,
    ar.entity_type_code,
    ar.entity_id,
    ar.amount,
    ar.currency_code,
    ar.status_code          AS request_status,
    ar.current_step_order,
    ar.requested_by,
    ar.requested_at,
    ar.request_narrative,
    s.id                    AS pending_step_id,
    s.step_order            AS pending_step_order,
    s.name                  AS pending_step_name,
    s.role_id               AS required_role_id,
    r.name                  AS required_role_name,
    s.min_amount            AS step_min_amount,
    s.max_amount            AS step_max_amount
FROM approval_requests ar
JOIN approval_workflow_steps s
     ON s.approval_workflow_id = ar.approval_workflow_id
    AND s.step_order = ar.current_step_order + 1
LEFT JOIN roles r ON r.id = s.role_id
WHERE ar.status_code IN ('PENDING','IN_PROGRESS','ESCALATED');

-- ============================================================
-- 17. VIEW: full audit trail per request
-- ============================================================
CREATE OR REPLACE VIEW v_approval_audit_trail AS
SELECT
    ar.id                  AS request_id,
    ar.entity_type_code,
    ar.entity_id,
    ar.status_code         AS request_status,
    ar.requested_at,
    ur.username            AS requested_by_username,
    a.acted_at,
    s.step_order,
    s.name                 AS step_name,
    a.decision_code,
    a.comments,
    au.username            AS actor_username,
    du.username            AS delegated_to_username
FROM approval_requests ar
JOIN approval_actions a  ON a.approval_request_id = ar.id
JOIN approval_workflow_steps s ON s.id = a.step_id
LEFT JOIN users ur ON ur.id = ar.requested_by
LEFT JOIN users au ON au.id = a.actor_id
LEFT JOIN users du ON du.id = a.delegated_to
ORDER BY ar.id, s.step_order, a.acted_at;

-- ============================================================
-- DONE
-- ============================================================