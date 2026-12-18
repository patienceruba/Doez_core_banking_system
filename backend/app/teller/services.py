"""
Teller / Cash Management Module — Business Logic / Service Layer
"""
from __future__ import annotations
from datetime import datetime
from decimal import Decimal
from typing import List, Optional
import uuid

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.teller.models import (
    CashDenomination, TellerVault, TellerDrawer,
    TellerSession, TellerTransaction,
    TellerDenominationCount, VaultTransfer,
)
from app.teller.schemas import (
    CashDenominationCreate,
    TellerVaultCreate, TellerVaultUpdate,
    TellerDrawerCreate, TellerDrawerUpdate, TellerDrawerSetPinRequest, TellerDrawerVerifyPinRequest,
    TellerSessionOpen, TellerSessionCloseRequest, TellerSessionReviewRequest,
    TellerTransactionCreate, TellerTransactionReverseRequest,
    TellerTransactionRequestReversal, TellerTransactionApproveReversal, TellerTransactionRejectReversal,
    TellerDenominationCountCreate,
    VaultTransferCreate,
)
from app.eod.services import enforce_eod_transaction_guard


# ══════════════════════════════════════════════════════════════
#  DB Column Migration Safeguard
# ══════════════════════════════════════════════════════════════

_teller_columns_ensured = False

def ensure_teller_columns(db: Session):
    global _teller_columns_ensured
    if _teller_columns_ensured:
        return
    try:
        from sqlalchemy import text
        db.execute(text("ALTER TABLE teller_drawers ADD COLUMN IF NOT EXISTS pin_hash VARCHAR(255);"))
        db.execute(text("ALTER TABLE teller_drawers ADD COLUMN IF NOT EXISTS is_pin_required BOOLEAN DEFAULT FALSE;"))
        db.execute(text("ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS fee_amount NUMERIC(20, 4) DEFAULT 0;"))
        db.execute(text("ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS reversal_requested_by UUID;"))
        db.execute(text("ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS reversal_requested_at TIMESTAMP;"))
        db.execute(text("ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS reversal_reason TEXT;"))
        db.execute(text("ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS reversal_status VARCHAR(30);"))
        db.execute(text("ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS reversal_cash_returned_amount NUMERIC(20, 4);"))
        db.execute(text("ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS reversal_cash_return_confirmed BOOLEAN NOT NULL DEFAULT FALSE;"))
        db.execute(text("ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS reversal_supervisor_id UUID;"))
        db.execute(text("ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS reversal_supervisor_notes TEXT;"))
        db.commit()
        _teller_columns_ensured = True
    except Exception:
        db.rollback()
        raise


# ══════════════════════════════════════════════════════════════
#  Denominations
# ══════════════════════════════════════════════════════════════

def create_denomination(db: Session, payload: CashDenominationCreate) -> CashDenomination:
    denom = CashDenomination(**payload.model_dump())
    db.add(denom)
    db.commit()
    db.refresh(denom)
    return denom


def _seed_default_denominations(db: Session, currency_code: Optional[str] = None):
    seeds = [
        # RWF
        {"currency_code": "RWF", "denomination": Decimal("5000"), "label": "5,000 Note", "denom_type": "NOTE", "sort_order": 1},
        {"currency_code": "RWF", "denomination": Decimal("2000"), "label": "2,000 Note", "denom_type": "NOTE", "sort_order": 2},
        {"currency_code": "RWF", "denomination": Decimal("1000"), "label": "1,000 Note", "denom_type": "NOTE", "sort_order": 3},
        {"currency_code": "RWF", "denomination": Decimal("500"), "label": "500 Note", "denom_type": "NOTE", "sort_order": 4},
        {"currency_code": "RWF", "denomination": Decimal("100"), "label": "100 Coin", "denom_type": "COIN", "sort_order": 5},
        {"currency_code": "RWF", "denomination": Decimal("50"), "label": "50 Coin", "denom_type": "COIN", "sort_order": 6},
        {"currency_code": "RWF", "denomination": Decimal("20"), "label": "20 Coin", "denom_type": "COIN", "sort_order": 7},
        {"currency_code": "RWF", "denomination": Decimal("10"), "label": "10 Coin", "denom_type": "COIN", "sort_order": 8},
        {"currency_code": "RWF", "denomination": Decimal("5"), "label": "5 Coin", "denom_type": "COIN", "sort_order": 9},
        {"currency_code": "RWF", "denomination": Decimal("1"), "label": "1 Coin", "denom_type": "COIN", "sort_order": 10},
        # USD
        {"currency_code": "USD", "denomination": Decimal("100"), "label": "$100 Note", "denom_type": "NOTE", "sort_order": 1},
        {"currency_code": "USD", "denomination": Decimal("50"), "label": "$50 Note", "denom_type": "NOTE", "sort_order": 2},
        {"currency_code": "USD", "denomination": Decimal("20"), "label": "$20 Note", "denom_type": "NOTE", "sort_order": 3},
        {"currency_code": "USD", "denomination": Decimal("10"), "label": "$10 Note", "denom_type": "NOTE", "sort_order": 4},
        {"currency_code": "USD", "denomination": Decimal("5"), "label": "$5 Note", "denom_type": "NOTE", "sort_order": 5},
        {"currency_code": "USD", "denomination": Decimal("1"), "label": "$1 Note", "denom_type": "NOTE", "sort_order": 6},
        {"currency_code": "USD", "denomination": Decimal("0.25"), "label": "25¢ Coin", "denom_type": "COIN", "sort_order": 7},
        {"currency_code": "USD", "denomination": Decimal("0.10"), "label": "10¢ Coin", "denom_type": "COIN", "sort_order": 8},
        {"currency_code": "USD", "denomination": Decimal("0.05"), "label": "5¢ Coin", "denom_type": "COIN", "sort_order": 9},
        {"currency_code": "USD", "denomination": Decimal("0.01"), "label": "1¢ Coin", "denom_type": "COIN", "sort_order": 10},
        # EUR
        {"currency_code": "EUR", "denomination": Decimal("100"), "label": "€100 Note", "denom_type": "NOTE", "sort_order": 1},
        {"currency_code": "EUR", "denomination": Decimal("50"), "label": "€50 Note", "denom_type": "NOTE", "sort_order": 2},
        {"currency_code": "EUR", "denomination": Decimal("20"), "label": "€20 Note", "denom_type": "NOTE", "sort_order": 3},
        {"currency_code": "EUR", "denomination": Decimal("10"), "label": "€10 Note", "denom_type": "NOTE", "sort_order": 4},
        {"currency_code": "EUR", "denomination": Decimal("5"), "label": "€5 Note", "denom_type": "NOTE", "sort_order": 5},
        {"currency_code": "EUR", "denomination": Decimal("2"), "label": "€2 Coin", "denom_type": "COIN", "sort_order": 6},
        {"currency_code": "EUR", "denomination": Decimal("1"), "label": "€1 Coin", "denom_type": "COIN", "sort_order": 7},
    ]
    try:
        for s in seeds:
            if currency_code and s["currency_code"] != currency_code:
                continue
            exists = db.query(CashDenomination).filter(
                CashDenomination.currency_code == s["currency_code"],
                CashDenomination.denomination == s["denomination"]
            ).first()
            if not exists:
                db.add(CashDenomination(**s))
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"[Seed Denominations] Notice: {e}")


def list_denominations(db: Session, currency_code: Optional[str] = None, active_only: bool = True) -> List[CashDenomination]:
    q = db.query(CashDenomination)
    if currency_code:
        q = q.filter(CashDenomination.currency_code == currency_code)
    if active_only:
        q = q.filter(CashDenomination.is_active == True)
    results = q.order_by(CashDenomination.currency_code, CashDenomination.sort_order, CashDenomination.denomination.desc()).all()
    if not results:
        _seed_default_denominations(db, currency_code)
        q = db.query(CashDenomination)
        if currency_code:
            q = q.filter(CashDenomination.currency_code == currency_code)
        if active_only:
            q = q.filter(CashDenomination.is_active == True)
        results = q.order_by(CashDenomination.currency_code, CashDenomination.sort_order, CashDenomination.denomination.desc()).all()
    return results


# ══════════════════════════════════════════════════════════════
#  Vaults
# ══════════════════════════════════════════════════════════════

def create_vault(db: Session, payload: TellerVaultCreate) -> TellerVault:
    vault = TellerVault(**payload.model_dump())
    db.add(vault)
    db.commit()
    db.refresh(vault)
    return vault


def _get_or_create_vault_coa(db: Session, vault: TellerVault):
    """Ensure master vault has its own dedicated Chart of Account (COA)."""
    from app.gl.models import ChartOfAccount
    if vault.gl_account_id:
        coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == vault.gl_account_id).first()
        if coa:
            return coa
    coa_code = f"1000-{vault.code}"
    coa = db.query(ChartOfAccount).filter(
        ChartOfAccount.institution_id == vault.institution_id,
        or_(
            ChartOfAccount.code == coa_code,
            ChartOfAccount.code == vault.code,
            ChartOfAccount.code == "1000-0001",
            ChartOfAccount.code == "1011",
        )
    ).first()
    if not coa:
        coa = db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == vault.institution_id,
            ChartOfAccount.name.ilike(f"%{vault.name}%")
        ).first()

    if not coa:
        coa = ChartOfAccount(
            institution_id=vault.institution_id,
            code=coa_code,
            name=f"Master Vault Safe - {vault.name} ({vault.code})",
            description=f"Master branch cash vault GL account for {vault.name}",
            account_category_code="ASSET",
            account_type_code="CASH_EQUIVALENT",
            normal_balance_code="DEBIT",
            usage_type="TELLER",
            currency_code=vault.currency_code,
            is_postable=True,
            is_active=True
        )
        db.add(coa)
        db.flush()
    vault.gl_account_id = coa.id
    return coa


def _sync_vault_balance(db: Session, vault: TellerVault) -> Decimal:
    from app.gl.models import GeneralLedger, JournalEntry, JournalEntryLine
    from sqlalchemy import func

    coa = _get_or_create_vault_coa(db, vault)
    if not coa:
        return vault.balance or Decimal("0")

    totals = db.query(
        func.coalesce(func.sum(GeneralLedger.debit_amount), 0).label("dr"),
        func.coalesce(func.sum(GeneralLedger.credit_amount), 0).label("cr")
    ).filter(GeneralLedger.gl_account_id == coa.id).first()

    dr = Decimal(str(totals.dr or 0))
    cr = Decimal(str(totals.cr or 0))

    je_totals = db.query(
        func.coalesce(func.sum(JournalEntryLine.debit_amount), 0).label("dr"),
        func.coalesce(func.sum(JournalEntryLine.credit_amount), 0).label("cr")
    ).join(JournalEntry, JournalEntry.id == JournalEntryLine.journal_entry_id)\
     .filter(JournalEntryLine.gl_account_id == coa.id, JournalEntry.status_code == "POSTED").first()

    if je_totals:
        dr = max(dr, Decimal(str(je_totals.dr or 0)))
        cr = max(cr, Decimal(str(je_totals.cr or 0)))

    gl_bal = dr - cr
    if (vault.balance is None or vault.balance == Decimal("0")) and gl_bal > Decimal("0"):
        vault.balance = gl_bal
    elif vault.balance is None:
        vault.balance = Decimal("0")

    return vault.balance


def get_vault(db: Session, vault_id: uuid.UUID) -> TellerVault:
    vault = db.query(TellerVault).filter(TellerVault.id == vault_id).first()
    if not vault:
        raise HTTPException(status_code=404, detail="Vault not found")
    _sync_vault_balance(db, vault)
    db.commit()
    db.refresh(vault)
    return vault


def list_vaults(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    branch_id: Optional[uuid.UUID] = None,
    active_only: bool = True,
    current_user: Optional[any] = None,
) -> List[TellerVault]:
    from app.auth.core import is_admin_or_supervisor

    is_privileged = is_admin_or_supervisor(current_user, db) if current_user else True

    q = db.query(TellerVault)
    if institution_id:
        q = q.filter(TellerVault.institution_id == institution_id)
    if branch_id:
        q = q.filter(TellerVault.branch_id == branch_id)
    if active_only:
        q = q.filter(TellerVault.is_active == True)

    # Non-privileged tellers can only see their assigned drawer's linked vault
    if current_user and not is_privileged:
        my_drawer = db.query(TellerDrawer).filter(
            TellerDrawer.assigned_user_id == current_user.id,
            TellerDrawer.is_active == True
        ).first()
        if my_drawer and my_drawer.vault_id:
            q = q.filter(TellerVault.id == my_drawer.vault_id)
        else:
            return []

    vaults = q.order_by(TellerVault.name).all()
    for v in vaults:
        _sync_vault_balance(db, v)
    if vaults:
        try:
            db.commit()
        except Exception:
            db.rollback()

    return vaults


def update_vault(db: Session, vault_id: uuid.UUID, payload: TellerVaultUpdate) -> TellerVault:
    vault = get_vault(db, vault_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(vault, field, val)
    db.commit()
    db.refresh(vault)
    return vault


def _get_or_create_drawer_coa(db: Session, drawer: TellerDrawer):
    """Ensure each teller drawer has its own dedicated Chart of Account (COA) for accounting operations."""
    from app.gl.models import ChartOfAccount
    if drawer.gl_account_id:
        coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == drawer.gl_account_id).first()
        if coa:
            return coa
    coa_code = f"1010-{drawer.code}"
    coa = db.query(ChartOfAccount).filter(
        ChartOfAccount.institution_id == drawer.institution_id,
        or_(
            ChartOfAccount.code == coa_code,
            ChartOfAccount.code == drawer.code,
            ChartOfAccount.code == "1601",
            ChartOfAccount.code == "1012",
        )
    ).first()
    if not coa:
        coa = db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == drawer.institution_id,
            ChartOfAccount.name.ilike(f"%{drawer.name}%")
        ).first()

    if not coa:
        coa = ChartOfAccount(
            institution_id=drawer.institution_id,
            code=coa_code,
            name=f"Cash in Till - {drawer.name} ({drawer.code})",
            description=f"Dedicated physical cash till drawer GL account for {drawer.name}",
            account_category_code="ASSET",
            account_type_code="CASH_EQUIVALENT",
            normal_balance_code="DEBIT",
            usage_type="TELLER",
            currency_code=drawer.currency_code,
            is_postable=True,
            is_active=True
        )
        db.add(coa)
        db.flush()
    drawer.gl_account_id = coa.id
    return coa


def _sync_drawer_balance(db: Session, drawer: TellerDrawer) -> Decimal:
    from app.teller.models import VaultTransfer, TellerTransaction
    from sqlalchemy import func

    # 1. Calculate net executed cash from Vault movements (Float refills vs Skims)
    v_in = db.query(func.coalesce(func.sum(VaultTransfer.amount), 0)).filter(
        VaultTransfer.drawer_id == drawer.id,
        VaultTransfer.direction == "VAULT_TO_DRAWER",
        VaultTransfer.status.in_(["COMPLETED", "EXECUTED"])
    ).scalar() or Decimal("0")

    v_out = db.query(func.coalesce(func.sum(VaultTransfer.amount), 0)).filter(
        VaultTransfer.drawer_id == drawer.id,
        VaultTransfer.direction == "DRAWER_TO_VAULT",
        VaultTransfer.status.in_(["COMPLETED", "EXECUTED"])
    ).scalar() or Decimal("0")

    # 2. Calculate net cash from active/posted counter transactions (Deposits vs Withdrawals)
    t_in = db.query(func.coalesce(func.sum(TellerTransaction.amount), 0)).filter(
        TellerTransaction.drawer_id == drawer.id,
        TellerTransaction.direction == "IN",
        TellerTransaction.status.in_(["COMPLETED", "POSTED"])
    ).scalar() or Decimal("0")

    t_out = db.query(func.coalesce(func.sum(TellerTransaction.amount), 0)).filter(
        TellerTransaction.drawer_id == drawer.id,
        TellerTransaction.direction == "OUT",
        TellerTransaction.status.in_(["COMPLETED", "POSTED"])
    ).scalar() or Decimal("0")

    has_vault_transfers = (v_in > Decimal("0") or v_out > Decimal("0"))
    if has_vault_transfers:
        computed_balance = (
            Decimal(str(v_in)) - Decimal(str(v_out)) +
            Decimal(str(t_in)) - Decimal(str(t_out))
        )
    else:
        # If no explicit vault movements exist yet, preserve base drawer/session float + net transactions
        from app.teller.models import TellerSession
        latest_sess = db.query(TellerSession).filter(
            TellerSession.drawer_id == drawer.id
        ).order_by(TellerSession.opened_at.desc()).first()
        base_bal = Decimal(str(latest_sess.opening_balance)) if (latest_sess and latest_sess.opening_balance and latest_sess.opening_balance > Decimal("0")) else (drawer.balance or Decimal("0"))
        net_tx = Decimal(str(t_in)) - Decimal(str(t_out))
        computed_balance = max(base_bal + net_tx, net_tx, drawer.balance or Decimal("0"), Decimal("0"))

    if computed_balance >= Decimal("0"):
        drawer.balance = computed_balance
    elif drawer.balance is None:
        drawer.balance = Decimal("0")

    coa = _get_or_create_drawer_coa(db, drawer)
    if coa:
        coa.balance = drawer.balance

    return drawer.balance


def create_drawer(db: Session, payload: TellerDrawerCreate) -> TellerDrawer:
    drawer = TellerDrawer(**payload.model_dump())
    db.add(drawer)
    db.flush()
    _get_or_create_drawer_coa(db, drawer)
    _sync_drawer_balance(db, drawer)
    db.commit()
    db.refresh(drawer)
    return drawer


def get_drawer(db: Session, drawer_id: uuid.UUID) -> TellerDrawer:
    ensure_teller_columns(db)
    drawer = db.query(TellerDrawer).filter(TellerDrawer.id == drawer_id).first()
    if not drawer:
        raise HTTPException(status_code=404, detail="Teller drawer not found")
    _sync_drawer_balance(db, drawer)
    try:
        db.commit()
        db.refresh(drawer)
    except Exception:
        db.rollback()
    return drawer


def set_drawer_pin(
    db: Session,
    drawer_id: uuid.UUID,
    payload: TellerDrawerSetPinRequest,
    current_user: any,
) -> dict:
    ensure_teller_columns(db)
    from app.auth.core import hash_password, verify_password, is_admin_or_supervisor
    drawer = get_drawer(db, drawer_id)

    # Permission check: assigned cashier or supervisor/admin
    is_assigned = drawer.assigned_user_id == current_user.id
    is_sup = is_admin_or_supervisor(current_user, db)
    if not (is_assigned or is_sup):
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: Only the assigned cashier or a supervisor can configure the counter security PIN."
        )

    # If PIN already exists and not supervisor override, require current PIN
    if drawer.pin_hash and not is_sup:
        if not payload.current_pin:
            raise HTTPException(
                status_code=400,
                detail="Current PIN Required: Please provide your current counter PIN to set a new one."
            )
        if not verify_password(payload.current_pin, drawer.pin_hash):
            raise HTTPException(status_code=401, detail="Incorrect Current PIN: The current PIN provided is invalid.")

    drawer.pin_hash = hash_password(payload.new_pin.strip())
    drawer.is_pin_required = payload.enable_pin_auth
    db.commit()
    db.refresh(drawer)

    return {
        "success": True,
        "message": "Counter transaction PIN configured and activated successfully.",
        "has_pin": True,
        "is_pin_required": drawer.is_pin_required,
    }


def verify_drawer_pin(
    db: Session,
    drawer_id: uuid.UUID,
    payload: TellerDrawerVerifyPinRequest,
    current_user: any,
) -> dict:
    ensure_teller_columns(db)
    from app.auth.core import verify_password
    drawer = get_drawer(db, drawer_id)
    if not drawer.pin_hash:
        if current_user and getattr(current_user, "password_hash", None):
            valid = verify_password(payload.pin.strip(), current_user.password_hash)
            return {"valid": valid, "has_pin": False, "is_pin_required": False}
        return {"valid": True, "has_pin": False, "is_pin_required": False}

    valid = verify_password(payload.pin.strip(), drawer.pin_hash)
    if not valid and current_user and getattr(current_user, "password_hash", None):
        # Allow user account password fallback
        valid = verify_password(payload.pin.strip(), current_user.password_hash)

    return {"valid": valid, "has_pin": True, "is_pin_required": drawer.is_pin_required}


def _verify_counter_pin(drawer: TellerDrawer, counter_pin: Optional[str]):
    """Verify counter security PIN on financial transactions if PIN security is enabled."""
    if not drawer or not drawer.pin_hash or not drawer.is_pin_required:
        return
    from app.auth.core import verify_password
    if not counter_pin or not counter_pin.strip():
        raise HTTPException(
            status_code=401,
            detail=f"Counter PIN Required: Till drawer '{drawer.name}' requires your counter transaction authorization PIN to execute this financial operation."
        )
    if not verify_password(counter_pin.strip(), drawer.pin_hash):
        raise HTTPException(
            status_code=401,
            detail="Invalid Counter PIN: The counter transaction PIN entered is incorrect."
        )


def get_or_create_user_drawer(
    db: Session,
    user: any,
    branch_id: Optional[uuid.UUID] = None,
    currency_code: str = "RWF",
) -> TellerDrawer:
    """Ensure each teller/staff user has their own dedicated till drawer and COA ledger."""
    ensure_teller_columns(db)
    from app.institution.models import Institution, Branch, UserGLAccount
    from app.gl.models import ChartOfAccount

    # 1. Check if user already has an assigned active drawer
    drawer = db.query(TellerDrawer).filter(
        TellerDrawer.assigned_user_id == user.id,
        TellerDrawer.is_active == True,
    ).first()

    # Resolve user's configured COA if any
    user_gl_id = getattr(user, "gl_account_id", None)
    if not user_gl_id:
        ugl = db.query(UserGLAccount).filter(UserGLAccount.user_id == user.id).first()
        if ugl:
            user_gl_id = ugl.gl_account_id

    if drawer:
        if user_gl_id and drawer.gl_account_id != user_gl_id:
            drawer.gl_account_id = user_gl_id
            db.commit()
            db.refresh(drawer)
        return drawer

    # 2. Check if a drawer already exists for this COA
    if user_gl_id:
        drawer_by_coa = db.query(TellerDrawer).filter(
            TellerDrawer.gl_account_id == user_gl_id,
            TellerDrawer.is_active == True,
        ).first()
        if drawer_by_coa:
            drawer_by_coa.assigned_user_id = user.id
            db.commit()
            db.refresh(drawer_by_coa)
            return drawer_by_coa

    # 3. Resolve single institution
    inst = None
    if getattr(user, "institution_id", None):
        inst = db.query(Institution).filter(Institution.id == user.institution_id).first()
    if not inst:
        inst = db.query(Institution).first()
    if not inst:
        from app.institution.services import ALL_MODULE_CODES
        inst = Institution(
            name="Doez Microfinance Bank",
            code="DOEZ-HQ",
            currency_code="RWF",
            status_code="ACTIVE",
            subscribed_modules=ALL_MODULE_CODES,
        )
        db.add(inst)
        db.commit()
        db.refresh(inst)

    inst_id = inst.id

    # 4. Resolve branch
    effective_branch_id = branch_id or getattr(user, "branch_id", None)
    if not effective_branch_id and getattr(user, "employee", None) and user.employee.branch_id:
        effective_branch_id = user.employee.branch_id
    if not effective_branch_id:
        branch = db.query(Branch).filter(Branch.institution_id == inst_id).first()
        if not branch:
            branch = db.query(Branch).first()
        if not branch:
            branch = Branch(
                institution_id=inst_id,
                code="HQ-MAIN",
                name="Main Branch",
                is_head_office=True,
                status_code="ACTIVE",
            )
            db.add(branch)
            db.commit()
            db.refresh(branch)
        effective_branch_id = branch.id

    # 5. Resolve or create branch vault safe
    vault = db.query(TellerVault).filter(
        TellerVault.branch_id == effective_branch_id,
        TellerVault.is_active == True,
    ).first()
    if not vault:
        vault = TellerVault(
            institution_id=inst_id,
            branch_id=effective_branch_id,
            code="0001",
            name="MAIN VAULT",
            currency_code=currency_code,
            balance=Decimal("0"),
            is_active=True,
        )
        db.add(vault)
        db.flush()
        _get_or_create_vault_coa(db, vault)

    # 6. Generate unique drawer code for this user
    clean_username = (getattr(user, "username", "TELLER") or "TELLER").replace(" ", "").upper()[:4]
    base_code = f"T-{clean_username}"
    code = base_code
    counter = 1
    while db.query(TellerDrawer).filter(TellerDrawer.branch_id == effective_branch_id, TellerDrawer.code == code).first():
        code = f"{base_code}-{counter}"
        counter += 1

    # 7. Use COA name if user has linked COA
    drawer_name = None
    if user_gl_id:
        gl_obj = db.query(ChartOfAccount).filter(ChartOfAccount.id == user_gl_id).first()
        if gl_obj:
            drawer_name = gl_obj.name

    if not drawer_name:
        drawer_name = f"Till - @{getattr(user, 'username', 'user')}"

    drawer = TellerDrawer(
        institution_id=inst_id,
        branch_id=effective_branch_id,
        vault_id=vault.id,
        code=code,
        name=drawer_name,
        currency_code=currency_code,
        assigned_user_id=user.id,
        gl_account_id=user_gl_id,
        balance=Decimal("0"),
        status="CLOSED",
        is_active=True,
    )
    db.add(drawer)
    db.flush()
    if not drawer.gl_account_id:
        _get_or_create_drawer_coa(db, drawer)
    db.commit()
    db.refresh(drawer)
    return drawer


def list_drawers(
    db: Session,
    branch_id: Optional[uuid.UUID] = None,
    assigned_user_id: Optional[uuid.UUID] = None,
    active_only: bool = True,
    current_user: Optional[any] = None,
) -> List[TellerDrawer]:
    ensure_teller_columns(db)
    from app.auth.core import is_admin_or_supervisor
    from app.institution.models import UserGLAccount

    is_privileged = is_admin_or_supervisor(current_user, db) if current_user else True

    # Synchronize drawer association if current user has a COA
    if current_user:
        user_gl_id = getattr(current_user, "gl_account_id", None)
        if not user_gl_id:
            ugl = db.query(UserGLAccount).filter(UserGLAccount.user_id == current_user.id).first()
            if ugl:
                user_gl_id = ugl.gl_account_id
        if user_gl_id:
            existing_d = db.query(TellerDrawer).filter(
                TellerDrawer.gl_account_id == user_gl_id,
                TellerDrawer.is_active == True,
            ).first()
            if existing_d and existing_d.assigned_user_id != current_user.id:
                existing_d.assigned_user_id = current_user.id
                db.commit()

    # Non-privileged tellers can only see their own assigned drawer
    if current_user and not is_privileged:
        assigned_user_id = current_user.id

    q = db.query(TellerDrawer)
    if branch_id:
        q = q.filter(TellerDrawer.branch_id == branch_id)
    if assigned_user_id:
        q = q.filter(TellerDrawer.assigned_user_id == assigned_user_id)
    if active_only:
        q = q.filter(TellerDrawer.is_active == True)

    drawers = q.order_by(TellerDrawer.name).all()

    # Auto-provision drawer if user has a COA or is a teller and has no drawers in this branch
    if current_user and not drawers:
        try:
            new_drawer = get_or_create_user_drawer(db, current_user, branch_id=branch_id)
            if new_drawer:
                drawers = [new_drawer]
        except Exception as e:
            print(f"[list_drawers auto-provision] Notice: {e}")

    for d in drawers:
        _sync_drawer_balance(db, d)
    if drawers:
        try:
            db.commit()
        except Exception:
            db.rollback()

    return drawers


def update_drawer(db: Session, drawer_id: uuid.UUID, payload: TellerDrawerUpdate) -> TellerDrawer:
    ensure_teller_columns(db)
    drawer = get_drawer(db, drawer_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(drawer, field, val)
    db.commit()
    db.refresh(drawer)
    return drawer


def get_my_till(db: Session, user_id: uuid.UUID, institution_id: Optional[uuid.UUID] = None) -> dict:
    """Retrieve the assigned till/drawer, running balance, and active session for the authenticated user."""
    ensure_teller_columns(db)
    drawer = db.query(TellerDrawer).filter(
        TellerDrawer.assigned_user_id == user_id,
        TellerDrawer.is_active == True
    ).first()

    # Priority 2: Check if user currently has an active open session on any drawer
    if not drawer:
        active_sess = db.query(TellerSession).filter(
            TellerSession.teller_user_id == user_id,
            TellerSession.status.in_(["OPEN", "BALANCED", "DISCREPANCY"])
        ).order_by(TellerSession.opened_at.desc()).first()
        if active_sess:
            drawer = db.query(TellerDrawer).filter(
                TellerDrawer.id == active_sess.drawer_id,
                TellerDrawer.is_active == True
            ).first()
            if drawer and not drawer.assigned_user_id:
                drawer.assigned_user_id = user_id
                try:
                    db.commit()
                except Exception:
                    db.rollback()

    if not drawer:
        from app.institution.models import User, UserGLAccount
        user = db.query(User).filter(User.id == user_id).first()
        if user:
            user_gl_id = getattr(user, "gl_account_id", None)
            if not user_gl_id:
                ugl = db.query(UserGLAccount).filter(UserGLAccount.user_id == user_id).first()
                if ugl:
                    user_gl_id = ugl.gl_account_id
            if user_gl_id:
                drawer = db.query(TellerDrawer).filter(
                    TellerDrawer.gl_account_id == user_gl_id,
                    TellerDrawer.is_active == True
                ).first()
                if drawer:
                    drawer.assigned_user_id = user_id
                    try:
                        db.commit()
                    except Exception:
                        db.rollback()

    if drawer:
        _sync_drawer_balance(db, drawer)
        try:
            db.commit()
            db.refresh(drawer)
        except Exception:
            db.rollback()

    if not drawer:
        return {
            "has_till": False,
            "drawer_id": None,
            "drawer_code": None,
            "drawer_name": None,
            "currency_code": None,
            "balance": Decimal("0"),
            "min_balance": Decimal("0"),
            "max_balance": None,
            "drawer_status": "CLOSED",
            "has_active_session": False,
            "active_session_id": None,
            "active_session_number": None,
            "session_status": None,
            "opening_balance": Decimal("0"),
            "total_cash_in": Decimal("0"),
            "total_cash_out": Decimal("0"),
            "transaction_count": 0,
        }

    # Find any currently active or open session (by drawer or by this user)
    active_session = db.query(TellerSession).filter(
        TellerSession.drawer_id == drawer.id,
        TellerSession.status.in_(["OPEN", "BALANCED", "DISCREPANCY"])
    ).order_by(TellerSession.opened_at.desc()).first()

    if not active_session:
        active_session = db.query(TellerSession).filter(
            TellerSession.teller_user_id == user_id,
            TellerSession.status.in_(["OPEN", "BALANCED", "DISCREPANCY"])
        ).order_by(TellerSession.opened_at.desc()).first()

    if active_session:
        _sync_session_totals(db, active_session)
        try:
            db.commit()
            db.refresh(active_session)
        except Exception:
            db.rollback()

    return {
        "has_till": True,
        "drawer_id": drawer.id,
        "drawer_code": drawer.code,
        "drawer_name": drawer.name,
        "currency_code": drawer.currency_code,
        "balance": drawer.balance,
        "min_balance": drawer.min_balance,
        "max_balance": drawer.max_balance,
        "has_pin": bool(drawer.pin_hash),
        "is_pin_required": bool(drawer.is_pin_required),
        "drawer_status": drawer.status,
        "has_active_session": active_session is not None,
        "active_session_id": active_session.id if active_session else None,
        "active_session_number": active_session.session_number if active_session else None,
        "session_status": active_session.status if active_session else None,
        "opening_balance": active_session.opening_balance if active_session else Decimal("0"),
        "total_cash_in": active_session.total_cash_in if active_session else Decimal("0"),
        "total_cash_out": active_session.total_cash_out if active_session else Decimal("0"),
        "transaction_count": active_session.transaction_count if active_session else 0,
    }


# ══════════════════════════════════════════════════════════════
#  Sessions
# ══════════════════════════════════════════════════════════════

def open_session(db: Session, payload: TellerSessionOpen) -> TellerSession:
    drawer = get_drawer(db, payload.drawer_id)
    # ── EOD Operational Lockout Guard ──
    enforce_eod_transaction_guard(db, drawer.institution_id)
    # ── Counter PIN Security Guard ──
    _verify_counter_pin(drawer, payload.counter_pin)

    if drawer.status == "OPEN":
        raise HTTPException(status_code=409, detail="Drawer already has an open session")

    # ── Strict Till Refill Precondition Guard ──
    # To request shift opening, the till must have an approved or completed vault refill (VAULT_TO_DRAWER)
    latest_refill = (
        db.query(VaultTransfer)
        .filter(
            VaultTransfer.drawer_id == payload.drawer_id,
            VaultTransfer.direction == "VAULT_TO_DRAWER",
        )
        .order_by(VaultTransfer.requested_at.desc())
        .first()
    )

    if not latest_refill:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Till Refill Required: Drawer '{drawer.name}' has no recorded float refill from the vault safe. "
                "You must request a till refill (Vault-to-Till cash transfer) from the vault custodian "
                "and have it approved before requesting shift opening."
            )
        )

    if latest_refill.status in ("REQUESTED", "PENDING"):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Till Refill Pending Approval: Till refill #{latest_refill.transfer_number} for "
                f"{latest_refill.amount:,.2f} {drawer.currency_code} is still pending supervisor authorization. "
                "Your till refill must be approved before requesting shift opening."
            )
        )

    if latest_refill.status in ("REJECTED", "CANCELLED"):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Till Refill Inactive: The latest till refill request #{latest_refill.transfer_number} was {latest_refill.status}. "
                "Please submit a new float refill request and have it approved before opening your shift."
            )
        )

    # If the latest refill is APPROVED (pending handover execution), execute it now to fund the till
    if latest_refill.status == "APPROVED":
        _execute_vault_transfer_movement(db, latest_refill, executed_by=payload.opened_by)

    # Check no other OPEN or PENDING_OPEN session for this drawer
    existing = db.query(TellerSession).filter(
        TellerSession.drawer_id == payload.drawer_id,
        TellerSession.status.in_(["OPEN", "PENDING_OPEN"]),
    ).first()
    if existing:
        if existing.status == "OPEN":
            raise HTTPException(status_code=409, detail="An open session already exists for this drawer")
        else:
            raise HTTPException(status_code=409, detail="A session opening request is already pending supervisor approval")

    opening_bal = Decimal(str(payload.opening_balance or 0))
    if opening_bal <= Decimal("0"):
        if drawer.balance and drawer.balance > Decimal("0"):
            opening_bal = drawer.balance
        elif latest_refill and latest_refill.amount > Decimal("0"):
            opening_bal = latest_refill.amount

    status = "OPEN" if payload.auto_approve else "PENDING_OPEN"
    session = TellerSession(
        drawer_id=payload.drawer_id,
        teller_user_id=payload.teller_user_id,
        branch_id=payload.branch_id,
        session_number=payload.session_number,
        currency_code=payload.currency_code,
        opening_balance=opening_bal,
        opened_by=payload.opened_by,
        notes=payload.notes,
        status=status,
    )
    if payload.auto_approve:
        session.opened_at = datetime.utcnow()
        session.approved_by = payload.opened_by
        session.approved_at = datetime.utcnow()
        drawer.status = "OPEN"
        _sync_drawer_balance(db, drawer)

    db.add(session)
    db.commit()
    db.refresh(session)

    # Real-time event notification
    if not payload.auto_approve:
        from app.notifications.services import dispatch_in_app_notification
        from app.institution.models import User
        teller_user = db.query(User).filter(User.id == payload.teller_user_id).first()
        teller_name = (teller_user.full_name or teller_user.username) if teller_user else "Teller"
        dispatch_in_app_notification(
            db=db,
            institution_id=drawer.institution_id,
            subject=f"Shift Opening Request - Till {drawer.name}",
            body=f"{teller_name} requested to open till drawer '{drawer.name}' with initial cash {payload.opening_balance:,.2f} {drawer.currency_code}. Supervisor authorization required.",
            activity_type="TELLER_SHIFT",
            action_url="/teller",
            required_permission="TELLER_SESSION_APPROVE",
            department_name="Teller & Cash Operations",
            priority_code="HIGH",
            entity_type="teller_session",
            entity_id=session.id,
        )
        db.commit()

    return session


def approve_open_session(
    db: Session,
    session_id: uuid.UUID,
    payload: TellerSessionApproveRequest,
) -> TellerSession:
    sess = get_session(db, session_id)
    if sess.status == "OPEN":
        return sess
    if sess.status != "PENDING_OPEN":
        raise HTTPException(status_code=409, detail=f"Session is not in PENDING_OPEN status (current status: {sess.status})")

    # Dual-Control Maker-Checker Check
    if payload.approved_by and (payload.approved_by == sess.teller_user_id or payload.approved_by == sess.opened_by):
        raise HTTPException(
            status_code=403,
            detail="Dual-Control Violation: Maker-Checker principle prohibits a user from approving their own shift opening request. Another supervisor must verify."
        )

    drawer = get_drawer(db, sess.drawer_id)
    drawer.status = "OPEN"
    _sync_drawer_balance(db, drawer)

    sess.status = "OPEN"
    sess.opened_at = datetime.utcnow()
    sess.approved_by = payload.approved_by
    sess.approved_at = datetime.utcnow()
    if payload.notes:
        sess.notes = f"{sess.notes or ''} | Supervisor Approval: {payload.notes}".strip()

    db.commit()
    db.refresh(sess)

    # Dispatch notification to teller
    from app.notifications.services import dispatch_in_app_notification
    dispatch_in_app_notification(
        db=db,
        institution_id=drawer.institution_id,
        user_id=sess.teller_user_id,
        subject=f"Shift Opening Approved - Till {drawer.name}",
        body=f"Your shift opening request for till drawer '{drawer.name}' has been approved by supervisor. You may now perform cash operations.",
        activity_type="TELLER_SHIFT",
        action_url="/teller",
        priority_code="NORMAL",
        entity_type="teller_session",
        entity_id=sess.id,
    )
    db.commit()

    return sess


def reject_open_session(
    db: Session,
    session_id: uuid.UUID,
    payload: TellerSessionRejectRequest,
) -> TellerSession:
    sess = get_session(db, session_id)
    if sess.status != "PENDING_OPEN":
        raise HTTPException(status_code=409, detail=f"Session is not in PENDING_OPEN status (current status: {sess.status})")

    # Dual-Control Maker-Checker Check
    if payload.rejected_by and (payload.rejected_by == sess.teller_user_id or payload.rejected_by == sess.opened_by):
        raise HTTPException(
            status_code=403,
            detail="Dual-Control Violation: A user cannot review/reject their own shift opening request."
        )

    sess.status = "REJECTED_OPEN"
    sess.rejection_reason = payload.reason
    sess.reviewed_by = payload.rejected_by
    sess.reviewed_at = datetime.utcnow()

    drawer = get_drawer(db, sess.drawer_id)
    drawer.status = "CLOSED"

    db.commit()
    db.refresh(sess)

    # Dispatch notification to teller
    from app.notifications.services import dispatch_in_app_notification
    dispatch_in_app_notification(
        db=db,
        institution_id=drawer.institution_id,
        user_id=sess.teller_user_id,
        subject=f"Shift Opening Declined - Till {drawer.name}",
        body=f"Your shift opening request for till drawer '{drawer.name}' was declined. Reason: {payload.reason or 'No reason specified'}",
        activity_type="TELLER_SHIFT",
        action_url="/teller",
        priority_code="HIGH",
        entity_type="teller_session",
        entity_id=sess.id,
    )
    db.commit()

    return sess


def _sync_session_totals(db: Session, sess: TellerSession) -> None:
    if not sess:
        return
    from app.teller.models import VaultTransfer, TellerTransaction
    from sqlalchemy import func

    # 1. Opening balance reconciliation
    if sess.opening_balance is None or sess.opening_balance == Decimal("0"):
        latest_refill = db.query(VaultTransfer).filter(
            VaultTransfer.drawer_id == sess.drawer_id,
            VaultTransfer.direction == "VAULT_TO_DRAWER",
            VaultTransfer.status.in_(["COMPLETED", "EXECUTED"])
        ).order_by(VaultTransfer.requested_at.desc()).first()
        if latest_refill and latest_refill.amount > Decimal("0"):
            sess.opening_balance = latest_refill.amount

    # 2. Reconcile total cash in and total cash out from transactions in this session
    t_in = db.query(func.coalesce(func.sum(TellerTransaction.amount), 0)).filter(
        TellerTransaction.session_id == sess.id,
        TellerTransaction.direction == "IN",
        TellerTransaction.status.in_(["COMPLETED", "POSTED"])
    ).scalar() or Decimal("0")

    t_out = db.query(func.coalesce(func.sum(TellerTransaction.amount), 0)).filter(
        TellerTransaction.session_id == sess.id,
        TellerTransaction.direction == "OUT",
        TellerTransaction.status.in_(["COMPLETED", "POSTED"])
    ).scalar() or Decimal("0")

    # 3. Reconcile Vault Transfers (Cash Skims and Replenishments) for this drawer during this session
    vt_in = Decimal("0")
    vt_out = Decimal("0")
    start_time = sess.opened_at or sess.created_at
    if start_time:
        # All completed cash skims from drawer to vault during this session count as cash OUT from till
        vt_out = db.query(func.coalesce(func.sum(VaultTransfer.amount), 0)).filter(
            VaultTransfer.drawer_id == sess.drawer_id,
            VaultTransfer.direction == "DRAWER_TO_VAULT",
            VaultTransfer.status.in_(["COMPLETED", "EXECUTED"]),
            func.coalesce(VaultTransfer.transferred_at, VaultTransfer.approved_at, VaultTransfer.requested_at) >= start_time
        ).scalar() or Decimal("0")

        # Additional completed replenishments from vault to drawer after session start count as cash IN
        vt_in = db.query(func.coalesce(func.sum(VaultTransfer.amount), 0)).filter(
            VaultTransfer.drawer_id == sess.drawer_id,
            VaultTransfer.direction == "VAULT_TO_DRAWER",
            VaultTransfer.status.in_(["COMPLETED", "EXECUTED"]),
            func.coalesce(VaultTransfer.transferred_at, VaultTransfer.approved_at, VaultTransfer.requested_at) > start_time
        ).scalar() or Decimal("0")

    cnt = db.query(func.count(TellerTransaction.id)).filter(
        TellerTransaction.session_id == sess.id,
        TellerTransaction.status.in_(["COMPLETED", "POSTED"])
    ).scalar() or 0

    sess.total_cash_in = Decimal(str(t_in)) + Decimal(str(vt_in))
    sess.total_cash_out = Decimal(str(t_out)) + Decimal(str(vt_out))
    sess.transaction_count = cnt


def get_session(db: Session, session_id: uuid.UUID) -> TellerSession:
    sess = db.query(TellerSession).filter(TellerSession.id == session_id).first()
    if not sess:
        raise HTTPException(status_code=404, detail="Teller session not found")
    _sync_session_totals(db, sess)
    try:
        db.commit()
        db.refresh(sess)
    except Exception:
        db.rollback()
    return sess


def list_sessions(
    db: Session,
    drawer_id: Optional[uuid.UUID] = None,
    teller_user_id: Optional[uuid.UUID] = None,
    branch_id: Optional[uuid.UUID] = None,
    status: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[TellerSession]:
    q = db.query(TellerSession)
    if drawer_id:
        q = q.filter(TellerSession.drawer_id == drawer_id)
    if teller_user_id:
        q = q.filter(TellerSession.teller_user_id == teller_user_id)
    if branch_id:
        q = q.filter(TellerSession.branch_id == branch_id)
    if status:
        q = q.filter(TellerSession.status == status)
    sessions = q.order_by(TellerSession.opened_at.desc()).offset(offset).limit(limit).all()
    for s in sessions:
        _sync_session_totals(db, s)
    if sessions:
        try:
            db.commit()
        except Exception:
            db.rollback()
    return sessions


def close_session(
    db: Session,
    session_id: uuid.UUID,
    payload: TellerSessionCloseRequest,
) -> TellerSession:
    sess = get_session(db, session_id)
    if sess.status in ("BALANCED", "CLOSED", "DISCREPANCY", "SUPERVISOR_REVIEWED"):
        # Already closed / balanced — ensure drawer is closed and return gracefully
        drawer = get_drawer(db, sess.drawer_id)
        if drawer.status != "CLOSED":
            drawer.status = "CLOSED"
            db.commit()
        return sess

    if sess.status == "PENDING_CLOSE":
        # Already requested close
        return sess

    if sess.status != "OPEN":
        raise HTTPException(status_code=409, detail=f"Session is not OPEN (current status: {sess.status})")

    drawer = get_drawer(db, sess.drawer_id)
    # ── Counter PIN Security Guard ──
    _verify_counter_pin(drawer, payload.counter_pin)

    # ── Strict Zero-Balance Precondition Guard for Shift Close ──
    # Shift should not be closed while till still has balance
    if drawer.balance > Decimal("0.01") or payload.counted_balance > Decimal("0.01"):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Till Balance Remaining: Till drawer '{drawer.name}' currently has a cash balance of "
                f"{drawer.balance:,.2f} {drawer.currency_code} (Counted: {payload.counted_balance:,.2f} {drawer.currency_code}). "
                "Shift cannot be closed while the till still has balance. "
                "You must transfer all remaining cash back to the vault safe (Drawer-to-Vault transfer) "
                "so the drawer balance is 0.00 before closing the shift."
            )
        )

    # Calculate expected closing balance
    expected = sess.opening_balance + sess.total_cash_in - sess.total_cash_out
    overage = payload.counted_balance - expected

    sess.counted_balance = payload.counted_balance
    sess.closing_balance = expected
    sess.overage_shortage = overage
    sess.closed_by = payload.closed_by
    sess.notes = payload.notes or sess.notes

    if payload.auto_approve:
        sess.closed_at = datetime.utcnow()
        sess.balanced_at = datetime.utcnow()
        sess.approved_by = payload.closed_by
        sess.approved_at = datetime.utcnow()
        if abs(overage) < Decimal("0.01"):
            sess.status = "BALANCED"
        else:
            sess.status = "DISCREPANCY"

        drawer = get_drawer(db, sess.drawer_id)
        drawer.status = "CLOSED"
        drawer.balance = Decimal("0.00")
    else:
        # Request supervisor approval
        sess.status = "PENDING_CLOSE"

    db.commit()
    db.refresh(sess)

    # Real-time event notification
    if not payload.auto_approve:
        from app.notifications.services import dispatch_in_app_notification
        from app.institution.models import User
        teller_user = db.query(User).filter(User.id == sess.teller_user_id).first()
        teller_name = (teller_user.full_name or teller_user.username) if teller_user else "Teller"
        drawer = get_drawer(db, sess.drawer_id)
        dispatch_in_app_notification(
            db=db,
            institution_id=drawer.institution_id,
            subject=f"Shift Close Verification - Till {drawer.name}",
            body=f"{teller_name} submitted shift reconciliation for till drawer '{drawer.name}' (Closing cash: {payload.counted_balance:,.2f} {drawer.currency_code}, Diff: {overage:,.2f}). Supervisor sign-off required.",
            activity_type="TELLER_SHIFT",
            action_url="/teller",
            required_permission="TELLER_SESSION_APPROVE",
            department_name="Teller & Cash Operations",
            priority_code="HIGH",
            entity_type="teller_session",
            entity_id=sess.id,
        )
        db.commit()

    return sess


def approve_close_session(
    db: Session,
    session_id: uuid.UUID,
    payload: TellerSessionApproveRequest,
) -> TellerSession:
    sess = get_session(db, session_id)
    if sess.status in ("BALANCED", "CLOSED", "DISCREPANCY", "SUPERVISOR_REVIEWED"):
        drawer = get_drawer(db, sess.drawer_id)
        if drawer.status != "CLOSED":
            drawer.status = "CLOSED"
            db.commit()
        return sess

    if sess.status != "PENDING_CLOSE":
        raise HTTPException(status_code=409, detail=f"Session is not in PENDING_CLOSE status (current status: {sess.status})")

    # Dual-Control Maker-Checker Check
    if payload.approved_by and (payload.approved_by == sess.teller_user_id or payload.approved_by == sess.closed_by or payload.approved_by == sess.opened_by):
        raise HTTPException(
            status_code=403,
            detail="Dual-Control Violation: Maker-Checker principle prohibits a user from approving their own shift closure. Another supervisor must verify."
        )

    drawer = get_drawer(db, sess.drawer_id)
    if drawer.balance > Decimal("0.00"):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Till Balance Not Zero: Cannot approve shift closure while drawer '{drawer.name}' "
                f"still holds a balance of {drawer.balance:,.2f} {drawer.currency_code}. "
                "Cashier must transfer all remaining cash to the branch master vault first."
            )
        )

    expected = sess.closing_balance if sess.closing_balance is not None else (sess.opening_balance + sess.total_cash_in - sess.total_cash_out)
    counted = sess.counted_balance if sess.counted_balance is not None else expected
    overage = counted - expected

    sess.closed_at = datetime.utcnow()
    sess.balanced_at = datetime.utcnow()
    sess.approved_by = payload.approved_by
    sess.approved_at = datetime.utcnow()
    sess.reviewed_by = payload.approved_by
    sess.reviewed_at = datetime.utcnow()

    if abs(overage) < Decimal("0.01"):
        sess.status = "BALANCED"
    else:
        sess.status = "DISCREPANCY"

    if payload.notes:
        sess.notes = f"{sess.notes or ''} | Supervisor Close Approval: {payload.notes}".strip()

    drawer = get_drawer(db, sess.drawer_id)
    drawer.status = "CLOSED"
    drawer.balance = expected

    db.commit()
    db.refresh(sess)

    # Dispatch notification to teller
    from app.notifications.services import dispatch_in_app_notification
    dispatch_in_app_notification(
        db=db,
        institution_id=drawer.institution_id,
        user_id=sess.teller_user_id,
        subject=f"Shift Close Approved - Till {drawer.name}",
        body=f"Supervisor approved shift closure and reconciliation for till drawer '{drawer.name}'. Status: {sess.status}.",
        activity_type="TELLER_SHIFT",
        action_url="/teller",
        priority_code="NORMAL",
        entity_type="teller_session",
        entity_id=sess.id,
    )
    db.commit()

    return sess


def reject_close_session(
    db: Session,
    session_id: uuid.UUID,
    payload: TellerSessionRejectRequest,
) -> TellerSession:
    sess = get_session(db, session_id)
    if sess.status != "PENDING_CLOSE":
        raise HTTPException(status_code=409, detail=f"Session is not in PENDING_CLOSE status (current status: {sess.status})")

    # Dual-Control Maker-Checker Check
    if payload.rejected_by and (payload.rejected_by == sess.teller_user_id or payload.rejected_by == sess.closed_by or payload.rejected_by == sess.opened_by):
        raise HTTPException(
            status_code=403,
            detail="Dual-Control Violation: A user cannot review/reopen their own shift closing request."
        )

    # Reopen session for teller recount / correction
    sess.status = "OPEN"
    sess.rejection_reason = payload.reason
    sess.reviewed_by = payload.rejected_by
    sess.reviewed_at = datetime.utcnow()

    drawer = get_drawer(db, sess.drawer_id)

    db.commit()
    db.refresh(sess)

    # Dispatch notification to teller
    from app.notifications.services import dispatch_in_app_notification
    dispatch_in_app_notification(
        db=db,
        institution_id=drawer.institution_id,
        user_id=sess.teller_user_id,
        subject=f"Shift Close Reopened - Till {drawer.name}",
        body=f"Supervisor requested recount / correction for till drawer '{drawer.name}'. Reason: {payload.reason or 'None'}",
        activity_type="TELLER_SHIFT",
        action_url="/teller",
        priority_code="HIGH",
        entity_type="teller_session",
        entity_id=sess.id,
    )
    db.commit()

    return sess


def review_session(
    db: Session,
    session_id: uuid.UUID,
    payload: TellerSessionReviewRequest,
) -> TellerSession:
    sess = get_session(db, session_id)
    if sess.status not in ("BALANCED", "DISCREPANCY"):
        raise HTTPException(status_code=409, detail="Session must be BALANCED or DISCREPANCY to review")

    # Dual-Control Maker-Checker Check
    if payload.reviewed_by and (payload.reviewed_by == sess.teller_user_id or payload.reviewed_by == sess.closed_by or payload.reviewed_by == sess.opened_by):
        raise HTTPException(
            status_code=403,
            detail="Dual-Control Violation: Cannot supervisor-review your own shift session."
        )

    sess.status = "SUPERVISOR_REVIEWED"
    sess.reviewed_by = payload.reviewed_by
    sess.reviewed_at = datetime.utcnow()
    if payload.notes:
        sess.notes = payload.notes
    db.commit()
    db.refresh(sess)
    return sess


# ══════════════════════════════════════════════════════════════
#  Teller Transactions
# ══════════════════════════════════════════════════════════════

def post_transaction(db: Session, payload: TellerTransactionCreate) -> TellerTransaction:
    drawer = get_drawer(db, payload.drawer_id)
    # ── EOD Operational Lockout Guard ──
    enforce_eod_transaction_guard(db, drawer.institution_id)
    # ── Counter PIN Security Guard ──
    _verify_counter_pin(drawer, payload.counter_pin)

    sess = get_session(db, payload.session_id)
    if sess.status != "OPEN":
        raise HTTPException(status_code=409, detail="Cannot post transaction to a closed session")

    # Core account synchronization if account_id is supplied and not already linked
    core_txn_id = payload.transaction_id
    resolved_client_id = payload.client_id

    if payload.account_id and not core_txn_id:
        from app.account.models import Account, AccountHolder
        from app.transactions.services import create_transaction
        from app.transactions.schemas import TransactionCreate

        acc = db.query(Account).filter(Account.id == payload.account_id).first()
        if not acc:
            raise HTTPException(status_code=404, detail="Account not found")

        # ── Account Type Guard: Direct Cash Withdrawals only allowed from CURRENT accounts ──
        if payload.direction == "OUT" or payload.transaction_type in ("WITHDRAWAL", "CASH_OUT", "TELLER_WITHDRAWAL"):
            acc_type = (acc.account_type_code or "").upper()
            if acc_type not in ("CURRENT", "CHECKING"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=(
                        f"Direct cash withdrawals are not permitted from {acc.account_type_code} accounts. "
                        f"Direct withdrawals are strictly restricted to CURRENT accounts. "
                        f"Please transfer funds from account {acc.account_number} to a Current account first."
                    )
                )

        if not resolved_client_id:
            holder = db.query(AccountHolder).filter(
                AccountHolder.account_id == acc.id,
                AccountHolder.holder_role_code == "PRIMARY"
            ).first() or db.query(AccountHolder).filter(
                AccountHolder.account_id == acc.id
            ).first()
            if holder:
                resolved_client_id = holder.client_id

        acc_direction = "CREDIT" if payload.direction == "IN" else "DEBIT"
        txn_type = (
            payload.transaction_type
            if payload.transaction_type in ("DEPOSIT", "WITHDRAWAL", "LOAN_REPAYMENT", "FEE_COLLECTION")
            else ("DEPOSIT" if payload.direction == "IN" else "WITHDRAWAL")
        )

        fee_items = None
        if payload.fees is not None:
            fee_items = payload.fees
        elif payload.fee_amount is not None:
            if Decimal(str(payload.fee_amount)) > 0:
                from app.transactions.schemas import TransactionFeeCreate
                fee_items = [
                    TransactionFeeCreate(
                        fee_type_id=uuid.UUID("00000000-0000-0000-0000-000000000000"),
                        fee_code="WITHDRAWAL_FEE" if payload.direction == "OUT" else "DEPOSIT_FEE",
                        fee_name="Cash Withdrawal Fee" if payload.direction == "OUT" else "Cash Deposit Processing Fee",
                        amount=Decimal(str(payload.fee_amount)),
                        currency_code=payload.currency_code or acc.currency_code
                    )
                ]
            else:
                fee_items = []  # Explicitly waived (fee_amount == 0)
        elif txn_type in ("WITHDRAWAL", "DEPOSIT") or payload.direction in ("OUT", "IN"):
            # Auto-resolve configured fee tariff for teller cash transaction if not explicitly passed
            try:
                from app.fees.services import resolve_and_calculate_fee
                from app.transactions.schemas import TransactionFeeCreate

                op_name = "WITHDRAWAL" if (txn_type == "WITHDRAWAL" or payload.direction == "OUT") else "DEPOSIT"
                fee_calc = resolve_and_calculate_fee(
                    db=db,
                    institution_id=acc.institution_id,
                    operation_type=op_name,
                    amount=payload.amount,
                    currency_code=payload.currency_code or acc.currency_code,
                    channel_code="TELLER"
                )
                if fee_calc and fee_calc.total_fee > 0:
                    default_code = "WITHDRAWAL_FEE" if op_name == "WITHDRAWAL" else "DEPOSIT_FEE"
                    default_name = "Over-the-Counter Cash Withdrawal Fee" if op_name == "WITHDRAWAL" else "Over-the-Counter Cash Deposit Processing Fee"
                    fee_items = [
                        TransactionFeeCreate(
                            fee_type_id=fee_calc.fee_definition_id,
                            fee_code=fee_calc.fee_definition_code or default_code,
                            fee_name=fee_calc.calculation_breakdown or default_name,
                            amount=Decimal(str(fee_calc.total_fee)),
                            currency_code=payload.currency_code or acc.currency_code
                        )
                    ]
                else:
                    fee_items = []
            except Exception as fe_err:
                print(f"[Teller Auto Fee Resolution Notice]: {fe_err}")
                fee_items = []

        core_payload = TransactionCreate(
            institution_id=acc.institution_id,
            branch_id=acc.branch_id or drawer.branch_id,
            account_id=acc.id,
            transaction_type_code=txn_type,
            channel_code="TELLER",
            direction_code=acc_direction,
            amount=payload.amount,
            currency_code=payload.currency_code or acc.currency_code,
            narrative=payload.description or f"Teller {payload.transaction_type} - {payload.reference_number}",
            description=payload.description or f"Teller {payload.transaction_type} ref {payload.reference_number}",
            fees=fee_items,
            auto_post=True,
        )
        core_txn = create_transaction(db, core_payload)
        core_txn_id = core_txn.id

    calculated_fee_total = Decimal("0")
    if fee_items:
        for f in fee_items:
            amt = getattr(f, "amount", 0) if not isinstance(f, dict) else f.get("amount", 0)
            calculated_fee_total += Decimal(str(amt))
    elif payload.fee_amount and Decimal(str(payload.fee_amount)) > 0:
        calculated_fee_total = Decimal(str(payload.fee_amount))

    txn_data = payload.model_dump(exclude={"fees", "fee_amount", "counter_pin"})
    if core_txn_id:
        txn_data["transaction_id"] = core_txn_id
    if resolved_client_id:
        txn_data["client_id"] = resolved_client_id
    txn_data["fee_amount"] = calculated_fee_total

    # Validate note denomination breakdown if provided
    if payload.denominations:
        denom_sum = Decimal("0")
        for val_str, qty in payload.denominations.items():
            if qty and int(qty) > 0:
                try:
                    denom_sum += Decimal(str(val_str)) * Decimal(str(qty))
                except Exception:
                    pass
        if denom_sum > 0 and abs(denom_sum - Decimal(str(payload.amount))) > Decimal("0.0001"):
            raise HTTPException(
                status_code=422,
                detail=f"Denomination breakdown total ({denom_sum}) does not match transaction amount ({payload.amount})."
            )

    txn = TellerTransaction(**txn_data)
    db.add(txn)

    # Update session running totals
    if payload.direction == "IN":
        sess.total_cash_in += payload.amount
        drawer.balance += payload.amount
    else:
        if drawer.balance < payload.amount:
            raise HTTPException(status_code=422, detail="Insufficient cash in drawer for withdrawal")
        sess.total_cash_out += payload.amount
        drawer.balance -= payload.amount

    sess.transaction_count += 1

    # Automated Double-Entry GL Journal Posting for Teller Operation
    try:
        from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount
        from app.gl.services import _post_lines_to_general_ledger, _teller_journal_entry_number

        drawer_coa = _get_or_create_drawer_coa(db, drawer)
        liability_coa = None

        if payload.account_id:
            from app.account.models import Account, AccountProduct
            target_acc = db.query(Account).filter(Account.id == payload.account_id).first()
            if target_acc:
                if getattr(target_acc, "gl_account_id", None):
                    liability_coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == target_acc.gl_account_id).first()
                elif getattr(target_acc, "account_product_id", None):
                    prod = db.query(AccountProduct).filter(AccountProduct.id == target_acc.account_product_id).first()
                    if prod and getattr(prod, "gl_account_id", None):
                        liability_coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == prod.gl_account_id).first()

        if not liability_coa:
            liability_coa = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == drawer.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.usage_type.in_(["ACCOUNT", "DEPOSIT_PRODUCT", "GENERAL"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).order_by(ChartOfAccount.code.asc()).first()
        if not liability_coa:
            liability_coa = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == drawer.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).order_by(ChartOfAccount.code.asc()).first()

        if drawer_coa and liability_coa:
            entry_num = _teller_journal_entry_number(txn.id)
            existing_je = db.query(JournalEntry).filter(
                JournalEntry.institution_id == drawer.institution_id,
                JournalEntry.entry_number == entry_num
            ).first()

            if not existing_je:
                je = JournalEntry(
                    institution_id=drawer.institution_id,
                    branch_id=drawer.branch_id,
                    transaction_id=core_txn_id,
                    entry_number=entry_num,
                    entry_date=datetime.utcnow().date(),
                    description=f"Teller {payload.transaction_type}: {payload.description or payload.reference_number}",
                    currency_code=drawer.currency_code,
                    status_code="DRAFT",
                )
                db.add(je)
                db.flush()

                total_fee_amt = Decimal("0")
                if fee_items:
                    for f in fee_items:
                        amt = getattr(f, "amount", 0) if not isinstance(f, dict) else f.get("amount", 0)
                        total_fee_amt += Decimal(str(amt))

                if payload.direction == "IN":  # Deposit: Debit Till Cash Asset, Credit Customer Deposit Liability (net of fee), Credit Fee Income GL (if any)
                    line_dr = JournalEntryLine(journal_entry_id=je.id, gl_account_id=drawer_coa.id, line_number=1, debit_amount=payload.amount, credit_amount=Decimal("0"), narrative=f"Till Cash In - {drawer.name}")
                    db.add(line_dr)

                    if total_fee_amt > 0:
                        net_credit = max(Decimal("0"), payload.amount - total_fee_amt)
                        line_cr1 = JournalEntryLine(journal_entry_id=je.id, gl_account_id=liability_coa.id, line_number=2, debit_amount=Decimal("0"), credit_amount=net_credit, narrative=f"Customer Deposit Credit (Net of Fee) - {payload.reference_number}")
                        db.add(line_cr1)

                        fee_coa = db.query(ChartOfAccount).filter(
                            ChartOfAccount.institution_id == drawer.institution_id,
                            ChartOfAccount.usage_type == "FEES_CHARGES",
                            ChartOfAccount.is_postable == True,
                            ChartOfAccount.is_active == True,
                        ).first() or db.query(ChartOfAccount).filter(
                            ChartOfAccount.institution_id == drawer.institution_id,
                            ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"]),
                            ChartOfAccount.is_postable == True,
                            ChartOfAccount.is_active == True,
                        ).first()
                        if fee_coa:
                            line_cr2 = JournalEntryLine(journal_entry_id=je.id, gl_account_id=fee_coa.id, line_number=3, debit_amount=Decimal("0"), credit_amount=total_fee_amt, narrative=f"Teller Deposit Processing Fee Income - {payload.reference_number}")
                            db.add(line_cr2)
                    else:
                        line_cr = JournalEntryLine(journal_entry_id=je.id, gl_account_id=liability_coa.id, line_number=2, debit_amount=Decimal("0"), credit_amount=payload.amount, narrative=f"Customer Deposit Credit - {payload.reference_number}")
                        db.add(line_cr)
                else:  # Withdrawal: Debit Customer Deposit Liability (amount + fees), Credit Till Cash Asset (amount), Credit Fee Income GL (fees)
                    total_cust_debit = payload.amount + total_fee_amt
                    line_dr = JournalEntryLine(journal_entry_id=je.id, gl_account_id=liability_coa.id, line_number=1, debit_amount=total_cust_debit, credit_amount=Decimal("0"), narrative=f"Customer Withdrawal & Fee Debit - {payload.reference_number}")
                    line_cr1 = JournalEntryLine(journal_entry_id=je.id, gl_account_id=drawer_coa.id, line_number=2, debit_amount=Decimal("0"), credit_amount=payload.amount, narrative=f"Till Cash Out - {drawer.name}")
                    db.add(line_dr)
                    db.add(line_cr1)

                    if total_fee_amt > 0:
                        fee_coa = db.query(ChartOfAccount).filter(
                            ChartOfAccount.institution_id == drawer.institution_id,
                            ChartOfAccount.usage_type == "FEES_CHARGES",
                            ChartOfAccount.is_postable == True,
                            ChartOfAccount.is_active == True,
                        ).first() or db.query(ChartOfAccount).filter(
                            ChartOfAccount.institution_id == drawer.institution_id,
                            ChartOfAccount.account_category_code.in_(["REVENUE", "INCOME"]),
                            ChartOfAccount.is_postable == True,
                            ChartOfAccount.is_active == True,
                        ).first()
                        if fee_coa:
                            line_cr2 = JournalEntryLine(journal_entry_id=je.id, gl_account_id=fee_coa.id, line_number=3, debit_amount=Decimal("0"), credit_amount=total_fee_amt, narrative=f"Teller Withdrawal Fee Income - {payload.reference_number}")
                            db.add(line_cr2)

                db.flush()
                _post_lines_to_general_ledger(db, je)
    except Exception as ge:
        print(f"[Teller Counter GL Posting] Notice: {ge}")

    db.commit()
    db.refresh(txn)
    db.refresh(drawer)
    db.refresh(sess)

    # ── Check Maximum Holding Limit & Trigger Automated Skim Notification ──
    if drawer.max_balance and drawer.balance > drawer.max_balance:
        excess = drawer.balance - drawer.max_balance
        try:
            from app.notifications.services import dispatch_in_app_notification
            dispatch_in_app_notification(
                db=db,
                institution_id=drawer.institution_id,
                user_id=sess.teller_user_id,
                subject=f"⚠️ Till Holding Limit Exceeded - Cash Skim Required ({drawer.name})",
                body=(
                    f"Till drawer '{drawer.name}' physical balance ({drawer.balance:,.2f} {drawer.currency_code}) "
                    f"exceeds the maximum authorized holding limit of {drawer.max_balance:,.2f} {drawer.currency_code} "
                    f"by {excess:,.2f} {drawer.currency_code}. Under CBS cash handling policy, please perform a cash skim (Drawer-to-Vault transfer) immediately."
                ),
                activity_type="TELLER_SKIM_REQUIRED",
                action_url="/teller",
                priority_code="HIGH",
                entity_type="teller_drawer",
                entity_id=drawer.id,
            )
            db.commit()
        except Exception as ne:
            print(f"[Skim Notification Notice]: {ne}")

    return txn


def reverse_transaction(
    db: Session,
    transaction_id: uuid.UUID,
    payload: Optional[TellerTransactionReverseRequest] = None,
    current_user: Optional[any] = None,
) -> TellerTransaction:
    orig = db.query(TellerTransaction).filter(TellerTransaction.id == transaction_id).first()
    if not orig:
        raise HTTPException(status_code=404, detail="Teller transaction not found")
    if orig.status == "REVERSED":
        raise HTTPException(status_code=409, detail="Transaction has already been reversed")
    if orig.transaction_type in {"LOAN_DISBURSEMENT", "LOAN_DISBURSEMENT_FUNDING"}:
        raise HTTPException(
            status_code=409,
            detail="Loan disbursements must use the coordinated loan reversal request and supervisor approval workflow.",
        )

    drawer = get_drawer(db, orig.drawer_id)
    # ── EOD Operational Lockout Guard ──
    enforce_eod_transaction_guard(db, drawer.institution_id)
    # ── Counter PIN Security Guard ──
    _verify_counter_pin(drawer, payload.counter_pin if payload else None)

    sess = get_session(db, orig.session_id)
    if sess.status != "OPEN":
        raise HTTPException(status_code=409, detail="Cannot reverse transaction: Teller shift session is closed")

    reversed_by = payload.reversed_by if payload else None
    if not reversed_by and current_user:
        reversed_by = current_user.id
    reason = payload.reason if (payload and payload.reason) else "Teller counter transaction reversal"

    # ── Maker-Checker / Supervisor Authorization Guard ──
    from app.auth.core import is_admin_or_supervisor
    is_sup = is_admin_or_supervisor(current_user, db) if current_user else True
    
    if current_user and not is_sup:
        raise HTTPException(
            status_code=403,
            detail="Supervisor Authorization Required: Only a Branch Supervisor or Administrator can authorize and execute transaction reversals. Submit a reversal request for approval."
        )

    # 1. Reverse core customer account balance if linked to an account
    if orig.account_id and orig.transaction_id:
        from app.account.models import Account
        from app.transactions.models import Transaction, TransactionReversal
        from app.transactions.services import _apply_balance_update

        core_txn = db.query(Transaction).filter(Transaction.id == orig.transaction_id).first()
        if core_txn and core_txn.status_code not in ("REVERSED", "CANCELLED"):
            # If original was DEPOSIT (CREDIT to customer), reversal is DEBIT from customer
            if core_txn.direction_code == "CREDIT":
                acc = db.query(Account).filter(Account.id == orig.account_id).first()
                if acc:
                    avail = Decimal(str(acc.balance or 0))
                    if avail < orig.amount:
                        raise HTTPException(
                            status_code=422,
                            detail=f"Cannot reverse deposit: Customer account has available balance of {avail:,.2f} {orig.currency_code}, which is less than the deposit reversal amount of {orig.amount:,.2f} {orig.currency_code}."
                        )

            rev_direction = "CREDIT" if core_txn.direction_code == "DEBIT" else "DEBIT"
            
            counter_txn = Transaction(
                institution_id=core_txn.institution_id,
                branch_id=core_txn.branch_id,
                account_id=core_txn.account_id,
                transaction_type_code="REVERSAL",
                channel_code="TELLER",
                status_code="POSTED",
                direction_code=rev_direction,
                amount=core_txn.amount,
                currency_code=core_txn.currency_code,
                narrative=f"Reversal of Teller Txn {orig.reference_number}: {reason}",
                description=f"Reversal of {core_txn.id}: {reason}",
                posted_at=datetime.utcnow(),
                created_by=reversed_by,
                external_reference=f"REV-{orig.reference_number}"
            )
            db.add(counter_txn)
            db.flush()

            core_rev_record = TransactionReversal(
                original_transaction_id=core_txn.id,
                reversal_transaction_id=counter_txn.id,
                reason=reason,
                reversed_by=reversed_by,
                reversed_at=datetime.utcnow()
            )
            db.add(core_rev_record)
            core_txn.status_code = "REVERSED"

            _apply_balance_update(db, core_txn.account_id, rev_direction, core_txn.amount, counter_txn.id)

    # 2. Reverse Till Drawer Physical Cash Balance
    if orig.direction == "IN":  # Deposit was IN -> Reversal is cash OUT of till
        if drawer.balance < orig.amount:
            raise HTTPException(
                status_code=422,
                detail=f"Insufficient drawer cash: Till drawer currently holds {drawer.balance:,.2f} {drawer.currency_code}, cannot reverse deposit of {orig.amount:,.2f} {orig.currency_code}."
            )
        drawer.balance -= orig.amount
        sess.total_cash_in = max(Decimal("0"), sess.total_cash_in - orig.amount)
    else:  # Withdrawal was OUT -> Reversal is cash IN to till
        drawer.balance += orig.amount
        sess.total_cash_out = max(Decimal("0"), sess.total_cash_out - orig.amount)

    # 3. Automated Double-Entry GL Journal Entry Reversal
    try:
        from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount
        from app.gl.services import _post_lines_to_general_ledger

        drawer_coa = _get_or_create_drawer_coa(db, drawer)
        liability_coa = None
        if orig.account_id:
            from app.account.models import Account, AccountProduct
            target_acc = db.query(Account).filter(Account.id == orig.account_id).first()
            if target_acc:
                if getattr(target_acc, "gl_account_id", None):
                    liability_coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == target_acc.gl_account_id).first()
                elif getattr(target_acc, "account_product_id", None):
                    prod = db.query(AccountProduct).filter(AccountProduct.id == target_acc.account_product_id).first()
                    if prod and getattr(prod, "gl_account_id", None):
                        liability_coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == prod.gl_account_id).first()

        if not liability_coa:
            liability_coa = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == drawer.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.usage_type.in_(["ACCOUNT", "DEPOSIT_PRODUCT", "GENERAL"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True
            ).order_by(ChartOfAccount.code.asc()).first()
        if not liability_coa:
            liability_coa = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == drawer.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True
            ).order_by(ChartOfAccount.code.asc()).first()

        if drawer_coa and liability_coa:
            rev_je_num = f"JE-REV-{orig.reference_number or 'TXN'}-{orig.id.hex[:8].upper()}"
            existing_rev_je = db.query(JournalEntry).filter(
                JournalEntry.institution_id == drawer.institution_id,
                JournalEntry.entry_number == rev_je_num
            ).first()

            if not existing_rev_je:
                rev_je = JournalEntry(
                    institution_id=drawer.institution_id,
                    branch_id=drawer.branch_id,
                    entry_number=rev_je_num,
                    entry_date=datetime.utcnow().date(),
                    description=f"Reversal of Teller {orig.transaction_type} {orig.reference_number}: {reason}",
                    currency_code=drawer.currency_code,
                    status_code="DRAFT",
                    posted_by=reversed_by,
                )
                db.add(rev_je)
                db.flush()

                if orig.direction == "IN":  # Reversing Deposit: Debit Customer Deposit Liability, Credit Till Cash Asset
                    l1 = JournalEntryLine(journal_entry_id=rev_je.id, gl_account_id=liability_coa.id, line_number=1, debit_amount=orig.amount, credit_amount=Decimal("0"), narrative=f"Reversal Deposit Debit - {orig.reference_number}")
                    l2 = JournalEntryLine(journal_entry_id=rev_je.id, gl_account_id=drawer_coa.id, line_number=2, debit_amount=Decimal("0"), credit_amount=orig.amount, narrative=f"Till Cash Out Reversal - {drawer.name}")
                else:  # Reversing Withdrawal: Debit Till Cash Asset, Credit Customer Deposit Liability
                    l1 = JournalEntryLine(journal_entry_id=rev_je.id, gl_account_id=drawer_coa.id, line_number=1, debit_amount=orig.amount, credit_amount=Decimal("0"), narrative=f"Till Cash In Reversal - {drawer.name}")
                    l2 = JournalEntryLine(journal_entry_id=rev_je.id, gl_account_id=liability_coa.id, line_number=2, debit_amount=Decimal("0"), credit_amount=orig.amount, narrative=f"Reversal Withdrawal Credit - {orig.reference_number}")

                db.add(l1)
                db.add(l2)
                db.flush()
                _post_lines_to_general_ledger(db, rev_je)
    except Exception as ge:
        print(f"[Teller Reversal GL Posting Notice]: {ge}")

    orig.status = "REVERSED"
    orig.reversed_at = datetime.utcnow()
    orig.reversed_by = reversed_by
    orig.reversal_status = "APPROVED"
    orig.reversal_supervisor_id = reversed_by
    if payload and payload.reason:
        orig.reversal_reason = payload.reason
        orig.description = f"{orig.description or ''} | Reversed: {payload.reason}".strip()
    if payload and payload.supervisor_notes:
        orig.reversal_supervisor_notes = payload.supervisor_notes

    db.commit()
    db.refresh(orig)
    db.refresh(drawer)
    db.refresh(sess)

    # Dispatch notification to supervisors & teller
    try:
        from app.notifications.services import dispatch_in_app_notification
        dispatch_in_app_notification(
            db=db,
            institution_id=drawer.institution_id,
            subject=f"Teller Transaction Reversed ({orig.reference_number})",
            body=f"Transaction #{orig.reference_number} ({orig.transaction_type} of {orig.amount:,.2f} {orig.currency_code}) was reversed. Till and account balances adjusted.",
            activity_type="TELLER_TXN_REVERSAL",
            action_url="/teller",
            priority_code="HIGH",
            entity_type="teller_transaction",
            entity_id=orig.id,
        )
        db.commit()
    except Exception:
        pass

    return orig


def request_reversal(
    db: Session,
    transaction_id: uuid.UUID,
    payload: TellerTransactionRequestReversal,
    current_user: Optional[User] = None,
) -> TellerTransaction:
    ensure_teller_columns(db)
    orig = db.query(TellerTransaction).filter(TellerTransaction.id == transaction_id).first()
    if not orig:
        raise HTTPException(status_code=404, detail="Teller transaction not found")
    if orig.status == "REVERSED":
        raise HTTPException(status_code=409, detail="Transaction has already been reversed")
    if orig.reversal_status == "PENDING_APPROVAL":
        raise HTTPException(status_code=409, detail="A reversal request for this transaction is already pending supervisor approval")
    if orig.transaction_type == "LOAN_DISBURSEMENT_FUNDING":
        raise HTTPException(
            status_code=409,
            detail="Request reversal on the matching loan cash payout, not the product funding leg.",
        )
    if orig.transaction_type == "LOAN_DISBURSEMENT":
        if orig.status != "COMPLETED" or orig.direction != "OUT":
            raise HTTPException(status_code=409, detail="Only a completed loan cash payout can be reversed.")
        if (
            not payload.cash_return_confirmed
            or payload.cash_returned_amount is None
            or Decimal(str(payload.cash_returned_amount)) != Decimal(str(orig.amount))
        ):
            raise HTTPException(
                status_code=400,
                detail="Confirm that the full loan payout has been physically returned and enter the exact returned amount.",
            )
    drawer = get_drawer(db, orig.drawer_id)
    enforce_eod_transaction_guard(db, drawer.institution_id)
    _verify_counter_pin(drawer, payload.counter_pin if payload else None)

    sess = get_session(db, orig.session_id)
    if sess.status != "OPEN":
        raise HTTPException(status_code=409, detail="Cannot request reversal: Teller shift session is closed")
    if orig.transaction_type == "LOAN_DISBURSEMENT":
        if not current_user or current_user.id != sess.teller_user_id:
            raise HTTPException(status_code=403, detail="Only the teller who received the returned loan cash may request its reversal.")

    orig.reversal_requested_by = current_user.id if current_user else None
    orig.reversal_requested_at = datetime.utcnow()
    orig.reversal_reason = payload.reason.strip()
    orig.reversal_status = "PENDING_APPROVAL"
    orig.reversal_supervisor_id = payload.supervisor_id
    orig.reversal_cash_returned_amount = (
        Decimal(str(payload.cash_returned_amount))
        if orig.transaction_type == "LOAN_DISBURSEMENT"
        else None
    )
    orig.reversal_cash_return_confirmed = (
        payload.cash_return_confirmed
        if orig.transaction_type == "LOAN_DISBURSEMENT"
        else False
    )
    db.commit()
    db.refresh(orig)

    # Dispatch notification to supervisors
    try:
        from app.notifications.services import dispatch_in_app_notification
        username = current_user.username if current_user else "Cashier"
        dispatch_in_app_notification(
            db=db,
            institution_id=drawer.institution_id,
            subject=f"Reversal Request Pending: Txn #{orig.reference_number}",
            body=f"Teller {username} requested reversal of {orig.transaction_type} #{orig.reference_number} ({orig.amount:,.2f} {orig.currency_code}). Reason: {payload.reason}.",
            activity_type="TELLER_TXN_REVERSAL_REQUEST",
            action_url="/teller",
            priority_code="HIGH",
            entity_type="teller_transaction",
            entity_id=orig.id,
            required_permission="MANAGEMENT_VAULT_APPROVE",
        )
        db.commit()
    except Exception:
        pass

    return orig


def approve_reversal(
    db: Session,
    transaction_id: uuid.UUID,
    payload: Optional[TellerTransactionApproveReversal] = None,
    current_user: Optional[User] = None,
) -> TellerTransaction:
    ensure_teller_columns(db)
    orig = db.query(TellerTransaction).filter(TellerTransaction.id == transaction_id).with_for_update().first()
    if not orig:
        raise HTTPException(status_code=404, detail="Teller transaction not found")
    if orig.status == "REVERSED":
        raise HTTPException(status_code=409, detail="Transaction has already been reversed")

    from app.auth.core import is_admin_or_supervisor
    if current_user and not is_admin_or_supervisor(current_user, db):
        raise HTTPException(
            status_code=403,
            detail="Supervisor Authorization Required: Only a Branch Supervisor or Administrator can approve transaction reversals."
        )

    # Dual control / Maker-checker check: maker cannot approve own reversal request
    if current_user and orig.reversal_requested_by and current_user.id == orig.reversal_requested_by:
        raise HTTPException(
            status_code=403,
            detail="Maker-Checker Segregation: You submitted this reversal request. Another supervisor must review and approve it."
        )

    reason = orig.reversal_reason or "Supervisor approved teller reversal"
    if payload and payload.supervisor_notes:
        reason = f"{reason} | Supervisor Note: {payload.supervisor_notes}"

    if orig.transaction_type in {"LOAN_DISBURSEMENT", "LOAN_DISBURSEMENT_FUNDING"}:
        if orig.transaction_type != "LOAN_DISBURSEMENT":
            raise HTTPException(
                status_code=409,
                detail="Approve reversal from the matching loan cash payout, not the funding leg.",
            )
        if not current_user:
            raise HTTPException(status_code=403, detail="An authenticated supervisor is required to reverse a loan disbursement.")
        if orig.reversal_status != "PENDING_APPROVAL":
            raise HTTPException(status_code=409, detail="A pending loan disbursement reversal request is required.")
        from app.loans.services import reverse_teller_cash_loan_disbursement

        res = reverse_teller_cash_loan_disbursement(
            db,
            orig,
            current_user.id if current_user else None,
            payload.supervisor_notes if payload else None,
        )
        res.reversal_status = "APPROVED"
        res.reversal_supervisor_id = current_user.id if current_user else None
        if payload and payload.supervisor_notes:
            res.reversal_supervisor_notes = payload.supervisor_notes
        db.commit()
        db.refresh(res)
        return res

    rev_payload = TellerTransactionReverseRequest(
        reason=reason,
        reversed_by=current_user.id if current_user else None,
        supervisor_id=current_user.id if current_user else None,
        supervisor_notes=payload.supervisor_notes if payload else None,
        counter_pin=payload.counter_pin if payload else None,
    )
    res = reverse_transaction(db, transaction_id, rev_payload, current_user=current_user)
    res.reversal_status = "APPROVED"
    res.reversal_supervisor_id = current_user.id if current_user else None
    if payload and payload.supervisor_notes:
        res.reversal_supervisor_notes = payload.supervisor_notes
    db.commit()
    db.refresh(res)
    return res


def reject_reversal(
    db: Session,
    transaction_id: uuid.UUID,
    payload: TellerTransactionRejectReversal,
    current_user: Optional[User] = None,
) -> TellerTransaction:
    ensure_teller_columns(db)
    orig = db.query(TellerTransaction).filter(TellerTransaction.id == transaction_id).first()
    if not orig:
        raise HTTPException(status_code=404, detail="Teller transaction not found")
    if orig.status == "REVERSED":
        raise HTTPException(status_code=409, detail="Transaction has already been reversed")

    from app.auth.core import is_admin_or_supervisor
    if current_user and not is_admin_or_supervisor(current_user, db):
        raise HTTPException(
            status_code=403,
            detail="Supervisor Authorization Required: Only a Branch Supervisor or Administrator can reject transaction reversals."
        )

    orig.reversal_status = "REJECTED"
    orig.reversal_supervisor_id = current_user.id if current_user else None
    orig.reversal_supervisor_notes = payload.reason

    db.commit()
    db.refresh(orig)

    try:
        from app.notifications.services import dispatch_in_app_notification
        drawer = get_drawer(db, orig.drawer_id)
        dispatch_in_app_notification(
            db=db,
            institution_id=drawer.institution_id,
            subject=f"Reversal Request Rejected: Txn #{orig.reference_number}",
            body=f"Supervisor rejected the reversal request for Txn #{orig.reference_number}. Reason: {payload.reason}.",
            activity_type="TELLER_TXN_REVERSAL_REJECTED",
            action_url="/teller",
            priority_code="NORMAL",
            entity_type="teller_transaction",
            entity_id=orig.id,
            recipient_user_id=orig.reversal_requested_by,
        )
        db.commit()
    except Exception:
        pass

    return orig


def list_transactions(
    db: Session,
    session_id: Optional[uuid.UUID] = None,
    drawer_id: Optional[uuid.UUID] = None,
    branch_id: Optional[uuid.UUID] = None,
    transaction_type: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> List[TellerTransaction]:
    q = db.query(TellerTransaction)
    if session_id:
        q = q.filter(TellerTransaction.session_id == session_id)
    if drawer_id:
        q = q.filter(TellerTransaction.drawer_id == drawer_id)
    elif branch_id:
        q = q.join(TellerDrawer, TellerDrawer.id == TellerTransaction.drawer_id).filter(TellerDrawer.branch_id == branch_id)
    if transaction_type:
        q = q.filter(TellerTransaction.transaction_type == transaction_type)
    
    txns = q.order_by(TellerTransaction.posted_at.desc()).offset(offset).limit(limit).all()

    if txns:
        drawer_ids = {t.drawer_id for t in txns if t.drawer_id}
        session_ids = {t.session_id for t in txns if t.session_id}

        drawers_by_id = {}
        if drawer_ids:
            for d in db.query(TellerDrawer).filter(TellerDrawer.id.in_(drawer_ids)).all():
                drawers_by_id[d.id] = d

        sessions_by_id = {}
        teller_user_ids = set()
        if session_ids:
            for s in db.query(TellerSession).filter(TellerSession.id.in_(session_ids)).all():
                sessions_by_id[s.id] = s
                if s.teller_user_id:
                    teller_user_ids.add(s.teller_user_id)

        users_by_id = {}
        if teller_user_ids:
            from app.institution.models import User
            for u in db.query(User).filter(User.id.in_(teller_user_ids)).all():
                users_by_id[u.id] = u

        for t in txns:
            drawer = drawers_by_id.get(t.drawer_id)
            if drawer:
                setattr(t, "drawer_name", drawer.name)
                setattr(t, "drawer_code", drawer.code)
            session = sessions_by_id.get(t.session_id)
            if session:
                setattr(t, "teller_user_id", session.teller_user_id)
                u = users_by_id.get(session.teller_user_id)
                if u:
                    emp = getattr(u, "employee", None)
                    full_name = f"{emp.f_name} {emp.l_name}".strip() if emp and (getattr(emp, "f_name", None) or getattr(emp, "l_name", None)) else None
                    setattr(t, "teller_name", full_name or u.username)

    return txns


# ══════════════════════════════════════════════════════════════
#  Denomination Counts
# ══════════════════════════════════════════════════════════════

def record_denomination_count(
    db: Session,
    payload: TellerDenominationCountCreate,
) -> List[TellerDenominationCount]:
    get_session(db, payload.session_id)

    # Resolve denomination face values for total calculation
    records = []
    for item in payload.counts:
        denom = db.query(CashDenomination).filter(CashDenomination.id == item.denomination_id).first()
        if not denom:
            raise HTTPException(status_code=404, detail=f"Denomination {item.denomination_id} not found")
        total = denom.denomination * item.quantity
        rec = TellerDenominationCount(
            session_id=payload.session_id,
            denomination_id=item.denomination_id,
            count_type=payload.count_type,
            quantity=item.quantity,
            total_amount=total,
            counted_by=payload.counted_by,
            counted_at=datetime.utcnow(),
        )
        records.append(rec)

    db.add_all(records)
    db.commit()
    return records


def get_denomination_counts(
    db: Session,
    session_id: uuid.UUID,
    count_type: Optional[str] = None,
) -> List[TellerDenominationCount]:
    q = db.query(TellerDenominationCount).filter(TellerDenominationCount.session_id == session_id)
    if count_type:
        q = q.filter(TellerDenominationCount.count_type == count_type)
    return q.order_by(TellerDenominationCount.counted_at).all()


# ══════════════════════════════════════════════════════════════
#  Vault Transfers
# ══════════════════════════════════════════════════════════════

# ══════════════════════════════════════════════════════════════
#  Vault Transfers (Request -> Approval -> Transfer Handover)
# ══════════════════════════════════════════════════════════════

def _execute_vault_transfer_movement(
    db: Session,
    transfer: VaultTransfer,
    executed_by: Optional[uuid.UUID] = None,
) -> VaultTransfer:
    vault = get_vault(db, transfer.vault_id)
    # ── EOD Operational Lockout Guard ──
    enforce_eod_transaction_guard(db, vault.institution_id)

    drawer = get_drawer(db, transfer.drawer_id)

    if transfer.direction == "VAULT_TO_DRAWER":
        if vault.balance < transfer.amount:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Insufficient Vault Safe Balance: Master vault safe '{vault.name}' has an available cash balance of "
                    f"{vault.balance:,.2f} {vault.currency_code}, which is less than the requested transfer amount of "
                    f"{transfer.amount:,.2f} {vault.currency_code}. Please deposit/fund initial cash into the branch vault safe first."
                )
            )
        vault.balance -= transfer.amount
        drawer.balance += transfer.amount
    else:  # DRAWER_TO_VAULT
        if drawer.balance < transfer.amount:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Insufficient Till Drawer Balance: Till drawer '{drawer.name}' currently holds "
                    f"{drawer.balance:,.2f} {drawer.currency_code}, which is less than the requested skim amount of "
                    f"{transfer.amount:,.2f} {drawer.currency_code}."
                )
            )
        drawer.balance -= transfer.amount
        vault.balance += transfer.amount

    # Reflect cash transfer on active teller session if one is currently open
    active_sess = db.query(TellerSession).filter(
        TellerSession.drawer_id == transfer.drawer_id,
        TellerSession.status == "OPEN",
    ).first()
    if active_sess:
        if transfer.direction == "VAULT_TO_DRAWER":
            active_sess.total_cash_in += transfer.amount
        else:
            active_sess.total_cash_out += transfer.amount

    transfer.status = "COMPLETED"
    transfer.executed_by = executed_by or transfer.executed_by or transfer.approved_by
    transfer.transferred_at = datetime.utcnow()

    db.commit()
    db.refresh(transfer)
    db.refresh(vault)
    db.refresh(drawer)

    # GL Double-Entry Posting for Vault Transfer
    try:
        from app.gl.models import JournalEntry, JournalEntryLine
        from app.gl.services import _post_lines_to_general_ledger

        drawer_coa = _get_or_create_drawer_coa(db, drawer)
        vault_coa = _get_or_create_vault_coa(db, vault)

        if drawer_coa and vault_coa:
            entry_num = f"JE-VT-{transfer.transfer_number}"
            existing_je = db.query(JournalEntry).filter(
                JournalEntry.institution_id == vault.institution_id,
                JournalEntry.entry_number == entry_num
            ).first()

            if not existing_je:
                je = JournalEntry(
                    institution_id=vault.institution_id,
                    branch_id=vault.branch_id,
                    entry_number=entry_num,
                    entry_date=datetime.utcnow().date(),
                    description=f"Vault Transfer ({transfer.direction}): {transfer.reason or transfer.transfer_number}",
                    currency_code=drawer.currency_code,
                    status_code="DRAFT",
                    posted_by=transfer.executed_by,
                )
                db.add(je)
                db.flush()

                if transfer.direction == "VAULT_TO_DRAWER":  # Float In: DR Drawer Cash, CR Vault Safe
                    line1 = JournalEntryLine(journal_entry_id=je.id, gl_account_id=drawer_coa.id, line_number=1, debit_amount=transfer.amount, credit_amount=Decimal("0"), narrative=f"Till Cash Float Received - {drawer.name}")
                    line2 = JournalEntryLine(journal_entry_id=je.id, gl_account_id=vault_coa.id, line_number=2, debit_amount=Decimal("0"), credit_amount=transfer.amount, narrative=f"Vault Cash Transferred to Till - {vault.name}")
                else:  # Cash Skim: DR Vault Safe, CR Drawer Cash
                    line1 = JournalEntryLine(journal_entry_id=je.id, gl_account_id=vault_coa.id, line_number=1, debit_amount=transfer.amount, credit_amount=Decimal("0"), narrative=f"Vault Cash Surplus Received - {vault.name}")
                    line2 = JournalEntryLine(journal_entry_id=je.id, gl_account_id=drawer_coa.id, line_number=2, debit_amount=Decimal("0"), credit_amount=transfer.amount, narrative=f"Till Cash Skim to Vault - {drawer.name}")

                db.add(line1)
                db.add(line2)
                db.flush()
                _post_lines_to_general_ledger(db, je)
                db.commit()
    except Exception as ge:
        db.rollback()
        print(f"[Vault Transfer GL Posting] Notice: {ge}")

    return transfer


def create_vault_transfer(db: Session, payload: VaultTransferCreate) -> VaultTransfer:
    vault = get_vault(db, payload.vault_id)
    drawer = get_drawer(db, payload.drawer_id)
    # ── Counter PIN Security Guard ──
    _verify_counter_pin(drawer, payload.counter_pin)

    # ── Guard: Prevent duplicate requests when transfer is already initiated ──
    existing_by_num = db.query(VaultTransfer).filter(
        VaultTransfer.transfer_number == payload.transfer_number
    ).first()
    if existing_by_num:
        raise HTTPException(
            status_code=409,
            detail=f"🚫 DUPLICATE REQUEST BLOCKED: Vault transfer #{payload.transfer_number} has already been initiated."
        )

    pending_transfer = db.query(VaultTransfer).filter(
        VaultTransfer.drawer_id == payload.drawer_id,
        VaultTransfer.direction == payload.direction,
        VaultTransfer.status.in_(["REQUESTED", "PENDING", "APPROVED"]),
    ).first()
    if pending_transfer:
        direction_label = "Float Refill" if payload.direction == "VAULT_TO_DRAWER" else "Cash Skim"
        raise HTTPException(
            status_code=409,
            detail=(
                f"🚫 DUPLICATE REQUEST BLOCKED: A {direction_label} request (#{pending_transfer.transfer_number} for "
                f"{pending_transfer.amount:,.2f} {drawer.currency_code}) is already initiated and active "
                f"(Status: '{pending_transfer.status}') for till drawer '{drawer.name}'. "
                f"Multiple requests on an already initiated movement are strictly forbidden. "
                f"Please await supervisor action or cancel the existing request."
            ),
        )

    transfer_data = payload.model_dump(exclude={"auto_execute", "requested_by", "authorized_by", "executed_by", "counter_pin"})
    requested_by = payload.requested_by or payload.executed_by or payload.authorized_by

    if payload.auto_execute:
        # Direct Transfer mode
        transfer = VaultTransfer(
            **transfer_data,
            status="APPROVED",
            requested_by=requested_by,
            requested_at=datetime.utcnow(),
            approved_by=payload.authorized_by or requested_by,
            approved_at=datetime.utcnow(),
            authorized_by=payload.authorized_by,
            executed_by=payload.executed_by,
        )
        db.add(transfer)
        db.flush()
        return _execute_vault_transfer_movement(db, transfer, executed_by=payload.executed_by or requested_by)
    else:
        # Request Stage (REQUEST -> APPROVE -> TRANSFER)
        transfer = VaultTransfer(
            **transfer_data,
            status="REQUESTED",
            requested_by=requested_by,
            requested_at=datetime.utcnow(),
            authorized_by=payload.authorized_by,
            executed_by=payload.executed_by,
            transferred_at=None,
        )
        db.add(transfer)
        db.commit()
        db.refresh(transfer)

        # Real-time event notification
        from app.notifications.services import dispatch_in_app_notification
        direction_label = "Float Refill" if transfer.direction == "VAULT_TO_DRAWER" else "Cash Skim"
        dispatch_in_app_notification(
            db=db,
            institution_id=vault.institution_id,
            subject=f"Vault Cash Transfer #{transfer.transfer_number} ({direction_label})",
            body=f"Vault transfer of {transfer.amount:,.2f} {drawer.currency_code} initiated between Vault '{vault.name}' and Till '{drawer.name}'. Dual-custody supervisor approval required.",
            activity_type="VAULT_APPROVAL",
            action_url="/teller",
            required_permission="TELLER_CASHTRANSACTION_",
            department_name="Teller & Cash Operations",
            priority_code="HIGH",
            entity_type="vault_transfer",
            entity_id=transfer.id,
        )
        db.commit()

        return transfer


def approve_vault_transfer(
    db: Session,
    transfer_id: uuid.UUID,
    payload: VaultTransferApproveRequest,
) -> VaultTransfer:
    transfer = db.query(VaultTransfer).filter(VaultTransfer.id == transfer_id).first()
    if not transfer:
        raise HTTPException(status_code=404, detail="Vault transfer request not found")
    if transfer.status not in ("REQUESTED", "PENDING"):
        raise HTTPException(status_code=409, detail=f"Cannot approve transfer with status '{transfer.status}'")

    # Dual-Control Maker-Checker Check
    if payload.approved_by and transfer.requested_by and payload.approved_by == transfer.requested_by:
        raise HTTPException(
            status_code=403,
            detail="Dual-Control Violation: Maker-Checker principle prohibits the transfer initiator/cashier from approving their own vault cash transfer. Another supervisor must verify."
        )

    transfer.status = "APPROVED"
    transfer.approved_by = payload.approved_by
    transfer.authorized_by = payload.approved_by
    transfer.approved_at = datetime.utcnow()
    if payload.notes and not transfer.reason:
        transfer.reason = payload.notes

    db.commit()
    db.refresh(transfer)

    # Dispatch notification to requester
    if transfer.requested_by:
        from app.notifications.services import dispatch_in_app_notification
        vault = get_vault(db, transfer.vault_id)
        drawer = get_drawer(db, transfer.drawer_id)
        dispatch_in_app_notification(
            db=db,
            institution_id=vault.institution_id,
            user_id=transfer.requested_by,
            subject=f"Vault Transfer #{transfer.transfer_number} Approved",
            body=f"Vault cash transfer of {transfer.amount:,.2f} {drawer.currency_code} has been approved by supervisor.",
            activity_type="VAULT_APPROVAL",
            action_url="/teller",
            priority_code="NORMAL",
            entity_type="vault_transfer",
            entity_id=transfer.id,
        )
        db.commit()

    return transfer


def reject_vault_transfer(
    db: Session,
    transfer_id: uuid.UUID,
    payload: VaultTransferRejectRequest,
) -> VaultTransfer:
    transfer = db.query(VaultTransfer).filter(VaultTransfer.id == transfer_id).first()
    if not transfer:
        raise HTTPException(status_code=404, detail="Vault transfer request not found")
    if transfer.status in ("COMPLETED", "REVERSED", "REJECTED", "CANCELLED"):
        raise HTTPException(status_code=409, detail=f"Cannot reject transfer with status '{transfer.status}'")

    # Dual-Control Maker-Checker Check
    if payload.rejected_by and transfer.requested_by and payload.rejected_by == transfer.requested_by:
        raise HTTPException(
            status_code=403,
            detail="Dual-Control Violation: A user cannot review/reject their own vault transfer request."
        )

    transfer.status = "REJECTED"
    transfer.approved_by = payload.rejected_by
    transfer.approved_at = datetime.utcnow()
    transfer.rejection_reason = payload.rejection_reason

    db.commit()
    db.refresh(transfer)
    return transfer


def execute_vault_transfer(
    db: Session,
    transfer_id: uuid.UUID,
    payload: VaultTransferExecuteRequest,
) -> VaultTransfer:
    transfer = db.query(VaultTransfer).filter(VaultTransfer.id == transfer_id).with_for_update().first()
    if not transfer:
        raise HTTPException(status_code=404, detail="Vault transfer request not found")
    if transfer.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="Vault transfer has already been executed/completed")
    if transfer.status in ("REJECTED", "CANCELLED", "REVERSED"):
        raise HTTPException(status_code=409, detail=f"Cannot execute transfer with status '{transfer.status}'")

    # ── Counter PIN Security Verification ──
    if payload.counter_pin:
        drawer = get_drawer(db, transfer.drawer_id)
        _verify_counter_pin(drawer, payload.counter_pin)

    # ── Dual-Custody Handover & Receipt Confirmation Enforcement ──
    # Refill (VAULT_TO_DRAWER): Supervisor hands over cash, Receiving Teller must confirm notes/coins received.
    if transfer.direction == "VAULT_TO_DRAWER":
        if payload.executed_by and transfer.approved_by and payload.executed_by == transfer.approved_by:
            raise HTTPException(
                status_code=403,
                detail="Dual-Control Handover Policy: In a float refill, the supervisor performs the cash handover, and the receiving teller must count and confirm physical receipt into their till drawer."
            )
        if transfer.status != "APPROVED" and payload.executed_by and transfer.requested_by and payload.executed_by == transfer.requested_by:
            raise HTTPException(
                status_code=403,
                detail="Dual-Control Handover Policy: The user who requested float replenishment cannot auto-approve and execute receipt. A supervisor must first approve and hand over the funds."
            )
    # Skim (DRAWER_TO_VAULT): Teller hands over cash, Receiving Supervisor must confirm notes/coins received.
    elif transfer.direction == "DRAWER_TO_VAULT":
        if payload.executed_by and transfer.requested_by and payload.executed_by == transfer.requested_by:
            raise HTTPException(
                status_code=403,
                detail="Dual-Control Handover Policy: In a cash skim, the teller performs the cash handover, and the receiving vault supervisor must count and confirm physical receipt into the master vault safe."
            )

    # ── Physical Note & Coin Denomination Verification ──
    if payload.denominations:
        denom_sum = Decimal("0")
        for val_str, qty in payload.denominations.items():
            if qty and int(qty) > 0:
                try:
                    denom_sum += Decimal(str(val_str)) * Decimal(str(qty))
                except Exception:
                    pass
        if abs(denom_sum - Decimal(str(transfer.amount))) > Decimal("0.0001"):
            raise HTTPException(
                status_code=422,
                detail=f"Denomination breakdown total ({denom_sum}) does not match transfer amount ({transfer.amount}). Receiving party must confirm exact notes and coins."
            )
        transfer.denominations = payload.denominations

    if transfer.status != "APPROVED":
        # Auto-approve if executing directly
        transfer.status = "APPROVED"
        transfer.approved_by = payload.executed_by
        transfer.approved_at = datetime.utcnow()

    return _execute_vault_transfer_movement(db, transfer, executed_by=payload.executed_by)


def cancel_vault_transfer(
    db: Session,
    transfer_id: uuid.UUID,
    user_id: Optional[uuid.UUID] = None,
) -> VaultTransfer:
    transfer = db.query(VaultTransfer).filter(VaultTransfer.id == transfer_id).first()
    if not transfer:
        raise HTTPException(status_code=404, detail="Vault transfer request not found")
    if transfer.status in ("COMPLETED", "REVERSED"):
        raise HTTPException(status_code=409, detail=f"Cannot cancel completed transfer")

    transfer.status = "CANCELLED"
    db.commit()
    db.refresh(transfer)
    return transfer


def list_vault_transfers(
    db: Session,
    vault_id: Optional[uuid.UUID] = None,
    drawer_id: Optional[uuid.UUID] = None,
    status: Optional[str] = None,
    direction: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
    current_user: Optional[any] = None,
) -> List[VaultTransfer]:
    from app.auth.core import is_admin_or_supervisor

    is_privileged = is_admin_or_supervisor(current_user, db) if current_user else True

    q = db.query(VaultTransfer)
    if vault_id:
        q = q.filter(VaultTransfer.vault_id == vault_id)
    if drawer_id:
        q = q.filter(VaultTransfer.drawer_id == drawer_id)
    if status:
        q = q.filter(VaultTransfer.status == status.upper())
    if direction:
        q = q.filter(VaultTransfer.direction == direction.upper())

    # If non-privileged user, strictly isolate to their own drawer and requests
    if current_user and not is_privileged:
        user_drawer_ids = [d.id for d in db.query(TellerDrawer.id).filter(TellerDrawer.assigned_user_id == current_user.id).all()]
        q = q.filter(
            or_(
                VaultTransfer.drawer_id.in_(user_drawer_ids),
                VaultTransfer.requested_by == current_user.id,
                VaultTransfer.executed_by == current_user.id,
            )
        )

    return q.order_by(VaultTransfer.created_at.desc(), VaultTransfer.transferred_at.desc()).offset(offset).limit(limit).all()


# ══════════════════════════════════════════════════════════════
#  Account Opening Cash Deposit Integration
# ══════════════════════════════════════════════════════════════

def record_account_opening_cash_deposit(
    db: Session,
    account: any,
    amount: Decimal,
    user_id: Optional[uuid.UUID] = None,
    drawer_id: Optional[uuid.UUID] = None,
    denominations: Optional[dict] = None,
) -> Optional[TellerTransaction]:
    """
    When a customer opens a savings or deposit account and deposits an initial cash amount at the counter,
    this function ensures the physical cash is received into the operating teller's drawer / till,
    properly recorded as a TellerTransaction (direction='IN'), reflected in drawer and session balances,
    and posted to the General Ledger (Debit Till Cash Asset, Credit Customer Deposit Liability).
    """
    if not amount or amount <= Decimal("0"):
        return None

    import random
    from app.institution.models import User, UserGLAccount
    from app.gl.models import JournalEntry, JournalEntryLine, ChartOfAccount
    from app.gl.services import _post_lines_to_general_ledger

    # 1. Resolve operating teller user
    user = None
    if user_id:
        user = db.query(User).filter(User.id == user_id).first()

    # 2. Resolve drawer
    drawer = None
    # Priority 1: Explicitly passed drawer_id
    if drawer_id:
        drawer = db.query(TellerDrawer).filter(TellerDrawer.id == drawer_id).first()

    # Priority 2: User's currently active open shift session
    if not drawer and user:
        active_sess = db.query(TellerSession).filter(
            TellerSession.teller_user_id == user.id,
            TellerSession.status.in_(["OPEN", "BALANCED", "DISCREPANCY"])
        ).order_by(TellerSession.opened_at.desc()).first()
        if active_sess:
            drawer = db.query(TellerDrawer).filter(
                TellerDrawer.id == active_sess.drawer_id,
                TellerDrawer.is_active == True
            ).first()

    # Priority 3: Drawer directly assigned to user
    if not drawer and user:
        drawer = db.query(TellerDrawer).filter(
            TellerDrawer.assigned_user_id == user.id,
            TellerDrawer.is_active == True,
        ).first()

        if not drawer:
            user_gl_id = getattr(user, "gl_account_id", None)
            if not user_gl_id:
                ugl = db.query(UserGLAccount).filter(UserGLAccount.user_id == user.id).first()
                if ugl:
                    user_gl_id = ugl.gl_account_id
            if user_gl_id:
                drawer = db.query(TellerDrawer).filter(
                    TellerDrawer.gl_account_id == user_gl_id,
                    TellerDrawer.is_active == True,
                ).first()

    # Priority 4: Branch drawer
    if not drawer:
        eff_branch_id = getattr(account, "branch_id", None) or (getattr(user, "employee", None) and user.employee.branch_id)
        if eff_branch_id:
            drawer = db.query(TellerDrawer).filter(
                TellerDrawer.branch_id == eff_branch_id,
                TellerDrawer.is_active == True,
            ).first()

    # Priority 5: Any active drawer for institution
    if not drawer:
        drawer = db.query(TellerDrawer).filter(
            TellerDrawer.institution_id == account.institution_id,
            TellerDrawer.is_active == True,
        ).first()

    # Priority 6: Fallback get_or_create_user_drawer
    if not drawer and user:
        drawer = get_or_create_user_drawer(
            db,
            user=user,
            branch_id=account.branch_id,
            currency_code=account.currency_code or "RWF"
        )

    if not drawer:
        print("[Account Opening Cash Deposit]: No active teller drawer found. Skipping teller till allocation.")
        return None

    # If drawer was unassigned, associate with operating teller
    if user and not drawer.assigned_user_id:
        drawer.assigned_user_id = user.id

    # 3. Resolve active session for this drawer
    session = db.query(TellerSession).filter(
        TellerSession.drawer_id == drawer.id,
        TellerSession.status.in_(["OPEN", "BALANCED", "DISCREPANCY"])
    ).order_by(TellerSession.opened_at.desc()).first()

    if not session and user:
        session = db.query(TellerSession).filter(
            TellerSession.teller_user_id == user.id,
            TellerSession.status.in_(["OPEN", "BALANCED", "DISCREPANCY"])
        ).order_by(TellerSession.opened_at.desc()).first()

    if not session:
        sess_num = f"SESS-{datetime.utcnow().strftime('%Y%m%d')}-{random.randint(1000, 9999)}"
        session = TellerSession(
            id=uuid.uuid4(),
            drawer_id=drawer.id,
            teller_user_id=user_id or drawer.assigned_user_id or (user.id if user else uuid.UUID("00000000-0000-0000-0000-000000000000")),
            branch_id=drawer.branch_id,
            session_number=sess_num,
            currency_code=drawer.currency_code or account.currency_code or "RWF",
            opening_balance=drawer.balance or Decimal("0"),
            status="OPEN",
            opened_at=datetime.utcnow(),
            opened_by=user_id,
            notes="Auto-created session for Account Opening Counter Operations",
        )
        db.add(session)
        db.flush()

    drawer.status = "OPEN"

    # 4. Create Core Banking Transaction
    core_txn = None
    try:
        from app.transactions.models import Transaction
        core_txn = Transaction(
            institution_id=account.institution_id,
            branch_id=account.branch_id or drawer.branch_id,
            account_id=account.id,
            transaction_type_code="SAVINGS_INITIAL_DEPOSIT",
            channel_code="TELLER",
            status_code="POSTED",
            direction_code="CREDIT",
            amount=amount,
            currency_code=account.currency_code or drawer.currency_code,
            narrative=f"Cash Opening Deposit - Account {account.account_number}",
            description=f"Initial cash deposit upon opening savings account {account.account_number} at teller window",
            value_date=datetime.utcnow().date(),
            posted_at=datetime.utcnow(),
            created_by=user_id,
        )
        db.add(core_txn)
        db.flush()
    except Exception as ctxn_err:
        print(f"[Account Opening Core Txn Notice]: {ctxn_err}")

    # 5. Create Teller Transaction (Cash In)
    ref_num = f"TXN-CSH-{datetime.utcnow().strftime('%Y%m%d%H%M%S')}-{random.randint(100, 999)}"
    primary_client_id = getattr(account, "primary_client_id", None)
    if not primary_client_id:
        from app.account.models import AccountHolder
        holder = db.query(AccountHolder).filter(AccountHolder.account_id == account.id).first()
        if holder:
            primary_client_id = holder.client_id

    teller_txn = TellerTransaction(
        id=uuid.uuid4(),
        session_id=session.id,
        drawer_id=drawer.id,
        reference_number=ref_num,
        transaction_type="DEPOSIT",
        direction="IN",
        amount=amount,
        currency_code=account.currency_code or drawer.currency_code,
        fee_amount=Decimal("0"),
        account_id=account.id,
        client_id=primary_client_id,
        transaction_id=core_txn.id if core_txn else None,
        description=f"Initial cash deposit for new savings account {account.account_number}",
        status="COMPLETED",
        denominations=denominations,
        posted_at=datetime.utcnow(),
        created_at=datetime.utcnow(),
    )
    db.add(teller_txn)
    db.flush()

    # 6. Update Drawer Balance & Session Totals
    drawer.balance = (drawer.balance or Decimal("0")) + amount
    if session:
        session.total_cash_in = (session.total_cash_in or Decimal("0")) + amount
        session.transaction_count = (session.transaction_count or 0) + 1
        _sync_session_totals(db, session)

    _sync_drawer_balance(db, drawer)

    # 7. Post Automated GL Double-Entry Journal Entry
    try:
        drawer_coa = _get_or_create_drawer_coa(db, drawer)
        liability_coa = None
        if getattr(account, "gl_account_id", None):
            liability_coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == account.gl_account_id).first()
        elif getattr(account, "account_product_id", None):
            from app.account.models import AccountProduct
            prod = db.query(AccountProduct).filter(AccountProduct.id == account.account_product_id).first()
            if prod and getattr(prod, "gl_account_id", None):
                liability_coa = db.query(ChartOfAccount).filter(ChartOfAccount.id == prod.gl_account_id).first()

        if not liability_coa:
            liability_coa = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == drawer.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.usage_type.in_(["ACCOUNT", "DEPOSIT_PRODUCT", "GENERAL"]),
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).order_by(ChartOfAccount.code.asc()).first()

        if not liability_coa:
            liability_coa = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == drawer.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True,
                ChartOfAccount.is_active == True,
            ).order_by(ChartOfAccount.code.asc()).first()

        if drawer_coa and liability_coa:
            entry_num = f"JE-TLR-OPN-{teller_txn.id.hex[:8].upper()}"
            existing_je = db.query(JournalEntry).filter(
                JournalEntry.institution_id == drawer.institution_id,
                JournalEntry.entry_number == entry_num
            ).first()
            if not existing_je:
                je = JournalEntry(
                    institution_id=drawer.institution_id,
                    branch_id=drawer.branch_id,
                    transaction_id=core_txn.id if core_txn else None,
                    entry_number=entry_num,
                    entry_date=datetime.utcnow().date(),
                    description=f"Till Cash In - Initial Deposit Account {account.account_number}",
                    currency_code=drawer.currency_code,
                    status_code="DRAFT",
                )
                db.add(je)
                db.flush()

                # Debit: Till Cash Asset (Drawer)
                line_dr = JournalEntryLine(
                    journal_entry_id=je.id,
                    gl_account_id=drawer_coa.id,
                    line_number=1,
                    debit_amount=amount,
                    credit_amount=Decimal("0"),
                    narrative=f"Till Cash In - Initial Deposit {account.account_number} ({drawer.name})",
                )
                # Credit: Customer Deposit Liability
                line_cr = JournalEntryLine(
                    journal_entry_id=je.id,
                    gl_account_id=liability_coa.id,
                    line_number=2,
                    debit_amount=Decimal("0"),
                    credit_amount=amount,
                    narrative=f"Savings Initial Deposit - {account.account_number}",
                )
                db.add(line_dr)
                db.add(line_cr)
                db.flush()
                _post_lines_to_general_ledger(db, je)
    except Exception as ge:
        print(f"[Account Opening GL Posting Notice]: {ge}")

    return teller_txn
