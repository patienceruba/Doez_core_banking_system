from uuid import UUID
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from app.auth.core import get_current_active_user, require_permission
from sqlalchemy.orm import Session
from app.database import get_db
from app.client.schemas import (
    ClientResponse, ClientDetailResponse, ClientCreate, ClientUpdate,
    ClientAddressResponse, ClientAddressCreate,
    ClientContactResponse, ClientContactCreate,
    ClientIdentificationResponse, ClientIdentificationCreate,
    ClientNextOfKinResponse, ClientNextOfKinCreate,
    ClientEmploymentResponse, ClientEmploymentCreate,
    ClientConsentResponse, ClientConsentCreate,
    ClientNoteResponse, ClientNoteCreate,
    ClientDocumentResponse, ClientDocumentCreate,
    ClientMediaResponse, ClientMediaUpdate
)
from app.client.services import ClientService

router = APIRouter(prefix="/clients", tags=["Client Module"], dependencies=[Depends(get_current_active_user)])

# --- Client Onboarding & Search ---
@router.post("", response_model=ClientResponse, status_code=status.HTTP_201_CREATED, summary="Onboard a new client")
def create_client(
    client_in: ClientCreate,
    current_user=Depends(require_permission("CLIENT_CLIENT_CREATE", "CLIENT_INDIVIDUAL_CREATE", "CLIENT_CORPORATE_CREATE")),
    db: Session = Depends(get_db)
):
    return ClientService.create_client(db, client_in)


@router.get("", response_model=List[ClientResponse], summary="Search and filter clients")
def list_clients(
    institution_id: UUID = Query(..., description="Institution ID"),
    branch_id: Optional[UUID] = Query(None, description="Filter by Branch ID"),
    q: Optional[str] = Query(None, description="Search by name, number, ID, phone, email"),
    status: Optional[str] = Query(None, description="Filter by client status"),
    kyc_status: Optional[str] = Query(None, description="Filter by KYC status"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=2000),
    current_user=Depends(require_permission("CLIENT_CLIENT_VIEW", "CLIENT_KYC_VIEW", "CLIENT_INDIVIDUAL_VIEW", "CLIENT_CORPORATE_VIEW")),
    db: Session = Depends(get_db)
):
    return ClientService.list_clients(
        db,
        institution_id=institution_id,
        branch_id=branch_id,
        query_str=q,
        status_code=status,
        kyc_status_code=kyc_status,
        skip=skip,
        limit=limit
    )


@router.get("/{client_id}", response_model=ClientDetailResponse, summary="Get full client profile with sub-resources")
def get_client(
    client_id: UUID,
    current_user=Depends(require_permission("CLIENT_CLIENT_VIEW", "CLIENT_KYC_VIEW", "CLIENT_INDIVIDUAL_VIEW", "CLIENT_CORPORATE_VIEW")),
    db: Session = Depends(get_db)
):
    return ClientService.get_client(db, client_id)


@router.patch("/{client_id}", response_model=ClientResponse, summary="Update client details")
def update_client(
    client_id: UUID,
    client_in: ClientUpdate,
    current_user=Depends(require_permission("CLIENT_CLIENT_UPDATE", "CLIENT_INDIVIDUAL_UPDATE", "CLIENT_CORPORATE_UPDATE")),
    db: Session = Depends(get_db)
):
    return ClientService.update_client(db, client_id, client_in)


@router.patch("/{client_id}/kyc-status", response_model=ClientResponse, summary="Update client KYC status")
def update_kyc_status(
    client_id: UUID,
    kyc_status: str = Query(..., description="PENDING, VERIFIED, REJECTED, EXPIRED"),
    current_user=Depends(require_permission("CLIENT_KYC_UPDATE", "CLIENT_KYC_APPROVE")),
    db: Session = Depends(get_db)
):
    return ClientService.update_kyc_status(db, client_id, kyc_status)


@router.post("/{client_id}/approve", response_model=ClientResponse, summary="Review & Approve new client onboarding")
def approve_client(
    client_id: UUID,
    notes: Optional[str] = Query(None, description="Approval comments / audit notes"),
    current_user=Depends(require_permission("CLIENT_CLIENT_APPROVE", "CLIENT_KYC_APPROVE")),
    db: Session = Depends(get_db)
):
    return ClientService.approve_client(db, client_id, user_id=current_user.id, notes=notes)


@router.post("/{client_id}/reject", response_model=ClientResponse, summary="Review & Reject client onboarding")
def reject_client(
    client_id: UUID,
    reason: str = Query("Client registration rejected by supervisor", description="Rejection reason"),
    current_user=Depends(require_permission("CLIENT_CLIENT_REJECT", "CLIENT_KYC_REJECT", "CLIENT_CLIENT_APPROVE")),
    db: Session = Depends(get_db)
):
    return ClientService.reject_client(db, client_id, user_id=current_user.id, reason=reason)


# --- Sub-resources: Addresses ---
@router.post("/{client_id}/addresses", response_model=ClientAddressResponse, status_code=status.HTTP_201_CREATED, summary="Add client address")
def add_address(client_id: UUID, addr_in: ClientAddressCreate, db: Session = Depends(get_db)):
    return ClientService.add_address(db, client_id, addr_in)


# --- Sub-resources: Contacts ---
@router.post("/{client_id}/contacts", response_model=ClientContactResponse, status_code=status.HTTP_201_CREATED, summary="Add client contact")
def add_contact(client_id: UUID, contact_in: ClientContactCreate, db: Session = Depends(get_db)):
    return ClientService.add_contact(db, client_id, contact_in)


# --- Sub-resources: Identifications ---
@router.post("/{client_id}/identifications", response_model=ClientIdentificationResponse, status_code=status.HTTP_201_CREATED, summary="Add client ID document")
def add_identification(client_id: UUID, id_in: ClientIdentificationCreate, db: Session = Depends(get_db)):
    return ClientService.add_identification(db, client_id, id_in)


@router.patch("/identifications/{ident_id}/verify", response_model=ClientIdentificationResponse, summary="Verify client identification document")
def verify_identification(ident_id: UUID, db: Session = Depends(get_db)):
    return ClientService.verify_identification(db, ident_id)


# --- Sub-resources: Next of Kin ---
@router.post("/{client_id}/next-of-kin", response_model=ClientNextOfKinResponse, status_code=status.HTTP_201_CREATED, summary="Add next of kin")
def add_next_of_kin(client_id: UUID, nok_in: ClientNextOfKinCreate, db: Session = Depends(get_db)):
    return ClientService.add_next_of_kin(db, client_id, nok_in)


# --- Sub-resources: Employment ---
@router.post("/{client_id}/employment", response_model=ClientEmploymentResponse, status_code=status.HTTP_201_CREATED, summary="Add employment record")
def add_employment(client_id: UUID, emp_in: ClientEmploymentCreate, db: Session = Depends(get_db)):
    return ClientService.add_employment(db, client_id, emp_in)


# --- Sub-resources: Consents ---
@router.post("/{client_id}/consents", response_model=ClientConsentResponse, status_code=status.HTTP_201_CREATED, summary="Record client consent")
def record_consent(client_id: UUID, consent_in: ClientConsentCreate, db: Session = Depends(get_db)):
    return ClientService.record_consent(db, client_id, consent_in)


# --- Sub-resources: Notes ---
@router.post("/{client_id}/notes", response_model=ClientNoteResponse, status_code=status.HTTP_201_CREATED, summary="Add operational note to client")
def add_note(client_id: UUID, note_in: ClientNoteCreate, db: Session = Depends(get_db)):
    return ClientService.add_note(db, client_id, note_in)


# --- Media & Files Endpoints (Persisted on Backend Server Disk & DB) ---
@router.get("/{client_id}/media", response_model=ClientMediaResponse, summary="Get client media (photo, signature, KYC documents)")
def get_client_media(client_id: UUID, db: Session = Depends(get_db)):
    return ClientService.get_client_media(db, client_id)


@router.post("/{client_id}/media", response_model=ClientMediaResponse, summary="Save or update client media (photo, signature, logo)")
def update_client_media(client_id: UUID, payload: ClientMediaUpdate, db: Session = Depends(get_db)):
    return ClientService.update_client_media(db, client_id, payload)


@router.delete("/{client_id}/photo", response_model=ClientMediaResponse, summary="Delete client photo / logo")
def delete_photo(client_id: UUID, db: Session = Depends(get_db)):
    return ClientService.delete_photo(db, client_id)


@router.delete("/{client_id}/signature", response_model=ClientMediaResponse, summary="Delete client specimen signature")
def delete_signature(client_id: UUID, db: Session = Depends(get_db)):
    return ClientService.delete_signature(db, client_id)


# --- Document Scans & Attachments ---
@router.get("/{client_id}/documents", response_model=List[ClientDocumentResponse], summary="List all KYC document scans for client")
def list_client_documents(client_id: UUID, db: Session = Depends(get_db)):
    return ClientService.list_client_documents(db, client_id)


@router.post("/{client_id}/documents", response_model=ClientDocumentResponse, status_code=status.HTTP_201_CREATED, summary="Upload and attach KYC document scan")
def upload_client_document(
    client_id: UUID,
    doc_in: ClientDocumentCreate,
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    return ClientService.upload_client_document(db, client_id, doc_in, user_id=current_user.id)


@router.patch("/{client_id}/documents/{doc_id}/verify", response_model=ClientDocumentResponse, summary="Verify an attached KYC document")
def verify_client_document(
    client_id: UUID,
    doc_id: UUID,
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    return ClientService.verify_client_document(db, client_id, doc_id, user_id=current_user.id)


@router.delete("/{client_id}/documents/{doc_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete an attached document")
def delete_client_document(client_id: UUID, doc_id: UUID, db: Session = Depends(get_db)):
    ClientService.delete_client_document(db, client_id, doc_id)

