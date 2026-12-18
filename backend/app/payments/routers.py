import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from app.auth.core import get_current_active_user, get_current_financial_user
from sqlalchemy.orm import Session

from app.database import get_db
from app.institution.models import DepartmentPermission, Employee, Permission, Role, RolePermission, User, UserRole
from app.payments import schemas, services

router = APIRouter(prefix="/payments", tags=["Payments & Transfers"], dependencies=[Depends(get_current_active_user)])


def require_supervisor(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
) -> User:
    if current_user.is_admin or (current_user.username or "").lower() in {"admin", "superuser", "superadmin"}:
        return current_user

    role = (
        db.query(Role.id)
        .join(UserRole, UserRole.role_id == Role.id)
        .filter(
            UserRole.user_id == current_user.id,
            Role.name.in_(["SUPERVISOR", "MANAGER", "BRANCH_MANAGER", "ADMIN", "SUPER_ADMIN", "ADMINISTRATOR"]),
        )
        .first()
    )
    approval_permission = (
        db.query(Permission.id)
        .join(RolePermission, RolePermission.permission_id == Permission.id)
        .join(UserRole, UserRole.role_id == RolePermission.role_id)
        .filter(
            UserRole.user_id == current_user.id,
            Permission.code.in_(
                [
                    "PAYMENT_ORDER_APPROVE",
                    "PAYMENT_ORDER_COMPLETE",
                    "PAYMENT_TRANSFER_APPROVE",
                    "TRANSACTION_TRANSFER_APPROVE",
                    "TELLER_CASHTRANSFER_APPROVE",
                ]
            ),
        )
        .first()
    )
    if not approval_permission and current_user.employee_id:
        approval_permission = (
            db.query(Permission.id)
            .join(DepartmentPermission, DepartmentPermission.permission_id == Permission.id)
            .join(Employee, Employee.department_id == DepartmentPermission.department_id)
            .filter(
                Employee.id == current_user.employee_id,
                Permission.code.in_(
                    [
                        "PAYMENT_ORDER_APPROVE",
                        "PAYMENT_ORDER_COMPLETE",
                        "PAYMENT_TRANSFER_APPROVE",
                        "TRANSACTION_TRANSFER_APPROVE",
                        "TELLER_CASHTRANSFER_APPROVE",
                    ]
                ),
            )
            .first()
        )
    if not role and not approval_permission:
        from fastapi import HTTPException
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor approval is required for this action.",
        )
    return current_user


# ==================== PAYMENT CHANNELS ====================
@router.post("/channels", response_model=schemas.PaymentChannelOut, status_code=status.HTTP_201_CREATED)
def create_channel(payload: schemas.PaymentChannelCreate, db: Session = Depends(get_db)):
    """Configure a new payment channel (SWIFT, ACH, RTGS, Mobile Money, etc.)."""
    return services.create_channel(db, payload)


@router.get("/channels", response_model=List[schemas.PaymentChannelOut])
def list_channels(
    is_active: Optional[bool] = Query(None, description="Filter active/inactive channels"),
    db: Session = Depends(get_db)
):
    """List all supported payment channels."""
    return services.list_channels(db, is_active=is_active)


@router.get("/channels/{channel_id}", response_model=schemas.PaymentChannelOut)
def get_channel(channel_id: uuid.UUID, db: Session = Depends(get_db)):
    """Get payment channel by ID."""
    return services.get_channel(db, channel_id)


@router.patch("/channels/{channel_id}", response_model=schemas.PaymentChannelOut)
def update_channel(channel_id: uuid.UUID, payload: schemas.PaymentChannelUpdate, db: Session = Depends(get_db)):
    """Update payment channel settings."""
    return services.update_channel(db, channel_id, payload)


# ==================== PAYMENT PROVIDERS ====================
@router.post("/providers", response_model=schemas.PaymentProviderOut, status_code=status.HTTP_201_CREATED)
def create_provider(payload: schemas.PaymentProviderCreate, db: Session = Depends(get_db)):
    """Register a payment provider (Bank, MNO, PSP, Aggregator)."""
    return services.create_provider(db, payload)


@router.get("/providers", response_model=List[schemas.PaymentProviderOut])
def list_providers(
    institution_id: Optional[uuid.UUID] = Query(None),
    provider_type_code: Optional[str] = Query(None),
    is_active: Optional[bool] = Query(None),
    db: Session = Depends(get_db)
):
    """List registered payment providers."""
    return services.list_providers(db, institution_id=institution_id, provider_type_code=provider_type_code, is_active=is_active)


@router.get("/providers/{provider_id}", response_model=schemas.PaymentProviderOut)
def get_provider(provider_id: uuid.UUID, db: Session = Depends(get_db)):
    """Get payment provider details."""
    return services.get_provider(db, provider_id)


# ==================== EXTERNAL PAYMENT ACCOUNTS ====================
@router.post("/external-accounts", response_model=schemas.ExternalPaymentAccountOut, status_code=status.HTTP_201_CREATED)
def create_external_account(payload: schemas.ExternalPaymentAccountCreate, db: Session = Depends(get_db)):
    """Link an external provider payment account / wallet to a client."""
    return services.create_external_payment_account(db, payload)


@router.get("/external-accounts", response_model=List[schemas.ExternalPaymentAccountOut])
def list_external_accounts(
    client_id: Optional[uuid.UUID] = Query(None, description="Filter by client ID"),
    db: Session = Depends(get_db)
):
    """List external payment accounts."""
    return services.list_external_payment_accounts(db, client_id=client_id)


@router.post("/external-accounts/{account_id}/verify", response_model=schemas.ExternalPaymentAccountOut)
def verify_external_account(account_id: uuid.UUID, db: Session = Depends(get_db)):
    """Mark an external payment account as verified."""
    return services.verify_external_payment_account(db, account_id)


# ==================== PAYMENT ORDERS ====================
@router.post("/orders", response_model=schemas.PaymentOrderOut, status_code=status.HTTP_201_CREATED)
def create_payment_order(
    payload: schemas.PaymentOrderCreate,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    """Create a draft payment order for domestic or cross-border remittance."""
    return services.create_payment_order(db, payload.model_copy(update={"created_by": current_user.id}))


@router.get("/orders", response_model=List[schemas.PaymentOrderOut])
def list_payment_orders(
    account_id: Optional[uuid.UUID] = Query(None),
    institution_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db)
):
    """List payment orders with optional filtering."""
    return services.list_payment_orders(
        db=db,
        account_id=account_id,
        institution_id=institution_id,
        status_code=status_code,
        skip=skip,
        limit=limit
    )


@router.get("/orders/{order_id}", response_model=schemas.PaymentOrderOut)
def get_payment_order(order_id: uuid.UUID, db: Session = Depends(get_db)):
    """Get full payment order record with fee breakdowns and status history."""
    return services.get_payment_order(db, order_id)


@router.post("/orders/{order_id}/submit", response_model=schemas.PaymentOrderOut)
def submit_payment_order(
    order_id: uuid.UUID,
    payload: Optional[schemas.PaymentOrderSubmit] = None,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    """Submit a draft payment order into the processing pipeline."""
    return services.submit_payment_order(db, order_id, current_user.id)


@router.post("/orders/{order_id}/complete", response_model=schemas.PaymentOrderOut)
def complete_payment_order(
    order_id: uuid.UUID,
    payload: schemas.PaymentOrderComplete,
    current_user: User = Depends(require_supervisor),
    db: Session = Depends(get_db)
):
    """Approve and settle a submitted payment order."""
    return services.complete_payment_order(db, order_id, payload.provider_reference, approved_by=current_user.id)


@router.post("/orders/{order_id}/fail", response_model=schemas.PaymentOrderOut)
def fail_payment_order(
    order_id: uuid.UUID,
    payload: schemas.PaymentOrderFail,
    current_user: User = Depends(require_supervisor),
    db: Session = Depends(get_db)
):
    """Reject a submitted payment order with an explicit reason."""
    return services.fail_payment_order(db, order_id, payload.reason, failed_by=current_user.id)


# ==================== TRANSFERS ====================
@router.post("/transfers", response_model=schemas.TransferOut, status_code=status.HTTP_201_CREATED)
def create_transfer(
    payload: schemas.TransferCreate,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    """Initiate and record an internal or external transfer."""
    return services.create_transfer_record(db, payload.model_copy(update={"created_by": current_user.id, "auto_execute": False}))


@router.get("/transfers", response_model=List[schemas.TransferOut])
def list_transfers(
    institution_id: Optional[uuid.UUID] = Query(None),
    from_account_id: Optional[uuid.UUID] = Query(None),
    to_account_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db)
):
    """List transfers with filters."""
    return services.list_transfers(
        db=db,
        institution_id=institution_id,
        from_account_id=from_account_id,
        to_account_id=to_account_id,
        status_code=status_code,
        skip=skip,
        limit=limit
    )


@router.post("/transfers/{transfer_id}/approve", response_model=schemas.TransferOut)
def approve_transfer(
    transfer_id: uuid.UUID,
    current_user: User = Depends(require_supervisor),
    db: Session = Depends(get_db),
):
    return services.approve_transfer(db, transfer_id, current_user.id)


@router.post("/transfers/{transfer_id}/reject", response_model=schemas.TransferOut)
def reject_transfer(
    transfer_id: uuid.UUID,
    payload: schemas.PaymentOrderFail,
    current_user: User = Depends(require_supervisor),
    db: Session = Depends(get_db),
):
    return services.reject_transfer(db, transfer_id, payload.reason, current_user.id)


@router.get("/transfers/{transfer_id}", response_model=schemas.TransferOut)
def get_transfer(transfer_id: uuid.UUID, db: Session = Depends(get_db)):
    """Get transfer record details."""
    return services.get_transfer_record(db, transfer_id)


@router.post("/standing-orders", response_model=schemas.StandingOrderOut, status_code=status.HTTP_201_CREATED)
def create_standing_order(
    payload: schemas.StandingOrderCreate,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db),
):
    return services.create_standing_order(db, payload, current_user.id)


@router.get("/standing-orders", response_model=List[schemas.StandingOrderOut])
def list_standing_orders(
    institution_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return services.list_standing_orders(db, institution_id, status_code, skip, limit)


@router.post("/standing-orders/{standing_order_id}/approve", response_model=schemas.StandingOrderOut)
def approve_standing_order(
    standing_order_id: uuid.UUID,
    current_user: User = Depends(require_supervisor),
    db: Session = Depends(get_db),
):
    return services.approve_standing_order(db, standing_order_id, current_user.id)


@router.post("/standing-orders/{standing_order_id}/reject", response_model=schemas.StandingOrderOut)
def reject_standing_order(
    standing_order_id: uuid.UUID,
    payload: schemas.PaymentOrderFail,
    current_user: User = Depends(require_supervisor),
    db: Session = Depends(get_db),
):
    return services.reject_standing_order(db, standing_order_id, payload.reason, current_user.id)


@router.post("/standing-orders/{standing_order_id}/pause", response_model=schemas.StandingOrderOut)
def pause_standing_order(
    standing_order_id: uuid.UUID,
    current_user: User = Depends(require_supervisor),
    db: Session = Depends(get_db),
):
    return services.set_standing_order_status(db, standing_order_id, "PAUSED")


@router.post("/standing-orders/{standing_order_id}/resume", response_model=schemas.StandingOrderOut)
def resume_standing_order(
    standing_order_id: uuid.UUID,
    current_user: User = Depends(require_supervisor),
    db: Session = Depends(get_db),
):
    return services.set_standing_order_status(db, standing_order_id, "ACTIVE")


@router.post("/standing-orders/{standing_order_id}/cancel", response_model=schemas.StandingOrderOut)
def cancel_standing_order(
    standing_order_id: uuid.UUID,
    current_user: User = Depends(require_supervisor),
    db: Session = Depends(get_db),
):
    return services.set_standing_order_status(db, standing_order_id, "CANCELLED")


@router.get(
    "/standing-orders/{standing_order_id}/executions",
    response_model=List[schemas.StandingOrderExecutionOut],
)
def list_standing_order_executions(
    standing_order_id: uuid.UUID,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return services.list_standing_order_executions(db, standing_order_id, skip, limit)
