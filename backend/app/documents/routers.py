"""
Documents Module â€” FastAPI Routers
Endpoints:
  /documents/types             â€” document type management
  /documents                   â€” document lifecycle
  /documents/{id}/versions     â€” version history
  /documents/{id}/verify       â€” approve / reject document
  /documents/links             â€” polymorphic entity linking
"""
from __future__ import annotations
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, Query, status
from app.auth.core import get_current_active_user
from sqlalchemy.orm import Session

from app.database import get_db
from app.documents import services
from app.documents.schemas import (
    DocumentTypeCreate, DocumentTypeUpdate, DocumentTypeOut,
    DocumentCreate, DocumentUpdate, DocumentOut, DocumentVerifyRequest,
    DocumentVersionCreate, DocumentVersionOut,
    DocumentLinkCreate, DocumentLinkOut,
)

router = APIRouter(prefix="/documents", tags=["Documents"], dependencies=[Depends(get_current_active_user)])


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Document Types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/types",
    response_model=DocumentTypeOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new document type",
)
def create_type(payload: DocumentTypeCreate, db: Session = Depends(get_db)):
    return services.create_document_type(db, payload)


@router.get(
    "/types",
    response_model=List[DocumentTypeOut],
    summary="List all document types",
)
def list_types(active_only: bool = Query(False), db: Session = Depends(get_db)):
    return services.list_document_types(db, active_only)


@router.get(
    "/types/{type_id}",
    response_model=DocumentTypeOut,
    summary="Get a document type by ID",
)
def get_type(type_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_document_type(db, type_id)


@router.patch(
    "/types/{type_id}",
    response_model=DocumentTypeOut,
    summary="Update a document type",
)
def update_type(
    type_id: uuid.UUID,
    payload: DocumentTypeUpdate,
    db: Session = Depends(get_db),
):
    return services.update_document_type(db, type_id, payload)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Documents â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "",
    response_model=DocumentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload / register a new document (auto-creates version 1)",
)
def create_document(payload: DocumentCreate, db: Session = Depends(get_db)):
    return services.create_document(db, payload)


@router.get(
    "",
    response_model=List[DocumentOut],
    summary="Query documents",
)
def list_documents(
    institution_id: Optional[uuid.UUID] = Query(None),
    document_type_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None, description="ACTIVE | EXPIRED | REVOKED | PENDING_REVIEW | REJECTED"),
    is_verified: Optional[bool] = Query(None),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return services.list_documents(
        db, institution_id, document_type_id, status_code, is_verified, limit, offset
    )


@router.get(
    "/{document_id}",
    response_model=DocumentOut,
    summary="Get a document by ID",
)
def get_document(document_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_document(db, document_id)


@router.patch(
    "/{document_id}",
    response_model=DocumentOut,
    summary="Update document metadata",
)
def update_document(
    document_id: uuid.UUID,
    payload: DocumentUpdate,
    db: Session = Depends(get_db),
):
    return services.update_document(db, document_id, payload)


@router.post(
    "/{document_id}/verify",
    response_model=DocumentOut,
    summary="Verify (approve) or reject a document",
)
def verify_document(
    document_id: uuid.UUID,
    payload: DocumentVerifyRequest,
    db: Session = Depends(get_db),
):
    """
    - If `rejection_reason` is **omitted** â†’ document is **approved**.
    - If `rejection_reason` is **provided** â†’ document is **rejected**.
    """
    return services.verify_document(db, document_id, payload)


@router.post(
    "/{document_id}/revoke",
    response_model=DocumentOut,
    summary="Revoke a document (marks as REVOKED)",
)
def revoke_document(document_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.revoke_document(db, document_id)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Versions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/{document_id}/versions",
    response_model=DocumentVersionOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a new version of an existing document",
)
def add_version(
    document_id: uuid.UUID,
    payload: DocumentVersionCreate,
    db: Session = Depends(get_db),
):
    payload.document_id = document_id
    return services.add_version(db, payload)


@router.get(
    "/{document_id}/versions",
    response_model=List[DocumentVersionOut],
    summary="List all versions for a document",
)
def list_versions(document_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.list_versions(db, document_id)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Document Links â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/links",
    response_model=DocumentLinkOut,
    status_code=status.HTTP_201_CREATED,
    summary="Link a document to an entity (CLIENT, LOAN, ACCOUNT, etc.)",
)
def link_document(payload: DocumentLinkCreate, db: Session = Depends(get_db)):
    return services.link_document(db, payload)


@router.get(
    "/links/entity",
    response_model=List[DocumentLinkOut],
    summary="Get all documents linked to a specific entity",
)
def links_for_entity(
    entity_type: str = Query(..., description="e.g. CLIENT, LOAN, ACCOUNT"),
    entity_id: uuid.UUID = Query(...),
    db: Session = Depends(get_db),
):
    return services.get_links_for_entity(db, entity_type, entity_id)


@router.get(
    "/{document_id}/links",
    response_model=List[DocumentLinkOut],
    summary="Get all entity links for a document",
)
def links_for_document(document_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_links_for_document(db, document_id)


@router.delete(
    "/links/{link_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a document-entity link",
)
def unlink_document(link_id: uuid.UUID, db: Session = Depends(get_db)):
    services.unlink_document(db, link_id)
