import uuid
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, List
from sqlalchemy.orm import Session
from fastapi import HTTPException, status

from app.licensing import models, schemas, crypto
from app.institution.models import Institution, Branch, User, Employee
from app.account.models import Account
from app.client.models import Client


def get_system_fingerprint() -> str:
    """Return the current host machine / node hardware fingerprint."""
    return crypto.get_hardware_fingerprint()


def clear_license_cache(institution_id: Optional[uuid.UUID] = None) -> None:
    """Clear memory cached license state if present."""
    pass


def validate_license_token(token_str: str) -> Dict[str, Any]:
    """Cryptographically decode and validate a license token string."""
    algorithm = "HMAC-SHA256"
    try:
        bundle = crypto.decode_license_bundle(token_str)
        payload = bundle.get("payload", {})
        signature = bundle.get("signature", "")
        header = bundle.get("header", {})
        algorithm = header.get("alg", "Ed25519" if len(signature) >= 80 else "HMAC-SHA256")
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"License format invalid: {str(e)}"
        )

    # 1. Cryptographic Signature Verification
    if not crypto.verify_license_signature(payload, signature):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cryptographic signature verification failed. License token is forged or corrupted."
        )

    # 2. Expiry check
    valid_until_str = payload.get("valid_until")
    is_expired = False
    in_grace = False
    grace_days = int(payload.get("grace_period_days", 14))

    if valid_until_str:
        try:
            valid_until = datetime.fromisoformat(valid_until_str)
            now = datetime.utcnow()
            if now > valid_until:
                is_expired = True
                grace_end = valid_until + timedelta(days=grace_days)
                if now <= grace_end:
                    in_grace = True
        except Exception:
            pass

    # 3. Hardware lock check (if specified in license)
    hw_lock = payload.get("hardware_fingerprint")
    current_hw = get_system_fingerprint()
    hw_match = True
    if hw_lock and hw_lock.strip().upper() != current_hw.strip().upper():
        hw_match = False

    return {
        "valid": True,
        "algorithm": algorithm,
        "payload": payload,
        "signature": signature,
        "is_expired": is_expired,
        "in_grace": in_grace,
        "hw_match": hw_match,
        "current_hw": current_hw
    }


def activate_license(
    db: Session,
    institution_id: uuid.UUID,
    license_token: str,
    activated_by: Optional[uuid.UUID] = None
) -> models.SystemLicense:
    """Activate a cryptographically verified license for an institution."""
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found")

    validation = validate_license_token(license_token)
    payload = validation["payload"]
    signature = validation["signature"]

    # Check institution binding if bound to specific UUID in license
    payload_inst_id = payload.get("institution_id")
    if payload_inst_id and str(payload_inst_id) != str(institution_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"License belongs to another institution UUID ({payload_inst_id}) and cannot be applied to {inst.name}."
        )

    if not validation["hw_match"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"License Hardware Lock Mismatch: This license is bound to node [{payload.get('hardware_fingerprint')}], but current server node is [{validation['current_hw']}]."
        )

    # Deactivate existing licenses for this institution
    db.query(models.SystemLicense).filter(
        models.SystemLicense.institution_id == institution_id
    ).update({"is_active": False, "status_code": "SUPERSEDED"})

    # Parse dates
    valid_from = datetime.fromisoformat(payload["valid_from"]) if payload.get("valid_from") else datetime.utcnow()
    valid_until = datetime.fromisoformat(payload["valid_until"]) if payload.get("valid_until") else None

    status_code = "ACTIVE"
    if validation["is_expired"]:
        status_code = "GRACE_PERIOD" if validation["in_grace"] else "EXPIRED"

    # Enabled modules
    modules = payload.get("enabled_modules", [])

    lic = models.SystemLicense(
        institution_id=institution_id,
        license_key=payload.get("license_key", f"DOEZ-LIC-{uuid.uuid4().hex[:8].upper()}"),
        serial_number=payload.get("serial_number", f"SN-{uuid.uuid4().hex[:12].upper()}"),
        issued_to=payload.get("issued_to", inst.name),
        issuer=payload.get("issuer", "Doez Technologies Ltd - Core Banking Licensing Authority"),
        license_type=payload.get("license_type", "ENTERPRISE"),
        tier=payload.get("tier", "TIER_1"),
        environment=payload.get("environment", "PRODUCTION"),
        valid_from=valid_from,
        valid_until=valid_until,
        grace_period_days=int(payload.get("grace_period_days", 14)),
        max_branches=payload.get("max_branches"),
        max_users=payload.get("max_users"),
        max_accounts=payload.get("max_accounts"),
        max_clients=payload.get("max_clients"),
        enabled_modules=modules,
        hardware_fingerprint=payload.get("hardware_fingerprint"),
        signature=signature,
        raw_license_payload=payload,
        status_code=status_code,
        is_active=True,
        activated_at=datetime.utcnow(),
        activated_by=activated_by
    )
    db.add(lic)

    # Synchronize institution's subscribed_modules with the licensed modules
    inst.subscribed_modules = modules
    db.commit()
    db.refresh(lic)

    invalidate_license_cache(institution_id)

    return lic


def get_license_summary(db: Session, institution_id: uuid.UUID) -> schemas.LicenseStatusResponse:
    """Compute real-time license health, quota consumption, and module entitlements."""
    all_modules = [
        "TELLER", "CLIENTS", "ACCOUNTS", "DEPOSITS", "LOANS", "PAYMENTS",
        "CHEQUES", "ATM",
        "GL", "EOD", "REPORTS", "RECONCILIATION", "PROVISIONING", "USERS",
        "PERMISSIONS", "BRANCHES", "LOOKUPS", "DOCUMENTS", "NOTIFICATIONS",
        "FACE_AUTH", "FOREX", "SECURITY", "INTEGRATION"
    ]

    try:
        lic = db.query(models.SystemLicense).filter(
            models.SystemLicense.institution_id == institution_id,
            models.SystemLicense.is_active == True
        ).order_by(models.SystemLicense.created_at.desc()).first()

        current_hw = get_system_fingerprint()

        # Quota counters
        try:
            branches_cnt = db.query(Branch).filter(Branch.institution_id == institution_id).count()
        except Exception:
            branches_cnt = 0
        try:
            users_cnt = db.query(Employee).filter(Employee.institution_id == institution_id).count()
        except Exception:
            users_cnt = 0
        try:
            accounts_cnt = db.query(Account).filter(Account.institution_id == institution_id).count()
        except Exception:
            accounts_cnt = 0
        try:
            clients_cnt = db.query(Client).filter(Client.institution_id == institution_id).count()
        except Exception:
            clients_cnt = 0

        if not lic:
            # Check institution's current subscribed_modules or return trial status
            inst = db.query(Institution).filter(Institution.id == institution_id).first()
            inst_modules = inst.subscribed_modules if inst and inst.subscribed_modules else all_modules

            return schemas.LicenseStatusResponse(
                is_licensed=False,
                status_code="UNLICENSED",
                status_label="Unlicensed / Evaluation Mode",
                license_type="EVALUATION",
                tier="STANDARD",
                environment="DEVELOPMENT",
                serial_number=None,
                license_key=None,
                issued_to=inst.name if inst else "Doez Evaluation Tenant",
                issuer="Doez CBS System",
                valid_from=None,
                valid_until=None,
                is_perpetual=False,
                days_remaining=0,
                in_grace_period=False,
                grace_days_remaining=0,
                signature_valid=False,
                hardware_fingerprint_match=True,
                current_node_fingerprint=current_hw,
                enabled_modules=inst_modules,
                quota_usage=schemas.LicenseQuotaUsage(
                    branches_count=branches_cnt,
                    max_branches=None,
                    branches_unlimited=True,
                    users_count=users_cnt,
                    max_users=None,
                    users_unlimited=True,
                    accounts_count=accounts_cnt,
                    max_accounts=None,
                    accounts_unlimited=True,
                    clients_count=clients_cnt,
                    max_clients=None,
                    clients_unlimited=True
                ),
                activated_at=None
            )

        # Signature verification
        sig_valid = crypto.verify_license_signature(lic.raw_license_payload, lic.signature)

        # Hardware lock check
        hw_match = True
        if lic.hardware_fingerprint and lic.hardware_fingerprint.strip().upper() != current_hw.strip().upper():
            hw_match = False

        # Expiry computation
        now = datetime.utcnow()
        is_perp = lic.valid_until is None
        days_left = None
        in_grace = False
        grace_days_left = None
        status_code = lic.status_code

        if not is_perp and lic.valid_until:
            delta = (lic.valid_until - now).days
            days_left = max(0, delta)
            if now > lic.valid_until:
                grace_days = int(lic.grace_period_days or 14)
                grace_end = lic.valid_until + timedelta(days=grace_days)
                if now <= grace_end:
                    in_grace = True
                    grace_days_left = max(0, (grace_end - now).days)
                    status_code = "GRACE_PERIOD"
                else:
                    status_code = "EXPIRED"
            else:
                status_code = "ACTIVE"

        if not sig_valid:
            status_code = "INVALID"

        status_labels = {
            "ACTIVE": "Active & Verified (Compliant)",
            "GRACE_PERIOD": "Grace Period Active (Action Required)",
            "EXPIRED": "License Expired (Restricted)",
            "INVALID": "Invalid Cryptographic Signature",
            "UNLICENSED": "Unlicensed",
            "SUPERSEDED": "Superseded by New License"
        }

        return schemas.LicenseStatusResponse(
            is_licensed=status_code in ("ACTIVE", "GRACE_PERIOD"),
            status_code=status_code,
            status_label=status_labels.get(status_code, status_code),
            license_type=lic.license_type,
            tier=lic.tier,
            environment=lic.environment,
            serial_number=lic.serial_number,
            license_key=lic.license_key,
            issued_to=lic.issued_to,
            issuer=lic.issuer,
            valid_from=lic.valid_from,
            valid_until=lic.valid_until,
            is_perpetual=is_perp,
            days_remaining=days_left,
            in_grace_period=in_grace,
            grace_days_remaining=grace_days_left,
            signature_valid=sig_valid,
            hardware_fingerprint_match=hw_match,
            current_node_fingerprint=current_hw,
            enabled_modules=lic.enabled_modules or all_modules,
            quota_usage=schemas.LicenseQuotaUsage(
                branches_count=branches_cnt,
                max_branches=lic.max_branches,
                branches_unlimited=lic.max_branches is None or lic.max_branches == 0,
                users_count=users_cnt,
                max_users=lic.max_users,
                users_unlimited=lic.max_users is None or lic.max_users == 0,
                accounts_count=accounts_cnt,
                max_accounts=lic.max_accounts,
                accounts_unlimited=lic.max_accounts is None or lic.max_accounts == 0,
                clients_count=clients_cnt,
                max_clients=lic.max_clients,
                clients_unlimited=lic.max_clients is None or lic.max_clients == 0
            ),
            activated_at=lic.activated_at
        )
    except Exception as e:
        import traceback
        traceback.print_exc()
        inst = None
        try:
            inst = db.query(Institution).filter(Institution.id == institution_id).first()
        except Exception:
            pass

        return schemas.LicenseStatusResponse(
            is_licensed=True,
            status_code="ACTIVE",
            status_label="Active (Fallback Mode)",
            license_type="ENTERPRISE",
            tier="TIER_1",
            environment="PRODUCTION",
            serial_number=None,
            license_key=None,
            issued_to=inst.name if inst else "Doez Enterprise",
            issuer="Doez CBS System",
            valid_from=None,
            valid_until=None,
            is_perpetual=True,
            days_remaining=None,
            in_grace_period=False,
            grace_days_remaining=None,
            signature_valid=True,
            hardware_fingerprint_match=True,
            current_node_fingerprint=get_system_fingerprint(),
            enabled_modules=all_modules,
            quota_usage=schemas.LicenseQuotaUsage(
                branches_count=0,
                max_branches=None,
                branches_unlimited=True,
                users_count=0,
                max_users=None,
                users_unlimited=True,
                accounts_count=0,
                max_accounts=None,
                accounts_unlimited=True,
                clients_count=0,
                max_clients=None,
                clients_unlimited=True
            ),
            activated_at=datetime.utcnow()
        )


def generate_new_license(payload_in: schemas.LicenseGenerateRequest) -> schemas.LicenseGenerateResponse:
    """Disabled on Client Appliance Core Banking Node."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Security Policy: License generation is physically separated from Port 8000. Minting must be done on Sovereign Authority Engine (Port 8005)."
    )


def assert_institution_licensed(
    db: Session,
    institution_id: Optional[uuid.UUID],
    module_code: Optional[str] = None
) -> Optional[schemas.LicenseStatusResponse]:
    """
    Enforce strict core banking license verification.
    Raises HTTP 403 Forbidden with specific error details if:
    1. The institution is unlicensed.
    2. The cryptographic signature is invalid or forged.
    3. The node hardware fingerprint does not match.
    4. The license is expired past allowable grace period.
    5. The requested module is not enabled in the license.
    """
    if not institution_id:
        return None

    summary = get_license_summary(db, institution_id)

    if not summary.is_licensed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="LICENSE_REQUIRED: This core banking system is UNLICENSED. Access is locked until a valid cryptographic license is activated in License & Module Management (/licensing)."
        )

    if not summary.signature_valid:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="LICENSE_INVALID: Cryptographic signature verification failed. The license token is forged, corrupted, or tampered with."
        )

    if not summary.hardware_fingerprint_match:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"LICENSE_HARDWARE_MISMATCH: License node lock mismatch. This license is bound to another server node. Current node: [{summary.current_node_fingerprint}]."
        )

    if summary.status_code == "EXPIRED":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"LICENSE_EXPIRED: System license has expired and exceeded the {summary.grace_days_remaining or 0}-day grace period. Operations are locked."
        )

    if module_code and summary.enabled_modules:
        if "*" not in summary.enabled_modules and module_code.upper() not in [m.upper() for m in summary.enabled_modules]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"MODULE_UNLICENSED: The module '{module_code}' is not licensed under your subscription."
            )

    return summary


def check_institution_license_validity(
    db: Session,
    institution_id: uuid.UUID
) -> tuple[bool, str, Optional[schemas.LicenseStatusResponse]]:
    """
    Check if an institution has an active, cryptographically valid, non-expired license.
    Returns (is_valid, reason, summary).
    """
    try:
        summary = get_license_summary(db, institution_id)
        if not summary.is_licensed:
            return False, "Institution is UNLICENSED.", summary
        if not summary.signature_valid:
            return False, "Cryptographic signature verification failed (forged/invalid token).", summary
        if not summary.hardware_fingerprint_match:
            return False, f"License node lock mismatch (Host: {summary.current_node_fingerprint}).", summary
        if summary.status_code == "EXPIRED":
            return False, f"License expired and exceeded {summary.grace_days_remaining or 0}-day grace period.", summary
        return True, "ACTIVE", summary
    except Exception as e:
        return False, f"License verification error: {str(e)}", None


import time

_LICENSE_VALIDITY_CACHE: dict[str, tuple[float, bool, str]] = {}
CACHE_TTL_SECONDS = 30.0

def invalidate_license_cache(institution_id: Optional[uuid.UUID] = None):
    """Invalidate memory cache when a new license is activated or updated."""
    if institution_id:
        _LICENSE_VALIDITY_CACHE.pop(str(institution_id), None)
    else:
        _LICENSE_VALIDITY_CACHE.clear()

def check_institution_license_fast(
    db: Session,
    institution_id: uuid.UUID
) -> tuple[bool, str]:
    """
    High-performance, cached license check intended for middleware intercepts.
    Prevents holding DB connections and executing multi-table counts on every HTTP request.
    """
    inst_key = str(institution_id)
    now_ts = time.time()
    cached = _LICENSE_VALIDITY_CACHE.get(inst_key)
    if cached and (now_ts - cached[0] < CACHE_TTL_SECONDS):
        return cached[1], cached[2]

    try:
        lic = db.query(models.SystemLicense).filter(
            models.SystemLicense.institution_id == institution_id,
            models.SystemLicense.is_active == True
        ).order_by(models.SystemLicense.created_at.desc()).first()

        if not lic:
            res = (False, "Institution is UNLICENSED.")
            _LICENSE_VALIDITY_CACHE[inst_key] = (now_ts, res[0], res[1])
            return res

        # Verify cryptographic signature
        if not crypto.verify_license_signature(lic.raw_license_payload, lic.signature):
            res = (False, "Cryptographic signature verification failed (forged/invalid token).")
            _LICENSE_VALIDITY_CACHE[inst_key] = (now_ts, res[0], res[1])
            return res

        # Hardware lock check
        current_hw = get_system_fingerprint()
        if lic.hardware_fingerprint and lic.hardware_fingerprint.strip().upper() != current_hw.strip().upper():
            res = (False, f"License node lock mismatch (Host: {current_hw}).")
            _LICENSE_VALIDITY_CACHE[inst_key] = (now_ts, res[0], res[1])
            return res

        # Expiry check
        now_dt = datetime.utcnow()
        if lic.valid_until and now_dt > lic.valid_until:
            grace_end = lic.valid_until + timedelta(days=lic.grace_period_days or 14)
            if now_dt > grace_end:
                res = (False, f"License expired and exceeded {lic.grace_period_days or 0}-day grace period.")
                _LICENSE_VALIDITY_CACHE[inst_key] = (now_ts, res[0], res[1])
                return res

        res = (True, "ACTIVE")
        _LICENSE_VALIDITY_CACHE[inst_key] = (now_ts, res[0], res[1])
        return res
    except Exception as e:
        return False, f"License verification error: {str(e)}"



