import json
import base64
import hashlib
import hmac
import platform
import socket
import uuid
from datetime import datetime
from typing import Dict, Any, Tuple, Optional

# Secret Authority Master Salt / Cryptographic Seed
MASTER_LICENSE_SALT = "DOEZ-CBS-REGULATORY-CRYPTOGRAPHIC-LICENSE-SALT-v1"


def get_hardware_fingerprint() -> str:
    """Generate a unique, stable hardware / node fingerprint for on-premise server locking."""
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
    """Serialize JSON payload into a deterministic canonical string for signature verification."""
    clean_dict = {k: v for k, v in payload.items() if k != "signature"}
    return json.dumps(clean_dict, sort_keys=True, separators=(",", ":"), default=str)


from app.licensing import ed25519


def sign_license_payload(payload: Dict[str, Any], secret_key: Optional[str] = None) -> str:
    """Disabled on Client Appliance Core Banking Node."""
    raise RuntimeError(
        "Security Barrier: License signing is disabled on Core Banking System (Port 8000). "
        "Cryptographic licenses can only be minted by the isolated Sovereign Authority Engine on Port 8005."
    )


def verify_license_signature(payload: Dict[str, Any], signature: str, secret_key: Optional[str] = None) -> bool:
    """
    Verify that the cryptographic signature is authentic.
    Primary: Verifies asymmetric Ed25519 signature against Sovereign Public Key.
    Fallback: Verifies legacy HMAC-SHA256 for backwards compatibility with v1 licenses.
    """
    if not signature:
        return False
    canonical_bytes = _canonical_payload(payload).encode("utf-8")
    # Primary: Asymmetric Ed25519 Public Key Verification
    if ed25519.ed25519_verify_payload(canonical_bytes, signature):
        return True

    # Legacy fallback: HMAC-SHA256 for backward compatibility with v1 licenses
    key = (secret_key or MASTER_LICENSE_SALT).encode("utf-8")
    sig_bytes = hmac.new(key, canonical_bytes, hashlib.sha256).digest()
    expected_hmac = base64.urlsafe_b64encode(sig_bytes).decode("utf-8").rstrip("=")
    return hmac.compare_digest(signature, expected_hmac)


def encode_license_token(payload: Dict[str, Any], signature: str) -> str:
    """Encode license payload and signature into an armored base64 license token (.lic format)."""
    bundle = {
        "header": {
            "alg": "Ed25519",
            "typ": "DOEZ-CBS-LIC",
            "version": "2.0"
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


def generate_signed_license(*args, **kwargs) -> Tuple[Dict[str, Any], str, str]:
    """Disabled on Client Appliance Core Banking Node."""
    raise RuntimeError(
        "Security Barrier: License generation is disabled on Core Banking System (Port 8000). "
        "Cryptographic licenses can only be minted by the isolated Sovereign Authority Engine on Port 8005."
    )
