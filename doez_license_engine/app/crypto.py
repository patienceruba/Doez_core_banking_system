import json
import base64
import hashlib
import hmac
import platform
import socket
import uuid
from datetime import datetime
from typing import Dict, Any, Tuple, Optional

from app.config import settings


def get_hardware_fingerprint() -> str:
    """Generate a stable hardware fingerprint for node binding."""
    try:
        node_name = platform.node() or socket.gethostname() or "unknown-node"
        system_type = platform.system() or "linux"
        machine_arch = platform.machine() or "x86_64"
        raw_mac = hex(uuid.getnode())

        raw_id = f"{node_name}|{system_type}|{machine_arch}|{raw_mac}"
        return hashlib.sha256(raw_id.encode("utf-8")).hexdigest()[:32].upper()
    except Exception:
        return "GENERIC-NODE-FINGERPRINT-0000"


def _canonical_payload(payload: Dict[str, Any]) -> str:
    """Serialize JSON payload into a deterministic canonical string for signature generation."""
    clean_dict = {k: v for k, v in payload.items() if k != "signature"}
    return json.dumps(clean_dict, sort_keys=True, separators=(",", ":"), default=str)


from app import ed25519


def sign_license_payload(payload: Dict[str, Any], secret_key: Optional[str] = None) -> str:
    """Generate Ed25519 asymmetric signature using Sovereign Root Private Key."""
    canonical_bytes = _canonical_payload(payload).encode("utf-8")
    return ed25519.ed25519_sign_payload(canonical_bytes)


def verify_license_signature(payload: Dict[str, Any], signature: str, secret_key: Optional[str] = None) -> bool:
    """Verify Ed25519 asymmetric signature against canonical payload claims."""
    if not signature:
        return False
    canonical_bytes = _canonical_payload(payload).encode("utf-8")
    # Primary: Asymmetric Ed25519
    if ed25519.ed25519_verify_payload(canonical_bytes, signature):
        return True
    # Legacy fallback: HMAC-SHA256 for backwards compatibility with v1 licenses
    key = (secret_key or settings.LICENSE_AUTHORITY_SECRET_SALT).encode("utf-8")
    sig_bytes = hmac.new(key, canonical_bytes, hashlib.sha256).digest()
    expected_hmac = base64.urlsafe_b64encode(sig_bytes).decode("utf-8").rstrip("=")
    return hmac.compare_digest(signature, expected_hmac)


def encode_license_token(payload: Dict[str, Any], signature: str) -> str:
    """Encode license payload and signature into an armored base64 license token (.lic format)."""
    bundle = {
        "header": {
            "alg": "Ed25519",
            "typ": "DOEZ-CBS-LIC",
            "version": "2.0",
            "authority": "Doez Sovereign KMS"
        },
        "payload": payload,
        "signature": signature
    }
    raw_json = json.dumps(bundle, separators=(",", ":"), default=str)
    return base64.b64encode(raw_json.encode("utf-8")).decode("utf-8")


def decode_license_bundle(token_str: str) -> Dict[str, Any]:
    """Decode an armored .lic base64 token and extract complete bundle including header, payload, and signature."""
    try:
        cleaned = token_str.strip()
        decoded_json = base64.b64decode(cleaned).decode("utf-8")
        return json.loads(decoded_json)
    except Exception as e:
        raise ValueError(f"Invalid license package format: {str(e)}")


def decode_license_token(token_str: str) -> Tuple[Dict[str, Any], str]:
    """Decode an armored .lic base64 token and extract payload and signature."""
    bundle = decode_license_bundle(token_str)
    return bundle.get("payload", {}), bundle.get("signature", "")


def generate_signed_license(
    institution_id: str,
    institution_name: str,
    license_key: str,
    serial_number: str,
    license_type: str = "ENTERPRISE",
    tier: str = "TIER_1",
    environment: str = "PRODUCTION",
    valid_from: Optional[datetime] = None,
    valid_until: Optional[datetime] = None,
    grace_period_days: int = 14,
    max_branches: Optional[int] = None,
    max_users: Optional[int] = None,
    max_accounts: Optional[int] = None,
    max_clients: Optional[int] = None,
    enabled_modules: Optional[list] = None,
    hardware_fingerprint: Optional[str] = None,
    issuer: str = "Doez Technologies Ltd - Core Banking Licensing Authority"
) -> Tuple[Dict[str, Any], str, str]:
    """Master generator creating a complete verifiable license payload, signature, and armored token."""
    all_standard_modules = [
        "TELLER", "CLIENTS", "ACCOUNTS", "DEPOSITS", "LOANS", "PAYMENTS",
        "CHEQUES", "ATM",
        "GL", "EOD", "REPORTS", "RECONCILIATION", "PROVISIONING", "USERS",
        "PERMISSIONS", "BRANCHES", "LOOKUPS", "DOCUMENTS", "NOTIFICATIONS",
        "FACE_AUTH", "FOREX", "SECURITY", "INTEGRATION"
    ]

    modules = enabled_modules if enabled_modules is not None else all_standard_modules

    payload = {
        "license_key": license_key,
        "serial_number": serial_number,
        "institution_id": institution_id,
        "institution_name": institution_name,
        "issued_to": institution_name,
        "issuer": issuer,
        "license_type": license_type,
        "tier": tier,
        "environment": environment,
        "valid_from": (valid_from or datetime.utcnow()).isoformat(),
        "valid_until": valid_until.isoformat() if valid_until else None,
        "grace_period_days": grace_period_days,
        "max_branches": max_branches,
        "max_users": max_users,
        "max_accounts": max_accounts,
        "max_clients": max_clients,
        "enabled_modules": modules,
        "hardware_fingerprint": hardware_fingerprint,
        "issued_at": datetime.utcnow().isoformat(),
    }

    sig = sign_license_payload(payload)
    token = encode_license_token(payload, sig)
    return payload, sig, token
