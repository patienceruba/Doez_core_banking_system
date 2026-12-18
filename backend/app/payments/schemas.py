import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Optional, List, Dict, Any, Literal
from pydantic import BaseModel, ConfigDict, Field


# ==================== PAYMENT CHANNEL ====================
class PaymentChannelBase(BaseModel):
    channel_code: str
    code: str
    name: str
    description: Optional[str] = None
    is_instant: bool = False
    is_cross_border: bool = False
    requires_approval: bool = True
    settlement_days: int = Field(0, ge=0)
    is_active: bool = True


class PaymentChannelCreate(PaymentChannelBase):
    pass


class PaymentChannelUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    is_instant: Optional[bool] = None
    is_cross_border: Optional[bool] = None
    requires_approval: Optional[bool] = None
    settlement_days: Optional[int] = None
    is_active: Optional[bool] = None


class PaymentChannelOut(PaymentChannelBase):
    id: uuid.UUID
    channel_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== PAYMENT PROVIDER ====================
class PaymentProviderBase(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    code: str
    name: str
    provider_type_code: str
    country_code: Optional[str] = None
    swift_bic: Optional[str] = None
    routing_number: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    is_active: bool = True


class PaymentProviderCreate(PaymentProviderBase):
    pass


class PaymentProviderUpdate(BaseModel):
    name: Optional[str] = None
    provider_type_code: Optional[str] = None
    country_code: Optional[str] = None
    swift_bic: Optional[str] = None
    routing_number: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    is_active: Optional[bool] = None


class PaymentProviderOut(PaymentProviderBase):
    id: uuid.UUID
    provider_type_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== EXTERNAL PAYMENT ACCOUNT ====================
class ExternalPaymentAccountBase(BaseModel):
    client_id: uuid.UUID
    provider_id: uuid.UUID
    account_identifier: str
    account_name: Optional[str] = None
    currency_code: Optional[str] = None
    is_default: bool = False
    extra_metadata: Optional[Dict[str, Any]] = None


class ExternalPaymentAccountCreate(ExternalPaymentAccountBase):
    pass


class ExternalPaymentAccountUpdate(BaseModel):
    account_name: Optional[str] = None
    is_default: Optional[bool] = None
    is_verified: Optional[bool] = None
    extra_metadata: Optional[Dict[str, Any]] = None


class ExternalPaymentAccountOut(ExternalPaymentAccountBase):
    id: uuid.UUID
    is_verified: bool
    verified_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== PAYMENT FEES & HISTORY ====================
class PaymentFeeCreate(BaseModel):
    fee_type_id: uuid.UUID
    fee_code: str
    fee_name: str
    amount: Decimal = Field(..., ge=0)
    currency_code: str


class PaymentFeeOut(PaymentFeeCreate):
    id: uuid.UUID
    payment_order_id: uuid.UUID
    is_waived: bool
    waived_at: Optional[datetime] = None
    waived_by: Optional[uuid.UUID] = None
    waived_reason: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PaymentStatusHistoryOut(BaseModel):
    id: uuid.UUID
    payment_order_id: uuid.UUID
    from_status_code: Optional[str] = None
    to_status_code: str
    status_domain: str
    changed_by: Optional[uuid.UUID] = None
    reason: Optional[str] = None
    changed_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== PAYMENT ORDER ====================
class PaymentOrderCreate(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    order_type_code: str
    payment_channel_id: uuid.UUID
    beneficiary_name: str
    beneficiary_account: Optional[str] = None
    beneficiary_bank: Optional[str] = None
    beneficiary_details: Optional[Dict[str, Any]] = None
    external_payment_account_id: Optional[uuid.UUID] = None
    amount: Decimal = Field(..., gt=0)
    currency_code: str
    scheduled_for: Optional[datetime] = None
    external_reference: Optional[str] = None
    created_by: Optional[uuid.UUID] = None
    fees: Optional[List[PaymentFeeCreate]] = None


class PaymentOrderSubmit(BaseModel):
    submitted_by: uuid.UUID


class PaymentOrderComplete(BaseModel):
    provider_reference: Optional[str] = None


class PaymentOrderFail(BaseModel):
    reason: str


class PaymentOrderOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    order_number: str
    order_type_code: str
    order_type_domain: str
    payment_channel_id: uuid.UUID
    beneficiary_name: str
    beneficiary_account: Optional[str] = None
    beneficiary_bank: Optional[str] = None
    beneficiary_details: Optional[Dict[str, Any]] = None
    external_payment_account_id: Optional[uuid.UUID] = None
    amount: Decimal
    currency_code: str
    fee_amount: Decimal
    total_amount: Optional[Decimal] = None
    status_code: str
    status_domain: str
    scheduled_for: Optional[datetime] = None
    submitted_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    failed_at: Optional[datetime] = None
    failure_reason: Optional[str] = None
    transaction_id: Optional[uuid.UUID] = None
    provider_reference: Optional[str] = None
    external_reference: Optional[str] = None
    created_by: Optional[uuid.UUID] = None
    approved_by: Optional[uuid.UUID] = None
    created_at: datetime
    updated_at: datetime
    fees: List[PaymentFeeOut] = []
    status_history: List[PaymentStatusHistoryOut] = []

    model_config = ConfigDict(from_attributes=True)


# ==================== TRANSFER ====================
class InternalTransferDetails(BaseModel):
    same_institution: bool = True
    same_branch: bool = False
    notes: Optional[str] = None


class ExternalTransferDetails(BaseModel):
    external_payment_account_id: Optional[uuid.UUID] = None
    provider_id: Optional[uuid.UUID] = None
    beneficiary_name: Optional[str] = None
    beneficiary_reference: Optional[str] = None
    provider_reference: Optional[str] = None
    batch_reference: Optional[str] = None


class TransferCreate(BaseModel):
    institution_id: uuid.UUID
    from_account_id: uuid.UUID
    to_account_id: Optional[uuid.UUID] = None
    amount: Decimal = Field(..., gt=0)
    fee_amount: Optional[Decimal] = Field(None, ge=0)
    currency_code: str
    transfer_type_code: str = "INTERNAL"  # INTERNAL or EXTERNAL
    scheduled_for: Optional[datetime] = None
    external_reference: Optional[str] = None
    created_by: Optional[uuid.UUID] = None
    internal_details: Optional[InternalTransferDetails] = None
    external_details: Optional[ExternalTransferDetails] = None
    auto_execute: bool = True


class TransferOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    from_account_id: uuid.UUID
    to_account_id: Optional[uuid.UUID] = None
    amount: Decimal
    fee_amount: Optional[Decimal] = Decimal("0")
    currency_code: str
    transfer_type_code: str
    transfer_type_domain: str
    status_code: str
    status_domain: str
    transaction_id: Optional[uuid.UUID] = None
    counterparty_transaction_id: Optional[uuid.UUID] = None
    scheduled_for: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    failure_reason: Optional[str] = None
    external_reference: Optional[str] = None
    created_by: Optional[uuid.UUID] = None
    approved_by: Optional[uuid.UUID] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class StandingOrderCreate(BaseModel):
    institution_id: uuid.UUID
    from_account_id: uuid.UUID
    to_account_id: uuid.UUID
    amount: Decimal = Field(..., gt=0)
    currency_code: str
    frequency_code: Literal["WEEKLY", "MONTHLY"]
    schedule_day: int = Field(..., ge=0, le=31)
    start_date: date
    end_date: Optional[date] = None
    external_reference: Optional[str] = None
    notes: Optional[str] = None


class StandingOrderExecutionOut(BaseModel):
    id: uuid.UUID
    standing_order_id: uuid.UUID
    scheduled_date: date
    status_code: str
    transfer_id: Optional[uuid.UUID] = None
    debit_transaction_id: Optional[uuid.UUID] = None
    credit_transaction_id: Optional[uuid.UUID] = None
    fee_amount: Decimal
    failure_reason: Optional[str] = None
    attempted_at: datetime
    completed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class StandingOrderOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    from_account_id: uuid.UUID
    to_account_id: uuid.UUID
    amount: Decimal
    currency_code: str
    frequency_code: str
    schedule_day: int
    start_date: date
    end_date: Optional[date] = None
    next_execution_date: date
    status_code: str
    failure_reason: Optional[str] = None
    last_executed_at: Optional[datetime] = None
    execution_count: int
    external_reference: Optional[str] = None
    notes: Optional[str] = None
    created_by: Optional[uuid.UUID] = None
    approved_by: Optional[uuid.UUID] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
