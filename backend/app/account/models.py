import uuid
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date, Numeric, Integer, ForeignKey, UniqueConstraint, CheckConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class AccountProduct(Base):
    __tablename__ = "account_products"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    account_type_code = Column(String(50), nullable=False, index=True)
    account_type_domain = Column(String(50), nullable=False, default="ACCOUNT_TYPE")
    gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=True, index=True)
    code = Column(String(30), nullable=False)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=True)
    interest_rate = Column(Numeric(10, 6), nullable=True, default=0)
    minimum_balance = Column(Numeric(18, 2), nullable=True, default=0)
    overdraft_allowed = Column(Boolean, nullable=False, default=False)
    overdraft_limit = Column(Numeric(18, 2), nullable=True, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    accounts = relationship("Account", back_populates="product")
    gl_account = relationship("ChartOfAccount", foreign_keys=[gl_account_id])

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_account_product_code_per_inst"),
    )


class Account(Base):
    __tablename__ = "accounts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id"), nullable=False, index=True)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)
    account_number = Column(String(30), nullable=False, index=True)
    account_type_code = Column(String(50), nullable=False, index=True)
    account_type_domain = Column(String(50), nullable=False, default="ACCOUNT_TYPE")
    account_product_id = Column(UUID(as_uuid=True), ForeignKey("account_products.id"), nullable=True, index=True)
    gl_account_id = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="RESTRICT"), nullable=True, index=True)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False, index=True)
    status_code = Column(String(50), nullable=False, default="0", index=True)
    status_domain = Column(String(50), nullable=False, default="ACCOUNT_STATUS")
    opened_date = Column(Date, nullable=False, default=date.today)
    closed_date = Column(Date, nullable=True)
    opened_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    closed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    product = relationship("AccountProduct", back_populates="accounts")
    gl_account = relationship("ChartOfAccount", foreign_keys=[gl_account_id])
    balance = relationship("AccountBalance", uselist=False, back_populates="account", cascade="all, delete-orphan")
    balance_history = relationship("AccountBalanceHistory", back_populates="account", cascade="all, delete-orphan")
    holders = relationship("AccountHolder", back_populates="account", cascade="all, delete-orphan")
    signatories = relationship("AccountSignatory", back_populates="account", cascade="all, delete-orphan")
    limits = relationship("AccountLimit", back_populates="account", cascade="all, delete-orphan")
    freezes = relationship("AccountFreeze", back_populates="account", cascade="all, delete-orphan")
    blocks = relationship("AccountBlock", back_populates="account", cascade="all, delete-orphan")
    closure = relationship("AccountClosure", uselist=False, back_populates="account", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "account_number", name="uq_account_number_per_inst"),
    )


class AccountBalance(Base):
    __tablename__ = "account_balances"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), unique=True, nullable=False)
    ledger_balance = Column(Numeric(20, 4), nullable=False, default=0)
    available_balance = Column(Numeric(20, 4), nullable=False, default=0)
    blocked_amount = Column(Numeric(20, 4), nullable=False, default=0)
    as_of = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    account = relationship("Account", back_populates="balance")


class AccountBalanceHistory(Base):
    __tablename__ = "account_balance_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    balance = Column(Numeric(20, 4), nullable=False)
    transaction_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    recorded_at = Column(DateTime, nullable=False, default=datetime.utcnow, index=True)

    account = relationship("Account", back_populates="balance_history")


class AccountHolder(Base):
    __tablename__ = "account_holders"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id"), nullable=False, index=True)
    holder_role_code = Column(String(50), nullable=False, default="PRIMARY")
    holder_role_domain = Column(String(50), nullable=False, default="ACCOUNT_HOLDER_ROLE")
    added_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    removed_at = Column(DateTime, nullable=True)

    account = relationship("Account", back_populates="holders")
    client = relationship("Client", foreign_keys=[client_id])

    __table_args__ = (
        UniqueConstraint("account_id", "client_id", "holder_role_code", name="uq_account_holder"),
    )


class AccountSignatory(Base):
    __tablename__ = "account_signatories"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id"), nullable=False, index=True)
    signing_order = Column(Integer, nullable=False, default=1)
    added_at = Column(DateTime, nullable=False, default=datetime.utcnow)

    account = relationship("Account", back_populates="signatories")
    client = relationship("Client", foreign_keys=[client_id])

    __table_args__ = (
        UniqueConstraint("account_id", "client_id", name="uq_account_signatory"),
        UniqueConstraint("account_id", "signing_order", name="uq_account_signing_order"),
    )


class AccountLimit(Base):
    __tablename__ = "account_limits"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    limit_type_code = Column(String(50), nullable=False)
    limit_type_domain = Column(String(50), nullable=False, default="ACCOUNT_LIMIT_TYPE")
    period_code = Column(String(50), nullable=False)
    period_domain = Column(String(50), nullable=False, default="ACCOUNT_LIMIT_PERIOD")
    limit_amount = Column(Numeric(20, 4), nullable=False)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    account = relationship("Account", back_populates="limits")

    __table_args__ = (
        UniqueConstraint("account_id", "limit_type_code", "period_code", name="uq_account_limit"),
    )


class AccountFreeze(Base):
    __tablename__ = "account_freezes"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    reason = Column(Text, nullable=False)
    frozen_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    frozen_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    released_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    released_at = Column(DateTime, nullable=True)

    account = relationship("Account", back_populates="freezes")


class AccountBlock(Base):
    __tablename__ = "account_blocks"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    amount = Column(Numeric(20, 4), nullable=False)
    reason = Column(Text, nullable=False)
    blocked_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    blocked_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    released_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    released_at = Column(DateTime, nullable=True)

    account = relationship("Account", back_populates="blocks")


class AccountClosure(Base):
    __tablename__ = "account_closures"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    requested_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reason = Column(Text, nullable=False)
    requested_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    approved_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at = Column(DateTime, nullable=True)
    closed_at = Column(DateTime, nullable=True)

    account = relationship("Account", back_populates="closure")
