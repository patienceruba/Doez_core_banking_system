import uuid
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date, Numeric, Integer, ForeignKey, UniqueConstraint, CheckConstraint,
    event, inspect,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class ChartOfAccount(Base):
    __tablename__ = "chart_of_accounts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    parent_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=True, index=True)

    code = Column(String(30), nullable=False)
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)

    account_category_code = Column(String(50), nullable=False, index=True)
    account_category_domain = Column(String(50), nullable=False, default="GL_ACCOUNT_CATEGORY")

    account_type_code = Column(String(50), nullable=False, index=True)
    account_type_domain = Column(String(50), nullable=False, default="GL_ACCOUNT_TYPE")

    normal_balance_code = Column(String(50), nullable=False)  # DEBIT or CREDIT
    normal_balance_domain = Column(String(50), nullable=False, default="DR_CR")

    usage_type = Column(String(50), nullable=False, default="GENERAL", index=True)  # ACCOUNT, DEPOSIT_PRODUCT, LOAN_PRODUCT, TELLER, FEES_CHARGES, INTEREST_INCOME, INTEREST_EXPENSE, RECONCILIATION, TAX_REGULATORY, GENERAL
    usage_domain = Column(String(50), nullable=False, default="GL_USAGE_TYPE")

    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=True)
    is_postable = Column(Boolean, nullable=False, default=True)
    is_active = Column(Boolean, nullable=False, default=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    children = relationship("ChartOfAccount", backref="parent", remote_side=[id])
    journal_lines = relationship("JournalEntryLine", back_populates="gl_account")
    ledger_entries = relationship("GeneralLedger", back_populates="gl_account")
    period_balances = relationship("LedgerBalance", back_populates="gl_account")

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_coa_code_per_inst"),
    )


class AccountingPeriod(Base):
    __tablename__ = "accounting_periods"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)

    name = Column(String(100), nullable=False)
    period_start = Column(Date, nullable=False)
    period_end = Column(Date, nullable=False)

    status_code = Column(String(50), nullable=False, default="OPEN", index=True)  # OPEN, CLOSED, LOCKED
    status_domain = Column(String(50), nullable=False, default="ACCOUNTING_PERIOD_STATUS")

    opened_at = Column(DateTime, default=datetime.utcnow)
    closed_at = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    ledger_balances = relationship("LedgerBalance", back_populates="period", cascade="all, delete-orphan")
    closing_balances = relationship("ClosingBalance", back_populates="period", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "name", name="uq_accounting_period_name"),
        CheckConstraint("period_end >= period_start", name="chk_accounting_period_dates"),
    )


class JournalEntry(Base):
    __tablename__ = "journal_entries"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)
    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True, index=True)

    entry_number = Column(String(30), nullable=False)
    entry_date = Column(Date, nullable=False, default=date.today, index=True)
    description = Column(Text, nullable=True)

    status_code = Column(String(50), nullable=False, default="DRAFT", index=True)  # DRAFT, POSTED, REVERSED
    status_domain = Column(String(50), nullable=False, default="JOURNAL_ENTRY_STATUS")

    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)

    posted_at = Column(DateTime, nullable=True, index=True)
    posted_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reversal_of = Column(UUID(as_uuid=True), ForeignKey("journal_entries.id"), nullable=True)
    is_reversal = Column(Boolean, nullable=False, default=False)

    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    lines = relationship("JournalEntryLine", back_populates="entry", cascade="all, delete-orphan")
    ledger_entries = relationship("GeneralLedger", back_populates="entry")

    __table_args__ = (
        UniqueConstraint("institution_id", "entry_number", name="uq_journal_entry_number"),
    )


class JournalEntryLine(Base):
    __tablename__ = "journal_entry_lines"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    journal_entry_id = Column(UUID(as_uuid=True), ForeignKey("journal_entries.id", ondelete="CASCADE"), nullable=False, index=True)
    gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id"), nullable=False, index=True)

    line_number = Column(Integer, nullable=False)
    debit_amount = Column(Numeric(20, 4), nullable=False, default=0)
    credit_amount = Column(Numeric(20, 4), nullable=False, default=0)

    narrative = Column(String(255), nullable=True)
    cost_center = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    entry = relationship("JournalEntry", back_populates="lines")
    gl_account = relationship("ChartOfAccount", back_populates="journal_lines")

    __table_args__ = (
        UniqueConstraint("journal_entry_id", "line_number", name="uq_journal_entry_line_number"),
        CheckConstraint("debit_amount >= 0 AND credit_amount >= 0", name="chk_journal_line_non_neg"),
    )


class GeneralLedger(Base):
    __tablename__ = "general_ledger"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id"), nullable=False, index=True)
    journal_entry_line_id = Column(UUID(as_uuid=True), ForeignKey("journal_entry_lines.id"), unique=True, nullable=False)
    journal_entry_id = Column(UUID(as_uuid=True), ForeignKey("journal_entries.id"), nullable=False, index=True)

    posted_at = Column(DateTime, nullable=False, default=datetime.utcnow, index=True)
    entry_date = Column(Date, nullable=False, index=True)

    debit_amount = Column(Numeric(20, 4), nullable=False, default=0)
    credit_amount = Column(Numeric(20, 4), nullable=False, default=0)
    signed_amount = Column(Numeric(20, 4), nullable=False)

    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)
    narrative = Column(String(255), nullable=True)

    gl_account = relationship("ChartOfAccount", back_populates="ledger_entries")
    entry = relationship("JournalEntry", back_populates="ledger_entries")


class OpeningBalance(Base):
    __tablename__ = "opening_balances"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    period_id = Column(UUID(as_uuid=True), ForeignKey("accounting_periods.id", ondelete="CASCADE"), nullable=False, index=True)

    debit_amount = Column(Numeric(20, 4), nullable=False, default=0)
    credit_amount = Column(Numeric(20, 4), nullable=False, default=0)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("gl_account_id", "period_id", name="uq_opening_balance"),
    )


class LedgerBalance(Base):
    __tablename__ = "ledger_balances"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    period_id = Column(UUID(as_uuid=True), ForeignKey("accounting_periods.id", ondelete="CASCADE"), nullable=False, index=True)

    opening_balance = Column(Numeric(20, 4), nullable=False, default=0)
    total_debits = Column(Numeric(20, 4), nullable=False, default=0)
    total_credits = Column(Numeric(20, 4), nullable=False, default=0)
    balance = Column(Numeric(20, 4), nullable=False, default=0)

    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    gl_account = relationship("ChartOfAccount", back_populates="period_balances")
    period = relationship("AccountingPeriod", back_populates="ledger_balances")

    __table_args__ = (
        UniqueConstraint("gl_account_id", "period_id", name="uq_ledger_balance"),
    )


class ClosingBalance(Base):
    __tablename__ = "closing_balances"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    period_id = Column(UUID(as_uuid=True), ForeignKey("accounting_periods.id", ondelete="CASCADE"), nullable=False, index=True)

    debit_amount = Column(Numeric(20, 4), nullable=False, default=0)
    credit_amount = Column(Numeric(20, 4), nullable=False, default=0)

    closed_at = Column(DateTime, default=datetime.utcnow)
    closed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    period = relationship("AccountingPeriod", back_populates="closing_balances")

    __table_args__ = (
        UniqueConstraint("gl_account_id", "period_id", name="uq_closing_balance"),
    )


# ── Immutable Ledger & Audit Trail Guards ─────────────────────────────────────
@event.listens_for(GeneralLedger, "before_update")
def _prevent_gl_update(mapper, connection, target):
    raise ValueError("GeneralLedger records are immutable; post a reversal journal entry instead.")


@event.listens_for(GeneralLedger, "before_delete")
def _prevent_gl_delete(mapper, connection, target):
    raise ValueError("GeneralLedger records cannot be deleted.")


@event.listens_for(JournalEntry, "before_delete")
def _prevent_posted_je_delete(mapper, connection, target):
    if target.status_code in ("POSTED", "REVERSED"):
        raise ValueError("Posted or reversed JournalEntry records cannot be deleted.")


@event.listens_for(JournalEntry, "before_update")
def _guard_posted_je_update(mapper, connection, target):
    state = inspect(target)
    hist = state.attrs.status_code.history
    prev_status = hist.deleted[0] if hist.deleted else target.status_code
    if prev_status in ("POSTED", "REVERSED"):
        # Only allow POSTED -> REVERSED transition during a formal reversal
        allowed = {"status_code", "updated_at"}
        for attr in state.attrs:
            if attr.key not in allowed and attr.history.has_changes():
                raise ValueError(f"Cannot modify '{attr.key}' on a {prev_status} JournalEntry.")
        if target.status_code not in ("POSTED", "REVERSED"):
            raise ValueError(f"Invalid status transition from {prev_status} to {target.status_code}.")


@event.listens_for(JournalEntryLine, "before_update")
@event.listens_for(JournalEntryLine, "before_delete")
def _prevent_posted_je_line_mutation(mapper, connection, target):
    if target.entry is not None and target.entry.status_code in ("POSTED", "REVERSED"):
        raise ValueError("JournalEntryLine records belonging to a posted/reversed JournalEntry are immutable.")
