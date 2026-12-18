import uuid
import random
from uuid import UUID
from datetime import datetime, date
from decimal import Decimal
from typing import List, Optional, Dict, Any
from sqlalchemy.orm import Session
from fastapi import HTTPException, status
from app.account.models import (
    AccountProduct, Account, AccountBalance, AccountBalanceHistory,
    AccountHolder, AccountSignatory, AccountLimit,
    AccountFreeze, AccountBlock, AccountClosure
)
from app.account import schemas
from app.account.schemas import (
    AccountProductCreate, AccountProductUpdate,
    AccountOpenRequest, AccountUpdate,
    AccountHolderCreate, AccountSignatoryCreate,
    AccountLimitCreate,
    AccountFreezeRequest, AccountBlockRequest, AccountClosureRequest
)
from app.client.models import Client
from app.currencies.models import Currency


from app.gl.models import ChartOfAccount


def recalculate_available_balance(db: Session, account_id: UUID) -> None:
    """
    Recalculate and persist the available_balance on AccountBalance for the given account.
    available_balance = ledger_balance - blocked_amount - minimum_balance
    If overdraft is allowed, the floor is -overdraft_limit; otherwise 0.
    """
    from sqlalchemy import func
    from app.account.models import AccountBlock

    bal = db.query(AccountBalance).filter(AccountBalance.account_id == account_id).first()
    if not bal:
        return

    account = db.query(Account).filter(Account.id == account_id).first()
    if not account:
        return

    # Sum all active (unreleased) blocks
    active_blocks_total = (
        db.query(func.coalesce(func.sum(AccountBlock.amount), Decimal("0")))
        .filter(
            AccountBlock.account_id == account_id,
            AccountBlock.released_at.is_(None)
        )
        .scalar()
    ) or Decimal("0")

    bal.blocked_amount = Decimal(str(active_blocks_total))

    # Get product minimum balance and overdraft settings
    min_balance = Decimal("0")
    overdraft_allowed = False
    overdraft_limit = Decimal("0")

    if account.account_product_id:
        product = db.query(AccountProduct).filter(AccountProduct.id == account.account_product_id).first()
        if product:
            min_balance = Decimal(str(product.minimum_balance or 0))
            overdraft_allowed = product.overdraft_allowed or False
            overdraft_limit = Decimal(str(product.overdraft_limit or 0))

    # Compute available balance
    computed = Decimal(str(bal.ledger_balance)) - bal.blocked_amount - min_balance
    floor = -overdraft_limit if overdraft_allowed else Decimal("0")
    bal.available_balance = max(computed, floor)
    bal.as_of = datetime.utcnow()


class AccountService:
    SYSTEM_MANAGED_STATUSES = {
        "1": "INACTIVE",
        "3": "DORMANT",
        "4": "EXPIRED",
        "5": "MATURED",
        "INACTIVE": "INACTIVE",
        "DORMANT": "DORMANT",
        "EXPIRED": "EXPIRED",
        "MATURED": "MATURED",
    }

    @staticmethod
    def resolve_gl_account_id(
        db: Session,
        institution_id: UUID,
        account_type_code: str,
        preferred_gl_id: Optional[UUID] = None,
        account_product_id: Optional[UUID] = None,
        currency_code: str = "RWF"
    ) -> Optional[UUID]:
        """
        Enforces that every account and product belongs to its respective General Ledger account.
        Maps account type to standard core banking GL control codes:
        - CURRENT / 00 / WALLET -> 2010 (Customer Current & Demand Deposits)
        - SAVINGS / RECURRING -> 2020 (Customer Savings Deposits)
        - FIXED_DEPOSIT / TERM_DEPOSIT -> 2030 (Fixed Term Deposits Payable)
        - LOAN / OVERDRAFT -> 1200 (Customer Loans Portfolio)
        """
        if preferred_gl_id:
            gl = db.query(ChartOfAccount).filter(
                ChartOfAccount.id == preferred_gl_id,
                ChartOfAccount.institution_id == institution_id,
                ChartOfAccount.is_postable == True
            ).first()
            if gl:
                return gl.id

        if account_product_id:
            prod = db.query(AccountProduct).filter(AccountProduct.id == account_product_id).first()
            if prod and prod.gl_account_id:
                return prod.gl_account_id

        type_upper = (account_type_code or "CURRENT").upper()
        code_target = "2010"
        if type_upper in ("SAVINGS", "RECURRING", "YOUTH", "SENIOR"):
            code_target = "2020"
        elif type_upper in ("FIXED_DEPOSIT", "TERM_DEPOSIT", "CALL_DEPOSIT", "SED"):
            code_target = "2030"
        elif type_upper in ("LOAN", "OVERDRAFT"):
            code_target = "1200"

        gl_acc = db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == institution_id,
            ChartOfAccount.code == code_target,
            ChartOfAccount.is_postable == True
        ).first()

        if gl_acc:
            return gl_acc.id

        # Fallback to category
        cat_target = "LIABILITY" if type_upper not in ("LOAN", "OVERDRAFT") else "ASSET"
        fallback_gl = db.query(ChartOfAccount).filter(
            ChartOfAccount.institution_id == institution_id,
            ChartOfAccount.account_category_code == cat_target,
            ChartOfAccount.is_postable == True
        ).order_by(ChartOfAccount.code.asc()).first()

        if fallback_gl:
            return fallback_gl.id

        # If institution has no COA yet, auto-seed standard COA
        try:
            from app.gl.services import seed_standard_chart_of_accounts
            seed_standard_chart_of_accounts(db, institution_id, currency_code)
            seeded_acc = db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == institution_id,
                ChartOfAccount.code == code_target,
                ChartOfAccount.is_postable == True
            ).first()
            if seeded_acc:
                return seeded_acc.id
        except Exception as e:
            print(f"[GL Resolution Notice] {e}")

        return None

    @staticmethod
    def generate_account_number(
        db: Session,
        institution_id: UUID,
        client_id: Optional[UUID] = None,
        branch_id: Optional[UUID] = None,
        currency_code: Optional[str] = None
    ) -> str:
        """
        Core Banking Standard Account Number Generator:
        Format: {Institution Code (3)}{Branch Code (3)}{Year (4)}{Customer ID (4)}{Account Sequence (2) starting from 00}
        Example: 0010012026000100 (Primary Current Account - 00)
                 0010012026000101 (Loan / Second Account - 01)
                 0010012026000102 (Savings / Third Account - 02)
        """
        from app.client.models import Client
        from app.client.services import ClientService
        from app.institution.models import Institution, Branch

        if client_id:
            client = db.query(Client).filter(Client.id == client_id).first()
            if client:
                if not client.client_number or len(client.client_number) < 14:
                    client.client_number = ClientService.generate_client_number(
                        db, institution_id, branch_id or client.branch_id
                    )
                    db.flush()

                base_client_num = client.client_number
                existing_holder_count = (
                    db.query(AccountHolder)
                    .filter(AccountHolder.client_id == client.id)
                    .count()
                )

                seq = existing_holder_count
                while True:
                    candidate = f"{base_client_num}{seq:02d}"
                    exists = db.query(Account).filter(
                        Account.institution_id == institution_id,
                        Account.account_number == candidate
                    ).first()
                    if not exists:
                        return candidate
                    seq += 1

        # Fallback if no specific client provided
        inst = db.query(Institution).filter(Institution.id == institution_id).first()
        if inst and inst.code:
            clean = "".join(c for c in str(inst.code) if c.isalnum())
            inst_code = clean.zfill(3)[:3] if clean.isdigit() else clean.ljust(3, "0")[:3].upper()
        else:
            inst_code = "001"

        branch_code = "001"
        if branch_id:
            branch = db.query(Branch).filter(Branch.id == branch_id).first()
            if branch and branch.code:
                clean_b = "".join(c for c in str(branch.code) if c.isalnum())
                branch_code = clean_b.zfill(3)[:3] if clean_b.isdigit() else clean_b.ljust(3, "0")[:3].upper()

        year_str = datetime.utcnow().strftime("%Y")
        count = db.query(Account).filter(Account.institution_id == institution_id).count() + 1
        return f"{inst_code}{branch_code}{year_str}{count:04d}00"

    # --- Account Products ---
    @staticmethod
    def list_products(db: Session, institution_id: UUID, is_active: Optional[bool] = None) -> List[AccountProduct]:
        query = db.query(AccountProduct).filter(AccountProduct.institution_id == institution_id)
        if is_active is not None:
            query = query.filter(AccountProduct.is_active == is_active)
        return query.order_by(AccountProduct.name).all()

    @staticmethod
    def create_product(db: Session, prod_in: AccountProductCreate) -> AccountProduct:
        existing = db.query(AccountProduct).filter(
            AccountProduct.institution_id == prod_in.institution_id,
            AccountProduct.code == prod_in.code
        ).first()
        if existing:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Product code already exists in institution")

        gl_id = AccountService.resolve_gl_account_id(
            db,
            institution_id=prod_in.institution_id,
            account_type_code=prod_in.account_type_code,
            preferred_gl_id=prod_in.gl_account_id,
            currency_code=prod_in.currency_code or "RWF"
        )

        product = AccountProduct(
            institution_id=prod_in.institution_id,
            account_type_code=prod_in.account_type_code.upper(),
            gl_account_id=gl_id,
            code=prod_in.code,
            name=prod_in.name,
            description=prod_in.description,
            currency_code=prod_in.currency_code.upper() if prod_in.currency_code else None,
            interest_rate=prod_in.interest_rate,
            minimum_balance=prod_in.minimum_balance,
            overdraft_allowed=prod_in.overdraft_allowed,
            overdraft_limit=prod_in.overdraft_limit,
            is_active=prod_in.is_active
        )
        db.add(product)
        db.commit()
        db.refresh(product)
        return product

    @staticmethod
    def update_product(db: Session, product_id: UUID, prod_in: AccountProductUpdate) -> AccountProduct:
        product = db.query(AccountProduct).filter(AccountProduct.id == product_id).first()
        if not product:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account product not found")

        update_data = prod_in.model_dump(exclude_unset=True)
        for key, value in update_data.items():
            setattr(product, key, value)
        product.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(product)
        return product

    # --- Account Opening & Lifecycle ---
    @staticmethod
    def open_account(db: Session, req: AccountOpenRequest, user_id: Optional[UUID] = None) -> Account:
        # Validate account product
        if not req.account_product_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot open account: An account product is required. Please configure an account product first."
            )
        prod = db.query(AccountProduct).filter(
            AccountProduct.id == req.account_product_id,
            AccountProduct.institution_id == req.institution_id
        ).first()

        # Fallback to deposit_products catalogue if not directly in account_products
        if not prod:
            try:
                from app.savings.models import DepositProduct
                dep_prod = db.query(DepositProduct).filter(
                    DepositProduct.id == req.account_product_id,
                    DepositProduct.institution_id == req.institution_id
                ).first()
                if dep_prod:
                    acc_prod = db.query(AccountProduct).filter(
                        AccountProduct.institution_id == req.institution_id,
                        AccountProduct.code == dep_prod.code
                    ).first()
                    if not acc_prod:
                        gl_id = AccountService.resolve_gl_account_id(
                            db, req.institution_id, dep_prod.product_type_code or "SAVINGS",
                            currency_code=dep_prod.currency_code or "RWF"
                        )
                        acc_prod = AccountProduct(
                            institution_id=req.institution_id,
                            account_type_code=(dep_prod.product_type_code or "SAVINGS").upper(),
                            gl_account_id=gl_id,
                            code=dep_prod.code,
                            name=dep_prod.name,
                            description=dep_prod.description,
                            currency_code=dep_prod.currency_code,
                            interest_rate=dep_prod.interest_rate,
                            minimum_balance=dep_prod.minimum_balance,
                            overdraft_allowed=False,
                            is_active=dep_prod.is_active
                        )
                        db.add(acc_prod)
                        db.flush()
                    prod = acc_prod
                    req.account_product_id = acc_prod.id
            except Exception as e:
                print(f"[DepositProduct Lookup Notice] {e}")

        if not prod:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected account product not found for this institution"
            )
        if not prod.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected account product is inactive"
            )

        # Validate client
        client = db.query(Client).filter(Client.id == req.primary_client_id).first()
        if not client:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Primary client not found")

        # Validate currency
        curr = db.query(Currency).filter(Currency.code == req.currency_code.upper()).first()
        if not curr:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Currency '{req.currency_code}' not found")

        account_num = req.account_number or AccountService.generate_account_number(
            db,
            institution_id=req.institution_id,
            client_id=req.primary_client_id,
            branch_id=req.branch_id,
            currency_code=req.currency_code
        )

        initial_bal = req.initial_deposit or Decimal("0")

        # If source account provided for initial deposit, verify balance and debit it
        if req.source_account_id and initial_bal > Decimal("0"):
            src_bal = db.query(AccountBalance).filter(AccountBalance.account_id == req.source_account_id).first()
            if not src_bal or Decimal(str(src_bal.available_balance)) < initial_bal:
                avail = src_bal.available_balance if src_bal else 0
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Insufficient funds in source account ({avail}) for opening deposit: {initial_bal}"
                )
            try:
                from app.transactions.services import create_transaction
                from app.transactions.schemas import TransactionCreate
                txn_debit = TransactionCreate(
                    institution_id=req.institution_id,
                    account_id=req.source_account_id,
                    transaction_type_code="SAVINGS_OPENING_DEBIT",
                    channel_code="SYSTEM",
                    direction_code="DEBIT",
                    amount=initial_bal,
                    currency_code=req.currency_code,
                    narrative=f"Savings Account Opening Transfer to {account_num}",
                    created_by=user_id,
                    auto_post=True
                )
                create_transaction(db, txn_debit)
            except Exception as e:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Source funding debit failed: {e}")

        gl_id = AccountService.resolve_gl_account_id(
            db,
            institution_id=req.institution_id,
            account_type_code=req.account_type_code,
            preferred_gl_id=req.gl_account_id,
            account_product_id=req.account_product_id,
            currency_code=req.currency_code
        )

        account = Account(
            institution_id=req.institution_id,
            client_id=req.primary_client_id,
            branch_id=req.branch_id,
            account_number=account_num,
            account_type_code=req.account_type_code.upper(),
            account_product_id=req.account_product_id,
            gl_account_id=gl_id,
            currency_code=req.currency_code.upper(),
            status_code="PENDING_APPROVAL",
            opened_date=req.opened_date or date.today(),
            opened_by=user_id,
            notes=req.notes
        )
        db.add(account)
        db.flush()

        # Create 1:1 account balance
        balance = AccountBalance(
            account_id=account.id,
            ledger_balance=initial_bal,
            available_balance=initial_bal,
            blocked_amount=Decimal("0"),
            as_of=datetime.utcnow()
        )
        db.add(balance)

        # Record initial balance history
        history = AccountBalanceHistory(
            account_id=account.id,
            balance=initial_bal,
            recorded_at=datetime.utcnow()
        )
        db.add(history)

        # Add primary account holder
        primary_holder = AccountHolder(
            account_id=account.id,
            client_id=req.primary_client_id,
            holder_role_code="PRIMARY"
        )
        db.add(primary_holder)
        db.flush()

        # If funding method is TRANSFER (source account provided) and initial deposit > 0,
        # record the inbound credit transaction for the new account and post balanced double-entry GL journal
        if req.source_account_id and initial_bal > Decimal("0"):
            src_acc = db.query(Account).filter(Account.id == req.source_account_id).first()
            src_acc_num = src_acc.account_number if src_acc else "Source Account"
            try:
                from app.transactions.models import Transaction
                from app.gl.models import JournalEntry, JournalEntryLine
                from app.gl.services import _post_lines_to_general_ledger

                credit_txn = Transaction(
                    institution_id=req.institution_id,
                    branch_id=req.branch_id,
                    account_id=account.id,
                    transaction_type_code="SAVINGS_OPENING_CREDIT",
                    channel_code="SYSTEM",
                    status_code="POSTED",
                    direction_code="CREDIT",
                    amount=initial_bal,
                    currency_code=req.currency_code.upper(),
                    narrative=f"Opening Deposit Transfer from {src_acc_num}",
                    description=f"Initial transfer deposit upon opening account {account.account_number} funded from {src_acc_num}",
                    value_date=req.opened_date or date.today(),
                    posted_at=datetime.utcnow(),
                    created_by=user_id,
                )
                db.add(credit_txn)
                db.flush()

                src_gl_id = AccountService.resolve_gl_account_id(
                    db,
                    institution_id=req.institution_id,
                    account_type_code=src_acc.account_type_code if src_acc else "SAVINGS",
                    preferred_gl_id=src_acc.gl_account_id if src_acc else None,
                    currency_code=req.currency_code
                )
                dst_gl_id = account.gl_account_id or AccountService.resolve_gl_account_id(
                    db,
                    institution_id=req.institution_id,
                    account_type_code=account.account_type_code,
                    preferred_gl_id=account.gl_account_id,
                    currency_code=req.currency_code
                )

                if src_gl_id and dst_gl_id:
                    je = JournalEntry(
                        institution_id=req.institution_id,
                        branch_id=req.branch_id,
                        transaction_id=credit_txn.id,
                        entry_number=f"JE-ACC-OPEN-{account.id.hex[:8].upper()}",
                        entry_date=req.opened_date or date.today(),
                        description=f"Account Opening Transfer: {src_acc_num} -> {account.account_number}",
                        currency_code=req.currency_code.upper(),
                        status_code="DRAFT",
                    )
                    db.add(je)
                    db.flush()

                    # Debit: Source Deposit Liability (reduces source liability)
                    db.add(JournalEntryLine(
                        journal_entry_id=je.id,
                        gl_account_id=src_gl_id,
                        line_number=1,
                        debit_amount=initial_bal,
                        credit_amount=Decimal("0"),
                        narrative=f"Opening Transfer Out - {src_acc_num}"
                    ))
                    # Credit: New Account Deposit Liability (increases new liability)
                    db.add(JournalEntryLine(
                        journal_entry_id=je.id,
                        gl_account_id=dst_gl_id,
                        line_number=2,
                        debit_amount=Decimal("0"),
                        credit_amount=initial_bal,
                        narrative=f"Opening Transfer In - {account.account_number}"
                    ))
                    db.flush()
                    _post_lines_to_general_ledger(db, je)
            except Exception as trf_err:
                import traceback
                traceback.print_exc()
                print(f"[Account Opening Transfer GL Notice]: Failed to post GL transfer: {trf_err}")

        # If funding method is CASH (or no source account provided) and initial deposit > 0,
        # credit the cash to the operating teller's cash drawer / till and session
        if not req.source_account_id and initial_bal > Decimal("0"):
            try:
                from app.teller.services import record_account_opening_cash_deposit
                record_account_opening_cash_deposit(
                    db=db,
                    account=account,
                    amount=initial_bal,
                    user_id=user_id,
                    drawer_id=getattr(req, "drawer_id", None),
                    denominations=getattr(req, "denominations", None),
                )
            except Exception as tlr_err:
                import traceback
                traceback.print_exc()
                print(f"[Account Opening Cash Deposit Notice]: Failed to credit teller drawer: {tlr_err}")

        db.commit()
        db.refresh(account)
        return account

    @staticmethod
    def get_account(db: Session, account_id: UUID) -> Account:
        account = db.query(Account).filter(Account.id == account_id).first()
        if not account:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")
        try:
            account.interest_summary = AccountService.get_account_interest_summary(db, account_id)
        except Exception:
            account.interest_summary = None
        return account

    @staticmethod
    def get_account_by_number(db: Session, institution_id: UUID, account_number: str) -> Account:
        account = db.query(Account).filter(
            Account.institution_id == institution_id,
            Account.account_number == account_number
        ).first()
        if not account:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")
        return account

    @staticmethod
    def list_accounts(
        db: Session,
        institution_id: UUID,
        branch_id: Optional[UUID] = None,
        account_number: Optional[str] = None,
        account_type: Optional[str] = None,
        status_code: Optional[str] = None,
        currency_code: Optional[str] = None,
        client_id: Optional[UUID] = None,
        skip: int = 0,
        limit: int = 100
    ) -> List[Account]:
        query = db.query(Account).filter(Account.institution_id == institution_id)

        if account_number:
            query = query.filter(Account.account_number.ilike(f"%{account_number.strip()}%"))
        if branch_id:
            query = query.filter(Account.branch_id == branch_id)
        if account_type:
            query = query.filter(Account.account_type_code == account_type.upper())
        if status_code:
            st = status_code.strip().upper()
            status_map = {
                "0": ["0", "ACTIVE"],
                "ACTIVE": ["0", "ACTIVE"],
                "1": ["1", "INACTIVE"],
                "INACTIVE": ["1", "INACTIVE"],
                "2": ["2", "CLOSED"],
                "CLOSED": ["2", "CLOSED"],
                "3": ["3", "DORMANT"],
                "DORMANT": ["3", "DORMANT"],
                "4": ["4", "EXPIRED"],
                "EXPIRED": ["4", "EXPIRED"],
                "5": ["5", "MATURED"],
                "MATURED": ["5", "MATURED"],
                "9": ["9", "DELETED"],
                "DELETED": ["9", "DELETED"],
            }
            if st in status_map:
                query = query.filter(Account.status_code.in_(status_map[st]))
            else:
                query = query.filter(Account.status_code == st)
        if currency_code:
            query = query.filter(Account.currency_code == currency_code.upper())
        if client_id:
            query = query.join(AccountHolder).filter(AccountHolder.client_id == client_id)

        return query.order_by(Account.created_at.desc()).offset(skip).limit(limit).all()

    @staticmethod
    def update_account(db: Session, account_id: UUID, account_in: AccountUpdate) -> Account:
        account = AccountService.get_account(db, account_id)
        update_data = account_in.model_dump(exclude_unset=True)

        if "status_code" in update_data and update_data["status_code"]:
            requested_status = update_data["status_code"].strip().upper()
            requested_system_status = AccountService.SYSTEM_MANAGED_STATUSES.get(requested_status)
            current_system_status = AccountService.SYSTEM_MANAGED_STATUSES.get(
                str(account.status_code or "").strip().upper()
            )
            if requested_system_status and requested_system_status != current_system_status:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Inactive, dormant, expired, and matured account statuses are system-managed and cannot be set manually.",
                )
            update_data["status_code"] = requested_status

        for key, value in update_data.items():
            setattr(account, key, value)

        account.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(account)
        return account

    @staticmethod
    def approve_account(db: Session, account_id: UUID, user_id: Optional[UUID] = None, notes: Optional[str] = None) -> Account:
        account = AccountService.get_account(db, account_id)
        if account.status_code in ("0", "ACTIVE"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account is already active and approved")

        # Maker-Checker Dual-Control Check
        if user_id and account.opened_by and user_id == account.opened_by:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Dual-Control Violation: Maker-Checker policy prohibits the user who opened/created this account from approving it. Another authorized supervisor must verify."
            )

        account.status_code = "0"
        account.updated_at = datetime.utcnow()
        if notes:
            account.notes = f"{account.notes or ''} [Approved: {notes}]".strip()

        db.commit()
        db.refresh(account)
        return account

    @staticmethod
    def reject_account(db: Session, account_id: UUID, user_id: Optional[UUID] = None, reason: str = "Account application rejected by supervisor") -> Account:
        account = AccountService.get_account(db, account_id)

        # Maker-Checker Dual-Control Check
        if user_id and account.opened_by and user_id == account.opened_by:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Dual-Control Violation: Maker-Checker policy prohibits the user who opened/created this account from rejecting it."
            )

        account.status_code = "REJECTED"
        account.updated_at = datetime.utcnow()
        account.notes = f"{account.notes or ''} [Rejected: {reason}]".strip()

        db.commit()
        db.refresh(account)
        return account

    # --- Balances ---
    @staticmethod
    def get_account_balance(db: Session, account_id: UUID) -> AccountBalance:
        balance = db.query(AccountBalance).filter(AccountBalance.account_id == account_id).first()
        if not balance:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account balance record not found")
        return balance

    @staticmethod
    def get_balance_history(db: Session, account_id: UUID, limit: int = 50) -> List[AccountBalanceHistory]:
        return db.query(AccountBalanceHistory).filter(
            AccountBalanceHistory.account_id == account_id
        ).order_by(AccountBalanceHistory.recorded_at.desc()).limit(limit).all()

    @staticmethod
    def get_account_statement(
        db: Session,
        account_id: UUID,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
        limit: int = 500
    ) -> Dict[str, Any]:
        from app.transactions.models import Transaction
        from app.institution.models import Institution, Branch
        from app.client.models import Client

        account = AccountService.get_account(db, account_id)
        balance = db.query(AccountBalance).filter(AccountBalance.account_id == account_id).first()
        current_ledger = float(balance.ledger_balance or 0.0) if balance else 0.0
        current_avail = float(balance.available_balance or 0.0) if balance else 0.0

        tx_q = db.query(Transaction).filter(Transaction.account_id == account_id)
        statement_start = None
        if start_date:
            try:
                statement_start = datetime.strptime(str(start_date)[:10], "%Y-%m-%d").date()
                tx_q = tx_q.filter(Transaction.value_date >= statement_start)
            except Exception:
                pass
        if end_date:
            try:
                e_dt = datetime.strptime(str(end_date)[:10], "%Y-%m-%d").date()
                tx_q = tx_q.filter(Transaction.value_date <= e_dt)
            except Exception:
                pass

        tx_list = tx_q.order_by(Transaction.created_at.asc()).limit(limit).all()

        balance_impact_statuses = ("POSTED", "SUCCESS", "APPROVED", "COMPLETED")
        opening_balance = 0.0
        if statement_start:
            prior_transactions = db.query(Transaction).filter(
                Transaction.account_id == account_id,
                Transaction.value_date < statement_start,
                Transaction.status_code.in_(balance_impact_statuses),
            ).all()
            opening_balance = sum(
                float(t.amount or 0.0) if t.direction_code == "CREDIT" else -float(t.amount or 0.0)
                for t in prior_transactions
            )

        running_bal = opening_balance
        tot_debit = 0.0
        tot_credit = 0.0
        lines = []

        for t in tx_list:
            amt = float(t.amount or 0.0)
            is_debit = (t.direction_code or "").upper() == "DEBIT"
            dr = amt if is_debit else 0.0
            cr = 0.0 if is_debit else amt

            if t.status_code in balance_impact_statuses:
                tot_debit += dr
                tot_credit += cr
                running_bal += (cr - dr)

            t_date = t.value_date.strftime("%Y-%m-%d") if t.value_date else (t.created_at.strftime("%Y-%m-%d") if t.created_at else "—")
            t_time = t.created_at.strftime("%H:%M:%S") if t.created_at else ""
            t_type = (t.transaction_type_code or "TRANSFER").replace("_", " ").title()
            t_desc = t.narrative or t.description or "Account movement"

            lines.append({
                "id": str(t.id),
                "date": t_date,
                "time": t_time,
                "created_at": t.created_at.strftime("%Y-%m-%d %H:%M:%S") if t.created_at else t_date,
                "reference": t.external_reference or str(t.id)[:8].upper(),
                "type": t_type,
                "transaction_type": t_type,
                "description": t_desc,
                "narrative": t_desc,
                "debit": dr,
                "credit": cr,
                "balance": running_bal,
                "running_balance": running_bal,
                "status": (t.status_code or "POSTED").upper(),
            })

        # Fallback to AccountBalanceHistory if Transaction records are empty for legacy accounts
        if len(lines) == 0:
            bh_q = db.query(AccountBalanceHistory).filter(AccountBalanceHistory.account_id == account_id)
            if start_date:
                try:
                    s_dt = datetime.strptime(str(start_date)[:10], "%Y-%m-%d")
                    bh_q = bh_q.filter(AccountBalanceHistory.recorded_at >= s_dt)
                except Exception:
                    pass
            if end_date:
                try:
                    e_dt = datetime.strptime(str(end_date)[:10], "%Y-%m-%d")
                    bh_q = bh_q.filter(AccountBalanceHistory.recorded_at <= e_dt)
                except Exception:
                    pass
            bh_list = bh_q.order_by(AccountBalanceHistory.recorded_at.asc()).limit(limit).all()
            if bh_list:
                prev_b = 0.0
                for idx, bh in enumerate(bh_list):
                    b_val = float(bh.balance or 0.0)
                    diff = b_val - prev_b
                    dr = abs(diff) if diff < 0 else 0.0
                    cr = diff if diff > 0 else 0.0
                    tot_debit += dr
                    tot_credit += cr
                    running_bal = b_val
                    prev_b = b_val
                    t_dt = bh.recorded_at.strftime("%Y-%m-%d") if bh.recorded_at else "2026-10-16"
                    t_tm = bh.recorded_at.strftime("%H:%M:%S") if bh.recorded_at else "00:00:00"
                    ref = str(bh.transaction_id or bh.id)[:8].upper()
                    desc = "Initial Opening Deposit" if idx == 0 else ("Deposit Balance Movement" if cr > 0 else "Withdrawal Balance Movement")
                    lines.append({
                        "id": str(bh.id),
                        "date": t_dt,
                        "time": t_tm,
                        "created_at": f"{t_dt} {t_tm}",
                        "reference": ref,
                        "type": "Deposit" if cr > 0 else "Withdrawal",
                        "transaction_type": "Deposit" if cr > 0 else "Withdrawal",
                        "description": desc,
                        "narrative": desc,
                        "debit": dr,
                        "credit": cr,
                        "balance": b_val,
                        "running_balance": b_val,
                        "status": "POSTED",
                    })
                opening_balance = float(bh_list[0].balance or 0.0) - (float(lines[0]["credit"]) - float(lines[0]["debit"]))

        c_name = "Account Holder"
        c_number = "—"
        if account.holders and len(account.holders) > 0:
            holder = account.holders[0]
            cl = getattr(holder, "client", None)
            if not cl and getattr(holder, "client_id", None):
                cl = db.query(Client).filter(Client.id == holder.client_id).first()
            if cl:
                c_name = getattr(cl, "display_name", None) or f"{getattr(cl, 'f_name', '')} {getattr(cl, 'l_name', '')}".strip() or c_name
                c_number = getattr(cl, "client_number", "—")

        branch_name = "Main Branch"
        if account.branch_id:
            br = db.query(Branch).filter(Branch.id == account.branch_id).first()
            if br:
                branch_name = br.name

        return {
            "account_id": str(account.id),
            "account_number": account.account_number,
            "account_type": account.account_type_code,
            "product_name": account.product.name if account.product else "Standard Account",
            "currency_code": account.currency_code or "RWF",
            "status_code": account.status_code,
            "client_name": c_name,
            "client_number": c_number,
            "branch_name": branch_name,
            "opening_balance": opening_balance,
            "closing_balance": running_bal,
            "ledger_balance": current_ledger,
            "available_balance": current_avail,
            "total_debits": tot_debit,
            "total_credits": tot_credit,
            "net_movement": tot_credit - tot_debit,
            "transactions": lines,
            "lines": lines,
        }

    # --- Freezes ---
    @staticmethod
    def freeze_account(db: Session, account_id: UUID, req: AccountFreezeRequest, user_id: Optional[UUID] = None) -> AccountFreeze:
        account = AccountService.get_account(db, account_id)
        active_freeze = db.query(AccountFreeze).filter(
            AccountFreeze.account_id == account_id,
            AccountFreeze.released_at.is_(None)
        ).first()
        if active_freeze:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account is already frozen")

        freeze = AccountFreeze(
            account_id=account_id,
            reason=req.reason,
            frozen_by=user_id,
            frozen_at=datetime.utcnow()
        )
        account.status_code = "FROZEN"
        db.add(freeze)
        db.commit()
        db.refresh(freeze)
        return freeze

    @staticmethod
    def release_freeze(db: Session, account_id: UUID, user_id: Optional[UUID] = None) -> AccountFreeze:
        account = AccountService.get_account(db, account_id)
        active_freeze = db.query(AccountFreeze).filter(
            AccountFreeze.account_id == account_id,
            AccountFreeze.released_at.is_(None)
        ).first()
        if not active_freeze:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active freeze found for this account")

        active_freeze.released_by = user_id
        active_freeze.released_at = datetime.utcnow()
        account.status_code = "0"
        db.commit()
        db.refresh(active_freeze)
        return active_freeze

    # --- Blocks ---
    @staticmethod
    def block_amount(db: Session, account_id: UUID, req: AccountBlockRequest, user_id: Optional[UUID] = None) -> AccountBlock:
        account = AccountService.get_account(db, account_id)
        balance = AccountService.get_account_balance(db, account_id)

        if balance.available_balance < req.amount:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Insufficient available balance to place hold/block"
            )

        block = AccountBlock(
            account_id=account_id,
            amount=req.amount,
            reason=req.reason,
            blocked_by=user_id,
            blocked_at=datetime.utcnow()
        )
        balance.blocked_amount += req.amount
        balance.available_balance -= req.amount
        balance.updated_at = datetime.utcnow()

        db.add(block)
        db.commit()
        db.refresh(block)
        return block

    @staticmethod
    def release_block(db: Session, block_id: UUID, user_id: Optional[UUID] = None) -> AccountBlock:
        block = db.query(AccountBlock).filter(AccountBlock.id == block_id).first()
        if not block:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hold block not found")
        if block.released_at is not None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Block has already been released")

        balance = AccountService.get_account_balance(db, block.account_id)
        balance.blocked_amount -= block.amount
        balance.available_balance += block.amount
        balance.updated_at = datetime.utcnow()

        block.released_by = user_id
        block.released_at = datetime.utcnow()
        db.commit()
        db.refresh(block)
        return block

    # --- Closures ---
    @staticmethod
    def request_closure(db: Session, account_id: UUID, req: AccountClosureRequest, user_id: Optional[UUID] = None) -> AccountClosure:
        account = AccountService.get_account(db, account_id)
        balance = AccountService.get_account_balance(db, account_id)

        if balance.ledger_balance != 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot close account with an outstanding balance of {balance.ledger_balance}. All funds must be withdrawn or transferred to another account before closing."
            )

        existing = db.query(AccountClosure).filter(AccountClosure.account_id == account_id).first()
        if existing:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Closure request already exists")

        closure = AccountClosure(
            account_id=account_id,
            requested_by=user_id,
            reason=req.reason,
            requested_at=datetime.utcnow()
        )
        account.status_code = "PENDING_CLOSURE"
        db.add(closure)
        db.commit()
        db.refresh(closure)
        return closure

    @staticmethod
    def approve_closure(db: Session, account_id: UUID, user_id: Optional[UUID] = None) -> AccountClosure:
        account = AccountService.get_account(db, account_id)
        closure = db.query(AccountClosure).filter(AccountClosure.account_id == account_id).first()
        if not closure:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Closure request not found")

        balance = AccountService.get_account_balance(db, account_id)
        if balance.ledger_balance != 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot approve closure with an outstanding balance of {balance.ledger_balance}. All funds must be withdrawn or transferred to another account first."
            )

        # Maker-Checker Dual-Control Check
        if user_id and closure.requested_by and user_id == closure.requested_by:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Dual-Control Violation: Maker-Checker policy prohibits the user who requested closure from approving it. Another authorized supervisor must verify."
            )

        closure.approved_by = user_id
        closure.approved_at = datetime.utcnow()
        closure.closed_at = datetime.utcnow()

        account.status_code = "2"
        account.closed_date = date.today()
        account.closed_by = user_id

        db.commit()
        db.refresh(closure)
        return closure

    # --- Holders, Signatories & Limits ---
    @staticmethod
    def add_holder(db: Session, account_id: UUID, holder_in: AccountHolderCreate) -> AccountHolder:
        AccountService.get_account(db, account_id)
        client = db.query(Client).filter(Client.id == holder_in.client_id).first()
        if not client:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found")

        holder = AccountHolder(
            account_id=account_id,
            client_id=holder_in.client_id,
            holder_role_code=holder_in.holder_role_code.upper()
        )
        db.add(holder)
        db.commit()
        db.refresh(holder)
        return holder

    @staticmethod
    def add_signatory(db: Session, account_id: UUID, sig_in: AccountSignatoryCreate) -> AccountSignatory:
        AccountService.get_account(db, account_id)
        signatory = AccountSignatory(
            account_id=account_id,
            client_id=sig_in.client_id,
            signing_order=sig_in.signing_order
        )
        db.add(signatory)
        db.commit()
        db.refresh(signatory)
        return signatory

    @staticmethod
    def add_limit(db: Session, account_id: UUID, limit_in: AccountLimitCreate) -> AccountLimit:
        AccountService.get_account(db, account_id)
        limit_obj = AccountLimit(
            account_id=account_id,
            limit_type_code=limit_in.limit_type_code.upper(),
            period_code=limit_in.period_code.upper(),
            limit_amount=limit_in.limit_amount,
            currency_code=limit_in.currency_code.upper() if limit_in.currency_code else None,
            is_active=limit_in.is_active
        )
        db.add(limit_obj)
        db.commit()
        db.refresh(limit_obj)
        return limit_obj

    @staticmethod
    def get_account_interest_summary(db: Session, account_id: UUID) -> Optional[schemas.AccountInterestSummaryResponse]:
        account = db.query(Account).filter(Account.id == account_id).first()
        if not account:
            return None

        # Check interest rate from product or fallback to standard rate for savings
        prod_rate = Decimal("0")
        if account.product and account.product.interest_rate is not None:
            prod_rate = Decimal(str(account.product.interest_rate))
        elif (account.account_type_code or "").upper() == "SAVINGS":
            prod_rate = Decimal("8.0")

        ledger_bal = Decimal("0")
        avail_bal = Decimal("0")
        if account.balance:
            ledger_bal = Decimal(str(account.balance.ledger_balance or 0))
            avail_bal = Decimal(str(account.balance.available_balance or 0))

        annual_rate = prod_rate
        daily_accrual_rate = (ledger_bal * (annual_rate / Decimal("100")) / Decimal("365")).quantize(Decimal("0.0001"))
        proj_monthly = (daily_accrual_rate * Decimal("30")).quantize(Decimal("0.0001"))
        proj_annual = (ledger_bal * (annual_rate / Decimal("100"))).quantize(Decimal("0.0001"))

        # Look up existing InterestAccrual records
        from app.eod.models import InterestAccrual
        db_accruals = (
            db.query(InterestAccrual)
            .filter(InterestAccrual.account_id == account_id)
            .order_by(InterestAccrual.accrual_date.desc())
            .limit(60)
            .all()
        )

        unposted_accruals = [a for a in db_accruals if a.status_code == "ACCRUED"]
        unposted_count = len(unposted_accruals)

        today = date.today()
        days_in_month = max(1, today.day)

        if unposted_accruals:
            accrued_to_date = sum(Decimal(str(a.accrued_amount or 0)) for a in unposted_accruals)
        else:
            accrued_to_date = (daily_accrual_rate * Decimal(str(days_in_month))).quantize(Decimal("0.0001"))

        recent_items = []
        if db_accruals:
            for a in db_accruals:
                recent_items.append(schemas.AccountInterestAccrualItem(
                    id=a.id,
                    accrual_date=a.accrual_date,
                    opening_balance=a.opening_balance,
                    interest_rate=a.interest_rate,
                    accrued_amount=a.accrued_amount,
                    status_code=a.status_code,
                    posted_at=a.posted_at,
                ))
        elif daily_accrual_rate > Decimal("0"):
            for d in range(days_in_month, 0, -1):
                accrual_d = today.replace(day=d)
                recent_items.append(schemas.AccountInterestAccrualItem(
                    id=None,
                    accrual_date=accrual_d,
                    opening_balance=ledger_bal,
                    interest_rate=annual_rate,
                    accrued_amount=daily_accrual_rate,
                    status_code="ACCRUED",
                    posted_at=None,
                ))

        return schemas.AccountInterestSummaryResponse(
            account_id=account.id,
            account_number=account.account_number,
            client_id=account.client_id,
            account_type_code=account.account_type_code,
            currency_code=account.currency_code,
            annual_interest_rate=annual_rate,
            ledger_balance=ledger_bal,
            available_balance=avail_bal,
            daily_accrual_rate=daily_accrual_rate,
            projected_monthly_interest=proj_monthly,
            projected_annual_interest=proj_annual,
            accrued_interest_to_date=accrued_to_date,
            accrual_basis="Actual/365 Simple Daily Accrual on Ledger Balance",
            capitalization_frequency="MONTHLY",
            days_accrued_in_month=days_in_month,
            unposted_accruals_count=unposted_count or days_in_month,
            recent_accruals=recent_items,
        )

    @staticmethod
    def capitalize_account_interest(db: Session, account_id: UUID, user_id: UUID, notes: Optional[str] = None):
        """
        Capitalize / post accrued interest to the savings account.
        - Increases account ledger & available balance.
        - Debits Interest Expense GL Account.
        - Credits Customer Deposit / Liability GL Account.
        - Posts double-entry Journal Entry and creates Transaction record.
        - Marks accruals as POSTED.
        """
        account = db.query(Account).filter(Account.id == account_id).first()
        if not account:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")

        summary = AccountService.get_account_interest_summary(db, account_id)
        if not summary or summary.accrued_interest_to_date <= Decimal("0"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No accrued interest available to capitalize.")

        amount_to_post = summary.accrued_interest_to_date

        if not account.balance:
            account.balance = AccountBalance(
                account_id=account.id,
                ledger_balance=Decimal("0"),
                available_balance=Decimal("0"),
                blocked_amount=Decimal("0"),
                as_of=datetime.utcnow()
            )
            db.add(account.balance)

        account.balance.ledger_balance = Decimal(str(account.balance.ledger_balance)) + amount_to_post
        account.balance.available_balance = Decimal(str(account.balance.available_balance)) + amount_to_post
        account.balance.as_of = datetime.utcnow()

        from app.transactions.models import Transaction
        from app.gl.models import ChartOfAccount, JournalEntry, JournalEntryLine

        txn = Transaction(
            institution_id=account.institution_id,
            branch_id=account.branch_id,
            account_id=account.id,
            transaction_type_code="SAVINGS_INTEREST_CREDIT",
            channel_code="SYSTEM",
            status_code="POSTED",
            direction_code="CREDIT",
            amount=amount_to_post,
            currency_code=account.currency_code,
            narrative=notes or f"Savings Interest Capitalization ({summary.annual_interest_rate}% p.a.)",
            value_date=date.today(),
            posted_at=datetime.utcnow(),
            created_by=user_id
        )
        db.add(txn)
        db.flush()

        interest_exp_gl = (
            db.query(ChartOfAccount)
            .filter(
                ChartOfAccount.institution_id == account.institution_id,
                ChartOfAccount.code.in_(["5010", "5011", "5000", "5100"]),
                ChartOfAccount.is_postable == True
            )
            .first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == account.institution_id,
                ChartOfAccount.account_category_code == "EXPENSE",
                ChartOfAccount.is_postable == True
            ).first()
        )

        deposit_liab_gl = account.gl_account or (
            db.query(ChartOfAccount)
            .filter(
                ChartOfAccount.institution_id == account.institution_id,
                ChartOfAccount.code.in_(["2011", "2010", "2000", "2030"]),
                ChartOfAccount.is_postable == True
            )
            .first() or db.query(ChartOfAccount).filter(
                ChartOfAccount.institution_id == account.institution_id,
                ChartOfAccount.account_category_code == "LIABILITY",
                ChartOfAccount.is_postable == True
            ).first()
        )

        entry_num = f"JE-INT-{account.account_number}-{int(datetime.utcnow().timestamp())}"
        if interest_exp_gl and deposit_liab_gl:
            je = JournalEntry(
                institution_id=account.institution_id,
                branch_id=account.branch_id,
                transaction_id=txn.id,
                entry_number=entry_num,
                entry_date=date.today(),
                description=f"Savings Interest Capitalization - Acc {account.account_number} ({format(amount_to_post, '.2f')} {account.currency_code})",
                currency_code=account.currency_code,
                status_code="POSTED",
                posted_at=datetime.utcnow(),
                posted_by=user_id
            )
            db.add(je)
            db.flush()

            db.add(JournalEntryLine(
                journal_entry_id=je.id,
                gl_account_id=interest_exp_gl.id,
                line_number=1,
                debit_amount=amount_to_post,
                credit_amount=Decimal("0"),
                narrative=f"Interest Expense on Savings Acc {account.account_number}"
            ))
            db.add(JournalEntryLine(
                journal_entry_id=je.id,
                gl_account_id=deposit_liab_gl.id,
                line_number=2,
                debit_amount=Decimal("0"),
                credit_amount=amount_to_post,
                narrative=f"Interest Credited to Customer Savings {account.account_number}"
            ))

        from app.eod.models import InterestAccrual
        unposted = (
            db.query(InterestAccrual)
            .filter(
                InterestAccrual.account_id == account.id,
                InterestAccrual.status_code == "ACCRUED"
            )
            .all()
        )
        for a in unposted:
            a.status_code = "POSTED"
            a.posted_at = datetime.utcnow()
            a.transaction_id = txn.id

        db.commit()
        db.refresh(account)

        return {
            "success": True,
            "message": f"Successfully capitalized {amount_to_post:.2f} {account.currency_code} interest into account {account.account_number}.",
            "amount_capitalized": amount_to_post,
            "currency_code": account.currency_code,
            "new_ledger_balance": account.balance.ledger_balance,
            "new_available_balance": account.balance.available_balance,
            "transaction_id": txn.id,
            "journal_entry_number": entry_num
        }
