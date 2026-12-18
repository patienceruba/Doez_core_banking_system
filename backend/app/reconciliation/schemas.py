"""
Reconciliation Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, ConfigDict, field_validator


# ─────────────────────────── Rules ──────────────────────────────────────

class ReconciliationRuleCreate(BaseModel):
    institution_id: uuid.UUID
    code: str = Field(..., max_length=30)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    source_code: str
    matching_criteria: Dict[str, Any]
    tolerance_amount: Decimal = Field(Decimal("0"), ge=0)
    tolerance_percent: Decimal = Field(Decimal("0"), ge=0)
    date_tolerance_days: int = Field(3, ge=0)
    auto_match_exact: bool = True
    require_same_direction: bool = True
    priority: int = 100
    is_active: bool = True
    created_by: Optional[uuid.UUID] = None

class ReconciliationRuleUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    matching_criteria: Optional[Dict[str, Any]] = None
    tolerance_amount: Optional[Decimal] = Field(None, ge=0)
    tolerance_percent: Optional[Decimal] = Field(None, ge=0)
    date_tolerance_days: Optional[int] = Field(None, ge=0)
    auto_match_exact: Optional[bool] = None
    require_same_direction: Optional[bool] = None
    priority: Optional[int] = None
    is_active: Optional[bool] = None

class ReconciliationRuleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    code: str
    name: str
    description: Optional[str]
    source_code: str
    matching_criteria: Dict[str, Any]
    tolerance_amount: Decimal
    tolerance_percent: Decimal
    date_tolerance_days: int
    auto_match_exact: bool
    require_same_direction: bool
    priority: int
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Reconciliation Accounts ────────────────────

class ReconciliationAccountCreate(BaseModel):
    institution_id: uuid.UUID
    code: str = Field(..., max_length=30)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    source_code: str
    account_id: Optional[uuid.UUID] = None
    gl_account_id: Optional[uuid.UUID] = None
    external_source: Optional[str] = None
    external_account_ref: Optional[str] = None
    currency_code: str = Field(..., max_length=5)
    default_rule_id: Optional[uuid.UUID] = None
    created_by: Optional[uuid.UUID] = None

class ReconciliationAccountUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    external_source: Optional[str] = None
    external_account_ref: Optional[str] = None
    default_rule_id: Optional[uuid.UUID] = None
    is_active: Optional[bool] = None

class ReconciliationAccountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    code: str
    name: str
    source_code: str
    account_id: Optional[uuid.UUID]
    gl_account_id: Optional[uuid.UUID]
    external_source: Optional[str]
    external_account_ref: Optional[str]
    currency_code: str
    default_rule_id: Optional[uuid.UUID]
    last_reconciled_at: Optional[datetime]
    last_reconciled_balance: Optional[Decimal]
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Batches ────────────────────────────────────

class ReconciliationBatchCreate(BaseModel):
    institution_id: uuid.UUID
    reconciliation_account_id: uuid.UUID
    batch_number: str = Field(..., max_length=30)
    batch_date: date
    period_start: date
    period_end: date
    opening_balance: Decimal = Decimal("0")
    closing_balance: Decimal = Decimal("0")
    notes: Optional[str] = None
    source_file_name: Optional[str] = None
    source_file_hash: Optional[str] = Field(None, max_length=64)

class ReconciliationBatchStatusUpdate(BaseModel):
    status_code: str
    reconciled_by: Optional[uuid.UUID] = None
    notes: Optional[str] = None

    @field_validator("reconciled_by", mode="before")
    @classmethod
    def empty_uuid_to_none(cls, v):
        if v == "" or v is None:
            return None
        return v

class ReconciliationBatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    reconciliation_account_id: uuid.UUID
    batch_number: str
    batch_date: date
    period_start: date
    period_end: date
    opening_balance: Decimal
    closing_balance: Decimal
    total_items: int
    matched_items: int
    unmatched_items: int
    exception_count: int
    matched_amount: Decimal
    unmatched_amount: Decimal
    variance_amount: Decimal
    status_code: str
    started_at: datetime
    completed_at: Optional[datetime]
    reconciled_at: Optional[datetime]
    reconciled_by: Optional[uuid.UUID]
    notes: Optional[str]
    source_file_name: Optional[str]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Items ──────────────────────────────────────

class ReconciliationItemCreate(BaseModel):
    reconciliation_batch_id: Optional[uuid.UUID] = None
    item_source_code: str = Field(..., description="INTERNAL or EXTERNAL")
    source_reference: Optional[str] = None
    source_date: date
    value_date: Optional[date] = None
    transaction_id: Optional[uuid.UUID] = None
    amount: Decimal
    currency_code: str = Field(..., max_length=5)
    description: Optional[str] = None
    raw_payload: Optional[Dict[str, Any]] = None

    @field_validator("reconciliation_batch_id", "transaction_id", mode="before")
    @classmethod
    def empty_uuid_to_none(cls, v):
        if v == "" or v is None:
            return None
        return v

class ReconciliationItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    reconciliation_batch_id: uuid.UUID
    item_source_code: str
    source_reference: Optional[str]
    source_date: date
    value_date: Optional[date]
    transaction_id: Optional[uuid.UUID]
    amount: Decimal
    currency_code: str
    description: Optional[str]
    status_code: str
    matched_at: Optional[datetime]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Matches ────────────────────────────────────

class ReconciliationMatchCreate(BaseModel):
    reconciliation_batch_id: Optional[uuid.UUID] = None
    internal_item_id: uuid.UUID
    external_item_id: uuid.UUID
    match_type_code: str = "EXACT"
    confidence: Decimal = Field(Decimal("1.0"), ge=0, le=1)
    matched_by: Optional[uuid.UUID] = None
    amount_difference: Decimal = Decimal("0")
    notes: Optional[str] = None

    @field_validator("reconciliation_batch_id", "matched_by", mode="before")
    @classmethod
    def empty_uuid_to_none(cls, v):
        if v == "" or v is None:
            return None
        return v

class ReconciliationMatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    reconciliation_batch_id: uuid.UUID
    internal_item_id: uuid.UUID
    external_item_id: uuid.UUID
    match_type_code: str
    confidence: Decimal
    matched_by: Optional[uuid.UUID]
    matched_at: datetime
    amount_difference: Decimal
    notes: Optional[str]


# ─────────────────────────── Exceptions ─────────────────────────────────

class ReconciliationExceptionCreate(BaseModel):
    reconciliation_batch_id: Optional[uuid.UUID] = None
    reconciliation_item_id: Optional[uuid.UUID] = None
    exception_type_code: str
    amount: Optional[Decimal] = None
    currency_code: Optional[str] = Field(None, max_length=5)
    description: Optional[str] = None
    reason: Optional[str] = None

    @field_validator("reconciliation_batch_id", "reconciliation_item_id", mode="before")
    @classmethod
    def empty_uuid_to_none(cls, v):
        if v == "" or v is None:
            return None
        return v

class ExceptionResolveRequest(BaseModel):
    resolved_by: Optional[uuid.UUID] = None
    resolution_notes: str

    @field_validator("resolved_by", mode="before")
    @classmethod
    def empty_uuid_to_none(cls, v):
        if v == "" or v is None:
            return None
        return v

class ReconciliationExceptionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    reconciliation_batch_id: uuid.UUID
    reconciliation_item_id: Optional[uuid.UUID]
    exception_type_code: str
    status_code: str
    amount: Optional[Decimal]
    currency_code: Optional[str]
    description: Optional[str]
    reason: Optional[str]
    resolved_by: Optional[uuid.UUID]
    resolved_at: Optional[datetime]
    resolution_notes: Optional[str]
    adjustment_id: Optional[uuid.UUID]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Adjustments ────────────────────────────────

class ReconciliationAdjustmentCreate(BaseModel):
    reconciliation_exception_id: Optional[uuid.UUID] = None
    reconciliation_batch_id: Optional[uuid.UUID] = None
    adjustment_number: str = Field(..., max_length=30)
    journal_entry_id: Optional[uuid.UUID] = None
    transaction_id: Optional[uuid.UUID] = None
    amount: Decimal
    currency_code: str = Field(..., max_length=5)
    description: str
    reason: Optional[str] = None
    adjusted_by: Optional[uuid.UUID] = None

    @field_validator("reconciliation_batch_id", "reconciliation_exception_id", "journal_entry_id", "transaction_id", "adjusted_by", mode="before")
    @classmethod
    def empty_uuid_to_none(cls, v):
        if v == "" or v is None:
            return None
        return v

class ReconciliationAdjustmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    reconciliation_exception_id: Optional[uuid.UUID]
    reconciliation_batch_id: uuid.UUID
    adjustment_number: str
    journal_entry_id: Optional[uuid.UUID]
    transaction_id: Optional[uuid.UUID]
    amount: Decimal
    currency_code: str
    description: str
    reason: Optional[str]
    status_code: str
    adjusted_by: Optional[uuid.UUID]
    adjusted_at: Optional[datetime]
    posted_at: Optional[datetime]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Suggestions & Discrepancies ────────────────

class ReconciliationSuggestionItem(BaseModel):
    suggestion_id: str
    internal_item: ReconciliationItemOut
    external_item: ReconciliationItemOut
    match_type_code: str
    confidence: float
    amount_difference: Decimal
    date_difference_days: int
    reason: str
    requires_review: bool = False

class ReconciliationDiscrepancyItem(BaseModel):
    discrepancy_id: str
    discrepancy_type: str  # AMOUNT_MISMATCH, MISSING_EXTERNAL, MISSING_INTERNAL, DUPLICATE_ENTRY, DATE_DRIFT, SIGN_INVERSION
    severity: str          # CRITICAL, HIGH, MEDIUM, LOW
    item: Optional[ReconciliationItemOut] = None
    related_item: Optional[ReconciliationItemOut] = None
    reference: Optional[str] = None
    amount_variance: Optional[Decimal] = None
    error_reason: str
    suggestion: str
    status: str = "UNRESOLVED"

class ReconciliationAnalysisReport(BaseModel):
    batch_id: uuid.UUID
    batch_number: str
    status_code: str
    total_items: int
    internal_items_count: int
    external_items_count: int
    matched_count: int
    unmatched_count: int
    suggestions_count: int
    discrepancies_count: int
    opening_balance: Decimal
    closing_balance: Decimal
    total_internal_amount: Decimal
    total_external_amount: Decimal
    net_variance: Decimal
    suggestions: List[ReconciliationSuggestionItem]
    discrepancies: List[ReconciliationDiscrepancyItem]
    internal_items: List[ReconciliationItemOut]
    external_items: List[ReconciliationItemOut]

class PopulateCBSItemsRequest(BaseModel):
    clear_existing_internal: bool = False

class BulkAcceptMatchesRequest(BaseModel):
    matches: List[ReconciliationMatchCreate]

class AutoFlagDiscrepanciesRequest(BaseModel):
    discrepancy_ids: Optional[List[str]] = None
    default_reason: Optional[str] = "Identified discrepancy from reconciliation matching analysis"


# ─────────────────────────── Client Accounts Balance vs Movements Reconciliation ────

class ClientAccountReconciliationItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    account_id: uuid.UUID
    account_number: str
    client_id: Optional[uuid.UUID] = None
    client_name: Optional[str] = None
    client_number: Optional[str] = None
    account_type_code: str
    product_name: Optional[str] = None
    currency_code: str
    branch_name: Optional[str] = None
    status_code: str
    actual_ledger_balance: Decimal = Decimal("0")
    actual_available_balance: Decimal = Decimal("0")
    actual_blocked_amount: Decimal = Decimal("0")
    opening_balance: Decimal = Decimal("0")
    total_tx_credits: Decimal = Decimal("0")
    total_tx_debits: Decimal = Decimal("0")
    calculated_tx_balance: Decimal = Decimal("0")
    tx_count: int = 0
    tx_variance: Decimal = Decimal("0")
    total_gl_credits: Decimal = Decimal("0")
    total_gl_debits: Decimal = Decimal("0")
    calculated_gl_balance: Decimal = Decimal("0")
    gl_lines_count: int = 0
    gl_variance: Decimal = Decimal("0")
    loan_disbursement_count: int = 0
    loan_disbursement_amount: Decimal = Decimal("0")
    loan_disbursement_fee_count: int = 0
    loan_disbursement_fee_amount: Decimal = Decimal("0")
    loan_repayment_count: int = 0
    loan_repayment_amount: Decimal = Decimal("0")
    loan_reconciliation_issue_count: int = 0
    loan_reconciliation_variance: Decimal = Decimal("0")
    loan_reconciliation_status: str = "BALANCED"
    reconciliation_status: str = "BALANCED"  # BALANCED or DISCREPANCY
    last_activity_date: Optional[date] = None

class ClientAccountReconciliationSummary(BaseModel):
    total_accounts_audited: int = 0
    balanced_accounts_count: int = 0
    discrepant_accounts_count: int = 0
    balanced_percentage: float = 100.0
    total_actual_balance: Decimal = Decimal("0")
    total_calculated_balance: Decimal = Decimal("0")
    total_net_variance: Decimal = Decimal("0")
    items: List[ClientAccountReconciliationItem] = []

class ClientAccountMovementDetail(BaseModel):
    account: ClientAccountReconciliationItem
    transactions: List[Dict[str, Any]] = []
    journal_entries: List[Dict[str, Any]] = []

class ClientAccountBalanceSyncRequest(BaseModel):
    reason: Optional[str] = None
    target_balance_type: str = "MOVEMENTS_BALANCE"

class BulkClientAccountSyncRequest(BaseModel):
    account_ids: List[uuid.UUID]
    reason: Optional[str] = "Batch supervisory audit re-synchronization"

class BulkClientAccountSyncResult(BaseModel):
    total_processed: int
    synchronized_count: int
    failed_count: int
    items: List[ClientAccountReconciliationItem] = []


