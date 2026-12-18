import uuid
from datetime import datetime, timedelta
from typing import Dict, Any, Optional, List
from fastapi import HTTPException, status

from app import crypto, schemas
from app.config import settings


def get_standard_presets() -> List[schemas.LicensePresetItem]:
    """Retrieve banking tier presets for quick license issuing."""
    now = datetime.utcnow()
    one_year_later = (now + timedelta(days=365)).isoformat()
    thirty_days_later = (now + timedelta(days=30)).isoformat()

    return [
        schemas.LicensePresetItem(
            id="ENTERPRISE_TIER1",
            name="Commercial Bank (Tier 1 Full Suite)",
            license_type="ENTERPRISE",
            tier="TIER_1",
            environment="PRODUCTION",
            valid_until=one_year_later,
            is_perpetual=False,
            grace_period_days=30,
            max_branches=50,
            max_users=500,
            max_accounts=250000,
            max_clients=100000,
            description="Full core banking suite for commercial banks with multi-branch high availability."
        ),
        schemas.LicensePresetItem(
            id="SACCO_TIER2",
            name="SACCO / Microfinance Institution (Tier 2)",
            license_type="ENTERPRISE",
            tier="TIER_2",
            environment="PRODUCTION",
            valid_until=one_year_later,
            is_perpetual=False,
            grace_period_days=21,
            max_branches=15,
            max_users=60,
            max_accounts=50000,
            max_clients=25000,
            description="Optimized suite for SACCOs, credit unions, and microfinance banking institutions."
        ),
        schemas.LicensePresetItem(
            id="TRIAL_30",
            name="30-Day Evaluation & Pilot",
            license_type="TRIAL",
            tier="TIER_1",
            environment="PILOT",
            valid_until=thirty_days_later,
            is_perpetual=False,
            grace_period_days=7,
            max_branches=3,
            max_users=15,
            max_accounts=5000,
            max_clients=2000,
            description="Short-term evaluation license for proof-of-concept testing and regulatory validation."
        ),
        schemas.LicensePresetItem(
            id="PERPETUAL",
            name="Perpetual Lifetime Enterprise License",
            license_type="PERPETUAL",
            tier="TIER_1",
            environment="PRODUCTION",
            valid_until=None,
            is_perpetual=True,
            grace_period_days=60,
            max_branches=None,
            max_users=None,
            max_accounts=None,
            max_clients=None,
            description="Unrestricted perpetual lifetime license for self-hosted appliances without annual expiry constraints."
        ),
    ]


def issue_license(req: schemas.LicenseGenerateRequest) -> schemas.LicenseGenerateResponse:
    """Issue a new cryptographically signed license."""
    inst_id_str = str(req.institution_id) if req.institution_id else str(uuid.uuid4())
    lic_key = req.license_key or f"DOEZ-{req.license_type.upper()[:4]}-{uuid.uuid4().hex[:8].upper()}-{uuid.uuid4().hex[:8].upper()}"
    serial = req.serial_number or f"SN-{datetime.utcnow().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"

    payload, sig, token = crypto.generate_signed_license(
        institution_id=inst_id_str,
        institution_name=req.institution_name,
        license_key=lic_key,
        serial_number=serial,
        license_type=req.license_type,
        tier=req.tier,
        environment=req.environment,
        valid_from=req.valid_from,
        valid_until=req.valid_until,
        grace_period_days=req.grace_period_days,
        max_branches=req.max_branches,
        max_users=req.max_users,
        max_accounts=req.max_accounts,
        max_clients=req.max_clients,
        enabled_modules=req.enabled_modules,
        hardware_fingerprint=req.hardware_fingerprint
    )

    return schemas.LicenseGenerateResponse(
        license_key=lic_key,
        serial_number=serial,
        license_token=token,
        payload=payload,
        signature=sig
    )


def audit_license(token_str: str) -> schemas.LicenseVerifyResponse:
    """Audit and cryptographically verify an armored token string."""
    algorithm = "Ed25519"
    try:
        bundle = crypto.decode_license_bundle(token_str)
        payload = bundle.get("payload", {})
        signature = bundle.get("signature", "")
        header = bundle.get("header", {})
        algorithm = header.get("alg", "Ed25519" if len(signature) >= 80 else "HMAC-SHA256")
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Malformed license token package: {str(e)}"
        )

    sig_valid = crypto.verify_license_signature(payload, signature)
    now = datetime.utcnow()
    valid_until_str = payload.get("valid_until")
    is_expired = False
    days_left = None

    if valid_until_str:
        try:
            valid_until = datetime.fromisoformat(valid_until_str)
            if now > valid_until:
                is_expired = True
            else:
                days_left = (valid_until - now).days
        except Exception:
            pass

    return schemas.LicenseVerifyResponse(
        valid=sig_valid,
        is_expired=is_expired,
        days_remaining=days_left,
        signature=signature,
        payload=payload,
        algorithm=algorithm
    )
