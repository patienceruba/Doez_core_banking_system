"""
Documents Module — Business Logic / Service Layer
Handles: document type management, document lifecycle (upload → verify/reject),
         version history, and polymorphic entity linking.
"""
from __future__ import annotations
from datetime import datetime
from typing import List, Optional
import uuid

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.documents.models import (
    DocumentType, Document, DocumentVersion, DocumentLink,
)
from app.documents.schemas import (
    DocumentTypeCreate, DocumentTypeUpdate,
    DocumentCreate, DocumentUpdate, DocumentVerifyRequest,
    DocumentVersionCreate,
    DocumentLinkCreate,
)


# ══════════════════════════════════════════════════════════════
#  Document Types
# ══════════════════════════════════════════════════════════════

def create_document_type(db: Session, payload: DocumentTypeCreate) -> DocumentType:
    if db.query(DocumentType).filter(DocumentType.code == payload.code).first():
        raise HTTPException(status_code=409, detail=f"Document type code '{payload.code}' already exists")
    dt = DocumentType(**payload.model_dump())
    db.add(dt)
    db.commit()
    db.refresh(dt)
    return dt


def list_document_types(db: Session, active_only: bool = False) -> List[DocumentType]:
    q = db.query(DocumentType)
    if active_only:
        q = q.filter(DocumentType.is_active == True)
    return q.order_by(DocumentType.name).all()


def get_document_type(db: Session, type_id: uuid.UUID) -> DocumentType:
    dt = db.query(DocumentType).filter(DocumentType.id == type_id).first()
    if not dt:
        raise HTTPException(status_code=404, detail="Document type not found")
    return dt


def get_document_type_by_code(db: Session, code: str) -> DocumentType:
    dt = db.query(DocumentType).filter(DocumentType.code == code).first()
    if not dt:
        raise HTTPException(status_code=404, detail=f"Document type '{code}' not found")
    return dt


def update_document_type(db: Session, type_id: uuid.UUID, payload: DocumentTypeUpdate) -> DocumentType:
    dt = get_document_type(db, type_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(dt, field, val)
    db.commit()
    db.refresh(dt)
    return dt


# ══════════════════════════════════════════════════════════════
#  Documents
# ══════════════════════════════════════════════════════════════

def create_document(db: Session, payload: DocumentCreate) -> Document:
    # Validate document type exists
    get_document_type(db, payload.document_type_id)

    doc = Document(
        institution_id=payload.institution_id,
        document_type_id=payload.document_type_id,
        document_number=payload.document_number,
        title=payload.title,
        description=payload.description,
        issue_date=payload.issue_date,
        expiry_date=payload.expiry_date,
        issuing_authority=payload.issuing_authority,
        issuing_country=payload.issuing_country,
        file_name=payload.file_name,
        file_size_bytes=payload.file_size_bytes,
        mime_type=payload.mime_type,
        storage_backend=payload.storage_backend,
        storage_path=payload.storage_path,
        checksum_sha256=payload.checksum_sha256,
        status_code="ACTIVE",
        current_version=1,
        created_by=payload.created_by,
    )
    db.add(doc)
    db.flush()  # get doc.id before creating version

    # Auto-create version 1
    if payload.storage_path:
        v1 = DocumentVersion(
            document_id=doc.id,
            version_number=1,
            change_summary="Initial upload",
            file_name=payload.file_name,
            file_size_bytes=payload.file_size_bytes,
            mime_type=payload.mime_type,
            storage_backend=payload.storage_backend,
            storage_path=payload.storage_path,
            checksum_sha256=payload.checksum_sha256,
            uploaded_by=payload.created_by,
        )
        db.add(v1)

    db.commit()
    db.refresh(doc)
    return doc


def get_document(db: Session, document_id: uuid.UUID) -> Document:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return doc


def list_documents(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    document_type_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    is_verified: Optional[bool] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[Document]:
    q = db.query(Document)
    if institution_id:
        q = q.filter(Document.institution_id == institution_id)
    if document_type_id:
        q = q.filter(Document.document_type_id == document_type_id)
    if status_code:
        q = q.filter(Document.status_code == status_code)
    if is_verified is not None:
        q = q.filter(Document.is_verified == is_verified)
    return q.order_by(Document.created_at.desc()).offset(offset).limit(limit).all()


def update_document(db: Session, document_id: uuid.UUID, payload: DocumentUpdate) -> Document:
    doc = get_document(db, document_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(doc, field, val)
    db.commit()
    db.refresh(doc)
    return doc


def verify_document(
    db: Session,
    document_id: uuid.UUID,
    payload: DocumentVerifyRequest,
) -> Document:
    doc = get_document(db, document_id)
    if payload.rejection_reason:
        doc.is_verified = False
        doc.status_code = "REJECTED"
        doc.rejection_reason = payload.rejection_reason
        doc.verified_by = payload.verified_by
        doc.verified_at = datetime.utcnow()
    else:
        doc.is_verified = True
        doc.status_code = "ACTIVE"
        doc.rejection_reason = None
        doc.verified_by = payload.verified_by
        doc.verified_at = datetime.utcnow()
    db.commit()
    db.refresh(doc)
    return doc


def revoke_document(db: Session, document_id: uuid.UUID) -> Document:
    doc = get_document(db, document_id)
    doc.status_code = "REVOKED"
    db.commit()
    db.refresh(doc)
    return doc


# ══════════════════════════════════════════════════════════════
#  Document Versions
# ══════════════════════════════════════════════════════════════

def add_version(db: Session, payload: DocumentVersionCreate) -> DocumentVersion:
    doc = get_document(db, payload.document_id)

    next_version = doc.current_version + 1
    v = DocumentVersion(
        document_id=doc.id,
        version_number=next_version,
        change_summary=payload.change_summary,
        file_name=payload.file_name,
        file_size_bytes=payload.file_size_bytes,
        mime_type=payload.mime_type,
        storage_backend=payload.storage_backend,
        storage_path=payload.storage_path,
        checksum_sha256=payload.checksum_sha256,
        uploaded_by=payload.uploaded_by,
    )
    db.add(v)

    # Update parent's current storage info
    doc.current_version = next_version
    if payload.storage_path:
        doc.storage_path = payload.storage_path
        doc.file_name = payload.file_name
        doc.file_size_bytes = payload.file_size_bytes
        doc.mime_type = payload.mime_type
        doc.storage_backend = payload.storage_backend
        doc.checksum_sha256 = payload.checksum_sha256
    # Reset verification on new version upload
    doc.is_verified = False
    doc.verified_by = None
    doc.verified_at = None
    doc.rejection_reason = None

    db.commit()
    db.refresh(v)
    return v


def list_versions(db: Session, document_id: uuid.UUID) -> List[DocumentVersion]:
    return (
        db.query(DocumentVersion)
        .filter(DocumentVersion.document_id == document_id)
        .order_by(DocumentVersion.version_number)
        .all()
    )


# ══════════════════════════════════════════════════════════════
#  Document Links (polymorphic entity associations)
# ══════════════════════════════════════════════════════════════

def link_document(db: Session, payload: DocumentLinkCreate) -> DocumentLink:
    # Guard against duplicate link
    existing = (
        db.query(DocumentLink)
        .filter(
            DocumentLink.document_id == payload.document_id,
            DocumentLink.entity_type == payload.entity_type,
            DocumentLink.entity_id == payload.entity_id,
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail="Document already linked to this entity")

    # If is_primary, demote other primary links for same entity
    if payload.is_primary:
        db.query(DocumentLink).filter(
            DocumentLink.entity_type == payload.entity_type,
            DocumentLink.entity_id == payload.entity_id,
            DocumentLink.is_primary == True,
        ).update({"is_primary": False})

    link = DocumentLink(**payload.model_dump())
    db.add(link)
    db.commit()
    db.refresh(link)
    return link


def get_links_for_entity(
    db: Session,
    entity_type: str,
    entity_id: uuid.UUID,
) -> List[DocumentLink]:
    return (
        db.query(DocumentLink)
        .filter(
            DocumentLink.entity_type == entity_type,
            DocumentLink.entity_id == entity_id,
        )
        .order_by(DocumentLink.is_primary.desc(), DocumentLink.created_at)
        .all()
    )


def get_links_for_document(db: Session, document_id: uuid.UUID) -> List[DocumentLink]:
    return (
        db.query(DocumentLink)
        .filter(DocumentLink.document_id == document_id)
        .all()
    )


def unlink_document(db: Session, link_id: uuid.UUID) -> None:
    link = db.query(DocumentLink).filter(DocumentLink.id == link_id).first()
    if not link:
        raise HTTPException(status_code=404, detail="Document link not found")
    db.delete(link)
    db.commit()
