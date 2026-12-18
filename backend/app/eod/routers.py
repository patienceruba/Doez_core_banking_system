from typing import List, Optional
from uuid import UUID
from datetime import date

from fastapi import APIRouter, Depends, Query, status
from app.auth.core import get_current_active_user, require_permission
from sqlalchemy.orm import Session

from app.database import get_db
from app.eod import services
from app.eod.schemas import (
    BusinessDateOut,
    AdvanceBusinessDateRequest,
    EODRunInitiate,
    EODRunOut,
    EODRunSummary,
    InterestAccrualOut,
    LoanPenaltyAccrualOut,
    EODBalanceSnapshotOut,
    DormancyEventOut,
)

router = APIRouter(prefix="/eod", tags=["EOD - End of Day Processing"], dependencies=[Depends(get_current_active_user)])


# â”€â”€ Business Date â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.get(
    "/business-date/{institution_id}",
    response_model=BusinessDateOut,
    summary="Get current business date for an institution",
)
def get_business_date(institution_id: UUID, db: Session = Depends(get_db)):
    return services.get_business_date(db, institution_id)


@router.post(
    "/business-date/advance",
    response_model=BusinessDateOut,
    summary="Manually advance the business date (use outside of EOD run)",
)
def advance_business_date(
    req: AdvanceBusinessDateRequest,
    current_user=Depends(require_permission(
        "SYSTEM_EOD_RUN",
        "SYSTEM_EOD_ADVANCE",
        "INSTITUTION_BUSINESSDATE_CLOSE",
        "INSTITUTION_BUSINESSDATE_UPDATE",
        "ACCOUNTING_ACCOUNTINGPERIOD_CLOSE",
        "GL_PERIOD_CLOSE",
    )),
    db: Session = Depends(get_db)
):
    return services.advance_business_date(db, req.institution_id, req.new_date)


# ── EOD Run ───────────────────────────────────────────────────────────────────

@router.post(
    "/run",
    response_model=EODRunOut,
    status_code=status.HTTP_201_CREATED,
    summary="Initiate and execute a full EOD run for an institution",
    description=(
        "Triggers the complete EOD pipeline:\n"
        "1. Lock business date\n"
        "2. Accrue daily interest on active accounts\n"
        "3. Update loan Days-Past-Due\n"
        "4. Accrue penalties on overdue loans\n"
        "5. Mark inactive accounts as dormant\n"
        "6. Capture EOD balance snapshots\n"
        "7. Advance business date to next calendar day\n\n"
        "Only one run per business date per institution is allowed."
    ),
)
def run_eod(
    payload: EODRunInitiate,
    db: Session = Depends(get_db),
    current_user = Depends(require_permission(
        "SYSTEM_EOD_RUN",
        "SYSTEM_EOD_EXECUTE",
        "INSTITUTION_BUSINESSDATE_CLOSE",
        "INSTITUTION_BUSINESSDATE_UPDATE",
        "ACCOUNTING_ACCOUNTINGPERIOD_CLOSE",
        "GL_PERIOD_CLOSE",
    )),
):
    return services.initiate_eod(
        db,
        institution_id=payload.institution_id,
        business_date=payload.business_date,
        use_system_date=bool(payload.use_system_date),
        catch_up_overdue=bool(payload.catch_up_overdue if payload.catch_up_overdue is not None else True),
        include_current_day=bool(payload.include_current_day if payload.include_current_day is not None else True),
        initiated_by=getattr(current_user, "id", None),
    )


@router.get(
    "/run/{eod_run_id}",
    response_model=EODRunOut,
    summary="Get a specific EOD run with all steps",
)
def get_eod_run(eod_run_id: UUID, db: Session = Depends(get_db)):
    return services.get_eod_run(db, eod_run_id)


@router.get(
    "/runs",
    response_model=List[EODRunSummary],
    summary="List EOD runs for an institution",
)
def list_eod_runs(
    institution_id: UUID = Query(...),
    skip: int = Query(0, ge=0),
    limit: int = Query(30, ge=1, le=100),
    db: Session = Depends(get_db),
):
    return services.list_eod_runs(db, institution_id, skip=skip, limit=limit)


# â”€â”€ Run Details â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.get(
    "/run/{eod_run_id}/interest-accruals",
    response_model=List[InterestAccrualOut],
    summary="List interest accruals produced by an EOD run",
)
def list_interest_accruals(
    eod_run_id: UUID,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return services.list_interest_accruals(db, eod_run_id, skip=skip, limit=limit)


@router.get(
    "/run/{eod_run_id}/penalty-accruals",
    response_model=List[LoanPenaltyAccrualOut],
    summary="List loan penalty accruals produced by an EOD run",
)
def list_penalty_accruals(
    eod_run_id: UUID,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return services.list_penalty_accruals(db, eod_run_id, skip=skip, limit=limit)


@router.get(
    "/run/{eod_run_id}/balance-snapshots",
    response_model=List[EODBalanceSnapshotOut],
    summary="List EOD balance snapshots produced by an EOD run",
)
def list_balance_snapshots(
    eod_run_id: UUID,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return services.list_balance_snapshots(db, eod_run_id, skip=skip, limit=limit)


@router.get(
    "/run/{eod_run_id}/dormancy-events",
    response_model=List[DormancyEventOut],
    summary="List dormancy events (mark/reactivate) from an EOD run",
)
def list_dormancy_events(
    eod_run_id: UUID,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return services.list_dormancy_events(db, eod_run_id, skip=skip, limit=limit)
