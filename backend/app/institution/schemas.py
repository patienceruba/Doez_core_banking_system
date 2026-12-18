from uuid import UUID
from datetime import datetime
from typing import Optional, List, Any, Dict
from pydantic import BaseModel, Field, EmailStr, ConfigDict, field_validator

# --- Lookup Value Schemas ---
class LookupValueBase(BaseModel):
    domain: str = Field(..., max_length=50)
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=255)
    description: Optional[str] = None
    sort_order: int = 0
    is_active: bool = True

class LookupValueCreate(LookupValueBase):
    pass

class LookupValueResponse(LookupValueBase):
    id: UUID
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Institution Setting Schemas ---
class InstitutionSettingBase(BaseModel):
    settings_key: str = Field(..., max_length=255)
    settings_value: Optional[str] = None

class InstitutionSettingCreate(InstitutionSettingBase):
    pass

class InstitutionSettingResponse(InstitutionSettingBase):
    id: UUID
    institution_id: UUID
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- System Module Schemas ---
class SystemModuleInfo(BaseModel):
    code: str
    name: str
    description: str
    icon: str
    category: str
    route: str
    is_core: bool = False


# --- Institution Schemas ---
class InstitutionBase(BaseModel):
    name: str = Field(..., max_length=255)
    code: Optional[str] = Field(None, max_length=50)
    license_number: Optional[str] = Field(None, max_length=100)
    currency_code: Optional[str] = Field(None, max_length=5)
    status_code: str = Field("ACTIVE", max_length=50)
    logo: Optional[str] = None
    address: Optional[str] = Field(None, max_length=255)
    subscribed_modules: Optional[List[str]] = Field(default_factory=list)

class InstitutionCreate(InstitutionBase):
    pass

class InstitutionUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    code: Optional[str] = Field(None, max_length=50)
    license_number: Optional[str] = Field(None, max_length=100)
    currency_code: Optional[str] = Field(None, max_length=5)
    status_code: Optional[str] = Field(None, max_length=50)
    logo: Optional[str] = None
    address: Optional[str] = Field(None, max_length=255)
    subscribed_modules: Optional[List[str]] = None

class InstitutionResponse(InstitutionBase):
    id: UUID
    status_domain: str
    created_at: datetime
    updated_at: datetime
    is_licensed: bool = False
    license_status_code: str = "UNLICENSED"
    license_status_label: str = "Unlicensed · Node Locked"

    model_config = ConfigDict(from_attributes=True)


# --- Department Schemas ---
class DepartmentBase(BaseModel):
    institution_id: UUID
    name: str = Field(..., max_length=255)
    parent_department_id: Optional[UUID] = None
    token_expiry_minutes: Optional[int] = Field(60, ge=1, le=10080, description="Session access token timeout in minutes for staff belonging to this department")

class DepartmentCreate(DepartmentBase):
    pass

class DepartmentUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    parent_department_id: Optional[UUID] = None
    token_expiry_minutes: Optional[int] = Field(None, ge=1, le=10080, description="Session access token timeout in minutes")

class DepartmentResponse(DepartmentBase):
    id: UUID
    token_expiry_minutes: int = 60
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Branch Schemas ---
class BranchBase(BaseModel):
    institution_id: UUID
    name: str = Field(..., max_length=255)
    code: str = Field(..., max_length=10)
    opened_date: Optional[datetime] = None
    status_code: str = Field("ACTIVE", max_length=50)
    is_open: bool = True

class BranchCreate(BranchBase):
    pass

class BranchUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    code: Optional[str] = Field(None, max_length=10)
    opened_date: Optional[datetime] = None
    status_code: Optional[str] = Field(None, max_length=50)
    is_open: Optional[bool] = None

class BranchResponse(BranchBase):
    id: UUID
    status_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Employee Schemas ---
class EmployeeBase(BaseModel):
    institution_id: UUID
    branch_id: Optional[UUID] = None
    department_id: Optional[UUID] = None
    employee_number: str = Field(..., max_length=20)
    f_name: str = Field(..., max_length=100)
    l_name: Optional[str] = Field(None, max_length=100)
    hire_date: Optional[datetime] = None
    job_title: Optional[str] = Field(None, max_length=100)
    national_identity: Optional[str] = Field(None, max_length=16)
    physical_address: Optional[str] = None
    profile_image: Optional[str] = None
    status_code: str = Field("ACTIVE", max_length=50)

class EmployeeCreate(EmployeeBase):
    pass

class EmployeeUpdate(BaseModel):
    branch_id: Optional[UUID] = None
    department_id: Optional[UUID] = None
    f_name: Optional[str] = Field(None, max_length=100)
    l_name: Optional[str] = Field(None, max_length=100)
    hire_date: Optional[datetime] = None
    job_title: Optional[str] = Field(None, max_length=100)
    national_identity: Optional[str] = Field(None, max_length=16)
    physical_address: Optional[str] = None
    profile_image: Optional[str] = None
    status_code: Optional[str] = Field(None, max_length=50)

class EmployeeResponse(EmployeeBase):
    id: UUID
    status_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- User & Auth Schemas ---
class UserBase(BaseModel):
    employee_id: UUID
    username: str = Field(..., max_length=50)
    email: Optional[EmailStr] = None
    profile_image: Optional[str] = None
    physical_address: Optional[str] = None
    is_active: bool = True
    is_admin: bool = False
    gl_account_id: Optional[UUID] = None

class UserCreate(UserBase):
    password: str = Field(..., min_length=6)

class UserUpdate(BaseModel):
    email: Optional[EmailStr] = None
    profile_image: Optional[str] = None
    physical_address: Optional[str] = None
    is_active: Optional[bool] = None
    is_admin: Optional[bool] = None
    gl_account_id: Optional[UUID] = None
    password: Optional[str] = Field(None, min_length=6)

class UserResponse(UserBase):
    id: UUID
    last_login_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class StaffUserOnboardCreate(BaseModel):
    institution_id: UUID
    branch_id: Optional[UUID] = None
    department_id: Optional[UUID] = None
    employee_number: Optional[str] = Field(None, max_length=20)
    f_name: str = Field(..., max_length=100)
    l_name: Optional[str] = Field(None, max_length=100)
    job_title: Optional[str] = Field(None, max_length=100)
    national_identity: Optional[str] = Field(None, max_length=16)
    physical_address: Optional[str] = None
    profile_image: Optional[str] = None
    username: Optional[str] = Field(None, max_length=50)
    email: str = Field(..., min_length=3, max_length=150)
    password: Optional[str] = Field(None, min_length=6)
    is_active: bool = True
    is_admin: bool = False
    role_ids: Optional[List[UUID]] = []

    # Financial Operating GL Chart of Account link
    gl_account_id: Optional[UUID] = None
    gl_account_ids: Optional[List[UUID]] = []

    @field_validator("branch_id", "department_id", "username", "password", "national_identity", "employee_number", "l_name", "job_title", "physical_address", "profile_image", "gl_account_id", mode="before")
    @classmethod
    def empty_str_to_none_onboard(cls, v):
        if v == "" or (isinstance(v, str) and not v.strip()):
            return None
        return v


class UserGLAccountItem(BaseModel):
    id: UUID
    gl_account_id: UUID
    code: str
    name: str
    category_code: Optional[str] = None
    usage_type: Optional[str] = None
    currency_code: Optional[str] = None
    account_role: str = "PRIMARY_TILL"
    is_default: bool = True

    model_config = ConfigDict(from_attributes=True)


class StaffUserDetailResponse(BaseModel):
    id: UUID  # User ID
    employee_id: Optional[UUID] = None
    username: str
    email: Optional[str] = None
    profile_image: Optional[str] = None
    physical_address: Optional[str] = None
    is_active: bool = True
    is_admin: bool = False
    last_login_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    # Employee info
    f_name: Optional[str] = None
    l_name: Optional[str] = None
    full_name: Optional[str] = None
    employee_number: Optional[str] = "EMP-000"
    job_title: Optional[str] = None
    national_identity: Optional[str] = None

    # Org Info
    institution_id: Optional[UUID] = None
    branch_id: Optional[UUID] = None
    branch_name: Optional[str] = None
    department_id: Optional[UUID] = None
    department_name: Optional[str] = None
    roles: List[str] = []

    # Financial Operations & Chart of Accounts Link
    gl_account_id: Optional[UUID] = None
    gl_account_code: Optional[str] = None
    gl_account_name: Optional[str] = None
    gl_account_category: Optional[str] = None
    gl_account_usage_type: Optional[str] = None
    gl_accounts: List[UserGLAccountItem] = []
    credentials_emailed: bool = False

    model_config = ConfigDict(from_attributes=True)


class StaffUserUpdate(BaseModel):
    f_name: Optional[str] = None
    l_name: Optional[str] = None
    job_title: Optional[str] = None
    department_id: Optional[UUID] = None
    branch_id: Optional[UUID] = None
    physical_address: Optional[str] = None
    profile_image: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = Field(None, min_length=6)
    is_active: Optional[bool] = None
    is_admin: Optional[bool] = None
    role_ids: Optional[List[UUID]] = None

    # Financial Operating GL Chart of Account link
    gl_account_id: Optional[UUID] = None
    gl_account_ids: Optional[List[UUID]] = None

    @field_validator("branch_id", "department_id", "email", "f_name", "l_name", "job_title", "password", "physical_address", "profile_image", "gl_account_id", mode="before")
    @classmethod
    def empty_str_to_none_update(cls, v):
        if v == "" or (isinstance(v, str) and not v.strip()):
            return None
        return v


# --- Roles & Permissions Schemas ---
class PermissionResponse(BaseModel):
    id: UUID
    code: str
    name: str
    module: str

    model_config = ConfigDict(from_attributes=True)

class RoleBase(BaseModel):
    institution_id: UUID
    name: str = Field(..., max_length=255)
    description: Optional[str] = None

class RoleCreate(RoleBase):
    permission_ids: Optional[List[UUID]] = []

class RoleResponse(RoleBase):
    id: UUID
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

class UserRoleAssignRequest(BaseModel):
    user_id: UUID
    role_id: UUID

class UserBranchAssignRequest(BaseModel):
    user_id: UUID
    branch_id: UUID
    is_default: bool = False
