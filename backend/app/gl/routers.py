import uuid
from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from app.auth.core import get_current_active_user, get_current_financial_user, require_permission
from sqlalchemy.orm import Session

from app.database import get_db
from app.institution.models import User
from app.gl import schemas, services

router = APIRouter(prefix="/gl", tags=["General Ledger & Accounting"], dependencies=[Depends(get_current_active_user)])


# ==================== CHART OF ACCOUNTS ====================
@router.post("/accounts", response_model=schemas.ChartOfAccountOut, status_code=status.HTTP_201_CREATED)
def create_gl_account(
    payload: schemas.ChartOfAccountCreate,
    current_user=Depends(require_permission("GL_ACCOUNT_CREATE", "ACCOUNTING_GLACCOUNT_CREATE", "ACCOUNTING_CHARTOFACCOUNT_CREATE")),
    db: Session = Depends(get_db)
):
    """Add a new account to the Chart of Accounts hierarchy."""
    return services.create_gl_account(db, payload)


@router.get("/accounts", response_model=List[schemas.ChartOfAccountOut])
def list_gl_accounts(
    institution_id: Optional[uuid.UUID] = Query(None),
    category_code: Optional[str] = Query(None, description="Filter by category (ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE)"),
    usage_type: Optional[str] = Query(None, description="Filter by CBS module usage (ACCOUNT, DEPOSIT_PRODUCT, LOAN_PRODUCT, TELLER, FEES_CHARGES, etc.)"),
    is_active: Optional[bool] = Query(None),
    current_user=Depends(require_permission("GL_ACCOUNT_VIEW", "ACCOUNTING_GLACCOUNT_VIEW", "ACCOUNTING_CHARTOFACCOUNT_VIEW", "TELLER_TELLER_VIEW")),
    db: Session = Depends(get_db)
):
    """List Chart of Accounts."""
    return services.list_gl_accounts(
        db,
        institution_id=institution_id,
        account_category_code=category_code,
        usage_type=usage_type,
        is_active=is_active
    )


@router.get("/accounts/{account_id}", response_model=schemas.ChartOfAccountOut)
def get_gl_account(
    account_id: uuid.UUID,
    current_user=Depends(require_permission("GL_ACCOUNT_VIEW", "ACCOUNTING_GLACCOUNT_VIEW", "ACCOUNTING_CHARTOFACCOUNT_VIEW", "TELLER_TELLER_VIEW")),
    db: Session = Depends(get_db)
):
    """Get GL account details."""
    return services.get_gl_account(db, account_id)


@router.patch("/accounts/{account_id}", response_model=schemas.ChartOfAccountOut)
def update_gl_account(
    account_id: uuid.UUID,
    payload: schemas.ChartOfAccountUpdate,
    current_user=Depends(require_permission("GL_ACCOUNT_UPDATE", "ACCOUNTING_GLACCOUNT_UPDATE", "ACCOUNTING_CHARTOFACCOUNT_UPDATE")),
    db: Session = Depends(get_db)
):
    """Update GL account details."""
    return services.update_gl_account(db, account_id, payload)


# ==================== ACCOUNTING PERIODS ====================
@router.post("/periods", response_model=schemas.AccountingPeriodOut, status_code=status.HTTP_201_CREATED)
def create_period(
    payload: schemas.AccountingPeriodCreate,
    current_user=Depends(require_permission("ACCOUNTING_ACCOUNTINGPERIOD_OPEN", "GL_PERIOD_OPEN")),
    db: Session = Depends(get_db)
):
    """Open a new fiscal accounting period."""
    return services.create_period(db, payload)


@router.get("/periods", response_model=List[schemas.AccountingPeriodOut])
def list_periods(
    institution_id: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db)
):
    """List accounting periods."""
    return services.list_periods(db, institution_id=institution_id)


@router.get("/periods/{period_id}", response_model=schemas.AccountingPeriodOut)
def get_period(period_id: uuid.UUID, db: Session = Depends(get_db)):
    """Get accounting period details."""
    return services.get_period(db, period_id)


@router.post("/periods/{period_id}/close", response_model=schemas.AccountingPeriodOut)
def close_period(
    period_id: uuid.UUID,
    closed_by: Optional[uuid.UUID] = Query(None),
    current_user=Depends(require_permission("ACCOUNTING_ACCOUNTINGPERIOD_CLOSE", "GL_PERIOD_CLOSE")),
    db: Session = Depends(get_db)
):
    """Close and snapshot period ledger balances."""
    return services.close_period(db, period_id, closed_by=closed_by)


# ==================== JOURNAL ENTRIES ====================
@router.post("/journal-entries", response_model=schemas.JournalEntryOut, status_code=status.HTTP_201_CREATED)
def create_journal_entry(
    payload: schemas.JournalEntryCreate,
    current_user: User = Depends(require_permission("ACCOUNTING_JOURNALENTRY_CREATE", "GL_JOURNALENTRY_CREATE")),
    db: Session = Depends(get_db)
):
    """Post a balanced double-entry manual or system journal entry."""
    return services.create_journal_entry(db, payload)


@router.get("/journal-entries", response_model=List[schemas.JournalEntryOut])
def list_journal_entries(
    institution_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    from_date: Optional[date] = Query(None),
    to_date: Optional[date] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user=Depends(require_permission("ACCOUNTING_JOURNALENTRY_VIEW", "GL_JOURNALENTRY_VIEW", "TRANSACTION_TRANSACTION_VIEW", "TELLER_TELLER_VIEW")),
    db: Session = Depends(get_db)
):
    """List journal entries."""
    return services.list_journal_entries(
        db,
        institution_id=institution_id,
        status_code=status_code,
        from_date=from_date,
        to_date=to_date,
        skip=skip,
        limit=limit
    )


@router.get("/journal-entries/{entry_id}", response_model=schemas.JournalEntryOut)
def get_journal_entry(
    entry_id: uuid.UUID,
    current_user=Depends(require_permission("ACCOUNTING_JOURNALENTRY_VIEW", "GL_JOURNALENTRY_VIEW", "TRANSACTION_TRANSACTION_VIEW", "TELLER_TELLER_VIEW")),
    db: Session = Depends(get_db)
):
    """Get journal entry details with lines."""
    return services.get_journal_entry(db, entry_id)


@router.post("/journal-entries/{entry_id}/post", response_model=schemas.JournalEntryOut)
def post_journal_entry(
    entry_id: uuid.UUID,
    user_id: Optional[uuid.UUID] = Query(None),
    current_user: User = Depends(require_permission("ACCOUNTING_JOURNALENTRY_POST", "GL_JOURNALENTRY_POST", "ACCOUNTING_LEDGER_POST")),
    db: Session = Depends(get_db)
):
    """Post a DRAFT journal entry to the general ledger."""
    return services.post_journal_entry(db, entry_id, user_id=user_id or current_user.id)


@router.post("/journal-entries/{entry_id}/reverse", response_model=schemas.JournalEntryOut)
def reverse_journal_entry(
    entry_id: uuid.UUID,
    payload: schemas.JournalEntryReverseRequest,
    current_user: User = Depends(require_permission("ACCOUNTING_JOURNALENTRY_REVERSE", "GL_JOURNALENTRY_REVERSE")),
    financial_user: User = Depends(get_current_financial_user),
    db: Session = Depends(get_db)
):
    """Reverse a posted journal entry."""
    return services.reverse_journal_entry(db, entry_id, payload)


@router.post("/accounts/seed-standard", response_model=List[schemas.ChartOfAccountOut])
def seed_standard_coa(
    payload: schemas.SeedStandardCOARequest,
    current_user=Depends(require_permission("ACCOUNTING_CHARTOFACCOUNT_SEED", "GL_COA_SEED")),
    db: Session = Depends(get_db)
):
    """Seed standard comprehensive Core Banking Chart of Accounts for an institution."""
    return services.seed_standard_chart_of_accounts(db, institution_id=payload.institution_id, currency_code=payload.currency_code or "RWF")


# ==================== TRIAL BALANCE & REPORTS ====================
@router.get("/trial-balance", response_model=schemas.TrialBalanceOut)
def get_trial_balance(
    institution_id: uuid.UUID = Query(..., description="Institution ID"),
    as_of_date: Optional[date] = Query(None, description="Date as of which to calculate balances"),
    db: Session = Depends(get_db)
):
    """Generate real-time Trial Balance verifying double-entry equilibrium."""
    return services.get_trial_balance(db, institution_id=institution_id, as_of_date=as_of_date)


@router.get("/summary", response_model=schemas.GLSummaryOut)
def get_gl_summary(
    institution_id: uuid.UUID = Query(..., description="Institution ID"),
    db: Session = Depends(get_db)
):
    """Get high-level CBS balance sheet & income summary with health metrics."""
    return services.get_gl_summary(db, institution_id=institution_id)


@router.get("/ledger", response_model=List[schemas.GeneralLedgerDetailOut])
def list_general_ledger_entries(
    institution_id: Optional[uuid.UUID] = Query(None),
    gl_account_id: Optional[uuid.UUID] = Query(None),
    from_date: Optional[date] = Query(None),
    to_date: Optional[date] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db)
):
    """Query granular General Ledger audit trail and movements."""
    return services.list_general_ledger_entries(
        db,
        institution_id=institution_id,
        gl_account_id=gl_account_id,
        from_date=from_date,
        to_date=to_date,
        skip=skip,
        limit=limit
    )


@router.post("/reconcile-all")
def reconcile_all_transactions(
    institution_id: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db)
):
    """
    Automated GL Reconciliation:
    Scans all past unposted transactions (direct deposits, withdrawals, transfers, teller entries),
    creates missing double-entry GL journal entries, and balances Assets and Liabilities.
    """
    return services.reconcile_all_transactions_to_gl(db, institution_id=institution_id)



