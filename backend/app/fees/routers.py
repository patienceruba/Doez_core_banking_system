import uuid
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, Query, status, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.core import get_current_active_user
from app.institution.models import User
from app.fees import schemas, services

router = APIRouter(prefix="/fees", tags=["Universal Fee Management & Tariff Correction"])


@router.get("/stats", response_model=schemas.FeeStatsResponse, summary="Get fee management dashboard statistics")
def get_fee_dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return services.get_fee_stats(db, current_user.institution_id)


@router.get("/definitions", response_model=List[schemas.FeeDefinitionResponse], summary="List all fee tariff definitions")
def list_fee_definitions(
    category_code: Optional[str] = Query(None, description="Filter by category"),
    currency_code: Optional[str] = Query(None, description="Filter by currency"),
    is_active: Optional[bool] = Query(None, description="Filter by active status"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    # Auto-seed standard tariffs if none exist yet for this institution
    services.seed_standard_fee_tariffs(db, current_user.institution_id)
    return services.get_fee_definitions(
        db,
        institution_id=current_user.institution_id,
        category_code=category_code,
        currency_code=currency_code,
        is_active=is_active
    )


@router.post("/definitions", response_model=schemas.FeeDefinitionResponse, status_code=status.HTTP_201_CREATED, summary="Create a new fee tariff definition")
def create_fee_definition(
    payload: schemas.FeeDefinitionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return services.create_fee_definition(db, current_user.institution_id, payload)


@router.get("/definitions/{fee_id}", response_model=schemas.FeeDefinitionResponse, summary="Get fee definition details")
def get_fee_definition(
    fee_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return services.get_fee_definition_by_id(db, fee_id, current_user.institution_id)


@router.put("/definitions/{fee_id}", response_model=schemas.FeeDefinitionResponse, summary="Update fee definition")
def update_fee_definition(
    fee_id: uuid.UUID,
    payload: schemas.FeeDefinitionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return services.update_fee_definition(db, fee_id, current_user.institution_id, payload)


@router.post("/calculate", response_model=schemas.FeeCalculationResponse, summary="Simulate fee tariff calculation")
def simulate_fee_calculation(
    payload: schemas.FeeCalculationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return services.calculate_fee_tariff(db, current_user.institution_id, payload)


@router.post("/seed-defaults", summary="Re-seed standard banking fee definitions")
def seed_default_tariffs(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    services.seed_standard_fee_tariffs(db, current_user.institution_id)
    return {"message": "Standard fee tariffs successfully verified and seeded."}


@router.post(
    "/charge-monthly-maintenance",
    response_model=schemas.MonthlyMaintenanceFeeChargeResponse,
    summary="Charge monthly account maintenance ledger fees across eligible active accounts",
)
def run_monthly_maintenance_fee_batch(
    payload: Optional[schemas.MonthlyMaintenanceFeeChargeRequest] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    req = payload or schemas.MonthlyMaintenanceFeeChargeRequest()
    return services.charge_monthly_maintenance_fees(
        db=db,
        institution_id=current_user.institution_id,
        billing_month=req.billing_month,
        include_current_month=req.include_current_month,
        account_id=req.account_id,
        initiated_by=current_user.id,
        catch_up_missed_months=True,
        auto_commit=True,
    )


@router.get(
    "/monthly-maintenance-history",
    response_model=List[schemas.MonthlyMaintenanceFeeItemOut],
    summary="List posted monthly account maintenance fee transactions",
)
def get_monthly_maintenance_fee_history(
    billing_month: Optional[str] = Query(None, description="Optional YYYY-MM filter"),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return services.list_monthly_maintenance_fee_history(
        db=db,
        institution_id=current_user.institution_id,
        billing_month=billing_month,
        limit=limit,
    )


@router.get(
    "/waiting-fees",
    response_model=List[schemas.WaitingFeeResponse],
    summary="List waiting account maintenance fees queued due to zero/insufficient balance",
)
def get_waiting_fees(
    status_code: Optional[str] = Query(None, description="Filter by status (WAITING, DEDUCTED, WAIVED)"),
    account_id: Optional[uuid.UUID] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return services.list_waiting_fees(
        db=db,
        institution_id=current_user.institution_id,
        status_code=status_code,
        account_id=account_id,
        limit=limit,
    )


@router.post(
    "/waiting-fees/{account_id}/collect",
    response_model=List[schemas.MonthlyMaintenanceFeeItemOut],
    summary="Attempt collection of waiting maintenance fees for a CURRENT account",
)
def collect_account_waiting_fees(
    account_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return services.collect_waiting_fees_for_account(
        db=db,
        account_id=account_id,
        initiated_by=current_user.id,
        auto_commit=True,
    )


# ── Fee Corrections & Maker-Checker Dual Control ──

@router.get("/corrections", response_model=List[schemas.FeeCorrectionResponse], summary="List fee correction & waiver requests")
def list_fee_corrections(
    status_code: Optional[str] = Query(None, description="Filter by status (PENDING_APPROVAL, POSTED, REJECTED)"),
    account_id: Optional[uuid.UUID] = Query(None, description="Filter by customer account UUID"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return services.get_fee_corrections(
        db,
        institution_id=current_user.institution_id,
        status_code=status_code,
        account_id=account_id
    )


@router.post("/corrections", response_model=schemas.FeeCorrectionResponse, status_code=status.HTTP_201_CREATED, summary="Initiate fee refund or waiver correction (Maker)")
def initiate_fee_correction(
    payload: schemas.FeeCorrectionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return services.create_fee_correction(
        db,
        institution_id=current_user.institution_id,
        maker_user=current_user,
        payload=payload
    )


@router.post("/corrections/{correction_id}/decision", response_model=schemas.FeeCorrectionResponse, summary="Approve or reject fee correction request (Checker)")
def decide_fee_correction(
    correction_id: uuid.UUID,
    payload: schemas.FeeCorrectionApproveReject,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return services.approve_or_reject_fee_correction(
        db,
        correction_id=correction_id,
        institution_id=current_user.institution_id,
        checker_user=current_user,
        payload=payload
    )
