"""
Security Module â€” FastAPI Routers
Endpoints:
  /security/passwords/{user_id}         â€” password history & change
  /security/sessions                    â€” session management
  /security/sessions/{session_id}       â€” session detail
  /security/2fa/{user_id}               â€” 2FA methods per user
  /security/2fa/methods/{mfa_id}        â€” 2FA method lifecycle
  /security/events                      â€” security event log
  /security/access-logs                 â€” access audit trail
"""
from __future__ import annotations
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.auth.core import get_current_active_user
from sqlalchemy.orm import Session

from app.database import get_db
from app.security import services
from app.security.schemas import (
    PasswordChangeRequest, PasswordHistoryOut,
    SessionCreate, SessionOut, SessionEndRequest, SessionRevokeAllRequest,
    TwoFactorEnrollRequest, TwoFactorOut,
    SecurityEventCreate, SecurityEventOut,
    AccessLogCreate, AccessLogOut,
)

router = APIRouter(prefix="/security", tags=["Security"], dependencies=[Depends(get_current_active_user)])


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Password History â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/passwords/{user_id}/change",
    response_model=PasswordHistoryOut,
    status_code=status.HTTP_201_CREATED,
    summary="Change a user's password (records history)",
)
def change_password(
    user_id: uuid.UUID,
    payload: PasswordChangeRequest,
    db: Session = Depends(get_db),
):
    return services.change_password(db, user_id, payload)


from app.institution.models import User


@router.get(
    "/passwords/me/history",
    response_model=List[PasswordHistoryOut],
    summary="List password change history for the current authenticated user",
)
def get_my_password_history(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.list_password_history(db, current_user.id)


@router.get(
    "/passwords/{user_id}/history",
    response_model=List[PasswordHistoryOut],
    summary="List password change history for a user",
)
def get_password_history(user_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.list_password_history(db, user_id)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Sessions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/sessions",
    response_model=SessionOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new authenticated session",
)
def create_session(payload: SessionCreate, db: Session = Depends(get_db)):
    return services.create_session(db, payload)


@router.get(
    "/sessions/{session_id}",
    response_model=SessionOut,
    summary="Get session details",
)
def get_session(session_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_session(db, session_id)


@router.get(
    "/sessions/user/{user_id}",
    response_model=List[SessionOut],
    summary="List all sessions for a user",
)
def list_sessions(
    user_id: uuid.UUID,
    active_only: bool = Query(False, description="Return only active sessions"),
    db: Session = Depends(get_db),
):
    return services.list_user_sessions(db, user_id, active_only)


@router.post(
    "/sessions/token/{token}/touch",
    response_model=SessionOut,
    summary="Heartbeat â€” extend session expiry",
)
def touch_session(token: str, extend_minutes: int = Query(30), db: Session = Depends(get_db)):
    return services.touch_session(db, token, extend_minutes)


@router.post(
    "/sessions/token/{token}/end",
    response_model=SessionOut,
    summary="End (logout) a specific session by token",
)
def end_session(token: str, payload: SessionEndRequest, db: Session = Depends(get_db)):
    return services.end_session(db, token, payload)


@router.post(
    "/sessions/user/{user_id}/revoke-all",
    summary="Revoke all active sessions for a user",
)
def revoke_all(user_id: uuid.UUID, payload: SessionRevokeAllRequest, db: Session = Depends(get_db)):
    count = services.revoke_all_sessions(db, user_id, payload)
    return {"revoked_sessions": count}


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Two-Factor Auth â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/2fa/enroll",
    response_model=TwoFactorOut,
    status_code=status.HTTP_201_CREATED,
    summary="Enrol a 2FA method for a user",
)
def enroll_2fa(payload: TwoFactorEnrollRequest, db: Session = Depends(get_db)):
    return services.enroll_2fa(db, payload)


@router.get(
    "/2fa/user/{user_id}",
    response_model=List[TwoFactorOut],
    summary="List 2FA methods for a user",
)
def list_2fa(user_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.list_user_2fa(db, user_id)


@router.post(
    "/2fa/methods/{mfa_id}/enable",
    response_model=TwoFactorOut,
    summary="Activate a 2FA method after successful verification",
)
def enable_2fa(mfa_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.enable_2fa(db, mfa_id)


@router.post(
    "/2fa/methods/{mfa_id}/disable",
    response_model=TwoFactorOut,
    summary="Disable a 2FA method",
)
def disable_2fa(
    mfa_id: uuid.UUID,
    disabled_by: Optional[uuid.UUID] = Query(None),
    reason: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    return services.disable_2fa(db, mfa_id, disabled_by, reason)


@router.post(
    "/2fa/methods/{mfa_id}/use",
    response_model=TwoFactorOut,
    summary="Record a successful 2FA use (increments use_count)",
)
def record_2fa_use(mfa_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.record_2fa_use(db, mfa_id)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Security Events â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/events",
    response_model=SecurityEventOut,
    status_code=status.HTTP_201_CREATED,
    summary="Append a security event to the audit log",
)
def create_event(payload: SecurityEventCreate, db: Session = Depends(get_db)):
    return services.log_security_event(db, payload)


@router.get(
    "/events",
    response_model=List[SecurityEventOut],
    summary="Query the security event log",
)
def list_events(
    user_id: Optional[uuid.UUID] = Query(None),
    severity: Optional[str] = Query(None, description="INFO | WARNING | ERROR | CRITICAL"),
    event_type: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return services.list_security_events(db, user_id, severity, event_type, limit, offset)


@router.get(
    "/events/failed-logins",
    summary="Count recent failed login attempts for a username / IP",
)
def failed_logins(
    username: str = Query(...),
    ip_address: Optional[str] = Query(None),
    minutes: int = Query(15),
    db: Session = Depends(get_db),
):
    count = services.count_recent_failed_logins(db, username, ip_address, minutes)
    return {"username": username, "window_minutes": minutes, "failed_attempts": count}


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Access Logs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/access-logs",
    response_model=AccessLogOut,
    status_code=status.HTTP_201_CREATED,
    summary="Write an access log entry",
)
def write_log(payload: AccessLogCreate, db: Session = Depends(get_db)):
    return services.write_access_log(db, payload)


@router.get(
    "/access-logs",
    response_model=List[AccessLogOut],
    summary="Query access audit logs",
)
def list_logs(
    user_id: Optional[uuid.UUID] = Query(None),
    resource: Optional[str] = Query(None),
    resource_id: Optional[uuid.UUID] = Query(None),
    failures_only: bool = Query(False),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return services.list_access_logs(db, user_id, resource, resource_id, failures_only, limit, offset)
