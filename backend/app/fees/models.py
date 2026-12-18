import uuid
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date, Numeric, Integer, ForeignKey, UniqueConstraint, CheckConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class FeeDefinition(Base):
    __tablename__ = "fee_definitions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)

    code = Column(String(50), nullable=False, index=True)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)

    category_code = Column(String(50), nullable=False, default="TRANSACTION", index=True)
    # TRANSACTION, ACCOUNT_MAINTENANCE, LOAN_PROCESSING, LOAN_LATE_FEE, PAYMENT_CHANNEL, CARD_SERVICE, TELLER_CASH, GENERAL

    fee_type_code = Column(String(50), nullable=False, default="FLAT", index=True)
    # FLAT, PERCENTAGE, TIERED_FLAT, TIERED_PERCENTAGE, HYBRID

    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False, default="RWF")

    flat_amount = Column(Numeric(20, 4), nullable=False, default=0.0)
    percentage_rate = Column(Numeric(8, 4), nullable=False, default=0.0)  # e.g. 1.5000 = 1.5%

    min_fee = Column(Numeric(20, 4), nullable=True)
    max_fee = Column(Numeric(20, 4), nullable=True)

    is_taxable = Column(Boolean, nullable=False, default=True)
    tax_percentage = Column(Numeric(8, 4), nullable=False, default=18.0)  # 18% VAT standard

    income_gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=True)
    tax_gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=True)

    is_active = Column(Boolean, nullable=False, default=True)
    effective_from = Column(Date, nullable=False, default=date.today)
    effective_to = Column(Date, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    tiers = relationship("FeeTier", back_populates="fee_definition", cascade="all, delete-orphan", order_by="FeeTier.tier_order")
    income_gl = relationship("ChartOfAccount", foreign_keys=[income_gl_account_id])
    tax_gl = relationship("ChartOfAccount", foreign_keys=[tax_gl_account_id])


class FeeTier(Base):
    __tablename__ = "fee_tiers"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    fee_definition_id = Column(UUID(as_uuid=True), ForeignKey("fee_definitions.id", ondelete="CASCADE"), nullable=False, index=True)

    tier_order = Column(Integer, nullable=False, default=1)
    min_amount = Column(Numeric(20, 4), nullable=False, default=0.0)
    max_amount = Column(Numeric(20, 4), nullable=True)  # Null = Unbounded

    fee_amount = Column(Numeric(20, 4), nullable=False, default=0.0)
    percentage_rate = Column(Numeric(8, 4), nullable=False, default=0.0)

    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    fee_definition = relationship("FeeDefinition", back_populates="tiers")


class FeeCorrection(Base):
    __tablename__ = "fee_corrections"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)

    correction_number = Column(String(50), nullable=False, unique=True, index=True)

    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="RESTRICT"), nullable=True, index=True)
    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True, index=True)
    fee_definition_id = Column(UUID(as_uuid=True), ForeignKey("fee_definitions.id", ondelete="SET NULL"), nullable=True)
    loan_application_id = Column(UUID(as_uuid=True), nullable=True, index=True)

    correction_type_code = Column(String(50), nullable=False, default="REFUND_CORRECTION", index=True)
    # REFUND_CORRECTION, WAIVER_BEFORE_COLLECTION, PARTIAL_ADJUSTMENT, RATE_RECALCULATION

    original_fee_amount = Column(Numeric(20, 4), nullable=False)
    corrected_fee_amount = Column(Numeric(20, 4), nullable=False)
    adjustment_amount = Column(Numeric(20, 4), nullable=False)  # Amount to refund or waive

    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False, default="RWF")

    reason_code = Column(String(50), nullable=False, default="OVERCHARGED_CLIENT", index=True)
    # OVERCHARGED_CLIENT, SYSTEM_GLITCH, DISPUTE_SETTLED, GOODWILL_WAIVER, LOAN_RESTRUCTURING, MANAGEMENT_APPROVAL, INCORRECT_TIER
    reason_narrative = Column(Text, nullable=False)

    status_code = Column(String(50), nullable=False, default="PENDING_APPROVAL", index=True)
    # PENDING_APPROVAL, APPROVED, REJECTED, POSTED, CANCELLED

    maker_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    checker_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    checker_notes = Column(Text, nullable=True)

    posted_transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)

    posted_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    account = relationship("Account", foreign_keys=[account_id])
    transaction = relationship("Transaction", foreign_keys=[transaction_id])
    fee_definition = relationship("FeeDefinition", foreign_keys=[fee_definition_id])
    maker = relationship("User", foreign_keys=[maker_user_id])
    checker = relationship("User", foreign_keys=[checker_user_id])
    posted_transaction = relationship("Transaction", foreign_keys=[posted_transaction_id])


class WaitingFee(Base):
    __tablename__ = "waiting_fees"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    fee_definition_id = Column(UUID(as_uuid=True), ForeignKey("fee_definitions.id", ondelete="SET NULL"), nullable=True)

    fee_code = Column(String(50), nullable=False, default="ACCOUNT_MONTHLY_MAINTENANCE")
    fee_name = Column(String(200), nullable=False, default="Monthly Current Account Maintenance Fee")
    billing_period = Column(String(50), nullable=False)
    cycle_number = Column(Integer, nullable=False, default=1)
    due_date = Column(Date, nullable=False)
    days_past_when_assessed = Column(Integer, nullable=False, default=0)

    base_fee = Column(Numeric(20, 4), nullable=False)
    tax_amount = Column(Numeric(20, 4), nullable=False, default=0.0)
    total_fee = Column(Numeric(20, 4), nullable=False)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False, default="RWF")

    status_code = Column(String(30), nullable=False, default="WAITING", index=True)
    # WAITING, DEDUCTED, WAIVED, CANCELLED

    reference = Column(String(100), nullable=False, unique=True, index=True)
    deducted_transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)
    deducted_at = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    account = relationship("Account", foreign_keys=[account_id])
    fee_definition = relationship("FeeDefinition", foreign_keys=[fee_definition_id])
    deducted_transaction = relationship("Transaction", foreign_keys=[deducted_transaction_id])
