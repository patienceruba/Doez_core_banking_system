import uuid
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date, Numeric, Integer, ForeignKey, UniqueConstraint, CheckConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class DepositProduct(Base):
    __tablename__ = "deposit_products"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)

    code = Column(String(30), nullable=False)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)

    product_type_code = Column(String(50), nullable=False, index=True)
    product_type_domain = Column(String(50), nullable=False, default="DEPOSIT_PRODUCT_TYPE")

    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)

    interest_rate = Column(Numeric(10, 6), nullable=False, default=0)
    interest_method_code = Column(String(50), nullable=False, default="SIMPLE")
    interest_method_domain = Column(String(50), nullable=False, default="LOAN_INTEREST_METHOD")

    compounding_frequency_code = Column(String(50), nullable=False, default="MONTHLY")
    compounding_frequency_domain = Column(String(50), nullable=False, default="INTEREST_COMPOUNDING_FREQUENCY")

    minimum_balance = Column(Numeric(20, 4), nullable=False, default=0)
    minimum_opening_amount = Column(Numeric(20, 4), nullable=False, default=0)
    maximum_balance = Column(Numeric(20, 4), nullable=True)

    default_term_months = Column(Integer, nullable=True)
    min_term_months = Column(Integer, nullable=True)
    max_term_months = Column(Integer, nullable=True)

    early_withdrawal_allowed = Column(Boolean, nullable=False, default=True)
    early_withdrawal_penalty_rate = Column(Numeric(10, 6), nullable=True)

    dormancy_days = Column(Integer, nullable=False, default=365)
    auto_renew = Column(Boolean, nullable=False, default=False)
    gl_liability_account_id = Column(UUID(as_uuid=True), nullable=True)

    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    terms = relationship("DepositTerm", back_populates="product", cascade="all, delete-orphan")
    interest_tiers = relationship("SavingsInterestRate", back_populates="product", cascade="all, delete-orphan")
    fixed_deposits = relationship("FixedDeposit", back_populates="product")

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_deposit_product_code"),
        CheckConstraint("interest_rate >= 0", name="chk_deposit_product_rate_non_neg"),
        CheckConstraint("minimum_balance >= 0", name="chk_deposit_product_min_bal_non_neg"),
        CheckConstraint("minimum_opening_amount >= 0", name="chk_deposit_product_min_opening_non_neg"),
    )


class DepositTerm(Base):
    __tablename__ = "deposit_terms"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    deposit_product_id = Column(UUID(as_uuid=True), ForeignKey("deposit_products.id", ondelete="CASCADE"), nullable=False, index=True)

    term_months = Column(Integer, nullable=False)
    interest_rate = Column(Numeric(10, 6), nullable=False)
    minimum_amount = Column(Numeric(20, 4), nullable=True)

    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    product = relationship("DepositProduct", back_populates="terms")

    __table_args__ = (
        UniqueConstraint("deposit_product_id", "term_months", name="uq_deposit_term"),
        CheckConstraint("term_months > 0", name="chk_deposit_term_pos"),
        CheckConstraint("interest_rate >= 0", name="chk_deposit_term_rate_non_neg"),
    )


class SavingsInterestRate(Base):
    __tablename__ = "savings_interest_rates"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    deposit_product_id = Column(UUID(as_uuid=True), ForeignKey("deposit_products.id", ondelete="CASCADE"), nullable=False, index=True)

    tier_min_balance = Column(Numeric(20, 4), nullable=False)
    tier_max_balance = Column(Numeric(20, 4), nullable=True)
    rate = Column(Numeric(10, 6), nullable=False)

    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    product = relationship("DepositProduct", back_populates="interest_tiers")

    __table_args__ = (
        UniqueConstraint("deposit_product_id", "tier_min_balance", name="uq_savings_rate_tier"),
        CheckConstraint("tier_min_balance >= 0", name="chk_savings_tier_min_non_neg"),
        CheckConstraint("rate >= 0", name="chk_savings_rate_non_neg"),
    )


class FixedDeposit(Base):
    __tablename__ = "fixed_deposits"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id"), nullable=False, index=True)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id"), nullable=False, index=True)
    source_account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id"), nullable=True)
    deposit_product_id = Column(UUID(as_uuid=True), ForeignKey("deposit_products.id"), nullable=False, index=True)

    certificate_number = Column(String(30), nullable=False)
    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)

    principal_amount = Column(Numeric(20, 4), nullable=False)
    interest_rate = Column(Numeric(10, 6), nullable=False)
    term_months = Column(Integer, nullable=False)

    start_date = Column(Date, nullable=False, default=date.today)
    maturity_date = Column(Date, nullable=False, index=True)
    maturity_instruction_code = Column(String(50), nullable=False, default="CREDIT_TO_ACCOUNT")
    maturity_instruction_domain = Column(String(50), nullable=False, default="MATURITY_INSTRUCTION")

    status_code = Column(String(50), nullable=False, default="ACTIVE", index=True)
    status_domain = Column(String(50), nullable=False, default="FIXED_DEPOSIT_STATUS")

    accrued_interest = Column(Numeric(20, 4), nullable=False, default=0)
    paid_interest = Column(Numeric(20, 4), nullable=False, default=0)
    premature_withdrawal_penalty = Column(Numeric(20, 4), nullable=False, default=0)

    closed_at = Column(DateTime, nullable=True)
    closed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    rolled_over_from_id = Column(UUID(as_uuid=True), ForeignKey("fixed_deposits.id", ondelete="SET NULL"), nullable=True)
    auto_renew = Column(Boolean, nullable=False, default=False)

    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    product = relationship("DepositProduct", back_populates="fixed_deposits")
    interest_accruals = relationship("FixedDepositInterest", back_populates="fixed_deposit", cascade="all, delete-orphan")
    withdrawals = relationship("DepositWithdrawal", back_populates="fixed_deposit")

    __table_args__ = (
        UniqueConstraint("institution_id", "certificate_number", name="uq_fixed_deposit_cert"),
        CheckConstraint("principal_amount > 0", name="chk_fd_principal_pos"),
        CheckConstraint("interest_rate >= 0", name="chk_fd_interest_rate_non_neg"),
        CheckConstraint("term_months > 0", name="chk_fd_term_months_pos"),
    )


class FixedDepositInterest(Base):
    __tablename__ = "fixed_deposit_interest"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    fixed_deposit_id = Column(UUID(as_uuid=True), ForeignKey("fixed_deposits.id", ondelete="CASCADE"), nullable=False, index=True)

    accrual_date = Column(Date, nullable=False, index=True)
    rate = Column(Numeric(10, 6), nullable=False)
    principal_base = Column(Numeric(20, 4), nullable=False)
    accrued_amount = Column(Numeric(20, 4), nullable=False)
    cumulative_amount = Column(Numeric(20, 4), nullable=False, default=0)

    is_posted = Column(Boolean, nullable=False, default=False)
    journal_entry_id = Column(UUID(as_uuid=True), nullable=True)
    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    fixed_deposit = relationship("FixedDeposit", back_populates="interest_accruals")

    __table_args__ = (
        UniqueConstraint("fixed_deposit_id", "accrual_date", name="uq_fd_interest_date"),
    )


class SavingsInterestAccrual(Base):
    __tablename__ = "savings_interest_accruals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)

    accrual_date = Column(Date, nullable=False, index=True)
    principal_base = Column(Numeric(20, 4), nullable=False)
    rate_applied = Column(Numeric(10, 6), nullable=False)
    amount = Column(Numeric(20, 4), nullable=False)

    is_capitalized = Column(Boolean, nullable=False, default=False)
    capitalized_at = Column(DateTime, nullable=True)

    is_posted = Column(Boolean, nullable=False, default=False)
    journal_entry_id = Column(UUID(as_uuid=True), nullable=True)
    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("account_id", "accrual_date", name="uq_savings_accrual_date"),
    )


class DepositWithdrawal(Base):
    __tablename__ = "deposit_withdrawals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    fixed_deposit_id = Column(UUID(as_uuid=True), ForeignKey("fixed_deposits.id"), nullable=True, index=True)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id"), nullable=False, index=True)
    transaction_id = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)

    withdrawal_type_code = Column(String(50), nullable=False)
    withdrawal_type_domain = Column(String(50), nullable=False, default="DEPOSIT_WITHDRAWAL_TYPE")

    principal_amount = Column(Numeric(20, 4), nullable=False)
    interest_amount = Column(Numeric(20, 4), nullable=False, default=0)
    penalty_amount = Column(Numeric(20, 4), nullable=False, default=0)

    currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False)
    withdrawn_at = Column(DateTime, default=datetime.utcnow, index=True)
    withdrawn_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    notes = Column(Text, nullable=True)

    fixed_deposit = relationship("FixedDeposit", back_populates="withdrawals")

    __table_args__ = (
        CheckConstraint("principal_amount > 0", name="chk_withdrawal_principal_pos"),
        CheckConstraint("interest_amount >= 0", name="chk_withdrawal_interest_non_neg"),
        CheckConstraint("penalty_amount >= 0", name="chk_withdrawal_penalty_non_neg"),
    )
