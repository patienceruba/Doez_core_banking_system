from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional
from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.account.models import Account, AccountBalance
from app.cheques import models, schemas
from app.database import CrossServiceSessionLocal


def _get_account(cross_db: Session, account_id: uuid.UUID) -> Account:
    acc = cross_db.query(Account).filter(Account.id == account_id).first()
    if not acc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")
    return acc


def _recompute_book_usage(db: Session, book_id: uuid.UUID) -> None:
    book = db.query(models.ChequeBook).filter(models.ChequeBook.id == book_id).first()
    if not book:
        return
    used = (
        db.query(models.ChequeLeaf)
        .filter(
            models.ChequeLeaf.cheque_book_id == book_id,
            models.ChequeLeaf.status.in_(["PRESENTED", "CLEARED", "BOUNCED", "STOPPED", "CANCELLED"]),
        )
        .count()
    )
    book.leaves_used = used
    if used >= book.total_leaves and book.status == "ACTIVE":
        book.status = "EXHAUSTED"


def get_cheque_summary(db: Session, institution_id: Optional[uuid.UUID] = None) -> schemas.ChequeSummaryOut:
    req_q = db.query(models.ChequeBookRequest)
    book_q = db.query(models.ChequeBook)
    leaf_q = db.query(models.ChequeLeaf)
    if institution_id:
        req_q = req_q.filter(models.ChequeBookRequest.institution_id == institution_id)
        book_q = book_q.filter(models.ChequeBook.institution_id == institution_id)
        leaf_q = leaf_q.filter(models.ChequeLeaf.institution_id == institution_id)

    cleared_sum = (
        leaf_q.filter(models.ChequeLeaf.status == "CLEARED")
        .with_entities(func.coalesce(func.sum(models.ChequeLeaf.amount), 0))
        .scalar()
    ) or Decimal("0")

    return schemas.ChequeSummaryOut(
        pending_requests=req_q.filter(models.ChequeBookRequest.status == "REQUESTED").count(),
        registered_books=book_q.filter(models.ChequeBook.status == "REGISTERED").count(),
        total_books=book_q.count(),
        active_books=book_q.filter(models.ChequeBook.status == "ACTIVE").count(),
        total_leaves=leaf_q.count(),
        unused_leaves=leaf_q.filter(models.ChequeLeaf.status == "UNUSED").count(),
        presented_leaves=leaf_q.filter(models.ChequeLeaf.status == "PRESENTED").count(),
        cleared_leaves=leaf_q.filter(models.ChequeLeaf.status == "CLEARED").count(),
        bounced_leaves=leaf_q.filter(models.ChequeLeaf.status == "BOUNCED").count(),
        stopped_leaves=leaf_q.filter(models.ChequeLeaf.status == "STOPPED").count(),
        total_cleared_amount=Decimal(str(cleared_sum)),
    )


def request_cheque_book(
    db: Session,
    payload: schemas.ChequeBookRequestCreate,
    user_id: Optional[uuid.UUID] = None,
) -> models.ChequeBookRequest:
    with CrossServiceSessionLocal() as cross_db:
        account = _get_account(cross_db, payload.account_id)
        institution_id = account.institution_id
        branch_id = payload.branch_id or account.branch_id
        account_number = account.account_number
        currency = getattr(account, "currency_code", None) or "RWF"

    req_number = f"CRQ-{datetime.utcnow().strftime('%y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    from app.fees.services import collect_service_fee_from_account
    fee_res = collect_service_fee_from_account(
        institution_id=institution_id,
        account_id=payload.account_id,
        category_code="CHEQUE_SERVICE",
        default_fee_code="CHEQUE_BOOK_REQUEST_FEE",
        reference=req_number,
        description=f"Cheque book request ({payload.requested_pages} pages)",
        user_id=user_id,
        waive_fee=payload.waive_fee,
        basis_amount=Decimal(str(payload.requested_pages)),
    )

    req = models.ChequeBookRequest(
        institution_id=institution_id,
        branch_id=branch_id,
        account_id=payload.account_id,
        account_number=account_number,
        currency=currency,
        request_number=req_number,
        requested_pages=payload.requested_pages,
        fee_amount=fee_res["fee_amount"],
        fee_waived=fee_res["waived"],
        status="REQUESTED",
        notes=payload.notes.strip() if payload.notes else None,
        requested_by=user_id,
        requested_at=datetime.utcnow(),
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    return req


def list_cheque_requests(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    status_filter: Optional[str] = None,
) -> List[models.ChequeBookRequest]:
    q = db.query(models.ChequeBookRequest)
    if institution_id:
        q = q.filter(models.ChequeBookRequest.institution_id == institution_id)
    if account_id:
        q = q.filter(models.ChequeBookRequest.account_id == account_id)
    if status_filter:
        q = q.filter(models.ChequeBookRequest.status == status_filter)
    return q.order_by(models.ChequeBookRequest.requested_at.desc()).all()


def register_cheque_book(
    db: Session,
    payload: schemas.ChequeBookRegister,
    user_id: Optional[uuid.UUID] = None,
) -> models.ChequeBook:
    if payload.end_leaf_number < payload.start_leaf_number:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="End cheque number (To) must be greater than or equal to Start cheque number (From)",
        )
    total_leaves = payload.end_leaf_number - payload.start_leaf_number + 1
    if total_leaves < 1 or total_leaves > 500:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cheque book range must be between 1 and 500 pages",
        )

    req_rec: Optional[models.ChequeBookRequest] = None
    if payload.request_id:
        req_rec = db.query(models.ChequeBookRequest).filter(models.ChequeBookRequest.id == payload.request_id).first()
        if not req_rec:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cheque book request not found")
        if req_rec.status != "REQUESTED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cheque request {req_rec.request_number} is already {req_rec.status}",
            )
        if total_leaves != req_rec.requested_pages:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Provided range ({payload.start_leaf_number} - {payload.end_leaf_number} = {total_leaves} pages) "
                    f"must match requested pages ({req_rec.requested_pages})"
                ),
            )
        account_id = req_rec.account_id
    elif payload.account_id:
        account_id = payload.account_id
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide either request_id or account_id",
        )

    with CrossServiceSessionLocal() as cross_db:
        account = _get_account(cross_db, account_id)
        institution_id = account.institution_id
        branch_id = payload.branch_id or (req_rec.branch_id if req_rec else None) or account.branch_id
        account_number = account.account_number
        currency = getattr(account, "currency_code", None) or "RWF"

    # Check overlapping leaf numbers on the same account
    overlap = (
        db.query(models.ChequeBook)
        .filter(
            models.ChequeBook.account_id == account_id,
            models.ChequeBook.status != "CANCELLED",
            models.ChequeBook.start_leaf_number <= payload.end_leaf_number,
            models.ChequeBook.end_leaf_number >= payload.start_leaf_number,
        )
        .first()
    )
    if overlap:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Cheque range {payload.start_leaf_number}-{payload.end_leaf_number} overlaps "
                f"with existing book {overlap.book_number} ({overlap.start_leaf_number}-{overlap.end_leaf_number})"
            ),
        )

    book_number = (
        payload.book_number.strip()
        if payload.book_number and payload.book_number.strip()
        else f"CHQ-{datetime.utcnow().strftime('%y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    )
    existing_book = db.query(models.ChequeBook).filter(models.ChequeBook.book_number == book_number).first()
    if existing_book:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cheque book number {book_number} already exists",
        )

    now = datetime.utcnow()
    book = models.ChequeBook(
        institution_id=institution_id,
        branch_id=branch_id,
        account_id=account_id,
        account_number=account_number,
        request_id=req_rec.id if req_rec else None,
        book_number=book_number,
        start_leaf_number=payload.start_leaf_number,
        end_leaf_number=payload.end_leaf_number,
        total_leaves=total_leaves,
        leaves_used=0,
        currency=currency,
        status="REGISTERED",
        registered_by=user_id,
        registered_at=now,
        issued_at=None,
    )
    db.add(book)
    db.flush()

    leaves = [
        models.ChequeLeaf(
            cheque_book_id=book.id,
            institution_id=institution_id,
            account_id=account_id,
            leaf_number=str(num),
            status="UNUSED",
            currency=currency,
        )
        for num in range(payload.start_leaf_number, payload.end_leaf_number + 1)
    ]
    db.add_all(leaves)

    if req_rec:
        req_rec.status = "REGISTERED"
        req_rec.registered_by = user_id
        req_rec.registered_at = now
        req_rec.cheque_book_id = book.id

    db.commit()
    db.refresh(book)
    return book


def issue_registered_cheque_book(
    db: Session,
    book_id: uuid.UUID,
    payload: Optional[schemas.ChequeBookIssue] = None,
    user_id: Optional[uuid.UUID] = None,
) -> models.ChequeBook:
    book = db.query(models.ChequeBook).filter(models.ChequeBook.id == book_id).first()
    if not book:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cheque book not found")
    if book.status != "REGISTERED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only REGISTERED cheque books can be issued (current status: {book.status})",
        )

    now = datetime.utcnow()
    book.status = "ACTIVE"
    book.issued_by = user_id
    book.issued_at = now
    if payload and payload.collected_by:
        book.collected_by = payload.collected_by.strip()

    if book.request_id:
        req_rec = db.query(models.ChequeBookRequest).filter(models.ChequeBookRequest.id == book.request_id).first()
        if req_rec:
            req_rec.status = "ISSUED"
            req_rec.issued_by = user_id
            req_rec.issued_at = now

    db.commit()
    db.refresh(book)
    return book


def issue_cheque_book(
    db: Session,
    payload: schemas.ChequeBookCreate,
    user_id: Optional[uuid.UUID] = None,
) -> models.ChequeBook:
    with CrossServiceSessionLocal() as cross_db:
        account = _get_account(cross_db, payload.account_id)
        institution_id = account.institution_id
        branch_id = payload.branch_id or account.branch_id
        account_number = account.account_number
        currency = getattr(account, "currency_code", None) or "RWF"

    if payload.start_leaf_number is not None:
        start_num = payload.start_leaf_number
    else:
        last_end = (
            db.query(func.max(models.ChequeBook.end_leaf_number))
            .filter(models.ChequeBook.account_id == payload.account_id)
            .scalar()
        )
        start_num = (last_end + 1) if last_end else 100001

    end_num = start_num + payload.total_leaves - 1
    book_number = f"CHQ-{datetime.utcnow().strftime('%y%m%d')}-{uuid.uuid4().hex[:6].upper()}"

    book = models.ChequeBook(
        institution_id=institution_id,
        branch_id=branch_id,
        account_id=payload.account_id,
        account_number=account_number,
        book_number=book_number,
        start_leaf_number=start_num,
        end_leaf_number=end_num,
        total_leaves=payload.total_leaves,
        leaves_used=0,
        currency=currency,
        status="ACTIVE",
        issued_by=user_id,
        issued_at=datetime.utcnow(),
    )
    db.add(book)
    db.flush()

    for num in range(start_num, end_num + 1):
        db.add(
            models.ChequeLeaf(
                cheque_book_id=book.id,
                institution_id=institution_id,
                account_id=payload.account_id,
                leaf_number=f"{num:06d}",
                status="UNUSED",
                currency=currency,
            )
        )

    db.commit()
    db.refresh(book)
    return book


def list_cheque_books(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    status_filter: Optional[str] = None,
) -> List[models.ChequeBook]:
    q = db.query(models.ChequeBook)
    if institution_id:
        q = q.filter(models.ChequeBook.institution_id == institution_id)
    if account_id:
        q = q.filter(models.ChequeBook.account_id == account_id)
    if status_filter:
        q = q.filter(models.ChequeBook.status == status_filter)
    return q.order_by(models.ChequeBook.created_at.desc()).all()


def list_cheque_leaves(
    db: Session,
    book_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 200,
) -> List[models.ChequeLeaf]:
    q = db.query(models.ChequeLeaf)
    if book_id:
        q = q.filter(models.ChequeLeaf.cheque_book_id == book_id)
    if account_id:
        q = q.filter(models.ChequeLeaf.account_id == account_id)
    if status_filter:
        q = q.filter(models.ChequeLeaf.status == status_filter)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(
            (models.ChequeLeaf.leaf_number.ilike(term))
            | (models.ChequeLeaf.payee_name.ilike(term))
            | (models.ChequeLeaf.reference_number.ilike(term))
        )
    return q.order_by(models.ChequeLeaf.leaf_number.asc()).limit(limit).all()


def _validate_leaf_for_use(
    db: Session,
    cheque_leaf_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    leaf_number: Optional[str] = None,
) -> models.ChequeLeaf:
    if cheque_leaf_id:
        leaf = db.query(models.ChequeLeaf).filter(models.ChequeLeaf.id == cheque_leaf_id).first()
    elif account_id and leaf_number:
        leaf = (
            db.query(models.ChequeLeaf)
            .filter(
                models.ChequeLeaf.account_id == account_id,
                models.ChequeLeaf.leaf_number == leaf_number.strip(),
            )
            .first()
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide either cheque_leaf_id or both account_id and leaf_number",
        )

    if not leaf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cheque leaf not found")

    parent_book = db.query(models.ChequeBook).filter(models.ChequeBook.id == leaf.cheque_book_id).first()
    if parent_book and parent_book.status == "REGISTERED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cheque book {parent_book.book_number} is REGISTERED but not yet ISSUED to the customer",
        )
    if parent_book and parent_book.status == "CANCELLED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cheque book {parent_book.book_number} is CANCELLED",
        )

    active_stop = (
        db.query(models.ChequeStopPayment)
        .filter(
            models.ChequeStopPayment.account_id == leaf.account_id,
            models.ChequeStopPayment.leaf_number == leaf.leaf_number,
            models.ChequeStopPayment.status == "ACTIVE",
        )
        .first()
    )
    if active_stop or leaf.status == "STOPPED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cheque leaf {leaf.leaf_number} has an active stop-payment instruction",
        )

    if leaf.status not in ("UNUSED", "ISSUED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cheque leaf #{leaf.leaf_number} is not available (current status: '{leaf.status}')",
        )
    return leaf


def validate_cheque_leaf(
    db: Session,
    cheque_leaf_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    leaf_number: Optional[str] = None,
) -> models.ChequeLeaf:
    return _validate_leaf_for_use(
        db,
        cheque_leaf_id=cheque_leaf_id,
        account_id=account_id,
        leaf_number=leaf_number,
    )


def encash_cheque_leaf(
    db: Session,
    payload: schemas.ChequeLeafEncash,
    user_id: Optional[uuid.UUID] = None,
) -> models.ChequeLeaf:
    leaf = _validate_leaf_for_use(
        db,
        cheque_leaf_id=payload.cheque_leaf_id,
        account_id=payload.account_id,
        leaf_number=payload.leaf_number,
    )
    now = datetime.utcnow()
    leaf.status = "CLEARED"
    leaf.payee_name = payload.payee_name.strip()
    leaf.amount = payload.amount
    leaf.clearing_type = "INTERNAL"
    leaf.issue_date = now.date()
    leaf.presented_date = now
    leaf.cleared_date = now
    leaf.reference_number = payload.reference_number or f"CHQ-WDL-{uuid.uuid4().hex[:8].upper()}"
    leaf.processed_by = user_id

    _recompute_book_usage(db, leaf.cheque_book_id)
    db.commit()
    db.refresh(leaf)
    return leaf


def present_cheque(
    db: Session,
    payload: schemas.ChequeLeafPresent,
    user_id: Optional[uuid.UUID] = None,
) -> models.ChequeLeaf:
    leaf = _validate_leaf_for_use(
        db,
        cheque_leaf_id=payload.cheque_leaf_id,
        account_id=payload.account_id,
        leaf_number=payload.leaf_number,
    )

    leaf.status = "PRESENTED"
    leaf.payee_name = payload.payee_name.strip()
    leaf.amount = payload.amount
    leaf.clearing_type = payload.clearing_type
    leaf.issue_date = payload.issue_date or datetime.utcnow().date()
    leaf.presented_date = datetime.utcnow()
    leaf.reference_number = payload.reference_number or f"CLR-{uuid.uuid4().hex[:8].upper()}"
    leaf.processed_by = user_id

    _recompute_book_usage(db, leaf.cheque_book_id)
    db.commit()
    db.refresh(leaf)
    return leaf


def clear_cheque(
    db: Session,
    leaf_id: uuid.UUID,
    user_id: Optional[uuid.UUID] = None,
) -> models.ChequeLeaf:
    leaf = db.query(models.ChequeLeaf).filter(models.ChequeLeaf.id == leaf_id).first()
    if not leaf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cheque leaf not found")

    parent_book = db.query(models.ChequeBook).filter(models.ChequeBook.id == leaf.cheque_book_id).first()
    if parent_book and parent_book.status == "REGISTERED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cheque book {parent_book.book_number} is REGISTERED but not yet ISSUED to the customer",
        )
    if leaf.status != "PRESENTED":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Only PRESENTED cheques can be cleared (current: {leaf.status})",
        )
    if not leaf.amount or leaf.amount <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cheque amount must be greater than zero")

    with CrossServiceSessionLocal() as cross_db:
        bal = cross_db.query(AccountBalance).filter(AccountBalance.account_id == leaf.account_id).first()
        if not bal:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account balance record not found")
        if Decimal(str(bal.available_balance or 0)) < Decimal(str(leaf.amount)):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Insufficient available balance to clear cheque; mark as BOUNCED instead",
            )
        bal.available_balance = Decimal(str(bal.available_balance)) - Decimal(str(leaf.amount))
        bal.ledger_balance = Decimal(str(bal.ledger_balance or 0)) - Decimal(str(leaf.amount))
        cross_db.commit()

    leaf.status = "CLEARED"
    leaf.cleared_date = datetime.utcnow()
    leaf.processed_by = user_id
    _recompute_book_usage(db, leaf.cheque_book_id)
    db.commit()
    db.refresh(leaf)
    return leaf


def bounce_cheque(
    db: Session,
    leaf_id: uuid.UUID,
    payload: schemas.ChequeLeafBounce,
    user_id: Optional[uuid.UUID] = None,
) -> models.ChequeLeaf:
    leaf = db.query(models.ChequeLeaf).filter(models.ChequeLeaf.id == leaf_id).first()
    if not leaf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cheque leaf not found")

    parent_book = db.query(models.ChequeBook).filter(models.ChequeBook.id == leaf.cheque_book_id).first()
    if parent_book and parent_book.status == "REGISTERED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cheque book {parent_book.book_number} is REGISTERED but not yet ISSUED to the customer",
        )
    if leaf.status not in ("PRESENTED", "ISSUED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot bounce cheque from status '{leaf.status}'",
        )

    leaf.status = "BOUNCED"
    leaf.bounce_reason_code = payload.bounce_reason_code
    leaf.bounce_reason = payload.bounce_reason or payload.bounce_reason_code.replace("_", " ").title()
    leaf.processed_by = user_id
    _recompute_book_usage(db, leaf.cheque_book_id)
    db.commit()
    db.refresh(leaf)
    return leaf


def create_stop_payment(
    db: Session,
    payload: schemas.ChequeStopPaymentCreate,
    user_id: Optional[uuid.UUID] = None,
) -> models.ChequeStopPayment:
    with CrossServiceSessionLocal() as cross_db:
        account = _get_account(cross_db, payload.account_id)
        institution_id = account.institution_id

    leaf_num = payload.leaf_number.strip()
    leaf = (
        db.query(models.ChequeLeaf)
        .filter(
            models.ChequeLeaf.account_id == payload.account_id,
            models.ChequeLeaf.leaf_number == leaf_num,
        )
        .first()
    )
    if leaf and leaf.status == "CLEARED":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot stop an already cleared cheque")

    existing = (
        db.query(models.ChequeStopPayment)
        .filter(
            models.ChequeStopPayment.account_id == payload.account_id,
            models.ChequeStopPayment.leaf_number == leaf_num,
            models.ChequeStopPayment.status == "ACTIVE",
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Stop payment already active for this leaf")

    stop_rec = models.ChequeStopPayment(
        institution_id=institution_id,
        account_id=payload.account_id,
        cheque_book_id=leaf.cheque_book_id if leaf else None,
        leaf_number=leaf_num,
        reason=payload.reason.strip(),
        status="ACTIVE",
        requested_by=user_id,
        requested_at=datetime.utcnow(),
    )
    db.add(stop_rec)

    if leaf and leaf.status in ("UNUSED", "ISSUED", "PRESENTED"):
        leaf.status = "STOPPED"
        leaf.stop_reason = payload.reason.strip()
        _recompute_book_usage(db, leaf.cheque_book_id)

    db.commit()
    db.refresh(stop_rec)
    return stop_rec


def get_cheque_reports(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    leaf_status: Optional[str] = None,
) -> schemas.ChequeReportOut:
    req_q = db.query(models.ChequeBookRequest)
    book_q = db.query(models.ChequeBook)
    leaf_q = db.query(models.ChequeLeaf)

    if institution_id:
        req_q = req_q.filter(models.ChequeBookRequest.institution_id == institution_id)
        book_q = book_q.filter(models.ChequeBook.institution_id == institution_id)
        leaf_q = leaf_q.filter(models.ChequeLeaf.institution_id == institution_id)
    if account_id:
        req_q = req_q.filter(models.ChequeBookRequest.account_id == account_id)
        book_q = book_q.filter(models.ChequeBook.account_id == account_id)
        leaf_q = leaf_q.filter(models.ChequeLeaf.account_id == account_id)

    if from_date:
        start_dt = datetime.combine(from_date, datetime.min.time())
        req_q = req_q.filter(models.ChequeBookRequest.requested_at >= start_dt)
        book_q = book_q.filter(models.ChequeBook.created_at >= start_dt)
        leaf_q = leaf_q.filter(models.ChequeLeaf.updated_at >= start_dt)
    if to_date:
        end_dt = datetime.combine(to_date, datetime.max.time())
        req_q = req_q.filter(models.ChequeBookRequest.requested_at <= end_dt)
        book_q = book_q.filter(models.ChequeBook.created_at <= end_dt)
        leaf_q = leaf_q.filter(models.ChequeLeaf.updated_at <= end_dt)

    books = book_q.order_by(models.ChequeBook.created_at.desc()).limit(200).all()

    filtered_leaf_q = leaf_q
    if leaf_status:
        filtered_leaf_q = filtered_leaf_q.filter(models.ChequeLeaf.status == leaf_status)
    leaves = filtered_leaf_q.order_by(models.ChequeLeaf.updated_at.desc()).limit(300).all()

    def _sum_status(st: str) -> Decimal:
        val = (
            leaf_q.filter(models.ChequeLeaf.status == st)
            .with_entities(func.coalesce(func.sum(models.ChequeLeaf.amount), 0))
            .scalar()
        )
        return Decimal(str(val or 0))

    return schemas.ChequeReportOut(
        from_date=from_date,
        to_date=to_date,
        total_requests=req_q.count(),
        total_registered_books=book_q.filter(models.ChequeBook.status == "REGISTERED").count(),
        total_issued_books=book_q.filter(models.ChequeBook.status.in_(["ACTIVE", "EXHAUSTED"])).count(),
        total_leaves_issued=leaf_q.count(),
        unused_leaves=leaf_q.filter(models.ChequeLeaf.status == "UNUSED").count(),
        presented_leaves=leaf_q.filter(models.ChequeLeaf.status == "PRESENTED").count(),
        cleared_leaves=leaf_q.filter(models.ChequeLeaf.status == "CLEARED").count(),
        bounced_leaves=leaf_q.filter(models.ChequeLeaf.status == "BOUNCED").count(),
        stopped_leaves=leaf_q.filter(models.ChequeLeaf.status == "STOPPED").count(),
        total_presented_amount=_sum_status("PRESENTED"),
        total_cleared_amount=_sum_status("CLEARED"),
        total_bounced_amount=_sum_status("BOUNCED"),
        books=books,
        leaves=leaves,
    )


def list_stop_payments(
    db: Session,
    account_id: Optional[uuid.UUID] = None,
    status_filter: Optional[str] = None,
) -> List[models.ChequeStopPayment]:
    q = db.query(models.ChequeStopPayment)
    if account_id:
        q = q.filter(models.ChequeStopPayment.account_id == account_id)
    if status_filter:
        q = q.filter(models.ChequeStopPayment.status == status_filter)
    return q.order_by(models.ChequeStopPayment.requested_at.desc()).all()


def release_stop_payment(db: Session, stop_id: uuid.UUID) -> models.ChequeStopPayment:
    stop_rec = db.query(models.ChequeStopPayment).filter(models.ChequeStopPayment.id == stop_id).first()
    if not stop_rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stop payment instruction not found")
    if stop_rec.status != "ACTIVE":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Stop payment is already released")

    stop_rec.status = "RELEASED"
    stop_rec.released_at = datetime.utcnow()

    leaf = (
        db.query(models.ChequeLeaf)
        .filter(
            models.ChequeLeaf.account_id == stop_rec.account_id,
            models.ChequeLeaf.leaf_number == stop_rec.leaf_number,
            models.ChequeLeaf.status == "STOPPED",
        )
        .first()
    )
    if leaf:
        leaf.status = "UNUSED"
        leaf.stop_reason = None
        _recompute_book_usage(db, leaf.cheque_book_id)

    db.commit()
    db.refresh(stop_rec)
    return stop_rec


def get_cheque_reports(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    leaf_status: Optional[str] = None,
) -> schemas.ChequeReportOut:
    req_q = db.query(models.ChequeBookRequest)
    book_q = db.query(models.ChequeBook)
    leaf_q = db.query(models.ChequeLeaf)

    if institution_id:
        req_q = req_q.filter(models.ChequeBookRequest.institution_id == institution_id)
        book_q = book_q.filter(models.ChequeBook.institution_id == institution_id)
        leaf_q = leaf_q.filter(models.ChequeLeaf.institution_id == institution_id)
    if account_id:
        req_q = req_q.filter(models.ChequeBookRequest.account_id == account_id)
        book_q = book_q.filter(models.ChequeBook.account_id == account_id)
        leaf_q = leaf_q.filter(models.ChequeLeaf.account_id == account_id)

    if from_date:
        start_dt = datetime.combine(from_date, datetime.min.time())
        req_q = req_q.filter(models.ChequeBookRequest.requested_at >= start_dt)
        book_q = book_q.filter(models.ChequeBook.created_at >= start_dt)
        leaf_q = leaf_q.filter(models.ChequeLeaf.updated_at >= start_dt)
    if to_date:
        end_dt = datetime.combine(to_date, datetime.max.time())
        req_q = req_q.filter(models.ChequeBookRequest.requested_at <= end_dt)
        book_q = book_q.filter(models.ChequeBook.created_at <= end_dt)
        leaf_q = leaf_q.filter(models.ChequeLeaf.updated_at <= end_dt)

    books = book_q.order_by(models.ChequeBook.created_at.desc()).limit(200).all()

    filtered_leaf_q = leaf_q
    if leaf_status:
        filtered_leaf_q = filtered_leaf_q.filter(models.ChequeLeaf.status == leaf_status)
    leaves = filtered_leaf_q.order_by(models.ChequeLeaf.updated_at.desc()).limit(300).all()

    def _sum_status(st: str) -> Decimal:
        val = (
            leaf_q.filter(models.ChequeLeaf.status == st)
            .with_entities(func.coalesce(func.sum(models.ChequeLeaf.amount), 0))
            .scalar()
        )
        return Decimal(str(val or 0))

    return schemas.ChequeReportOut(
        from_date=from_date,
        to_date=to_date,
        total_requests=req_q.count(),
        total_registered_books=book_q.filter(models.ChequeBook.status == "REGISTERED").count(),
        total_issued_books=book_q.filter(models.ChequeBook.status.in_(["ACTIVE", "EXHAUSTED"])).count(),
        total_leaves_issued=leaf_q.count(),
        unused_leaves=leaf_q.filter(models.ChequeLeaf.status == "UNUSED").count(),
        presented_leaves=leaf_q.filter(models.ChequeLeaf.status == "PRESENTED").count(),
        cleared_leaves=leaf_q.filter(models.ChequeLeaf.status == "CLEARED").count(),
        bounced_leaves=leaf_q.filter(models.ChequeLeaf.status == "BOUNCED").count(),
        stopped_leaves=leaf_q.filter(models.ChequeLeaf.status == "STOPPED").count(),
        total_presented_amount=_sum_status("PRESENTED"),
        total_cleared_amount=_sum_status("CLEARED"),
        total_bounced_amount=_sum_status("BOUNCED"),
        books=books,
        leaves=leaves,
    )
