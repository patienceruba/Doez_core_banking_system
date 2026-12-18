"""
Security Module — Business Logic / Service Layer
Handles: session management, password history, 2FA lifecycle,
         security event logging, access audit trail.
"""
from __future__ import annotations
import secrets
import hashlib
from datetime import datetime, timedelta
from typing import List, Optional
import uuid

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.security.models import (
    PasswordHistory, UserSession, TwoFactorAuth,
    SecurityEvent, AccessLog,
)
from app.security.schemas import (
    PasswordChangeRequest, SessionCreate, SessionEndRequest,
    SessionRevokeAllRequest, TwoFactorEnrollRequest,
    SecurityEventCreate, AccessLogCreate,
)


# ══════════════════════════════════════════════════════════════
#  Password History
# ══════════════════════════════════════════════════════════════

MAX_PASSWORD_HISTORY = 5

VALID_PASSWORD_CHANGE_REASONS = {
    "USER_INITIATED",
    "ADMIN_RESET",
    "POLICY_EXPIRED",
    "FIRST_LOGIN",
    "SECURITY_BREACH",
    "ROLE_CHANGE",
    "MIGRATION",
    "ACCOUNT_CREATION",
    "INITIAL_SETUP",
}


def _recent_hashes(db: Session, user_id: uuid.UUID, depth: int = MAX_PASSWORD_HISTORY) -> List[str]:
    rows = (
        db.query(PasswordHistory.password_hash)
        .filter(PasswordHistory.user_id == user_id)
        .order_by(PasswordHistory.changed_at.desc())
        .limit(depth)
        .all()
    )
    return [r[0] for r in rows if r[0]]


DEFAULT_PASSWORD_EXPIRY_DAYS = 90


def get_password_expiry_policy_days(db: Session) -> int:
    """Retrieve AUTH_PASSWORD_EXPIRY_DAYS from system parameters or default to 90."""
    try:
        from app.system.models import SystemParameter
        param = db.query(SystemParameter).filter(SystemParameter.key == "AUTH_PASSWORD_EXPIRY_DAYS").first()
        if param and param.value:
            return int(param.value)
    except Exception:
        pass
    return DEFAULT_PASSWORD_EXPIRY_DAYS


def is_password_expired(
    db: Session,
    user: Any,
    max_days: Optional[int] = None,
) -> tuple[bool, int, Optional[datetime]]:
    """
    Checks if a user's active password has exceeded the mandatory rotation interval.
    Returns: (is_expired: bool, days_remaining: int, last_changed_at: Optional[datetime])
    """
    if not user:
        return False, DEFAULT_PASSWORD_EXPIRY_DAYS, None

    if max_days is None:
        max_days = get_password_expiry_policy_days(db)

    # Query current active password entry from password_history
    current_entry = (
        db.query(PasswordHistory)
        .filter(PasswordHistory.user_id == user.id, PasswordHistory.is_current == True)
        .order_by(PasswordHistory.changed_at.desc())
        .first()
    )

    last_changed = current_entry.changed_at if current_entry else (getattr(user, "created_at", None) or datetime.utcnow())
    now = datetime.utcnow()
    age_days = (now - last_changed).days
    days_remaining = max(0, max_days - age_days)
    is_expired = age_days >= max_days

    return is_expired, days_remaining, last_changed


def check_password_reuse(
    db: Session,
    user_id: uuid.UUID,
    candidate_plain_password: str,
    depth: int = MAX_PASSWORD_HISTORY,
) -> None:
    """
    Validates candidate plaintext password against:
    1. The user's current/expired active password.
    2. The user's password history (depth).
    Raises HTTPException 422 if the password matches any current, expired, or previous password.
    """
    from app.auth.core import verify_password
    from app.institution.models import User

    # 1. Reject if identical to the user's current/expired password
    user = db.query(User).filter(User.id == user_id).first()
    if user and getattr(user, "password_hash", None):
        if verify_password(candidate_plain_password, user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="New password cannot be the same as your current or expired password.",
            )

    # 2. Reject if used in recent password history
    recent = _recent_hashes(db, user_id, depth)
    for old_hash in recent:
        if old_hash and verify_password(candidate_plain_password, old_hash):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"This password was previously used. For security compliance, you cannot reuse your expired or last {depth} passwords.",
            )


def record_password_history(
    db: Session,
    user_id: uuid.UUID,
    password_hash: str,
    reason_code: str = "USER_INITIATED",
    changed_by: Optional[uuid.UUID] = None,
    ip: Optional[str] = None,
    agent: Optional[str] = None,
) -> PasswordHistory:
    """
    Records a new password into password_history, retiring previous active records.
    Safe across creation, admin reset, and user-initiated changes.
    """
    code = reason_code.upper() if reason_code else "USER_INITIATED"
    if code not in VALID_PASSWORD_CHANGE_REASONS:
        code = "USER_INITIATED"

    # Retire current active record for this user
    db.query(PasswordHistory).filter(
        PasswordHistory.user_id == user_id,
        PasswordHistory.is_current == True,
    ).update({"is_current": False})

    entry = PasswordHistory(
        id=uuid.uuid4(),
        user_id=user_id,
        password_hash=password_hash,
        change_reason_code=code,
        changed_at=datetime.utcnow(),
        changed_by=changed_by,
        changed_from_ip=ip,
        changed_from_agent=agent,
        is_current=True,
    )
    db.add(entry)
    db.flush()
    return entry


def change_password(
    db: Session,
    user_id: uuid.UUID,
    payload: PasswordChangeRequest,
    changed_by: Optional[uuid.UUID] = None,
) -> PasswordHistory:
    """Record a password change, enforcing no-reuse policy."""
    recent = _recent_hashes(db, user_id, MAX_PASSWORD_HISTORY)
    if payload.new_password_hash in recent:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Password was used in the last {MAX_PASSWORD_HISTORY} changes",
        )

    entry = record_password_history(
        db=db,
        user_id=user_id,
        password_hash=payload.new_password_hash,
        reason_code=payload.change_reason_code,
        changed_by=changed_by,
        ip=payload.changed_from_ip,
        agent=payload.changed_from_agent,
    )
    db.commit()
    db.refresh(entry)
    return entry


def list_password_history(db: Session, user_id: uuid.UUID) -> List[dict]:
    rows = (
        db.query(PasswordHistory)
        .filter(PasswordHistory.user_id == user_id)
        .order_by(PasswordHistory.changed_at.desc())
        .all()
    )
    results = []
    for r in rows:
        changed_by_name = None
        if r.changed_by_user:
            changed_by_name = r.changed_by_user.username
        elif r.changed_by is None:
            changed_by_name = "Self / System"

        results.append({
            "id": r.id,
            "user_id": r.user_id,
            "change_reason_code": r.change_reason_code,
            "changed_at": r.changed_at,
            "changed_by": r.changed_by,
            "changed_by_username": changed_by_name,
            "changed_from_ip": r.changed_from_ip,
            "changed_from_agent": r.changed_from_agent,
            "is_current": r.is_current,
            "created_at": r.created_at,
        })
    return results


# ══════════════════════════════════════════════════════════════
#  User Sessions
# ══════════════════════════════════════════════════════════════

def create_session(db: Session, payload: SessionCreate) -> UserSession:
    expires_at = datetime.utcnow() + timedelta(minutes=payload.ttl_minutes)
    session = UserSession(
        user_id=payload.user_id,
        session_token=payload.session_token,
        refresh_token=payload.refresh_token,
        ip_address=payload.ip_address,
        user_agent=payload.user_agent,
        device_type_code=payload.device_type_code,
        device_fingerprint=payload.device_fingerprint,
        institution_id=payload.institution_id,
        branch_id=payload.branch_id,
        expires_at=expires_at,
        status_code="ACTIVE",
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


def get_session_by_token(db: Session, token: str) -> Optional[UserSession]:
    return (
        db.query(UserSession)
        .filter(
            UserSession.session_token == token,
            UserSession.status_code == "ACTIVE",
            UserSession.expires_at > datetime.utcnow(),
        )
        .first()
    )


def touch_session(db: Session, token: str, extend_minutes: int = 30) -> UserSession:
    sess = get_session_by_token(db, token)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found or expired")
    sess.last_activity_at = datetime.utcnow()
    sess.expires_at = datetime.utcnow() + timedelta(minutes=extend_minutes)
    db.commit()
    db.refresh(sess)
    return sess


def end_session(db: Session, token: str, payload: SessionEndRequest) -> UserSession:
    sess = (
        db.query(UserSession)
        .filter(UserSession.session_token == token, UserSession.status_code == "ACTIVE")
        .first()
    )
    if not sess:
        raise HTTPException(status_code=404, detail="Active session not found")
    sess.status_code = "ENDED"
    sess.ended_at = datetime.utcnow()
    sess.end_reason = payload.reason
    sess.ended_by = payload.ended_by
    db.commit()
    db.refresh(sess)
    return sess


def revoke_all_sessions(db: Session, user_id: uuid.UUID, payload: SessionRevokeAllRequest) -> int:
    count = (
        db.query(UserSession)
        .filter(UserSession.user_id == user_id, UserSession.status_code == "ACTIVE")
        .update(
            {
                "status_code": "REVOKED",
                "ended_at": datetime.utcnow(),
                "end_reason": payload.reason,
                "ended_by": payload.revoked_by,
            },
            synchronize_session=False,
        )
    )
    db.commit()
    return count


def list_user_sessions(db: Session, user_id: uuid.UUID, active_only: bool = False) -> List[UserSession]:
    q = db.query(UserSession).filter(UserSession.user_id == user_id)
    if active_only:
        q = q.filter(UserSession.status_code == "ACTIVE", UserSession.expires_at > datetime.utcnow())
    return q.order_by(UserSession.created_at.desc()).all()


def get_session(db: Session, session_id: uuid.UUID) -> UserSession:
    sess = db.query(UserSession).filter(UserSession.id == session_id).first()
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    return sess


# ══════════════════════════════════════════════════════════════
#  Two-Factor Auth
# ══════════════════════════════════════════════════════════════

def enroll_2fa(db: Session, payload: TwoFactorEnrollRequest) -> TwoFactorAuth:
    # Enforce uniqueness per user+method
    existing = (
        db.query(TwoFactorAuth)
        .filter(
            TwoFactorAuth.user_id == payload.user_id,
            TwoFactorAuth.method_code == payload.method_code,
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail="2FA method already enrolled for this user")

    # If is_primary, demote others
    if payload.is_primary:
        db.query(TwoFactorAuth).filter(
            TwoFactorAuth.user_id == payload.user_id,
            TwoFactorAuth.is_primary == True,
        ).update({"is_primary": False})

    mfa = TwoFactorAuth(
        user_id=payload.user_id,
        method_code=payload.method_code,
        status_code="PENDING",
        secret=payload.secret,
        destination=payload.destination,
        is_primary=payload.is_primary,
        enrolled_at=datetime.utcnow(),
    )
    db.add(mfa)
    db.commit()
    db.refresh(mfa)
    return mfa


def enable_2fa(db: Session, mfa_id: uuid.UUID) -> TwoFactorAuth:
    mfa = db.query(TwoFactorAuth).filter(TwoFactorAuth.id == mfa_id).first()
    if not mfa:
        raise HTTPException(status_code=404, detail="2FA record not found")
    mfa.status_code = "ACTIVE"
    mfa.enabled_at = datetime.utcnow()
    mfa.is_active = True
    db.commit()
    db.refresh(mfa)
    return mfa


def disable_2fa(db: Session, mfa_id: uuid.UUID, disabled_by: Optional[uuid.UUID], reason: Optional[str]) -> TwoFactorAuth:
    mfa = db.query(TwoFactorAuth).filter(TwoFactorAuth.id == mfa_id).first()
    if not mfa:
        raise HTTPException(status_code=404, detail="2FA record not found")
    mfa.status_code = "DISABLED"
    mfa.disabled_at = datetime.utcnow()
    mfa.disabled_by = disabled_by
    mfa.disable_reason = reason
    mfa.is_active = False
    db.commit()
    db.refresh(mfa)
    return mfa


def record_2fa_use(db: Session, mfa_id: uuid.UUID) -> TwoFactorAuth:
    mfa = db.query(TwoFactorAuth).filter(TwoFactorAuth.id == mfa_id).first()
    if not mfa:
        raise HTTPException(status_code=404, detail="2FA record not found")
    mfa.last_used_at = datetime.utcnow()
    mfa.use_count += 1
    db.commit()
    db.refresh(mfa)
    return mfa


def list_user_2fa(db: Session, user_id: uuid.UUID) -> List[TwoFactorAuth]:
    return (
        db.query(TwoFactorAuth)
        .filter(TwoFactorAuth.user_id == user_id)
        .order_by(TwoFactorAuth.is_primary.desc(), TwoFactorAuth.enrolled_at)
        .all()
    )


# ══════════════════════════════════════════════════════════════
#  Security Events
# ══════════════════════════════════════════════════════════════

def log_security_event(db: Session, payload: SecurityEventCreate) -> SecurityEvent:
    event = SecurityEvent(
        user_id=payload.user_id,
        username_attempted=payload.username_attempted,
        event_type_code=payload.event_type_code,
        severity_code=payload.severity_code,
        ip_address=payload.ip_address,
        user_agent=payload.user_agent,
        session_id=payload.session_id,
        details=payload.details,
        description=payload.description,
        country_code=payload.country_code,
        city=payload.city,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


def count_recent_failed_logins(
    db: Session, username: str, ip_address: Optional[str] = None, minutes: int = 15
) -> int:
    cutoff = datetime.utcnow() - timedelta(minutes=minutes)
    q = db.query(SecurityEvent).filter(
        SecurityEvent.event_type_code == "LOGIN_FAILED",
        SecurityEvent.occurred_at >= cutoff,
    )
    if ip_address:
        q = q.filter(
            (SecurityEvent.username_attempted == username) |
            (SecurityEvent.ip_address == ip_address)
        )
    else:
        q = q.filter(SecurityEvent.username_attempted == username)
    return q.count()


def list_security_events(
    db: Session,
    user_id: Optional[uuid.UUID] = None,
    severity: Optional[str] = None,
    event_type: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[SecurityEvent]:
    q = db.query(SecurityEvent)
    if user_id:
        q = q.filter(SecurityEvent.user_id == user_id)
    if severity:
        q = q.filter(SecurityEvent.severity_code == severity)
    if event_type:
        q = q.filter(SecurityEvent.event_type_code == event_type)
    return q.order_by(SecurityEvent.occurred_at.desc()).offset(offset).limit(limit).all()


# ══════════════════════════════════════════════════════════════
#  Access Logs
# ══════════════════════════════════════════════════════════════

def write_access_log(db: Session, payload: AccessLogCreate) -> AccessLog:
    log = AccessLog(
        user_id=payload.user_id,
        session_id=payload.session_id,
        method_code=payload.method_code,
        endpoint=payload.endpoint,
        action_code=payload.action_code,
        resource=payload.resource,
        resource_id=payload.resource_id,
        institution_id=payload.institution_id,
        is_successful=payload.is_successful,
        http_status_code=payload.http_status_code,
        error_message=payload.error_message,
        ip_address=payload.ip_address,
        user_agent=payload.user_agent,
        duration_ms=payload.duration_ms,
        old_value=payload.old_value,
        new_value=payload.new_value,
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


def list_access_logs(
    db: Session,
    user_id: Optional[uuid.UUID] = None,
    resource: Optional[str] = None,
    resource_id: Optional[uuid.UUID] = None,
    failures_only: bool = False,
    limit: int = 50,
    offset: int = 0,
) -> List[AccessLog]:
    q = db.query(AccessLog)
    if user_id:
        q = q.filter(AccessLog.user_id == user_id)
    if resource:
        q = q.filter(AccessLog.resource == resource)
    if resource_id:
        q = q.filter(AccessLog.resource_id == resource_id)
    if failures_only:
        q = q.filter(AccessLog.is_successful == False)
    return q.order_by(AccessLog.accessed_at.desc()).offset(offset).limit(limit).all()
