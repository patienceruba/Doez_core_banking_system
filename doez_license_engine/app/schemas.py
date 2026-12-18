import uuid
from datetime import datetime
from typing import List, Optional, Dict, Any, Union
from enum import Enum
from pydantic import BaseModel, Field

class LicenseTypes(str, Enum):
    TRIAL = "TRIAL"
    STANDARD = "STANDARD"
    ENTERPRISE = "ENTERPRISE"
    PERPETUAL = "PERPETUAL"
    EVALUATION = "EVALUATION"


class TierTypes(str, Enum):
    TIER_1 = "TIER_1"
    TIER_2 = "TIER_2"
    TIER_3 = "TIER_3"
    TIER_4 = "TIER_4"


class EnvironmentTypes(str, Enum):
    PRODUCTION = "PRODUCTION"
    UAT = "UAT"
    PILOT = "PILOT"
    DEVELOPMENT = "DEVELOPMENT"

class LicenseGenerateRequest(BaseModel):
    institution_id: Optional[Union[uuid.UUID, str]] = None
    institution_name: str
    license_key: Optional[str] = None
    serial_number: Optional[str] = None
    license_type: LicenseTypes = LicenseTypes.ENTERPRISE
    tier: TierTypes = TierTypes.TIER_1
    environment: EnvironmentTypes = EnvironmentTypes.PRODUCTION
    valid_from: Optional[datetime] = None
    valid_until: Optional[datetime] = None
    grace_period_days: int = 14
    max_branches: Optional[int] = None
    max_users: Optional[int] = None
    max_accounts: Optional[int] = None
    max_clients: Optional[int] = None
    enabled_modules: Optional[List[str]] = None
    hardware_fingerprint: Optional[str] = None


class LicenseGenerateResponse(BaseModel):
    license_key: str
    serial_number: str
    license_token: str
    payload: Dict[str, Any]
    signature: str


class LicenseVerifyRequest(BaseModel):
    license_token: str = Field(..., description="Armored Base64 .lic license token")


class LicenseVerifyResponse(BaseModel):
    valid: bool
    is_expired: bool
    days_remaining: Optional[int] = None
    signature: str
    payload: Dict[str, Any]
    algorithm: str = "HMAC-SHA256"


class LicensePresetItem(BaseModel):
    id: str
    name: str
    license_type: str
    tier: str
    environment: str
    valid_until: Optional[str] = None
    is_perpetual: bool
    grace_period_days: int
    max_branches: Optional[int] = None
    max_users: Optional[int] = None
    max_accounts: Optional[int] = None
    max_clients: Optional[int] = None
    description: str


class LicensePresetsResponse(BaseModel):
    presets: List[LicensePresetItem]


class EngineHealthResponse(BaseModel):
    service: str
    status: str
    port: int
    security_boundary: str
    signing_algorithm: str
    authority_ready: bool
    timestamp: str
    cbs_core_port: int
    version: str
