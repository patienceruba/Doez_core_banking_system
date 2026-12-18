from datetime import date
from decimal import Decimal
from typing import Optional, List
from uuid import UUID
from datetime import datetime
from pydantic import BaseModel, Field


# ── Provision Policy ──────────────────────────────────────────────────────────

class ProvisionPolicyCreate(BaseModel):
    institution_id: UUID
    classification_code: str = Field(..., max_length=50)
    classification_name: str = Field(..., max_length=100)
    min_dpd: int = Field(..., ge=0)
    max_dpd: Optional[int] = Field(None, description="Null = no upper limit (LOSS band)")
    provision_rate: Decimal = Field(..., ge=0, le=100, description="Provision rate as a percentage (0-100)")
    description: Optional[str] = None


class ProvisionPolicyUpdate(BaseModel):
    classification_name: Optional[str] = None
    min_dpd: Optional[int] = Field(None, ge=0)
    max_dpd: Optional[int] = None
    provision_rate: Optional[Decimal] = Field(None, ge=0, le=100)
    description: Optional[str] = None
    is_active: Optional[bool] = None


class ProvisionPolicyOut(BaseModel):
    id: UUID
    institution_id: UUID
    classification_code: str
    classification_name: str
    min_dpd: int
    max_dpd: Optional[int] = None
    provision_rate: Decimal
    description: Optional[str] = None
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True


# ── Provision Run ─────────────────────────────────────────────────────────────

class ProvisionRunInitiate(BaseModel):
    institution_id: UUID
    run_date: Optional[date] = Field(
        None,
        description="Date to run provisioning for. Defaults to today."
    )
    eod_run_id: Optional[UUID] = Field(
        None,
        description="Link to EOD run if triggered from EOD pipeline."
    )


class ProvisionRunOut(BaseModel):
    id: UUID
    institution_id: UUID
    eod_run_id: Optional[UUID] = None
    rerun_of_run_id: Optional[UUID] = None
    run_date: date
    status_code: str

    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    error_message: Optional[str] = None

    total_loans_assessed: int
    total_provision_base: Decimal
    total_required_provision: Decimal
    total_existing_provision: Decimal
    total_provision_movement: Decimal

    pass_count: int
    watch_count: int
    substandard_count: int
    doubtful_count: int
    loss_count: int

    pass_provision: Decimal
    watch_provision: Decimal
    substandard_provision: Decimal
    doubtful_provision: Decimal
    loss_provision: Decimal

    created_at: datetime

    class Config:
        from_attributes = True


class ProvisionRunSummary(BaseModel):
    id: UUID
    institution_id: UUID
    rerun_of_run_id: Optional[UUID] = None
    run_date: date
    status_code: str
    total_loans_assessed: int
    total_required_provision: Decimal
    total_provision_movement: Decimal
    completed_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# ── Provision Entry ───────────────────────────────────────────────────────────

class ProvisionEntryOut(BaseModel):
    id: UUID
    loan_id: UUID
    run_date: date
    days_past_due: int
    classification_code: str
    outstanding_principal: Decimal
    outstanding_interest: Decimal
    provision_base: Decimal
    provision_rate: Decimal
    required_provision: Decimal
    previous_provision: Decimal
    provision_movement: Decimal
    status_code: str
    posted_at: Optional[datetime] = None
    journal_entry_id: Optional[UUID] = None

    class Config:
        from_attributes = True


# ── Loan Classification ───────────────────────────────────────────────────────

class LoanClassificationOut(BaseModel):
    id: UUID
    loan_id: UUID
    classification_date: date
    days_past_due: int
    classification_code: str
    provision_rate: Decimal
    outstanding_principal: Decimal
    outstanding_interest: Decimal
    provision_base: Decimal
    required_provision: Decimal
    is_current: bool

    class Config:
        from_attributes = True


# ── Seed default policies ─────────────────────────────────────────────────────

class SeedDefaultPoliciesRequest(BaseModel):
    institution_id: UUID
    overwrite: bool = Field(
        False,
        description="If true, deactivates existing policies before seeding defaults."
    )


# ── Provisioning Status & Overdue Safeguard ────────────────────────────────────

class ProvisioningStatusOut(BaseModel):
    institution_id: UUID
    business_date: date
    system_date: date
    latest_run_id: Optional[UUID] = None
    latest_run_date: Optional[date] = None
    latest_run_status: Optional[str] = None
    latest_run_failed: bool = False
    latest_run_error: Optional[str] = None
    is_overdue: bool = False
    overdue_days: int = 0
    skipped_dates: List[date] = []
    skipped_days_count: int = 0
    active_loans_count: int = 0
    can_execute: bool = True
    lockout_reason: Optional[str] = None

    # New Month Regulatory Requirement
    is_monthly_batch_required: bool = False
    required_month_name: Optional[str] = None
    required_month_date: Optional[date] = None
    monthly_batch_completed: bool = False

    class Config:
        from_attributes = True


# ── Batch Provisioning Run ────────────────────────────────────────────────────

class ProvisionBatchRunInitiate(BaseModel):
    institution_id: UUID
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    dates: Optional[List[date]] = None
    is_monthly_batch: Optional[bool] = False
    run_mode: Optional[str] = "SEQUENTIAL_CATCH_UP"


class ProvisionBatchRunOut(BaseModel):
    institution_id: UUID
    runs_executed_count: int
    processed_dates: List[date]
    total_loans_assessed: int
    total_required_provision: Decimal
    total_provision_movement: Decimal
    runs: List[ProvisionRunSummary] = []
    message: str
