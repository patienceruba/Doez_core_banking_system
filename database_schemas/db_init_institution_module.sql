-- ============================================================
-- DOEZ CBS — Institution module (bootstrap + institution tables)
-- Run: psql -U postgres -f db_init_institution_module.sql
-- Then: psql -U doez_cbs_user -d doez_cbs_db -f db_load_lookups.sql
-- ============================================================

CREATE USER doez_cbs_user WITH PASSWORD 'Star12';
CREATE DATABASE doez_cbs_db OWNER doez_cbs_user;

\c doez_cbs_db

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

SET ROLE doez_cbs_user;

-- ============================================================
-- HELPER: auto-update updated_at
-- ============================================================
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- LOOKUP VALUES (CSV-driven)
-- ============================================================
CREATE TABLE lookup_values (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    domain       VARCHAR(50)  NOT NULL,
    code         VARCHAR(50)  NOT NULL,
    name         VARCHAR(255) NOT NULL,
    description  TEXT,
    sort_order   INT     NOT NULL DEFAULT 0,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_lookup_domain_code UNIQUE (domain, code)
);

CREATE INDEX idx_lookup_domain ON lookup_values(domain);

CREATE TRIGGER trg_lookup_values_updated
    BEFORE UPDATE ON lookup_values
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- INSTITUTIONS
-- ============================================================
CREATE TABLE institutions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(255) NOT NULL,
    code            VARCHAR(50)  UNIQUE,
    license_number  VARCHAR(100) UNIQUE,
    currency_code   VARCHAR(5),                      -- FK added by currencies module
    status_code     VARCHAR(50) NOT NULL,
    status_domain   VARCHAR(50) GENERATED ALWAYS AS ('INSTITUTION_STATUS') STORED,
    logo            VARCHAR(255),
    address         VARCHAR(255),
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT institutions_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code)
        ON DELETE RESTRICT
);

CREATE TRIGGER trg_institutions_updated
    BEFORE UPDATE ON institutions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- INSTITUTION SETTINGS
-- ============================================================
CREATE TABLE institution_settings (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id   UUID NOT NULL,
    settings_key     VARCHAR(255) NOT NULL,
    settings_value   TEXT,
    created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT institution_fk_to_institution_settings
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,

    CONSTRAINT institution_settings_unique_key UNIQUE (institution_id, settings_key)
);
CREATE INDEX idx_institution_settings_inst ON institution_settings(institution_id);
CREATE TRIGGER trg_institution_settings_updated
    BEFORE UPDATE ON institution_settings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- DEPARTMENTS
-- ============================================================
CREATE TABLE departments (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id        UUID NOT NULL,
    name                  VARCHAR(255) NOT NULL,
    parent_department_id  UUID,
    token_expiry_minutes  INTEGER NOT NULL DEFAULT 60,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT institution_fk_to_departments
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
    CONSTRAINT department_fk_to_parent
        FOREIGN KEY (parent_department_id) REFERENCES departments(id) ON DELETE SET NULL
);
CREATE INDEX idx_departments_inst   ON departments(institution_id);
CREATE INDEX idx_departments_parent ON departments(parent_department_id);
CREATE TRIGGER trg_departments_updated
    BEFORE UPDATE ON departments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- BRANCHES
-- ============================================================
CREATE TABLE branches (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id  UUID NOT NULL,
    name            VARCHAR(255) NOT NULL,
    code            VARCHAR(10)  NOT NULL,
    opened_date     TIMESTAMP,
    status_code     VARCHAR(50) NOT NULL,
    status_domain   VARCHAR(50) GENERATED ALWAYS AS ('BRANCH_STATUS') STORED,
    is_open         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT institution_fk_to_branches
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
    CONSTRAINT branches_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,
    CONSTRAINT uq_branch_code_per_inst UNIQUE (institution_id, code)
);
CREATE INDEX idx_branches_inst ON branches(institution_id);
CREATE TRIGGER trg_branches_updated
    BEFORE UPDATE ON branches
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- EMPLOYEES
-- ============================================================
CREATE TABLE employees (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id     UUID NOT NULL,
    branch_id          UUID,
    department_id      UUID,
    employee_number    VARCHAR(20) NOT NULL,
    f_name             VARCHAR(100) NOT NULL,
    l_name             VARCHAR(100),
    hire_date          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    job_title          VARCHAR(100),
    national_identity  VARCHAR(16) UNIQUE,
    status_code        VARCHAR(50) NOT NULL,
    status_domain      VARCHAR(50) GENERATED ALWAYS AS ('EMPLOYEE_STATUS') STORED,
    created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT institution_fk_to_employee
        FOREIGN KEY (institution_id) REFERENCES institutions(id),
    CONSTRAINT branch_fk_to_employee
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,
    CONSTRAINT department_fk_to_employee
        FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
    CONSTRAINT employees_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,
    CONSTRAINT uq_employee_number_per_inst UNIQUE (institution_id, employee_number)
);
CREATE INDEX idx_employees_inst   ON employees(institution_id);
CREATE INDEX idx_employees_branch ON employees(branch_id);
CREATE INDEX idx_employees_dept   ON employees(department_id);
CREATE TRIGGER trg_employees_updated
    BEFORE UPDATE ON employees
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- USERS
-- ============================================================
CREATE TABLE users (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id    UUID NOT NULL,
    username       VARCHAR(50)  NOT NULL UNIQUE,
    email          VARCHAR(100) UNIQUE,
    password_hash  TEXT NOT NULL,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at  TIMESTAMP,
    created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT employee_fk_to_users
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT,
    CONSTRAINT uq_user_employee UNIQUE (employee_id)
);
CREATE INDEX idx_users_employee ON users(employee_id);
CREATE TRIGGER trg_users_updated
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- AUDIT LOGS
-- ============================================================
CREATE TABLE audit_logs (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID,
    action       VARCHAR(50)  NOT NULL,
    entity_type  VARCHAR(100) NOT NULL,
    entity_id    UUID,
    old_value    JSONB,
    new_value    JSONB,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT user_fk_to_audit_logs
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_audit_logs_user   ON audit_logs(user_id);
CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

-- ============================================================
-- LOGIN HISTORY
-- ============================================================
CREATE TABLE login_history (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL,
    login_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    logout_at      TIMESTAMP,
    ip_address     VARCHAR(45),
    status_code    VARCHAR(50) NOT NULL,
    status_domain  VARCHAR(50) GENERATED ALWAYS AS ('LOGIN_STATUS') STORED,

    CONSTRAINT user_fk_to_login_history
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT login_history_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);
CREATE INDEX idx_login_history_user ON login_history(user_id);

-- ============================================================
-- USER BRANCHES
-- ============================================================
CREATE TABLE user_branches (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL,
    branch_id   UUID NOT NULL,
    is_default  BOOLEAN NOT NULL DEFAULT FALSE,

    CONSTRAINT user_fk_to_user_branch
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT branch_fk_to_user_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,
    CONSTRAINT uq_user_branch UNIQUE (user_id, branch_id)
);
CREATE INDEX idx_user_branches_user   ON user_branches(user_id);
CREATE INDEX idx_user_branches_branch ON user_branches(branch_id);
CREATE UNIQUE INDEX uq_user_default_branch
    ON user_branches(user_id) WHERE is_default = TRUE;

-- ============================================================
-- ROLES / PERMISSIONS
-- ============================================================
CREATE TABLE roles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id  UUID NOT NULL,
    name            VARCHAR(255) NOT NULL,
    description     TEXT,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT institution_fk_to_role
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
    CONSTRAINT uq_role_name_per_inst UNIQUE (institution_id, name)
);
CREATE INDEX idx_roles_inst ON roles(institution_id);

CREATE TABLE permissions (
    id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code    VARCHAR(100) NOT NULL UNIQUE,
    name    VARCHAR(100) NOT NULL,
    module  VARCHAR(100) NOT NULL
);

CREATE TABLE user_roles (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL,
    role_id      UUID NOT NULL,
    assigned_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT user_fk_to_user_roles
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT role_fk_to_user_roles
        FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
    CONSTRAINT uq_user_role UNIQUE (user_id, role_id)
);
CREATE INDEX idx_user_roles_user ON user_roles(user_id);
CREATE INDEX idx_user_roles_role ON user_roles(role_id);

CREATE TABLE role_permissions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id        UUID NOT NULL,
    permission_id  UUID NOT NULL,

    CONSTRAINT role_fk_to_role_permissions
        FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
    CONSTRAINT permission_fk_to_role_permissions
        FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE,
    CONSTRAINT uq_role_permission UNIQUE (role_id, permission_id)
);
CREATE INDEX idx_role_permissions_role ON role_permissions(role_id);
CREATE INDEX idx_role_permissions_perm ON role_permissions(permission_id);

-- ============================================================
-- DONE — run db_load_lookups.sql next
-- ============================================================