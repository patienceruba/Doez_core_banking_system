from uuid import UUID
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel, Field, ConfigDict
from app.gl.schemas import ChartOfAccountOut


# --- Account Product Schemas ---
class AccountProductBase(BaseModel):
    institution_id: UUID
    account_type_code: str = Field(..., max_length=50)
    gl_account_id: Optional[UUID] = None
    code: str = Field(..., max_length=30)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    currency_code: Optional[str] = Field(None, max_length=5)
    interest_rate: Optional[Decimal] = Field(Decimal("0"), ge=0)
    minimum_balance: Optional[Decimal] = Field(Decimal("0"), ge=0)
    overdraft_allowed: bool = False
    overdraft_limit: Optional[Decimal] = Field(Decimal("0"), ge=0)
    is_active: bool = True


class AccountProductCreate(AccountProductBase):
    pass


class AccountProductUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=150)
    gl_account_id: Optional[UUID] = None
    description: Optional[str] = None
    currency_code: Optional[str] = Field(None, max_length=5)
    interest_rate: Optional[Decimal] = Field(None, ge=0)
    minimum_balance: Optional[Decimal] = Field(None, ge=0)
    overdraft_allowed: Optional[bool] = None
    overdraft_limit: Optional[Decimal] = Field(None, ge=0)
    is_active: Optional[bool] = None


class AccountProductResponse(AccountProductBase):
    id: UUID
    account_type_domain: str
    created_at: datetime
    updated_at: datetime
    gl_account: Optional[ChartOfAccountOut] = None

    model_config = ConfigDict(from_attributes=True)



# --- Account Balance Schemas ---
class AccountBalanceResponse(BaseModel):
    id: UUID
    account_id: UUID
    ledger_balance: Decimal
    available_balance: Decimal
    blocked_amount: Decimal
    as_of: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AccountBalanceHistoryResponse(BaseModel):
    id: UUID
    account_id: UUID
    balance: Decimal
    transaction_id: Optional[UUID] = None
    recorded_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Account Holder & Signatory Schemas ---
class AccountHolderCreate(BaseModel):
    client_id: UUID
    holder_role_code: str = Field("PRIMARY", max_length=50)

class AccountHolderResponse(AccountHolderCreate):
    id: UUID
    account_id: UUID
    holder_role_domain: str
    added_at: datetime
    removed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class AccountSignatoryCreate(BaseModel):
    client_id: UUID
    signing_order: int = Field(1, ge=1)

class AccountSignatoryResponse(AccountSignatoryCreate):
    id: UUID
    account_id: UUID
    added_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Account Limit Schemas ---
class AccountLimitCreate(BaseModel):
    limit_type_code: str = Field(..., max_length=50)
    period_code: str = Field(..., max_length=50)
    limit_amount: Decimal = Field(..., gt=0)
    currency_code: Optional[str] = Field(None, max_length=5)
    is_active: bool = True

class AccountLimitResponse(AccountLimitCreate):
    id: UUID
    account_id: UUID
    limit_type_domain: str
    period_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Account Freeze & Block Schemas ---
class AccountFreezeRequest(BaseModel):
    reason: str

class AccountFreezeResponse(BaseModel):
    id: UUID
    account_id: UUID
    reason: str
    frozen_by: Optional[UUID] = None
    frozen_at: datetime
    released_by: Optional[UUID] = None
    released_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class AccountBlockRequest(BaseModel):
    amount: Decimal = Field(..., gt=0)
    reason: str

class AccountBlockResponse(BaseModel):
    id: UUID
    account_id: UUID
    amount: Decimal
    reason: str
    blocked_by: Optional[UUID] = None
    blocked_at: datetime
    released_by: Optional[UUID] = None
    released_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# --- Account Closure Schemas ---
class AccountClosureRequest(BaseModel):
    reason: str

class AccountClosureResponse(BaseModel):
    id: UUID
    account_id: UUID
    requested_by: Optional[UUID] = None
    reason: str
    requested_at: datetime
    approved_by: Optional[UUID] = None
    approved_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# --- Account Core Schemas ---
class AccountBase(BaseModel):
    institution_id: UUID
    branch_id: Optional[UUID] = None
    account_type_code: str = Field(..., max_length=50)
    account_product_id: Optional[UUID] = None
    gl_account_id: Optional[UUID] = None
    currency_code: str = Field(..., max_length=5)
    opened_date: Optional[date] = None
    notes: Optional[str] = None


class AccountOpenRequest(AccountBase):
    primary_client_id: UUID
    account_number: Optional[str] = Field(None, max_length=30, description="Auto-generated if omitted")
    initial_deposit: Optional[Decimal] = Field(Decimal("0"), ge=0)
    source_account_id: Optional[UUID] = Field(None, description="Optional existing account to debit for initial deposit")
    funding_method: Optional[str] = Field("CASH", description="Initial deposit funding method: CASH or TRANSFER")
    drawer_id: Optional[UUID] = Field(None, description="Optional specific teller till drawer ID")
    denominations: Optional[dict] = Field(None, description="Optional bill/coin breakdown for cash initial deposit")


class AccountUpdate(BaseModel):
    branch_id: Optional[UUID] = None
    account_product_id: Optional[UUID] = None
    gl_account_id: Optional[UUID] = None
    status_code: Optional[str] = Field(None, max_length=50)
    notes: Optional[str] = None


class AccountResponse(AccountBase):
    id: UUID
    client_id: Optional[UUID] = None
    account_number: str
    account_type_domain: str
    status_code: str
    status_domain: str
    closed_date: Optional[date] = None
    opened_by: Optional[UUID] = None
    closed_by: Optional[UUID] = None
    created_at: datetime
    updated_at: datetime
    balance: Optional[AccountBalanceResponse] = None
    gl_account: Optional[ChartOfAccountOut] = None
    holders: List[AccountHolderResponse] = []

    model_config = ConfigDict(from_attributes=True)


class AccountInterestAccrualItem(BaseModel):
    id: Optional[UUID] = None
    accrual_date: date
    opening_balance: Decimal
    interest_rate: Decimal
    accrued_amount: Decimal
    status_code: str = "ACCRUED"
    posted_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class AccountInterestSummaryResponse(BaseModel):
    account_id: UUID
    account_number: str
    account_type_code: str
    currency_code: str
    annual_interest_rate: Decimal
    ledger_balance: Decimal
    available_balance: Decimal
    daily_accrual_rate: Decimal
    projected_monthly_interest: Decimal
    projected_annual_interest: Decimal
    accrued_interest_to_date: Decimal
    accrual_basis: str = "Actual/365 Daily Accrual on Ledger Balance"
    capitalization_frequency: str = "MONTHLY"
    days_accrued_in_month: int = 0
    unposted_accruals_count: int = 0
    recent_accruals: List[AccountInterestAccrualItem] = []

    model_config = ConfigDict(from_attributes=True)


class AccountDetailResponse(AccountResponse):
    balance: Optional[AccountBalanceResponse] = None
    holders: List[AccountHolderResponse] = []
    signatories: List[AccountSignatoryResponse] = []
    limits: List[AccountLimitResponse] = []
    freezes: List[AccountFreezeResponse] = []
    blocks: List[AccountBlockResponse] = []
    closure: Optional[AccountClosureResponse] = None
    product: Optional[AccountProductResponse] = None
    gl_account: Optional[ChartOfAccountOut] = None
    interest_summary: Optional[AccountInterestSummaryResponse] = None

    model_config = ConfigDict(from_attributes=True)


