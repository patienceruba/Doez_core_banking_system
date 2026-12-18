"""
EOD (End-of-Day) Processing Service
====================================
Orchestrates the full EOD pipeline for an institution on a given business date.

Pipeline Steps (in order):
  1.  LOCK_BUSINESS_DATE    – Flag institution as EOD in progress
  2.  INTEREST_ACCRUAL      – Accrue daily interest on active CASA / deposit accounts
  3.  LOAN_DPD_UPDATE       – Refresh Days-Past-Due for all active loans
  4.  LOAN_PENALTY_ACCRUAL  – Accrue daily penalties on overdue loans
  5.  DORMANCY_CHECK        – Mark inactive accounts as DORMANT
  6.  BALANCE_SNAPSHOT      – Take an EOD balance snapshot of all accounts
  7.  ADVANCE_BUSINESS_DATE – Roll the institution's business date forward
"""

import uuid
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Iterator, List, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import case, func
from sqlalchemy.orm import Session

from app.eod.models import (
    EODRun, EODRunStep,
    InterestAccrual, LoanPenaltyAccrual,
    DormancyEvent, EODBalanceSnapshot,
)
from app.system.models import BusinessDate
from app.account.models import Account, AccountBalance, AccountProduct
from app.loans.models import Loan


# ── Helpers ────────────────────────────────────────────────────────────────────

_EOD_STEPS = [
    (1,  "LOCK_BUSINESS_DATE",      "Lock business date & flag EOD in progress"),
    (2,  "INTEREST_ACCRUAL",        "Accrue daily interest on active accounts"),
    (3,  "LOAN_DPD_UPDATE",         "Update Days Past Due on active loans"),
    (4,  "LOAN_PENALTY_ACCRUAL",    "Accrue daily penalties on overdue loans"),
    (5,  "LOAN_AUTO_REPAYMENT",     "Collect due loan installments under active mandates"),
    (6,  "DORMANCY_CHECK",          "Mark inactive accounts as dormant"),
    (7,  "MONTHLY_MAINTENANCE_FEE", "Charge monthly account maintenance fees"),
    (8,  "BALANCE_SNAPSHOT",        "Capture end-of-day balance snapshot"),
    (9,  "ADVANCE_BUSINESS_DATE",   "Advance institution business date"),
]

_UNPAID_SCHEDULE_LINE_STATUSES = ("PENDING", "PARTIALLY_PAID", "OVERDUE")
_EOD_TRANSACTION_CONTEXT_KEY = "_eod_transaction_context"


@contextmanager
def eod_transaction_context(
    db: Session,
    institution_id: UUID,
    eod_run_id: UUID,
) -> Iterator[None]:
    previous_context = db.info.get(_EOD_TRANSACTION_CONTEXT_KEY)
    db.info[_EOD_TRANSACTION_CONTEXT_KEY] = (institution_id, eod_run_id)
    try:
        yield
    finally:
        if previous_context is None:
            db.info.pop(_EOD_TRANSACTION_CONTEXT_KEY, None)
        else:
            db.info[_EOD_TRANSACTION_CONTEXT_KEY] = previous_context


def _step(eod_run: EODRun, step_code: str) -> EODRunStep:
    return next((s for s in eod_run.steps if s.step_code == step_code), None)


def _start_step(db: Session, step: EODRunStep) -> None:
    step.status_code = "RUNNING"
    step.started_at = datetime.utcnow()
    db.flush()


def _finish_step(db: Session, step: EODRunStep, records: int = 0) -> None:
    step.status_code = "COMPLETED"
    step.completed_at = datetime.utcnow()
    step.records_processed = records
    db.flush()


def _fail_step(db: Session, step: EODRunStep, error: str) -> None:
    step.status_code = "FAILED"
    step.completed_at = datetime.utcnow()
    step.error_message = error
    db.flush()


def _daily_interest(balance: Decimal, annual_rate: Decimal) -> Decimal:
    """Simple daily interest = balance × rate / 365, rounded to 4dp."""
    if annual_rate <= 0 or balance <= 0:
        return Decimal("0")
    daily = (balance * annual_rate / Decimal("100") / Decimal("365"))
    return daily.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


# ── Daily Batch Notification Safeguards ───────────────────────────────────────

def _ensure_overdue_eod_notification(
    db: Session,
    institution_id: UUID,
    bd: BusinessDate,
    overdue_days: int,
    today_utc: date,
) -> None:
    """
    Deliver an urgent in-app alert to users with permissions to execute daily batch (EOD)
    when days have passed without running. De-duplicated within 12 hours for the same overdue days count.
    """
    try:
        from app.notifications.models import Notification
        from app.notifications.services import dispatch_in_app_notification

        threshold = datetime.utcnow() - timedelta(hours=12)
        existing = (
            db.query(Notification)
            .filter(
                Notification.institution_id == institution_id,
                Notification.activity_type == "EOD_BATCH",
                Notification.subject.ilike(f"%{overdue_days} Day(s) Passed Without Running%"),
                Notification.created_at >= threshold,
            )
            .first()
        )
        if existing:
            return

        subject = f"[ALERT] Daily Batch Pending: {overdue_days} Day(s) Passed Without Running — Execute Batch"
        body = (
            f"Daily batch processing has not executed for {overdue_days} day(s) "
            f"(Active Business Date: {bd.current_date}, Calendar Date: {today_utc}). "
            f"Financial operations, disbursements, and transaction postings are locked. "
            f"Authorized personnel must execute the batch catch-up immediately."
        )
        dispatch_in_app_notification(
            db=db,
            institution_id=institution_id,
            subject=subject,
            body=body,
            activity_type="EOD_BATCH",
            action_url="/eod",
            required_permission="ACCOUNTING_,SYSTEM_EOD_,INSTITUTION_BUSINESSDATE_CLOSE",
            department_name="Finance & General Ledger",
            priority_code="URGENT",
            category_code="SYSTEM_ALERT",
            entity_type="business_date",
            entity_id=bd.id,
        )
        db.commit()
    except Exception as exc:
        print(f"[EOD Overdue Notification Notice]: {exc}")


def _ensure_failed_eod_notification(
    db: Session,
    institution_id: UUID,
    failed_run: EODRun,
) -> None:
    """
    Deliver an urgent in-app alert to authorized users when a daily batch run failed to execute.
    """
    try:
        from app.notifications.models import Notification
        from app.notifications.services import dispatch_in_app_notification

        existing = (
            db.query(Notification)
            .filter(
                Notification.institution_id == institution_id,
                Notification.activity_type == "EOD_BATCH",
                Notification.entity_id == failed_run.id,
                Notification.subject.ilike("%Daily Batch Failed%"),
            )
            .first()
        )
        if existing:
            return

        subject = f"[CRITICAL] Daily Batch Failed: {failed_run.business_date} — Execute Batch"
        body = (
            f"Daily batch execution for business date {failed_run.business_date} failed to execute. "
            f"Reason: {failed_run.error_message or 'Execution terminated unexpectedly'}. "
            f"Financial operations are restricted until resolved. Authorized personnel must execute the batch again."
        )
        dispatch_in_app_notification(
            db=db,
            institution_id=institution_id,
            subject=subject,
            body=body,
            activity_type="EOD_BATCH",
            action_url="/eod",
            required_permission="ACCOUNTING_,SYSTEM_EOD_,INSTITUTION_BUSINESSDATE_CLOSE",
            department_name="Finance & General Ledger",
            priority_code="URGENT",
            category_code="SYSTEM_ALERT",
            entity_type="eod_run",
            entity_id=failed_run.id,
        )
        db.commit()
    except Exception as exc:
        print(f"[EOD Failure Notification Notice]: {exc}")


# ── Business Date & Transaction Guard ──────────────────────────────────────────

def get_business_date(db: Session, institution_id: UUID) -> BusinessDate:
    bd = (
        db.query(BusinessDate)
        .filter(
            BusinessDate.institution_id == institution_id,
            BusinessDate.branch_id.is_(None),  # institution-level record
        )
        .first()
    )
    if not bd:
        # Auto-initialise on first call
        bd = BusinessDate(
            institution_id=institution_id,
            current_date=date.today(),
            status_code="OPEN",
            opened_at=datetime.utcnow(),
        )
        db.add(bd)
        db.commit()
        db.refresh(bd)

    # Compute real-time EOD overdue metrics & transaction posting status
    today_utc = date.today()
    if bd.current_date > today_utc:
        # Core banking rule: business date must never exceed system date
        bd.previous_date = bd.current_date
        bd.current_date = today_utc
        bd.status_code = "OPEN"
        bd.opened_at = datetime.utcnow()
        db.commit()
        db.refresh(bd)

    # Core banking synchronization rule:
    # If EOD was already completed for bd.current_date (or later), that business day is officially closed!
    # If the real calendar date (today_utc) has arrived or moved forward, automatically advance the
    # active business date forward to the next business day (up to today_utc) so the institution is open
    # for business on the current calendar day and not erroneously locked out as 'overdue'.
    latest_completed_eod = (
        db.query(EODRun)
        .filter(
            EODRun.institution_id == institution_id,
            EODRun.status_code == "COMPLETED",
        )
        .order_by(EODRun.business_date.desc())
        .first()
    )

    if latest_completed_eod and latest_completed_eod.business_date >= bd.current_date and today_utc > bd.current_date:
        target_date = min(today_utc, latest_completed_eod.business_date + timedelta(days=1))
        if target_date > bd.current_date:
            bd.previous_date = bd.current_date
            bd.current_date = target_date
            bd.status_code = "OPEN"
            bd.opened_at = datetime.utcnow()
            db.commit()
            db.refresh(bd)

    # Automatically catch up any due completed monthly account maintenance fees
    try:
        from app.fees.services import charge_monthly_maintenance_fees
        charge_monthly_maintenance_fees(
            db=db,
            institution_id=institution_id,
            processing_date=bd.current_date,
            catch_up_missed_months=True,
            auto_commit=True,
        )
    except Exception as maint_err:
        print(f"[EOD Monthly Maintenance Auto-Catchup Notice]: {maint_err}")

    is_overdue = False
    overdue_days = 0
    can_transact = True
    lockout_reason = None

    # Check the latest run record for this institution to detect failures
    latest_run = (
        db.query(EODRun)
        .filter(EODRun.institution_id == institution_id)
        .order_by(EODRun.created_at.desc())
        .first()
    )
    active_run = db.query(EODRun).filter(
        EODRun.institution_id == institution_id,
        EODRun.status_code.in_(["RUNNING", "PENDING", "INITIATED", "IN_PROGRESS"]),
    ).first()
    if (
        bd.status_code == "EOD_RUNNING"
        and not active_run
        and latest_run
        and latest_run.status_code in ("FAILED", "COMPLETED", "ROLLED_BACK")
    ):
        bd.status_code = "OPEN"
        bd.opened_at = datetime.utcnow()
        db.commit()
        db.refresh(bd)

    latest_run_failed = bool(latest_run and latest_run.status_code == "FAILED")
    latest_run_error = latest_run.error_message if latest_run_failed else None
    latest_run_id = latest_run.id if latest_run else None
    latest_run_status = latest_run.status_code if latest_run else None

    # Check if a completed EOD run occurred for today's calendar date
    completed_today = (
        db.query(EODRun)
        .filter(
            EODRun.institution_id == institution_id,
            EODRun.status_code == "COMPLETED",
            EODRun.business_date == today_utc,
        )
        .first()
    )
    eod_completed_today = (completed_today is not None)

    if today_utc > bd.current_date:
        is_overdue = True
        overdue_days = (today_utc - bd.current_date).days
        can_transact = False
        lockout_reason = (
            f"End-of-Day (EOD) processing is overdue ({overdue_days} day(s) behind, "
            f"Business Date: {bd.current_date}, Real Date: {today_utc}). "
            f"All financial transactions are frozen until EOD is successfully completed."
        )
    elif bd.status_code == "EOD_RUNNING" or active_run:
        can_transact = False
        lockout_reason = "End-of-Day (EOD) batch processing is currently running. Financial transactions are temporarily blocked."
    elif bd.status_code == "CLOSED":
        can_transact = False
        lockout_reason = "Institution business date is CLOSED. Financial transactions are blocked until the next business day is opened."
    elif latest_run_failed:
        can_transact = False
        lockout_reason = (
            f"Previous daily batch execution failed for date {latest_run.business_date} "
            f"({latest_run.error_message or 'Failure'}). Financial operations restricted until resolved."
        )

    is_current_day = (bd.current_date == today_utc)
    # EOD can run if not currently actively running and (it is overdue, or last run failed, or today has not run yet)
    can_run_eod = (
        bd.status_code != "EOD_RUNNING"
        and not active_run
        and (is_overdue or latest_run_failed or not eod_completed_today)
    )

    setattr(bd, "system_date", today_utc)
    setattr(bd, "is_eod_overdue", is_overdue)
    setattr(bd, "overdue_days", overdue_days)
    setattr(bd, "can_transact", can_transact)
    setattr(bd, "lockout_reason", lockout_reason)
    setattr(bd, "eod_completed_today", eod_completed_today)
    setattr(bd, "can_run_eod", can_run_eod)
    setattr(bd, "is_current_day", is_current_day)
    setattr(bd, "latest_run_status", latest_run_status)
    setattr(bd, "latest_run_failed", latest_run_failed)
    setattr(bd, "latest_run_error", latest_run_error)
    setattr(bd, "latest_run_id", latest_run_id)

    # Deliver proactive in-app alert messages to users with execution rights
    if is_overdue:
        _ensure_overdue_eod_notification(db, institution_id, bd, overdue_days, today_utc)
    elif latest_run_failed and latest_run:
        _ensure_failed_eod_notification(db, institution_id, latest_run)

    return bd


def enforce_eod_transaction_guard(db: Session, institution_id: Optional[UUID]) -> None:
    """
    Enforces EOD operational constraints across all CBS transaction modules.
    Rejects any transaction attempt if:
    1. EOD is actively running (EOD_RUNNING)
    2. Business date is CLOSED
    3. EOD is overdue (> 24 hours / calendar date has elapsed past active business date)
    """
    if not institution_id:
        return

    eod_context = db.info.get(_EOD_TRANSACTION_CONTEXT_KEY)
    if eod_context and eod_context[0] == institution_id:
        return

    bd = get_business_date(db, institution_id)

    active_eod = db.query(EODRun).filter(
        EODRun.institution_id == institution_id,
        EODRun.status_code.in_(["RUNNING", "PENDING", "INITIATED", "IN_PROGRESS"])
    ).first()

    if bd.status_code == "EOD_RUNNING" or active_eod:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="🚫 TRANSACTION BLOCKED: End-of-Day (EOD) batch processing is currently in progress. Financial transactions are temporarily disabled until the initiated run completes."
        )

    if bd.status_code == "CLOSED":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="🚫 TRANSACTION BLOCKED: Institution business date is CLOSED. Financial transactions are blocked until the next business day is opened."
        )

    today_utc = date.today()
    if today_utc > bd.current_date:
        days_behind = (today_utc - bd.current_date).days
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"🚫 TRANSACTION BLOCKED: End-of-Day (EOD) processing is overdue ({days_behind} day(s) behind, "
                f"Active Business Date: {bd.current_date}, Calendar Date: {today_utc}). "
                f"All transaction posting, teller operations, and disbursements are frozen until authorized personnel execute EOD."
            )
        )


def advance_business_date(db: Session, institution_id: UUID, new_date: Optional[date] = None) -> BusinessDate:
    bd = get_business_date(db, institution_id)
    today_utc = date.today()
    if bd.status_code == "EOD_RUNNING":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="EOD is currently in progress. Cannot advance business date manually."
        )
    target_date = new_date if new_date else (bd.current_date + timedelta(days=1))
    if target_date > today_utc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Business date cannot exceed current system date ({today_utc}). Target date was {target_date}."
        )
    prev = bd.current_date
    bd.previous_date = prev
    bd.current_date = target_date
    bd.status_code = "OPEN"
    bd.opened_at = datetime.utcnow()
    db.commit()
    db.refresh(bd)
    return bd


# ── EOD Run Management ─────────────────────────────────────────────────────────

def get_eod_run(db: Session, eod_run_id: UUID) -> EODRun:
    run = db.query(EODRun).filter(EODRun.id == eod_run_id).first()
    if not run:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EOD run not found")
    _attach_cumulative_eod_totals(db, run)
    return run


def _attach_cumulative_eod_totals(db: Session, run: EODRun) -> None:
    totals = db.query(
        func.coalesce(func.sum(EODRun.total_interest_accrued), 0),
        func.coalesce(func.sum(EODRun.total_penalties_accrued), 0),
    ).filter(
        EODRun.institution_id == run.institution_id,
        EODRun.business_date <= run.business_date,
        EODRun.status_code == "COMPLETED",
    ).one()
    run.cumulative_interest_accrued = totals[0]
    run.cumulative_penalties_accrued = totals[1]


def list_eod_runs(
    db: Session,
    institution_id: UUID,
    skip: int = 0,
    limit: int = 30,
) -> List[EODRun]:
    window = {
        "partition_by": EODRun.institution_id,
        "order_by": (EODRun.business_date.asc(), EODRun.id.asc()),
        "rows": (None, 0),
    }
    cumulative_interest = func.sum(
        case(
            (EODRun.status_code == "COMPLETED", EODRun.total_interest_accrued),
            else_=0,
        )
    ).over(**window)
    cumulative_penalties = func.sum(
        case(
            (EODRun.status_code == "COMPLETED", EODRun.total_penalties_accrued),
            else_=0,
        )
    ).over(**window)
    rows = (
        db.query(
            EODRun,
            cumulative_interest.label("cumulative_interest_accrued"),
            cumulative_penalties.label("cumulative_penalties_accrued"),
        )
        .filter(EODRun.institution_id == institution_id)
        .order_by(EODRun.business_date.desc())
        .offset(skip).limit(limit).all()
    )
    runs = []
    for run, interest_total, penalty_total in rows:
        run.cumulative_interest_accrued = interest_total or Decimal("0")
        run.cumulative_penalties_accrued = penalty_total or Decimal("0")
        runs.append(run)
    return runs


def initiate_eod(
    db: Session,
    institution_id: UUID,
    business_date: Optional[date] = None,
    use_system_date: bool = False,
    catch_up_overdue: bool = True,
    include_current_day: bool = True,
    initiated_by: Optional[UUID] = None,
) -> EODRun:
    """
    Create and execute the full EOD pipeline.
    If multiple days have passed without EOD (overdue backlog), this function
    automatically processes all missed business dates sequentially in chronological
    order before executing the current/target EOD.
    """
    bd = get_business_date(db, institution_id)
    today_utc = date.today()

    # Guard 1: Block duplicate requests if an active run record is currently running
    active_institution_run = db.query(EODRun).filter(
        EODRun.institution_id == institution_id,
        EODRun.status_code.in_(["RUNNING", "PENDING", "INITIATED", "IN_PROGRESS"]),
    ).first()

    if bd.status_code == "EOD_RUNNING" and active_institution_run:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"🚫 DUPLICATE REQUEST BLOCKED: An End-of-Day (EOD) run is already initiated and active for this institution "
                f"(Run ID: {active_institution_run.id}, Date: {active_institution_run.business_date}, Status: {active_institution_run.status_code}). "
                "Multiple requests on an already initiated run are prohibited."
            ),
        )
    elif bd.status_code == "EOD_RUNNING" and not active_institution_run:
        # Recover from orphaned lock state
        bd.status_code = "OPEN"
        db.commit()
        db.refresh(bd)

    # Determine target date to reach / execute
    if use_system_date:
        target_date = today_utc
    elif business_date is not None:
        target_date = business_date
    else:
        # Default: if overdue and include_current_day, target is today_utc
        # if overdue and not include_current_day, target is yesterday (so today opens)
        # if not overdue, target is bd.current_date
        if bd.current_date < today_utc:
            target_date = today_utc if include_current_day else (today_utc - timedelta(days=1))
        else:
            target_date = bd.current_date

    # Rule 0: Cannot execute EOD for future dates
    if target_date > today_utc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"🚫 CANNOT EXECUTE EOD FOR FUTURE DATE: Requested business date ({target_date}) exceeds the current system date ({today_utc}). "
                "End-of-Day (EOD) batch processing can only be executed up to today."
            ),
        )

    # Determine earliest unprocessed business date
    latest_completed = (
        db.query(EODRun)
        .filter(
            EODRun.institution_id == institution_id,
            EODRun.status_code == "COMPLETED",
        )
        .order_by(EODRun.business_date.desc())
        .first()
    )

    if latest_completed:
        earliest_pending = latest_completed.business_date + timedelta(days=1)
        start_date = min(bd.current_date, earliest_pending)
    else:
        start_date = bd.current_date

    # Build sequence of dates to process in chronological order
    dates_to_process: List[date] = []
    if catch_up_overdue:
        curr = start_date
        while curr <= target_date:
            already_done = db.query(EODRun).filter(
                EODRun.institution_id == institution_id,
                EODRun.business_date == curr,
                EODRun.status_code == "COMPLETED",
            ).first()
            if not already_done:
                dates_to_process.append(curr)
            curr += timedelta(days=1)
    else:
        if start_date < target_date:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Backlog detected: EOD for dates {start_date} to {target_date - timedelta(days=1)} must be executed first."
                ),
            )
        already_done = db.query(EODRun).filter(
            EODRun.institution_id == institution_id,
            EODRun.business_date == target_date,
            EODRun.status_code == "COMPLETED",
        ).first()
        if not already_done:
            dates_to_process.append(target_date)

    if not dates_to_process:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"End-of-Day (EOD) has already been successfully executed up to date {target_date} "
                f"(latest completed EOD is for date {latest_completed.business_date if latest_completed else 'earlier'}). "
                f"EOD cannot be executed more than once per day."
            ),
        )

    # Execute all dates sequentially
    executed_runs: List[EODRun] = []
    total_dates = len(dates_to_process)

    for idx, proc_date in enumerate(dates_to_process):
        is_backlog = (idx < total_dates - 1)
        run = _execute_single_eod_day(
            db=db,
            institution_id=institution_id,
            bd=bd,
            processing_date=proc_date,
            initiated_by=initiated_by,
            is_backlog=is_backlog,
            sequence_num=idx + 1,
            total_sequence=total_dates,
        )
        executed_runs.append(run)

    final_run = executed_runs[-1]
    setattr(final_run, "catch_up_runs_count", len(executed_runs) - 1)
    setattr(final_run, "processed_dates", dates_to_process)
    return final_run


def _execute_single_eod_day(
    db: Session,
    institution_id: UUID,
    bd: BusinessDate,
    processing_date: date,
    initiated_by: Optional[UUID],
    is_backlog: bool,
    sequence_num: int,
    total_sequence: int,
) -> EODRun:
    """Execute the full 7-step EOD pipeline for a single business date."""
    # Check for existing run record for this date (e.g. recovering from a previous failure)
    existing_run = db.query(EODRun).filter(
        EODRun.institution_id == institution_id,
        EODRun.business_date == processing_date,
    ).first()

    if existing_run:
        # Clean up any child records from previously failed attempt
        db.query(InterestAccrual).filter(InterestAccrual.eod_run_id == existing_run.id).delete()
        db.query(LoanPenaltyAccrual).filter(LoanPenaltyAccrual.eod_run_id == existing_run.id).delete()
        db.query(DormancyEvent).filter(DormancyEvent.eod_run_id == existing_run.id).delete()
        db.query(EODBalanceSnapshot).filter(EODBalanceSnapshot.eod_run_id == existing_run.id).delete()
        db.query(EODRunStep).filter(EODRunStep.eod_run_id == existing_run.id).delete()
        db.flush()

        run = existing_run
        run.status_code = "RUNNING"
        run.started_at = datetime.utcnow()
        run.completed_at = None
        run.error_message = None
        run.initiated_by = initiated_by
    else:
        run = EODRun(
            institution_id=institution_id,
            business_date=processing_date,
            status_code="RUNNING",
            initiated_by=initiated_by,
            started_at=datetime.utcnow(),
        )
        db.add(run)
        db.flush()

    # Create pipeline step audit records
    for order, code, name in _EOD_STEPS:
        db.add(EODRunStep(
            eod_run_id=run.id,
            step_order=order,
            step_code=code,
            step_name=name,
            status_code="PENDING",
        ))
    db.flush()
    db.refresh(run)

    # Persist the active run before marking the business date as locked so a
    # status refresh can distinguish a live batch from an orphaned lock.
    db.commit()
    bd.status_code = "EOD_RUNNING"
    bd.current_date = processing_date
    bd.eod_started_at = datetime.utcnow()
    db.commit()
    db.refresh(bd)

    try:
        _run_pipeline(db, run, bd, processing_date)
        run.status_code = "COMPLETED"
        run.completed_at = datetime.utcnow()

        prefix = f"Backlog Daily Batch ({sequence_num}/{total_sequence})" if is_backlog else "Daily Batch"
        from app.notifications.services import dispatch_in_app_notification
        dispatch_in_app_notification(
            db=db,
            institution_id=institution_id,
            subject=f"{prefix} Completed ({processing_date})",
            body=(
                f"{prefix} execution for date {processing_date} completed successfully. "
                f"Business date rolled forward to {bd.current_date}."
            ),
            activity_type="EOD_BATCH",
            action_url="/eod",
            required_permission="ACCOUNTING_,SYSTEM_EOD_,INSTITUTION_BUSINESSDATE_CLOSE",
            department_name="Finance & General Ledger",
            priority_code="NORMAL",
            entity_type="eod_run",
            entity_id=run.id,
        )

        # Mark previous pending EOD overdue or failed notifications as resolved
        try:
            from app.notifications.models import Notification
            db.query(Notification).filter(
                Notification.institution_id == institution_id,
                Notification.activity_type == "EOD_BATCH",
                Notification.status_code.in_(["SENT", "DELIVERED"]),
                Notification.subject.ilike("%Daily Batch%"),
            ).update({"status_code": "READ"}, synchronize_session=False)
            db.flush()
        except Exception:
            pass
    except Exception as exc:
        run.status_code = "FAILED"
        run.completed_at = datetime.utcnow()
        run.error_message = str(exc)
        bd.status_code = "OPEN"
        db.commit()

        try:
            from app.notifications.services import dispatch_in_app_notification
            dispatch_in_app_notification(
                db=db,
                institution_id=institution_id,
                subject=f"[CRITICAL] Daily Batch Failed: {processing_date} — Execute Batch",
                body=f"End-of-Day daily batch execution failed on business date {processing_date}. Reason: {exc}. Please review error details and execute the batch again.",
                activity_type="EOD_BATCH",
                action_url="/eod",
                required_permission="ACCOUNTING_,SYSTEM_EOD_,INSTITUTION_BUSINESSDATE_CLOSE",
                department_name="Finance & General Ledger",
                priority_code="URGENT",
                entity_type="eod_run",
                entity_id=run.id,
            )
            db.commit()
        except Exception:
            pass

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"EOD batch failed on date {processing_date}: {exc}"
        )

    db.commit()
    db.refresh(run)
    return run


# ── Pipeline ───────────────────────────────────────────────────────────────────

def _run_pipeline(db: Session, run: EODRun, bd: BusinessDate, processing_date: date) -> None:
    db.refresh(run)

    # ── Step 1: Lock business date ─────────────────────────────────────────────
    step = _step(run, "LOCK_BUSINESS_DATE")
    _start_step(db, step)
    bd.status_code = "EOD_RUNNING"
    if not bd.eod_started_at:
        bd.eod_started_at = datetime.utcnow()
    db.flush()
    _finish_step(db, step, records=1)

    # ── Step 2: Interest accrual ───────────────────────────────────────────────
    step = _step(run, "INTEREST_ACCRUAL")
    _start_step(db, step)
    try:
        count = _accrue_interest(db, run, processing_date)
        _finish_step(db, step, records=count)
    except Exception as exc:
        _fail_step(db, step, str(exc))
        raise

    # ── Step 3: Loan DPD update ────────────────────────────────────────────────
    step = _step(run, "LOAN_DPD_UPDATE")
    _start_step(db, step)
    try:
        count = _update_loan_dpd(db, run.institution_id, processing_date)
        run.total_loans_processed = count
        _finish_step(db, step, records=count)
    except Exception as exc:
        _fail_step(db, step, str(exc))
        raise

    # ── Step 4: Loan penalty accrual ───────────────────────────────────────────
    step = _step(run, "LOAN_PENALTY_ACCRUAL")
    _start_step(db, step)
    try:
        count = _accrue_loan_penalties(db, run, processing_date)
        _finish_step(db, step, records=count)
    except Exception as exc:
        _fail_step(db, step, str(exc))
        raise

    # ── Step 5: Mandated loan repayments ────────────────────────────────────────
    step = _step(run, "LOAN_AUTO_REPAYMENT")
    _start_step(db, step)
    try:
        from app.loans.policies import auto_collect_due_loan_repayments

        collections = auto_collect_due_loan_repayments(
            run.institution_id,
            processing_date,
            initiated_by=run.initiated_by,
            eod_run_id=run.id,
        )
        _finish_step(db, step, records=len(collections))
    except Exception as exc:
        _fail_step(db, step, str(exc))
        raise

    # ── Step 6: Dormancy check ─────────────────────────────────────────────────
    step = _step(run, "DORMANCY_CHECK")
    _start_step(db, step)
    try:
        count = _dormancy_check(db, run, processing_date)
        run.total_dormant_marked = count
        _finish_step(db, step, records=count)
    except Exception as exc:
        _fail_step(db, step, str(exc))
        raise

    # ── Step 7: Monthly account maintenance fee ────────────────────────────────
    step = _step(run, "MONTHLY_MAINTENANCE_FEE")
    if step:
        _start_step(db, step)
        try:
            count = _charge_monthly_maintenance_fees(db, run, processing_date)
            _finish_step(db, step, records=count)
        except Exception as exc:
            _fail_step(db, step, str(exc))
            raise

    # ── Step 8: Balance snapshot ────────────────────────────────────────────────
    step = _step(run, "BALANCE_SNAPSHOT")
    _start_step(db, step)
    try:
        count = _take_balance_snapshots(db, run, processing_date)
        run.total_accounts_processed = count
        _finish_step(db, step, records=count)
    except Exception as exc:
        _fail_step(db, step, str(exc))
        raise

    # ── Step 9: Advance business date ──────────────────────────────────────────
    step = _step(run, "ADVANCE_BUSINESS_DATE")
    _start_step(db, step)
    bd.status_code = "OPEN"
    bd.eod_completed_at = datetime.utcnow()
    bd.eod_run_by = run.initiated_by
    bd.previous_date = bd.current_date
    today_utc = date.today()
    # Advance business date to next day, never exceeding current system date
    next_date = min(today_utc, processing_date + timedelta(days=1))
    bd.current_date = next_date
    bd.opened_at = datetime.utcnow()
    db.flush()
    _finish_step(db, step, records=1)


# ── Step Implementations ───────────────────────────────────────────────────────

def _accrue_interest(db: Session, run: EODRun, processing_date: date) -> int:
    """
    Accrue daily interest on all ACTIVE accounts that have a product with interest_rate > 0.
    Uses simple daily interest = ledger_balance × annual_rate / 365.
    """
    accounts = (
        db.query(Account, AccountBalance, AccountProduct)
        .join(AccountBalance, AccountBalance.account_id == Account.id)
        .join(AccountProduct, AccountProduct.id == Account.account_product_id)
        .filter(
            Account.institution_id == run.institution_id,
            Account.status_code.in_(["0", "ACTIVE"]),
            AccountProduct.interest_rate > 0,
            Account.account_product_id.isnot(None),
        )
        .all()
    )

    total_accrued = Decimal("0")
    count = 0

    for account, bal, product in accounts:
        accrued = _daily_interest(
            Decimal(str(bal.ledger_balance)),
            Decimal(str(product.interest_rate)),
        )
        if accrued <= 0:
            continue

        accrual = InterestAccrual(
            eod_run_id=run.id,
            institution_id=run.institution_id,
            account_id=account.id,
            accrual_date=processing_date,
            opening_balance=bal.ledger_balance,
            interest_rate=product.interest_rate,
            accrued_amount=accrued,
            status_code="ACCRUED",
        )
        db.add(accrual)
        total_accrued += accrued
        count += 1

    # Accrue daily linear interest on active loans
    from app.database import LoansSessionLocal
    from app.loans.models import Loan, LoanPaymentSchedule
    from app.loans.services import calculate_loan_accrual_summary, _sync_daily_accrued_schedule_lines

    with LoansSessionLocal() as loans_db:
        active_loans = (
            loans_db.query(Loan)
            .filter(
                Loan.institution_id == run.institution_id,
                Loan.status_code.in_(["ACTIVE", "OVERDUE", "DELINQUENT"]),
                Loan.outstanding_principal > 0,
            )
            .all()
        )

        for loan in active_loans:
            try:
                sched = loans_db.query(LoanPaymentSchedule).filter(
                    LoanPaymentSchedule.loan_id == loan.id,
                    LoanPaymentSchedule.is_current == True,
                ).first()
                if sched:
                    _sync_daily_accrued_schedule_lines(loans_db, loan, sched, as_of_date=processing_date)
                summary = calculate_loan_accrual_summary(loans_db, loan, as_of_date=processing_date, cbs_db=db)
                if summary and summary.daily_accrual_rate > 0:
                    loan.outstanding_interest = summary.accrued_interest_to_date
                    total_accrued += summary.daily_accrual_rate
                    count += 1
            except Exception as e:
                logger.warning(f"Failed to accrue daily interest for loan {loan.id}: {e}")
        loans_db.commit()

    run.total_interest_accrued = total_accrued
    db.flush()
    return count


def _update_loan_dpd(db: Session, institution_id: UUID, processing_date: date) -> int:
    """Update days_past_due for all active loans based on overdue schedule lines."""
    from app.database import LoansSessionLocal
    from app.loans.models import LoanPaymentSchedule, LoanScheduleLine

    count = 0
    with LoansSessionLocal() as loans_db:
        loans = (
            loans_db.query(Loan)
            .filter(
                Loan.institution_id == institution_id,
                Loan.status_code.in_(["ACTIVE", "OVERDUE", "DEFAULTED"]),
            )
            .all()
        )

        for loan in loans:
            # Find earliest unpaid/partially-paid overdue schedule line across current schedule
            overdue_line = (
                loans_db.query(LoanScheduleLine)
                .join(LoanPaymentSchedule, LoanPaymentSchedule.id == LoanScheduleLine.loan_payment_schedule_id)
                .filter(
                    LoanPaymentSchedule.loan_id == loan.id,
                    LoanPaymentSchedule.is_current == True,
                    LoanScheduleLine.due_date < processing_date,
                    LoanScheduleLine.status_code.in_(_UNPAID_SCHEDULE_LINE_STATUSES),
                )
                .order_by(LoanScheduleLine.due_date.asc())
                .first()
            )

            if overdue_line:
                loan.days_past_due = (processing_date - overdue_line.due_date).days
                if loan.days_past_due > 90:
                    loan.status_code = "DEFAULTED"
                elif loan.days_past_due > 0:
                    loan.status_code = "OVERDUE"
            else:
                loan.days_past_due = 0
                if loan.status_code in ("OVERDUE", "DEFAULTED"):
                    loan.status_code = "ACTIVE"

            count += 1

        loans_db.commit()
    return count


def _accrue_loan_penalties(db: Session, run: EODRun, processing_date: date) -> int:
    """Accrue daily penalties on overdue/defaulted loans."""
    from app.database import LoansSessionLocal
    from app.loans.models import LoanProduct, LoanPaymentSchedule, LoanScheduleLine

    total_penalty = Decimal("0")
    count = 0

    with LoansSessionLocal() as loans_db:
        overdue_loans = (
            loans_db.query(Loan, LoanProduct)
            .join(LoanProduct, LoanProduct.id == Loan.loan_product_id)
            .filter(
                Loan.institution_id == run.institution_id,
                Loan.status_code.in_(["OVERDUE", "DEFAULTED"]),
                Loan.days_past_due > 0,
                LoanProduct.penalty_rate > 0,
            )
            .all()
        )

        for loan, product in overdue_loans:
            penalty_rate = Decimal(str(product.penalty_rate))
            schedule = (
                loans_db.query(LoanPaymentSchedule)
                .filter(
                    LoanPaymentSchedule.loan_id == loan.id,
                    LoanPaymentSchedule.is_current == True,
                )
                .first()
            )
            if not schedule:
                continue

            overdue_lines = (
                    loans_db.query(LoanScheduleLine)
                    .filter(
                        LoanScheduleLine.loan_payment_schedule_id == schedule.id,
                        LoanScheduleLine.status_code.in_(_UNPAID_SCHEDULE_LINE_STATUSES),
                        LoanScheduleLine.due_date < processing_date,
                    )
                    .order_by(LoanScheduleLine.due_date.asc())
                    .all()
            )

            loan_penalty = Decimal("0")
            overdue_principal = Decimal("0")
            max_days_past_due = 0
            for line in overdue_lines:
                line_principal = max(
                    Decimal("0"),
                    Decimal(str(line.principal_due or 0))
                    - Decimal(str(line.principal_paid or 0)),
                )
                daily_line_penalty = _daily_interest(line_principal, penalty_rate)
                if daily_line_penalty <= 0:
                    continue

                line_days_past_due = (processing_date - line.due_date).days
                line.penalty_due = Decimal(str(line.penalty_due or 0)) + daily_line_penalty
                line.days_past_due = max(int(line.days_past_due or 0), line_days_past_due)
                loan_penalty += daily_line_penalty
                overdue_principal += line_principal
                max_days_past_due = max(max_days_past_due, line_days_past_due)

            if loan_penalty <= 0:
                continue

            db.add(LoanPenaltyAccrual(
                eod_run_id=run.id,
                institution_id=run.institution_id,
                loan_id=loan.id,
                accrual_date=processing_date,
                days_past_due=max(int(loan.days_past_due or 0), max_days_past_due),
                outstanding_principal=overdue_principal,
                penalty_rate=penalty_rate,
                accrued_amount=loan_penalty,
                status_code="ACCRUED",
            ))
            total_penalty += loan_penalty

            lines = (
                loans_db.query(LoanScheduleLine)
                .filter(LoanScheduleLine.loan_payment_schedule_id == schedule.id)
                .all()
            )
            interest_remaining = sum(
                (
                    max(
                        Decimal("0"),
                        Decimal(str(line.interest_due or 0))
                        - Decimal(str(line.interest_paid or 0)),
                    )
                    for line in lines
                ),
                Decimal("0"),
            )
            penalty_remaining = sum(
                (
                    max(
                        Decimal("0"),
                        Decimal(str(line.penalty_due or 0))
                        - Decimal(str(line.penalty_paid or 0)),
                    )
                    for line in lines
                ),
                Decimal("0"),
            )
            loan.outstanding_interest = interest_remaining + penalty_remaining
            count += 1

        loans_db.commit()

    run.total_penalties_accrued = total_penalty
    db.flush()
    return count


def _dormancy_check(db: Session, run: EODRun, processing_date: date) -> int:
    """
    Mark accounts DORMANT if their last transaction is older than the product
    dormancy threshold (default: 365 days). Reactivate accounts that have
    recent transactions if they were previously dormant.
    """
    from app.transactions.models import Transaction

    active_accounts = (
        db.query(Account, AccountProduct)
        .join(AccountProduct, AccountProduct.id == Account.account_product_id, isouter=True)
        .filter(
            Account.institution_id == run.institution_id,
            Account.status_code.in_(["0", "ACTIVE", "3", "DORMANT"]),
        )
        .all()
    )

    count = 0
    for account, product in active_accounts:
        dormancy_days = 365
        if product and hasattr(product, "dormancy_days"):
            dormancy_days = product.dormancy_days or 365

        # Last transaction date
        last_txn = (
            db.query(func.max(Transaction.created_at))
            .filter(Transaction.account_id == account.id)
            .scalar()
        )

        last_date = last_txn.date() if last_txn else account.opened_date
        inactive_days = (processing_date - last_date).days

        if account.status_code in ("0", "ACTIVE") and inactive_days >= dormancy_days:
            event = DormancyEvent(
                eod_run_id=run.id,
                institution_id=run.institution_id,
                account_id=account.id,
                event_date=processing_date,
                event_type_code="MARKED_DORMANT",
                days_inactive=inactive_days,
                previous_status=account.status_code,
                new_status="3",
            )
            account.status_code = "3"
            db.add(event)
            count += 1

        elif account.status_code in ("3", "DORMANT") and inactive_days < dormancy_days:
            event = DormancyEvent(
                eod_run_id=run.id,
                institution_id=run.institution_id,
                account_id=account.id,
                event_date=processing_date,
                event_type_code="REACTIVATED",
                days_inactive=inactive_days,
                previous_status=account.status_code,
                new_status="0",
            )
            account.status_code = "0"
            db.add(event)

    db.flush()
    return count


def _charge_monthly_maintenance_fees(db: Session, run: EODRun, processing_date: date) -> int:
    """
    Charge monthly account maintenance ledger fees on eligible active accounts
    for any completed calendar month up to processing_date.
    """
    from app.fees.services import charge_monthly_maintenance_fees

    res = charge_monthly_maintenance_fees(
        db=db,
        institution_id=run.institution_id,
        processing_date=processing_date,
        initiated_by=run.initiated_by,
        catch_up_missed_months=True,
        auto_commit=False,
    )
    db.flush()
    return res.accounts_charged


def _take_balance_snapshots(db: Session, run: EODRun, processing_date: date) -> int:
    """Snapshot ledger + available + accrued interest per account at EOD."""

    # Get accrued interest by account for this run
    accruals = (
        db.query(InterestAccrual.account_id, InterestAccrual.accrued_amount)
        .filter(InterestAccrual.eod_run_id == run.id)
        .all()
    )
    accrual_map = {str(a.account_id): Decimal(str(a.accrued_amount)) for a in accruals}

    accounts_balances = (
        db.query(Account, AccountBalance)
        .join(AccountBalance, AccountBalance.account_id == Account.id)
        .filter(
            Account.institution_id == run.institution_id,
            Account.status_code.notin_(["2", "CLOSED"]),
        )
        .all()
    )

    count = 0
    for account, bal in accounts_balances:
        accrued = accrual_map.get(str(account.id), Decimal("0"))
        snapshot = EODBalanceSnapshot(
            eod_run_id=run.id,
            institution_id=run.institution_id,
            account_id=account.id,
            snapshot_date=processing_date,
            ledger_balance=bal.ledger_balance,
            available_balance=bal.available_balance,
            blocked_amount=bal.blocked_amount,
            accrued_interest=accrued,
        )
        db.add(snapshot)
        count += 1

    db.flush()
    return count


# ── Accrual Queries ────────────────────────────────────────────────────────────

def list_interest_accruals(
    db: Session,
    eod_run_id: UUID,
    skip: int = 0,
    limit: int = 100,
) -> List[InterestAccrual]:
    return (
        db.query(InterestAccrual)
        .filter(InterestAccrual.eod_run_id == eod_run_id)
        .offset(skip).limit(limit).all()
    )


def list_penalty_accruals(
    db: Session,
    eod_run_id: UUID,
    skip: int = 0,
    limit: int = 100,
) -> List[LoanPenaltyAccrual]:
    return (
        db.query(LoanPenaltyAccrual)
        .filter(LoanPenaltyAccrual.eod_run_id == eod_run_id)
        .offset(skip).limit(limit).all()
    )


def list_balance_snapshots(
    db: Session,
    eod_run_id: UUID,
    skip: int = 0,
    limit: int = 100,
) -> List[EODBalanceSnapshot]:
    return (
        db.query(EODBalanceSnapshot)
        .filter(EODBalanceSnapshot.eod_run_id == eod_run_id)
        .offset(skip).limit(limit).all()
    )


def list_dormancy_events(
    db: Session,
    eod_run_id: UUID,
    skip: int = 0,
    limit: int = 100,
) -> List[DormancyEvent]:
    return (
        db.query(DormancyEvent)
        .filter(DormancyEvent.eod_run_id == eod_run_id)
        .offset(skip).limit(limit).all()
    )
