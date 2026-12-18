"""
Mobile App Monitoring Module — FastAPI Routers
Endpoints:
  GET   /mobile/overview                     — Live telemetry, KPI metrics, endpoint health, channel config
  GET   /mobile/config                       — Get mobile app channel configuration
  PUT   /mobile/config                       — Update mobile app channel configuration, version rules, maintenance mode
  GET   /mobile/devices                      — List registered customer mobile devices & active sessions
  POST  /mobile/devices                      — Bind/register a customer mobile device
  POST  /mobile/devices/{device_id}/action   — Terminate session, lock, suspend, unlock, reset PIN, trust/untrust
  GET   /mobile/logs                         — List real-time mobile app API & transaction logs
  POST  /mobile/logs                         — Record/simulate mobile app transaction or health probe
  GET   /mobile/alerts                       — List mobile security, root/jailbreak, and fraud alerts
  POST  /mobile/alerts/{alert_id}/resolve    — Resolve security alert or block compromised device
  POST  /mobile/seed                         — Seed/refresh sample mobile telemetry
"""
from __future__ import annotations
import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.core import get_current_active_user, require_permission
from app.mobile import services
from app.mobile.schemas import (
    MobileChannelConfigUpdate,
    MobileChannelConfigOut,
    MobileDeviceCreate,
    MobileDeviceActionPayload,
    MobileDeviceOut,
    MobileActivityLogCreate,
    MobileTransactionStatusUpdate,
    MobileActivityLogOut,
    MobileSecurityAlertResolve,
    MobileSecurityAlertOut,
    MobileMonitoringOverviewOut,
)

router = APIRouter(
    prefix="/mobile",
    tags=["Mobile App Monitoring"],
    dependencies=[Depends(get_current_active_user)],
)

MOBILE_VIEW_PERMS = (
    "MOBILE_MONITORING_VIEW",
    "MOBILE_DEVICE_VIEW",
    "SYSTEM_INTEGRATION_VIEW",
    "INTEGRATION_INTEGRATION_VIEW",
    "SECURITY_AUDITLOG_VIEW",
    "SYSTEM_SYSTEMSETTING_VIEW",
)

MOBILE_MANAGE_PERMS = (
    "MOBILE_MONITORING_MANAGE",
    "MOBILE_DEVICE_MANAGE",
    "SYSTEM_INTEGRATION_UPDATE",
    "INTEGRATION_INTEGRATION_UPDATE",
    "SYSTEM_SYSTEMSETTING_UPDATE",
    "SECURITY_USER_UPDATE",
)


@router.get(
    "/overview",
    response_model=MobileMonitoringOverviewOut,
    summary="Get Mobile App Monitoring overview, KPIs, and endpoint health",
    dependencies=[Depends(require_permission(*MOBILE_VIEW_PERMS))],
)
def get_mobile_overview(
    institution_id: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db),
):
    inst_id = services.resolve_institution_id(db, institution_id)
    return services.get_overview(db, inst_id)


@router.get(
    "/config",
    response_model=MobileChannelConfigOut,
    summary="Get Mobile Banking channel configuration & version rules",
    dependencies=[Depends(require_permission(*MOBILE_VIEW_PERMS))],
)
def get_mobile_config(
    institution_id: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db),
):
    inst_id = services.resolve_institution_id(db, institution_id)
    return services.get_or_create_config(db, inst_id)


@router.put(
    "/config",
    response_model=MobileChannelConfigOut,
    summary="Update Mobile Banking channel configuration, limits & maintenance kill-switch",
    dependencies=[Depends(require_permission(*MOBILE_MANAGE_PERMS))],
)
def update_mobile_config(
    payload: MobileChannelConfigUpdate,
    institution_id: Optional[uuid.UUID] = Query(None),
    current_user=Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    inst_id = services.resolve_institution_id(db, institution_id)
    return services.update_config(db, inst_id, payload, user_id=getattr(current_user, "id", None))


@router.get(
    "/devices",
    response_model=List[MobileDeviceOut],
    summary="List registered customer mobile devices and active sessions",
    dependencies=[Depends(require_permission(*MOBILE_VIEW_PERMS))],
)
def list_mobile_devices(
    institution_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    os_platform: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    inst_id = services.resolve_institution_id(db, institution_id)
    return services.list_devices(db, inst_id, status_code=status_code, os_platform=os_platform, search=search)


@router.post(
    "/devices",
    response_model=MobileDeviceOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register / bind a mobile device to a customer",
    dependencies=[Depends(require_permission(*MOBILE_MANAGE_PERMS))],
)
def create_mobile_device(
    payload: MobileDeviceCreate,
    db: Session = Depends(get_db),
):
    return services.register_device(db, payload)


@router.post(
    "/devices/{device_id}/action",
    response_model=MobileDeviceOut,
    summary="Execute security action on a mobile device (terminate session, lock, unlock, reset PIN)",
    dependencies=[Depends(require_permission(*MOBILE_MANAGE_PERMS))],
)
def execute_device_action(
    device_id: uuid.UUID,
    payload: MobileDeviceActionPayload,
    db: Session = Depends(get_db),
):
    return services.perform_device_action(db, device_id, payload)


@router.get(
    "/logs",
    response_model=List[MobileActivityLogOut],
    summary="List mobile channel API & transaction telemetry logs",
    dependencies=[Depends(require_permission(*MOBILE_VIEW_PERMS))],
)
def list_mobile_logs(
    institution_id: Optional[uuid.UUID] = Query(None),
    activity_type: Optional[str] = Query(None),
    status_code: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    inst_id = services.resolve_institution_id(db, institution_id)
    return services.list_activity_logs(db, inst_id, activity_type=activity_type, status_code=status_code, limit=limit)


@router.post(
    "/logs",
    response_model=MobileActivityLogOut,
    status_code=status.HTTP_201_CREATED,
    summary="Record or simulate a mobile banking transaction / API probe",
    dependencies=[Depends(require_permission(*MOBILE_VIEW_PERMS))],
)
def create_mobile_log(
    payload: MobileActivityLogCreate,
    db: Session = Depends(get_db),
):
    return services.record_activity_log(db, payload)


@router.patch(
    "/logs/{log_id}/status",
    response_model=MobileActivityLogOut,
    summary="Update mobile transaction status (Complete, Retry, or Reverse)",
    dependencies=[Depends(require_permission(*MOBILE_MANAGE_PERMS))],
)
def update_mobile_log_status(
    log_id: uuid.UUID,
    payload: MobileTransactionStatusUpdate,
    db: Session = Depends(get_db),
):
    return services.update_transaction_status(db, log_id, payload)


@router.get(
    "/alerts",
    response_model=List[MobileSecurityAlertOut],
    summary="List mobile banking security, fraud, and device integrity alerts",
    dependencies=[Depends(require_permission(*MOBILE_VIEW_PERMS))],
)
def list_mobile_alerts(
    institution_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    severity: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    inst_id = services.resolve_institution_id(db, institution_id)
    return services.list_security_alerts(db, inst_id, status_code=status_code, severity=severity)


@router.post(
    "/alerts/{alert_id}/resolve",
    response_model=MobileSecurityAlertOut,
    summary="Resolve a mobile security alert or block the associated device",
    dependencies=[Depends(require_permission(*MOBILE_MANAGE_PERMS))],
)
def resolve_mobile_alert(
    alert_id: uuid.UUID,
    payload: MobileSecurityAlertResolve,
    current_user=Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.resolve_security_alert(
        db,
        alert_id,
        payload,
        user_id=getattr(current_user, "id", None),
    )


@router.post(
    "/seed",
    summary="Seed or refresh sample mobile banking telemetry",
    dependencies=[Depends(require_permission(*MOBILE_MANAGE_PERMS))],
)
def seed_mobile_telemetry(
    institution_id: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db),
):
    inst_id = services.resolve_institution_id(db, institution_id)
    services.ensure_sample_mobile_telemetry(db, inst_id, force=True)
    return {"status": "ok", "message": "Mobile banking telemetry seeded."}
