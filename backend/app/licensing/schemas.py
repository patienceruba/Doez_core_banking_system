import uuid
from datetime import datetime
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field


class LicenseActivationRequest(BaseModel):
    institution_id: uuid.UUID
    license_token: str = Field(..., description="Armored Base64 .lic license token or payload string")


class LicenseValidationRequest(BaseModel):
    license_token: str = Field(..., description="License token to validate")


class LicenseGenerateRequest(BaseModel):
    institution_id: Optional[Any] = None
    institution_name: str
    license_key: Optional[str] = None
    serial_number: Optional[str] = None
    license_type: str = "ENTERPRISE"  # TRIAL, STANDARD, ENTERPRISE, PERPETUAL
    tier: str = "TIER_1"
    environment: str = "PRODUCTION"
    valid_from: Optional[datetime] = None
    valid_until: Optional[datetime] = None
    grace_period_days: int = 14
    max_branches: Optional[int] = None
    max_users: Optional[int] = None
    max_accounts: Optional[int] = None
    max_clients: Optional[int] = None
    enabled_modules: Optional[List[str]] = None
    hardware_fingerprint: Optional[str] = None


class LicenseQuotaUsage(BaseModel):
    branches_count: int
    max_branches: Optional[int]
    branches_unlimited: bool

    users_count: int
    max_users: Optional[int]
    users_unlimited: bool

    accounts_count: int
    max_accounts: Optional[int]
    accounts_unlimited: bool

    clients_count: int
    max_clients: Optional[int]
    clients_unlimited: bool


class LicenseStatusResponse(BaseModel):
    is_licensed: bool
    status_code: str  # ACTIVE, EXPIRED, GRACE_PERIOD, INVALID, UNLICENSED, REVOKED
    status_label: str
    license_type: str
    tier: str
    environment: str
    serial_number: Optional[str]
    license_key: Optional[str]
    issued_to: Optional[str]
    issuer: Optional[str]
    valid_from: Optional[datetime]
    valid_until: Optional[datetime]
    is_perpetual: bool
    days_remaining: Optional[int]
    in_grace_period: bool
    grace_days_remaining: Optional[int]
    signature_valid: bool
    hardware_fingerprint_match: bool
    current_node_fingerprint: str
    enabled_modules: List[str]
    quota_usage: LicenseQuotaUsage
    activated_at: Optional[datetime]


class LicenseGenerateResponse(BaseModel):
    license_key: str
    serial_number: str
    license_token: str
    payload: Dict[str, Any]
    signature: str
