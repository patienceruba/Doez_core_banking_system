from __future__ import annotations

import uuid
from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth.core import get_current_user
from app.cheques import schemas, services
from app.database import get_db

router = APIRouter(prefix="/cheques", tags=["Cheques"])


@router.get("/summary", response_model=schemas.ChequeSummaryOut)
def get_summary(
    institution_id: Optional[uuid.UUID] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    inst_id = institution_id or getattr(current_user, "institution_id", None)
    return services.get_cheque_summary(db, institution_id=inst_id)


@router.get("/requests", response_model=List[schemas.ChequeBookRequestOut])
def list_requests(
    account_id: Optional[uuid.UUID] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.list_cheque_requests(
        db,
        institution_id=getattr(current_user, "institution_id", None),
        account_id=account_id,
        status_filter=status,
    )


@router.post("/requests", response_model=schemas.ChequeBookRequestOut)
def create_request(
    payload: schemas.ChequeBookRequestCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.request_cheque_book(db, payload, user_id=getattr(current_user, "id", None))


@router.get("/books", response_model=List[schemas.ChequeBookOut])
def list_books(
    account_id: Optional[uuid.UUID] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.list_cheque_books(
        db,
        institution_id=getattr(current_user, "institution_id", None),
        account_id=account_id,
        status_filter=status,
    )


@router.post("/books/register", response_model=schemas.ChequeBookOut)
def register_book(
    payload: schemas.ChequeBookRegister,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.register_cheque_book(db, payload, user_id=getattr(current_user, "id", None))


@router.post("/books/{book_id}/issue", response_model=schemas.ChequeBookOut)
def issue_registered_book(
    book_id: uuid.UUID,
    payload: Optional[schemas.ChequeBookIssue] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.issue_registered_cheque_book(
        db,
        book_id=book_id,
        payload=payload,
        user_id=getattr(current_user, "id", None),
    )


@router.post("/books", response_model=schemas.ChequeBookOut)
def create_book(
    payload: schemas.ChequeBookCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.issue_cheque_book(db, payload, user_id=getattr(current_user, "id", None))


@router.get("/reports", response_model=schemas.ChequeReportOut)
def get_reports(
    account_id: Optional[uuid.UUID] = None,
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.get_cheque_reports(
        db,
        institution_id=getattr(current_user, "institution_id", None),
        account_id=account_id,
        from_date=from_date,
        to_date=to_date,
        leaf_status=status,
    )


@router.get("/books/{book_id}/leaves", response_model=List[schemas.ChequeLeafOut])
def list_book_leaves(
    book_id: uuid.UUID,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.list_cheque_leaves(db, book_id=book_id, status_filter=status)


@router.get("/leaves", response_model=List[schemas.ChequeLeafOut])
def list_leaves(
    account_id: Optional[uuid.UUID] = None,
    status: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = Query(default=200, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.list_cheque_leaves(
        db,
        account_id=account_id,
        status_filter=status,
        search=search,
        limit=limit,
    )


@router.get("/leaves/validate", response_model=schemas.ChequeLeafOut)
def validate_cheque_leaf(
    cheque_leaf_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    leaf_number: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.validate_cheque_leaf(
        db,
        cheque_leaf_id=cheque_leaf_id,
        account_id=account_id,
        leaf_number=leaf_number,
    )


@router.post("/leaves/encash", response_model=schemas.ChequeLeafOut)
def encash_cheque_leaf(
    payload: schemas.ChequeLeafEncash,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.encash_cheque_leaf(db, payload, user_id=getattr(current_user, "id", None))


@router.post("/leaves/present", response_model=schemas.ChequeLeafOut)
def present_cheque_leaf(
    payload: schemas.ChequeLeafPresent,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.present_cheque(db, payload, user_id=getattr(current_user, "id", None))


@router.post("/leaves/{leaf_id}/clear", response_model=schemas.ChequeLeafOut)
def clear_cheque_leaf(
    leaf_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.clear_cheque(db, leaf_id, user_id=getattr(current_user, "id", None))


@router.post("/leaves/{leaf_id}/bounce", response_model=schemas.ChequeLeafOut)
def bounce_cheque_leaf(
    leaf_id: uuid.UUID,
    payload: schemas.ChequeLeafBounce,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.bounce_cheque(db, leaf_id, payload, user_id=getattr(current_user, "id", None))


@router.get("/stop-payments", response_model=List[schemas.ChequeStopPaymentOut])
def list_stops(
    account_id: Optional[uuid.UUID] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.list_stop_payments(db, account_id=account_id, status_filter=status)


@router.post("/stop-payments", response_model=schemas.ChequeStopPaymentOut)
def create_stop(
    payload: schemas.ChequeStopPaymentCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.create_stop_payment(db, payload, user_id=getattr(current_user, "id", None))


@router.post("/stop-payments/{stop_id}/release", response_model=schemas.ChequeStopPaymentOut)
def release_stop(
    stop_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.release_stop_payment(db, stop_id)
