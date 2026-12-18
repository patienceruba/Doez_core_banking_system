from datetime import date
from decimal import Decimal
from typing import Optional, List
from uuid import UUID
from pydantic import BaseModel, Field
from datetime import datetime


# ── Business Date ──────────────────────────────────────────────────────────────

class BusinessDateOut(BaseModel):
    id: UUID
    institution_id: UUID
    branch_id: Optional[UUID] = None
    current_date: date
    previous_date: Optional[date] = None
    system_date: Optional[date] = None
    status_code: str  # OPEN | EOD_RUNNING | CLOSED
    opened_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None
    eod_started_at: Optional[datetime] = None
    eod_completed_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    is_eod_overdue: bool = False
    overdue_days: int = 0
    can_transact: bool = True
    lockout_reason: Optional[str] = None
    eod_completed_today: bool = False
    can_run_eod: bool = False
    is_current_day: bool = False
    latest_run_status: Optional[str] = None
    latest_run_failed: bool = False
    latest_run_error: Optional[str] = None
    latest_run_id: Optional[UUID] = None

    class Config:
        from_attributes = True


# ── EOD Run Step ───────────────────────────────────────────────────────────────

class EODRunStepOut(BaseModel):
    id: UUID
    step_order: int
    step_code: str
    step_name: str
    status_code: str
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    records_processed: int
    error_message: Optional[str] = None

    class Config:
        from_attributes = True


# ── EOD Run ───────────────────────────────────────────────────────────────────

class EODRunInitiate(BaseModel):
    institution_id: UUID
    business_date: Optional[date] = Field(
        None,
        description="Business date to process. Defaults to the institution's current business date or OS system date."
    )
    use_system_date: Optional[bool] = Field(
        False,
        description="If True, executes EOD on the current server system (OS) date."
    )
    catch_up_overdue: Optional[bool] = Field(
        True,
        description="If True and multiple days are overdue, automatically processes all missed EODs sequentially before executing the current/target EOD."
    )
    include_current_day: Optional[bool] = Field(
        True,
        description="If True and catching up when overdue, executes through today (current EOD). If False, processes up to yesterday and opens today."
    )

class EODRunOut(BaseModel):
    id: UUID
    institution_id: UUID
    business_date: date
    status_code: str
    initiated_by: Optional[UUID] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    error_message: Optional[str] = None
    total_accounts_processed: int
    total_loans_processed: int
    total_interest_accrued: Decimal
    total_penalties_accrued: Decimal
    cumulative_interest_accrued: Decimal = Decimal("0")
    cumulative_penalties_accrued: Decimal = Decimal("0")
    total_dormant_marked: int
    created_at: datetime
    steps: List[EODRunStepOut] = []
    catch_up_runs_count: Optional[int] = 0
    processed_dates: Optional[List[date]] = []

    class Config:
        from_attributes = True


class EODRunSummary(BaseModel):
    id: UUID
    institution_id: UUID
    business_date: date
    status_code: str
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    total_accounts_processed: int
    total_loans_processed: int
    total_interest_accrued: Decimal
    total_penalties_accrued: Decimal
    cumulative_interest_accrued: Decimal = Decimal("0")
    cumulative_penalties_accrued: Decimal = Decimal("0")
    total_dormant_marked: int

    class Config:
        from_attributes = True


# ── Interest Accrual ──────────────────────────────────────────────────────────

class InterestAccrualOut(BaseModel):
    id: UUID
    account_id: UUID
    accrual_date: date
    opening_balance: Decimal
    interest_rate: Decimal
    accrued_amount: Decimal
    status_code: str
    posted_at: Optional[datetime] = None
    transaction_id: Optional[UUID] = None

    class Config:
        from_attributes = True


# ── Loan Penalty Accrual ──────────────────────────────────────────────────────

class LoanPenaltyAccrualOut(BaseModel):
    id: UUID
    loan_id: UUID
    accrual_date: date
    days_past_due: int
    outstanding_principal: Decimal
    penalty_rate: Decimal
    accrued_amount: Decimal
    status_code: str
    posted_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# ── EOD Balance Snapshot ──────────────────────────────────────────────────────

class EODBalanceSnapshotOut(BaseModel):
    id: UUID
    account_id: UUID
    snapshot_date: date
    ledger_balance: Decimal
    available_balance: Decimal
    blocked_amount: Decimal
    accrued_interest: Decimal

    class Config:
        from_attributes = True


# ── Dormancy Event ────────────────────────────────────────────────────────────

class DormancyEventOut(BaseModel):
    id: UUID
    account_id: UUID
    event_date: date
    event_type_code: str
    days_inactive: int
    previous_status: str
    new_status: str

    class Config:
        from_attributes = True


# ── Business Date Advance ─────────────────────────────────────────────────────

class AdvanceBusinessDateRequest(BaseModel):
    institution_id: UUID
    new_date: Optional[date] = Field(
        None,
        description="New business date. If omitted, advances by 1 calendar day."
    )
