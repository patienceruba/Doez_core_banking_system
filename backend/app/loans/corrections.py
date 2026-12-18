import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.account.models import Account, AccountHolder, AccountProduct
from app.gl.models import ChartOfAccount, JournalEntry, JournalEntryLine
from app.gl.services import _post_lines_to_general_ledger
from app.loans import models, schemas
from app.transactions.models import Transaction
from app.transactions.schemas import TransactionCreate
from app.transactions.services import create_transaction


_ACTIVE_CORRECTION_STATUSES = ("PENDING_APPROVAL", "PROCESSING", "APPROVED")
_PAID_COMPONENTS = ("principal", "interest", "fees", "penalty")
_REVERSAL_ORDER = ("principal", "interest", "fees", "penalty")


def _money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.0001"))


def _loan_or_404(db: Session, loan_id: uuid.UUID) -> models.Loan:
    loan = db.query(models.Loan).filter(models.Loan.id == loan_id).first()
    if not loan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan not found.")
    return loan


def _client_accounts(cbs_db: Session, loan: models.Loan) -> List[Account]:
    direct_accounts = cbs_db.query(Account).filter(
        Account.institution_id == loan.institution_id,
        Account.client_id == loan.client_id,
    ).all()
    joint_accounts = (
        cbs_db.query(Account)
        .join(AccountHolder, AccountHolder.account_id == Account.id)
        .filter(
            Account.institution_id == loan.institution_id,
            AccountHolder.client_id == loan.client_id,
            AccountHolder.removed_at.is_(None),
        )
        .all()
    )
    by_id = {account.id: account for account in direct_accounts + joint_accounts}
    return list(by_id.values())


def _source_debit_candidates(
    loans_db: Session,
    cbs_db: Session,
    loan: models.Loan,
    repayment: models.LoanRepayment,
    accounts: List[Account],
) -> List[Transaction]:
    account_ids = [account.id for account in accounts]
    if not account_ids:
        return []

    link = loans_db.query(models.LoanRepaymentTransactionLink).filter(
        models.LoanRepaymentTransactionLink.repayment_id == repayment.id,
    ).first()
    if link:
        linked = cbs_db.query(Transaction).filter(
            Transaction.id == link.source_debit_transaction_id,
            Transaction.account_id.in_(account_ids),
        ).first()
        return [linked] if linked else []

    if repayment.transaction_id:
        linked = cbs_db.query(Transaction).filter(
            Transaction.id == repayment.transaction_id,
            Transaction.account_id.in_(account_ids),
            Transaction.direction_code == "DEBIT",
        ).first()
        if linked:
            return [linked]

    return cbs_db.query(Transaction).filter(
        Transaction.institution_id == loan.institution_id,
        Transaction.account_id.in_(account_ids),
        Transaction.transaction_type_code == "LOAN_REPAYMENT",
        Transaction.direction_code == "DEBIT",
        Transaction.status_code.in_(("POSTED", "COMPLETED")),
        Transaction.amount == repayment.amount,
        Transaction.value_date == repayment.value_date,
        Transaction.narrative.ilike(f"%{loan.loan_number}%"),
    ).order_by(Transaction.created_at.asc()).all()


def _loan_only_repayment_link(
    loans_db: Session,
    cbs_db: Session,
    repayment: models.LoanRepayment,
) -> Optional[models.LoanRepaymentTransactionLink]:
    link = loans_db.query(models.LoanRepaymentTransactionLink).filter(
        models.LoanRepaymentTransactionLink.repayment_id == repayment.id,
    ).first()
    if not link:
        return None
    source_debit = cbs_db.query(Transaction).filter(
        Transaction.id == link.source_debit_transaction_id,
    ).first()
    loan_credit = (
        cbs_db.query(Transaction).filter(
            Transaction.id == link.loan_credit_transaction_id,
        ).first()
        if link.loan_credit_transaction_id
        else None
    )
    return link if not source_debit and not loan_credit else None


def _correction_totals(
    loans_db: Session,
    loan_id: uuid.UUID,
    repayment_id: Optional[uuid.UUID] = None,
    account_transaction_id: Optional[uuid.UUID] = None,
    exclude_id: Optional[uuid.UUID] = None,
) -> Decimal:
    query = loans_db.query(models.LoanRepaymentCorrection).filter(
        models.LoanRepaymentCorrection.loan_id == loan_id,
        models.LoanRepaymentCorrection.status_code.in_(_ACTIVE_CORRECTION_STATUSES),
    )
    if repayment_id:
        query = query.filter(models.LoanRepaymentCorrection.repayment_id == repayment_id)
    if account_transaction_id:
        query = query.filter(
            models.LoanRepaymentCorrection.account_transaction_id == account_transaction_id
        )
    if exclude_id:
        query = query.filter(models.LoanRepaymentCorrection.id != exclude_id)
    return sum((_money(row.amount) for row in query.all()), Decimal("0"))


def _approved_allocation_reversals(
    loans_db: Session,
    repayment_id: uuid.UUID,
    exclude_correction_id: Optional[uuid.UUID] = None,
) -> Dict[uuid.UUID, Dict[str, Decimal]]:
    query = (
        loans_db.query(models.LoanRepaymentCorrectionAllocation)
        .join(
            models.LoanRepaymentCorrection,
            models.LoanRepaymentCorrection.id
            == models.LoanRepaymentCorrectionAllocation.correction_id,
        )
        .filter(
            models.LoanRepaymentCorrection.repayment_id == repayment_id,
            models.LoanRepaymentCorrection.status_code.in_(("PROCESSING", "APPROVED")),
        )
    )
    if exclude_correction_id:
        query = query.filter(
            models.LoanRepaymentCorrection.id != exclude_correction_id
        )
    reversed_by_allocation: Dict[uuid.UUID, Dict[str, Decimal]] = {}
    for row in query.all():
        if not row.original_allocation_id:
            continue
        values = reversed_by_allocation.setdefault(
            row.original_allocation_id,
            {name: Decimal("0") for name in _PAID_COMPONENTS},
        )
        values["principal"] += _money(row.principal_reversed)
        values["interest"] += _money(row.interest_reversed)
        values["fees"] += _money(row.fees_reversed)
        values["penalty"] += _money(row.penalty_reversed)
    return reversed_by_allocation


def _remaining_allocated_amount(
    loans_db: Session,
    repayment: models.LoanRepayment,
    exclude_correction_id: Optional[uuid.UUID] = None,
) -> Decimal:
    allocations = loans_db.query(models.LoanRepaymentAllocation).filter(
        models.LoanRepaymentAllocation.loan_repayment_id == repayment.id
    ).all()
    reversed = _approved_allocation_reversals(
        loans_db, repayment.id, exclude_correction_id=exclude_correction_id
    )
    total = Decimal("0")
    for allocation in allocations:
        restored = reversed.get(allocation.id, {})
        for component in _PAID_COMPONENTS:
            total += max(
                Decimal("0"),
                _money(getattr(allocation, f"{component}_paid"))
                - restored.get(component, Decimal("0")),
            )
    return total.quantize(Decimal("0.0001"))


def _resolve_source_transaction_id(
    loans_db: Session,
    cbs_db: Session,
    loan: models.Loan,
    repayment: models.LoanRepayment,
    accounts: List[Account],
    requested_transaction_id: Optional[uuid.UUID],
) -> uuid.UUID:
    candidates = _source_debit_candidates(loans_db, cbs_db, loan, repayment, accounts)
    if requested_transaction_id:
        if not any(row.id == requested_transaction_id for row in candidates):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="The selected debit is not linked to this repayment.",
            )
        return requested_transaction_id
    if len(candidates) != 1:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "The source debit cannot be matched uniquely. Select the matching posted "
                "account debit from the correction candidates."
            ),
        )
    return candidates[0].id


def list_correction_candidates(
    loans_db: Session,
    cbs_db: Session,
    loan_id: uuid.UUID,
) -> schemas.LoanRepaymentCorrectionCandidates:
    loan = _loan_or_404(loans_db, loan_id)
    accounts = _client_accounts(cbs_db, loan)
    account_by_id = {account.id: account for account in accounts}
    repayments = loans_db.query(models.LoanRepayment).filter(
        models.LoanRepayment.loan_id == loan.id
    ).order_by(models.LoanRepayment.paid_at.desc()).limit(500).all()

    repayment_candidates = []
    linked_source_ids = set()
    for repayment in repayments:
        corrected = _correction_totals(
            loans_db, loan.id, repayment_id=repayment.id
        )
        orphan_link = _loan_only_repayment_link(loans_db, cbs_db, repayment)
        if orphan_link:
            allocated_remaining = _remaining_allocated_amount(loans_db, repayment)
            remaining = max(Decimal("0"), allocated_remaining - corrected)
        else:
            remaining = max(Decimal("0"), _money(repayment.amount) - corrected)
        source_candidates = _source_debit_candidates(
            loans_db, cbs_db, loan, repayment, accounts
        )
        source_ids = [
            row.id for row in source_candidates
            if row.status_code in ("POSTED", "COMPLETED")
        ]
        linked_source_ids.update(source_ids)
        repayment_candidates.append(schemas.LoanRepaymentCandidate(
            repayment_id=repayment.id,
            amount=_money(repayment.amount),
            corrected_amount=corrected,
            remaining_amount=remaining,
            currency_code=repayment.currency_code,
            value_date=repayment.value_date,
            channel_code=repayment.channel_code,
            source_debit_transaction_id=source_ids[0] if len(source_ids) == 1 else None,
            source_debit_candidates=source_ids,
            orphaned=orphan_link is not None and remaining > 0,
        ))

    account_ids = list(account_by_id)
    account_debits = []
    if account_ids:
        transactions = cbs_db.query(Transaction).filter(
            Transaction.institution_id == loan.institution_id,
            Transaction.account_id.in_(account_ids),
            Transaction.transaction_type_code == "LOAN_REPAYMENT",
            Transaction.direction_code == "DEBIT",
            Transaction.status_code.in_(("POSTED", "COMPLETED")),
            Transaction.narrative.ilike(f"%{loan.loan_number}%"),
        ).order_by(Transaction.created_at.desc()).limit(500).all()
        for txn in transactions:
            if txn.id in linked_source_ids:
                continue
            repayment_match = any(
                _money(repayment.amount) == _money(txn.amount)
                and repayment.value_date == txn.value_date
                and (repayment.channel_code or "") == (txn.channel_code or "")
                for repayment in repayments
            )
            if repayment_match:
                continue
            corrected = _correction_totals(
                loans_db, loan.id, account_transaction_id=txn.id
            )
            remaining = max(Decimal("0"), _money(txn.amount) - corrected)
            if remaining <= 0:
                continue
            account = account_by_id.get(txn.account_id)
            if not account:
                continue
            account_debits.append(schemas.LoanRepaymentDebitCandidate(
                transaction_id=txn.id,
                account_id=account.id,
                account_number=account.account_number,
                amount=_money(txn.amount),
                currency_code=txn.currency_code,
                value_date=txn.value_date,
                created_at=txn.created_at,
                channel_code=txn.channel_code,
                narrative=txn.narrative,
                corrected_amount=corrected,
                remaining_amount=remaining,
            ))

    return schemas.LoanRepaymentCorrectionCandidates(
        repayments=repayment_candidates,
        unlinked_account_debits=account_debits,
    )


def list_corrections(
    loans_db: Session,
    loan_id: uuid.UUID,
) -> List[models.LoanRepaymentCorrection]:
    _loan_or_404(loans_db, loan_id)
    return loans_db.query(models.LoanRepaymentCorrection).filter(
        models.LoanRepaymentCorrection.loan_id == loan_id
    ).order_by(models.LoanRepaymentCorrection.requested_at.desc()).limit(500).all()


def request_correction(
    loans_db: Session,
    cbs_db: Session,
    loan_id: uuid.UUID,
    payload: schemas.LoanRepaymentCorrectionCreate,
    requested_by: uuid.UUID,
) -> models.LoanRepaymentCorrection:
    loan = _loan_or_404(loans_db, loan_id)
    if not payload.repayment_id and not payload.account_transaction_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select a recorded repayment or an unlinked loan-repayment debit.",
        )
    if payload.apply_to_loan and payload.repayment_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Applying an existing debit to the loan is only available for an unlinked debit.",
        )
    if payload.reverse_orphan_repayment and (
        not payload.repayment_id
        or payload.account_transaction_id
        or payload.apply_to_loan
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reversing a failed loan-only repayment requires only its repayment ID.",
        )
    accounts = _client_accounts(cbs_db, loan)
    repayment = None
    source_transaction_id = payload.account_transaction_id
    correction_type = "ACCOUNT_DEBIT"
    if payload.repayment_id:
        repayment = loans_db.query(models.LoanRepayment).filter(
            models.LoanRepayment.id == payload.repayment_id,
            models.LoanRepayment.loan_id == loan.id,
        ).with_for_update().first()
        if not repayment:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan repayment not found.")
        correction_type = "REPAYMENT"
        if payload.reverse_orphan_repayment:
            link = _loan_only_repayment_link(loans_db, cbs_db, repayment)
            if not link:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="This repayment is not a loan-only failed posting.",
                )
            source_transaction_id = link.source_debit_transaction_id
            remaining = _remaining_allocated_amount(loans_db, repayment)
            previous = _correction_totals(
                loans_db, loan.id, repayment_id=repayment.id
            )
            amount = _money(payload.amount) if payload.amount is not None else remaining
            if previous or amount != remaining or remaining <= 0:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A loan-only failed repayment can only be reversed once for its full remaining allocation.",
                )
        else:
            source_transaction_id = _resolve_source_transaction_id(
                loans_db,
                cbs_db,
                loan,
                repayment,
                accounts,
                payload.account_transaction_id,
            )
            previous = _correction_totals(
                loans_db, loan.id, repayment_id=repayment.id
            )
            remaining = max(Decimal("0"), _money(repayment.amount) - previous)
            amount = _money(payload.amount) if payload.amount is not None else remaining
            if amount <= 0 or amount > remaining:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Correction amount must not exceed the remaining repayment amount ({remaining}).",
                )
            allocated_remaining = _remaining_allocated_amount(loans_db, repayment)
            reserved_pending = sum(
                (
                    _money(row.amount)
                    for row in loans_db.query(models.LoanRepaymentCorrection).filter(
                        models.LoanRepaymentCorrection.repayment_id == repayment.id,
                        models.LoanRepaymentCorrection.status_code == "PENDING_APPROVAL",
                    ).all()
                ),
                Decimal("0"),
            )
            if amount + reserved_pending > allocated_remaining:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=(
                        "The requested repayment correction exceeds the amount allocated to "
                        "loan components. Use the unlinked-debit correction for any separate "
                        "account overcharge."
                    ),
                )
        if not payload.reverse_orphan_repayment and amount <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Correction amount must be greater than zero.",
            )
    else:
        if payload.account_transaction_id is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select an account debit.")
        txn = cbs_db.query(Transaction).filter(
            Transaction.id == payload.account_transaction_id,
            Transaction.institution_id == loan.institution_id,
            Transaction.transaction_type_code == "LOAN_REPAYMENT",
            Transaction.direction_code == "DEBIT",
            Transaction.status_code.in_(("POSTED", "COMPLETED")),
            Transaction.narrative.ilike(f"%{loan.loan_number}%"),
        ).first()
        if not txn:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Posted loan-repayment debit not found for this loan.",
            )
        correction_type = "REPAYMENT" if payload.apply_to_loan else "ACCOUNT_DEBIT"
        account = next((item for item in accounts if item.id == txn.account_id), None)
        if not account:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="The debit account is not owned by or jointly held by this borrower.",
            )
        matched_repayment = any(
            txn.id in {
                candidate.id
                for candidate in _source_debit_candidates(
                    loans_db, cbs_db, loan, row, accounts
                )
            }
            for row in loans_db.query(models.LoanRepayment).filter(
                models.LoanRepayment.loan_id == loan.id
            ).all()
        )
        if matched_repayment:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This debit may belong to a recorded repayment; request a repayment correction instead.",
            )
        corrected = _correction_totals(
            loans_db, loan.id, account_transaction_id=txn.id
        )
        remaining = max(Decimal("0"), _money(txn.amount) - corrected)
        amount = _money(payload.amount) if payload.amount is not None else remaining
        if amount <= 0 or amount > remaining:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Correction amount must not exceed the remaining debit amount ({remaining}).",
            )

    source = None
    if not payload.reverse_orphan_repayment:
        source = cbs_db.query(Transaction).filter(
            Transaction.id == source_transaction_id
        ).first()
        if (
            not source
            or source.status_code not in ("POSTED", "COMPLETED")
            or source.direction_code != "DEBIT"
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The source debit is not in a reversible posted state.",
            )
    reason = payload.reason.strip()
    if len(reason) < 5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enter a correction reason of at least five characters.",
        )
    if payload.reverse_orphan_repayment:
        currency_code = repayment.currency_code
        correction_reason = f"[LOAN_ONLY_REVERSAL] {reason}"
    else:
        if source is None or source_transaction_id is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The source debit is not available for correction.",
            )
        currency_code = source.currency_code
        correction_reason = reason

    correction = models.LoanRepaymentCorrection(
        institution_id=loan.institution_id,
        loan_id=loan.id,
        repayment_id=repayment.id if repayment else None,
        account_transaction_id=source.id if source else source_transaction_id,
        correction_type_code=correction_type,
        amount=amount,
        currency_code=currency_code,
        reason=correction_reason,
        status_code="PENDING_APPROVAL",
        requested_by=requested_by,
    )
    loans_db.add(correction)
    loans_db.commit()
    loans_db.refresh(correction)
    return correction


def _make_allocation_plan(
    loans_db: Session,
    repayment: models.LoanRepayment,
    correction_id: uuid.UUID,
    amount: Decimal,
) -> List[Tuple[models.LoanRepaymentAllocation, Dict[str, Decimal]]]:
    existing_plan = loans_db.query(models.LoanRepaymentCorrectionAllocation).filter(
        models.LoanRepaymentCorrectionAllocation.correction_id == correction_id
    ).all()
    if existing_plan:
        return [
            (
                loans_db.query(models.LoanRepaymentAllocation).filter(
                    models.LoanRepaymentAllocation.id == row.original_allocation_id
                ).first(),
                {
                    "principal": _money(row.principal_reversed),
                    "interest": _money(row.interest_reversed),
                    "fees": _money(row.fees_reversed),
                    "penalty": _money(row.penalty_reversed),
                },
            )
            for row in existing_plan
        ]

    restored = _approved_allocation_reversals(
        loans_db, repayment.id, exclude_correction_id=correction_id
    )
    allocations = loans_db.query(models.LoanRepaymentAllocation).filter(
        models.LoanRepaymentAllocation.loan_repayment_id == repayment.id
    ).order_by(
        models.LoanRepaymentAllocation.created_at.desc(),
        models.LoanRepaymentAllocation.id.desc(),
    ).all()
    remaining = _money(amount)
    plan: List[Tuple[models.LoanRepaymentAllocation, Dict[str, Decimal]]] = []
    for allocation in allocations:
        values = {name: Decimal("0") for name in _PAID_COMPONENTS}
        prior = restored.get(allocation.id, {})
        for component in _REVERSAL_ORDER:
            available = max(
                Decimal("0"),
                _money(getattr(allocation, f"{component}_paid"))
                - prior.get(component, Decimal("0")),
            )
            reversed_amount = min(remaining, available)
            values[component] = reversed_amount
            remaining -= reversed_amount
        if any(value > 0 for value in values.values()):
            plan.append((allocation, values))
        if remaining <= 0:
            break
    if remaining > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The correction amount is larger than this repayment's unreversed loan allocation.",
        )
    for allocation, values in plan:
        loans_db.add(models.LoanRepaymentCorrectionAllocation(
            correction_id=correction_id,
            original_allocation_id=allocation.id,
            loan_schedule_line_id=allocation.loan_schedule_line_id,
            principal_reversed=values["principal"],
            interest_reversed=values["interest"],
            fees_reversed=values["fees"],
            penalty_reversed=values["penalty"],
        ))
    return plan


def _get_correction_account(cbs_db: Session, txn: Transaction) -> Account:
    account = cbs_db.query(Account).filter(Account.id == txn.account_id).first()
    if not account:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repayment account no longer exists.")
    return account


def _posted_correction_transaction(
    cbs_db: Session,
    account: Account,
    correction: models.LoanRepaymentCorrection,
    amount: Decimal,
    direction: str,
    leg: str,
    created_by: uuid.UUID,
) -> Transaction:
    reference = f"LRC-{correction.id.hex[:20].upper()}-{leg}"
    existing = cbs_db.query(Transaction).filter(
        Transaction.institution_id == correction.institution_id,
        Transaction.external_reference == reference,
    ).first()
    if existing:
        if (
            existing.account_id != account.id
            or existing.direction_code != direction
            or _money(existing.amount) != _money(amount)
            or existing.status_code not in ("POSTED", "COMPLETED")
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An existing correction transaction does not match this request.",
            )
        return existing

    return create_transaction(
        cbs_db,
        TransactionCreate(
            institution_id=correction.institution_id,
            branch_id=account.branch_id,
            account_id=account.id,
            transaction_type_code="LOAN_REPAYMENT_CORRECTION",
            channel_code="SYSTEM_LOAN_CORRECTION",
            direction_code=direction,
            amount=amount,
            currency_code=correction.currency_code,
            narrative=f"Loan repayment correction {correction.id}",
            description=correction.reason,
            value_date=date.today(),
            external_reference=reference,
            created_by=created_by,
            auto_post=True,
        ),
        auto_commit=False,
    )


def _find_coa(
    cbs_db: Session,
    institution_id: uuid.UUID,
    codes: Tuple[str, ...] = (),
    category: Optional[str] = None,
) -> Optional[ChartOfAccount]:
    query = cbs_db.query(ChartOfAccount).filter(
        ChartOfAccount.institution_id == institution_id,
        ChartOfAccount.is_postable == True,
        ChartOfAccount.is_active == True,
    )
    if codes:
        query = query.filter(ChartOfAccount.code.in_(codes))
    if category:
        query = query.filter(ChartOfAccount.account_category_code == category)
    return query.order_by(ChartOfAccount.code.asc()).first()


def _post_repayment_correction_journal(
    cbs_db: Session,
    loan: models.Loan,
    repayment: models.LoanRepayment,
    correction: models.LoanRepaymentCorrection,
    source_account: Account,
    refund_txn: Transaction,
    plan: List[Tuple[models.LoanRepaymentAllocation, Dict[str, Decimal]]],
) -> None:
    if cbs_db.query(JournalEntry).filter(JournalEntry.transaction_id == refund_txn.id).first():
        return
    totals = {name: Decimal("0") for name in _PAID_COMPONENTS}
    for _, values in plan:
        for component in _PAID_COMPONENTS:
            totals[component] += values[component]
    allocated_total = sum(totals.values(), Decimal("0")).quantize(Decimal("0.0001"))
    if allocated_total != _money(correction.amount):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The repayment amount does not match its loan allocation; journal correction was not posted.",
        )

    deposit_gl = None
    if source_account.gl_account_id:
        deposit_gl = cbs_db.query(ChartOfAccount).filter(
            ChartOfAccount.id == source_account.gl_account_id,
            ChartOfAccount.is_postable == True,
            ChartOfAccount.is_active == True,
        ).first()
    if not deposit_gl and source_account.account_product_id:
        account_product = cbs_db.query(AccountProduct).filter(
            AccountProduct.id == source_account.account_product_id
        ).first()
        if account_product and account_product.gl_account_id:
            deposit_gl = cbs_db.query(ChartOfAccount).filter(
                ChartOfAccount.id == account_product.gl_account_id,
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).first()
    if not deposit_gl:
        deposit_gl = _find_coa(
            cbs_db, loan.institution_id, category="LIABILITY"
        )

    product = getattr(loan, "product", None)
    portfolio_gl_id = getattr(product, "portfolio_gl_account_id", None)
    interest_gl_id = getattr(product, "interest_income_gl_account_id", None)
    fee_gl_id = getattr(product, "fee_income_gl_account_id", None)
    if not portfolio_gl_id and totals["principal"] > 0:
        portfolio = _find_coa(cbs_db, loan.institution_id, ("1210", "1220", "1230", "1200"))
        portfolio_gl_id = portfolio.id if portfolio else None
    if not interest_gl_id and totals["interest"] > 0:
        interest = _find_coa(cbs_db, loan.institution_id, ("4011", "4012", "4013", "4010"))
        interest_gl_id = interest.id if interest else None
    if not fee_gl_id and (totals["fees"] > 0 or totals["penalty"] > 0):
        fee_income = _find_coa(cbs_db, loan.institution_id, ("4120", "4100", "4110", "4220"))
        fee_gl_id = fee_income.id if fee_income else None

    required = [
        (deposit_gl, "deposit liability"),
        (cbs_db.query(ChartOfAccount).filter(ChartOfAccount.id == portfolio_gl_id).first() if portfolio_gl_id else None, "loan portfolio"),
        (cbs_db.query(ChartOfAccount).filter(ChartOfAccount.id == interest_gl_id).first() if interest_gl_id else None, "interest income"),
        (cbs_db.query(ChartOfAccount).filter(ChartOfAccount.id == fee_gl_id).first() if fee_gl_id else None, "fee and penalty income"),
    ]
    missing = [
        label for account, label in required
        if not account and (
            (label == "deposit liability")
            or (label == "loan portfolio" and totals["principal"] > 0)
            or (label == "interest income" and totals["interest"] > 0)
            or (label == "fee and penalty income" and totals["fees"] + totals["penalty"] > 0)
        )
    ]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot post correction journal; missing active GL account(s): {', '.join(missing)}.",
        )

    entry = JournalEntry(
        institution_id=loan.institution_id,
        branch_id=loan.branch_id,
        transaction_id=refund_txn.id,
        entry_number=f"JE-LRC-{correction.id.hex[:8].upper()}",
        entry_date=refund_txn.value_date or date.today(),
        description=f"Loan repayment correction {loan.loan_number}: {correction.reason}",
        currency_code=loan.currency_code,
        status_code="DRAFT",
        created_by=correction.approved_by,
    )
    cbs_db.add(entry)
    cbs_db.flush()
    line_number = 1
    debit_components = (
        (portfolio_gl_id, totals["principal"], "Loan principal restored"),
        (interest_gl_id, totals["interest"], "Loan interest restored"),
        (fee_gl_id, totals["fees"], "Loan fees restored"),
        (fee_gl_id, totals["penalty"], "Loan penalties restored"),
    )
    for gl_id, amount, narrative in debit_components:
        if amount <= 0:
            continue
        cbs_db.add(JournalEntryLine(
            journal_entry_id=entry.id,
            gl_account_id=gl_id,
            line_number=line_number,
            debit_amount=amount,
            credit_amount=Decimal("0"),
            narrative=f"{narrative} - {loan.loan_number}",
        ))
        line_number += 1
    cbs_db.add(JournalEntryLine(
        journal_entry_id=entry.id,
        gl_account_id=deposit_gl.id,
        line_number=line_number,
        debit_amount=Decimal("0"),
        credit_amount=correction.amount,
        narrative=f"Borrower deposit refund - {loan.loan_number}",
    ))
    cbs_db.flush()
    _post_lines_to_general_ledger(cbs_db, entry)


def _apply_allocation_reversal(
    loans_db: Session,
    correction: models.LoanRepaymentCorrection,
    loan: models.Loan,
    update_loan_totals: bool = True,
) -> None:
    plan_rows = loans_db.query(models.LoanRepaymentCorrectionAllocation).filter(
        models.LoanRepaymentCorrectionAllocation.correction_id == correction.id
    ).all()
    current_schedule = loans_db.query(models.LoanPaymentSchedule).filter(
        models.LoanPaymentSchedule.loan_id == loan.id,
        models.LoanPaymentSchedule.is_current == True,
    ).first()
    principal = interest = fees = penalty = Decimal("0")
    for row in plan_rows:
        source_line = loans_db.query(models.LoanScheduleLine).filter(
            models.LoanScheduleLine.id == row.loan_schedule_line_id
        ).first() if row.loan_schedule_line_id else None
        line = _current_schedule_line_for_reversal(
            loans_db,
            current_schedule,
            source_line,
        )
        if line:
            for component, field in (
                ("principal", "principal_paid"),
                ("interest", "interest_paid"),
                ("fees", "fees_paid"),
                ("penalty", "penalty_paid"),
            ):
                reversal = _money(getattr(row, f"{component}_reversed"))
                current = _money(getattr(line, field))
                if reversal > current:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="The schedule allocation changed after this correction was requested.",
                    )
                setattr(line, field, current - reversal)
            due_components = (
                (line.principal_due, line.principal_paid),
                (line.interest_due, line.interest_paid),
                (line.fees_due, line.fees_paid),
                (line.penalty_due, line.penalty_paid),
            )
            if all(_money(paid) >= _money(due) for due, paid in due_components):
                line.status_code = "PAID"
            elif any(_money(value) > 0 for value in (
                line.principal_paid, line.interest_paid, line.fees_paid, line.penalty_paid
            )):
                line.status_code = "PARTIALLY_PAID"
            elif line.due_date < date.today():
                line.status_code = "OVERDUE"
                line.days_past_due = max(line.days_past_due or 0, (date.today() - line.due_date).days)
            else:
                line.status_code = "PENDING"
                line.days_past_due = 0
            if line.status_code != "PAID":
                line.paid_at = None
        principal += _money(row.principal_reversed)
        interest += _money(row.interest_reversed)
        fees += _money(row.fees_reversed)
        penalty += _money(row.penalty_reversed)

    if update_loan_totals:
        principal_reversed = min(principal, _money(loan.total_principal_paid))
        interest_reversed = min(interest, _money(loan.total_interest_paid))
        fees_reversed = min(fees, _money(loan.total_fees_paid))
        penalty_reversed = min(penalty, _money(loan.total_penalty_paid))
        loan.total_principal_paid = max(
            Decimal("0"), _money(loan.total_principal_paid) - principal_reversed
        )
        loan.total_interest_paid = max(
            Decimal("0"), _money(loan.total_interest_paid) - interest_reversed
        )
        loan.total_fees_paid = max(
            Decimal("0"), _money(loan.total_fees_paid) - fees_reversed
        )
        loan.total_penalty_paid = max(
            Decimal("0"), _money(loan.total_penalty_paid) - penalty_reversed
        )
        loan.outstanding_principal = max(
            Decimal("0"), _money(loan.principal_amount) - _money(loan.total_principal_paid)
        )
        loan.outstanding_interest = (
            _money(loan.outstanding_interest) + interest_reversed + penalty_reversed
        )

    loans_db.flush()
    overdue_lines = []
    if current_schedule:
        overdue_lines = loans_db.query(models.LoanScheduleLine).filter(
            models.LoanScheduleLine.loan_payment_schedule_id == current_schedule.id,
            models.LoanScheduleLine.status_code != "PAID",
            models.LoanScheduleLine.due_date < date.today(),
        ).all()
    if overdue_lines:
        loan.status_code = "OVERDUE"
        loan.days_past_due = max(
            (date.today() - line.due_date).days for line in overdue_lines
        )
    elif loan.status_code == "CLOSED" and (
        _money(loan.outstanding_principal) > 0
        or _money(loan.outstanding_interest) > 0
        or fees_reversed > 0
    ):
        loan.status_code = "ACTIVE"
        loan.closed_at = None


def _current_schedule_line_for_reversal(
    loans_db: Session,
    current_schedule: Optional[models.LoanPaymentSchedule],
    source_line: Optional[models.LoanScheduleLine],
) -> Optional[models.LoanScheduleLine]:
    if not source_line or not current_schedule:
        return source_line
    if source_line.loan_payment_schedule_id == current_schedule.id:
        return source_line
    line = loans_db.query(models.LoanScheduleLine).filter(
        models.LoanScheduleLine.loan_payment_schedule_id == current_schedule.id,
        models.LoanScheduleLine.installment_number == source_line.installment_number,
    ).with_for_update().first()
    if not line:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The active schedule is missing an installment needed by this correction.",
        )
    return line


def _reject_same_maker(correction: models.LoanRepaymentCorrection, user_id: uuid.UUID) -> None:
    if correction.requested_by == user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The requester cannot approve or reject their own repayment correction.",
        )


def _approve_unlinked_debit_application(
    loans_db: Session,
    cbs_db: Session,
    loan: models.Loan,
    correction: models.LoanRepaymentCorrection,
    source_txn: Transaction,
    approved_by: uuid.UUID,
) -> models.LoanRepaymentCorrection:
    from app.loans.services import repay_loan

    marker = f"SUPERVISED_LOAN_CORRECTION:{correction.id}"
    repayment = loans_db.query(models.LoanRepayment).filter(
        models.LoanRepayment.loan_id == loan.id,
        models.LoanRepayment.notes.ilike(f"%{marker}%"),
    ).first()
    if repayment:
        if (
            _money(repayment.amount) != _money(correction.amount)
            or repayment.value_date != source_txn.value_date
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An existing repayment does not match this correction request.",
            )
        link = loans_db.query(models.LoanRepaymentTransactionLink).filter(
            models.LoanRepaymentTransactionLink.repayment_id == repayment.id,
            models.LoanRepaymentTransactionLink.source_debit_transaction_id == source_txn.id,
        ).first()
        if not link:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The repayment exists but is not linked to the selected debit.",
            )
        if link.loan_credit_transaction_id and not cbs_db.query(Transaction).filter(
            Transaction.id == link.loan_credit_transaction_id,
            Transaction.status_code.in_(("POSTED", "COMPLETED")),
        ).first():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The loan-side credit is not posted; manual reconciliation is required.",
            )
    else:
        loan_id_value = loan.id
        source_transaction_id = source_txn.id
        source_account_id = source_txn.account_id
        source_value_date = source_txn.value_date
        if (
            not isinstance(loan_id_value, uuid.UUID)
            or not isinstance(source_transaction_id, uuid.UUID)
            or not isinstance(source_account_id, uuid.UUID)
            or not isinstance(source_value_date, date)
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The selected debit or loan is missing required payment details.",
            )
        repayment = repay_loan(
            loans_db,
            loan_id_value,
            schemas.LoanRepaymentCreate(
                amount=_money(correction.amount),
                currency_code=correction.currency_code,
                repayment_account_id=source_account_id,
                channel_code="SYSTEM_LOAN_CORRECTION",
                notes=f"{marker} · {correction.reason}",
                created_by=approved_by,
            ),
            cbs_db=cbs_db,
            value_date=source_value_date,
            existing_debit_transaction_id=source_transaction_id,
            commit=False,
        )
        link = loans_db.query(models.LoanRepaymentTransactionLink).filter(
            models.LoanRepaymentTransactionLink.repayment_id == repayment.id,
            models.LoanRepaymentTransactionLink.source_debit_transaction_id == source_txn.id,
        ).first()
        if not link:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="The repayment posted without its source-debit link.",
            )

    correction.loan_account_transaction_id = link.loan_credit_transaction_id
    correction.status_code = "APPROVED"
    correction.approved_by = approved_by
    correction.approved_at = datetime.utcnow()
    correction.last_error = None
    loans_db.commit()
    loans_db.refresh(correction)
    return correction


def _approve_loan_only_repayment_reversal(
    loans_db: Session,
    loan: models.Loan,
    correction: models.LoanRepaymentCorrection,
    approved_by: uuid.UUID,
) -> models.LoanRepaymentCorrection:
    _apply_allocation_reversal(loans_db, correction, loan)
    correction.status_code = "APPROVED"
    correction.approved_by = approved_by
    correction.approved_at = datetime.utcnow()
    correction.last_error = None
    loans_db.commit()
    loans_db.refresh(correction)
    return correction


def approve_correction(
    loans_db: Session,
    cbs_db: Session,
    loan_id: uuid.UUID,
    correction_id: uuid.UUID,
    approved_by: uuid.UUID,
) -> models.LoanRepaymentCorrection:
    from app.loans.services import (
        _require_atomic_repayment_sessions,
        _validate_repayment_two_phase_support,
    )

    _require_atomic_repayment_sessions(loans_db, cbs_db)
    _validate_repayment_two_phase_support(loans_db)
    correction = loans_db.query(models.LoanRepaymentCorrection).filter(
        models.LoanRepaymentCorrection.id == correction_id,
        models.LoanRepaymentCorrection.loan_id == loan_id,
    ).with_for_update().first()
    if not correction:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Correction request not found.")
    _reject_same_maker(correction, approved_by)
    if correction.status_code == "APPROVED":
        return correction
    if correction.status_code not in ("PENDING_APPROVAL", "PROCESSING"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot approve a correction in state {correction.status_code}.",
        )

    loan = _loan_or_404(loans_db, loan_id)
    repayment = None
    plan = []
    if correction.repayment_id:
        repayment = loans_db.query(models.LoanRepayment).filter(
            models.LoanRepayment.id == correction.repayment_id,
            models.LoanRepayment.loan_id == loan.id,
        ).with_for_update().first()
        if not repayment:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Original repayment not found.")
        plan = _make_allocation_plan(
            loans_db, repayment, correction.id, _money(correction.amount)
        )
    if correction.status_code == "PENDING_APPROVAL":
        correction.status_code = "PROCESSING"
        correction.approved_by = approved_by

    source_txn = cbs_db.query(Transaction).filter(
        Transaction.id == correction.account_transaction_id,
        Transaction.institution_id == correction.institution_id,
    ).with_for_update().first()
    if (
        not source_txn
        and repayment
        and correction.correction_type_code == "REPAYMENT"
        and correction.reason.startswith("[LOAN_ONLY_REVERSAL] ")
    ):
        link = _loan_only_repayment_link(loans_db, cbs_db, repayment)
        if link and link.source_debit_transaction_id == correction.account_transaction_id:
            return _approve_loan_only_repayment_reversal(
                loans_db,
                loan,
                correction,
                approved_by,
            )
    if (
        not source_txn
        or source_txn.direction_code != "DEBIT"
        or source_txn.transaction_type_code != "LOAN_REPAYMENT"
    ):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Original debit is missing or invalid.")
    if source_txn.status_code not in ("POSTED", "COMPLETED", "REVERSED"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Original debit is not posted.")
    if source_txn.status_code == "REVERSED" and not cbs_db.query(Transaction).filter(
        Transaction.institution_id == correction.institution_id,
        Transaction.external_reference == f"LRC-{correction.id.hex[:20].upper()}-CASA",
    ).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Original debit has already been reversed.")

    source_account = _get_correction_account(cbs_db, source_txn)
    if source_account.institution_id != loan.institution_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Correction account institution mismatch.")
    other_corrections = _correction_totals(
        loans_db,
        loan.id,
        account_transaction_id=source_txn.id,
        exclude_id=correction.id,
    )
    if other_corrections + _money(correction.amount) > _money(source_txn.amount):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The correction requests exceed the remaining source-debit amount.",
        )
    if correction.correction_type_code == "REPAYMENT" and correction.repayment_id is None:
        try:
            return _approve_unlinked_debit_application(
                loans_db,
                cbs_db,
                loan,
                correction,
                source_txn,
                approved_by,
            )
        except Exception:
            loans_db.rollback()
            raise

    refund_txn = _posted_correction_transaction(
        cbs_db,
        source_account,
        correction,
        _money(correction.amount),
        "CREDIT",
        "CASA",
        approved_by,
    )

    loan_account_txn = None
    if repayment:
        link = loans_db.query(models.LoanRepaymentTransactionLink).filter(
            models.LoanRepaymentTransactionLink.repayment_id == repayment.id
        ).first()
        loan_credit_id = link.loan_credit_transaction_id if link else None
        if not loan_credit_id and repayment.transaction_id != source_txn.id:
            possible_credit = cbs_db.query(Transaction).filter(
                Transaction.id == repayment.transaction_id,
                Transaction.direction_code == "CREDIT",
                Transaction.transaction_type_code == "LOAN_REPAYMENT",
            ).first() if repayment.transaction_id else None
            loan_credit_id = possible_credit.id if possible_credit else None
        if loan_credit_id and loan.account_id:
            loan_account = cbs_db.query(Account).filter(Account.id == loan.account_id).first()
            if not loan_account:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Loan account no longer exists.")
            loan_account_txn = _posted_correction_transaction(
                cbs_db,
                loan_account,
                correction,
                _money(correction.amount),
                "DEBIT",
                "LOAN",
                approved_by,
            )
        _post_repayment_correction_journal(
            cbs_db,
            loan,
            repayment,
            correction,
            source_account,
            refund_txn,
            plan,
        )

    corrected_total = _correction_totals(
        loans_db,
        loan.id,
        account_transaction_id=source_txn.id,
    )
    if corrected_total >= _money(source_txn.amount):
        source_txn.status_code = "REVERSED"
    cbs_db.flush()

    try:
        if repayment:
            _apply_allocation_reversal(loans_db, correction, loan)
        correction.refund_transaction_id = refund_txn.id
        correction.loan_account_transaction_id = loan_account_txn.id if loan_account_txn else None
        correction.status_code = "APPROVED"
        correction.approved_by = approved_by
        correction.approved_at = datetime.utcnow()
        correction.last_error = None
        loans_db.commit()
        loans_db.refresh(correction)
        return correction
    except Exception:
        loans_db.rollback()
        raise


def reject_correction(
    loans_db: Session,
    loan_id: uuid.UUID,
    correction_id: uuid.UUID,
    rejected_by: uuid.UUID,
    reason: str,
) -> models.LoanRepaymentCorrection:
    correction = loans_db.query(models.LoanRepaymentCorrection).filter(
        models.LoanRepaymentCorrection.id == correction_id,
        models.LoanRepaymentCorrection.loan_id == loan_id,
    ).with_for_update().first()
    if not correction:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Correction request not found.")
    _reject_same_maker(correction, rejected_by)
    if correction.status_code != "PENDING_APPROVAL":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot reject a correction in state {correction.status_code}.",
        )
    correction.status_code = "REJECTED"
    correction.rejected_by = rejected_by
    correction.rejected_at = datetime.utcnow()
    correction.rejection_reason = reason.strip()
    loans_db.commit()
    loans_db.refresh(correction)
    return correction
