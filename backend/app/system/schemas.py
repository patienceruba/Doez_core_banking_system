"""
System Configuration Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from datetime import date, datetime, time
from decimal import Decimal
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, ConfigDict


# ─────────────────────────── Sequences ──────────────────────────────────

class SequenceCreate(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    scope_code: str = "GLOBAL"
    prefix: str = ""
    suffix: str = ""
    include_year: bool = False
    include_month: bool = False
    include_day: bool = False
    increment_by: int = Field(1, gt=0)
    padding_length: int = Field(6, ge=1, le=20)
    reset_period_code: str = Field("NEVER", pattern="^(NEVER|ANNUAL|MONTHLY|DAILY)$")
    is_active: bool = True

class SequenceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: Optional[uuid.UUID]
    code: str
    name: str
    scope_code: str
    prefix: str
    suffix: str
    include_year: bool
    include_month: bool
    include_day: bool
    current_value: int
    increment_by: int
    padding_length: int
    reset_period_code: str
    last_reset_at: Optional[datetime]
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]

class SequenceNextOut(BaseModel):
    """Result of generating the next sequence value."""
    sequence_code: str
    formatted_value: str
    raw_value: int


# ─────────────────────────── Reference Data ─────────────────────────────

class ReferenceDataCreate(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    category_code: str = Field(..., max_length=50)
    code: str = Field(..., max_length=50)
    value: str = Field(..., max_length=255)
    description: Optional[str] = None
    parent_id: Optional[uuid.UUID] = None
    sort_order: int = 0
    is_active: bool = True
    metadata_: Optional[Dict[str, Any]] = Field(None, alias="metadata")

class ReferenceDataUpdate(BaseModel):
    value: Optional[str] = None
    description: Optional[str] = None
    sort_order: Optional[int] = None
    is_active: Optional[bool] = None
    metadata_: Optional[Dict[str, Any]] = Field(None, alias="metadata")

class ReferenceDataOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)
    id: uuid.UUID
    institution_id: Optional[uuid.UUID]
    category_code: str
    code: str
    value: str
    description: Optional[str]
    parent_id: Optional[uuid.UUID]
    sort_order: int
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── System Parameters ──────────────────────────

class SystemParameterCreate(BaseModel):
    key: str = Field(..., max_length=100)
    value: Optional[str] = None
    description: Optional[str] = None
    value_type_code: str = "STRING"
    allowed_values: Optional[List[str]] = None
    validation_regex: Optional[str] = None
    min_value: Optional[Decimal] = None
    max_value: Optional[Decimal] = None
    is_encrypted: bool = False
    is_editable: bool = True
    is_public: bool = False
    category: Optional[str] = None

class SystemParameterUpdate(BaseModel):
    value: Optional[str] = None
    description: Optional[str] = None
    is_public: Optional[bool] = None
    category: Optional[str] = None
    updated_by: Optional[uuid.UUID] = None

class SystemParameterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    key: str
    value: Optional[str]   # masked if is_encrypted
    description: Optional[str]
    value_type_code: str
    is_encrypted: bool
    is_editable: bool
    is_public: bool
    category: Optional[str]
    updated_by: Optional[uuid.UUID]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── System Settings ────────────────────────────

class SystemSettingCreate(BaseModel):
    institution_id: uuid.UUID
    key: str = Field(..., max_length=100)
    value: Optional[str] = None
    description: Optional[str] = None
    value_type_code: str = "STRING"
    allowed_values: Optional[List[str]] = None
    validation_regex: Optional[str] = None
    is_encrypted: bool = False
    is_editable: bool = True
    is_public: bool = False
    category: Optional[str] = None

class SystemSettingUpdate(BaseModel):
    value: Optional[str] = None
    description: Optional[str] = None
    is_public: Optional[bool] = None
    category: Optional[str] = None
    updated_by: Optional[uuid.UUID] = None

class SystemSettingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    key: str
    value: Optional[str]
    description: Optional[str]
    value_type_code: str
    is_encrypted: bool
    is_editable: bool
    is_public: bool
    category: Optional[str]
    updated_by: Optional[uuid.UUID]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Holidays ───────────────────────────────────

class HolidayCreate(BaseModel):
    institution_id: uuid.UUID
    holiday_date: date
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    holiday_type_code: str = "PUBLIC"
    is_full_closure: bool = True
    is_recurring: bool = False
    created_by: Optional[uuid.UUID] = None

class HolidayOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    holiday_date: date
    name: str
    description: Optional[str]
    holiday_type_code: str
    is_full_closure: bool
    is_recurring: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Working Days ───────────────────────────────

class WorkingDayCreate(BaseModel):
    institution_id: uuid.UUID
    day_of_week_code: str
    day_of_week_number: int = Field(..., ge=0, le=6)
    is_working: bool = True
    opening_time: Optional[time] = None
    closing_time: Optional[time] = None

class WorkingDayUpdate(BaseModel):
    is_working: Optional[bool] = None
    opening_time: Optional[time] = None
    closing_time: Optional[time] = None

class WorkingDayOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    day_of_week_code: str
    day_of_week_number: int
    is_working: bool
    opening_time: Optional[time]
    closing_time: Optional[time]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Business Dates ─────────────────────────────

class BusinessDateCreate(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    current_date: date
    previous_date: Optional[date] = None
    opened_by: Optional[uuid.UUID] = None

class BusinessDateEodRequest(BaseModel):
    eod_run_by: uuid.UUID
    notes: Optional[str] = None

class BusinessDateRollRequest(BaseModel):
    """Advance to next business date after EOD completes."""
    new_date: date
    closed_by: uuid.UUID
    notes: Optional[str] = None

class BusinessDateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID]
    current_date: date
    previous_date: Optional[date]
    status_code: str
    opened_at: Optional[datetime]
    opened_by: Optional[uuid.UUID]
    closed_at: Optional[datetime]
    closed_by: Optional[uuid.UUID]
    eod_started_at: Optional[datetime]
    eod_completed_at: Optional[datetime]
    eod_run_by: Optional[uuid.UUID]
    notes: Optional[str]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── System Activity Operations ─────────────────

class SystemActivityOperationBase(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    activity_code: str = Field(..., max_length=100)
    activity_name: str = Field(..., max_length=150)
    module: str = Field("TRANSACTIONS", max_length=50)
    operation_type_code: str = Field(..., max_length=100)
    operation_type_name: str = Field(..., max_length=150)
    category_code: str = Field("FINANCIAL", max_length=50)
    direction_code: str = Field("BOTH", max_length=20)
    default_transaction_type: Optional[str] = Field(None, max_length=50)
    description: Optional[str] = None
    gl_impact_type: str = Field("DIRECT_POSTING", max_length=50)
    is_fee_applicable: bool = False
    default_fee_code: Optional[str] = Field(None, max_length=50)
    requires_approval: bool = False
    approval_threshold_amount: Optional[Decimal] = None
    requires_otp: bool = False
    notification_template_code: Optional[str] = Field(None, max_length=100)
    is_active: bool = True
    is_system: bool = False
    metadata_: Optional[Dict[str, Any]] = None

class SystemActivityOperationCreate(SystemActivityOperationBase):
    pass

class SystemActivityOperationUpdate(BaseModel):
    activity_name: Optional[str] = Field(None, max_length=150)
    module: Optional[str] = Field(None, max_length=50)
    operation_type_code: Optional[str] = Field(None, max_length=100)
    operation_type_name: Optional[str] = Field(None, max_length=150)
    category_code: Optional[str] = Field(None, max_length=50)
    direction_code: Optional[str] = Field(None, max_length=20)
    default_transaction_type: Optional[str] = Field(None, max_length=50)
    description: Optional[str] = None
    gl_impact_type: Optional[str] = Field(None, max_length=50)
    is_fee_applicable: Optional[bool] = None
    default_fee_code: Optional[str] = Field(None, max_length=50)
    requires_approval: Optional[bool] = None
    approval_threshold_amount: Optional[Decimal] = None
    requires_otp: Optional[bool] = None
    notification_template_code: Optional[str] = Field(None, max_length=100)
    is_active: Optional[bool] = None
    metadata_: Optional[Dict[str, Any]] = None

class SystemActivityOperationOut(SystemActivityOperationBase):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    created_at: Optional[datetime]
    updated_at: Optional[datetime]

