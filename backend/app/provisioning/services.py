"""
Loan Loss Provisioning Service
================================
Implements configurable BNR-style loan classification and provisioning.

Classification bands (configurable via ProvisionPolicy):
  PASS            0 DPD            1%
  WATCH           1–29 DPD          5%
  SUBSTANDARD  30–59 DPD         20%
  DOUBTFUL     60–89 DPD         50%
  LOSS          90+  DPD        100%

Flow per run:
  1. Load active ProvisionPolicies for the institution
  2. For each active/overdue/defaulted loan:
       a. Determine classification from DPD
       b. Compute required provision = (principal + interest) × rate / 100
       c. Fetch previous provision amount from last run
       d. Compute movement = required – previous
       e. Record ProvisionEntry + update LoanClassification
  3. Aggregate totals into ProvisionRun record
"""

from __future__ import annotations

import logging
import uuid
from datetime import date, datetime, timezone, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.database import LoansSessionLocal
from app.provisioning.models import (
    ProvisionPolicy, ProvisionRun, ProvisionEntry, LoanClassification
)
from app.provisioning.schemas import (
    ProvisionPolicyCreate, ProvisionPolicyUpdate,
    ProvisionRunInitiate, SeedDefaultPoliciesRequest,
    ProvisionBatchRunInitiate,
)
from app.loans.models import Loan


logger = logging.getLogger(__name__)


# ── Default BNR bands ──────────────────────────────────────────────────────────

DEFAULT_POLICIES = [
    dict(classification_code="PASS",        classification_name="Pass / Normal",
         min_dpd=0,   max_dpd=0,   provision_rate=Decimal("1")),
    dict(classification_code="WATCH",       classification_name="Watch",
         min_dpd=1,   max_dpd=29,  provision_rate=Decimal("5")),
    dict(classification_code="SUBSTANDARD", classification_name="Sub-Standard",
         min_dpd=30,  max_dpd=59,  provision_rate=Decimal("20")),
    dict(classification_code="DOUBTFUL",    classification_name="Doubtful",
         min_dpd=60,  max_dpd=89,  provision_rate=Decimal("50")),
    dict(classification_code="LOSS",        classification_name="Loss",
         min_dpd=90,  max_dpd=None, provision_rate=Decimal("100")),
]


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _quantize(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


# ── Policy management ──────────────────────────────────────────────────────────

def list_policies(db: Session, institution_id: UUID, active_only: bool = True) -> List[ProvisionPolicy]:
    q = db.query(ProvisionPolicy).filter(ProvisionPolicy.institution_id == institution_id)
    if active_only:
        q = q.filter(ProvisionPolicy.is_active == True)
    return q.order_by(ProvisionPolicy.min_dpd).all()


def create_policy(db: Session, payload: ProvisionPolicyCreate) -> ProvisionPolicy:
    existing = db.query(ProvisionPolicy).filter(
        ProvisionPolicy.institution_id == payload.institution_id,
        ProvisionPolicy.classification_code == payload.classification_code.upper(),
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Policy '{payload.classification_code}' already exists for this institution"
        )
    policy = ProvisionPolicy(
        institution_id=payload.institution_id,
        classification_code=payload.classification_code.upper(),
        classification_name=payload.classification_name,
        min_dpd=payload.min_dpd,
        max_dpd=payload.max_dpd,
        provision_rate=payload.provision_rate,
        description=payload.description,
    )
    db.add(policy)
    db.commit()
    db.refresh(policy)
    return policy


def update_policy(db: Session, policy_id: UUID, payload: ProvisionPolicyUpdate) -> ProvisionPolicy:
    policy = db.query(ProvisionPolicy).filter(ProvisionPolicy.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Policy not found")
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(policy, field, val)
    db.commit()
    db.refresh(policy)
    return policy


def delete_policy(db: Session, policy_id: UUID) -> dict:
    policy = db.query(ProvisionPolicy).filter(ProvisionPolicy.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Policy not found")
    policy.is_active = False
    db.commit()
    return {"detail": f"Policy '{policy.classification_code}' deactivated"}


def seed_default_policies(db: Session, payload: SeedDefaultPoliciesRequest) -> List[ProvisionPolicy]:
    """Seed the five default BNR classification bands for an institution."""
    if payload.overwrite:
        db.query(ProvisionPolicy).filter(
            ProvisionPolicy.institution_id == payload.institution_id
        ).update({"is_active": False})
        db.flush()

    created = []
    for band in DEFAULT_POLICIES:
        existing = db.query(ProvisionPolicy).filter(
            ProvisionPolicy.institution_id == payload.institution_id,
            ProvisionPolicy.classification_code == band["classification_code"],
        ).first()
        if existing:
            if payload.overwrite:
                for k, v in band.items():
                    setattr(existing, k, v)
                existing.is_active = True
                created.append(existing)
        else:
            policy = ProvisionPolicy(institution_id=payload.institution_id, **band)
            db.add(policy)
            created.append(policy)

    db.commit()
    for p in created:
        db.refresh(p)
    return created


# ── Classification helper ──────────────────────────────────────────────────────

def _classify(policies: List[ProvisionPolicy], dpd: int) -> Optional[ProvisionPolicy]:
    """Return the matching policy band for the given DPD, or None."""
    for p in sorted(policies, key=lambda x: x.min_dpd, reverse=True):
        if dpd >= p.min_dpd:
            if p.max_dpd is None or dpd <= p.max_dpd:
                return p
    return None


def initialize_disbursed_loan_classification(db: Session, loan: Loan) -> LoanClassification:
    """Record a newly disbursed loan as performing / PASS at zero DPD."""
    pass_policy = next(
        (
            policy
            for policy in sorted(
                db.query(ProvisionPolicy)
                .filter(
                    ProvisionPolicy.institution_id == loan.institution_id,
                    ProvisionPolicy.classification_code == "PASS",
                    ProvisionPolicy.is_active == True,
                )
                .all(),
                key=lambda policy: policy.min_dpd,
                reverse=True,
            )
            if policy.min_dpd <= 0 and (policy.max_dpd is None or policy.max_dpd >= 0)
        ),
        None,
    )
    rate = Decimal(str(pass_policy.provision_rate)) if pass_policy else Decimal("0")
    principal = Decimal(str(loan.outstanding_principal or 0))
    interest = Decimal(str(loan.outstanding_interest or 0))
    provision_base = _quantize(principal + interest)
    required_provision = _quantize(provision_base * rate / Decimal("100"))

    db.query(LoanClassification).filter(
        LoanClassification.loan_id == loan.id,
        LoanClassification.is_current == True,
    ).update({"is_current": False})

    classification = LoanClassification(
        loan_id=loan.id,
        institution_id=loan.institution_id,
        classification_date=date.today(),
        days_past_due=0,
        classification_code="PASS",
        provision_rate=rate,
        outstanding_principal=principal,
        outstanding_interest=interest,
        provision_base=provision_base,
        required_provision=required_provision,
        is_current=True,
    )
    db.add(classification)
    db.commit()
    db.refresh(classification)
    return classification


# ── Provision Run ──────────────────────────────────────────────────────────────

def list_runs(
    db: Session,
    institution_id: UUID,
    skip: int = 0,
    limit: int = 30,
) -> List[ProvisionRun]:
    return (
        db.query(ProvisionRun)
        .filter(
            ProvisionRun.institution_id == institution_id,
            ProvisionRun.rerun_of_run_id.is_(None),
        )
        .order_by(ProvisionRun.run_date.desc(), ProvisionRun.created_at.desc())
        .offset(skip).limit(limit).all()
    )


def get_run(db: Session, run_id: UUID) -> ProvisionRun:
    run = db.query(ProvisionRun).filter(ProvisionRun.id == run_id).first()
    if not run:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provision run not found")
    return run


def rerun_completed_provision_run(
    db: Session,
    run_id: UUID,
    institution_id: UUID,
    initiated_by: Optional[UUID] = None,
) -> ProvisionRun:
    """Recalculate a completed run date in a new record while retaining the original."""
    source_run = get_run(db, run_id)
    if source_run.institution_id != institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Run does not belong to your institution")
    if source_run.status_code != "COMPLETED":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only completed runs can be rerun")

    latest_completed_run = (
        db.query(ProvisionRun)
        .filter(
            ProvisionRun.institution_id == institution_id,
            ProvisionRun.status_code == "COMPLETED",
            ProvisionRun.rerun_of_run_id.is_(None),
        )
        .order_by(ProvisionRun.run_date.desc(), ProvisionRun.created_at.desc())
        .first()
    )
    if latest_completed_run is None or latest_completed_run.id != source_run.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only the latest completed provisioning run can be rerun",
        )

    policies = list_policies(db, institution_id, active_only=True)
    if not policies:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active provision policies found. Seed default policies first.",
        )

    run = ProvisionRun(
        institution_id=institution_id,
        run_date=source_run.run_date,
        rerun_of_run_id=source_run.id,
        status_code="RUNNING",
        initiated_by=initiated_by,
        started_at=_utcnow(),
    )
    db.add(run)
    db.flush()

    try:
        from sqlalchemy import func

        latest_current_date = (
            db.query(func.max(LoanClassification.classification_date))
            .filter(
                LoanClassification.institution_id == institution_id,
                LoanClassification.is_current == True,
            )
            .scalar()
        )
        _execute_run(
            db,
            run,
            policies,
            source_run.run_date,
            previous_run_id=source_run.id,
            update_current_classifications=(
                latest_current_date is None or source_run.run_date >= latest_current_date
            ),
        )
        _post_provision_run_to_gl(db, run)
        run.status_code = "COMPLETED"
        run.completed_at = _utcnow()
        db.commit()
        db.refresh(run)
        return run
    except Exception as exc:
        db.rollback()
        logger.exception("Provisioning rerun failed for original run %s", source_run.id)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Provision rerun failed: {exc}") from exc


def _post_provision_run_to_gl(db: Session, run: ProvisionRun) -> None:
    movement = _quantize(Decimal(str(run.total_provision_movement or 0)))
    if movement == 0:
        return

    from app.eod.services import enforce_eod_transaction_guard
    from app.gl.models import ChartOfAccount, JournalEntry, JournalEntryLine
    from app.gl.services import _post_lines_to_general_ledger
    from app.institution.models import Institution

    provision_entries = db.query(ProvisionEntry).filter(
        ProvisionEntry.provision_run_id == run.id
    ).all()
    if not provision_entries:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Provision run {run.id} has a non-zero movement but no provision entries.",
        )

    accounts = {
        account.code: account
        for account in db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == run.institution_id,
            ChartOfAccount.code.in_(["1251", "5521"]),
            ChartOfAccount.is_active == True,
            ChartOfAccount.is_postable == True,
        ).all()
    }
    allowance_account = accounts.get("1251")
    expense_account = accounts.get("5521")
    if not allowance_account or not expense_account:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Regulatory provision GL accounts 1251 and 5521 are missing or inactive. "
                "Remaster the standard chart of accounts before running provisioning."
            ),
        )

    institution = db.query(Institution).filter(Institution.id == run.institution_id).first()
    currency_code = (
        institution.currency_code if institution else None
    ) or allowance_account.currency_code or expense_account.currency_code
    if not currency_code:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The institution and regulatory provision GL accounts have no currency configured.",
        )
    if any(
        account.currency_code and account.currency_code != currency_code
        for account in (allowance_account, expense_account)
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Regulatory provision GL account currencies must match the institution currency.",
        )

    enforce_eod_transaction_guard(db, run.institution_id)

    amount = abs(movement)
    if movement > 0:
        expected_lines = [
            (expense_account.id, amount, Decimal("0")),
            (allowance_account.id, Decimal("0"), amount),
        ]
    else:
        expected_lines = [
            (allowance_account.id, amount, Decimal("0")),
            (expense_account.id, Decimal("0"), amount),
        ]

    journal_entry_id = uuid.uuid5(
        uuid.NAMESPACE_URL,
        f"doez-cbs:provision-run:{run.id}",
    )
    entry_number = f"JE-PROV-{run.id.hex[:22].upper()}"
    description = f"Regulatory loan provision movement for run {run.id}"
    journal_entry = db.query(JournalEntry).filter(
        JournalEntry.id == journal_entry_id
    ).first()

    if journal_entry:
        if (
            journal_entry.institution_id != run.institution_id
            or journal_entry.entry_date != run.run_date
            or journal_entry.currency_code != currency_code
            or journal_entry.description != description
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Conflicting GL journal already exists for provision run {run.id}.",
            )
        journal_lines = db.query(JournalEntryLine).filter(
            JournalEntryLine.journal_entry_id == journal_entry.id
        ).order_by(JournalEntryLine.line_number.asc()).all()
        actual_lines = [
            (
                line.gl_account_id,
                Decimal(str(line.debit_amount)),
                Decimal(str(line.credit_amount)),
            )
            for line in journal_lines
        ]
        if actual_lines != expected_lines:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"GL journal amounts do not match provision run {run.id}.",
            )
        if journal_entry.status_code == "DRAFT":
            journal_entry.posted_by = run.initiated_by
            _post_lines_to_general_ledger(db, journal_entry)
        elif journal_entry.status_code != "POSTED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"GL journal for provision run {run.id} is {journal_entry.status_code} "
                    "and cannot be reused."
                ),
            )
    else:
        entry_number_exists = db.query(JournalEntry.id).filter(
            JournalEntry.institution_id == run.institution_id,
            JournalEntry.entry_number == entry_number,
        ).first()
        if entry_number_exists:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"GL journal number {entry_number} is already in use.",
            )

        journal_entry = JournalEntry(
            id=journal_entry_id,
            institution_id=run.institution_id,
            entry_number=entry_number,
            entry_date=run.run_date,
            description=description,
            status_code="DRAFT",
            currency_code=currency_code,
            created_by=run.initiated_by,
            posted_by=run.initiated_by,
        )
        db.add(journal_entry)
        db.flush()
        for line_number, (account_id, debit, credit) in enumerate(expected_lines, start=1):
            db.add(JournalEntryLine(
                journal_entry_id=journal_entry.id,
                gl_account_id=account_id,
                line_number=line_number,
                debit_amount=debit,
                credit_amount=credit,
                narrative=f"Regulatory provision movement - {run.run_date}",
            ))
        db.flush()
        _post_lines_to_general_ledger(db, journal_entry)

    posted_at = journal_entry.posted_at or datetime.utcnow()
    for provision_entry in provision_entries:
        provision_entry.status_code = "POSTED"
        provision_entry.posted_at = posted_at
        provision_entry.journal_entry_id = journal_entry.id


def retry_failed_provision_run(
    db: Session,
    run_id: UUID,
    institution_id: UUID,
    initiated_by: Optional[UUID] = None,
) -> ProvisionRun:
    """Retry a failed run by reusing the same run record; do not create a rerun."""
    source_run = get_run(db, run_id)
    if source_run.institution_id != institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Run does not belong to your institution")
    if source_run.status_code != "FAILED":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only failed runs can be retried")

    policies = list_policies(db, institution_id, active_only=True)
    if not policies:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active provision policies found. Seed default policies first.",
        )

    run = _execute_single_provision_day(
        db=db,
        institution_id=institution_id,
        target_date=source_run.run_date,
        policies=policies,
        initiated_by=initiated_by,
        eod_run_id=source_run.eod_run_id,
    )
    db.commit()
    db.refresh(run)
    return run


def _execute_single_provision_day(
    db: Session,
    institution_id: UUID,
    target_date: date,
    policies: List[ProvisionPolicy],
    initiated_by: Optional[UUID] = None,
    eod_run_id: Optional[UUID] = None,
) -> ProvisionRun:
    """Execute provisioning calculation for a single date, cleanly recovering from prior failed runs."""
    existing = db.query(ProvisionRun).filter(
        ProvisionRun.institution_id == institution_id,
        ProvisionRun.run_date == target_date,
    ).first()

    if existing and existing.status_code == "COMPLETED":
        return existing

    if existing and existing.status_code in ["FAILED", "PENDING", "RUNNING"]:
        db.query(ProvisionEntry).filter(ProvisionEntry.provision_run_id == existing.id).delete()
        db.flush()
        run = existing
        run.status_code = "RUNNING"
        run.started_at = _utcnow()
        run.completed_at = None
        run.error_message = None
        run.initiated_by = initiated_by
    else:
        run = ProvisionRun(
            institution_id=institution_id,
            eod_run_id=eod_run_id,
            run_date=target_date,
            status_code="RUNNING",
            initiated_by=initiated_by,
            started_at=_utcnow(),
        )
        db.add(run)
        db.flush()

    try:
        _execute_run(db, run, policies, target_date)
        _post_provision_run_to_gl(db, run)
        run.status_code = "COMPLETED"
        run.completed_at = _utcnow()
        db.flush()
    except Exception as exc:
        run.status_code = "FAILED"
        run.completed_at = _utcnow()
        run.error_message = str(exc)
        db.flush()
        raise

    return run


def initiate_provision_run(
    db: Session,
    payload: ProvisionRunInitiate,
    initiated_by: Optional[UUID] = None,
) -> ProvisionRun:
    """Run provisioning for all active/overdue/defaulted loans of an institution on a given date."""
    from app.eod.services import get_business_date
    bd = get_business_date(db, payload.institution_id)
    business_day = bd.current_date if bd else date.today()

    run_date = payload.run_date or business_day

    # Pre-condition: EOD (business day) must be equal to the day we are running provisioning on
    if not payload.eod_run_id and run_date != business_day:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Provisioning Pre-condition Failed: Target provisioning date ({run_date}) "
                f"does not match the active EOD business day ({business_day}). "
                f"Loan loss provisioning can only be executed on the current active business day."
            )
        )

    existing = db.query(ProvisionRun).filter(
        ProvisionRun.institution_id == payload.institution_id,
        ProvisionRun.run_date == run_date,
        ProvisionRun.status_code == "COMPLETED",
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A completed provision run for {run_date} already exists."
        )

    policies = list_policies(db, payload.institution_id, active_only=True)
    if not policies:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active provision policies found. Seed default policies first."
        )

    try:
        run = _execute_single_provision_day(
            db=db,
            institution_id=payload.institution_id,
            target_date=run_date,
            policies=policies,
            initiated_by=initiated_by,
            eod_run_id=payload.eod_run_id,
        )
        db.commit()
        db.refresh(run)

        # Mark previous pending overdue/failed provisioning notifications as resolved
        try:
            from app.notifications.models import Notification
            db.query(Notification).filter(
                Notification.institution_id == payload.institution_id,
                Notification.activity_type == "PROVISIONING_RUN",
                Notification.status_code.in_(["SENT", "DELIVERED"]),
                Notification.subject.ilike("%Provisioning%"),
            ).update({"status_code": "READ"}, synchronize_session=False)
            db.commit()
        except Exception:
            pass

        # Dispatch completion notification
        try:
            from app.notifications.services import dispatch_in_app_notification
            dispatch_in_app_notification(
                db=db,
                institution_id=payload.institution_id,
                subject=f"[SUCCESS] Loan Provisioning Completed ({run_date})",
                body=(
                    f"Loan loss provisioning batch for {run_date} completed successfully. "
                    f"Assessed {run.total_loans_assessed} loans. Total required reserve: {run.total_required_provision}. "
                    f"Net provision movement: {run.total_provision_movement}."
                ),
                activity_type="PROVISIONING_RUN",
                action_url="/provisioning",
                required_permission="PROVISIONING_RUN_EXECUTE,PROVISIONING_RUN_CREATE,LOAN_PROVISIONING_CREATE,ACCOUNTING_",
                department_name="Risk & Compliance",
                priority_code="NORMAL",
                entity_type="provision_run",
                entity_id=run.id,
            )
            db.commit()
        except Exception:
            pass

        return run
    except Exception as exc:
        db.commit()
        try:
            failed_run = db.query(ProvisionRun).filter(
                ProvisionRun.institution_id == payload.institution_id,
                ProvisionRun.run_date == run_date,
            ).first()
            if failed_run:
                _ensure_failed_provisioning_notification(db, payload.institution_id, failed_run)
        except Exception:
            pass
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Provision run failed: {exc}"
        )


def execute_batch_provision_run(
    db: Session,
    payload: ProvisionBatchRunInitiate,
    initiated_by: Optional[UUID] = None,
) -> dict:
    """Execute loan provisioning batch sequentially across multiple dates (skipped days or monthly close)."""
    policies = list_policies(db, payload.institution_id, active_only=True)
    if not policies:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active provision policies found. Seed default policies first."
        )

    # Determine list of dates to process
    dates_to_run: List[date] = []
    if payload.dates:
        dates_to_run = sorted(set(payload.dates))
    elif payload.start_date and payload.end_date:
        curr = payload.start_date
        while curr <= payload.end_date:
            dates_to_run.append(curr)
            curr += timedelta(days=1)
    elif payload.is_monthly_batch:
        stat = get_provisioning_status(db, payload.institution_id)
        target_date = stat.get("required_month_date") or date.today()
        dates_to_run = [target_date]
    else:
        stat = get_provisioning_status(db, payload.institution_id)
        dates_to_run = stat.get("skipped_dates") or [date.today()]

    if not dates_to_run:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No skipped dates or date range found to execute batch provisioning."
        )

    executed_runs: List[ProvisionRun] = []
    total_loans = 0
    total_required = Decimal("0")
    total_movement = Decimal("0")

    for proc_date in dates_to_run:
        run = _execute_single_provision_day(
            db=db,
            institution_id=payload.institution_id,
            target_date=proc_date,
            policies=policies,
            initiated_by=initiated_by,
        )
        executed_runs.append(run)
        total_loans += run.total_loans_assessed
        total_required += run.total_required_provision
        total_movement += run.total_provision_movement

    db.commit()

    # Mark all previous pending overdue/skipped/failed notifications as resolved
    try:
        from app.notifications.models import Notification
        db.query(Notification).filter(
            Notification.institution_id == payload.institution_id,
            Notification.activity_type == "PROVISIONING_RUN",
            Notification.status_code.in_(["SENT", "DELIVERED"]),
            Notification.subject.ilike("%Provisioning%"),
        ).update({"status_code": "READ"}, synchronize_session=False)
        db.commit()
    except Exception:
        pass

    # Dispatch completion notification
    try:
        from app.notifications.services import dispatch_in_app_notification
        batch_type_str = "Monthly" if payload.is_monthly_batch else "Catch-Up"
        dispatch_in_app_notification(
            db=db,
            institution_id=payload.institution_id,
            subject=f"[SUCCESS] {batch_type_str} Loan Provisioning Completed ({len(executed_runs)} Dates)",
            body=(
                f"{batch_type_str} loan loss provisioning batch completed successfully for {len(executed_runs)} date(s) "
                f"({dates_to_run[0]} to {dates_to_run[-1]}). Assessed {total_loans} loan instances across all stages. "
                f"Total required reserves: {total_required}."
            ),
            activity_type="PROVISIONING_RUN",
            action_url="/provisioning",
            required_permission="PROVISIONING_RUN_EXECUTE,PROVISIONING_RUN_CREATE,LOAN_PROVISIONING_CREATE,ACCOUNTING_",
            department_name="Risk & Compliance",
            priority_code="NORMAL",
            entity_type="provision_run",
        )
        db.commit()
    except Exception:
        pass

    return {
        "institution_id": payload.institution_id,
        "runs_executed_count": len(executed_runs),
        "processed_dates": dates_to_run,
        "total_loans_assessed": total_loans,
        "total_required_provision": total_required,
        "total_provision_movement": total_movement,
        "runs": executed_runs,
        "message": f"Successfully executed batch provisioning across {len(executed_runs)} date(s).",
    }


_BNR_LIQUID_COLLATERAL = {
    "CASH", "FIXED_DEPOSIT", "TERM_DEPOSIT", "SAVINGS", "CASH_COLLATERAL",
    "TREASURY_BILL", "GOV_BOND", "GOVERNMENT_SECURITY", "BANK_GUARANTEE",
}
_BNR_REAL_ESTATE_COLLATERAL = {"REAL_ESTATE", "LAND", "BUILDING", "MORTGAGE", "PROPERTY"}
_BNR_MOVABLE_COLLATERAL = {"VEHICLE", "EQUIPMENT", "MACHINERY", "INVENTORY", "STOCK", "CHATTEL"}
_BNR_INELIGIBLE_COLLATERAL = {"PERSONAL_GUARANTEE", "GUARANTEE", "UNSECURED", "PROMISSORY_NOTE"}


def _collateral_effective_value(c, classification_code: str, run_date: date) -> Decimal:
    """
    Compute BNR-eligible collateral value for provisioning:
      - Cash / Deposits / Gov Securities: 100% recognized (0% haircut), even in LOSS.
      - Unsecured / Personal Guarantees: 0% recognized.
      - Expired valuation or missing required insurance: 0% recognized for non-cash collateral.
      - Real Estate / Mortgage: min(forced_sale_value, market_value * 70%) (min 30% BNR haircut); 0% in LOSS.
      - Movable Assets (Vehicles/Equipment/Stock): min(forced_sale_value, market_value * 50%) (min 50% BNR haircut); 0% in LOSS.
    """
    ctype = (getattr(c, "collateral_type_code", None) or "").strip().upper()
    if ctype in _BNR_INELIGIBLE_COLLATERAL:
        return Decimal("0")

    is_liquid = ctype in _BNR_LIQUID_COLLATERAL
    if classification_code == "LOSS" and not is_liquid:
        return Decimal("0")

    if not is_liquid:
        val_exp = getattr(c, "valuation_expiry_date", None)
        if val_exp and val_exp < run_date:
            return Decimal("0")
        if getattr(c, "insurance_required", False):
            ins_exp = getattr(c, "insurance_expiry_date", None)
            if not getattr(c, "is_insured", False) or (ins_exp and ins_exp < run_date):
                return Decimal("0")

    mv = Decimal(str(getattr(c, "market_value", 0) or 0))
    fsv = Decimal(str(getattr(c, "forced_sale_value", 0) or 0))
    nav = Decimal(str(getattr(c, "net_appraised_value", 0) or 0))
    est = Decimal(str(getattr(c, "estimated_value", 0) or 0))
    haircut = Decimal(str(getattr(c, "haircut_percentage", 0) or 0))

    if is_liquid:
        for v in (fsv, nav, mv, est):
            if v > 0:
                return _quantize(v)
        return Decimal("0")

    if ctype in _BNR_REAL_ESTATE_COLLATERAL:
        min_haircut = max(haircut, Decimal("30"))
        bnr_cap = _quantize(mv * (Decimal("100") - min_haircut) / Decimal("100")) if mv > 0 else Decimal("0")
        raw = fsv if fsv > 0 else (nav if nav > 0 else (bnr_cap if bnr_cap > 0 else est))
        return _quantize(min(raw, bnr_cap)) if (bnr_cap > 0 and raw > 0) else _quantize(max(raw, Decimal("0")))

    if ctype in _BNR_MOVABLE_COLLATERAL:
        min_haircut = max(haircut, Decimal("50"))
        bnr_cap = _quantize(mv * (Decimal("100") - min_haircut) / Decimal("100")) if mv > 0 else Decimal("0")
        raw = fsv if fsv > 0 else (nav if nav > 0 else (bnr_cap if bnr_cap > 0 else est))
        return _quantize(min(raw, bnr_cap)) if (bnr_cap > 0 and raw > 0) else _quantize(max(raw, Decimal("0")))

    # Other tangible collateral: apply at least 30% BNR haircut if market_value exists
    min_haircut = max(haircut, Decimal("30"))
    if fsv > 0:
        return _quantize(fsv)
    if nav > 0:
        return _quantize(nav)
    if mv > 0:
        return _quantize(mv * (Decimal("100") - min_haircut) / Decimal("100"))
    return _quantize(est) if est > 0 else Decimal("0")


def _execute_run(
    db: Session,
    run: ProvisionRun,
    policies: List[ProvisionPolicy],
    run_date: date,
    previous_run_id: Optional[UUID] = None,
    update_current_classifications: bool = True,
) -> None:
    """Core provisioning loop — iterates all eligible loans using BNR collateral rules."""
    from sqlalchemy import or_
    from app.loans.models import LoanCollateral

    raw_collaterals_by_loan: dict[str, list] = {}

    with LoansSessionLocal() as loans_db:
        loans = (
            loans_db.query(Loan)
            .filter(
                Loan.institution_id == run.institution_id,
                Loan.status_code.in_(["ACTIVE", "OVERDUE", "DEFAULTED"]),
            )
            .all()
        )
        if loans:
            loan_ids = [ln.id for ln in loans]
            app_ids = [ln.application_id for ln in loans if getattr(ln, "application_id", None)]
            coll_filters = [LoanCollateral.loan_id.in_(loan_ids)]
            if app_ids:
                coll_filters.append(LoanCollateral.loan_application_id.in_(app_ids))
            collaterals = (
                loans_db.query(LoanCollateral)
                .filter(
                    or_(*coll_filters),
                    LoanCollateral.is_released == False,
                    ~LoanCollateral.status_code.in_(["RELEASED", "CANCELLED", "EXPIRED"]),
                )
                .all()
            )
            seen_per_loan: dict[str, set] = {}
            app_to_loan = {str(ln.application_id): str(ln.id) for ln in loans if getattr(ln, "application_id", None)}
            for c in collaterals:
                lid = str(c.loan_id) if c.loan_id else app_to_loan.get(str(c.loan_application_id))
                if not lid:
                    continue
                bucket = seen_per_loan.setdefault(lid, set())
                if c.id in bucket:
                    continue
                bucket.add(c.id)
                loans_db.expunge(c)
                raw_collaterals_by_loan.setdefault(lid, []).append(c)

    # Previous provision per loan from last completed run
    prev_provisions: dict[str, Decimal] = _load_previous_provisions(
        db,
        run.institution_id,
        before_date=run_date,
        previous_run_id=previous_run_id,
    )

    # Classification counters & totals
    counts: dict[str, int] = {
        "PASS": 0, "WATCH": 0, "SUBSTANDARD": 0, "DOUBTFUL": 0, "LOSS": 0
    }
    prov_totals: dict[str, Decimal] = {k: Decimal("0") for k in counts}

    total_base = Decimal("0")
    total_required = Decimal("0")
    total_existing = Decimal("0")
    total_movement = Decimal("0")

    for loan in loans:
        dpd = loan.days_past_due or 0
        policy = _classify(policies, dpd)

        if policy is None:
            raise ValueError(
                f"No active provisioning policy covers loan {loan.loan_number} at {dpd} DPD."
            )
        code = policy.classification_code
        rate = Decimal(str(policy.provision_rate))
        policy_id = policy.id

        principal = Decimal(str(loan.outstanding_principal or 0))
        interest = Decimal(str(loan.outstanding_interest or 0))
        gross_exposure = _quantize(principal + interest)
        if code == "PASS":
            # BNR regulation: general provision on performing (PASS) loans applies to gross exposure
            base = gross_exposure
        else:
            eligible_collateral = sum(
                (_collateral_effective_value(c, code, run_date) for c in raw_collaterals_by_loan.get(str(loan.id), [])),
                Decimal("0"),
            )
            base = _quantize(max(Decimal("0"), gross_exposure - eligible_collateral))
        required = _quantize(base * rate / Decimal("100"))
        previous = prev_provisions.get(str(loan.id), Decimal("0"))
        movement = _quantize(required - previous)

        # Record entry
        entry = ProvisionEntry(
            provision_run_id=run.id,
            loan_id=loan.id,
            institution_id=run.institution_id,
            policy_id=policy_id,
            run_date=run_date,
            days_past_due=dpd,
            classification_code=code,
            outstanding_principal=principal,
            outstanding_interest=interest,
            provision_base=base,
            provision_rate=rate,
            required_provision=required,
            previous_provision=previous,
            provision_movement=movement,
            status_code="COMPUTED",
        )
        db.add(entry)

        if update_current_classifications:
            db.query(LoanClassification).filter(
                LoanClassification.loan_id == loan.id,
                LoanClassification.is_current == True,
            ).update({"is_current": False})

            db.add(LoanClassification(
                loan_id=loan.id,
                institution_id=run.institution_id,
                classification_date=run_date,
                days_past_due=dpd,
                classification_code=code,
                provision_rate=rate,
                outstanding_principal=principal,
                outstanding_interest=interest,
                provision_base=base,
                required_provision=required,
                is_current=True,
            ))

        # Accumulate totals
        band = code if code in counts else "PASS"
        counts[band] += 1
        prov_totals[band] += required
        total_base += base
        total_required += required
        total_existing += previous
        total_movement += movement

    # Write aggregates back to the run
    run.total_loans_assessed = len(loans)
    run.total_provision_base = _quantize(total_base)
    run.total_required_provision = _quantize(total_required)
    run.total_existing_provision = _quantize(total_existing)
    run.total_provision_movement = _quantize(total_movement)

    run.pass_count = counts["PASS"]
    run.watch_count = counts["WATCH"]
    run.substandard_count = counts["SUBSTANDARD"]
    run.doubtful_count = counts["DOUBTFUL"]
    run.loss_count = counts["LOSS"]

    run.pass_provision = _quantize(prov_totals["PASS"])
    run.watch_provision = _quantize(prov_totals["WATCH"])
    run.substandard_provision = _quantize(prov_totals["SUBSTANDARD"])
    run.doubtful_provision = _quantize(prov_totals["DOUBTFUL"])
    run.loss_provision = _quantize(prov_totals["LOSS"])

    db.flush()


def _load_previous_provisions(
    db: Session,
    institution_id: UUID,
    before_date: Optional[date] = None,
    previous_run_id: Optional[UUID] = None,
) -> dict[str, Decimal]:
    """Return the most recent required provision before the target run date."""
    if previous_run_id is not None:
        entries = (
            db.query(ProvisionEntry.loan_id, ProvisionEntry.required_provision)
            .filter(
                ProvisionEntry.provision_run_id == previous_run_id,
                ProvisionEntry.institution_id == institution_id,
            )
            .all()
        )
        return {str(e.loan_id): Decimal(str(e.required_provision)) for e in entries}

    # Subquery: last completed run date
    from sqlalchemy import func
    last_run_query = db.query(func.max(ProvisionRun.run_date)).filter(
        ProvisionRun.institution_id == institution_id,
        ProvisionRun.status_code == "COMPLETED",
        ProvisionRun.rerun_of_run_id.is_(None),
    )
    if before_date is not None:
        last_run_query = last_run_query.filter(ProvisionRun.run_date < before_date)
    last_run = last_run_query.scalar()
    if not last_run:
        return {}

    last_run_record = (
        db.query(ProvisionRun)
        .filter(
            ProvisionRun.institution_id == institution_id,
            ProvisionRun.run_date == last_run,
            ProvisionRun.status_code == "COMPLETED",
            ProvisionRun.rerun_of_run_id.is_(None),
        )
        .order_by(ProvisionRun.created_at.desc())
        .first()
    )
    if not last_run_record:
        return {}

    entries = (
        db.query(ProvisionEntry.loan_id, ProvisionEntry.required_provision)
        .filter(ProvisionEntry.provision_run_id == last_run_record.id)
        .all()
    )
    return {str(e.loan_id): Decimal(str(e.required_provision)) for e in entries}


# ── Entries / Classification Queries ──────────────────────────────────────────

def list_entries(
    db: Session,
    run_id: UUID,
    classification_code: Optional[str] = None,
    skip: int = 0,
    limit: int = 100,
) -> List[ProvisionEntry]:
    q = db.query(ProvisionEntry).filter(ProvisionEntry.provision_run_id == run_id)
    if classification_code:
        q = q.filter(ProvisionEntry.classification_code == classification_code.upper())
    return q.offset(skip).limit(limit).all()


def get_loan_classification(db: Session, loan_id: UUID) -> Optional[LoanClassification]:
    return (
        db.query(LoanClassification)
        .filter(
            LoanClassification.loan_id == loan_id,
            LoanClassification.is_current == True,
        )
        .first()
    )


def list_loan_classification_history(
    db: Session,
    loan_id: UUID,
    skip: int = 0,
    limit: int = 24,
) -> List[LoanClassification]:
    return (
        db.query(LoanClassification)
        .filter(LoanClassification.loan_id == loan_id)
        .order_by(LoanClassification.classification_date.desc())
        .offset(skip).limit(limit).all()
    )


def list_institution_classifications(
    db: Session,
    institution_id: UUID,
    classification_code: Optional[str] = None,
    skip: int = 0,
    limit: int = 100,
) -> List[LoanClassification]:
    q = db.query(LoanClassification).filter(
        LoanClassification.institution_id == institution_id,
        LoanClassification.is_current == True,
    )
    if classification_code and classification_code.upper() != "ALL":
        q = q.filter(LoanClassification.classification_code == classification_code.upper())
    return q.order_by(LoanClassification.days_past_due.desc(), LoanClassification.required_provision.desc()).offset(skip).limit(limit).all()


# ── Provisioning Overdue & Failure Notifications ───────────────────────────────

def _ensure_overdue_provisioning_notification(
    db: Session,
    institution_id: UUID,
    overdue_days: int,
    latest_run_date: Optional[date],
    business_date: date,
) -> None:
    """
    Deliver an urgent in-app alert to users with permissions to execute loan provisioning
    when days have passed without running provisioning. De-duplicated within 12 hours for same overdue days count.
    """
    try:
        from app.notifications.models import Notification
        from app.notifications.services import dispatch_in_app_notification

        threshold = datetime.utcnow() - timedelta(hours=12)
        existing = (
            db.query(Notification)
            .filter(
                Notification.institution_id == institution_id,
                Notification.activity_type == "PROVISIONING_RUN",
                Notification.subject.ilike(f"%{overdue_days} Day(s) Passed Without Running%"),
                Notification.created_at >= threshold,
            )
            .first()
        )
        if existing:
            return

        subject = f"[ALERT] Loan Provisioning Pending: {overdue_days} Day(s) Passed Without Running — Execute Batch"
        body = (
            f"Loan loss provisioning (IFRS 9 / BNR classification) has not executed for {overdue_days} day(s) "
            f"(Last Run: {latest_run_date or 'None'}, Business Date: {business_date}). "
            f"Credit risk reserves and regulatory staging must be recalculated. "
            f"Authorized personnel must execute the provisioning batch now."
        )
        dispatch_in_app_notification(
            db=db,
            institution_id=institution_id,
            subject=subject,
            body=body,
            activity_type="PROVISIONING_RUN",
            action_url="/provisioning",
            required_permission="PROVISIONING_RUN_EXECUTE,PROVISIONING_RUN_CREATE,LOAN_PROVISIONING_CREATE,ACCOUNTING_",
            department_name="Risk & Compliance",
            priority_code="URGENT",
            category_code="SYSTEM_ALERT",
            entity_type="provision_run",
        )
        db.commit()
    except Exception as exc:
        print(f"[Provisioning Overdue Notification Notice]: {exc}")


def _ensure_monthly_batch_notification(
    db: Session,
    institution_id: UUID,
    month_name: str,
    target_date: date,
) -> None:
    """
    Deliver an urgent in-app alert to authorized users when a new month has started
    requiring mandatory monthly loan loss provisioning batch execution for prior month-end.
    De-duplicated within 12 hours.
    """
    try:
        from app.notifications.models import Notification
        from app.notifications.services import dispatch_in_app_notification

        threshold = datetime.utcnow() - timedelta(hours=12)
        existing = (
            db.query(Notification)
            .filter(
                Notification.institution_id == institution_id,
                Notification.activity_type == "PROVISIONING_RUN",
                Notification.subject.ilike(f"%Monthly Loan Provisioning Batch Required: {month_name}%"),
                Notification.created_at >= threshold,
            )
            .first()
        )
        if existing:
            return

        subject = f"[ALERT] Monthly Loan Provisioning Batch Required: {month_name} Month-End Close"
        body = (
            f"A new month has started. Regulatory compliance and accounting guidelines require executing the monthly loan provisioning batch for {month_name} (effective {target_date}). "
            f"Credit loss reserves and BNR risk classification must be closed for {month_name}. Authorized personnel must execute the monthly batch now."
        )
        dispatch_in_app_notification(
            db=db,
            institution_id=institution_id,
            subject=subject,
            body=body,
            activity_type="PROVISIONING_RUN",
            action_url="/provisioning",
            required_permission="PROVISIONING_RUN_EXECUTE,PROVISIONING_RUN_CREATE,LOAN_PROVISIONING_CREATE,ACCOUNTING_",
            department_name="Risk & Compliance",
            priority_code="URGENT",
            category_code="SYSTEM_ALERT",
            entity_type="provision_run",
        )
        db.commit()
    except Exception as exc:
        print(f"[Provisioning Monthly Batch Notification Notice]: {exc}")


def _ensure_skipped_days_provisioning_notification(
    db: Session,
    institution_id: UUID,
    skipped_count: int,
    skipped_dates: List[date],
) -> None:
    """
    Deliver an urgent in-app alert to authorized users when multiple skipped days are detected.
    De-duplicated within 12 hours.
    """
    try:
        from app.notifications.models import Notification
        from app.notifications.services import dispatch_in_app_notification

        threshold = datetime.utcnow() - timedelta(hours=12)
        existing = (
            db.query(Notification)
            .filter(
                Notification.institution_id == institution_id,
                Notification.activity_type == "PROVISIONING_RUN",
                Notification.subject.ilike(f"%{skipped_count} Skipped Day(s)%"),
                Notification.created_at >= threshold,
            )
            .first()
        )
        if existing:
            return

        date_summary = f"{skipped_dates[0]} to {skipped_dates[-1]}" if len(skipped_dates) > 1 else str(skipped_dates[0])
        subject = f"[ALERT] Loan Provisioning Backlog Detected: {skipped_count} Skipped Day(s) — Execute Batch"
        body = (
            f"The system detected {skipped_count} skipped day(s) without loan provisioning ({date_summary}). "
            f"Credit risk staging and loan reserve adjustments are out of sequence. Authorized personnel must execute the catch-up batch now."
        )
        dispatch_in_app_notification(
            db=db,
            institution_id=institution_id,
            subject=subject,
            body=body,
            activity_type="PROVISIONING_RUN",
            action_url="/provisioning",
            required_permission="PROVISIONING_RUN_EXECUTE,PROVISIONING_RUN_CREATE,LOAN_PROVISIONING_CREATE,ACCOUNTING_",
            department_name="Risk & Compliance",
            priority_code="URGENT",
            category_code="SYSTEM_ALERT",
            entity_type="provision_run",
        )
        db.commit()
    except Exception as exc:
        print(f"[Provisioning Skipped Days Notification Notice]: {exc}")


def _ensure_failed_provisioning_notification(
    db: Session,
    institution_id: UUID,
    failed_run: ProvisionRun,
) -> None:
    """
    Deliver an urgent in-app alert to authorized users when a loan provisioning run failed to execute.
    """
    try:
        from app.notifications.models import Notification
        from app.notifications.services import dispatch_in_app_notification

        existing = (
            db.query(Notification)
            .filter(
                Notification.institution_id == institution_id,
                Notification.activity_type == "PROVISIONING_RUN",
                Notification.entity_id == failed_run.id,
                Notification.subject.ilike("%Loan Provisioning Failed%"),
            )
            .first()
        )
        if existing:
            return

        subject = f"[CRITICAL] Loan Provisioning Failed: {failed_run.run_date} — Execute Batch"
        body = (
            f"Loan provisioning batch execution for date {failed_run.run_date} failed to execute. "
            f"Reason: {failed_run.error_message or 'Execution terminated unexpectedly'}. "
            f"Loss reserve computations and credit risk staging are out of sync. Please execute the batch again."
        )
        dispatch_in_app_notification(
            db=db,
            institution_id=institution_id,
            subject=subject,
            body=body,
            activity_type="PROVISIONING_RUN",
            action_url="/provisioning",
            required_permission="PROVISIONING_RUN_EXECUTE,PROVISIONING_RUN_CREATE,LOAN_PROVISIONING_CREATE,ACCOUNTING_",
            department_name="Risk & Compliance",
            priority_code="URGENT",
            category_code="SYSTEM_ALERT",
            entity_type="provision_run",
            entity_id=failed_run.id,
        )
        db.commit()
    except Exception as exc:
        print(f"[Provisioning Failure Notification Notice]: {exc}")


def get_provisioning_status(db: Session, institution_id: UUID) -> dict:
    """
    Compute real-time provisioning operational status, overdue backlog, skipped days,
    and mandatory monthly batch requirements. Dispatches alerts to authorized personnel.
    """
    from app.eod.services import get_business_date
    bd = get_business_date(db, institution_id)
    today_utc = date.today()

    latest_completed = (
        db.query(ProvisionRun)
        .filter(
            ProvisionRun.institution_id == institution_id,
            ProvisionRun.status_code == "COMPLETED",
        )
        .order_by(ProvisionRun.run_date.desc(), ProvisionRun.created_at.desc())
        .first()
    )

    latest_run = (
        db.query(ProvisionRun)
        .filter(ProvisionRun.institution_id == institution_id)
        .order_by(ProvisionRun.run_date.desc(), ProvisionRun.created_at.desc())
        .first()
    )

    latest_run_failed = bool(latest_run and latest_run.status_code == "FAILED")
    latest_run_error = latest_run.error_message if latest_run_failed else None
    latest_run_id = latest_run.id if latest_run else None
    latest_run_date = latest_run.run_date if latest_run else None
    latest_run_status = latest_run.status_code if latest_run else None

    with LoansSessionLocal() as loans_db:
        active_loans_count = (
            loans_db.query(Loan)
            .filter(
                Loan.institution_id == institution_id,
                Loan.status_code.in_(["ACTIVE", "OVERDUE", "DEFAULTED"]),
            )
            .count()
        )

    # 1. Calculate Completed Runs in Window & Detect Skipped Dates
    lookback_days = 60
    window_start = bd.current_date - timedelta(days=lookback_days)

    completed_runs_in_window = (
        db.query(ProvisionRun.run_date)
        .filter(
            ProvisionRun.institution_id == institution_id,
            ProvisionRun.status_code == "COMPLETED",
            ProvisionRun.run_date >= window_start,
            ProvisionRun.run_date <= bd.current_date,
        )
        .all()
    )
    completed_dates = {r[0] for r in completed_runs_in_window}

    earliest_completed = (
        db.query(ProvisionRun.run_date)
        .filter(
            ProvisionRun.institution_id == institution_id,
            ProvisionRun.status_code == "COMPLETED",
        )
        .order_by(ProvisionRun.run_date.asc())
        .first()
    )

    skipped_dates: List[date] = []
    if active_loans_count > 0:
        if earliest_completed:
            scan_start = max(earliest_completed[0], bd.current_date - timedelta(days=30))
        else:
            scan_start = bd.current_date - timedelta(days=7)

        curr = scan_start
        while curr <= bd.current_date:
            if curr not in completed_dates:
                skipped_dates.append(curr)
            curr += timedelta(days=1)

    skipped_days_count = len(skipped_dates)

    # 2. Check Monthly Batch Requirement
    # Every new month, system requires user to run monthly batch for the prior month-end.
    first_day_of_current_month = bd.current_date.replace(day=1)
    last_day_of_prior_month = first_day_of_current_month - timedelta(days=1)
    required_month_name = last_day_of_prior_month.strftime("%B %Y")
    required_month_date = last_day_of_prior_month

    prior_month_completed = (
        db.query(ProvisionRun)
        .filter(
            ProvisionRun.institution_id == institution_id,
            ProvisionRun.run_date == last_day_of_prior_month,
            ProvisionRun.status_code == "COMPLETED",
        )
        .first()
    )

    monthly_batch_completed = bool(prior_month_completed)
    is_monthly_batch_required = False

    if active_loans_count > 0 and not monthly_batch_completed:
        is_monthly_batch_required = True

    # 3. Overall Overdue calculation
    is_overdue = False
    overdue_days = 0
    can_execute = True
    lockout_reason = None

    if active_loans_count > 0:
        if latest_completed:
            if bd.current_date > latest_completed.run_date:
                is_overdue = True
                overdue_days = (bd.current_date - latest_completed.run_date).days
        else:
            is_overdue = True
            overdue_days = max(1, skipped_days_count)

    if latest_run and latest_run.status_code == "RUNNING":
        can_execute = False
        lockout_reason = "A loan provisioning batch run is currently active and processing."
    elif is_monthly_batch_required:
        lockout_reason = (
            f"Monthly loan loss provisioning batch is required for {required_month_name} "
            f"(Month-End Date: {required_month_date}). Please execute the monthly batch."
        )
    elif skipped_days_count > 0:
        lockout_reason = (
            f"Loan provisioning has {skipped_days_count} skipped day(s) "
            f"({skipped_dates[0]} to {skipped_dates[-1]}). Please execute the batch catch-up."
        )
    elif is_overdue:
        lockout_reason = (
            f"Loan provisioning has not executed for {overdue_days} day(s) "
            f"(Last Run: {latest_completed.run_date if latest_completed else 'Never'}, Business Date: {bd.current_date}). "
            f"Portfolio reserves and IFRS 9 staging must be recalculated."
        )
    elif latest_run_failed:
        lockout_reason = (
            f"Previous loan provisioning batch run failed on date {latest_run.run_date}. "
            f"Error: {latest_run_error}. Please retry the batch calculation."
        )

    # 4. Deliver in-app alert messages to authorized users
    if is_monthly_batch_required:
        _ensure_monthly_batch_notification(db, institution_id, required_month_name, required_month_date)

    if skipped_days_count > 0:
        _ensure_skipped_days_provisioning_notification(db, institution_id, skipped_days_count, skipped_dates)
    elif is_overdue:
        _ensure_overdue_provisioning_notification(
            db, institution_id, overdue_days,
            latest_completed.run_date if latest_completed else None,
            bd.current_date,
        )
    elif latest_run_failed and latest_run:
        _ensure_failed_provisioning_notification(db, institution_id, latest_run)

    return {
        "institution_id": institution_id,
        "business_date": bd.current_date,
        "system_date": today_utc,
        "latest_run_id": latest_run_id,
        "latest_run_date": latest_run_date,
        "latest_run_status": latest_run_status,
        "latest_run_failed": latest_run_failed,
        "latest_run_error": latest_run_error,
        "is_overdue": is_overdue,
        "overdue_days": overdue_days,
        "skipped_dates": skipped_dates,
        "skipped_days_count": skipped_days_count,
        "active_loans_count": active_loans_count,
        "can_execute": can_execute,
        "lockout_reason": lockout_reason,
        "is_monthly_batch_required": is_monthly_batch_required,
        "required_month_name": required_month_name,
        "required_month_date": required_month_date,
        "monthly_batch_completed": monthly_batch_completed,
    }
