"""
Internal Service-to-Service HTTP Endpoints (X-Internal-Service-Key protected).
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_identity_db, get_accounts_db, get_ledger_db

_bearer = HTTPBearer(auto_error=False)


def verify_internal_key(x_internal_service_key: Optional[str] = Header(None)):
    if x_internal_service_key != settings.INTERNAL_SERVICE_KEY:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or missing X-Internal-Service-Key",
        )


# ── 1. Identity Service Internal Router ───────────────────────────────────────
identity_internal_router = APIRouter(
    prefix="/internal",
    tags=["Internal Service Mesh - Identity"],
    dependencies=[Depends(verify_internal_key)],
)


class VerifyAuthReq(BaseModel):
    is_background_sync: bool = False


class CheckPermReq(BaseModel):
    user_id: uuid.UUID
    permission_codes: List[str]


@identity_internal_router.post("/auth/verify")
def internal_verify_auth(
    body: VerifyAuthReq,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    db: Session = Depends(get_identity_db),
):
    from app.auth.core import decode_token, hash_token
    from app.institution.models import User
    from app.security.models import UserSession

    if not credentials:
        raise HTTPException(status_code=401, detail="Not authenticated")

    payload = decode_token(credentials.credentials)
    if payload.get("type") != "access":
        raise HTTPException(status_code=401, detail="Invalid token type")

    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token payload")

    user = db.query(User).filter(User.id == uuid.UUID(str(user_id))).first()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="User account is disabled")

    hashed = hash_token(credentials.credentials)
    session = db.query(UserSession).filter(UserSession.session_token == hashed).first()
    if session:
        if session.status_code != "ACTIVE":
            raise HTTPException(status_code=401, detail="Session has ended or is no longer active.")
        now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
        expiry_minutes = payload.get("expire_minutes") or settings.ACCESS_TOKEN_EXPIRE_MINUTES
        if session.last_activity_at:
            if (now_naive - session.last_activity_at).total_seconds() > (expiry_minutes * 60):
                session.status_code = "EXPIRED"
                session.ended_at = now_naive
                session.end_reason = "INACTIVITY_TIMEOUT"
                db.commit()
                raise HTTPException(status_code=401, detail="Session expired due to inactivity.")
            if not body.is_background_sync and (now_naive - session.last_activity_at).total_seconds() >= 20:
                session.last_activity_at = now_naive
                try:
                    db.commit()
                except Exception:
                    db.rollback()

    return {
        "id": str(user.id),
        "username": user.username,
        "email": getattr(user, "email", None),
        "full_name": getattr(user, "full_name", None),
        "institution_id": str(user.institution_id) if user.institution_id else None,
        "branch_id": str(user.branch_id) if getattr(user, "branch_id", None) else None,
        "employee_id": str(user.employee_id) if getattr(user, "employee_id", None) else None,
        "gl_account_id": str(user.gl_account_id) if getattr(user, "gl_account_id", None) else None,
        "is_active": bool(user.is_active),
        "is_admin": bool(getattr(user, "is_admin", False)),
        "preferred_language": getattr(user, "preferred_language", "en") or "en",
    }


@identity_internal_router.post("/auth/check-permissions")
def internal_check_permissions(
    body: CheckPermReq,
    db: Session = Depends(get_identity_db),
):
    from app.institution.models import User
    from app.rbac.services import check_user_permission, get_user_effective_permissions

    user = db.query(User).filter(User.id == body.user_id).first()
    if not user:
        return {"allowed": False}
    if getattr(user, "is_admin", False) or (user.username or "").lower() in ("admin", "superuser", "superadmin"):
        return {"allowed": True}

    for code in body.permission_codes:
        if not code or code.endswith("_") or code.endswith("*"):
            continue
        if check_user_permission(db, user.id, code).has_permission:
            return {"allowed": True}

    try:
        eff = get_user_effective_permissions(db, user.id)
        eff_codes = set((c or "").upper() for c in (eff.permission_codes or []))
        if "*" in eff_codes or "ALL" in eff_codes:
            return {"allowed": True}
        for code in body.permission_codes:
            if not code:
                continue
            c_up = code.upper()
            if c_up in eff_codes:
                return {"allowed": True}
            if c_up.endswith("_") or c_up.endswith("*"):
                pref = c_up.rstrip("*_") + "_"
                if any(ec.startswith(pref) for ec in eff_codes):
                    return {"allowed": True}
            if (c_up.split("_")[0] + "_*") in eff_codes:
                return {"allowed": True}
    except Exception:
        pass

    return {"allowed": False}


@identity_internal_router.get("/license/check/{institution_id}")
def internal_check_license(
    institution_id: uuid.UUID,
    db: Session = Depends(get_identity_db),
):
    from app.licensing.services import check_institution_license_fast
    is_valid, reason = check_institution_license_fast(db, institution_id)
    return {"valid": is_valid, "reason": reason}


# ── 2. Accounts Service Internal Router ───────────────────────────────────────
accounts_internal_router = APIRouter(
    prefix="/internal",
    tags=["Internal Service Mesh - Accounts"],
    dependencies=[Depends(verify_internal_key)],
)


@accounts_internal_router.get("/accounts/{account_id}")
def internal_get_account(account_id: uuid.UUID, db: Session = Depends(get_accounts_db)):
    from app.account.models import Account, AccountBalance
    acc = db.query(Account).filter(Account.id == account_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")
    bal = db.query(AccountBalance).filter(AccountBalance.account_id == account_id).first()
    return {
        "id": str(acc.id),
        "institution_id": str(acc.institution_id),
        "branch_id": str(acc.branch_id) if acc.branch_id else None,
        "client_id": str(acc.client_id) if acc.client_id else None,
        "account_number": acc.account_number,
        "account_type_code": acc.account_type_code,
        "currency_code": acc.currency_code,
        "status_code": acc.status_code,
        "gl_account_id": str(acc.gl_account_id) if acc.gl_account_id else None,
        "available_balance": str(bal.available_balance) if bal else "0",
        "ledger_balance": str(bal.ledger_balance) if bal else "0",
    }


@accounts_internal_router.get("/clients/{client_id}")
def internal_get_client(client_id: uuid.UUID, db: Session = Depends(get_accounts_db)):
    from app.client.models import Client
    cl = db.query(Client).filter(Client.id == client_id).first()
    if not cl:
        raise HTTPException(status_code=404, detail="Client not found")
    return {
        "id": str(cl.id),
        "institution_id": str(cl.institution_id) if cl.institution_id else None,
        "client_number": getattr(cl, "client_number", None),
        "first_name": getattr(cl, "first_name", None) or getattr(cl, "f_name", None),
        "last_name": getattr(cl, "last_name", None) or getattr(cl, "l_name", None),
        "business_name": getattr(cl, "business_name", None),
        "status_code": cl.status_code,
    }


# ── 3. Ledger Service Internal Router ─────────────────────────────────────────
ledger_internal_router = APIRouter(
    prefix="/internal/ledger",
    tags=["Internal Service Mesh - Ledger"],
    dependencies=[Depends(verify_internal_key)],
)


@ledger_internal_router.post("/transactions")
def internal_post_transaction(payload: dict, db: Session = Depends(get_ledger_db)):
    from app.transactions.schemas import TransactionCreate
    from app.transactions.services import create_transaction
    txn_in = TransactionCreate(**payload)
    txn = create_transaction(db, txn_in)
    return {"id": str(txn.id), "status_code": txn.status_code, "amount": str(txn.amount)}
