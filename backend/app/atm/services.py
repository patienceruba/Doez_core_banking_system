from __future__ import annotations

import random
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import List, Optional
from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.account.models import Account, AccountBalance
from app.atm import models, schemas
from app.database import CrossServiceSessionLocal
from app.institution.models import Institution


def _resolve_institution_id(institution_id: Optional[uuid.UUID]) -> uuid.UUID:
    if institution_id:
        return institution_id
    with CrossServiceSessionLocal() as cross_db:
        inst = cross_db.query(Institution).first()
        if not inst:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No institution configured")
        return inst.id


def get_atm_summary(db: Session, institution_id: Optional[uuid.UUID] = None) -> schemas.AtmSummaryOut:
    tq = db.query(models.AtmTerminal)
    cq = db.query(models.AtmCard)
    txq = db.query(models.AtmTransaction)
    if institution_id:
        tq = tq.filter(models.AtmTerminal.institution_id == institution_id)
        cq = cq.filter(models.AtmCard.institution_id == institution_id)
        txq = txq.filter(models.AtmTransaction.institution_id == institution_id)

    total_cash = tq.with_entities(func.coalesce(func.sum(models.AtmTerminal.cash_balance), 0)).scalar() or 0
    withdrawal_vol = (
        txq.filter(
            models.AtmTransaction.transaction_type == "WITHDRAWAL",
            models.AtmTransaction.status == "APPROVED",
        )
        .with_entities(func.coalesce(func.sum(models.AtmTransaction.amount), 0))
        .scalar()
        or 0
    )

    return schemas.AtmSummaryOut(
        total_terminals=tq.count(),
        online_terminals=tq.filter(models.AtmTerminal.status == "ONLINE").count(),
        offline_or_maintenance=tq.filter(models.AtmTerminal.status.in_(["OFFLINE", "MAINTENANCE"])).count(),
        low_cash_terminals=tq.filter(models.AtmTerminal.cash_balance <= models.AtmTerminal.low_cash_threshold).count(),
        total_cash_in_atms=Decimal(str(total_cash)),
        total_cards=cq.count(),
        active_cards=cq.filter(models.AtmCard.status == "ACTIVE").count(),
        blocked_cards=cq.filter(models.AtmCard.status == "BLOCKED").count(),
        total_transactions=txq.count(),
        total_withdrawal_volume=Decimal(str(withdrawal_vol)),
    )


def create_terminal(
    db: Session,
    payload: schemas.AtmTerminalCreate,
    institution_id: Optional[uuid.UUID] = None,
    user_id: Optional[uuid.UUID] = None,
) -> models.AtmTerminal:
    code = payload.terminal_code.strip().upper()
    if db.query(models.AtmTerminal).filter(models.AtmTerminal.terminal_code == code).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Terminal code '{code}' already exists")

    inst_id = _resolve_institution_id(institution_id)
    initial_bal = Decimal(str(payload.initial_cash_balance))
    initial_status = "ONLINE" if initial_bal > 0 else "OUT_OF_CASH"

    terminal = models.AtmTerminal(
        institution_id=inst_id,
        branch_id=payload.branch_id,
        terminal_code=code,
        terminal_name=payload.terminal_name.strip(),
        location=payload.location.strip(),
        currency=payload.currency.upper(),
        cash_gl_account_code=payload.cash_gl_account_code.strip(),
        cash_balance=initial_bal,
        max_capacity=payload.max_capacity,
        low_cash_threshold=payload.low_cash_threshold,
        status=initial_status,
        last_heartbeat_at=datetime.utcnow(),
    )
    db.add(terminal)
    db.flush()

    if initial_bal > 0:
        db.add(
            models.AtmCashReplenishment(
                terminal_id=terminal.id,
                institution_id=inst_id,
                operation_type="LOAD",
                amount=initial_bal,
                balance_before=Decimal("0"),
                balance_after=initial_bal,
                reference=f"ATM-INIT-{uuid.uuid4().hex[:6].upper()}",
                notes="Initial cassette load",
                performed_by=user_id,
            )
        )

    db.commit()
    db.refresh(terminal)
    return terminal


def list_terminals(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    status_filter: Optional[str] = None,
) -> List[models.AtmTerminal]:
    q = db.query(models.AtmTerminal)
    if institution_id:
        q = q.filter(models.AtmTerminal.institution_id == institution_id)
    if status_filter:
        q = q.filter(models.AtmTerminal.status == status_filter)
    return q.order_by(models.AtmTerminal.terminal_code.asc()).all()


def update_terminal_status(
    db: Session,
    terminal_id: uuid.UUID,
    payload: schemas.AtmTerminalStatusUpdate,
) -> models.AtmTerminal:
    terminal = db.query(models.AtmTerminal).filter(models.AtmTerminal.id == terminal_id).first()
    if not terminal:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ATM terminal not found")
    terminal.status = payload.status
    terminal.last_heartbeat_at = datetime.utcnow()
    db.commit()
    db.refresh(terminal)
    return terminal


def replenish_terminal(
    db: Session,
    terminal_id: uuid.UUID,
    payload: schemas.AtmCashReplenishRequest,
    user_id: Optional[uuid.UUID] = None,
) -> models.AtmTerminal:
    terminal = db.query(models.AtmTerminal).filter(models.AtmTerminal.id == terminal_id).first()
    if not terminal:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ATM terminal not found")

    bal_before = Decimal(str(terminal.cash_balance or 0))
    amount = Decimal(str(payload.amount))

    if payload.operation_type == "LOAD":
        bal_after = bal_before + amount
        if bal_after > Decimal(str(terminal.max_capacity)):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Load exceeds terminal max capacity ({terminal.max_capacity})",
            )
    else:
        if amount > bal_before:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unload amount exceeds current ATM cash balance",
            )
        bal_after = bal_before - amount

    terminal.cash_balance = bal_after
    if bal_after <= 0:
        terminal.status = "OUT_OF_CASH"
    elif terminal.status == "OUT_OF_CASH":
        terminal.status = "ONLINE"
    terminal.last_heartbeat_at = datetime.utcnow()

    db.add(
        models.AtmCashReplenishment(
            terminal_id=terminal.id,
            institution_id=terminal.institution_id,
            operation_type=payload.operation_type,
            amount=amount,
            balance_before=bal_before,
            balance_after=bal_after,
            reference=f"ATM-{payload.operation_type[:4]}-{uuid.uuid4().hex[:6].upper()}",
            notes=payload.notes,
            performed_by=user_id,
        )
    )
    db.commit()
    db.refresh(terminal)
    return terminal


def list_replenishments(db: Session, terminal_id: uuid.UUID) -> List[models.AtmCashReplenishment]:
    return (
        db.query(models.AtmCashReplenishment)
        .filter(models.AtmCashReplenishment.terminal_id == terminal_id)
        .order_by(models.AtmCashReplenishment.created_at.desc())
        .all()
    )


def issue_card(db: Session, payload: schemas.AtmCardCreate) -> models.AtmCard:
    with CrossServiceSessionLocal() as cross_db:
        account = cross_db.query(Account).filter(Account.id == payload.account_id).first()
        if not account:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")
        institution_id = account.institution_id
        account_number = account.account_number

    last4 = f"{random.randint(1000, 9999)}"
    masked = f"4532 **** **** {last4}"
    from app.fees.services import collect_service_fee_from_account
    fee_res = collect_service_fee_from_account(
        institution_id=institution_id,
        account_id=payload.account_id,
        category_code="CARD_SERVICE",
        default_fee_code="ATM_CARD_ISSUANCE_FEE",
        reference=f"ATM-CARD-{last4}-{uuid.uuid4().hex[:4].upper()}",
        description=f"ATM {payload.card_type} card request ({masked})",
        waive_fee=payload.waive_fee,
    )

    card = models.AtmCard(
        institution_id=institution_id,
        account_id=payload.account_id,
        account_number=account_number,
        card_number_masked=masked,
        card_holder_name=payload.card_holder_name.strip().upper(),
        card_type=payload.card_type,
        daily_withdrawal_limit=payload.daily_withdrawal_limit,
        fee_amount=fee_res["fee_amount"],
        fee_waived=fee_res["waived"],
        status="ACTIVE",
        issued_at=datetime.utcnow(),
        expires_at=date.today() + timedelta(days=365 * 3),
    )
    db.add(card)
    db.commit()
    db.refresh(card)
    return card


def list_cards(
    db: Session,
    account_id: Optional[uuid.UUID] = None,
    status_filter: Optional[str] = None,
) -> List[models.AtmCard]:
    q = db.query(models.AtmCard)
    if account_id:
        q = q.filter(models.AtmCard.account_id == account_id)
    if status_filter:
        q = q.filter(models.AtmCard.status == status_filter)
    return q.order_by(models.AtmCard.issued_at.desc()).all()


def update_card_status(
    db: Session,
    card_id: uuid.UUID,
    payload: schemas.AtmCardStatusUpdate,
) -> models.AtmCard:
    card = db.query(models.AtmCard).filter(models.AtmCard.id == card_id).first()
    if not card:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ATM card not found")
    card.status = payload.status
    db.commit()
    db.refresh(card)
    return card


def process_atm_transaction(db: Session, payload: schemas.AtmTransactionCreate) -> models.AtmTransaction:
    terminal = db.query(models.AtmTerminal).filter(models.AtmTerminal.id == payload.terminal_id).first()
    if not terminal:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ATM terminal not found")

    card = None
    if payload.card_id:
        card = db.query(models.AtmCard).filter(models.AtmCard.id == payload.card_id).first()
        if not card:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ATM card not found")

    account_id = payload.account_id or (card.account_id if card else None)
    if not account_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Provide card_id or account_id")

    amount = Decimal(str(payload.amount or 0))
    ref = f"ATM-{datetime.utcnow().strftime('%y%m%d')}-{uuid.uuid4().hex[:8].upper()}"

    def _record_declined(reason: str) -> models.AtmTransaction:
        tx = models.AtmTransaction(
            institution_id=terminal.institution_id,
            terminal_id=terminal.id,
            card_id=card.id if card else None,
            account_id=account_id,
            transaction_type=payload.transaction_type,
            amount=amount,
            currency=terminal.currency,
            status="DECLINED",
            decline_reason=reason,
            reference_number=ref,
        )
        db.add(tx)
        db.commit()
        db.refresh(tx)
        return tx

    if terminal.status != "ONLINE":
        return _record_declined(f"Terminal is {terminal.status}")
    if card and card.status != "ACTIVE":
        return _record_declined(f"Card is {card.status}")

    if payload.transaction_type in ("WITHDRAWAL", "DEPOSIT") and amount <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Amount must be greater than zero")

    if payload.transaction_type == "WITHDRAWAL":
        if card and amount > Decimal(str(card.daily_withdrawal_limit)):
            return _record_declined("Exceeds card daily withdrawal limit")
        if amount > Decimal(str(terminal.cash_balance or 0)):
            return _record_declined("Insufficient cash in ATM cassette")

        with CrossServiceSessionLocal() as cross_db:
            bal = cross_db.query(AccountBalance).filter(AccountBalance.account_id == account_id).first()
            if not bal:
                return _record_declined("Account balance not found")
            if Decimal(str(bal.available_balance or 0)) < amount:
                return _record_declined("Insufficient account funds")
            bal.available_balance = Decimal(str(bal.available_balance)) - amount
            bal.ledger_balance = Decimal(str(bal.ledger_balance or 0)) - amount
            cross_db.commit()

        terminal.cash_balance = Decimal(str(terminal.cash_balance)) - amount
        if terminal.cash_balance <= 0:
            terminal.status = "OUT_OF_CASH"

    elif payload.transaction_type == "DEPOSIT":
        with CrossServiceSessionLocal() as cross_db:
            bal = cross_db.query(AccountBalance).filter(AccountBalance.account_id == account_id).first()
            if not bal:
                return _record_declined("Account balance not found")
            bal.available_balance = Decimal(str(bal.available_balance or 0)) + amount
            bal.ledger_balance = Decimal(str(bal.ledger_balance or 0)) + amount
            cross_db.commit()

        terminal.cash_balance = Decimal(str(terminal.cash_balance or 0)) + amount

    terminal.last_heartbeat_at = datetime.utcnow()
    tx = models.AtmTransaction(
        institution_id=terminal.institution_id,
        terminal_id=terminal.id,
        card_id=card.id if card else None,
        account_id=account_id,
        transaction_type=payload.transaction_type,
        amount=amount,
        currency=terminal.currency,
        status="APPROVED",
        reference_number=ref,
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)
    return tx


def list_atm_transactions(
    db: Session,
    terminal_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    limit: int = 100,
) -> List[models.AtmTransaction]:
    q = db.query(models.AtmTransaction)
    if terminal_id:
        q = q.filter(models.AtmTransaction.terminal_id == terminal_id)
    if account_id:
        q = q.filter(models.AtmTransaction.account_id == account_id)
    return q.order_by(models.AtmTransaction.created_at.desc()).limit(limit).all()
