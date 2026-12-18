"""
Security Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, ConfigDict


# ─────────────────────────── Password History ───────────────────────────

class PasswordChangeRequest(BaseModel):
    """Payload for changing a user's password."""
    new_password_hash: str = Field(..., description="Bcrypt/argon2 hash of the new password")
    change_reason_code: str = Field("USER_INITIATED", description="PASSWORD_CHANGE_REASON code")
    changed_from_ip: Optional[str] = None
    changed_from_agent: Optional[str] = None

class PasswordHistoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    change_reason_code: str
    changed_at: datetime
    changed_by: Optional[uuid.UUID] = None
    changed_by_username: Optional[str] = None
    changed_from_ip: Optional[str] = None
    changed_from_agent: Optional[str] = None
    is_current: bool
    created_at: Optional[datetime] = None


# ─────────────────────────── User Sessions ──────────────────────────────

class SessionCreate(BaseModel):
    user_id: uuid.UUID
    session_token: str
    refresh_token: Optional[str] = None
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    device_type_code: Optional[str] = None
    device_fingerprint: Optional[str] = None
    institution_id: Optional[uuid.UUID] = None
    branch_id: Optional[uuid.UUID] = None
    ttl_minutes: int = Field(30, ge=1, description="Session lifetime in minutes")

class SessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    session_token: str
    refresh_token: Optional[str]
    ip_address: Optional[str]
    user_agent: Optional[str]
    device_type_code: Optional[str]
    institution_id: Optional[uuid.UUID]
    branch_id: Optional[uuid.UUID]
    created_at: datetime
    last_activity_at: datetime
    expires_at: datetime
    ended_at: Optional[datetime]
    status_code: str
    end_reason: Optional[str]
    is_mfa_verified: bool
    mfa_verified_at: Optional[datetime]

class SessionEndRequest(BaseModel):
    reason: str = Field("LOGOUT", description="End reason: LOGOUT, TIMEOUT, ADMIN_KILL, etc.")
    ended_by: Optional[uuid.UUID] = None

class SessionRevokeAllRequest(BaseModel):
    reason: str = Field("ADMIN_KILL")
    revoked_by: Optional[uuid.UUID] = None


# ─────────────────────────── Two-Factor Auth ────────────────────────────

class TwoFactorEnrollRequest(BaseModel):
    user_id: uuid.UUID
    method_code: str = Field(..., description="TWO_FACTOR_METHOD code, e.g. TOTP, SMS, EMAIL")
    secret: Optional[str] = None
    destination: Optional[str] = None
    is_primary: bool = False

class TwoFactorVerifyRequest(BaseModel):
    user_id: uuid.UUID
    method_code: str
    otp_code: str = Field(..., description="OTP or TOTP code to verify")

class TwoFactorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    method_code: str
    status_code: str
    destination: Optional[str]
    enrolled_at: Optional[datetime]
    enabled_at: Optional[datetime]
    disabled_at: Optional[datetime]
    last_used_at: Optional[datetime]
    use_count: int
    is_primary: bool
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Security Events ────────────────────────────

class SecurityEventCreate(BaseModel):
    user_id: Optional[uuid.UUID] = None
    username_attempted: Optional[str] = None
    event_type_code: str
    severity_code: str = "INFO"
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    session_id: Optional[uuid.UUID] = None
    details: Optional[Dict[str, Any]] = None
    description: Optional[str] = None
    country_code: Optional[str] = None
    city: Optional[str] = None

class SecurityEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: Optional[uuid.UUID]
    username_attempted: Optional[str]
    event_type_code: str
    severity_code: str
    ip_address: Optional[str]
    session_id: Optional[uuid.UUID]
    details: Optional[Dict[str, Any]]
    description: Optional[str]
    country_code: Optional[str]
    city: Optional[str]
    occurred_at: datetime


# ─────────────────────────── Access Logs ────────────────────────────────

class AccessLogCreate(BaseModel):
    user_id: Optional[uuid.UUID] = None
    session_id: Optional[uuid.UUID] = None
    method_code: Optional[str] = None
    endpoint: Optional[str] = None
    action_code: str
    resource: str
    resource_id: Optional[uuid.UUID] = None
    institution_id: Optional[uuid.UUID] = None
    is_successful: bool = True
    http_status_code: Optional[int] = None
    error_message: Optional[str] = None
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    duration_ms: Optional[int] = None
    old_value: Optional[Dict[str, Any]] = None
    new_value: Optional[Dict[str, Any]] = None

class AccessLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: Optional[uuid.UUID] = None
    session_id: Optional[uuid.UUID] = None
    method_code: Optional[str] = None
    endpoint: Optional[str] = None
    action_code: str
    resource: str
    resource_id: Optional[uuid.UUID] = None
    institution_id: Optional[uuid.UUID] = None
    is_successful: bool
    http_status_code: Optional[int] = None
    error_message: Optional[str] = None
    ip_address: Optional[str] = None
    accessed_at: datetime
    duration_ms: Optional[int] = None
