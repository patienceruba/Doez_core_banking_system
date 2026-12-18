import uuid
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date, Numeric, Integer, ForeignKey, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import AssetsBase


class AssetCategory(AssetsBase):
    __tablename__ = "asset_categories"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    code = Column(String(50), nullable=False)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)

    # Standard / default useful life in months (e.g. IT=36, Furniture=60, Vehicles=60, Buildings=360)
    default_useful_life_months = Column(Integer, nullable=False, default=36)
    
    # STRAIGHT_LINE or REDUCING_BALANCE
    depreciation_method = Column(String(50), nullable=False, default="STRAIGHT_LINE")
    default_annual_depreciation_rate = Column(Numeric(8, 4), nullable=True, default=0)

    # Default GL Account Mapping (logical references to doez_cbs_db.chart_of_accounts)
    asset_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    accumulated_depreciation_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    depreciation_expense_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    gain_loss_gl_account_id = Column(UUID(as_uuid=True), nullable=True)

    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships (within doez_assets_db)
    assets = relationship("Asset", back_populates="category")

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_asset_category_code_inst"),
    )


class Asset(AssetsBase):
    __tablename__ = "assets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    category_id = Column(UUID(as_uuid=True), ForeignKey("asset_categories.id", ondelete="RESTRICT"), nullable=False, index=True)

    asset_number = Column(String(50), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    serial_number = Column(String(100), nullable=True)
    model = Column(String(100), nullable=True)
    location = Column(String(150), nullable=True)
    custodian_name = Column(String(150), nullable=True)

    # Financial / Valuation parameters
    acquisition_date = Column(Date, nullable=False, default=date.today)
    acquisition_cost = Column(Numeric(20, 4), nullable=False)
    salvage_value = Column(Numeric(20, 4), nullable=False, default=0)
    currency_code = Column(String(5), nullable=False, default="RWF")

    useful_life_months = Column(Integer, nullable=False, default=36)
    depreciation_method = Column(String(50), nullable=False, default="STRAIGHT_LINE")  # STRAIGHT_LINE, REDUCING_BALANCE
    annual_depreciation_rate = Column(Numeric(8, 4), nullable=True)  # Used for reducing balance

    # State tracking
    status_code = Column(String(50), nullable=False, default="ACTIVE", index=True)  # DRAFT, ACTIVE, FULLY_DEPRECIATED, DISPOSED, WRITTEN_OFF
    accumulated_depreciation = Column(Numeric(20, 4), nullable=False, default=0)
    current_book_value = Column(Numeric(20, 4), nullable=False)
    last_depreciation_date = Column(Date, nullable=True)

    # Disposal / Write-off information
    disposal_date = Column(Date, nullable=True)
    disposal_proceeds = Column(Numeric(20, 4), nullable=True)
    disposal_notes = Column(Text, nullable=True)
    disposal_journal_entry_id = Column(UUID(as_uuid=True), nullable=True)

    # Specific GL overrides (if null, defaults to category GL accounts)
    asset_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    accumulated_depreciation_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    depreciation_expense_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    gain_loss_gl_account_id = Column(UUID(as_uuid=True), nullable=True)

    created_by = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships (within doez_assets_db)
    category = relationship("AssetCategory", back_populates="assets")
    depreciation_entries = relationship("AssetDepreciationEntry", back_populates="asset", cascade="all, delete-orphan", order_by="AssetDepreciationEntry.period_date")

    __table_args__ = (
        UniqueConstraint("institution_id", "asset_number", name="uq_asset_number_inst"),
    )


class AssetDepreciationRun(AssetsBase):
    __tablename__ = "asset_depreciation_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    run_date = Column(Date, nullable=False, default=date.today)
    period_name = Column(String(50), nullable=False)  # e.g. "OCT-2026" or "2026-10"
    period_date = Column(Date, nullable=False)         # End date of the period, e.g. 2026-10-31

    assets_count = Column(Integer, nullable=False, default=0)
    total_depreciation_amount = Column(Numeric(20, 4), nullable=False, default=0)
    currency_code = Column(String(5), nullable=False, default="RWF")

    journal_entry_id = Column(UUID(as_uuid=True), nullable=True)
    status = Column(String(50), nullable=False, default="COMPLETED")  # COMPLETED, REVERSED
    notes = Column(Text, nullable=True)

    executed_by = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships (within doez_assets_db)
    entries = relationship("AssetDepreciationEntry", back_populates="run", cascade="all, delete-orphan")


class AssetDepreciationEntry(AssetsBase):
    __tablename__ = "asset_depreciation_entries"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    asset_id = Column(UUID(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=False, index=True)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    depreciation_run_id = Column(UUID(as_uuid=True), ForeignKey("asset_depreciation_runs.id", ondelete="SET NULL"), nullable=True, index=True)

    period_date = Column(Date, nullable=False, index=True)
    period_name = Column(String(50), nullable=False)

    beginning_book_value = Column(Numeric(20, 4), nullable=False)
    depreciation_amount = Column(Numeric(20, 4), nullable=False)
    accumulated_depreciation_after = Column(Numeric(20, 4), nullable=False)
    ending_book_value = Column(Numeric(20, 4), nullable=False)

    journal_entry_id = Column(UUID(as_uuid=True), nullable=True)
    is_posted = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships (within doez_assets_db)
    asset = relationship("Asset", back_populates="depreciation_entries")
    run = relationship("AssetDepreciationRun", back_populates="entries")
