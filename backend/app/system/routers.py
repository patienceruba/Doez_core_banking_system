"""
System Configuration Module — FastAPI Routers
Endpoints:
  /system/parameters          — Global system parameters
  /system/parameters/{key}    — Single parameter by key
  /system/settings            — Per-institution settings
  /system/reference-data      — Reference data / lookup codes
  /system/sequences           — Sequence generator
  /system/business-dates      — Business dates lifecycle
"""
from typing import List, Optional
import uuid
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from app.auth.core import get_current_active_user, require_permission
from app.institution.models import User
from app.database import get_db
from app.system import services
from app.system.schemas import (
    SystemParameterCreate,
    SystemParameterUpdate,
    SystemParameterOut,
    SystemSettingCreate,
    SystemSettingUpdate,
    SystemSettingOut,
    ReferenceDataCreate,
    ReferenceDataUpdate,
    ReferenceDataOut,
    SequenceCreate,
    SequenceOut,
    SequenceNextOut,
    BusinessDateCreate,
    BusinessDateEodRequest,
    BusinessDateRollRequest,
    BusinessDateOut,
    WorkingDayCreate,
    WorkingDayUpdate,
    WorkingDayOut,
    SystemActivityOperationCreate,
    SystemActivityOperationUpdate,
    SystemActivityOperationOut,
)

router = APIRouter(prefix="/system", tags=["System Configuration"], dependencies=[Depends(get_current_active_user)])


# ─────────────────────────── Working Days ───────────────────────────────

@router.get(
    "/working-days/{institution_id}",
    response_model=List[WorkingDayOut],
    summary="Get 7-day working schedule for an institution",
)
def get_working_days(institution_id: uuid.UUID, db: Session = Depends(get_db)):
    """Retrieve all 7 days of the week schedule with opening/closing hours. Auto-seeds if unconfigured."""
    return services.list_working_days(db, institution_id)


@router.post(
    "/working-days",
    response_model=WorkingDayOut,
    summary="Create or update a working day configuration",
)
def upsert_working_day(payload: WorkingDayCreate, db: Session = Depends(get_db)):
    """Update working status, opening and closing hours for a specific day of the week."""
    return services.upsert_working_day(db, payload)


@router.post(
    "/working-days/{institution_id}/seed",
    response_model=List[WorkingDayOut],
    summary="Reset/seed default Monday-Saturday working days schedule",
)
def seed_institution_working_days(institution_id: uuid.UUID, db: Session = Depends(get_db)):
    """Force-seeds standard 7-day schedule (Mon-Fri 8-17h, Sat 8-13h, Sun closed)."""
    from app.seeders.seed_working_days import seed_working_days_for_institution
    seed_working_days_for_institution(db, institution_id)
    return services.list_working_days(db, institution_id)



# ─────────────────────────── System Parameters ──────────────────────────

@router.get(
    "/parameters",
    response_model=List[SystemParameterOut],
    summary="List all global system parameters",
)
def list_parameters(
    category: Optional[str] = Query(None, description="Filter by parameter category (GENERAL, SECURITY, TELLER, EOD, PAYMENTS)"),
    public_only: bool = Query(False, description="Filter only public parameters"),
    db: Session = Depends(get_db),
):
    return services.list_system_parameters(db, category, public_only)


@router.get(
    "/parameters/{key}",
    response_model=SystemParameterOut,
    summary="Get a single system parameter by key",
)
def get_parameter(key: str, db: Session = Depends(get_db)):
    return services.get_system_parameter_by_key(db, key)


@router.post(
    "/parameters",
    response_model=SystemParameterOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new system parameter",
)
def create_parameter(payload: SystemParameterCreate, db: Session = Depends(get_db)):
    return services.create_system_parameter(db, payload)


@router.put(
    "/parameters/{key}",
    response_model=SystemParameterOut,
    summary="Update an editable system parameter value",
)
def update_parameter(
    key: str,
    payload: SystemParameterUpdate,
    db: Session = Depends(get_db),
):
    return services.update_system_parameter(db, key, payload)


# ─────────────────────────── System Settings (per institution) ──────────

@router.get(
    "/settings/{institution_id}",
    response_model=List[SystemSettingOut],
    summary="List settings for an institution",
)
def list_settings(
    institution_id: uuid.UUID,
    category: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    return services.list_system_settings(db, institution_id, category)


@router.post(
    "/settings",
    response_model=SystemSettingOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create or update an institution setting",
)
def set_setting(payload: SystemSettingCreate, db: Session = Depends(get_db)):
    return services.create_system_setting(db, payload)


# ─────────────────────────── Reference Data ─────────────────────────────

@router.get(
    "/reference-data/{category_code}",
    response_model=List[ReferenceDataOut],
    summary="List reference data items by category",
)
def list_reference_data(
    category_code: str,
    institution_id: Optional[uuid.UUID] = Query(None),
    active_only: bool = Query(True),
    db: Session = Depends(get_db),
):
    return services.list_reference_data(db, category_code, institution_id, active_only)


# ─────────────────────────── Sequences ──────────────────────────────────

@router.post(
    "/sequences/{code}/next",
    response_model=SequenceNextOut,
    summary="Generate next value for a sequence",
)
def next_sequence(
    code: str,
    institution_id: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db),
):
    val = services.get_next_sequence_value(db, code, institution_id)
    return {"sequence_code": code, "formatted_value": val, "raw_value": 0}


# ─────────────────────────── System Activity Operations ─────────────────

@router.get(
    "/activity-operations",
    response_model=List[SystemActivityOperationOut],
    summary="List all system activities and their configured operation types",
)
def list_activity_operations(
    institution_id: Optional[uuid.UUID] = Query(None),
    module: Optional[str] = Query(None, description="Filter by module: TRANSACTIONS, TELLER, LOANS, SAVINGS, PAYMENTS, EOD, etc."),
    category_code: Optional[str] = Query(None, description="FINANCIAL, OPERATIONAL, ADMINISTRATIVE, COMPLIANCE, BATCH"),
    is_active: Optional[bool] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    """Retrieve all system activities mapped to their corresponding operational types, GL impacts, and approval rules."""
    return services.list_activity_operations(db, institution_id, module, category_code, is_active, skip, limit)


@router.post(
    "/activity-operations",
    response_model=SystemActivityOperationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Configure an operation type for a system activity",
)
def create_activity_operation(
    payload: SystemActivityOperationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("SYSTEM_SYSTEMSETTING_UPDATE")),
):
    """Register or customize a new system activity and its linked operation type."""
    return services.create_activity_operation(db, payload)


@router.get(
    "/activity-operations/{config_id}",
    response_model=SystemActivityOperationOut,
    summary="Get single activity operation mapping",
)
def get_activity_operation(
    config_id: uuid.UUID,
    db: Session = Depends(get_db),
):
    return services.get_activity_operation(db, config_id)


@router.patch(
    "/activity-operations/{config_id}",
    response_model=SystemActivityOperationOut,
    summary="Update activity operation configuration (maker-checker, fee, GL impact, status)",
)
def update_activity_operation(
    config_id: uuid.UUID,
    payload: SystemActivityOperationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("SYSTEM_SYSTEMSETTING_UPDATE")),
):
    return services.update_activity_operation(db, config_id, payload)


@router.delete(
    "/activity-operations/{config_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete non-system activity operation mapping",
)
def delete_activity_operation(
    config_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("SYSTEM_SYSTEMSETTING_UPDATE")),
):
    services.delete_activity_operation(db, config_id)


@router.post(
    "/activity-operations/seed",
    response_model=List[SystemActivityOperationOut],
    summary="Seed standard core banking activity operation mappings",
)
def seed_activity_operations(
    institution_id: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("SYSTEM_SYSTEMSETTING_UPDATE")),
):
    """Force-seeds standard core banking activities across all banking modules."""
    return services.seed_default_activity_operations(db, institution_id)

