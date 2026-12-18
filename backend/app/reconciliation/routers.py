"""
Reconciliation Module — FastAPI Routers
"""
from __future__ import annotations
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, Query, status, Response
from app.auth.core import get_current_active_user
from sqlalchemy.orm import Session

from app.database import get_db
from app.reconciliation import services
from app.reconciliation.schemas import (
    ReconciliationRuleCreate, ReconciliationRuleUpdate, ReconciliationRuleOut,
    ReconciliationAccountCreate, ReconciliationAccountUpdate, ReconciliationAccountOut,
    ReconciliationBatchCreate, ReconciliationBatchStatusUpdate, ReconciliationBatchOut,
    ReconciliationItemCreate, ReconciliationItemOut,
    ReconciliationMatchCreate, ReconciliationMatchOut,
    ReconciliationExceptionCreate, ExceptionResolveRequest, ReconciliationExceptionOut,
    ReconciliationAdjustmentCreate, ReconciliationAdjustmentOut,
    ReconciliationAnalysisReport, PopulateCBSItemsRequest,
    BulkAcceptMatchesRequest, AutoFlagDiscrepanciesRequest,
    ClientAccountReconciliationItem, ClientAccountReconciliationSummary,
    ClientAccountMovementDetail, ClientAccountBalanceSyncRequest,
    BulkClientAccountSyncRequest, BulkClientAccountSyncResult,
)

router = APIRouter(prefix="/reconciliation", tags=["Reconciliation"], dependencies=[Depends(get_current_active_user)])


# ─────────────────────────── Rules ──────────────────────────────────────

@router.post("/rules", response_model=ReconciliationRuleOut, status_code=status.HTTP_201_CREATED,
             summary="Create a matching rule")
def create_rule(payload: ReconciliationRuleCreate, db: Session = Depends(get_db)):
    return services.create_rule(db, payload)


@router.get("/rules", response_model=List[ReconciliationRuleOut], summary="List reconciliation rules")
def list_rules(
    institution_id: Optional[uuid.UUID] = Query(None),
    active_only: bool = Query(False),
    db: Session = Depends(get_db),
):
    return services.list_rules(db, institution_id, active_only)


@router.get("/rules/{rule_id}", response_model=ReconciliationRuleOut, summary="Get a rule by ID")
def get_rule(rule_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_rule(db, rule_id)


@router.patch("/rules/{rule_id}", response_model=ReconciliationRuleOut, summary="Update a rule")
def update_rule(rule_id: uuid.UUID, payload: ReconciliationRuleUpdate, db: Session = Depends(get_db)):
    return services.update_rule(db, rule_id, payload)


@router.delete("/rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a rule")
def delete_rule(rule_id: uuid.UUID, db: Session = Depends(get_db)):
    services.delete_rule(db, rule_id)


# ─────────────────────────── Reconciliation Accounts ────────────────────

@router.post("/accounts", response_model=ReconciliationAccountOut, status_code=status.HTTP_201_CREATED,
             summary="Register a reconciliation account (internal ↔ external pairing)")
def create_account(payload: ReconciliationAccountCreate, db: Session = Depends(get_db)):
    return services.create_recon_account(db, payload)


@router.get("/accounts", response_model=List[ReconciliationAccountOut], summary="List reconciliation accounts")
def list_accounts(
    institution_id: Optional[uuid.UUID] = Query(None),
    active_only: bool = Query(False),
    db: Session = Depends(get_db),
):
    return services.list_recon_accounts(db, institution_id, active_only)


@router.get("/accounts/{account_id}", response_model=ReconciliationAccountOut, summary="Get an account by ID")
def get_account(account_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_recon_account(db, account_id)


@router.patch("/accounts/{account_id}", response_model=ReconciliationAccountOut, summary="Update an account")
def update_account(account_id: uuid.UUID, payload: ReconciliationAccountUpdate, db: Session = Depends(get_db)):
    return services.update_recon_account(db, account_id, payload)


@router.delete("/accounts/{account_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete an account")
def delete_account(account_id: uuid.UUID, db: Session = Depends(get_db)):
    services.delete_recon_account(db, account_id)


# ─────────────────────────── Batches ────────────────────────────────────

@router.post("/batches", response_model=ReconciliationBatchOut, status_code=status.HTTP_201_CREATED,
             summary="Start a new reconciliation batch")
def create_batch(payload: ReconciliationBatchCreate, db: Session = Depends(get_db)):
    return services.create_batch(db, payload)


@router.get("/batches", response_model=List[ReconciliationBatchOut], summary="List reconciliation batches")
def list_batches(
    institution_id: Optional[uuid.UUID] = Query(None),
    recon_account_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None, description="DRAFT|IMPORTING|MATCHING|COMPLETED|APPROVED|REJECTED"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return services.list_batches(db, institution_id, recon_account_id, status_code, limit, offset)


@router.get("/batches/{batch_id}", response_model=ReconciliationBatchOut, summary="Get batch summary")
def get_batch(batch_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_batch(db, batch_id)


@router.patch("/batches/{batch_id}/status", response_model=ReconciliationBatchOut,
              summary="Advance batch status (e.g. IMPORTING → MATCHING → COMPLETED)")
def update_batch_status(
    batch_id: uuid.UUID,
    payload: ReconciliationBatchStatusUpdate,
    db: Session = Depends(get_db),
):
    return services.update_batch_status(db, batch_id, payload)


@router.delete("/batches/{batch_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a batch")
def delete_batch(batch_id: uuid.UUID, db: Session = Depends(get_db)):
    services.delete_batch(db, batch_id)


# ─────────────────────────── Non-Destructive Intelligence & Analysis ────

@router.post("/batches/{batch_id}/populate-cbs-items", response_model=List[ReconciliationItemOut],
             summary="Auto-populate internal CBS ledger records for this batch period")
def populate_cbs_items(
    batch_id: uuid.UUID,
    payload: PopulateCBSItemsRequest = PopulateCBSItemsRequest(),
    db: Session = Depends(get_db),
):
    return services.populate_cbs_items_for_batch(db, batch_id, payload.clear_existing_internal)


@router.get("/batches/{batch_id}/analysis", response_model=ReconciliationAnalysisReport,
            summary="Analyze batch: produce suggestions and highlight discrepancies without modifying records")
def get_batch_analysis(batch_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.analyze_batch_for_suggestions_and_discrepancies(db, batch_id)


@router.post("/batches/{batch_id}/matches/bulk-accept", response_model=List[ReconciliationMatchOut],
             summary="Accept suggested matches and create match records")
def bulk_accept_matches(
    batch_id: uuid.UUID,
    payload: BulkAcceptMatchesRequest,
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    user_id = getattr(current_user, "id", None)
    return services.bulk_accept_matches(db, batch_id, payload.matches, user_id)


@router.post("/batches/{batch_id}/exceptions/flag-discrepancies", response_model=List[ReconciliationExceptionOut],
             summary="Flag identified discrepancies as formal reconciliation exceptions")
def flag_discrepancies(
    batch_id: uuid.UUID,
    payload: AutoFlagDiscrepanciesRequest = AutoFlagDiscrepanciesRequest(),
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    user_id = getattr(current_user, "id", None)
    return services.auto_flag_discrepancies_as_exceptions(db, batch_id, payload.discrepancy_ids, payload.default_reason, user_id)


# ─────────────────────────── Items ──────────────────────────────────────

@router.post("/batches/{batch_id}/items", response_model=ReconciliationItemOut,
             status_code=status.HTTP_201_CREATED, summary="Add a single statement line to a batch")
def add_item(batch_id: uuid.UUID, payload: ReconciliationItemCreate, db: Session = Depends(get_db)):
    payload.reconciliation_batch_id = batch_id
    return services.add_item(db, payload)


@router.post("/batches/{batch_id}/items/bulk", response_model=List[ReconciliationItemOut],
             status_code=status.HTTP_201_CREATED, summary="Bulk import statement lines")
def bulk_add_items(batch_id: uuid.UUID, items: List[ReconciliationItemCreate], db: Session = Depends(get_db)):
    for i in items:
        i.reconciliation_batch_id = batch_id
    return services.bulk_add_items(db, items)


@router.get("/batches/{batch_id}/items", response_model=List[ReconciliationItemOut],
            summary="List items in a batch")
def list_items(
    batch_id: uuid.UUID,
    item_source_code: Optional[str] = Query(None, description="INTERNAL or EXTERNAL"),
    status_code: Optional[str] = Query(None, description="UNMATCHED|MATCHED|DISPUTED"),
    db: Session = Depends(get_db),
):
    return services.list_items(db, batch_id, item_source_code, status_code)


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a reconciliation item")
def delete_item(item_id: uuid.UUID, db: Session = Depends(get_db)):
    services.delete_item(db, item_id)


# ─────────────────────────── Matches ────────────────────────────────────

@router.post("/batches/{batch_id}/matches", response_model=ReconciliationMatchOut,
             status_code=status.HTTP_201_CREATED, summary="Match an internal item to an external item")
def create_match(batch_id: uuid.UUID, payload: ReconciliationMatchCreate, db: Session = Depends(get_db)):
    payload.reconciliation_batch_id = batch_id
    return services.create_match(db, payload)


@router.get("/batches/{batch_id}/matches", response_model=List[ReconciliationMatchOut],
            summary="List all matches in a batch")
def list_matches(batch_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.list_matches(db, batch_id)


@router.delete("/matches/{match_id}", status_code=status.HTTP_204_NO_CONTENT,
               summary="Revert a match (restores both items to UNMATCHED)")
def unmatch(match_id: uuid.UUID, db: Session = Depends(get_db)):
    services.unmatch(db, match_id)


# ─────────────────────────── Exceptions ─────────────────────────────────

@router.post("/batches/{batch_id}/exceptions", response_model=ReconciliationExceptionOut,
             status_code=status.HTTP_201_CREATED, summary="Flag a reconciliation exception")
def flag_exception(batch_id: uuid.UUID, payload: ReconciliationExceptionCreate, db: Session = Depends(get_db)):
    payload.reconciliation_batch_id = batch_id
    return services.flag_exception(db, payload)


@router.get("/batches/{batch_id}/exceptions", response_model=List[ReconciliationExceptionOut],
            summary="List exceptions in a batch")
def list_exceptions(
    batch_id: uuid.UUID,
    status_code: Optional[str] = Query(None, description="OPEN|RESOLVED|WAIVED"),
    db: Session = Depends(get_db),
):
    return services.list_exceptions(db, batch_id, status_code)


@router.post("/exceptions/{exception_id}/resolve", response_model=ReconciliationExceptionOut,
             summary="Resolve an exception")
def resolve_exception(
    exception_id: uuid.UUID,
    payload: ExceptionResolveRequest,
    db: Session = Depends(get_db),
):
    return services.resolve_exception(db, exception_id, payload)


# ─────────────────────────── Adjustments ────────────────────────────────

@router.post("/batches/{batch_id}/adjustments", response_model=ReconciliationAdjustmentOut,
             status_code=status.HTTP_201_CREATED, summary="Create a corrective adjustment")
def create_adjustment(batch_id: uuid.UUID, payload: ReconciliationAdjustmentCreate, db: Session = Depends(get_db)):
    payload.reconciliation_batch_id = batch_id
    return services.create_adjustment(db, payload)


@router.get("/batches/{batch_id}/adjustments", response_model=List[ReconciliationAdjustmentOut],
            summary="List adjustments in a batch")
def list_adjustments(batch_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.list_adjustments(db, batch_id)


@router.post("/adjustments/{adjustment_id}/post", response_model=ReconciliationAdjustmentOut,
             summary="Post an adjustment (DRAFT → POSTED, auto-resolves linked exception)")
def post_adjustment(adjustment_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.post_adjustment(db, adjustment_id)


# ─────────────────────────── Client Accounts Balance vs Movements ────────

@router.get("/client-accounts", response_model=ClientAccountReconciliationSummary,
            summary="Client accounts balance vs movements audit reconciliation")
def get_client_accounts_reconciliation(
    institution_id: Optional[uuid.UUID] = Query(None),
    account_type_code: Optional[str] = Query(None),
    status_code: Optional[str] = Query(None),
    discrepancy_only: bool = Query(False),
    search: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    target_inst = institution_id or current_user.institution_id
    return services.get_client_accounts_reconciliation(
        db, target_inst, account_type_code, status_code, discrepancy_only, search, limit, offset
    )


@router.get("/client-accounts/export", summary="Export client accounts reconciliation audit report as CSV")
def export_client_accounts_reconciliation(
    institution_id: Optional[uuid.UUID] = Query(None),
    account_type_code: Optional[str] = Query(None),
    status_code: Optional[str] = Query(None),
    discrepancy_only: bool = Query(False),
    search: Optional[str] = Query(None),
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    target_inst = institution_id or current_user.institution_id
    csv_data = services.export_client_accounts_reconciliation_csv(
        db, target_inst, account_type_code, status_code, discrepancy_only, search
    )
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=client_accounts_audit_{target_inst}.csv"}
    )


@router.post("/client-accounts/bulk-reconcile", response_model=BulkClientAccountSyncResult,
             summary="Batch reconcile and sync multiple client account balances to their movements audit trail")
def bulk_sync_client_accounts(
    payload: BulkClientAccountSyncRequest,
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.bulk_sync_client_account_balances(db, payload, current_user)


@router.get("/client-accounts/{account_id}/movements", response_model=ClientAccountMovementDetail,
            summary="Get full transaction & journal entry movements comparison for a client account")
def get_client_account_movements(
    account_id: uuid.UUID,
    db: Session = Depends(get_db),
):
    return services.get_client_account_movements_detail(db, account_id)


@router.post("/client-accounts/{account_id}/reconcile", response_model=ClientAccountReconciliationItem,
             summary="Reconcile and sync account balance to movements audit trail")
def sync_client_account_balance(
    account_id: uuid.UUID,
    payload: ClientAccountBalanceSyncRequest = ClientAccountBalanceSyncRequest(),
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.sync_client_account_balance(db, account_id, payload, current_user)
