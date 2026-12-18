from datetime import datetime
from typing import Optional, List
from uuid import UUID
from pydantic import BaseModel, Field


# ── Permission (read-only, comes from the seeded CSV) ─────────────────────────

class PermissionOut(BaseModel):
    id: UUID
    code: str
    name: str
    module: str
    resource: Optional[str] = None
    action: Optional[str] = None

    class Config:
        from_attributes = True


# ── Role ──────────────────────────────────────────────────────────────────────

class RoleCreate(BaseModel):
    institution_id: UUID
    name: str = Field(..., min_length=2, max_length=255)
    description: Optional[str] = None


class RoleUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    description: Optional[str] = None


class RoleOut(BaseModel):
    id: UUID
    institution_id: UUID
    name: str
    description: Optional[str] = None
    created_at: datetime
    permission_count: Optional[int] = None

    class Config:
        from_attributes = True


class RoleDetailOut(BaseModel):
    id: UUID
    institution_id: UUID
    name: str
    description: Optional[str] = None
    created_at: datetime
    permissions: List[PermissionOut] = []

    class Config:
        from_attributes = True


# ── Grant / Revoke permissions to a role ─────────────────────────────────────

class GrantPermissionsRequest(BaseModel):
    permission_ids: List[UUID] = Field(
        ..., min_length=1,
        description="List of permission IDs to grant to the role"
    )


class GrantPermissionsByCodeRequest(BaseModel):
    permission_codes: List[str] = Field(
        ..., min_length=1,
        description="List of permission codes (e.g. ACCOUNT_ACCOUNT_CREATE) to grant"
    )


class RevokePermissionsRequest(BaseModel):
    permission_ids: List[UUID] = Field(
        ..., min_length=1,
        description="List of permission IDs to revoke from the role"
    )


class RevokePermissionsByCodeRequest(BaseModel):
    permission_codes: List[str] = Field(
        ..., min_length=1,
        description="List of permission codes to revoke from the role"
    )


class PermissionGrantResult(BaseModel):
    granted: int
    already_had: int
    not_found_codes: List[str] = []


class PermissionRevokeResult(BaseModel):
    revoked: int
    not_had: int


# ── User ↔ Role assignment ─────────────────────────────────────────────────────

class AssignRoleRequest(BaseModel):
    user_id: UUID
    role_id: UUID


class RevokeRoleRequest(BaseModel):
    user_id: UUID
    role_id: UUID


class UserRoleOut(BaseModel):
    id: UUID
    user_id: UUID
    role_id: UUID
    role_name: str
    assigned_at: datetime

    class Config:
        from_attributes = True


# ── Permission query helpers ──────────────────────────────────────────────────

class PermissionCheckRequest(BaseModel):
    user_id: UUID
    permission_code: str


class PermissionCheckResult(BaseModel):
    user_id: UUID
    permission_code: str
    has_permission: bool
    via_department: Optional[str] = None
    via_roles: List[str] = []


# ── Department Permissions ────────────────────────────────────────────────────

class DepartmentSummaryOut(BaseModel):
    id: UUID
    institution_id: UUID
    name: str
    parent_department_id: Optional[UUID] = None
    token_expiry_minutes: int = 60
    permission_count: int = 0
    employee_count: int = 0
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class DepartmentDetailOut(BaseModel):
    id: UUID
    institution_id: UUID
    name: str
    parent_department_id: Optional[UUID] = None
    token_expiry_minutes: int = 60
    created_at: Optional[datetime] = None
    permission_count: int = 0
    permissions: List[PermissionOut] = []

    class Config:
        from_attributes = True


class DepartmentCloneRequest(BaseModel):
    source_department_id: UUID


class DepartmentUpdateIn(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    parent_department_id: Optional[UUID] = None
    token_expiry_minutes: Optional[int] = Field(None, ge=1, le=10080, description="Token expiration timeout in minutes")


class UserEffectivePermissionsOut(BaseModel):
    user_id: UUID
    username: str
    employee_id: Optional[UUID] = None
    employee_name: Optional[str] = None
    department_id: Optional[UUID] = None
    department_name: Optional[str] = None
    department_permissions_count: int = 0
    direct_role_permissions_count: int = 0
    total_effective_permissions: int = 0
    permissions: List[PermissionOut] = []
    permission_codes: List[str] = []

