import uuid
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel, ConfigDict, Field


# ==================== CHART OF ACCOUNTS ====================
class ChartOfAccountBase(BaseModel):
    institution_id: uuid.UUID
    parent_id: Optional[uuid.UUID] = None
    code: str
    name: str
    description: Optional[str] = None
    account_category_code: str  # ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE
    account_type_code: str      # CASH, BANK, LOAN_RECEIVABLE, etc.
    normal_balance_code: str    # DEBIT or CREDIT
    usage_type: str = "GENERAL" # ACCOUNT, DEPOSIT_PRODUCT, LOAN_PRODUCT, TELLER, FEES_CHARGES, INTEREST_INCOME, INTEREST_EXPENSE, RECONCILIATION, TAX_REGULATORY, GENERAL
    currency_code: Optional[str] = None
    is_postable: bool = True
    is_active: bool = True


class ChartOfAccountCreate(ChartOfAccountBase):
    pass


class ChartOfAccountUpdate(BaseModel):
    code: Optional[str] = None
    name: Optional[str] = None
    description: Optional[str] = None
    account_category_code: Optional[str] = None
    account_type_code: Optional[str] = None
    normal_balance_code: Optional[str] = None
    currency_code: Optional[str] = None
    parent_id: Optional[uuid.UUID] = None
    usage_type: Optional[str] = None
    is_postable: Optional[bool] = None
    is_active: Optional[bool] = None


class ChartOfAccountOut(ChartOfAccountBase):
    id: uuid.UUID
    account_category_domain: str
    account_type_domain: str
    normal_balance_domain: str
    usage_domain: str = "GL_USAGE_TYPE"
    balance: Optional[Decimal] = Decimal("0")
    debit_balance: Optional[Decimal] = Decimal("0")
    credit_balance: Optional[Decimal] = Decimal("0")
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== ACCOUNTING PERIODS ====================
class AccountingPeriodBase(BaseModel):
    institution_id: uuid.UUID
    name: str
    period_start: date
    period_end: date
    status_code: str = "OPEN"  # OPEN, CLOSED, LOCKED


class AccountingPeriodCreate(AccountingPeriodBase):
    pass


class AccountingPeriodUpdate(BaseModel):
    name: Optional[str] = None
    status_code: Optional[str] = None


class AccountingPeriodOut(AccountingPeriodBase):
    id: uuid.UUID
    status_domain: str
    opened_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== JOURNAL ENTRIES & LINES ====================
class JournalEntryLineCreate(BaseModel):
    gl_account_id: uuid.UUID
    debit_amount: Decimal = Field(Decimal("0"), ge=0)
    credit_amount: Decimal = Field(Decimal("0"), ge=0)
    narrative: Optional[str] = None
    cost_center: Optional[str] = None


class JournalEntryLineOut(BaseModel):
    id: uuid.UUID
    journal_entry_id: uuid.UUID
    gl_account_id: uuid.UUID
    line_number: int
    debit_amount: Decimal
    credit_amount: Decimal
    signed_amount: Optional[Decimal] = None
    narrative: Optional[str] = None
    cost_center: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class JournalEntryCreate(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    transaction_id: Optional[uuid.UUID] = None
    entry_date: Optional[date] = None
    description: Optional[str] = None
    currency_code: str
    created_by: Optional[uuid.UUID] = None
    auto_post: bool = True
    lines: List[JournalEntryLineCreate]


class JournalEntryReverseRequest(BaseModel):
    reason: str
    reversed_by: uuid.UUID


class JournalEntryOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    transaction_id: Optional[uuid.UUID] = None
    entry_number: str
    entry_date: date
    description: Optional[str] = None
    status_code: str
    status_domain: str
    currency_code: str
    posted_at: Optional[datetime] = None
    posted_by: Optional[uuid.UUID] = None
    reversal_of: Optional[uuid.UUID] = None
    is_reversal: bool
    created_by: Optional[uuid.UUID] = None
    created_at: datetime
    updated_at: datetime
    lines: List[JournalEntryLineOut] = []

    model_config = ConfigDict(from_attributes=True)


# ==================== GENERAL LEDGER & TRIAL BALANCE ====================
class GeneralLedgerOut(BaseModel):
    id: uuid.UUID
    gl_account_id: uuid.UUID
    journal_entry_line_id: uuid.UUID
    journal_entry_id: uuid.UUID
    posted_at: datetime
    entry_date: date
    debit_amount: Decimal
    credit_amount: Decimal
    signed_amount: Decimal
    currency_code: str
    narrative: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class LedgerBalanceOut(BaseModel):
    id: uuid.UUID
    gl_account_id: uuid.UUID
    period_id: uuid.UUID
    opening_balance: Decimal
    total_debits: Decimal
    total_credits: Decimal
    balance: Decimal
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TrialBalanceItem(BaseModel):
    gl_account_id: uuid.UUID
    code: str
    name: str
    category: str
    normal_balance: str
    debit_balance: Decimal
    credit_balance: Decimal
    net_balance: Decimal


class TrialBalanceOut(BaseModel):
    institution_id: uuid.UUID
    period_id: Optional[uuid.UUID] = None
    as_of_date: date
    total_debit: Decimal
    total_credit: Decimal
    is_balanced: bool
    items: List[TrialBalanceItem]


class GLSummaryOut(BaseModel):
    institution_id: uuid.UUID
    total_assets: Decimal
    total_liabilities: Decimal
    total_equity: Decimal
    total_revenue: Decimal
    total_expense: Decimal
    net_income: Decimal
    gl_accounts_count: int
    journal_entries_count: int
    active_period_name: Optional[str] = None
    is_in_balance: bool


class GeneralLedgerDetailOut(BaseModel):
    id: uuid.UUID
    gl_account_id: uuid.UUID
    account_code: str
    account_name: str
    journal_entry_id: uuid.UUID
    entry_number: str
    posted_at: datetime
    entry_date: date
    debit_amount: Decimal
    credit_amount: Decimal
    signed_amount: Decimal
    currency_code: str
    narrative: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class SeedStandardCOARequest(BaseModel):
    institution_id: uuid.UUID
    currency_code: Optional[str] = "RWF"

