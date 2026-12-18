"""
Auth Core Utilities
====================
JWT creation/validation, password hashing, and the FastAPI dependency
that injects the current authenticated user into route handlers.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, HTTPException, status, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import bcrypt
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.institution.models import User
from app.security.models import UserSession

# ── Password hashing ───────────────────────────────────────────────────────────

def hash_password(plain: str) -> str:
    return bcrypt.hashpw(plain.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    if not plain or not hashed:
        return False
    # 1. Try bcrypt
    try:
        if hashed.startswith("$2b$") or hashed.startswith("$2a$") or hashed.startswith("$2y$"):
            return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        pass

    # 2. Try SHA-256 with salt
    import hashlib
    salt = "doez_cbs_salt"
    sha_salted = hashlib.sha256((plain + salt).encode("utf-8")).hexdigest()
    if sha_salted == hashed:
        return True

    # 3. Try plain SHA-256
    sha_plain = hashlib.sha256(plain.encode("utf-8")).hexdigest()
    if sha_plain == hashed:
        return True

    # 4. Try direct string comparison
    return plain == hashed


# ── JWT ────────────────────────────────────────────────────────────────────────

_bearer = HTTPBearer(auto_error=False)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


import hashlib


def hash_token(token: str) -> str:
    """Return a fixed-length SHA-256 hash of a JWT for unique and safe database indexing."""
    if not token:
        return str(uuid.uuid4())
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_password_reset_token(user: User, expire_minutes: int = 30) -> str:
    """Create a short-lived, single-use JWT reset token bound to the user's current password hash."""
    expire = _utcnow() + timedelta(minutes=expire_minutes)
    pwd_fp = hashlib.sha256((user.password_hash or "").encode("utf-8")).hexdigest()[:16]
    payload = {
        "jti": str(uuid.uuid4()),
        "sub": str(user.id),
        "username": user.username,
        "type": "password_reset",
        "pwd_fp": pwd_fp,
        "exp": expire,
        "iat": _utcnow(),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def verify_password_reset_token(token: str) -> dict:
    """Decode and validate a password reset JWT."""
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset link. Please request a new reset link.",
        )
    if payload.get("type") != "password_reset" or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid password reset token.",
        )
    return payload


def create_access_token(
    user_id: uuid.UUID,
    username: str,
    institution_id: Optional[uuid.UUID] = None,
    extra_claims: Optional[dict] = None,
    expire_minutes: Optional[int] = None,
) -> tuple[str, datetime]:
    """Return (token, expiry_datetime). Allows per-department parameterized expiration."""
    minutes = expire_minutes if expire_minutes is not None and expire_minutes > 0 else settings.ACCESS_TOKEN_EXPIRE_MINUTES
    expire = _utcnow() + timedelta(minutes=minutes)
    payload = {
        "jti": str(uuid.uuid4()),
        "sub": str(user_id),
        "username": username,
        "institution_id": str(institution_id) if institution_id else None,
        "expire_minutes": minutes,
        "type": "access",
        "exp": expire,
        "iat": _utcnow(),
    }
    if extra_claims:
        payload.update(extra_claims)
    token = jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, expire


def create_refresh_token(user_id: uuid.UUID) -> tuple[str, datetime]:
    """Return (token, expiry_datetime)."""
    expire = _utcnow() + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    payload = {
        "jti": str(uuid.uuid4()),
        "sub": str(user_id),
        "type": "refresh",
        "exp": expire,
        "iat": _utcnow(),
    }
    token = jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, expire


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except JWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired token: {exc}",
            headers={"WWW-Authenticate": "Bearer"},
        )


# ── FastAPI dependency: current user ──────────────────────────────────────────

class AuthenticatedUserProxy:
    """Lightweight user object hydrated from Identity Service over HTTP."""

    def __init__(self, data: dict):
        self.id = uuid.UUID(str(data["id"]))
        self.username = data.get("username", "")
        self.email = data.get("email")
        self.full_name = data.get("full_name")
        self.institution_id = uuid.UUID(str(data["institution_id"])) if data.get("institution_id") else None
        self.branch_id = uuid.UUID(str(data["branch_id"])) if data.get("branch_id") else None
        self.employee_id = uuid.UUID(str(data["employee_id"])) if data.get("employee_id") else None
        self.gl_account_id = uuid.UUID(str(data["gl_account_id"])) if data.get("gl_account_id") else None
        self.is_active = bool(data.get("is_active", True))
        self.is_admin = bool(data.get("is_admin", False))
        self.preferred_language = data.get("preferred_language", "en")


def _is_remote_auth_mode() -> bool:
    role = (getattr(settings, "SERVICE_ROLE", "monolith") or "monolith").strip().lower()
    return role not in ("monolith", "identity", "gateway")


def get_current_user(
    request: Request = None,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    """Decode JWT and return the active User row (or Identity Service proxy). Raises 401 on any failure."""
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_token(credentials.credentials)
    if payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type",
        )
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token payload")

    try:
        user_uuid = uuid.UUID(str(user_id))
    except (ValueError, TypeError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid user identifier in token")

    is_bg = False
    if request and hasattr(request, "headers"):
        is_bg = request.headers.get("x-background-sync") == "true"

    if _is_remote_auth_mode():
        from microservices.http_client import internal_client
        remote = internal_client.verify_token_session(credentials.credentials, is_background_sync=is_bg)
        if remote is not None:
            if "_error_status" in remote:
                raise HTTPException(
                    status_code=remote["_error_status"],
                    detail=remote.get("_detail", "Authentication failed"),
                    headers={"WWW-Authenticate": "Bearer"},
                )
            return AuthenticatedUserProxy(remote)
        # Fallback to direct Identity DB if Identity Service is temporarily unreachable
        from app.config.database import IdentitySessionLocal
        with IdentitySessionLocal() as id_db:
            user = id_db.query(User).filter(User.id == user_uuid).first()
            if not user:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
            if not user.is_active:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User account is disabled")
            return AuthenticatedUserProxy({
                "id": str(user.id),
                "username": user.username,
                "email": getattr(user, "email", None),
                "full_name": getattr(user, "full_name", None),
                "institution_id": str(user.institution_id) if user.institution_id else None,
                "branch_id": str(user.branch_id) if getattr(user, "branch_id", None) else None,
                "employee_id": str(user.employee_id) if getattr(user, "employee_id", None) else None,
                "gl_account_id": str(user.gl_account_id) if getattr(user, "gl_account_id", None) else None,
                "is_active": user.is_active,
                "is_admin": getattr(user, "is_admin", False),
            })

    user = db.query(User).filter(User.id == user_uuid).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User account is disabled")

    # Inactivity and session active-state enforcement
    hashed = hash_token(credentials.credentials)
    session = db.query(UserSession).filter(UserSession.session_token == hashed).first()
    if session:
        if session.status_code != "ACTIVE":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session has ended or is no longer active. Please log in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        now_naive = _utcnow().replace(tzinfo=None)
        expiry_minutes = payload.get("expire_minutes") or settings.ACCESS_TOKEN_EXPIRE_MINUTES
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
                    headers={"WWW-Authenticate": "Bearer"},
                )

        if not is_bg and session.last_activity_at:
            if (now_naive - session.last_activity_at).total_seconds() >= 20:
                session.last_activity_at = now_naive
                try:
                    db.commit()
                except Exception:
                    db.rollback()

    return user


def get_optional_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """Return the User if a valid Bearer token is provided, or None without throwing 401."""
    if not credentials:
        return None
    try:
        payload = decode_token(credentials.credentials)
        if payload.get("type") != "access":
            return None
        user_id = payload.get("sub")
        if not user_id:
            return None
        if _is_remote_auth_mode():
            from microservices.http_client import internal_client
            remote = internal_client.verify_token_session(credentials.credentials, is_background_sync=True)
            if remote and "_error_status" not in remote:
                return AuthenticatedUserProxy(remote)
            return None
        return db.query(User).filter(User.id == uuid.UUID(user_id)).first()
    except Exception:
        return None


def get_current_active_user(user: User = Depends(get_current_user)) -> User:
    """Alias — use this in routes that need an authenticated active user."""
    return user


def get_current_licensed_user(
    user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
) -> User:
    """
    Ensures the authenticated user belongs to an institution with an active, valid cryptographic license.
    Raises HTTP 403 Forbidden if unlicensed or expired.
    """
    from app.licensing.services import assert_institution_licensed
    assert_institution_licensed(db, user.institution_id)
    return user



def is_admin_or_supervisor(user: Optional[User], db: Session) -> bool:
    """Check if the user is an Administrator, Manager, Supervisor, or has elevated vault/drawer view permissions."""
    if not user:
        return False
    if getattr(user, "is_admin", False) or getattr(user, "username", "").lower() in ["admin", "superuser", "superadmin"]:
        return True
    try:
        from app.institution.models import UserRole, Role, RolePermission, Permission, DepartmentPermission, Employee
        # Check privileged roles
        admin_role = (
            db.query(Role)
            .join(UserRole, UserRole.role_id == Role.id)
            .filter(
                UserRole.user_id == user.id,
                Role.name.in_(["ADMIN", "SUPER_ADMIN", "ADMINISTRATOR", "MANAGER", "BRANCH_MANAGER", "SUPERVISOR", "HEAD_TELLER", "VAULT_CUSTODIAN"])
            )
            .first()
        )
        if admin_role:
            return True

        # Check role-based elevated permissions
        elevated_perm = (
            db.query(Permission)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .join(UserRole, UserRole.role_id == RolePermission.role_id)
            .filter(
                UserRole.user_id == user.id,
                Permission.code.in_([
                    "MANAGEMENT_VAULT_VIEW",
                    "MANAGEMENT_VAULT_APPROVE",
                    "MANAGEMENT_VAULT_TRANSFER",
                    "MANAGEMENT_DRAWER_ASSIGN",
                    "MANAGEMENT_DRAWER_UNASSIGN",
                    "MANAGEMENT_VAULTTRANSFER_VIEW",
                    "MANAGEMENT_VAULTTRANSFER_APPROVE",
                    "TELLER_CASHSESSION_APPROVE",
                    "TELLER_CASHCOUNT_APPROVE",
                    "*"
                ])
            )
            .first()
        )
        if elevated_perm:
            return True

        # Check department permissions
        if hasattr(user, "employee_id") and user.employee_id:
            emp = db.query(Employee).filter(Employee.id == user.employee_id).first()
            if emp and emp.department_id:
                dept_perm = (
                    db.query(Permission)
                    .join(DepartmentPermission, DepartmentPermission.permission_id == Permission.id)
                    .filter(
                        DepartmentPermission.department_id == emp.department_id,
                        Permission.code.in_([
                            "MANAGEMENT_VAULT_VIEW",
                            "MANAGEMENT_VAULT_APPROVE",
                            "MANAGEMENT_VAULT_TRANSFER",
                            "MANAGEMENT_DRAWER_ASSIGN",
                            "MANAGEMENT_DRAWER_UNASSIGN",
                            "MANAGEMENT_VAULTTRANSFER_VIEW",
                            "MANAGEMENT_VAULTTRANSFER_APPROVE",
                            "TELLER_CASHSESSION_APPROVE",
                            "TELLER_CASHCOUNT_APPROVE",
                            "*"
                        ])
                    )
                    .first()
                )
                if dept_perm:
                    return True
    except Exception:
        db.rollback()
    return False


def check_user_has_financial_gl(user: Optional[User], db: Session) -> bool:
    """Check if the user is linked to a Chart of Accounts / GL operating ledger or has an assigned teller till with a GL account."""
    if not user:
        return False
    if getattr(user, "gl_account_id", None):
        return True
    try:
        from app.institution.models import UserGLAccount
        from app.teller.models import TellerDrawer
        has_gl = db.query(UserGLAccount).filter(
            UserGLAccount.user_id == user.id,
            UserGLAccount.gl_account_id.isnot(None),
        ).first()
        if has_gl:
            return True
        has_drawer = db.query(TellerDrawer).filter(
            TellerDrawer.assigned_user_id == user.id,
            TellerDrawer.is_active == True,
            TellerDrawer.gl_account_id.isnot(None),
        ).first()
        if has_drawer:
            return True
    except Exception:
        db.rollback()
    return False


def get_current_financial_user(
    user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
) -> User:
    """Enforce that the logged-in staff user is linked to a Chart of Accounts (COA) / GL ledger
    before allowing any financial transaction or operation.
    """
    if not check_user_has_financial_gl(user, db):
        username_display = f"@{user.username}" if getattr(user, "username", None) else "this user"
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Financial Operation Prohibited: Staff user '{username_display}' is not related to any "
                f"Chart of Accounts (GL) ledger account or teller till. "
                f"Users without an assigned Chart of Accounts operating ledger cannot perform financial transactions "
                f"(deposits, withdrawals, transfers, cashier sessions, or postings). "
                f"Please relate this user to a Chart of Accounts ledger in Staff & User Management."
            ),
        )
    return user


def require_permission(*permission_codes: str):
    """
    FastAPI dependency factory enforcing RBAC permissions on endpoints.
    Grants access if the user is an administrator/superuser, or possesses ANY of the specified permission codes
    via their assigned Department (DepartmentPermission) or User Roles (UserRole -> RolePermission).
    Also supports wildcards like '*', '<MODULE>_*', prefix patterns '<MODULE>_<RESOURCE>_', and canonical code aliases.
    """
    _ALIAS_PREFIX_MAP = {
        "LOAN_APPLICATION_": "LOAN_LOANAPPLICATION_",
        "LOAN_LOANAPPLICATION_": "LOAN_APPLICATION_",
        "LOAN_APPROVAL_": "LOAN_LOANAPPROVAL_",
        "LOAN_LOANAPPROVAL_": "LOAN_APPROVAL_",
        "LOAN_DISBURSEMENT_": "LOAN_LOANDISBURSEMENT_",
        "LOAN_LOANDISBURSEMENT_": "LOAN_DISBURSEMENT_",
        "LOAN_REPAYMENT_": "LOAN_LOANREPAYMENT_",
        "LOAN_LOANREPAYMENT_": "LOAN_REPAYMENT_",
        "LOAN_PRODUCT_": "LOAN_LOANPRODUCT_",
        "LOAN_LOANPRODUCT_": "LOAN_PRODUCT_",
        "LOAN_SCHEDULE_": "LOAN_LOANSCHEDULE_",
        "LOAN_LOANSCHEDULE_": "LOAN_SCHEDULE_",
        "SYSTEM_SETTING_": "SYSTEM_SYSTEMSETTING_",
        "SYSTEM_SYSTEMSETTING_": "SYSTEM_SETTING_",
    }

    expanded_codes: list[str] = []
    for raw in permission_codes:
        if not raw:
            continue
        c = raw.strip().upper()
        if c not in expanded_codes:
            expanded_codes.append(c)
        for src_pref, dst_pref in _ALIAS_PREFIX_MAP.items():
            if c.startswith(src_pref):
                alt = dst_pref + c[len(src_pref):]
                if alt not in expanded_codes:
                    expanded_codes.append(alt)

    def _check_local_permissions(db: Session, current_user: User) -> User:
        from app.rbac.services import check_user_permission, get_user_effective_permissions

        # 2. Check each requested permission code directly
        for code in expanded_codes:
            if not code or code.endswith("_") or code.endswith("*"):
                continue
            res = check_user_permission(db, current_user.id, code)
            if res.has_permission:
                return current_user

        # 3. Check effective permissions for wildcards (*, ALL, MODULE_*, or prefix patterns)
        try:
            eff = get_user_effective_permissions(db, current_user.id)
            eff_codes = set((c or "").upper() for c in (eff.permission_codes or []))
            if "*" in eff_codes or "ALL" in eff_codes:
                return current_user

            for code in expanded_codes:
                if not code:
                    continue
                c_up = code.upper()
                if c_up in eff_codes:
                    return current_user
                if c_up.endswith("_") or c_up.endswith("*"):
                    pref = c_up.rstrip("*_") + "_"
                    if any(ec.startswith(pref) for ec in eff_codes):
                        return current_user
                prefix = c_up.split("_")[0] + "_*"
                if prefix in eff_codes:
                    return current_user
        except Exception:
            pass

        codes_str = ", ".join(permission_codes)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Permission Denied: User lacks required permission ({codes_str}) to access this function.",
        )

    def _perm_checker(
        current_user: User = Depends(get_current_active_user),
        db: Session = Depends(get_db),
    ) -> User:
        # 1. Superuser / Admin bypass
        if getattr(current_user, "is_admin", False) or (
            getattr(current_user, "username", "") and current_user.username.lower() in ["admin", "superuser", "superadmin"]
        ):
            return current_user

        if _is_remote_auth_mode():
            from microservices.http_client import internal_client
            remote_perm = internal_client.check_user_permissions(str(current_user.id), expanded_codes)
            if remote_perm is not None and "_error_status" not in remote_perm:
                if remote_perm.get("allowed"):
                    return current_user
                codes_str = ", ".join(permission_codes)
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Permission Denied: User lacks required permission ({codes_str}) to access this function.",
                )
            # Fallback to IdentitySessionLocal if Identity Service HTTP is unavailable
            from app.config.database import IdentitySessionLocal
            id_db = IdentitySessionLocal()
            try:
                return _check_local_permissions(id_db, current_user)
            finally:
                id_db.close()

        return _check_local_permissions(db, current_user)

    return _perm_checker
