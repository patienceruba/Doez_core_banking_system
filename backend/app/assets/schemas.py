import uuid
from decimal import Decimal
from datetime import datetime, date
from typing import Optional, List
from pydantic import BaseModel, ConfigDict, Field


# ── Category Schemas ──

class AssetCategoryBase(BaseModel):
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    default_useful_life_months: int = Field(36, ge=1)
    depreciation_method: str = Field("STRAIGHT_LINE", max_length=50)
    default_annual_depreciation_rate: Optional[Decimal] = Field(Decimal("0"), ge=0)
    asset_gl_account_id: Optional[uuid.UUID] = None
    accumulated_depreciation_gl_account_id: Optional[uuid.UUID] = None
    depreciation_expense_gl_account_id: Optional[uuid.UUID] = None
    gain_loss_gl_account_id: Optional[uuid.UUID] = None
    is_active: bool = True


class AssetCategoryCreate(AssetCategoryBase):
    institution_id: uuid.UUID


class AssetCategoryUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    default_useful_life_months: Optional[int] = Field(None, ge=1)
    depreciation_method: Optional[str] = None
    default_annual_depreciation_rate: Optional[Decimal] = None
    asset_gl_account_id: Optional[uuid.UUID] = None
    accumulated_depreciation_gl_account_id: Optional[uuid.UUID] = None
    depreciation_expense_gl_account_id: Optional[uuid.UUID] = None
    gain_loss_gl_account_id: Optional[uuid.UUID] = None
    is_active: Optional[bool] = None


class AssetCategoryOut(AssetCategoryBase):
    id: uuid.UUID
    institution_id: uuid.UUID
    created_at: datetime
    updated_at: datetime

    # Display labels for resolved GL accounts
    asset_gl_name: Optional[str] = None
    asset_gl_code: Optional[str] = None
    accumulated_depreciation_gl_name: Optional[str] = None
    accumulated_depreciation_gl_code: Optional[str] = None
    depreciation_expense_gl_name: Optional[str] = None
    depreciation_expense_gl_code: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


# ── Asset Schemas ──

class AssetBase(BaseModel):
    category_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    name: str = Field(..., max_length=200)
    description: Optional[str] = None
    serial_number: Optional[str] = None
    model: Optional[str] = None
    location: Optional[str] = None
    custodian_name: Optional[str] = None

    acquisition_date: date = Field(default_factory=date.today)
    acquisition_cost: Decimal = Field(..., gt=0)
    salvage_value: Decimal = Field(Decimal("0"), ge=0)
    currency_code: str = Field("RWF", max_length=5)

    useful_life_months: int = Field(36, ge=1)
    depreciation_method: str = Field("STRAIGHT_LINE", max_length=50)
    annual_depreciation_rate: Optional[Decimal] = None

    # GL overrides
    asset_gl_account_id: Optional[uuid.UUID] = None
    accumulated_depreciation_gl_account_id: Optional[uuid.UUID] = None
    depreciation_expense_gl_account_id: Optional[uuid.UUID] = None
    gain_loss_gl_account_id: Optional[uuid.UUID] = None


class AssetCreate(AssetBase):
    institution_id: uuid.UUID
    asset_number: Optional[str] = None  # If not provided, auto-generated (e.g. AST-2026-0001)
    status_code: str = "ACTIVE"


class AssetUpdate(BaseModel):
    category_id: Optional[uuid.UUID] = None
    branch_id: Optional[uuid.UUID] = None
    name: Optional[str] = None
    description: Optional[str] = None
    serial_number: Optional[str] = None
    model: Optional[str] = None
    location: Optional[str] = None
    custodian_name: Optional[str] = None
    salvage_value: Optional[Decimal] = None
    useful_life_months: Optional[int] = Field(None, ge=1)
    status_code: Optional[str] = None
    asset_gl_account_id: Optional[uuid.UUID] = None
    accumulated_depreciation_gl_account_id: Optional[uuid.UUID] = None
    depreciation_expense_gl_account_id: Optional[uuid.UUID] = None
    gain_loss_gl_account_id: Optional[uuid.UUID] = None


class AssetDisposeRequest(BaseModel):
    disposal_date: date = Field(default_factory=date.today)
    disposal_proceeds: Decimal = Field(Decimal("0"), ge=0)
    disposal_notes: Optional[str] = None
    settlement_gl_account_id: Optional[uuid.UUID] = None  # Account receiving proceeds (e.g. Cash/Bank), default 1011/1012


class AssetDepreciationEntryOut(BaseModel):
    id: uuid.UUID
    asset_id: uuid.UUID
    period_date: date
    period_name: str
    beginning_book_value: Decimal
    depreciation_amount: Decimal
    accumulated_depreciation_after: Decimal
    ending_book_value: Decimal
    journal_entry_id: Optional[uuid.UUID] = None
    is_posted: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AssetOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    category_id: uuid.UUID
    category_name: Optional[str] = None
    branch_name: Optional[str] = None

    asset_number: str
    name: str
    description: Optional[str] = None
    serial_number: Optional[str] = None
    model: Optional[str] = None
    location: Optional[str] = None
    custodian_name: Optional[str] = None

    acquisition_date: date
    acquisition_cost: Decimal
    salvage_value: Decimal
    currency_code: str

    useful_life_months: int
    depreciation_method: str
    annual_depreciation_rate: Optional[Decimal] = None

    status_code: str
    accumulated_depreciation: Decimal
    current_book_value: Decimal
    last_depreciation_date: Optional[date] = None

    # Disposal details
    disposal_date: Optional[date] = None
    disposal_proceeds: Optional[Decimal] = None
    disposal_notes: Optional[str] = None
    disposal_journal_entry_id: Optional[uuid.UUID] = None

    # GL account IDs and names
    asset_gl_account_id: Optional[uuid.UUID] = None
    asset_gl_name: Optional[str] = None
    accumulated_depreciation_gl_account_id: Optional[uuid.UUID] = None
    accumulated_depreciation_gl_name: Optional[str] = None
    depreciation_expense_gl_account_id: Optional[uuid.UUID] = None
    depreciation_expense_gl_name: Optional[str] = None

    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DepreciationScheduleForecastItem(BaseModel):
    month_index: int
    period_date: date
    period_name: str
    beginning_book_value: Decimal
    depreciation_amount: Decimal
    accumulated_depreciation: Decimal
    ending_book_value: Decimal
    is_historical: bool = False


class AssetDetailOut(AssetOut):
    depreciation_history: List[AssetDepreciationEntryOut] = []
    depreciation_schedule: List[DepreciationScheduleForecastItem] = []


# ── Depreciation Run Schemas ──

class DepreciationRunRequest(BaseModel):
    institution_id: uuid.UUID
    period_date: Optional[date] = None  # Defaults to end of current month
    notes: Optional[str] = None


class DepreciationRunOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    run_date: date
    period_name: str
    period_date: date
    assets_count: int
    total_depreciation_amount: Decimal
    currency_code: str
    journal_entry_id: Optional[uuid.UUID] = None
    journal_entry_number: Optional[str] = None
    status: str
    notes: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ── KPI & Summary Schemas ──

class CategorySummary(BaseModel):
    category_id: uuid.UUID
    category_name: str
    category_code: str
    count: int
    total_cost: Decimal
    total_accumulated_depreciation: Decimal
    total_net_book_value: Decimal


class AssetsSummaryOut(BaseModel):
    total_assets_count: int
    active_assets_count: int
    fully_depreciated_count: int
    disposed_count: int

    total_acquisition_cost: Decimal
    total_accumulated_depreciation: Decimal
    total_net_book_value: Decimal
    current_month_depreciation: Decimal

    currency_code: str = "RWF"
    categories_summary: List[CategorySummary] = []
