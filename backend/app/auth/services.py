"""
Auth Service
=============
Login, logout, token refresh, password change/reset, and current-user profile.
"""
from __future__ import annotations

import uuid
import secrets
from datetime import datetime, timezone, timedelta
from typing import Optional
from uuid import UUID

from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

from app.config import settings
from app.auth.core import (
    create_access_token, create_refresh_token,
    decode_token, hash_password, verify_password, hash_token,
)
from app.auth.schemas import (
    LoginRequest, TokenResponse,
    ChangePasswordRequest, ResetPasswordRequest, UserInfoOut,
    OTPRequestPayload, OTPRequestResponse, OTPLoginPayload,
)
from app.institution.models import User, LoginHistory, UserRole, Role, Institution, Employee, Department
from app.security.models import PasswordHistory, UserSession, SecurityEvent, OTPRecord


# ── Helpers ────────────────────────────────────────────────────────────────────

def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def get_user_token_expiry_minutes(user: Optional[User], db: Optional[Session] = None) -> int:
    """
    Returns the configured access token expiration in minutes for the given user,
    parameterized by their department policy. If the user has no assigned department
    or if the department does not have a custom expiration, falls back to
    settings.ACCESS_TOKEN_EXPIRE_MINUTES.
    """
    if not user:
        return settings.ACCESS_TOKEN_EXPIRE_MINUTES

    if user.employee:
        if user.employee.department and getattr(user.employee.department, "token_expiry_minutes", None):
            return user.employee.department.token_expiry_minutes
        if user.employee.department_id and db:
            dept = db.query(Department).filter(Department.id == user.employee.department_id).first()
            if dept and getattr(dept, "token_expiry_minutes", None):
                return dept.token_expiry_minutes

    return settings.ACCESS_TOKEN_EXPIRE_MINUTES


def _log_security_event(
    db: Session,
    event_type: str,
    severity: str = "INFO",
    user_id: Optional[UUID] = None,
    username_attempted: Optional[str] = None,
    ip: Optional[str] = None,
    agent: Optional[str] = None,
    session_id: Optional[UUID] = None,
    details: Optional[dict] = None,
) -> None:
    try:
        evt = SecurityEvent(
            user_id=user_id,
            username_attempted=username_attempted[:50] if username_attempted else None,
            event_type_code=event_type[:50],
            severity_code=severity[:50],
            ip_address=ip[:45] if ip else None,
            user_agent=agent[:490] if agent else None,
            session_id=session_id,
            details=details or {},
            occurred_at=_utcnow(),
        )
        db.add(evt)
    except Exception as e:
        print(f"[Security Log Notice] {e}")


def _get_client_info(request: Optional[Request]) -> tuple[Optional[str], Optional[str]]:
    if not request:
        return None, None
    ip = request.client.host if request.client else None
    agent = request.headers.get("user-agent")
    return (ip[:45] if ip else None), (agent[:490] if agent else None)


# ── Login ──────────────────────────────────────────────────────────────────────

def login(
    db: Session,
    payload: LoginRequest,
    request: Optional[Request] = None,
) -> TokenResponse:
    ip, agent = _get_client_info(request)

    # Look up user by username or email (case-insensitive)
    clean_username = payload.username.strip()
    user = db.query(User).filter(
        (User.username.ilike(clean_username)) | (User.email.ilike(clean_username))
    ).first()

    if not user or not verify_password(payload.password, user.password_hash):
        _log_security_event(
            db, "LOGIN_FAILED", "WARNING",
            username_attempted=payload.username,
            ip=ip, agent=agent,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled. Contact your administrator.",
        )

    # Resolve single database institution
    inst = db.query(Institution).first()
    institution_id = inst.id if inst else None
    if user.employee and inst and user.employee.institution_id != inst.id:
        user.employee.institution_id = inst.id
        db.commit()

    # Two-Factor (2FA/OTP) Enforcement: Ask for OTP after valid credentials
    if getattr(settings, "REQUIRE_OTP_LOGIN", True):
        otp_res = request_otp(
            db=db,
            payload=OTPRequestPayload(
                username_or_email=user.username,
                purpose="LOGIN",
                password=payload.password,
                institution_id=institution_id,
            ),
            request=request,
            skip_password_check=True,
        )

        _log_security_event(
            db, "LOGIN_CREDENTIALS_VERIFIED_OTP_CHALLENGE", "INFO",
            user_id=user.id,
            username_attempted=user.username,
            ip=ip, agent=agent,
            details={"destination": otp_res.destination_masked},
        )
        db.commit()

        return TokenResponse(
            requires_otp=True,
            user_id=user.id,
            username=user.username,
            institution_id=institution_id,
            destination_masked=otp_res.destination_masked,
            message=f"Credentials verified. A 6-digit one-time passcode has been sent to {otp_res.destination_masked}.",
            debug_otp_code=otp_res.debug_otp_code,
        )

    # Resolve token expiration parameterized by department
    expiry_minutes = get_user_token_expiry_minutes(user, db)

    # Create tokens
    access_token, expires_at = create_access_token(
        user.id, user.username, institution_id, expire_minutes=expiry_minutes
    )
    refresh_token, refresh_expires = create_refresh_token(user.id)

    exp_naive = expires_at.replace(tzinfo=None) if expires_at.tzinfo else expires_at

    # Persist session
    session = UserSession(
        user_id=user.id,
        session_token=hash_token(access_token),
        refresh_token=hash_token(refresh_token),
        ip_address=ip,
        user_agent=agent,
        institution_id=institution_id,
        expires_at=exp_naive,
        last_activity_at=_utcnow().replace(tzinfo=None),
        status_code="ACTIVE",
    )
    db.add(session)

    # Record login history
    db.add(LoginHistory(
        user_id=user.id,
        login_at=_utcnow(),
        ip_address=ip,
        status_code="SUCCESS",
    ))

    # Update last_login_at
    user.last_login_at = _utcnow()

    _log_security_event(
        db, "LOGIN_SUCCESS", "INFO",
        user_id=user.id, ip=ip, agent=agent,
    )
    from app.security.models import AccessLog
    db.add(AccessLog(
        user_id=user.id,
        session_id=session.id,
        method_code="POST",
        endpoint="/api/v1/auth/login",
        action_code="LOGIN",
        resource="AUTH",
        institution_id=institution_id,
        is_successful=True,
        http_status_code=200,
        ip_address=ip,
        user_agent=agent,
        accessed_at=_utcnow(),
    ))
    db.commit()
    db.refresh(session)

    from app.security.services import is_password_expired
    pwd_expired, pwd_days_remaining, _ = is_password_expired(db, user)

    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_at=expires_at,
        user_id=user.id,
        username=user.username,
        institution_id=institution_id,
        password_expired=pwd_expired,
        password_expiry_days_remaining=pwd_days_remaining,
        message="Password has expired according to mandatory rotation policy. Please update your password." if pwd_expired else None,
    )


# ── One-Time Password (OTP) Authentication ────────────────────────────────────

def _ensure_otp_table(db: Session):
    from sqlalchemy import text
    try:
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS otp_records (
                id UUID PRIMARY KEY,
                user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                otp_code VARCHAR(10) NOT NULL,
                purpose VARCHAR(50) NOT NULL DEFAULT 'LOGIN',
                destination VARCHAR(255),
                expires_at TIMESTAMP NOT NULL,
                is_consumed BOOLEAN NOT NULL DEFAULT FALSE,
                consumed_at TIMESTAMP,
                attempts_count INTEGER NOT NULL DEFAULT 0,
                max_attempts INTEGER NOT NULL DEFAULT 5,
                ip_address VARCHAR(45),
                user_agent VARCHAR(500),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """))
        db.commit()
    except Exception as e:
        db.rollback()


def _mask_destination(dest: Optional[str]) -> str:
    if not dest:
        return "registered security device"
    dest = dest.strip()
    if "@" in dest:
        parts = dest.split("@")
        name = parts[0]
        domain = parts[1] if len(parts) > 1 else ""
        if len(name) <= 2:
            masked_name = name[0] + "***"
        else:
            masked_name = name[0] + "***" + name[-1]
        return f"{masked_name}@{domain}"
    elif len(dest) > 6:
        return dest[:3] + "***" + dest[-3:]
    return dest


def request_otp(
    db: Session,
    payload: OTPRequestPayload,
    request: Optional[Request] = None,
    skip_password_check: bool = False,
) -> OTPRequestResponse:
    ip, agent = _get_client_info(request)
    _ensure_otp_table(db)

    clean_target = payload.username_or_email.strip()
    user = db.query(User).filter(
        (User.username.ilike(clean_target)) | (User.email.ilike(clean_target))
    ).first()

    if not user:
        _log_security_event(
            db, "OTP_REQUEST_FAILED_NO_USER", "WARNING",
            username_attempted=clean_target,
            ip=ip, agent=agent,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Staff account '{clean_target}' not found. Please verify your username or registered email.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled. Contact your system administrator.",
        )

    # CBS Security Enforcement: When purpose is LOGIN or 2FA, staff must provide valid password before OTP is generated
    if payload.purpose.upper() in ("LOGIN", "2FA") and not skip_password_check:
        if not payload.password or not verify_password(payload.password, user.password_hash):
            _log_security_event(
                db, "LOGIN_FAILED", "WARNING",
                user_id=user.id,
                username_attempted=clean_target,
                ip=ip, agent=agent,
                details={"reason": "Invalid password supplied to OTP request endpoint"},
            )
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid username or password. You must enter valid credentials before requesting an OTP.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    now = datetime.utcnow()
    # Invalidate previous unconsumed OTPs for this user and purpose
    db.query(OTPRecord).filter(
        OTPRecord.user_id == user.id,
        OTPRecord.purpose == payload.purpose,
        OTPRecord.is_consumed == False,
    ).update({"is_consumed": True, "consumed_at": now})

    # Generate cryptographically secure 6-digit numeric code
    code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = now + timedelta(minutes=5)

    destination = user.email or (clean_target if "@" in clean_target else settings.SMTP_EMAIL or f"{user.username}@doezbank.com")
    masked = _mask_destination(destination)

    otp_record = OTPRecord(
        id=uuid.uuid4(),
        user_id=user.id,
        otp_code=code,
        purpose=payload.purpose,
        destination=destination,
        expires_at=expires_at,
        is_consumed=False,
        ip_address=ip,
        user_agent=agent,
        created_at=now,
    )
    db.add(otp_record)

    # Print OTP prominently to server terminal console (ASCII-safe for Windows cp1252/cp437 consoles)
    try:
        print("\n" + "=" * 64, flush=True)
        print(f"[DOEZ CBS OTP CONSOLE] User: '{user.username}' | Destination: {destination}", flush=True)
        print(f">>> ONE-TIME PASSCODE (OTP):  {code}  <<<", flush=True)
        print(f"    Valid for 5 minutes (Expires: {expires_at.strftime('%Y-%m-%d %H:%M:%S UTC')})", flush=True)
        print("=" * 64 + "\n", flush=True)
    except Exception:
        pass

    # Dispatch branded verification email via SMTP in background thread (non-blocking)
    # so the login HTTP request returns immediately (<100ms) without waiting on SMTP network latency.
    email_dispatched = False
    if destination and "@" in destination:
        email_dispatched = True
        import threading

        def _dispatch_otp_email_async(to_addr: str, uname: str, otp: str, purp: str):
            try:
                from app.notifications.email_service import send_otp_email
                send_otp_email(
                    to_email=to_addr,
                    username=uname,
                    otp_code=otp,
                    purpose=purp,
                )
            except Exception as exc:
                import logging
                logging.getLogger("cbs.auth").warning(f"Background SMTP dispatch error: {exc}")

        threading.Thread(
            target=_dispatch_otp_email_async,
            args=(destination, user.username, code, payload.purpose),
            daemon=True,
            name=f"cbs-otp-email-{code}",
        ).start()

    _log_security_event(
        db, "OTP_GENERATED", "INFO",
        user_id=user.id,
        username_attempted=user.username,
        ip=ip, agent=agent,
        details={
            "purpose": payload.purpose,
            "destination": masked,
            "email_dispatched": email_dispatched,
        },
    )

    try:
        from app.notifications.models import Notification
        notif = Notification(
            id=uuid.uuid4(),
            institution_id=user.institution_id,
            user_id=user.id,
            title="CBS Security OTP Verification",
            message=f"Your One-Time Passcode for {payload.purpose} is: {code}. It is valid for 5 minutes.",
            notification_type="SECURITY",
            priority="HIGH",
            channel="EMAIL",
            status="QUEUED" if email_dispatched else "CREATED",
            created_at=now,
        )
        db.add(notif)
    except Exception:
        pass

    db.commit()

    return OTPRequestResponse(
        success=True,
        message=f"A 6-digit one-time passcode has been generated and sent to {masked}."
        if email_dispatched
        else f"A 6-digit one-time passcode has been generated for {masked}.",
        destination_masked=masked,
        expires_in_seconds=300,
        resend_cooldown_seconds=45,
        debug_otp_code=code,
    )


def login_with_otp(
    db: Session,
    payload: OTPLoginPayload,
    request: Optional[Request] = None,
) -> TokenResponse:
    ip, agent = _get_client_info(request)
    _ensure_otp_table(db)

    clean_target = payload.username_or_email.strip()
    user = db.query(User).filter(
        (User.username.ilike(clean_target)) | (User.email.ilike(clean_target))
    ).first()

    if not user:
        _log_security_event(
            db, "OTP_LOGIN_FAILED_NO_USER", "WARNING",
            username_attempted=clean_target,
            ip=ip, agent=agent,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or OTP code",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled. Contact your administrator.",
        )

    now = datetime.utcnow()
    otp_record = (
        db.query(OTPRecord)
        .filter(
            OTPRecord.user_id == user.id,
            OTPRecord.purpose == "LOGIN",
            OTPRecord.is_consumed == False,
        )
        .order_by(OTPRecord.created_at.desc())
        .first()
    )

    if not otp_record:
        _log_security_event(
            db, "OTP_LOGIN_FAILED_NO_CODE", "WARNING",
            user_id=user.id,
            username_attempted=user.username,
            ip=ip, agent=agent,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active OTP found. Please request a new verification code.",
        )

    if otp_record.expires_at < now:
        otp_record.is_consumed = True
        otp_record.consumed_at = now
        db.commit()
        _log_security_event(
            db, "OTP_LOGIN_EXPIRED", "WARNING",
            user_id=user.id,
            username_attempted=user.username,
            ip=ip, agent=agent,
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The verification code has expired. Please request a new one.",
        )

    otp_record.attempts_count += 1
    if otp_record.attempts_count > otp_record.max_attempts:
        otp_record.is_consumed = True
        otp_record.consumed_at = now
        db.commit()
        _log_security_event(
            db, "OTP_LOGIN_MAX_ATTEMPTS_EXCEEDED", "CRITICAL",
            user_id=user.id,
            username_attempted=user.username,
            ip=ip, agent=agent,
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Maximum OTP verification attempts exceeded. Please request a fresh code.",
        )

    submitted_code = payload.otp_code.strip()
    if submitted_code != otp_record.otp_code.strip():
        db.commit()
        _log_security_event(
            db, "OTP_LOGIN_MISMATCH", "WARNING",
            user_id=user.id,
            username_attempted=user.username,
            ip=ip, agent=agent,
            details={"attempts": otp_record.attempts_count},
        )
        remaining = otp_record.max_attempts - otp_record.attempts_count
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid OTP verification code. {remaining} attempt(s) remaining.",
        )

    # Successfully verified! Consume OTP
    otp_record.is_consumed = True
    otp_record.consumed_at = now

    inst = db.query(Institution).first()
    institution_id = inst.id if inst else None
    if user.employee and inst and user.employee.institution_id != inst.id:
        user.employee.institution_id = inst.id
        db.commit()

    expiry_minutes = get_user_token_expiry_minutes(user, db)

    access_token, expires_at = create_access_token(
        user.id, user.username, institution_id, expire_minutes=expiry_minutes
    )
    refresh_token, refresh_expires = create_refresh_token(user.id)
    exp_naive = expires_at.replace(tzinfo=None) if expires_at.tzinfo else expires_at

    session = UserSession(
        user_id=user.id,
        session_token=hash_token(access_token),
        refresh_token=hash_token(refresh_token),
        ip_address=ip,
        user_agent=agent,
        institution_id=institution_id,
        expires_at=exp_naive,
        last_activity_at=_utcnow().replace(tzinfo=None),
        status_code="ACTIVE",
    )
    db.add(session)

    db.add(LoginHistory(
        user_id=user.id,
        login_at=_utcnow(),
        ip_address=ip,
        status_code="SUCCESS_OTP",
    ))

    user.last_login_at = _utcnow()

    _log_security_event(
        db, "LOGIN_SUCCESS_OTP", "INFO",
        user_id=user.id, ip=ip, agent=agent,
    )

    from app.security.models import AccessLog
    db.add(AccessLog(
        user_id=user.id,
        session_id=session.id,
        method_code="POST",
        endpoint="/api/v1/auth/otp/login",
        action_code="LOGIN_OTP",
        resource="AUTH",
        institution_id=institution_id,
        is_successful=True,
        http_status_code=200,
        ip_address=ip,
        user_agent=agent,
        accessed_at=_utcnow(),
    ))

    db.commit()
    db.refresh(session)

    from app.security.services import is_password_expired
    pwd_expired, pwd_days_remaining, _ = is_password_expired(db, user)

    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_at=expires_at,
        user_id=user.id,
        username=user.username,
        institution_id=institution_id,
        password_expired=pwd_expired,
        password_expiry_days_remaining=pwd_days_remaining,
        message="Password has expired according to mandatory rotation policy. Please update your password." if pwd_expired else None,
    )


# ── Biometric Face Login ───────────────────────────────────────────────────────

def login_with_face(
    db: Session,
    face_image: str,
    username_or_email: Optional[str] = None,
    institution_id_hint: Optional[UUID] = None,
    multi_angle_data: Optional[list] = None,
    threshold: float = 78.0,
    request: Optional[Request] = None,
) -> TokenResponse:
    """
    Authenticates staff user via 3D multi-angle facial biometrics + liveness verification.
    Supports both 1:1 verification (with username) and 1:N automatic staff identification.
    """
    ip, agent = _get_client_info(request)
    from app.auth.face_analyzer import PythonFaceAnalyticsEngine

    if not face_image and not multi_angle_data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No biometric face capture image provided.",
        )

    try:
        # 1. Analyze probe face / multi-angle
        if multi_angle_data and len(multi_angle_data) > 1:
            probe_analysis = PythonFaceAnalyticsEngine.fuse_multi_angle_embeddings(multi_angle_data)
        else:
            probe_analysis = PythonFaceAnalyticsEngine.analyze_face_biometrics(face_image)

        if not probe_analysis.get("verified", False) and not probe_analysis.get("composite_3d_verified", False):
            _log_security_event(
                db, "BIOMETRIC_LOGIN_REJECTED", "WARNING",
                username_attempted=username_or_email,
                ip=ip, agent=agent,
                details={"reason": "Face liveness/quality failure", "probe_analysis": probe_analysis}
            )
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Face biometric check failed. Please ensure your face is well-lit, centered, and look directly at camera.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        matched_user: Optional[User] = None
        best_similarity = 0.0

        if username_or_email and username_or_email.strip():
            clean_name = username_or_email.strip()
            user = db.query(User).filter(
                (User.username.ilike(clean_name)) | (User.email.ilike(clean_name))
            ).first()

            if not user:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Staff user '{clean_name}' was not found.",
                )
            if not user.is_active:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Account is disabled. Contact your administrator.",
                )

            # Check if user's institution has subscribed to FACE_AUTH module
            user_inst = user.employee.institution if (user.employee and user.employee.institution) else None
            if user_inst and user_inst.subscribed_modules is not None:
                if "FACE_AUTH" not in user_inst.subscribed_modules:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"Biometric Face Authentication is not enabled for '{user_inst.name}'. Please sign in with password or subscribe to the Face Auth module in Institution Settings.",
                    )

            if not user.profile_image:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"User @{user.username} has not enrolled facial biometrics yet. Please log in with password to enroll.",
                )

            # 1:1 Match
            match_res = PythonFaceAnalyticsEngine.match_faces_1_to_1(
                face_image, user.profile_image, threshold=threshold
            )
            if match_res.get("matched"):
                matched_user = user
                best_similarity = match_res.get("similarity_percentage", 100.0)
            else:
                _log_security_event(
                    db, "BIOMETRIC_MISMATCH", "WARNING",
                    user_id=user.id, username_attempted=user.username,
                    ip=ip, agent=agent,
                    details={"similarity": match_res.get("similarity_percentage"), "threshold": threshold}
                )
                db.commit()
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Biometric face mismatch ({match_res.get('similarity_percentage', 0)}% similarity, required: {threshold}%). Authentication rejected.",
                )
        else:
            # 1:N 3D Biometric Match across active users whose institutions have subscribed to FACE_AUTH
            candidates_query = db.query(User).join(User.employee).join(Employee.institution).filter(
                User.is_active == True,
                User.profile_image.isnot(None)
            )

            if institution_id_hint:
                candidates_query = candidates_query.filter(Employee.institution_id == institution_id_hint)

            all_candidates = candidates_query.all()
            # Filter candidates only to institutions with FACE_AUTH enabled
            candidates = [
                c for c in all_candidates
                if c.employee and c.employee.institution and (
                    bool(c.employee.institution.subscribed_modules and "FACE_AUTH" in c.employee.institution.subscribed_modules)
                )
            ]

            if not candidates:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="No enrolled biometric staff profiles found with active Face Auth subscription. Please log in with credentials.",
                )

            for candidate in candidates:
                if not candidate.profile_image:
                    continue
                match_res = PythonFaceAnalyticsEngine.match_faces_1_to_1(
                    face_image, candidate.profile_image, threshold=threshold
                )
                sim = match_res.get("similarity_percentage", 0.0)
                if match_res.get("matched") and sim > best_similarity:
                    best_similarity = sim
                    matched_user = candidate

            if not matched_user:
                _log_security_event(
                    db, "BIOMETRIC_LOGIN_UNKNOWN_FACE", "WARNING",
                    ip=ip, agent=agent,
                )
                db.commit()
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Face not recognized among enrolled staff. Please sign in with username & password.",
                )

        # Resolve institution
        institution_id: Optional[UUID] = None
        if matched_user.employee:
            institution_id = matched_user.employee.institution_id
        elif institution_id_hint:
            institution_id = institution_id_hint

        # Resolve token expiration parameterized by department
        expiry_minutes = get_user_token_expiry_minutes(matched_user, db)

        # Create tokens & session
        access_token, expires_at = create_access_token(
            matched_user.id, matched_user.username, institution_id, expire_minutes=expiry_minutes
        )
        refresh_token, refresh_expires = create_refresh_token(matched_user.id)

        exp_naive = expires_at.replace(tzinfo=None) if expires_at.tzinfo else expires_at

        session = UserSession(
            user_id=matched_user.id,
            session_token=hash_token(access_token),
            refresh_token=hash_token(refresh_token),
            ip_address=ip,
            user_agent=agent,
            institution_id=institution_id,
            expires_at=exp_naive,
            last_activity_at=datetime.utcnow(),
            status_code="ACTIVE",
        )
        db.add(session)

        db.add(LoginHistory(
            user_id=matched_user.id,
            login_at=datetime.utcnow(),
            ip_address=ip,
            status_code="SUCCESS",
        ))

        matched_user.last_login_at = datetime.utcnow()

        _log_security_event(
            db, "BIOMETRIC_LOGIN_SUCCESS", "INFO",
            user_id=matched_user.id, ip=ip, agent=agent,
            details={"similarity": best_similarity, "method": "3D_FACE_RECOGNITION"}
        )
        from app.security.models import AccessLog
        db.add(AccessLog(
            user_id=matched_user.id,
            session_id=session.id,
            method_code="POST",
            endpoint="/api/v1/auth/login-face",
            action_code="LOGIN",
            resource="AUTH",
            institution_id=institution_id,
            is_successful=True,
            http_status_code=200,
            ip_address=ip,
            user_agent=agent,
            accessed_at=datetime.utcnow(),
        ))
        db.commit()
        db.refresh(session)

        return TokenResponse(
            access_token=access_token,
            refresh_token=refresh_token,
            expires_at=expires_at,
            user_id=matched_user.id,
            username=matched_user.username,
            institution_id=institution_id,
        )
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        print(f"[Face Login Exception] {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Biometric authentication error: {str(e)}"
        )


# ── Refresh Token ─────────────────────────────────────────────────────────────

def refresh_access_token(db: Session, refresh_token: str) -> TokenResponse:
    payload = decode_token(refresh_token)

    if payload.get("type") != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not a refresh token",
        )

    user_id = uuid.UUID(payload["sub"])
    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or inactive",
        )

    # Verify session still exists and is active
    hashed_refresh = hash_token(refresh_token)
    session = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == user_id,
            (UserSession.refresh_token == hashed_refresh) | (UserSession.refresh_token == refresh_token[:255]),
            UserSession.status_code == "ACTIVE",
        )
        .first()
    )
    if not session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session not found or expired. Please log in again.",
        )

    # Inactivity check parameterized by department / settings
    expiry_minutes = get_user_token_expiry_minutes(user, db)
    now_naive = _utcnow().replace(tzinfo=None)
    if session.last_activity_at:
        inactive_seconds = (now_naive - session.last_activity_at).total_seconds()
        if inactive_seconds > (expiry_minutes * 60):
            session.status_code = "EXPIRED"
            session.ended_at = now_naive
            session.end_reason = "INACTIVITY_TIMEOUT"
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session expired due to inactivity. Please log in again.",
            )

    # Issue new access token parameterized by department
    institution_id = session.institution_id
    access_token, expires_at = create_access_token(
        user.id, user.username, institution_id, expire_minutes=expiry_minutes
    )

    exp_naive = expires_at.replace(tzinfo=None) if expires_at.tzinfo else expires_at

    # Update session token and expiry
    session.session_token = hash_token(access_token)
    session.expires_at = exp_naive
    session.last_activity_at = _utcnow().replace(tzinfo=None)
    db.commit()

    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,  # reuse same refresh token
        expires_at=expires_at,
        user_id=user.id,
        username=user.username,
        institution_id=institution_id,
    )


# ── Logout ────────────────────────────────────────────────────────────────────

def logout(
    db: Session,
    current_user: Optional[User] = None,
    refresh_token: Optional[str] = None,
    request: Optional[Request] = None,
) -> dict:
    ip, agent = _get_client_info(request)

    query = db.query(UserSession).filter(UserSession.status_code == "ACTIVE")
    if current_user:
        query = query.filter(UserSession.user_id == current_user.id)
    if refresh_token:
        hashed_refresh = hash_token(refresh_token)
        query = query.filter((UserSession.refresh_token == hashed_refresh) | (UserSession.refresh_token == refresh_token[:255]))

    sessions = query.all()
    for s in sessions:
        s.status_code = "ENDED"
        s.ended_at = _utcnow()
        s.end_reason = "LOGOUT"
        s.ended_by = current_user.id if current_user else None

    if current_user:
        _log_security_event(
            db, "LOGOUT", "INFO",
            user_id=current_user.id, ip=ip, agent=agent,
            details={"sessions_ended": len(sessions)},
        )
    db.commit()
    return {"detail": f"Logged out. {len(sessions)} session(s) ended."}


# ── Session Touch (Keep-Alive) ──────────────────────────────────────────────────

def touch_current_session(
    db: Session,
    current_user: User,
    request: Optional[Request] = None,
) -> dict:
    """Touch the active user session to refresh last_activity_at."""
    now_naive = _utcnow().replace(tzinfo=None)
    token = None
    if request:
        auth_hdr = request.headers.get("authorization")
        if auth_hdr and auth_hdr.lower().startswith("bearer "):
            token = auth_hdr.split(" ", 1)[1].strip()

    if token:
        hashed = hash_token(token)
        session = (
            db.query(UserSession)
            .filter(UserSession.session_token == hashed, UserSession.status_code == "ACTIVE")
            .first()
        )
        if session:
            session.last_activity_at = now_naive
            db.commit()
            return {
                "status": "ok",
                "message": "Session touched successfully",
                "last_activity_at": now_naive.isoformat(),
            }

    latest_session = (
        db.query(UserSession)
        .filter(UserSession.user_id == current_user.id, UserSession.status_code == "ACTIVE")
        .order_by(UserSession.created_at.desc())
        .first()
    )
    if latest_session:
        latest_session.last_activity_at = now_naive
        db.commit()
        return {
            "status": "ok",
            "message": "Session touched successfully",
            "last_activity_at": now_naive.isoformat(),
        }

    return {"status": "ok", "message": "No active session to touch"}


# ── Password Change ───────────────────────────────────────────────────────────

MAX_PASSWORD_HISTORY = 5


def change_password(
    db: Session,
    current_user: User,
    payload: ChangePasswordRequest,
    request: Optional[Request] = None,
) -> dict:
    payload.validate_match()
    ip, agent = _get_client_info(request)

    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect",
        )

    # Prevent reusing the current or expired password
    if verify_password(payload.new_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="New password cannot be the same as your current or expired password.",
        )

    from app.security.services import check_password_reuse, record_password_history, is_password_expired

    # No-reuse check against password history (depth 5)
    check_password_reuse(db, current_user.id, payload.new_password, MAX_PASSWORD_HISTORY)

    # Detect if this rotation is due to password expiration
    expired, _, _ = is_password_expired(db, current_user)
    reason = "POLICY_EXPIRED" if expired else "USER_INITIATED"

    new_hash = hash_password(payload.new_password)

    record_password_history(
        db=db,
        user_id=current_user.id,
        password_hash=new_hash,
        reason_code=reason,
        changed_by=None,
        ip=ip,
        agent=agent,
    )

    current_user.password_hash = new_hash

    _log_security_event(
        db, "PASSWORD_CHANGED", "INFO",
        user_id=current_user.id, ip=ip, agent=agent,
    )
    db.commit()
    return {"detail": "Password changed successfully"}


# ── Admin Password Reset ──────────────────────────────────────────────────────

def reset_password(
    db: Session,
    admin_user: User,
    payload: ResetPasswordRequest,
    request: Optional[Request] = None,
) -> dict:
    ip, agent = _get_client_info(request)

    target = db.query(User).filter(User.id == payload.user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    from app.security.services import check_password_reuse, record_password_history

    # Admin reset check against target user's password history
    check_password_reuse(db, target.id, payload.new_password, MAX_PASSWORD_HISTORY)

    new_hash = hash_password(payload.new_password)

    record_password_history(
        db=db,
        user_id=target.id,
        password_hash=new_hash,
        reason_code="ADMIN_RESET",
        changed_by=admin_user.id,
        ip=ip,
        agent=agent,
    )

    target.password_hash = new_hash

    _log_security_event(
        db, "PASSWORD_RESET_ADMIN", "WARNING",
        user_id=target.id, ip=ip, agent=agent,
        details={"reset_by": str(admin_user.id)},
    )
    db.commit()
    return {"detail": f"Password reset for user {target.username}"}


# ── Current User Profile ──────────────────────────────────────────────────────

def get_me(db: Session, current_user: User) -> UserInfoOut:
    try:
        from app.rbac.services import get_user_effective_permissions
        
        is_admin = bool(
            getattr(current_user, "is_admin", False) 
            or (current_user.username and current_user.username.lower() in ["admin", "superuser", "superadmin"])
        )
        
        roles = []
        try:
            roles_query = (
                db.query(Role.name)
                .join(UserRole, UserRole.role_id == Role.id)
                .filter(UserRole.user_id == current_user.id)
                .all()
            )
            roles = [r[0] for r in roles_query if r and len(r) > 0]
        except Exception as re:
            print(f"[get_me Roles Resolution] Notice: {re}")
            db.rollback()

        # Resolve single database institution
        inst = None
        try:
            inst = db.query(Institution).first()
            if not inst:
                from app.institution.services import ALL_MODULE_CODES
                inst = Institution(
                    name="Doez Microfinance Bank",
                    code="DOEZ-HQ",
                    currency_code="RWF",
                    status_code="ACTIVE",
                    subscribed_modules=ALL_MODULE_CODES,
                )
                db.add(inst)
                db.commit()
                db.refresh(inst)

            # Automatically synchronize employee record to this single institution if it had an old link
            if current_user.employee and inst and current_user.employee.institution_id != inst.id:
                current_user.employee.institution_id = inst.id
                db.commit()
        except Exception as ie:
            print(f"[get_me Institution Resolution] Notice: {ie}")
            db.rollback()
            inst = db.query(Institution).first()

        institution_id = inst.id if inst else getattr(current_user, "institution_id", None)
        institution_name = inst.name if inst else "Doez Microfinance Bank"
        institution_logo = inst.logo if inst else None
        institution_code = inst.code if inst else "DOEZ-HQ"
        if inst and inst.subscribed_modules is not None:
            subscribed_modules = inst.subscribed_modules
        elif is_admin and not institution_id:
            from app.institution.services import ALL_MODULE_CODES
            subscribed_modules = ALL_MODULE_CODES
        else:
            subscribed_modules = []

        department_id = None
        department_name = None
        employee_name = getattr(current_user, "full_name", current_user.username)
        permissions = []

        try:
            eff = get_user_effective_permissions(db, current_user.id)
            department_id = eff.department_id
            department_name = eff.department_name
            employee_name = eff.employee_name or employee_name
            permissions = eff.permission_codes or []
        except Exception as e:
            print(f"[get_me Permissions Resolution] Notice: {e}")
            db.rollback()

        if is_admin:
            if "*" not in permissions:
                permissions.insert(0, "*")

        # Financial Operations GL Account resolution
        gl_account_id = getattr(current_user, "gl_account_id", None)
        gl_account_code = None
        gl_account_name = None
        try:
            if gl_account_id:
                from app.gl.models import ChartOfAccount
                gl = db.query(ChartOfAccount).filter(ChartOfAccount.id == gl_account_id).first()
                if gl:
                    gl_account_code = gl.code
                    gl_account_name = gl.name
            if not gl_account_id:
                from app.institution.models import UserGLAccount
                ugl = db.query(UserGLAccount).filter(UserGLAccount.user_id == current_user.id).first()
                if ugl and ugl.gl_account_id:
                    gl_account_id = ugl.gl_account_id
            if not gl_account_id:
                from app.teller.models import TellerDrawer
                drawer = db.query(TellerDrawer).filter(TellerDrawer.assigned_user_id == current_user.id).first()
                if drawer and drawer.gl_account_id:
                    gl_account_id = drawer.gl_account_id
            if gl_account_id and not gl_account_code:
                from app.gl.models import ChartOfAccount
                gl = db.query(ChartOfAccount).filter(ChartOfAccount.id == gl_account_id).first()
                if gl:
                    gl_account_code = gl.code
                    gl_account_name = gl.name
        except Exception as gle:
            print(f"[get_me GL Account Resolution] Notice: {gle}")
            db.rollback()

        is_financial_operator = bool(gl_account_id)
        token_expiry_minutes = get_user_token_expiry_minutes(current_user, db)

        from app.security.services import is_password_expired
        pwd_expired, pwd_days_remaining, pwd_last_changed = is_password_expired(db, current_user)

        return UserInfoOut(
            id=current_user.id,
            username=current_user.username,
            email=current_user.email,
            profile_image=getattr(current_user, "profile_image", None),
            physical_address=getattr(current_user, "physical_address", None),
            is_active=current_user.is_active,
            is_admin=is_admin,
            last_login_at=current_user.last_login_at,
            roles=roles,
            institution_id=institution_id,
            institution_name=institution_name,
            institution_logo=institution_logo,
            institution_code=institution_code,
            subscribed_modules=subscribed_modules,
            department_id=department_id,
            department_name=department_name,
            employee_name=employee_name,
            permissions=permissions,
            gl_account_id=gl_account_id,
            gl_account_code=gl_account_code,
            gl_account_name=gl_account_name,
            is_financial_operator=is_financial_operator,
            token_expiry_minutes=token_expiry_minutes,
            password_expired=pwd_expired,
            password_expiry_days_remaining=pwd_days_remaining,
            password_last_changed_at=pwd_last_changed,
            preferred_language=getattr(current_user, "preferred_language", "en") or "en",
        )
    except Exception as fatal_e:
        import traceback
        traceback.print_exc()
        db.rollback()
        is_admin = bool(
            getattr(current_user, "is_admin", False) 
            or (current_user.username and current_user.username.lower() in ["admin", "superuser", "superadmin"])
        )
        return UserInfoOut(
            id=current_user.id,
            username=current_user.username,
            email=current_user.email,
            profile_image=getattr(current_user, "profile_image", None),
            physical_address=getattr(current_user, "physical_address", None),
            is_active=current_user.is_active,
            is_admin=is_admin,
            last_login_at=current_user.last_login_at,
            roles=["ADMIN"] if is_admin else [],
            institution_id=None,
            institution_name="Doez Microfinance Bank",
            institution_logo=None,
            institution_code="DOEZ-HQ",
            subscribed_modules=[],
            department_id=None,
            department_name=None,
            employee_name=getattr(current_user, "full_name", current_user.username),
            permissions=["*"] if is_admin else [],
            gl_account_id=None,
            gl_account_code=None,
            gl_account_name=None,
            is_financial_operator=False,
            token_expiry_minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES,
            preferred_language=getattr(current_user, "preferred_language", "en") or "en",
        )


def check_face_uniqueness(
    db: Session,
    face_image: str,
    exclude_user_id: Optional[uuid.UUID] = None,
    threshold: float = 75.0,
) -> Dict[str, Any]:
    """
    Ensures that one face biometric template cannot be enrolled or assigned to multiple users.
    Scans all existing users with enrolled profile_image (excluding `exclude_user_id`).
    """
    from app.auth.face_analyzer import PythonFaceAnalyticsEngine

    if not face_image:
        return {
            "is_unique": True,
            "conflicting_user_id": None,
            "conflicting_username": None,
            "conflicting_full_name": None,
            "similarity_percentage": 0.0,
        }

    query = db.query(User).filter(
        User.profile_image.isnot(None),
        User.profile_image != ""
    )
    if exclude_user_id:
        query = query.filter(User.id != exclude_user_id)

    candidates = query.all()
    for candidate in candidates:
        if not candidate.profile_image:
            continue
        try:
            match_res = PythonFaceAnalyticsEngine.match_faces_1_to_1(
                face_image, candidate.profile_image, threshold=threshold
            )
            if match_res.get("matched"):
                full_name = None
                if candidate.employee:
                    f = candidate.employee.f_name or ""
                    l = candidate.employee.l_name or ""
                    full_name = f"{f} {l}".strip() or candidate.username
                else:
                    full_name = candidate.username

                return {
                    "is_unique": False,
                    "conflicting_user_id": str(candidate.id),
                    "conflicting_username": candidate.username,
                    "conflicting_full_name": full_name,
                    "similarity_percentage": match_res.get("similarity_percentage", 0.0),
                }
        except Exception as e:
            print(f"[Face Uniqueness Check] Warning: {e}")
            continue

    return {
        "is_unique": True,
        "conflicting_user_id": None,
        "conflicting_username": None,
        "conflicting_full_name": None,
        "similarity_percentage": 0.0,
    }
