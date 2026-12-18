import uuid
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel, ConfigDict, Field


class TransactionReferenceBase(BaseModel):
    reference_type_code: str
    reference_value: str


class TransactionReferenceCreate(TransactionReferenceBase):
    pass


class TransactionReferenceOut(TransactionReferenceBase):
    id: uuid.UUID
    transaction_id: uuid.UUID
    reference_type_domain: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TransactionFeeBase(BaseModel):
    fee_type_id: uuid.UUID
    fee_code: str
    fee_name: str
    amount: Decimal = Field(..., ge=0)
    currency_code: str


class TransactionFeeCreate(TransactionFeeBase):
    pass


class TransactionFeeOut(TransactionFeeBase):
    id: uuid.UUID
    transaction_id: uuid.UUID
    is_reversed: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TransactionApprovalBase(BaseModel):
    approver_id: uuid.UUID
    status_code: str
    step_order: int = Field(1, ge=1)
    comments: Optional[str] = None


class TransactionApprovalCreate(TransactionApprovalBase):
    pass


class TransactionApprovalOut(TransactionApprovalBase):
    id: uuid.UUID
    transaction_id: uuid.UUID
    status_domain: str
    acted_at: Optional[datetime] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TransactionCreate(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    transaction_type_code: str
    channel_code: str = "BRANCH"
    direction_code: str  # DEBIT or CREDIT
    amount: Decimal = Field(..., gt=0)
    currency_code: str
    narrative: Optional[str] = None
    description: Optional[str] = None
    value_date: Optional[date] = None
    external_reference: Optional[str] = None
    created_by: Optional[uuid.UUID] = None
    auto_post: bool = True
    references: Optional[List[TransactionReferenceCreate]] = None
    fees: Optional[List[TransactionFeeCreate]] = None


class DepositRequest(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    amount: Decimal = Field(..., gt=0)
    currency_code: str
    channel_code: str = "TELLER"
    narrative: Optional[str] = "Cash Deposit"
    external_reference: Optional[str] = None
    created_by: Optional[uuid.UUID] = None
    fees: Optional[List[TransactionFeeCreate]] = None
    fee_amount: Optional[Decimal] = None


class WithdrawalRequest(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    amount: Decimal = Field(..., gt=0)
    currency_code: str
    channel_code: str = "TELLER"
    narrative: Optional[str] = "Cash Withdrawal"
    external_reference: Optional[str] = None
    created_by: Optional[uuid.UUID] = None
    fees: Optional[List[TransactionFeeCreate]] = None
    fee_amount: Optional[Decimal] = None


class TransferRequest(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    source_account_id: uuid.UUID
    destination_account_id: uuid.UUID
    amount: Decimal = Field(..., gt=0)
    currency_code: str
    channel_code: str = "INTERNAL_TRANSFER"
    narrative: Optional[str] = "Account-to-Account Transfer"
    external_reference: Optional[str] = None
    created_by: Optional[uuid.UUID] = None
    fees: Optional[List[TransactionFeeCreate]] = None
    fee_amount: Optional[Decimal] = None


class TransferOut(BaseModel):
    transfer_reference: str
    debit_transaction_id: uuid.UUID
    credit_transaction_id: uuid.UUID
    source_account_id: uuid.UUID
    destination_account_id: uuid.UUID
    amount: Decimal
    currency_code: str
    status: str
    created_at: datetime


class TransactionReversalCreate(BaseModel):
    reason: str
    reversed_by: uuid.UUID


class TransactionReversalOut(BaseModel):
    id: uuid.UUID
    original_transaction_id: uuid.UUID
    reversal_transaction_id: uuid.UUID
    reason: str
    reversed_by: uuid.UUID
    reversed_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TransactionOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    transaction_type_code: str
    channel_code: str
    status_code: str
    direction_code: str
    amount: Decimal
    currency_code: str
    narrative: Optional[str] = None
    description: Optional[str] = None
    value_date: date
    posted_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    created_by: Optional[uuid.UUID] = None
    approved_by: Optional[uuid.UUID] = None
    external_reference: Optional[str] = None
    references: List[TransactionReferenceOut] = []
    fees: List[TransactionFeeOut] = []
    approvals: List[TransactionApprovalOut] = []

    model_config = ConfigDict(from_attributes=True)
