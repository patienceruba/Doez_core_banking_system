"""
Dashboard Module — FastAPI Router
"""
from __future__ import annotations
import uuid
from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.core import get_current_active_user
from app.institution.models import User
from app.dashboard import services
from app.dashboard.schemas import DashboardOverviewResponse

router = APIRouter(prefix="/dashboard", tags=["Dashboard Overview"], dependencies=[Depends(get_current_active_user)])


@router.get("/overview", response_model=DashboardOverviewResponse, summary="Get real-time core banking dashboard metrics, KPI stats, charts, and activity feeds")
def get_dashboard_overview(
    institution_id: Optional[uuid.UUID] = Query(None, description="Optional tenant institution filter"),
    period: str = Query("12M", description="Chart trend period filter (12M|6M|30D)"),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Returns verified, live core banking metrics from active accounts, loan portfolios,
    teller tills, general ledger movements, branch positions, and pending approval workflows.
    """
    return services.get_realtime_dashboard(
        db=db,
        institution_id=institution_id,
        current_user=current_user,
        period=period,
    )
