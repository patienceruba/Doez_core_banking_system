"""
System Configuration Module — SQLAlchemy Models
Tables: sequences, reference_data, system_parameters,
        system_settings, holidays, working_days, business_dates
"""
import uuid
from datetime import datetime, date, time
from decimal import Decimal
from sqlalchemy import (
    Column, String, Boolean, Integer, BigInteger,
    Text, Date, DateTime, Time, ForeignKey, JSON,
    Numeric, CheckConstraint, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class Sequence(Base):
    """
    Atomic number generators for account numbers, loan numbers, etc.
    Format: {INSTITUTION NUMBER}{prefix}{year?}{month?}{day?}{padded_seq}{suffix}
    """
    __tablename__ = "sequences"

    id                 = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id     = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=True)

    code               = Column(String(50), nullable=False)
    name               = Column(String(150), nullable=False)
    description        = Column(Text)

    scope_code         = Column(String(50), nullable=False, default="GLOBAL")
    # scope_domain generated

    prefix             = Column(String(20), nullable=False, default="")
    suffix             = Column(String(20), nullable=False, default="")

    include_year       = Column(Boolean, nullable=False, default=False)
    include_month      = Column(Boolean, nullable=False, default=False)
    include_day        = Column(Boolean, nullable=False, default=False)

    current_value      = Column(BigInteger, nullable=False, default=0)
    increment_by       = Column(Integer, nullable=False, default=1)
    padding_length     = Column(Integer, nullable=False, default=6)

    reset_period_code  = Column(String(50), nullable=False, default="NEVER")
    # NEVER | ANNUAL | MONTHLY | DAILY

    last_reset_at      = Column(DateTime)
    is_active          = Column(Boolean, nullable=False, default=True)

    created_at         = Column(DateTime, default=datetime.utcnow)
    updated_at         = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("current_value >= 0", name="chk_sequence_current_value"),
        CheckConstraint("increment_by > 0", name="chk_sequence_increment"),
        CheckConstraint("padding_length BETWEEN 1 AND 20", name="chk_sequence_padding"),
        CheckConstraint(
            "reset_period_code IN ('NEVER','ANNUAL','MONTHLY','DAILY')",
            name="chk_sequence_reset_period",
        ),
    )


class ReferenceData(Base):
    """
    General-purpose reference values: country codes, bank codes,
    region codes, currency symbols, etc. Supports hierarchy via parent_id.
    """
    __tablename__ = "reference_data"

    id             = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=True)

    category_code  = Column(String(50), nullable=False)
    # category_domain generated

    code           = Column(String(50), nullable=False)
    value          = Column(String(255), nullable=False)
    description    = Column(Text)

    parent_id      = Column(UUID(as_uuid=True), ForeignKey("reference_data.id", ondelete="RESTRICT"), nullable=True)

    sort_order     = Column(Integer, nullable=False, default=0)
    is_active      = Column(Boolean, nullable=False, default=True)
    metadata_      = Column("metadata", JSON)     # extra attributes

    created_at     = Column(DateTime, default=datetime.utcnow)
    updated_at     = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("parent_id IS NULL OR parent_id <> id", name="chk_refdata_no_self"),
    )

    children       = relationship("ReferenceData",
                                  foreign_keys=[parent_id],
                                  back_populates="parent")
    parent         = relationship("ReferenceData",
                                  foreign_keys=[parent_id],
                                  back_populates="children",
                                  remote_side="ReferenceData.id")


class SystemParameter(Base):
    """Global (cross-institution) key/value settings."""
    __tablename__ = "system_parameters"

    id               = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    key              = Column(String(100), nullable=False, unique=True)
    value            = Column(Text)
    description      = Column(Text)

    value_type_code  = Column(String(50), nullable=False, default="STRING")
    # value_type_domain generated

    allowed_values   = Column(JSON)
    validation_regex = Column(String(500))
    min_value        = Column(Numeric(20, 4))
    max_value        = Column(Numeric(20, 4))

    is_encrypted     = Column(Boolean, nullable=False, default=False)
    is_editable      = Column(Boolean, nullable=False, default=True)
    is_public        = Column(Boolean, nullable=False, default=False)

    category         = Column(String(50))

    updated_by       = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at       = Column(DateTime, default=datetime.utcnow)
    updated_at       = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class SystemSetting(Base):
    """Per-institution key/value configuration settings."""
    __tablename__ = "system_settings"

    id               = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id   = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)

    key              = Column(String(100), nullable=False)
    value            = Column(Text)
    description      = Column(Text)

    value_type_code  = Column(String(50), nullable=False, default="STRING")
    # value_type_domain generated

    allowed_values   = Column(JSON)
    validation_regex = Column(String(500))
    min_value        = Column(Numeric(20, 4))
    max_value        = Column(Numeric(20, 4))

    is_encrypted     = Column(Boolean, nullable=False, default=False)
    is_editable      = Column(Boolean, nullable=False, default=True)
    is_public        = Column(Boolean, nullable=False, default=False)

    category         = Column(String(50))

    updated_by       = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at       = Column(DateTime, default=datetime.utcnow)
    updated_at       = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "key", name="uq_system_setting"),
    )


class Holiday(Base):
    """Institution-specific public holidays and bank closures."""
    __tablename__ = "holidays"

    id                = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id    = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)

    holiday_date      = Column(Date, nullable=False)
    name              = Column(String(150), nullable=False)
    description       = Column(Text)

    holiday_type_code = Column(String(50), nullable=False, default="PUBLIC")
    # holiday_type_domain generated

    is_full_closure   = Column(Boolean, nullable=False, default=True)
    is_recurring      = Column(Boolean, nullable=False, default=False)

    created_by        = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at        = Column(DateTime, default=datetime.utcnow)
    updated_at        = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "holiday_date", "name", name="uq_holiday"),
    )


class WorkingDay(Base):
    """Per-institution day-of-week opening/closing configuration."""
    __tablename__ = "working_days"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id      = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)

    day_of_week_code    = Column(String(50), nullable=False)
    # day_of_week_domain generated

    day_of_week_number  = Column(Integer, nullable=False)  # 0=Sunday … 6=Saturday

    is_working          = Column(Boolean, nullable=False, default=True)
    opening_time        = Column(Time)
    closing_time        = Column(Time)

    created_at          = Column(DateTime, default=datetime.utcnow)
    updated_at          = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "day_of_week_number", name="uq_working_day"),
        CheckConstraint("day_of_week_number BETWEEN 0 AND 6", name="chk_working_day_dow"),
        CheckConstraint(
            "closing_time IS NULL OR opening_time IS NULL OR closing_time > opening_time",
            name="chk_working_day_times",
        ),
    )


class BusinessDate(Base):
    """
    Current business date per institution (and optionally per branch).
    Drives EOD / BOD processing.
    Lifecycle: OPEN → EOD_RUNNING → CLOSED → (next day) OPEN
    """
    __tablename__ = "business_dates"

    id               = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id   = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)
    branch_id        = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="CASCADE"), nullable=True)

    current_date     = Column(Date, nullable=False)
    previous_date    = Column(Date)

    status_code      = Column(String(50), nullable=False, default="OPEN")
    # OPEN | EOD_RUNNING | CLOSED

    opened_at        = Column(DateTime)
    opened_by        = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    closed_at        = Column(DateTime)
    closed_by        = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    eod_started_at   = Column(DateTime)
    eod_completed_at = Column(DateTime)
    eod_run_by       = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    notes            = Column(Text)
    created_at       = Column(DateTime, default=datetime.utcnow)
    updated_at       = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        CheckConstraint(
            "status_code IN ('OPEN','EOD_RUNNING','CLOSED')",
            name="chk_business_date_status",
        ),
    )


class SystemActivityOperation(Base):
    """
    Configuration mapping between System Activities (events/actions across CBS modules)
    and their operational/financial classifications (Operation Types, GL impact, maker-checker rules, and fees).
    """
    __tablename__ = "system_activity_operations"

    id                          = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id              = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=True, index=True)

    activity_code               = Column(String(100), nullable=False, index=True)
    activity_name               = Column(String(150), nullable=False)
    module                      = Column(String(50), nullable=False, default="TRANSACTIONS", index=True)

    operation_type_code         = Column(String(100), nullable=False, index=True)
    operation_type_name         = Column(String(150), nullable=False)

    category_code               = Column(String(50), nullable=False, default="FINANCIAL", index=True)
    # FINANCIAL | OPERATIONAL | ADMINISTRATIVE | COMPLIANCE | BATCH

    direction_code              = Column(String(20), nullable=False, default="BOTH")
    # DEBIT | CREDIT | BOTH | NON_FINANCIAL

    default_transaction_type    = Column(String(50), nullable=True)
    # TRANSFER_OUT | TRANSFER_IN | DEPOSIT | WITHDRAWAL | JOURNAL | DISBURSEMENT | REPAYMENT | FEE | etc.

    description                 = Column(Text, nullable=True)

    gl_impact_type              = Column(String(50), nullable=False, default="DIRECT_POSTING")
    # DIRECT_POSTING | SUSPENSE_CLEARING | BATCH_SETTLEMENT | MEMORANDUM | NO_GL

    is_fee_applicable           = Column(Boolean, nullable=False, default=False)
    default_fee_code            = Column(String(50), nullable=True)

    requires_approval           = Column(Boolean, nullable=False, default=False)
    approval_threshold_amount   = Column(Numeric(20, 4), nullable=True)
    requires_otp                = Column(Boolean, nullable=False, default=False)

    notification_template_code  = Column(String(100), nullable=True)

    is_active                   = Column(Boolean, nullable=False, default=True)
    is_system                   = Column(Boolean, nullable=False, default=False)

    metadata_                   = Column("metadata", JSON, nullable=True)

    created_at                  = Column(DateTime, default=datetime.utcnow)
    updated_at                  = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "activity_code", name="uq_activity_operation_inst"),
    )

