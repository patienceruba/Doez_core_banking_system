from datetime import datetime
from decimal import Decimal
from typing import Optional, List
from uuid import UUID
from pydantic import BaseModel, Field


class MoMoPushRequest(BaseModel):
    amount: Decimal = Field(..., gt=0, description="Amount in RWF to collect via Push")
    phone_number: str = Field(..., min_length=4, max_length=35, description="Payer mobile phone number or CBS account number")
    cbs_account_number: Optional[str] = Field(None, description="Optional CBS Account Number to credit upon successful push")
    payer_message: Optional[str] = Field("Deposit to CBS Account", max_length=100)
    payee_note: Optional[str] = Field("CBS MoMo Inward Deposit", max_length=100)


class MoMoPullRequest(BaseModel):
    amount: Decimal = Field(..., gt=0, description="Amount in RWF to disburse via Pull")
    phone_number: str = Field(..., min_length=4, max_length=35, description="Destination phone number or CBS account number to receive funds")
    cbs_account_number: Optional[str] = Field(None, description="Optional CBS Source Account Number to debit")
    payee_note: Optional[str] = Field("CBS MoMo Outward Withdrawal", max_length=100)


class MoMoTransactionOut(BaseModel):
    id: UUID
    reference_id: UUID
    external_id: Optional[str] = None
    financial_transaction_id: Optional[str] = None
    direction: str
    amount: Decimal
    currency: str
    phone_number: str
    cbs_account_number: Optional[str] = None
    cbs_synced: bool = False
    cbs_transaction_id: Optional[str] = None
    payer_message: Optional[str] = None
    payee_note: Optional[str] = None
    status: str
    failure_reason: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class MoMoBalanceOut(BaseModel):
    available_balance: Decimal
    currency: str
    wallet_count: int
    service_status: str


class CbsLookupResponse(BaseModel):
    found: bool
    message: Optional[str] = None
    client_id: Optional[str] = None
    client_name: Optional[str] = None
    phone_number: Optional[str] = None
    email: Optional[str] = None
    national_identity: Optional[str] = None
    photo_url: Optional[str] = None
    is_mobile_app_enabled: Optional[bool] = True
    account_id: Optional[str] = None
    account_number: Optional[str] = None
    product_name: Optional[str] = None
    available_balance: Optional[float] = None
    ledger_balance: Optional[float] = None
    currency: Optional[str] = "RWF"
    status: Optional[str] = None


class CbsStatusResponse(BaseModel):
    cbs_connected: bool
    institution_name: Optional[str] = "DOEZ Core Banking"
    total_accounts: Optional[int] = 0
    total_clients: Optional[int] = 0
    total_cbs_deposits: Optional[float] = 0.0
    latency_ms: Optional[int] = 12
    error: Optional[str] = None


class MoMoWebhookPayload(BaseModel):
    financialTransactionId: Optional[str] = None
    externalId: Optional[str] = None
    amount: Optional[str] = None
    currency: Optional[str] = None
    payer: Optional[dict] = None
    payee: Optional[dict] = None
    status: Optional[str] = None
    reason: Optional[dict] = None


class ClientAccountSummary(BaseModel):
    account_id: str
    account_number: str
    product_name: str
    available_balance: float
    ledger_balance: float
    currency: str = "RWF"
    status: str = "ACTIVE"


class ClientLoginRequest(BaseModel):
    phone_number: str = Field(..., min_length=4, max_length=35, description="Client mobile phone number, CBS Account Number, or National ID")
    pin: str = Field(..., min_length=4, max_length=6, description="4 or 6-digit access PIN")


class ClientUpdatePhoneRequest(BaseModel):
    identifier: str = Field(..., min_length=4, max_length=35, description="CBS Account Number, National ID, or current phone")
    new_phone: str = Field(..., min_length=8, max_length=20, description="New real mobile phone number to link to CBS account")


class ClientLoginResponse(BaseModel):
    success: bool
    message: str
    token: Optional[str] = None
    client_id: Optional[str] = None
    client_name: Optional[str] = None
    phone_number: Optional[str] = None
    email: Optional[str] = None
    national_identity: Optional[str] = None
    photo_url: Optional[str] = None
    is_mobile_app_enabled: Optional[bool] = True
    primary_account: Optional[ClientAccountSummary] = None
    accounts: List[ClientAccountSummary] = []


class ClientPinChangeRequest(BaseModel):
    phone_number: str = Field(..., min_length=9, max_length=15)
    current_pin: str = Field(..., min_length=4, max_length=6)
    new_pin: str = Field(..., min_length=4, max_length=6)


class ClientOtpRequest(BaseModel):
    identifier: str = Field(..., min_length=4, max_length=50, description="Phone, Account Number, or National ID")
    purpose: Optional[str] = "Mobile App Login"


class ClientOtpResponse(BaseModel):
    success: bool
    message: str
    masked_email: Optional[str] = None
    expires_in_seconds: Optional[int] = 300


class ClientOtpVerifyRequest(BaseModel):
    identifier: str = Field(..., min_length=4, max_length=50)
    otp_code: str = Field(..., min_length=4, max_length=10)



