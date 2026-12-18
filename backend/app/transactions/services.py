import uuid
import logging
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List
from sqlalchemy.orm import Session
from fastapi import HTTPException, status

from app.transactions import models, schemas
from app.account.models import Account, AccountBalance, AccountBalanceHistory, AccountFreeze
from app.account.services import recalculate_available_balance
from app.eod.services import enforce_eod_transaction_guard


logger = logging.getLogger(__name__)


def _check_account_status(account: Account, is_debit: bool = False):
    if account.status_code in ("2", "CLOSED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Account {account.account_number} is CLOSED and cannot accept transactions"
        )
    if account.status_code in ("3", "DORMANT"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Account {account.account_number} is DORMANT. Reactivate before transacting"
        )


def _apply_balance_update(db: Session, account_id: uuid.UUID, direction_code: str, amount: Decimal, transaction_id: uuid.UUID) -> AccountBalance:
    bal = db.query(AccountBalance).filter(AccountBalance.account_id == account_id).first()
    if not bal:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"AccountBalance not found for account {account_id}"
        )

    signed_delta = -amount if direction_code == "DEBIT" else amount
    bal.ledger_balance = Decimal(str(bal.ledger_balance)) + signed_delta
    bal.as_of = datetime.utcnow()
    
    # Recalculate available balance accounting for blocks and product min balance
    recalculate_available_balance(db, account_id)
    
    # Record balance history snapshot
    history_entry = AccountBalanceHistory(
        account_id=account_id,
        balance=bal.ledger_balance,
        transaction_id=transaction_id,
        recorded_at=datetime.utcnow()
    )
    db.add(history_entry)
    db.flush()
    return bal


def create_transaction(db: Session, payload: schemas.TransactionCreate, auto_commit: bool = True) -> models.Transaction:
    # ── EOD Operational Lockout Guard ──
    enforce_eod_transaction_guard(db, payload.institution_id)

    account = db.query(Account).filter(Account.id == payload.account_id).first()
    if not account:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")

    is_debit = payload.direction_code.upper() == "DEBIT"
    _check_account_status(account, is_debit=is_debit)

    # Auto-resolve fee tariffs if fees are not explicitly passed
    resolved_fees = list(payload.fees) if payload.fees else []
    if (
        not resolved_fees
        and payload.channel_code != "TELLER"
        and payload.transaction_type_code != "LOAN_REPAYMENT_CORRECTION"
    ):
        try:
            from app.fees.services import resolve_and_calculate_fee
            from app.transactions.schemas import TransactionFeeCreate

            fee_calc = resolve_and_calculate_fee(
                db=db,
                institution_id=payload.institution_id,
                operation_type=payload.transaction_type_code,
                amount=payload.amount,
                currency_code=payload.currency_code or account.currency_code,
                channel_code=payload.channel_code
            )
            if fee_calc and fee_calc.total_fee > 0:
                resolved_fees.append(
                    TransactionFeeCreate(
                        fee_type_id=fee_calc.fee_definition_id,
                        fee_code=str(fee_calc.fee_definition_code or "TRANSACTION_FEE")[:100],
                        fee_name=str(fee_calc.calculation_breakdown or "Transaction Fee Tariff")[:255],
                        amount=Decimal(str(fee_calc.total_fee)),
                        currency_code=fee_calc.currency_code or payload.currency_code or account.currency_code
                    )
                )
        except Exception as fe_err:
            print(f"[Core Transaction Fee Resolution Notice]: {fe_err}")

    # Compute total attached fees
    total_fees = Decimal("0")
    for f in resolved_fees:
        total_fees += Decimal(str(f.amount))

    # If debit, check freeze and available balance (must cover principal amount + any fees)
    if is_debit:
        freeze = db.query(AccountFreeze).filter(
            AccountFreeze.account_id == account.id,
            AccountFreeze.released_at.is_(None)
        ).first()
        if freeze:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Account {account.account_number} is frozen: {freeze.reason}"
            )

        total_required = Decimal(str(payload.amount)) + total_fees
        bal = db.query(AccountBalance).filter(AccountBalance.account_id == account.id).first()
        if bal and Decimal(str(bal.available_balance)) < total_required:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Insufficient available funds. Account {account.account_number} available balance is "
                    f"{Decimal(str(bal.available_balance)):,.2f} {payload.currency_code or account.currency_code}, "
                    f"but total required is {total_required:,.2f} {payload.currency_code or account.currency_code} "
                    f"(Amount: {Decimal(str(payload.amount)):,.2f} + Fees: {total_fees:,.2f})."
                )
            )

        # ── Account Type Guard: Direct Cash Withdrawals only allowed from CURRENT accounts ──
        is_direct_withdrawal = (
            payload.transaction_type_code in ("WITHDRAWAL", "ATM_WITHDRAWAL", "CASH_OUT", "TELLER_WITHDRAWAL")
            or (
                payload.channel_code in ("TELLER", "ATM", "COUNTER")
                and payload.transaction_type_code not in (
                    "LOAN_REPAYMENT", "LOAN_FEE", "FEE", "FEE_COLLECTION", "TAX", "INTERNAL_TRANSFER_IN", "INTERNAL_TRANSFER_OUT", "TRANSFER_OUT"
                )
            )
        )
        if is_direct_withdrawal:
            acc_type = (account.account_type_code or "").upper()
            if acc_type not in ("CURRENT", "CHECKING"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=(
                        f"Direct cash withdrawals are not permitted from {account.account_type_code} accounts. "
                        f"Direct withdrawals are strictly restricted to CURRENT accounts. "
                        f"Please transfer funds from account {account.account_number} to a Current account first."
                    )
                )

        # Enforce institution policy: Loan Repayment Withdrawal Restriction
        if payload.transaction_type_code in ("WITHDRAWAL", "ATM_WITHDRAWAL", "CASH_OUT", "TELLER_WITHDRAWAL") or (
            payload.channel_code in ("TELLER", "ATM", "COUNTER", "WEB", "MOBILE")
            and payload.transaction_type_code not in ("LOAN_REPAYMENT", "LOAN_FEE", "FEE", "FEE_COLLECTION", "TAX", "INTERNAL_TRANSFER_IN")
        ):
            from app.loans.policies import check_loan_repayment_withdrawal_restriction
            check_loan_repayment_withdrawal_restriction(
                db=db,
                account_id=account.id,
                withdrawal_amount=Decimal(str(payload.amount)),
                raise_exception=True
            )
    elif total_fees > 0:
        # If credit/other transaction has fees to be paid from client account, check that balance + deposit covers fee
        bal = db.query(AccountBalance).filter(AccountBalance.account_id == account.id).first()
        current_avail = Decimal(str(bal.available_balance)) if bal and bal.available_balance is not None else Decimal("0")
        total_available = current_avail + Decimal(str(payload.amount))
        if total_available < total_fees:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Insufficient funds for transaction fees. Account {account.account_number} available balance "
                    f"plus deposit is {total_available:,.2f} {payload.currency_code or account.currency_code}, "
                    f"but required fee is {total_fees:,.2f} {payload.currency_code or account.currency_code}."
                )
            )

    # Check duplicate external reference
    if payload.external_reference:
        existing = db.query(models.Transaction).filter(
            models.Transaction.institution_id == payload.institution_id,
            models.Transaction.external_reference == payload.external_reference
        ).first()
        if existing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Transaction with external reference '{payload.external_reference}' already exists"
            )

    txn = models.Transaction(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id or account.branch_id,
        account_id=payload.account_id,
        transaction_type_code=payload.transaction_type_code,
        channel_code=payload.channel_code,
        status_code="POSTED" if payload.auto_post else "PENDING",
        direction_code=payload.direction_code.upper(),
        amount=payload.amount,
        currency_code=payload.currency_code,
        narrative=payload.narrative,
        description=payload.description,
        value_date=payload.value_date or date.today(),
        posted_at=datetime.utcnow() if payload.auto_post else None,
        created_by=payload.created_by,
        external_reference=payload.external_reference
    )
    db.add(txn)
    db.flush()

    if payload.references:
        for ref_in in payload.references:
            ref = models.TransactionReference(
                transaction_id=txn.id,
                reference_type_code=ref_in.reference_type_code,
                reference_value=ref_in.reference_value
            )
            db.add(ref)

    if resolved_fees:
        for fee_in in resolved_fees:
            f_type_id = fee_in.fee_type_id if hasattr(fee_in, "fee_type_id") else fee_in.get("fee_type_id")
            f_code = fee_in.fee_code if hasattr(fee_in, "fee_code") else fee_in.get("fee_code", "FEE")
            f_name = fee_in.fee_name if hasattr(fee_in, "fee_name") else fee_in.get("fee_name", "Transaction Fee")
            f_amount = fee_in.amount if hasattr(fee_in, "amount") else fee_in.get("amount", 0)
            f_currency = fee_in.currency_code if hasattr(fee_in, "currency_code") else fee_in.get("currency_code", payload.currency_code or account.currency_code)

            fee = models.TransactionFee(
                transaction_id=txn.id,
                fee_type_id=f_type_id or uuid.UUID("00000000-0000-0000-0000-000000000000"),
                fee_code=str(f_code)[:100],
                fee_name=str(f_name)[:255],
                amount=Decimal(str(f_amount)),
                currency_code=f_currency
            )
            db.add(fee)

    if payload.auto_post:
        _apply_balance_update(db, txn.account_id, txn.direction_code, txn.amount, txn.id)
        if resolved_fees:
            for fee_in in resolved_fees:
                f_amt = fee_in.amount if hasattr(fee_in, "amount") else fee_in.get("amount", 0)
                fee_amt = Decimal(str(f_amt or 0))
                if fee_amt > 0:
                    _apply_balance_update(db, txn.account_id, "DEBIT", fee_amt, txn.id)

        # Automated Double-Entry GL Journal Posting (Debit Asset, Credit Liability, Credit Fee Income)
        _post_core_transaction_gl_journal(db, txn, account, resolved_fees)

    if auto_commit:
        db.commit()
        db.refresh(txn)
    else:
        db.flush()

    # Automatic Loan Recovery / Auto-Sweep on CASA Deposit:
    # If the client has overdue loan installments or penalties, any deposit into their CASA account
    # is immediately and automatically swept to recover the overdue debt.
    if (
        txn.direction_code == "CREDIT"
        and (account.account_type_code or "").upper() in ("CURRENT", "SAVINGS")
        and txn.transaction_type_code not in (
            "LOAN_REPAYMENT",
            "LOAN_REPAYMENT_CORRECTION",
            "LOAN_DISBURSEMENT",
            "LOAN_FEE",
            "FEE_REVERSAL",
            "INTEREST_REVERSAL",
        )
    ):
        try:
            from app.loans.policies import auto_recover_overdue_loans_on_deposit
            auto_recover_overdue_loans_on_deposit(db, account, txn, payload.created_by)
        except Exception:
            logger.exception("Mandated overdue loan collection failed after deposit transaction %s", txn.id)

    # Automatic Waiting Account Maintenance Fee Deduction on CURRENT Account Recharge:
    if (
        txn.status_code == "POSTED"
        and txn.direction_code == "CREDIT"
        and (account.account_type_code or "").upper() == "CURRENT"
    ):
        try:
            from app.fees.services import collect_waiting_fees_for_account
            collect_waiting_fees_for_account(
                db=db,
                account_id=account.id,
                initiated_by=payload.created_by,
                auto_commit=auto_commit,
            )
        except Exception as wf_err:
            print(f"[Auto Waiting Fee Collection Notice]: {wf_err}")

    # Dispatch Real-Time Financial Transaction Email Notice to Client
    try:
        from app.client.models import Client
        from app.notifications.email_service import dispatch_transaction_email_notice_async

        client = db.query(Client).filter(Client.id == account.client_id).first()
        if client and client.email and "@" in client.email:
            # Query fresh authoritative available balance directly from DB
            avail = db.query(AccountBalance.available_balance).filter(AccountBalance.account_id == account.id).scalar()
            alert_type = "CREDIT ALERT" if txn.direction_code == "CREDIT" else "DEBIT ALERT"
            c_name = getattr(client, "display_name", "") or f"{getattr(client, 'first_name', '')} {getattr(client, 'last_name', '')}".strip() or "Valued Client"

            dispatch_transaction_email_notice_async(
                to_email=client.email,
                client_name=c_name,
                alert_type=alert_type,
                amount=txn.amount,
                currency=txn.currency_code or account.currency_code or "RWF",
                account_number=account.account_number,
                available_balance=avail,
                reference=txn.external_reference or str(txn.id),
                narrative=txn.narrative or txn.description or f"{txn.direction_code} transaction",
                channel=txn.channel_code or "DOEZ Core Banking",
                transaction_time=txn.posted_at or datetime.utcnow(),
            )
    except Exception as notif_err:
        print(f"[Core Transaction Email Notice Notice]: {notif_err}")

    return txn


def _post_core_transaction_gl_journal(db: Session, txn: models.Transaction, account: Account, fees: Optional[List] = None):
    """
    Automated Double-Entry GL Journal Posting for core transactions (outside Teller).
    Ensures that for every Deposit, Cash/Settlement Asset is Debited and Deposit Liability is Credited.
    For Withdrawals, Deposit Liability is Debited, Cash/Settlement Asset is Credited, and Fee Income is Credited.
    """
    EXCLUDED_TYPES = {
        "LOAN_DISBURSEMENT", "LOAN_REPAYMENT", "LOAN_REPAYMENT_CORRECTION", "LOAN_FEE", "LOAN_APPLICATION_FEE",
        "FD_CREATION_DEBIT", "FD_BOOKING_CREDIT", "FD_LIQUIDATION_DEBIT",
        "FD_PAYOUT_CREDIT", "FD_INTEREST_CREDIT", "FD_PENALTY_DEBIT",
        "SAVINGS_OPENING_DEBIT", "SAVINGS_OPENING_CREDIT",
        "TRANSFER_OUT", "TRANSFER_IN",
        "FEE_REFUND", "ACCOUNT_MAINTENANCE_FEE", "MAINTENANCE_FEE", "LEDGER_FEE",
    }
    if txn.channel_code == "TELLER" or txn.transaction_type_code in EXCLUDED_TYPES:
        return

    try:
        from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount
        from app.gl.services import _post_lines_to_general_ledger
        from app.account.models import AccountProduct

        liability_coa = None
        if account:
            if getattr(account, "gl_account_id", None):
                liability_coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == account.gl_account_id).first()
            elif getattr(account, "account_product_id", None):
                prod = db.query(AccountProduct).filter(AccountProduct.id == account.account_product_id).first()
                if prod and getattr(prod, "gl_account_id", None):
                    liability_coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == prod.gl_account_id).first()

        if not liability_coa:
            liability_coa = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == txn.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.usage_type.in_(["ACCOUNT", "DEPOSIT_PRODUCT", "GENERAL"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True
            ).order_by(ChartOfAccount.code.asc()).first()
        if not liability_coa:
            liability_coa = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == txn.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True
            ).order_by(ChartOfAccount.code.asc()).first()

        # Find appropriate Asset account (Cash on Hand, Settlement, Vault)
        asset_coa = db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == txn.institution_id,
            ChartOfAccount.account_category_code == "ASSET",
            ChartOfAccount.usage_type.in_(["TELLER", "RECONCILIATION", "GENERAL"]),
            ChartOfAccount.is_postable == True,
            ChartOfAccount.is_active == True
        ).order_by(ChartOfAccount.code.asc()).first()
        if not asset_coa:
            asset_coa = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == txn.institution_id,
                ChartOfAccount.account_category_code == "ASSET",
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True
            ).order_by(ChartOfAccount.code.asc()).first()

        if not asset_coa or not liability_coa:
            return

        entry_num = f"JE-TXN-{txn.id.hex[:8].upper()}"
        existing_je = db.query(JournalEntry).filter(
            JournalEntry.institution_id == txn.institution_id,
            JournalEntry.entry_number == entry_num
        ).first()
        if existing_je:
            return

        je = JournalEntry(
            institution_id=txn.institution_id,
            branch_id=txn.branch_id,
            transaction_id=txn.id,
            entry_number=entry_num,
            entry_date=txn.value_date or date.today(),
            description=txn.narrative or f"Core {txn.transaction_type_code}: {txn.id.hex[:8]}",
            currency_code=txn.currency_code,
            status_code="DRAFT",
        )
        db.add(je)
        db.flush()

        total_fee_amt = Decimal("0")
        if fees:
            for f in fees:
                amt = getattr(f, "amount", 0) if not isinstance(f, dict) else f.get("amount", 0)
                total_fee_amt += Decimal(str(amt))

        if txn.direction_code == "CREDIT":  # Deposit: Debit Asset, Credit Liability
            line_dr = JournalEntryLine(journal_entry_id=je.id, gl_account_id=asset_coa.id, line_number=1, debit_amount=txn.amount, credit_amount=Decimal("0"), narrative=f"Cash/Asset In - {asset_coa.name}")
            line_cr = JournalEntryLine(journal_entry_id=je.id, gl_account_id=liability_coa.id, line_number=2, debit_amount=Decimal("0"), credit_amount=txn.amount, narrative=f"Deposit Liability - {account.account_number}")
            db.add(line_dr)
            db.add(line_cr)
        else:  # Withdrawal/Debit: Debit Liability (amount + fees), Credit Asset (amount), Credit Fee Income (fees)
            total_cust_debit = txn.amount + total_fee_amt
            line_dr = JournalEntryLine(journal_entry_id=je.id, gl_account_id=liability_coa.id, line_number=1, debit_amount=total_cust_debit, credit_amount=Decimal("0"), narrative=f"Deposit Liability Debit - {account.account_number}")
            line_cr = JournalEntryLine(journal_entry_id=je.id, gl_account_id=asset_coa.id, line_number=2, debit_amount=Decimal("0"), credit_amount=txn.amount, narrative=f"Cash/Asset Out - {asset_coa.name}")
            db.add(line_dr)
            db.add(line_cr)

            if total_fee_amt > 0:
                fee_coa = db.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == txn.institution_id,
                    ChartOfAccount.usage_type == "FEES_CHARGES"
                ).first() or db.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == txn.institution_id,
                    ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"])
                ).first()
                if fee_coa:
                    line_cr2 = JournalEntryLine(journal_entry_id=je.id, gl_account_id=fee_coa.id, line_number=3, debit_amount=Decimal("0"), credit_amount=total_fee_amt, narrative=f"Transaction Fee Income - {txn.narrative or txn.id.hex[:8]}")
                    db.add(line_cr2)

        db.flush()
        _post_lines_to_general_ledger(db, je)
    except Exception as e:
        print(f"[Core Txn GL Posting] Notice: {e}")


def post_deposit(db: Session, payload: schemas.DepositRequest) -> models.Transaction:
    txn_in = schemas.TransactionCreate(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id,
        account_id=payload.account_id,
        transaction_type_code="DEPOSIT",
        channel_code=payload.channel_code,
        direction_code="CREDIT",
        amount=payload.amount,
        currency_code=payload.currency_code,
        narrative=payload.narrative or "Cash Deposit",
        external_reference=payload.external_reference,
        created_by=payload.created_by,
        fees=payload.fees,
        auto_post=True
    )
    return create_transaction(db, txn_in)


def post_withdrawal(db: Session, payload: schemas.WithdrawalRequest) -> models.Transaction:
    txn_in = schemas.TransactionCreate(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id,
        account_id=payload.account_id,
        transaction_type_code="WITHDRAWAL",
        channel_code=payload.channel_code,
        direction_code="DEBIT",
        amount=payload.amount,
        currency_code=payload.currency_code,
        narrative=payload.narrative or "Cash Withdrawal",
        external_reference=payload.external_reference,
        created_by=payload.created_by,
        fees=payload.fees,
        auto_post=True
    )
    return create_transaction(db, txn_in)


def post_transfer(db: Session, payload: schemas.TransferRequest) -> schemas.TransferOut:
    # ── EOD Operational Lockout Guard ──
    enforce_eod_transaction_guard(db, payload.institution_id)

    if payload.source_account_id == payload.destination_account_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Source and destination accounts must be different"
        )

    source_acc = db.query(Account).filter(Account.id == payload.source_account_id).first()
    dest_acc = db.query(Account).filter(Account.id == payload.destination_account_id).first()

    if not source_acc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source account not found")
    if not dest_acc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Destination account not found")

    _check_account_status(source_acc, is_debit=True)
    _check_account_status(dest_acc, is_debit=False)

    # Check freeze on source
    freeze = db.query(AccountFreeze).filter(
        AccountFreeze.account_id == source_acc.id,
        AccountFreeze.released_at.is_(None)
    ).first()
    if freeze:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Source account {source_acc.account_number} is frozen: {freeze.reason}"
        )

    # Enforce institution policy: Loan Repayment Withdrawal Restriction on transfer out
    # Only enforce if transferring out to a different client (same-client internal transfers preserve funds within client's custody)
    if source_acc.client_id != dest_acc.client_id:
        from app.loans.policies import check_loan_repayment_withdrawal_restriction
        check_loan_repayment_withdrawal_restriction(
            db=db,
            account_id=source_acc.id,
            withdrawal_amount=Decimal(str(payload.amount)),
            raise_exception=True
        )

    # Calculate transfer fees
    resolved_fees = []
    if payload.fees:
        resolved_fees = list(payload.fees)
    elif payload.fee_amount and Decimal(str(payload.fee_amount)) > 0:
        resolved_fees.append(
            schemas.TransactionFeeCreate(
                fee_type_id=uuid.UUID("00000000-0000-0000-0000-000000000000"),
                fee_code="TRANSFER_FEE",
                fee_name="Internal Transfer Fee",
                amount=Decimal(str(payload.fee_amount)),
                currency_code=payload.currency_code
            )
        )
    else:
        # Auto-resolve from standard Fee Tariff Configuration
        try:
            from app.fees.services import resolve_and_calculate_fee
            calc_res = resolve_and_calculate_fee(
                db=db,
                institution_id=payload.institution_id,
                operation_type="INTERNAL_TRANSFER",
                amount=Decimal(str(payload.amount)),
                currency_code=payload.currency_code,
                channel_code=payload.channel_code
            )
        except Exception as exc:
            logger.exception(
                "Failed to resolve internal transfer fee for institution %s",
                payload.institution_id,
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Unable to calculate the internal transfer fee. The transfer was not posted.",
            ) from exc
        if calc_res:
            res_total = getattr(calc_res, "total_fee", None) or (calc_res.get("total_fee") if isinstance(calc_res, dict) else 0)
            if res_total and Decimal(str(res_total)) > 0:
                fee_def_id = getattr(calc_res, "fee_definition_id", None) or (calc_res.get("fee_definition_id") if isinstance(calc_res, dict) else None)
                fee_code = getattr(calc_res, "fee_definition_code", None) or (calc_res.get("fee_definition_code") if isinstance(calc_res, dict) else None)
                fee_breakdown = getattr(calc_res, "calculation_breakdown", None) or (calc_res.get("calculation_breakdown") if isinstance(calc_res, dict) else "Standard Tariff")
                resolved_fees.append(
                    schemas.TransactionFeeCreate(
                        fee_type_id=fee_def_id or uuid.UUID("00000000-0000-0000-0000-000000000000"),
                        fee_code=str(fee_code or "INTERNAL_TRANSFER_FEE")[:100],
                        fee_name=str(f"Transfer Fee ({fee_breakdown})")[:255],
                        amount=Decimal(str(res_total)),
                        currency_code=payload.currency_code
                    )
                )

    total_fees = Decimal("0")
    for f in resolved_fees:
        total_fees += Decimal(str(f.amount))

    total_required = Decimal(str(payload.amount)) + total_fees

    # Check sufficient available balance for amount + fees
    source_bal = db.query(AccountBalance).filter(AccountBalance.account_id == source_acc.id).first()
    if not source_bal or Decimal(str(source_bal.available_balance)) < total_required:
        avail = source_bal.available_balance if source_bal else Decimal("0")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Insufficient available funds in source account. Available: {Decimal(str(avail)):,.2f} {payload.currency_code}, "
                f"Required: {total_required:,.2f} {payload.currency_code} (Amount: {Decimal(str(payload.amount)):,.2f} + Fee: {total_fees:,.2f})"
            )
        )

    transfer_ref = payload.external_reference or f"TRF-{uuid.uuid4().hex[:12].upper()}"

    # Debit transaction on source account
    debit_txn = models.Transaction(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id or source_acc.branch_id,
        account_id=source_acc.id,
        transaction_type_code="TRANSFER_OUT",
        channel_code=payload.channel_code,
        status_code="POSTED",
        direction_code="DEBIT",
        amount=payload.amount,
        currency_code=payload.currency_code,
        narrative=f"{payload.narrative} -> Acc {dest_acc.account_number}",
        posted_at=datetime.utcnow(),
        created_by=payload.created_by,
        external_reference=f"{transfer_ref}-DR"
    )
    db.add(debit_txn)
    db.flush()

    # Attach any fees to debit transaction
    if resolved_fees:
        for fee_in in resolved_fees:
            fee = models.TransactionFee(
                transaction_id=debit_txn.id,
                fee_type_id=fee_in.fee_type_id,
                fee_code=str(fee_in.fee_code)[:100],
                fee_name=str(fee_in.fee_name)[:255],
                amount=fee_in.amount,
                currency_code=fee_in.currency_code
            )
            db.add(fee)

    # Credit transaction on destination account
    credit_txn = models.Transaction(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id or dest_acc.branch_id,
        account_id=dest_acc.id,
        transaction_type_code="TRANSFER_IN",
        channel_code=payload.channel_code,
        status_code="POSTED",
        direction_code="CREDIT",
        amount=payload.amount,
        currency_code=payload.currency_code,
        narrative=f"{payload.narrative} <- Acc {source_acc.account_number}",
        posted_at=datetime.utcnow(),
        created_by=payload.created_by,
        external_reference=f"{transfer_ref}-CR"
    )
    db.add(credit_txn)
    db.flush()

    # Add transfer reference links
    ref_dr = models.TransactionReference(
        transaction_id=debit_txn.id,
        reference_type_code="TRANSFER_REF",
        reference_value=transfer_ref
    )
    ref_cr = models.TransactionReference(
        transaction_id=credit_txn.id,
        reference_type_code="TRANSFER_REF",
        reference_value=transfer_ref
    )
    db.add(ref_dr)
    db.add(ref_cr)

    # Apply balance updates to both accounts + fee debit
    _apply_balance_update(db, source_acc.id, "DEBIT", payload.amount, debit_txn.id)
    if total_fees > 0:
        _apply_balance_update(db, source_acc.id, "DEBIT", total_fees, debit_txn.id)
    _apply_balance_update(db, dest_acc.id, "CREDIT", payload.amount, credit_txn.id)

    # GL Journal posting for transfer (Source Liability Dr, Dest Liability Cr, Fee Income Cr)
    _post_transfer_gl_journal(db, debit_txn, source_acc, dest_acc, payload.amount, total_fees)

    db.commit()

    # Automatic Waiting Account Maintenance Fee Deduction when destination CURRENT account is recharged via transfer
    if (dest_acc.account_type_code or "").upper() == "CURRENT":
        try:
            from app.fees.services import collect_waiting_fees_for_account
            collect_waiting_fees_for_account(
                db=db,
                account_id=dest_acc.id,
                initiated_by=payload.created_by,
                auto_commit=True,
            )
        except Exception as wf_err:
            print(f"[Transfer Waiting Fee Collection Notice]: {wf_err}")

    # Dispatch Real-Time Transfer Email Notices (Debit to Sender, Credit to Beneficiary)
    try:
        from app.client.models import Client
        from app.notifications.email_service import dispatch_transaction_email_notice_async

        # 1. Debit Alert for Sender
        src_client = db.query(Client).filter(Client.id == source_acc.client_id).first()
        if src_client and src_client.email and "@" in src_client.email:
            src_avail = db.query(AccountBalance.available_balance).filter(AccountBalance.account_id == source_acc.id).scalar()
            s_name = getattr(src_client, "display_name", "") or f"{getattr(src_client, 'first_name', '')} {getattr(src_client, 'last_name', '')}".strip() or "Valued Client"
            dispatch_transaction_email_notice_async(
                to_email=src_client.email,
                client_name=s_name,
                alert_type="DEBIT ALERT",
                amount=payload.amount,
                currency=payload.currency_code or source_acc.currency_code,
                account_number=source_acc.account_number,
                available_balance=src_avail,
                reference=f"{transfer_ref}-DR",
                narrative=f"Transfer to {dest_acc.account_number}: {payload.narrative or 'Account Transfer'}",
                channel=payload.channel_code or "DOEZ Core Banking / Transfer",
                transaction_time=debit_txn.posted_at or datetime.utcnow(),
            )

        # 2. Credit Alert for Beneficiary
        dst_client = db.query(Client).filter(Client.id == dest_acc.client_id).first()
        if dst_client and dst_client.email and "@" in dst_client.email:
            dst_avail = db.query(AccountBalance.available_balance).filter(AccountBalance.account_id == dest_acc.id).scalar()
            d_name = getattr(dst_client, "display_name", "") or f"{getattr(dst_client, 'first_name', '')} {getattr(dst_client, 'last_name', '')}".strip() or "Valued Client"
            dispatch_transaction_email_notice_async(
                to_email=dst_client.email,
                client_name=d_name,
                alert_type="CREDIT ALERT",
                amount=payload.amount,
                currency=payload.currency_code or dest_acc.currency_code,
                account_number=dest_acc.account_number,
                available_balance=dst_avail,
                reference=f"{transfer_ref}-CR",
                narrative=f"Transfer from {source_acc.account_number}: {payload.narrative or 'Account Transfer'}",
                channel=payload.channel_code or "DOEZ Core Banking / Transfer",
                transaction_time=credit_txn.posted_at or datetime.utcnow(),
            )
    except Exception as xfer_notif_err:
        print(f"[Transfer Email Notice Warning]: {xfer_notif_err}")

    return schemas.TransferOut(
        transfer_reference=transfer_ref,
        debit_transaction_id=debit_txn.id,
        credit_transaction_id=credit_txn.id,
        source_account_id=source_acc.id,
        destination_account_id=dest_acc.id,
        amount=payload.amount,
        currency_code=payload.currency_code,
        status="COMPLETED",
        created_at=datetime.utcnow()
    )


def _post_transfer_gl_journal(
    db: Session,
    debit_txn: models.Transaction,
    source_acc: Account,
    dest_acc: Account,
    amount: Decimal,
    total_fees: Decimal
):
    try:
        from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount
        from app.gl.services import _post_lines_to_general_ledger
        from app.account.models import AccountProduct

        def get_liability_coa(acc: Account):
            if acc and getattr(acc, "gl_account_id", None):
                coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == acc.gl_account_id).first()
                if coa:
                    return coa
            if acc and getattr(acc, "account_product_id", None):
                prod = db.query(AccountProduct).filter(AccountProduct.id == acc.account_product_id).first()
                if prod and getattr(prod, "gl_account_id", None):
                    coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == prod.gl_account_id).first()
                    if coa:
                        return coa
            return db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == debit_txn.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.usage_type.in_(["ACCOUNT", "DEPOSIT_PRODUCT", "GENERAL"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True
            ).order_by(ChartOfAccount.code.asc()).first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == debit_txn.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True
            ).order_by(ChartOfAccount.code.asc()).first()

        src_coa = get_liability_coa(source_acc)
        dst_coa = get_liability_coa(dest_acc)

        if not src_coa or not dst_coa:
            return

        entry_num = f"JE-TRF-{debit_txn.id.hex[:8].upper()}"
        existing_je = db.query(JournalEntry).filter(
            JournalEntry.institution_id == debit_txn.institution_id,
            JournalEntry.entry_number == entry_num
        ).first()
        if existing_je:
            return

        je = JournalEntry(
            institution_id=debit_txn.institution_id,
            branch_id=debit_txn.branch_id,
            transaction_id=debit_txn.id,
            entry_number=entry_num,
            entry_date=debit_txn.value_date or date.today(),
            description=f"Transfer: {source_acc.account_number} -> {dest_acc.account_number}",
            currency_code=debit_txn.currency_code,
            status_code="DRAFT",
        )
        db.add(je)
        db.flush()

        total_source_debit = Decimal(str(amount)) + Decimal(str(total_fees))
        # Line 1: Debit Source Customer Deposit Liability for principal + fees
        line_dr = JournalEntryLine(
            journal_entry_id=je.id,
            gl_account_id=src_coa.id,
            line_number=1,
            debit_amount=total_source_debit,
            credit_amount=Decimal("0"),
            narrative=f"Transfer Out - {source_acc.account_number}"
        )
        # Line 2: Credit Destination Customer Deposit Liability for principal
        line_cr1 = JournalEntryLine(
            journal_entry_id=je.id,
            gl_account_id=dst_coa.id,
            line_number=2,
            debit_amount=Decimal("0"),
            credit_amount=Decimal(str(amount)),
            narrative=f"Transfer In - {dest_acc.account_number}"
        )
        db.add(line_dr)
        db.add(line_cr1)

        # Line 3: Credit Fee Income GL if fees applied
        if total_fees > 0:
            # 1. Check linked GL account on FeeDefinition
            fee_coa = None
            posted_fees = db.query(models.TransactionFee).filter(models.TransactionFee.transaction_id == debit_txn.id).all()
            for pf in posted_fees:
                if pf.fee_type_id:
                    from app.fees.models import FeeDefinition
                    f_def = db.query(FeeDefinition).filter(FeeDefinition.id == pf.fee_type_id).first()
                    if f_def and f_def.gl_account_id:
                        fee_coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == f_def.gl_account_id).first()
                        if fee_coa:
                            break

            # 2. Prefer dedicated Transfer Commission GL account (4130) or transfer revenue
            if not fee_coa:
                fee_coa = db.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == debit_txn.institution_id,
                    ChartOfAccount.code == "4130",
                    ChartOfAccount.is_active == True
                ).first()

            if not fee_coa:
                fee_coa = db.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == debit_txn.institution_id,
                    ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"]),
                    ChartOfAccount.name.ilike("%transfer%"),
                    ChartOfAccount.is_postable == True,
                    ChartOfAccount.is_active == True
                ).first()

            # 3. Fallback to general fee revenue (strictly excluding deposit or withdrawal specific accounts)
            if not fee_coa:
                fee_coa = db.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == debit_txn.institution_id,
                    ChartOfAccount.usage_type == "FEES_CHARGES",
                    ~ChartOfAccount.code.in_(["4040", "4050"]),
                    ~ChartOfAccount.name.ilike("%deposit%"),
                    ~ChartOfAccount.name.ilike("%withdraw%"),
                    ChartOfAccount.is_postable == True,
                    ChartOfAccount.is_active == True
                ).first() or db.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == debit_txn.institution_id,
                    ChartOfAccount.usage_type == "FEES_CHARGES"
                ).first() or db.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == debit_txn.institution_id,
                    ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"])
                ).first()

            if fee_coa:
                line_cr2 = JournalEntryLine(
                    journal_entry_id=je.id,
                    gl_account_id=fee_coa.id,
                    line_number=3,
                    debit_amount=Decimal("0"),
                    credit_amount=Decimal(str(total_fees)),
                    narrative=f"Transfer Fee Income - {debit_txn.id.hex[:8]}"
                )
                db.add(line_cr2)

        db.flush()
        _post_lines_to_general_ledger(db, je)
    except Exception as e:
        print(f"[Transfer GL Posting] Notice: {e}")


def reverse_transaction(db: Session, transaction_id: uuid.UUID, payload: schemas.TransactionReversalCreate) -> models.TransactionReversal:
    orig = db.query(models.Transaction).filter(models.Transaction.id == transaction_id).first()
    if not orig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Original transaction not found")
    if orig.transaction_type_code in ("LOAN_REPAYMENT", "LOAN_REPAYMENT_CORRECTION"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Use the supervisor-approved loan repayment correction workflow for loan repayment transactions.",
        )

    # ── EOD Operational Lockout Guard ──
    enforce_eod_transaction_guard(db, orig.institution_id)

    if orig.status_code == "REVERSED":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Transaction has already been reversed")

    if orig.status_code not in ("POSTED", "COMPLETED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Only POSTED or COMPLETED transactions can be reversed. Current status: {orig.status_code}"
        )

    # Determine opposite direction
    rev_direction = "CREDIT" if orig.direction_code == "DEBIT" else "DEBIT"

    # Create counter reversal transaction
    rev_txn = models.Transaction(
        institution_id=orig.institution_id,
        branch_id=orig.branch_id,
        account_id=orig.account_id,
        transaction_type_code="REVERSAL",
        channel_code=orig.channel_code,
        status_code="POSTED",
        direction_code=rev_direction,
        amount=orig.amount,
        currency_code=orig.currency_code,
        narrative=f"Reversal of Txn {orig.id}: {payload.reason}",
        posted_at=datetime.utcnow(),
        created_by=payload.reversed_by,
        external_reference=f"REV-{orig.id.hex[:12].upper()}"
    )
    db.add(rev_txn)
    db.flush()

    # Link original and reversal in transaction_reversals table
    rev_record = models.TransactionReversal(
        original_transaction_id=orig.id,
        reversal_transaction_id=rev_txn.id,
        reason=payload.reason,
        reversed_by=payload.reversed_by,
        reversed_at=datetime.utcnow()
    )
    db.add(rev_record)

    # Update original transaction status
    orig.status_code = "REVERSED"

    # Apply counter balance update
    _apply_balance_update(db, orig.account_id, rev_direction, orig.amount, rev_txn.id)

    db.commit()
    db.refresh(rev_record)
    return rev_record


def get_transaction(db: Session, transaction_id: uuid.UUID) -> models.Transaction:
    txn = db.query(models.Transaction).filter(models.Transaction.id == transaction_id).first()
    if not txn:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found")
    return txn


def list_transactions(
    db: Session,
    account_id: Optional[uuid.UUID] = None,
    institution_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    direction_code: Optional[str] = None,
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    skip: int = 0,
    limit: int = 100
) -> List[models.Transaction]:
    query = db.query(models.Transaction)
    if account_id:
        query = query.filter(models.Transaction.account_id == account_id)
    if institution_id:
        query = query.filter(models.Transaction.institution_id == institution_id)
    if status_code:
        query = query.filter(models.Transaction.status_code == status_code)
    if direction_code:
        query = query.filter(models.Transaction.direction_code == direction_code)
    if from_date:
        query = query.filter(models.Transaction.value_date >= from_date)
    if to_date:
        query = query.filter(models.Transaction.value_date <= to_date)

    return query.order_by(models.Transaction.created_at.desc()).offset(skip).limit(limit).all()
