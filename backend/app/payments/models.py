import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import (
    Column, String, Text, Boolean, Date, DateTime, Numeric, Integer, ForeignKey, UniqueConstraint, CheckConstraint
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from app.database import Base


class PaymentChannel(Base):
    __tablename__ = "payment_channels"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    channel_code = Column(String(50), nullable=False)
    channel_domain = Column(String(50), nullable=False, default="PAYMENT_CHANNEL")
    code = Column(String(30), unique=True, nullable=False)
    name = Column(String(100), nullable=False)
    description = Column(Text, nullable=True)

    is_instant = Column(Boolean, nullable=False, default=False)
    is_cross_border = Column(Boolean, nullable=False, default=False)
    requires_approval = Column(Boolean, nullable=False, default=True)
    settlement_days = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    orders = relationship("PaymentOrder", back_populates="channel")


class PaymentProvider(Base):
    __tablename__ = "payment_providers"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=True, index=True)

    code = Column(String(30), nullable=False)
    name = Column(String(150), nullable=False)
    provider_type_code = Column(String(50), nullable=False, index=True)
    provider_type_domain = Column(String(50), nullable=False, default="PAYMENT_PROVIDER_TYPE")

    country_code = Column(String(5), nullable=True)
    swift_bic = Column(String(20), nullable=True)
    routing_number = Column(String(30), nullable=True)
    contact_email = Column(String(100), nullable=True)
    contact_phone = Column(String(30), nullable=True)

    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    external_accounts = relationship("ExternalPaymentAccount", back_populates="provider")


class ExternalPaymentAccount(Base):
    __tablename__ = "external_payment_accounts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    provider_id = Column(UUID(as_uuid=True), ForeignKey("payment_providers.id"), nullable=False, index=True)

    account_identifier = Column(String(100), nullable=False)
    account_name = Column(String(150), nullable=True)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=True)

    is_default = Column(Boolean, nullable=False, default=False)
    is_verified = Column(Boolean, nullable=False, default=False)
    verified_at = Column(DateTime, nullable=True)
    extra_metadata = Column("metadata", JSONB, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    provider = relationship("PaymentProvider", back_populates="external_accounts")
    orders = relationship("PaymentOrder", back_populates="external_account")

    __table_args__ = (
        UniqueConstraint("client_id", "provider_id", "account_identifier", name="uq_ext_pay_account"),
    )


class PaymentOrder(Base):
    __tablename__ = "payment_orders"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id"), nullable=False, index=True)

    order_number = Column(String(30), nullable=False)
    order_type_code = Column(String(50), nullable=False)
    order_type_domain = Column(String(50), nullable=False, default="PAYMENT_ORDER_TYPE")

    payment_channel_id = Column(UUID(as_uuid=True), ForeignKey("payment_channels.id"), nullable=False, index=True)

    beneficiary_name = Column(String(150), nullable=False)
    beneficiary_account = Column(String(100), nullable=True)
    beneficiary_bank = Column(String(150), nullable=True)
    beneficiary_details = Column(JSONB, nullable=True)

    external_payment_account_id = Column(UUID(as_uuid=True), ForeignKey("external_payment_accounts.id", ondelete="SET NULL"), nullable=True)

    amount = Column(Numeric(20, 4), nullable=False)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)
    fee_amount = Column(Numeric(20, 4), nullable=False, default=0)

    status_code = Column(String(50), nullable=False, default="DRAFT", index=True)
    status_domain = Column(String(50), nullable=False, default="PAYMENT_STATUS")

    scheduled_for = Column(DateTime, nullable=True, index=True)
    submitted_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    failed_at = Column(DateTime, nullable=True)
    failure_reason = Column(Text, nullable=True)

    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)
    provider_reference = Column(String(100), nullable=True)
    external_reference = Column(String(100), nullable=True)

    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    channel = relationship("PaymentChannel", back_populates="orders")
    external_account = relationship("ExternalPaymentAccount", back_populates="orders")
    status_history = relationship("PaymentStatusHistory", back_populates="order", cascade="all, delete-orphan")
    fees = relationship("PaymentFee", back_populates="order", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "order_number", name="uq_payment_order_number"),
        CheckConstraint("amount > 0", name="chk_payment_order_amount_pos"),
        CheckConstraint("fee_amount >= 0", name="chk_payment_order_fee_non_neg"),
    )


class PaymentStatusHistory(Base):
    __tablename__ = "payment_status_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    payment_order_id = Column(UUID(as_uuid=True), ForeignKey("payment_orders.id", ondelete="CASCADE"), nullable=False, index=True)

    from_status_code = Column(String(50), nullable=True)
    to_status_code = Column(String(50), nullable=False)
    status_domain = Column(String(50), nullable=False, default="PAYMENT_STATUS")

    changed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reason = Column(Text, nullable=True)
    changed_at = Column(DateTime, default=datetime.utcnow, index=True)

    order = relationship("PaymentOrder", back_populates="status_history")


class PaymentFee(Base):
    __tablename__ = "payment_fees"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    payment_order_id = Column(UUID(as_uuid=True), ForeignKey("payment_orders.id", ondelete="CASCADE"), nullable=False, index=True)

    fee_type_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    fee_code = Column(String(50), nullable=False)
    fee_name = Column(String(100), nullable=False)

    amount = Column(Numeric(20, 4), nullable=False)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)
    is_waived = Column(Boolean, nullable=False, default=False)
    waived_at = Column(DateTime, nullable=True)
    waived_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    waived_reason = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    order = relationship("PaymentOrder", back_populates="fees")

    __table_args__ = (
        CheckConstraint("amount >= 0", name="chk_payment_fee_amount_non_neg"),
    )


class Transfer(Base):
    __tablename__ = "transfers"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False, index=True)
    from_account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id"), nullable=False, index=True)
    to_account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id"), nullable=True, index=True)

    amount = Column(Numeric(20, 4), nullable=False)
    fee_amount = Column(Numeric(20, 4), nullable=True, default=Decimal("0"))
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)

    transfer_type_code = Column(String(50), nullable=False, index=True)
    transfer_type_domain = Column(String(50), nullable=False, default="TRANSFER_TYPE")

    status_code = Column(String(50), nullable=False, default="PENDING", index=True)
    status_domain = Column(String(50), nullable=False, default="TRANSFER_STATUS")

    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)
    counterparty_transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)

    scheduled_for = Column(DateTime, nullable=True, index=True)
    completed_at = Column(DateTime, nullable=True)
    failure_reason = Column(Text, nullable=True)

    external_reference = Column(String(100), nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    internal_details = relationship("InternalTransfer", back_populates="transfer", uselist=False, cascade="all, delete-orphan")
    external_details = relationship("ExternalTransfer", back_populates="transfer", uselist=False, cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_transfer_amount_pos"),
        CheckConstraint("to_account_id IS NULL OR from_account_id <> to_account_id", name="chk_transfer_differs"),
    )


class InternalTransfer(Base):
    __tablename__ = "internal_transfers"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    transfer_id = Column(UUID(as_uuid=True), ForeignKey("transfers.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)

    same_institution = Column(Boolean, nullable=False, default=True)
    same_branch = Column(Boolean, nullable=False, default=False)
    notes = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    transfer = relationship("Transfer", back_populates="internal_details")


class ExternalTransfer(Base):
    __tablename__ = "external_transfers"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    transfer_id = Column(UUID(as_uuid=True), ForeignKey("transfers.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)

    external_payment_account_id = Column(UUID(as_uuid=True), ForeignKey("external_payment_accounts.id", ondelete="SET NULL"), nullable=True)
    provider_id = Column(UUID(as_uuid=True), ForeignKey("payment_providers.id", ondelete="SET NULL"), nullable=True, index=True)

    beneficiary_name = Column(String(150), nullable=True)
    beneficiary_reference = Column(String(100), nullable=True)
    provider_reference = Column(String(100), nullable=True)
    batch_reference = Column(String(50), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    transfer = relationship("Transfer", back_populates="external_details")


class StandingOrder(Base):
    __tablename__ = "standing_orders"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False, index=True)
    from_account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id"), nullable=False, index=True)
    to_account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id"), nullable=False, index=True)

    amount = Column(Numeric(20, 4), nullable=False)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)
    frequency_code = Column(String(20), nullable=False)
    schedule_day = Column(Integer, nullable=False)
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=True)
    next_execution_date = Column(Date, nullable=False, index=True)

    status_code = Column(String(50), nullable=False, default="PENDING_APPROVAL", index=True)
    status_domain = Column(String(50), nullable=False, default="STANDING_ORDER_STATUS")
    failure_reason = Column(Text, nullable=True)
    last_executed_at = Column(DateTime, nullable=True)
    execution_count = Column(Integer, nullable=False, default=0)

    external_reference = Column(String(100), nullable=True)
    notes = Column(Text, nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    executions = relationship(
        "StandingOrderExecution",
        back_populates="standing_order",
        cascade="all, delete-orphan",
        order_by="StandingOrderExecution.scheduled_date.desc()",
    )

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_standing_order_amount_pos"),
        CheckConstraint("end_date IS NULL OR end_date >= start_date", name="chk_standing_order_dates"),
        CheckConstraint(
            "(frequency_code = 'WEEKLY' AND schedule_day BETWEEN 0 AND 6) OR "
            "(frequency_code = 'MONTHLY' AND schedule_day BETWEEN 1 AND 31)",
            name="chk_standing_order_schedule",
        ),
    )


class StandingOrderExecution(Base):
    __tablename__ = "standing_order_executions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    standing_order_id = Column(
        UUID(as_uuid=True), ForeignKey("standing_orders.id", ondelete="CASCADE"), nullable=False, index=True
    )
    scheduled_date = Column(Date, nullable=False)
    status_code = Column(String(30), nullable=False, default="PROCESSING", index=True)
    transfer_id = Column(UUID(as_uuid=True), ForeignKey("transfers.id", ondelete="SET NULL"), nullable=True)
    debit_transaction_id = Column(UUID(as_uuid=True), nullable=True)
    credit_transaction_id = Column(UUID(as_uuid=True), nullable=True)
    fee_amount = Column(Numeric(20, 4), nullable=False, default=0)
    failure_reason = Column(Text, nullable=True)
    attempted_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    completed_at = Column(DateTime, nullable=True)

    standing_order = relationship("StandingOrder", back_populates="executions")
    transfer = relationship("Transfer")

    __table_args__ = (
        UniqueConstraint("standing_order_id", "scheduled_date", name="uq_standing_order_execution_date"),
    )
