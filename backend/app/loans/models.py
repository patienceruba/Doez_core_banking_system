import uuid
from decimal import Decimal
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date, Numeric, Integer, ForeignKey, UniqueConstraint, CheckConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import LoansBase


class LoanProduct(LoansBase):
    __tablename__ = "loan_products"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    code = Column(String(30), nullable=False)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)

    currency_code = Column(String(5), nullable=False)
    interest_method_code = Column(String(50), nullable=False)
    interest_method_domain = Column(String(50), nullable=False, default="LOAN_INTEREST_METHOD")

    interest_rate = Column(Numeric(10, 6), nullable=False)
    penalty_rate = Column(Numeric(10, 6), nullable=True)

    min_amount = Column(Numeric(20, 4), nullable=False)
    max_amount = Column(Numeric(20, 4), nullable=False)
    min_term_months = Column(Integer, nullable=False)
    max_term_months = Column(Integer, nullable=False)

    grace_period_months = Column(Integer, nullable=False, default=0)
    repayment_frequency_code = Column(String(50), nullable=False, default="MONTHLY")
    payment_flow = Column(String(100), nullable=False, default="PENALTIES_INTEREST_PRINCIPAL")

    requires_collateral = Column(Boolean, nullable=False, default=False)
    requires_guarantor = Column(Boolean, nullable=False, default=False)

    portfolio_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    interest_income_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    funding_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    fee_income_gl_account_id = Column(UUID(as_uuid=True), nullable=True)

    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships (within doez_loans_db)
    applications = relationship("LoanApplication", back_populates="product")
    loans = relationship("Loan", back_populates="product")

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_loan_product_code"),
        CheckConstraint("interest_rate >= 0", name="chk_loan_product_rate_non_neg"),
        CheckConstraint("min_amount > 0", name="chk_loan_product_min_pos"),
        CheckConstraint("max_amount >= min_amount", name="chk_loan_product_amounts"),
        CheckConstraint("max_term_months >= min_term_months", name="chk_loan_product_terms"),
    )


class LoanApplication(LoansBase):
    __tablename__ = "loan_applications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), nullable=True)
    client_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    loan_product_id = Column(UUID(as_uuid=True), ForeignKey("loan_products.id"), nullable=False, index=True)

    application_number = Column(String(30), nullable=False)
    requested_amount = Column(Numeric(20, 4), nullable=False)
    requested_term_months = Column(Integer, nullable=False)
    requested_rate = Column(Numeric(10, 6), nullable=True)
    purpose = Column(Text, nullable=True)

    status_code = Column(String(50), nullable=False, default="DRAFT", index=True)
    status_domain = Column(String(50), nullable=False, default="LOAN_APPLICATION_STATUS")

    fee_amount = Column(Numeric(20, 4), nullable=True, default=0)
    fee_waiver_amount = Column(Numeric(20, 4), nullable=True, default=0)
    fee_status = Column(String(50), nullable=True, default="STANDARD")  # STANDARD, WAIVED, PARTIALLY_ADJUSTED, COLLECTED, PENDING
    fee_notes = Column(Text, nullable=True)
    fee_account_id = Column(UUID(as_uuid=True), nullable=True)
    fee_transaction_id = Column(UUID(as_uuid=True), nullable=True)

    @property
    def net_fee_amount(self):
        gross = self.fee_amount or 0
        waiver = self.fee_waiver_amount or 0
        return max(Decimal("0"), Decimal(str(gross)) - Decimal(str(waiver)))

    submitted_at = Column(DateTime, nullable=True)
    decided_at = Column(DateTime, nullable=True)
    created_by = Column(UUID(as_uuid=True), nullable=True)
    # Loan officer who originated/brought this client; owns the client relationship
    loan_officer_id = Column(UUID(as_uuid=True), nullable=True, index=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships (within doez_loans_db)
    product = relationship("LoanProduct", back_populates="applications")
    approvals = relationship("LoanApproval", back_populates="application", cascade="all, delete-orphan")
    loans = relationship("Loan", back_populates="application")
    guarantors = relationship("LoanGuarantor", back_populates="application", foreign_keys="LoanGuarantor.loan_application_id", cascade="all, delete-orphan")
    collaterals = relationship("LoanCollateral", back_populates="application", foreign_keys="LoanCollateral.loan_application_id", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "application_number", name="uq_loan_application_number"),
        CheckConstraint("requested_amount > 0", name="chk_loan_app_amount_pos"),
        CheckConstraint("requested_term_months > 0", name="chk_loan_app_term_pos"),
    )


class LoanApproval(LoansBase):
    __tablename__ = "loan_approvals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_application_id = Column(UUID(as_uuid=True), ForeignKey("loan_applications.id", ondelete="CASCADE"), nullable=False, index=True)
    approver_id = Column(UUID(as_uuid=True), nullable=False)

    step_order = Column(Integer, nullable=False, default=1)
    decision_code = Column(String(50), nullable=False)  # APPROVED, REJECTED, RETURNED
    decision_domain = Column(String(50), nullable=False, default="LOAN_APPROVAL_DECISION")
    comments = Column(Text, nullable=True)
    decided_at = Column(DateTime, default=datetime.utcnow)

    application = relationship("LoanApplication", back_populates="approvals")

    __table_args__ = (
        UniqueConstraint("loan_application_id", "step_order", name="uq_loan_approval_step"),
        CheckConstraint("step_order > 0", name="chk_loan_approval_step_order"),
    )


class Loan(LoansBase):
    __tablename__ = "loans"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    client_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    loan_product_id = Column(UUID(as_uuid=True), ForeignKey("loan_products.id"), nullable=False, index=True)
    loan_application_id = Column(UUID(as_uuid=True), ForeignKey("loan_applications.id", ondelete="SET NULL"), nullable=True)
    account_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    disbursement_account_id = Column(UUID(as_uuid=True), nullable=True)

    loan_number = Column(String(30), nullable=False)
    currency_code = Column(String(5), nullable=False)

    principal_amount = Column(Numeric(20, 4), nullable=False)
    interest_rate = Column(Numeric(10, 6), nullable=False)
    interest_method_code = Column(String(50), nullable=False)
    interest_method_domain = Column(String(50), nullable=False, default="LOAN_INTEREST_METHOD")

    term_months = Column(Integer, nullable=False)
    repayment_frequency_code = Column(String(50), nullable=False, default="MONTHLY")

    status_code = Column(String(50), nullable=False, default="PENDING", index=True)
    status_domain = Column(String(50), nullable=False, default="LOAN_STATUS")

    disbursement_date = Column(Date, nullable=True)
    maturity_date = Column(Date, nullable=True, index=True)

    total_principal_paid = Column(Numeric(20, 4), nullable=False, default=0)
    total_interest_paid = Column(Numeric(20, 4), nullable=False, default=0)
    total_fees_paid = Column(Numeric(20, 4), nullable=False, default=0)
    total_penalty_paid = Column(Numeric(20, 4), nullable=False, default=0)
    outstanding_principal = Column(Numeric(20, 4), nullable=False, default=0)
    outstanding_interest = Column(Numeric(20, 4), nullable=False, default=0)
    days_past_due = Column(Integer, nullable=False, default=0)

    closed_at = Column(DateTime, nullable=True)
    created_by = Column(UUID(as_uuid=True), nullable=True)
    loan_officer_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships (within doez_loans_db)
    product = relationship("LoanProduct", back_populates="loans")
    loan_product = property(lambda self: self.product)
    application = relationship("LoanApplication", back_populates="loans")
    disbursements = relationship("LoanDisbursement", back_populates="loan", cascade="all, delete-orphan")
    disbursement_requests = relationship("LoanDisbursementRequest", back_populates="loan", cascade="all, delete-orphan")
    schedules = relationship("LoanPaymentSchedule", back_populates="loan", cascade="all, delete-orphan")
    repayments = relationship("LoanRepayment", back_populates="loan")
    guarantors = relationship("LoanGuarantor", back_populates="loan", cascade="all, delete-orphan")
    collaterals = relationship("LoanCollateral", back_populates="loan", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "loan_number", name="uq_loan_number"),
        CheckConstraint("principal_amount > 0", name="chk_loan_principal_pos"),
        CheckConstraint("interest_rate >= 0", name="chk_loan_rate_non_neg"),
        CheckConstraint("term_months > 0", name="chk_loan_term_pos"),
    )


class LoanDisbursement(LoansBase):
    __tablename__ = "loan_disbursements"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id = Column(UUID(as_uuid=True), ForeignKey("loans.id", ondelete="CASCADE"), nullable=False, index=True)
    disbursement_request_id = Column(UUID(as_uuid=True), nullable=True, unique=True)
    amount = Column(Numeric(20, 4), nullable=False)
    disbursed_at = Column(DateTime, default=datetime.utcnow)
    disbursed_by = Column(UUID(as_uuid=True), nullable=True)
    disbursement_account_id = Column(UUID(as_uuid=True), nullable=True)
    source_gl_account_id = Column(UUID(as_uuid=True), nullable=True)
    transaction_id = Column(UUID(as_uuid=True), nullable=True)
    teller_transaction_id = Column(UUID(as_uuid=True), nullable=True)
    fee_amount = Column(Numeric(20, 4), nullable=True, default=0)
    fee_transaction_id = Column(UUID(as_uuid=True), nullable=True)
    notes = Column(Text, nullable=True)

    loan = relationship("Loan", back_populates="disbursements")

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_loan_disbursement_amount_pos"),
    )


class LoanDisbursementRequest(LoansBase):
    __tablename__ = "loan_disbursement_requests"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id = Column(UUID(as_uuid=True), ForeignKey("loans.id", ondelete="CASCADE"), nullable=False, index=True)
    teller_session_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    teller_drawer_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    disbursement_account_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    requested_by = Column(UUID(as_uuid=True), nullable=False)
    requested_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    amount = Column(Numeric(20, 4), nullable=False)
    fee_amount = Column(Numeric(20, 4), nullable=False, default=Decimal("0"))
    notes = Column(Text, nullable=True)
    status_code = Column(String(30), nullable=False, default="PENDING_APPROVAL", index=True)
    approved_by = Column(UUID(as_uuid=True), nullable=True)
    approved_at = Column(DateTime, nullable=True)
    rejected_by = Column(UUID(as_uuid=True), nullable=True)
    rejected_at = Column(DateTime, nullable=True)
    rejection_reason = Column(Text, nullable=True)
    last_error = Column(Text, nullable=True)

    loan = relationship("Loan", back_populates="disbursement_requests")

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_loan_disbursement_request_amount_pos"),
        CheckConstraint("fee_amount >= 0", name="chk_loan_disbursement_request_fee_non_neg"),
        CheckConstraint(
            "status_code IN ('PENDING_APPROVAL','AWAITING_TELLER_CONFIRMATION','PROCESSING','APPROVED','REJECTED','FAILED')",
            name="chk_loan_disbursement_request_status",
        ),
    )


class LoanPaymentSchedule(LoansBase):
    __tablename__ = "loan_payment_schedules"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id = Column(UUID(as_uuid=True), ForeignKey("loans.id", ondelete="CASCADE"), nullable=False, index=True)
    generated_at = Column(DateTime, default=datetime.utcnow)
    total_installments = Column(Integer, nullable=False)
    is_current = Column(Boolean, nullable=False, default=True)
    notes = Column(Text, nullable=True)

    loan = relationship("Loan", back_populates="schedules")
    lines = relationship("LoanScheduleLine", back_populates="schedule", cascade="all, delete-orphan", order_by="LoanScheduleLine.installment_number")


class LoanScheduleLine(LoansBase):
    __tablename__ = "loan_schedule_lines"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_payment_schedule_id = Column(UUID(as_uuid=True), ForeignKey("loan_payment_schedules.id", ondelete="CASCADE"), nullable=False, index=True)

    installment_number = Column(Integer, nullable=False)
    due_date = Column(Date, nullable=False, index=True)

    principal_due = Column(Numeric(20, 4), nullable=False, default=0)
    interest_due = Column(Numeric(20, 4), nullable=False, default=0)
    fees_due = Column(Numeric(20, 4), nullable=False, default=0)
    penalty_due = Column(Numeric(20, 4), nullable=False, default=0)
    days_past_due = Column(Integer, nullable=False, default=0)

    principal_paid = Column(Numeric(20, 4), nullable=False, default=0)
    interest_paid = Column(Numeric(20, 4), nullable=False, default=0)
    fees_paid = Column(Numeric(20, 4), nullable=False, default=0)
    penalty_paid = Column(Numeric(20, 4), nullable=False, default=0)

    status_code = Column(String(50), nullable=False, default="PENDING", index=True)
    status_domain = Column(String(50), nullable=False, default="LOAN_SCHEDULE_LINE_STATUS")
    paid_at = Column(DateTime, nullable=True)

    schedule = relationship("LoanPaymentSchedule", back_populates="lines")
    allocations = relationship("LoanRepaymentAllocation", back_populates="schedule_line")

    __table_args__ = (
        UniqueConstraint("loan_payment_schedule_id", "installment_number", name="uq_loan_schedule_installment"),
    )


class LoanRepayment(LoansBase):
    __tablename__ = "loan_repayments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id = Column(UUID(as_uuid=True), ForeignKey("loans.id"), nullable=False, index=True)
    transaction_id = Column(UUID(as_uuid=True), nullable=True)

    amount = Column(Numeric(20, 4), nullable=False)
    currency_code = Column(String(5), nullable=False)
    paid_at = Column(DateTime, default=datetime.utcnow)
    value_date = Column(Date, nullable=False, default=date.today)
    channel_code = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)
    created_by = Column(UUID(as_uuid=True), nullable=True)

    loan = relationship("Loan", back_populates="repayments")
    allocations = relationship("LoanRepaymentAllocation", back_populates="repayment", cascade="all, delete-orphan")


class LoanRepaymentAllocation(LoansBase):
    __tablename__ = "loan_repayment_allocations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_repayment_id = Column(UUID(as_uuid=True), ForeignKey("loan_repayments.id", ondelete="CASCADE"), nullable=False, index=True)
    loan_schedule_line_id = Column(UUID(as_uuid=True), ForeignKey("loan_schedule_lines.id"), nullable=False, index=True)

    principal_paid = Column(Numeric(20, 4), nullable=False, default=0)
    interest_paid = Column(Numeric(20, 4), nullable=False, default=0)
    fees_paid = Column(Numeric(20, 4), nullable=False, default=0)
    penalty_paid = Column(Numeric(20, 4), nullable=False, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)

    repayment = relationship("LoanRepayment", back_populates="allocations")
    schedule_line = relationship("LoanScheduleLine", back_populates="allocations")


class LoanRepaymentTransactionLink(LoansBase):
    __tablename__ = "loan_repayment_transaction_links"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    repayment_id = Column(
        UUID(as_uuid=True),
        ForeignKey("loan_repayments.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    source_debit_transaction_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    loan_credit_transaction_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class LoanRepaymentCorrection(LoansBase):
    __tablename__ = "loan_repayment_corrections"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    loan_id = Column(UUID(as_uuid=True), ForeignKey("loans.id"), nullable=False, index=True)
    repayment_id = Column(UUID(as_uuid=True), ForeignKey("loan_repayments.id"), nullable=True, index=True)
    account_transaction_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    refund_transaction_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    loan_account_transaction_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    correction_type_code = Column(String(40), nullable=False)
    amount = Column(Numeric(20, 4), nullable=False)
    currency_code = Column(String(5), nullable=False)
    reason = Column(Text, nullable=False)
    status_code = Column(String(30), nullable=False, default="PENDING_APPROVAL", index=True)
    requested_by = Column(UUID(as_uuid=True), nullable=False)
    requested_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    approved_by = Column(UUID(as_uuid=True), nullable=True)
    approved_at = Column(DateTime, nullable=True)
    rejected_by = Column(UUID(as_uuid=True), nullable=True)
    rejected_at = Column(DateTime, nullable=True)
    rejection_reason = Column(Text, nullable=True)
    last_error = Column(Text, nullable=True)

    loan = relationship("Loan")
    repayment = relationship("LoanRepayment")
    allocation_reversals = relationship(
        "LoanRepaymentCorrectionAllocation",
        back_populates="correction",
        cascade="all, delete-orphan",
    )

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_loan_repayment_correction_amount_pos"),
        CheckConstraint(
            "correction_type_code IN ('REPAYMENT', 'ACCOUNT_DEBIT')",
            name="chk_loan_repayment_correction_type",
        ),
        CheckConstraint(
            "status_code IN ('PENDING_APPROVAL', 'PROCESSING', 'APPROVED', 'REJECTED')",
            name="chk_loan_repayment_correction_status",
        ),
    )


class LoanRepaymentCorrectionAllocation(LoansBase):
    __tablename__ = "loan_repayment_correction_allocations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    correction_id = Column(
        UUID(as_uuid=True),
        ForeignKey("loan_repayment_corrections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    original_allocation_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    loan_schedule_line_id = Column(
        UUID(as_uuid=True),
        ForeignKey("loan_schedule_lines.id"),
        nullable=True,
        index=True,
    )
    principal_reversed = Column(Numeric(20, 4), nullable=False, default=0)
    interest_reversed = Column(Numeric(20, 4), nullable=False, default=0)
    fees_reversed = Column(Numeric(20, 4), nullable=False, default=0)
    penalty_reversed = Column(Numeric(20, 4), nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)

    correction = relationship("LoanRepaymentCorrection", back_populates="allocation_reversals")


class LoanAutoRepaymentMandate(LoansBase):
    __tablename__ = "loan_auto_repayment_mandates"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    client_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    currency_code = Column(String(5), nullable=False)
    funding_account_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    status_code = Column(String(20), nullable=False, default="ACTIVE", index=True)
    consent_reference = Column(String(200), nullable=False)
    authorized_by = Column(UUID(as_uuid=True), nullable=True)
    authorized_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    revoked_by = Column(UUID(as_uuid=True), nullable=True)
    revoked_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    events = relationship(
        "LoanAutoRepaymentMandateEvent",
        back_populates="mandate",
        cascade="all, delete-orphan",
        order_by="LoanAutoRepaymentMandateEvent.created_at",
    )

    __table_args__ = (
        UniqueConstraint(
            "institution_id",
            "client_id",
            "currency_code",
            name="uq_loan_auto_repayment_mandate_client_currency",
        ),
        CheckConstraint(
            "status_code IN ('ACTIVE', 'REVOKED')",
            name="chk_loan_auto_repayment_mandate_status",
        ),
    )


class LoanAutoRepaymentMandateEvent(LoansBase):
    __tablename__ = "loan_auto_repayment_mandate_events"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    mandate_id = Column(
        UUID(as_uuid=True),
        ForeignKey("loan_auto_repayment_mandates.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    action_code = Column(String(20), nullable=False)
    funding_account_id = Column(UUID(as_uuid=True), nullable=True)
    consent_reference = Column(String(200), nullable=True)
    reason = Column(Text, nullable=True)
    performed_by = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)

    mandate = relationship("LoanAutoRepaymentMandate", back_populates="events")


class LoanGuarantor(LoansBase):
    __tablename__ = "loan_guarantors"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id = Column(UUID(as_uuid=True), ForeignKey("loans.id", ondelete="CASCADE"), nullable=True, index=True)
    loan_application_id = Column(UUID(as_uuid=True), ForeignKey("loan_applications.id", ondelete="CASCADE"), nullable=True, index=True)
    client_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    guaranteed_amount = Column(Numeric(20, 4), nullable=False)
    relationship_code = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)
    added_at = Column(DateTime, default=datetime.utcnow)

    loan = relationship("Loan", back_populates="guarantors")
    application = relationship("LoanApplication", back_populates="guarantors", foreign_keys=[loan_application_id])

    __table_args__ = (
        UniqueConstraint("loan_id", "client_id", name="uq_loan_guarantor"),
        CheckConstraint("guaranteed_amount > 0", name="chk_guarantor_amount_pos"),
    )


class LoanCollateral(LoansBase):
    __tablename__ = "loan_collaterals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    client_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    loan_id = Column(UUID(as_uuid=True), ForeignKey("loans.id", ondelete="CASCADE"), nullable=True, index=True)
    loan_application_id = Column(UUID(as_uuid=True), ForeignKey("loan_applications.id", ondelete="CASCADE"), nullable=True, index=True)

    collateral_code = Column(String(50), nullable=True, index=True)
    collateral_type_code = Column(String(50), nullable=False, index=True)
    collateral_type_domain = Column(String(50), nullable=False, default="LOAN_COLLATERAL_TYPE")
    description = Column(Text, nullable=False)

    owner_name = Column(String(150), nullable=True)
    owner_national_id = Column(String(50), nullable=True)
    title_deed_or_serial_number = Column(String(100), nullable=True)
    location_address = Column(Text, nullable=True)

    market_value = Column(Numeric(20, 4), nullable=False, default=0)
    estimated_value = Column(Numeric(20, 4), nullable=True)  # Legacy compatibility
    haircut_percentage = Column(Numeric(5, 2), nullable=False, default=20.00)
    forced_sale_value = Column(Numeric(20, 4), nullable=False, default=0)
    net_appraised_value = Column(Numeric(20, 4), nullable=False, default=0)

    valuer_name = Column(String(150), nullable=True)
    valuer_license_number = Column(String(100), nullable=True)
    valuation_date = Column(Date, nullable=True)
    valuation_expiry_date = Column(Date, nullable=True)

    insurance_required = Column(Boolean, nullable=False, default=False)
    insurance_company = Column(String(150), nullable=True)
    insurance_policy_number = Column(String(100), nullable=True)
    insured_amount = Column(Numeric(20, 4), nullable=False, default=0)
    insurance_expiry_date = Column(Date, nullable=True)
    is_insured = Column(Boolean, nullable=False, default=False)

    lien_registered = Column(Boolean, nullable=False, default=False)
    lien_reference_number = Column(String(100), nullable=True)
    lien_registration_date = Column(Date, nullable=True)

    status_code = Column(String(50), nullable=False, default="PLEDGED", index=True)
    is_released = Column(Boolean, nullable=False, default=False)
    released_at = Column(DateTime, nullable=True)
    released_by = Column(UUID(as_uuid=True), nullable=True)
    verified_by = Column(UUID(as_uuid=True), nullable=True)

    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    created_by = Column(UUID(as_uuid=True), nullable=True)

    # Relationships (within doez_loans_db)
    loan = relationship("Loan", back_populates="collaterals")
    application = relationship("LoanApplication", back_populates="collaterals", foreign_keys=[loan_application_id])
    valuations = relationship("CollateralValuation", back_populates="collateral", cascade="all, delete-orphan", order_by="desc(CollateralValuation.valuation_date)")


class CollateralTypeSetting(LoansBase):
    """Institutional Collateral Category & Type Policy Configuration (Haircuts, LTV limits, Insurance rules)."""
    __tablename__ = "loan_collateral_type_settings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    collateral_type_code = Column(String(50), nullable=False)
    collateral_name = Column(String(150), nullable=False)
    category = Column(String(50), nullable=False, default="OTHER")

    standard_haircut_percentage = Column(Numeric(5, 2), nullable=False, default=20.00)
    max_ltv_percentage = Column(Numeric(5, 2), nullable=False, default=80.00)
    valuation_validity_months = Column(Integer, nullable=False, default=24)
    revaluation_frequency_months = Column(Integer, nullable=False, default=24)

    requires_insurance = Column(Boolean, nullable=False, default=False)
    requires_lien_registration = Column(Boolean, nullable=False, default=False)
    is_depreciable = Column(Boolean, nullable=False, default=False)
    annual_depreciation_rate = Column(Numeric(5, 2), nullable=False, default=0.00)

    is_active = Column(Boolean, nullable=False, default=True)
    description = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "collateral_type_code", name="uq_collateral_type_setting"),
    )


class CollateralValuation(LoansBase):
    """Historical appraisal & revaluation record for a collateral asset."""
    __tablename__ = "loan_collateral_valuations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    collateral_id = Column(UUID(as_uuid=True), ForeignKey("loan_collaterals.id", ondelete="CASCADE"), nullable=False, index=True)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    valuation_date = Column(Date, nullable=False)
    market_value = Column(Numeric(20, 4), nullable=False)
    haircut_percentage = Column(Numeric(5, 2), nullable=False, default=20.00)
    forced_sale_value = Column(Numeric(20, 4), nullable=False, default=0)
    net_value = Column(Numeric(20, 4), nullable=False, default=0)

    valuer_name = Column(String(150), nullable=True)
    valuer_firm = Column(String(150), nullable=True)
    valuer_license_number = Column(String(100), nullable=True)
    valuation_type = Column(String(50), nullable=False, default="INITIAL")
    notes = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    created_by = Column(UUID(as_uuid=True), nullable=True)

    collateral = relationship("LoanCollateral", back_populates="valuations")


class IFRS9Setting(LoansBase):
    """Institutional IFRS 9 Staging Thresholds and Expected Credit Loss (ECL) Parameters."""
    __tablename__ = "loan_ifrs9_settings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), nullable=False, unique=True, index=True)

    stage1_max_dpd = Column(Integer, nullable=False, default=30)
    stage2_max_dpd = Column(Integer, nullable=False, default=90)

    stage1_pd_rate = Column(Numeric(6, 4), nullable=False, default=0.0250)
    stage2_pd_rate = Column(Numeric(6, 4), nullable=False, default=0.1500)
    stage3_pd_rate = Column(Numeric(6, 4), nullable=False, default=1.0000)

    unsecured_lgd_baseline = Column(Numeric(6, 4), nullable=False, default=0.4500)
    secured_lgd_baseline = Column(Numeric(6, 4), nullable=False, default=0.1000)
    macroeconomic_overlay = Column(Numeric(6, 4), nullable=False, default=1.0000)

    regulatory_comparison_enabled = Column(Boolean, nullable=False, default=True)
    auto_stage_override_allowed = Column(Boolean, nullable=False, default=True)
    notes = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class IFRS9StageOverride(LoansBase):
    """Audited manual stage override on a loan for Significant Increase in Credit Risk (SICR) qualitative triggers."""
    __tablename__ = "loan_ifrs9_stage_overrides"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id = Column(UUID(as_uuid=True), ForeignKey("loans.id", ondelete="CASCADE"), nullable=False, index=True)
    institution_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    override_stage = Column(Integer, nullable=False)
    reason_code = Column(String(50), nullable=False, default="SICR")
    justification = Column(Text, nullable=False)
    effective_date = Column(Date, nullable=False, default=date.today)
    is_active = Column(Boolean, nullable=False, default=True)

    created_by = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    loan = relationship("Loan")
