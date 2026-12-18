"""
Integration Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, ConfigDict


# ─────────────────────────── Integration Provider ───────────────────────

class IntegrationProviderCreate(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    code: str = Field(..., max_length=30)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    provider_type_code: str
    base_url: Optional[str] = None
    docs_url: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    country_code: Optional[str] = Field(None, max_length=5)
    is_active: bool = True
    created_by: Optional[uuid.UUID] = None

class IntegrationProviderUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    base_url: Optional[str] = None
    docs_url: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    is_active: Optional[bool] = None

class IntegrationProviderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: Optional[uuid.UUID]
    code: str
    name: str
    description: Optional[str]
    provider_type_code: str
    base_url: Optional[str]
    contact_email: Optional[str]
    country_code: Optional[str]
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Integration ────────────────────────────────

class IntegrationCreate(BaseModel):
    institution_id: uuid.UUID
    provider_id: uuid.UUID
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    direction: str = Field("OUTBOUND", pattern="^(INBOUND|OUTBOUND|BIDIRECTIONAL)$")
    base_url: Optional[str] = None
    timeout_seconds: int = Field(30, gt=0)
    retry_max_attempts: int = Field(3, ge=0)
    retry_backoff_seconds: int = Field(60, ge=0)
    rate_limit_per_minute: Optional[int] = Field(None, gt=0)
    config: Optional[Dict[str, Any]] = None
    created_by: Optional[uuid.UUID] = None

class IntegrationUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    base_url: Optional[str] = None
    timeout_seconds: Optional[int] = Field(None, gt=0)
    retry_max_attempts: Optional[int] = Field(None, ge=0)
    retry_backoff_seconds: Optional[int] = Field(None, ge=0)
    rate_limit_per_minute: Optional[int] = Field(None, gt=0)
    status_code: Optional[str] = None
    config: Optional[Dict[str, Any]] = None
    is_active: Optional[bool] = None

class IntegrationHealthUpdate(BaseModel):
    last_health_ok: bool
    last_error_message: Optional[str] = None

class IntegrationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    provider_id: uuid.UUID
    code: str
    name: str
    description: Optional[str]
    direction: str
    base_url: Optional[str]
    timeout_seconds: int
    retry_max_attempts: int
    retry_backoff_seconds: int
    rate_limit_per_minute: Optional[int]
    config: Optional[Dict[str, Any]] = None
    status_code: str
    last_health_check_at: Optional[datetime]
    last_health_ok: Optional[bool]
    last_error_message: Optional[str]
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Credentials ────────────────────────────────

class IntegrationCredentialCreate(BaseModel):
    integration_id: uuid.UUID
    credential_key: str = Field(..., max_length=100)
    credential_value: str
    credential_type_code: str = "API_KEY"
    is_encrypted: bool = True
    valid_from: Optional[datetime] = None
    expires_at: Optional[datetime] = None

class IntegrationCredentialOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    integration_id: uuid.UUID
    credential_key: str
    credential_type_code: str
    credential_value_masked: Optional[str] = None
    is_encrypted: bool
    is_active: bool
    valid_from: Optional[datetime]
    expires_at: Optional[datetime]
    last_rotated_at: Optional[datetime]
    created_at: Optional[datetime]


# ─────────────────────────── Integration Logs ───────────────────────────

class IntegrationLogCreate(BaseModel):
    integration_id: uuid.UUID
    correlation_id: Optional[str] = None
    request_id: Optional[str] = None
    method_code: Optional[str] = None
    endpoint: Optional[str] = None
    request_payload: Optional[Dict[str, Any]] = None
    response_payload: Optional[Dict[str, Any]] = None
    http_status_code: Optional[int] = None
    duration_ms: Optional[int] = None
    status_code: str = "SUCCESS"
    error_code: Optional[str] = None
    error_message: Optional[str] = None
    attempt_number: int = 1
    is_retry: bool = False
    entity_type: Optional[str] = None
    entity_id: Optional[uuid.UUID] = None
    transaction_id: Optional[uuid.UUID] = None

class IntegrationLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    integration_id: uuid.UUID
    correlation_id: Optional[str]
    request_id: Optional[str]
    method_code: Optional[str]
    endpoint: Optional[str]
    http_status_code: Optional[int]
    duration_ms: Optional[int]
    status_code: str
    error_code: Optional[str]
    error_message: Optional[str]
    attempt_number: int
    is_retry: bool
    entity_type: Optional[str]
    entity_id: Optional[uuid.UUID]
    transaction_id: Optional[uuid.UUID]
    logged_at: datetime


# ─────────────────────────── Webhooks ───────────────────────────────────

class WebhookCreate(BaseModel):
    institution_id: uuid.UUID
    integration_id: Optional[uuid.UUID] = None
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    url: str = Field(..., max_length=500)
    method_code: str = "POST"
    event_type_code: str
    events: List[str] = Field(default_factory=list)
    secret: Optional[str] = None
    custom_headers: Optional[Dict[str, str]] = None
    max_attempts: int = Field(5, gt=0)
    timeout_seconds: int = Field(15, gt=0)
    rate_limit_per_minute: Optional[int] = Field(None, gt=0)
    auto_disable_after: int = Field(20, ge=0)
    created_by: Optional[uuid.UUID] = None

class WebhookUpdate(BaseModel):
    url: Optional[str] = None
    events: Optional[List[str]] = None
    secret: Optional[str] = None
    custom_headers: Optional[Dict[str, str]] = None
    max_attempts: Optional[int] = Field(None, gt=0)
    timeout_seconds: Optional[int] = Field(None, gt=0)
    status_code: Optional[str] = None

class WebhookOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    integration_id: Optional[uuid.UUID]
    code: str
    name: str
    url: str
    method_code: str
    event_type_code: str
    events: Optional[List[str]]
    max_attempts: int
    timeout_seconds: int
    status_code: str
    last_triggered_at: Optional[datetime]
    last_success_at: Optional[datetime]
    last_failure_at: Optional[datetime]
    consecutive_failures: int
    auto_disable_after: int
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Integration Transactions ───────────────────

class IntegrationTransactionCreate(BaseModel):
    integration_id: uuid.UUID
    transaction_id: Optional[uuid.UUID] = None
    external_reference: Optional[str] = None
    direction: str = Field("OUTBOUND", pattern="^(INBOUND|OUTBOUND)$")
    payload: Optional[Dict[str, Any]] = None

class IntegrationTransactionUpdate(BaseModel):
    status_code: str
    error_message: Optional[str] = None
    completed_at: Optional[datetime] = None
    external_reference: Optional[str] = None

class IntegrationTransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    integration_id: uuid.UUID
    transaction_id: Optional[uuid.UUID]
    external_reference: Optional[str]
    direction: str
    status_code: str
    error_message: Optional[str]
    attempt_count: int
    last_attempt_at: Optional[datetime]
    completed_at: Optional[datetime]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── API Clients ────────────────────────────────

class ApiClientCreate(BaseModel):
    institution_id: uuid.UUID
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    api_key: str = Field(..., max_length=100)
    api_secret_hash: str
    scopes: List[str] = Field(default_factory=list)
    allowed_ips: Optional[List[str]] = None
    rate_limit_per_minute: Optional[int] = Field(None, gt=0)
    expires_at: Optional[datetime] = None
    callback_url: Optional[str] = None
    created_by: Optional[uuid.UUID] = None

class ApiClientUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    scopes: Optional[List[str]] = None
    allowed_ips: Optional[List[str]] = None
    rate_limit_per_minute: Optional[int] = Field(None, gt=0)
    expires_at: Optional[datetime] = None
    callback_url: Optional[str] = None
    status_code: Optional[str] = None
    is_active: Optional[bool] = None

class ApiClientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    code: str
    name: str
    description: Optional[str]
    api_key: str
    # api_secret_hash excluded
    scopes: Optional[List[str]]
    allowed_ips: Optional[List[str]]
    rate_limit_per_minute: Optional[int]
    status_code: str
    last_used_at: Optional[datetime]
    last_used_ip: Optional[str]
    expires_at: Optional[datetime]
    callback_url: Optional[str]
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── API Logs ───────────────────────────────────

class ApiLogCreate(BaseModel):
    api_client_id: uuid.UUID
    request_id: Optional[str] = None
    correlation_id: Optional[str] = None
    method_code: Optional[str] = None
    endpoint: str
    query_string: Optional[str] = None
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    status_code: int = Field(..., ge=100, le=599)
    response_size_bytes: Optional[int] = None
    response_at: Optional[datetime] = None
    duration_ms: Optional[int] = None
    status_log_code: str = "SUCCESS"
    error_code: Optional[str] = None
    error_message: Optional[str] = None
    request_payload: Optional[Dict[str, Any]] = None
    response_payload: Optional[Dict[str, Any]] = None

class ApiLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    api_client_id: uuid.UUID
    request_id: Optional[str]
    correlation_id: Optional[str]
    method_code: Optional[str]
    endpoint: str
    ip_address: Optional[str]
    status_code: int
    response_size_bytes: Optional[int]
    requested_at: datetime
    duration_ms: Optional[int]
    status_log_code: str
    error_code: Optional[str]
    error_message: Optional[str]
