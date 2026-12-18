"""
Loan Loss Provisioning Module — SQLAlchemy Models
==================================================
Tables:
  - provision_policies       : Institution-level classification bands & rates
  - loan_classifications     : Per-loan risk classification (updated each EOD/run)
  - provision_runs           : One record per provisioning run (batch or EOD-linked)
  - provision_entries        : Per-loan provision amount within a run
  - provision_journal_links  : Links a provision entry to its GL journal entry
"""
import uuid
from datetime import datetime, date
from decimal import Decimal
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date,
    Numeric, Integer, ForeignKey, UniqueConstraint, CheckConstraint, Index
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class ProvisionPolicy(Base):
    """
    Institution-level provisioning policy: classification bands with DPD
    thresholds and the required provision rate for each band.

    Default BNR bands:
      PASS / NORMAL             0 DPD        1 %
      WATCH                  1–29 DPD        5 %
      SUBSTANDARD            30–59 DPD      20 %
      DOUBTFUL               60–89 DPD     50 %
      LOSS                   90+ DPD      100 %
    """
    __tablename__ = "provision_policies"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(
        UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False, index=True
    )

    # E.g. PASS, WATCH, SUBSTANDARD, DOUBTFUL, LOSS
    classification_code = Column(String(50), nullable=False)
    classification_name = Column(String(100), nullable=False)

    # DPD range (inclusive)
    min_dpd = Column(Integer, nullable=False, default=0)
    max_dpd = Column(Integer, nullable=True)   # NULL = no upper bound (LOSS)

    provision_rate = Column(Numeric(7, 4), nullable=False)   # e.g. 5.0000 = 5%
    description = Column(Text, nullable=True)

    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    entries = relationship("ProvisionEntry", back_populates="policy")

    __table_args__ = (
        UniqueConstraint("institution_id", "classification_code", name="uq_provision_policy_code"),
        CheckConstraint("provision_rate >= 0 AND provision_rate <= 100", name="chk_provision_rate_range"),
        CheckConstraint("min_dpd >= 0", name="chk_provision_min_dpd_non_neg"),
        Index("ix_provision_policy_inst_active", "institution_id", "is_active"),
    )


class LoanClassification(Base):
    """
    Current (and historical) risk classification for a loan.
    Updated every EOD or on-demand provisioning run.
    """
    __tablename__ = "loan_classifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id = Column(
        UUID(as_uuid=True),
        nullable=False, index=True
    )
    institution_id = Column(
        UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False, index=True
    )

    classification_date = Column(Date, nullable=False, index=True)
    days_past_due = Column(Integer, nullable=False, default=0)

    classification_code = Column(String(50), nullable=False, index=True)  # PASS, WATCH, ...
    provision_rate = Column(Numeric(7, 4), nullable=False)

    outstanding_principal = Column(Numeric(20, 4), nullable=False)
    outstanding_interest = Column(Numeric(20, 4), nullable=False, default=0)
    provision_base = Column(Numeric(20, 4), nullable=False)   # principal + interest
    required_provision = Column(Numeric(20, 4), nullable=False)

    is_current = Column(Boolean, nullable=False, default=True, index=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        Index("ix_loan_class_loan_current", "loan_id", "is_current"),
        Index("ix_loan_class_date_code", "classification_date", "classification_code"),
    )


class ProvisionRun(Base):
    """
    A provisioning run — either triggered manually or linked to an EOD run.
    Aggregates all ProvisionEntry rows computed in that run.
    """
    __tablename__ = "provision_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(
        UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    eod_run_id = Column(
        UUID(as_uuid=True), ForeignKey("eod_runs.id", ondelete="SET NULL"),
        nullable=True, index=True
    )
    rerun_of_run_id = Column(
        UUID(as_uuid=True), ForeignKey("provision_runs.id", ondelete="SET NULL"),
        nullable=True, index=True
    )

    run_date = Column(Date, nullable=False, index=True)

    # PENDING | RUNNING | COMPLETED | FAILED
    status_code = Column(String(50), nullable=False, default="PENDING", index=True)

    initiated_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    error_message = Column(Text, nullable=True)

    # Aggregates
    total_loans_assessed = Column(Integer, nullable=False, default=0)
    total_provision_base = Column(Numeric(20, 4), nullable=False, default=0)
    total_required_provision = Column(Numeric(20, 4), nullable=False, default=0)
    total_existing_provision = Column(Numeric(20, 4), nullable=False, default=0)
    total_provision_movement = Column(Numeric(20, 4), nullable=False, default=0)  # + increase, - release

    # Breakdown by classification
    pass_count = Column(Integer, nullable=False, default=0)
    watch_count = Column(Integer, nullable=False, default=0)
    substandard_count = Column(Integer, nullable=False, default=0)
    doubtful_count = Column(Integer, nullable=False, default=0)
    loss_count = Column(Integer, nullable=False, default=0)

    pass_provision = Column(Numeric(20, 4), nullable=False, default=0)
    watch_provision = Column(Numeric(20, 4), nullable=False, default=0)
    substandard_provision = Column(Numeric(20, 4), nullable=False, default=0)
    doubtful_provision = Column(Numeric(20, 4), nullable=False, default=0)
    loss_provision = Column(Numeric(20, 4), nullable=False, default=0)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    entries = relationship("ProvisionEntry", back_populates="run", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "run_date", "eod_run_id", name="uq_provision_run"),
    )


class ProvisionEntry(Base):
    """
    Per-loan provision amount computed within a ProvisionRun.
    Captures the movement (increase / release) versus the previous run.
    """
    __tablename__ = "provision_entries"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    provision_run_id = Column(
        UUID(as_uuid=True), ForeignKey("provision_runs.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    loan_id = Column(
        UUID(as_uuid=True),
        nullable=False, index=True
    )
    institution_id = Column(
        UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"),
        nullable=False, index=True
    )
    policy_id = Column(
        UUID(as_uuid=True), ForeignKey("provision_policies.id", ondelete="SET NULL"),
        nullable=True
    )

    run_date = Column(Date, nullable=False, index=True)
    days_past_due = Column(Integer, nullable=False, default=0)
    classification_code = Column(String(50), nullable=False)

    outstanding_principal = Column(Numeric(20, 4), nullable=False)
    outstanding_interest = Column(Numeric(20, 4), nullable=False, default=0)
    provision_base = Column(Numeric(20, 4), nullable=False)
    provision_rate = Column(Numeric(7, 4), nullable=False)
    required_provision = Column(Numeric(20, 4), nullable=False)

    previous_provision = Column(Numeric(20, 4), nullable=False, default=0)
    provision_movement = Column(Numeric(20, 4), nullable=False, default=0)
    # + = additional charge, – = release

    # COMPUTED | POSTED | REVERSED
    status_code = Column(String(50), nullable=False, default="COMPUTED")

    posted_at = Column(DateTime, nullable=True)
    journal_entry_id = Column(
        UUID(as_uuid=True), ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True
    )

    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    run = relationship("ProvisionRun", back_populates="entries")
    policy = relationship("ProvisionPolicy", back_populates="entries")

    __table_args__ = (
        UniqueConstraint("provision_run_id", "loan_id", name="uq_provision_entry_per_run"),
        Index("ix_provision_entry_date_class", "run_date", "classification_code"),
    )
