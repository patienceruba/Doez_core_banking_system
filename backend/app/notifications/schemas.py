"""
Notifications Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, ConfigDict


# ─────────────────────────── Notification Channel ───────────────────────

class NotificationChannelCreate(BaseModel):
    channel_code: str = Field(..., description="NOTIFICATION_CHANNEL lookup code")
    code: str = Field(..., max_length=30)
    name: str = Field(..., max_length=100)
    description: Optional[str] = None
    is_instant: bool = True
    supports_attachments: bool = False
    supports_html: bool = False
    max_length: Optional[int] = Field(None, gt=0)
    provider: Optional[str] = None
    provider_config: Optional[Dict[str, Any]] = None
    is_active: bool = True

class NotificationChannelUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    is_instant: Optional[bool] = None
    supports_attachments: Optional[bool] = None
    supports_html: Optional[bool] = None
    max_length: Optional[int] = Field(None, gt=0)
    provider: Optional[str] = None
    provider_config: Optional[Dict[str, Any]] = None
    is_active: Optional[bool] = None

class NotificationChannelOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    channel_code: str
    code: str
    name: str
    description: Optional[str]
    is_instant: bool
    supports_attachments: bool
    supports_html: bool
    max_length: Optional[int]
    provider: Optional[str]
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Notification Template ──────────────────────

class NotificationTemplateCreate(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    channel_id: uuid.UUID
    category_code: str = "TRANSACTIONAL"
    language_code: str = "EN"
    subject_template: Optional[str] = None
    body_template: str
    priority_code: str = "NORMAL"
    variables: Optional[List[str]] = None
    is_active: bool = True
    created_by: Optional[uuid.UUID] = None

class NotificationTemplateUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    subject_template: Optional[str] = None
    body_template: Optional[str] = None
    priority_code: Optional[str] = None
    variables: Optional[List[str]] = None
    is_active: Optional[bool] = None

class NotificationTemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    institution_id: Optional[uuid.UUID]
    code: str
    name: str
    description: Optional[str]
    channel_id: uuid.UUID
    category_code: str
    language_code: str
    subject_template: Optional[str]
    body_template: str
    priority_code: str
    variables: Optional[List[str]]
    is_active: bool
    version: int
    created_by: Optional[uuid.UUID]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Notification ───────────────────────────────

class NotificationCreate(BaseModel):
    institution_id: uuid.UUID
    template_id: Optional[uuid.UUID] = None
    channel_id: uuid.UUID
    recipient_type_code: str = "USER"
    user_id: Optional[uuid.UUID] = None
    department_id: Optional[uuid.UUID] = None
    client_id: Optional[uuid.UUID] = None
    destination: str = Field(..., description="Email/phone/device token/webhook URL")
    subject: Optional[str] = None
    body: str
    variables: Optional[Dict[str, Any]] = None
    entity_type: Optional[str] = None
    entity_id: Optional[uuid.UUID] = None
    activity_type: Optional[str] = None
    required_permission: Optional[str] = None
    action_url: Optional[str] = None
    category_code: str = "TRANSACTIONAL"
    priority_code: str = "NORMAL"
    scheduled_for: Optional[datetime] = None
    expires_at: Optional[datetime] = None
    max_attempts: int = Field(3, ge=1)
    created_by: Optional[uuid.UUID] = None

class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    institution_id: uuid.UUID
    template_id: Optional[uuid.UUID]
    channel_id: uuid.UUID
    recipient_type_code: str
    user_id: Optional[uuid.UUID]
    department_id: Optional[uuid.UUID] = None
    client_id: Optional[uuid.UUID]
    destination: str
    subject: Optional[str]
    body: str
    entity_type: Optional[str]
    entity_id: Optional[uuid.UUID]
    activity_type: Optional[str] = None
    required_permission: Optional[str] = None
    action_url: Optional[str] = None
    category_code: str
    priority_code: str
    status_code: str
    scheduled_for: Optional[datetime]
    expires_at: Optional[datetime]
    attempt_count: int
    max_attempts: int
    last_attempt_at: Optional[datetime]
    next_attempt_at: Optional[datetime]
    sent_at: Optional[datetime]
    delivered_at: Optional[datetime]
    read_at: Optional[datetime]
    failed_at: Optional[datetime]
    failure_reason: Optional[str]
    provider_reference: Optional[str]
    created_by: Optional[uuid.UUID]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]

class NotificationStatusUpdate(BaseModel):
    status_code: str
    failure_reason: Optional[str] = None
    provider_reference: Optional[str] = None


# ─────────────────────────── Notification Log ───────────────────────────

class NotificationLogCreate(BaseModel):
    notification_id: uuid.UUID
    channel_id: Optional[uuid.UUID] = None
    attempt_number: int = Field(..., ge=1)
    status_code: str
    provider: Optional[str] = None
    provider_reference: Optional[str] = None
    request_payload: Optional[Dict[str, Any]] = None
    response_payload: Optional[Dict[str, Any]] = None
    error_code: Optional[str] = None
    error_message: Optional[str] = None
    completed_at: Optional[datetime] = None
    duration_ms: Optional[int] = Field(None, ge=0)
    cost_amount: Optional[Decimal] = Field(None, ge=0)
    cost_currency: Optional[str] = None

class NotificationLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    notification_id: uuid.UUID
    channel_id: Optional[uuid.UUID]
    attempt_number: int
    status_code: str
    provider: Optional[str]
    provider_reference: Optional[str]
    error_code: Optional[str]
    error_message: Optional[str]
    attempted_at: datetime
    completed_at: Optional[datetime]
    duration_ms: Optional[int]
    cost_amount: Optional[Decimal]
    cost_currency: Optional[str]
    created_at: Optional[datetime]
