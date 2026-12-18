from __future__ import annotations

import uuid
from datetime import datetime, date
from decimal import Decimal
from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, Numeric, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.database import Base


class ChequeBookRequest(Base):
    __tablename__ = "cheque_book_requests"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), nullable=True)
    account_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    account_number = Column(String(40), nullable=False)
    currency = Column(String(10), nullable=False, default="USD")
    request_number = Column(String(40), nullable=False, unique=True, index=True)
    requested_pages = Column(Integer, nullable=False, default=25)
    fee_amount = Column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    fee_waived = Column(Boolean, nullable=False, default=False)
    status = Column(String(20), nullable=False, default="REQUESTED", index=True)  # REQUESTED, REGISTERED, ISSUED, REJECTED
    notes = Column(String(255), nullable=True)
    requested_by = Column(UUID(as_uuid=True), nullable=True)
    requested_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    registered_by = Column(UUID(as_uuid=True), nullable=True)
    registered_at = Column(DateTime, nullable=True)
    issued_by = Column(UUID(as_uuid=True), nullable=True)
    issued_at = Column(DateTime, nullable=True)
    cheque_book_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)


class ChequeBook(Base):
    __tablename__ = "cheque_books"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), nullable=True)
    account_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    account_number = Column(String(40), nullable=False)
    request_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    book_number = Column(String(40), nullable=False, unique=True, index=True)
    start_leaf_number = Column(Integer, nullable=False)
    end_leaf_number = Column(Integer, nullable=False)
    total_leaves = Column(Integer, nullable=False)
    leaves_used = Column(Integer, nullable=False, default=0)
    currency = Column(String(10), nullable=False, default="USD")
    status = Column(String(20), nullable=False, default="ACTIVE")  # REGISTERED, ACTIVE, EXHAUSTED, CANCELLED
    registered_by = Column(UUID(as_uuid=True), nullable=True)
    registered_at = Column(DateTime, nullable=True)
    issued_by = Column(UUID(as_uuid=True), nullable=True)
    issued_at = Column(DateTime, nullable=True, default=datetime.utcnow)
    collected_by = Column(String(120), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    leaves = relationship("ChequeLeaf", back_populates="cheque_book", cascade="all, delete-orphan")


class ChequeLeaf(Base):
    __tablename__ = "cheque_leaves"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cheque_book_id = Column(UUID(as_uuid=True), ForeignKey("cheque_books.id", ondelete="CASCADE"), nullable=False, index=True)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    account_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    leaf_number = Column(String(30), nullable=False, index=True)
    # UNUSED, ISSUED, PRESENTED, CLEARED, BOUNCED, STOPPED, CANCELLED
    status = Column(String(20), nullable=False, default="UNUSED", index=True)
    payee_name = Column(String(200), nullable=True)
    amount = Column(Numeric(18, 4), nullable=True)
    currency = Column(String(10), nullable=True)
    issue_date = Column(Date, nullable=True)
    presented_date = Column(DateTime, nullable=True)
    cleared_date = Column(DateTime, nullable=True)
    bounce_reason_code = Column(String(60), nullable=True)
    bounce_reason = Column(String(255), nullable=True)
    stop_reason = Column(String(255), nullable=True)
    clearing_type = Column(String(20), nullable=True)  # INWARD, OUTWARD, INTERNAL
    reference_number = Column(String(80), nullable=True)
    processed_by = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    cheque_book = relationship("ChequeBook", back_populates="leaves")


class ChequeStopPayment(Base):
    __tablename__ = "cheque_stop_payments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    account_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    cheque_book_id = Column(UUID(as_uuid=True), nullable=True)
    leaf_number = Column(String(30), nullable=False, index=True)
    reason = Column(String(255), nullable=False)
    status = Column(String(20), nullable=False, default="ACTIVE")  # ACTIVE, RELEASED
    requested_by = Column(UUID(as_uuid=True), nullable=True)
    requested_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    released_at = Column(DateTime, nullable=True)
