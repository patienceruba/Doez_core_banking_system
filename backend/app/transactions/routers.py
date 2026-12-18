import uuid
from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.auth.core import get_current_active_user, get_current_financial_user
from sqlalchemy.orm import Session

from app.database import get_db
from app.institution.models import User
from app.transactions import schemas, services

router = APIRouter(prefix="/transactions", tags=["Transactions & Postings"], dependencies=[Depends(get_current_active_user)])


@router.post("", response_model=schemas.TransactionOut, status_code=status.HTTP_201_CREATED)
def create_transaction(
    payload: schemas.TransactionCreate,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    """Post a generic transaction (Debit/Credit) to an account with optional auto-posting."""
    if payload.transaction_type_code.upper() in {
        "PAYMENT",
        "PAYMENT_ORDER",
        "TRANSFER",
        "TRANSFER_IN",
        "TRANSFER_OUT",
        "INTERNAL_TRANSFER",
        "EXTERNAL_TRANSFER",
    }:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Payments and transfers must be initiated through the supervisor-approval workflow.",
        )
    return services.create_transaction(db, payload)


@router.post("/deposit", response_model=schemas.TransactionOut, status_code=status.HTTP_201_CREATED)
def deposit(
    payload: schemas.DepositRequest,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    """Post a cash or teller deposit directly crediting an account."""
    return services.post_deposit(db, payload)


@router.post("/withdraw", response_model=schemas.TransactionOut, status_code=status.HTTP_201_CREATED)
def withdraw(
    payload: schemas.WithdrawalRequest,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    """Post a cash or teller withdrawal debiting an account after checking available funds."""
    return services.post_withdrawal(db, payload)


@router.post("/transfer", response_model=schemas.TransferOut, status_code=status.HTTP_201_CREATED)
def transfer(
    payload: schemas.TransferRequest,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    """Direct posting is disabled; initiate through the approval-controlled payments workflow."""
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Direct transfers are disabled. Initiate the transfer through /api/v1/payments/transfers for supervisor approval.",
    )


@router.post("/{transaction_id}/reversal", response_model=schemas.TransactionReversalOut, status_code=status.HTTP_201_CREATED)
def reverse_transaction(
    transaction_id: uuid.UUID,
    payload: schemas.TransactionReversalCreate,
    current_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    """Reverse an existing posted transaction with an opposing balancing transaction."""
    return services.reverse_transaction(db, transaction_id, payload)


@router.get("/{transaction_id}", response_model=schemas.TransactionOut)
def get_transaction(transaction_id: uuid.UUID, db: Session = Depends(get_db)):
    """Retrieve full details of a transaction including references, fees, and approval chain."""
    return services.get_transaction(db, transaction_id)


@router.get("", response_model=List[schemas.TransactionOut])
def list_transactions(
    account_id: Optional[uuid.UUID] = Query(None, description="Filter by account ID"),
    institution_id: Optional[uuid.UUID] = Query(None, description="Filter by institution ID"),
    status_code: Optional[str] = Query(None, description="Filter by transaction status (e.g. POSTED, PENDING)"),
    direction_code: Optional[str] = Query(None, description="Filter by direction (DEBIT/CREDIT)"),
    from_date: Optional[date] = Query(None, description="Filter by value date start"),
    to_date: Optional[date] = Query(None, description="Filter by value date end"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db)
):
    """Query transactions with multi-criteria filters."""
    return services.list_transactions(
        db=db,
        account_id=account_id,
        institution_id=institution_id,
        status_code=status_code,
        direction_code=direction_code,
        from_date=from_date,
        to_date=to_date,
        skip=skip,
        limit=limit
    )
