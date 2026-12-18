import uuid
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date,
    Numeric, Integer, ForeignKey, UniqueConstraint, Index
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class EODRun(Base):
    """Master record for each End-of-Day processing run."""
    __tablename__ = "eod_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(
        UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    business_date = Column(Date, nullable=False, index=True)

    # Status: PENDING | RUNNING | COMPLETED | FAILED | ROLLED_BACK
    status_code = Column(String(50), nullable=False, default="PENDING", index=True)
    status_domain = Column(String(50), nullable=False, default="EOD_RUN_STATUS")

    initiated_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    error_message = Column(Text, nullable=True)

    total_accounts_processed = Column(Integer, nullable=False, default=0)
    total_loans_processed = Column(Integer, nullable=False, default=0)
    total_interest_accrued = Column(Numeric(20, 4), nullable=False, default=0)
    total_penalties_accrued = Column(Numeric(20, 4), nullable=False, default=0)
    total_dormant_marked = Column(Integer, nullable=False, default=0)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    steps = relationship("EODRunStep", back_populates="eod_run", cascade="all, delete-orphan")
    interest_accruals = relationship("InterestAccrual", back_populates="eod_run")
    penalty_accruals = relationship("LoanPenaltyAccrual", back_populates="eod_run")
    dormancy_events = relationship("DormancyEvent", back_populates="eod_run")
    balance_snapshots = relationship("EODBalanceSnapshot", back_populates="eod_run")

    __table_args__ = (
        UniqueConstraint("institution_id", "business_date", name="uq_eod_run_per_date"),
    )


class EODRunStep(Base):
    """Per-step audit log for an EOD run."""
    __tablename__ = "eod_run_steps"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    eod_run_id = Column(
        UUID(as_uuid=True), ForeignKey("eod_runs.id", ondelete="CASCADE"),
        nullable=False, index=True
    )

    step_order = Column(Integer, nullable=False)
    step_code = Column(String(100), nullable=False)   # e.g. INTEREST_ACCRUAL
    step_name = Column(String(200), nullable=False)

    # PENDING | RUNNING | COMPLETED | SKIPPED | FAILED
    status_code = Column(String(50), nullable=False, default="PENDING")

    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    records_processed = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)

    eod_run = relationship("EODRun", back_populates="steps")

    __table_args__ = (
        UniqueConstraint("eod_run_id", "step_order", name="uq_eod_step_order"),
    )


class InterestAccrual(Base):
    """Daily interest accrual record per account per EOD run."""
    __tablename__ = "interest_accruals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    eod_run_id = Column(
        UUID(as_uuid=True), ForeignKey("eod_runs.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    institution_id = Column(
        UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    account_id = Column(
        UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False, index=True
    )

    accrual_date = Column(Date, nullable=False, index=True)
    opening_balance = Column(Numeric(20, 4), nullable=False, default=0)
    interest_rate = Column(Numeric(10, 6), nullable=False, default=0)
    accrued_amount = Column(Numeric(20, 4), nullable=False, default=0)

    # ACCRUED | POSTED | REVERSED
    status_code = Column(String(50), nullable=False, default="ACCRUED")

    # Set when interest is posted to the account
    posted_at = Column(DateTime, nullable=True)
    # Cross-DB ref: transactions live in doez_ledger_db (LedgerBase); plain UUID, no FK
    transaction_id = Column(UUID(as_uuid=True), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    eod_run = relationship("EODRun", back_populates="interest_accruals")

    __table_args__ = (
        UniqueConstraint("eod_run_id", "account_id", name="uq_interest_accrual_per_run"),
        Index("ix_interest_accrual_date_account", "accrual_date", "account_id"),
    )


class LoanPenaltyAccrual(Base):
    """Daily penalty accrual for overdue loans per EOD run."""
    __tablename__ = "loan_penalty_accruals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    eod_run_id = Column(
        UUID(as_uuid=True), ForeignKey("eod_runs.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    institution_id = Column(
        UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    # Cross-DB ref: loans live in doez_loans_db (LoansBase); plain UUID, no FK constraint
    loan_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    accrual_date = Column(Date, nullable=False, index=True)
    days_past_due = Column(Integer, nullable=False, default=0)
    outstanding_principal = Column(Numeric(20, 4), nullable=False, default=0)
    penalty_rate = Column(Numeric(10, 6), nullable=False, default=0)
    accrued_amount = Column(Numeric(20, 4), nullable=False, default=0)

    # ACCRUED | POSTED | WAIVED
    status_code = Column(String(50), nullable=False, default="ACCRUED")

    posted_at = Column(DateTime, nullable=True)
    # Cross-DB ref: transactions live in doez_ledger_db (LedgerBase); plain UUID, no FK
    transaction_id = Column(UUID(as_uuid=True), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    eod_run = relationship("EODRun", back_populates="penalty_accruals")

    __table_args__ = (
        UniqueConstraint("eod_run_id", "loan_id", name="uq_penalty_accrual_per_run"),
    )


class DormancyEvent(Base):
    """Records when an account is marked DORMANT or reactivated during EOD."""
    __tablename__ = "dormancy_events"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    eod_run_id = Column(
        UUID(as_uuid=True), ForeignKey("eod_runs.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    institution_id = Column(
        UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    account_id = Column(
        UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False, index=True
    )

    event_date = Column(Date, nullable=False, index=True)
    # MARKED_DORMANT | REACTIVATED
    event_type_code = Column(String(50), nullable=False)
    days_inactive = Column(Integer, nullable=False, default=0)
    previous_status = Column(String(50), nullable=False)
    new_status = Column(String(50), nullable=False)

    created_at = Column(DateTime, default=datetime.utcnow)

    eod_run = relationship("EODRun", back_populates="dormancy_events")


class EODBalanceSnapshot(Base):
    """End-of-day balance snapshot per account per EOD run."""
    __tablename__ = "eod_balance_snapshots"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    eod_run_id = Column(
        UUID(as_uuid=True), ForeignKey("eod_runs.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    institution_id = Column(
        UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    account_id = Column(
        UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False, index=True
    )

    snapshot_date = Column(Date, nullable=False, index=True)
    ledger_balance = Column(Numeric(20, 4), nullable=False, default=0)
    available_balance = Column(Numeric(20, 4), nullable=False, default=0)
    blocked_amount = Column(Numeric(20, 4), nullable=False, default=0)
    accrued_interest = Column(Numeric(20, 4), nullable=False, default=0)

    created_at = Column(DateTime, default=datetime.utcnow)

    eod_run = relationship("EODRun", back_populates="balance_snapshots")

    __table_args__ = (
        UniqueConstraint("eod_run_id", "account_id", name="uq_eod_snapshot_per_run"),
        Index("ix_eod_snapshot_date_account", "snapshot_date", "account_id"),
    )
