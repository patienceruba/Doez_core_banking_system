from __future__ import annotations

import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.atm import schemas, services
from app.auth.core import get_current_user
from app.database import get_db

router = APIRouter(prefix="/atm", tags=["ATM"])


@router.get("/summary", response_model=schemas.AtmSummaryOut)
def get_summary(
    institution_id: Optional[uuid.UUID] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    inst_id = institution_id or getattr(current_user, "institution_id", None)
    return services.get_atm_summary(db, institution_id=inst_id)


@router.get("/terminals", response_model=List[schemas.AtmTerminalOut])
def list_terminals(
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.list_terminals(
        db,
        institution_id=getattr(current_user, "institution_id", None),
        status_filter=status,
    )


@router.post("/terminals", response_model=schemas.AtmTerminalOut)
def create_terminal(
    payload: schemas.AtmTerminalCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.create_terminal(
        db,
        payload,
        institution_id=getattr(current_user, "institution_id", None),
        user_id=getattr(current_user, "id", None),
    )


@router.patch("/terminals/{terminal_id}/status", response_model=schemas.AtmTerminalOut)
def update_terminal_status(
    terminal_id: uuid.UUID,
    payload: schemas.AtmTerminalStatusUpdate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.update_terminal_status(db, terminal_id, payload)


@router.post("/terminals/{terminal_id}/replenish", response_model=schemas.AtmTerminalOut)
def replenish_terminal(
    terminal_id: uuid.UUID,
    payload: schemas.AtmCashReplenishRequest,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.replenish_terminal(
        db, terminal_id, payload, user_id=getattr(current_user, "id", None)
    )


@router.get("/terminals/{terminal_id}/replenishments", response_model=List[schemas.AtmReplenishmentOut])
def list_replenishments(
    terminal_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.list_replenishments(db, terminal_id)


@router.get("/cards", response_model=List[schemas.AtmCardOut])
def list_cards(
    account_id: Optional[uuid.UUID] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.list_cards(db, account_id=account_id, status_filter=status)


@router.post("/cards", response_model=schemas.AtmCardOut)
def issue_card(
    payload: schemas.AtmCardCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.issue_card(db, payload)


@router.patch("/cards/{card_id}/status", response_model=schemas.AtmCardOut)
def update_card_status(
    card_id: uuid.UUID,
    payload: schemas.AtmCardStatusUpdate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.update_card_status(db, card_id, payload)


@router.get("/transactions", response_model=List[schemas.AtmTransactionOut])
def list_transactions(
    terminal_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.list_atm_transactions(db, terminal_id=terminal_id, account_id=account_id, limit=limit)


@router.post("/transactions", response_model=schemas.AtmTransactionOut)
def create_transaction(
    payload: schemas.AtmTransactionCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return services.process_atm_transaction(db, payload)
