import uuid
import logging
from contextlib import contextmanager
from datetime import datetime, date, timedelta
from decimal import Decimal
from typing import Optional, List, Dict, Tuple
from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from fastapi import HTTPException, status

from app.database import ReportingSessionLocal, get_active_session_factory
from app.loans import models, schemas
from app.account.models import Account, AccountProduct, AccountBalance, AccountBalanceHistory, AccountHolder
from app.transactions.models import Transaction, TransactionReversal
from app.transactions.services import create_transaction
from app.transactions.schemas import TransactionCreate
from app.eod.services import enforce_eod_transaction_guard


logger = logging.getLogger(__name__)


@contextmanager
def _use_cbs_db(cbs_db: Optional[Session]):
    """Yield the caller-supplied CBS session, or open/commit/close a fallback CBS session."""
    if cbs_db is not None:
        yield cbs_db
        return
    session = get_active_session_factory()()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def _require_atomic_financial_sessions(loans_db: Session, cbs_db: Session) -> None:
    if loans_db is not cbs_db or not getattr(loans_db, "twophase", False):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Cross-service financial postings require a shared two-phase database session. "
                "No financial changes were committed."
            ),
        )


def _validate_repayment_two_phase_support(db: Session) -> None:
    if db.info.get("repayment_two_phase_support_verified"):
        return

    from app.account.models import Account, AccountBalance, AccountBalanceHistory, AccountHolder, AccountProduct
    from app.eod.models import LoanPenaltyAccrual
    from app.gl.models import ChartOfAccount, JournalEntry, JournalEntryLine
    from app.system.models import BusinessDate

    participant_models = (
        models.Loan,
        models.LoanRepayment,
        models.LoanRepaymentAllocation,
        models.LoanRepaymentTransactionLink,
        models.LoanPaymentSchedule,
        models.LoanScheduleLine,
        Account,
        AccountBalance,
        AccountBalanceHistory,
        AccountHolder,
        AccountProduct,
        Transaction,
        ChartOfAccount,
        JournalEntry,
        JournalEntryLine,
        LoanPenaltyAccrual,
        BusinessDate,
    )
    engines = {}
    for model in participant_models:
        engine = db.get_bind(mapper=model)
        engines[id(engine)] = engine

    for engine in engines.values():
        dialect = engine.dialect
        if dialect.name != "postgresql" or not all(
            callable(getattr(dialect, method, None))
            for method in (
                "do_begin_twophase",
                "do_prepare_twophase",
                "do_commit_twophase",
                "do_rollback_twophase",
            )
        ):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Repayments require PostgreSQL two-phase commit on every "
                    "participating database. No repayment changes were committed."
                ),
            )
        try:
            with engine.connect() as connection:
                max_prepared = int(
                    connection.exec_driver_sql(
                        "SHOW max_prepared_transactions"
                    ).scalar()
                    or 0
                )
        except SQLAlchemyError as exc:
            logger.exception(
                "Could not verify two-phase commit support for a repayment database"
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Repayment database two-phase commit could not be verified. "
                    "No repayment changes were committed."
                ),
            ) from exc
        if max_prepared <= 0:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Repayment database two-phase commit is disabled "
                    "(max_prepared_transactions must be greater than zero). "
                    "No repayment changes were committed."
                ),
            )
    db.info["repayment_two_phase_support_verified"] = True


def _commit_repayment_postings(loans_db: Session, cbs_db: Session) -> None:
    sessions = {id(session): session for session in (loans_db, cbs_db)}.values()
    try:
        _require_atomic_financial_sessions(loans_db, cbs_db)
        _validate_repayment_two_phase_support(loans_db)
        loans_db.prepare()
        loans_db.commit()
    except Exception:
        for session in sessions:
            session.rollback()
        raise


def _add_months(source_date: date, months: int) -> date:
    month = source_date.month - 1 + months
    year = source_date.year + month // 12
    month = month % 12 + 1
    day = min(source_date.day, [31, 29 if year % 4 == 0 and (year % 100 != 0 or year % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1])
    return date(year, month, day)


def _refresh_loan_days_past_due(
    db: Session,
    loans: List[models.Loan],
    cbs_db: Optional[Session] = None,
    as_of_date: Optional[date] = None,
) -> None:
    """Derive current loan DPD from unpaid installments and institution business dates."""
    terminal_statuses = {"CLOSED", "WRITTEN_OFF", "CANCELLED"}
    eligible_loans = []
    for loan in loans:
        if not loan.disbursement_date or (loan.status_code or "").upper() in terminal_statuses:
            loan.days_past_due = 0
        else:
            eligible_loans.append(loan)

    if not eligible_loans:
        return

    loan_ids = [loan.id for loan in eligible_loans]
    current_schedules = (
        db.query(models.LoanPaymentSchedule.loan_id, models.LoanPaymentSchedule.id)
        .filter(
            models.LoanPaymentSchedule.loan_id.in_(loan_ids),
            models.LoanPaymentSchedule.is_current == True,
        )
        .all()
    )
    schedules_by_loan = {}
    schedule_ids = []
    for loan_id, schedule_id in current_schedules:
        schedules_by_loan.setdefault(loan_id, []).append(schedule_id)
        schedule_ids.append(schedule_id)

    if not schedule_ids:
        return

    lines_by_schedule = {}
    lines = (
        db.query(models.LoanScheduleLine)
        .filter(models.LoanScheduleLine.loan_payment_schedule_id.in_(schedule_ids))
        .all()
    )
    for line in lines:
        lines_by_schedule.setdefault(line.loan_payment_schedule_id, []).append(line)

    from app.system.models import BusinessDate

    institution_ids = {loan.institution_id for loan in eligible_loans}
    with _use_cbs_db(cbs_db) as cbs:
        business_dates = {
            record.institution_id: record.current_date
            for record in cbs.query(BusinessDate)
            .filter(
                BusinessDate.institution_id.in_(institution_ids),
                BusinessDate.branch_id.is_(None),
            )
            .all()
        }

    for loan in eligible_loans:
        schedule_ids_for_loan = schedules_by_loan.get(loan.id, [])
        if not schedule_ids_for_loan:
            continue

        reference_date = as_of_date or business_dates.get(loan.institution_id) or date.today()
        loan_dpd = 0
        for schedule_id in schedule_ids_for_loan:
            for line in lines_by_schedule.get(schedule_id, []):
                due_date = line.due_date
                if isinstance(due_date, datetime):
                    due_date = due_date.date()
                if not due_date or due_date >= reference_date or (line.status_code or "").upper() == "PAID":
                    continue

                remaining_due = sum(
                    (
                        max(
                            Decimal("0"),
                            Decimal(str(getattr(line, f"{amount}_due", 0) or 0))
                            - Decimal(str(getattr(line, f"{amount}_paid", 0) or 0)),
                        )
                        for amount in ("principal", "interest", "fees")
                    ),
                    Decimal("0"),
                )
                if remaining_due > 0:
                    loan_dpd = max(loan_dpd, (reference_date - due_date).days)

        loan.days_past_due = loan_dpd


# Canonical Repayment Frequency Code Map (from database_schemas/csv/Repayment_Frequency.csv)
FREQUENCY_CANONICAL_MAP = {
    "MONTHLY": "MTH",
    "MTH": "MTH",
    "DAILY": "DLY",
    "DLY": "DLY",
    "WEEKLY": "WKY",
    "WKY": "WKY",
    "FORTNIGHTLY": "FNY",
    "BI_WEEKLY": "FNY",
    "FNY": "FNY",
    "QUARTERLY": "QTR",
    "QTR": "QTR",
    "HALF_YEARLY": "HYR",
    "SEMI_ANNUALLY": "HYR",
    "HYR": "HYR",
    "ANNUALLY": "ANN",
    "ANNUAL": "ANN",
    "ANN": "ANN",
    "BULLET": "BUL",
    "BUL": "BUL",
    "REVOLVING": "REV",
    "REV": "REV",
    "ON_DEMAND": "ODD",
    "ODD": "ODD",
}


def normalize_repayment_frequency(freq: Optional[str]) -> str:
    if not freq:
        return "MTH"
    return FREQUENCY_CANONICAL_MAP.get(freq.upper().strip(), freq.upper().strip())


def _add_frequency(source_date: date, count: int, frequency: str = "MTH") -> date:
    code = normalize_repayment_frequency(frequency)
    if code == "DLY":
        return source_date + timedelta(days=count)
    elif code == "WKY":
        return source_date + timedelta(weeks=count)
    elif code == "FNY":
        return source_date + timedelta(weeks=count * 2)
    elif code == "QTR":
        return _add_months(source_date, count * 3)
    elif code == "HYR":
        return _add_months(source_date, count * 6)
    elif code == "ANN":
        return _add_months(source_date, count * 12)
    else:  # MTH or default
        return _add_months(source_date, count)


# ==================== LOAN PRODUCTS ====================
def _validate_configured_product_funding_gl(
    cbs_db: Session,
    institution_id: uuid.UUID,
    currency_code: str,
    funding_gl_account_id: Optional[uuid.UUID],
    product_name: str,
):
    from app.gl.models import ChartOfAccount

    if not funding_gl_account_id:
        raise HTTPException(
            status_code=400,
            detail=f"Select a Funding GL account for loan product '{product_name}'.",
        )

    funding_gl = cbs_db.query(ChartOfAccount).filter(
        ChartOfAccount.id == funding_gl_account_id,
    ).with_for_update().first()
    if (
        not funding_gl
        or funding_gl.institution_id != institution_id
        or not funding_gl.is_active
        or not funding_gl.is_postable
        or funding_gl.account_category_code != "ASSET"
        or (
            funding_gl.currency_code
            and funding_gl.currency_code.upper() != currency_code.upper()
        )
    ):
        raise HTTPException(
            status_code=400,
            detail=(
                f"The Funding GL for loan product '{product_name}' must be an active, postable "
                f"asset account in {currency_code} at this institution."
            ),
        )
    return funding_gl


def create_loan_product(db: Session, payload: schemas.LoanProductCreate, cbs_db: Optional[Session] = None) -> models.LoanProduct:
    existing = db.query(models.LoanProduct).filter(
        models.LoanProduct.institution_id == payload.institution_id,
        models.LoanProduct.code == payload.code
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Loan product '{payload.code}' already exists for this institution"
        )
    
    prod_dict = payload.model_dump()
    if "repayment_frequency_code" in prod_dict:
        prod_dict["repayment_frequency_code"] = normalize_repayment_frequency(prod_dict["repayment_frequency_code"])
    
    # Auto-resolve standard Chart of Account GL links if not explicitly specified
    from app.gl.models import ChartOfAccount
    with _use_cbs_db(cbs_db) as cbs:
        if not prod_dict.get("portfolio_gl_account_id"):
            gl_1200 = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == payload.institution_id,
                ChartOfAccount.code == "1200"
            ).first()
            if gl_1200:
                prod_dict["portfolio_gl_account_id"] = gl_1200.id

        if not prod_dict.get("interest_income_gl_account_id"):
            gl_4010 = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == payload.institution_id,
                ChartOfAccount.code == "4010"
            ).first()
            if gl_4010:
                prod_dict["interest_income_gl_account_id"] = gl_4010.id

        if not prod_dict.get("funding_gl_account_id"):
            gl_funding = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == payload.institution_id,
                ChartOfAccount.code.in_(["1010", "1000"]),
                ChartOfAccount.account_category_code == "ASSET",
                ChartOfAccount.is_active == True,
                ChartOfAccount.is_postable == True,
                (ChartOfAccount.currency_code == payload.currency_code)
                | (ChartOfAccount.currency_code.is_(None)),
            ).order_by(ChartOfAccount.code.asc()).first()
            if gl_funding:
                prod_dict["funding_gl_account_id"] = gl_funding.id
        _validate_configured_product_funding_gl(
            cbs,
            payload.institution_id,
            payload.currency_code,
            prod_dict.get("funding_gl_account_id"),
            payload.name,
        )

    prod = models.LoanProduct(**prod_dict)
    db.add(prod)
    db.commit()
    db.refresh(prod)
    return prod


def list_loan_products(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    is_active: Optional[bool] = None
) -> List[models.LoanProduct]:
    query = db.query(models.LoanProduct)
    if institution_id:
        query = query.filter(models.LoanProduct.institution_id == institution_id)
    if is_active is not None:
        query = query.filter(models.LoanProduct.is_active == is_active)
    return query.order_by(models.LoanProduct.name).all()


def get_loan_product(db: Session, product_id: uuid.UUID) -> models.LoanProduct:
    prod = db.query(models.LoanProduct).filter(models.LoanProduct.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan product not found")
    return prod


def update_loan_product(db: Session, product_id: uuid.UUID, payload: schemas.LoanProductUpdate, cbs_db: Optional[Session] = None) -> models.LoanProduct:
    prod = get_loan_product(db, product_id)
    updates = payload.model_dump(exclude_unset=True)
    if "repayment_frequency_code" in updates:
        updates["repayment_frequency_code"] = normalize_repayment_frequency(updates["repayment_frequency_code"])
    for field, val in updates.items():
        setattr(prod, field, val)

    from app.gl.models import ChartOfAccount
    with _use_cbs_db(cbs_db) as cbs:
        if not prod.portfolio_gl_account_id:
            gl_1200 = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == prod.institution_id,
                ChartOfAccount.code == "1200"
            ).first()
            if gl_1200:
                prod.portfolio_gl_account_id = gl_1200.id

        if not prod.interest_income_gl_account_id:
            gl_4010 = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == prod.institution_id,
                ChartOfAccount.code == "4010"
            ).first()
            if gl_4010:
                prod.interest_income_gl_account_id = gl_4010.id

        if not prod.funding_gl_account_id:
            gl_funding = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == prod.institution_id,
                ChartOfAccount.code.in_(["1010", "1000"]),
                ChartOfAccount.account_category_code == "ASSET",
                ChartOfAccount.is_active == True,
                ChartOfAccount.is_postable == True,
                (ChartOfAccount.currency_code == prod.currency_code)
                | (ChartOfAccount.currency_code.is_(None)),
            ).order_by(ChartOfAccount.code.asc()).first()
            if gl_funding:
                prod.funding_gl_account_id = gl_funding.id
        _validate_configured_product_funding_gl(
            cbs,
            prod.institution_id,
            prod.currency_code,
            prod.funding_gl_account_id,
            prod.name,
        )

    db.commit()
    db.refresh(prod)
    return prod


# ==================== LOAN OFFICER ASSIGNMENT ====================
def assign_loan_officer(db: Session, client_id: uuid.UUID, officer_id: Optional[uuid.UUID], cbs_db: Optional[Session] = None) -> Optional[uuid.UUID]:
    """
    Resolve the loan officer for a client relationship.
    The officer who first brings the client to a loan is assigned to the client and keeps
    ownership: an already-assigned client officer is never overwritten by later applications.
    Returns the officer id the new application/loan should be attributed to.
    """
    from app.client.models import Client
    with _use_cbs_db(cbs_db) as cbs:
        client = cbs.query(Client).filter(Client.id == client_id).first()
        if client is None:
            return officer_id
        if client.loan_officer_id:
            return client.loan_officer_id
        if officer_id:
            client.loan_officer_id = officer_id
        return officer_id


# ==================== LOAN APPLICATIONS ====================
def _calculate_collateral_loan_capacity(
    collaterals: List[schemas.LoanCollateralCreate],
    settings_by_type: Dict[str, models.CollateralTypeSetting],
) -> tuple[Decimal, List[str]]:
    supported_amount = Decimal("0")
    missing_settings = set()
    for collateral in collaterals:
        type_code = collateral.collateral_type_code.strip().upper()
        setting = settings_by_type.get(type_code)
        if not setting or not setting.is_active:
            missing_settings.add(type_code)
            continue
        max_ltv = Decimal(str(setting.max_ltv_percentage))
        if max_ltv <= 0:
            missing_settings.add(type_code)
            continue
        market_value = Decimal(str(collateral.market_value or collateral.estimated_value or 0))
        supported_amount += market_value * max_ltv / Decimal("100")
    return supported_amount, sorted(missing_settings)


def create_loan_application(db: Session, payload: schemas.LoanApplicationCreate, cbs_db: Optional[Session] = None) -> models.LoanApplication:
    if not payload.loan_product_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot apply for loan: No loan product selected. Please configure and select a loan product first."
        )
    prod = get_loan_product(db, payload.loan_product_id)
    if not prod.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Selected loan product is inactive")

    if payload.requested_amount < prod.min_amount or payload.requested_amount > prod.max_amount:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Requested amount must be between {prod.min_amount} and {prod.max_amount}"
        )

    if payload.requested_term_months < prod.min_term_months or payload.requested_term_months > prod.max_term_months:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Requested term must be between {prod.min_term_months} and {prod.max_term_months} months"
        )

    # Enforce collateral coverage using the configured BNR maximum LTV for each pledged type.
    if prod.requires_collateral and not payload.collaterals:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Loan product '{prod.name}' ({prod.code}) requires collateral pledged on this application.",
        )
    if payload.collaterals:
        settings = list_collateral_type_settings(db, payload.institution_id)
        settings_by_type = {setting.collateral_type_code.strip().upper(): setting for setting in settings}
        supported_amount, missing_settings = _calculate_collateral_loan_capacity(
            payload.collaterals,
            settings_by_type,
        )
        if missing_settings:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "No active BNR maximum LTV is configured for collateral type(s): "
                    f"{', '.join(missing_settings)}. Configure collateral settings before submitting."
                ),
            )
        if supported_amount < payload.requested_amount:
            shortfall = payload.requested_amount - supported_amount
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Application collateral supports {supported_amount:,.2f} of the requested "
                    f"{payload.requested_amount:,.2f} at the configured BNR maximum LTVs. "
                    f"Additional eligible loan support required: {shortfall:,.2f}."
                ),
            )

    if prod.requires_guarantor:
        has_payload_guarantor = bool(payload.guarantors and len(payload.guarantors) > 0)
        has_purpose_guarantor = bool(payload.purpose and "[Guarantors:" in payload.purpose)
        if not (has_payload_guarantor or has_purpose_guarantor):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Loan product '{prod.name}' ({prod.code}) requires a guarantor. Please add at least one guarantor before submitting."
            )

    app_num = f"LA-{uuid.uuid4().hex[:8].upper()}"
    # Loan officer who brought the client: explicit selection, else the user creating the application
    loan_officer_id = assign_loan_officer(db, payload.client_id, payload.loan_officer_id or payload.created_by, cbs_db=cbs_db)

    # ── Fee Assessment & Concessions ──
    fee_gross = Decimal(str(payload.fee_amount or 0))
    fee_waiver = Decimal(str(payload.fee_waiver_amount or 0))
    net_fee = max(Decimal("0"), fee_gross - fee_waiver)

    fee_status = "STANDARD"
    if fee_gross > Decimal("0"):
        if net_fee == Decimal("0"):
            fee_status = "WAIVED"
        elif fee_waiver > Decimal("0"):
            fee_status = "PARTIALLY_ADJUSTED"
        else:
            fee_status = "PENDING"

    with _use_cbs_db(cbs_db) as cbs:
        fee_acc_id = payload.fee_account_id
        if not fee_acc_id and payload.collect_fee_now:
            primary_holder = (
                cbs.query(AccountHolder)
                .join(Account, Account.id == AccountHolder.account_id)
                .filter(
                    AccountHolder.client_id == payload.client_id,
                    Account.institution_id == payload.institution_id,
                    Account.account_type_code.in_(["CURRENT", "SAVINGS"]),
                    Account.status_code.in_(["0", "ACTIVE"])
                )
                .first()
            )
            if primary_holder:
                fee_acc_id = primary_holder.account_id

        fee_txn_id = None
        if payload.collect_fee_now and net_fee > Decimal("0") and fee_acc_id:
            fee_acc = cbs.query(Account).filter(Account.id == fee_acc_id).first()
            if not fee_acc or fee_acc.status_code not in ("0", "ACTIVE"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Application fee debit account is invalid or not in ACTIVE status."
                )
            bal = cbs.query(AccountBalance).filter(AccountBalance.account_id == fee_acc_id).first()
            avail = bal.available_balance if bal else Decimal("0")
            if avail < net_fee:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Insufficient available funds in client account ({avail:,.2f} {fee_acc.currency_code}) to pay application fee of {net_fee:,.2f}."
                )

            # Post DEBIT Transaction
            fee_txn_in = TransactionCreate(
                institution_id=payload.institution_id,
                account_id=fee_acc_id,
                transaction_type_code="LOAN_APPLICATION_FEE",
                channel_code="SYSTEM",
                direction_code="DEBIT",
                amount=net_fee,
                currency_code=fee_acc.currency_code,
                narrative=f"Loan Application Fee - {app_num}",
                created_by=payload.created_by,
                auto_post=True
            )
            fee_txn = create_transaction(cbs, fee_txn_in)
            fee_txn_id = fee_txn.id
            fee_status = "COLLECTED"

            # Balanced General Ledger Posting (Debit Customer Deposits, Credit Fee Income 4120)
            from app.gl.models import ChartOfAccount, JournalEntry, JournalEntryLine
            from app.gl.services import _post_lines_to_general_ledger

            fee_gl = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == payload.institution_id,
                ChartOfAccount.code.in_(["4120", "4100", "4110"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).first()
            dep_gl_id = fee_acc.gl_account_id
            if not dep_gl_id:
                dep_gl = cbs.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == payload.institution_id,
                    ChartOfAccount.code.in_(["2011", "2010", "2021"]),
                    ChartOfAccount.is_postable == True,
                    ChartOfAccount.is_active == True,
                ).first()
                if dep_gl:
                    dep_gl_id = dep_gl.id

            if fee_gl and dep_gl_id:
                try:
                    je = JournalEntry(
                        institution_id=payload.institution_id,
                        branch_id=payload.branch_id,
                        entry_number=f"JE-LAF-{uuid.uuid4().hex[:8].upper()}",
                        entry_date=date.today(),
                        posted_at=datetime.utcnow(),
                        currency_code=fee_acc.currency_code,
                        description=f"Loan Application Fee Collection - {app_num}",
                        status_code="POSTED",
                        created_by=payload.created_by
                    )
                    cbs.add(je)
                    cbs.flush()
                    # Debit Customer Deposits
                    cbs.add(JournalEntryLine(
                        journal_entry_id=je.id,
                        gl_account_id=dep_gl_id,
                        line_number=1,
                        debit_amount=net_fee,
                        credit_amount=Decimal("0"),
                        narrative=f"Debit Customer Deposit for App Fee - {app_num}"
                    ))
                    # Credit Fee Income
                    cbs.add(JournalEntryLine(
                        journal_entry_id=je.id,
                        gl_account_id=fee_gl.id,
                        line_number=2,
                        debit_amount=Decimal("0"),
                        credit_amount=net_fee,
                        narrative=f"Credit Loan Application Fee Income - {app_num}"
                    ))
                    cbs.flush()
                    _post_lines_to_general_ledger(cbs, je)
                except Exception as e:
                    print(f"[Loan App Fee GL Posting Warning]: {e}")

    app = models.LoanApplication(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id,
        client_id=payload.client_id,
        loan_product_id=payload.loan_product_id,
        application_number=app_num,
        requested_amount=payload.requested_amount,
        requested_term_months=payload.requested_term_months,
        requested_rate=payload.requested_rate or prod.interest_rate,
        purpose=payload.purpose,
        status_code="PENDING_APPROVAL",
        fee_amount=fee_gross,
        fee_waiver_amount=fee_waiver,
        fee_status=fee_status,
        fee_notes=payload.fee_notes,
        fee_account_id=fee_acc_id,
        fee_transaction_id=fee_txn_id,
        created_by=payload.created_by,
        loan_officer_id=loan_officer_id
    )
    db.add(app)
    db.flush()

    # Persist structured guarantors & collaterals attached to the loan application
    if payload.guarantors:
        for g in payload.guarantors:
            db.add(models.LoanGuarantor(
                loan_application_id=app.id,
                client_id=g.client_id,
                guaranteed_amount=g.guaranteed_amount,
                relationship_code=g.relationship_code,
                notes=g.notes
            ))

    if payload.collaterals:
        for c in payload.collaterals:
            mkt = Decimal(str(c.market_value or c.estimated_value or 0))
            setting = (
                db.query(models.CollateralTypeSetting)
                .filter(
                    models.CollateralTypeSetting.institution_id == payload.institution_id,
                    models.CollateralTypeSetting.collateral_type_code == c.collateral_type_code
                )
                .first()
            )
            haircut = Decimal(str(c.haircut_percentage)) if c.haircut_percentage is not None else (
                Decimal(str(setting.standard_haircut_percentage)) if setting else Decimal("25.00")
            )
            fsv = (mkt * (Decimal("100") - haircut) / Decimal("100")).quantize(Decimal("0.01"))
            col_code = f"COL-{uuid.uuid4().hex[:8].upper()}"
            db.add(models.LoanCollateral(
                institution_id=payload.institution_id,
                client_id=payload.client_id,
                loan_application_id=app.id,
                collateral_code=col_code,
                collateral_type_code=c.collateral_type_code,
                description=c.description,
                title_deed_or_serial_number=c.title_deed_or_serial_number or c.description,
                market_value=mkt,
                estimated_value=mkt,
                haircut_percentage=haircut,
                forced_sale_value=fsv,
                net_appraised_value=fsv,
                valuation_date=c.valuation_date or date.today(),
                status_code="PLEDGED",
                is_released=False,
            ))

    # If initial waiver was conceded at origination, record in fee_corrections (CBS DB)
    with _use_cbs_db(cbs_db) as cbs:
        if fee_waiver > Decimal("0"):
            from app.fees.models import FeeCorrection
            corr = FeeCorrection(
                institution_id=payload.institution_id,
                branch_id=payload.branch_id,
                correction_number=f"FC-LA-{uuid.uuid4().hex[:8].upper()}",
                account_id=fee_acc_id,
                loan_application_id=app.id,
                correction_type_code="WAIVER_BEFORE_COLLECTION" if net_fee == Decimal("0") else "PARTIAL_ADJUSTMENT",
                original_fee_amount=fee_gross,
                corrected_fee_amount=net_fee,
                adjustment_amount=fee_waiver,
                currency_code=prod.currency_code,
                reason_code="APPLICATION_ORIGINATION_CONCESSION",
                reason_narrative=payload.fee_notes or "Application fee concession granted at origination",
                status_code="POSTED",
                maker_user_id=payload.created_by,
                checker_user_id=payload.created_by,
                posted_at=datetime.utcnow()
            )
            cbs.add(corr)

        db.commit()
        db.refresh(app)

        # Real-time event notification
        from app.notifications.services import dispatch_in_app_notification
        dispatch_in_app_notification(
            db=cbs,
            institution_id=payload.institution_id,
            subject=f"Loan Application #{app.application_number}",
            body=f"New loan facility of {app.requested_amount:,.2f} ({prod.name}) submitted for appraisal. Credit Committee underwriting approval required.",
            activity_type="LOAN_DECISION",
            action_url="/loans",
            required_permission="LOAN_LOAN_",
            department_name="Credit & Lending Department",
            priority_code="HIGH",
            entity_type="loan_application",
            entity_id=app.id,
        )
        cbs.commit()

    return app


def correct_loan_application_fee(
    db: Session,
    application_id: uuid.UUID,
    payload: schemas.LoanApplicationFeeCorrectionRequest,
    cbs_db: Optional[Session] = None,
) -> models.LoanApplication:
    """
    Correct, adjust or waive application fee directly within the loan application process.
    If the fee was already collected upfront, issues a cash refund transaction to the borrower's
    CASA account, posts balanced General Ledger entries (Dr Fee Income 4120 / Cr Deposits 2011/2021),
    and records the audit trail in `fee_corrections`.
    """
    app = db.query(models.LoanApplication).filter(models.LoanApplication.id == application_id).first()
    if not app:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan application not found")

    current_gross = Decimal(str(app.fee_amount or 0))
    current_waiver = Decimal(str(app.fee_waiver_amount or 0))
    current_net = max(Decimal("0"), current_gross - current_waiver)
    target_fee = Decimal(str(payload.corrected_fee_amount))

    # If target fee is higher than current gross, adjust gross up
    if target_fee > current_gross:
        app.fee_amount = target_fee
        current_gross = target_fee
        current_net = max(Decimal("0"), current_gross - current_waiver)

    adjustment = current_net - target_fee
    if adjustment == Decimal("0"):
        return app

    from app.fees.models import FeeCorrection
    from app.gl.models import ChartOfAccount, JournalEntry, JournalEntryLine
    from app.gl.services import _post_lines_to_general_ledger

    with _use_cbs_db(cbs_db) as cbs:
        if app.fee_status == "COLLECTED" and adjustment > Decimal("0"):
            # Client was already debited upfront for the application fee -> execute a refund to their account
            acc_id = payload.account_id or app.fee_account_id
            if not acc_id:
                holder = (
                    cbs.query(AccountHolder)
                    .join(Account, Account.id == AccountHolder.account_id)
                    .filter(
                        AccountHolder.client_id == app.client_id,
                        Account.institution_id == app.institution_id,
                        Account.account_type_code.in_(["CURRENT", "SAVINGS"]),
                        Account.status_code.in_(["0", "ACTIVE"])
                    )
                    .first()
                )
                if holder:
                    acc_id = holder.account_id

            if not acc_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Cannot refund application fee: Client has no active CASA account to receive the refund."
                )

            client_acc = cbs.query(Account).filter(Account.id == acc_id).first()
            bal = cbs.query(AccountBalance).filter(AccountBalance.account_id == acc_id).first()
            if bal:
                bal.available_balance = Decimal(str(bal.available_balance or 0)) + adjustment
                bal.ledger_balance = Decimal(str(bal.ledger_balance or 0)) + adjustment
                bal.as_of = datetime.utcnow()

            refund_txn = Transaction(
                institution_id=app.institution_id,
                branch_id=app.branch_id,
                account_id=acc_id,
                transaction_type_code="FEE_REFUND",
                transaction_type_domain="TRANSACTION_TYPE",
                channel_code="SYSTEM",
                channel_domain="TRANSACTION_CHANNEL",
                status_code="POSTED",
                status_domain="TRANSACTION_STATUS",
                direction_code="CREDIT",
                direction_domain="TRANSACTION_DIRECTION",
                amount=adjustment,
                currency_code=client_acc.currency_code if client_acc else "RWF",
                narrative=f"Loan Application Fee Refund [{app.application_number}]: {payload.reason_narrative}",
                value_date=date.today(),
                posted_at=datetime.utcnow(),
                created_by=payload.approver_id
            )
            cbs.add(refund_txn)
            cbs.flush()

            cbs.add(AccountBalanceHistory(
                account_id=acc_id,
                balance=bal.available_balance if bal else adjustment,
                transaction_id=refund_txn.id,
                recorded_at=datetime.utcnow()
            ))

            # Balanced GL entry: Debit Fee Income (4120), Credit Customer Deposits (2011/2021)
            fee_gl = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == app.institution_id,
                ChartOfAccount.code.in_(["4120", "4100", "4110"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).first()

            dep_gl_id = client_acc.gl_account_id if client_acc else None
            if not dep_gl_id:
                dep_gl = cbs.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == app.institution_id,
                    ChartOfAccount.code.in_(["2011", "2010", "2021"]),
                    ChartOfAccount.is_postable == True,
                    ChartOfAccount.is_active == True,
                ).first()
                if dep_gl:
                    dep_gl_id = dep_gl.id

            if fee_gl and dep_gl_id:
                try:
                    je = JournalEntry(
                        institution_id=app.institution_id,
                        branch_id=app.branch_id,
                        entry_number=f"JE-LAF-REF-{uuid.uuid4().hex[:8].upper()}",
                        entry_date=date.today(),
                        posted_at=datetime.utcnow(),
                        currency_code=refund_txn.currency_code,
                        description=f"App Fee Refund: {app.application_number} ({payload.reason_narrative})",
                        status_code="POSTED",
                        created_by=payload.approver_id
                    )
                    cbs.add(je)
                    cbs.flush()

                    cbs.add(JournalEntryLine(
                        journal_entry_id=je.id,
                        gl_account_id=fee_gl.id,
                        line_number=1,
                        debit_amount=adjustment,
                        credit_amount=Decimal("0"),
                        narrative=f"Debit Fee Income (Refund) - App #{app.application_number}"
                    ))
                    cbs.add(JournalEntryLine(
                        journal_entry_id=je.id,
                        gl_account_id=dep_gl_id,
                        line_number=2,
                        debit_amount=Decimal("0"),
                        credit_amount=adjustment,
                        narrative=f"Credit Customer Deposit - App #{app.application_number}"
                    ))
                    cbs.flush()
                    _post_lines_to_general_ledger(cbs, je)
                except Exception as je_e:
                    print(f"[Loan App Fee GL Reversal Error]: {je_e}")

            corr = FeeCorrection(
                institution_id=app.institution_id,
                branch_id=app.branch_id,
                correction_number=f"FC-LA-{uuid.uuid4().hex[:8].upper()}",
                account_id=acc_id,
                transaction_id=app.fee_transaction_id,
                loan_application_id=app.id,
                correction_type_code="REFUND_CORRECTION",
                original_fee_amount=current_net,
                corrected_fee_amount=target_fee,
                adjustment_amount=adjustment,
                currency_code=client_acc.currency_code if client_acc else "RWF",
                reason_code=payload.reason_code,
                reason_narrative=payload.reason_narrative,
                status_code="POSTED",
                maker_user_id=payload.approver_id,
                checker_user_id=payload.approver_id,
                checker_notes=f"Approved and processed during loan application workflow for App #{app.application_number}",
                posted_transaction_id=refund_txn.id,
                posted_at=datetime.utcnow()
            )
            cbs.add(corr)

            app.fee_waiver_amount = current_waiver + adjustment
            app.fee_status = "WAIVED" if target_fee == Decimal("0") else "COLLECTED"

        elif adjustment > Decimal("0"):
            # Fee was not collected yet (PENDING / UNCOLLECTED / PARTIALLY_ADJUSTED)
            corr = FeeCorrection(
                institution_id=app.institution_id,
                branch_id=app.branch_id,
                correction_number=f"FC-LA-{uuid.uuid4().hex[:8].upper()}",
                account_id=app.fee_account_id,
                transaction_id=None,
                loan_application_id=app.id,
                correction_type_code="WAIVER_BEFORE_COLLECTION" if target_fee == Decimal("0") else "PARTIAL_ADJUSTMENT",
                original_fee_amount=current_net,
                corrected_fee_amount=target_fee,
                adjustment_amount=adjustment,
                currency_code="RWF",
                reason_code=payload.reason_code,
                reason_narrative=payload.reason_narrative,
                status_code="POSTED",
                maker_user_id=payload.approver_id,
                checker_user_id=payload.approver_id,
                checker_notes=f"Concession granted during loan application process for App #{app.application_number}",
                posted_at=datetime.utcnow()
            )
            cbs.add(corr)

            app.fee_waiver_amount = current_waiver + adjustment
            app.fee_status = "WAIVED" if target_fee == Decimal("0") else "PARTIALLY_ADJUSTED"

        app.fee_notes = f"{(app.fee_notes or '')}\n[Fee Corrected to {target_fee:,.2f} RWF]: {payload.reason_narrative} ({payload.reason_code})".strip()
        db.commit()
        cbs.commit()
    db.refresh(app)
    return app


def decide_loan_application(db: Session, application_id: uuid.UUID, payload: schemas.LoanApplicationDecision, cbs_db: Optional[Session] = None) -> models.LoanApplication:
    app = db.query(models.LoanApplication).filter(models.LoanApplication.id == application_id).first()
    if not app:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan application not found")

    # Dual-Control Maker-Checker Check
    if payload.approver_id and app.created_by and payload.approver_id == app.created_by:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dual-Control Violation: Maker-Checker policy prohibits the loan application originator from approving or deciding their own application. Another authorized credit officer must review."
        )

    # If underwriting review includes fee adjustment/concession, apply it in the loan application process
    if payload.corrected_fee_amount is not None:
        corr_req = schemas.LoanApplicationFeeCorrectionRequest(
            corrected_fee_amount=payload.corrected_fee_amount,
            reason_code=payload.fee_correction_type or "CREDIT_COMMITTEE_DECISION",
            reason_narrative=payload.fee_waiver_reason or payload.comments or f"Concession decided during loan underwriting ({payload.decision_code})",
            approver_id=payload.approver_id
        )
        correct_loan_application_fee(db, app.id, corr_req, cbs_db=cbs_db)

    step = len(app.approvals) + 1
    approval = models.LoanApproval(
        loan_application_id=app.id,
        approver_id=payload.approver_id,
        step_order=step,
        decision_code=payload.decision_code,
        comments=payload.comments,
        decided_at=datetime.utcnow()
    )
    db.add(approval)

    app.status_code = payload.decision_code
    app.decided_at = datetime.utcnow()

    # Real-time event notification
    from app.notifications.services import dispatch_in_app_notification
    with _use_cbs_db(cbs_db) as cbs:
        decision_text = "approved" if payload.decision_code == "APPROVED" else "rejected"
        dispatch_in_app_notification(
            db=cbs,
            institution_id=app.institution_id,
            subject=f"Loan Application #{app.application_number} {payload.decision_code}",
            body=f"Loan facility of {app.requested_amount:,.2f} was {decision_text}. {payload.comments or ''}".strip(),
            activity_type="LOAN_DECISION",
            action_url="/loans",
            required_permission="LOAN_LOAN_",
            department_name="Credit & Lending Department",
            priority_code="NORMAL",
            entity_type="loan_application",
            entity_id=app.id,
        )
        db.commit()
        cbs.commit()

        # If approved, automatically book into Loan Portfolio (in PENDING state awaiting drawdown disbursement)
    if payload.decision_code == "APPROVED":
        existing_loan = db.query(models.Loan).filter(models.Loan.loan_application_id == app.id).first()
        if not existing_loan:
            prod = get_loan_product(db, app.loan_product_id)
            with _use_cbs_db(cbs_db) as cbs:
                primary_holder = (
                    cbs.query(AccountHolder)
                    .join(Account, Account.id == AccountHolder.account_id)
                    .filter(
                        AccountHolder.client_id == app.client_id,
                        Account.institution_id == app.institution_id,
                        Account.account_type_code.in_(["CURRENT", "SAVINGS"]),
                        Account.status_code.in_(["0", "ACTIVE"])
                    )
                    .first()
                )
                disb_acc_id = primary_holder.account_id if primary_holder else None

            loan_num = f"LN-{uuid.uuid4().hex[:8].upper()}"
            loan = models.Loan(
                institution_id=app.institution_id,
                branch_id=app.branch_id,
                client_id=app.client_id,
                loan_product_id=prod.id,
                loan_application_id=app.id,
                account_id=None,
                disbursement_account_id=disb_acc_id,
                loan_number=loan_num,
                currency_code=prod.currency_code,
                principal_amount=app.requested_amount,
                interest_rate=app.requested_rate or prod.interest_rate,
                interest_method_code=prod.interest_method_code,
                term_months=app.requested_term_months,
                repayment_frequency_code=normalize_repayment_frequency(prod.repayment_frequency_code),
                status_code="PENDING",
                disbursement_date=None,
                maturity_date=_add_frequency(date.today(), app.requested_term_months, prod.repayment_frequency_code),
                outstanding_principal=app.requested_amount,
                outstanding_interest=Decimal("0"),
                created_by=payload.approver_id,
                loan_officer_id=app.loan_officer_id
            )
            db.add(loan)
            db.flush()

            # Automatically link any collaterals & guarantors pledged on this application to the newly booked loan
            app_collaterals = db.query(models.LoanCollateral).filter(models.LoanCollateral.loan_application_id == app.id).all()
            for ac in app_collaterals:
                ac.loan_id = loan.id
            app_guarantors = db.query(models.LoanGuarantor).filter(models.LoanGuarantor.loan_application_id == app.id).all()
            for ag in app_guarantors:
                ag.loan_id = loan.id

            # Generate initial amortization schedule
            generate_amortization_schedule(
                db,
                loan_id=loan.id,
                principal=app.requested_amount,
                annual_rate=app.requested_rate or prod.interest_rate,
                term_months=app.requested_term_months,
                start_date=date.today(),
                interest_method=loan.interest_method_code,
                repayment_frequency=loan.repayment_frequency_code
            )

    db.commit()
    db.refresh(app)
    return app


def list_loan_applications(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    client_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    skip: int = 0,
    limit: int = 100
) -> List[models.LoanApplication]:
    query = db.query(models.LoanApplication)
    if institution_id:
        query = query.filter(models.LoanApplication.institution_id == institution_id)
    if client_id:
        query = query.filter(models.LoanApplication.client_id == client_id)
    if status_code and status_code != "ALL":
        query = query.filter(models.LoanApplication.status_code == status_code)
    return query.order_by(models.LoanApplication.created_at.desc()).offset(skip).limit(limit).all()


def get_loan_application(db: Session, application_id: uuid.UUID) -> models.LoanApplication:
    app = db.query(models.LoanApplication).filter(models.LoanApplication.id == application_id).first()
    if not app:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan application not found")
    return app


# ==================== AMORTIZATION SCHEDULE HELPER ====================
def generate_amortization_schedule(
    db: Session,
    loan_id: uuid.UUID,
    principal: Decimal,
    annual_rate: Decimal,
    term_months: int,
    start_date: date,
    interest_method: str = "DECLINING_BALANCE",
    repayment_frequency: str = "MONTHLY"
) -> models.LoanPaymentSchedule:
    # Fetch current active schedule before deactivating to preserve paid history
    existing_current = db.query(models.LoanPaymentSchedule).filter(
        models.LoanPaymentSchedule.loan_id == loan_id,
        models.LoanPaymentSchedule.is_current == True
    ).first()

    paid_history_map = {}
    if existing_current and existing_current.lines:
        for old_l in existing_current.lines:
            if old_l.status_code == "PAID" or (old_l.principal_paid and old_l.principal_paid > 0) or (old_l.interest_paid and old_l.interest_paid > 0):
                paid_history_map[old_l.installment_number] = old_l

    # Deactivate existing schedules for this loan
    existing_schedules = db.query(models.LoanPaymentSchedule).filter(
        models.LoanPaymentSchedule.loan_id == loan_id
    ).all()
    for s in existing_schedules:
        s.is_current = False

    method = (interest_method or "DECLINING_BALANCE").upper().strip()

    schedule_notes = f"Method: {method} ({repayment_frequency})"
    if method in ("DEGRESSIVE_VARIABLE_DAILY_ACCRUAL", "DEGRESSIVE_DAILY_ACCRUAL", "DEGRESSIVE_VARIABLE_DAILY"):
        schedule_notes = "Degressive Variable Daily Accrual Schedule (Variable Degressive Principal & Actual/365 Daily Interest Accrual)"
    elif method in ("DEGRESSIVE_VARIABLE", "VARIABLE_DECLINING_BALANCE", "DEGRESSIVE"):
        schedule_notes = "Degressive Variable (Amortissement Dégressif Variable) Schedule"
    elif method in ("DAILY_INTEREST_ACCRUAL", "DAILY_ACCRUED_INTEREST", "DAILY_ACCRUAL", "SIMPLE_DAILY_INTEREST"):
        schedule_notes = "Daily Accrued Interest Schedule (Actual/365 Linear Daily Accrual)"
    elif method in ("DECLINING_BALANCE", "REDUCING_BALANCE", "EQUAL_PRINCIPAL"):
        schedule_notes = "Equal Principal Declining Balance Schedule"
    elif method == "FLAT":
        schedule_notes = "Flat Rate Fixed Interest Schedule"
    elif method in ("AMORTIZED", "ANNUITY", "EQUAL_INSTALLMENTS"):
        schedule_notes = "Amortized Equal Monthly Annuity Schedule"

    schedule = models.LoanPaymentSchedule(
        loan_id=loan_id,
        total_installments=term_months,
        is_current=True,
        notes=schedule_notes
    )
    db.add(schedule)
    db.flush()

    rate = annual_rate
    if rate is not None and rate > Decimal("0") and rate < Decimal("1.0"):
        rate = rate * Decimal("100")
    monthly_rate = (rate / Decimal("100")) / Decimal("12")
    rem_principal = principal
    total_interest_expected = Decimal("0")

    # Degressive Variable Setup (Regulatory Microfinance / Commercial Banking standard coefficient)
    degressive_rate = Decimal("0")
    if method in ("DEGRESSIVE_VARIABLE", "VARIABLE_DECLINING_BALANCE", "DEGRESSIVE", "DEGRESSIVE_VARIABLE_DAILY_ACCRUAL", "DEGRESSIVE_DAILY_ACCRUAL", "DEGRESSIVE_VARIABLE_DAILY"):
        if term_months <= 24:
            k = Decimal("1.25")
        elif term_months <= 48:
            k = Decimal("1.50")
        elif term_months <= 72:
            k = Decimal("1.75")
        else:
            k = Decimal("2.25")
        degressive_rate = (Decimal("1") / Decimal(str(term_months))) * k

    # Annuity PMT Setup
    pmt = Decimal("0")
    if method in ("AMORTIZED", "ANNUITY", "EQUAL_INSTALLMENTS"):
        if monthly_rate > 0:
            pmt = (principal * (monthly_rate * ((Decimal("1") + monthly_rate) ** term_months)) / (((Decimal("1") + monthly_rate) ** term_months) - Decimal("1"))).quantize(Decimal("0.0001"))
        else:
            pmt = (principal / Decimal(str(term_months))).quantize(Decimal("0.0001"))

    # Flat Monthly Interest Setup
    flat_monthly_interest = Decimal("0")
    flat_monthly_principal = Decimal("0")
    if method == "FLAT":
        total_flat_interest = (principal * (rate / Decimal("100")) * (Decimal(str(term_months)) / Decimal("12"))).quantize(Decimal("0.0001"))
        flat_monthly_interest = (total_flat_interest / Decimal(str(term_months))).quantize(Decimal("0.0001"))
        flat_monthly_principal = (principal / Decimal(str(term_months))).quantize(Decimal("0.0001"))

    equal_monthly_principal = (principal / Decimal(str(term_months))).quantize(Decimal("0.0001"))

    for i in range(1, term_months + 1):
        due = _add_frequency(start_date, i, repayment_frequency)
        remaining_periods = term_months - i + 1

        if i in paid_history_map:
            # Preserve paid / partially paid installment history completely
            old = paid_history_map[i]
            p_due = Decimal(str(old.principal_due))
            interest_due = Decimal(str(old.interest_due))
            p_paid = Decimal(str(old.principal_paid or 0))
            int_paid = Decimal(str(old.interest_paid or 0))
            fees_due = Decimal(str(old.fees_due or 0))
            fees_paid = Decimal(str(old.fees_paid or 0))
            pen_paid = Decimal(str(old.penalty_paid or 0))
            st_code = old.status_code
            p_at = old.paid_at
            line_due_date = old.due_date or due
        else:
            p_paid = Decimal("0")
            int_paid = Decimal("0")
            fees_due = Decimal("0")
            fees_paid = Decimal("0")
            pen_paid = Decimal("0")
            st_code = "PENDING"
            p_at = None
            line_due_date = due

            if method in ("DEGRESSIVE_VARIABLE_DAILY_ACCRUAL", "DEGRESSIVE_DAILY_ACCRUAL", "DEGRESSIVE_VARIABLE_DAILY"):
                # Hybrid: Daily Accrued Interest (Actual Calendar Days / 365) + Degressive Variable Principal Amortization
                prev_line_date = start_date if i == 1 else _add_frequency(start_date, i - 1, repayment_frequency)
                if isinstance(line_due_date, datetime):
                    ld_date = line_due_date.date()
                elif isinstance(line_due_date, str):
                    ld_date = date.fromisoformat(line_due_date.split("T")[0])
                else:
                    ld_date = line_due_date

                if isinstance(prev_line_date, datetime):
                    pd_date = prev_line_date.date()
                elif isinstance(prev_line_date, str):
                    pd_date = date.fromisoformat(prev_line_date.split("T")[0])
                else:
                    pd_date = prev_line_date

                days_in_period = max(1, (ld_date - pd_date).days)
                daily_interest_factor = (rate / Decimal("100")) / Decimal("365")
                interest_due = (rem_principal * daily_interest_factor * Decimal(str(days_in_period))).quantize(Decimal("0.0001"))

                # Degressive Principal: compare degressive rate against straight line of remaining periods
                straight_line_rate = Decimal("1") / Decimal(str(remaining_periods))
                if degressive_rate > straight_line_rate and i < term_months:
                    p_due = (rem_principal * degressive_rate).quantize(Decimal("0.0001"))
                else:
                    p_due = (rem_principal / Decimal(str(remaining_periods))).quantize(Decimal("0.0001")) if i < term_months else rem_principal

                p_due = min(p_due, rem_principal)
                if i == term_months:
                    p_due = rem_principal

            elif method in ("DEGRESSIVE_VARIABLE", "VARIABLE_DECLINING_BALANCE", "DEGRESSIVE"):
                # Interest is strictly on the reducing remaining balance
                interest_due = (rem_principal * monthly_rate).quantize(Decimal("0.0001"))
                
                # Degressive Principal: compare degressive rate against straight line of remaining periods
                straight_line_rate = Decimal("1") / Decimal(str(remaining_periods))
                if degressive_rate > straight_line_rate and i < term_months:
                    p_due = (rem_principal * degressive_rate).quantize(Decimal("0.0001"))
                else:
                    p_due = (rem_principal / Decimal(str(remaining_periods))).quantize(Decimal("0.0001")) if i < term_months else rem_principal
                
                p_due = min(p_due, rem_principal)
                if i == term_months:
                    p_due = rem_principal

            elif method in ("DAILY_INTEREST_ACCRUAL", "DAILY_ACCRUED_INTEREST", "DAILY_ACCRUAL", "SIMPLE_DAILY_INTEREST"):
                # Daily Accrued Interest (Actual Calendar Days / 365):
                # Each installment starts at 0.00 interest and accrues daily as days elapse.
                interest_due = Decimal("0.0000")
                p_due = equal_monthly_principal if i < term_months else rem_principal
                p_due = min(p_due, rem_principal)
                if i == term_months:
                    p_due = rem_principal

            elif method == "FLAT":
                interest_due = flat_monthly_interest
                p_due = flat_monthly_principal if i < term_months else rem_principal

            elif method in ("AMORTIZED", "ANNUITY", "EQUAL_INSTALLMENTS"):
                interest_due = (rem_principal * monthly_rate).quantize(Decimal("0.0001"))
                p_due = (pmt - interest_due).quantize(Decimal("0.0001")) if i < term_months else rem_principal
                p_due = min(max(p_due, Decimal("0")), rem_principal)
                if i == term_months:
                    p_due = rem_principal

            else: # Default DECLINING_BALANCE / REDUCING_BALANCE (Equal Principal)
                interest_due = (rem_principal * monthly_rate).quantize(Decimal("0.0001"))
                p_due = equal_monthly_principal if i < term_months else rem_principal
                p_due = min(p_due, rem_principal)
                if i == term_months:
                    p_due = rem_principal

        line = models.LoanScheduleLine(
            loan_payment_schedule_id=schedule.id,
            installment_number=i,
            due_date=line_due_date,
            principal_due=p_due,
            interest_due=interest_due,
            fees_due=fees_due,
            principal_paid=p_paid,
            interest_paid=int_paid,
            fees_paid=fees_paid,
            penalty_paid=pen_paid,
            status_code=st_code,
            paid_at=p_at
        )
        db.add(line)
        rem_principal -= p_due
        total_interest_expected += interest_due

    # Update loan outstanding interest estimate
    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).first()
    if loan:
        loan.outstanding_interest = total_interest_expected

    db.flush()
    return schedule


# ==================== LOAN CREATION & DISBURSEMENT ====================
def create_loan(db: Session, payload: schemas.LoanCreate, cbs_db: Optional[Session] = None) -> models.Loan:
    if not payload.loan_product_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot book loan: No loan product selected. Please configure and select a loan product first."
        )
    prod = get_loan_product(db, payload.loan_product_id)
    if not prod.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Selected loan product is inactive")
    rate = payload.interest_rate if payload.interest_rate is not None else prod.interest_rate

    # Auto-resolve client's primary CASA account if not explicitly passed
    disb_acc_id = payload.disbursement_account_id
    if not disb_acc_id:
        with _use_cbs_db(cbs_db) as cbs:
            primary_holder = (
                cbs.query(AccountHolder)
                .join(Account, Account.id == AccountHolder.account_id)
                .filter(
                    AccountHolder.client_id == payload.client_id,
                    Account.institution_id == payload.institution_id,
                    Account.account_type_code.in_(["CURRENT", "SAVINGS"]),
                    Account.status_code.in_(["0", "ACTIVE"])
                )
                .first()
            )
            if primary_holder:
                disb_acc_id = primary_holder.account_id

    # The dedicated loan account is NOT created yet.
    # It will only be created when disbursement actually occurs and funds are credited to the main account.
    loan_num = f"LN-{uuid.uuid4().hex[:8].upper()}"
    loan = models.Loan(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id,
        client_id=payload.client_id,
        loan_product_id=prod.id,
        loan_application_id=payload.loan_application_id,
        account_id=None,
        disbursement_account_id=disb_acc_id,
        loan_number=loan_num,
        currency_code=prod.currency_code,
        principal_amount=payload.principal_amount,
        interest_rate=rate,
        interest_method_code=getattr(payload, "interest_method_code", None) or prod.interest_method_code,
        term_months=payload.term_months,
        repayment_frequency_code=normalize_repayment_frequency(payload.repayment_frequency_code or prod.repayment_frequency_code),
        status_code="PENDING",
        disbursement_date=payload.disbursement_date,
        maturity_date=_add_frequency(payload.disbursement_date or date.today(), payload.term_months, payload.repayment_frequency_code or prod.repayment_frequency_code),
        outstanding_principal=payload.principal_amount,
        outstanding_interest=Decimal("0"),
        created_by=payload.created_by,
        loan_officer_id=assign_loan_officer(db, payload.client_id, payload.created_by)
    )
    db.add(loan)
    db.flush()

    if payload.guarantors:
        for g in payload.guarantors:
            guar = models.LoanGuarantor(
                loan_id=loan.id,
                client_id=g.client_id,
                guaranteed_amount=g.guaranteed_amount,
                relationship_code=g.relationship_code,
                notes=g.notes
            )
            db.add(guar)

    if payload.collaterals:
        for c in payload.collaterals:
            col = models.LoanCollateral(
                loan_id=loan.id,
                collateral_type_code=c.collateral_type_code,
                description=c.description,
                estimated_value=c.estimated_value,
                valuation_date=c.valuation_date
            )
            db.add(col)

    # Generate initial payment schedule
    generate_amortization_schedule(
        db,
        loan_id=loan.id,
        principal=payload.principal_amount,
        annual_rate=rate,
        term_months=payload.term_months,
        start_date=payload.disbursement_date or date.today(),
        interest_method=loan.interest_method_code,
        repayment_frequency=loan.repayment_frequency_code
    )

    db.commit()
    db.refresh(loan)
    return loan


def _validate_loan_disbursement_account(
    cbs_db: Session,
    loan: models.Loan,
    account_id: Optional[uuid.UUID],
) -> Account:
    if not account_id:
        raise HTTPException(status_code=400, detail="Select a borrower account for the loan proceeds")

    account = cbs_db.query(Account).filter(
        Account.id == account_id,
    ).with_for_update().first()
    if not account:
        raise HTTPException(status_code=404, detail="Disbursement account not found")
    if account.client_id != loan.client_id:
        raise HTTPException(status_code=403, detail="The disbursement account must belong to the borrower")
    if account.institution_id != loan.institution_id:
        raise HTTPException(status_code=403, detail="The disbursement account must belong to the loan's institution")
    if account.account_type_code.upper() not in {"CURRENT", "SAVINGS"}:
        raise HTTPException(status_code=400, detail="Loan proceeds can only be credited to a Current or Savings account")
    if account.status_code.upper() not in {"0", "ACTIVE"}:
        raise HTTPException(status_code=400, detail="The borrower's disbursement account must be active")
    if account.currency_code.upper() != loan.currency_code.upper():
        raise HTTPException(status_code=400, detail="The disbursement account currency must match the loan currency")
    return account


def create_teller_cash_disbursement_request(
    db: Session,
    cbs_db: Session,
    loan_id: uuid.UUID,
    payload: schemas.LoanCashDisbursementRequestCreate,
    current_user,
) -> models.LoanDisbursementRequest:
    from app.teller.models import TellerDrawer, TellerSession
    from app.teller.services import _verify_counter_pin

    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).with_for_update().first()
    if not loan:
        raise HTTPException(status_code=404, detail="Loan not found")
    if loan.status_code != "PENDING":
        raise HTTPException(status_code=400, detail="Only booked, pending loans can be disbursed")
    if db.query(models.LoanDisbursement).filter(models.LoanDisbursement.loan_id == loan.id).first():
        raise HTTPException(status_code=409, detail="This loan already has a disbursement")
    existing_request = db.query(models.LoanDisbursementRequest).filter(
        models.LoanDisbursementRequest.loan_id == loan.id,
        models.LoanDisbursementRequest.status_code.in_(("PENDING_APPROVAL", "PROCESSING")),
    ).first()
    if existing_request:
        raise HTTPException(status_code=409, detail="A disbursement request is already pending for this loan")

    teller_session = cbs_db.query(TellerSession).filter(
        TellerSession.id == payload.teller_session_id
    ).with_for_update().first()
    if not teller_session or teller_session.status != "OPEN":
        raise HTTPException(status_code=400, detail="An open teller session is required")
    if teller_session.teller_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the teller who owns this session can request disbursement")

    drawer = cbs_db.query(TellerDrawer).filter(
        TellerDrawer.id == teller_session.drawer_id
    ).with_for_update().first()
    if not drawer or not drawer.is_active or drawer.status != "OPEN":
        raise HTTPException(status_code=400, detail="The teller drawer is not open and active")
    if (
        drawer.institution_id != loan.institution_id
        or teller_session.branch_id != drawer.branch_id
        or (loan.branch_id and drawer.branch_id != loan.branch_id)
    ):
        raise HTTPException(status_code=403, detail="The teller drawer does not belong to this loan's institution")
    if teller_session.currency_code != loan.currency_code or drawer.currency_code != loan.currency_code:
        raise HTTPException(status_code=400, detail="The teller drawer currency must match the loan currency")

    enforce_eod_transaction_guard(cbs_db, loan.institution_id)
    _verify_counter_pin(drawer, payload.counter_pin)
    application = db.query(models.LoanApplication).filter(
        models.LoanApplication.id == loan.loan_application_id
    ).first() if loan.loan_application_id else None
    fee_amount = Decimal(str(payload.fee_amount)) if payload.fee_amount is not None else Decimal("0")
    if application and str(application.fee_status or "").upper() in {"COLLECTED", "WAIVED"}:
        fee_amount = Decimal("0")
    elif payload.fee_amount is None and application:
        fee_amount = Decimal(str(getattr(application, "net_fee_amount", 0) or 0))
    amount = Decimal(str(loan.principal_amount))
    if fee_amount < 0 or fee_amount >= amount:
        raise HTTPException(status_code=400, detail="The disbursement fee must be less than the loan principal")

    request = models.LoanDisbursementRequest(
        loan_id=loan.id,
        teller_session_id=teller_session.id,
        teller_drawer_id=drawer.id,
        requested_by=current_user.id,
        amount=amount,
        fee_amount=fee_amount,
        notes=payload.notes,
        status_code="PENDING_APPROVAL",
    )
    db.add(request)
    db.commit()
    db.refresh(request)
    setattr(request, "loan_number", loan.loan_number)
    setattr(request, "client_id", loan.client_id)
    setattr(request, "currency_code", loan.currency_code)
    setattr(request, "net_disbursed_amount", amount - fee_amount)
    return request


def execute_approved_loan_disbursement(
    db: Session,
    cbs_db: Session,
    loan_id: uuid.UUID,
    payload: schemas.LoanDisbursementCreate,
    executed_by: uuid.UUID,
    institution_id: Optional[uuid.UUID] = None,
) -> models.LoanDisbursement:
    _require_atomic_financial_sessions(db, cbs_db)
    loan = db.query(models.Loan).filter(
        models.Loan.id == loan_id,
    ).with_for_update().first()
    if not loan:
        raise HTTPException(status_code=404, detail="Loan not found")
    if institution_id and loan.institution_id != institution_id:
        raise HTTPException(status_code=403, detail="Cannot disburse a loan for another institution")
    if loan.status_code != "PENDING":
        raise HTTPException(status_code=409, detail="Only approved, pending loans can be disbursed")
    if db.query(models.LoanDisbursement).filter(
        models.LoanDisbursement.loan_id == loan.id,
    ).first():
        raise HTTPException(status_code=409, detail="This loan has already been disbursed")
    if Decimal(str(payload.amount)) != Decimal(str(loan.principal_amount)):
        raise HTTPException(status_code=400, detail="Disbursement amount must equal the approved loan principal")

    application = db.query(models.LoanApplication).filter(
        models.LoanApplication.id == loan.loan_application_id,
    ).first() if loan.loan_application_id else None
    if application and str(application.status_code).upper() not in {"APPROVED", "DISBURSED"}:
        raise HTTPException(status_code=409, detail="The loan application must be approved before disbursement")

    if application:
        initiators = {
            application.loan_officer_id or loan.loan_officer_id or application.created_by,
        }
    else:
        initiators = {loan.created_by, loan.loan_officer_id}
    initiators.discard(None)
    if executed_by in initiators:
        raise HTTPException(
            status_code=403,
            detail="The loan initiator cannot execute the disbursement",
        )

    _validate_loan_disbursement_account(cbs_db, loan, payload.disbursement_account_id)
    execution_payload = payload.model_copy(update={"disbursed_by": executed_by})
    try:
        return _disburse_loan_with_cbs(
            db=db,
            cbs=cbs_db,
            loan_id=loan.id,
            payload=execution_payload,
        )
    except Exception:
        db.rollback()
        if cbs_db is not db:
            cbs_db.rollback()
        raise


def list_loan_disbursement_requests(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
) -> List[models.LoanDisbursementRequest]:
    query = db.query(models.LoanDisbursementRequest).join(
        models.Loan,
        models.Loan.id == models.LoanDisbursementRequest.loan_id,
    )
    if institution_id:
        query = query.filter(models.Loan.institution_id == institution_id)
    if status_code:
        query = query.filter(models.LoanDisbursementRequest.status_code == status_code.upper())
    requests = query.order_by(models.LoanDisbursementRequest.requested_at.desc()).all()
    for request in requests:
        setattr(request, "loan_number", request.loan.loan_number)
        setattr(request, "client_id", request.loan.client_id)
        setattr(request, "currency_code", request.loan.currency_code)
        setattr(request, "net_disbursed_amount", Decimal(str(request.amount)) - Decimal(str(request.fee_amount or 0)))
    return requests


def _validate_teller_loan_funding_source(
    db: Session,
    cbs_db: Session,
    loan: models.Loan,
    drawer_id: uuid.UUID,
    required_amount: Decimal,
):
    from app.gl.models import ChartOfAccount
    from app.gl.services import get_gl_account_balance
    from app.teller.models import TellerDrawer

    product = get_loan_product(db, loan.loan_product_id)
    funding_gl_id = product.funding_gl_account_id
    if not funding_gl_id:
        raise HTTPException(
            status_code=400,
            detail=f"Configure a Funding GL account on loan product '{product.name}' before approving cash disbursements.",
        )

    funding_gl = cbs_db.query(ChartOfAccount).filter(
        ChartOfAccount.id == funding_gl_id,
    ).with_for_update().first()
    if (
        not funding_gl
        or funding_gl.institution_id != loan.institution_id
        or not funding_gl.is_active
        or not funding_gl.is_postable
        or funding_gl.account_category_code != "ASSET"
        or (
            funding_gl.currency_code
            and funding_gl.currency_code.upper() != loan.currency_code.upper()
        )
    ):
        raise HTTPException(
            status_code=400,
            detail=f"The Funding GL configured on loan product '{product.name}' must be an active, postable asset account in {loan.currency_code}.",
        )

    drawer = cbs_db.query(TellerDrawer).filter(TellerDrawer.id == drawer_id).first()
    if drawer and drawer.gl_account_id == funding_gl.id:
        raise HTTPException(
            status_code=400,
            detail="The loan product Funding GL cannot be the same account as the teller drawer GL.",
        )

    source_balance = get_gl_account_balance(cbs_db, funding_gl.id)
    if source_balance < required_amount:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Loan product Funding GL '{funding_gl.code} - {funding_gl.name}' has insufficient balance "
                f"({source_balance:,.2f} {loan.currency_code}) to fund the teller drawer with "
                f"{required_amount:,.2f} {loan.currency_code}."
            ),
        )
    return funding_gl


def _validate_account_loan_funding_source(
    db: Session,
    cbs_db: Session,
    loan: models.Loan,
    product: models.LoanProduct,
    required_amount: Decimal,
):
    from app.gl.services import get_gl_account_balance

    funding_gl = _validate_configured_product_funding_gl(
        cbs_db,
        loan.institution_id,
        loan.currency_code,
        product.funding_gl_account_id,
        product.name,
    )

    available_amount = get_gl_account_balance(cbs_db, funding_gl.id)
    if available_amount < required_amount:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Loan product Funding GL '{funding_gl.code} - {funding_gl.name}' has insufficient balance "
                f"({available_amount:,.2f} {loan.currency_code}) for the required disbursement "
                f"of {required_amount:,.2f} {loan.currency_code}."
            ),
        )
    return funding_gl


def _attach_disbursement_request_output(request: models.LoanDisbursementRequest):
    setattr(request, "loan_number", request.loan.loan_number)
    setattr(request, "client_id", request.loan.client_id)
    setattr(request, "currency_code", request.loan.currency_code)
    setattr(
        request,
        "net_disbursed_amount",
        Decimal(str(request.amount)) - Decimal(str(request.fee_amount or 0)),
    )
    return request


def approve_teller_cash_disbursement_request(
    db: Session,
    cbs_db: Session,
    request_id: uuid.UUID,
    approved_by: uuid.UUID,
    institution_id: Optional[uuid.UUID] = None,
) -> models.LoanDisbursementRequest:
    request = db.query(models.LoanDisbursementRequest).filter(
        models.LoanDisbursementRequest.id == request_id
    ).with_for_update().first()
    if not request:
        raise HTTPException(status_code=404, detail="Disbursement request not found")
    if institution_id and request.loan.institution_id != institution_id:
        raise HTTPException(status_code=403, detail="Cannot approve a request for another institution")
    if request.status_code not in {"PENDING_APPROVAL", "FAILED"}:
        raise HTTPException(status_code=409, detail=f"Request cannot be approved from status {request.status_code}")
    if request.requested_by == approved_by:
        raise HTTPException(status_code=403, detail="The requesting teller cannot approve their own disbursement")

    if request.status_code == "FAILED":
        from app.teller.models import TellerTransaction

        teller_transaction = cbs_db.query(TellerTransaction).filter(
            TellerTransaction.reference_number.in_(
                (
                    f"LNDSB-{request_id.hex.upper()}",
                    f"LNDSB-FUND-{request_id.hex.upper()}",
                )
            )
        ).first()
        if teller_transaction:
            raise HTTPException(
                status_code=409,
                detail="A teller cash or funding posting already exists for this request. Reconcile it instead of retrying.",
            )

    try:
        required_amount = Decimal(str(request.amount)) - Decimal(str(request.fee_amount or 0))
        _validate_teller_loan_funding_source(
            db,
            cbs_db,
            request.loan,
            request.teller_drawer_id,
            required_amount,
        )
    except HTTPException as exc:
        request.status_code = "FAILED"
        request.last_error = str(exc.detail)[:2000]
        db.commit()
        raise

    request.status_code = "AWAITING_TELLER_CONFIRMATION"
    request.approved_by = approved_by
    request.approved_at = datetime.utcnow()
    request.last_error = None
    db.commit()
    db.refresh(request)
    return _attach_disbursement_request_output(request)


def confirm_teller_cash_disbursement_funding(
    db: Session,
    cbs_db: Session,
    request_id: uuid.UUID,
    confirmed_by: uuid.UUID,
    institution_id: Optional[uuid.UUID] = None,
) -> models.LoanDisbursementRequest:
    request = db.query(models.LoanDisbursementRequest).filter(
        models.LoanDisbursementRequest.id == request_id
    ).with_for_update().first()
    if not request:
        raise HTTPException(status_code=404, detail="Disbursement request not found")
    if institution_id and request.loan.institution_id != institution_id:
        raise HTTPException(status_code=403, detail="Cannot confirm a request for another institution")
    if request.status_code != "AWAITING_TELLER_CONFIRMATION":
        raise HTTPException(
            status_code=409,
            detail=f"Cash receipt cannot be confirmed from status {request.status_code}",
        )
    if request.requested_by != confirmed_by:
        raise HTTPException(
            status_code=403,
            detail="Only the teller who requested this disbursement can confirm receipt of its cash.",
        )

    request.status_code = "PROCESSING"
    request.last_error = None
    db.commit()
    payload = schemas.LoanDisbursementCreate(
        amount=Decimal(str(request.amount)),
        fee_amount=Decimal(str(request.fee_amount or 0)),
        fee_name="Loan Processing Fee",
        deduct_fee_from_disbursement=True,
        notes=request.notes,
        disbursed_by=request.requested_by,
    )
    try:
        _disburse_loan_with_cbs(
            db=db,
            cbs=cbs_db,
            loan_id=request.loan_id,
            payload=payload,
            teller_session_id=request.teller_session_id,
            disbursement_request=request,
            approved_by=request.approved_by,
        )
    except Exception as exc:
        logger.exception("Teller loan disbursement failed for request %s", request_id)
        failure_detail = f"Loan disbursement failed; check the backend log for request {request_id}."
        db.rollback()
        cbs_db.rollback()
        from app.teller.models import TellerTransaction

        teller_transaction = cbs_db.query(TellerTransaction).filter(
            TellerTransaction.reference_number.in_(
                (
                    f"LNDSB-{request_id.hex.upper()}",
                    f"LNDSB-FUND-{request_id.hex.upper()}",
                )
            )
        ).first()
        stored_request = db.query(models.LoanDisbursementRequest).filter(
            models.LoanDisbursementRequest.id == request_id
        ).first()
        if stored_request and stored_request.status_code == "PROCESSING":
            if teller_transaction:
                failure_detail = (
                    "CBS cash/funding posting exists, but the loan record update did not complete. "
                    f"Do not retry; reconcile request {request_id} before taking further action."
                )
            else:
                stored_request.status_code = "FAILED"
                if isinstance(exc, HTTPException) and exc.status_code < 500:
                    failure_detail = str(exc.detail)[:2000]
                else:
                    failure_detail = (
                        f"No cash/GL posting was committed. Posting failed with "
                        f"{type(exc).__name__}; check the backend log for request {request_id}."
                    )
            stored_request.last_error = failure_detail
            db.commit()
        if isinstance(exc, HTTPException) and exc.status_code < 500:
            raise
        raise HTTPException(status_code=500, detail=failure_detail) from exc

    db.refresh(request)
    return _attach_disbursement_request_output(request)


def reject_loan_disbursement_request(
    db: Session,
    request_id: uuid.UUID,
    rejected_by: uuid.UUID,
    reason: Optional[str] = None,
    institution_id: Optional[uuid.UUID] = None,
) -> models.LoanDisbursementRequest:
    request = db.query(models.LoanDisbursementRequest).filter(
        models.LoanDisbursementRequest.id == request_id
    ).with_for_update().first()
    if not request:
        raise HTTPException(status_code=404, detail="Disbursement request not found")
    if institution_id and request.loan.institution_id != institution_id:
        raise HTTPException(status_code=403, detail="Cannot reject a request for another institution")
    if request.status_code != "PENDING_APPROVAL":
        raise HTTPException(status_code=409, detail=f"Request cannot be rejected from status {request.status_code}")
    if request.requested_by == rejected_by:
        raise HTTPException(status_code=403, detail="The requesting loan officer cannot reject their own disbursement")
    request.status_code = "REJECTED"
    request.rejected_by = rejected_by
    request.rejected_at = datetime.utcnow()
    request.rejection_reason = reason
    db.commit()
    db.refresh(request)
    setattr(request, "loan_number", request.loan.loan_number)
    setattr(request, "client_id", request.loan.client_id)
    setattr(request, "currency_code", request.loan.currency_code)
    setattr(request, "net_disbursed_amount", Decimal(str(request.amount)) - Decimal(str(request.fee_amount or 0)))
    return request


def reject_teller_cash_disbursement_request(
    db: Session,
    request_id: uuid.UUID,
    rejected_by: uuid.UUID,
    reason: Optional[str] = None,
    institution_id: Optional[uuid.UUID] = None,
) -> models.LoanDisbursementRequest:
    return reject_loan_disbursement_request(
        db,
        request_id,
        rejected_by,
        reason,
        institution_id,
    )


def disburse_loan(db: Session, loan_id: uuid.UUID, payload: schemas.LoanDisbursementCreate, cbs_db: Optional[Session] = None) -> models.LoanDisbursement:
    with _use_cbs_db(cbs_db) as cbs:
        return _disburse_loan_with_cbs(db, cbs, loan_id, payload)


def _disburse_loan_with_cbs(
    db: Session,
    cbs: Session,
    loan_id: uuid.UUID,
    payload: schemas.LoanDisbursementCreate,
    teller_session_id: Optional[uuid.UUID] = None,
    disbursement_request: Optional[models.LoanDisbursementRequest] = None,
    approved_by: Optional[uuid.UUID] = None,
) -> models.LoanDisbursement:
    from app.teller.models import TellerDrawer, TellerSession, TellerTransaction

    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).with_for_update().first()
    if not loan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan not found")
    is_teller_cash = teller_session_id is not None
    is_officer_account_request = disbursement_request is not None and not is_teller_cash
    teller_session = None
    drawer = None
    teller_txn = None

    # ── EOD Operational Lockout Guard ──
    enforce_eod_transaction_guard(cbs, loan.institution_id)

    if is_teller_cash and loan.status_code != "PENDING":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only pending loans can be disbursed")
    if is_officer_account_request:
        if loan.status_code != "PENDING":
            raise HTTPException(status_code=400, detail="Only booked, pending loans can be disbursed")
        if disbursement_request.loan_id != loan.id or disbursement_request.status_code != "PENDING_APPROVAL":
            raise HTTPException(status_code=409, detail="A pending loan disbursement request is required")
    if loan.status_code in ("CLOSED", "WRITTEN_OFF", "CANCELLED"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot disburse loan with status {loan.status_code}")

    target_acc_id = (
        None
        if is_teller_cash
        else (
            disbursement_request.disbursement_account_id
            if is_officer_account_request
            else (payload.disbursement_account_id or loan.disbursement_account_id)
        )
    )
    if is_teller_cash:
        teller_session = cbs.query(TellerSession).filter(
            TellerSession.id == teller_session_id
        ).with_for_update().first()
        if not teller_session or teller_session.status != "OPEN":
            raise HTTPException(status_code=400, detail="The teller session is no longer open")
        drawer = cbs.query(TellerDrawer).filter(
            TellerDrawer.id == teller_session.drawer_id
        ).with_for_update().first()
        if not drawer or not drawer.is_active or drawer.status != "OPEN":
            raise HTTPException(status_code=400, detail="The teller drawer is no longer open and active")
        if drawer.institution_id != loan.institution_id or teller_session.currency_code != loan.currency_code:
            raise HTTPException(status_code=400, detail="The approved teller session is not valid for this loan")
        if not disbursement_request or disbursement_request.status_code != "PROCESSING":
            raise HTTPException(status_code=409, detail="A processing disbursement request is required")
        if (
            teller_session.teller_user_id != disbursement_request.requested_by
            or drawer.id != disbursement_request.teller_drawer_id
        ):
            raise HTTPException(status_code=409, detail="The approved teller session no longer matches the request")
    elif not target_acc_id:
        # Fallback to borrower's primary active CASA account
        primary_holder = (
            cbs.query(AccountHolder)
            .join(Account, Account.id == AccountHolder.account_id)
            .filter(
                AccountHolder.client_id == loan.client_id,
                Account.institution_id == loan.institution_id,
                Account.account_type_code.in_(["CURRENT", "SAVINGS"]),
                Account.status_code.in_(["0", "ACTIVE"])
            )
            .first()
        )
        if primary_holder:
            target_acc_id = primary_holder.account_id
            loan.disbursement_account_id = target_acc_id

    if not is_teller_cash and not target_acc_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Disbursement Aborted: Borrower has no active Current or Savings (CASA) account to receive the loan funds. No funds have been released and no loan account was created. Please open a primary account for the borrower first."
        )

    # Verify destination account is active for legacy non-cash disbursements.
    dest_account = cbs.query(Account).filter(Account.id == target_acc_id).first() if target_acc_id else None
    if not is_teller_cash and (not dest_account or dest_account.status_code not in ("0", "ACTIVE")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Disbursement Aborted: Destination account {dest_account.account_number if dest_account else ''} is not in ACTIVE status. No loan account created."
        )
    if is_officer_account_request:
        _validate_loan_disbursement_account(cbs, loan, target_acc_id)

    # ==================== SOURCE CHART OF ACCOUNT & BALANCE VALIDATION ====================
    prod = get_loan_product(db, loan.loan_product_id)
    source_gl_id = getattr(prod, "funding_gl_account_id", None)

    from app.gl.models import ChartOfAccount
    from app.gl.services import _post_lines_to_general_ledger

    drawer_gl_acc = None
    if is_teller_cash:
        from app.teller.services import _get_or_create_drawer_coa

        source_gl_acc = None
        drawer_gl_acc = _get_or_create_drawer_coa(cbs, drawer)
    else:
        source_gl_acc = None

    if not is_teller_cash and not source_gl_id:
        raise HTTPException(
            status_code=400,
            detail=f"Configure a Funding GL account on loan product '{prod.name}' before disbursing this loan.",
        )

    application_record = db.query(models.LoanApplication).filter(
        models.LoanApplication.id == loan.loan_application_id
    ).first() if loan.loan_application_id else None
    fee_amount = Decimal(str(payload.fee_amount or 0))
    if application_record:
        if str(application_record.fee_status or "").upper() in {"COLLECTED", "WAIVED"}:
            fee_amount = Decimal("0")
        elif fee_amount == Decimal("0") and not is_teller_cash:
            fee_amount = Decimal(str(getattr(application_record, "net_fee_amount", 0) or 0))
    if fee_amount < 0 or fee_amount >= Decimal(str(payload.amount)):
        raise HTTPException(status_code=400, detail="The disbursement fee must be less than the loan principal")
    if disbursement_request:
        disbursement_request.fee_amount = fee_amount

    cash_payout = Decimal(str(payload.amount)) - fee_amount if is_teller_cash else Decimal(str(payload.amount))
    if is_teller_cash and cash_payout <= 0:
        raise HTTPException(status_code=400, detail="Net cash payout must be greater than zero")
    if is_teller_cash:
        source_gl_acc = _validate_teller_loan_funding_source(
            db,
            cbs,
            loan,
            drawer.id,
            cash_payout,
        )
        if (
            not drawer_gl_acc
            or drawer_gl_acc.institution_id != loan.institution_id
            or not drawer_gl_acc.is_active
            or not drawer_gl_acc.is_postable
            or (
                drawer_gl_acc.currency_code
                and drawer_gl_acc.currency_code.upper() != loan.currency_code.upper()
            )
        ):
            raise HTTPException(status_code=400, detail="The teller drawer GL account is not valid for this loan")
    else:
        required_source_amount = Decimal(str(payload.amount))
        source_gl_acc = _validate_account_loan_funding_source(
            db,
            cbs,
            loan,
            prod,
            required_source_amount,
        )

    txn_id = None
    if not is_teller_cash:
        txn_in = TransactionCreate(
            institution_id=loan.institution_id,
            account_id=target_acc_id,
            transaction_type_code="LOAN_DISBURSEMENT",
            channel_code="SYSTEM",
            direction_code="CREDIT",
            amount=payload.amount,
            currency_code=loan.currency_code,
            narrative=f"Loan Proceeds Disbursement - {loan.loan_number}",
            created_by=payload.disbursed_by,
            auto_post=True
        )
        txn = create_transaction(cbs, txn_in, auto_commit=False)
        txn_id = txn.id

    # 2. NOW create the dedicated Loan Account with negative balance (-payload.amount)
    acc_prod = cbs.query(AccountProduct).filter(
        AccountProduct.institution_id == loan.institution_id,
        AccountProduct.account_type_code == "LOAN"
    ).first()
    if not acc_prod:
        acc_prod = cbs.query(AccountProduct).filter(AccountProduct.institution_id == loan.institution_id).first()

    # Resolve Debit (Portfolio Asset) GL account:
    from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount
    from app.gl.services import _post_lines_to_general_ledger

    debit_gl_id = prod.portfolio_gl_account_id if prod else None
    if not debit_gl_id:
        acc_1210 = cbs.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == loan.institution_id,
            ChartOfAccount.code.in_(["1210", "1220", "1230", "1200"]),
            ChartOfAccount.is_postable == True,
            ChartOfAccount.is_active == True,
        ).order_by(ChartOfAccount.code.asc()).first()
        if acc_1210:
            debit_gl_id = acc_1210.id
            if prod:
                prod.portfolio_gl_account_id = acc_1210.id

    # Resolve Credit (Customer Deposits Liability) GL account:
    target_acc = cbs.query(Account).filter(Account.id == target_acc_id).first() if target_acc_id else None
    credit_gl_id = drawer_gl_acc.id if is_teller_cash else (target_acc.gl_account_id if (target_acc and target_acc.gl_account_id) else None)
    if not is_teller_cash and not credit_gl_id:
        acc_2011 = cbs.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == loan.institution_id,
            ChartOfAccount.code.in_(["2011", "2012", "2021", "2010"]),
            ChartOfAccount.is_postable == True,
            ChartOfAccount.is_active == True,
        ).order_by(ChartOfAccount.code.asc()).first()
        if acc_2011:
            credit_gl_id = acc_2011.id
    if not is_teller_cash and credit_gl_id:
        deposit_gl = cbs.query(ChartOfAccount).filter(
            ChartOfAccount.id == credit_gl_id,
        ).with_for_update().first()
        if (
            not deposit_gl
            or deposit_gl.institution_id != loan.institution_id
            or not deposit_gl.is_active
            or not deposit_gl.is_postable
            or deposit_gl.account_category_code != "LIABILITY"
            or (
                deposit_gl.currency_code
                and deposit_gl.currency_code.upper() != loan.currency_code.upper()
            )
        ):
            raise HTTPException(
                status_code=400,
                detail="The borrower deposit account must map to an active, postable liability GL in the loan currency.",
            )

    fee_income_gl_id = None
    if fee_amount > 0:
        fee_income_gl_id = getattr(prod, "fee_income_gl_account_id", None)
        if not fee_income_gl_id:
            fee_coa = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == loan.institution_id,
                ChartOfAccount.code.in_(["4120", "4100", "4110"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).order_by(ChartOfAccount.code.asc()).first()
            if not fee_coa:
                fee_coa = cbs.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == loan.institution_id,
                    ChartOfAccount.usage_type == "FEES_CHARGES",
                    ChartOfAccount.is_postable == True,
                    ChartOfAccount.is_active == True,
                ).first() or cbs.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == loan.institution_id,
                    ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"]),
                    ChartOfAccount.is_postable == True,
                    ChartOfAccount.is_active == True,
                ).first()
            if fee_coa:
                fee_income_gl_id = fee_coa.id
        if is_teller_cash and not fee_income_gl_id:
            raise HTTPException(
                status_code=400,
                detail="Configure a fee income GL account before disbursing a loan with fees",
            )
        if not fee_income_gl_id:
            raise HTTPException(
                status_code=400,
                detail="Configure a valid fee income GL account before disbursing a loan with fees",
            )

    if not debit_gl_id or not credit_gl_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Disbursement Aborted: Unable to map GL accounts for loan portfolio or customer deposits. Core banking rule: All loan disbursements must have balanced General Ledger entries."
        )

    from app.account.services import AccountService
    loan_acc_number = AccountService.generate_account_number(
        cbs,
        institution_id=loan.institution_id,
        client_id=loan.client_id,
        branch_id=loan.branch_id,
        currency_code=prod.currency_code
    )
    loan_account = Account(
        institution_id=loan.institution_id,
        branch_id=loan.branch_id,
        client_id=loan.client_id,
        account_type_code="LOAN",
        account_product_id=acc_prod.id if acc_prod else None,
        gl_account_id=debit_gl_id,
        account_number=loan_acc_number,
        currency_code=prod.currency_code,
        status_code="ACTIVE",
        opened_date=date.today(),
        opened_by=payload.disbursed_by,
        notes=f"Dedicated loan account for {prod.name} ({loan.loan_number})"
    )
    cbs.add(loan_account)
    cbs.flush()

    holder = AccountHolder(
        account_id=loan_account.id,
        client_id=loan.client_id,
        holder_role_code="PRIMARY",
        added_at=datetime.utcnow()
    )
    cbs.add(holder)

    # Initialize loan balance directly to negative principal (-payload.amount)
    neg_balance = -payload.amount
    loan_bal = AccountBalance(
        account_id=loan_account.id,
        ledger_balance=neg_balance,
        available_balance=neg_balance,
        blocked_amount=Decimal("0"),
        as_of=datetime.utcnow()
    )
    cbs.add(loan_bal)

    # Record history snapshot
    # Record DEBIT transaction on the newly created loan account
    loan_txn = Transaction(
        institution_id=loan.institution_id,
        account_id=loan_account.id,
        transaction_type_code="LOAN_DISBURSEMENT",
        channel_code="SYSTEM",
        status_code="POSTED",
        direction_code="DEBIT",
        amount=payload.amount,
        currency_code=loan.currency_code,
        narrative=f"Loan Drawdown Liability - {loan.loan_number}",
        value_date=date.today(),
        posted_at=datetime.utcnow(),
        created_by=payload.disbursed_by
    )
    cbs.add(loan_txn)
    cbs.flush()
    history_entry = AccountBalanceHistory(
        account_id=loan_account.id,
        balance=neg_balance,
        transaction_id=txn_id or loan_txn.id,
        recorded_at=datetime.utcnow()
    )
    cbs.add(history_entry)

    if is_teller_cash:
        funding_journal_entry = JournalEntry(
            institution_id=loan.institution_id,
            branch_id=loan.branch_id,
            entry_number=f"JE-LDF-{uuid.uuid4().hex[:8].upper()}",
            entry_date=date.today(),
            status_code="DRAFT",
            currency_code=loan.currency_code,
            description=f"Loan Product Funding to Teller Drawer - {loan.loan_number}",
            created_by=approved_by,
        )
        cbs.add(funding_journal_entry)
        cbs.flush()
        cbs.add(JournalEntryLine(
            journal_entry_id=funding_journal_entry.id,
            gl_account_id=drawer_gl_acc.id,
            line_number=1,
            debit_amount=cash_payout,
            credit_amount=Decimal("0"),
            narrative=f"Cash funding received by teller for {loan.loan_number}",
        ))
        cbs.add(JournalEntryLine(
            journal_entry_id=funding_journal_entry.id,
            gl_account_id=source_gl_acc.id,
            line_number=2,
            debit_amount=Decimal("0"),
            credit_amount=cash_payout,
            narrative=f"Loan product funding released for {loan.loan_number}",
        ))
        cbs.flush()
        _post_lines_to_general_ledger(cbs, funding_journal_entry)

        funding_teller_txn = TellerTransaction(
            session_id=teller_session.id,
            drawer_id=drawer.id,
            reference_number=f"LNDSB-FUND-{disbursement_request.id.hex.upper()}",
            transaction_type="LOAN_DISBURSEMENT_FUNDING",
            direction="IN",
            amount=cash_payout,
            currency_code=loan.currency_code,
            fee_amount=Decimal("0"),
            client_id=loan.client_id,
            description=f"Product-funded cash received for loan {loan.loan_number}",
            status="COMPLETED",
        )
        cbs.add(funding_teller_txn)
        drawer.balance = Decimal(str(drawer.balance or 0)) + cash_payout
        teller_session.total_cash_in = Decimal(str(teller_session.total_cash_in or 0)) + cash_payout
        teller_session.transaction_count = int(teller_session.transaction_count or 0) + 1

        teller_txn = TellerTransaction(
            session_id=teller_session.id,
            drawer_id=drawer.id,
            reference_number=f"LNDSB-{disbursement_request.id.hex.upper()}",
            transaction_type="LOAN_DISBURSEMENT",
            direction="OUT",
            amount=cash_payout,
            currency_code=loan.currency_code,
            fee_amount=Decimal("0"),
            account_id=loan_account.id,
            client_id=loan.client_id,
            transaction_id=loan_txn.id,
            description=f"Approved cash loan disbursement - {loan.loan_number}",
            status="COMPLETED",
        )
        cbs.add(teller_txn)
        drawer.balance = Decimal(str(drawer.balance or 0)) - cash_payout
        teller_session.total_cash_out = Decimal(str(teller_session.total_cash_out or 0)) + cash_payout
        teller_session.transaction_count = int(teller_session.transaction_count or 0) + 1
        cbs.flush()

    # Link the created loan account to the loan record
    loan.account_id = loan_account.id
    if is_officer_account_request:
        loan.disbursement_account_id = target_acc_id

    # 3. Post General Ledger Journal Entry (Mandatory Double-Entry Posting)
    try:
        je_num = f"JE-LD-{uuid.uuid4().hex[:8].upper()}"
        je = JournalEntry(
            institution_id=loan.institution_id,
            transaction_id=txn_id or loan_txn.id,
            entry_number=je_num,
            entry_date=date.today(),
            status_code="DRAFT",
            currency_code=loan.currency_code,
            description=f"Loan Disbursement {loan.loan_number} - {prod.name}",
            created_by=payload.disbursed_by
        )
        cbs.add(je)
        cbs.flush()

        # Debit: Portfolio Asset GL (Increases Asset)
        cbs.add(JournalEntryLine(
            journal_entry_id=je.id,
            gl_account_id=debit_gl_id,
            line_number=1,
            debit_amount=payload.amount,
            credit_amount=Decimal("0"),
            narrative=f"Loan Portfolio Asset Debit - {loan.loan_number}"
        ))
        # Credit: Customer Deposits / CASA Liability GL (Increases Liability)
        cbs.add(JournalEntryLine(
            journal_entry_id=je.id,
            gl_account_id=credit_gl_id,
            line_number=2,
            debit_amount=Decimal("0"),
            credit_amount=cash_payout if is_teller_cash else payload.amount,
            narrative=f"{'Teller Cash Disbursement' if is_teller_cash else 'Customer Deposit Credit'} - {loan.loan_number}"
        ))
        if is_teller_cash and fee_amount > 0:
            cbs.add(JournalEntryLine(
                journal_entry_id=je.id,
                gl_account_id=fee_income_gl_id,
                line_number=3,
                debit_amount=Decimal("0"),
                credit_amount=fee_amount,
                narrative=f"Loan Fee Income Credit - {loan.loan_number}"
            ))
        cbs.flush()
        _post_lines_to_general_ledger(cbs, je)
    except Exception as e:
        cbs.rollback()
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Disbursement failed during General Ledger posting: {str(e)}"
        )

    # 4. Handle Loan Processing & Origination Fee (Respecting Loan Application Fee & Concessions)
    app_record = application_record
    fee_name = payload.fee_name or "Loan Processing & Origination Fee"
    fee_txn_id = None
    fee_je_num = None

    if fee_amount > 0 and not is_teller_cash:
        # A. Post DEBIT transaction on client's main CASA deposit account for the fee
        fee_txn_in = TransactionCreate(
            institution_id=loan.institution_id,
            account_id=target_acc_id,
            transaction_type_code="LOAN_FEE",
            channel_code="SYSTEM",
            direction_code="DEBIT",
            amount=fee_amount,
            currency_code=loan.currency_code,
            narrative=f"Loan Processing Fee - {loan.loan_number} ({fee_name})",
            created_by=payload.disbursed_by,
            auto_post=True
        )
        fee_txn = create_transaction(cbs, fee_txn_in, auto_commit=False)
        fee_txn_id = fee_txn.id

        if app_record:
            app_record.fee_status = "COLLECTED"
            app_record.fee_transaction_id = fee_txn_id

        # B. Resolve Fee Income GL account
        # C. Post Balanced Double-Entry Journal Entry for Fee (Debit Customer Deposits, Credit Fee Income)
        fee_je_num = f"JE-LF-{uuid.uuid4().hex[:8].upper()}"
        fee_je = JournalEntry(
            institution_id=loan.institution_id,
            branch_id=loan.branch_id,
            entry_number=fee_je_num,
            entry_date=date.today(),
            posted_at=datetime.utcnow(),
            status_code="POSTED",
            currency_code=loan.currency_code,
            description=f"Loan Fee Charged: {fee_name} - {loan.loan_number}",
            created_by=payload.disbursed_by
        )
        cbs.add(fee_je)
        cbs.flush()

        cbs.add(JournalEntryLine(
            journal_entry_id=fee_je.id,
            gl_account_id=credit_gl_id,
            line_number=1,
            debit_amount=fee_amount,
            credit_amount=Decimal("0"),
            narrative=f"Customer Deposit Fee Debit - {loan.loan_number}"
        ))
        cbs.add(JournalEntryLine(
            journal_entry_id=fee_je.id,
            gl_account_id=fee_income_gl_id,
            line_number=2,
            debit_amount=Decimal("0"),
            credit_amount=fee_amount,
            narrative=f"Loan Fee Income Credit - {loan.loan_number} ({fee_name})"
        ))
        cbs.flush()
        _post_lines_to_general_ledger(cbs, fee_je)

        # Update loan running total of fees paid
        loan.total_fees_paid = Decimal(str(loan.total_fees_paid or 0)) + fee_amount

    if is_teller_cash and fee_amount > 0:
        if app_record:
            app_record.fee_status = "COLLECTED"
        loan.total_fees_paid = Decimal(str(loan.total_fees_paid or 0)) + fee_amount

    is_first_disbursement = not db.query(models.LoanDisbursement.id).filter(
        models.LoanDisbursement.loan_id == loan.id,
    ).first()
    disb = models.LoanDisbursement(
        loan_id=loan.id,
        disbursement_request_id=disbursement_request.id if disbursement_request else None,
        amount=payload.amount,
        fee_amount=fee_amount,
        fee_transaction_id=fee_txn_id,
        disbursed_at=datetime.utcnow(),
        disbursed_by=payload.disbursed_by,
        disbursement_account_id=target_acc_id,
        source_gl_account_id=source_gl_acc.id,
        transaction_id=txn_id or loan_txn.id,
        teller_transaction_id=teller_txn.id if teller_txn else None,
        notes=payload.notes
    )
    db.add(disb)
    if disbursement_request:
        disbursement_request.status_code = "APPROVED"
        disbursement_request.approved_by = approved_by
        disbursement_request.approved_at = datetime.utcnow()
        disbursement_request.last_error = None

    loan.status_code = "ACTIVE"
    loan.disbursement_date = date.today()
    loan.maturity_date = _add_months(date.today(), loan.term_months)

    # Regenerate schedule strictly starting from today (disbursement date)
    generate_amortization_schedule(
        db,
        loan_id=loan.id,
        principal=loan.principal_amount,
        annual_rate=loan.interest_rate,
        term_months=loan.term_months,
        start_date=loan.disbursement_date,
        interest_method=loan.interest_method_code,
        repayment_frequency=loan.repayment_frequency_code
    )

    # Mark associated loan application as DISBURSED so it is no longer listed under pending applications
    if loan.loan_application_id:
        app_rec = db.query(models.LoanApplication).filter(models.LoanApplication.id == loan.loan_application_id).first()
        if app_rec:
            app_rec.status_code = "DISBURSED"

    cbs.commit()
    db.commit()
    db.refresh(disb)

    if is_first_disbursement:
        try:
            from app.provisioning.services import initialize_disbursed_loan_classification

            with ReportingSessionLocal() as reporting_db:
                initialize_disbursed_loan_classification(reporting_db, loan)
        except SQLAlchemyError:
            logger.exception(
                "Loan %s was disbursed, but its initial PASS classification could not be saved",
                loan.id,
            )

    # Dynamic transient attributes for API serialization
    setattr(disb, "net_disbursed_amount", cash_payout if is_teller_cash else payload.amount - fee_amount)
    setattr(disb, "journal_entry_number", je_num)
    setattr(disb, "fee_journal_entry_number", fee_je_num)

    # Real-time event notification
    try:
        from app.notifications.services import dispatch_in_app_notification
        fee_msg = f" (Fee charged: {fee_amount:,.2f} {loan.currency_code})" if fee_amount > 0 else ""
        dispatch_in_app_notification(
            db=cbs,
            institution_id=loan.institution_id,
            subject=f"Loan Disbursed #{loan.loan_number}",
            body=f"Drawdown disbursement of {payload.amount:,.2f} {loan.currency_code} successfully posted to client account{fee_msg}.",
            activity_type="LOAN_DECISION",
            action_url="/loans",
            required_permission="LOAN_LOAN_",
            department_name="Credit & Lending Department",
            priority_code="NORMAL",
            entity_type="loan_disbursement",
            entity_id=disb.id,
        )
        cbs.commit()
    except Exception as notif_err:
        print(f"[Loan Notification Notice]: {notif_err}")

    return disb


def reverse_teller_cash_loan_disbursement(
    db: Session,
    payout_teller_transaction,
    supervisor_id: uuid.UUID,
    supervisor_notes: Optional[str] = None,
):
    """Reverse a fully returned cash loan disbursement after independent supervisor approval."""
    import base64
    from app.account.models import Account, AccountBalance
    from app.gl.models import ChartOfAccount, JournalEntry, JournalEntryLine
    from app.gl.services import _post_lines_to_general_ledger
    from app.teller.models import TellerDrawer, TellerSession, TellerTransaction
    from app.transactions.models import Transaction, TransactionReversal
    from app.transactions.services import _apply_balance_update

    conflict = status.HTTP_409_CONFLICT
    if payout_teller_transaction.transaction_type != "LOAN_DISBURSEMENT" or payout_teller_transaction.direction != "OUT":
        raise HTTPException(status_code=conflict, detail="Only a completed cash loan payout can be reversed.")
    if payout_teller_transaction.status != "COMPLETED":
        raise HTTPException(status_code=conflict, detail="The original loan cash payout is not completed.")
    if payout_teller_transaction.reversal_status != "PENDING_APPROVAL":
        raise HTTPException(status_code=conflict, detail="A pending supervisor-approved reversal request is required.")
    if payout_teller_transaction.reversal_requested_by == supervisor_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="The reversal requester cannot approve their own request.")

    cash_returned = Decimal(str(payout_teller_transaction.reversal_cash_returned_amount or 0))
    if not payout_teller_transaction.reversal_cash_return_confirmed or cash_returned != Decimal(str(payout_teller_transaction.amount)):
        raise HTTPException(status_code=conflict, detail="The full payout must be physically returned and confirmed before reversal.")

    disbursements = db.query(models.LoanDisbursement).filter(
        models.LoanDisbursement.teller_transaction_id == payout_teller_transaction.id
    ).with_for_update().all()
    if len(disbursements) != 1:
        raise HTTPException(status_code=conflict, detail="A unique loan disbursement record could not be matched to the teller payout.")
    disbursement = disbursements[0]

    loan = db.query(models.Loan).filter(
        models.Loan.id == disbursement.loan_id
    ).with_for_update().first()
    if not loan or loan.status_code != "ACTIVE":
        raise HTTPException(status_code=conflict, detail="Only an active loan can use this disbursement reversal.")
    if db.query(models.LoanDisbursement).filter(
        models.LoanDisbursement.loan_id == loan.id
    ).count() != 1:
        raise HTTPException(status_code=conflict, detail="Only a loan with one disbursement can use this reversal workflow.")

    request = db.query(models.LoanDisbursementRequest).filter(
        models.LoanDisbursementRequest.id == disbursement.disbursement_request_id
    ).with_for_update().first()
    if (
        not request
        or request.status_code != "APPROVED"
        or request.requested_by != payout_teller_transaction.reversal_requested_by
        or request.teller_session_id != payout_teller_transaction.session_id
        or request.teller_drawer_id != payout_teller_transaction.drawer_id
    ):
        raise HTTPException(status_code=conflict, detail="The original approved disbursement request does not match the teller payout.")

    amount = Decimal(str(disbursement.amount))
    fee_amount = Decimal(str(disbursement.fee_amount or 0))
    expected_cash = amount - fee_amount
    if (
        expected_cash <= 0
        or expected_cash != cash_returned
        or Decimal(str(request.amount)) != amount
        or Decimal(str(request.fee_amount or 0)) != fee_amount
    ):
        raise HTTPException(status_code=conflict, detail="The returned cash does not match the approved loan disbursement.")

    if db.query(models.LoanRepayment.id).filter(
        models.LoanRepayment.loan_id == loan.id
    ).first():
        raise HTTPException(status_code=conflict, detail="A loan with repayment activity cannot use the full disbursement reversal workflow.")
    if any(
        Decimal(str(value or 0)) != 0
        for value in (
            loan.total_principal_paid,
            loan.total_interest_paid,
            loan.total_penalty_paid,
        )
    ):
        raise HTTPException(status_code=conflict, detail="Paid loan amounts must be resolved before reversing the disbursement.")

    schedules = db.query(models.LoanPaymentSchedule).filter(
        models.LoanPaymentSchedule.loan_id == loan.id
    ).with_for_update().all()
    schedule_ids = [schedule.id for schedule in schedules]
    schedule_lines = (
        db.query(models.LoanScheduleLine)
        .filter(models.LoanScheduleLine.loan_payment_schedule_id.in_(schedule_ids))
        .with_for_update()
        .all()
        if schedule_ids
        else []
    )
    if any(
        Decimal(str(value or 0)) != 0
        for line in schedule_lines
        for value in (line.principal_paid, line.interest_paid, line.fees_paid, line.penalty_paid)
    ):
        raise HTTPException(status_code=conflict, detail="Paid schedule allocations must be resolved before reversing the disbursement.")

    loan_account = db.query(Account).filter(
        Account.id == loan.account_id
    ).with_for_update().first()
    loan_balance = db.query(AccountBalance).filter(
        AccountBalance.account_id == loan.account_id
    ).with_for_update().first()
    if not loan_account or loan_account.account_type_code != "LOAN" or not loan_balance:
        raise HTTPException(status_code=conflict, detail="The dedicated loan account or its balance record is missing.")
    if loan_account.status_code != "ACTIVE" or Decimal(str(loan_balance.ledger_balance)) != -amount:
        raise HTTPException(status_code=conflict, detail="The loan account balance no longer matches the original disbursement.")
    if Decimal(str(loan.outstanding_principal or 0)) != amount:
        raise HTTPException(status_code=conflict, detail="The outstanding loan principal no longer matches the original disbursement.")
    paid_fees = Decimal(str(loan.total_fees_paid or 0))
    if paid_fees < fee_amount:
        raise HTTPException(status_code=conflict, detail="The loan's recorded paid fees do not cover the disbursement fee being reversed.")

    loan_transactions = db.query(Transaction).filter(
        Transaction.account_id == loan.account_id,
        Transaction.status_code.in_(("POSTED", "COMPLETED")),
    ).with_for_update().all()
    if len(loan_transactions) != 1 or loan_transactions[0].id != disbursement.transaction_id:
        raise HTTPException(status_code=conflict, detail="Additional posted transactions exist on the loan account; the disbursement cannot be safely reversed.")
    original_transaction = loan_transactions[0]
    if (
        original_transaction.status_code != "POSTED"
        or original_transaction.direction_code != "DEBIT"
        or Decimal(str(original_transaction.amount)) != amount
        or payout_teller_transaction.transaction_id != original_transaction.id
    ):
        raise HTTPException(status_code=conflict, detail="The original loan-account transaction is not eligible for reversal.")
    if db.query(TransactionReversal).filter(
        TransactionReversal.original_transaction_id == original_transaction.id
    ).first():
        raise HTTPException(status_code=conflict, detail="The loan-account transaction has already been reversed.")

    funding_reference = f"LNDSB-FUND-{request.id.hex.upper()}"
    funding_teller_transaction = db.query(TellerTransaction).filter(
        TellerTransaction.reference_number == funding_reference
    ).with_for_update().first()
    if (
        not funding_teller_transaction
        or funding_teller_transaction.status != "COMPLETED"
        or funding_teller_transaction.transaction_type != "LOAN_DISBURSEMENT_FUNDING"
        or funding_teller_transaction.direction != "IN"
        or funding_teller_transaction.session_id != payout_teller_transaction.session_id
        or funding_teller_transaction.drawer_id != payout_teller_transaction.drawer_id
        or Decimal(str(funding_teller_transaction.amount)) != expected_cash
    ):
        raise HTTPException(status_code=conflict, detail="The original product-to-drawer funding transfer could not be verified.")

    teller_session = db.query(TellerSession).filter(
        TellerSession.id == payout_teller_transaction.session_id
    ).with_for_update().first()
    drawer = db.query(TellerDrawer).filter(
        TellerDrawer.id == payout_teller_transaction.drawer_id
    ).with_for_update().first()
    if (
        not teller_session
        or teller_session.status != "OPEN"
        or not drawer
        or not drawer.is_active
        or drawer.status != "OPEN"
        or teller_session.drawer_id != drawer.id
        or drawer.institution_id != loan.institution_id
        or drawer.currency_code.upper() != loan.currency_code.upper()
        or teller_session.teller_user_id != request.requested_by
        or teller_session.branch_id != drawer.branch_id
        or (loan.branch_id and drawer.branch_id != loan.branch_id)
    ):
        raise HTTPException(status_code=conflict, detail="The original teller session and drawer must be open and valid to return the cash.")
    if not drawer.gl_account_id:
        raise HTTPException(status_code=conflict, detail="The teller drawer has no mapped cash GL account.")

    drawer_gl = db.query(ChartOfAccount).filter(
        ChartOfAccount.id == drawer.gl_account_id,
        ChartOfAccount.institution_id == loan.institution_id,
        ChartOfAccount.account_category_code == "ASSET",
        ChartOfAccount.is_active.is_(True),
        ChartOfAccount.is_postable.is_(True),
    ).with_for_update().first()
    funding_gl = db.query(ChartOfAccount).filter(
        ChartOfAccount.id == disbursement.source_gl_account_id,
        ChartOfAccount.institution_id == loan.institution_id,
        ChartOfAccount.account_category_code == "ASSET",
        ChartOfAccount.is_active.is_(True),
        ChartOfAccount.is_postable.is_(True),
    ).with_for_update().first()
    if (
        not drawer_gl
        or not funding_gl
        or (
            getattr(drawer_gl, "currency_code", None)
            and drawer_gl.currency_code.upper() != loan.currency_code.upper()
        )
        or (
            getattr(funding_gl, "currency_code", None)
            and funding_gl.currency_code.upper() != loan.currency_code.upper()
        )
    ):
        raise HTTPException(status_code=conflict, detail="The drawer or loan product funding GL account is unavailable for reversal.")

    loan_journals = db.query(JournalEntry).filter(
        JournalEntry.institution_id == loan.institution_id,
        JournalEntry.description.ilike(f"%{loan.loan_number}%"),
    ).with_for_update().all()
    main_entries = [
        entry for entry in loan_journals
        if (entry.description or "").startswith(f"Loan Disbursement {loan.loan_number} -")
        and entry.status_code == "POSTED"
        and not entry.is_reversal
    ]
    funding_entries = [
        entry for entry in loan_journals
        if entry.description == f"Loan Product Funding to Teller Drawer - {loan.loan_number}"
        and entry.status_code == "POSTED"
        and not entry.is_reversal
    ]
    if len(main_entries) != 1 or len(funding_entries) != 1:
        raise HTTPException(status_code=conflict, detail="The original loan and funding journal entries could not be uniquely verified.")
    main_entry, funding_entry = main_entries[0], funding_entries[0]
    journal_ids = {main_entry.id, funding_entry.id}
    if any(
        entry.status_code == "POSTED"
        and not entry.is_reversal
        and entry.id not in journal_ids
        for entry in loan_journals
    ):
        raise HTTPException(status_code=conflict, detail="Additional posted GL activity exists for this loan.")
    if any(entry.reversal_of in journal_ids for entry in loan_journals):
        raise HTTPException(status_code=conflict, detail="A journal reversal already exists for this loan disbursement.")
    journal_lines = db.query(JournalEntryLine).filter(
        JournalEntryLine.journal_entry_id.in_(journal_ids)
    ).with_for_update().all()
    main_lines = [line for line in journal_lines if line.journal_entry_id == main_entry.id]
    funding_lines = [line for line in journal_lines if line.journal_entry_id == funding_entry.id]
    if (
        len(main_lines) < 2
        or len(funding_lines) < 2
        or sum((Decimal(str(line.debit_amount)) for line in main_lines), Decimal("0"))
        != sum((Decimal(str(line.credit_amount)) for line in main_lines), Decimal("0"))
        or sum((Decimal(str(line.debit_amount)) for line in main_lines), Decimal("0")) != amount
        or sum((Decimal(str(line.credit_amount)) for line in main_lines), Decimal("0")) != amount
        or sum((Decimal(str(line.debit_amount)) for line in funding_lines), Decimal("0"))
        != sum((Decimal(str(line.credit_amount)) for line in funding_lines), Decimal("0"))
        or sum((Decimal(str(line.debit_amount)) for line in funding_lines), Decimal("0")) != expected_cash
        or not disbursement.source_gl_account_id
        or main_entry.currency_code.upper() != loan.currency_code.upper()
        or funding_entry.currency_code.upper() != loan.currency_code.upper()
        or not any(
            line.gl_account_id == loan_account.gl_account_id
            and Decimal(str(line.debit_amount)) == amount
            for line in main_lines
        )
        or not any(
            line.gl_account_id == disbursement.source_gl_account_id
            and Decimal(str(line.credit_amount)) == expected_cash
            for line in funding_lines
        )
        or not any(
            line.gl_account_id == drawer.gl_account_id
            and Decimal(str(line.credit_amount)) == expected_cash
            for line in main_lines
        )
        or not any(
            line.gl_account_id == drawer.gl_account_id
            and Decimal(str(line.debit_amount)) == expected_cash
            for line in funding_lines
        )
        or (
            fee_amount > 0
            and not any(
                Decimal(str(line.credit_amount)) == fee_amount
                for line in main_lines
            )
        )
    ):
        raise HTTPException(status_code=conflict, detail="The original loan journals are not balanced to the disbursement amounts.")

    now = datetime.utcnow()
    external_reference = f"LDREV-{payout_teller_transaction.id.hex.upper()}"
    if db.query(Transaction).filter(
        Transaction.institution_id == loan.institution_id,
        Transaction.external_reference == external_reference,
    ).first():
        raise HTTPException(status_code=conflict, detail="A reversal transaction already exists for this loan payout.")
    cash_return_reference = f"LDREV-CASH-{payout_teller_transaction.id.hex.upper()}"
    funding_return_reference = f"LDREV-FUND-{payout_teller_transaction.id.hex.upper()}"
    if db.query(TellerTransaction).filter(
        TellerTransaction.reference_number.in_((cash_return_reference, funding_return_reference)),
    ).first():
        raise HTTPException(status_code=conflict, detail="A teller cash or funding reversal already exists for this loan payout.")
    encoded_payout_id = base64.urlsafe_b64encode(
        payout_teller_transaction.id.bytes
    ).decode("ascii").rstrip("=")
    if db.query(JournalEntry).filter(
        JournalEntry.institution_id == loan.institution_id,
        JournalEntry.entry_number.in_(
            (f"JE-LR-{encoded_payout_id}A", f"JE-LR-{encoded_payout_id}B")
        ),
    ).first():
        raise HTTPException(status_code=conflict, detail="A reversal journal already exists for this loan payout.")

    loan_reversal = Transaction(
        institution_id=loan.institution_id,
        branch_id=loan.branch_id,
        account_id=loan_account.id,
        transaction_type_code="LOAN_DISBURSEMENT_REVERSAL",
        channel_code="TELLER",
        status_code="POSTED",
        direction_code="CREDIT",
        amount=amount,
        currency_code=loan.currency_code,
        narrative=f"Full cash disbursement reversal - {loan.loan_number}",
        description=f"Supervisor-approved full reversal of returned cash loan {loan.loan_number}.",
        value_date=date.today(),
        posted_at=now,
        approved_by=supervisor_id,
        created_by=payout_teller_transaction.reversal_requested_by,
        external_reference=external_reference,
    )
    db.add(loan_reversal)
    db.flush()
    _apply_balance_update(db, loan_account.id, "CREDIT", amount, loan_reversal.id)
    db.add(TransactionReversal(
        original_transaction_id=original_transaction.id,
        reversal_transaction_id=loan_reversal.id,
        reason=payout_teller_transaction.reversal_reason or "Full cash loan disbursement reversal",
        reversed_by=supervisor_id,
        reversed_at=now,
    ))
    original_transaction.status_code = "REVERSED"

    cash_return = TellerTransaction(
        session_id=teller_session.id,
        drawer_id=drawer.id,
        reference_number=cash_return_reference,
        transaction_type="LOAN_DISB_REV_CASH_IN",
        direction="IN",
        amount=expected_cash,
        currency_code=loan.currency_code,
        fee_amount=Decimal("0"),
        client_id=loan.client_id,
        transaction_id=loan_reversal.id,
        description=f"Returned loan payout received for full reversal of {loan.loan_number}",
        status="COMPLETED",
        reversal_of=payout_teller_transaction.id,
    )
    db.add(cash_return)
    drawer.balance = Decimal(str(drawer.balance or 0)) + expected_cash
    teller_session.total_cash_in = Decimal(str(teller_session.total_cash_in or 0)) + expected_cash
    funding_return = TellerTransaction(
        session_id=teller_session.id,
        drawer_id=drawer.id,
        reference_number=funding_return_reference,
        transaction_type="LOAN_DISB_REV_FUND",
        direction="OUT",
        amount=expected_cash,
        currency_code=loan.currency_code,
        fee_amount=Decimal("0"),
        client_id=loan.client_id,
        transaction_id=loan_reversal.id,
        description=f"Returned loan funding to product source for {loan.loan_number}",
        status="COMPLETED",
        reversal_of=funding_teller_transaction.id,
    )
    db.add(funding_return)
    drawer.balance = Decimal(str(drawer.balance or 0)) - expected_cash
    teller_session.total_cash_out = Decimal(str(teller_session.total_cash_out or 0)) + expected_cash
    teller_session.transaction_count = int(teller_session.transaction_count or 0) + 2

    for original_entry, suffix in ((main_entry, "A"), (funding_entry, "B")):
        reversal_entry = JournalEntry(
            institution_id=loan.institution_id,
            branch_id=loan.branch_id,
            transaction_id=loan_reversal.id,
            entry_number=f"JE-LR-{encoded_payout_id}{suffix}",
            entry_date=date.today(),
            description=f"Reversal of {original_entry.entry_number}: {payout_teller_transaction.reversal_reason}",
            status_code="DRAFT",
            currency_code=loan.currency_code,
            created_by=payout_teller_transaction.reversal_requested_by,
            posted_by=supervisor_id,
            reversal_of=original_entry.id,
            is_reversal=True,
        )
        db.add(reversal_entry)
        db.flush()
        original_lines = main_lines if original_entry.id == main_entry.id else funding_lines
        for line_number, original_line in enumerate(
            sorted(original_lines, key=lambda line: line.line_number),
            start=1,
        ):
            db.add(JournalEntryLine(
                journal_entry_id=reversal_entry.id,
                gl_account_id=original_line.gl_account_id,
                line_number=line_number,
                debit_amount=Decimal(str(original_line.credit_amount)),
                credit_amount=Decimal(str(original_line.debit_amount)),
                narrative=f"Reversal of {original_entry.entry_number} line {original_line.line_number}",
            ))
        db.flush()
        _post_lines_to_general_ledger(db, reversal_entry)
        original_entry.status_code = "REVERSED"

    loan_account.status_code = "2"
    loan_account.closed_date = date.today()
    loan_account.closed_by = supervisor_id
    loan.status_code = "CANCELLED"
    loan.outstanding_principal = Decimal("0")
    loan.outstanding_interest = Decimal("0")
    loan.total_fees_paid = paid_fees - fee_amount
    loan.closed_at = now
    for schedule in schedules:
        schedule.is_current = False
        schedule.notes = f"{schedule.notes or ''} | Cancelled after full disbursement reversal".strip(" |")
    for line in schedule_lines:
        line.status_code = "CANCELLED"
        line.days_past_due = 0

    payout_teller_transaction.status = "REVERSED"
    payout_teller_transaction.reversed_at = now
    payout_teller_transaction.reversed_by = supervisor_id
    payout_teller_transaction.reversal_status = "APPROVED"
    payout_teller_transaction.reversal_supervisor_id = supervisor_id
    payout_teller_transaction.reversal_supervisor_notes = supervisor_notes
    funding_teller_transaction.status = "REVERSED"
    funding_teller_transaction.reversed_at = now
    funding_teller_transaction.reversed_by = supervisor_id

    return payout_teller_transaction


def parse_repayment_waterfall(flow_str: Optional[str]) -> list[str]:
    """
    Parses repayment waterfall preference into ordered components:
    Default: 'PENALTIES_INTEREST_PRINCIPAL' -> ['PENALTY', 'FEES', 'INTEREST', 'PRINCIPAL']
    e.g. 'FEES_PENALTIES_INTEREST_PRINCIPAL' -> ['FEES', 'PENALTY', 'INTEREST', 'PRINCIPAL']
    or 'INTEREST_PRINCIPAL_PENALTIES' -> ['INTEREST', 'PRINCIPAL', 'PENALTY', 'FEES']
    or 'PRINCIPAL_INTEREST_PENALTIES' -> ['PRINCIPAL', 'INTEREST', 'PENALTY', 'FEES']
    """
    if not flow_str:
        return ["PENALTY", "FEES", "INTEREST", "PRINCIPAL"]
    
    clean = flow_str.replace("->", "_").replace(">", "_").replace("-", "_").replace(" ", "_")
    tokens = [t.strip().upper() for t in clean.split("_") if t.strip()]
    order: list[str] = []
    for tok in tokens:
        if "PENAL" in tok:
            target = "PENALTY"
        elif "FEE" in tok or "CHARGE" in tok:
            target = "FEES"
        elif "INT" in tok:
            target = "INTEREST"
        elif "PRINCIP" in tok:
            target = "PRINCIPAL"
        else:
            continue
        if target not in order:
            order.append(target)
            
    default_order = ["PENALTY", "FEES", "INTEREST", "PRINCIPAL"]
    for d in default_order:
        if d not in order:
            if d == "FEES" and "PENALTY" in order:
                order.insert(order.index("PENALTY") + 1, "FEES")
            else:
                order.append(d)
    return order


def _is_penalty_eligible_installment(
    line: models.LoanScheduleLine,
    as_of_date: date,
) -> bool:
    due_date = line.due_date
    return (
        line.status_code != "PAID"
        and isinstance(due_date, date)
        and due_date < as_of_date
    )


def _installment_is_fully_paid(line: models.LoanScheduleLine) -> bool:
    return (
        Decimal(str(line.principal_paid or 0))
        >= Decimal(str(line.principal_due or 0))
        and Decimal(str(line.interest_paid or 0))
        >= Decimal(str(line.interest_due or 0))
        and Decimal(str(line.fees_paid or 0))
        >= Decimal(str(line.fees_due or 0))
        and Decimal(str(line.penalty_paid or 0))
        >= Decimal(str(line.penalty_due or 0))
    )


def _loan_is_fully_repaid(
    outstanding_principal: Decimal,
    outstanding_interest: Decimal,
    outstanding_fees: Decimal,
) -> bool:
    return all(
        Decimal(str(balance or 0)) <= Decimal("0")
        for balance in (outstanding_principal, outstanding_interest, outstanding_fees)
    )


def _reopen_closed_loan_with_balance(
    loan: models.Loan,
    outstanding_fees: Optional[Decimal],
) -> bool:
    has_balance_due = any(
        Decimal(str(balance or 0)) > Decimal("0")
        for balance in (loan.outstanding_principal, loan.outstanding_interest)
    )
    if outstanding_fees is not None:
        has_balance_due = has_balance_due or Decimal(str(outstanding_fees or 0)) > Decimal("0")
    if loan.status_code != "CLOSED" or not has_balance_due:
        return False

    loan.status_code = "ACTIVE"
    loan.closed_at = None
    return True


def _penalty_due_with_accruals(
    schedule_penalty_due: Decimal,
    accrued_penalty_total: Decimal,
) -> Decimal:
    return max(schedule_penalty_due, accrued_penalty_total)


def _consume_accrued_penalty(
    schedule_penalty_due: Decimal,
    accrued_penalty_total: Decimal,
) -> Tuple[Decimal, Decimal]:
    if accrued_penalty_total <= 0:
        return schedule_penalty_due, accrued_penalty_total
    return _penalty_due_with_accruals(
        schedule_penalty_due,
        accrued_penalty_total,
    ), Decimal("0")


# ==================== LOAN REPAYMENTS (REMBOURSEMENT) ====================
def repay_loan(
    db: Session,
    loan_id: uuid.UUID,
    payload: schemas.LoanRepaymentCreate,
    cbs_db: Optional[Session] = None,
    value_date: Optional[date] = None,
    existing_debit_transaction_id: Optional[uuid.UUID] = None,
    commit: bool = True,
) -> models.LoanRepayment:
    if cbs_db is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Repayments require a shared two-phase database session. "
                "No repayment changes were committed."
            ),
        )
    _require_atomic_financial_sessions(db, cbs_db)
    _validate_repayment_two_phase_support(db)
    with _use_cbs_db(cbs_db) as cbs:
        return _repay_loan_with_cbs(
            db,
            loan_id,
            payload,
            cbs,
            value_date=value_date,
            existing_debit_transaction_id=existing_debit_transaction_id,
            commit=commit,
        )


def _create_or_reuse_repayment_debit(
    cbs: Session,
    debit_txn_in: TransactionCreate,
    existing_debit: Optional[Transaction],
) -> Transaction:
    if existing_debit:
        return existing_debit
    return create_transaction(cbs, debit_txn_in, auto_commit=False)


def _ensure_repayment_postings_complete(
    db: Session,
    cbs: Session,
    loan_id: uuid.UUID,
) -> None:
    links = (
        db.query(models.LoanRepaymentTransactionLink)
        .join(
            models.LoanRepayment,
            models.LoanRepayment.id
            == models.LoanRepaymentTransactionLink.repayment_id,
        )
        .filter(models.LoanRepayment.loan_id == loan_id)
        .all()
    )
    for link in links:
        repayment = db.query(models.LoanRepayment).filter(
            models.LoanRepayment.id == link.repayment_id
        ).first()
        if repayment and _is_fully_reversed_loan_only_repayment(db, repayment):
            continue
        source_debit = cbs.query(Transaction).filter(
            Transaction.id == link.source_debit_transaction_id
        ).first()
        loan_credit = None
        if link.loan_credit_transaction_id:
            loan_credit = cbs.query(Transaction).filter(
                Transaction.id == link.loan_credit_transaction_id
            ).first()
        if not source_debit or (
            link.loan_credit_transaction_id and not loan_credit
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "A previous repayment is saved on the loan but its account-side "
                    "transaction is missing. Supervisor reconciliation is required "
                    "before another payment can be made."
                ),
            )
        if source_debit.status_code not in ("POSTED", "COMPLETED", "REVERSED"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A previous repayment's source debit is not posted; supervisor reconciliation is required.",
            )
        if loan_credit and loan_credit.status_code not in ("POSTED", "COMPLETED"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A previous repayment's loan credit is not posted; supervisor reconciliation is required.",
            )


def _is_fully_reversed_loan_only_repayment(
    db: Session,
    repayment: models.LoanRepayment,
) -> bool:
    def amount(value) -> Decimal:
        return Decimal(str(value or 0)).quantize(Decimal("0.0001"))

    allocations = db.query(models.LoanRepaymentAllocation).filter(
        models.LoanRepaymentAllocation.loan_repayment_id == repayment.id
    ).all()
    if not allocations:
        return False

    corrections = [
        correction
        for correction in db.query(models.LoanRepaymentCorrection).filter(
            models.LoanRepaymentCorrection.repayment_id == repayment.id,
            models.LoanRepaymentCorrection.status_code == "APPROVED",
            models.LoanRepaymentCorrection.correction_type_code == "REPAYMENT",
        ).all()
        if (correction.reason or "").startswith("[LOAN_ONLY_REVERSAL] ")
    ]
    if not corrections:
        return False

    original_by_id = {allocation.id: allocation for allocation in allocations}
    reversed_by_id = {
        allocation_id: {component: Decimal("0") for component in ("principal", "interest", "fees", "penalty")}
        for allocation_id in original_by_id
    }
    reversed_total = Decimal("0")
    correction_ids = [correction.id for correction in corrections]
    correction_allocations = db.query(
        models.LoanRepaymentCorrectionAllocation
    ).filter(
        models.LoanRepaymentCorrectionAllocation.correction_id.in_(correction_ids)
    ).all()
    for correction_allocation in correction_allocations:
        allocation_id = correction_allocation.original_allocation_id
        if allocation_id not in reversed_by_id:
            return False
        for component in ("principal", "interest", "fees", "penalty"):
            reversed_amount = amount(getattr(correction_allocation, f"{component}_reversed"))
            reversed_by_id[allocation_id][component] += reversed_amount
            reversed_total += reversed_amount

    original_total = Decimal("0")
    for allocation in allocations:
        allocation_total = Decimal("0")
        for component in ("principal", "interest", "fees", "penalty"):
            original_amount = amount(getattr(allocation, f"{component}_paid"))
            allocation_total += original_amount
            if reversed_by_id[allocation.id][component] != original_amount:
                return False
        original_total += allocation_total

    return (
        original_total == amount(repayment.amount)
        and reversed_total == original_total
        and sum((amount(correction.amount) for correction in corrections), Decimal("0"))
        == original_total
    )


def _repay_loan_with_cbs(
    db: Session,
    loan_id: uuid.UUID,
    payload: schemas.LoanRepaymentCreate,
    cbs: Session,
    value_date: Optional[date] = None,
    existing_debit_transaction_id: Optional[uuid.UUID] = None,
    commit: bool = True,
) -> models.LoanRepayment:
    payment_date = value_date or date.today()
    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).first()
    if not loan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan not found")

    if loan.status_code not in ("ACTIVE", "OVERDUE", "DELINQUENT", "DEFAULTED", "IN_ARREARS", "NON_PERFORMING"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot repay loan with status {loan.status_code}")

    _ensure_repayment_postings_complete(db, cbs, loan.id)

    existing_debit = None
    if existing_debit_transaction_id:
        existing_debit = cbs.query(Transaction).filter(
            Transaction.id == existing_debit_transaction_id,
            Transaction.institution_id == loan.institution_id,
            Transaction.transaction_type_code == "LOAN_REPAYMENT",
            Transaction.direction_code == "DEBIT",
            Transaction.status_code.in_(("POSTED", "COMPLETED")),
        ).with_for_update().first()
        if (
            not existing_debit
            or Decimal(str(existing_debit.amount)) < Decimal(str(payload.amount))
            or (existing_debit.currency_code or "").upper()
            != (payload.currency_code or loan.currency_code or "").upper()
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The existing debit is unavailable or does not cover this loan repayment.",
            )
        if db.query(models.LoanRepaymentTransactionLink).filter(
            models.LoanRepaymentTransactionLink.source_debit_transaction_id
            == existing_debit.id
        ).first():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The existing debit is already linked to a loan repayment.",
            )
        source_acc_id = existing_debit.account_id
    else:
        # 1. Resolve client's main CASA deposit account to deduct the reimbursement amount from
        source_acc_id = payload.repayment_account_id
        if not source_acc_id or (loan.account_id and source_acc_id == loan.account_id):
            source_acc_id = loan.disbursement_account_id

        if not source_acc_id or (loan.account_id and source_acc_id == loan.account_id):
            primary_holder = (
                cbs.query(AccountHolder)
                .join(Account, Account.id == AccountHolder.account_id)
                .filter(
                    AccountHolder.client_id == loan.client_id,
                    Account.institution_id == loan.institution_id,
                    Account.account_type_code.in_(["CURRENT", "SAVINGS"]),
                    Account.status_code.in_(["0", "ACTIVE"])
                )
                .first()
            )
            if primary_holder:
                source_acc_id = primary_holder.account_id

    if not source_acc_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Repayment Aborted: Borrower has no active Current/Savings (CASA) account to deduct repayment funds from. Please select or open an active account for this borrower."
        )

    client_acc = cbs.query(Account).filter(Account.id == source_acc_id).first()
    if not client_acc or client_acc.status_code not in ("0", "ACTIVE", "APPROVED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Repayment Aborted: Client account {client_acc.account_number if client_acc else ''} is not active ({client_acc.status_code if client_acc else 'not found'})."
        )
    if existing_debit:
        is_owner = client_acc.client_id == loan.client_id or cbs.query(AccountHolder).filter(
            AccountHolder.account_id == client_acc.id,
            AccountHolder.client_id == loan.client_id,
            AccountHolder.removed_at.is_(None),
        ).first() is not None
        if (
            client_acc.institution_id != loan.institution_id
            or (client_acc.account_type_code or "").upper() not in ("CURRENT", "SAVINGS")
            or not is_owner
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="The existing debit account is not an eligible account owned by this borrower.",
            )

    # 2. Check that client's main account has sufficient funds
    client_bal = cbs.query(AccountBalance).filter(AccountBalance.account_id == source_acc_id).first()
    avail_balance = Decimal(str(client_bal.available_balance)) if client_bal else Decimal("0")
    if not existing_debit and avail_balance < payload.amount:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Repayment Aborted: Client main account '{client_acc.account_number}' has insufficient funds "
                f"({avail_balance:,.2f} {loan.currency_code}) to pay repayment amount of {payload.amount:,.2f} {loan.currency_code}."
            )
        )

    # 3. Deduct (DEBIT) amount from client's main CASA account
    debit_txn_in = TransactionCreate(
        institution_id=loan.institution_id,
        account_id=source_acc_id,
        transaction_type_code="LOAN_REPAYMENT",
        channel_code=payload.channel_code or "SYSTEM",
        direction_code="DEBIT",
        amount=payload.amount,
        currency_code=payload.currency_code or loan.currency_code,
        narrative=f"Loan Repayment Deduction - {loan.loan_number}",
        created_by=payload.created_by,
        auto_post=True
    )
    debit_txn = _create_or_reuse_repayment_debit(cbs, debit_txn_in, existing_debit)

    # 4. Credit dedicated Loan Account (bringing negative debtor liability balance closer to 0)
    loan_txn_id = None
    if loan.account_id:
        loan_acc = cbs.query(Account).filter(Account.id == loan.account_id).first()
        if loan_acc:
            credit_txn_in = TransactionCreate(
                institution_id=loan.institution_id,
                account_id=loan.account_id,
                transaction_type_code=(
                    "LOAN_REPAYMENT_CORRECTION"
                    if existing_debit
                    else "LOAN_REPAYMENT"
                ),
                channel_code=payload.channel_code or "SYSTEM",
                direction_code="CREDIT",
                amount=payload.amount,
                currency_code=payload.currency_code or loan.currency_code,
                narrative=f"Loan Repayment Credited - {loan.loan_number}",
                created_by=payload.created_by,
                auto_post=True
            )
            credit_txn = create_transaction(cbs, credit_txn_in, auto_commit=False)
            loan_txn_id = credit_txn.id

    # Create repayment record
    repay = models.LoanRepayment(
        loan_id=loan.id,
        transaction_id=loan_txn_id or debit_txn.id,
        amount=payload.amount,
        currency_code=payload.currency_code,
        paid_at=datetime.utcnow(),
        value_date=payment_date,
        channel_code=payload.channel_code,
        notes=payload.notes,
        created_by=payload.created_by
    )
    db.add(repay)
    db.flush()
    db.add(models.LoanRepaymentTransactionLink(
        repayment_id=repay.id,
        source_debit_transaction_id=debit_txn.id,
        loan_credit_transaction_id=loan_txn_id,
    ))

    # Load product configuration for payment flow and rates
    prod = getattr(loan, "product", None) or getattr(loan, "loan_product", None) or (get_loan_product(db, loan.loan_product_id) if getattr(loan, "loan_product_id", None) else None)
    waterfall_order = parse_repayment_waterfall(getattr(prod, "payment_flow", None))

    # Waterfall allocation across pending schedule lines based on payment_flow
    rem_amount = payload.amount
    total_princ_paid = Decimal("0")
    total_int_paid = Decimal("0")
    total_fee_paid = Decimal("0")
    total_pen_paid = Decimal("0")

    current_schedule = db.query(models.LoanPaymentSchedule).filter(
        models.LoanPaymentSchedule.loan_id == loan.id,
        models.LoanPaymentSchedule.is_current == True
    ).first()

    accrued_penalty_total = Decimal("0")
    if current_schedule:
        from app.eod.models import LoanPenaltyAccrual

        accrued_penalty_total = sum(
            (
                Decimal(str(row.accrued_amount or 0))
                for row in cbs.query(LoanPenaltyAccrual).filter(
                    LoanPenaltyAccrual.loan_id == loan.id,
                    LoanPenaltyAccrual.status_code.in_(("ACCRUED", "POSTED")),
                ).all()
            ),
            Decimal("0"),
        )

    waive_interest = bool(getattr(payload, "waive_interest", False))
    pay_date = payment_date
    accrued_penalty_allocated = False

    if current_schedule:
        _sync_daily_accrued_schedule_lines(db, loan, current_schedule, pay_date)
        lines = db.query(models.LoanScheduleLine).filter(
            models.LoanScheduleLine.loan_payment_schedule_id == current_schedule.id,
            models.LoanScheduleLine.status_code != "PAID"
        ).order_by(models.LoanScheduleLine.installment_number.asc()).all()

        is_daily_accrual = (loan.interest_method_code or "").upper().strip() in DAILY_ACCRUAL_METHODS

        for idx, line in enumerate(lines):
            if rem_amount <= 0:
                break

            # Calculate cycle start date for this line
            inst_num = line.installment_number
            if inst_num == 1:
                cycle_start = loan.disbursement_date or (line.due_date - timedelta(days=30))
            else:
                prev_line = next((l for l in current_schedule.lines if l.installment_number == inst_num - 1), None)
                cycle_start = prev_line.due_date if prev_line else (line.due_date - timedelta(days=30))

            cycle_due = line.due_date
            days_in_cycle = max(1, (cycle_due - cycle_start).days)
            elapsed_days = (pay_date - cycle_start).days

            exp_int = Decimal(str(line.interest_due or 0))

            # Pro-rated interest: strictly based on past days elapsed in current cycle
            if waive_interest:
                int_accrued_cap = Decimal("0")
            elif is_daily_accrual:
                # For DAILY_INTEREST_ACCRUAL, line.interest_due is already synced to accrued interest to date
                int_accrued_cap = exp_int
            elif elapsed_days >= days_in_cycle:
                # Full monthly cycle has elapsed (or overdue)
                int_accrued_cap = exp_int
            else:
                # Client only pays interest accrued for past days elapsed
                daily_rate = exp_int / Decimal(str(days_in_cycle))
                int_accrued_cap = (daily_rate * Decimal(str(max(0, elapsed_days)))).quantize(Decimal("0.0001"))
                int_accrued_cap = min(int_accrued_cap, exp_int)

            # Calculate Days Past Due & dynamic penalty if applicable
            line_dpd = int(line.days_past_due or 0)
            if line.due_date and pay_date > line.due_date:
                line_dpd = max(line_dpd, (pay_date - line.due_date).days)
            line.days_past_due = line_dpd

            p_due = Decimal(str(line.penalty_due or 0))
            if line_dpd > 0 and not accrued_penalty_allocated and accrued_penalty_total > 0:
                p_due, accrued_penalty_total = _consume_accrued_penalty(
                    p_due,
                    accrued_penalty_total,
                )
                line.penalty_due = p_due
                accrued_penalty_allocated = True
            if p_due <= 0 and line_dpd > 0 and prod and getattr(prod, "penalty_rate", None):
                pen_rate = Decimal(str(prod.penalty_rate))
                outstanding_princ = Decimal(str(line.principal_due - (line.principal_paid or Decimal("0"))))
                if outstanding_princ > 0 and pen_rate > 0:
                    daily_p = (outstanding_princ * pen_rate / Decimal("100") / Decimal("365"))
                    p_due = (daily_p * Decimal(str(line_dpd))).quantize(Decimal("0.0001"))
                    line.penalty_due = p_due

            # Component balances pending on this line
            pen_pending = max(Decimal("0"), p_due - Decimal(str(line.penalty_paid or 0)))
            fee_pending = max(Decimal("0"), Decimal(str(line.fees_due or 0)) - Decimal(str(line.fees_paid or 0)))
            int_pending = max(Decimal("0"), int_accrued_cap - Decimal(str(line.interest_paid or 0)))
            princ_pending = max(Decimal("0"), Decimal(str(line.principal_due or 0)) - Decimal(str(line.principal_paid or 0)))

            line_pen_alloc = Decimal("0")
            line_fee_alloc = Decimal("0")
            line_int_alloc = Decimal("0")
            line_princ_alloc = Decimal("0")

            # Execute waterfall deduction according to configured product flow
            for comp in waterfall_order:
                if rem_amount <= 0:
                    break
                if comp == "PENALTY":
                    alloc = min(rem_amount, pen_pending)
                    line_pen_alloc += alloc
                    pen_pending -= alloc
                    rem_amount -= alloc
                    total_pen_paid += alloc
                elif comp == "FEES":
                    alloc = min(rem_amount, fee_pending)
                    line_fee_alloc += alloc
                    fee_pending -= alloc
                    rem_amount -= alloc
                    total_fee_paid += alloc
                elif comp == "INTEREST":
                    alloc = min(rem_amount, int_pending)
                    line_int_alloc += alloc
                    int_pending -= alloc
                    rem_amount -= alloc
                    total_int_paid += alloc
                elif comp == "PRINCIPAL":
                    alloc = min(rem_amount, princ_pending)
                    line_princ_alloc += alloc
                    princ_pending -= alloc
                    rem_amount -= alloc
                    total_princ_paid += alloc

            if line_pen_alloc > 0 or line_fee_alloc > 0 or line_int_alloc > 0 or line_princ_alloc > 0:
                line.penalty_paid = Decimal(str(line.penalty_paid or 0)) + line_pen_alloc
                line.fees_paid = Decimal(str(line.fees_paid or 0)) + line_fee_alloc
                line.interest_paid = Decimal(str(line.interest_paid or 0)) + line_int_alloc
                line.principal_paid = Decimal(str(line.principal_paid or 0)) + line_princ_alloc

                # Check if fully paid off
                all_princ_paid = line.principal_paid >= line.principal_due

                if waive_interest and all_princ_paid:
                    line.interest_due = line.interest_paid

                if _installment_is_fully_paid(line):
                    line.status_code = "PAID"
                    line.paid_at = datetime.utcnow()
                    line.days_past_due = 0
                elif line_dpd > 0:
                    line.status_code = "OVERDUE" if (line.principal_paid <= 0 and line.interest_paid <= 0) else "PARTIALLY_PAID"
                else:
                    line.status_code = "PARTIALLY_PAID"

                alloc = models.LoanRepaymentAllocation(
                    loan_repayment_id=repay.id,
                    loan_schedule_line_id=line.id,
                    principal_paid=line_princ_alloc,
                    interest_paid=line_int_alloc,
                    fees_paid=line_fee_alloc,
                    penalty_paid=line_pen_alloc
                )
                db.add(alloc)

        # 4. If any prepayment remains after covering lines, amortize directly against remaining loan principal
        if rem_amount > 0:
            extra_princ = min(rem_amount, max(Decimal("0"), Decimal(str(loan.outstanding_principal)) - total_princ_paid))
            total_princ_paid += extra_princ
            rem_amount -= extra_princ

    # Update loan running totals
    loan.total_principal_paid = Decimal(str(loan.total_principal_paid or 0)) + total_princ_paid
    loan.total_interest_paid = Decimal(str(loan.total_interest_paid or 0)) + total_int_paid
    loan.total_fees_paid = Decimal(str(loan.total_fees_paid or 0)) + total_fee_paid
    loan.total_penalty_paid = Decimal(str(loan.total_penalty_paid or 0)) + total_pen_paid
    loan.outstanding_principal = max(Decimal("0"), Decimal(str(loan.principal_amount)) - Decimal(str(loan.total_principal_paid)))
    
    if waive_interest and loan.outstanding_principal <= Decimal("0"):
        loan.outstanding_interest = Decimal("0")
    else:
        loan.outstanding_interest = max(
            Decimal("0"),
            Decimal(str(loan.outstanding_interest)) - total_int_paid - total_pen_paid,
        )

    outstanding_fees = calculate_loan_fee_metrics(db, loan, cbs_db=cbs)["outstanding_fees"]
    if _loan_is_fully_repaid(
        loan.outstanding_principal,
        loan.outstanding_interest,
        outstanding_fees,
    ):
        loan.outstanding_principal = Decimal("0")
        loan.status_code = "CLOSED"
        loan.closed_at = datetime.utcnow()
    elif loan.status_code in ("OVERDUE", "DELINQUENT", "IN_ARREARS", "NON_PERFORMING"):
        if current_schedule:
            db.flush()
            remaining_overdue = db.query(models.LoanScheduleLine).filter(
                models.LoanScheduleLine.loan_payment_schedule_id == current_schedule.id,
                models.LoanScheduleLine.status_code != "PAID",
                models.LoanScheduleLine.due_date < pay_date
            ).count()
            if remaining_overdue == 0:
                loan.status_code = "ACTIVE"
                loan.days_past_due = 0
                try:
                    from app.eod.models import LoanPenaltyAccrual
                    cbs.query(LoanPenaltyAccrual).filter(
                        LoanPenaltyAccrual.loan_id == loan.id,
                        LoanPenaltyAccrual.status_code.in_(["ACCRUED", "POSTED"])
                    ).update({"status_code": "SETTLED"}, synchronize_session=False)
                except Exception as e:
                    print(f"[Loan Repayment] Notice settling penalty accruals: {e}")

    # GL Journal Entry for Repayment
    try:
        from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount
        from app.gl.services import _post_lines_to_general_ledger

        # 1. Deposit / Source GL account
        deposit_gl_id = client_acc.gl_account_id if client_acc else None
        if not deposit_gl_id:
            acc_2011 = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == loan.institution_id,
                ChartOfAccount.code.in_(["2011", "2012", "2021", "2010"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).order_by(ChartOfAccount.code.asc()).first()
            if acc_2011:
                deposit_gl_id = acc_2011.id

        # 2. Portfolio GL account
        portfolio_gl_id = prod.portfolio_gl_account_id if prod else None
        if not portfolio_gl_id:
            acc_1210 = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == loan.institution_id,
                ChartOfAccount.code.in_(["1210", "1220", "1230", "1200"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).order_by(ChartOfAccount.code.asc()).first()
            if acc_1210:
                portfolio_gl_id = acc_1210.id

        # 3. Interest Income GL account
        int_inc_gl_id = prod.interest_income_gl_account_id if prod else None
        if not int_inc_gl_id:
            acc_4011 = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == loan.institution_id,
                ChartOfAccount.code.in_(["4011", "4012", "4013", "4010"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).order_by(ChartOfAccount.code.asc()).first()
            if acc_4011:
                int_inc_gl_id = acc_4011.id

        # 4. Fee Income GL account
        fee_inc_gl_id = getattr(prod, "fee_income_gl_account_id", None) if prod else None
        if not fee_inc_gl_id:
            fee_coa = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == loan.institution_id,
                ChartOfAccount.code.in_(["4120", "4100", "4110"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).order_by(ChartOfAccount.code.asc()).first()
            if fee_coa:
                fee_inc_gl_id = fee_coa.id
            else:
                fee_coa = cbs.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == loan.institution_id,
                    ChartOfAccount.usage_type == "FEES_CHARGES",
                    ChartOfAccount.is_postable == True,
                    ChartOfAccount.is_active == True,
                ).first() or cbs.query(ChartOfAccount).filter(
                    ChartOfAccount.institution_id == loan.institution_id,
                    ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"]),
                    ChartOfAccount.is_postable == True,
                    ChartOfAccount.is_active == True,
                ).first()
                if fee_coa:
                    fee_inc_gl_id = fee_coa.id

        # 5. Penalty Income GL account
        pen_inc_gl_id = fee_inc_gl_id
        pen_coa = cbs.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == loan.institution_id,
            ChartOfAccount.code.in_(["4120", "4100", "4110", "4220"]),
            ChartOfAccount.is_postable == True,
            ChartOfAccount.is_active == True,
        ).order_by(ChartOfAccount.code.asc()).first()
        if pen_coa:
            pen_inc_gl_id = pen_coa.id

        if deposit_gl_id and (portfolio_gl_id or int_inc_gl_id or fee_inc_gl_id or pen_inc_gl_id):
            je_num = f"JE-LR-{uuid.uuid4().hex[:8].upper()}"
            je = JournalEntry(
                institution_id=loan.institution_id,
                entry_number=je_num,
                entry_date=payment_date,
                status_code="DRAFT",
                currency_code=loan.currency_code,
                description=f"Loan Repayment {loan.loan_number}",
                created_by=payload.created_by
            )
            cbs.add(je)
            cbs.flush()

            # Debit: Customer Deposits Liability GL (reduces deposit liability)
            cbs.add(JournalEntryLine(
                journal_entry_id=je.id,
                gl_account_id=deposit_gl_id,
                line_number=1,
                debit_amount=payload.amount,
                credit_amount=Decimal("0"),
                narrative=f"Customer Deposit Repayment Debit - {loan.loan_number}"
            ))

            line_seq = 1

            # Credit: Loan Portfolio Asset GL (reduces portfolio loan asset)
            if portfolio_gl_id and total_princ_paid > 0:
                line_seq += 1
                cbs.add(JournalEntryLine(
                    journal_entry_id=je.id,
                    gl_account_id=portfolio_gl_id,
                    line_number=line_seq,
                    debit_amount=Decimal("0"),
                    credit_amount=total_princ_paid,
                    narrative=f"Loan Principal Recovered Credit - {loan.loan_number}"
                ))

            # Credit: Interest Income GL
            if int_inc_gl_id and total_int_paid > 0:
                line_seq += 1
                cbs.add(JournalEntryLine(
                    journal_entry_id=je.id,
                    gl_account_id=int_inc_gl_id,
                    line_number=line_seq,
                    debit_amount=Decimal("0"),
                    credit_amount=total_int_paid,
                    narrative=f"Loan Interest Income Credit - {loan.loan_number}"
                ))

            # Credit: Fee Income GL
            if fee_inc_gl_id and total_fee_paid > 0:
                line_seq += 1
                cbs.add(JournalEntryLine(
                    journal_entry_id=je.id,
                    gl_account_id=fee_inc_gl_id,
                    line_number=line_seq,
                    debit_amount=Decimal("0"),
                    credit_amount=total_fee_paid,
                    narrative=f"Loan Repayment Fee Income Credit - {loan.loan_number}"
                ))

            # Credit: Penalty Income GL
            if pen_inc_gl_id and total_pen_paid > 0:
                line_seq += 1
                cbs.add(JournalEntryLine(
                    journal_entry_id=je.id,
                    gl_account_id=pen_inc_gl_id,
                    line_number=line_seq,
                    debit_amount=Decimal("0"),
                    credit_amount=total_pen_paid,
                    narrative=f"Loan Penalty Income Credit - {loan.loan_number}"
                ))

            cbs.flush()
            _post_lines_to_general_ledger(cbs, je)
    except Exception as e:
        print(f"[Loan Repayment GL Posting] Notice: {e}")

    if commit:
        _commit_repayment_postings(db, cbs)
    else:
        db.flush()
    db.refresh(repay)
    return repay


def charge_loan_fee(
    db: Session,
    loan_id: uuid.UUID,
    payload: schemas.LoanChargeFeeCreate,
    current_user_id: Optional[uuid.UUID] = None,
    cbs_db: Optional[Session] = None,
) -> schemas.LoanChargeFeeOut:
    with _use_cbs_db(cbs_db) as cbs:
        return _charge_loan_fee_with_cbs(db, loan_id, payload, current_user_id, cbs)


def _charge_loan_fee_with_cbs(
    db: Session,
    loan_id: uuid.UUID,
    payload: schemas.LoanChargeFeeCreate,
    current_user_id: Optional[uuid.UUID],
    cbs: Session,
) -> schemas.LoanChargeFeeOut:
    """
    Charges a fee directly to a borrower's active loan:
    1. Debits client's active CASA deposit account.
    2. Updates loan running total fees.
    3. Posts balanced double-entry Journal Entry (Debit: Customer Deposits, Credit: Fee Income).
    """
    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).first()
    if not loan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan not found")

    if loan.status_code not in ("ACTIVE", "DELINQUENT", "DEFAULTED"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Cannot charge fee to loan in {loan.status_code} status")

    target_acc_id = payload.account_id or loan.disbursement_account_id
    if not target_acc_id:
        holder = cbs.query(AccountHolder).join(Account).filter(
            AccountHolder.client_id == loan.client_id,
            Account.account_type_code.in_(["CURRENT", "SAVINGS"]),
            Account.status_code.in_(["0", "ACTIVE"])
        ).first()
        if holder:
            target_acc_id = holder.account_id

    if not target_acc_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active client CASA account available to charge loan fee.")

    target_acc = cbs.query(Account).filter(Account.id == target_acc_id).first()
    if not target_acc or target_acc.status_code not in ("0", "ACTIVE"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Selected client account is not active.")

    bal = cbs.query(AccountBalance).filter(AccountBalance.account_id == target_acc_id).first()
    avail = Decimal(str(bal.available_balance or 0)) if bal else Decimal("0")
    if avail < payload.amount:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Insufficient funds in client account ({avail:,.2f} {loan.currency_code}) to pay fee of {payload.amount:,.2f} {loan.currency_code}"
        )

    # 1. Debit client account
    txn_in = TransactionCreate(
        institution_id=loan.institution_id,
        account_id=target_acc_id,
        transaction_type_code="LOAN_FEE",
        channel_code="SYSTEM",
        direction_code="DEBIT",
        amount=payload.amount,
        currency_code=loan.currency_code,
        narrative=f"Loan Fee - {loan.loan_number} ({payload.fee_name})",
        created_by=current_user_id,
        auto_post=True
    )
    fee_txn = create_transaction(cbs, txn_in)

    # 2. GL Journal Entry
    prod = get_loan_product(db, loan.loan_product_id)
    fee_gl_id = getattr(prod, "fee_income_gl_account_id", None)
    if not fee_gl_id:
        fee_coa = cbs.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == loan.institution_id,
            ChartOfAccount.code.in_(["4120", "4100", "4110"]),
            ChartOfAccount.is_postable == True,
            ChartOfAccount.is_active == True,
        ).order_by(ChartOfAccount.code.asc()).first()
        if fee_coa:
            fee_gl_id = fee_coa.id
        else:
            fee_coa = cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == loan.institution_id,
                ChartOfAccount.usage_type == "FEES_CHARGES",
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).first() or cbs.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == loan.institution_id,
                ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).first()
            if fee_coa:
                fee_gl_id = fee_coa.id

    deposit_gl_id = target_acc.gl_account_id
    if not deposit_gl_id:
        dep_coa = cbs.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == loan.institution_id,
            ChartOfAccount.code.in_(["2011", "2012", "2021", "2010"]),
            ChartOfAccount.is_postable == True,
            ChartOfAccount.is_active == True,
        ).order_by(ChartOfAccount.code.asc()).first()
        if dep_coa:
            deposit_gl_id = dep_coa.id

    je_num = f"JE-LF-{uuid.uuid4().hex[:8].upper()}"
    if fee_gl_id and deposit_gl_id:
        je = JournalEntry(
            institution_id=loan.institution_id,
            branch_id=loan.branch_id,
            entry_number=je_num,
            entry_date=date.today(),
            posted_at=datetime.utcnow(),
            status_code="POSTED",
            currency_code=loan.currency_code,
            description=f"Loan Fee Charged: {payload.fee_name} - {loan.loan_number}",
            created_by=current_user_id
        )
        cbs.add(je)
        cbs.flush()

        # Debit: Customer Deposits Liability GL (decreases customer deposit liability)
        cbs.add(JournalEntryLine(
            journal_entry_id=je.id,
            gl_account_id=deposit_gl_id,
            line_number=1,
            debit_amount=payload.amount,
            credit_amount=Decimal("0"),
            narrative=f"Customer Deposit Fee Debit - {loan.loan_number}"
        ))
        # Credit: Loan Fee Income GL (increases fee revenue)
        cbs.add(JournalEntryLine(
            journal_entry_id=je.id,
            gl_account_id=fee_gl_id,
            line_number=2,
            debit_amount=Decimal("0"),
            credit_amount=payload.amount,
            narrative=f"Loan Fee Income Credit - {loan.loan_number} ({payload.fee_name})"
        ))
        cbs.flush()
        _post_lines_to_general_ledger(cbs, je)

    # 3. Update loan
    loan.total_fees_paid = Decimal(str(loan.total_fees_paid or 0)) + payload.amount

    # Also update loan application fee status if exists
    if loan.loan_application_id:
        app = db.query(models.LoanApplication).filter(models.LoanApplication.id == loan.loan_application_id).first()
        if app:
            app_fee = Decimal(str(app.fee_amount or 0))
            if loan.total_fees_paid >= app_fee:
                app.fee_status = "COLLECTED"

    # Also update schedule lines fees_paid
    sched = db.query(models.LoanPaymentSchedule).filter(
        models.LoanPaymentSchedule.loan_id == loan.id,
        models.LoanPaymentSchedule.is_current == True
    ).first()
    if sched and sched.lines:
        rem_charge = payload.amount
        for line in sched.lines:
            line_unpaid = max(Decimal("0"), Decimal(str(line.fees_due or 0)) - Decimal(str(line.fees_paid or 0)))
            if line_unpaid > 0 and rem_charge > 0:
                paid_now = min(rem_charge, line_unpaid)
                line.fees_paid = Decimal(str(line.fees_paid or 0)) + paid_now
                rem_charge -= paid_now

    cbs.commit()
    db.commit()

    return schemas.LoanChargeFeeOut(
        loan_id=loan.id,
        amount=payload.amount,
        fee_name=payload.fee_name,
        transaction_id=fee_txn.id,
        journal_entry_number=je_num,
        charged_at=datetime.utcnow(),
        notes=payload.notes
    )


def calculate_loan_fee_metrics(db: Session, loan: models.Loan, cbs_db: Optional[Session] = None) -> dict:
    """
    Computes complete audit metrics for loan fees:
    - total_fees_due: Total gross loan fee assessed (from application, schedule, disbursements or loan paid)
    - total_fees_paid: Total fee payments collected (from loan, schedule, or transactions)
    - total_fees_waived: Total fees waived / conceded (from loan application or fee corrections)
    - outstanding_fees: Remaining fee balance to be collected or corrected
    """
    app = None
    if loan.loan_application_id:
        app = db.query(models.LoanApplication).filter(models.LoanApplication.id == loan.loan_application_id).first()

    # 1. Total fee assessed
    app_gross_fee = Decimal(str(app.fee_amount or 0)) if app else Decimal("0")
    disb_fee = Decimal("0")
    if loan.disbursements:
        disb_fee = sum(Decimal(str(d.fee_amount or 0)) for d in loan.disbursements)

    sched = db.query(models.LoanPaymentSchedule).filter(
        models.LoanPaymentSchedule.loan_id == loan.id,
        models.LoanPaymentSchedule.is_current == True
    ).first()
    sched_fee_due = Decimal("0")
    sched_fee_paid = Decimal("0")
    if sched and sched.lines:
        sched_fee_due = sum(Decimal(str(l.fees_due or 0)) for l in sched.lines)
        sched_fee_paid = sum(Decimal(str(l.fees_paid or 0)) for l in sched.lines)

    loan_paid = Decimal(str(loan.total_fees_paid or 0))
    total_paid = max(loan_paid, sched_fee_paid)

    # Total assessed:
    total_due = max(app_gross_fee, disb_fee, sched_fee_due, total_paid)

    # 2. Total fee waived / corrected
    total_waived = Decimal(str(app.fee_waiver_amount or 0)) if app else Decimal("0")
    from app.fees.models import FeeCorrection
    try:
        with _use_cbs_db(cbs_db) as cbs:
            corr_q = cbs.query(func.coalesce(func.sum(FeeCorrection.adjustment_amount), Decimal("0"))).filter(
                FeeCorrection.institution_id == loan.institution_id,
                FeeCorrection.status_code.in_(["POSTED", "APPROVED"]),
                FeeCorrection.correction_type_code.in_(["WAIVER_BEFORE_COLLECTION", "PARTIAL_ADJUSTMENT"])
            )
            if loan.loan_application_id:
                corr_q = corr_q.filter(FeeCorrection.loan_application_id == loan.loan_application_id)
            elif loan.loan_number:
                corr_q = corr_q.filter(FeeCorrection.reason_narrative.ilike(f"%{loan.loan_number}%"))
            w_val = corr_q.scalar() or Decimal("0")
            total_waived = max(total_waived, Decimal(str(w_val)))
    except Exception:
        pass

    # 3. Outstanding fee remaining
    if app and app.fee_status == "WAIVED":
        outstanding = Decimal("0")
    elif app and app.fee_status == "COLLECTED" and (total_due <= total_paid or sched_fee_due <= sched_fee_paid):
        outstanding = Decimal("0")
    elif total_due <= (total_paid + total_waived):
        outstanding = Decimal("0")
    else:
        outstanding = max(Decimal("0"), total_due - total_paid - total_waived)

    return {
        "total_fees_due": total_due,
        "total_fees_paid": total_paid,
        "total_fees_waived": total_waived,
        "outstanding_fees": outstanding
    }


def correct_loan_fee(
    db: Session,
    loan_id: uuid.UUID,
    payload: schemas.LoanFeeCorrectionCreate,
    current_user_id: Optional[uuid.UUID] = None,
    cbs_db: Optional[Session] = None,
) -> schemas.LoanFeeCorrectionOut:
    """
    Correct, adjust, concede, or waive loan fees for an active borrower.
    Supports WAIVER (concession before collection) and CHARGE (cash collection via CASA debit).
    Updates application fee status, schedule lines, posts FeeCorrection audit records,
    and returns updated remaining fees.
    """
    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).first()
    if not loan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan not found")

    with _use_cbs_db(cbs_db) as cbs:
        metrics = calculate_loan_fee_metrics(db, loan, cbs_db=cbs)
        curr_due = metrics["total_fees_due"]
        curr_rem = metrics["outstanding_fees"]

        corr_type = (payload.correction_type or "WAIVER").upper()
        amount = Decimal(str(payload.amount))

        from app.fees.models import FeeCorrection
        corr_num = f"FC-LN-{uuid.uuid4().hex[:8].upper()}"

        if corr_type in ("WAIVER", "CONCESSION", "PARTIAL_ADJUSTMENT"):
            waive_amt = min(amount, curr_rem) if curr_rem > Decimal("0") else amount

            # 1. Update loan application fee waiver if present
            if loan.loan_application_id:
                app = db.query(models.LoanApplication).filter(models.LoanApplication.id == loan.loan_application_id).first()
                if app:
                    app.fee_waiver_amount = Decimal(str(app.fee_waiver_amount or 0)) + waive_amt
                    net_rem = max(Decimal("0"), Decimal(str(app.fee_amount or 0)) - Decimal(str(app.fee_waiver_amount or 0)))
                    if net_rem == Decimal("0"):
                        app.fee_status = "WAIVED"
                    else:
                        app.fee_status = "PARTIALLY_ADJUSTED"

            # 2. Also reduce fees_due on current schedule lines if any remain unpaid
            sched = db.query(models.LoanPaymentSchedule).filter(
                models.LoanPaymentSchedule.loan_id == loan.id,
                models.LoanPaymentSchedule.is_current == True
            ).first()
            if sched and sched.lines:
                rem_to_waive = waive_amt
                for line in sched.lines:
                    line_unpaid = max(Decimal("0"), Decimal(str(line.fees_due or 0)) - Decimal(str(line.fees_paid or 0)))
                    if line_unpaid > 0 and rem_to_waive > 0:
                        deduct = min(rem_to_waive, line_unpaid)
                        line.fees_due = Decimal(str(line.fees_due or 0)) - deduct
                        rem_to_waive -= deduct

            # 3. Create posted FeeCorrection record for audit trail
            corr = FeeCorrection(
                institution_id=loan.institution_id,
                branch_id=loan.branch_id,
                correction_number=corr_num,
                account_id=payload.account_id or loan.disbursement_account_id,
                loan_application_id=loan.loan_application_id,
                correction_type_code="WAIVER_BEFORE_COLLECTION",
                original_fee_amount=curr_due,
                corrected_fee_amount=max(Decimal("0"), curr_due - waive_amt),
                adjustment_amount=waive_amt,
                currency_code=loan.currency_code,
                reason_code=payload.reason_code or "MANAGEMENT_APPROVAL",
                reason_narrative=payload.reason_narrative or f"Fee waiver concession granted on loan {loan.loan_number}",
                status_code="POSTED",
                maker_user_id=current_user_id or loan.created_by or uuid.uuid4(),
                posted_at=datetime.utcnow()
            )
            cbs.add(corr)
            cbs.commit()
            db.commit()

            new_metrics = calculate_loan_fee_metrics(db, loan, cbs_db=cbs)
            return schemas.LoanFeeCorrectionOut(
                loan_id=loan.id,
                correction_number=corr_num,
                correction_type="WAIVER",
                amount=waive_amt,
                total_fees_due=new_metrics["total_fees_due"],
                total_fees_paid=new_metrics["total_fees_paid"],
                remaining_fees_after=new_metrics["outstanding_fees"],
                fee_name=payload.fee_name or "Fee Concession",
                notes=payload.reason_narrative,
                processed_at=datetime.utcnow()
            )

        elif corr_type == "CHARGE":
            charge_payload = schemas.LoanChargeFeeCreate(
                amount=amount,
                fee_name=payload.fee_name or "Loan Fee Payment",
                fee_code="LOAN_FEE",
                account_id=payload.account_id,
                notes=payload.reason_narrative or f"Fee collected on loan {loan.loan_number}"
            )
            charge_out = charge_loan_fee(db, loan_id, charge_payload, current_user_id, cbs_db=cbs)
            new_metrics = calculate_loan_fee_metrics(db, loan, cbs_db=cbs)
            return schemas.LoanFeeCorrectionOut(
                loan_id=loan.id,
                correction_number=charge_out.journal_entry_number or corr_num,
                correction_type="CHARGE",
                amount=amount,
                total_fees_due=new_metrics["total_fees_due"],
                total_fees_paid=new_metrics["total_fees_paid"],
                remaining_fees_after=new_metrics["outstanding_fees"],
                fee_name=payload.fee_name or "Loan Fee Payment",
                notes=payload.reason_narrative,
                processed_at=datetime.utcnow()
            )

        else:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unsupported fee correction type: {corr_type}")


DAILY_ACCRUAL_METHODS = (
    "DAILY_INTEREST_ACCRUAL",
    "DAILY_ACCRUED_INTEREST",
    "DAILY_ACCRUAL",
    "SIMPLE_DAILY_INTEREST",
)


def _to_date(val) -> date:
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, str):
        return date.fromisoformat(val.split("T")[0])
    return val


def _sync_daily_accrued_schedule_lines(
    db: Session,
    loan: models.Loan,
    sched: models.LoanPaymentSchedule,
    as_of_date: Optional[date] = None,
) -> bool:
    """Sync installment interest_due for daily accrual loans: starts at 0.00 per installment and accrues daily."""
    if not loan or not sched or not sched.lines:
        return False
    method = (loan.interest_method_code or "").upper().strip()
    if method not in DAILY_ACCRUAL_METHODS:
        return False

    ref_date = _to_date(as_of_date or date.today())
    lines = sorted(sched.lines, key=lambda l: l.installment_number)

    annual_rate = Decimal(str(loan.interest_rate or 0))
    daily_factor = (annual_rate / Decimal("100")) / Decimal("365")
    changed = False

    for idx, line in enumerate(lines):
        if line.status_code == "PAID":
            continue

        int_paid = Decimal(str(line.interest_paid or 0))
        if line.installment_number == 1:
            raw_start = loan.disbursement_date or (_to_date(line.due_date) - timedelta(days=30))
        else:
            prev_line = lines[idx - 1] if idx > 0 else None
            raw_start = prev_line.due_date if prev_line else (_to_date(line.due_date) - timedelta(days=30))
        cycle_start = _to_date(raw_start)

        if ref_date <= cycle_start:
            target_interest = Decimal("0.0000")
        else:
            accrual_end = min(ref_date, _to_date(line.due_date))
            days_elapsed = max(0, (accrual_end - cycle_start).days)
            cycle_principal = sum(
                max(Decimal("0"), Decimal(str(l.principal_due or 0)) - Decimal(str(l.principal_paid or 0)))
                for l in lines
                if l.installment_number >= line.installment_number
            )
            daily_rate = (cycle_principal * daily_factor).quantize(Decimal("0.0001"))
            target_interest = (daily_rate * Decimal(str(days_elapsed))).quantize(Decimal("0.0001"))

        target_interest = max(target_interest, int_paid)

        if Decimal(str(line.interest_due or 0)).quantize(Decimal("0.0001")) != target_interest:
            line.interest_due = target_interest
            changed = True

    if changed:
        interest_remaining = sum(
            (
                max(Decimal("0"), Decimal(str(l.interest_due or 0)) - Decimal(str(l.interest_paid or 0)))
                for l in lines
            ),
            Decimal("0"),
        )
        penalty_remaining = sum(
            (
                max(Decimal("0"), Decimal(str(l.penalty_due or 0)) - Decimal(str(l.penalty_paid or 0)))
                for l in lines
            ),
            Decimal("0"),
        )
        loan.outstanding_interest = interest_remaining + penalty_remaining
        db.flush()

    return changed


def calculate_loan_accrual_summary(
    db: Session,
    loan: models.Loan,
    as_of_date: Optional[date] = None,
    cbs_db: Optional[Session] = None,
) -> Optional[schemas.LoanAccrualSummary]:
    """
    Computes daily linear interest accrual for the active monthly cycle.
    Daily interest increases progressively each day such that after 1 full month (on due date),
    the accumulated daily interest exactly matches the expected monthly scheduled interest.
    CRITICAL RULE: If a loan has not yet disbursed, it must NEVER start counting days or accruing interest!
    """
    try:
        # Undisbursed loans must NEVER start counting!
        if not loan.disbursement_date or loan.status_code not in ("ACTIVE", "DELINQUENT", "DEFAULTED"):
            return None

        sched = db.query(models.LoanPaymentSchedule).filter(
            models.LoanPaymentSchedule.loan_id == loan.id,
            models.LoanPaymentSchedule.is_current == True
        ).first()
        if not sched or not sched.lines:
            return None

        today = as_of_date or date.today()
        if isinstance(today, datetime):
            today = today.date()

        lines = sorted(sched.lines, key=lambda l: l.installment_number)
        if not lines:
            return None

        # Find the current unpaid installment line
        active_line = next((l for l in lines if l.status_code != "PAID"), lines[-1])
        inst_num = active_line.installment_number

        if inst_num == 1:
            cycle_start = loan.disbursement_date or (active_line.due_date - timedelta(days=30))
        else:
            prev_line = next((l for l in lines if l.installment_number == inst_num - 1), None)
            cycle_start = prev_line.due_date if prev_line else (active_line.due_date - timedelta(days=30))

        cycle_due = active_line.due_date
        if isinstance(cycle_start, datetime):
            cycle_start = cycle_start.date()
        elif isinstance(cycle_start, str):
            cycle_start = date.fromisoformat(cycle_start.split("T")[0])

        if isinstance(cycle_due, datetime):
            cycle_due = cycle_due.date()
        elif isinstance(cycle_due, str):
            cycle_due = date.fromisoformat(cycle_due.split("T")[0])

        days_in_cycle = max(1, (cycle_due - cycle_start).days)
        raw_elapsed = (today - cycle_start).days

        is_daily_method = (loan.interest_method_code or "").upper().strip() in (
            "DAILY_INTEREST_ACCRUAL", "DAILY_ACCRUED_INTEREST", "DAILY_ACCRUAL", "SIMPLE_DAILY_INTEREST",
            "DEGRESSIVE_VARIABLE_DAILY_ACCRUAL", "DEGRESSIVE_DAILY_ACCRUAL", "DEGRESSIVE_VARIABLE_DAILY"
        )

        if is_daily_method:
            cycle_principal = Decimal(str(loan.outstanding_principal or 0))
            if cycle_principal <= 0:
                cycle_principal = sum(
                    max(Decimal("0"), Decimal(str(l.principal_due or 0)) - Decimal(str(l.principal_paid or 0)))
                    for l in lines
                    if l.installment_number >= active_line.installment_number
                )
            annual_rate = Decimal(str(loan.interest_rate or 0))
            daily_rate = (cycle_principal * (annual_rate / Decimal("100")) / Decimal("365")).quantize(Decimal("0.0001"))
            expected_interest = (daily_rate * Decimal(str(days_in_cycle))).quantize(Decimal("0.0001"))
            days_elapsed = max(0, min(raw_elapsed, days_in_cycle))
            accrued_interest_to_date = (daily_rate * Decimal(str(days_elapsed))).quantize(Decimal("0.0001"))
        else:
            expected_interest = Decimal(str(active_line.interest_due or 0))
            daily_rate = (expected_interest / Decimal(str(days_in_cycle))).quantize(Decimal("0.0001"))
            days_elapsed = max(0, min(raw_elapsed, days_in_cycle))
            if raw_elapsed >= days_in_cycle:
                accrued_interest_to_date = expected_interest
            else:
                accrued_interest_to_date = (daily_rate * Decimal(str(days_elapsed))).quantize(Decimal("0.0001"))
                accrued_interest_to_date = min(accrued_interest_to_date, expected_interest)

        int_already_paid = Decimal(str(active_line.interest_paid or 0))
        accrued_payable_today = max(Decimal("0"), accrued_interest_to_date - int_already_paid)

        princ_due = Decimal(str(active_line.principal_due or 0))
        princ_already_paid = Decimal(str(active_line.principal_paid or 0))
        princ_payable_today = max(Decimal("0"), princ_due - princ_already_paid)

        fee_due_line = Decimal(str(active_line.fees_due or 0))
        fee_paid_line = Decimal(str(active_line.fees_paid or 0))
        fee_payable_today = max(Decimal("0"), fee_due_line - fee_paid_line)

        # Get loan fee metrics
        fee_metrics = calculate_loan_fee_metrics(db, loan, cbs_db=cbs_db)
        outstanding_fee = fee_metrics["outstanding_fees"]

        total_payable_today = (accrued_payable_today + princ_payable_today + fee_payable_today).quantize(Decimal("0.0001"))

        return schemas.LoanAccrualSummary(
            current_cycle_installment=inst_num,
            cycle_start_date=cycle_start,
            cycle_due_date=cycle_due,
            days_in_cycle=days_in_cycle,
            days_elapsed=days_elapsed,
            expected_monthly_interest=expected_interest,
            daily_accrual_rate=daily_rate,
            accrued_interest_to_date=accrued_interest_to_date,
            interest_already_paid=int_already_paid,
            accrued_interest_payable_today=accrued_payable_today,
            principal_due=princ_due,
            principal_already_paid=princ_already_paid,
            principal_payable_today=princ_payable_today,
            fees_due=fee_due_line,
            fees_already_paid=fee_paid_line,
            fees_payable_today=fee_payable_today,
            outstanding_fees=outstanding_fee,
            total_payable_today=total_payable_today
        )
    except Exception:
        return None


def get_loan(db: Session, loan_id: uuid.UUID, cbs_db: Optional[Session] = None) -> models.Loan:
    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).first()
    if not loan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan not found")

    # Refresh the response value without waiting for the next EOD run.
    _refresh_loan_days_past_due(db, [loan], cbs_db=cbs_db)

    reopened = False
    with _use_cbs_db(cbs_db) as cbs:
        try:
            loan.accrual_summary = calculate_loan_accrual_summary(db, loan, cbs_db=cbs)
        except Exception:
            loan.accrual_summary = None

        try:
            fee_metrics = calculate_loan_fee_metrics(db, loan, cbs_db=cbs)
            loan.total_fees_due = fee_metrics["total_fees_due"]
            loan.total_fees_paid = fee_metrics["total_fees_paid"]
            loan.outstanding_fees = fee_metrics["outstanding_fees"]
            outstanding_fees = fee_metrics["outstanding_fees"]
        except Exception:
            loan.total_fees_due = Decimal("0")
            loan.outstanding_fees = Decimal("0")
            outstanding_fees = None

        reopened = _reopen_closed_loan_with_balance(loan, outstanding_fees)
        if reopened:
            _refresh_loan_days_past_due(db, [loan], cbs_db=cbs)
            if loan.days_past_due > 0:
                loan.status_code = "OVERDUE"

    if reopened:
        db.commit()

    return loan


def list_loans(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    client_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    skip: int = 0,
    limit: int = 100,
    cbs_db: Optional[Session] = None,
) -> List[models.Loan]:
    query = db.query(models.Loan)
    if institution_id:
        query = query.filter(models.Loan.institution_id == institution_id)
    if client_id:
        query = query.filter(models.Loan.client_id == client_id)
    if status_code:
        query = query.filter(models.Loan.status_code == status_code)
    loans = query.order_by(models.Loan.created_at.desc()).offset(skip).limit(limit).all()
    reopened_loans = []
    with _use_cbs_db(cbs_db) as cbs:
        _refresh_loan_days_past_due(db, loans, cbs_db=cbs)
        for l in loans:
            # Keep undisbursed and terminal loans at zero.
            if not l.disbursement_date or (l.status_code or "").upper() in {"CLOSED", "WRITTEN_OFF", "CANCELLED"}:
                l.days_past_due = 0

            try:
                l.accrual_summary = calculate_loan_accrual_summary(db, l, cbs_db=cbs)
            except Exception:
                l.accrual_summary = None

            try:
                fee_metrics = calculate_loan_fee_metrics(db, l, cbs_db=cbs)
                l.total_fees_due = fee_metrics["total_fees_due"]
                l.total_fees_paid = fee_metrics["total_fees_paid"]
                l.outstanding_fees = fee_metrics["outstanding_fees"]
                reopened = _reopen_closed_loan_with_balance(
                    l, fee_metrics["outstanding_fees"]
                )
            except Exception:
                l.total_fees_due = Decimal("0")
                l.outstanding_fees = Decimal("0")
                reopened = _reopen_closed_loan_with_balance(l, None)
            if reopened:
                reopened_loans.append(l)

        if reopened_loans:
            _refresh_loan_days_past_due(db, reopened_loans, cbs_db=cbs)
            for loan in reopened_loans:
                if loan.days_past_due > 0:
                    loan.status_code = "OVERDUE"

    if reopened_loans:
        db.commit()
        if status_code:
            loans = [loan for loan in loans if loan.status_code == status_code]
    return loans


def _attach_installment_payment_details(
    db: Session,
    schedule: models.LoanPaymentSchedule,
    cbs_db: Optional[Session],
) -> None:
    lines = list(schedule.lines or [])
    line_ids = [line.id for line in lines]
    for line in lines:
        setattr(line, "payments", [])
    if not line_ids:
        return

    allocations = db.query(models.LoanRepaymentAllocation).filter(
        models.LoanRepaymentAllocation.loan_schedule_line_id.in_(line_ids)
    ).order_by(
        models.LoanRepaymentAllocation.created_at,
        models.LoanRepaymentAllocation.id,
    ).all()
    repayment_ids = list({allocation.loan_repayment_id for allocation in allocations})
    if not repayment_ids:
        return

    repayments = db.query(models.LoanRepayment).filter(
        models.LoanRepayment.id.in_(repayment_ids)
    ).all()
    repayments_by_id = {repayment.id: repayment for repayment in repayments}
    links = db.query(models.LoanRepaymentTransactionLink).filter(
        models.LoanRepaymentTransactionLink.repayment_id.in_(repayment_ids)
    ).all()
    links_by_repayment = {link.repayment_id: link for link in links}

    transaction_ids = {
        transaction_id
        for link in links
        for transaction_id in (
            link.source_debit_transaction_id,
            link.loan_credit_transaction_id,
        )
        if transaction_id is not None
    }
    transactions_by_id = {}
    if transaction_ids:
        with _use_cbs_db(cbs_db) as cbs:
            transactions = cbs.query(Transaction).filter(
                Transaction.id.in_(list(transaction_ids))
            ).all()
        transactions_by_id = {transaction.id: transaction for transaction in transactions}

    payments_by_line = {}
    for allocation in allocations:
        line_payments = payments_by_line.setdefault(allocation.loan_schedule_line_id, {})
        components = line_payments.setdefault(allocation.loan_repayment_id, {
            "principal_paid": Decimal("0"),
            "interest_paid": Decimal("0"),
            "fees_paid": Decimal("0"),
            "penalty_paid": Decimal("0"),
        })
        for field in components:
            components[field] += Decimal(str(getattr(allocation, field) or 0))

    for line in lines:
        payments = []
        for repayment_id, components in payments_by_line.get(line.id, {}).items():
            repayment = repayments_by_id[repayment_id]
            link = links_by_repayment.get(repayment_id)
            source_transaction = (
                transactions_by_id.get(link.source_debit_transaction_id)
                if link and link.source_debit_transaction_id else None
            )
            loan_transaction = (
                transactions_by_id.get(link.loan_credit_transaction_id)
                if link and link.loan_credit_transaction_id else None
            )
            payments.append({
                "repayment_id": repayment.id,
                "payment_amount": repayment.amount,
                "applied_amount": sum(components.values(), Decimal("0")),
                "currency_code": repayment.currency_code,
                "paid_at": repayment.paid_at,
                "value_date": repayment.value_date,
                "channel_code": repayment.channel_code,
                "notes": repayment.notes,
                **components,
                "source_debit_transaction_id": link.source_debit_transaction_id if link else None,
                "source_debit_reference": source_transaction.external_reference if source_transaction else None,
                "source_debit_status": source_transaction.status_code if source_transaction else None,
                "loan_credit_transaction_id": link.loan_credit_transaction_id if link else None,
                "loan_credit_reference": loan_transaction.external_reference if loan_transaction else None,
                "loan_credit_status": loan_transaction.status_code if loan_transaction else None,
            })
        setattr(line, "payments", payments)


def get_loan_schedule(db: Session, loan_id: uuid.UUID, cbs_db: Optional[Session] = None) -> models.LoanPaymentSchedule:
    sched = db.query(models.LoanPaymentSchedule).filter(
        models.LoanPaymentSchedule.loan_id == loan_id,
        models.LoanPaymentSchedule.is_current == True
    ).first()
    if not sched:
        loan = db.query(models.Loan).filter(models.Loan.id == loan_id).first()
        if not loan:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan not found")
        sched = generate_amortization_schedule(
            db,
            loan_id=loan.id,
            principal=loan.principal_amount,
            annual_rate=loan.interest_rate,
            term_months=loan.term_months,
            start_date=loan.disbursement_date or date.today(),
            interest_method=loan.interest_method_code,
            repayment_frequency=loan.repayment_frequency_code
        )
        db.commit()
        db.refresh(sched)

    # Guarantee strict ascending installment ordering and calculate fee & penalty metrics per line
    total_f_due = Decimal("0")
    total_f_paid = Decimal("0")
    total_f_rem = Decimal("0")

    total_p_due = Decimal("0")
    total_p_paid = Decimal("0")
    total_p_rem = Decimal("0")

    # Check accrued penalties on the loan from EOD accruals
    from app.eod.models import LoanPenaltyAccrual
    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).first()
    today_date = date.today()
    with _use_cbs_db(cbs_db) as cbs:
        accrued_penalty_total = (
            cbs.query(func.coalesce(func.sum(LoanPenaltyAccrual.accrued_amount), Decimal("0")))
            .filter(
                LoanPenaltyAccrual.loan_id == loan_id,
                LoanPenaltyAccrual.status_code.in_(["ACCRUED", "POSTED"])
            )
            .scalar() or Decimal("0")
        )

        # Determine reference business date
        if loan and loan.institution_id:
            from app.system.models import BusinessDate
            bd_rec = cbs.query(BusinessDate).filter(
                BusinessDate.institution_id == loan.institution_id,
                BusinessDate.branch_id.is_(None)
            ).first()
            if bd_rec and bd_rec.current_date:
                today_date = bd_rec.current_date

    if sched.lines:
        sched.lines.sort(key=lambda line: line.installment_number)
        if loan and _sync_daily_accrued_schedule_lines(db, loan, sched, today_date):
            db.commit()
        allocated_accrued_penalty = accrued_penalty_total
        for line in sched.lines:
            f_due = Decimal(str(line.fees_due or 0))
            f_paid = Decimal(str(line.fees_paid or 0))
            f_rem = max(Decimal("0"), f_due - f_paid)
            setattr(line, "fees_remaining", f_rem)
            total_f_due += f_due
            total_f_paid += f_paid
            total_f_rem += f_rem

            # Calculate installment Days Past Due
            line_dpd = int(line.days_past_due or 0)
            if line.status_code == "PAID" or not line.due_date or line.due_date >= today_date:
                line_dpd = 0
            else:
                line_dpd = max(line_dpd, (today_date - line.due_date).days)
                if line.status_code in ("PENDING", "0"):
                    line.status_code = "OVERDUE"
            setattr(line, "days_past_due", line_dpd)

            p_due = Decimal(str(line.penalty_due or 0))
            is_overdue_installment = _is_penalty_eligible_installment(
                line,
                today_date,
            )

            if not is_overdue_installment and line.status_code != "PAID":
                # Future or non-overdue installments must NEVER inherit overdue penalties
                p_due = Decimal("0")
                line.penalty_due = Decimal("0")
            elif is_overdue_installment:
                p_due, allocated_accrued_penalty = _consume_accrued_penalty(
                    p_due,
                    allocated_accrued_penalty,
                )

                prod = getattr(loan, "product", None) or getattr(loan, "loan_product", None) or (get_loan_product(db, loan.loan_product_id) if getattr(loan, "loan_product_id", None) else None)
                if p_due <= 0 and line_dpd > 0 and prod and getattr(prod, "penalty_rate", None):
                    pen_rate = Decimal(str(prod.penalty_rate))
                    outstanding_princ = Decimal(str(line.principal_due - (line.principal_paid or Decimal("0"))))
                    if outstanding_princ > 0 and pen_rate > 0:
                        daily_p = (outstanding_princ * pen_rate / Decimal("100") / Decimal("365"))
                        p_due = (daily_p * Decimal(str(line_dpd))).quantize(Decimal("0.0001"))

            p_paid = Decimal(str(line.penalty_paid or 0))
            p_rem = max(Decimal("0"), p_due - p_paid)
            setattr(line, "penalty_due", p_due)
            setattr(line, "penalty_paid", p_paid)
            setattr(line, "penalty_remaining", p_rem)
            total_p_due += p_due
            total_p_paid += p_paid
            total_p_rem += p_rem

    if loan:
        sched.accrual_summary = calculate_loan_accrual_summary(db, loan)
        fee_metrics = calculate_loan_fee_metrics(db, loan)
        sched.total_fees_due = max(total_f_due, fee_metrics["total_fees_due"])
        sched.total_fees_paid = max(total_f_paid, fee_metrics["total_fees_paid"])
        sched.total_fees_remaining = fee_metrics["outstanding_fees"]

        sched.total_penalty_due = max(total_p_due, accrued_penalty_total)
        loan_pen_paid = Decimal(str(loan.total_penalty_paid or 0))
        sched.total_penalty_paid = max(total_p_paid, loan_pen_paid)
        sched.total_penalty_remaining = max(Decimal("0"), sched.total_penalty_due - sched.total_penalty_paid)
    else:
        sched.total_fees_due = total_f_due
        sched.total_fees_paid = total_f_paid
        sched.total_fees_remaining = total_f_rem
        sched.total_penalty_due = total_p_due
        sched.total_penalty_paid = total_p_paid
        sched.total_penalty_remaining = total_p_rem

    _attach_installment_payment_details(db, sched, cbs_db)
    return sched


def regenerate_loan_schedule(
    db: Session,
    loan_id: uuid.UUID,
    new_rate: Optional[Decimal] = None,
    new_method: Optional[str] = None,
    cbs_db: Optional[Session] = None,
) -> models.LoanPaymentSchedule:
    """Regenerate the active payment amortization schedule for a loan, optionally updating its interest rate or interest method."""
    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).first()
    if not loan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan not found")

    if new_rate is not None and new_rate > 0:
        loan.interest_rate = new_rate

    if new_method:
        loan.interest_method_code = new_method.strip().upper()

    sched = generate_amortization_schedule(
        db,
        loan_id=loan.id,
        principal=loan.principal_amount,
        annual_rate=loan.interest_rate,
        term_months=loan.term_months,
        start_date=loan.disbursement_date or date.today(),
        interest_method=loan.interest_method_code,
        repayment_frequency=loan.repayment_frequency_code
    )

    as_of_date = date.today()
    with _use_cbs_db(cbs_db) as cbs:
        from app.system.models import BusinessDate

        business_date = cbs.query(BusinessDate).filter(
            BusinessDate.institution_id == loan.institution_id,
            BusinessDate.branch_id.is_(None),
        ).first()
        if business_date and business_date.current_date:
            as_of_date = business_date.current_date

    if sched.lines:
        sched.lines.sort(key=lambda line: line.installment_number)
        _sync_daily_accrued_schedule_lines(db, loan, sched, as_of_date=as_of_date)

    sched.accrual_summary = calculate_loan_accrual_summary(
        db, loan, as_of_date=as_of_date, cbs_db=cbs_db
    )
    db.commit()
    db.refresh(sched)

    if sched.lines:
        sched.lines.sort(key=lambda line: line.installment_number)

    return sched


# ==================== COLLATERAL SETTINGS & PREFERENCES SERVICES ====================

DEFAULT_COLLATERAL_SETTINGS = [
    {
        "collateral_type_code": "IMA1",
        "collateral_name": "Commercial Properties / Real Estate",
        "category": "REAL_ESTATE",
        "standard_haircut_percentage": Decimal("20.00"),
        "max_ltv_percentage": Decimal("80.00"),
        "valuation_validity_months": 24,
        "revaluation_frequency_months": 24,
        "requires_insurance": True,
        "requires_lien_registration": True,
        "is_depreciable": False,
        "annual_depreciation_rate": Decimal("0.00"),
        "description": "Commercial buildings, office towers, and industrial warehouses with registered land titles."
    },
    {
        "collateral_type_code": "IMA2",
        "collateral_name": "Residential Properties / Land Title",
        "category": "REAL_ESTATE",
        "standard_haircut_percentage": Decimal("25.00"),
        "max_ltv_percentage": Decimal("75.00"),
        "valuation_validity_months": 24,
        "revaluation_frequency_months": 24,
        "requires_insurance": True,
        "requires_lien_registration": True,
        "is_depreciable": False,
        "annual_depreciation_rate": Decimal("0.00"),
        "description": "Residential villas, apartments, and urban housing with registered land title deeds (UPI)."
    },
    {
        "collateral_type_code": "IMA3",
        "collateral_name": "Bare Land / Undeveloped Plots",
        "category": "REAL_ESTATE",
        "standard_haircut_percentage": Decimal("30.00"),
        "max_ltv_percentage": Decimal("70.00"),
        "valuation_validity_months": 36,
        "revaluation_frequency_months": 36,
        "requires_insurance": False,
        "requires_lien_registration": True,
        "is_depreciable": False,
        "annual_depreciation_rate": Decimal("0.00"),
        "description": "Unimproved freehold or leasehold land plots."
    },
    {
        "collateral_type_code": "MA1",
        "collateral_name": "Automobiles / Motor Vehicles",
        "category": "VEHICLE",
        "standard_haircut_percentage": Decimal("35.00"),
        "max_ltv_percentage": Decimal("65.00"),
        "valuation_validity_months": 12,
        "revaluation_frequency_months": 12,
        "requires_insurance": True,
        "requires_lien_registration": True,
        "is_depreciable": True,
        "annual_depreciation_rate": Decimal("15.00"),
        "description": "Cars, trucks, buses, and commercial transport vehicles with yellow cards and logbooks."
    },
    {
        "collateral_type_code": "MA3",
        "collateral_name": "Plant, Machinery & Heavy Equipment",
        "category": "EQUIPMENT",
        "standard_haircut_percentage": Decimal("40.00"),
        "max_ltv_percentage": Decimal("60.00"),
        "valuation_validity_months": 12,
        "revaluation_frequency_months": 12,
        "requires_insurance": True,
        "requires_lien_registration": True,
        "is_depreciable": True,
        "annual_depreciation_rate": Decimal("20.00"),
        "description": "Industrial production machinery, tractors, medical gear, and heavy plant equipment."
    },
    {
        "collateral_type_code": "CA1",
        "collateral_name": "Cash & Cash Equivalents",
        "category": "CASH",
        "standard_haircut_percentage": Decimal("0.00"),
        "max_ltv_percentage": Decimal("100.00"),
        "valuation_validity_months": 60,
        "revaluation_frequency_months": 60,
        "requires_insurance": False,
        "requires_lien_registration": False,
        "is_depreciable": False,
        "annual_depreciation_rate": Decimal("0.00"),
        "description": "Cash deposits pledged as security."
    },
    {
        "collateral_type_code": "CA2",
        "collateral_name": "Lien on Bank Deposit Account",
        "category": "CASH",
        "standard_haircut_percentage": Decimal("0.00"),
        "max_ltv_percentage": Decimal("95.00"),
        "valuation_validity_months": 60,
        "revaluation_frequency_months": 60,
        "requires_insurance": False,
        "requires_lien_registration": True,
        "is_depreciable": False,
        "annual_depreciation_rate": Decimal("0.00"),
        "description": "Formal freeze or pledge on Savings / Fixed Term Deposit account."
    },
    {
        "collateral_type_code": "FG1",
        "collateral_name": "Treasury Bills & Government Bonds",
        "category": "FINANCIAL_SECURITIES",
        "standard_haircut_percentage": Decimal("5.00"),
        "max_ltv_percentage": Decimal("90.00"),
        "valuation_validity_months": 12,
        "revaluation_frequency_months": 12,
        "requires_insurance": False,
        "requires_lien_registration": True,
        "is_depreciable": False,
        "annual_depreciation_rate": Decimal("0.00"),
        "description": "Sovereign treasury bills and Central Bank securities."
    },
    {
        "collateral_type_code": "FG7",
        "collateral_name": "Quoted Shares & Equities",
        "category": "FINANCIAL_SECURITIES",
        "standard_haircut_percentage": Decimal("30.00"),
        "max_ltv_percentage": Decimal("70.00"),
        "valuation_validity_months": 6,
        "revaluation_frequency_months": 6,
        "requires_insurance": False,
        "requires_lien_registration": True,
        "is_depreciable": False,
        "annual_depreciation_rate": Decimal("0.00"),
        "description": "Publicly traded securities listed on licensed stock exchange (RSE)."
    },
    {
        "collateral_type_code": "FG11",
        "collateral_name": "Sovereign / Government Guarantee",
        "category": "GUARANTEE",
        "standard_haircut_percentage": Decimal("0.00"),
        "max_ltv_percentage": Decimal("100.00"),
        "valuation_validity_months": 60,
        "revaluation_frequency_months": 60,
        "requires_insurance": False,
        "requires_lien_registration": False,
        "is_depreciable": False,
        "annual_depreciation_rate": Decimal("0.00"),
        "description": "Direct unconditional guarantee from Ministry of Finance or Sovereign authority."
    },
    {
        "collateral_type_code": "OA6",
        "collateral_name": "Other Tangible Collateral Assets",
        "category": "OTHER",
        "standard_haircut_percentage": Decimal("50.00"),
        "max_ltv_percentage": Decimal("50.00"),
        "valuation_validity_months": 12,
        "revaluation_frequency_months": 12,
        "requires_insurance": False,
        "requires_lien_registration": True,
        "is_depreciable": True,
        "annual_depreciation_rate": Decimal("10.00"),
        "description": "Miscellaneous tangible pledges and general debentures."
    },
]


def seed_default_collateral_settings(db: Session, institution_id: uuid.UUID) -> List[models.CollateralTypeSetting]:
    """Provisions standard collateral categories, haircut rates, and LTV rules for an institution."""
    created = []
    for item in DEFAULT_COLLATERAL_SETTINGS:
        existing = db.query(models.CollateralTypeSetting).filter(
            models.CollateralTypeSetting.institution_id == institution_id,
            models.CollateralTypeSetting.collateral_type_code == item["collateral_type_code"]
        ).first()
        if not existing:
            setting = models.CollateralTypeSetting(
                id=uuid.uuid4(),
                institution_id=institution_id,
                **item
            )
            db.add(setting)
            created.append(setting)
    db.commit()
    return created


def list_collateral_type_settings(db: Session, institution_id: uuid.UUID) -> List[models.CollateralTypeSetting]:
    settings = db.query(models.CollateralTypeSetting).filter(
        models.CollateralTypeSetting.institution_id == institution_id
    ).order_by(models.CollateralTypeSetting.category.asc(), models.CollateralTypeSetting.collateral_name.asc()).all()

    if not settings:
        seed_default_collateral_settings(db, institution_id)
        settings = db.query(models.CollateralTypeSetting).filter(
            models.CollateralTypeSetting.institution_id == institution_id
        ).order_by(models.CollateralTypeSetting.category.asc(), models.CollateralTypeSetting.collateral_name.asc()).all()

    return settings


def update_collateral_type_setting(
    db: Session,
    setting_id: uuid.UUID,
    payload: schemas.CollateralTypeSettingUpdate
) -> models.CollateralTypeSetting:
    setting = db.query(models.CollateralTypeSetting).filter(models.CollateralTypeSetting.id == setting_id).first()
    if not setting:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collateral type setting not found")

    update_data = payload.model_dump(exclude_unset=True)
    if "haircut_percentage" in update_data and "standard_haircut_percentage" not in update_data:
        update_data["standard_haircut_percentage"] = update_data.pop("haircut_percentage")
    if "is_insurance_mandatory" in update_data and "requires_insurance" not in update_data:
        update_data["requires_insurance"] = update_data.pop("is_insurance_mandatory")
    if "is_lien_mandatory" in update_data and "requires_lien_registration" not in update_data:
        update_data["requires_lien_registration"] = update_data.pop("is_lien_mandatory")
    if "depreciation_rate_annual" in update_data and "annual_depreciation_rate" not in update_data:
        update_data["annual_depreciation_rate"] = update_data.pop("depreciation_rate_annual")

    for field, val in update_data.items():
        if hasattr(setting, field):
            setattr(setting, field, val)

    setting.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(setting)
    return setting


def create_collateral_type_setting(
    db: Session,
    payload: schemas.CollateralTypeSettingCreate
) -> models.CollateralTypeSetting:
    existing = db.query(models.CollateralTypeSetting).filter(
        models.CollateralTypeSetting.institution_id == payload.institution_id,
        models.CollateralTypeSetting.collateral_type_code == payload.collateral_type_code.strip().upper()
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Collateral type setting '{payload.collateral_type_code}' already exists for this institution"
        )

    setting = models.CollateralTypeSetting(
        id=uuid.uuid4(),
        **payload.model_dump()
    )
    setting.collateral_type_code = setting.collateral_type_code.strip().upper()
    db.add(setting)
    db.commit()
    db.refresh(setting)
    return setting


# ==================== COLLATERAL REGISTRY SERVICES ====================

def generate_collateral_code(db: Session, institution_id: uuid.UUID) -> str:
    year = date.today().year
    prefix = f"COL-{year}-"
    count = db.query(func.count(models.LoanCollateral.id)).filter(
        models.LoanCollateral.institution_id == institution_id,
        models.LoanCollateral.collateral_code.ilike(f"{prefix}%")
    ).scalar() or 0
    return f"{prefix}{count + 1:04d}"


def create_collateral(
    db: Session,
    payload: schemas.LoanCollateralCreate,
    current_user_id: Optional[uuid.UUID] = None,
    cbs_db: Optional[Session] = None,
) -> models.LoanCollateral:
    inst_id = payload.institution_id
    if not inst_id and payload.loan_id:
        loan = db.query(models.Loan).filter(models.Loan.id == payload.loan_id).first()
        if loan:
            inst_id = loan.institution_id
            if not payload.client_id:
                payload.client_id = loan.client_id
    elif not inst_id and payload.loan_application_id:
        app = db.query(models.LoanApplication).filter(models.LoanApplication.id == payload.loan_application_id).first()
        if app:
            inst_id = app.institution_id
            if not payload.client_id:
                payload.client_id = app.client_id

    if not inst_id:
        from app.institution.models import Institution
        with _use_cbs_db(cbs_db) as cbs:
            inst = cbs.query(Institution).first()
            inst_id = inst.id if inst else None

    if not inst_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Institution ID could not be determined")

    haircut = payload.haircut_percentage
    col_setting = db.query(models.CollateralTypeSetting).filter(
        models.CollateralTypeSetting.institution_id == inst_id,
        models.CollateralTypeSetting.collateral_type_code == payload.collateral_type_code.strip().upper()
    ).first()

    if haircut is None:
        haircut = col_setting.standard_haircut_percentage if col_setting else Decimal("20.00")

    market_val = payload.market_value or payload.estimated_value or Decimal("0")
    haircut_dec = Decimal(str(haircut))
    forced_sale_val = (market_val * (Decimal("1") - (haircut_dec / Decimal("100")))).quantize(Decimal("0.0001"))
    net_appraised_val = forced_sale_val

    val_date = payload.valuation_date or date.today()
    val_expiry = payload.valuation_expiry_date
    if not val_expiry and val_date:
        validity_months = col_setting.valuation_validity_months if col_setting else 24
        val_expiry = _add_months(val_date, validity_months)

    col_code = generate_collateral_code(db, inst_id)

    collateral = models.LoanCollateral(
        id=uuid.uuid4(),
        institution_id=inst_id,
        client_id=payload.client_id,
        loan_id=payload.loan_id,
        loan_application_id=payload.loan_application_id,
        collateral_code=col_code,
        collateral_type_code=payload.collateral_type_code.strip().upper(),
        description=payload.description,
        owner_name=payload.owner_name,
        owner_national_id=payload.owner_national_id,
        title_deed_or_serial_number=payload.title_deed_or_serial_number,
        location_address=payload.location_address,
        market_value=market_val,
        estimated_value=market_val,
        haircut_percentage=haircut_dec,
        forced_sale_value=forced_sale_val,
        net_appraised_value=net_appraised_val,
        valuer_name=payload.valuer_name,
        valuer_license_number=payload.valuer_license_number,
        valuation_date=val_date,
        valuation_expiry_date=val_expiry,
        insurance_required=payload.insurance_required or (col_setting.requires_insurance if col_setting else False),
        insurance_company=payload.insurance_company,
        insurance_policy_number=payload.insurance_policy_number,
        insured_amount=payload.insured_amount or Decimal("0"),
        insurance_expiry_date=payload.insurance_expiry_date,
        is_insured=payload.is_insured or bool(payload.insurance_policy_number),
        lien_registered=payload.lien_registered or bool(payload.lien_reference_number),
        lien_reference_number=payload.lien_reference_number,
        lien_registration_date=payload.lien_registration_date,
        status_code=payload.status_code or "PLEDGED",
        notes=payload.notes,
        created_by=current_user_id
    )
    db.add(collateral)
    db.flush()

    val_entry = models.CollateralValuation(
        id=uuid.uuid4(),
        collateral_id=collateral.id,
        institution_id=inst_id,
        valuation_date=val_date,
        market_value=market_val,
        haircut_percentage=haircut_dec,
        forced_sale_value=forced_sale_val,
        net_value=net_appraised_val,
        valuer_name=payload.valuer_name,
        valuation_type="INITIAL",
        notes=payload.notes or "Initial appraisal upon loan registration",
        created_by=current_user_id
    )
    db.add(val_entry)

    db.commit()
    db.refresh(collateral)
    return collateral


def list_collaterals(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    client_id: Optional[uuid.UUID] = None,
    loan_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    skip: int = 0,
    limit: int = 100,
    cbs_db: Optional[Session] = None,
) -> List[schemas.LoanCollateralOut]:
    query = db.query(models.LoanCollateral)
    if institution_id:
        query = query.filter(models.LoanCollateral.institution_id == institution_id)
    if client_id:
        query = query.filter(models.LoanCollateral.client_id == client_id)
    if loan_id:
        query = query.filter(models.LoanCollateral.loan_id == loan_id)
    if status_code and status_code.upper() != "ALL":
        query = query.filter(models.LoanCollateral.status_code == status_code.upper())

    rows = query.order_by(models.LoanCollateral.created_at.desc()).offset(skip).limit(limit).all()

    clients_map = {}
    client_ids = {c.client_id for c in rows if c.client_id}
    if client_ids:
        from app.client.models import Client
        with _use_cbs_db(cbs_db) as cbs:
            for cl in cbs.query(Client).filter(Client.id.in_(client_ids)).all():
                clients_map[cl.id] = cl

    result = []
    for c in rows:
        c_dict = {
            "id": c.id,
            "institution_id": c.institution_id,
            "client_id": c.client_id,
            "loan_id": c.loan_id,
            "loan_application_id": c.loan_application_id,
            "collateral_code": c.collateral_code or f"COL-{str(c.id)[:8]}",
            "collateral_type_code": c.collateral_type_code,
            "collateral_type_domain": c.collateral_type_domain,
            "description": c.description,
            "owner_name": c.owner_name,
            "owner_national_id": c.owner_national_id,
            "title_deed_or_serial_number": c.title_deed_or_serial_number,
            "location_address": c.location_address,
            "market_value": c.market_value or c.estimated_value or Decimal("0"),
            "estimated_value": c.estimated_value,
            "haircut_percentage": c.haircut_percentage or Decimal("20.00"),
            "forced_sale_value": c.forced_sale_value or Decimal("0"),
            "net_appraised_value": c.net_appraised_value or Decimal("0"),
            "valuer_name": c.valuer_name,
            "valuer_license_number": c.valuer_license_number,
            "valuation_date": c.valuation_date,
            "valuation_expiry_date": c.valuation_expiry_date,
            "insurance_required": c.insurance_required,
            "insurance_company": c.insurance_company,
            "insurance_policy_number": c.insurance_policy_number,
            "insured_amount": c.insured_amount,
            "insurance_expiry_date": c.insurance_expiry_date,
            "is_insured": c.is_insured,
            "lien_registered": c.lien_registered,
            "lien_reference_number": c.lien_reference_number,
            "lien_registration_date": c.lien_registration_date,
            "status_code": c.status_code or ("RELEASED" if c.is_released else "PLEDGED"),
            "is_released": c.is_released,
            "released_at": c.released_at,
            "notes": c.notes,
            "created_at": c.created_at,
            "updated_at": c.updated_at,
        }
        client_obj = clients_map.get(c.client_id) if c.client_id else None
        if client_obj:
            c_dict["client_name"] = f"{getattr(client_obj, 'first_name', '')} {getattr(client_obj, 'last_name', '')}".strip() or getattr(client_obj, 'business_name', '')
            c_dict["client_code"] = getattr(client_obj, "client_number", None)
        if c.loan:
            c_dict["loan_number"] = c.loan.loan_number

        result.append(schemas.LoanCollateralOut(**c_dict))
    return result


def get_collateral(db: Session, collateral_id: uuid.UUID) -> models.LoanCollateral:
    col = db.query(models.LoanCollateral).filter(models.LoanCollateral.id == collateral_id).first()
    if not col:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collateral not found")
    return col


def update_collateral(
    db: Session,
    collateral_id: uuid.UUID,
    payload: schemas.LoanCollateralUpdate,
    current_user_id: Optional[uuid.UUID] = None
) -> models.LoanCollateral:
    col = get_collateral(db, collateral_id)
    data = payload.model_dump(exclude_unset=True)

    new_market = data.get("market_value", col.market_value)
    new_haircut = data.get("haircut_percentage", col.haircut_percentage)

    if new_market is not None and new_haircut is not None:
        m_dec = Decimal(str(new_market))
        h_dec = Decimal(str(new_haircut))
        fsv = (m_dec * (Decimal("1") - (h_dec / Decimal("100")))).quantize(Decimal("0.0001"))
        col.market_value = m_dec
        col.estimated_value = m_dec
        col.haircut_percentage = h_dec
        col.forced_sale_value = fsv
        col.net_appraised_value = fsv

    for field, val in data.items():
        if field not in ("market_value", "haircut_percentage"):
            setattr(col, field, val)

    col.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(col)
    return col


def revalue_collateral(
    db: Session,
    collateral_id: uuid.UUID,
    payload: schemas.CollateralValuationCreate,
    current_user_id: Optional[uuid.UUID] = None
) -> models.LoanCollateral:
    col = get_collateral(db, collateral_id)

    haircut = payload.haircut_percentage if payload.haircut_percentage is not None else col.haircut_percentage
    haircut_dec = Decimal(str(haircut or 20))
    market_dec = Decimal(str(payload.market_value))
    fsv = (market_dec * (Decimal("1") - (haircut_dec / Decimal("100")))).quantize(Decimal("0.0001"))

    col.market_value = market_dec
    col.estimated_value = market_dec
    col.haircut_percentage = haircut_dec
    col.forced_sale_value = fsv
    col.net_appraised_value = fsv
    col.valuation_date = payload.valuation_date
    col.valuer_name = payload.valuer_name or col.valuer_name
    col.valuer_license_number = payload.valuer_license_number or col.valuer_license_number
    col.updated_at = datetime.utcnow()

    col_setting = db.query(models.CollateralTypeSetting).filter(
        models.CollateralTypeSetting.institution_id == col.institution_id,
        models.CollateralTypeSetting.collateral_type_code == col.collateral_type_code
    ).first()
    validity = col_setting.valuation_validity_months if col_setting else 24
    col.valuation_expiry_date = _add_months(payload.valuation_date, validity)

    valuation_rec = models.CollateralValuation(
        id=uuid.uuid4(),
        collateral_id=col.id,
        institution_id=col.institution_id,
        valuation_date=payload.valuation_date,
        market_value=market_dec,
        haircut_percentage=haircut_dec,
        forced_sale_value=fsv,
        net_value=fsv,
        valuer_name=payload.valuer_name,
        valuer_firm=payload.valuer_firm,
        valuer_license_number=payload.valuer_license_number,
        valuation_type=payload.valuation_type or "PERIODIC_REVALUATION",
        notes=payload.notes,
        created_by=current_user_id
    )
    db.add(valuation_rec)
    db.commit()
    db.refresh(col)
    return col


def release_collateral(
    db: Session,
    collateral_id: uuid.UUID,
    payload: schemas.CollateralReleaseRequest,
    current_user_id: Optional[uuid.UUID] = None
) -> models.LoanCollateral:
    col = get_collateral(db, collateral_id)
    if col.is_released:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Collateral is already released")

    if col.loan_id:
        loan = db.query(models.Loan).filter(models.Loan.id == col.loan_id).first()
        if loan and loan.status_code not in ("CLOSED", "SETTLED", "CANCELLED") and (loan.outstanding_principal or 0) > 0:
            if not payload.approver_id and not current_user_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Cannot release collateral: Associated loan #{loan.loan_number} has an outstanding balance of {loan.outstanding_principal:,.2f} {loan.currency_code}. Supervisor authorization is required."
                )

    col.is_released = True
    col.status_code = "RELEASED"
    col.released_at = datetime.utcnow()
    col.released_by = current_user_id
    if payload.release_notes:
        col.notes = f"{col.notes or ''}\n[RELEASE NOTE {datetime.utcnow().strftime('%Y-%m-%d')}]: {payload.release_notes}".strip()

    col.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(col)
    return col


# ==================== IFRS 9 ECL & STAGING CALCULATION ENGINE ====================

def get_or_create_ifrs9_settings(db: Session, institution_id: uuid.UUID) -> models.IFRS9Setting:
    setting = db.query(models.IFRS9Setting).filter(models.IFRS9Setting.institution_id == institution_id).first()
    if not setting:
        setting = models.IFRS9Setting(
            id=uuid.uuid4(),
            institution_id=institution_id,
            stage1_max_dpd=30,
            stage2_max_dpd=90,
            stage1_pd_rate=Decimal("0.0250"),
            stage2_pd_rate=Decimal("0.1500"),
            stage3_pd_rate=Decimal("1.0000"),
            unsecured_lgd_baseline=Decimal("0.4500"),
            secured_lgd_baseline=Decimal("0.1000"),
            macroeconomic_overlay=Decimal("1.0000"),
            regulatory_comparison_enabled=True,
            auto_stage_override_allowed=True,
            notes="Default institutional IFRS 9 Expected Credit Loss (ECL) 3-stage model configuration."
        )
        db.add(setting)
        db.commit()
        db.refresh(setting)
    return setting


def update_ifrs9_settings(
    db: Session,
    institution_id: uuid.UUID,
    payload: schemas.IFRS9SettingUpdate
) -> models.IFRS9Setting:
    setting = get_or_create_ifrs9_settings(db, institution_id)
    data = payload.model_dump(exclude_unset=True)
    for field, val in data.items():
        setattr(setting, field, val)

    setting.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(setting)
    return setting


def _classify_regulatory_policy(policies, days_past_due: int):
    for policy in sorted(policies, key=lambda item: item.min_dpd, reverse=True):
        if days_past_due >= policy.min_dpd and (
            policy.max_dpd is None or days_past_due <= policy.max_dpd
        ):
            return policy
    return None


def _ifrs9_stage_for_dpd(days_past_due: int, stage1_max_dpd: int, stage2_max_dpd: int) -> int:
    if days_past_due <= stage1_max_dpd:
        return 1
    if days_past_due <= stage2_max_dpd:
        return 2
    return 3


def _calculate_regulatory_provision(policy, principal, interest, eligible_collateral):
    gross_exposure = Decimal(str(principal or 0)) + Decimal(str(interest or 0))
    classification_code = (policy.classification_code or "").upper()
    if classification_code in {"PASS", "NORMAL"}:
        provision_base = gross_exposure
    else:
        provision_base = max(
            Decimal("0"),
            gross_exposure - Decimal(str(eligible_collateral or 0)),
        )
    provision_rate = Decimal(str(policy.provision_rate or 0))
    required_provision = (provision_base * provision_rate / Decimal("100")).quantize(
        Decimal("0.0001")
    )
    return provision_base, provision_rate, required_provision


def calculate_ifrs9_ecl_report(
    db: Session,
    institution_id: uuid.UUID,
    as_of_date: Optional[date] = None,
    cbs_db: Optional[Session] = None,
) -> schemas.IFRS9ReportOut:
    ref_date = as_of_date or date.today()
    settings = get_or_create_ifrs9_settings(db, institution_id)

    regulatory_policies = []
    if settings.regulatory_comparison_enabled:
        from app.provisioning.models import ProvisionPolicy

        with _use_cbs_db(cbs_db) as cbs:
            regulatory_policies = (
                cbs.query(ProvisionPolicy)
                .filter(
                    ProvisionPolicy.institution_id == institution_id,
                    ProvisionPolicy.is_active == True,
                )
                .order_by(ProvisionPolicy.min_dpd.desc())
                .all()
            )

    loans = (
        db.query(models.Loan)
        .filter(
            models.Loan.institution_id == institution_id,
            models.Loan.status_code.in_(["ACTIVE", "OVERDUE", "DELINQUENT", "DEFAULTED", "IN_ARREARS", "NON_PERFORMING"])
        )
        .order_by(models.Loan.days_past_due.desc(), models.Loan.outstanding_principal.desc())
        .all()
    )
    _refresh_loan_days_past_due(db, loans, cbs_db=cbs_db, as_of_date=as_of_date)

    overrides = {
        ov.loan_id: ov for ov in db.query(models.IFRS9StageOverride).filter(
            models.IFRS9StageOverride.institution_id == institution_id,
            models.IFRS9StageOverride.is_active == True
        ).all()
    }

    clients_map = {}
    client_ids = {l.client_id for l in loans if getattr(l, "client_id", None)}
    if client_ids:
        from app.client.models import Client
        with _use_cbs_db(cbs_db) as cbs:
            for cl in cbs.query(Client).filter(Client.id.in_(client_ids)).all():
                clients_map[cl.id] = cl

    loan_outputs: List[schemas.IFRS9LoanClassificationOut] = []

    total_ead = Decimal("0")
    total_collateral_market = Decimal("0")
    total_collateral_net = Decimal("0")
    total_ifrs9_ecl = Decimal("0")
    total_regulatory_provision = Decimal("0")

    stage1_count, stage1_ead, stage1_ecl = 0, Decimal("0"), Decimal("0")
    stage2_count, stage2_ead, stage2_ecl = 0, Decimal("0"), Decimal("0")
    stage3_count, stage3_ead, stage3_ecl = 0, Decimal("0"), Decimal("0")
    regulatory_unclassified_loan_count = 0

    for loan in loans:
        dpd = int(loan.days_past_due or 0)
        p_out = Decimal(str(loan.outstanding_principal or 0))
        i_out = Decimal(str(loan.outstanding_interest or 0))
        f_out = Decimal(str(getattr(loan, "outstanding_fees", 0) or 0))
        ead = max(Decimal("0"), p_out + i_out + f_out)
        if ead <= 0:
            continue

        collaterals = [
            c for c in loan.collaterals
            if not c.is_released and (c.status_code or "").upper() != "RELEASED"
        ]
        col_count = len(collaterals)
        col_mkt_val = sum((Decimal(str(c.market_value or c.estimated_value or 0)) for c in collaterals), Decimal("0"))
        col_net_val = sum(
            (Decimal(str(c.net_appraised_value or (Decimal(str(c.market_value or 0)) * (Decimal("1") - (Decimal(str(c.haircut_percentage or 20)) / Decimal("100")))))) for c in collaterals),
            Decimal("0")
        )

        secured_exp = min(ead, col_net_val)
        unsecured_exp = max(Decimal("0"), ead - col_net_val)
        col_cov_ratio = ((col_net_val / ead) * Decimal("100")).quantize(Decimal("0.01")) if ead > 0 else Decimal("0")

        unsec_baseline = Decimal(str(settings.unsecured_lgd_baseline or Decimal("0.4500")))
        sec_baseline = Decimal(str(settings.secured_lgd_baseline or Decimal("0.1000")))

        if ead > 0:
            effective_lgd = (((unsecured_exp * unsec_baseline) + (secured_exp * sec_baseline)) / ead).quantize(Decimal("0.0001"))
        else:
            effective_lgd = unsec_baseline

        override = overrides.get(loan.id)
        if override:
            stage = override.override_stage
            is_overridden = True
            override_reason = f"{override.reason_code}: {override.justification}"
        else:
            is_overridden = False
            override_reason = None
            stage = _ifrs9_stage_for_dpd(
                dpd,
                settings.stage1_max_dpd,
                settings.stage2_max_dpd,
            )

        if stage == 1:
            stage_label = "Stage 1: Performing (12m ECL)"
            pd_rate = Decimal(str(settings.stage1_pd_rate))
            stage1_count += 1
            stage1_ead += ead
        elif stage == 2:
            stage_label = "Stage 2: Underperforming / SICR (Lifetime ECL)"
            pd_rate = Decimal(str(settings.stage2_pd_rate))
            stage2_count += 1
            stage2_ead += ead
        else:
            stage_label = "Stage 3: Credit-Impaired / Default (Lifetime ECL)"
            pd_rate = Decimal(str(settings.stage3_pd_rate or 1.0))
            stage3_count += 1
            stage3_ead += ead

        macro = Decimal(str(settings.macroeconomic_overlay or Decimal("1.0000")))
        ecl = (ead * pd_rate * effective_lgd * macro).quantize(Decimal("0.0001"))

        if stage == 1:
            stage1_ecl += ecl
        elif stage == 2:
            stage2_ecl += ecl
        else:
            stage3_ecl += ecl

        ecl_cov_pct = ((ecl / ead) * Decimal("100")).quantize(Decimal("0.01")) if ead > 0 else Decimal("0")

        regulatory_policy = _classify_regulatory_policy(regulatory_policies, dpd)
        if not settings.regulatory_comparison_enabled:
            reg_class = "DISABLED"
            reg_rate = Decimal("0")
            reg_provision = Decimal("0")
        elif not regulatory_policies:
            reg_class = "UNCONFIGURED"
            reg_rate = Decimal("0")
            reg_provision = Decimal("0")
            regulatory_unclassified_loan_count += 1
        elif regulatory_policy is None:
            reg_class = "UNCLASSIFIED"
            reg_rate = Decimal("0")
            reg_provision = Decimal("0")
            regulatory_unclassified_loan_count += 1
        else:
            policy_code = (regulatory_policy.classification_code or "").upper()
            reg_class = "NORMAL" if policy_code == "PASS" else policy_code
            eligible_collateral = Decimal("0")
            if policy_code not in {"PASS", "NORMAL"}:
                from app.provisioning.services import _collateral_effective_value

                eligible_collateral = sum(
                    (
                        _collateral_effective_value(c, policy_code, ref_date)
                        for c in collaterals
                        if not c.is_released
                        and (c.status_code or "").upper()
                        not in {"RELEASED", "CANCELLED", "EXPIRED"}
                    ),
                    Decimal("0"),
                )
            _, reg_rate, reg_provision = _calculate_regulatory_provision(
                regulatory_policy,
                p_out,
                i_out,
                eligible_collateral,
            )

        reg_variance = (reg_provision - ecl).quantize(Decimal("0.0001"))

        total_ead += ead
        total_collateral_market += col_mkt_val
        total_collateral_net += col_net_val
        total_ifrs9_ecl += ecl
        total_regulatory_provision += reg_provision

        client_obj = clients_map.get(loan.client_id) if getattr(loan, "client_id", None) else None
        c_name = f"{getattr(client_obj, 'first_name', '')} {getattr(client_obj, 'last_name', '')}".strip() or getattr(client_obj, 'business_name', '') or "Borrower"
        c_code = getattr(client_obj, "client_number", None)
        prod_code = getattr(loan.product, "code", "LOAN") if getattr(loan, "product", None) else "LOAN"
        prod_name = getattr(loan.product, "name", "Core Loan") if getattr(loan, "product", None) else "Core Loan"

        loan_outputs.append(schemas.IFRS9LoanClassificationOut(
            loan_id=loan.id,
            loan_number=loan.loan_number,
            client_id=loan.client_id,
            client_name=c_name,
            client_code=c_code,
            product_code=prod_code,
            product_name=prod_name,
            currency_code=loan.currency_code,
            disbursement_date=loan.disbursement_date,
            maturity_date=loan.maturity_date,
            days_past_due=dpd,
            stage=stage,
            stage_label=stage_label,
            is_stage_overridden=is_overridden,
            stage_override_reason=override_reason,
            principal_amount=loan.principal_amount,
            outstanding_principal=p_out,
            outstanding_interest=i_out,
            outstanding_fees=f_out,
            exposure_at_default=ead,
            collateral_count=col_count,
            total_collateral_market_value=col_mkt_val,
            total_collateral_net_value=col_net_val,
            collateral_coverage_ratio=col_cov_ratio,
            secured_exposure=secured_exp,
            unsecured_exposure=unsecured_exp,
            pd_rate=(pd_rate * Decimal("100")).quantize(Decimal("0.01")),
            lgd_rate=(effective_lgd * Decimal("100")).quantize(Decimal("0.01")),
            macro_overlay=macro,
            ecl_provision=ecl,
            ecl_coverage_percentage=ecl_cov_pct,
            regulatory_classification=reg_class,
            regulatory_provision_rate=(reg_rate * Decimal("100")).quantize(Decimal("0.01")),
            regulatory_provision=reg_provision,
            regulatory_variance=reg_variance
        ))

    overall_cov = ((total_collateral_net / total_ead) * Decimal("100")).quantize(Decimal("0.01")) if total_ead > 0 else Decimal("0")
    reg_deficit = max(Decimal("0"), total_regulatory_provision - total_ifrs9_ecl)

    s1_cov = ((stage1_ecl / stage1_ead) * Decimal("100")).quantize(Decimal("0.01")) if stage1_ead > 0 else Decimal("0")
    s2_cov = ((stage2_ecl / stage2_ead) * Decimal("100")).quantize(Decimal("0.01")) if stage2_ead > 0 else Decimal("0")
    s3_cov = ((stage3_ecl / stage3_ead) * Decimal("100")).quantize(Decimal("0.01")) if stage3_ead > 0 else Decimal("0")

    summary = schemas.IFRS9PortfolioSummaryOut(
        institution_id=institution_id,
        as_of_date=ref_date,
        total_loans_count=len(loans),
        total_exposure_at_default=total_ead,
        total_collateral_market_value=total_collateral_market,
        total_collateral_net_value=total_collateral_net,
        overall_collateral_coverage_ratio=overall_cov,
        total_ifrs9_ecl=total_ifrs9_ecl,
        total_regulatory_provision=total_regulatory_provision,
        net_regulatory_reserve_deficit=reg_deficit,
        regulatory_policy_configured=bool(regulatory_policies),
        regulatory_unclassified_loan_count=regulatory_unclassified_loan_count,
        stage1_count=stage1_count,
        stage1_ead=stage1_ead,
        stage1_ecl=stage1_ecl,
        stage1_ecl_coverage=s1_cov,
        stage2_count=stage2_count,
        stage2_ead=stage2_ead,
        stage2_ecl=stage2_ecl,
        stage2_ecl_coverage=s2_cov,
        stage3_count=stage3_count,
        stage3_ead=stage3_ead,
        stage3_ecl=stage3_ecl,
        stage3_ecl_coverage=s3_cov,
    )

    settings_out = schemas.IFRS9SettingOut.model_validate(settings)
    return schemas.IFRS9ReportOut(
        summary=summary,
        settings=settings_out,
        loans=loan_outputs
    )


def create_ifrs9_stage_override(
    db: Session,
    payload: schemas.IFRS9StageOverrideCreate,
    current_user_id: Optional[uuid.UUID] = None
) -> models.IFRS9StageOverride:
    loan = db.query(models.Loan).filter(models.Loan.id == payload.loan_id).first()
    if not loan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan not found")

    db.query(models.IFRS9StageOverride).filter(
        models.IFRS9StageOverride.loan_id == loan.id,
        models.IFRS9StageOverride.is_active == True
    ).update({"is_active": False})

    override = models.IFRS9StageOverride(
        id=uuid.uuid4(),
        loan_id=loan.id,
        institution_id=loan.institution_id,
        override_stage=payload.override_stage,
        reason_code=payload.reason_code,
        justification=payload.justification,
        effective_date=date.today(),
        is_active=True,
        created_by=current_user_id
    )
    db.add(override)
    db.commit()
    db.refresh(override)
    return override
