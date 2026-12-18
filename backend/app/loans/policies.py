import uuid
import logging
from uuid import UUID
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Optional, Dict, Any, List
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from fastapi import HTTPException, status

from app.database import CrossServiceSessionLocal
from app.institution.models import Institution, InstitutionSetting
from app.account.models import Account, AccountBalance, AccountHolder
from app.loans.models import (
    Loan,
    LoanAutoRepaymentMandate,
    LoanAutoRepaymentMandateEvent,
    LoanPaymentSchedule,
    LoanScheduleLine,
)


logger = logging.getLogger(__name__)


# Policy Keys in institution_settings table
SETTING_KEY_ENABLED = "LOAN_REPAYMENT_RESTRICTION_ENABLED"
SETTING_KEY_DAYS = "LOAN_REPAYMENT_RESTRICTION_DAYS"
SETTING_KEY_MODE = "LOAN_REPAYMENT_RESTRICTION_MODE"
SETTING_KEY_BLOCK_OVERDUE = "LOAN_REPAYMENT_RESTRICTION_OVERDUE_BLOCK"
SETTING_KEY_ALLOW_OVERRIDE = "LOAN_REPAYMENT_RESTRICTION_ALLOW_OVERRIDE"
SETTING_KEY_MESSAGE = "LOAN_REPAYMENT_RESTRICTION_CUSTOM_MESSAGE"


class LoanWithdrawalRestrictionPolicy(BaseModel):
    enabled: bool = Field(True, description="Whether loan repayment withdrawal restriction is active")
    days_before_due: int = Field(3, ge=0, le=90, description="Number of calendar days before installment due date to enforce restriction")
    restriction_mode: str = Field(
        "RESERVE_INSTALLMENT",
        description="'RESERVE_INSTALLMENT' (allow withdrawal if balance exceeds upcoming installment) or 'BLOCK_ALL' (block all withdrawals)"
    )
    block_overdue: bool = Field(True, description="Strictly block withdrawals if client has any overdue/in-arrears loan installment")
    allow_supervisor_override: bool = Field(False, description="Allow supervisor/manager to override restriction at counter")
    custom_message: Optional[str] = Field(None, description="Custom advisory message shown to client/teller")


def get_loan_withdrawal_restriction_policy(
    db: Session,
    institution_id: Optional[UUID] = None
) -> LoanWithdrawalRestrictionPolicy:
    """
    Retrieve the configured loan repayment withdrawal protection policy for the institution.
    Falls back to system defaults if no custom overrides exist.
    """
    if not institution_id:
        inst = db.query(Institution).first()
        institution_id = inst.id if inst else None

    if not institution_id:
        return LoanWithdrawalRestrictionPolicy()

    settings_rows = db.query(InstitutionSetting).filter(
        InstitutionSetting.institution_id == institution_id,
        InstitutionSetting.settings_key.in_([
            SETTING_KEY_ENABLED,
            SETTING_KEY_DAYS,
            SETTING_KEY_MODE,
            SETTING_KEY_BLOCK_OVERDUE,
            SETTING_KEY_ALLOW_OVERRIDE,
            SETTING_KEY_MESSAGE
        ])
    ).all()

    kv = {s.settings_key: s.settings_value for s in settings_rows}

    enabled = kv.get(SETTING_KEY_ENABLED, "true").strip().lower() in ("true", "1", "yes", "enabled")
    try:
        days = int(kv.get(SETTING_KEY_DAYS, "3").strip())
    except (ValueError, TypeError):
        days = 3

    mode = kv.get(SETTING_KEY_MODE, "RESERVE_INSTALLMENT").strip().upper()
    if mode not in ("BLOCK_ALL", "RESERVE_INSTALLMENT"):
        mode = "RESERVE_INSTALLMENT"

    block_overdue = kv.get(SETTING_KEY_BLOCK_OVERDUE, "true").strip().lower() in ("true", "1", "yes")
    allow_override = kv.get(SETTING_KEY_ALLOW_OVERRIDE, "false").strip().lower() in ("true", "1", "yes")
    custom_message = kv.get(SETTING_KEY_MESSAGE)

    return LoanWithdrawalRestrictionPolicy(
        enabled=enabled,
        days_before_due=days,
        restriction_mode=mode,
        block_overdue=block_overdue,
        allow_supervisor_override=allow_override,
        custom_message=custom_message
    )


def set_loan_withdrawal_restriction_policy(
    db: Session,
    institution_id: UUID,
    policy: LoanWithdrawalRestrictionPolicy
) -> LoanWithdrawalRestrictionPolicy:
    """
    Save or update the loan repayment withdrawal restriction policy in institution_settings.
    """
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        inst = db.query(Institution).first()
        if inst:
            institution_id = inst.id
        else:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found")

    settings_map = {
        SETTING_KEY_ENABLED: "true" if policy.enabled else "false",
        SETTING_KEY_DAYS: str(max(0, policy.days_before_due)),
        SETTING_KEY_MODE: policy.restriction_mode.upper(),
        SETTING_KEY_BLOCK_OVERDUE: "true" if policy.block_overdue else "false",
        SETTING_KEY_ALLOW_OVERRIDE: "true" if policy.allow_supervisor_override else "false",
        SETTING_KEY_MESSAGE: policy.custom_message or ""
    }

    for key, val in settings_map.items():
        row = db.query(InstitutionSetting).filter(
            InstitutionSetting.institution_id == institution_id,
            InstitutionSetting.settings_key == key
        ).first()

        if row:
            row.settings_value = val
            row.updated_at = datetime.utcnow()
        else:
            row = InstitutionSetting(
                institution_id=institution_id,
                settings_key=key,
                settings_value=val
            )
            db.add(row)

    db.commit()
    return get_loan_withdrawal_restriction_policy(db, institution_id)


def list_auto_repayment_mandates(
    loans_db: Session,
    client_id: UUID,
    institution_id: UUID,
) -> List[LoanAutoRepaymentMandate]:
    return (
        loans_db.query(LoanAutoRepaymentMandate)
        .filter(
            LoanAutoRepaymentMandate.client_id == client_id,
            LoanAutoRepaymentMandate.institution_id == institution_id,
        )
        .order_by(LoanAutoRepaymentMandate.currency_code.asc())
        .all()
    )


def set_auto_repayment_mandate(
    loans_db: Session,
    cbs_db: Session,
    client_id: UUID,
    funding_account_id: UUID,
    consent_reference: str,
    authorized_by: Optional[UUID],
    institution_id: Optional[UUID] = None,
) -> LoanAutoRepaymentMandate:
    from app.loans.services import (
        _require_atomic_repayment_sessions,
        _validate_repayment_two_phase_support,
    )

    _require_atomic_repayment_sessions(loans_db, cbs_db)
    _validate_repayment_two_phase_support(loans_db)

    reference = (consent_reference or "").strip()
    if not reference:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A signed mandate reference is required before automatic repayments can be enabled.",
        )

    loan_query = loans_db.query(Loan).filter(
        Loan.client_id == client_id,
        Loan.status_code.in_(["ACTIVE", "OVERDUE", "DELINQUENT", "DEFAULTED", "IN_ARREARS", "NON_PERFORMING"]),
    )
    if institution_id:
        loan_query = loan_query.filter(Loan.institution_id == institution_id)
    client_loans = loan_query.all()
    if not client_loans:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No active loans found for this client.")

    institution_id = client_loans[0].institution_id
    funding_account = cbs_db.query(Account).filter(
        Account.id == funding_account_id,
        Account.institution_id == institution_id,
    ).first()
    if not funding_account:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Funding account not found for this institution.")
    if (funding_account.account_type_code or "").upper() != "CURRENT":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Automatic loan repayment mandates can only use a current account.",
        )
    if (funding_account.status_code or "").upper() not in ("ACTIVE", "0", "APPROVED"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The designated current account is not active.")

    is_owner = funding_account.client_id == client_id or cbs_db.query(AccountHolder).filter(
        AccountHolder.account_id == funding_account.id,
        AccountHolder.client_id == client_id,
    ).first() is not None
    if not is_owner:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The designated current account is not owned by or jointly held by this client.",
        )

    currency_code = (funding_account.currency_code or "").upper()
    if not any((loan.currency_code or "").upper() == currency_code for loan in client_loans):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The designated account currency does not match any active loan currency for this client.",
        )

    mandate = loans_db.query(LoanAutoRepaymentMandate).filter(
        LoanAutoRepaymentMandate.institution_id == institution_id,
        LoanAutoRepaymentMandate.client_id == client_id,
        LoanAutoRepaymentMandate.currency_code == currency_code,
    ).first()
    action_code = "AUTHORIZED"
    previous_account_id = None
    if mandate:
        action_code = "REAUTHORIZED" if mandate.status_code != "ACTIVE" else "UPDATED"
        previous_account_id = mandate.funding_account_id
        mandate.funding_account_id = funding_account.id
        mandate.status_code = "ACTIVE"
        mandate.consent_reference = reference
        mandate.authorized_by = authorized_by
        mandate.authorized_at = datetime.utcnow()
        mandate.revoked_by = None
        mandate.revoked_at = None
        mandate.updated_at = datetime.utcnow()
    else:
        mandate = LoanAutoRepaymentMandate(
            institution_id=institution_id,
            client_id=client_id,
            currency_code=currency_code,
            funding_account_id=funding_account.id,
            status_code="ACTIVE",
            consent_reference=reference,
            authorized_by=authorized_by,
            authorized_at=datetime.utcnow(),
        )
        loans_db.add(mandate)
        loans_db.flush()

    loans_db.add(LoanAutoRepaymentMandateEvent(
        mandate_id=mandate.id,
        action_code=action_code,
        funding_account_id=funding_account.id,
        consent_reference=reference,
        performed_by=authorized_by,
    ))
    loans_db.flush()
    auto_recover_overdue_loans_on_deposit(
        cbs_db,
        funding_account,
        current_user_id=authorized_by,
    )
    if loans_db.in_transaction():
        loans_db.commit()
    loans_db.refresh(mandate)
    return mandate


def revoke_auto_repayment_mandate(
    loans_db: Session,
    mandate_id: UUID,
    institution_id: UUID,
    revoked_by: Optional[UUID],
    reason: Optional[str] = None,
) -> LoanAutoRepaymentMandate:
    mandate = loans_db.query(LoanAutoRepaymentMandate).filter(
        LoanAutoRepaymentMandate.id == mandate_id,
        LoanAutoRepaymentMandate.institution_id == institution_id,
    ).first()
    if not mandate:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Auto-repayment mandate not found.")
    if mandate.status_code != "REVOKED":
        mandate.status_code = "REVOKED"
        mandate.revoked_by = revoked_by
        mandate.revoked_at = datetime.utcnow()
        mandate.updated_at = datetime.utcnow()
        loans_db.add(LoanAutoRepaymentMandateEvent(
            mandate_id=mandate.id,
            action_code="REVOKED",
            funding_account_id=mandate.funding_account_id,
            consent_reference=mandate.consent_reference,
            reason=(reason or "").strip() or None,
            performed_by=revoked_by,
        ))
        loans_db.commit()
        loans_db.refresh(mandate)
    return mandate


def _remaining_installment_amount(line: LoanScheduleLine) -> Decimal:
    return max(
        Decimal("0"),
        Decimal(str(line.principal_due or 0)) - Decimal(str(line.principal_paid or 0))
        + Decimal(str(line.interest_due or 0)) - Decimal(str(line.interest_paid or 0))
        + Decimal(str(line.fees_due or 0)) - Decimal(str(line.fees_paid or 0))
        + Decimal(str(line.penalty_due or 0)) - Decimal(str(line.penalty_paid or 0)),
    ).quantize(Decimal("0.0001"))


def _sort_due_obligations(obligations):
    return sorted(obligations, key=lambda item: (item[0], item[1], item[2]))


def _mandated_payment_amount(amount_due: Decimal, available_balance: Decimal) -> Decimal:
    return min(amount_due, available_balance).quantize(Decimal("0.0001"))


def _mandate_account_is_valid(
    cbs_db: Session,
    mandate: LoanAutoRepaymentMandate,
) -> Optional[Account]:
    account = cbs_db.query(Account).filter(
        Account.id == mandate.funding_account_id,
        Account.institution_id == mandate.institution_id,
    ).first()
    if (
        not account
        or (account.account_type_code or "").upper() != "CURRENT"
        or (account.status_code or "").upper() not in ("ACTIVE", "0", "APPROVED")
        or (account.currency_code or "").upper() != (mandate.currency_code or "").upper()
    ):
        return None

    is_owner = account.client_id == mandate.client_id or cbs_db.query(AccountHolder).filter(
        AccountHolder.account_id == account.id,
        AccountHolder.client_id == mandate.client_id,
    ).first() is not None
    return account if is_owner else None


def _collect_mandated_due_installments(
    cbs_db: Session,
    loans_db: Session,
    mandate: LoanAutoRepaymentMandate,
    as_of_date: date,
    initiated_by: Optional[UUID],
    overdue_only: bool = False,
    commit: bool = True,
) -> List[Dict[str, Any]]:
    account = _mandate_account_is_valid(cbs_db, mandate)
    if not account:
        logger.warning(
            "Skipping auto loan repayment for mandate %s: designated current account is missing, inactive, or no longer owned by the client.",
            mandate.id,
        )
        return []

    balance = cbs_db.query(AccountBalance).filter(
        AccountBalance.account_id == account.id
    ).first()
    available_balance = Decimal(str(balance.available_balance or 0)) if balance else Decimal("0")
    if available_balance <= 0:
        return []

    loans = (
        loans_db.query(Loan)
        .filter(
            Loan.institution_id == mandate.institution_id,
            Loan.client_id == mandate.client_id,
            Loan.currency_code == mandate.currency_code,
            Loan.status_code.in_(["ACTIVE", "OVERDUE", "DELINQUENT", "DEFAULTED", "IN_ARREARS", "NON_PERFORMING"]),
        )
        .all()
    )
    obligations = []
    for loan in loans:
        schedule = loans_db.query(LoanPaymentSchedule).filter(
            LoanPaymentSchedule.loan_id == loan.id,
            LoanPaymentSchedule.is_current == True,
        ).first()
        if not schedule:
            continue

        unpaid_lines = (
            loans_db.query(LoanScheduleLine)
            .filter(
                LoanScheduleLine.loan_payment_schedule_id == schedule.id,
                LoanScheduleLine.status_code != "PAID",
                LoanScheduleLine.due_date <= as_of_date,
            )
            .all()
        )
        for line in unpaid_lines:
            if overdue_only:
                is_overdue = (
                    line.due_date < as_of_date
                    or line.status_code == "OVERDUE"
                    or int(line.days_past_due or 0) > 0
                    or (
                        loan.status_code in ("OVERDUE", "DELINQUENT", "DEFAULTED", "IN_ARREARS", "NON_PERFORMING")
                        and line.due_date <= as_of_date
                    )
                )
                if not is_overdue:
                    continue
            amount_due = _remaining_installment_amount(line)
            if amount_due > 0:
                obligations.append((line.due_date, loan.loan_number, line.installment_number, loan, line, amount_due))

    obligations = _sort_due_obligations(obligations)
    if not obligations:
        return []

    from app.loans.services import repay_loan
    from app.loans.schemas import LoanRepaymentCreate

    collections = []
    for due_date, loan_number, installment_number, loan, line, amount_due in obligations:
        if available_balance <= 0:
            break
        payment_amount = _mandated_payment_amount(amount_due, available_balance)
        if payment_amount <= 0:
            continue

        repayment = repay_loan(
            loans_db,
            loan.id,
            LoanRepaymentCreate(
                amount=payment_amount,
                currency_code=mandate.currency_code,
                repayment_account_id=account.id,
                channel_code="SYSTEM_AUTO_REPAYMENT",
                notes=(
                    f"Mandate {mandate.id}: automatic payment for instalment "
                    f"{installment_number} due {due_date} on loan {loan_number}."
                ),
                created_by=initiated_by,
            ),
            cbs_db=cbs_db,
            value_date=as_of_date,
            commit=commit,
        )
        cbs_db.refresh(balance)
        available_balance = Decimal(str(balance.available_balance or 0))
        collections.append({
            "mandate_id": str(mandate.id),
            "loan_id": str(loan.id),
            "loan_number": loan_number,
            "installment_number": installment_number,
            "due_date": str(due_date),
            "amount_collected": float(payment_amount),
            "currency_code": mandate.currency_code,
            "repayment_id": str(repayment.id),
        })

    return collections


def auto_collect_due_loan_repayments(
    institution_id: UUID,
    processing_date: date,
    eod_run_id: UUID,
    initiated_by: Optional[UUID] = None,
) -> List[Dict[str, Any]]:
    """Collect due and overdue installments from active, client-authorized mandates."""
    with CrossServiceSessionLocal(twophase=True) as repayment_db:
        from app.eod.services import eod_transaction_context
        from app.loans.services import _validate_repayment_two_phase_support

        _validate_repayment_two_phase_support(repayment_db)
        collections = []
        with eod_transaction_context(repayment_db, institution_id, eod_run_id):
            mandates = (
                repayment_db.query(LoanAutoRepaymentMandate)
                .filter(
                    LoanAutoRepaymentMandate.institution_id == institution_id,
                    LoanAutoRepaymentMandate.status_code == "ACTIVE",
                )
                .order_by(
                    LoanAutoRepaymentMandate.currency_code.asc(),
                    LoanAutoRepaymentMandate.client_id.asc(),
                )
                .all()
            )
            for mandate in mandates:
                collections.extend(_collect_mandated_due_installments(
                    repayment_db,
                    repayment_db,
                    mandate,
                    processing_date,
                    initiated_by,
                    commit=False,
                ))
            if collections:
                from app.loans.services import _commit_repayment_postings

                _commit_repayment_postings(repayment_db, repayment_db)
        return collections


def check_loan_repayment_withdrawal_restriction(
    db: Session,
    account_id: UUID,
    withdrawal_amount: Decimal = Decimal("0"),
    raise_exception: bool = True
) -> Dict[str, Any]:
    """
    Enforces the institution policy: prevents customer cash withdrawals or transfers
    if an active loan repayment installment is due within the configured window (e.g. X days)
    or is currently overdue / in arrears.

    If raise_exception=True:
        Raises HTTPException(400) if withdrawal violates institution policy.
    If raise_exception=False:
        Returns a dictionary payload detailing restriction status, conflicts, and limits.
    """
    account = db.query(Account).filter(Account.id == account_id).first()
    if not account:
        return {"allowed": True, "reason": "Account not found"}

    # Resolve all client IDs linked to this account (direct client_id + account_holders)
    client_ids = set()
    if account.client_id:
        client_ids.add(account.client_id)

    holders = db.query(AccountHolder).filter(AccountHolder.account_id == account.id).all()
    for h in holders:
        if h.client_id:
            client_ids.add(h.client_id)

    if not client_ids:
        return {"allowed": True, "reason": "No linked client found"}

    policy = get_loan_withdrawal_restriction_policy(db, account.institution_id)
    if not policy.enabled:
        return {"allowed": True, "policy": policy.model_dump(), "reason": "Policy disabled"}

    # Find active loans belonging to any of the linked clients
    with LoansSessionLocal() as loans_db:
        active_loans = loans_db.query(Loan).filter(
            Loan.client_id.in_(list(client_ids)),
            Loan.status_code == "ACTIVE"
        ).all()

        if not active_loans:
            return {"allowed": True, "policy": policy.model_dump(), "conflicts": []}

        today = date.today()
        conflicting_installments: List[Dict[str, Any]] = []
        total_upcoming_due = Decimal("0")
        total_overdue = Decimal("0")
        has_overdue = False

        for loan in active_loans:
            current_sched = loans_db.query(LoanPaymentSchedule).filter(
                LoanPaymentSchedule.loan_id == loan.id,
                LoanPaymentSchedule.is_current == True
            ).first()
            if not current_sched:
                continue

            unpaid_lines = loans_db.query(LoanScheduleLine).filter(
                LoanScheduleLine.loan_payment_schedule_id == current_sched.id,
                LoanScheduleLine.status_code != "PAID"
            ).order_by(LoanScheduleLine.due_date.asc()).all()

            for line in unpaid_lines:
                net_unpaid = (
                    (line.principal_due + line.interest_due + line.fees_due) -
                    (line.principal_paid + line.interest_paid + line.fees_paid)
                )
                if net_unpaid <= Decimal("0"):
                    continue

                days_remaining = (line.due_date - today).days

                # Overdue
                if days_remaining < 0:
                    has_overdue = True
                    total_overdue += net_unpaid
                    conflicting_installments.append({
                        "loan_id": str(loan.id),
                        "loan_number": loan.loan_number,
                        "installment_number": line.installment_number,
                        "due_date": str(line.due_date),
                        "days_remaining": days_remaining,
                        "is_overdue": True,
                        "net_due": float(net_unpaid),
                        "currency_code": loan.currency_code or account.currency_code
                    })
                # Due within policy window (0 to policy.days_before_due days)
                elif days_remaining <= policy.days_before_due:
                    total_upcoming_due += net_unpaid
                    conflicting_installments.append({
                        "loan_id": str(loan.id),
                        "loan_number": loan.loan_number,
                        "installment_number": line.installment_number,
                        "due_date": str(line.due_date),
                        "days_remaining": days_remaining,
                        "is_overdue": False,
                        "net_due": float(net_unpaid),
                        "currency_code": loan.currency_code or account.currency_code
                    })

    if not conflicting_installments:
        return {
            "allowed": True,
            "policy": policy.model_dump(),
            "conflicts": []
        }

    curr_code = account.currency_code or "RWF"

    # --- 1. Enforce Overdue Rule ---
    if has_overdue and policy.block_overdue:
        first_overdue = next(c for c in conflicting_installments if c["is_overdue"])
        days_late = abs(first_overdue["days_remaining"])
        err_msg = (
            policy.custom_message or
            f"Withdrawal Blocked: Client has an overdue loan installment of {Decimal(str(first_overdue['net_due'])):,.2f} {curr_code} "
            f"on loan {first_overdue['loan_number']} (overdue by {days_late} day{'s' if days_late > 1 else ''} since {first_overdue['due_date']}). "
            f"Under institution policy, overdue loan repayments must be settled before cash withdrawals are permitted."
        )
        if raise_exception:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err_msg)
        return {
            "allowed": False,
            "violation_type": "OVERDUE",
            "reason": err_msg,
            "policy": policy.model_dump(),
            "conflicts": conflicting_installments,
            "total_overdue": float(total_overdue),
            "total_upcoming": float(total_upcoming_due)
        }

    # --- 2. Enforce Upcoming Due Date Rule ---
    if total_upcoming_due > Decimal("0"):
        first_upcoming = next((c for c in conflicting_installments if not c["is_overdue"]), conflicting_installments[0])
        days_left = first_upcoming["days_remaining"]
        timing_str = "today" if days_left == 0 else (f"tomorrow" if days_left == 1 else f"in {days_left} days")

        # Mode A: BLOCK_ALL
        if policy.restriction_mode == "BLOCK_ALL":
            err_msg = (
                policy.custom_message or
                f"Withdrawal Restricted: Institution policy prevents client withdrawals when a loan installment is due "
                f"within {policy.days_before_due} day(s). Client has an installment of {Decimal(str(first_upcoming['net_due'])):,.2f} {curr_code} "
                f"due {timing_str} ({first_upcoming['due_date']}) for loan {first_upcoming['loan_number']}. "
                f"Please settle the loan repayment prior to withdrawal."
            )
            if raise_exception:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err_msg)
            return {
                "allowed": False,
                "violation_type": "UPCOMING_BLOCK_ALL",
                "reason": err_msg,
                "policy": policy.model_dump(),
                "conflicts": conflicting_installments,
                "total_due": float(total_upcoming_due)
            }

        # Mode B: RESERVE_INSTALLMENT
        elif policy.restriction_mode == "RESERVE_INSTALLMENT":
            bal = db.query(AccountBalance).filter(AccountBalance.account_id == account.id).first()
            current_avail = Decimal(str(bal.available_balance)) if bal and bal.available_balance is not None else Decimal("0")
            withdraw_dec = Decimal(str(withdrawal_amount))
            remaining_after_withdrawal = current_avail - withdraw_dec

            if remaining_after_withdrawal < total_upcoming_due:
                max_allowed = max(Decimal("0"), current_avail - total_upcoming_due)
                err_msg = (
                    f"Withdrawal Restricted: Institution policy requires reserving {total_upcoming_due:,.2f} {curr_code} "
                    f"for upcoming loan repayment due {timing_str} ({first_upcoming['due_date']} on loan {first_upcoming['loan_number']}). "
                    f"Current available balance is {current_avail:,.2f} {curr_code}. "
                    f"Maximum allowable withdrawal is {max_allowed:,.2f} {curr_code}."
                )
                if raise_exception:
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err_msg)
                return {
                    "allowed": False,
                    "violation_type": "INSUFFICIENT_RESERVE",
                    "reason": err_msg,
                    "policy": policy.model_dump(),
                    "conflicts": conflicting_installments,
                    "total_due": float(total_upcoming_due),
                    "max_allowed_withdrawal": float(max_allowed)
                }

    return {
        "allowed": True,
        "policy": policy.model_dump(),
        "conflicts": conflicting_installments,
        "total_overdue": float(total_overdue),
        "total_upcoming": float(total_upcoming_due)
    }


def auto_recover_overdue_loans_on_deposit(
    db: Session,
    account: Account,
    deposit_txn: Optional[Any] = None,
    current_user_id: Optional[UUID] = None,
) -> List[Dict[str, Any]]:
    """
    Collect overdue installments after deposits only from the client's mandated current account.
    """
    if not account or (account.account_type_code or "").upper() != "CURRENT":
        return []

    if deposit_txn:
        if getattr(deposit_txn, "direction_code", "").upper() != "CREDIT":
            return []
        if getattr(deposit_txn, "transaction_type_code", "") in (
            "LOAN_REPAYMENT", "LOAN_REPAYMENT_CORRECTION", "LOAN_DISBURSEMENT",
            "LOAN_FEE", "FEE_REVERSAL", "INTEREST_REVERSAL"
        ):
            return []

    client_ids = set()
    if account.client_id:
        client_ids.add(account.client_id)
    holders = db.query(AccountHolder).filter(AccountHolder.account_id == account.id).all()
    for h in holders:
        if h.client_id:
            client_ids.add(h.client_id)
    if not client_ids:
        return []

    if not getattr(db, "twophase", False):
        logger.warning(
            "Deferring mandated overdue loan collection for account %s: a two-phase transaction session is required.",
            account.id,
        )
        return []

    from app.loans.services import _validate_repayment_two_phase_support

    _validate_repayment_two_phase_support(db)

    from app.system.models import BusinessDate

    business_date = db.query(BusinessDate).filter(
        BusinessDate.institution_id == account.institution_id,
        BusinessDate.branch_id.is_(None),
    ).first()
    as_of_date = business_date.current_date if business_date and business_date.current_date else date.today()
    initiated_by = current_user_id or (
        getattr(deposit_txn, "created_by", None) if deposit_txn else None
    )

    mandates = (
        db.query(LoanAutoRepaymentMandate)
        .filter(
            LoanAutoRepaymentMandate.institution_id == account.institution_id,
            LoanAutoRepaymentMandate.client_id.in_(list(client_ids)),
            LoanAutoRepaymentMandate.funding_account_id == account.id,
            LoanAutoRepaymentMandate.currency_code == account.currency_code,
            LoanAutoRepaymentMandate.status_code == "ACTIVE",
        )
        .order_by(LoanAutoRepaymentMandate.client_id.asc())
        .all()
    )
    recoveries = []
    for mandate in mandates:
        recoveries.extend(_collect_mandated_due_installments(
            db,
            db,
            mandate,
            as_of_date,
            initiated_by,
            overdue_only=True,
            commit=False,
        ))
    if recoveries:
        from app.loans.services import _commit_repayment_postings

        _commit_repayment_postings(db, db)
    return recoveries
