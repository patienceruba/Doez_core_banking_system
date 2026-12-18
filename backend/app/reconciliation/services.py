"""
Reconciliation Module — Business Logic / Service Layer
"""
from __future__ import annotations
from datetime import datetime
from decimal import Decimal
from typing import List, Optional, Any
import uuid

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.reconciliation.models import (
    ReconciliationRule, ReconciliationAccount, ReconciliationBatch,
    ReconciliationItem, ReconciliationMatch,
    ReconciliationException, ReconciliationAdjustment,
)
from app.reconciliation.schemas import (
    ReconciliationRuleCreate, ReconciliationRuleUpdate,
    ReconciliationAccountCreate, ReconciliationAccountUpdate,
    ReconciliationBatchCreate, ReconciliationBatchStatusUpdate,
    ReconciliationItemCreate,
    ReconciliationMatchCreate,
    ReconciliationExceptionCreate, ExceptionResolveRequest,
    ReconciliationAdjustmentCreate,
)

RECONCILIATION_TRANSACTION_STATUSES = (
    "POSTED",
    "SUCCESS",
    "APPROVED",
    "COMPLETED",
    "REVERSED",
)


# ══════════════════════════════════════════════════════════════
#  Rules
# ══════════════════════════════════════════════════════════════

def create_rule(db: Session, payload: ReconciliationRuleCreate) -> ReconciliationRule:
    rule = ReconciliationRule(**payload.model_dump())
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return rule


def list_rules(db: Session, institution_id: Optional[uuid.UUID] = None, active_only: bool = False) -> List[ReconciliationRule]:
    q = db.query(ReconciliationRule)
    if institution_id:
        q = q.filter(ReconciliationRule.institution_id == institution_id)
    if active_only:
        q = q.filter(ReconciliationRule.is_active == True)
    return q.order_by(ReconciliationRule.priority, ReconciliationRule.name).all()


def get_rule(db: Session, rule_id: uuid.UUID) -> ReconciliationRule:
    rule = db.query(ReconciliationRule).filter(ReconciliationRule.id == rule_id).first()
    if not rule:
        raise HTTPException(status_code=404, detail="Reconciliation rule not found")
    return rule


def update_rule(db: Session, rule_id: uuid.UUID, payload: ReconciliationRuleUpdate) -> ReconciliationRule:
    rule = get_rule(db, rule_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(rule, field, val)
    db.commit()
    db.refresh(rule)
    return rule


# ══════════════════════════════════════════════════════════════
#  Reconciliation Accounts
# ══════════════════════════════════════════════════════════════

def create_recon_account(db: Session, payload: ReconciliationAccountCreate) -> ReconciliationAccount:
    if not payload.account_id and not payload.gl_account_id:
        raise HTTPException(status_code=422, detail="At least one of account_id or gl_account_id is required")
    acct = ReconciliationAccount(**payload.model_dump())
    db.add(acct)
    db.commit()
    db.refresh(acct)
    return acct


def list_recon_accounts(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    active_only: bool = False,
) -> List[ReconciliationAccount]:
    q = db.query(ReconciliationAccount)
    if institution_id:
        q = q.filter(ReconciliationAccount.institution_id == institution_id)
    if active_only:
        q = q.filter(ReconciliationAccount.is_active == True)
    return q.order_by(ReconciliationAccount.name).all()


def get_recon_account(db: Session, acct_id: uuid.UUID) -> ReconciliationAccount:
    acct = db.query(ReconciliationAccount).filter(ReconciliationAccount.id == acct_id).first()
    if not acct:
        raise HTTPException(status_code=404, detail="Reconciliation account not found")
    return acct


def update_recon_account(db: Session, acct_id: uuid.UUID, payload: ReconciliationAccountUpdate) -> ReconciliationAccount:
    acct = get_recon_account(db, acct_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(acct, field, val)
    db.commit()
    db.refresh(acct)
    return acct


# ══════════════════════════════════════════════════════════════
#  Batches
# ══════════════════════════════════════════════════════════════

def create_batch(db: Session, payload: ReconciliationBatchCreate) -> ReconciliationBatch:
    get_recon_account(db, payload.reconciliation_account_id)
    batch = ReconciliationBatch(**payload.model_dump())
    db.add(batch)
    db.commit()
    db.refresh(batch)
    return batch


def get_batch(db: Session, batch_id: uuid.UUID) -> ReconciliationBatch:
    batch = db.query(ReconciliationBatch).filter(ReconciliationBatch.id == batch_id).first()
    if not batch:
        raise HTTPException(status_code=404, detail="Reconciliation batch not found")
    return batch


def list_batches(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    recon_account_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[ReconciliationBatch]:
    q = db.query(ReconciliationBatch)
    if institution_id:
        q = q.filter(ReconciliationBatch.institution_id == institution_id)
    if recon_account_id:
        q = q.filter(ReconciliationBatch.reconciliation_account_id == recon_account_id)
    if status_code:
        q = q.filter(ReconciliationBatch.status_code == status_code)
    return q.order_by(ReconciliationBatch.batch_date.desc()).offset(offset).limit(limit).all()


def update_batch_status(db: Session, batch_id: uuid.UUID, payload: ReconciliationBatchStatusUpdate) -> ReconciliationBatch:
    batch = get_batch(db, batch_id)
    batch.status_code = payload.status_code
    if payload.reconciled_by:
        batch.reconciled_by = payload.reconciled_by
        batch.reconciled_at = datetime.utcnow()
    if payload.notes:
        batch.notes = payload.notes
    if payload.status_code in ("COMPLETED", "APPROVED"):
        batch.completed_at = datetime.utcnow()
    db.commit()
    db.refresh(batch)
    return batch


def _recalc_batch_counters(db: Session, batch_id: uuid.UUID) -> None:
    """Recompute batch counters from items — called after bulk import or match."""
    batch = get_batch(db, batch_id)
    items = db.query(ReconciliationItem).filter(ReconciliationItem.reconciliation_batch_id == batch_id).all()
    total = len(items)
    matched = sum(1 for i in items if i.status_code == "MATCHED")
    unmatched = total - matched
    matched_amt = sum(abs(i.amount) for i in items if i.status_code == "MATCHED")
    unmatched_amt = sum(abs(i.amount) for i in items if i.status_code != "MATCHED")
    exceptions = db.query(ReconciliationException).filter(
        ReconciliationException.reconciliation_batch_id == batch_id,
        ReconciliationException.status_code == "OPEN",
    ).count()

    batch.total_items = total
    batch.matched_items = matched
    batch.unmatched_items = unmatched
    batch.matched_amount = matched_amt
    batch.unmatched_amount = unmatched_amt
    batch.variance_amount = unmatched_amt
    batch.exception_count = exceptions
    db.commit()


# ══════════════════════════════════════════════════════════════
#  Items
# ══════════════════════════════════════════════════════════════

def add_item(db: Session, payload: ReconciliationItemCreate) -> ReconciliationItem:
    get_batch(db, payload.reconciliation_batch_id)
    item = ReconciliationItem(**payload.model_dump())
    db.add(item)
    db.commit()
    # update batch total_items counter
    db.query(ReconciliationBatch).filter(
        ReconciliationBatch.id == payload.reconciliation_batch_id
    ).update({"total_items": ReconciliationBatch.total_items + 1,
               "unmatched_items": ReconciliationBatch.unmatched_items + 1})
    db.commit()
    db.refresh(item)
    return item


def bulk_add_items(db: Session, items: List[ReconciliationItemCreate]) -> List[ReconciliationItem]:
    """Import multiple statement lines in one call."""
    if not items:
        return []
    batch_id = items[0].reconciliation_batch_id
    get_batch(db, batch_id)
    records = [ReconciliationItem(**i.model_dump()) for i in items]
    db.add_all(records)
    db.commit()
    _recalc_batch_counters(db, batch_id)
    return records


def list_items(
    db: Session,
    batch_id: uuid.UUID,
    item_source_code: Optional[str] = None,
    status_code: Optional[str] = None,
) -> List[ReconciliationItem]:
    q = db.query(ReconciliationItem).filter(ReconciliationItem.reconciliation_batch_id == batch_id)
    if item_source_code:
        q = q.filter(ReconciliationItem.item_source_code == item_source_code)
    if status_code:
        q = q.filter(ReconciliationItem.status_code == status_code)
    return q.order_by(ReconciliationItem.source_date).all()


def get_item(db: Session, item_id: uuid.UUID) -> ReconciliationItem:
    item = db.query(ReconciliationItem).filter(ReconciliationItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Reconciliation item not found")
    return item


# ══════════════════════════════════════════════════════════════
#  Matches
# ══════════════════════════════════════════════════════════════

def create_match(db: Session, payload: ReconciliationMatchCreate) -> ReconciliationMatch:
    if payload.internal_item_id == payload.external_item_id:
        raise HTTPException(status_code=422, detail="internal_item_id and external_item_id must differ")

    match = ReconciliationMatch(**payload.model_dump())
    db.add(match)

    # Mark both items as MATCHED
    for item_id in (payload.internal_item_id, payload.external_item_id):
        db.query(ReconciliationItem).filter(ReconciliationItem.id == item_id).update(
            {"status_code": "MATCHED", "matched_at": datetime.utcnow()}
        )

    db.commit()
    _recalc_batch_counters(db, payload.reconciliation_batch_id)
    db.refresh(match)
    return match


def list_matches(db: Session, batch_id: uuid.UUID) -> List[ReconciliationMatch]:
    return (
        db.query(ReconciliationMatch)
        .filter(ReconciliationMatch.reconciliation_batch_id == batch_id)
        .order_by(ReconciliationMatch.matched_at.desc())
        .all()
    )


def unmatch(db: Session, match_id: uuid.UUID) -> None:
    """Revert a match, restoring both items to UNMATCHED."""
    match = db.query(ReconciliationMatch).filter(ReconciliationMatch.id == match_id).first()
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    batch_id = match.reconciliation_batch_id
    for item_id in (match.internal_item_id, match.external_item_id):
        db.query(ReconciliationItem).filter(ReconciliationItem.id == item_id).update(
            {"status_code": "UNMATCHED", "matched_at": None}
        )
    db.delete(match)
    db.commit()
    _recalc_batch_counters(db, batch_id)


# ══════════════════════════════════════════════════════════════
#  Exceptions
# ══════════════════════════════════════════════════════════════

def flag_exception(db: Session, payload: ReconciliationExceptionCreate) -> ReconciliationException:
    exc = ReconciliationException(**payload.model_dump())
    db.add(exc)
    db.commit()
    _recalc_batch_counters(db, payload.reconciliation_batch_id)
    db.refresh(exc)
    return exc


def list_exceptions(
    db: Session,
    batch_id: uuid.UUID,
    status_code: Optional[str] = None,
) -> List[ReconciliationException]:
    q = db.query(ReconciliationException).filter(
        ReconciliationException.reconciliation_batch_id == batch_id
    )
    if status_code:
        q = q.filter(ReconciliationException.status_code == status_code)
    return q.order_by(ReconciliationException.created_at.desc()).all()


def resolve_exception(
    db: Session,
    exception_id: uuid.UUID,
    payload: ExceptionResolveRequest,
) -> ReconciliationException:
    exc = db.query(ReconciliationException).filter(ReconciliationException.id == exception_id).first()
    if not exc:
        raise HTTPException(status_code=404, detail="Exception not found")
    exc.status_code = "RESOLVED"
    exc.resolved_by = payload.resolved_by
    exc.resolved_at = datetime.utcnow()
    exc.resolution_notes = payload.resolution_notes
    db.commit()
    _recalc_batch_counters(db, exc.reconciliation_batch_id)
    db.refresh(exc)
    return exc


# ══════════════════════════════════════════════════════════════
#  Adjustments
# ══════════════════════════════════════════════════════════════

def create_adjustment(db: Session, payload: ReconciliationAdjustmentCreate) -> ReconciliationAdjustment:
    adj = ReconciliationAdjustment(
        **payload.model_dump(),
        adjusted_at=datetime.utcnow() if payload.adjusted_by else None,
    )
    db.add(adj)
    db.commit()
    db.refresh(adj)
    return adj


def list_adjustments(db: Session, batch_id: uuid.UUID) -> List[ReconciliationAdjustment]:
    return db.query(ReconciliationAdjustment).filter(
        ReconciliationAdjustment.reconciliation_batch_id == batch_id
    ).order_by(ReconciliationAdjustment.created_at.desc()).all()


def post_adjustment(db: Session, adjustment_id: uuid.UUID) -> ReconciliationAdjustment:
    adj = db.query(ReconciliationAdjustment).filter(ReconciliationAdjustment.id == adjustment_id).first()
    if not adj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Adjustment not found")
    adj.status_code = "POSTED"
    adj.posted_at = datetime.utcnow()
    if adj.reconciliation_exception_id:
        exc = db.query(ReconciliationException).filter(ReconciliationException.id == adj.reconciliation_exception_id).first()
        if exc:
            exc.status_code = "RESOLVED"
            exc.resolved_at = datetime.utcnow()
            exc.resolution_notes = f"Auto-resolved by posted adjustment {adj.adjustment_number}"
    db.commit()
    db.refresh(adj)
    return adj


def delete_rule(db: Session, rule_id: uuid.UUID) -> None:
    rule = get_rule(db, rule_id)
    db.delete(rule)
    db.commit()


def delete_recon_account(db: Session, acct_id: uuid.UUID) -> None:
    acct = get_recon_account(db, acct_id)
    db.delete(acct)
    db.commit()


def delete_batch(db: Session, batch_id: uuid.UUID) -> None:
    batch = get_batch(db, batch_id)
    db.delete(batch)
    db.commit()


def delete_item(db: Session, item_id: uuid.UUID) -> None:
    item = get_item(db, item_id)
    batch_id = item.reconciliation_batch_id
    db.delete(item)
    db.commit()
    _recalc_batch_counters(db, batch_id)


# ══════════════════════════════════════════════════════════════
#  CBS Auto-Population & Non-Destructive Suggestion Engine
# ══════════════════════════════════════════════════════════════

def populate_cbs_items_for_batch(
    db: Session,
    batch_id: uuid.UUID,
    clear_existing_internal: bool = False,
) -> List[ReconciliationItem]:
    """
    Auto-populates internal CBS transactions / GL entries for the batch's reconciliation account and period.
    Does not modify external statements or existing matches.
    """
    batch = get_batch(db, batch_id)
    recon_acct = get_recon_account(db, batch.reconciliation_account_id)

    if clear_existing_internal:
        db.query(ReconciliationItem).filter(
            ReconciliationItem.reconciliation_batch_id == batch_id,
            ReconciliationItem.item_source_code == "INTERNAL",
            ReconciliationItem.status_code == "UNMATCHED",
        ).delete(synchronize_session=False)
        db.commit()

    # Get already imported transaction IDs and references for this batch to prevent duplicates
    existing_items = db.query(ReconciliationItem).filter(
        ReconciliationItem.reconciliation_batch_id == batch_id,
        ReconciliationItem.item_source_code == "INTERNAL",
    ).all()
    existing_tx_ids = {str(i.transaction_id) for i in existing_items if i.transaction_id}
    existing_refs = {i.source_reference for i in existing_items if i.source_reference}

    new_items: List[ReconciliationItem] = []

    # 1. If linked to a Customer Account
    if recon_acct.account_id:
        from app.transactions.models import Transaction
        tx_query = db.query(Transaction).filter(
            Transaction.account_id == recon_acct.account_id,
            Transaction.value_date >= batch.period_start,
            Transaction.value_date <= batch.period_end,
            Transaction.status_code.in_(RECONCILIATION_TRANSACTION_STATUSES),
        ).order_by(Transaction.value_date)

        for tx in tx_query.all():
            if str(tx.id) in existing_tx_ids:
                continue
            amt = Decimal(str(tx.amount))
            # Convention: DEBIT is negative, CREDIT is positive
            if tx.direction_code == "DEBIT":
                amt = -abs(amt)
            else:
                amt = abs(amt)

            ref = tx.external_reference or str(tx.id)[:12]
            item = ReconciliationItem(
                reconciliation_batch_id=batch_id,
                item_source_code="INTERNAL",
                source_reference=ref,
                source_date=tx.value_date,
                value_date=tx.value_date,
                transaction_id=tx.id,
                amount=amt,
                currency_code=tx.currency_code or recon_acct.currency_code,
                description=tx.narrative or tx.description or f"CBS Tx: {tx.transaction_type_code}",
                status_code="UNMATCHED",
            )
            new_items.append(item)

    # 2. If linked to a GL Account
    elif recon_acct.gl_account_id:
        from app.gl.models import GeneralLedger, JournalEntry
        gl_query = (
            db.query(GeneralLedger, JournalEntry)
            .join(JournalEntry, GeneralLedger.journal_entry_id == JournalEntry.id)
            .filter(
                GeneralLedger.gl_account_id == recon_acct.gl_account_id,
                GeneralLedger.entry_date >= batch.period_start,
                GeneralLedger.entry_date <= batch.period_end,
            )
            .order_by(GeneralLedger.entry_date)
        )

        for gl_entry, j_entry in gl_query.all():
            ref = j_entry.entry_number
            if ref in existing_refs:
                continue
            amt = gl_entry.signed_amount if gl_entry.signed_amount is not None else (gl_entry.credit_amount - gl_entry.debit_amount)
            item = ReconciliationItem(
                reconciliation_batch_id=batch_id,
                item_source_code="INTERNAL",
                source_reference=ref,
                source_date=gl_entry.entry_date,
                value_date=gl_entry.entry_date,
                transaction_id=j_entry.transaction_id,
                amount=amt,
                currency_code=gl_entry.currency_code or recon_acct.currency_code,
                description=gl_entry.narrative or j_entry.description or f"GL Journal: {ref}",
                status_code="UNMATCHED",
            )
            new_items.append(item)

    if new_items:
        db.add_all(new_items)
        db.commit()

    _recalc_batch_counters(db, batch_id)
    return new_items


def analyze_batch_for_suggestions_and_discrepancies(
    db: Session,
    batch_id: uuid.UUID,
) -> dict:
    """
    NON-DESTRUCTIVE RECONCILIATION INTELLIGENCE ENGINE:
    1. Analyzes internal CBS ledger records against external statement entries.
    2. Identifies and scores MATCH SUGGESTIONS (Exact, Fuzzy, Date drift, Tolerance).
    3. Identifies and categorizes DISCREPANCIES / WRONG ENTRIES (Wrong amount, missing in CBS, missing in bank, duplicates).
    4. Crucially: DOES NOT auto-modify or mutate real ledger records without explicit user confirmation.
    """
    batch = get_batch(db, batch_id)
    recon_acct = get_recon_account(db, batch.reconciliation_account_id)

    rule = None
    if recon_acct.default_rule_id:
        rule = db.query(ReconciliationRule).filter(ReconciliationRule.id == recon_acct.default_rule_id).first()

    date_tolerance = rule.date_tolerance_days if rule else 3
    amt_tolerance = rule.tolerance_amount if rule else Decimal("0")

    all_items = db.query(ReconciliationItem).filter(
        ReconciliationItem.reconciliation_batch_id == batch_id
    ).order_by(ReconciliationItem.source_date).all()

    internal_items = [i for i in all_items if i.item_source_code == "INTERNAL"]
    external_items = [i for i in all_items if i.item_source_code == "EXTERNAL"]

    unmatched_internal = [i for i in internal_items if i.status_code == "UNMATCHED"]
    unmatched_external = [i for i in external_items if i.status_code == "UNMATCHED"]

    suggestions = []
    discrepancies = []

    matched_ext_ids = set()
    matched_int_ids = set()

    # Track duplicates by reference
    int_ref_counts: dict[str, list[ReconciliationItem]] = {}
    for item in internal_items:
        if item.source_reference:
            ref_clean = item.source_reference.strip().upper()
            int_ref_counts.setdefault(ref_clean, []).append(item)

    ext_ref_counts: dict[str, list[ReconciliationItem]] = {}
    for item in external_items:
        if item.source_reference:
            ref_clean = item.source_reference.strip().upper()
            ext_ref_counts.setdefault(ref_clean, []).append(item)

    # Flag duplicate references in Internal CBS
    for ref, items_list in int_ref_counts.items():
        if len(items_list) > 1:
            for itm in items_list:
                discrepancies.append({
                    "discrepancy_id": f"dup-int-{itm.id}",
                    "discrepancy_type": "DUPLICATE_ENTRY",
                    "severity": "MEDIUM",
                    "item": itm,
                    "related_item": None,
                    "reference": ref,
                    "amount_variance": itm.amount,
                    "error_reason": f"Duplicate CBS entry: Reference '{ref}' appears {len(items_list)} times in internal ledger.",
                    "suggestion": "Review transaction log for duplicate posting or re-submission before reconciling.",
                    "status": "UNRESOLVED",
                })

    # Flag duplicate references in External Statement
    for ref, items_list in ext_ref_counts.items():
        if len(items_list) > 1:
            for itm in items_list:
                discrepancies.append({
                    "discrepancy_id": f"dup-ext-{itm.id}",
                    "discrepancy_type": "DUPLICATE_ENTRY",
                    "severity": "MEDIUM",
                    "item": itm,
                    "related_item": None,
                    "reference": ref,
                    "amount_variance": itm.amount,
                    "error_reason": f"Duplicate statement entry: Reference '{ref}' appears {len(items_list)} times in external statement.",
                    "suggestion": "Verify with external counterparty/bank if duplicate credit/debit occurred.",
                    "status": "UNRESOLVED",
                })

    # 1. PASS 1: Exact Reference + Exact Amount Matches (Highest Confidence)
    for int_item in unmatched_internal:
        if int_item.id in matched_int_ids:
            continue
        int_ref = (int_item.source_reference or "").strip().lower()
        int_amt = abs(Decimal(str(int_item.amount)))

        for ext_item in unmatched_external:
            if ext_item.id in matched_ext_ids:
                continue
            ext_ref = (ext_item.source_reference or "").strip().lower()
            ext_amt = abs(Decimal(str(ext_item.amount)))

            has_ref_match = bool(int_ref and ext_ref and (int_ref == ext_ref or int_ref in ext_ref or ext_ref in int_ref))
            amt_diff = abs(int_amt - ext_amt)
            date_diff = abs((int_item.source_date - ext_item.source_date).days)

            if has_ref_match and amt_diff == Decimal("0") and date_diff <= date_tolerance:
                matched_int_ids.add(int_item.id)
                matched_ext_ids.add(ext_item.id)
                suggestions.append({
                    "suggestion_id": f"sug-{int_item.id}-{ext_item.id}",
                    "internal_item": int_item,
                    "external_item": ext_item,
                    "match_type_code": "EXACT",
                    "confidence": 1.0,
                    "amount_difference": Decimal("0"),
                    "date_difference_days": date_diff,
                    "reason": f"Exact match: Reference '{int_item.source_reference}' and amount ({int_item.amount:,.2f} {int_item.currency_code}) match perfectly within {date_diff} day(s).",
                    "requires_review": False,
                })
                break

    # 2. PASS 2: Matching Reference but Discrepant / Wrong Amount
    for int_item in unmatched_internal:
        if int_item.id in matched_int_ids:
            continue
        int_ref = (int_item.source_reference or "").strip().lower()
        int_amt = abs(Decimal(str(int_item.amount)))

        for ext_item in unmatched_external:
            if ext_item.id in matched_ext_ids:
                continue
            ext_ref = (ext_item.source_reference or "").strip().lower()
            ext_amt = abs(Decimal(str(ext_item.amount)))

            has_ref_match = bool(int_ref and ext_ref and (int_ref == ext_ref or int_ref in ext_ref or ext_ref in int_ref))
            amt_diff = abs(int_amt - ext_amt)
            date_diff = abs((int_item.source_date - ext_item.source_date).days)

            if has_ref_match and amt_diff > Decimal("0") and date_diff <= (date_tolerance + 5):
                if amt_diff <= amt_tolerance and amt_tolerance > 0:
                    matched_int_ids.add(int_item.id)
                    matched_ext_ids.add(ext_item.id)
                    suggestions.append({
                        "suggestion_id": f"sug-{int_item.id}-{ext_item.id}",
                        "internal_item": int_item,
                        "external_item": ext_item,
                        "match_type_code": "TOLERANCE",
                        "confidence": 0.90,
                        "amount_difference": amt_diff,
                        "date_difference_days": date_diff,
                        "reason": f"Tolerance match: Reference '{int_item.source_reference}' matches with small variance of {amt_diff:,.2f} {int_item.currency_code} (within tolerance limit).",
                        "requires_review": True,
                    })
                    break
                else:
                    # FLAG AS WRONG / DISCREPANCY (Do not auto-match)
                    discrepancies.append({
                        "discrepancy_id": f"disc-amt-{int_item.id}-{ext_item.id}",
                        "discrepancy_type": "AMOUNT_MISMATCH",
                        "severity": "HIGH",
                        "item": int_item,
                        "related_item": ext_item,
                        "reference": int_item.source_reference,
                        "amount_variance": amt_diff,
                        "error_reason": f"Amount Mismatch for reference '{int_item.source_reference}': Internal CBS shows {int_item.amount:,.2f} {int_item.currency_code}, but Statement shows {ext_item.amount:,.2f} {ext_item.currency_code} (Discrepancy: {amt_diff:,.2f}).",
                        "suggestion": "Verify tariff fees, rounding differences, or bank deductions before posting corrective adjustment.",
                        "status": "UNRESOLVED",
                    })

    # 3. PASS 3: Exact Amount & Exact Date Match with Missing/Different Reference
    for int_item in unmatched_internal:
        if int_item.id in matched_int_ids:
            continue
        int_amt = abs(Decimal(str(int_item.amount)))

        for ext_item in unmatched_external:
            if ext_item.id in matched_ext_ids:
                continue
            ext_amt = abs(Decimal(str(ext_item.amount)))
            date_diff = abs((int_item.source_date - ext_item.source_date).days)

            if int_amt == ext_amt and date_diff <= 1:
                matched_int_ids.add(int_item.id)
                matched_ext_ids.add(ext_item.id)
                suggestions.append({
                    "suggestion_id": f"sug-amt-{int_item.id}-{ext_item.id}",
                    "internal_item": int_item,
                    "external_item": ext_item,
                    "match_type_code": "AMOUNT_DATE",
                    "confidence": 0.85 if date_diff == 0 else 0.78,
                    "amount_difference": Decimal("0"),
                    "date_difference_days": date_diff,
                    "reason": f"Amount match: Identical amount ({int_item.amount:,.2f} {int_item.currency_code}) on {int_item.source_date} with reference variation ('{int_item.source_reference or 'N/A'}' vs '{ext_item.source_reference or 'N/A'}').",
                    "requires_review": True,
                })
                break

    # 4. PASS 4: Flag Remaining Unmatched Records as Wrong / Missing
    for ext_item in unmatched_external:
        if ext_item.id not in matched_ext_ids:
            discrepancies.append({
                "discrepancy_id": f"disc-missing-int-{ext_item.id}",
                "discrepancy_type": "MISSING_INTERNAL",
                "severity": "HIGH",
                "item": ext_item,
                "related_item": None,
                "reference": ext_item.source_reference,
                "amount_variance": ext_item.amount,
                "error_reason": f"Missing in CBS Core: Statement item of {ext_item.amount:,.2f} {ext_item.currency_code} on {ext_item.source_date} (Ref: '{ext_item.source_reference or 'N/A'}') does not exist in CBS ledger.",
                "suggestion": "Investigate direct debit, bank charges, or unrecorded credit transfer. Post adjustment only after verification.",
                "status": "UNRESOLVED",
            })

    for int_item in unmatched_internal:
        if int_item.id not in matched_int_ids:
            discrepancies.append({
                "discrepancy_id": f"disc-missing-ext-{int_item.id}",
                "discrepancy_type": "MISSING_EXTERNAL",
                "severity": "MEDIUM",
                "item": int_item,
                "related_item": None,
                "reference": int_item.source_reference,
                "amount_variance": int_item.amount,
                "error_reason": f"Missing on Bank Statement: CBS transaction of {int_item.amount:,.2f} {int_item.currency_code} on {int_item.source_date} (Ref: '{int_item.source_reference or 'N/A'}') has no corresponding movement on statement.",
                "suggestion": "Transaction may still be in transit or clearing cycle. Monitor next statement cycle.",
                "status": "UNRESOLVED",
            })

    total_int_amt = sum(Decimal(str(i.amount)) for i in internal_items)
    total_ext_amt = sum(Decimal(str(i.amount)) for i in external_items)
    net_var = abs(total_int_amt - total_ext_amt)

    return {
        "batch_id": batch.id,
        "batch_number": batch.batch_number,
        "status_code": batch.status_code,
        "total_items": len(all_items),
        "internal_items_count": len(internal_items),
        "external_items_count": len(external_items),
        "matched_count": len([i for i in all_items if i.status_code == "MATCHED"]),
        "unmatched_count": len(unmatched_internal) + len(unmatched_external),
        "suggestions_count": len(suggestions),
        "discrepancies_count": len(discrepancies),
        "opening_balance": batch.opening_balance,
        "closing_balance": batch.closing_balance,
        "total_internal_amount": total_int_amt,
        "total_external_amount": total_ext_amt,
        "net_variance": net_var,
        "suggestions": suggestions,
        "discrepancies": discrepancies,
        "internal_items": internal_items,
        "external_items": external_items,
    }


def bulk_accept_matches(
    db: Session,
    batch_id: uuid.UUID,
    matches_payload: List[ReconciliationMatchCreate],
    user_id: Optional[uuid.UUID] = None,
) -> List[ReconciliationMatch]:
    """
    Accepts confirmed match suggestions and creates formal match records.
    """
    created_matches = []
    for payload in matches_payload:
        payload.reconciliation_batch_id = batch_id
        if user_id:
            payload.matched_by = user_id
        match = create_match(db, payload)
        created_matches.append(match)
    return created_matches


def auto_flag_discrepancies_as_exceptions(
    db: Session,
    batch_id: uuid.UUID,
    discrepancy_ids: Optional[List[str]] = None,
    default_reason: Optional[str] = None,
    user_id: Optional[uuid.UUID] = None,
) -> List[ReconciliationException]:
    """
    Flags identified discrepancies into formal ReconciliationException records for governance and auditing.
    """
    analysis = analyze_batch_for_suggestions_and_discrepancies(db, batch_id)
    discrepancies = analysis["discrepancies"]

    created_exceptions = []
    for disc in discrepancies:
        if discrepancy_ids and disc["discrepancy_id"] not in discrepancy_ids:
            continue

        item = disc.get("item")
        exc = ReconciliationException(
            reconciliation_batch_id=batch_id,
            reconciliation_item_id=item.id if item else None,
            exception_type_code=disc["discrepancy_type"],
            status_code="OPEN",
            amount=disc.get("amount_variance"),
            currency_code=item.currency_code if item else "RWF",
            description=disc["error_reason"],
            reason=default_reason or disc["suggestion"],
        )
        db.add(exc)
        created_exceptions.append(exc)

    db.commit()
    _recalc_batch_counters(db, batch_id)
    return created_exceptions


# ══════════════════════════════════════════════════════════════
#  Client Accounts Balance vs Movements Audit Reconciliation
# ══════════════════════════════════════════════════════════════

def get_client_accounts_reconciliation(
    db: Session,
    institution_id: uuid.UUID,
    account_type_code: Optional[str] = None,
    status_code: Optional[str] = None,
    discrepancy_only: bool = False,
    search: Optional[str] = None,
    limit: int = 100,
    offset: int = 0
):
    from app.account.models import Account, AccountBalance, AccountProduct, AccountHolder
    from app.client.models import Client
    from app.transactions.models import Transaction
    from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount
    from app.institution.models import Branch
    from app.reconciliation import schemas
    from sqlalchemy import func, or_, and_, case

    q = db.query(Account).filter(Account.institution_id == institution_id)

    if account_type_code and account_type_code != "ALL":
        q = q.filter(Account.account_type_code == account_type_code)
    if status_code and status_code != "ALL":
        q = q.filter(Account.status_code == status_code)

    if search and search.strip():
        term = f"%{search.strip()}%"
        q = q.outerjoin(AccountHolder, and_(AccountHolder.account_id == Account.id, AccountHolder.holder_role_code == "PRIMARY"))\
             .outerjoin(Client, Client.id == AccountHolder.client_id)\
             .filter(
                 or_(
                     Account.account_number.ilike(term),
                     Client.f_name.ilike(term),
                     Client.l_name.ilike(term),
                     Client.middle_name.ilike(term),
                     Client.client_number.ilike(term)
                 )
             )

    accounts = q.order_by(Account.account_number.asc()).all()

    if not accounts:
        return schemas.ClientAccountReconciliationSummary()

    acc_ids = [a.id for a in accounts]
    loan_summary = _get_loan_reconciliation_by_account(db, institution_id, acc_ids)
    opening_balances = {account_id: Decimal("0") for account_id in acc_ids}

    # 1. Balances map
    balances = {b.account_id: b for b in db.query(AccountBalance).filter(AccountBalance.account_id.in_(acc_ids)).all()}

    # 2. Products map
    prod_ids = [a.account_product_id for a in accounts if a.account_product_id]
    products = {p.id: p for p in db.query(AccountProduct).filter(AccountProduct.id.in_(prod_ids)).all()} if prod_ids else {}

    # 3. Branches map
    branch_ids = [a.branch_id for a in accounts if a.branch_id]
    branches = {b.id: b for b in db.query(Branch).filter(Branch.id.in_(branch_ids)).all()} if branch_ids else {}

    # 4. Clients map
    holders = db.query(AccountHolder, Client).join(Client, Client.id == AccountHolder.client_id)\
        .filter(AccountHolder.account_id.in_(acc_ids)).all()
    client_map = {}
    for h, c in holders:
        if h.account_id not in client_map or h.holder_role_code == "PRIMARY":
            client_map[h.account_id] = c

    # 5. Core Transactions Movements per Account
    tx_totals = db.query(
        Transaction.account_id,
        func.coalesce(func.sum(case((Transaction.direction_code == "CREDIT", Transaction.amount), else_=0)), 0).label("credits"),
        func.coalesce(func.sum(case((Transaction.direction_code == "DEBIT", Transaction.amount), else_=0)), 0).label("debits"),
        func.count(Transaction.id).label("tx_count"),
        func.max(Transaction.value_date).label("last_tx_date")
    ).filter(
        Transaction.account_id.in_(acc_ids),
        Transaction.status_code.in_(RECONCILIATION_TRANSACTION_STATUSES)
    ).group_by(Transaction.account_id).all()

    tx_summary = {
        t.account_id: {
            "credits": Decimal(str(t.credits or 0)),
            "debits": Decimal(str(t.debits or 0)),
            "count": int(t.tx_count or 0),
            "last_date": t.last_tx_date
        }
        for t in tx_totals
    }

    # 5b. Transaction Fees debited from accounts (fees are only additional customer liability debits on DEBIT operations such as cash withdrawals)
    from app.transactions.models import TransactionFee
    from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount

    # Auto-reverse any orphan / phantom fees that have no corresponding Fee Income GL entry
    # (such as spurious fallback tariffs like CHEQUE_RETURN_UNPAID where GL never recognized or debited the fee)
    unreversed_fees = db.query(TransactionFee).join(Transaction, Transaction.id == TransactionFee.transaction_id)\
        .filter(
            Transaction.account_id.in_(acc_ids),
            TransactionFee.is_reversed == False
        ).all()

    fees_to_reverse = []
    for f_item in unreversed_fees:
        je = db.query(JournalEntry).filter(JournalEntry.transaction_id == f_item.transaction_id).first()
        if not je:
            fees_to_reverse.append(f_item)
            continue
        has_fee_gl = db.query(JournalEntryLine).join(ChartOfAccount, ChartOfAccount.id == JournalEntryLine.gl_account_id)\
            .filter(
                JournalEntryLine.journal_entry_id == je.id,
                JournalEntryLine.credit_amount > Decimal("0"),
                (ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"]) | (ChartOfAccount.usage_type == "FEES_CHARGES"))
            ).first()
        if not has_fee_gl:
            fees_to_reverse.append(f_item)

    if fees_to_reverse:
        for f_rev in fees_to_reverse:
            f_rev.is_reversed = True
        try:
            db.commit()
        except Exception:
            db.rollback()

    fee_totals = db.query(
        Transaction.account_id,
        func.coalesce(func.sum(TransactionFee.amount), 0).label("fees")
    ).join(TransactionFee, TransactionFee.transaction_id == Transaction.id)\
     .filter(
        Transaction.account_id.in_(acc_ids),
        Transaction.status_code.in_(RECONCILIATION_TRANSACTION_STATUSES),
        Transaction.direction_code == "DEBIT",
        TransactionFee.is_reversed == False
     ).group_by(Transaction.account_id).all()

    fee_map = {f.account_id: Decimal(str(f.fees or 0)) for f in fee_totals}

    # 6. GL Journal Entries Movements per Account
    je_totals = db.query(
        Transaction.account_id,
        func.coalesce(func.sum(JournalEntryLine.credit_amount), 0).label("gl_credits"),
        func.coalesce(func.sum(JournalEntryLine.debit_amount), 0).label("gl_debits"),
        func.count(JournalEntryLine.id).label("gl_lines_count")
    ).join(JournalEntry, JournalEntry.transaction_id == Transaction.id)\
     .join(JournalEntryLine, JournalEntryLine.journal_entry_id == JournalEntry.id)\
     .join(ChartOfAccount, ChartOfAccount.id == JournalEntryLine.gl_account_id)\
     .filter(
         Transaction.account_id.in_(acc_ids),
         JournalEntry.status_code.in_(["POSTED", "APPROVED", "SUCCESS", "COMPLETED", "REVERSED"]),
         ChartOfAccount.account_category_code.in_(["LIABILITY", "EQUITY"])
     ).group_by(Transaction.account_id).all()

    je_summary = {
        j.account_id: {
            "credits": Decimal(str(j.gl_credits or 0)),
            "debits": Decimal(str(j.gl_debits or 0)),
            "count": int(j.gl_lines_count or 0)
        }
        for j in je_totals
    }

    items: List[schemas.ClientAccountReconciliationItem] = []
    total_actual = Decimal("0")
    total_calc = Decimal("0")
    total_variance = Decimal("0")
    balanced_cnt = 0
    discrepant_cnt = 0

    for acc in accounts:
        bal = balances.get(acc.id)
        act_ledger = Decimal(str(bal.ledger_balance)) if bal and bal.ledger_balance is not None else Decimal("0")
        act_avail = Decimal(str(bal.available_balance)) if bal and bal.available_balance is not None else Decimal("0")
        act_blocked = Decimal(str(bal.blocked_amount)) if bal and bal.blocked_amount is not None else Decimal("0")

        tx_info = tx_summary.get(acc.id, {"credits": Decimal("0"), "debits": Decimal("0"), "count": 0, "last_date": None})
        acc_fees = fee_map.get(acc.id, Decimal("0"))
        tot_cr = tx_info["credits"]
        tot_dr = tx_info["debits"] + acc_fees
        opening_balance = opening_balances.get(acc.id, Decimal("0"))
        calc_tx_bal = opening_balance + tot_cr - tot_dr
        tx_diff = act_ledger - calc_tx_bal

        gl_info = je_summary.get(acc.id, {"credits": Decimal("0"), "debits": Decimal("0"), "count": 0})
        gl_cr = gl_info["credits"]
        gl_dr = gl_info["debits"]
        calc_gl_bal = opening_balance + gl_cr - gl_dr
        gl_diff = act_ledger - calc_gl_bal

        loan_info = loan_summary.get(acc.id, {})
        loan_issue_count = int(loan_info.get("issue_count", 0))
        loan_variance = Decimal(str(loan_info.get("variance", 0)))
        tx_balanced = abs(tx_diff) < Decimal("0.01")
        gl_balanced = abs(gl_diff) < Decimal("0.01")
        is_balanced = tx_balanced and gl_balanced and loan_issue_count == 0
        status_label = "BALANCED" if is_balanced else "DISCREPANCY"

        if discrepancy_only and is_balanced:
            continue

        c = client_map.get(acc.id)
        c_name = None
        c_num = None
        c_id = None
        if c:
            c_id = c.id
            c_num = c.client_number
            c_name = f"{c.f_name or ''} {c.l_name or ''}".strip() or "Client"

        prod = products.get(acc.account_product_id)
        prod_name = prod.name if prod else None

        branch = branches.get(acc.branch_id)
        b_name = branch.name if branch else None

        item = schemas.ClientAccountReconciliationItem(
            account_id=acc.id,
            account_number=acc.account_number,
            client_id=c_id,
            client_name=c_name,
            client_number=c_num,
            account_type_code=acc.account_type_code,
            product_name=prod_name,
            currency_code=acc.currency_code,
            branch_name=b_name,
            status_code=acc.status_code,
            actual_ledger_balance=act_ledger,
            actual_available_balance=act_avail,
            actual_blocked_amount=act_blocked,
            total_tx_credits=tot_cr,
            total_tx_debits=tot_dr,
            opening_balance=opening_balance,
            calculated_tx_balance=calc_tx_bal,
            tx_count=tx_info["count"],
            tx_variance=tx_diff,
            total_gl_credits=gl_cr,
            total_gl_debits=gl_dr,
            calculated_gl_balance=calc_gl_bal,
            gl_lines_count=gl_info["count"],
            gl_variance=gl_diff,
            loan_disbursement_count=int(loan_info.get("disbursement_count", 0)),
            loan_disbursement_amount=Decimal(str(loan_info.get("disbursement_amount", 0))),
            loan_disbursement_fee_count=int(loan_info.get("disbursement_fee_count", 0)),
            loan_disbursement_fee_amount=Decimal(str(loan_info.get("disbursement_fee_amount", 0))),
            loan_repayment_count=int(loan_info.get("repayment_count", 0)),
            loan_repayment_amount=Decimal(str(loan_info.get("repayment_amount", 0))),
            loan_reconciliation_issue_count=loan_issue_count,
            loan_reconciliation_variance=loan_variance,
            loan_reconciliation_status="DISCREPANCY" if loan_issue_count else "BALANCED",
            reconciliation_status=status_label,
            last_activity_date=tx_info["last_date"] or acc.opened_date
        )
        items.append(item)

        total_actual += act_ledger
        total_calc += calc_tx_bal
        total_variance += abs(tx_diff)

        if is_balanced:
            balanced_cnt += 1
        else:
            discrepant_cnt += 1

    total_audited = len(items)
    pct = round((balanced_cnt / total_audited * 100), 1) if total_audited > 0 else 100.0

    return schemas.ClientAccountReconciliationSummary(
        total_accounts_audited=total_audited,
        balanced_accounts_count=balanced_cnt,
        discrepant_accounts_count=discrepant_cnt,
        balanced_percentage=pct,
        total_actual_balance=total_actual,
        total_calculated_balance=total_calc,
        total_net_variance=total_variance,
        items=items
    )


def _opening_balance_from_history(
    first_history: Optional[Any],
    first_transaction_at: Optional[datetime],
    has_opening_credit_transaction: bool,
) -> Decimal:
    if (
        not first_history
        or first_history.transaction_id is not None
        or has_opening_credit_transaction
        or (
            first_transaction_at is not None
            and first_history.recorded_at > first_transaction_at
        )
    ):
        return Decimal("0")
    return Decimal(str(first_history.balance or 0))


def _get_account_sync_opening_balances(db: Session, accounts: list) -> dict:
    from app.account.models import AccountBalanceHistory
    from app.transactions.models import Transaction
    from sqlalchemy import func

    account_ids = [account.id for account in accounts]
    if not account_ids:
        return {}

    histories = db.query(AccountBalanceHistory).filter(
        AccountBalanceHistory.account_id.in_(account_ids)
    ).order_by(AccountBalanceHistory.recorded_at.asc()).all()
    first_history_by_account = {}
    for history in histories:
        first_history_by_account.setdefault(history.account_id, history)

    first_transaction_rows = db.query(
        Transaction.account_id,
        func.min(Transaction.created_at).label("first_transaction_at"),
    ).filter(
        Transaction.account_id.in_(account_ids),
        Transaction.status_code.in_(RECONCILIATION_TRANSACTION_STATUSES),
    ).group_by(Transaction.account_id).all()
    first_transaction_by_account = {
        row.account_id: row.first_transaction_at for row in first_transaction_rows
    }

    opening_credit_rows = db.query(Transaction.account_id).filter(
        Transaction.account_id.in_(account_ids),
        Transaction.transaction_type_code == "SAVINGS_OPENING_CREDIT",
        Transaction.status_code.in_(RECONCILIATION_TRANSACTION_STATUSES),
    ).distinct().all()
    opening_credit_accounts = {row.account_id for row in opening_credit_rows}

    return {
        account_id: _opening_balance_from_history(
            first_history_by_account.get(account_id),
            first_transaction_by_account.get(account_id),
            account_id in opening_credit_accounts,
        )
        for account_id in account_ids
    }


def _get_loan_reconciliation_by_account(
    db: Session,
    institution_id: uuid.UUID,
    account_ids: List[uuid.UUID],
) -> dict:
    from app.database import LoansSessionLocal
    from app.loans.models import (
        Loan,
        LoanDisbursement,
        LoanRepayment,
        LoanRepaymentTransactionLink,
        LoanRepaymentCorrection,
    )
    from app.teller.models import TellerTransaction
    from app.transactions.models import Transaction

    loan_db = LoansSessionLocal()
    try:
        loans = loan_db.query(Loan).filter(Loan.institution_id == institution_id).all()
        loan_by_id = {loan.id: loan for loan in loans}
        loan_ids = list(loan_by_id)
        if not loan_ids:
            return {}

        disbursements = loan_db.query(LoanDisbursement).filter(
            LoanDisbursement.loan_id.in_(loan_ids)
        ).all()
        repayments = loan_db.query(LoanRepayment).filter(
            LoanRepayment.loan_id.in_(loan_ids)
        ).all()
        repayment_ids = [repayment.id for repayment in repayments]
        links = loan_db.query(LoanRepaymentTransactionLink).filter(
            LoanRepaymentTransactionLink.repayment_id.in_(repayment_ids)
        ).all() if repayment_ids else []
        corrections = loan_db.query(LoanRepaymentCorrection).filter(
            LoanRepaymentCorrection.loan_id.in_(loan_ids),
            LoanRepaymentCorrection.status_code == "APPROVED",
        ).all()
    finally:
        loan_db.close()

    account_id_set = set(account_ids)
    links_by_repayment = {link.repayment_id: link for link in links}
    expected_movements = []
    cash_disbursements = []

    for disbursement in disbursements:
        loan = loan_by_id[disbursement.loan_id]
        if getattr(disbursement, "teller_transaction_id", None):
            expected_movements.append({
                "transaction_id": disbursement.transaction_id,
                "account_id": loan.account_id,
                "amount": Decimal(str(disbursement.amount or 0)),
                "currency_code": loan.currency_code,
                "direction": "DEBIT",
                "kind": "disbursement",
            })
            cash_disbursements.append(disbursement)
            continue
        target_account_id = disbursement.disbursement_account_id or loan.disbursement_account_id
        expected_movements.append({
            "transaction_id": disbursement.transaction_id,
            "account_id": target_account_id,
            "amount": Decimal(str(disbursement.amount or 0)),
            "currency_code": loan.currency_code,
            "direction": "CREDIT",
            "kind": "disbursement",
        })
        fee_amount = Decimal(str(disbursement.fee_amount or 0))
        if fee_amount > 0:
            expected_movements.append({
                "transaction_id": disbursement.fee_transaction_id,
                "account_id": target_account_id,
                "amount": fee_amount,
                "currency_code": loan.currency_code,
                "direction": "DEBIT",
                "kind": "disbursement_fee",
            })

    for repayment in repayments:
        loan = loan_by_id[repayment.loan_id]
        link = links_by_repayment.get(repayment.id)
        if link:
            expected_movements.append({
                "transaction_id": link.source_debit_transaction_id,
                "account_id": None,
                "missing_account_id": loan.disbursement_account_id,
                "amount": Decimal(str(repayment.amount or 0)),
                "currency_code": repayment.currency_code,
                "direction": "DEBIT",
                "kind": "repayment",
            })
            if link.loan_credit_transaction_id:
                expected_movements.append({
                    "transaction_id": link.loan_credit_transaction_id,
                    "account_id": loan.account_id,
                    "amount": Decimal(str(repayment.amount or 0)),
                    "currency_code": repayment.currency_code,
                    "direction": "CREDIT",
                    "kind": "repayment",
                })
        else:
            expected_movements.append({
                "transaction_id": repayment.transaction_id,
                "account_id": None,
                "missing_account_id": loan.disbursement_account_id,
                "amount": Decimal(str(repayment.amount or 0)),
                "currency_code": repayment.currency_code,
                "direction": None,
                "kind": "repayment",
            })

    for correction in corrections:
        loan = loan_by_id[correction.loan_id]
        expected_movements.append({
            "transaction_id": correction.refund_transaction_id,
            "account_id": None,
            "account_hint_transaction_id": correction.account_transaction_id,
            "missing_account_id": loan.disbursement_account_id,
            "amount": Decimal(str(correction.amount or 0)),
            "currency_code": correction.currency_code,
            "direction": "CREDIT",
            "kind": "correction",
        })
        if correction.loan_account_transaction_id:
            expected_movements.append({
                "transaction_id": correction.loan_account_transaction_id,
                "account_id": loan.account_id,
                "amount": Decimal(str(correction.amount or 0)),
                "currency_code": correction.currency_code,
                "direction": "DEBIT",
                "kind": "correction",
            })

    transaction_ids = {
        movement["transaction_id"]
        for movement in expected_movements
        if movement["transaction_id"] is not None
    }
    transaction_ids.update(
        correction.account_transaction_id for correction in corrections
    )
    transactions = {
        transaction.id: transaction
        for transaction in db.query(Transaction).filter(Transaction.id.in_(transaction_ids)).all()
    } if transaction_ids else {}

    corrected_debit_amounts = {}
    for correction in corrections:
        source_id = correction.account_transaction_id
        corrected_debit_amounts[source_id] = (
            corrected_debit_amounts.get(source_id, Decimal("0"))
            + Decimal(str(correction.amount or 0))
        )

    results = {}
    accepted_statuses = {"POSTED", "SUCCESS", "APPROVED", "COMPLETED"}
    for movement in expected_movements:
        transaction = transactions.get(movement["transaction_id"])
        expected_account_id = movement["account_id"]
        account_id = expected_account_id
        account_hint = transactions.get(movement.get("account_hint_transaction_id"))
        if account_id is None and account_hint is not None:
            account_id = account_hint.account_id
        if account_id is None and transaction is not None:
            account_id = transaction.account_id
        if account_id is None:
            account_id = movement.get("missing_account_id")
        if account_id not in account_id_set:
            continue

        summary = results.setdefault(account_id, {
            "disbursement_count": 0,
            "disbursement_amount": Decimal("0"),
            "disbursement_fee_count": 0,
            "disbursement_fee_amount": Decimal("0"),
            "repayment_count": 0,
            "repayment_amount": Decimal("0"),
            "issue_count": 0,
            "variance": Decimal("0"),
        })
        kind = movement["kind"]
        if kind in {"disbursement", "disbursement_fee", "repayment"}:
            summary[f"{kind}_count"] += 1
            summary[f"{kind}_amount"] += movement["amount"]

        amount_variance = movement["amount"]
        has_issue = transaction is None
        if transaction is not None:
            amount_variance = abs(Decimal(str(transaction.amount or 0)) - movement["amount"])
            has_issue = amount_variance >= Decimal("0.01")
            if movement["direction"] and transaction.direction_code != movement["direction"]:
                has_issue = True
                amount_variance = max(amount_variance, movement["amount"])
            if (transaction.currency_code or "").upper() != (movement["currency_code"] or "").upper():
                has_issue = True
                amount_variance = max(amount_variance, movement["amount"])
            if transaction.status_code not in accepted_statuses:
                fully_corrected_repayment = (
                    movement["kind"] == "repayment"
                    and transaction.status_code == "REVERSED"
                    and corrected_debit_amounts.get(transaction.id, Decimal("0"))
                    >= Decimal(str(transaction.amount or 0))
                )
                if not fully_corrected_repayment:
                    has_issue = True
                    amount_variance = max(amount_variance, movement["amount"])
            if expected_account_id and transaction.account_id != expected_account_id:
                has_issue = True
                amount_variance = max(amount_variance, movement["amount"])

        if has_issue:
            summary["issue_count"] += 1
            summary["variance"] += amount_variance

    if cash_disbursements:
        teller_transaction_ids = [item.teller_transaction_id for item in cash_disbursements]
        funding_references = [
            f"LNDSB-FUND-{item.disbursement_request_id.hex.upper()}"
            for item in cash_disbursements
            if getattr(item, "disbursement_request_id", None)
        ]
        teller_transactions = db.query(TellerTransaction).filter(
            or_(
                TellerTransaction.id.in_(teller_transaction_ids),
                TellerTransaction.reference_number.in_(funding_references),
            )
        ).all()
        teller_transactions_by_id = {item.id: item for item in teller_transactions}
        funding_transactions_by_reference = {
            item.reference_number: item
            for item in teller_transactions
            if getattr(item, "reference_number", None)
        }
        for disbursement in cash_disbursements:
            loan = loan_by_id[disbursement.loan_id]
            if loan.account_id not in account_id_set:
                continue
            summary = results.setdefault(loan.account_id, {
                "disbursement_count": 0,
                "disbursement_amount": Decimal("0"),
                "disbursement_fee_count": 0,
                "disbursement_fee_amount": Decimal("0"),
                "repayment_count": 0,
                "repayment_amount": Decimal("0"),
                "issue_count": 0,
                "variance": Decimal("0"),
            })
            teller_transaction = teller_transactions_by_id.get(disbursement.teller_transaction_id)
            expected_cash = Decimal(str(disbursement.amount or 0)) - Decimal(str(disbursement.fee_amount or 0))
            has_issue = teller_transaction is None
            amount_variance = expected_cash
            if teller_transaction is not None:
                amount_variance = abs(Decimal(str(teller_transaction.amount or 0)) - expected_cash)
                has_issue = amount_variance >= Decimal("0.01")
                if (
                    teller_transaction.transaction_type != "LOAN_DISBURSEMENT"
                    or teller_transaction.direction != "OUT"
                    or teller_transaction.status != "COMPLETED"
                    or teller_transaction.transaction_id != disbursement.transaction_id
                    or (teller_transaction.currency_code or "").upper() != (loan.currency_code or "").upper()
                ):
                    has_issue = True
                    amount_variance = max(amount_variance, expected_cash)
            if has_issue:
                summary["issue_count"] += 1
                summary["variance"] += amount_variance

            request_id = getattr(disbursement, "disbursement_request_id", None)
            if request_id:
                funding_transaction = funding_transactions_by_reference.get(
                    f"LNDSB-FUND-{request_id.hex.upper()}"
                )
                funding_issue = funding_transaction is None
                funding_variance = expected_cash
                if funding_transaction is not None:
                    funding_variance = abs(
                        Decimal(str(funding_transaction.amount or 0)) - expected_cash
                    )
                    funding_issue = funding_variance >= Decimal("0.01")
                    if (
                        funding_transaction.transaction_type != "LOAN_DISBURSEMENT_FUNDING"
                        or funding_transaction.direction != "IN"
                        or funding_transaction.status != "COMPLETED"
                        or (funding_transaction.currency_code or "").upper()
                        != (loan.currency_code or "").upper()
                        or (
                            teller_transaction is not None
                            and (
                                funding_transaction.drawer_id != teller_transaction.drawer_id
                                or funding_transaction.session_id != teller_transaction.session_id
                            )
                        )
                    ):
                        funding_issue = True
                        funding_variance = max(funding_variance, expected_cash)
                if funding_issue:
                    summary["issue_count"] += 1
                    summary["variance"] += funding_variance

    return results


def get_client_account_movements_detail(
    db: Session,
    account_id: uuid.UUID
):
    from app.account.models import Account, AccountBalance
    from app.transactions.models import Transaction
    from app.gl.models import JournalEntry, ChartOfAccount
    from app.reconciliation import schemas

    acc = db.query(Account).filter(Account.id == account_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    summary = get_client_accounts_reconciliation(db, acc.institution_id, search=acc.account_number)
    item = next((i for i in summary.items if i.account_id == acc.id), None)
    if not item:
        bal = db.query(AccountBalance).filter(AccountBalance.account_id == acc.id).first()
        act_ledger = Decimal(str(bal.ledger_balance)) if bal and bal.ledger_balance is not None else Decimal("0")
        item = schemas.ClientAccountReconciliationItem(
            account_id=acc.id,
            account_number=acc.account_number,
            account_type_code=acc.account_type_code,
            currency_code=acc.currency_code,
            status_code=acc.status_code,
            actual_ledger_balance=act_ledger,
            actual_available_balance=act_ledger,
            actual_blocked_amount=Decimal("0"),
            total_tx_credits=Decimal("0"),
            total_tx_debits=Decimal("0"),
            calculated_tx_balance=Decimal("0"),
            tx_count=0,
            tx_variance=act_ledger,
            total_gl_credits=Decimal("0"),
            total_gl_debits=Decimal("0"),
            calculated_gl_balance=Decimal("0"),
            gl_lines_count=0,
            gl_variance=act_ledger,
            reconciliation_status="DISCREPANCY" if abs(act_ledger) >= Decimal("0.01") else "BALANCED"
        )

    opening_balance = Decimal("0")
    txs = db.query(Transaction).filter(
        Transaction.account_id == acc.id,
        Transaction.status_code.in_(RECONCILIATION_TRANSACTION_STATUSES)
    ).order_by(Transaction.value_date.asc(), Transaction.created_at.asc()).all()

    running_bal = opening_balance
    tx_list = []
    for t in txs:
        amt = Decimal(str(t.amount))
        # Total unreversed fees for this transaction debited from account
        fee_sum = Decimal("0")
        if t.fees:
            for f in t.fees:
                if not getattr(f, "is_reversed", False):
                    fee_sum += Decimal(str(f.amount or 0))

        if t.direction_code == "CREDIT":
            running_bal += amt
        else:
            running_bal -= (amt + fee_sum)

        tx_list.append({
            "id": str(t.id),
            "reference_number": t.external_reference or str(t.id)[:12],
            "transaction_type_code": t.transaction_type_code,
            "direction_code": t.direction_code,
            "amount": float(amt),
            "fee_amount": float(fee_sum) if t.direction_code == "DEBIT" else 0.0,
            "running_balance": float(running_bal),
            "currency_code": t.currency_code,
            "channel_code": t.channel_code,
            "status_code": t.status_code,
            "value_date": t.value_date.isoformat() if t.value_date else None,
            "posted_at": t.posted_at.isoformat() if t.posted_at else (t.created_at.isoformat() if t.created_at else None),
            "narrative": t.narrative or t.description or "Transaction movement"
        })

    jes = db.query(JournalEntry).join(Transaction, Transaction.id == JournalEntry.transaction_id)\
        .filter(Transaction.account_id == acc.id)\
        .order_by(JournalEntry.entry_date.asc(), JournalEntry.created_at.asc()).all()

    je_list = []
    for je in jes:
        lines = []
        for line in je.lines:
            coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == line.gl_account_id).first()
            lines.append({
                "line_number": line.line_number,
                "gl_account_code": coa.code if coa else "GL",
                "gl_account_name": coa.name if coa else "Account",
                "gl_account_category": coa.account_category_code if coa else "LIABILITY",
                "debit_amount": float(line.debit_amount or 0),
                "credit_amount": float(line.credit_amount or 0),
                "narrative": line.narrative
            })
        je_list.append({
            "id": str(je.id),
            "entry_number": je.entry_number,
            "entry_date": je.entry_date.isoformat() if je.entry_date else None,
            "status_code": je.status_code,
            "description": je.description,
            "currency_code": je.currency_code,
            "lines": lines
        })

    return schemas.ClientAccountMovementDetail(
        account=item,
        transactions=tx_list,
        journal_entries=je_list
    )


def sync_client_account_balance(
    db: Session,
    account_id: uuid.UUID,
    payload: schemas.ClientAccountBalanceSyncRequest,
    current_user: Optional[Any] = None
):
    from app.account.models import Account, AccountBalance, AccountBalanceHistory
    from app.transactions.models import Transaction, TransactionFee
    from app.account.services import recalculate_available_balance
    from app.reconciliation import schemas
    from sqlalchemy import func, case

    acc = db.query(Account).filter(Account.id == account_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="Account not found")

    tx_total = db.query(
        func.coalesce(func.sum(case((Transaction.direction_code == "CREDIT", Transaction.amount), else_=0)), 0).label("credits"),
        func.coalesce(func.sum(case((Transaction.direction_code == "DEBIT", Transaction.amount), else_=0)), 0).label("debits")
    ).filter(
        Transaction.account_id == acc.id,
        Transaction.status_code.in_(RECONCILIATION_TRANSACTION_STATUSES)
    ).first()

    # Auto-reverse any orphan / phantom fees that have no corresponding Fee Income GL entry
    from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount

    unreversed_fees = db.query(TransactionFee).join(Transaction, Transaction.id == TransactionFee.transaction_id)\
        .filter(
            Transaction.account_id == acc.id,
            TransactionFee.is_reversed == False
        ).all()

    for f_item in unreversed_fees:
        je = db.query(JournalEntry).filter(JournalEntry.transaction_id == f_item.transaction_id).first()
        if not je:
            f_item.is_reversed = True
            continue
        has_fee_gl = db.query(JournalEntryLine).join(ChartOfAccount, ChartOfAccount.id == JournalEntryLine.gl_account_id)\
            .filter(
                JournalEntryLine.journal_entry_id == je.id,
                JournalEntryLine.credit_amount > Decimal("0"),
                (ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"]) | (ChartOfAccount.usage_type == "FEES_CHARGES"))
            ).first()
        if not has_fee_gl:
            f_item.is_reversed = True

    try:
        db.commit()
    except Exception:
        db.rollback()

    # Query verified fees associated with DEBIT transactions on this account
    fee_total = db.query(
        func.coalesce(func.sum(TransactionFee.amount), 0)
    ).join(Transaction, Transaction.id == TransactionFee.transaction_id)\
     .filter(
        Transaction.account_id == acc.id,
        Transaction.status_code.in_(RECONCILIATION_TRANSACTION_STATUSES),
        Transaction.direction_code == "DEBIT",
        TransactionFee.is_reversed == False
    ).scalar() or Decimal("0")

    total_credits = Decimal(str(tx_total.credits or 0))
    total_debits = Decimal(str(tx_total.debits or 0)) + Decimal(str(fee_total))
    opening_balance = _get_account_sync_opening_balances(db, [acc]).get(acc.id, Decimal("0"))
    calc_balance = opening_balance + total_credits - total_debits

    bal = db.query(AccountBalance).filter(AccountBalance.account_id == acc.id).first()
    if not bal:
        bal = AccountBalance(account_id=acc.id, ledger_balance=calc_balance, available_balance=calc_balance)
        db.add(bal)
    else:
        bal.ledger_balance = calc_balance

    recalculate_available_balance(db, acc.id)

    hist = AccountBalanceHistory(
        account_id=acc.id,
        balance=calc_balance,
        recorded_at=datetime.utcnow()
    )
    db.add(hist)
    db.commit()

    summary = get_client_accounts_reconciliation(db, acc.institution_id, search=acc.account_number)
    item = next((i for i in summary.items if i.account_id == acc.id), None)
    return item or schemas.ClientAccountReconciliationItem(
        account_id=acc.id,
        account_number=acc.account_number,
        account_type_code=acc.account_type_code,
        currency_code=acc.currency_code,
        status_code=acc.status_code,
        actual_ledger_balance=calc_balance,
        actual_available_balance=calc_balance,
        calculated_tx_balance=calc_balance,
        reconciliation_status="BALANCED"
    )


def bulk_sync_client_account_balances(
    db: Session,
    payload: schemas.BulkClientAccountSyncRequest,
    current_user: Optional[Any] = None
) -> schemas.BulkClientAccountSyncResult:
    from app.reconciliation import schemas

    results = []
    synchronized_count = 0
    failed_count = 0

    single_payload = schemas.ClientAccountBalanceSyncRequest(
        reason=payload.reason or "Batch supervisory audit re-synchronization"
    )

    for acc_id in payload.account_ids:
        try:
            item = sync_client_account_balance(db, acc_id, single_payload, current_user)
            results.append(item)
            synchronized_count += 1
        except Exception:
            failed_count += 1

    return schemas.BulkClientAccountSyncResult(
        total_processed=len(payload.account_ids),
        synchronized_count=synchronized_count,
        failed_count=failed_count,
        items=results
    )


def export_client_accounts_reconciliation_csv(
    db: Session,
    institution_id: uuid.UUID,
    account_type_code: Optional[str] = None,
    status_code: Optional[str] = None,
    discrepancy_only: bool = False,
    search: Optional[str] = None,
) -> str:
    import csv
    import io
    from datetime import datetime
    from app.institution.models import Institution

    inst = db.query(Institution).filter(Institution.id == institution_id).first() if institution_id else None
    inst_name = inst.name if inst and inst.name else "Doez Microfinance Bank"
    inst_code = inst.code if inst and inst.code else "DOEZ-HQ"
    raw_logo = inst.logo if inst and inst.logo else "/logo.png"
    if raw_logo.startswith("http://") or raw_logo.startswith("https://") or raw_logo.startswith("data:"):
        logo_url = raw_logo
    else:
        clean_path = raw_logo if raw_logo.startswith("/") else f"/{raw_logo}"
        logo_url = f"http://localhost:5173{clean_path}"

    summary = get_client_accounts_reconciliation(
        db, institution_id, account_type_code, status_code, discrepancy_only, search, limit=5000, offset=0
    )

    output = io.StringIO()
    # Prepend UTF-8 BOM for Microsoft Excel & Google Sheets character and formula decoding
    output.write("\ufeff")
    writer = csv.writer(output)

    # Branded Header Rows with Logo Formula and Institution Metadata
    writer.writerow(["INSTITUTION:", inst_name, "INSTITUTION CODE:", inst_code])
    writer.writerow(["INSTITUTION LOGO:", f'=IMAGE("{logo_url}")', "LOGO ASSET URL:", logo_url])
    writer.writerow(["REPORT TITLE:", "Client Accounts, GL & Loan Reconciliation Audit", "DOC REFERENCE:", "RECON_CLIENT_ACCOUNTS"])
    writer.writerow(["REPORTING PERIOD:", "Full Account Ledger Audit", "GENERATED AT:", f"{datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S')} UTC"])
    writer.writerow([
        "TOTAL ACCOUNTS:", str(summary.total_accounts_audited),
        "BALANCED ACCOUNTS:", str(summary.balanced_accounts_count),
        "DISCREPANCIES DETECTED:", str(summary.discrepant_accounts_count),
        "RECONCILIATION RATE:", f"{summary.balanced_percentage:.1f}%",
    ])
    writer.writerow(["CONFIDENTIALITY:", "OFFICIAL CBS BANKING STATEMENT · AUDIT CONTROLLED RECORD"])
    writer.writerow([])  # Blank row separator

    writer.writerow([
        "Account Number",
        "Client Number",
        "Client Name",
        "Branch",
        "Account Type",
        "Currency",
        "Status",
        "Actual Ledger Balance",
        "Actual Available Balance",
        "Opening Balance",
        "Total Tx Credits (+)",
        "Total Tx Debits (-)",
        "Calculated Tx Balance",
        "Tx Count",
        "Tx Variance",
        "GL Credits (+)",
        "GL Debits (-)",
        "Calculated GL Balance",
        "GL Variance",
        "Loan Disbursements",
        "Loan Disbursement Fees",
        "Loan Repayments",
        "Loan Posting Issues",
        "Loan Variance",
        "Reconciliation Status",
        "Last Activity Date"
    ])

    for item in summary.items:
        writer.writerow([
            item.account_number,
            item.client_number or "",
            item.client_name or "",
            item.branch_name or "",
            item.account_type_code,
            item.currency_code,
            item.status_code,
            f"{item.actual_ledger_balance:.2f}",
            f"{item.actual_available_balance:.2f}",
            f"{item.opening_balance:.2f}",
            f"{item.total_tx_credits:.2f}",
            f"{item.total_tx_debits:.2f}",
            f"{item.calculated_tx_balance:.2f}",
            item.tx_count,
            f"{item.tx_variance:.2f}",
            f"{item.total_gl_credits:.2f}",
            f"{item.total_gl_debits:.2f}",
            f"{item.calculated_gl_balance:.2f}",
            f"{item.gl_variance:.2f}",
            f"{item.loan_disbursement_amount:.2f}",
            f"{item.loan_disbursement_fee_amount:.2f}",
            f"{item.loan_repayment_amount:.2f}",
            item.loan_reconciliation_issue_count,
            f"{item.loan_reconciliation_variance:.2f}",
            item.reconciliation_status,
            item.last_activity_date.isoformat() if item.last_activity_date else ""
        ])

    writer.writerow([])
    writer.writerow([
        "--- END OF OFFICIAL REPORT ---",
        inst_name,
        "VERIFIED & AUDITED",
        f"TIMESTAMP: {datetime.utcnow().isoformat()}"
    ])

    return output.getvalue()
