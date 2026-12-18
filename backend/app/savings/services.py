import uuid
from datetime import datetime, date, timedelta
from decimal import Decimal
from typing import Optional, List
from sqlalchemy.orm import Session
from fastapi import HTTPException, status

from app.savings import models, schemas
from app.account.models import Account, AccountProduct, AccountBalance, AccountHolder, AccountBalanceHistory
from app.account.services import recalculate_available_balance, AccountService
from app.transactions.models import Transaction
from app.transactions.services import create_transaction
from app.transactions.schemas import TransactionCreate
from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount
from app.gl.services import _post_lines_to_general_ledger


# ==================== DEPOSIT PRODUCTS ====================
def create_deposit_product(db: Session, payload: schemas.DepositProductCreate) -> models.DepositProduct:
    existing = db.query(models.DepositProduct).filter(
        models.DepositProduct.institution_id == payload.institution_id,
        models.DepositProduct.code == payload.code
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Deposit product '{payload.code}' already exists for this institution"
        )

    prod = models.DepositProduct(
        institution_id=payload.institution_id,
        code=payload.code,
        name=payload.name,
        description=payload.description,
        product_type_code=payload.product_type_code,
        currency_code=payload.currency_code,
        interest_rate=payload.interest_rate,
        interest_method_code=payload.interest_method_code,
        compounding_frequency_code=payload.compounding_frequency_code,
        minimum_balance=payload.minimum_balance,
        minimum_opening_amount=payload.minimum_opening_amount,
        maximum_balance=payload.maximum_balance,
        default_term_months=payload.default_term_months,
        min_term_months=payload.min_term_months,
        max_term_months=payload.max_term_months,
        early_withdrawal_allowed=payload.early_withdrawal_allowed,
        early_withdrawal_penalty_rate=payload.early_withdrawal_penalty_rate,
        dormancy_days=payload.dormancy_days,
        auto_renew=payload.auto_renew,
        is_active=payload.is_active
    )
    db.add(prod)
    db.flush()

    if payload.terms:
        for t in payload.terms:
            term = models.DepositTerm(
                deposit_product_id=prod.id,
                term_months=t.term_months,
                interest_rate=t.interest_rate,
                minimum_amount=t.minimum_amount,
                is_active=t.is_active
            )
            db.add(term)

    if payload.interest_tiers:
        for tier in payload.interest_tiers:
            t = models.SavingsInterestRate(
                deposit_product_id=prod.id,
                tier_min_balance=tier.tier_min_balance,
                tier_max_balance=tier.tier_max_balance,
                rate=tier.rate,
                is_active=tier.is_active
            )
            db.add(t)

    db.commit()
    db.refresh(prod)
    return prod


def list_deposit_products(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    product_type_code: Optional[str] = None,
    is_active: Optional[bool] = None
) -> List[models.DepositProduct]:
    query = db.query(models.DepositProduct)
    if institution_id:
        query = query.filter(models.DepositProduct.institution_id == institution_id)
    if product_type_code:
        query = query.filter(models.DepositProduct.product_type_code == product_type_code)
    if is_active is not None:
        query = query.filter(models.DepositProduct.is_active == is_active)
    return query.order_by(models.DepositProduct.name).all()


def get_deposit_product(db: Session, product_id: uuid.UUID) -> models.DepositProduct:
    prod = db.query(models.DepositProduct).filter(models.DepositProduct.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deposit product not found")
    return prod


def update_deposit_product(db: Session, product_id: uuid.UUID, payload: schemas.DepositProductUpdate) -> models.DepositProduct:
    prod = get_deposit_product(db, product_id)
    update_data = payload.model_dump(exclude_unset=True)
    terms_data = update_data.pop("terms", None)
    tiers_data = update_data.pop("interest_tiers", None)

    for field, val in update_data.items():
        setattr(prod, field, val)

    if terms_data is not None:
        db.query(models.DepositTerm).filter(models.DepositTerm.deposit_product_id == prod.id).delete()
        for term_in in terms_data:
            term = models.DepositTerm(
                deposit_product_id=prod.id,
                term_months=term_in["term_months"],
                interest_rate=term_in["interest_rate"],
                minimum_amount=term_in.get("minimum_amount"),
                is_active=term_in.get("is_active", True)
            )
            db.add(term)

    if tiers_data is not None:
        db.query(models.SavingsInterestRate).filter(models.SavingsInterestRate.deposit_product_id == prod.id).delete()
        for tier_in in tiers_data:
            tier = models.SavingsInterestRate(
                deposit_product_id=prod.id,
                tier_min_balance=tier_in["tier_min_balance"],
                tier_max_balance=tier_in.get("tier_max_balance"),
                rate=tier_in["rate"],
                is_active=tier_in.get("is_active", True)
            )
            db.add(tier)

    prod.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(prod)
    return prod


# ==================== FIXED DEPOSITS ====================
def _add_months(source_date: date, months: int) -> date:
    month = source_date.month - 1 + months
    year = source_date.year + month // 12
    month = month % 12 + 1
    day = min(source_date.day, [31, 29 if year % 4 == 0 and (year % 100 != 0 or year % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1])
    return date(year, month, day)


def open_fixed_deposit(db: Session, payload: schemas.FixedDepositCreate) -> models.FixedDeposit:
    if not payload.deposit_product_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot book deposit contract: No deposit/savings product selected. Please configure and select a deposit product first."
        )
    prod = get_deposit_product(db, payload.deposit_product_id)
    if not prod.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Selected deposit product is inactive")

    # Determine interest rate
    applied_rate = payload.interest_rate
    if applied_rate is None:
        matched_term = db.query(models.DepositTerm).filter(
            models.DepositTerm.deposit_product_id == prod.id,
            models.DepositTerm.term_months == payload.term_months,
            models.DepositTerm.is_active == True
        ).first()
        applied_rate = matched_term.interest_rate if matched_term else prod.interest_rate

    # If source account provided, debit principal
    if payload.source_account_id:
        src_bal = db.query(AccountBalance).filter(AccountBalance.account_id == payload.source_account_id).first()
        if not src_bal or Decimal(str(src_bal.available_balance)) < payload.principal_amount:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Insufficient funds in source account for FD opening principal: {payload.principal_amount}"
            )
        txn_debit = TransactionCreate(
            institution_id=payload.institution_id,
            account_id=payload.source_account_id,
            transaction_type_code="FD_CREATION_DEBIT",
            channel_code="SYSTEM",
            direction_code="DEBIT",
            amount=payload.principal_amount,
            currency_code=prod.currency_code,
            narrative=f"Fixed Deposit Booking Principal",
            created_by=payload.created_by,
            auto_post=True
        )
        create_transaction(db, txn_debit)

    # Find an AccountProduct for FD or fallback
    acc_prod = db.query(AccountProduct).filter(
        AccountProduct.institution_id == payload.institution_id,
        AccountProduct.product_type_code == "FIXED_DEPOSIT"
    ).first()
    if not acc_prod:
        acc_prod = db.query(AccountProduct).filter(AccountProduct.institution_id == payload.institution_id).first()

    from app.account.services import AccountService
    fd_acc_number = AccountService.generate_account_number(
        db,
        institution_id=payload.institution_id,
        client_id=payload.client_id,
        branch_id=payload.branch_id,
        currency_code=prod.currency_code
    )
    fd_account = Account(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id,
        client_id=payload.client_id,
        account_type_code="FIXED_DEPOSIT",
        account_product_id=acc_prod.id if acc_prod else None,
        account_number=fd_acc_number,
        currency_code=prod.currency_code,
        status_code="ACTIVE",
        opened_date=date.today(),
        opened_by=payload.created_by,
        notes=f"FD - {prod.name}"
    )
    db.add(fd_account)
    db.flush()

    # Link primary holder
    holder = AccountHolder(
        account_id=fd_account.id,
        client_id=payload.client_id,
        holder_type_code="PRIMARY",
        is_active=True
    )
    db.add(holder)

    # Initialize FD account balance
    fd_bal = AccountBalance(
        account_id=fd_account.id,
        ledger_balance=payload.principal_amount,
        available_balance=Decimal("0"),  # Locked during FD term
        blocked_amount=payload.principal_amount,
        as_of=datetime.utcnow()
    )
    db.add(fd_bal)

    # Record initial balance history for FD account
    db.add(AccountBalanceHistory(
        account_id=fd_account.id,
        balance=payload.principal_amount,
        recorded_at=datetime.utcnow()
    ))

    start = payload.start_date or date.today()
    maturity = _add_months(start, payload.term_months)
    cert_no = f"CERT-{uuid.uuid4().hex[:8].upper()}"

    # Record Core Transaction on the newly created Fixed Deposit account
    fd_credit_txn = Transaction(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id,
        account_id=fd_account.id,
        transaction_type_code="FD_BOOKING_CREDIT",
        channel_code="SYSTEM",
        status_code="POSTED",
        direction_code="CREDIT",
        amount=payload.principal_amount,
        currency_code=prod.currency_code,
        narrative=f"Fixed Deposit Booking Credit (Cert {cert_no})",
        description=f"Fixed deposit contract booked for term {payload.term_months} months at {applied_rate}% interest",
        value_date=start,
        posted_at=datetime.utcnow(),
        created_by=payload.created_by
    )
    db.add(fd_credit_txn)
    db.flush()

    fd = models.FixedDeposit(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id,
        client_id=payload.client_id,
        account_id=fd_account.id,
        source_account_id=payload.source_account_id,
        deposit_product_id=prod.id,
        certificate_number=cert_no,
        currency_code=prod.currency_code,
        principal_amount=payload.principal_amount,
        interest_rate=applied_rate,
        term_months=payload.term_months,
        start_date=start,
        maturity_date=maturity,
        maturity_instruction_code=payload.maturity_instruction_code,
        status_code="ACTIVE",
        accrued_interest=Decimal("0"),
        paid_interest=Decimal("0"),
        premature_withdrawal_penalty=Decimal("0"),
        auto_renew=payload.auto_renew,
        created_by=payload.created_by
    )
    db.add(fd)
    db.flush()

    # Post Double-Entry General Ledger Journal Entry for Fixed Deposit Booking
    try:
        fd_gl_id = getattr(prod, "gl_liability_account_id", None)
        if not fd_gl_id:
            fd_gl = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == payload.institution_id,
                ChartOfAccount.code.in_(["2031", "2032", "2030"]),
                ChartOfAccount.is_postable == True
            ).first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == payload.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True
            ).order_by(ChartOfAccount.code.asc()).first()
            if fd_gl:
                fd_gl_id = fd_gl.id

        src_gl_id = None
        if payload.source_account_id:
            src_acc = db.query(Account).filter(Account.id == payload.source_account_id).first()
            if src_acc:
                src_gl_id = src_acc.gl_account_id or AccountService.resolve_gl_account_id(
                    db,
                    institution_id=payload.institution_id,
                    account_type_code=src_acc.account_type_code,
                    preferred_gl_id=src_acc.gl_account_id,
                    currency_code=prod.currency_code
                )
        else:
            cash_gl = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == payload.institution_id,
                ChartOfAccount.code == "1010",
                ChartOfAccount.is_postable == True
            ).first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == payload.institution_id,
                ChartOfAccount.account_category_code == "ASSET",
                ChartOfAccount.is_postable == True
            ).order_by(ChartOfAccount.code.asc()).first()
            if cash_gl:
                src_gl_id = cash_gl.id

        if fd_gl_id and src_gl_id:
            je_book = JournalEntry(
                institution_id=payload.institution_id,
                branch_id=payload.branch_id,
                transaction_id=fd_credit_txn.id,
                entry_number=f"JE-FD-BOOK-{cert_no}",
                entry_date=start,
                description=f"Fixed Deposit Booking Principal - Cert {cert_no} (Acc {fd_account.account_number})",
                currency_code=prod.currency_code,
                status_code="DRAFT",
            )
            db.add(je_book)
            db.flush()

            db.add(JournalEntryLine(
                journal_entry_id=je_book.id,
                gl_account_id=src_gl_id,
                line_number=1,
                debit_amount=payload.principal_amount,
                credit_amount=Decimal("0"),
                narrative=f"FD Funding Debit - {cert_no}"
            ))
            db.add(JournalEntryLine(
                journal_entry_id=je_book.id,
                gl_account_id=fd_gl_id,
                line_number=2,
                debit_amount=Decimal("0"),
                credit_amount=payload.principal_amount,
                narrative=f"Fixed Deposit Liability Credit - {cert_no}"
            ))
            db.flush()
            _post_lines_to_general_ledger(db, je_book)
    except Exception as je_err:
        print(f"[FD Booking GL Posting Notice]: {je_err}")

    db.commit()
    db.refresh(fd)
    return fd


def accrue_fixed_deposit_interest(db: Session, fd_id: uuid.UUID, accrual_date: Optional[date] = None) -> models.FixedDepositInterest:
    fd = db.query(models.FixedDeposit).filter(models.FixedDeposit.id == fd_id).first()
    if not fd:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fixed deposit not found")

    target_date = accrual_date or date.today()
    existing = db.query(models.FixedDepositInterest).filter(
        models.FixedDepositInterest.fixed_deposit_id == fd.id,
        models.FixedDepositInterest.accrual_date == target_date
    ).first()
    if existing:
        return existing

    # Daily interest = (principal * rate / 100) / 365
    daily_rate = (Decimal(str(fd.interest_rate)) / Decimal("100")) / Decimal("365")
    accrued = (Decimal(str(fd.principal_amount)) * daily_rate).quantize(Decimal("0.0001"))

    new_cumulative = Decimal(str(fd.accrued_interest)) + accrued

    record = models.FixedDepositInterest(
        fixed_deposit_id=fd.id,
        accrual_date=target_date,
        rate=fd.interest_rate,
        principal_base=fd.principal_amount,
        accrued_amount=accrued,
        cumulative_amount=new_cumulative,
        is_posted=False
    )
    db.add(record)
    fd.accrued_interest = new_cumulative

    # Check maturity
    if target_date >= fd.maturity_date and fd.status_code == "ACTIVE":
        fd.status_code = "MATURED"

    db.flush()

    # Post Double-Entry General Ledger Journal Entry for Daily Interest Accrual
    if accrued > Decimal("0"):
        try:
            # Debit: Interest Expense on Fixed Deposits (5012 / 5010 / EXPENSE)
            interest_gl = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == fd.institution_id,
                ChartOfAccount.code.in_(["5012", "5011", "5010"]),
                ChartOfAccount.is_postable == True
            ).first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == fd.institution_id,
                ChartOfAccount.account_category_code == "EXPENSE",
                ChartOfAccount.is_postable == True
            ).first()

            # Credit: Accrued Interest Payable on Customer Deposits (2040 / 2031 / 2030 / LIABILITY)
            payable_gl = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == fd.institution_id,
                ChartOfAccount.code.in_(["2040", "2031", "2030"]),
                ChartOfAccount.is_postable == True
            ).first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == fd.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True
            ).first()

            if interest_gl and payable_gl:
                je_acc = JournalEntry(
                    institution_id=fd.institution_id,
                    branch_id=fd.branch_id,
                    entry_number=f"JE-FD-ACC-{record.id.hex[:8].upper()}",
                    entry_date=target_date,
                    description=f"Fixed Deposit Daily Interest Accrual - Cert {fd.certificate_number}",
                    currency_code=fd.currency_code,
                    status_code="DRAFT",
                )
                db.add(je_acc)
                db.flush()

                db.add(JournalEntryLine(
                    journal_entry_id=je_acc.id,
                    gl_account_id=interest_gl.id,
                    line_number=1,
                    debit_amount=accrued,
                    credit_amount=Decimal("0"),
                    narrative=f"FD Daily Interest Accrual Debit - {fd.certificate_number}"
                ))
                db.add(JournalEntryLine(
                    journal_entry_id=je_acc.id,
                    gl_account_id=payable_gl.id,
                    line_number=2,
                    debit_amount=Decimal("0"),
                    credit_amount=accrued,
                    narrative=f"FD Interest Payable Credit - {fd.certificate_number}"
                ))
                db.flush()
                _post_lines_to_general_ledger(db, je_acc)
                record.is_posted = True
                record.journal_entry_id = je_acc.id
        except Exception as acc_err:
            print(f"[FD Interest Accrual GL Notice]: {acc_err}")

    db.commit()
    db.refresh(record)
    return record


def withdraw_or_liquidate_fd(db: Session, fd_id: uuid.UUID, payload: schemas.FixedDepositWithdrawRequest) -> schemas.DepositWithdrawalOut:
    fd = db.query(models.FixedDeposit).filter(models.FixedDeposit.id == fd_id).first()
    if not fd:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fixed deposit not found")

    if fd.status_code in ("CLOSED", "CANCELLED", "ROLLED_OVER"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"FD is already {fd.status_code}")

    payout_account = db.query(Account).filter(Account.id == payload.payout_account_id).first()
    if not payout_account:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payout destination account not found")

    is_premature = date.today() < fd.maturity_date
    prod = fd.product

    penalty = Decimal("0")
    if is_premature:
        pen_rate = payload.penalty_rate_override or prod.early_withdrawal_penalty_rate or Decimal("0")
        penalty = (Decimal(str(fd.accrued_interest)) * (pen_rate / Decimal("100"))).quantize(Decimal("0.0001"))

    net_payout = Decimal(str(fd.principal_amount)) + Decimal(str(fd.accrued_interest)) - penalty

    # Credit payout destination account
    txn_credit = TransactionCreate(
        institution_id=fd.institution_id,
        account_id=payout_account.id,
        transaction_type_code="FD_PAYOUT_CREDIT",
        channel_code="SYSTEM",
        direction_code="CREDIT",
        amount=net_payout,
        currency_code=fd.currency_code,
        narrative=f"FD Liquidation Payout (Cert {fd.certificate_number})",
        created_by=payload.user_id,
        auto_post=True
    )
    txn = create_transaction(db, txn_credit)

    # Record withdrawal in deposit_withdrawals table
    withdrawal_type = "PREMATURE" if is_premature else "MATURITY"
    withdrawal = models.DepositWithdrawal(
        fixed_deposit_id=fd.id,
        account_id=payout_account.id,
        transaction_id=txn.id,
        withdrawal_type_code=withdrawal_type,
        principal_amount=fd.principal_amount,
        interest_amount=fd.accrued_interest,
        penalty_amount=penalty,
        currency_code=fd.currency_code,
        withdrawn_at=datetime.utcnow(),
        withdrawn_by=payload.user_id,
        notes=payload.notes
    )
    db.add(withdrawal)

    # Record complete transaction audit trail on the Fixed Deposit Account
    # 1. Debit Principal from FD Account
    fd_debit_txn = Transaction(
        institution_id=fd.institution_id,
        branch_id=fd.branch_id,
        account_id=fd.account_id,
        transaction_type_code="FD_LIQUIDATION_DEBIT",
        channel_code="SYSTEM",
        status_code="POSTED",
        direction_code="DEBIT",
        amount=fd.principal_amount,
        currency_code=fd.currency_code,
        narrative=f"Fixed Deposit Liquidation Principal - Cert {fd.certificate_number}",
        description=f"Liquidation of FD principal on contract {fd.certificate_number} ({withdrawal_type})",
        value_date=date.today(),
        posted_at=datetime.utcnow(),
        created_by=payload.user_id
    )
    db.add(fd_debit_txn)

    # 2. Credit Accrued Interest on FD Account (if interest earned)
    if fd.accrued_interest > Decimal("0"):
        fd_int_txn = Transaction(
            institution_id=fd.institution_id,
            branch_id=fd.branch_id,
            account_id=fd.account_id,
            transaction_type_code="FD_INTEREST_CREDIT",
            channel_code="SYSTEM",
            status_code="POSTED",
            direction_code="CREDIT",
            amount=fd.accrued_interest,
            currency_code=fd.currency_code,
            narrative=f"Fixed Deposit Accrued Interest Payout - Cert {fd.certificate_number}",
            value_date=date.today(),
            posted_at=datetime.utcnow(),
            created_by=payload.user_id
        )
        db.add(fd_int_txn)

    # 3. Debit Early Withdrawal Penalty on FD Account (if premature penalty)
    if penalty > Decimal("0"):
        fd_pen_txn = Transaction(
            institution_id=fd.institution_id,
            branch_id=fd.branch_id,
            account_id=fd.account_id,
            transaction_type_code="FD_PENALTY_DEBIT",
            channel_code="SYSTEM",
            status_code="POSTED",
            direction_code="DEBIT",
            amount=penalty,
            currency_code=fd.currency_code,
            narrative=f"Premature Liquidation Penalty - Cert {fd.certificate_number}",
            value_date=date.today(),
            posted_at=datetime.utcnow(),
            created_by=payload.user_id
        )
        db.add(fd_pen_txn)

    # Close FD Contract Record
    fd.status_code = "CLOSED"
    fd.closed_at = datetime.utcnow()
    fd.closed_by = payload.user_id
    fd.paid_interest = fd.accrued_interest
    fd.premature_withdrawal_penalty = penalty

    # Unlock & Zero FD Account Balance and record history
    fd_bal = db.query(AccountBalance).filter(AccountBalance.account_id == fd.account_id).first()
    if fd_bal:
        fd_bal.ledger_balance = Decimal("0")
        fd_bal.blocked_amount = Decimal("0")
        fd_bal.available_balance = Decimal("0")
        fd_bal.as_of = datetime.utcnow()
    db.add(AccountBalanceHistory(
        account_id=fd.account_id,
        balance=Decimal("0"),
        recorded_at=datetime.utcnow()
    ))

    # Post Balanced Double-Entry General Ledger Journal Entry for FD Liquidation & Payout
    try:
        # 1. FD Liability GL
        fd_gl_id = getattr(prod, "gl_liability_account_id", None)
        if not fd_gl_id:
            fd_gl = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == fd.institution_id,
                ChartOfAccount.code.in_(["2031", "2032", "2030"]),
                ChartOfAccount.is_postable == True
            ).first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == fd.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True
            ).order_by(ChartOfAccount.code.asc()).first()
            if fd_gl:
                fd_gl_id = fd_gl.id

        # 2. Payout Account Deposit Liability GL
        payout_gl_id = payout_account.gl_account_id or AccountService.resolve_gl_account_id(
            db,
            institution_id=fd.institution_id,
            account_type_code=payout_account.account_type_code,
            preferred_gl_id=payout_account.gl_account_id,
            currency_code=fd.currency_code
        )

        # 3. Interest Expense GL (5012 / 5010 / EXPENSE)
        interest_gl = db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == fd.institution_id,
            ChartOfAccount.code.in_(["5012", "5011", "5010"]),
            ChartOfAccount.is_postable == True
        ).first() or db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == fd.institution_id,
            ChartOfAccount.account_category_code == "EXPENSE",
            ChartOfAccount.usage_type.in_(["INTEREST_EXPENSE", "GENERAL"]),
            ChartOfAccount.is_postable == True
        ).first()

        # 4. Penalty Income GL (4120 / 4100 / REVENUE)
        penalty_gl = db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == fd.institution_id,
            ChartOfAccount.code.in_(["4120", "4100", "4220"]),
            ChartOfAccount.is_postable == True
        ).first() or db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == fd.institution_id,
            ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"]),
            ChartOfAccount.is_postable == True
        ).first()

        if fd_gl_id and payout_gl_id:
            je_liq = JournalEntry(
                institution_id=fd.institution_id,
                branch_id=fd.branch_id,
                transaction_id=txn.id,
                entry_number=f"JE-FD-LIQ-{withdrawal.id.hex[:8].upper()}",
                entry_date=date.today(),
                description=f"Fixed Deposit Liquidation - Cert {fd.certificate_number} ({withdrawal_type})",
                currency_code=fd.currency_code,
                status_code="DRAFT",
            )
            db.add(je_liq)
            db.flush()

            line_idx = 1
            # Leg 1 (Debit): Fixed Deposit Liability for principal
            db.add(JournalEntryLine(
                journal_entry_id=je_liq.id,
                gl_account_id=fd_gl_id,
                line_number=line_idx,
                debit_amount=fd.principal_amount,
                credit_amount=Decimal("0"),
                narrative=f"FD Principal Liquidation - {fd.certificate_number}"
            ))
            line_idx += 1

            # Leg 2 (Debit): Interest Expense for accrued interest
            if fd.accrued_interest > Decimal("0") and interest_gl:
                db.add(JournalEntryLine(
                    journal_entry_id=je_liq.id,
                    gl_account_id=interest_gl.id,
                    line_number=line_idx,
                    debit_amount=fd.accrued_interest,
                    credit_amount=Decimal("0"),
                    narrative=f"FD Interest Expense - {fd.certificate_number}"
                ))
                line_idx += 1

            # Leg 3 (Credit): Premature Penalty Income (if early liquidation)
            if penalty > Decimal("0") and penalty_gl:
                db.add(JournalEntryLine(
                    journal_entry_id=je_liq.id,
                    gl_account_id=penalty_gl.id,
                    line_number=line_idx,
                    debit_amount=Decimal("0"),
                    credit_amount=penalty,
                    narrative=f"Premature Withdrawal Penalty Income - {fd.certificate_number}"
                ))
                line_idx += 1

            # Leg 4 (Credit): Payout Customer Deposit Liability for net payout
            db.add(JournalEntryLine(
                journal_entry_id=je_liq.id,
                gl_account_id=payout_gl_id,
                line_number=line_idx,
                debit_amount=Decimal("0"),
                credit_amount=net_payout,
                narrative=f"FD Payout Credit - Acc {payout_account.account_number}"
            ))
            db.flush()
            _post_lines_to_general_ledger(db, je_liq)
    except Exception as je_liq_err:
        print(f"[FD Liquidation GL Notice]: {je_liq_err}")

    db.commit()
    db.refresh(withdrawal)

    return schemas.DepositWithdrawalOut(
        id=withdrawal.id,
        fixed_deposit_id=fd.id,
        account_id=payout_account.id,
        transaction_id=txn.id,
        withdrawal_type_code=withdrawal_type,
        withdrawal_type_domain="DEPOSIT_WITHDRAWAL_TYPE",
        principal_amount=fd.principal_amount,
        interest_amount=fd.accrued_interest,
        penalty_amount=penalty,
        net_amount=net_payout,
        currency_code=fd.currency_code,
        withdrawn_at=withdrawal.withdrawn_at,
        notes=payload.notes
    )


def rollover_fixed_deposit(db: Session, fd_id: uuid.UUID, payload: schemas.FixedDepositRolloverRequest) -> models.FixedDeposit:
    old_fd = db.query(models.FixedDeposit).filter(models.FixedDeposit.id == fd_id).first()
    if not old_fd:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fixed deposit not found")

    if old_fd.status_code not in ("ACTIVE", "MATURED"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot rollover FD with status {old_fd.status_code}")

    new_principal = Decimal(str(old_fd.principal_amount))
    if payload.add_accrued_interest:
        new_principal += Decimal(str(old_fd.accrued_interest))

    term = payload.new_term_months or old_fd.term_months
    rate = payload.new_interest_rate or old_fd.interest_rate

    old_fd.status_code = "ROLLED_OVER"
    old_fd.closed_at = datetime.utcnow()
    old_fd.closed_by = payload.user_id

    start = date.today()
    maturity = _add_months(start, term)
    cert_no = f"CERT-{uuid.uuid4().hex[:8].upper()}"

    new_fd = models.FixedDeposit(
        institution_id=old_fd.institution_id,
        branch_id=old_fd.branch_id,
        client_id=old_fd.client_id,
        account_id=old_fd.account_id,
        source_account_id=old_fd.source_account_id,
        deposit_product_id=old_fd.deposit_product_id,
        certificate_number=cert_no,
        currency_code=old_fd.currency_code,
        principal_amount=new_principal,
        interest_rate=rate,
        term_months=term,
        start_date=start,
        maturity_date=maturity,
        maturity_instruction_code=old_fd.maturity_instruction_code,
        status_code="ACTIVE",
        accrued_interest=Decimal("0"),
        paid_interest=Decimal("0"),
        premature_withdrawal_penalty=Decimal("0"),
        rolled_over_from_id=old_fd.id,
        auto_renew=payload.auto_renew if payload.auto_renew is not None else old_fd.auto_renew,
        created_by=payload.user_id
    )
    db.add(new_fd)
    db.flush()

    # If accrued interest was capitalized into the new principal, record transaction and GL entry
    if payload.add_accrued_interest and Decimal(str(old_fd.accrued_interest)) > Decimal("0"):
        int_txn = Transaction(
            institution_id=old_fd.institution_id,
            branch_id=old_fd.branch_id,
            account_id=old_fd.account_id,
            transaction_type_code="FD_INTEREST_CREDIT",
            channel_code="SYSTEM",
            status_code="POSTED",
            direction_code="CREDIT",
            amount=old_fd.accrued_interest,
            currency_code=old_fd.currency_code,
            narrative=f"FD Rollover Interest Capitalization - Cert {old_fd.certificate_number}",
            value_date=date.today(),
            posted_at=datetime.utcnow(),
            created_by=payload.user_id
        )
        db.add(int_txn)

        try:
            interest_gl = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == old_fd.institution_id,
                ChartOfAccount.code.in_(["5012", "5010"]),
                ChartOfAccount.is_postable == True
            ).first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == old_fd.institution_id,
                ChartOfAccount.account_category_code == "EXPENSE",
                ChartOfAccount.is_postable == True
            ).first()

            fd_gl = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == old_fd.institution_id,
                ChartOfAccount.code.in_(["2031", "2032", "2030"]),
                ChartOfAccount.is_postable == True
            ).first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == old_fd.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True
            ).first()

            if interest_gl and fd_gl:
                je_roll = JournalEntry(
                    institution_id=old_fd.institution_id,
                    branch_id=old_fd.branch_id,
                    transaction_id=int_txn.id,
                    entry_number=f"JE-FD-ROLL-{cert_no}",
                    entry_date=start,
                    description=f"FD Rollover Interest Capitalization - {cert_no} from {old_fd.certificate_number}",
                    currency_code=old_fd.currency_code,
                    status_code="DRAFT",
                )
                db.add(je_roll)
                db.flush()

                db.add(JournalEntryLine(
                    journal_entry_id=je_roll.id,
                    gl_account_id=interest_gl.id,
                    line_number=1,
                    debit_amount=old_fd.accrued_interest,
                    credit_amount=Decimal("0"),
                    narrative=f"FD Rollover Interest Capitalization Expense - {cert_no}"
                ))
                db.add(JournalEntryLine(
                    journal_entry_id=je_roll.id,
                    gl_account_id=fd_gl.id,
                    line_number=2,
                    debit_amount=Decimal("0"),
                    credit_amount=old_fd.accrued_interest,
                    narrative=f"FD Rollover Liability Addition - {cert_no}"
                ))
                db.flush()
                _post_lines_to_general_ledger(db, je_roll)
        except Exception as roll_err:
            print(f"[FD Rollover GL Notice]: {roll_err}")

    # Update FD Account Balance and history for new principal
    fd_bal = db.query(AccountBalance).filter(AccountBalance.account_id == old_fd.account_id).first()
    if fd_bal:
        fd_bal.ledger_balance = new_principal
        fd_bal.blocked_amount = new_principal
        fd_bal.available_balance = Decimal("0")
        fd_bal.as_of = datetime.utcnow()
    db.add(AccountBalanceHistory(
        account_id=old_fd.account_id,
        balance=new_principal,
        recorded_at=datetime.utcnow()
    ))

    db.commit()
    db.refresh(new_fd)
    return new_fd


def get_fixed_deposit(db: Session, fd_id: uuid.UUID) -> models.FixedDeposit:
    fd = db.query(models.FixedDeposit).filter(models.FixedDeposit.id == fd_id).first()
    if not fd:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fixed deposit not found")
    return fd


def list_fixed_deposits(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    client_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    skip: int = 0,
    limit: int = 100
) -> List[models.FixedDeposit]:
    query = db.query(models.FixedDeposit)
    if institution_id:
        query = query.filter(models.FixedDeposit.institution_id == institution_id)
    if client_id:
        query = query.filter(models.FixedDeposit.client_id == client_id)
    if status_code:
        query = query.filter(models.FixedDeposit.status_code == status_code)
    return query.order_by(models.FixedDeposit.created_at.desc()).offset(skip).limit(limit).all()


def list_deposit_withdrawals(
    db: Session,
    fixed_deposit_id: Optional[uuid.UUID] = None,
    account_id: Optional[uuid.UUID] = None,
    skip: int = 0,
    limit: int = 100
) -> List[schemas.DepositWithdrawalOut]:
    query = db.query(models.DepositWithdrawal)
    if fixed_deposit_id:
        query = query.filter(models.DepositWithdrawal.fixed_deposit_id == fixed_deposit_id)
    if account_id:
        query = query.filter(models.DepositWithdrawal.account_id == account_id)
    withdrawals = query.order_by(models.DepositWithdrawal.withdrawn_at.desc()).offset(skip).limit(limit).all()
    return [
        schemas.DepositWithdrawalOut(
            id=w.id,
            fixed_deposit_id=w.fixed_deposit_id,
            account_id=w.account_id,
            transaction_id=w.transaction_id,
            withdrawal_type_code=w.withdrawal_type_code,
            withdrawal_type_domain=w.withdrawal_type_domain,
            principal_amount=w.principal_amount,
            interest_amount=w.interest_amount,
            penalty_amount=w.penalty_amount,
            net_amount=w.principal_amount + w.interest_amount - w.penalty_amount,
            currency_code=w.currency_code,
            withdrawn_at=w.withdrawn_at,
            notes=w.notes
        )
        for w in withdrawals
    ]
