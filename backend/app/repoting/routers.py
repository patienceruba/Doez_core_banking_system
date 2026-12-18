"""
Reporting Module — FastAPI Routers
"""
from __future__ import annotations
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, Query, Request, status
from app.auth.core import get_current_active_user, require_permission
from app.institution.models import User
from sqlalchemy.orm import Session

from app.database import get_db
from app.repoting import services
from app.repoting.schemas import (
    ReportDefinitionCreate, ReportDefinitionUpdate, ReportDefinitionOut,
    ReportParameterCreate, ReportParameterOut,
    ReportScheduleCreate, ReportScheduleUpdate, ReportScheduleOut,
    ReportRunRequest, ReportLogFinishRequest, ReportLogDeliveryUpdate, ReportLogOut,
    ReportExecuteRequest, ReportDataResponse,
)

router = APIRouter(prefix="/reports", tags=["Reporting"], dependencies=[Depends(get_current_active_user)])


# ─────────────────────────── Report Definitions ───────────────────────────

@router.post("/definitions", response_model=ReportDefinitionOut,
             status_code=status.HTTP_201_CREATED, summary="Register a report definition")
def create_definition(
    payload: ReportDefinitionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTDEFINITION_CREATE")),
):
    return services.create_report_definition(db, payload)


def _get_user_effective_perm_codes(current_user: User) -> tuple[bool, set[str]]:
    """Resolve (is_admin, uppercase_permission_codes) from the authoritative Identity DB."""
    if getattr(current_user, "is_admin", False) or (
        getattr(current_user, "username", "") and current_user.username.lower() in ["admin", "superuser", "superadmin"]
    ):
        return True, {"*"}
    from app.config.database import IdentitySessionLocal
    from app.rbac.services import get_user_effective_permissions
    id_db = IdentitySessionLocal()
    try:
        eff = get_user_effective_permissions(id_db, current_user.id)
        return False, set((c or "").upper() for c in (eff.permission_codes or []))
    finally:
        id_db.close()


def _user_can_view_report_def(is_admin: bool, codes: set[str], defn) -> bool:
    if is_admin or "*" in codes or "ALL" in codes:
        return True
    code_up = (getattr(defn, "code", "") or "").upper()
    req_perm = (getattr(defn, "required_permission", None) or f"REPORT_{code_up}_VIEW").strip().upper()
    return (
        req_perm in codes
        or f"REPORT_{code_up}_VIEW" in codes
        or f"REPORT_{code_up}" in codes
        or code_up in codes
    )


@router.get("/definitions", response_model=List[ReportDefinitionOut],
            summary="List available reports the current user has permission to view")
def list_definitions(
    institution_id: Optional[uuid.UUID] = Query(None),
    category_code: Optional[str] = Query(None,
        description="ACCOUNTING|CUSTOMER|LENDING|OPERATIONS|COMPLIANCE|REGULATORY"),
    active_only: bool = Query(True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    all_defs = services.list_report_definitions(db, institution_id, category_code, active_only)
    is_admin, codes = _get_user_effective_perm_codes(current_user)
    return [d for d in all_defs if _user_can_view_report_def(is_admin, codes, d)]


@router.get("/definitions/{defn_id}", response_model=ReportDefinitionOut,
            summary="Get a report definition by ID")
def get_definition(
    defn_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    defn = services.get_report_definition(db, defn_id)
    is_admin, codes = _get_user_effective_perm_codes(current_user)
    if not _user_can_view_report_def(is_admin, codes, defn):
        from fastapi import HTTPException
        req_perm = defn.required_permission or f"REPORT_{defn.code}_VIEW"
        raise HTTPException(
            status_code=403,
            detail=f"Permission Denied: You lack the required permission ({req_perm}) to view report '{defn.name}'.",
        )
    return defn


@router.get("/definitions/by-code/{code}", response_model=ReportDefinitionOut,
            summary="Resolve a report by code (institution-specific → global fallback)")
def get_definition_by_code(
    code: str,
    institution_id: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    defn = services.get_report_definition_by_code(db, code, institution_id)
    is_admin, codes = _get_user_effective_perm_codes(current_user)
    if not _user_can_view_report_def(is_admin, codes, defn):
        from fastapi import HTTPException
        req_perm = defn.required_permission or f"REPORT_{defn.code}_VIEW"
        raise HTTPException(
            status_code=403,
            detail=f"Permission Denied: You lack the required permission ({req_perm}) to view report '{defn.name}'.",
        )
    return defn


@router.patch("/definitions/{defn_id}", response_model=ReportDefinitionOut,
              summary="Update a report definition (auto-increments version)")
def update_definition(
    defn_id: uuid.UUID,
    payload: ReportDefinitionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTDEFINITION_UPDATE")),
):
    return services.update_report_definition(db, defn_id, payload)


# ─────────────────────────── Report Parameters ───────────────────────────

@router.post("/definitions/{defn_id}/parameters", response_model=ReportParameterOut,
             status_code=status.HTTP_201_CREATED, summary="Add an input parameter to a report")
def add_parameter(
    defn_id: uuid.UUID,
    payload: ReportParameterCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTDEFINITION_UPDATE")),
):
    payload.report_definition_id = defn_id
    return services.add_parameter(db, payload)


@router.get("/definitions/{defn_id}/parameters", response_model=List[ReportParameterOut],
            summary="Get all parameters for a report (ordered by position)")
def list_parameters(
    defn_id: uuid.UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    from fastapi import HTTPException

    defn = services.get_report_definition(db, defn_id)
    is_admin, codes = _get_user_effective_perm_codes(current_user)
    if not _user_can_view_report_def(is_admin, codes, defn):
        req_perm = defn.required_permission or f"REPORT_{defn.code}_VIEW"
        raise HTTPException(
            status_code=403,
            detail=f"Permission Denied: You lack the required permission ({req_perm}) to view parameters for report '{defn.name}'.",
        )
    return services.list_parameters(db, defn_id)


@router.delete("/parameters/{param_id}", status_code=status.HTTP_204_NO_CONTENT,
               summary="Remove a report parameter")
def delete_parameter(
    param_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTDEFINITION_UPDATE", "REPORT_REPORTDEFINITION_DELETE")),
):
    services.delete_parameter(db, param_id)


# ─────────────────────────── Report Schedules ───────────────────────────

@router.post("/schedules", response_model=ReportScheduleOut,
             status_code=status.HTTP_201_CREATED, summary="Create a cron-based report schedule")
def create_schedule(
    payload: ReportScheduleCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTSCHEDULE_CREATE")),
):
    return services.create_schedule(db, payload)


@router.get("/schedules", response_model=List[ReportScheduleOut], summary="List report schedules")
def list_schedules(
    institution_id: Optional[uuid.UUID] = Query(None),
    report_definition_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None, description="ACTIVE|PAUSED|COMPLETED|FAILED"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTSCHEDULE_VIEW")),
):
    return services.list_schedules(db, institution_id, report_definition_id, status_code)


@router.get("/schedules/{sched_id}", response_model=ReportScheduleOut, summary="Get a schedule by ID")
def get_schedule(
    sched_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTSCHEDULE_VIEW")),
):
    return services.get_schedule(db, sched_id)


@router.patch("/schedules/{sched_id}", response_model=ReportScheduleOut, summary="Update a schedule")
def update_schedule(
    sched_id: uuid.UUID,
    payload: ReportScheduleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTSCHEDULE_UPDATE")),
):
    return services.update_schedule(db, sched_id, payload)


@router.post("/schedules/{sched_id}/pause", response_model=ReportScheduleOut,
             summary="Pause an active schedule")
def pause_schedule(
    sched_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTSCHEDULE_UPDATE")),
):
    return services.pause_schedule(db, sched_id)


@router.post("/schedules/{sched_id}/resume", response_model=ReportScheduleOut,
             summary="Resume a paused schedule")
def resume_schedule(
    sched_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTSCHEDULE_UPDATE")),
):
    return services.resume_schedule(db, sched_id)


# ─────────────────────────── Report Runs ───────────────────────────

@router.post("/runs", response_model=ReportLogOut,
             status_code=status.HTTP_201_CREATED,
             summary="Trigger a report run (manual or scheduled) — returns RUNNING log entry")
def start_run(
    payload: ReportRunRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTRUN_CREATE")),
):
    return services.start_report_run(db, payload)


@router.post("/runs/{log_id}/finish", response_model=ReportLogOut,
             summary="Report engine callback — mark run as SUCCESS, FAILED, or CANCELLED")
def finish_run(
    log_id: uuid.UUID,
    payload: ReportLogFinishRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTRUN_UPDATE")),
):
    return services.finish_report_run(db, log_id, payload)


@router.patch("/runs/{log_id}/delivery", response_model=ReportLogOut,
              summary="Record delivery status for a completed report")
def update_delivery(
    log_id: uuid.UUID,
    payload: ReportLogDeliveryUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTRUN_UPDATE")),
):
    return services.update_delivery(db, log_id, payload)


@router.get("/runs", response_model=List[ReportLogOut], summary="Query report execution history")
def list_runs(
    institution_id: Optional[uuid.UUID] = Query(None),
    report_definition_id: Optional[uuid.UUID] = Query(None),
    report_schedule_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None, description="RUNNING|SUCCESS|FAILED|CANCELLED"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTRUN_VIEW", "SECURITY_AUDITLOG_VIEW")),
):
    return services.list_logs(db, institution_id, report_definition_id, report_schedule_id, status_code, limit, offset)


@router.get("/runs/{log_id}", response_model=ReportLogOut, summary="Get a specific run log")
def get_run(
    log_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORTRUN_VIEW", "SECURITY_AUDITLOG_VIEW")),
):
    return services.get_log(db, log_id)


# ─────────────────────────── Live Interactive Report Execution ──────────

@router.post("/execute/{code}", response_model=ReportDataResponse,
             summary="Execute a live core banking report and return calculated analytics, KPIs, and rows")
def execute_report(
    code: str,
    payload: Optional[ReportExecuteRequest] = None,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    req = payload or ReportExecuteRequest()
    inst_id = req.institution_id or getattr(current_user, "institution_id", None)
    return services.execute_report(
        db=db,
        report_code=code,
        institution_id=inst_id,
        user_id=current_user.id,
        parameters=req.parameters,
        limit=req.limit,
    )


@router.post("/seed-standards", summary="Seed standard CBS report definitions")
def seed_standard_reports(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("REPORT_REPORT_SEED", "SYSTEM_SYSTEMSETTING_UPDATE")),
):
    return services.seed_standard_reports(db)


@router.get("/export-html/{code}", summary="Generate a clean, standalone formal banking statement HTML document")
def export_report_html(
    code: str,
    request: Request,
    institution_id: Optional[uuid.UUID] = Query(None),
    limit: int = Query(2000, ge=1, le=10000),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    from fastapi.responses import HTMLResponse
    from app.institution.models import Institution

    inst_id = institution_id or getattr(current_user, "institution_id", None)
    
    # Extract all dynamic filter parameters from query parameters
    params = dict(request.query_params)
    params.pop("institution_id", None)
    params.pop("limit", None)

    data = services.execute_report(
        db=db,
        report_code=code,
        institution_id=inst_id,
        user_id=current_user.id,
        parameters=params,
        limit=limit,
    )
    inst_name = None
    inst_logo = None
    inst_code = None
    if inst_id:
        inst = db.query(Institution).filter(Institution.id == inst_id).first()
        if inst:
            inst_name = inst.name
            inst_logo = inst.logo
            inst_code = inst.code

    html_content = services.render_standalone_report_html(
        data,
        institution_name=inst_name,
        institution_logo=inst_logo,
        institution_code=inst_code,
    )
    return HTMLResponse(content=html_content, status_code=200)


@router.get("/export-csv/{code}", summary="Generate a formal banking statement CSV spreadsheet with institutional branding and logo")
def export_report_csv(
    code: str,
    request: Request,
    institution_id: Optional[uuid.UUID] = Query(None),
    limit: int = Query(5000, ge=1, le=10000),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    from fastapi.responses import Response
    from app.institution.models import Institution

    inst_id = institution_id or getattr(current_user, "institution_id", None)

    params = dict(request.query_params)
    params.pop("institution_id", None)
    params.pop("limit", None)

    data = services.execute_report(
        db=db,
        report_code=code,
        institution_id=inst_id,
        user_id=current_user.id,
        parameters=params,
        limit=limit,
    )
    inst_name = None
    inst_logo = None
    inst_code = None
    if inst_id:
        inst = db.query(Institution).filter(Institution.id == inst_id).first()
        if inst:
            inst_name = inst.name
            inst_logo = inst.logo
            inst_code = inst.code

    csv_content = services.render_standalone_report_csv(
        data,
        institution_name=inst_name,
        institution_logo=inst_logo,
        institution_code=inst_code,
    )
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{code}_{inst_code or "REPORT"}.csv"'}
    )


