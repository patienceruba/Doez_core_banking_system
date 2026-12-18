import uuid
from datetime import datetime
from sqlalchemy import (
    Column, String, Text, Integer, Boolean, DateTime, ForeignKey, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from app.database import Base
import app.gl.models  # noqa: F401 - Register ChartOfAccount in Base mapper registry


class LookupValue(Base):
    __tablename__ = "lookup_values"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    domain = Column(String(50), nullable=False, index=True)
    code = Column(String(50), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("domain", "code", name="uq_lookup_domain_code"),
    )


class Institution(Base):
    __tablename__ = "institutions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(255), nullable=False)
    code = Column(String(50), unique=True, nullable=True)
    license_number = Column(String(100), unique=True, nullable=True)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=True)
    status_code = Column(String(50), nullable=False, default="ACTIVE")
    status_domain = Column(String(50), nullable=False, default="INSTITUTION_STATUS")
    logo = Column(Text, nullable=True)
    address = Column(String(255), nullable=True)
    subscribed_modules = Column(JSONB, default=list, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    opened_date = Column(DateTime, default=datetime.utcnow)
    closed_date = Column(DateTime, nullable=True, default=None)
    settings = relationship("InstitutionSetting", back_populates="institution", cascade="all, delete-orphan")
    departments = relationship("Department", back_populates="institution", cascade="all, delete-orphan")
    branches = relationship("Branch", back_populates="institution", cascade="all, delete-orphan")
    employees = relationship("Employee", back_populates="institution")
    roles = relationship("Role", back_populates="institution", cascade="all, delete-orphan")


class InstitutionSetting(Base):
    __tablename__ = "institution_settings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    settings_key = Column(String(255), nullable=False)
    settings_value = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    institution = relationship("Institution", back_populates="settings")

    __table_args__ = (
        UniqueConstraint("institution_id", "settings_key", name="institution_settings_unique_key"),
    )


class Department(Base):
    __tablename__ = "departments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    parent_department_id = Column(UUID(as_uuid=True), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True, index=True)
    token_expiry_minutes = Column(Integer, nullable=False, default=60)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    institution = relationship("Institution", back_populates="departments")
    parent = relationship("Department", remote_side=[id], backref="sub_departments")
    employees = relationship("Employee", back_populates="department")
    department_permissions = relationship("DepartmentPermission", back_populates="department", cascade="all, delete-orphan")



class Branch(Base):
    __tablename__ = "branches"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    code = Column(String(10), nullable=False)
    opened_date = Column(DateTime, default=datetime.utcnow)
    status_code = Column(String(50), nullable=False, default="ACTIVE")
    status_domain = Column(String(50), nullable=False, default="BRANCH_STATUS")
    is_open = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    institution = relationship("Institution", back_populates="branches")
    employees = relationship("Employee", back_populates="branch")
    user_branches = relationship("UserBranch", back_populates="branch", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_branch_code_per_inst"),
    )


class Employee(Base):
    __tablename__ = "employees"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)
    department_id = Column(UUID(as_uuid=True), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True, index=True)
    employee_number = Column(String(20), nullable=False)
    f_name = Column(String(100), nullable=False)
    l_name = Column(String(100), nullable=True)
    hire_date = Column(DateTime, default=datetime.utcnow)
    job_title = Column(String(100), nullable=True)
    national_identity = Column(String(16), unique=True, nullable=True)
    physical_address = Column(Text, nullable=True)
    profile_image = Column(Text, nullable=True)
    status_code = Column(String(50), nullable=False, default="ACTIVE")
    status_domain = Column(String(50), nullable=False, default="EMPLOYEE_STATUS")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    institution = relationship("Institution", back_populates="employees")
    branch = relationship("Branch", back_populates="employees")
    department = relationship("Department", back_populates="employees")
    user = relationship("User", back_populates="employee", uselist=False)

    __table_args__ = (
        UniqueConstraint("institution_id", "employee_number", name="uq_employee_number_per_inst"),
    )


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    employee_id = Column(UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), unique=True, nullable=False, index=True)
    username = Column(String(50), unique=True, nullable=False, index=True)
    email = Column(String(100), unique=True, nullable=True)
    password_hash = Column(Text, nullable=False)
    profile_image = Column(Text, nullable=True)
    physical_address = Column(Text, nullable=True)
    preferred_language = Column(String(2), nullable=False, default="en", server_default="en")
    is_active = Column(Boolean, nullable=False, default=True)
    is_admin = Column(Boolean, nullable=False, default=False)
    
    # Financial Operating GL Chart of Account link (e.g. Assigned Cash Till GL, Clearing Account)
    gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="SET NULL"), nullable=True, index=True)

    last_login_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    employee = relationship("Employee", back_populates="user")
    gl_account = relationship("ChartOfAccount", foreign_keys=[gl_account_id])
    gl_accounts = relationship("UserGLAccount", back_populates="user", cascade="all, delete-orphan")
    branches = relationship("UserBranch", back_populates="user", cascade="all, delete-orphan")
    user_roles = relationship("UserRole", back_populates="user", cascade="all, delete-orphan")
    login_history = relationship("LoginHistory", back_populates="user", cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="user")

    @property
    def institution_id(self):
        return self.employee.institution_id if self.employee else None

    @property
    def branch_id(self):
        return self.employee.branch_id if self.employee else None

    @property
    def institution_name(self):
        return self.employee.institution.name if (self.employee and self.employee.institution) else None

    @property
    def branch_name(self):
        return self.employee.branch.name if (self.employee and self.employee.branch) else None

    @property
    def full_name(self):
        if self.employee:
            first = self.employee.f_name or ""
            last = self.employee.l_name or ""
            full = f"{first} {last}".strip()
            if full:
                return full
        return self.username



class UserGLAccount(Base):
    """Links a user to one or more Chart of Accounts for financial postings, cash tills, vaults, or settlement."""
    __tablename__ = "user_gl_accounts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    account_role = Column(String(50), nullable=False, default="PRIMARY_TILL")  # PRIMARY_TILL, VAULT, CLEARING, EXPENSE, SETTLEMENT, GENERAL
    is_default = Column(Boolean, nullable=False, default=True)
    assigned_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="gl_accounts")
    gl_account = relationship("ChartOfAccount", foreign_keys=[gl_account_id])

    __table_args__ = (
        UniqueConstraint("user_id", "gl_account_id", name="uq_user_gl_account"),
    )


class UserBranch(Base):
    __tablename__ = "user_branches"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True)
    is_default = Column(Boolean, nullable=False, default=False)

    user = relationship("User", back_populates="branches")
    branch = relationship("Branch", back_populates="user_branches")

    __table_args__ = (
        UniqueConstraint("user_id", "branch_id", name="uq_user_branch"),
    )


class Role(Base):
    __tablename__ = "roles"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    institution = relationship("Institution", back_populates="roles")
    role_permissions = relationship("RolePermission", back_populates="role", cascade="all, delete-orphan")
    user_roles = relationship("UserRole", back_populates="role", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "name", name="uq_role_name_per_inst"),
    )


class Permission(Base):
    __tablename__ = "permissions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String(100), unique=True, nullable=False, index=True)
    name = Column(String(200), nullable=False)        # human-readable description
    module = Column(String(100), nullable=False, index=True)
    resource = Column(String(100), nullable=True, index=True)   # e.g. Account, Loan
    action = Column(String(50), nullable=True, index=True)      # e.g. CREATE, VIEW

    role_permissions = relationship("RolePermission", back_populates="permission", cascade="all, delete-orphan")
    department_permissions = relationship("DepartmentPermission", back_populates="permission", cascade="all, delete-orphan")


class DepartmentPermission(Base):
    __tablename__ = "department_permissions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    department_id = Column(UUID(as_uuid=True), ForeignKey("departments.id", ondelete="CASCADE"), nullable=False, index=True)
    permission_id = Column(UUID(as_uuid=True), ForeignKey("permissions.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_at = Column(DateTime, default=datetime.utcnow)

    department = relationship("Department", back_populates="department_permissions")
    permission = relationship("Permission", back_populates="department_permissions")

    __table_args__ = (
        UniqueConstraint("department_id", "permission_id", name="uq_department_permission"),
    )


class UserRole(Base):
    __tablename__ = "user_roles"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    role_id = Column(UUID(as_uuid=True), ForeignKey("roles.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="user_roles")
    role = relationship("Role", back_populates="user_roles")

    __table_args__ = (
        UniqueConstraint("user_id", "role_id", name="uq_user_role"),
    )


class RolePermission(Base):
    __tablename__ = "role_permissions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    role_id = Column(UUID(as_uuid=True), ForeignKey("roles.id", ondelete="CASCADE"), nullable=False, index=True)
    permission_id = Column(UUID(as_uuid=True), ForeignKey("permissions.id", ondelete="CASCADE"), nullable=False, index=True)

    role = relationship("Role", back_populates="role_permissions")
    permission = relationship("Permission", back_populates="role_permissions")

    __table_args__ = (
        UniqueConstraint("role_id", "permission_id", name="uq_role_permission"),
    )



class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    action = Column(String(50), nullable=False)
    entity_type = Column(String(100), nullable=False, index=True)
    entity_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    old_value = Column(JSONB, nullable=True)
    new_value = Column(JSONB, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="audit_logs")


class LoginHistory(Base):
    __tablename__ = "login_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    login_at = Column(DateTime, default=datetime.utcnow)
    logout_at = Column(DateTime, nullable=True)
    ip_address = Column(String(45), nullable=True)
    status_code = Column(String(50), nullable=False, default="SUCCESS")
    status_domain = Column(String(50), nullable=False, default="LOGIN_STATUS")

    user = relationship("User", back_populates="login_history")
