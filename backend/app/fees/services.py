import uuid
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List, Dict, Any
from sqlalchemy.orm import Session
from sqlalchemy import desc, func
from fastapi import HTTPException, status

from app.fees import models, schemas
from app.account.models import Account, AccountHolder, AccountBalance, AccountBalanceHistory
from app.client.models import Client
from app.transactions.models import Transaction
from app.gl.models import ChartOfAccount, JournalEntry, JournalEntryLine
from app.institution.models import User, Branch


def _generate_correction_number(db: Session, institution_id: uuid.UUID) -> str:
    """Generate sequential correction number, e.g. FC-202610-0001"""
    today_prefix = datetime.utcnow().strftime("FC-%Y%m-")
    count = db.query(models.FeeCorrection).filter(
        models.FeeCorrection.institution_id == institution_id,
        models.FeeCorrection.correction_number.like(f"{today_prefix}%")
    ).count()
    return f"{today_prefix}{count + 1:04d}"


def get_fee_definitions(
    db: Session,
    institution_id: uuid.UUID,
    category_code: Optional[str] = None,
    currency_code: Optional[str] = None,
    is_active: Optional[bool] = None
) -> List[models.FeeDefinition]:
    query = db.query(models.FeeDefinition).filter(models.FeeDefinition.institution_id == institution_id)
    if category_code:
        query = query.filter(models.FeeDefinition.category_code == category_code)
    if currency_code:
        query = query.filter(models.FeeDefinition.currency_code == currency_code)
    if is_active is not None:
        query = query.filter(models.FeeDefinition.is_active == is_active)
    return query.order_by(models.FeeDefinition.category_code, models.FeeDefinition.name).all()


def get_fee_definition_by_id(db: Session, fee_id: uuid.UUID, institution_id: uuid.UUID) -> models.FeeDefinition:
    fee = db.query(models.FeeDefinition).filter(
        models.FeeDefinition.id == fee_id,
        models.FeeDefinition.institution_id == institution_id
    ).first()
    if not fee:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fee definition not found")
    return fee


def create_fee_definition(
    db: Session,
    institution_id: uuid.UUID,
    payload: schemas.FeeDefinitionCreate
) -> models.FeeDefinition:
    # Check duplicate code
    existing = db.query(models.FeeDefinition).filter(
        models.FeeDefinition.institution_id == institution_id,
        models.FeeDefinition.code == payload.code
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Fee definition with code '{payload.code}' already exists."
        )

    # Validate Income GL
    if payload.income_gl_account_id:
        gl = db.query(ChartOfAccount).filter(
            ChartOfAccount.id == payload.income_gl_account_id,
            ChartOfAccount.institution_id == institution_id
        ).first()
        if not gl:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Selected Fee Income GL account not found")

    data = payload.dict(exclude={"tiers"})
    data["institution_id"] = institution_id
    fee_obj = models.FeeDefinition(**data)
    db.add(fee_obj)
    db.flush()

    # Add Tiers if provided
    if payload.tiers:
        for idx, tier_data in enumerate(payload.tiers, start=1):
            t_obj = models.FeeTier(
                fee_definition_id=fee_obj.id,
                tier_order=tier_data.tier_order or idx,
                min_amount=tier_data.min_amount,
                max_amount=tier_data.max_amount,
                fee_amount=tier_data.fee_amount,
                percentage_rate=tier_data.percentage_rate
            )
            db.add(t_obj)

    db.commit()
    db.refresh(fee_obj)
    return fee_obj


def update_fee_definition(
    db: Session,
    fee_id: uuid.UUID,
    institution_id: uuid.UUID,
    payload: schemas.FeeDefinitionUpdate
) -> models.FeeDefinition:
    fee_obj = get_fee_definition_by_id(db, fee_id, institution_id)

    update_data = payload.dict(exclude_unset=True, exclude={"tiers"})
    for field, val in update_data.items():
        setattr(fee_obj, field, val)

    # Update Tiers if provided
    if payload.tiers is not None:
        db.query(models.FeeTier).filter(models.FeeTier.fee_definition_id == fee_id).delete()
        for idx, tier_data in enumerate(payload.tiers, start=1):
            t_obj = models.FeeTier(
                fee_definition_id=fee_obj.id,
                tier_order=tier_data.tier_order or idx,
                min_amount=tier_data.min_amount,
                max_amount=tier_data.max_amount,
                fee_amount=tier_data.fee_amount,
                percentage_rate=tier_data.percentage_rate
            )
            db.add(t_obj)

    db.commit()
    db.refresh(fee_obj)
    return fee_obj


def calculate_fee_tariff(
    db: Session,
    institution_id: uuid.UUID,
    payload: schemas.FeeCalculationRequest
) -> schemas.FeeCalculationResponse:
    """Calculate tariff for a given amount using active fee definition rules."""
    # Ensure standard tariffs are seeded if none exist
    seed_standard_fee_tariffs(db, institution_id)

    query = db.query(models.FeeDefinition).filter(
        models.FeeDefinition.institution_id == institution_id,
        models.FeeDefinition.is_active == True
    )

    fee_def = None
    if payload.fee_definition_id:
        fee_def = query.filter(models.FeeDefinition.id == payload.fee_definition_id).first()
    elif payload.fee_definition_code:
        fee_def = query.filter(models.FeeDefinition.code.ilike(payload.fee_definition_code.strip())).first()
    elif payload.category_code:
        curr = (payload.currency_code or "RWF").upper()
        fee_def = query.filter(
            models.FeeDefinition.category_code == payload.category_code,
            func.upper(models.FeeDefinition.currency_code) == curr
        ).first() or query.filter(
            models.FeeDefinition.category_code == payload.category_code
        ).first()

    # Generic fallback if not found by exact criteria
    if not fee_def and payload.fee_definition_code:
        fee_def = query.filter(
            models.FeeDefinition.code.ilike(f"%{payload.fee_definition_code.strip()}%")
        ).first()

    if not fee_def:
        return schemas.FeeCalculationResponse(
            base_fee=Decimal("0.0"),
            tax_amount=Decimal("0.0"),
            total_fee=Decimal("0.0"),
            calculation_breakdown="No active fee rule configured for this operation (Free / Zero Fee).",
            currency_code=payload.currency_code or "RWF"
        )

    amount = Decimal(str(payload.amount or 0))
    base_fee = Decimal("0.0")
    breakdown = ""

    if fee_def.fee_type_code == "FLAT":
        base_fee = Decimal(str(fee_def.flat_amount or 0))
        breakdown = f"Flat Fee: {base_fee:,.2f} {fee_def.currency_code}"

    elif fee_def.fee_type_code == "PERCENTAGE":
        rate = Decimal(str(fee_def.percentage_rate or 0))
        base_fee = (amount * rate) / Decimal("100.0")
        breakdown = f"Percentage Fee: {rate}% on {amount:,.2f} = {base_fee:,.2f} {fee_def.currency_code}"

    elif fee_def.fee_type_code in ("TIERED_FLAT", "TIERED_PERCENTAGE"):
        # Locate matching tier
        matched_tier = None
        for t in fee_def.tiers:
            t_min = Decimal(str(t.min_amount))
            t_max = Decimal(str(t.max_amount)) if t.max_amount is not None else None
            if amount >= t_min and (t_max is None or amount <= t_max):
                matched_tier = t
                break

        if matched_tier:
            if fee_def.fee_type_code == "TIERED_FLAT":
                base_fee = Decimal(str(matched_tier.fee_amount))
                breakdown = f"Tiered Flat Fee (Range {matched_tier.min_amount:,.2f} - {matched_tier.max_amount or 'Unlimited'}): {base_fee:,.2f} {fee_def.currency_code}"
            else:
                rate = Decimal(str(matched_tier.percentage_rate))
                base_fee = (amount * rate) / Decimal("100.0")
                breakdown = f"Tiered Percentage ({rate}% on {amount:,.2f}): {base_fee:,.2f} {fee_def.currency_code}"
        else:
            base_fee = Decimal(str(fee_def.flat_amount or 0))
            breakdown = f"Default fallback fee: {base_fee:,.2f} {fee_def.currency_code}"

    elif fee_def.fee_type_code == "HYBRID":
        flat = Decimal(str(fee_def.flat_amount or 0))
        rate = Decimal(str(fee_def.percentage_rate or 0))
        pct_part = (amount * rate) / Decimal("100.0")
        base_fee = flat + pct_part
        breakdown = f"Hybrid ({flat:,.2f} Flat + {rate}% Pct): {base_fee:,.2f} {fee_def.currency_code}"

    # If base fee is zero or configured as free, do not inflate with min_fee caps or taxes
    if base_fee <= Decimal("0.0"):
        return schemas.FeeCalculationResponse(
            base_fee=Decimal("0.00"),
            tax_amount=Decimal("0.00"),
            total_fee=Decimal("0.00"),
            calculation_breakdown=f"Zero Fee / Free ({fee_def.name})",
            currency_code=fee_def.currency_code,
            fee_definition_id=fee_def.id,
            fee_definition_code=fee_def.code
        )

    # Apply Min / Max caps (only when explicitly configured with positive value and fee is positive)
    if fee_def.min_fee is not None:
        min_cap = Decimal(str(fee_def.min_fee))
        if min_cap > Decimal("0.0") and base_fee < min_cap:
            breakdown += f" (Capped to Min Fee: {min_cap:,.2f})"
            base_fee = min_cap

    if fee_def.max_fee is not None:
        max_cap = Decimal(str(fee_def.max_fee))
        if max_cap > Decimal("0.0") and base_fee > max_cap:
            breakdown += f" (Capped to Max Fee: {max_cap:,.2f})"
            base_fee = max_cap

    # Calculate Tax if applicable
    tax_amount = Decimal("0.0")
    if fee_def.is_taxable and fee_def.tax_percentage:
        tax_rate = Decimal(str(fee_def.tax_percentage))
        tax_amount = (base_fee * tax_rate) / Decimal("100.0")
        breakdown += f" + {tax_rate}% VAT/Tax ({tax_amount:,.2f})"

    total_fee = base_fee + tax_amount

    return schemas.FeeCalculationResponse(
        base_fee=base_fee.quantize(Decimal("0.01")),
        tax_amount=tax_amount.quantize(Decimal("0.01")),
        total_fee=total_fee.quantize(Decimal("0.01")),
        calculation_breakdown=breakdown,
        currency_code=fee_def.currency_code,
        fee_definition_id=fee_def.id,
        fee_definition_code=fee_def.code
    )


def resolve_and_calculate_fee(
    db: Session,
    institution_id: uuid.UUID,
    operation_type: str,
    amount: Decimal,
    currency_code: str = "RWF",
    channel_code: Optional[str] = None
) -> Optional[schemas.FeeCalculationResponse]:
    """
    Universal helper to resolve the appropriate fee tariff for any core operation:
    - WITHDRAWAL / CASH_WITHDRAWAL -> WITHDRAWAL_COUNTER_RWF / TELLER_CASH
    - PAYMENT_ORDER / WIRE / RSWITCH -> INTERBANK_RSWITCH_TRANSFER / PAYMENT_CHANNEL
    - TRANSFER / INTERNAL_TRANSFER -> INTERNAL_TRANSFER_FEE
    - LOAN_PROCESSING -> LOAN_ORIGINATION_PROCESSING
    - MAINTENANCE -> ACCOUNT_MONTHLY_MAINTENANCE
    """
    seed_standard_fee_tariffs(db, institution_id)

    curr = (currency_code or "RWF").upper()
    op_upper = (operation_type or "").upper()

    query = db.query(models.FeeDefinition).filter(
        models.FeeDefinition.institution_id == institution_id,
        models.FeeDefinition.is_active == True
    )

    fee_def = None

    if op_upper in ("DEPOSIT", "CASH_DEPOSIT", "TELLER_DEPOSIT"):
        fee_def = query.filter(
            func.upper(models.FeeDefinition.currency_code) == curr,
            (
                models.FeeDefinition.code.ilike("%DEPOSIT%") |
                models.FeeDefinition.name.ilike("%DEPOSIT%") |
                models.FeeDefinition.code.ilike("%DEP%") |
                (models.FeeDefinition.code == "DC")
            )
        ).first() or query.filter(
            models.FeeDefinition.code.ilike("%DEPOSIT%") |
            models.FeeDefinition.name.ilike("%DEPOSIT%") |
            models.FeeDefinition.code.ilike("%DEP%") |
            (models.FeeDefinition.code == "DC")
        ).first()
        # If no deposit-specific fee rule exists, deposit is free / zero-fee. Do not fall back to withdrawal tariffs.

    elif op_upper in ("WITHDRAWAL", "CASH_WITHDRAWAL", "TELLER_WITHDRAWAL"):
        fee_def = query.filter(
            func.upper(models.FeeDefinition.currency_code) == curr,
            (
                models.FeeDefinition.code.ilike("%WITHDRAW%") |
                models.FeeDefinition.name.ilike("%WITHDRAW%") |
                models.FeeDefinition.code.ilike("%WDL%") |
                (models.FeeDefinition.code == "WC")
            )
        ).first() or query.filter(
            models.FeeDefinition.code.ilike("%WITHDRAW%") |
            models.FeeDefinition.name.ilike("%WITHDRAW%") |
            models.FeeDefinition.code.ilike("%WDL%") |
            (models.FeeDefinition.code == "WC")
        ).first() or query.filter(
            func.upper(models.FeeDefinition.currency_code) == curr,
            models.FeeDefinition.category_code == "TELLER_CASH",
            ~models.FeeDefinition.code.ilike("%DEPOSIT%"),
            ~models.FeeDefinition.name.ilike("%DEPOSIT%"),
            ~models.FeeDefinition.code.ilike("%DEP%"),
            models.FeeDefinition.code != "DC"
        ).first()

    elif op_upper in ("PAYMENT_ORDER", "PAYMENT", "WIRE_TRANSFER", "INTERBANK", "ACH", "RTGS", "SWIFT", "RSWITCH"):
        fee_def = query.filter(
            func.upper(models.FeeDefinition.currency_code) == curr,
            (models.FeeDefinition.category_code == "PAYMENT_CHANNEL") | (models.FeeDefinition.code.ilike("%TRANSFER%")) | (models.FeeDefinition.code.ilike("%PAYMENT%"))
        ).first() or query.filter(
            models.FeeDefinition.category_code == "PAYMENT_CHANNEL"
        ).first()

    elif op_upper in ("TRANSFER", "INTERNAL_TRANSFER", "ACCOUNT_TRANSFER"):
        fee_def = query.filter(
            func.upper(models.FeeDefinition.currency_code) == curr,
            (models.FeeDefinition.code.ilike("%INTERNAL%TRANSFER%") | (models.FeeDefinition.code == "INTERNAL_TRANSFER_FEE"))
        ).first() or query.filter(
            func.upper(models.FeeDefinition.currency_code) == curr,
            models.FeeDefinition.category_code == "TRANSACTION",
            models.FeeDefinition.code.ilike("%TRANSFER%")
        ).first() or query.filter(
            func.upper(models.FeeDefinition.currency_code) == curr,
            models.FeeDefinition.code.ilike("%TRANSFER%")
        ).first()

    elif op_upper in ("LOAN_PROCESSING", "LOAN_ORIGINATION", "LOAN_APPRAISAL"):
        fee_def = query.filter(
            models.FeeDefinition.category_code == "LOAN_PROCESSING"
        ).first()

    elif op_upper in ("ACCOUNT_MAINTENANCE", "MAINTENANCE", "LEDGER_FEE"):
        fee_def = query.filter(
            models.FeeDefinition.category_code == "ACCOUNT_MAINTENANCE"
        ).first()

    # If no specific tariff matches the operation, return None (zero fee). Do not fallback to arbitrary penalty tariffs like CHEQUE_RETURN_UNPAID.

    if fee_def:
        req = schemas.FeeCalculationRequest(
            fee_definition_id=fee_def.id,
            amount=amount,
            currency_code=currency_code,
            category_code=fee_def.category_code
        )
        calc = calculate_fee_tariff(db, institution_id, req)
        if calc and calc.total_fee > 0:
            return calc

    return None


# ── Fee Corrections & Maker-Checker Workflow ──

def create_fee_correction(
    db: Session,
    institution_id: uuid.UUID,
    maker_user: User,
    payload: schemas.FeeCorrectionCreate
) -> models.FeeCorrection:
    # Validate Account
    account = db.query(Account).filter(
        Account.id == payload.account_id,
        Account.institution_id == institution_id
    ).first()
    if not account:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer Account not found")

    # Validate Transaction if provided
    if payload.transaction_id:
        txn = db.query(Transaction).filter(
            Transaction.id == payload.transaction_id,
            Transaction.institution_id == institution_id
        ).first()
        if not txn:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Referenced Transaction not found")

    # Calculate Adjustment Amount (refund/waiver)
    adjustment = payload.original_fee_amount - payload.corrected_fee_amount
    if adjustment <= Decimal("0.0"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Corrected fee amount must be less than original fee amount to initiate refund/waiver adjustment."
        )

    corr_num = _generate_correction_number(db, institution_id)

    correction_obj = models.FeeCorrection(
        institution_id=institution_id,
        branch_id=maker_user.branch_id or account.branch_id,
        correction_number=corr_num,
        account_id=payload.account_id,
        transaction_id=payload.transaction_id,
        fee_definition_id=payload.fee_definition_id,
        correction_type_code=payload.correction_type_code,
        original_fee_amount=payload.original_fee_amount,
        corrected_fee_amount=payload.corrected_fee_amount,
        adjustment_amount=adjustment,
        currency_code=payload.currency_code,
        reason_code=payload.reason_code,
        reason_narrative=payload.reason_narrative,
        status_code="PENDING_APPROVAL",
        maker_user_id=maker_user.id
    )

    db.add(correction_obj)
    db.commit()
    db.refresh(correction_obj)
    return correction_obj


def approve_or_reject_fee_correction(
    db: Session,
    correction_id: uuid.UUID,
    institution_id: uuid.UUID,
    checker_user: User,
    payload: schemas.FeeCorrectionApproveReject
) -> models.FeeCorrection:
    corr = db.query(models.FeeCorrection).filter(
        models.FeeCorrection.id == correction_id,
        models.FeeCorrection.institution_id == institution_id
    ).first()
    if not corr:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fee correction request not found")

    if corr.status_code != "PENDING_APPROVAL":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot process correction request with status '{corr.status_code}'."
        )

    # Maker-Checker segregation of duties check
    if corr.maker_user_id == checker_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dual-Control Violation: You cannot approve/reject a fee correction request you initiated (Maker cannot be Checker)."
        )

    corr.checker_user_id = checker_user.id
    corr.checker_notes = payload.checker_notes
    corr.updated_at = datetime.utcnow()

    if payload.decision == "REJECT":
        corr.status_code = "REJECTED"
        db.commit()
        db.refresh(corr)
        return corr

    # ── APPROVE & POST REVERSAL LEDGER ENTRY ──
    corr.status_code = "APPROVED"

    account = db.query(Account).filter(Account.id == corr.account_id).first()
    if not account:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer Account not found")

    # 1. Credit Customer Account Balance
    bal = db.query(AccountBalance).filter(AccountBalance.account_id == corr.account_id).first()
    if bal:
        bal.available_balance = Decimal(str(bal.available_balance or 0)) + corr.adjustment_amount
        bal.ledger_balance = Decimal(str(bal.ledger_balance or 0)) + corr.adjustment_amount
        bal.as_of = datetime.utcnow()

    # 2. Record Customer Transaction
    rev_txn = Transaction(
        institution_id=institution_id,
        branch_id=corr.branch_id,
        account_id=corr.account_id,
        transaction_type_code="FEE_REFUND",
        transaction_type_domain="TRANSACTION_TYPE",
        channel_code="INTERNAL",
        channel_domain="TRANSACTION_CHANNEL",
        status_code="POSTED",
        status_domain="TRANSACTION_STATUS",
        direction_code="CREDIT",
        direction_domain="TRANSACTION_DIRECTION",
        amount=corr.adjustment_amount,
        currency_code=corr.currency_code,
        narrative=f"Fee Correction Refund [{corr.correction_number}]: {corr.reason_narrative}",
        value_date=date.today(),
        posted_at=datetime.utcnow()
    )
    db.add(rev_txn)
    db.flush()

    corr.posted_transaction_id = rev_txn.id

    db.add(AccountBalanceHistory(
        account_id=corr.account_id,
        balance=bal.available_balance if bal else corr.adjustment_amount,
        transaction_id=rev_txn.id,
        recorded_at=datetime.utcnow()
    ))

    # 3. Post Double-Entry General Ledger (GL) Journal Entry
    # Resolve Fee Income GL and Customer Deposits GL
    fee_gl_id = None
    if corr.fee_definition_id:
        fee_def = db.query(models.FeeDefinition).filter(models.FeeDefinition.id == corr.fee_definition_id).first()
        if fee_def:
            fee_gl_id = fee_def.income_gl_account_id

    if not fee_gl_id:
        # Fallback to general Fee Income GL
        fee_gl = db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == institution_id,
            ChartOfAccount.usage_type == "FEES_CHARGES"
        ).first()
        if fee_gl:
            fee_gl_id = fee_gl.id

    customer_deposit_gl_id = account.gl_account_id
    if not customer_deposit_gl_id:
        dep_gl = db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == institution_id,
            ChartOfAccount.usage_type == "ACCOUNT"
        ).first()
        if dep_gl:
            customer_deposit_gl_id = dep_gl.id

    if fee_gl_id and customer_deposit_gl_id:
        from app.gl.services import _post_lines_to_general_ledger
        journal = JournalEntry(
            institution_id=institution_id,
            branch_id=corr.branch_id,
            entry_number=f"JE-FEE-{corr.correction_number}",
            entry_date=date.today(),
            posted_at=datetime.utcnow(),
            currency_code=corr.currency_code,
            description=f"GL Reversal for Fee Correction {corr.correction_number}",
            status_code="POSTED"
        )
        db.add(journal)
        db.flush()

        # Debit: Fee Income (reduces earned fee income)
        db.add(JournalEntryLine(
            journal_entry_id=journal.id,
            gl_account_id=fee_gl_id,
            line_number=1,
            debit_amount=corr.adjustment_amount,
            credit_amount=Decimal("0"),
            narrative="Fee income correction debit"
        ))

        # Credit: Customer Deposits GL (increases customer liability/balance)
        db.add(JournalEntryLine(
            journal_entry_id=journal.id,
            gl_account_id=customer_deposit_gl_id,
            line_number=2,
            debit_amount=Decimal("0"),
            credit_amount=corr.adjustment_amount,
            narrative="Customer deposit balance credit"
        ))
        db.flush()
        _post_lines_to_general_ledger(db, journal)

    corr.status_code = "POSTED"
    corr.posted_at = datetime.utcnow()

    db.commit()
    db.refresh(corr)
    return corr


def get_fee_corrections(
    db: Session,
    institution_id: uuid.UUID,
    status_code: Optional[str] = None,
    account_id: Optional[uuid.UUID] = None
) -> List[Dict[str, Any]]:
    query = db.query(models.FeeCorrection).filter(models.FeeCorrection.institution_id == institution_id)
    if status_code:
        query = query.filter(models.FeeCorrection.status_code == status_code)
    if account_id:
        query = query.filter(models.FeeCorrection.account_id == account_id)

    corrections = query.order_by(desc(models.FeeCorrection.created_at)).all()
    results = []

    for c in corrections:
        acc = db.query(Account).filter(Account.id == c.account_id).first()
        holder = db.query(AccountHolder).filter(AccountHolder.account_id == c.account_id).first() if acc else None
        client = db.query(Client).filter(Client.id == holder.client_id).first() if holder else None

        maker = db.query(User).filter(User.id == c.maker_user_id).first() if c.maker_user_id else None
        checker = db.query(User).filter(User.id == c.checker_user_id).first() if c.checker_user_id else None
        fee_def = db.query(models.FeeDefinition).filter(models.FeeDefinition.id == c.fee_definition_id).first() if c.fee_definition_id else None
        txn = db.query(Transaction).filter(Transaction.id == c.transaction_id).first() if c.transaction_id else None

        client_full_name = None
        if client:
            client_full_name = (
                getattr(client, "display_name", None)
                or f"{getattr(client, 'f_name', '') or ''} {getattr(client, 'l_name', '') or ''}".strip()
                or None
            )

        results.append({
            "id": c.id,
            "institution_id": c.institution_id,
            "branch_id": c.branch_id,
            "correction_number": c.correction_number,
            "account_id": c.account_id,
            "account_number": acc.account_number if acc else None,
            "client_name": client_full_name or (acc.account_number if acc else None),
            "transaction_id": c.transaction_id,
            "transaction_reference": str(txn.id) if txn else None,
            "fee_definition_id": c.fee_definition_id,
            "fee_definition_name": fee_def.name if fee_def else None,
            "correction_type_code": c.correction_type_code,
            "original_fee_amount": c.original_fee_amount,
            "corrected_fee_amount": c.corrected_fee_amount,
            "adjustment_amount": c.adjustment_amount,
            "currency_code": c.currency_code,
            "reason_code": c.reason_code,
            "reason_narrative": c.reason_narrative,
            "status_code": c.status_code,
            "maker_user_id": c.maker_user_id,
            "maker_name": f"{maker.first_name} {maker.last_name}" if maker else None,
            "checker_user_id": c.checker_user_id,
            "checker_name": f"{checker.first_name} {checker.last_name}" if checker else None,
            "checker_notes": c.checker_notes,
            "posted_transaction_id": c.posted_transaction_id,
            "posted_at": c.posted_at,
            "created_at": c.created_at,
            "updated_at": c.updated_at
        })

    return results


def get_fee_stats(db: Session, institution_id: uuid.UUID) -> schemas.FeeStatsResponse:
    # Ensure any due completed monthly maintenance fees are automatically caught up
    try:
        charge_monthly_maintenance_fees(db, institution_id=institution_id, catch_up_missed_months=True)
    except Exception as e:
        print(f"[Monthly Maintenance Auto-Catchup Notice]: {e}")

    total_def = db.query(models.FeeDefinition).filter(models.FeeDefinition.institution_id == institution_id).count()
    active_def = db.query(models.FeeDefinition).filter(
        models.FeeDefinition.institution_id == institution_id,
        models.FeeDefinition.is_active == True
    ).count()

    pending_corr = db.query(models.FeeCorrection).filter(
        models.FeeCorrection.institution_id == institution_id,
        models.FeeCorrection.status_code == "PENDING_APPROVAL"
    ).count()

    refunded_sum = db.query(func.sum(models.FeeCorrection.adjustment_amount)).filter(
        models.FeeCorrection.institution_id == institution_id,
        models.FeeCorrection.status_code == "POSTED"
    ).scalar() or Decimal("0.0")

    maint_q = db.query(
        func.count(Transaction.id),
        func.coalesce(func.sum(Transaction.amount), Decimal("0.0"))
    ).filter(
        Transaction.institution_id == institution_id,
        Transaction.status_code == "POSTED",
        (
            Transaction.transaction_type_code.in_(["ACCOUNT_MAINTENANCE_FEE", "MAINTENANCE_FEE", "LEDGER_FEE"])
            | Transaction.external_reference.ilike("MAINT-FEE-%")
        )
    ).first()

    maint_count = int(maint_q[0] or 0) if maint_q else 0
    maint_sum = Decimal(str(maint_q[1] or 0)) if maint_q else Decimal("0.0")

    wait_q = db.query(
        func.count(models.WaitingFee.id),
        func.coalesce(func.sum(models.WaitingFee.total_fee), Decimal("0.0"))
    ).filter(
        models.WaitingFee.institution_id == institution_id,
        models.WaitingFee.status_code == "WAITING",
    ).first()

    wait_count = int(wait_q[0] or 0) if wait_q else 0
    wait_sum = Decimal(str(wait_q[1] or 0)) if wait_q else Decimal("0.0")

    return schemas.FeeStatsResponse(
        total_fee_definitions=total_def,
        active_fee_definitions=active_def,
        pending_corrections=pending_corr,
        total_refunded_amount=Decimal(str(refunded_sum)),
        currency_code="RWF",
        monthly_maintenance_charged_count=maint_count,
        monthly_maintenance_total_collected=maint_sum,
        waiting_maintenance_fees_count=wait_count,
        waiting_maintenance_fees_total=wait_sum,
    )


def seed_standard_fee_tariffs(db: Session, institution_id: uuid.UUID):
    """Seed comprehensive standard banking tariffs for an institution idempotently."""
    # Find GL accounts for fees & VAT
    fee_gl = db.query(ChartOfAccount).filter(
        ChartOfAccount.institution_id == institution_id,
        ChartOfAccount.usage_type == "FEES_CHARGES"
    ).first() or db.query(ChartOfAccount).filter(
        ChartOfAccount.institution_id == institution_id,
        ChartOfAccount.account_category_code == "INCOME"
    ).first()

    tax_gl = db.query(ChartOfAccount).filter(
        ChartOfAccount.institution_id == institution_id,
        ChartOfAccount.usage_type == "TAX_REGULATORY"
    ).first() or db.query(ChartOfAccount).filter(
        ChartOfAccount.institution_id == institution_id,
        ChartOfAccount.account_category_code == "LIABILITY"
    ).first()

    tariffs = [
        {
            "code": "DEPOSIT_COUNTER_RWF",
            "name": "Over-the-Counter Cash Deposit Processing Fee",
            "description": "Standard teller cashier cash deposit handling and processing tariff",
            "category_code": "TELLER_CASH",
            "fee_type_code": "TIERED_FLAT",
            "currency_code": "RWF",
            "is_taxable": True,
            "tax_percentage": Decimal("18.0"),
            "tiers": [
                {"tier_order": 1, "min_amount": Decimal("0.0"), "max_amount": Decimal("50000.0"), "fee_amount": Decimal("0.0"), "percentage_rate": Decimal("0.0")},
                {"tier_order": 2, "min_amount": Decimal("50001.0"), "max_amount": Decimal("500000.0"), "fee_amount": Decimal("200.0"), "percentage_rate": Decimal("0.0")},
                {"tier_order": 3, "min_amount": Decimal("500001.0"), "max_amount": Decimal("5000000.0"), "fee_amount": Decimal("500.0"), "percentage_rate": Decimal("0.0")},
                {"tier_order": 4, "min_amount": Decimal("5000001.0"), "max_amount": None, "fee_amount": Decimal("1000.0"), "percentage_rate": Decimal("0.0")},
            ]
        },
        {
            "code": "WITHDRAWAL_COUNTER_RWF",
            "name": "Over-the-Counter Cash Withdrawal Fee",
            "description": "Standard teller cashier cash withdrawal charge",
            "category_code": "TELLER_CASH",
            "fee_type_code": "TIERED_FLAT",
            "currency_code": "RWF",
            "is_taxable": True,
            "tax_percentage": Decimal("18.0"),
            "tiers": [
                {"tier_order": 1, "min_amount": Decimal("0.0"), "max_amount": Decimal("50000.0"), "fee_amount": Decimal("300.0"), "percentage_rate": Decimal("0.0")},
                {"tier_order": 2, "min_amount": Decimal("50001.0"), "max_amount": Decimal("500000.0"), "fee_amount": Decimal("1000.0"), "percentage_rate": Decimal("0.0")},
                {"tier_order": 3, "min_amount": Decimal("500001.0"), "max_amount": Decimal("5000000.0"), "fee_amount": Decimal("2500.0"), "percentage_rate": Decimal("0.0")},
                {"tier_order": 4, "min_amount": Decimal("5000001.0"), "max_amount": None, "fee_amount": Decimal("5000.0"), "percentage_rate": Decimal("0.0")},
            ]
        },
        {
            "code": "INTERBANK_RSWITCH_TRANSFER",
            "name": "National Switch (RSwitch eCash) Instant Transfer",
            "description": "Instant interbank retail payment switch transaction tariff",
            "category_code": "PAYMENT_CHANNEL",
            "fee_type_code": "TIERED_FLAT",
            "currency_code": "RWF",
            "is_taxable": True,
            "tax_percentage": Decimal("18.0"),
            "tiers": [
                {"tier_order": 1, "min_amount": Decimal("100.0"), "max_amount": Decimal("10000.0"), "fee_amount": Decimal("100.0"), "percentage_rate": Decimal("0.0")},
                {"tier_order": 2, "min_amount": Decimal("10001.0"), "max_amount": Decimal("100000.0"), "fee_amount": Decimal("250.0"), "percentage_rate": Decimal("0.0")},
                {"tier_order": 3, "min_amount": Decimal("100001.0"), "max_amount": Decimal("1000000.0"), "fee_amount": Decimal("500.0"), "percentage_rate": Decimal("0.0")},
                {"tier_order": 4, "min_amount": Decimal("1000001.0"), "max_amount": None, "fee_amount": Decimal("1000.0"), "percentage_rate": Decimal("0.0")},
            ]
        },
        {
            "code": "INTERNAL_TRANSFER_FEE",
            "name": "Internal Account-to-Account Transfer Tariff",
            "description": "Internal book transfer processing charge between CBS customer accounts",
            "category_code": "TRANSACTION",
            "fee_type_code": "FLAT",
            "currency_code": "RWF",
            "flat_amount": Decimal("200.0"),
            "is_taxable": True,
            "tax_percentage": Decimal("18.0")
        },
        {
            "code": "ACCOUNT_MONTHLY_MAINTENANCE",
            "name": "Monthly Current/Checking Account Maintenance Ledger Fee",
            "description": "Monthly recurring account ledger administration charge",
            "category_code": "ACCOUNT_MAINTENANCE",
            "fee_type_code": "FLAT",
            "currency_code": "RWF",
            "flat_amount": Decimal("1500.0"),
            "is_taxable": True,
            "tax_percentage": Decimal("18.0")
        },
        {
            "code": "LOAN_ORIGINATION_PROCESSING",
            "name": "Loan Processing & Appraisal Origination Tariff",
            "description": "One-time loan underwriting, KYC appraisal, and contract setup fee",
            "category_code": "LOAN_PROCESSING",
            "fee_type_code": "PERCENTAGE",
            "currency_code": "RWF",
            "percentage_rate": Decimal("2.0"),  # 2% of principal
            "min_fee": Decimal("10000.0"),
            "max_fee": Decimal("500000.0"),
            "is_taxable": False
        },
        {
            "code": "STATEMENT_PRINT_REQUEST",
            "name": "Official Bank Statement Printout / Certificate Fee",
            "description": "Stamped printed physical account statement charge",
            "category_code": "GENERAL",
            "fee_type_code": "FLAT",
            "currency_code": "RWF",
            "flat_amount": Decimal("2000.0"),
            "is_taxable": True,
            "tax_percentage": Decimal("18.0")
        },
        {
            "code": "CHEQUE_RETURN_UNPAID",
            "name": "Bounced / Dishonoured Cheque Penalty Fee",
            "description": "Penalty fee for unpaid cheque due to insufficient funds",
            "category_code": "TRANSACTION",
            "fee_type_code": "FLAT",
            "currency_code": "RWF",
            "flat_amount": Decimal("15000.0"),
            "is_taxable": False
        },
        {
            "code": "ATM_CARD_ISSUANCE_FEE",
            "name": "ATM Debit / Prepaid Card Request & Issuance Fee",
            "description": "Tariff collected when requesting or issuing a new ATM card",
            "category_code": "CARD_SERVICE",
            "fee_type_code": "FLAT",
            "currency_code": "RWF",
            "flat_amount": Decimal("5000.0"),
            "is_taxable": True,
            "tax_percentage": Decimal("18.0")
        },
        {
            "code": "CHEQUE_BOOK_REQUEST_FEE",
            "name": "Cheque Book Request & Issuance Tariff",
            "description": "Tariff collected when requesting a new cheque book",
            "category_code": "CHEQUE_SERVICE",
            "fee_type_code": "FLAT",
            "currency_code": "RWF",
            "flat_amount": Decimal("3000.0"),
            "is_taxable": True,
            "tax_percentage": Decimal("18.0")
        }
    ]

    added = False
    for t_def in tariffs:
        existing = db.query(models.FeeDefinition).filter(
            models.FeeDefinition.institution_id == institution_id,
            models.FeeDefinition.code == t_def["code"]
        ).first()

        if not existing:
            tiers_data = t_def.pop("tiers", [])
            fee_obj = models.FeeDefinition(
                institution_id=institution_id,
                income_gl_account_id=fee_gl.id if fee_gl else None,
                tax_gl_account_id=tax_gl.id if tax_gl else None,
                **t_def
            )
            db.add(fee_obj)
            db.flush()

            for t in tiers_data:
                db.add(models.FeeTier(
                    fee_definition_id=fee_obj.id,
                    **t
                ))
            added = True
        else:
            # Clean up unintended zero caps on existing records
            if existing.max_fee is not None and Decimal(str(existing.max_fee)) == Decimal("0.0"):
                existing.max_fee = None
                added = True
            if existing.min_fee is not None and Decimal(str(existing.min_fee)) == Decimal("0.0"):
                existing.min_fee = None
                added = True
            if not existing.income_gl_account_id and fee_gl:
                existing.income_gl_account_id = fee_gl.id
                added = True
            if not existing.tax_gl_account_id and tax_gl:
                existing.tax_gl_account_id = tax_gl.id
                added = True

    if added:
        db.commit()


def _last_day_of_month(year: int, month: int) -> date:
    import calendar
    _, last_day = calendar.monthrange(year, month)
    return date(year, month, last_day)


def _iter_months(start_dt: date, end_dt: date) -> List[tuple[int, int]]:
    months: List[tuple[int, int]] = []
    y, m = start_dt.year, start_dt.month
    while (y, m) <= (end_dt.year, end_dt.month):
        months.append((y, m))
        if m == 12:
            y += 1
            m = 1
        else:
            m += 1
    return months


def _resolve_maintenance_gl_accounts(db: Session, institution_id: uuid.UUID):
    default_fee_gl = (
        db.query(ChartOfAccount)
        .filter(
            ChartOfAccount.institution_id == institution_id,
            ChartOfAccount.code.in_(["4020", "4110"]),
            ChartOfAccount.is_postable == True,
        )
        .first()
        or db.query(ChartOfAccount)
        .filter(
            ChartOfAccount.institution_id == institution_id,
            ChartOfAccount.usage_type == "FEES_CHARGES",
            ChartOfAccount.is_postable == True,
        )
        .first()
    )

    default_tax_gl = (
        db.query(ChartOfAccount)
        .filter(
            ChartOfAccount.institution_id == institution_id,
            ChartOfAccount.code == "2230",
            ChartOfAccount.is_postable == True,
        )
        .first()
        or db.query(ChartOfAccount)
        .filter(
            ChartOfAccount.institution_id == institution_id,
            ChartOfAccount.usage_type == "TAX_REGULATORY",
            ChartOfAccount.is_postable == True,
        )
        .first()
    )
    return default_fee_gl, default_tax_gl


def _get_account_max_drawable(db: Session, account: Account, bal: AccountBalance) -> tuple[Decimal, Decimal]:
    from app.account.models import AccountProduct

    overdraft_allowed = False
    overdraft_limit = Decimal("0.0")
    if account.account_product_id:
        prod = db.query(AccountProduct).filter(AccountProduct.id == account.account_product_id).first()
        if prod:
            overdraft_allowed = bool(prod.overdraft_allowed)
            overdraft_limit = Decimal(str(prod.overdraft_limit or 0))

    current_ledger = Decimal(str(bal.ledger_balance or 0))
    max_drawable = current_ledger + (overdraft_limit if overdraft_allowed else Decimal("0.0"))
    return current_ledger, max_drawable


def _post_maintenance_fee_deduction(
    db: Session,
    institution_id: uuid.UUID,
    account: Account,
    bal: AccountBalance,
    fee_def: Optional[models.FeeDefinition],
    base_fee: Decimal,
    tax_amount: Decimal,
    total_fee: Decimal,
    currency_code: str,
    billing_period: str,
    ext_ref: str,
    processing_date: date,
    initiated_by: Optional[uuid.UUID] = None,
    default_fee_gl: Optional[ChartOfAccount] = None,
    default_tax_gl: Optional[ChartOfAccount] = None,
    narrative_prefix: str = "Monthly Account Maintenance Fee",
    breakdown_text: Optional[str] = None,
) -> Transaction:
    from app.account.services import recalculate_available_balance, AccountService
    from app.transactions.models import TransactionFee
    from app.gl.services import _post_lines_to_general_ledger

    if default_fee_gl is None or default_tax_gl is None:
        d_fee, d_tax = _resolve_maintenance_gl_accounts(db, institution_id)
        default_fee_gl = default_fee_gl or d_fee
        default_tax_gl = default_tax_gl or d_tax

    now_utc = datetime.utcnow()
    current_ledger = Decimal(str(bal.ledger_balance or 0))
    bal.ledger_balance = current_ledger - total_fee
    bal.as_of = now_utc
    recalculate_available_balance(db, account.id)

    fee_name = fee_def.name if fee_def else "Monthly Current Account Maintenance Fee"
    fee_code = fee_def.code if fee_def else "ACCOUNT_MONTHLY_MAINTENANCE"
    fee_id = fee_def.id if fee_def else uuid.UUID("00000000-0000-0000-0000-000000000000")

    narrative_str = f"{narrative_prefix} ({billing_period}) - {fee_name}"
    desc_str = f"{breakdown_text or fee_name} | Billing Period: {billing_period}"

    txn = Transaction(
        institution_id=institution_id,
        branch_id=account.branch_id,
        account_id=account.id,
        transaction_type_code="ACCOUNT_MAINTENANCE_FEE",
        transaction_type_domain="TRANSACTION_TYPE",
        channel_code="SYSTEM",
        channel_domain="TRANSACTION_CHANNEL",
        status_code="POSTED",
        status_domain="TRANSACTION_STATUS",
        direction_code="DEBIT",
        direction_domain="TRANSACTION_DIRECTION",
        amount=total_fee,
        currency_code=account.currency_code or currency_code or "RWF",
        narrative=narrative_str[:255],
        description=desc_str,
        value_date=processing_date,
        posted_at=now_utc,
        created_by=initiated_by,
        external_reference=ext_ref,
    )
    db.add(txn)
    db.flush()

    db.add(
        TransactionFee(
            transaction_id=txn.id,
            fee_type_id=fee_id,
            fee_code=fee_code[:100],
            fee_name=f"{fee_name} ({billing_period})"[:255],
            amount=total_fee,
            currency_code=account.currency_code or currency_code or "RWF",
        )
    )

    db.add(
        AccountBalanceHistory(
            account_id=account.id,
            balance=bal.ledger_balance,
            transaction_id=txn.id,
            recorded_at=now_utc,
        )
    )

    deposit_liab_gl_id = account.gl_account_id or AccountService.resolve_gl_account_id(
        db=db,
        institution_id=institution_id,
        account_type_code=account.account_type_code,
        account_product_id=account.account_product_id,
        currency_code=account.currency_code or "RWF",
    )
    fee_income_gl_id = (fee_def.income_gl_account_id if fee_def else None) or (default_fee_gl.id if default_fee_gl else None)
    tax_liab_gl_id = (fee_def.tax_gl_account_id if fee_def else None) or (default_tax_gl.id if default_tax_gl else None)

    if deposit_liab_gl_id and fee_income_gl_id:
        safe_suffix = ext_ref.replace("MAINT-FEE-", "").replace("-", "")[-14:]
        je_num = f"JE-MAINT-{safe_suffix}"
        existing_je = (
            db.query(JournalEntry)
            .filter(
                JournalEntry.institution_id == institution_id,
                JournalEntry.entry_number == je_num,
            )
            .first()
        )
        if not existing_je:
            je = JournalEntry(
                institution_id=institution_id,
                branch_id=account.branch_id,
                transaction_id=txn.id,
                entry_number=je_num,
                entry_date=processing_date,
                posted_at=now_utc,
                currency_code=account.currency_code or "RWF",
                description=f"{narrative_prefix} ({billing_period}) - Account {account.account_number}",
                status_code="DRAFT",
                created_by=initiated_by,
            )
            db.add(je)
            db.flush()

            db.add(
                JournalEntryLine(
                    journal_entry_id=je.id,
                    gl_account_id=deposit_liab_gl_id,
                    line_number=1,
                    debit_amount=total_fee,
                    credit_amount=Decimal("0.00"),
                    narrative=f"Customer Deposit Debit - Maintenance Fee ({billing_period}) - {account.account_number}",
                )
            )

            if tax_amount > Decimal("0.00") and tax_liab_gl_id:
                db.add(
                    JournalEntryLine(
                        journal_entry_id=je.id,
                        gl_account_id=fee_income_gl_id,
                        line_number=2,
                        debit_amount=Decimal("0.00"),
                        credit_amount=base_fee,
                        narrative=f"Account Maintenance Fee Income ({billing_period}) - {account.account_number}",
                    )
                )
                db.add(
                    JournalEntryLine(
                        journal_entry_id=je.id,
                        gl_account_id=tax_liab_gl_id,
                        line_number=3,
                        debit_amount=Decimal("0.00"),
                        credit_amount=tax_amount,
                        narrative=f"VAT Payable on Account Maintenance Fee ({billing_period}) - {account.account_number}",
                    )
                )
            else:
                db.add(
                    JournalEntryLine(
                        journal_entry_id=je.id,
                        gl_account_id=fee_income_gl_id,
                        line_number=2,
                        debit_amount=Decimal("0.00"),
                        credit_amount=total_fee,
                        narrative=f"Account Maintenance Fee Income ({billing_period}) - {account.account_number}",
                    )
                )

            db.flush()
            _post_lines_to_general_ledger(db, je)

    return txn


def charge_monthly_maintenance_fees(
    db: Session,
    institution_id: uuid.UUID,
    billing_month: Optional[str] = None,
    processing_date: Optional[date] = None,
    include_current_month: bool = False,
    account_id: Optional[uuid.UUID] = None,
    initiated_by: Optional[uuid.UUID] = None,
    catch_up_missed_months: bool = True,
    auto_commit: bool = True,
) -> schemas.MonthlyMaintenanceFeeChargeResponse:
    """
    Charge monthly account maintenance ledger fees strictly on active CURRENT accounts only:
    - Checks how many days past since the account was opened (`days_past = (processing_date - opened_date).days`).
    - Only charges once a full month (30 days per cycle) has elapsed (`days_past >= 30 * cycle_number`).
    - If account balance is sufficient, deducts the fee immediately and posts GL journal entries.
    - If account balance is zero / insufficient, records the fee in `waiting_fees` (`status_code='WAITING'`)
      so it is automatically deducted as soon as the account balance is recharged.
    """
    from datetime import timedelta
    from app.system.models import BusinessDate

    seed_standard_fee_tariffs(db, institution_id)

    if processing_date is None:
        bd = db.query(BusinessDate).filter(BusinessDate.institution_id == institution_id).first()
        processing_date = bd.current_date if bd and bd.current_date else date.today()

    maint_defs = (
        db.query(models.FeeDefinition)
        .filter(
            models.FeeDefinition.institution_id == institution_id,
            models.FeeDefinition.category_code == "ACCOUNT_MAINTENANCE",
            models.FeeDefinition.is_active == True,
        )
        .order_by(models.FeeDefinition.created_at.asc())
        .all()
    )

    if not maint_defs:
        return schemas.MonthlyMaintenanceFeeChargeResponse(currency_code="RWF")

    current_fee_def = next(
        (
            d for d in maint_defs
            if "CURRENT" in (d.code or "").upper()
            or "CURRENT" in (d.name or "").upper()
            or "CHECKING" in (d.name or "").upper()
            or d.code == "ACCOUNT_MONTHLY_MAINTENANCE"
        ),
        maint_defs[0],
    )

    # Strictly restrict monthly account maintenance fees to CURRENT accounts only
    if account_id:
        explicit_acc = db.query(Account).filter(
            Account.id == account_id,
            Account.institution_id == institution_id,
        ).first()
        if explicit_acc and (explicit_acc.account_type_code or "").upper() != "CURRENT":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Monthly account maintenance fee is strictly applicable to CURRENT accounts only "
                    f"(Account {explicit_acc.account_number} is {explicit_acc.account_type_code})."
                ),
            )

    acc_query = (
        db.query(Account, AccountBalance)
        .join(AccountBalance, AccountBalance.account_id == Account.id)
        .filter(
            Account.institution_id == institution_id,
            Account.status_code.in_(["0", "ACTIVE"]),
            func.upper(Account.account_type_code) == "CURRENT",
        )
    )
    if account_id:
        acc_query = acc_query.filter(Account.id == account_id)

    account_rows = acc_query.order_by(Account.opened_date.asc(), Account.account_number.asc()).all()
    default_fee_gl, default_tax_gl = _resolve_maintenance_gl_accounts(db, institution_id)

    items: List[schemas.MonthlyMaintenanceFeeItemOut] = []
    months_seen: set[str] = set()
    accounts_evaluated = len(account_rows)
    accounts_charged = 0
    already_charged_count = 0
    skipped_insufficient = 0
    added_to_waiting_count = 0
    total_fee_collected = Decimal("0.00")
    total_tax_collected = Decimal("0.00")
    has_db_writes = False

    for account, bal in account_rows:
        if (account.account_type_code or "").upper() != "CURRENT":
            continue
        fee_def = current_fee_def
        if not fee_def:
            continue

        client = db.query(Client).filter(Client.id == account.client_id).first()
        client_name = None
        if client:
            client_name = (
                getattr(client, "display_name", None)
                or f"{getattr(client, 'f_name', '') or ''} {getattr(client, 'l_name', '') or ''}".strip()
                or None
            )

        opened_dt = account.opened_date or (account.created_at.date() if account.created_at else processing_date)
        days_past = max(0, (processing_date - opened_dt).days)
        completed_months = days_past // 30

        # Account has not reached 1 full month (30 days) yet
        if completed_months < 1:
            continue

        # Count already-posted maintenance fee transactions for this account
        posted_maint_txns = (
            db.query(Transaction)
            .filter(
                Transaction.institution_id == institution_id,
                Transaction.account_id == account.id,
                Transaction.status_code != "REVERSED",
                (
                    Transaction.transaction_type_code.in_(["ACCOUNT_MAINTENANCE_FEE", "MAINTENANCE_FEE", "LEDGER_FEE"])
                    | Transaction.external_reference.ilike("MAINT-FEE-%")
                ),
            )
            .order_by(Transaction.posted_at.asc(), Transaction.created_at.asc())
            .all()
        )
        posted_refs = {t.external_reference for t in posted_maint_txns if t.external_reference}

        if catch_up_missed_months:
            target_cycles = list(range(1, completed_months + 1))
        else:
            target_cycles = [completed_months]

        for cycle_num in target_cycles:
            due_dt = opened_dt + timedelta(days=30 * cycle_num)
            ym = due_dt.strftime("%Y-%m")
            if billing_month and len(billing_month.strip()) >= 7:
                if ym != billing_month.strip()[:7]:
                    continue

            months_seen.add(ym)
            ext_ref = f"MAINT-FEE-{account.account_number}-M{cycle_num}"

            calc = calculate_fee_tariff(
                db,
                institution_id,
                schemas.FeeCalculationRequest(
                    fee_definition_id=fee_def.id,
                    amount=max(Decimal(str(bal.ledger_balance or 0)), Decimal("0.0")),
                    currency_code=account.currency_code or fee_def.currency_code or "RWF",
                ),
            )
            if not calc or calc.total_fee <= Decimal("0.0"):
                continue

            existing_txn = None
            if ext_ref in posted_refs:
                existing_txn = next((t for t in posted_maint_txns if t.external_reference == ext_ref), None)
            elif len(posted_maint_txns) >= cycle_num:
                existing_txn = posted_maint_txns[cycle_num - 1]

            if existing_txn:
                already_charged_count += 1
                items.append(
                    schemas.MonthlyMaintenanceFeeItemOut(
                        account_id=account.id,
                        account_number=account.account_number,
                        account_type_code=account.account_type_code,
                        client_name=client_name,
                        billing_month=ym,
                        days_past=days_past,
                        base_fee=calc.base_fee,
                        tax_amount=calc.tax_amount,
                        total_fee=calc.total_fee,
                        currency_code=calc.currency_code,
                        status="ALREADY_CHARGED",
                        transaction_id=existing_txn.id,
                        reference=existing_txn.external_reference or str(existing_txn.id)[:8].upper(),
                        narrative=existing_txn.narrative,
                        charged_at=existing_txn.posted_at or existing_txn.created_at,
                    )
                )
                continue

            current_ledger, max_drawable = _get_account_max_drawable(db, account, bal)
            existing_waiting = (
                db.query(models.WaitingFee)
                .filter(models.WaitingFee.reference == ext_ref)
                .first()
            )

            if max_drawable < calc.total_fee:
                skipped_insufficient += 1
                if not existing_waiting:
                    wf = models.WaitingFee(
                        institution_id=institution_id,
                        branch_id=account.branch_id,
                        account_id=account.id,
                        fee_definition_id=fee_def.id,
                        fee_code=fee_def.code,
                        fee_name=fee_def.name,
                        billing_period=ym,
                        cycle_number=cycle_num,
                        due_date=due_dt,
                        days_past_when_assessed=days_past,
                        base_fee=calc.base_fee,
                        tax_amount=calc.tax_amount,
                        total_fee=calc.total_fee,
                        currency_code=account.currency_code or calc.currency_code or "RWF",
                        status_code="WAITING",
                        reference=ext_ref,
                        notes=(
                            f"Account {days_past} days past opening ({opened_dt}); "
                            f"balance {current_ledger:,.2f} {account.currency_code} insufficient for {calc.total_fee:,.2f}."
                        ),
                    )
                    db.add(wf)
                    has_db_writes = True
                    added_to_waiting_count += 1

                items.append(
                    schemas.MonthlyMaintenanceFeeItemOut(
                        account_id=account.id,
                        account_number=account.account_number,
                        account_type_code=account.account_type_code,
                        client_name=client_name,
                        billing_month=ym,
                        days_past=days_past,
                        base_fee=calc.base_fee,
                        tax_amount=calc.tax_amount,
                        total_fee=calc.total_fee,
                        currency_code=calc.currency_code,
                        status="ADDED_TO_WAITING_FEE",
                        reference=ext_ref,
                        narrative=(
                            f"Added to Waiting Fee ({ym}, {days_past}d past): "
                            f"Balance {current_ledger:,.2f} {account.currency_code} < Fee {calc.total_fee:,.2f}"
                        ),
                    )
                )
                continue

            # Sufficient balance -> deduct immediately
            txn = _post_maintenance_fee_deduction(
                db=db,
                institution_id=institution_id,
                account=account,
                bal=bal,
                fee_def=fee_def,
                base_fee=calc.base_fee,
                tax_amount=calc.tax_amount,
                total_fee=calc.total_fee,
                currency_code=calc.currency_code,
                billing_period=ym,
                ext_ref=ext_ref,
                processing_date=processing_date,
                initiated_by=initiated_by,
                default_fee_gl=default_fee_gl,
                default_tax_gl=default_tax_gl,
                breakdown_text=calc.calculation_breakdown,
            )

            if existing_waiting and existing_waiting.status_code == "WAITING":
                existing_waiting.status_code = "DEDUCTED"
                existing_waiting.deducted_transaction_id = txn.id
                existing_waiting.deducted_at = datetime.utcnow()

            has_db_writes = True
            accounts_charged += 1
            total_fee_collected += calc.total_fee
            total_tax_collected += calc.tax_amount

            items.append(
                schemas.MonthlyMaintenanceFeeItemOut(
                    account_id=account.id,
                    account_number=account.account_number,
                    account_type_code=account.account_type_code,
                    client_name=client_name,
                    billing_month=ym,
                    days_past=days_past,
                    base_fee=calc.base_fee,
                    tax_amount=calc.tax_amount,
                    total_fee=calc.total_fee,
                    currency_code=calc.currency_code,
                    status="CHARGED",
                    transaction_id=txn.id,
                    reference=ext_ref,
                    narrative=txn.narrative,
                    charged_at=txn.posted_at,
                )
            )

    if auto_commit and has_db_writes:
        db.commit()
    else:
        db.flush()

    return schemas.MonthlyMaintenanceFeeChargeResponse(
        billing_months_processed=sorted(months_seen),
        accounts_evaluated=accounts_evaluated,
        accounts_charged=accounts_charged,
        already_charged_count=already_charged_count,
        skipped_insufficient_funds=skipped_insufficient,
        added_to_waiting_count=added_to_waiting_count,
        total_fee_collected=total_fee_collected,
        total_tax_collected=total_tax_collected,
        currency_code="RWF",
        items=items,
    )


def collect_waiting_fees_for_account(
    db: Session,
    account_id: uuid.UUID,
    processing_date: Optional[date] = None,
    initiated_by: Optional[uuid.UUID] = None,
    auto_commit: bool = True,
) -> List[schemas.MonthlyMaintenanceFeeItemOut]:
    """
    Automatically deduct any pending `WAITING` maintenance fees for a CURRENT account
    when its balance is recharged (or when manually triggered).
    """
    from app.system.models import BusinessDate

    account = db.query(Account).filter(Account.id == account_id).first()
    if not account or (account.account_type_code or "").upper() != "CURRENT":
        return []
    if account.status_code not in ("0", "ACTIVE"):
        return []

    waiting_rows = (
        db.query(models.WaitingFee)
        .filter(
            models.WaitingFee.account_id == account.id,
            models.WaitingFee.status_code == "WAITING",
        )
        .order_by(models.WaitingFee.due_date.asc(), models.WaitingFee.cycle_number.asc(), models.WaitingFee.created_at.asc())
        .all()
    )
    if not waiting_rows:
        return []

    bal = db.query(AccountBalance).filter(AccountBalance.account_id == account.id).first()
    if not bal:
        return []

    if processing_date is None:
        bd = db.query(BusinessDate).filter(BusinessDate.institution_id == account.institution_id).first()
        processing_date = bd.current_date if bd and bd.current_date else date.today()

    default_fee_gl, default_tax_gl = _resolve_maintenance_gl_accounts(db, account.institution_id)
    collected: List[schemas.MonthlyMaintenanceFeeItemOut] = []

    for wf in waiting_rows:
        _, max_drawable = _get_account_max_drawable(db, account, bal)
        total_fee = Decimal(str(wf.total_fee or 0))
        if total_fee <= Decimal("0.0"):
            continue
        if max_drawable < total_fee:
            break

        fee_def = (
            db.query(models.FeeDefinition).filter(models.FeeDefinition.id == wf.fee_definition_id).first()
            if wf.fee_definition_id
            else None
        )
        txn = _post_maintenance_fee_deduction(
            db=db,
            institution_id=account.institution_id,
            account=account,
            bal=bal,
            fee_def=fee_def,
            base_fee=Decimal(str(wf.base_fee or 0)),
            tax_amount=Decimal(str(wf.tax_amount or 0)),
            total_fee=total_fee,
            currency_code=wf.currency_code or account.currency_code or "RWF",
            billing_period=wf.billing_period,
            ext_ref=wf.reference,
            processing_date=processing_date,
            initiated_by=initiated_by,
            default_fee_gl=default_fee_gl,
            default_tax_gl=default_tax_gl,
            narrative_prefix="Waiting Maintenance Fee Deducted",
            breakdown_text=f"Collected waiting maintenance fee upon account recharge ({wf.billing_period})",
        )
        wf.status_code = "DEDUCTED"
        wf.deducted_transaction_id = txn.id
        wf.deducted_at = datetime.utcnow()
        wf.updated_at = datetime.utcnow()

        collected.append(
            schemas.MonthlyMaintenanceFeeItemOut(
                account_id=account.id,
                account_number=account.account_number,
                account_type_code=account.account_type_code,
                billing_month=wf.billing_period,
                days_past=wf.days_past_when_assessed,
                base_fee=Decimal(str(wf.base_fee or 0)),
                tax_amount=Decimal(str(wf.tax_amount or 0)),
                total_fee=total_fee,
                currency_code=wf.currency_code or "RWF",
                status="DEDUCTED_FROM_WAITING",
                transaction_id=txn.id,
                reference=wf.reference,
                narrative=txn.narrative,
                charged_at=txn.posted_at,
            )
        )

    if collected:
        if auto_commit:
            db.commit()
        else:
            db.flush()

    return collected


def list_waiting_fees(
    db: Session,
    institution_id: uuid.UUID,
    status_code: Optional[str] = None,
    account_id: Optional[uuid.UUID] = None,
    limit: int = 100,
) -> List[schemas.WaitingFeeResponse]:
    query = (
        db.query(models.WaitingFee, Account, AccountBalance)
        .join(Account, Account.id == models.WaitingFee.account_id)
        .outerjoin(AccountBalance, AccountBalance.account_id == Account.id)
        .filter(models.WaitingFee.institution_id == institution_id)
    )
    if status_code:
        query = query.filter(models.WaitingFee.status_code == status_code.upper())
    if account_id:
        query = query.filter(models.WaitingFee.account_id == account_id)

    rows = query.order_by(models.WaitingFee.created_at.desc()).limit(limit).all()
    results: List[schemas.WaitingFeeResponse] = []

    for wf, account, bal in rows:
        client = db.query(Client).filter(Client.id == account.client_id).first()
        client_name = None
        if client:
            client_name = (
                getattr(client, "display_name", None)
                or f"{getattr(client, 'f_name', '') or ''} {getattr(client, 'l_name', '') or ''}".strip()
                or None
            )

        results.append(
            schemas.WaitingFeeResponse(
                id=wf.id,
                institution_id=wf.institution_id,
                branch_id=wf.branch_id,
                account_id=wf.account_id,
                account_number=account.account_number,
                account_type_code=account.account_type_code,
                client_name=client_name,
                current_balance=Decimal(str(bal.ledger_balance or 0)) if bal else Decimal("0.0"),
                fee_definition_id=wf.fee_definition_id,
                fee_code=wf.fee_code,
                fee_name=wf.fee_name,
                billing_period=wf.billing_period,
                cycle_number=wf.cycle_number,
                due_date=wf.due_date,
                days_past_when_assessed=wf.days_past_when_assessed,
                base_fee=Decimal(str(wf.base_fee or 0)),
                tax_amount=Decimal(str(wf.tax_amount or 0)),
                total_fee=Decimal(str(wf.total_fee or 0)),
                currency_code=wf.currency_code,
                status_code=wf.status_code,
                reference=wf.reference,
                deducted_transaction_id=wf.deducted_transaction_id,
                deducted_at=wf.deducted_at,
                notes=wf.notes,
                created_at=wf.created_at,
                updated_at=wf.updated_at,
            )
        )

    return results


def list_monthly_maintenance_fee_history(
    db: Session,
    institution_id: uuid.UUID,
    billing_month: Optional[str] = None,
    limit: int = 100,
) -> List[schemas.MonthlyMaintenanceFeeItemOut]:
    """List posted monthly account maintenance fee transactions across customer accounts."""
    query = (
        db.query(Transaction, Account)
        .join(Account, Account.id == Transaction.account_id)
        .filter(
            Transaction.institution_id == institution_id,
            Transaction.status_code == "POSTED",
            func.upper(Account.account_type_code) == "CURRENT",
            (
                Transaction.transaction_type_code.in_(["ACCOUNT_MAINTENANCE_FEE", "MAINTENANCE_FEE", "LEDGER_FEE"])
                | Transaction.external_reference.ilike("MAINT-FEE-%")
            ),
        )
    )
    if billing_month:
        ym = billing_month.strip()[:7]
        query = query.filter(
            (Transaction.external_reference.ilike(f"%{ym}%"))
            | (Transaction.narrative.ilike(f"%{ym}%"))
        )

    rows = query.order_by(Transaction.posted_at.desc(), Transaction.created_at.desc()).limit(limit).all()
    out: List[schemas.MonthlyMaintenanceFeeItemOut] = []

    for txn, account in rows:
        client = db.query(Client).filter(Client.id == account.client_id).first()
        client_name = None
        if client:
            client_name = (
                getattr(client, "display_name", None)
                or f"{getattr(client, 'f_name', '') or ''} {getattr(client, 'l_name', '') or ''}".strip()
                or None
            )

        ext_ref = txn.external_reference or ""
        ym = txn.value_date.strftime("%Y-%m") if txn.value_date else ""
        if ext_ref.startswith("MAINT-FEE-") and len(ext_ref) >= 7:
            ym = ext_ref[-7:]

        total_amt = Decimal(str(txn.amount or 0)).quantize(Decimal("0.01"))
        # Derive base fee and 18% VAT split if taxable
        base_amt = (total_amt / Decimal("1.18")).quantize(Decimal("0.01"))
        tax_amt = (total_amt - base_amt).quantize(Decimal("0.01"))

        out.append(
            schemas.MonthlyMaintenanceFeeItemOut(
                account_id=account.id,
                account_number=account.account_number,
                account_type_code=account.account_type_code,
                client_name=client_name,
                billing_month=ym,
                base_fee=base_amt,
                tax_amount=tax_amt,
                total_fee=total_amt,
                currency_code=txn.currency_code or account.currency_code or "RWF",
                status="CHARGED",
                transaction_id=txn.id,
                reference=ext_ref or str(txn.id)[:8].upper(),
                narrative=txn.narrative,
                charged_at=txn.posted_at or txn.created_at,
            )
        )

    return out


def collect_service_fee_from_account(
    institution_id: uuid.UUID,
    account_id: uuid.UUID,
    category_code: str,
    default_fee_code: str,
    reference: str,
    description: str,
    user_id: Optional[uuid.UUID] = None,
    waive_fee: bool = False,
    basis_amount: Decimal = Decimal("1"),
) -> dict:
    """Resolve tarification for a service request (ATM/Cheque) and debit the customer account."""
    from app.database import CrossServiceSessionLocal
    from app.account.models import Account, AccountBalance
    from app.transactions.models import Transaction

    with CrossServiceSessionLocal() as cross_db:
        acc = cross_db.query(Account).filter(Account.id == account_id).first()
        if not acc:
            raise HTTPException(status_code=404, detail="Account not found")
        currency = getattr(acc, "currency_code", None) or "RWF"

        calc = calculate_fee_tariff(
            cross_db,
            institution_id,
            schemas.FeeCalculationRequest(
                amount=basis_amount,
                category_code=category_code,
                fee_definition_code=default_fee_code,
                currency_code=currency,
            ),
        )

        fee_label = getattr(calc, "fee_definition_name", None) or calc.fee_definition_code or description
        total_fee = Decimal(str(calc.total_fee or 0))
        if waive_fee or total_fee <= 0:
            return {
                "fee_amount": Decimal("0"),
                "base_fee": Decimal("0"),
                "tax_amount": Decimal("0"),
                "fee_code": calc.fee_definition_code or default_fee_code,
                "fee_name": fee_label,
                "currency_code": currency,
                "waived": bool(waive_fee),
            }

        bal = cross_db.query(AccountBalance).filter(AccountBalance.account_id == account_id).first()
        avail = Decimal(str((bal.available_balance if bal else 0) or 0))
        if avail < total_fee:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient account balance ({avail:,.2f} {currency}) to collect {fee_label} ({total_fee:,.2f} {currency})",
            )

        bal.available_balance = avail - total_fee
        bal.ledger_balance = Decimal(str(bal.ledger_balance or 0)) - total_fee

        now = datetime.utcnow()
        txn = Transaction(
            id=uuid.uuid4(),
            institution_id=institution_id,
            branch_id=acc.branch_id,
            account_id=account_id,
            transaction_type_code="FEE",
            amount=total_fee,
            currency_code=currency,
            external_reference=reference,
            narrative=f"{fee_label}: {description}",
            status_code="POSTED",
            posted_by=user_id,
            posted_at=now,
            value_date=now.date(),
        )
        cross_db.add(txn)
        cross_db.commit()

        return {
            "fee_amount": total_fee,
            "base_fee": Decimal(str(calc.base_fee or 0)),
            "tax_amount": Decimal(str(calc.tax_amount or 0)),
            "fee_code": calc.fee_definition_code or default_fee_code,
            "fee_name": fee_label,
            "currency_code": currency,
            "waived": False,
        }

