import uuid
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel, ConfigDict, Field


# ==================== TERMS & TIERS ====================
class DepositTermBase(BaseModel):
    term_months: int = Field(..., gt=0)
    interest_rate: Decimal = Field(..., ge=0)
    minimum_amount: Optional[Decimal] = Field(None, ge=0)
    is_active: bool = True


class DepositTermCreate(DepositTermBase):
    pass


class DepositTermOut(DepositTermBase):
    id: uuid.UUID
    deposit_product_id: uuid.UUID
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SavingsInterestRateBase(BaseModel):
    tier_min_balance: Decimal = Field(..., ge=0)
    tier_max_balance: Optional[Decimal] = Field(None, gt=0)
    rate: Decimal = Field(..., ge=0)
    is_active: bool = True


class SavingsInterestRateCreate(SavingsInterestRateBase):
    pass


class SavingsInterestRateOut(SavingsInterestRateBase):
    id: uuid.UUID
    deposit_product_id: uuid.UUID
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== DEPOSIT PRODUCT ====================
class DepositProductBase(BaseModel):
    institution_id: uuid.UUID
    code: str
    name: str
    description: Optional[str] = None
    product_type_code: str
    currency_code: str
    interest_rate: Decimal = Field(Decimal("0"), ge=0)
    interest_method_code: str = "SIMPLE"
    compounding_frequency_code: str = "MONTHLY"
    minimum_balance: Decimal = Field(Decimal("0"), ge=0)
    minimum_opening_amount: Decimal = Field(Decimal("0"), ge=0)
    maximum_balance: Optional[Decimal] = None
    default_term_months: Optional[int] = None
    min_term_months: Optional[int] = None
    max_term_months: Optional[int] = None
    early_withdrawal_allowed: bool = True
    early_withdrawal_penalty_rate: Optional[Decimal] = None
    dormancy_days: int = 365
    auto_renew: bool = False
    gl_liability_account_id: Optional[uuid.UUID] = None
    is_active: bool = True


class DepositProductCreate(DepositProductBase):
    terms: Optional[List[DepositTermCreate]] = None
    interest_tiers: Optional[List[SavingsInterestRateCreate]] = None


class DepositProductUpdate(BaseModel):
    code: Optional[str] = None
    name: Optional[str] = None
    description: Optional[str] = None
    product_type_code: Optional[str] = None
    currency_code: Optional[str] = None
    interest_rate: Optional[Decimal] = None
    interest_method_code: Optional[str] = None
    compounding_frequency_code: Optional[str] = None
    minimum_balance: Optional[Decimal] = None
    minimum_opening_amount: Optional[Decimal] = None
    maximum_balance: Optional[Decimal] = None
    default_term_months: Optional[int] = None
    min_term_months: Optional[int] = None
    max_term_months: Optional[int] = None
    early_withdrawal_allowed: Optional[bool] = None
    early_withdrawal_penalty_rate: Optional[Decimal] = None
    dormancy_days: Optional[int] = None
    auto_renew: Optional[bool] = None
    gl_liability_account_id: Optional[uuid.UUID] = None
    is_active: Optional[bool] = None
    terms: Optional[List[DepositTermCreate]] = None
    interest_tiers: Optional[List[SavingsInterestRateCreate]] = None


class DepositProductOut(DepositProductBase):
    id: uuid.UUID
    product_type_domain: str
    interest_method_domain: str
    compounding_frequency_domain: str
    created_at: datetime
    updated_at: datetime
    terms: List[DepositTermOut] = []
    interest_tiers: List[SavingsInterestRateOut] = []

    model_config = ConfigDict(from_attributes=True)


# ==================== FIXED DEPOSITS ====================
class FixedDepositCreate(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    client_id: uuid.UUID
    source_account_id: Optional[uuid.UUID] = None
    deposit_product_id: uuid.UUID
    principal_amount: Decimal = Field(..., gt=0)
    term_months: int = Field(..., gt=0)
    interest_rate: Optional[Decimal] = None  # If not provided, derived from product/term
    start_date: Optional[date] = None
    maturity_instruction_code: str = "CREDIT_TO_ACCOUNT"
    auto_renew: bool = False
    created_by: Optional[uuid.UUID] = None


class FixedDepositRolloverRequest(BaseModel):
    new_term_months: Optional[int] = None
    new_interest_rate: Optional[Decimal] = None
    add_accrued_interest: bool = True
    auto_renew: Optional[bool] = None
    user_id: Optional[uuid.UUID] = None


class FixedDepositWithdrawRequest(BaseModel):
    payout_account_id: uuid.UUID
    penalty_rate_override: Optional[Decimal] = None
    notes: Optional[str] = None
    user_id: Optional[uuid.UUID] = None


class FixedDepositInterestOut(BaseModel):
    id: uuid.UUID
    fixed_deposit_id: uuid.UUID
    accrual_date: date
    rate: Decimal
    principal_base: Decimal
    accrued_amount: Decimal
    cumulative_amount: Decimal
    is_posted: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FixedDepositOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    client_id: uuid.UUID
    account_id: uuid.UUID
    source_account_id: Optional[uuid.UUID] = None
    deposit_product_id: uuid.UUID
    certificate_number: str
    currency_code: str
    principal_amount: Decimal
    interest_rate: Decimal
    term_months: int
    start_date: date
    maturity_date: date
    maturity_instruction_code: str
    maturity_instruction_domain: str
    status_code: str
    status_domain: str
    accrued_interest: Decimal
    paid_interest: Decimal
    premature_withdrawal_penalty: Decimal
    closed_at: Optional[datetime] = None
    closed_by: Optional[uuid.UUID] = None
    rolled_over_from_id: Optional[uuid.UUID] = None
    auto_renew: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== SAVINGS ACCRUALS & WITHDRAWALS ====================
class SavingsInterestAccrualOut(BaseModel):
    id: uuid.UUID
    account_id: uuid.UUID
    accrual_date: date
    principal_base: Decimal
    rate_applied: Decimal
    amount: Decimal
    is_capitalized: bool
    capitalized_at: Optional[datetime] = None
    is_posted: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DepositWithdrawalOut(BaseModel):
    id: uuid.UUID
    fixed_deposit_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    transaction_id: Optional[uuid.UUID] = None
    withdrawal_type_code: str
    withdrawal_type_domain: str
    principal_amount: Decimal
    interest_amount: Decimal
    penalty_amount: Decimal
    net_amount: Optional[Decimal] = None
    currency_code: str
    withdrawn_at: datetime
    notes: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)
