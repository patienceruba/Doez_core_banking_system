import uuid
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List, Any
from pydantic import BaseModel, Field


# ── Fee Tiers ──
class FeeTierBase(BaseModel):
    tier_order: int = Field(default=1, ge=1)
    min_amount: Decimal = Field(default=Decimal("0.0"), ge=0)
    max_amount: Optional[Decimal] = None
    fee_amount: Decimal = Field(default=Decimal("0.0"), ge=0)
    percentage_rate: Decimal = Field(default=Decimal("0.0"), ge=0)


class FeeTierCreate(FeeTierBase):
    pass


class FeeTierResponse(FeeTierBase):
    id: uuid.UUID
    fee_definition_id: uuid.UUID
    created_at: datetime

    class Config:
        from_attributes = True


# ── Fee Definitions ──
class FeeDefinitionBase(BaseModel):
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    category_code: str = Field(default="TRANSACTION")
    fee_type_code: str = Field(default="FLAT")
    currency_code: str = Field(default="RWF", max_length=5)
    flat_amount: Decimal = Field(default=Decimal("0.0"), ge=0)
    percentage_rate: Decimal = Field(default=Decimal("0.0"), ge=0)
    min_fee: Optional[Decimal] = None
    max_fee: Optional[Decimal] = None
    is_taxable: bool = True
    tax_percentage: Decimal = Field(default=Decimal("18.0"), ge=0)
    income_gl_account_id: Optional[uuid.UUID] = None
    tax_gl_account_id: Optional[uuid.UUID] = None
    is_active: bool = True
    effective_from: date = Field(default_factory=date.today)
    effective_to: Optional[date] = None


class FeeDefinitionCreate(FeeDefinitionBase):
    tiers: Optional[List[FeeTierCreate]] = []


class FeeDefinitionUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    category_code: Optional[str] = None
    fee_type_code: Optional[str] = None
    currency_code: Optional[str] = None
    flat_amount: Optional[Decimal] = None
    percentage_rate: Optional[Decimal] = None
    min_fee: Optional[Decimal] = None
    max_fee: Optional[Decimal] = None
    is_taxable: Optional[bool] = None
    tax_percentage: Optional[Decimal] = None
    income_gl_account_id: Optional[uuid.UUID] = None
    tax_gl_account_id: Optional[uuid.UUID] = None
    is_active: Optional[bool] = None
    effective_from: Optional[date] = None
    effective_to: Optional[date] = None
    tiers: Optional[List[FeeTierCreate]] = None


class FeeDefinitionResponse(FeeDefinitionBase):
    id: uuid.UUID
    institution_id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    tiers: List[FeeTierResponse] = []
    income_gl_name: Optional[str] = None
    income_gl_code: Optional[str] = None

    class Config:
        from_attributes = True


# ── Fee Calculation / Simulation ──
class FeeCalculationRequest(BaseModel):
    fee_definition_code: Optional[str] = None
    fee_definition_id: Optional[uuid.UUID] = None
    category_code: Optional[str] = None
    amount: Decimal = Field(default=Decimal("0.0"), ge=0)
    currency_code: str = "RWF"


class FeeCalculationResponse(BaseModel):
    base_fee: Decimal
    tax_amount: Decimal
    total_fee: Decimal
    calculation_breakdown: str
    currency_code: str
    fee_definition_id: Optional[uuid.UUID] = None
    fee_definition_code: Optional[str] = None


# ── Fee Corrections & Waivers ──
class FeeCorrectionCreate(BaseModel):
    account_id: uuid.UUID
    transaction_id: Optional[uuid.UUID] = None
    fee_definition_id: Optional[uuid.UUID] = None
    correction_type_code: str = Field(default="REFUND_CORRECTION")
    # REFUND_CORRECTION, WAIVER_BEFORE_COLLECTION, PARTIAL_ADJUSTMENT, RATE_RECALCULATION
    original_fee_amount: Decimal = Field(..., ge=0)
    corrected_fee_amount: Decimal = Field(..., ge=0)
    currency_code: str = Field(default="RWF", max_length=5)
    reason_code: str = Field(default="OVERCHARGED_CLIENT")
    reason_narrative: str = Field(..., min_length=5)


class FeeCorrectionApproveReject(BaseModel):
    decision: str = Field(..., pattern="^(APPROVE|REJECT)$")
    checker_notes: Optional[str] = None


class FeeCorrectionResponse(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    correction_number: str
    account_id: uuid.UUID
    account_number: Optional[str] = None
    client_name: Optional[str] = None
    transaction_id: Optional[uuid.UUID] = None
    transaction_reference: Optional[str] = None
    fee_definition_id: Optional[uuid.UUID] = None
    fee_definition_name: Optional[str] = None
    correction_type_code: str
    original_fee_amount: Decimal
    corrected_fee_amount: Decimal
    adjustment_amount: Decimal
    currency_code: str
    reason_code: str
    reason_narrative: str
    status_code: str
    maker_user_id: uuid.UUID
    maker_name: Optional[str] = None
    checker_user_id: Optional[uuid.UUID] = None
    checker_name: Optional[str] = None
    checker_notes: Optional[str] = None
    posted_transaction_id: Optional[uuid.UUID] = None
    posted_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class FeeStatsResponse(BaseModel):
    total_fee_definitions: int
    active_fee_definitions: int
    pending_corrections: int
    total_refunded_amount: Decimal
    currency_code: str
    monthly_maintenance_charged_count: int = 0
    monthly_maintenance_total_collected: Decimal = Decimal("0.0")
    waiting_maintenance_fees_count: int = 0
    waiting_maintenance_fees_total: Decimal = Decimal("0.0")


# ── Monthly Account Maintenance Fee Batch ──
class MonthlyMaintenanceFeeChargeRequest(BaseModel):
    billing_month: Optional[str] = Field(
        None,
        description="Target billing month in YYYY-MM format (e.g. '2026-10' or '2026-11'). If omitted, processes all due completed months."
    )
    include_current_month: bool = Field(
        default=False,
        description="If True, also charges the current calendar month even before month-end."
    )
    account_id: Optional[uuid.UUID] = Field(
        None,
        description="Optional specific customer CURRENT account UUID to charge."
    )


class MonthlyMaintenanceFeeItemOut(BaseModel):
    account_id: uuid.UUID
    account_number: str
    account_type_code: str
    client_name: Optional[str] = None
    billing_month: str
    days_past: Optional[int] = None
    base_fee: Decimal
    tax_amount: Decimal
    total_fee: Decimal
    currency_code: str
    status: str  # CHARGED | ALREADY_CHARGED | ADDED_TO_WAITING_FEE | DEDUCTED_FROM_WAITING
    transaction_id: Optional[uuid.UUID] = None
    reference: Optional[str] = None
    narrative: Optional[str] = None
    charged_at: Optional[datetime] = None


class MonthlyMaintenanceFeeChargeResponse(BaseModel):
    billing_months_processed: List[str] = []
    accounts_evaluated: int = 0
    accounts_charged: int = 0
    already_charged_count: int = 0
    skipped_insufficient_funds: int = 0
    added_to_waiting_count: int = 0
    total_fee_collected: Decimal = Decimal("0.0")
    total_tax_collected: Decimal = Decimal("0.0")
    currency_code: str = "RWF"
    items: List[MonthlyMaintenanceFeeItemOut] = []


class WaitingFeeResponse(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    account_number: Optional[str] = None
    account_type_code: Optional[str] = None
    client_name: Optional[str] = None
    current_balance: Decimal = Decimal("0.0")
    fee_definition_id: Optional[uuid.UUID] = None
    fee_code: str
    fee_name: str
    billing_period: str
    cycle_number: int
    due_date: date
    days_past_when_assessed: int
    base_fee: Decimal
    tax_amount: Decimal
    total_fee: Decimal
    currency_code: str
    status_code: str
    reference: str
    deducted_transaction_id: Optional[uuid.UUID] = None
    deducted_at: Optional[datetime] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

