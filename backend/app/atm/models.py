from __future__ import annotations

import uuid
from datetime import datetime, date
from decimal import Decimal
from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Numeric, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.database import Base


class AtmTerminal(Base):
    __tablename__ = "atm_terminals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), nullable=True)
    terminal_code = Column(String(40), nullable=False, unique=True, index=True)
    terminal_name = Column(String(150), nullable=False)
    location = Column(String(255), nullable=False)
    currency = Column(String(10), nullable=False, default="USD")
    cash_gl_account_code = Column(String(30), nullable=False, default="1013")
    cash_balance = Column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    max_capacity = Column(Numeric(18, 4), nullable=False, default=Decimal("100000"))
    low_cash_threshold = Column(Numeric(18, 4), nullable=False, default=Decimal("10000"))
    # ONLINE, OFFLINE, MAINTENANCE, OUT_OF_CASH
    status = Column(String(20), nullable=False, default="ONLINE", index=True)
    last_heartbeat_at = Column(DateTime, nullable=True, default=datetime.utcnow)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    replenishments = relationship(
        "AtmCashReplenishment", back_populates="terminal", cascade="all, delete-orphan"
    )
    transactions = relationship("AtmTransaction", back_populates="terminal")


class AtmCashReplenishment(Base):
    __tablename__ = "atm_cash_replenishments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    terminal_id = Column(
        UUID(as_uuid=True), ForeignKey("atm_terminals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    operation_type = Column(String(20), nullable=False)  # LOAD, UNLOAD
    amount = Column(Numeric(18, 4), nullable=False)
    balance_before = Column(Numeric(18, 4), nullable=False)
    balance_after = Column(Numeric(18, 4), nullable=False)
    reference = Column(String(80), nullable=True)
    notes = Column(String(255), nullable=True)
    performed_by = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)

    terminal = relationship("AtmTerminal", back_populates="replenishments")


class AtmCard(Base):
    __tablename__ = "atm_cards"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    account_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    client_id = Column(UUID(as_uuid=True), nullable=True)
    account_number = Column(String(40), nullable=False)
    card_number_masked = Column(String(25), nullable=False, index=True)
    card_holder_name = Column(String(150), nullable=False)
    card_type = Column(String(20), nullable=False, default="DEBIT")  # DEBIT, PREPAID
    daily_withdrawal_limit = Column(Numeric(18, 4), nullable=False, default=Decimal("1000"))
    fee_amount = Column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    fee_waived = Column(Boolean, nullable=False, default=False)
    status = Column(String(20), nullable=False, default="ACTIVE", index=True)  # ACTIVE, BLOCKED, EXPIRED, CANCELLED
    issued_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    expires_at = Column(Date, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)


class AtmTransaction(Base):
    __tablename__ = "atm_transactions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    terminal_id = Column(UUID(as_uuid=True), ForeignKey("atm_terminals.id"), nullable=False, index=True)
    card_id = Column(UUID(as_uuid=True), ForeignKey("atm_cards.id"), nullable=True, index=True)
    account_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    transaction_type = Column(String(30), nullable=False)  # WITHDRAWAL, DEPOSIT, BALANCE_INQUIRY
    amount = Column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    currency = Column(String(10), nullable=False, default="USD")
    fee_amount = Column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    status = Column(String(20), nullable=False, default="APPROVED")  # APPROVED, DECLINED
    decline_reason = Column(String(255), nullable=True)
    reference_number = Column(String(80), nullable=False, unique=True, index=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)

    terminal = relationship("AtmTerminal", back_populates="transactions")
