"""
System Configuration Module — Business Logic / Service Layer
"""
from __future__ import annotations
from datetime import datetime, date
from typing import Any, Dict, List, Optional
import uuid

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.system.models import (
    Sequence, ReferenceData, SystemParameter, SystemSetting,
    Holiday, WorkingDay, BusinessDate, SystemActivityOperation,
)
from app.system.schemas import (
    SequenceCreate,
    ReferenceDataCreate, ReferenceDataUpdate,
    SystemParameterCreate, SystemParameterUpdate,
    SystemSettingCreate, SystemSettingUpdate,
    HolidayCreate,
    WorkingDayCreate, WorkingDayUpdate,
    BusinessDateCreate, BusinessDateEodRequest, BusinessDateRollRequest,
    SystemActivityOperationCreate, SystemActivityOperationUpdate,
)

_MASK = "***ENCRYPTED***"


# ══════════════════════════════════════════════════════════════
#  Sequences
# ══════════════════════════════════════════════════════════════

def create_sequence(db: Session, payload: SequenceCreate) -> Sequence:
    seq = Sequence(**payload.model_dump())
    db.add(seq)
    db.commit()
    db.refresh(seq)
    return seq


def get_sequence(db: Session, seq_id: uuid.UUID) -> Sequence:
    seq = db.query(Sequence).filter(Sequence.id == seq_id).first()
    if not seq:
        raise HTTPException(status_code=404, detail="Sequence not found")
    return seq


def list_sequences(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    active_only: bool = True,
) -> List[Sequence]:
    q = db.query(Sequence)
    if institution_id:
        q = q.filter(
            (Sequence.institution_id == institution_id) |
            (Sequence.institution_id == None)
        )
    if active_only:
        q = q.filter(Sequence.is_active == True)
    return q.order_by(Sequence.code).all()


def next_sequence_value(
    db: Session,
    code: str,
    institution_id: Optional[uuid.UUID] = None,
) -> Dict[str, Any]:
    """
    Atomically increment the sequence and return the formatted reference number.
    Mirrors the SQL function `next_sequence_value`.
    """
    q = db.query(Sequence).filter(
        Sequence.code == code,
        Sequence.is_active == True,
    )
    if institution_id:
        seq = q.filter(Sequence.institution_id == institution_id).with_for_update().first()
        if not seq:
            seq = q.filter(Sequence.institution_id == None).with_for_update().first()
    else:
        seq = q.filter(Sequence.institution_id == None).with_for_update().first()

    if not seq:
        raise HTTPException(status_code=404, detail=f"Sequence '{code}' not found or inactive")

    now = datetime.utcnow()
    today = now.date()

    # Reset logic
    needs_reset = False
    if seq.reset_period_code == "ANNUAL" and (
        seq.last_reset_at is None or seq.last_reset_at.year != today.year
    ):
        needs_reset = True
    elif seq.reset_period_code == "MONTHLY" and (
        seq.last_reset_at is None
        or (seq.last_reset_at.year, seq.last_reset_at.month) != (today.year, today.month)
    ):
        needs_reset = True
    elif seq.reset_period_code == "DAILY" and (
        seq.last_reset_at is None or seq.last_reset_at.date() != today
    ):
        needs_reset = True

    if needs_reset:
        seq.current_value = seq.increment_by
        seq.last_reset_at = now
    else:
        seq.current_value += seq.increment_by

    raw = seq.current_value
    inst_prefix = ""
    target_inst_id = institution_id or seq.institution_id
    if target_inst_id:
        from app.institution.models import Institution
        inst = db.query(Institution).filter(Institution.id == target_inst_id).first()
        if inst and inst.code:
            inst_prefix = str(inst.code)

    year_part  = today.strftime("%Y") if seq.include_year else ""
    month_part = today.strftime("%m") if seq.include_month else ""
    day_part   = today.strftime("%d") if seq.include_day else ""
    padded     = str(raw).zfill(seq.padding_length)
    formatted  = f"{inst_prefix}{seq.prefix}{year_part}{month_part}{day_part}{padded}{seq.suffix}"

    db.commit()
    return {"sequence_code": code, "formatted_value": formatted, "raw_value": raw}


# ══════════════════════════════════════════════════════════════
#  Reference Data
# ══════════════════════════════════════════════════════════════

def create_reference_data(db: Session, payload: ReferenceDataCreate) -> ReferenceData:
    data = payload.model_dump(by_alias=False)
    # rename metadata_ → metadata_ column alias
    data["metadata_"] = data.pop("metadata_", None)
    ref = ReferenceData(**data)
    db.add(ref)
    db.commit()
    db.refresh(ref)
    return ref


def get_reference_data(db: Session, ref_id: uuid.UUID) -> ReferenceData:
    ref = db.query(ReferenceData).filter(ReferenceData.id == ref_id).first()
    if not ref:
        raise HTTPException(status_code=404, detail="Reference data not found")
    return ref


def list_reference_data(
    db: Session,
    category_code: str,
    institution_id: Optional[uuid.UUID] = None,
    active_only: bool = True,
    parent_id: Optional[uuid.UUID] = None,
) -> List[ReferenceData]:
    q = db.query(ReferenceData).filter(ReferenceData.category_code == category_code)
    if institution_id:
        q = q.filter(
            (ReferenceData.institution_id == institution_id) |
            (ReferenceData.institution_id == None)
        )
    if active_only:
        q = q.filter(ReferenceData.is_active == True)
    if parent_id is not None:
        q = q.filter(ReferenceData.parent_id == parent_id)
    return q.order_by(ReferenceData.sort_order, ReferenceData.value).all()


def update_reference_data(db: Session, ref_id: uuid.UUID, payload: ReferenceDataUpdate) -> ReferenceData:
    ref = get_reference_data(db, ref_id)
    for field, val in payload.model_dump(exclude_none=True, by_alias=False).items():
        setattr(ref, field, val)
    db.commit()
    db.refresh(ref)
    return ref


# ══════════════════════════════════════════════════════════════
#  System Parameters
# ══════════════════════════════════════════════════════════════

def create_system_parameter(db: Session, payload: SystemParameterCreate) -> SystemParameter:
    if db.query(SystemParameter).filter(SystemParameter.key == payload.key).first():
        raise HTTPException(status_code=409, detail=f"Parameter key '{payload.key}' already exists")
    param = SystemParameter(**payload.model_dump())
    db.add(param)
    db.commit()
    db.refresh(param)
    return param


def get_system_parameter_by_key(db: Session, key: str) -> SystemParameter:
    param = db.query(SystemParameter).filter(SystemParameter.key == key).first()
    if not param:
        raise HTTPException(status_code=404, detail=f"System parameter '{key}' not found")
    return param


def list_system_parameters(
    db: Session,
    category: Optional[str] = None,
    public_only: bool = False,
) -> List[SystemParameter]:
    q = db.query(SystemParameter)
    if category:
        q = q.filter(SystemParameter.category == category)
    if public_only:
        q = q.filter(SystemParameter.is_public == True)
    params = q.order_by(SystemParameter.category, SystemParameter.key).all()
    # Mask encrypted values
    for p in params:
        if p.is_encrypted:
            p.value = _MASK
    return params


def update_system_parameter(db: Session, key: str, payload: SystemParameterUpdate) -> SystemParameter:
    param = get_system_parameter_by_key(db, key)
    if not param.is_editable:
        raise HTTPException(status_code=403, detail="This system parameter is read-only")
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(param, field, val)
    db.commit()
    db.refresh(param)
    if param.is_encrypted:
        param.value = _MASK
    return param


# ══════════════════════════════════════════════════════════════
#  System Settings (per-institution)
# ══════════════════════════════════════════════════════════════

def create_system_setting(db: Session, payload: SystemSettingCreate) -> SystemSetting:
    existing = db.query(SystemSetting).filter(
        SystemSetting.institution_id == payload.institution_id,
        SystemSetting.key == payload.key,
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Setting '{payload.key}' already exists for this institution")
    setting = SystemSetting(**payload.model_dump())
    db.add(setting)
    db.commit()
    db.refresh(setting)
    return setting


def list_system_settings(
    db: Session,
    institution_id: uuid.UUID,
    category: Optional[str] = None,
    public_only: bool = False,
) -> List[SystemSetting]:
    q = db.query(SystemSetting).filter(SystemSetting.institution_id == institution_id)
    if category:
        q = q.filter(SystemSetting.category == category)
    if public_only:
        q = q.filter(SystemSetting.is_public == True)
    settings = q.order_by(SystemSetting.category, SystemSetting.key).all()
    for s in settings:
        if s.is_encrypted:
            s.value = _MASK
    return settings


def update_system_setting(
    db: Session,
    institution_id: uuid.UUID,
    key: str,
    payload: SystemSettingUpdate,
) -> SystemSetting:
    setting = db.query(SystemSetting).filter(
        SystemSetting.institution_id == institution_id,
        SystemSetting.key == key,
    ).first()
    if not setting:
        raise HTTPException(status_code=404, detail=f"Setting '{key}' not found")
    if not setting.is_editable:
        raise HTTPException(status_code=403, detail="This setting is read-only")
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(setting, field, val)
    db.commit()
    db.refresh(setting)
    if setting.is_encrypted:
        setting.value = _MASK
    return setting


# ══════════════════════════════════════════════════════════════
#  Holidays
# ══════════════════════════════════════════════════════════════

def create_holiday(db: Session, payload: HolidayCreate) -> Holiday:
    holiday = Holiday(**payload.model_dump())
    db.add(holiday)
    db.commit()
    db.refresh(holiday)
    return holiday


def list_holidays(
    db: Session,
    institution_id: uuid.UUID,
    year: Optional[int] = None,
) -> List[Holiday]:
    q = db.query(Holiday).filter(Holiday.institution_id == institution_id)
    if year:
        q = q.filter(
            Holiday.holiday_date >= date(year, 1, 1),
            Holiday.holiday_date <= date(year, 12, 31),
        )
    return q.order_by(Holiday.holiday_date).all()


def delete_holiday(db: Session, holiday_id: uuid.UUID) -> None:
    h = db.query(Holiday).filter(Holiday.id == holiday_id).first()
    if not h:
        raise HTTPException(status_code=404, detail="Holiday not found")
    db.delete(h)
    db.commit()


# ══════════════════════════════════════════════════════════════
#  Working Days
# ══════════════════════════════════════════════════════════════

def upsert_working_day(db: Session, payload: WorkingDayCreate) -> WorkingDay:
    wd = db.query(WorkingDay).filter(
        WorkingDay.institution_id == payload.institution_id,
        WorkingDay.day_of_week_number == payload.day_of_week_number,
    ).first()
    if wd:
        wd.is_working = payload.is_working
        wd.opening_time = payload.opening_time
        wd.closing_time = payload.closing_time
        wd.day_of_week_code = payload.day_of_week_code
    else:
        wd = WorkingDay(**payload.model_dump())
        db.add(wd)
    db.commit()
    db.refresh(wd)
    return wd


def list_working_days(db: Session, institution_id: uuid.UUID) -> List[WorkingDay]:
    days = (
        db.query(WorkingDay)
        .filter(WorkingDay.institution_id == institution_id)
        .order_by(WorkingDay.day_of_week_number)
        .all()
    )
    if not days:
        from app.seeders.seed_working_days import seed_working_days_for_institution
        seed_working_days_for_institution(db, institution_id)
        days = (
            db.query(WorkingDay)
            .filter(WorkingDay.institution_id == institution_id)
            .order_by(WorkingDay.day_of_week_number)
            .all()
        )
    return days


# ══════════════════════════════════════════════════════════════
#  Business Dates
# ══════════════════════════════════════════════════════════════

def _get_business_date(db: Session, bd_id: uuid.UUID) -> BusinessDate:
    bd = db.query(BusinessDate).filter(BusinessDate.id == bd_id).first()
    if not bd:
        raise HTTPException(status_code=404, detail="Business date record not found")
    return bd


def get_current_business_date(
    db: Session,
    institution_id: uuid.UUID,
    branch_id: Optional[uuid.UUID] = None,
) -> BusinessDate:
    q = db.query(BusinessDate).filter(BusinessDate.institution_id == institution_id)
    if branch_id:
        q = q.filter(BusinessDate.branch_id == branch_id)
    else:
        q = q.filter(BusinessDate.branch_id == None)
    bd = q.order_by(BusinessDate.current_date.desc()).first()
    if not bd:
        raise HTTPException(status_code=404, detail="No business date configured")
    return bd


def open_business_date(db: Session, payload: BusinessDateCreate) -> BusinessDate:
    today_utc = date.today()
    if payload.current_date > today_utc:
        raise HTTPException(
            status_code=400,
            detail=f"Business date ({payload.current_date}) cannot exceed current system date ({today_utc}).",
        )
    bd = BusinessDate(
        **payload.model_dump(),
        status_code="OPEN",
        opened_at=datetime.utcnow(),
    )
    db.add(bd)
    db.commit()
    db.refresh(bd)
    return bd


def start_eod(db: Session, bd_id: uuid.UUID, payload: BusinessDateEodRequest) -> BusinessDate:
    bd = _get_business_date(db, bd_id)
    if bd.status_code != "OPEN":
        raise HTTPException(status_code=409, detail=f"Cannot start EOD; business date is {bd.status_code}")
    bd.status_code = "EOD_RUNNING"
    bd.eod_started_at = datetime.utcnow()
    bd.eod_run_by = payload.eod_run_by
    if payload.notes:
        bd.notes = payload.notes
    db.commit()
    db.refresh(bd)
    return bd


def complete_eod(db: Session, bd_id: uuid.UUID) -> BusinessDate:
    bd = _get_business_date(db, bd_id)
    if bd.status_code != "EOD_RUNNING":
        raise HTTPException(status_code=409, detail="EOD is not running")
    bd.eod_completed_at = datetime.utcnow()
    db.commit()
    db.refresh(bd)
    return bd


def roll_business_date(db: Session, bd_id: uuid.UUID, payload: BusinessDateRollRequest) -> BusinessDate:
    """Close current business date and open the next one."""
    today_utc = date.today()
    if payload.new_date > today_utc:
        raise HTTPException(
            status_code=400,
            detail=f"Business date ({payload.new_date}) cannot exceed current system date ({today_utc}).",
        )
    old_bd = _get_business_date(db, bd_id)
    if old_bd.status_code not in ("EOD_RUNNING", "OPEN"):
        raise HTTPException(status_code=409, detail="Business date cannot be rolled from its current status")

    old_bd.status_code = "CLOSED"
    old_bd.closed_at = datetime.utcnow()
    old_bd.closed_by = payload.closed_by
    if payload.notes:
        old_bd.notes = payload.notes
    db.commit()

    # Open new business date
    new_bd = BusinessDate(
        institution_id=old_bd.institution_id,
        branch_id=old_bd.branch_id,
        current_date=payload.new_date,
        previous_date=old_bd.current_date,
        status_code="OPEN",
        opened_at=datetime.utcnow(),
        opened_by=payload.closed_by,
    )
    db.add(new_bd)
    db.commit()
    db.refresh(new_bd)
    return new_bd


# ══════════════════════════════════════════════════════════════
#  System Activity Operations Configuration
# ══════════════════════════════════════════════════════════════

def list_activity_operations(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    module: Optional[str] = None,
    category_code: Optional[str] = None,
    is_active: Optional[bool] = None,
    skip: int = 0,
    limit: int = 100,
) -> List[SystemActivityOperation]:
    """Retrieve configured activity-to-operation mappings. Auto-seeds defaults if unpopulated."""
    q = db.query(SystemActivityOperation)
    if institution_id:
        q = q.filter(
            (SystemActivityOperation.institution_id == institution_id) |
            (SystemActivityOperation.institution_id == None)
        )
    if module:
        q = q.filter(SystemActivityOperation.module.ilike(f"%{module}%"))
    if category_code:
        q = q.filter(SystemActivityOperation.category_code == category_code.upper())
    if is_active is not None:
        q = q.filter(SystemActivityOperation.is_active == is_active)

    results = q.order_by(SystemActivityOperation.module, SystemActivityOperation.activity_name).offset(skip).limit(limit).all()

    if not results and (not module and not category_code):
        # Auto-seed standard default mappings
        seed_default_activity_operations(db, institution_id)
        results = q.order_by(SystemActivityOperation.module, SystemActivityOperation.activity_name).offset(skip).limit(limit).all()

    return results


def get_activity_operation(db: Session, config_id: uuid.UUID) -> SystemActivityOperation:
    rec = db.query(SystemActivityOperation).filter(SystemActivityOperation.id == config_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Activity operation configuration not found")
    return rec


def get_activity_operation_by_code(
    db: Session,
    activity_code: str,
    institution_id: Optional[uuid.UUID] = None,
) -> Optional[SystemActivityOperation]:
    """Resolves an activity operation config, prioritizing institution-specific before global."""
    q = db.query(SystemActivityOperation).filter(
        SystemActivityOperation.activity_code.ilike(activity_code),
        SystemActivityOperation.is_active == True,
    )
    if institution_id:
        inst_specific = q.filter(SystemActivityOperation.institution_id == institution_id).first()
        if inst_specific:
            return inst_specific
    return q.filter(SystemActivityOperation.institution_id == None).first()


def create_activity_operation(
    db: Session,
    payload: SystemActivityOperationCreate,
) -> SystemActivityOperation:
    # Check uniqueness
    existing = db.query(SystemActivityOperation).filter(
        SystemActivityOperation.institution_id == payload.institution_id,
        SystemActivityOperation.activity_code == payload.activity_code,
    ).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Activity code '{payload.activity_code}' is already configured for this institution.",
        )

    rec = SystemActivityOperation(**payload.model_dump())
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec


def update_activity_operation(
    db: Session,
    config_id: uuid.UUID,
    payload: SystemActivityOperationUpdate,
) -> SystemActivityOperation:
    rec = get_activity_operation(db, config_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(rec, field, val)
    db.commit()
    db.refresh(rec)
    return rec


def delete_activity_operation(db: Session, config_id: uuid.UUID) -> None:
    rec = get_activity_operation(db, config_id)
    if rec.is_system:
        raise HTTPException(status_code=400, detail="Cannot delete core system activity mapping. Deactivate it instead.")
    db.delete(rec)
    db.commit()


def seed_default_activity_operations(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
) -> List[SystemActivityOperation]:
    """Ensures primary standard CBS activities and their linked operational types exist."""
    DEFAULT_CONFIGS = [
        {
            "activity_code": "INTERNAL_TRANSFER",
            "activity_name": "Internal Account-to-Account Transfer",
            "module": "TRANSACTIONS",
            "operation_type_code": "INTERNAL_TRANSFER",
            "operation_type_name": "Internal Book Transfer",
            "category_code": "FINANCIAL",
            "direction_code": "BOTH",
            "default_transaction_type": "TRANSFER_OUT",
            "description": "Electronic fund transfer between client accounts within the institution (e.g. Current to Savings).",
            "gl_impact_type": "DIRECT_POSTING",
            "is_fee_applicable": True,
            "default_fee_code": "INTERNAL_TRANSFER_FEE",
            "requires_approval": False,
            "requires_otp": False,
            "is_system": True,
        },
        {
            "activity_code": "CASH_DEPOSIT",
            "activity_name": "Teller Counter Cash Deposit",
            "module": "TELLER",
            "operation_type_code": "CASH_DEPOSIT",
            "operation_type_name": "Physical Cash Deposit",
            "category_code": "FINANCIAL",
            "direction_code": "CREDIT",
            "default_transaction_type": "DEPOSIT",
            "description": "Counter deposit of physical banknotes and coins into a customer CASA or loan account.",
            "gl_impact_type": "DIRECT_POSTING",
            "is_fee_applicable": True,
            "default_fee_code": "CASH_DEPOSIT_FEE",
            "requires_approval": False,
            "is_system": True,
        },
        {
            "activity_code": "CASH_WITHDRAWAL",
            "activity_name": "Teller Counter Cash Withdrawal",
            "module": "TELLER",
            "operation_type_code": "CASH_WITHDRAWAL",
            "operation_type_name": "Physical Cash Withdrawal",
            "category_code": "FINANCIAL",
            "direction_code": "DEBIT",
            "default_transaction_type": "WITHDRAWAL",
            "description": "Counter cash payout from a customer deposit account.",
            "gl_impact_type": "DIRECT_POSTING",
            "is_fee_applicable": True,
            "default_fee_code": "CASH_WITHDRAWAL_FEE",
            "requires_approval": False,
            "is_system": True,
        },
        {
            "activity_code": "VAULT_TRANSFER_IN",
            "activity_name": "Branch Vault Float Refill",
            "module": "TELLER",
            "operation_type_code": "VAULT_TRANSFER",
            "operation_type_name": "Inter-Vault / Till Transfer",
            "category_code": "OPERATIONAL",
            "direction_code": "CREDIT",
            "default_transaction_type": "JOURNAL",
            "description": "Transfer of physical cash currency from main branch vault to cashier till drawer.",
            "gl_impact_type": "DIRECT_POSTING",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "VAULT_TRANSFER_OUT",
            "activity_name": "Branch Vault Cash Skim",
            "module": "TELLER",
            "operation_type_code": "VAULT_TRANSFER",
            "operation_type_name": "Inter-Vault / Till Transfer",
            "category_code": "OPERATIONAL",
            "direction_code": "DEBIT",
            "default_transaction_type": "JOURNAL",
            "description": "Transfer of excess till drawer cash back into the secure branch vault.",
            "gl_impact_type": "DIRECT_POSTING",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "TELLER_DRAWER_OPEN",
            "activity_name": "Teller Shift Opening & Cash Float",
            "module": "TELLER",
            "operation_type_code": "TELLER_DRAWER",
            "operation_type_name": "Teller Drawer Lifecycle",
            "category_code": "OPERATIONAL",
            "direction_code": "NON_FINANCIAL",
            "description": "Cashier daily shift commencement and opening float balance verification.",
            "gl_impact_type": "NO_GL",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "TELLER_DRAWER_CLOSE",
            "activity_name": "Teller Shift Balancing & Close",
            "module": "TELLER",
            "operation_type_code": "TELLER_DRAWER",
            "operation_type_name": "Teller Drawer Lifecycle",
            "category_code": "OPERATIONAL",
            "direction_code": "NON_FINANCIAL",
            "description": "End-of-shift cash drawer count, overage/shortage reconciliation, and vault handover.",
            "gl_impact_type": "NO_GL",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "LOAN_DISBURSEMENT",
            "activity_name": "Loan Principal Disbursal",
            "module": "LOANS",
            "operation_type_code": "LOAN_DISBURSEMENT",
            "operation_type_name": "Credit Facility Disbursal",
            "category_code": "FINANCIAL",
            "direction_code": "CREDIT",
            "default_transaction_type": "DISBURSEMENT",
            "description": "Disbursement of sanctioned loan principal into the client's current/savings account.",
            "gl_impact_type": "DIRECT_POSTING",
            "is_fee_applicable": True,
            "default_fee_code": "LOAN_PROCESSING_FEE",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "LOAN_REPAYMENT",
            "activity_name": "Loan Installment Collection",
            "module": "LOANS",
            "operation_type_code": "LOAN_REPAYMENT",
            "operation_type_name": "Credit Repayment Settlement",
            "category_code": "FINANCIAL",
            "direction_code": "DEBIT",
            "default_transaction_type": "REPAYMENT",
            "description": "Collection of scheduled principal, interest, and late penalty repayment from client account.",
            "gl_impact_type": "DIRECT_POSTING",
            "is_system": True,
        },
        {
            "activity_code": "SAVINGS_OPENING_DEPOSIT",
            "activity_name": "Savings Account Initial Funding",
            "module": "SAVINGS",
            "operation_type_code": "ACCOUNT_LIFECYCLE",
            "operation_type_name": "Account Deposit Funding",
            "category_code": "FINANCIAL",
            "direction_code": "CREDIT",
            "default_transaction_type": "DEPOSIT",
            "description": "Initial minimum opening deposit for new savings account product activation.",
            "gl_impact_type": "DIRECT_POSTING",
            "is_system": True,
        },
        {
            "activity_code": "FIXED_DEPOSIT_BOOKING",
            "activity_name": "Fixed Term Deposit Booking",
            "module": "SAVINGS",
            "operation_type_code": "FIXED_DEPOSIT",
            "operation_type_name": "Term Deposit Placement",
            "category_code": "FINANCIAL",
            "direction_code": "DEBIT",
            "default_transaction_type": "TRANSFER_OUT",
            "description": "Locking principal funds from client CASA into a contracted fixed deposit term account.",
            "gl_impact_type": "DIRECT_POSTING",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "FIXED_DEPOSIT_LIQUIDATION",
            "activity_name": "Fixed Term Deposit Liquidation",
            "module": "SAVINGS",
            "operation_type_code": "FIXED_DEPOSIT",
            "operation_type_name": "Term Deposit Payout",
            "category_code": "FINANCIAL",
            "direction_code": "CREDIT",
            "default_transaction_type": "TRANSFER_IN",
            "description": "Maturity payout or pre-mature liquidation of fixed deposit with accrued interest back to CASA.",
            "gl_impact_type": "DIRECT_POSTING",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "PAYMENT_ORDER_OUTWARD",
            "activity_name": "Outward Interbank Payment / RTGS",
            "module": "PAYMENTS",
            "operation_type_code": "PAYMENT_ORDER",
            "operation_type_name": "External Settlement Transfer",
            "category_code": "FINANCIAL",
            "direction_code": "DEBIT",
            "default_transaction_type": "TRANSFER_OUT",
            "description": "Outward clearing transfer via RTGS, EFT, ACH, or instant mobile payment gateway.",
            "gl_impact_type": "SUSPENSE_CLEARING",
            "is_fee_applicable": True,
            "default_fee_code": "RTGS_TRANSFER_FEE",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "EOD_BATCH_INTEREST",
            "activity_name": "End-of-Day Interest Capitalization",
            "module": "EOD",
            "operation_type_code": "SYSTEM_BATCH",
            "operation_type_name": "Automated Interest Posting",
            "category_code": "BATCH",
            "direction_code": "BOTH",
            "default_transaction_type": "JOURNAL",
            "description": "Daily batch calculation and accrual/capitalization of deposit interest and loan interest.",
            "gl_impact_type": "DIRECT_POSTING",
            "is_system": True,
        },
        {
            "activity_code": "PROVISIONING_RUN",
            "activity_name": "IFRS 9 ECL Loan Provisioning",
            "module": "PROVISIONING",
            "operation_type_code": "SYSTEM_BATCH",
            "operation_type_name": "Impairment Provisioning",
            "category_code": "BATCH",
            "direction_code": "BOTH",
            "default_transaction_type": "JOURNAL",
            "description": "Daily/monthly loan portfolio asset classification, arrears staging, and loss allowance posting.",
            "gl_impact_type": "DIRECT_POSTING",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "KYC_VERIFICATION",
            "activity_name": "Client KYC Verification",
            "module": "CLIENT",
            "operation_type_code": "COMPLIANCE_KYC",
            "operation_type_name": "Customer Due Diligence",
            "category_code": "COMPLIANCE",
            "direction_code": "NON_FINANCIAL",
            "description": "Identity verification, AML screening, and customer tier activation.",
            "gl_impact_type": "NO_GL",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "ACCOUNT_FREEZE",
            "activity_name": "Account Freeze Order",
            "module": "ACCOUNT",
            "operation_type_code": "ACCOUNT_LIFECYCLE",
            "operation_type_name": "Account Administrative Restriction",
            "category_code": "ADMINISTRATIVE",
            "direction_code": "NON_FINANCIAL",
            "description": "Total debit/credit freeze placed on account by court order, AML compliance, or bank policy.",
            "gl_impact_type": "NO_GL",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "TRANSACTION_REVERSAL",
            "activity_name": "Financial Transaction Reversal",
            "module": "TRANSACTIONS",
            "operation_type_code": "REVERSAL_OPERATION",
            "operation_type_name": "Transaction Correction Reversal",
            "category_code": "FINANCIAL",
            "direction_code": "BOTH",
            "default_transaction_type": "JOURNAL",
            "description": "Balancing reversal of an incorrect posting with mirrored double-entry ledger offset.",
            "gl_impact_type": "DIRECT_POSTING",
            "requires_approval": True,
            "is_system": True,
        },
        {
            "activity_code": "FEE_MAINTENANCE_CHARGE",
            "activity_name": "Account Maintenance Charge",
            "module": "FEES",
            "operation_type_code": "FEES_CHARGE",
            "operation_type_name": "Periodic Fee Deduction",
            "category_code": "FINANCIAL",
            "direction_code": "DEBIT",
            "default_transaction_type": "FEE",
            "description": "Monthly ledger fee or maintenance tariff deduction debited from customer account.",
            "gl_impact_type": "DIRECT_POSTING",
            "is_fee_applicable": True,
            "is_system": True,
        },
    ]

    created = []
    for item in DEFAULT_CONFIGS:
        existing = db.query(SystemActivityOperation).filter(
            SystemActivityOperation.institution_id == institution_id,
            SystemActivityOperation.activity_code == item["activity_code"],
        ).first()
        if not existing:
            rec = SystemActivityOperation(
                institution_id=institution_id,
                **item,
            )
            db.add(rec)
            created.append(rec)

    if created:
        db.commit()
        for r in created:
            db.refresh(r)

    return db.query(SystemActivityOperation).filter(
        (SystemActivityOperation.institution_id == institution_id) |
        (SystemActivityOperation.institution_id == None)
    ).all()

