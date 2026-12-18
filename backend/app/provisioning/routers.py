from typing import List, Optional
from uuid import UUID
from datetime import date

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.core import get_current_active_user
from app.institution.models import User
from app.provisioning import services
from app.provisioning.schemas import (
    ProvisionPolicyCreate, ProvisionPolicyUpdate, ProvisionPolicyOut,
    ProvisionRunInitiate, ProvisionRunOut, ProvisionRunSummary,
    ProvisionEntryOut, LoanClassificationOut,
    SeedDefaultPoliciesRequest, ProvisioningStatusOut,
    ProvisionBatchRunInitiate, ProvisionBatchRunOut,
)

router = APIRouter(
    prefix="/provisioning",
    tags=["Loan Loss Provisioning"],
    dependencies=[Depends(get_current_active_user)],
)


# ── Provision Policies ────────────────────────────────────────────────────────

@router.get(
    "/policies",
    response_model=List[ProvisionPolicyOut],
    summary="List provision classification policies for an institution",
)
def list_policies(
    institution_id: UUID = Query(...),
    active_only: bool = Query(True),
    db: Session = Depends(get_db),
):
    return services.list_policies(db, institution_id, active_only=active_only)


@router.post(
    "/policies",
    response_model=ProvisionPolicyOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a provision classification policy",
)
def create_policy(payload: ProvisionPolicyCreate, db: Session = Depends(get_db)):
    return services.create_policy(db, payload)


@router.put(
    "/policies/{policy_id}",
    response_model=ProvisionPolicyOut,
    summary="Update a provision policy",
)
def update_policy(policy_id: UUID, payload: ProvisionPolicyUpdate, db: Session = Depends(get_db)):
    return services.update_policy(db, policy_id, payload)


@router.delete(
    "/policies/{policy_id}",
    summary="Deactivate a provision policy",
)
def delete_policy(policy_id: UUID, db: Session = Depends(get_db)):
    return services.delete_policy(db, policy_id)


@router.post(
    "/policies/seed-defaults",
    response_model=List[ProvisionPolicyOut],
    status_code=status.HTTP_201_CREATED,
    summary="Seed the 5 default BNR classification bands",
    description=(
        "Seeds the following bands:\n\n"
        "| Band | DPD Range | Rate |\n"
        "|------|-----------|------|\n"
        "| PASS / NORMAL | 0 | 1% |\n"
        "| WATCH | 1–29 | 5% |\n"
        "| SUBSTANDARD | 30–59 | 20% |\n"
        "| DOUBTFUL | 60–89 | 50% |\n"
        "| LOSS | 90+ | 100% |\n\n"
        "Set `overwrite=true` to reset existing policies."
    ),
)
def seed_defaults(payload: SeedDefaultPoliciesRequest, db: Session = Depends(get_db)):
    return services.seed_default_policies(db, payload)


# ── Provision Runs & Operational Status ───────────────────────────────────────

@router.get(
    "/status/{institution_id}",
    response_model=ProvisioningStatusOut,
    summary="Get loan provisioning operational status, overdue backlog, and run health",
)
def get_provisioning_status(institution_id: UUID, db: Session = Depends(get_db)):
    return services.get_provisioning_status(db, institution_id)


@router.get(
    "/runs",
    response_model=List[ProvisionRunSummary],
    summary="List provisioning runs for an institution",
)
def list_runs(
    institution_id: UUID = Query(...),
    skip: int = Query(0, ge=0),
    limit: int = Query(30, ge=1, le=100),
    db: Session = Depends(get_db),
):
    return services.list_runs(db, institution_id, skip=skip, limit=limit)


@router.post(
    "/runs",
    response_model=ProvisionRunOut,
    status_code=status.HTTP_201_CREATED,
    summary="Execute a provisioning run",
    description=(
        "Classifies all active/overdue/defaulted loans using the institution's "
        "provision policies, computes required provision per loan, and records "
        "the movement versus the previous run. Non-zero net movements are "
        "automatically posted to regulatory provision expense (5521) and allowance (1251).\n\n"
        "Only one completed run per date is allowed. "
        "Failed runs can be re-triggered on the same date."
    ),
)
def run_provisioning(
    payload: ProvisionRunInitiate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return services.initiate_provision_run(db, payload, initiated_by=current_user.id)


@router.post(
    "/runs/batch",
    response_model=ProvisionBatchRunOut,
    status_code=status.HTTP_200_OK,
    summary="Execute batch loan provisioning runs (catch-up or monthly close)",
    description=(
        "Executes loan loss provisioning across multiple skipped dates or for mandatory monthly close. "
        "Processes each target date sequentially, recording classification history, reserve movements, "
        "posting non-zero net movements to the GL, and marking alert notifications as resolved upon completion."
    ),
)
def run_batch_provisioning(
    payload: ProvisionBatchRunInitiate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return services.execute_batch_provision_run(db, payload, initiated_by=current_user.id)


@router.get(
    "/runs/{run_id}",
    response_model=ProvisionRunOut,
    summary="Get a specific provisioning run with full aggregates",
)
def get_run(run_id: UUID, db: Session = Depends(get_db)):
    return services.get_run(db, run_id)


@router.post(
    "/runs/{run_id}/rerun",
    response_model=ProvisionRunOut,
    status_code=status.HTTP_201_CREATED,
    summary="Rerun a completed provisioning date",
    description=(
        "Recalculates the selected run date using current loan balances and active policies. "
        "Creates a linked rerun record, posts any resulting adjustment to the GL, and "
        "preserves the original run and entries."
    ),
)
def rerun_provisioning(
    run_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    source_run = services.get_run(db, run_id)
    institution_id = current_user.institution_id
    if not current_user.is_admin and institution_id != source_run.institution_id:
        from fastapi import HTTPException
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Run does not belong to your institution")
    return services.rerun_completed_provision_run(
        db,
        run_id,
        source_run.institution_id,
        initiated_by=current_user.id,
    )


@router.post(
    "/runs/{run_id}/retry",
    response_model=ProvisionRunOut,
    status_code=status.HTTP_200_OK,
    summary="Retry a failed provisioning run",
    description="Re-executes the failed run date by reusing the failed run record. No rerun record is created.",
)
def retry_failed_run(
    run_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    source_run = services.get_run(db, run_id)
    institution_id = current_user.institution_id
    if not current_user.is_admin and institution_id != source_run.institution_id:
        from fastapi import HTTPException
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Run does not belong to your institution")
    return services.retry_failed_provision_run(
        db,
        run_id,
        source_run.institution_id,
        initiated_by=current_user.id,
    )


@router.get(
    "/runs/{run_id}/entries",
    response_model=List[ProvisionEntryOut],
    summary="List per-loan provision entries for a run",
)
def list_entries(
    run_id: UUID,
    classification_code: Optional[str] = Query(None, description="Filter by band: PASS, WATCH, SUBSTANDARD, DOUBTFUL, LOSS"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return services.list_entries(db, run_id, classification_code=classification_code, skip=skip, limit=limit)


# ── Loan Classification ───────────────────────────────────────────────────────

@router.get(
    "/loans/{loan_id}/classification",
    response_model=LoanClassificationOut,
    summary="Get the current risk classification for a loan",
)
def get_loan_classification(loan_id: UUID, db: Session = Depends(get_db)):
    cls = services.get_loan_classification(db, loan_id)
    if not cls:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="No classification found for this loan")
    return cls


@router.get(
    "/loans/{loan_id}/classification/history",
    response_model=List[LoanClassificationOut],
    summary="Get classification history for a loan",
)
def list_classification_history(
    loan_id: UUID,
    skip: int = Query(0, ge=0),
    limit: int = Query(24, ge=1, le=60),
    db: Session = Depends(get_db),
):
    return services.list_loan_classification_history(db, loan_id, skip=skip, limit=limit)


@router.get(
    "/classifications",
    response_model=List[LoanClassificationOut],
    summary="List all current loan risk classifications for an institution",
)
def list_institution_classifications(
    institution_id: UUID = Query(...),
    classification_code: Optional[str] = Query(None, description="Filter by band: PASS, WATCH, SUBSTANDARD, DOUBTFUL, LOSS"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return services.list_institution_classifications(
        db, institution_id, classification_code=classification_code, skip=skip, limit=limit
    )
