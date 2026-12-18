from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session
from typing import Optional

from app.database import get_db
from app.auth.core import get_current_active_user, get_optional_current_user
from app.auth import services
from app.auth.schemas import (
    LoginRequest, TokenResponse,
    RefreshRequest, LogoutRequest,
    ChangePasswordRequest, ResetPasswordRequest,
    UserInfoOut, PreferredLanguageUpdate,
    OTPRequestPayload, OTPRequestResponse, OTPLoginPayload,
)
from app.institution.models import User, Institution

router = APIRouter(prefix="/auth", tags=["Auth"])


@router.get(
    "/institutions",
    summary="Public Active Institutions for Authentication Portal",
    description="Returns active institutions and whether Face Biometric Authentication is subscribed and enabled.",
)
def get_public_institutions(db: Session = Depends(get_db)):
    from app.licensing.services import check_institution_license_fast

    institutions = db.query(Institution).all()
    res = []

    for inst in institutions:
        is_licensed, _ = check_institution_license_fast(db, inst.id)
        mods = inst.subscribed_modules
        face_enabled = bool(mods is not None and "FACE_AUTH" in mods)
        res.append({
            "id": str(inst.id),
            "name": inst.name,
            "code": inst.code,
            "logo": inst.logo,
            "face_auth_enabled": face_enabled,
            "subscribed_modules": mods or [],
            "is_licensed": is_licensed,
            "status_code": inst.status_code or "ACTIVE",
            "status_label": "Online (Licensed)" if is_licensed else "Offline (Unlicensed)",
        })
    return res


@router.api_route(
    "/seed-admin",
    methods=["GET", "POST"],
    summary="Seed or Reset System Admin and Super User Accounts",
    description="Provisions or resets the default `admin` and `superuser` accounts with full system administrator privileges.",
)
def seed_admin_endpoint(db: Session = Depends(get_db)):
    from app.seeders.seed_super_user import seed_super_user
    return seed_super_user(db)


@router.post(
    "/login",
    response_model=TokenResponse,
    summary="Login and obtain JWT access + refresh tokens",
    description=(
        "Authenticates with `username` + `password`. "
        "Returns a short-lived **access_token** (Bearer) and a longer-lived "
        "**refresh_token**. Pass the access token as `Authorization: Bearer <token>` "
        "on all protected endpoints."
    ),
)
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    return services.login(db, payload, request)


@router.post(
    "/otp/request",
    response_model=OTPRequestResponse,
    summary="Request a 6-digit One-Time Passcode (OTP) for authentication",
    description="Generates a 6-digit cryptographic security code, records it with a 5-minute expiry, and dispatches it via notification/email.",
)
def request_otp(
    payload: OTPRequestPayload,
    request: Request,
    db: Session = Depends(get_db),
):
    return services.request_otp(db, payload, request)


@router.post(
    "/otp/login",
    response_model=TokenResponse,
    summary="Sign in to Core Banking System via 6-digit OTP passcode",
    description="Validates the one-time passcode for the staff user and returns standard JWT access & refresh bearer tokens.",
)
def login_with_otp(
    payload: OTPLoginPayload,
    request: Request,
    db: Session = Depends(get_db),
):
    return services.login_with_otp(db, payload, request)


@router.post(
    "/otp/verify",
    response_model=TokenResponse,
    summary="Verify OTP and complete login session (alias)",
)
def verify_otp_endpoint(
    payload: OTPLoginPayload,
    request: Request,
    db: Session = Depends(get_db),
):
    return services.login_with_otp(db, payload, request)


@router.post(
    "/refresh",
    response_model=TokenResponse,
    summary="Refresh an expired access token using a refresh token",
)
def refresh_token(
    payload: RefreshRequest,
    db: Session = Depends(get_db),
):
    return services.refresh_access_token(db, payload.refresh_token)


# ── Protected endpoints ────────────────────────────────────────────────────────

@router.post(
    "/logout",
    summary="Logout — invalidate the current session",
    description="Pass `refresh_token` to end only that session, or omit to end **all** active sessions.",
)
def logout(
    payload: LogoutRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user),
):
    return services.logout(db, current_user, payload.refresh_token, request)


@router.post(
    "/touch",
    summary="Touch active session to refresh activity timestamp",
    description="Refreshes the session last_activity_at timestamp to prevent inactivity timeout.",
)
def touch_session_endpoint(
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return services.touch_current_session(db, current_user, request)


@router.get(
    "/me",
    response_model=UserInfoOut,
    summary="Get the currently authenticated user's profile",
)
def get_me(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return services.get_me(db, current_user)


@router.patch(
    "/me/language",
    summary="Update the current user's preferred system language",
)
def update_preferred_language(
    payload: PreferredLanguageUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    current_user.preferred_language = payload.preferred_language
    db.commit()
    return {"preferred_language": current_user.preferred_language}


@router.post(
    "/change-password",
    summary="Change own password (requires current password)",
)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    return services.change_password(db, current_user, payload, request)


@router.post(
    "/reset-password",
    summary="Admin: reset another user's password",
    description="Requires an authenticated admin user. Records in password history with reason ADMIN_RESET.",
)
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Direct modification of another user's password is prohibited. Use 'Send Password Reset Link' instead.",
    )


# ── Biometric Face Analytics & Login Endpoints ────────────────────────────────
from uuid import UUID
from pydantic import BaseModel
from typing import List, Dict, Any
from app.auth.face_analyzer import PythonFaceAnalyticsEngine

class FaceLoginRequest(BaseModel):
    face_image: str
    username_or_email: Optional[str] = None
    institution_id: Optional[UUID] = None
    multi_angle_data: Optional[List[Dict[str, Any]]] = None
    threshold: Optional[float] = 78.0

class FaceVerificationRequest(BaseModel):
    image_data_url: str
    user_id_hint: Optional[str] = None

class MultiAngleFusionRequest(BaseModel):
    angle_captures: List[Dict[str, Any]]

class FaceMatchRequest(BaseModel):
    probe_image: str
    enrolled_image: str
    threshold: Optional[float] = 80.0


@router.post(
    "/login-face",
    response_model=TokenResponse,
    summary="Sign in to Core Banking System via Face Biometric Verification",
    description=(
        "Authenticates staff member using 3D multi-angle face recognition and Python liveness check. "
        "Supports 1:1 verification when `username_or_email` is passed, or 1:N automatic identification."
    ),
)
def login_with_face_endpoint(
    payload: FaceLoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    return services.login_with_face(
        db=db,
        face_image=payload.face_image,
        username_or_email=payload.username_or_email,
        institution_id_hint=payload.institution_id,
        multi_angle_data=payload.multi_angle_data,
        threshold=payload.threshold or 78.0,
        request=request,
    )


@router.get(
    "/biometrics/capabilities",
    summary="Get Biometric Face Engine Capabilities and Health Status",
    description="Returns capabilities, tool availability (OpenCV, MediaPipe, PIL, Pandas), and system requirements status.",
)
def get_biometric_capabilities():
    return PythonFaceAnalyticsEngine.get_capabilities()


@router.post(
    "/biometrics/verify-face",
    summary="Advanced Python Face Biometric & Liveness Analysis",
    description="Analyzes facial image using Python Computer Vision (OpenCV / MediaPipe / DeepFace / PIL). Evaluates liveness, sharpness, lighting, landmarks, and extracts 128-d biometric feature hash.",
)
def verify_face_biometrics(
    payload: FaceVerificationRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
):
    return PythonFaceAnalyticsEngine.analyze_face_biometrics(
        image_data_url=payload.image_data_url,
        user_id_hint=payload.user_id_hint
    )


@router.post(
    "/biometrics/fuse-multi-angle",
    summary="Fuse Multi-Angle 3D Biometric Captures",
    description="Combines multi-angle face captures (Center, Left, Right, Up, Down) into a composite 128-d 3D facial signature template.",
)
def fuse_multi_angle_biometrics(
    payload: MultiAngleFusionRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
):
    return PythonFaceAnalyticsEngine.fuse_multi_angle_embeddings(
        angle_captures=payload.angle_captures
    )


@router.post(
    "/biometrics/match-face",
    summary="1:1 Biometric Face Match & Authentication",
    description="Compares probe face scan against enrolled staff profile image using cosine vector similarity.",
)
def match_face_biometrics(
    payload: FaceMatchRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
):
    return PythonFaceAnalyticsEngine.match_faces_1_to_1(
        image_a_base64=payload.probe_image,
        image_b_base64=payload.enrolled_image,
        threshold=payload.threshold or 80.0
    )


class FaceUniquenessRequest(BaseModel):
    face_image: str
    exclude_user_id: Optional[UUID] = None
    threshold: Optional[float] = 75.0


@router.post(
    "/biometrics/check-uniqueness",
    summary="Verify Face Biometric Uniqueness Across All Enrolled Users",
    description="Validates that a facial biometric signature is unique and not already registered to another user account.",
)
def check_face_uniqueness_endpoint(
    payload: FaceUniquenessRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user),
):
    return services.check_face_uniqueness(
        db=db,
        face_image=payload.face_image,
        exclude_user_id=payload.exclude_user_id,
        threshold=payload.threshold or 75.0
    )


class ResetPasswordByTokenRequest(BaseModel):
    token: str
    new_password: str
    confirm_password: str


@router.post(
    "/reset-password-by-token",
    summary="Complete password reset using an emailed single-use reset link token",
)
def reset_password_by_token(
    payload: ResetPasswordByTokenRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    import hashlib
    from datetime import datetime
    from app.auth.core import verify_password_reset_token, hash_password, verify_password
    from app.security.models import UserSession
    from app.security.services import record_password_history, check_password_reuse

    if len(payload.new_password or "") < 6:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New password must be at least 6 characters long.")
    if payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Passwords do not match.")

    claims = verify_password_reset_token(payload.token)
    user = db.query(User).filter(User.id == UUID(claims["sub"])).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="User account is invalid or inactive.")

    current_fp = hashlib.sha256((user.password_hash or "").encode("utf-8")).hexdigest()[:16]
    if claims.get("pwd_fp") != current_fp:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This password reset link has already been used or superseded. Please request a new reset link.",
        )

    if verify_password(payload.new_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password cannot be the same as your current password.",
        )

    try:
        check_password_reuse(db, user.id, payload.new_password)
    except HTTPException:
        raise
    except Exception:
        pass

    new_hash = hash_password(payload.new_password)
    user.password_hash = new_hash
    user.updated_at = datetime.utcnow()

    ip = request.client.host if request.client else None
    agent = request.headers.get("user-agent")
    record_password_history(
        db=db,
        user_id=user.id,
        password_hash=new_hash,
        reason_code="SELF_RESET",
        changed_by=user.id,
        ip_address=ip[:45] if ip else None,
        user_agent=agent[:490] if agent else None,
    )

    # Revoke active sessions so user signs in fresh with new password
    db.query(UserSession).filter(UserSession.user_id == user.id, UserSession.status_code == "ACTIVE").update(
        {"status_code": "REVOKED"}
    )
    db.commit()
    return {"detail": "Password has been reset successfully. You can now sign in with your new password."}

