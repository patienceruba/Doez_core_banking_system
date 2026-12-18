"""
Documents Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field, ConfigDict


# ─────────────────────────── Document Type ──────────────────────────────

class DocumentTypeCreate(BaseModel):
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    category_code: Optional[str] = None
    requires_expiry: bool = False
    max_size_mb: Optional[int] = Field(None, gt=0)
    allowed_mime_types: Optional[str] = None     # comma-separated
    is_active: bool = True

class DocumentTypeUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    category_code: Optional[str] = None
    requires_expiry: Optional[bool] = None
    max_size_mb: Optional[int] = Field(None, gt=0)
    allowed_mime_types: Optional[str] = None
    is_active: Optional[bool] = None

class DocumentTypeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    name: str
    description: Optional[str]
    category_code: Optional[str]
    requires_expiry: bool
    max_size_mb: Optional[int]
    allowed_mime_types: Optional[str]
    is_active: bool
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Document ───────────────────────────────────

class DocumentCreate(BaseModel):
    institution_id: uuid.UUID
    document_type_id: uuid.UUID
    document_number: Optional[str] = None
    title: str = Field(..., max_length=255)
    description: Optional[str] = None
    issue_date: Optional[datetime] = None
    expiry_date: Optional[datetime] = None
    issuing_authority: Optional[str] = None
    issuing_country: Optional[str] = Field(None, max_length=5)
    file_name: Optional[str] = None
    file_size_bytes: Optional[int] = None
    mime_type: Optional[str] = None
    storage_backend: Optional[str] = None
    storage_path: Optional[str] = None
    checksum_sha256: Optional[str] = Field(None, max_length=64)
    created_by: Optional[uuid.UUID] = None

class DocumentUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    issue_date: Optional[datetime] = None
    expiry_date: Optional[datetime] = None
    issuing_authority: Optional[str] = None
    issuing_country: Optional[str] = Field(None, max_length=5)
    status_code: Optional[str] = None
    document_number: Optional[str] = None

class DocumentVerifyRequest(BaseModel):
    verified_by: uuid.UUID
    rejection_reason: Optional[str] = None   # if None → approved; if set → rejected

class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    institution_id: uuid.UUID
    document_type_id: uuid.UUID
    document_number: Optional[str]
    title: str
    description: Optional[str]
    issue_date: Optional[datetime]
    expiry_date: Optional[datetime]
    issuing_authority: Optional[str]
    issuing_country: Optional[str]
    file_name: Optional[str]
    file_size_bytes: Optional[int]
    mime_type: Optional[str]
    storage_backend: Optional[str]
    storage_path: Optional[str]
    checksum_sha256: Optional[str]
    status_code: str
    is_verified: bool
    verified_by: Optional[uuid.UUID]
    verified_at: Optional[datetime]
    rejection_reason: Optional[str]
    current_version: int
    created_by: Optional[uuid.UUID]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Document Version ───────────────────────────

class DocumentVersionCreate(BaseModel):
    document_id: uuid.UUID
    change_summary: Optional[str] = None
    file_name: Optional[str] = None
    file_size_bytes: Optional[int] = None
    mime_type: Optional[str] = None
    storage_backend: Optional[str] = None
    storage_path: Optional[str] = None
    checksum_sha256: Optional[str] = Field(None, max_length=64)
    uploaded_by: Optional[uuid.UUID] = None

class DocumentVersionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_id: uuid.UUID
    version_number: int
    change_summary: Optional[str]
    file_name: Optional[str]
    file_size_bytes: Optional[int]
    mime_type: Optional[str]
    storage_backend: Optional[str]
    storage_path: Optional[str]
    checksum_sha256: Optional[str]
    uploaded_by: Optional[uuid.UUID]
    created_at: Optional[datetime]


# ─────────────────────────── Document Link ──────────────────────────────

class DocumentLinkCreate(BaseModel):
    document_id: uuid.UUID
    entity_type: str = Field(..., description="e.g. CLIENT, LOAN, ACCOUNT, COLLATERAL")
    entity_id: uuid.UUID
    link_type: Optional[str] = None
    is_primary: bool = False
    notes: Optional[str] = None
    created_by: Optional[uuid.UUID] = None

class DocumentLinkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_id: uuid.UUID
    entity_type: str
    entity_id: uuid.UUID
    link_type: Optional[str]
    is_primary: bool
    notes: Optional[str]
    created_by: Optional[uuid.UUID]
    created_at: Optional[datetime]
