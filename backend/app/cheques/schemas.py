from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional
from pydantic import BaseModel, Field


class ChequeBookRequestCreate(BaseModel):
    account_id: uuid.UUID
    requested_pages: int = Field(default=25, ge=5, le=200)
    branch_id: Optional[uuid.UUID] = None
    notes: Optional[str] = Field(default=None, max_length=255)
    waive_fee: bool = False


class ChequeBookRequestOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    account_number: str
    currency: str
    request_number: str
    requested_pages: int
    fee_amount: Decimal = Decimal("0")
    fee_waived: bool = False
    status: str
    notes: Optional[str] = None
    requested_at: datetime
    registered_at: Optional[datetime] = None
    issued_at: Optional[datetime] = None
    cheque_book_id: Optional[uuid.UUID] = None

    class Config:
        from_attributes = True


class ChequeBookRegister(BaseModel):
    request_id: Optional[uuid.UUID] = None
    account_id: Optional[uuid.UUID] = None
    start_leaf_number: int = Field(..., ge=1)
    end_leaf_number: int = Field(..., ge=1)
    book_number: Optional[str] = Field(default=None, max_length=40)
    branch_id: Optional[uuid.UUID] = None


class ChequeBookIssue(BaseModel):
    collected_by: Optional[str] = Field(default=None, max_length=120)


class ChequeBookCreate(BaseModel):
    account_id: uuid.UUID
    total_leaves: int = Field(default=25, ge=5, le=200)
    start_leaf_number: Optional[int] = Field(default=None, ge=1)
    branch_id: Optional[uuid.UUID] = None


class ChequeBookOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    account_id: uuid.UUID
    account_number: str
    request_id: Optional[uuid.UUID] = None
    book_number: str
    start_leaf_number: int
    end_leaf_number: int
    total_leaves: int
    leaves_used: int
    currency: str
    status: str
    registered_at: Optional[datetime] = None
    issued_at: Optional[datetime] = None
    collected_by: Optional[str] = None

    class Config:
        from_attributes = True


class ChequeLeafPresent(BaseModel):
    cheque_leaf_id: Optional[uuid.UUID] = None
    account_id: Optional[uuid.UUID] = None
    leaf_number: Optional[str] = None
    payee_name: str = Field(..., min_length=1, max_length=200)
    amount: Decimal = Field(..., gt=0)
    clearing_type: str = Field(default="INWARD", pattern="^(INWARD|OUTWARD|INTERNAL)$")
    issue_date: Optional[date] = None
    reference_number: Optional[str] = None


class ChequeLeafEncash(BaseModel):
    cheque_leaf_id: Optional[uuid.UUID] = None
    account_id: Optional[uuid.UUID] = None
    leaf_number: Optional[str] = None
    payee_name: str = Field(default="Counter Cash / Self", min_length=1, max_length=200)
    amount: Decimal = Field(..., gt=0)
    reference_number: Optional[str] = Field(default=None, max_length=80)


class ChequeLeafBounce(BaseModel):
    bounce_reason_code: str = Field(default="INSUFFICIENT_FUNDS", max_length=60)
    bounce_reason: Optional[str] = Field(default=None, max_length=255)


class ChequeStopPaymentCreate(BaseModel):
    account_id: uuid.UUID
    leaf_number: str = Field(..., min_length=1, max_length=30)
    reason: str = Field(..., min_length=2, max_length=255)


class ChequeLeafOut(BaseModel):
    id: uuid.UUID
    cheque_book_id: uuid.UUID
    institution_id: uuid.UUID
    account_id: uuid.UUID
    leaf_number: str
    status: str
    payee_name: Optional[str] = None
    amount: Optional[Decimal] = None
    currency: Optional[str] = None
    issue_date: Optional[date] = None
    presented_date: Optional[datetime] = None
    cleared_date: Optional[datetime] = None
    bounce_reason_code: Optional[str] = None
    bounce_reason: Optional[str] = None
    stop_reason: Optional[str] = None
    clearing_type: Optional[str] = None
    reference_number: Optional[str] = None

    class Config:
        from_attributes = True


class ChequeStopPaymentOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    account_id: uuid.UUID
    cheque_book_id: Optional[uuid.UUID] = None
    leaf_number: str
    reason: str
    status: str
    requested_at: datetime
    released_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class ChequeSummaryOut(BaseModel):
    pending_requests: int = 0
    registered_books: int = 0
    total_books: int
    active_books: int
    total_leaves: int
    unused_leaves: int
    presented_leaves: int
    cleared_leaves: int
    bounced_leaves: int
    stopped_leaves: int
    total_cleared_amount: Decimal


class ChequeReportOut(BaseModel):
    from_date: Optional[date] = None
    to_date: Optional[date] = None
    total_requests: int
    total_registered_books: int
    total_issued_books: int
    total_leaves_issued: int
    unused_leaves: int
    presented_leaves: int
    cleared_leaves: int
    bounced_leaves: int
    stopped_leaves: int
    total_presented_amount: Decimal
    total_cleared_amount: Decimal
    total_bounced_amount: Decimal
    books: List[ChequeBookOut]
    leaves: List[ChequeLeafOut]
