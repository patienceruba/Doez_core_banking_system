"""
Teller / Cash Management Module — SQLAlchemy Models

Domain: Physical cash handling at branch level.

Tables:
  cash_denominations    — register of bill/coin denominations per currency
  teller_vaults         — branch-level vaults (master cash safe)
  teller_drawers        — individual teller cash drawers
  teller_sessions       — a teller's working shift (open → closed/balanced)
  teller_transactions   — every cash movement (deposit, withdrawal, exchange,
                          vault transfer, miscellaneous)
  teller_denomination_counts  — counted denominations per session event
                                (opening count, closing count, overage/shortage)
  vault_transfers       — cash movement between vault and drawer (or drawer to vault)
"""
import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import (
    Column, String, Boolean, Integer, BigInteger,
    Text, DateTime, ForeignKey, Numeric, CheckConstraint, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from app.database import Base


class CashDenomination(Base):
    """Bill and coin denominations per currency (e.g. RWF 1000 note, USD 0.25 coin)."""
    __tablename__ = "cash_denominations"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    currency_code   = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=False)

    denomination    = Column(Numeric(18, 4), nullable=False)   # face value
    label           = Column(String(50))                        # e.g. "1,000 Note"
    denom_type      = Column(String(10), nullable=False, default="NOTE")  # NOTE | COIN

    is_active       = Column(Boolean, nullable=False, default=True)
    sort_order      = Column(Integer, nullable=False, default=0)

    created_at      = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("currency_code", "denomination", name="uq_cash_denomination"),
        CheckConstraint("denomination > 0", name="chk_denomination_positive"),
        CheckConstraint("denom_type IN ('NOTE','COIN')", name="chk_denomination_type"),
    )


class TellerVault(Base):
    """Branch-level master cash safe. Each branch typically has one vault per currency."""
    __tablename__ = "teller_vaults"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id  = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="RESTRICT"), nullable=False)
    branch_id       = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False)

    code            = Column(String(30), nullable=False)
    name            = Column(String(150), nullable=False)
    currency_code   = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=False)

    # Running balance (always kept current)
    balance         = Column(Numeric(20, 4), nullable=False, default=Decimal("0"))

    # Operating limits
    min_balance     = Column(Numeric(20, 4), nullable=False, default=Decimal("0"))
    max_balance     = Column(Numeric(20, 4))

    gl_account_id   = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="SET NULL"), nullable=True)

    is_active       = Column(Boolean, nullable=False, default=True)
    created_at      = Column(DateTime, default=datetime.utcnow)
    updated_at      = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("branch_id", "code", name="uq_teller_vault_code"),
        CheckConstraint("balance >= 0", name="chk_vault_balance_positive"),
        CheckConstraint("min_balance >= 0", name="chk_vault_min_balance"),
    )

    # Relationships
    drawers         = relationship("TellerDrawer", back_populates="vault")
    vault_transfers = relationship("VaultTransfer", back_populates="vault", cascade="all, delete-orphan")


class TellerDrawer(Base):
    """Individual teller cash drawer — assigned to a teller user at a branch."""
    __tablename__ = "teller_drawers"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id  = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="RESTRICT"), nullable=False)
    branch_id       = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False)
    vault_id        = Column(UUID(as_uuid=True), ForeignKey("teller_vaults.id", ondelete="SET NULL"), nullable=True)

    code            = Column(String(30), nullable=False)
    name            = Column(String(150), nullable=False)
    currency_code   = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=False)

    # Assigned teller (may change per session)
    assigned_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    # Running balance
    balance         = Column(Numeric(20, 4), nullable=False, default=Decimal("0"))

    # Limits
    min_balance     = Column(Numeric(20, 4), nullable=False, default=Decimal("0"))
    max_balance     = Column(Numeric(20, 4))

    gl_account_id   = Column(UUID(as_uuid=True), ForeignKey("chart_of_accounts.id", ondelete="SET NULL"), nullable=True)

    # Counter Transaction PIN / Password Security
    pin_hash        = Column(String(255), nullable=True)
    is_pin_required = Column(Boolean, nullable=False, default=False)

    status          = Column(String(20), nullable=False, default="CLOSED")   # OPEN | CLOSED
    is_active       = Column(Boolean, nullable=False, default=True)

    created_at      = Column(DateTime, default=datetime.utcnow)
    updated_at      = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("branch_id", "code", name="uq_teller_drawer_code"),
        CheckConstraint("balance >= 0", name="chk_drawer_balance_positive"),
        CheckConstraint("status IN ('OPEN','CLOSED')", name="chk_drawer_status"),
    )

    @property
    def has_pin(self) -> bool:
        return bool(self.pin_hash)

    # Relationships
    vault           = relationship("TellerVault", back_populates="drawers")
    sessions        = relationship("TellerSession", back_populates="drawer", cascade="all, delete-orphan")
    vault_transfers = relationship("VaultTransfer", back_populates="drawer")


class TellerSession(Base):
    """
    A teller's working shift.
    Lifecycle: OPEN → BALANCED → CLOSED (or DISCREPANCY if counts don't match).
    """
    __tablename__ = "teller_sessions"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    drawer_id           = Column(UUID(as_uuid=True), ForeignKey("teller_drawers.id", ondelete="RESTRICT"), nullable=False)
    teller_user_id      = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    branch_id           = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False)

    session_number      = Column(String(30), nullable=False, unique=True)
    currency_code       = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=False)

    # Balances
    opening_balance     = Column(Numeric(20, 4), nullable=False, default=Decimal("0"))
    closing_balance     = Column(Numeric(20, 4))           # set at close

    # Running totals (updated per transaction)
    total_cash_in       = Column(Numeric(20, 4), nullable=False, default=Decimal("0"))
    total_cash_out      = Column(Numeric(20, 4), nullable=False, default=Decimal("0"))
    transaction_count   = Column(Integer, nullable=False, default=0)

    # Physical count at close vs expected
    counted_balance     = Column(Numeric(20, 4))
    overage_shortage    = Column(Numeric(20, 4))           # positive=overage, negative=shortage

    status              = Column(String(20), nullable=False, default="OPEN")
    # OPEN | BALANCED | DISCREPANCY | CLOSED | SUPERVISOR_REVIEWED

    opened_at           = Column(DateTime, nullable=False, default=datetime.utcnow)
    closed_at           = Column(DateTime)
    balanced_at         = Column(DateTime)

    opened_by           = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    closed_by           = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_by         = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at         = Column(DateTime, nullable=True)
    reviewed_by         = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reviewed_at         = Column(DateTime)
    rejection_reason    = Column(Text, nullable=True)

    notes               = Column(Text)

    __table_args__ = (
        CheckConstraint("opening_balance >= 0", name="chk_session_opening_balance"),
        CheckConstraint("total_cash_in >= 0", name="chk_session_cash_in"),
        CheckConstraint("total_cash_out >= 0", name="chk_session_cash_out"),
        CheckConstraint("transaction_count >= 0", name="chk_session_txn_count"),
        CheckConstraint(
            "status IN ('OPEN','BALANCED','DISCREPANCY','CLOSED','SUPERVISOR_REVIEWED','PENDING_OPEN','PENDING_CLOSE','REJECTED_OPEN','REJECTED_CLOSE')",
            name="chk_session_status",
        ),
    )

    # Relationships
    drawer              = relationship("TellerDrawer", back_populates="sessions")
    transactions        = relationship("TellerTransaction", back_populates="session", cascade="all, delete-orphan")
    denomination_counts = relationship("TellerDenominationCount", back_populates="session", cascade="all, delete-orphan")


class TellerTransaction(Base):
    """
    Every cash movement handled at the teller window.
    Types: DEPOSIT, WITHDRAWAL, CASH_EXCHANGE, VAULT_IN, VAULT_OUT,
           LOAN_REPAYMENT, FEE_COLLECTION, MISCELLANEOUS
    """
    __tablename__ = "teller_transactions"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id          = Column(UUID(as_uuid=True), ForeignKey("teller_sessions.id", ondelete="RESTRICT"), nullable=False)
    drawer_id           = Column(UUID(as_uuid=True), ForeignKey("teller_drawers.id", ondelete="RESTRICT"), nullable=False)

    reference_number    = Column(String(50), nullable=False, unique=True)

    transaction_type    = Column(String(30), nullable=False)
    # DEPOSIT | WITHDRAWAL | CASH_EXCHANGE | VAULT_IN | VAULT_OUT |
    # LOAN_REPAYMENT | FEE_COLLECTION | MISCELLANEOUS

    # Cash direction from drawer perspective
    direction           = Column(String(3), nullable=False)   # IN | OUT

    amount              = Column(Numeric(20, 4), nullable=False)
    currency_code       = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=False)
    fee_amount          = Column(Numeric(20, 4), nullable=True, default=Decimal("0"))

    # For foreign currency exchange
    fx_rate             = Column(Numeric(20, 8))
    fx_amount           = Column(Numeric(20, 4))
    fx_currency_code    = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=True)

    # Links to core banking objects
    account_id          = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    client_id           = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="SET NULL"), nullable=True)
    transaction_id      = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)

    description         = Column(Text)
    status              = Column(String(20), nullable=False, default="COMPLETED")
    # PENDING | COMPLETED | REVERSED | CANCELLED

    reversal_of         = Column(UUID(as_uuid=True), ForeignKey("teller_transactions.id", ondelete="SET NULL"), nullable=True)
    reversed_at         = Column(DateTime)
    reversed_by         = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    reversal_requested_by     = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reversal_requested_at     = Column(DateTime)
    reversal_reason           = Column(Text, nullable=True)
    reversal_status           = Column(String(30), nullable=True)  # PENDING_APPROVAL | APPROVED | REJECTED
    reversal_cash_returned_amount = Column(Numeric(20, 4), nullable=True)
    reversal_cash_return_confirmed = Column(Boolean, nullable=False, default=False)
    reversal_supervisor_id    = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reversal_supervisor_notes = Column(Text, nullable=True)

    # Physical cash breakdown (e.g. {"5000": 2, "2000": 1, ...})
    denominations       = Column(JSONB, nullable=True)

    posted_at           = Column(DateTime, nullable=False, default=datetime.utcnow)
    created_at          = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_teller_txn_amount"),
        CheckConstraint("direction IN ('IN','OUT')", name="chk_teller_txn_direction"),
        CheckConstraint(
            "status IN ('PENDING','COMPLETED','REVERSED','CANCELLED')",
            name="chk_teller_txn_status",
        ),
    )

    # Relationships
    session             = relationship("TellerSession", back_populates="transactions")


class TellerDenominationCount(Base):
    """
    Physical denomination count recorded at session open or close.
    count_type: OPENING | CLOSING | INTERIM
    """
    __tablename__ = "teller_denomination_counts"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id          = Column(UUID(as_uuid=True), ForeignKey("teller_sessions.id", ondelete="CASCADE"), nullable=False)
    denomination_id     = Column(UUID(as_uuid=True), ForeignKey("cash_denominations.id", ondelete="RESTRICT"), nullable=False)

    count_type          = Column(String(10), nullable=False)   # OPENING | CLOSING | INTERIM

    quantity            = Column(Integer, nullable=False, default=0)
    total_amount        = Column(Numeric(20, 4), nullable=False, default=Decimal("0"))

    counted_at          = Column(DateTime, nullable=False, default=datetime.utcnow)
    counted_by          = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    __table_args__ = (
        CheckConstraint("quantity >= 0", name="chk_denom_count_qty"),
        CheckConstraint("total_amount >= 0", name="chk_denom_count_total"),
        CheckConstraint("count_type IN ('OPENING','CLOSING','INTERIM')", name="chk_denom_count_type"),
    )

    # Relationships
    session             = relationship("TellerSession", back_populates="denomination_counts")


class VaultTransfer(Base):
    """
    Cash movement between the vault and a teller drawer
    (VAULT_TO_DRAWER: drawers need replenishment; DRAWER_TO_VAULT: excess cash returned).
    Lifecycle: REQUESTED -> APPROVED / REJECTED -> EXECUTED / COMPLETED
    """
    __tablename__ = "vault_transfers"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vault_id        = Column(UUID(as_uuid=True), ForeignKey("teller_vaults.id", ondelete="RESTRICT"), nullable=False)
    drawer_id       = Column(UUID(as_uuid=True), ForeignKey("teller_drawers.id", ondelete="RESTRICT"), nullable=False)
    session_id      = Column(UUID(as_uuid=True), ForeignKey("teller_sessions.id", ondelete="SET NULL"), nullable=True)

    transfer_number = Column(String(30), nullable=False, unique=True)
    direction       = Column(String(20), nullable=False)
    # VAULT_TO_DRAWER | DRAWER_TO_VAULT

    amount          = Column(Numeric(20, 4), nullable=False)
    currency_code   = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=False)

    reason          = Column(Text)
    status          = Column(String(20), nullable=False, default="REQUESTED")
    # REQUESTED | PENDING | APPROVED | REJECTED | EXECUTED | COMPLETED | REVERSED | CANCELLED

    requested_by    = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    requested_at    = Column(DateTime, nullable=False, default=datetime.utcnow)

    approved_by     = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_at     = Column(DateTime, nullable=True)
    rejection_reason = Column(Text, nullable=True)

    authorized_by   = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    executed_by     = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    transferred_at  = Column(DateTime, nullable=True)
    denominations   = Column(JSONB, nullable=True)
    created_at      = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_vault_transfer_amount"),
        CheckConstraint("direction IN ('VAULT_TO_DRAWER','DRAWER_TO_VAULT')", name="chk_vault_transfer_direction"),
        CheckConstraint("status IN ('REQUESTED','PENDING','APPROVED','REJECTED','EXECUTED','COMPLETED','REVERSED','CANCELLED')", name="chk_vault_transfer_status"),
    )

    # Relationships
    vault           = relationship("TellerVault", back_populates="vault_transfers")
    drawer          = relationship("TellerDrawer", back_populates="vault_transfers")
