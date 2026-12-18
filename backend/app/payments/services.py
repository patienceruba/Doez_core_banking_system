import calendar
import logging
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Optional, List
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from fastapi import HTTPException, status

from app.payments import models, schemas
from app.account.models import Account, AccountBalance, AccountFreeze
from app.transactions.services import create_transaction, post_transfer as execute_account_transfer
from app.transactions.schemas import TransactionCreate, TransferRequest


logger = logging.getLogger(__name__)


def _monthly_occurrence(year: int, month: int, day: int) -> date:
    return date(year, month, min(day, calendar.monthrange(year, month)[1]))


def _first_standing_order_date(start_date: date, frequency_code: str, schedule_day: int) -> date:
    if frequency_code == "WEEKLY":
        return start_date + timedelta(days=(schedule_day - start_date.weekday()) % 7)
    year, month = start_date.year, start_date.month
    occurrence = _monthly_occurrence(year, month, schedule_day)
    if occurrence < start_date:
        month += 1
        if month > 12:
            year += 1
            month = 1
        occurrence = _monthly_occurrence(year, month, schedule_day)
    return occurrence


def _next_standing_order_date(previous_date: date, frequency_code: str, schedule_day: int) -> date:
    if frequency_code == "WEEKLY":
        return previous_date + timedelta(days=7)
    month = previous_date.month + 1
    year = previous_date.year
    if month > 12:
        year += 1
        month = 1
    return _monthly_occurrence(year, month, schedule_day)


# ==================== PAYMENT CHANNELS ====================
def create_channel(db: Session, payload: schemas.PaymentChannelCreate) -> models.PaymentChannel:
    existing = db.query(models.PaymentChannel).filter(models.PaymentChannel.code == payload.code).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Payment channel with code '{payload.code}' already exists"
        )
    channel = models.PaymentChannel(**payload.model_dump())
    db.add(channel)
    db.commit()
    db.refresh(channel)
    return channel


def list_channels(db: Session, is_active: Optional[bool] = None) -> List[models.PaymentChannel]:
    query = db.query(models.PaymentChannel)
    if is_active is not None:
        query = query.filter(models.PaymentChannel.is_active == is_active)
    return query.order_by(models.PaymentChannel.name).all()


def get_channel(db: Session, channel_id: uuid.UUID) -> models.PaymentChannel:
    channel = db.query(models.PaymentChannel).filter(models.PaymentChannel.id == channel_id).first()
    if not channel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment channel not found")
    return channel


def update_channel(db: Session, channel_id: uuid.UUID, payload: schemas.PaymentChannelUpdate) -> models.PaymentChannel:
    channel = get_channel(db, channel_id)
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(channel, field, val)
    db.commit()
    db.refresh(channel)
    return channel


# ==================== PAYMENT PROVIDERS ====================
def create_provider(db: Session, payload: schemas.PaymentProviderCreate) -> models.PaymentProvider:
    existing = db.query(models.PaymentProvider).filter(
        models.PaymentProvider.institution_id == payload.institution_id,
        models.PaymentProvider.code == payload.code
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Payment provider with code '{payload.code}' already exists for this institution"
        )
    provider = models.PaymentProvider(**payload.model_dump())
    db.add(provider)
    db.commit()
    db.refresh(provider)
    return provider


def list_providers(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    provider_type_code: Optional[str] = None,
    is_active: Optional[bool] = None
) -> List[models.PaymentProvider]:
    query = db.query(models.PaymentProvider)
    if institution_id:
        query = query.filter(models.PaymentProvider.institution_id == institution_id)
    if provider_type_code:
        query = query.filter(models.PaymentProvider.provider_type_code == provider_type_code)
    if is_active is not None:
        query = query.filter(models.PaymentProvider.is_active == is_active)
    return query.order_by(models.PaymentProvider.name).all()


def get_provider(db: Session, provider_id: uuid.UUID) -> models.PaymentProvider:
    provider = db.query(models.PaymentProvider).filter(models.PaymentProvider.id == provider_id).first()
    if not provider:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment provider not found")
    return provider


# ==================== EXTERNAL PAYMENT ACCOUNTS ====================
def create_external_payment_account(db: Session, payload: schemas.ExternalPaymentAccountCreate) -> models.ExternalPaymentAccount:
    existing = db.query(models.ExternalPaymentAccount).filter(
        models.ExternalPaymentAccount.client_id == payload.client_id,
        models.ExternalPaymentAccount.provider_id == payload.provider_id,
        models.ExternalPaymentAccount.account_identifier == payload.account_identifier
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="External payment account already registered for this client and provider"
        )
    acc = models.ExternalPaymentAccount(**payload.model_dump())
    db.add(acc)
    db.commit()
    db.refresh(acc)
    return acc


def list_external_payment_accounts(db: Session, client_id: Optional[uuid.UUID] = None) -> List[models.ExternalPaymentAccount]:
    query = db.query(models.ExternalPaymentAccount)
    if client_id:
        query = query.filter(models.ExternalPaymentAccount.client_id == client_id)
    return query.order_by(models.ExternalPaymentAccount.created_at.desc()).all()


def verify_external_payment_account(db: Session, account_id: uuid.UUID) -> models.ExternalPaymentAccount:
    acc = db.query(models.ExternalPaymentAccount).filter(models.ExternalPaymentAccount.id == account_id).first()
    if not acc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="External payment account not found")
    acc.is_verified = True
    acc.verified_at = datetime.utcnow()
    db.commit()
    db.refresh(acc)
    return acc


# ==================== PAYMENT ORDERS ====================
def create_payment_order(db: Session, payload: schemas.PaymentOrderCreate) -> models.PaymentOrder:
    account = db.query(Account).filter(Account.id == payload.account_id).first()
    if not account:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")

    if account.status_code in ("2", "CLOSED", "3", "DORMANT", "1", "INACTIVE"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Account status is '{account.status_code}' and cannot initiate payment orders"
        )

    # Auto-resolve payment tariffs if not explicitly passed
    resolved_fees = list(payload.fees) if payload.fees else []
    if not resolved_fees and (not payload.fee_amount or Decimal(str(payload.fee_amount)) == 0):
        try:
            from app.fees.services import resolve_and_calculate_fee
            from app.payments.schemas import PaymentFeeCreate

            fee_calc = resolve_and_calculate_fee(
                db=db,
                institution_id=payload.institution_id,
                operation_type="PAYMENT_ORDER",
                amount=payload.amount,
                currency_code=payload.currency_code or account.currency_code,
            )
            if fee_calc and fee_calc.total_fee > 0:
                resolved_fees.append(
                    PaymentFeeCreate(
                        fee_type_id=fee_calc.fee_definition_id,
                        fee_code=fee_calc.fee_definition_code or "PAYMENT_FEE",
                        fee_name=fee_calc.calculation_breakdown or "Interbank Payment Channel Tariff",
                        amount=Decimal(str(fee_calc.total_fee)),
                        currency_code=fee_calc.currency_code or payload.currency_code or account.currency_code
                    )
                )
        except Exception as fe_err:
            print(f"[Payment Fee Auto Resolution Notice]: {fe_err}")

    # Calculate fees sum
    total_fee = Decimal("0")
    for f in resolved_fees:
        total_fee += Decimal(str(f.amount))

    # Verify client account has sufficient available balance for payment amount + fees
    total_required = Decimal(str(payload.amount)) + total_fee
    freeze = db.query(AccountFreeze).filter(
        AccountFreeze.account_id == account.id,
        AccountFreeze.released_at.is_(None)
    ).first()
    if freeze:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Account {account.account_number} is frozen: {freeze.reason}"
        )

    bal = db.query(AccountBalance).filter(AccountBalance.account_id == account.id).first()
    if not bal or Decimal(str(bal.available_balance)) < total_required:
        avail = bal.available_balance if bal else Decimal("0")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Insufficient available funds in account {account.account_number}. "
                f"Available: {Decimal(str(avail)):,.2f} {payload.currency_code or account.currency_code}, "
                f"Required: {total_required:,.2f} {payload.currency_code or account.currency_code} "
                f"(Amount: {Decimal(str(payload.amount)):,.2f} + Fee: {total_fee:,.2f})"
            )
        )

    order_num = f"ORD-{uuid.uuid4().hex[:10].upper()}"

    order = models.PaymentOrder(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id or account.branch_id,
        account_id=payload.account_id,
        order_number=order_num,
        order_type_code=payload.order_type_code,
        payment_channel_id=payload.payment_channel_id,
        beneficiary_name=payload.beneficiary_name,
        beneficiary_account=payload.beneficiary_account,
        beneficiary_bank=payload.beneficiary_bank,
        beneficiary_details=payload.beneficiary_details,
        external_payment_account_id=payload.external_payment_account_id,
        amount=payload.amount,
        currency_code=payload.currency_code,
        fee_amount=total_fee,
        status_code="DRAFT",
        scheduled_for=payload.scheduled_for,
        external_reference=payload.external_reference,
        created_by=payload.created_by
    )
    db.add(order)
    db.flush()

    for fee_in in resolved_fees:
        f = models.PaymentFee(
            payment_order_id=order.id,
            fee_type_id=fee_in.fee_type_id,
            fee_code=fee_in.fee_code,
            fee_name=fee_in.fee_name,
            amount=fee_in.amount,
            currency_code=fee_in.currency_code
        )
        db.add(f)

    # Initial history log
    hist = models.PaymentStatusHistory(
        payment_order_id=order.id,
        from_status_code=None,
        to_status_code="DRAFT",
        changed_by=payload.created_by,
        reason="Order created"
    )
    db.add(hist)

    db.commit()
    db.refresh(order)
    return order


def submit_payment_order(db: Session, order_id: uuid.UUID, submitted_by: uuid.UUID) -> models.PaymentOrder:
    order = (
        db.query(models.PaymentOrder)
        .filter(models.PaymentOrder.id == order_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment order not found")

    if order.status_code not in ("DRAFT", "PENDING"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot submit order with status {order.status_code}"
        )

    old_status = order.status_code
    order.status_code = "SUBMITTED"
    order.submitted_at = datetime.utcnow()

    hist = models.PaymentStatusHistory(
        payment_order_id=order.id,
        from_status_code=old_status,
        to_status_code="SUBMITTED",
        changed_by=submitted_by,
        reason="Payment order submitted for processing"
    )
    db.add(hist)
    db.commit()
    db.refresh(order)
    return order


def complete_payment_order(
    db: Session,
    order_id: uuid.UUID,
    provider_reference: Optional[str] = None,
    approved_by: Optional[uuid.UUID] = None
) -> models.PaymentOrder:
    order = (
        db.query(models.PaymentOrder)
        .filter(models.PaymentOrder.id == order_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment order not found")

    if order.status_code in ("COMPLETED", "SETTLED", "CANCELLED", "REVERSED", "FAILED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot complete order in state {order.status_code}"
        )
    if order.status_code not in ("SUBMITTED", "PENDING_APPROVAL"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Payment orders must be submitted and supervisor-approved before settlement."
        )

    # Dual-Control Maker-Checker Check
    if approved_by and order.created_by and approved_by == order.created_by:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dual-Control Violation: Maker-Checker policy prohibits the maker who created this payment order from approving/settling it. Another authorized checker must approve."
        )

    # Build Transaction Fee Items from Order Fees
    from app.transactions.schemas import TransactionFeeCreate
    fee_items = []
    if order.fees:
        for f in order.fees:
            fee_items.append(
                TransactionFeeCreate(
                    fee_type_id=f.fee_type_id,
                    fee_code=f.fee_code,
                    fee_name=f.fee_name,
                    amount=f.amount,
                    currency_code=f.currency_code or order.currency_code
                )
            )
    elif order.fee_amount and Decimal(str(order.fee_amount)) > 0:
        fee_items.append(
            TransactionFeeCreate(
                fee_type_id=uuid.UUID("00000000-0000-0000-0000-000000000000"),
                fee_code="PAYMENT_FEE",
                fee_name="Payment Processing Fee",
                amount=Decimal(str(order.fee_amount)),
                currency_code=order.currency_code
            )
        )

    # Create debit transaction for the payment amount + fees
    txn_in = TransactionCreate(
        institution_id=order.institution_id,
        branch_id=order.branch_id,
        account_id=order.account_id,
        transaction_type_code="PAYMENT_ORDER",
        channel_code="PAYMENT_GATEWAY",
        direction_code="DEBIT",
        amount=order.amount,
        currency_code=order.currency_code,
        narrative=f"Payment Order {order.order_number} to {order.beneficiary_name}",
        external_reference=f"PAY-{order.order_number}",
        fees=fee_items,
        created_by=approved_by or order.created_by,
        auto_post=True
    )
    from app.transactions.models import Transaction

    transaction_reference = f"PAY-{order.order_number}"
    txn = db.query(Transaction).filter(
        Transaction.institution_id == order.institution_id,
        Transaction.external_reference == transaction_reference,
        Transaction.direction_code == "DEBIT",
    ).first()
    if not txn:
        txn = create_transaction(db, txn_in)

    old_status = order.status_code
    order.status_code = "COMPLETED"
    order.completed_at = datetime.utcnow()
    order.transaction_id = txn.id
    order.approved_by = approved_by
    if provider_reference:
        order.provider_reference = provider_reference

    hist = models.PaymentStatusHistory(
        payment_order_id=order.id,
        from_status_code=old_status,
        to_status_code="COMPLETED",
        changed_by=approved_by or order.created_by,
        reason=f"Payment settled successfully. Txn ID: {txn.id}"
    )
    db.add(hist)

    db.commit()
    db.refresh(order)
    return order


def fail_payment_order(db: Session, order_id: uuid.UUID, reason: str, failed_by: Optional[uuid.UUID] = None) -> models.PaymentOrder:
    order = (
        db.query(models.PaymentOrder)
        .filter(models.PaymentOrder.id == order_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment order not found")

    if order.status_code in ("COMPLETED", "SETTLED", "CANCELLED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot fail order in state {order.status_code}"
        )
    if order.status_code not in ("SUBMITTED", "PENDING_APPROVAL"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only submitted payment orders can be rejected."
        )
    if failed_by and order.created_by and failed_by == order.created_by:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The person who created a payment order cannot reject it."
        )

    old_status = order.status_code
    order.status_code = "FAILED"
    order.failed_at = datetime.utcnow()
    order.failure_reason = reason

    hist = models.PaymentStatusHistory(
        payment_order_id=order.id,
        from_status_code=old_status,
        to_status_code="FAILED",
        changed_by=failed_by,
        reason=f"Payment failed: {reason}"
    )
    db.add(hist)
    db.commit()
    db.refresh(order)
    return order


def get_payment_order(db: Session, order_id: uuid.UUID) -> models.PaymentOrder:
    order = db.query(models.PaymentOrder).filter(models.PaymentOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment order not found")
    return order


def list_payment_orders(
    db: Session,
    account_id: Optional[uuid.UUID] = None,
    institution_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    skip: int = 0,
    limit: int = 100
) -> List[models.PaymentOrder]:
    query = db.query(models.PaymentOrder)
    if account_id:
        query = query.filter(models.PaymentOrder.account_id == account_id)
    if institution_id:
        query = query.filter(models.PaymentOrder.institution_id == institution_id)
    if status_code:
        query = query.filter(models.PaymentOrder.status_code == status_code)
    return query.order_by(models.PaymentOrder.created_at.desc()).offset(skip).limit(limit).all()


# ==================== TRANSFERS ====================
def create_transfer_record(db: Session, payload: schemas.TransferCreate) -> models.Transfer:
    if payload.transfer_type_code == "INTERNAL" or payload.to_account_id is not None:
        source = db.query(Account).filter(Account.id == payload.from_account_id).first()
        destination = db.query(Account).filter(Account.id == payload.to_account_id).first()
        if not source or not destination:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source or destination account not found")
        if source.institution_id != payload.institution_id or destination.institution_id != payload.institution_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Transfer accounts must belong to the selected institution")
        if source.currency_code != destination.currency_code or source.currency_code != payload.currency_code:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Transfer accounts and request must use the same currency")
        if source.id == destination.id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Source and destination accounts must be different")

    transfer = models.Transfer(
        institution_id=payload.institution_id,
        from_account_id=payload.from_account_id,
        to_account_id=payload.to_account_id,
        amount=payload.amount,
        fee_amount=payload.fee_amount or Decimal("0"),
        currency_code=payload.currency_code,
        transfer_type_code=payload.transfer_type_code,
        status_code="PENDING_APPROVAL",
        scheduled_for=payload.scheduled_for,
        external_reference=payload.external_reference,
        created_by=payload.created_by
    )
    db.add(transfer)
    db.flush()

    if payload.transfer_type_code == "INTERNAL" or payload.to_account_id is not None:
        internal = models.InternalTransfer(
            transfer_id=transfer.id,
            same_institution=payload.internal_details.same_institution if payload.internal_details else True,
            same_branch=payload.internal_details.same_branch if payload.internal_details else False,
            notes=payload.internal_details.notes if payload.internal_details else None
        )
        db.add(internal)
    elif payload.transfer_type_code == "EXTERNAL":
        external = models.ExternalTransfer(
            transfer_id=transfer.id,
            external_payment_account_id=payload.external_details.external_payment_account_id if payload.external_details else None,
            provider_id=payload.external_details.provider_id if payload.external_details else None,
            beneficiary_name=payload.external_details.beneficiary_name if payload.external_details else None,
            beneficiary_reference=payload.external_details.beneficiary_reference if payload.external_details else None,
            provider_reference=payload.external_details.provider_reference if payload.external_details else None,
            batch_reference=payload.external_details.batch_reference if payload.external_details else None
        )
        db.add(external)

    db.commit()
    db.refresh(transfer)
    return transfer


def get_transfer_record(db: Session, transfer_id: uuid.UUID) -> models.Transfer:
    transfer = db.query(models.Transfer).filter(models.Transfer.id == transfer_id).first()
    if not transfer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transfer not found")
    return transfer


def list_transfers(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    from_account_id: Optional[uuid.UUID] = None,
    to_account_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    skip: int = 0,
    limit: int = 100
) -> List[models.Transfer]:
    query = db.query(models.Transfer)
    if institution_id:
        query = query.filter(models.Transfer.institution_id == institution_id)
    if from_account_id:
        query = query.filter(models.Transfer.from_account_id == from_account_id)
    if to_account_id:
        query = query.filter(models.Transfer.to_account_id == to_account_id)
    if status_code:
        query = query.filter(models.Transfer.status_code == status_code)
    return query.order_by(models.Transfer.created_at.desc()).offset(skip).limit(limit).all()


def approve_transfer(db: Session, transfer_id: uuid.UUID, approved_by: uuid.UUID) -> models.Transfer:
    transfer = (
        db.query(models.Transfer)
        .filter(models.Transfer.id == transfer_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not transfer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transfer not found")
    if transfer.status_code != "PENDING_APPROVAL":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot approve transfer in state {transfer.status_code}")
    if transfer.created_by and transfer.created_by == approved_by:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="The person who created a transfer cannot approve it.")

    if not transfer.to_account_id:
        transfer.status_code = "APPROVED"
        transfer.approved_by = approved_by
        db.commit()
        db.refresh(transfer)
        return transfer

    reference = f"APR-{transfer.id.hex[:16].upper()}"
    from app.transactions.models import Transaction, TransactionFee

    debit = db.query(Transaction).filter(
        Transaction.institution_id == transfer.institution_id,
        Transaction.external_reference == f"{reference}-DR",
    ).first()
    credit = db.query(Transaction).filter(
        Transaction.institution_id == transfer.institution_id,
        Transaction.external_reference == f"{reference}-CR",
    ).first()
    if debit and credit:
        result_debit_id, result_credit_id = debit.id, credit.id
    else:
        result = execute_account_transfer(
            db,
            TransferRequest(
                institution_id=transfer.institution_id,
                source_account_id=transfer.from_account_id,
                destination_account_id=transfer.to_account_id,
                amount=transfer.amount,
                currency_code=transfer.currency_code,
                channel_code="INTERNAL_TRANSFER",
                narrative=f"Transfer {transfer.id}",
                external_reference=reference,
                created_by=approved_by,
            ),
        )
        result_debit_id, result_credit_id = result.debit_transaction_id, result.credit_transaction_id

    transfer.transaction_id = result_debit_id
    transfer.counterparty_transaction_id = result_credit_id
    transfer.status_code = "COMPLETED"
    transfer.completed_at = datetime.utcnow()
    transfer.approved_by = approved_by
    fee_rows = db.query(TransactionFee).filter(TransactionFee.transaction_id == result_debit_id).all()
    transfer.fee_amount = sum((Decimal(str(fee.amount)) for fee in fee_rows), Decimal("0"))
    db.commit()
    db.refresh(transfer)
    return transfer


def reject_transfer(
    db: Session,
    transfer_id: uuid.UUID,
    reason: str,
    rejected_by: uuid.UUID,
) -> models.Transfer:
    transfer = db.query(models.Transfer).filter(models.Transfer.id == transfer_id).with_for_update().first()
    if not transfer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transfer not found")
    if transfer.status_code != "PENDING_APPROVAL":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot reject transfer in state {transfer.status_code}")
    if transfer.created_by and transfer.created_by == rejected_by:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="The person who created a transfer cannot reject it.")
    transfer.status_code = "FAILED"
    transfer.failure_reason = f"Rejected by supervisor: {reason}"
    transfer.approved_by = rejected_by
    db.commit()
    db.refresh(transfer)
    return transfer


def create_standing_order(
    db: Session,
    payload: schemas.StandingOrderCreate,
    created_by: uuid.UUID,
) -> models.StandingOrder:
    if payload.from_account_id == payload.to_account_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Source and destination accounts must be different")
    if payload.end_date and payload.end_date < payload.start_date:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="End date cannot be before start date")
    if payload.frequency_code == "WEEKLY" and not 0 <= payload.schedule_day <= 6:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Weekly schedule_day must be Monday=0 through Sunday=6")
    if payload.frequency_code == "MONTHLY" and not 1 <= payload.schedule_day <= 31:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Monthly schedule_day must be between 1 and 31")

    source = db.query(Account).filter(Account.id == payload.from_account_id).first()
    destination = db.query(Account).filter(Account.id == payload.to_account_id).first()
    if not source or not destination:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source or destination account not found")
    if source.institution_id != payload.institution_id or destination.institution_id != payload.institution_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Standing-order accounts must belong to the selected institution")
    if source.currency_code != destination.currency_code or source.currency_code != payload.currency_code:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Standing-order accounts and request must use the same currency")
    if source.status_code in ("2", "CLOSED", "3", "DORMANT", "1", "INACTIVE"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Source account is not eligible for standing orders")
    if destination.status_code in ("2", "CLOSED", "3", "DORMANT", "1", "INACTIVE"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Destination account is not eligible for standing orders")

    order = models.StandingOrder(
        institution_id=payload.institution_id,
        from_account_id=payload.from_account_id,
        to_account_id=payload.to_account_id,
        amount=payload.amount,
        currency_code=payload.currency_code,
        frequency_code=payload.frequency_code,
        schedule_day=payload.schedule_day,
        start_date=payload.start_date,
        end_date=payload.end_date,
        next_execution_date=_first_standing_order_date(
            payload.start_date, payload.frequency_code, payload.schedule_day
        ),
        status_code="PENDING_APPROVAL",
        external_reference=payload.external_reference,
        notes=payload.notes,
        created_by=created_by,
    )
    db.add(order)
    db.commit()
    db.refresh(order)
    return order


def list_standing_orders(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    skip: int = 0,
    limit: int = 100,
) -> List[models.StandingOrder]:
    query = db.query(models.StandingOrder)
    if institution_id:
        query = query.filter(models.StandingOrder.institution_id == institution_id)
    if status_code:
        query = query.filter(models.StandingOrder.status_code == status_code)
    return query.order_by(models.StandingOrder.created_at.desc()).offset(skip).limit(limit).all()


def approve_standing_order(
    db: Session,
    standing_order_id: uuid.UUID,
    approved_by: uuid.UUID,
) -> models.StandingOrder:
    order = db.query(models.StandingOrder).filter(
        models.StandingOrder.id == standing_order_id
    ).with_for_update().first()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Standing order not found")
    if order.status_code != "PENDING_APPROVAL":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot approve standing order in state {order.status_code}")
    if order.created_by and order.created_by == approved_by:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="The person who created a standing order cannot approve it.")
    order.status_code = "ACTIVE"
    order.approved_by = approved_by
    db.commit()
    db.refresh(order)
    return order


def reject_standing_order(
    db: Session,
    standing_order_id: uuid.UUID,
    reason: str,
    rejected_by: uuid.UUID,
) -> models.StandingOrder:
    order = db.query(models.StandingOrder).filter(
        models.StandingOrder.id == standing_order_id
    ).with_for_update().first()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Standing order not found")
    if order.status_code != "PENDING_APPROVAL":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot reject standing order in state {order.status_code}")
    if order.created_by and order.created_by == rejected_by:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="The person who created a standing order cannot reject it.")
    order.status_code = "REJECTED"
    order.failure_reason = reason
    order.approved_by = rejected_by
    db.commit()
    db.refresh(order)
    return order


def set_standing_order_status(
    db: Session,
    standing_order_id: uuid.UUID,
    target_status: str,
) -> models.StandingOrder:
    order = db.query(models.StandingOrder).filter(
        models.StandingOrder.id == standing_order_id
    ).with_for_update().first()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Standing order not found")
    allowed = {
        "PAUSED": ("ACTIVE",),
        "ACTIVE": ("PAUSED",),
        "CANCELLED": ("PENDING_APPROVAL", "ACTIVE", "PAUSED"),
    }
    if order.status_code not in allowed.get(target_status, ()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot change standing order from {order.status_code} to {target_status}",
        )
    order.status_code = target_status
    if target_status == "ACTIVE":
        failed_execution = db.query(models.StandingOrderExecution).filter(
            models.StandingOrderExecution.standing_order_id == order.id,
            models.StandingOrderExecution.scheduled_date == order.next_execution_date,
            models.StandingOrderExecution.status_code == "FAILED",
        ).first()
        if failed_execution:
            next_date = _next_standing_order_date(
                failed_execution.scheduled_date,
                order.frequency_code,
                order.schedule_day,
            )
            if order.end_date and next_date > order.end_date:
                order.status_code = "COMPLETED"
                order.failure_reason = None
                db.commit()
                db.refresh(order)
                return order
            order.next_execution_date = next_date
        order.failure_reason = None
    db.commit()
    db.refresh(order)
    return order


def list_standing_order_executions(
    db: Session,
    standing_order_id: uuid.UUID,
    skip: int = 0,
    limit: int = 100,
) -> List[models.StandingOrderExecution]:
    order = db.query(models.StandingOrder.id).filter(
        models.StandingOrder.id == standing_order_id
    ).first()
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Standing order not found")
    return (
        db.query(models.StandingOrderExecution)
        .filter(models.StandingOrderExecution.standing_order_id == standing_order_id)
        .order_by(models.StandingOrderExecution.scheduled_date.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )


def _standing_order_reference(order_id: uuid.UUID, scheduled_date: date) -> str:
    return f"SO-{order_id.hex[:16].upper()}-{scheduled_date.strftime('%Y%m%d')}"


def _advance_standing_order(
    order: models.StandingOrder,
    execution: models.StandingOrderExecution,
    debit_transaction_id: uuid.UUID,
    credit_transaction_id: uuid.UUID,
    fee_amount: Decimal,
) -> None:
    now = datetime.utcnow()
    execution.status_code = "COMPLETED"
    execution.debit_transaction_id = debit_transaction_id
    execution.credit_transaction_id = credit_transaction_id
    execution.fee_amount = fee_amount
    execution.failure_reason = None
    execution.completed_at = now
    order.last_executed_at = now
    order.execution_count += 1
    order.failure_reason = None
    next_date = _next_standing_order_date(
        execution.scheduled_date, order.frequency_code, order.schedule_day
    )
    if order.end_date and next_date > order.end_date:
        order.status_code = "COMPLETED"
    else:
        order.next_execution_date = next_date


def _process_standing_order_occurrence(
    db: Session,
    order: models.StandingOrder,
    scheduled_date: date,
) -> None:
    from app.transactions.models import Transaction, TransactionFee

    now = datetime.utcnow()
    execution = db.query(models.StandingOrderExecution).filter(
        models.StandingOrderExecution.standing_order_id == order.id,
        models.StandingOrderExecution.scheduled_date == scheduled_date,
    ).first()
    reference = _standing_order_reference(order.id, scheduled_date)

    if (
        execution
        and execution.status_code == "COMPLETED"
        and execution.debit_transaction_id
        and execution.credit_transaction_id
    ):
        _advance_standing_order(
            order,
            execution,
            execution.debit_transaction_id,
            execution.credit_transaction_id,
            Decimal(str(execution.fee_amount or 0)),
        )
        db.commit()
        return

    if execution:
        debit = db.query(Transaction).filter(
            Transaction.institution_id == order.institution_id,
            Transaction.external_reference == f"{reference}-DR",
        ).first()
        credit = db.query(Transaction).filter(
            Transaction.institution_id == order.institution_id,
            Transaction.external_reference == f"{reference}-CR",
        ).first()
        if debit and credit:
            fees = db.query(TransactionFee).filter(TransactionFee.transaction_id == debit.id).all()
            fee_total = sum((Decimal(str(fee.amount)) for fee in fees), Decimal("0"))
            transfer = db.query(models.Transfer).filter(models.Transfer.id == execution.transfer_id).first()
            if transfer:
                transfer.status_code = "COMPLETED"
                transfer.transaction_id = debit.id
                transfer.counterparty_transaction_id = credit.id
                transfer.completed_at = now
                transfer.fee_amount = fee_total
            _advance_standing_order(order, execution, debit.id, credit.id, fee_total)
            db.commit()
            return
        if execution.attempted_at and (now - execution.attempted_at).total_seconds() < 600:
            return
        execution.status_code = "FAILED"
        execution.failure_reason = "Execution was interrupted; supervisor review is required before resuming."
        execution.completed_at = now
        order.status_code = "PAUSED"
        order.failure_reason = execution.failure_reason
        db.commit()
        return

    transfer = models.Transfer(
        institution_id=order.institution_id,
        from_account_id=order.from_account_id,
        to_account_id=order.to_account_id,
        amount=order.amount,
        fee_amount=Decimal("0"),
        currency_code=order.currency_code,
        transfer_type_code="INTERNAL",
        status_code="PROCESSING",
        external_reference=reference,
        created_by=order.created_by,
        approved_by=order.approved_by,
    )
    db.add(transfer)
    db.flush()
    execution = models.StandingOrderExecution(
        standing_order_id=order.id,
        scheduled_date=scheduled_date,
        status_code="PROCESSING",
        transfer_id=transfer.id,
        attempted_at=now,
    )
    db.add(execution)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return

    try:
        result = execute_account_transfer(
            db,
            TransferRequest(
                institution_id=order.institution_id,
                source_account_id=order.from_account_id,
                destination_account_id=order.to_account_id,
                amount=order.amount,
                currency_code=order.currency_code,
                channel_code="INTERNAL_TRANSFER",
                narrative=f"Standing order {order.id}",
                external_reference=reference,
                created_by=order.approved_by,
            ),
        )
        fee_rows = db.query(TransactionFee).filter(
            TransactionFee.transaction_id == result.debit_transaction_id
        ).all()
        fee_total = sum((Decimal(str(fee.amount)) for fee in fee_rows), Decimal("0"))
        transfer = db.query(models.Transfer).filter(models.Transfer.id == transfer.id).first()
        execution = db.query(models.StandingOrderExecution).filter(
            models.StandingOrderExecution.id == execution.id
        ).first()
        _advance_standing_order(
            order, execution, result.debit_transaction_id, result.credit_transaction_id, fee_total
        )
        transfer.status_code = "COMPLETED"
        transfer.transaction_id = result.debit_transaction_id
        transfer.counterparty_transaction_id = result.credit_transaction_id
        transfer.completed_at = datetime.utcnow()
        transfer.fee_amount = fee_total
        db.commit()
    except Exception as exc:
        db.rollback()
        order = db.query(models.StandingOrder).filter(models.StandingOrder.id == order.id).with_for_update().first()
        execution = db.query(models.StandingOrderExecution).filter(
            models.StandingOrderExecution.standing_order_id == order.id,
            models.StandingOrderExecution.scheduled_date == scheduled_date,
        ).first()
        transfer = db.query(models.Transfer).filter(models.Transfer.id == execution.transfer_id).first()
        debit = db.query(Transaction).filter(
            Transaction.institution_id == order.institution_id,
            Transaction.external_reference == f"{reference}-DR",
        ).first()
        credit = db.query(Transaction).filter(
            Transaction.institution_id == order.institution_id,
            Transaction.external_reference == f"{reference}-CR",
        ).first()
        if debit and credit:
            fees = db.query(TransactionFee).filter(TransactionFee.transaction_id == debit.id).all()
            fee_total = sum((Decimal(str(fee.amount)) for fee in fees), Decimal("0"))
            _advance_standing_order(order, execution, debit.id, credit.id, fee_total)
            transfer.status_code = "COMPLETED"
            transfer.transaction_id = debit.id
            transfer.counterparty_transaction_id = credit.id
            transfer.completed_at = datetime.utcnow()
            transfer.fee_amount = fee_total
        else:
            reason = str(getattr(exc, "detail", exc))
            execution.status_code = "FAILED"
            execution.failure_reason = reason[:2000]
            execution.completed_at = datetime.utcnow()
            transfer.status_code = "FAILED"
            transfer.failure_reason = reason[:2000]
            order.status_code = "PAUSED"
            order.failure_reason = reason[:2000]
        logger.exception("Standing order %s failed for %s", order.id, scheduled_date)
        db.commit()


def process_due_standing_orders(db: Session, as_of_date: Optional[date] = None, limit: int = 100) -> int:
    processing_date = as_of_date or date.today()
    orders = (
        db.query(models.StandingOrder)
        .filter(
            models.StandingOrder.status_code == "ACTIVE",
            models.StandingOrder.next_execution_date <= processing_date,
        )
        .order_by(models.StandingOrder.next_execution_date.asc())
        .with_for_update(skip_locked=True)
        .limit(limit)
        .all()
    )
    processed = 0
    for order in orders:
        while order.status_code == "ACTIVE" and order.next_execution_date <= processing_date and processed < limit:
            if order.end_date and order.next_execution_date > order.end_date:
                order.status_code = "COMPLETED"
                db.commit()
                break
            scheduled_date = order.next_execution_date
            _process_standing_order_occurrence(db, order, scheduled_date)
            processed += 1
            db.refresh(order)
            if order.status_code == "ACTIVE" and order.next_execution_date == scheduled_date:
                break
    return processed


def start_standing_order_scheduler() -> None:
    import threading
    from app.config.database import CrossServiceSessionLocal

    stop_event = getattr(start_standing_order_scheduler, "_stop_event", None)
    worker = getattr(start_standing_order_scheduler, "_worker", None)
    if worker and worker.is_alive():
        return
    stop_event = threading.Event()
    setattr(start_standing_order_scheduler, "_stop_event", stop_event)

    def run() -> None:
        while not stop_event.is_set():
            try:
                with CrossServiceSessionLocal() as db:
                    process_due_standing_orders(db)
            except Exception:
                logger.exception("Standing order scheduler cycle failed")
            stop_event.wait(60)

    worker = threading.Thread(target=run, name="standing-order-scheduler", daemon=True)
    setattr(start_standing_order_scheduler, "_worker", worker)
    worker.start()


def stop_standing_order_scheduler() -> None:
    import threading

    stop_event = getattr(start_standing_order_scheduler, "_stop_event", None)
    worker = getattr(start_standing_order_scheduler, "_worker", None)
    if stop_event:
        stop_event.set()
    if worker and worker.is_alive() and worker is not threading.current_thread():
        worker.join(timeout=5)
