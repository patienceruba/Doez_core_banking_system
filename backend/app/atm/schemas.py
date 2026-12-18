from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, Field


class AtmTerminalCreate(BaseModel):
    terminal_code: str = Field(..., min_length=2, max_length=40)
    terminal_name: str = Field(..., min_length=2, max_length=150)
    location: str = Field(..., min_length=2, max_length=255)
    branch_id: Optional[uuid.UUID] = None
    currency: str = Field(default="USD", max_length=10)
    cash_gl_account_code: str = Field(default="1013", max_length=30)
    initial_cash_balance: Decimal = Field(default=Decimal("0"), ge=0)
    max_capacity: Decimal = Field(default=Decimal("100000"), gt=0)
    low_cash_threshold: Decimal = Field(default=Decimal("10000"), ge=0)


class AtmTerminalStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(ONLINE|OFFLINE|MAINTENANCE|OUT_OF_CASH)$")


class AtmCashReplenishRequest(BaseModel):
    operation_type: str = Field(..., pattern="^(LOAD|UNLOAD)$")
    amount: Decimal = Field(..., gt=0)
    notes: Optional[str] = Field(default=None, max_length=255)


class AtmTerminalOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    terminal_code: str
    terminal_name: str
    location: str
    currency: str
    cash_gl_account_code: str
    cash_balance: Decimal
    max_capacity: Decimal
    low_cash_threshold: Decimal
    status: str
    last_heartbeat_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class AtmReplenishmentOut(BaseModel):
    id: uuid.UUID
    terminal_id: uuid.UUID
    operation_type: str
    amount: Decimal
    balance_before: Decimal
    balance_after: Decimal
    reference: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class AtmCardCreate(BaseModel):
    account_id: uuid.UUID
    card_holder_name: str = Field(..., min_length=2, max_length=150)
    card_type: str = Field(default="DEBIT", pattern="^(DEBIT|PREPAID)$")
    daily_withdrawal_limit: Decimal = Field(default=Decimal("1000"), gt=0)
    waive_fee: bool = False


class AtmCardStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(ACTIVE|BLOCKED|EXPIRED|CANCELLED)$")


class AtmCardOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    account_id: uuid.UUID
    account_number: str
    card_number_masked: str
    card_holder_name: str
    card_type: str
    daily_withdrawal_limit: Decimal
    fee_amount: Decimal = Decimal("0")
    fee_waived: bool = False
    status: str
    issued_at: datetime
    expires_at: Optional[date] = None

    class Config:
        from_attributes = True


class AtmTransactionCreate(BaseModel):
    terminal_id: uuid.UUID
    card_id: Optional[uuid.UUID] = None
    account_id: Optional[uuid.UUID] = None
    transaction_type: str = Field(..., pattern="^(WITHDRAWAL|DEPOSIT|BALANCE_INQUIRY)$")
    amount: Decimal = Field(default=Decimal("0"), ge=0)


class AtmTransactionOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    terminal_id: uuid.UUID
    card_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    transaction_type: str
    amount: Decimal
    currency: str
    fee_amount: Decimal
    status: str
    decline_reason: Optional[str] = None
    reference_number: str
    created_at: datetime

    class Config:
        from_attributes = True


class AtmSummaryOut(BaseModel):
    total_terminals: int
    online_terminals: int
    offline_or_maintenance: int
    low_cash_terminals: int
    total_cash_in_atms: Decimal
    total_cards: int
    active_cards: int
    blocked_cards: int
    total_transactions: int
    total_withdrawal_volume: Decimal
