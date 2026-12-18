from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Header, HTTPException, status, Depends

from app import schemas, services, crypto
from app.config import settings

router = APIRouter(prefix="/api/v1/license", tags=["License Authority Engine"])


def verify_authority_access(
    x_license_authority_key: Optional[str] = Header(None, alias="X-License-Authority-Key"),
    authorization: Optional[str] = Header(None)
):
    """
    Security Barrier: Ensure caller possesses valid Master Authority Secret Key.
    Accepts 'X-License-Authority-Key' or 'Authorization: Bearer <key>'.
    """
    provided_key = x_license_authority_key
    if not provided_key and authorization:
        parts = authorization.split(" ")
        if len(parts) == 2 and parts[0].lower() == "bearer":
            provided_key = parts[1]

    expected = settings.LICENSE_AUTHORITY_API_KEY.strip() if settings.LICENSE_AUTHORITY_API_KEY else "DOEZ-LIC-AUTHORITY-MASTER-2026"
    if not provided_key or provided_key.strip() != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized Authority Access: Invalid or missing Master License Authority Key."
        )
    return True


@router.get("/health", response_model=schemas.EngineHealthResponse, tags=["Health & Status"])
def get_engine_health():
    """Report real-time health, isolated port binding, and cryptographic engine status."""
    return schemas.EngineHealthResponse(
        service="DOEZ CBS License Generation Authority Engine",
        status="ONLINE",
        port=settings.LICENSE_ENGINE_PORT,
        security_boundary="ISOLATED_PORT_8005",
        signing_algorithm="Ed25519 (Asymmetric Root Signature)",
        authority_ready=True,
        timestamp=datetime.utcnow().isoformat(),
        cbs_core_port=settings.CBS_PORT,
        version=settings.VERSION
    )


@router.get("/presets", response_model=schemas.LicensePresetsResponse, tags=["Presets"])
def get_presets():
    """Retrieve official banking tier presets with regulatory quotas and module bundles."""
    return schemas.LicensePresetsResponse(presets=services.get_standard_presets())


@router.get("/fingerprint", tags=["Machine Binding"])
def get_node_fingerprint():
    """Retrieve host hardware fingerprint."""
    return {
        "hardware_fingerprint": crypto.get_hardware_fingerprint(),
        "algorithm": "SHA-256 Node Signature"
    }


@router.post("/generate", response_model=schemas.LicenseGenerateResponse, tags=["Sovereign Minting"])
def generate_license(
    req: schemas.LicenseGenerateRequest,
    _auth: bool = Depends(verify_authority_access)
):
    """
    Sovereign License Generator Endpoint (Port 8005).
    Issues a cryptographically signed HMAC-SHA256 armored license package (.lic).
    """
    return services.issue_license(req)


@router.post("/verify", response_model=schemas.LicenseVerifyResponse, tags=["Cryptographic Auditing"])
def verify_license(
    req: schemas.LicenseVerifyRequest,
    _auth: bool = Depends(verify_authority_access)
):
    """
    Independent Cryptographic Audit Endpoint.
    Decodes and cryptographically inspects any token payload against master authority keys.
    """
    return services.audit_license(req.license_token)
