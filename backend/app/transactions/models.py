import uuid
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date, Numeric, Integer, ForeignKey, UniqueConstraint, CheckConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class Transaction(Base):
    __tablename__ = "transactions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id"), nullable=False, index=True)

    transaction_type_code = Column(String(50), nullable=False, index=True)
    transaction_type_domain = Column(String(50), nullable=False, default="TRANSACTION_TYPE")

    channel_code = Column(String(50), nullable=False, index=True)
    channel_domain = Column(String(50), nullable=False, default="TRANSACTION_CHANNEL")

    status_code = Column(String(50), nullable=False, default="PENDING", index=True)
    status_domain = Column(String(50), nullable=False, default="TRANSACTION_STATUS")

    direction_code = Column(String(50), nullable=False)  # DEBIT or CREDIT
    direction_domain = Column(String(50), nullable=False, default="TRANSACTION_DIRECTION")

    amount = Column(Numeric(20, 4), nullable=False)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)

    narrative = Column(String(255), nullable=True)
    description = Column(Text, nullable=True)

    value_date = Column(Date, nullable=False, default=date.today, index=True)
    posted_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    external_reference = Column(String(100), nullable=True, index=True)

    # Relationships
    references = relationship("TransactionReference", back_populates="transaction", cascade="all, delete-orphan")
    fees = relationship("TransactionFee", back_populates="transaction", cascade="all, delete-orphan")
    approvals = relationship("TransactionApproval", back_populates="transaction", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "external_reference", name="uq_transactions_ext_ref"),
        CheckConstraint("amount > 0", name="chk_transaction_amount_pos"),
    )


class TransactionReference(Base):
    __tablename__ = "transaction_references"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="CASCADE"), nullable=False, index=True)
    reference_type_code = Column(String(50), nullable=False)
    reference_type_domain = Column(String(50), nullable=False, default="TRANSACTION_REFERENCE_TYPE")
    reference_value = Column(String(255), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    transaction = relationship("Transaction", back_populates="references")

    __table_args__ = (
        UniqueConstraint("transaction_id", "reference_type_code", name="uq_transaction_reference"),
    )


class TransactionFee(Base):
    __tablename__ = "transaction_fees"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="CASCADE"), nullable=False, index=True)
    fee_type_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    fee_code = Column(String(100), nullable=False)
    fee_name = Column(String(255), nullable=False)
    amount = Column(Numeric(20, 4), nullable=False)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)
    is_reversed = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    transaction = relationship("Transaction", back_populates="fees")

    __table_args__ = (
        CheckConstraint("amount >= 0", name="chk_transaction_fee_amount_non_neg"),
    )


class TransactionApproval(Base):
    __tablename__ = "transaction_approvals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="CASCADE"), nullable=False, index=True)
    approver_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    status_code = Column(String(50), nullable=False, index=True)
    status_domain = Column(String(50), nullable=False, default="APPROVAL_STATUS")
    step_order = Column(Integer, nullable=False, default=1)
    comments = Column(Text, nullable=True)
    acted_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    transaction = relationship("Transaction", back_populates="approvals")

    __table_args__ = (
        UniqueConstraint("transaction_id", "step_order", name="uq_transaction_approval_step"),
        CheckConstraint("step_order > 0", name="chk_transaction_approval_step_order"),
    )


class TransactionReversal(Base):
    __tablename__ = "transaction_reversals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    original_transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id"), unique=True, nullable=False, index=True)
    reversal_transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id"), nullable=False, index=True)
    reason = Column(Text, nullable=False)
    reversed_by = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    reversed_at = Column(DateTime, nullable=False, default=datetime.utcnow)

    original_transaction = relationship("Transaction", foreign_keys=[original_transaction_id])
    reversal_transaction = relationship("Transaction", foreign_keys=[reversal_transaction_id])

    __table_args__ = (
        CheckConstraint("original_transaction_id <> reversal_transaction_id", name="chk_transaction_reversal_differs"),
    )
