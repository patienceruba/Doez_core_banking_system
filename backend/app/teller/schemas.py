"""
Teller / Cash Management Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from datetime import datetime
from decimal import Decimal
from typing import List, Optional, Any, Dict
from pydantic import BaseModel, Field, ConfigDict, field_validator


# ─────────────────────────── Denominations ──────────────────────────────

class CashDenominationCreate(BaseModel):
    currency_code: str = Field(..., max_length=5)
    denomination: Decimal = Field(..., gt=0)
    label: Optional[str] = None
    denom_type: str = Field("NOTE", pattern="^(NOTE|COIN)$")
    sort_order: int = 0
    is_active: bool = True

class CashDenominationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    currency_code: str
    denomination: Decimal
    label: Optional[str]
    denom_type: str
    sort_order: int
    is_active: bool
    created_at: Optional[datetime]


# ─────────────────────────── Vaults ─────────────────────────────────────

class TellerVaultCreate(BaseModel):
    institution_id: uuid.UUID
    branch_id: uuid.UUID
    code: str = Field(..., max_length=30)
    name: str = Field(..., max_length=150)
    currency_code: str = Field(..., max_length=5)
    balance: Decimal = Field(Decimal("0"), ge=0)
    min_balance: Decimal = Field(Decimal("0"), ge=0)
    max_balance: Optional[Decimal] = None
    gl_account_id: Optional[uuid.UUID] = None

class TellerVaultUpdate(BaseModel):
    name: Optional[str] = None
    balance: Optional[Decimal] = Field(None, ge=0)
    min_balance: Optional[Decimal] = Field(None, ge=0)
    max_balance: Optional[Decimal] = None
    gl_account_id: Optional[uuid.UUID] = None
    is_active: Optional[bool] = None

class TellerVaultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: uuid.UUID
    code: str
    name: str
    currency_code: str
    balance: Decimal
    min_balance: Decimal
    max_balance: Optional[Decimal]
    gl_account_id: Optional[uuid.UUID]
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Drawers ────────────────────────────────────

class TellerDrawerCreate(BaseModel):
    institution_id: uuid.UUID
    branch_id: uuid.UUID
    vault_id: Optional[uuid.UUID] = None
    code: str = Field(..., max_length=30)
    name: str = Field(..., max_length=150)
    currency_code: str = Field(..., max_length=5)
    assigned_user_id: Optional[uuid.UUID] = None
    min_balance: Decimal = Field(Decimal("0"), ge=0)
    max_balance: Optional[Decimal] = None
    gl_account_id: Optional[uuid.UUID] = None

class TellerDrawerUpdate(BaseModel):
    name: Optional[str] = None
    vault_id: Optional[uuid.UUID] = None
    assigned_user_id: Optional[uuid.UUID] = None
    min_balance: Optional[Decimal] = Field(None, ge=0)
    max_balance: Optional[Decimal] = None
    is_active: Optional[bool] = None

class TellerDrawerSetPinRequest(BaseModel):
    current_pin: Optional[str] = None
    new_pin: str = Field(..., min_length=4, max_length=50)
    enable_pin_auth: bool = True

class TellerDrawerVerifyPinRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=50)

class TellerDrawerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: uuid.UUID
    vault_id: Optional[uuid.UUID]
    code: str
    name: str
    currency_code: str
    assigned_user_id: Optional[uuid.UUID]
    balance: Decimal
    min_balance: Decimal
    max_balance: Optional[Decimal]
    has_pin: bool = False
    is_pin_required: bool = False
    status: str
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


class MyTillResponse(BaseModel):
    has_till: bool = False
    drawer_id: Optional[uuid.UUID] = None
    drawer_code: Optional[str] = None
    drawer_name: Optional[str] = None
    currency_code: Optional[str] = None
    balance: Decimal = Decimal("0")
    min_balance: Decimal = Decimal("0")
    max_balance: Optional[Decimal] = None
    has_pin: bool = False
    is_pin_required: bool = False
    drawer_status: str = "CLOSED"
    has_active_session: bool = False
    active_session_id: Optional[uuid.UUID] = None
    active_session_number: Optional[str] = None
    session_status: Optional[str] = None
    opening_balance: Decimal = Decimal("0")
    total_cash_in: Decimal = Decimal("0")
    total_cash_out: Decimal = Decimal("0")
    transaction_count: int = 0


# ─────────────────────────── Sessions ───────────────────────────────────

class TellerSessionOpen(BaseModel):
    drawer_id: uuid.UUID
    teller_user_id: uuid.UUID
    branch_id: uuid.UUID
    session_number: str = Field(..., max_length=30)
    currency_code: str = Field(..., max_length=5)
    opening_balance: Decimal = Field(Decimal("0"), ge=0)
    counter_pin: Optional[str] = None
    opened_by: Optional[uuid.UUID] = None
    notes: Optional[str] = None
    auto_approve: Optional[bool] = False

class TellerSessionCloseRequest(BaseModel):
    counted_balance: Decimal = Field(..., ge=0)
    counter_pin: Optional[str] = None
    notes: Optional[str] = None
    closed_by: Optional[uuid.UUID] = None
    auto_approve: Optional[bool] = False

class TellerSessionApproveRequest(BaseModel):
    approved_by: Optional[uuid.UUID] = None
    notes: Optional[str] = None

class TellerSessionRejectRequest(BaseModel):
    rejected_by: Optional[uuid.UUID] = None
    reason: str = Field(..., max_length=500)

class TellerSessionReviewRequest(BaseModel):
    reviewed_by: uuid.UUID
    notes: Optional[str] = None

class TellerSessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    drawer_id: uuid.UUID
    teller_user_id: uuid.UUID
    branch_id: uuid.UUID
    session_number: str
    currency_code: str
    opening_balance: Decimal
    closing_balance: Optional[Decimal]
    total_cash_in: Decimal
    total_cash_out: Decimal
    transaction_count: int
    counted_balance: Optional[Decimal]
    overage_shortage: Optional[Decimal]
    status: str
    opened_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None
    balanced_at: Optional[datetime] = None
    opened_by: Optional[uuid.UUID] = None
    closed_by: Optional[uuid.UUID] = None
    approved_by: Optional[uuid.UUID] = None
    approved_at: Optional[datetime] = None
    reviewed_by: Optional[uuid.UUID] = None
    reviewed_at: Optional[datetime] = None
    rejection_reason: Optional[str] = None
    notes: Optional[str] = None


# ─────────────────────────── Teller Transactions ────────────────────────

class TellerTransactionCreate(BaseModel):
    session_id: uuid.UUID
    drawer_id: uuid.UUID
    reference_number: str = Field(..., max_length=50)
    transaction_type: str = Field(
        ...,
        description="DEPOSIT|WITHDRAWAL|CASH_EXCHANGE|VAULT_IN|VAULT_OUT|LOAN_REPAYMENT|FEE_COLLECTION|MISCELLANEOUS",
    )
    direction: str = Field(..., pattern="^(IN|OUT)$")
    amount: Decimal = Field(..., gt=0)
    currency_code: str = Field(..., max_length=5)
    fee_amount: Optional[Decimal] = None
    fees: Optional[List[Any]] = None
    fx_rate: Optional[Decimal] = None
    fx_amount: Optional[Decimal] = None
    fx_currency_code: Optional[str] = Field(None, max_length=5)
    account_id: Optional[uuid.UUID] = None
    client_id: Optional[uuid.UUID] = None
    transaction_id: Optional[uuid.UUID] = None
    counter_pin: Optional[str] = None
    description: Optional[str] = None
    denominations: Optional[Dict[str, int]] = None

    @field_validator("account_id", "client_id", "transaction_id", mode="before")
    @classmethod
    def empty_uuid_to_none(cls, v):
        if v == "" or v is None:
            return None
        return v

class TellerTransactionReverseRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)
    reversed_by: Optional[uuid.UUID] = None
    supervisor_id: Optional[uuid.UUID] = None
    supervisor_notes: Optional[str] = None
    counter_pin: Optional[str] = None


class TellerTransactionRequestReversal(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)
    supervisor_id: Optional[uuid.UUID] = None
    counter_pin: Optional[str] = None
    cash_returned_amount: Optional[Decimal] = Field(default=None, ge=0)
    cash_return_confirmed: bool = False


class TellerTransactionApproveReversal(BaseModel):
    supervisor_notes: Optional[str] = None
    counter_pin: Optional[str] = None


class TellerTransactionRejectReversal(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


class TellerTransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    session_id: uuid.UUID
    drawer_id: uuid.UUID
    reference_number: str
    transaction_type: str
    direction: str
    amount: Decimal
    currency_code: str
    fee_amount: Optional[Decimal] = None
    fx_rate: Optional[Decimal]
    fx_amount: Optional[Decimal]
    fx_currency_code: Optional[str]
    account_id: Optional[uuid.UUID]
    client_id: Optional[uuid.UUID]
    transaction_id: Optional[uuid.UUID]
    description: Optional[str]
    status: str
    reversal_of: Optional[uuid.UUID]
    reversed_at: Optional[datetime]
    posted_at: datetime
    created_at: Optional[datetime]
    drawer_name: Optional[str] = None
    drawer_code: Optional[str] = None
    teller_user_id: Optional[uuid.UUID] = None
    teller_name: Optional[str] = None
    reversal_requested_by: Optional[uuid.UUID] = None
    reversal_requested_at: Optional[datetime] = None
    reversal_reason: Optional[str] = None
    reversal_status: Optional[str] = None
    reversal_cash_returned_amount: Optional[Decimal] = None
    reversal_cash_return_confirmed: bool = False
    reversal_supervisor_id: Optional[uuid.UUID] = None
    reversal_supervisor_notes: Optional[str] = None
    denominations: Optional[Dict[str, int]] = None


# ─────────────────────────── Denomination Counts ────────────────────────

class DenominationCountItem(BaseModel):
    denomination_id: uuid.UUID
    quantity: int = Field(..., ge=0)

class TellerDenominationCountCreate(BaseModel):
    session_id: uuid.UUID
    count_type: str = Field(..., pattern="^(OPENING|CLOSING|INTERIM)$")
    counts: List[DenominationCountItem]
    counted_by: Optional[uuid.UUID] = None

class TellerDenominationCountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    session_id: uuid.UUID
    denomination_id: uuid.UUID
    count_type: str
    quantity: int
    total_amount: Decimal
    counted_at: datetime
    counted_by: Optional[uuid.UUID]


# ─────────────────────────── Vault Transfers ────────────────────────────

class VaultTransferCreate(BaseModel):
    vault_id: uuid.UUID
    drawer_id: uuid.UUID
    session_id: Optional[uuid.UUID] = None
    transfer_number: str = Field(..., max_length=30)
    direction: str = Field(..., pattern="^(VAULT_TO_DRAWER|DRAWER_TO_VAULT)$")
    amount: Decimal = Field(..., gt=0)
    currency_code: str = Field(..., max_length=5)
    reason: Optional[str] = None
    auto_execute: bool = False  # If true and permitted, immediately executes; otherwise creates a REQUEST
    counter_pin: Optional[str] = None
    requested_by: Optional[uuid.UUID] = None
    authorized_by: Optional[uuid.UUID] = None
    executed_by: Optional[uuid.UUID] = None

    @field_validator("requested_by", "authorized_by", "executed_by", mode="before")
    @classmethod
    def sanitize_transfer_create_uuids(cls, v: Any):
        if not v or v == "" or v == "undefined" or v == "null":
            return None
        return v

class VaultTransferApproveRequest(BaseModel):
    approved_by: Optional[uuid.UUID] = None
    notes: Optional[str] = None

    @field_validator("approved_by", mode="before")
    @classmethod
    def sanitize_approved_by(cls, v: Any):
        if not v or v == "" or v == "undefined" or v == "null":
            return None
        return v

class VaultTransferRejectRequest(BaseModel):
    rejected_by: Optional[uuid.UUID] = None
    rejection_reason: Optional[str] = "Rejected by supervisor"

    @field_validator("rejected_by", mode="before")
    @classmethod
    def sanitize_rejected_by(cls, v: Any):
        if not v or v == "" or v == "undefined" or v == "null":
            return None
        return v

class VaultTransferExecuteRequest(BaseModel):
    executed_by: Optional[uuid.UUID] = None
    notes: Optional[str] = None
    denominations: Optional[Dict[str, int]] = None
    counter_pin: Optional[str] = None

    @field_validator("executed_by", mode="before")
    @classmethod
    def sanitize_executed_by(cls, v: Any):
        if not v or v == "" or v == "undefined" or v == "null":
            return None
        return v

class VaultTransferOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    vault_id: uuid.UUID
    drawer_id: uuid.UUID
    session_id: Optional[uuid.UUID] = None
    transfer_number: str
    direction: str
    amount: Decimal
    currency_code: str
    reason: Optional[str] = None
    status: str
    requested_by: Optional[uuid.UUID] = None
    requested_at: Optional[datetime] = None
    approved_by: Optional[uuid.UUID] = None
    approved_at: Optional[datetime] = None
    rejection_reason: Optional[str] = None
    authorized_by: Optional[uuid.UUID] = None
    executed_by: Optional[uuid.UUID] = None
    denominations: Optional[Dict[str, int]] = None
    transferred_at: Optional[datetime] = None
    created_at: Optional[datetime] = None


# Rebuild models to resolve forward annotations immediately
TellerTransactionCreate.model_rebuild()
TellerTransactionOut.model_rebuild()
VaultTransferExecuteRequest.model_rebuild()
VaultTransferOut.model_rebuild()

