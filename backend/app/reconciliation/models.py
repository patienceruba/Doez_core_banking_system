"""
Reconciliation Module — SQLAlchemy Models
Tables: reconciliation_rules, reconciliation_accounts, reconciliation_batches,
        reconciliation_items, reconciliation_matches,
        reconciliation_exceptions, reconciliation_adjustments
"""
import uuid
from datetime import datetime, date
from decimal import Decimal
from sqlalchemy import (
    Column, String, Boolean, Integer, Text, Date,
    DateTime, ForeignKey, JSON, Numeric, CheckConstraint, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class ReconciliationRule(Base):
    """Matching criteria definition for a given source/account pair."""
    __tablename__ = "reconciliation_rules"

    id                    = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id        = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)

    code                  = Column(String(30), nullable=False)
    name                  = Column(String(150), nullable=False)
    description           = Column(Text)

    source_code           = Column(String(50), nullable=False)
    # source_domain is generated

    matching_criteria     = Column(JSON, nullable=False)   # {"match_on":["reference","amount"],"tolerance":0.01}

    tolerance_amount      = Column(Numeric(20, 4), nullable=False, default=0)
    tolerance_percent     = Column(Numeric(10, 6), nullable=False, default=0)
    date_tolerance_days   = Column(Integer, nullable=False, default=3)

    auto_match_exact      = Column(Boolean, nullable=False, default=True)
    require_same_direction = Column(Boolean, nullable=False, default=True)

    priority              = Column(Integer, nullable=False, default=100)
    is_active             = Column(Boolean, nullable=False, default=True)

    created_by            = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at            = Column(DateTime, default=datetime.utcnow)
    updated_at            = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_reconciliation_rule_code"),
        CheckConstraint("tolerance_amount >= 0", name="chk_recon_rule_tol_amount"),
        CheckConstraint("tolerance_percent >= 0", name="chk_recon_rule_tol_pct"),
        CheckConstraint("date_tolerance_days >= 0", name="chk_recon_rule_date_tol"),
    )

    # Relationships
    recon_accounts        = relationship("ReconciliationAccount", back_populates="default_rule")


class ReconciliationAccount(Base):
    """Pairing of an internal account / GL account with an external source account."""
    __tablename__ = "reconciliation_accounts"

    id                      = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id          = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)

    code                    = Column(String(30), nullable=False)
    name                    = Column(String(150), nullable=False)
    description             = Column(Text)

    source_code             = Column(String(50), nullable=False)
    # source_domain generated

    # Internal side
    account_id              = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    gl_account_id           = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="SET NULL"), nullable=True)

    # External side
    external_source         = Column(String(100))
    external_account_ref    = Column(String(100))
    currency_code           = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=False)

    default_rule_id         = Column(UUID(as_uuid=True), ForeignKey("reconciliation_rules.id", ondelete="SET NULL"), nullable=True)

    last_reconciled_at      = Column(DateTime)
    last_reconciled_balance = Column(Numeric(20, 4))

    is_active               = Column(Boolean, nullable=False, default=True)

    created_by              = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at              = Column(DateTime, default=datetime.utcnow)
    updated_at              = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_recon_account_code"),
        CheckConstraint(
            "account_id IS NOT NULL OR gl_account_id IS NOT NULL",
            name="chk_recon_account_target",
        ),
    )

    # Relationships
    default_rule            = relationship("ReconciliationRule", back_populates="recon_accounts")
    batches                 = relationship("ReconciliationBatch", back_populates="recon_account", cascade="all, delete-orphan")


class ReconciliationBatch(Base):
    """A single reconciliation run for one account + period."""
    __tablename__ = "reconciliation_batches"

    id                       = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id           = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="RESTRICT"), nullable=False)
    reconciliation_account_id = Column(UUID(as_uuid=True), ForeignKey("reconciliation_accounts.id", ondelete="RESTRICT"), nullable=False)

    batch_number             = Column(String(30), nullable=False)
    batch_date               = Column(Date, nullable=False, default=date.today)
    period_start             = Column(Date, nullable=False)
    period_end               = Column(Date, nullable=False)

    opening_balance          = Column(Numeric(20, 4), nullable=False, default=0)
    closing_balance          = Column(Numeric(20, 4), nullable=False, default=0)

    total_items              = Column(Integer, nullable=False, default=0)
    matched_items            = Column(Integer, nullable=False, default=0)
    unmatched_items          = Column(Integer, nullable=False, default=0)
    exception_count          = Column(Integer, nullable=False, default=0)

    matched_amount           = Column(Numeric(20, 4), nullable=False, default=0)
    unmatched_amount         = Column(Numeric(20, 4), nullable=False, default=0)
    variance_amount          = Column(Numeric(20, 4), nullable=False, default=0)

    status_code              = Column(String(50), nullable=False, default="DRAFT")
    # status_domain is generated

    started_at               = Column(DateTime, nullable=False, default=datetime.utcnow)
    completed_at             = Column(DateTime)
    reconciled_at            = Column(DateTime)

    reconciled_by            = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    notes                    = Column(Text)
    source_file_name         = Column(String(255))
    source_file_hash         = Column(String(64))

    created_at               = Column(DateTime, default=datetime.utcnow)
    updated_at               = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "batch_number", name="uq_recon_batch_number"),
        CheckConstraint("period_end >= period_start", name="chk_recon_batch_dates"),
        CheckConstraint("matched_items + unmatched_items <= total_items", name="chk_recon_batch_counters"),
        CheckConstraint("total_items >= 0", name="chk_recon_batch_total"),
        CheckConstraint("matched_items >= 0", name="chk_recon_batch_matched"),
        CheckConstraint("unmatched_items >= 0", name="chk_recon_batch_unmatched"),
        CheckConstraint("exception_count >= 0", name="chk_recon_batch_exceptions"),
    )

    # Relationships
    recon_account            = relationship("ReconciliationAccount", back_populates="batches")
    items                    = relationship("ReconciliationItem", back_populates="batch", cascade="all, delete-orphan")
    matches                  = relationship("ReconciliationMatch", back_populates="batch", cascade="all, delete-orphan")
    exceptions               = relationship("ReconciliationException", back_populates="batch", cascade="all, delete-orphan")
    adjustments              = relationship("ReconciliationAdjustment", back_populates="batch")


class ReconciliationItem(Base):
    """Individual line from external statement or internal ledger in a batch."""
    __tablename__ = "reconciliation_items"

    id                       = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reconciliation_batch_id  = Column(UUID(as_uuid=True), ForeignKey("reconciliation_batches.id", ondelete="CASCADE"), nullable=False)

    item_source_code         = Column(String(50), nullable=False)   # INTERNAL | EXTERNAL
    # item_source_domain is generated

    source_reference         = Column(String(100))
    source_date              = Column(Date, nullable=False)
    value_date               = Column(Date)

    transaction_id           = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)

    amount                   = Column(Numeric(20, 4), nullable=False)  # signed: + credit, - debit
    currency_code            = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=False)

    description              = Column(Text)

    status_code              = Column(String(50), nullable=False, default="UNMATCHED")
    # status_domain is generated

    matched_at               = Column(DateTime)
    raw_payload              = Column(JSON)

    created_at               = Column(DateTime, default=datetime.utcnow)
    updated_at               = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    batch                    = relationship("ReconciliationBatch", back_populates="items")
    internal_match           = relationship(
        "ReconciliationMatch",
        foreign_keys="ReconciliationMatch.internal_item_id",
        back_populates="internal_item",
        uselist=False,
    )
    external_match           = relationship(
        "ReconciliationMatch",
        foreign_keys="ReconciliationMatch.external_item_id",
        back_populates="external_item",
        uselist=False,
    )
    exceptions               = relationship("ReconciliationException", back_populates="item")


class ReconciliationMatch(Base):
    """Links one internal item to one external item (1-to-1)."""
    __tablename__ = "reconciliation_matches"

    id                       = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reconciliation_batch_id  = Column(UUID(as_uuid=True), ForeignKey("reconciliation_batches.id", ondelete="CASCADE"), nullable=False)

    internal_item_id         = Column(UUID(as_uuid=True), ForeignKey("reconciliation_items.id", ondelete="CASCADE"), nullable=False, unique=True)
    external_item_id         = Column(UUID(as_uuid=True), ForeignKey("reconciliation_items.id", ondelete="CASCADE"), nullable=False, unique=True)

    match_type_code          = Column(String(50), nullable=False, default="EXACT")
    # match_type_domain is generated

    confidence               = Column(Numeric(5, 4), nullable=False, default=Decimal("1.0"))
    matched_by               = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    matched_at               = Column(DateTime, nullable=False, default=datetime.utcnow)
    amount_difference        = Column(Numeric(20, 4), nullable=False, default=0)
    notes                    = Column(Text)

    __table_args__ = (
        CheckConstraint("confidence >= 0 AND confidence <= 1", name="chk_recon_match_confidence"),
        CheckConstraint("internal_item_id <> external_item_id", name="chk_recon_match_differs"),
    )

    # Relationships
    batch                    = relationship("ReconciliationBatch", back_populates="matches")
    internal_item            = relationship("ReconciliationItem", foreign_keys=[internal_item_id], back_populates="internal_match")
    external_item            = relationship("ReconciliationItem", foreign_keys=[external_item_id], back_populates="external_match")


class ReconciliationException(Base):
    """Items that couldn't be matched or matched with a discrepancy."""
    __tablename__ = "reconciliation_exceptions"

    id                       = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reconciliation_batch_id  = Column(UUID(as_uuid=True), ForeignKey("reconciliation_batches.id", ondelete="CASCADE"), nullable=False)
    reconciliation_item_id   = Column(UUID(as_uuid=True), ForeignKey("reconciliation_items.id", ondelete="CASCADE"), nullable=True)

    exception_type_code      = Column(String(50), nullable=False)
    # exception_type_domain is generated

    status_code              = Column(String(50), nullable=False, default="OPEN")
    # status_domain is generated

    amount                   = Column(Numeric(20, 4))
    currency_code            = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=True)

    description              = Column(Text)
    reason                   = Column(Text)

    resolved_by              = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    resolved_at              = Column(DateTime)
    resolution_notes         = Column(Text)

    adjustment_id            = Column(UUID(as_uuid=True), nullable=True)  # soft link

    created_at               = Column(DateTime, default=datetime.utcnow)
    updated_at               = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    batch                    = relationship("ReconciliationBatch", back_populates="exceptions")
    item                     = relationship("ReconciliationItem", back_populates="exceptions")
    adjustments              = relationship("ReconciliationAdjustment", back_populates="exception")


class ReconciliationAdjustment(Base):
    """Journal entries / transactions posted to fix a reconciliation exception."""
    __tablename__ = "reconciliation_adjustments"

    id                            = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reconciliation_exception_id   = Column(UUID(as_uuid=True), ForeignKey("reconciliation_exceptions.id", ondelete="SET NULL"), nullable=True)
    reconciliation_batch_id       = Column(UUID(as_uuid=True), ForeignKey("reconciliation_batches.id", ondelete="RESTRICT"), nullable=False)

    adjustment_number             = Column(String(30), nullable=False, unique=True)

    journal_entry_id              = Column(UUID(as_uuid=True), ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True)
    transaction_id                = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)

    amount                        = Column(Numeric(20, 4), nullable=False)
    currency_code                 = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=False)

    description                   = Column(Text, nullable=False)
    reason                        = Column(Text)

    status_code                   = Column(String(50), nullable=False, default="DRAFT")
    # status_domain is generated

    adjusted_by                   = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    adjusted_at                   = Column(DateTime)
    posted_at                     = Column(DateTime)

    created_at                    = Column(DateTime, default=datetime.utcnow)
    updated_at                    = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    exception                     = relationship("ReconciliationException", back_populates="adjustments")
    batch                         = relationship("ReconciliationBatch", back_populates="adjustments")
