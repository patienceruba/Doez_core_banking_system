"""
Teller / Cash Management Module â€” FastAPI Routers
"""
from __future__ import annotations
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, Query, Body, status, HTTPException
from app.auth.core import get_current_active_user, get_current_financial_user
from sqlalchemy.orm import Session

from app.database import get_atomic_repayment_db, get_db
from app.institution.models import User
from app.teller import services
from app.teller.schemas import (
    CashDenominationCreate, CashDenominationOut,
    TellerVaultCreate, TellerVaultUpdate, TellerVaultOut,
    TellerDrawerCreate, TellerDrawerUpdate, TellerDrawerOut,
    TellerDrawerSetPinRequest, TellerDrawerVerifyPinRequest,
    MyTillResponse,
    TellerSessionOpen, TellerSessionCloseRequest, TellerSessionApproveRequest, TellerSessionRejectRequest,
    TellerSessionReviewRequest, TellerSessionOut,
    TellerTransactionCreate, TellerTransactionReverseRequest, TellerTransactionOut,
    TellerTransactionRequestReversal, TellerTransactionApproveReversal, TellerTransactionRejectReversal,
    TellerDenominationCountCreate, TellerDenominationCountOut,
    VaultTransferCreate, VaultTransferApproveRequest, VaultTransferRejectRequest, VaultTransferExecuteRequest, VaultTransferOut,
)

router = APIRouter(prefix="/teller", tags=["Teller & Cash Management"], dependencies=[Depends(get_current_active_user)])


@router.get("/my-till", response_model=MyTillResponse, summary="Get current logged-in teller drawer and live balance")
def get_my_till(
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    inst_id = current_user.employee.institution_id if getattr(current_user, "employee", None) else None
    return services.get_my_till(db, current_user.id, inst_id)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Denominations â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post("/denominations", response_model=CashDenominationOut,
             status_code=status.HTTP_201_CREATED, summary="Register a cash denomination")
def create_denomination(payload: CashDenominationCreate, db: Session = Depends(get_db)):
    return services.create_denomination(db, payload)


@router.get("/denominations", response_model=List[CashDenominationOut],
            summary="List denominations by currency")
def list_denominations(
    currency_code: Optional[str] = Query(None),
    active_only: bool = Query(True),
    db: Session = Depends(get_db),
):
    return services.list_denominations(db, currency_code, active_only)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Vaults â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post("/vaults", response_model=TellerVaultOut,
             status_code=status.HTTP_201_CREATED, summary="Create a branch vault")
def create_vault(payload: TellerVaultCreate, db: Session = Depends(get_db)):
    return services.create_vault(db, payload)


@router.get("/vaults", response_model=List[TellerVaultOut], summary="List vaults")
def list_vaults(
    institution_id: Optional[uuid.UUID] = Query(None),
    branch_id: Optional[uuid.UUID] = Query(None),
    active_only: bool = Query(True),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.list_vaults(db, institution_id, branch_id, active_only, current_user=current_user)


@router.get("/vaults/{vault_id}", response_model=TellerVaultOut, summary="Get vault details")
def get_vault(vault_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_vault(db, vault_id)


@router.patch("/vaults/{vault_id}", response_model=TellerVaultOut, summary="Update vault settings")
def update_vault(vault_id: uuid.UUID, payload: TellerVaultUpdate, db: Session = Depends(get_db)):
    return services.update_vault(db, vault_id, payload)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Drawers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post("/drawers", response_model=TellerDrawerOut,
             status_code=status.HTTP_201_CREATED, summary="Create a teller drawer")
def create_drawer(payload: TellerDrawerCreate, db: Session = Depends(get_db)):
    return services.create_drawer(db, payload)


@router.get("/drawers", response_model=List[TellerDrawerOut], summary="List drawers")
def list_drawers(
    branch_id: Optional[uuid.UUID] = Query(None),
    assigned_user_id: Optional[uuid.UUID] = Query(None),
    active_only: bool = Query(True),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.list_drawers(db, branch_id, assigned_user_id, active_only, current_user=current_user)


@router.get("/drawers/{drawer_id}", response_model=TellerDrawerOut, summary="Get drawer details")
def get_drawer(drawer_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_drawer(db, drawer_id)


@router.patch("/drawers/{drawer_id}", response_model=TellerDrawerOut, summary="Update drawer settings")
def update_drawer(drawer_id: uuid.UUID, payload: TellerDrawerUpdate, db: Session = Depends(get_db)):
    return services.update_drawer(db, drawer_id, payload)


@router.post("/drawers/{drawer_id}/set-pin", summary="Set or update drawer counter PIN")
def set_drawer_pin(
    drawer_id: uuid.UUID,
    payload: TellerDrawerSetPinRequest,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    return services.set_drawer_pin(db, drawer_id, payload, current_user)


@router.post("/drawers/{drawer_id}/verify-pin", summary="Verify drawer counter PIN")
def verify_drawer_pin(
    drawer_id: uuid.UUID,
    payload: TellerDrawerVerifyPinRequest,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    return services.verify_drawer_pin(db, drawer_id, payload, current_user)


# ── Sessions ──

@router.post("/sessions", response_model=TellerSessionOut,
             status_code=status.HTTP_201_CREATED, summary="Open or request to open a teller session (start of shift)")
def open_session(
    payload: TellerSessionOpen,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    from app.auth.core import is_admin_or_supervisor
    drawer = services.get_drawer(db, payload.drawer_id)
    if drawer.assigned_user_id and drawer.assigned_user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Prohibited: Shift opening must be requested by the assigned cashier. Supervisors can approve or reject the request."
        )

    is_privileged = is_admin_or_supervisor(current_user, db)
    payload.teller_user_id = current_user.id
    payload.opened_by = current_user.id
    # Maker-Checker: Shift opening always requires independent supervisor verification
    payload.auto_approve = False

    return services.open_session(db, payload)


@router.post("/sessions/{session_id}/approve-open", response_model=TellerSessionOut,
             summary="Supervisor approve teller shift opening request")
def approve_open_session(
    session_id: uuid.UUID,
    payload: Optional[TellerSessionApproveRequest] = None,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    from app.auth.core import is_admin_or_supervisor
    if not is_admin_or_supervisor(current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Prohibited: Only a supervisor or manager can approve teller shift opening."
        )
    sess = services.get_session(db, session_id)
    if sess.teller_user_id == current_user.id or sess.opened_by == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dual-Control Violation: Maker-Checker principle prohibits a user from approving their own shift request. Another supervisor must verify."
        )

    if payload is None:
        payload = TellerSessionApproveRequest()
    if not payload.approved_by:
        payload.approved_by = current_user.id
    return services.approve_open_session(db, session_id, payload)


@router.post("/sessions/{session_id}/reject-open", response_model=TellerSessionOut,
             summary="Supervisor reject teller shift opening request")
def reject_open_session(
    session_id: uuid.UUID,
    payload: TellerSessionRejectRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    from app.auth.core import is_admin_or_supervisor
    if not is_admin_or_supervisor(current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Prohibited: Only a supervisor or manager can reject teller shift opening."
        )
    sess = services.get_session(db, session_id)
    if sess.teller_user_id == current_user.id or sess.opened_by == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dual-Control Violation: Maker-Checker principle prohibits a user from rejecting their own shift request."
        )

    if not payload.rejected_by:
        payload.rejected_by = current_user.id
    return services.reject_open_session(db, session_id, payload)


@router.get("/sessions", response_model=List[TellerSessionOut], summary="List teller sessions")
def list_sessions(
    drawer_id: Optional[uuid.UUID] = Query(None),
    teller_user_id: Optional[uuid.UUID] = Query(None),
    branch_id: Optional[uuid.UUID] = Query(None),
    session_status: Optional[str] = Query(None, alias="status",
        description="OPEN|BALANCED|DISCREPANCY|CLOSED|SUPERVISOR_REVIEWED|PENDING_OPEN|PENDING_CLOSE"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return services.list_sessions(db, drawer_id, teller_user_id, branch_id, session_status, limit, offset)


@router.get("/sessions/{session_id}", response_model=TellerSessionOut, summary="Get session details")
def get_session(session_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_session(db, session_id)


@router.post("/sessions/{session_id}/close", response_model=TellerSessionOut,
             summary="Close or request to close a teller session")
def close_session(
    session_id: uuid.UUID,
    payload: TellerSessionCloseRequest,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db),
):
    sess = services.get_session(db, session_id)
    if sess.teller_user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Prohibited: Shift closing & cash count must be submitted by the assigned cashier. Supervisors approve or reject via the dual-control pipeline."
        )

    payload.closed_by = current_user.id
    # Maker-Checker: Shift closing always requires independent supervisor verification
    payload.auto_approve = False

    return services.close_session(db, session_id, payload)


@router.post("/sessions/{session_id}/approve-close", response_model=TellerSessionOut,
             summary="Supervisor approve and lock teller shift closing")
def approve_close_session(
    session_id: uuid.UUID,
    payload: Optional[TellerSessionApproveRequest] = None,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    from app.auth.core import is_admin_or_supervisor
    if not is_admin_or_supervisor(current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Prohibited: Only a supervisor or manager can approve teller shift closing."
        )
    sess = services.get_session(db, session_id)
    if sess.teller_user_id == current_user.id or sess.closed_by == current_user.id or sess.opened_by == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dual-Control Violation: Maker-Checker principle prohibits a user from approving their own shift closure. Another supervisor must verify."
        )

    if payload is None:
        payload = TellerSessionApproveRequest()
    if not payload.approved_by:
        payload.approved_by = current_user.id
    return services.approve_close_session(db, session_id, payload)


@router.post("/sessions/{session_id}/reject-close", response_model=TellerSessionOut,
             summary="Supervisor reject teller shift closing request (reopen for recount)")
def reject_close_session(
    session_id: uuid.UUID,
    payload: TellerSessionRejectRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    from app.auth.core import is_admin_or_supervisor
    if not is_admin_or_supervisor(current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Prohibited: Only a supervisor or manager can reject teller shift closing."
        )
    sess = services.get_session(db, session_id)
    if sess.teller_user_id == current_user.id or sess.closed_by == current_user.id or sess.opened_by == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dual-Control Violation: Maker-Checker principle prohibits a user from reviewing/reopening their own shift close request."
        )

    if not payload.rejected_by:
        payload.rejected_by = current_user.id
    return services.reject_close_session(db, session_id, payload)


@router.post("/sessions/{session_id}/review", response_model=TellerSessionOut,
             summary="Supervisor review of a balanced/discrepancy session")
def review_session(
    session_id: uuid.UUID,
    payload: TellerSessionReviewRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.review_session(db, session_id, payload)


# ─────────────────────────── Teller Transactions ────────────────────────────

@router.post("/transactions", response_model=TellerTransactionOut,
             status_code=status.HTTP_201_CREATED,
             summary="Post a cash transaction (deposit, withdrawal, exchange, etc.)")
def post_transaction(
    payload: TellerTransactionCreate,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    sess = services.get_session(db, payload.session_id)
    if sess.teller_user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Prohibited: Transactions must be posted by the cashier assigned to this till shift."
        )

    # Granular RBAC Permission Validation
    from app.rbac.services import get_user_effective_permissions
    is_admin = bool(
        getattr(current_user, "is_admin", False) or
        (current_user.username and current_user.username.lower() in ["admin", "superuser", "superadmin"])
    )
    if not is_admin:
        eff = get_user_effective_permissions(db, current_user.id)
        codes = set(c.upper() for c in (eff.permission_codes or []))
        is_wildcard = "*" in codes or "ALL" in codes

        if not is_wildcard:
            txn_type = (payload.transaction_type or "").upper()
            direction = (payload.direction or "").upper()
            if direction == "IN" or txn_type in ("DEPOSIT", "CASH_IN"):
                has_dep = any(
                    c in codes
                    for c in [
                        "TRANSACTION_DEPOSIT_CREATE",
                        "TELLER_CASHIN_CREATE",
                        "TRANSACTION_DEPOSIT_APPROVE",
                        "TRANSACTION_TRANSACTION_CREATE",
                    ]
                ) or any(c.startswith("TRANSACTION_DEPOSIT_") or c.startswith("TELLER_CASHIN_") for c in codes)
                if not has_dep:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access Prohibited: You do not have permission to accept customer cash deposits (TRANSACTION_DEPOSIT_CREATE / TELLER_CASHIN_CREATE required)."
                    )
            elif direction == "OUT" or txn_type in ("WITHDRAWAL", "CASH_OUT"):
                has_wth = any(
                    c in codes
                    for c in [
                        "TRANSACTION_WITHDRAWAL_CREATE",
                        "TELLER_CASHOUT_CREATE",
                        "TRANSACTION_WITHDRAWAL_APPROVE",
                        "TRANSACTION_TRANSACTION_CREATE",
                    ]
                ) or any(c.startswith("TRANSACTION_WITHDRAWAL_") or c.startswith("TELLER_CASHOUT_") for c in codes)
                if not has_wth:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access Prohibited: You do not have permission to disburse customer cash withdrawals (TRANSACTION_WITHDRAWAL_CREATE / TELLER_CASHOUT_CREATE required)."
                    )
            elif txn_type in ("FX", "EXCHANGE", "FX_EXCHANGE"):
                has_fx = any(
                    c in codes
                    for c in [
                        "CURRENCY_CURRENCY_CREATE",
                        "CURRENCY_EXCHANGE_CREATE",
                        "TRANSACTION_TRANSFER_CREATE",
                    ]
                ) or any(c.startswith("CURRENCY_") or c.startswith("TELLER_FX_") for c in codes)
                if not has_fx:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access Prohibited: You do not have permission to execute foreign currency FX exchange operations."
                    )

    return services.post_transaction(db, payload)


@router.get("/transactions", response_model=List[TellerTransactionOut], summary="List teller transactions")
def list_transactions(
    session_id: Optional[str] = Query(None),
    drawer_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    transaction_type: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    def _parse_uuid(val: Optional[str]) -> Optional[uuid.UUID]:
        if not val or not val.strip():
            return None
        try:
            return uuid.UUID(val.strip())
        except (ValueError, AttributeError):
            return None

    return services.list_transactions(
        db,
        _parse_uuid(session_id),
        _parse_uuid(drawer_id),
        _parse_uuid(branch_id),
        transaction_type if transaction_type and transaction_type.strip() else None,
        limit,
        offset,
    )


@router.post("/transactions/{transaction_id}/request-reversal", response_model=TellerTransactionOut,
             summary="Request approval to reverse a teller transaction")
def request_reversal(
    transaction_id: uuid.UUID,
    payload: TellerTransactionRequestReversal,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db),
):
    return services.request_reversal(db, transaction_id, payload, current_user=current_user)


@router.post("/transactions/{transaction_id}/approve-reversal", response_model=TellerTransactionOut,
             summary="Supervisor approves a pending transaction reversal")
def approve_reversal(
    transaction_id: uuid.UUID,
    payload: Optional[TellerTransactionApproveReversal] = None,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_atomic_repayment_db),
):
    from app.auth.core import is_admin_or_supervisor
    if not is_admin_or_supervisor(current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Prohibited: Only a Branch Supervisor or Administrator can approve transaction reversals."
        )
    return services.approve_reversal(db, transaction_id, payload, current_user=current_user)


@router.post("/transactions/{transaction_id}/reject-reversal", response_model=TellerTransactionOut,
             summary="Supervisor rejects a pending transaction reversal")
def reject_reversal(
    transaction_id: uuid.UUID,
    payload: TellerTransactionRejectReversal,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    from app.auth.core import is_admin_or_supervisor
    if not is_admin_or_supervisor(current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Prohibited: Only a Branch Supervisor or Administrator can reject transaction reversals."
        )
    return services.reject_reversal(db, transaction_id, payload, current_user=current_user)


@router.post("/transactions/{transaction_id}/reverse", response_model=TellerTransactionOut,
             summary="Directly reverse a teller transaction (requires supervisor/administrator role)")
def reverse_transaction(
    transaction_id: uuid.UUID,
    payload: Optional[TellerTransactionReverseRequest] = None,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db),
):
    from app.auth.core import is_admin_or_supervisor
    if not is_admin_or_supervisor(current_user, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor Approval Required: Only a Branch Supervisor or Administrator can directly execute reversals. Please submit a reversal request for approval."
        )
    return services.reverse_transaction(db, transaction_id, payload, current_user=current_user)


# ── Denomination Counts ──

@router.post("/sessions/{session_id}/denomination-counts",
             response_model=List[TellerDenominationCountOut],
             status_code=status.HTTP_201_CREATED,
             summary="Record a physical denomination count (OPENING, CLOSING, or INTERIM)")
def record_denomination_count(
    session_id: uuid.UUID,
    payload: TellerDenominationCountCreate,
    db: Session = Depends(get_db),
):
    payload.session_id = session_id
    return services.record_denomination_count(db, payload)


@router.get("/sessions/{session_id}/denomination-counts",
            response_model=List[TellerDenominationCountOut],
            summary="Get denomination counts for a session")
def get_denomination_counts(
    session_id: uuid.UUID,
    count_type: Optional[str] = Query(None, description="OPENING|CLOSING|INTERIM"),
    db: Session = Depends(get_db),
):
    return services.get_denomination_counts(db, session_id, count_type)


# ─────────────────────────── Vault Transfers ────────────────────────────

@router.post("/vault-transfers", response_model=VaultTransferOut,
             status_code=status.HTTP_201_CREATED,
             summary="Initiate or execute a cash transfer between vault and drawer")
def create_vault_transfer(
    payload: VaultTransferCreate,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    from app.auth.core import is_admin_or_supervisor
    from app.rbac.services import get_user_effective_permissions
    is_sup = is_admin_or_supervisor(current_user, db)
    if not is_sup:
        eff = get_user_effective_permissions(db, current_user.id)
        codes = set(c.upper() for c in (eff.permission_codes or []))
        has_vt = any(
            c in codes
            for c in [
                "TELLER_CASHTRANSFER_CREATE",
                "MANAGEMENT_VAULT_TRANSFER",
                "TELLER_CASHTRANSFER_APPROVE",
            ]
        ) or any(c.startswith("TELLER_CASHTRANSFER_") or c.startswith("MANAGEMENT_VAULT_") for c in codes)
        if not has_vt:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Prohibited: You do not have permission to initiate vault cash transfers."
            )
        drawer = services.get_drawer(db, payload.drawer_id)
        if drawer.assigned_user_id and drawer.assigned_user_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Prohibited: You can only request cash transfers for your own assigned till drawer."
            )
        payload.requested_by = current_user.id
        payload.auto_execute = False
    return services.create_vault_transfer(db, payload)


@router.post("/vault-transfers/{transfer_id}/approve", response_model=VaultTransferOut,
             summary="Approve a requested vault transfer / till cash replenishment")
def approve_vault_transfer(
    transfer_id: uuid.UUID,
    payload: Optional[VaultTransferApproveRequest] = Body(default=None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    if payload is None:
        payload = VaultTransferApproveRequest(approved_by=current_user.id)
    elif not payload.approved_by:
        payload.approved_by = current_user.id
    return services.approve_vault_transfer(db, transfer_id, payload)


@router.post("/vault-transfers/{transfer_id}/reject", response_model=VaultTransferOut,
             summary="Reject a requested vault transfer / till replenishment")
def reject_vault_transfer(
    transfer_id: uuid.UUID,
    payload: Optional[VaultTransferRejectRequest] = Body(default=None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    if payload is None:
        payload = VaultTransferRejectRequest(rejected_by=current_user.id)
    elif not payload.rejected_by:
        payload.rejected_by = current_user.id
    return services.reject_vault_transfer(db, transfer_id, payload)


@router.post("/vault-transfers/{transfer_id}/transfer", response_model=VaultTransferOut,
             summary="Execute physical cash transfer handover between vault and drawer")
def execute_vault_transfer(
    transfer_id: uuid.UUID,
    payload: Optional[VaultTransferExecuteRequest] = Body(default=None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    if payload is None:
        payload = VaultTransferExecuteRequest(executed_by=current_user.id)
    elif not payload.executed_by:
        payload.executed_by = current_user.id
    return services.execute_vault_transfer(db, transfer_id, payload)


@router.post("/vault-transfers/{transfer_id}/execute", response_model=VaultTransferOut,
             summary="Execute physical cash transfer handover (alias for /transfer)")
def execute_vault_transfer_alias(
    transfer_id: uuid.UUID,
    payload: Optional[VaultTransferExecuteRequest] = Body(default=None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    if payload is None:
        payload = VaultTransferExecuteRequest(executed_by=current_user.id)
    elif not payload.executed_by:
        payload.executed_by = current_user.id
    return services.execute_vault_transfer(db, transfer_id, payload)


@router.post("/vault-transfers/{transfer_id}/cancel", response_model=VaultTransferOut,
             summary="Cancel a pending or approved vault transfer request")
def cancel_vault_transfer(
    transfer_id: uuid.UUID,
    user_id: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db),
):
    return services.cancel_vault_transfer(db, transfer_id, user_id)


@router.get("/vault-transfers", response_model=List[VaultTransferOut],
            summary="List vault transfer movements and requests")
def list_vault_transfers(
    vault_id: Optional[uuid.UUID] = Query(None),
    drawer_id: Optional[uuid.UUID] = Query(None),
    status: Optional[str] = Query(None, description="REQUESTED|APPROVED|REJECTED|COMPLETED|CANCELLED"),
    direction: Optional[str] = Query(None, description="VAULT_TO_DRAWER|DRAWER_TO_VAULT"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.list_vault_transfers(db, vault_id, drawer_id, status, direction, limit, offset, current_user=current_user)
