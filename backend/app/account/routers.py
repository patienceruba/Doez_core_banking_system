from uuid import UUID
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status, HTTPException
from app.auth.core import get_current_active_user
from app.institution.models import User
from sqlalchemy.orm import Session
from app.database import get_db
from app.account.schemas import (
    AccountProductResponse, AccountProductCreate, AccountProductUpdate,
    AccountResponse, AccountDetailResponse, AccountOpenRequest, AccountUpdate,
    AccountBalanceResponse, AccountBalanceHistoryResponse,
    AccountHolderResponse, AccountHolderCreate,
    AccountSignatoryResponse, AccountSignatoryCreate,
    AccountLimitResponse, AccountLimitCreate,
    AccountFreezeResponse, AccountFreezeRequest,
    AccountBlockResponse, AccountBlockRequest,
    AccountClosureResponse, AccountClosureRequest,
    AccountInterestSummaryResponse
)
from app.account.services import AccountService

router = APIRouter(prefix="/accounts", tags=["Accounts Module"], dependencies=[Depends(get_current_active_user)])

# --- Account Products ---
@router.get("/products", response_model=List[AccountProductResponse], summary="List account products")
def list_products(
    institution_id: UUID = Query(..., description="Institution ID"),
    is_active: Optional[bool] = Query(None),
    db: Session = Depends(get_db)
):
    return AccountService.list_products(db, institution_id=institution_id, is_active=is_active)


@router.post("/products", response_model=AccountProductResponse, status_code=status.HTTP_201_CREATED, summary="Create account product")
def create_product(prod_in: AccountProductCreate, db: Session = Depends(get_db)):
    return AccountService.create_product(db, prod_in)


@router.patch("/products/{product_id}", response_model=AccountProductResponse, summary="Update account product")
def update_product(product_id: UUID, prod_in: AccountProductUpdate, db: Session = Depends(get_db)):
    return AccountService.update_product(db, product_id, prod_in)


# --- Account Opening & Search ---
@router.post("", response_model=AccountResponse, status_code=status.HTTP_201_CREATED, summary="Open a new bank account")
def open_account(
    req: AccountOpenRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    from app.rbac.services import check_user_permission
    from fastapi import HTTPException

    is_admin = bool(
        getattr(current_user, "is_admin", False) or
        (getattr(current_user, "username", "") and current_user.username.lower() in ["admin", "superuser", "superadmin"])
    )

    if not is_admin:
        # Determine whether this is a savings account
        is_savings = (getattr(req, "account_type_code", "") or "").upper() == "SAVINGS"
        if not is_savings and req.account_product_id:
            from app.account.models import AccountProduct
            prod = db.query(AccountProduct).filter(AccountProduct.id == req.account_product_id).first()
            if prod and (prod.account_type_code or "").upper() == "SAVINGS":
                is_savings = True

        if is_savings:
            allowed = any([
                check_user_permission(db, current_user.id, "ACCOUNT_SAVINGS_CREATE").has_permission,
                check_user_permission(db, current_user.id, "ACCOUNT_SAVINGS_OPEN").has_permission,
                check_user_permission(db, current_user.id, "DEPOSIT_SAVINGS_OPEN").has_permission,
                check_user_permission(db, current_user.id, "DEPOSIT_SAVINGS_CREATE").has_permission,
                check_user_permission(db, current_user.id, "ACCOUNT_ACCOUNT_CREATE").has_permission,
            ])
            if not allowed:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Permission Denied: User lacks required permission to open savings accounts (ACCOUNT_SAVINGS_CREATE or ACCOUNT_SAVINGS_OPEN required)."
                )
        else:
            allowed = check_user_permission(db, current_user.id, "ACCOUNT_ACCOUNT_CREATE").has_permission
            if not allowed:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Permission Denied: User lacks required permission to open bank accounts (ACCOUNT_ACCOUNT_CREATE required)."
                )

    return AccountService.open_account(db, req, user_id=current_user.id)


@router.get("", response_model=List[AccountResponse], summary="List and filter accounts")
def list_accounts(
    institution_id: Optional[UUID] = Query(None, description="Institution ID"),
    branch_id: Optional[UUID] = Query(None),
    account_number: Optional[str] = Query(None, description="Filter/search by account number"),
    account_type: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    currency: Optional[str] = Query(None),
    client_id: Optional[UUID] = Query(None, description="Filter by client ID"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=2000),
    db: Session = Depends(get_db)
):
    if institution_id is None:
        from app.institution.models import Institution
        inst = db.query(Institution).first()
        if not inst:
            return []
        institution_id = inst.id
    return AccountService.list_accounts(
        db,
        institution_id=institution_id,
        branch_id=branch_id,
        account_number=account_number,
        account_type=account_type,
        status_code=status,
        currency_code=currency,
        client_id=client_id,
        skip=skip,
        limit=limit
    )


@router.get("/{account_id}", response_model=AccountDetailResponse, summary="Get full account details with balance and holders")
def get_account(account_id: UUID, db: Session = Depends(get_db)):
    return AccountService.get_account(db, account_id)


@router.get("/{account_id}/withdrawal-eligibility", summary="Pre-check withdrawal eligibility against balance and loan repayment policies")
def check_withdrawal_eligibility(
    account_id: UUID,
    amount: Decimal = Query(Decimal("0"), ge=0, description="Proposed withdrawal amount"),
    db: Session = Depends(get_db)
):
    from app.account.models import Account
    from app.loans.policies import check_loan_repayment_withdrawal_restriction

    account = db.query(Account).filter(Account.id == account_id).first()
    if account:
        acc_type = (account.account_type_code or "").upper()
        if acc_type not in ("CURRENT", "CHECKING"):
            return {
                "allowed": False,
                "reason": (
                    f"Direct cash withdrawals are strictly restricted to CURRENT accounts. "
                    f"Account {account.account_number} is a {account.account_type_code} account. "
                    f"Please transfer funds to a Current account first."
                ),
                "is_non_current": True,
                "account_type": account.account_type_code,
            }

    return check_loan_repayment_withdrawal_restriction(db, account_id, amount, raise_exception=False)


@router.get("/{account_id}/interest-summary", response_model=AccountInterestSummaryResponse, summary="Get savings account interest calculation and accruals summary")
def get_account_interest_summary(account_id: UUID, db: Session = Depends(get_db)):
    summary = AccountService.get_account_interest_summary(db, account_id)
    if not summary:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")
    return summary


@router.post("/{account_id}/capitalize-interest", summary="Capitalize accrued interest to savings account")
def capitalize_account_interest(
    account_id: UUID,
    notes: Optional[str] = Query(None, description="Optional narrative for interest capitalization"),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    return AccountService.capitalize_account_interest(db, account_id, user_id=current_user.id, notes=notes)


@router.patch("/{account_id}", response_model=AccountResponse, summary="Update account metadata")
def update_account(account_id: UUID, account_in: AccountUpdate, db: Session = Depends(get_db)):
    return AccountService.update_account(db, account_id, account_in)


@router.post("/{account_id}/approve", response_model=AccountResponse, summary="Supervisor Review & Approve Account Opening")
def approve_account(
    account_id: UUID,
    notes: Optional[str] = Query(None, description="Approval notes"),
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    return AccountService.approve_account(db, account_id, user_id=current_user.id, notes=notes)


@router.post("/{account_id}/reject", response_model=AccountResponse, summary="Supervisor Review & Reject Account Opening")
def reject_account(
    account_id: UUID,
    reason: str = Query("Account application rejected by supervisor", description="Rejection reason"),
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    return AccountService.reject_account(db, account_id, user_id=current_user.id, reason=reason)


# --- Balances & History ---
@router.get("/{account_id}/balance", response_model=AccountBalanceResponse, summary="Get current account balance")
def get_balance(account_id: UUID, db: Session = Depends(get_db)):
    return AccountService.get_account_balance(db, account_id)


@router.get("/{account_id}/balance/history", response_model=List[AccountBalanceHistoryResponse], summary="Get balance time series history")
def get_balance_history(
    account_id: UUID,
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db)
):
    return AccountService.get_balance_history(db, account_id, limit=limit)


@router.get("/{account_id}/statement", summary="Get comprehensive historical statement for an account")
def get_account_statement(
    account_id: UUID,
    start_date: Optional[str] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="End date (YYYY-MM-DD)"),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db)
):
    return AccountService.get_account_statement(db, account_id, start_date=start_date, end_date=end_date, limit=limit)



# --- Freezes & Blocks ---
@router.post("/{account_id}/freeze", response_model=AccountFreezeResponse, summary="Freeze an account")
def freeze_account(account_id: UUID, req: AccountFreezeRequest, db: Session = Depends(get_db)):
    return AccountService.freeze_account(db, account_id, req)


@router.post("/{account_id}/unfreeze", response_model=AccountFreezeResponse, summary="Unfreeze an account")
def unfreeze_account(account_id: UUID, db: Session = Depends(get_db)):
    return AccountService.release_freeze(db, account_id)


@router.post("/{account_id}/blocks", response_model=AccountBlockResponse, summary="Place partial amount hold/block on account")
def block_amount(account_id: UUID, req: AccountBlockRequest, db: Session = Depends(get_db)):
    return AccountService.block_amount(db, account_id, req)


@router.patch("/blocks/{block_id}/release", response_model=AccountBlockResponse, summary="Release partial amount hold/block")
def release_block(block_id: UUID, db: Session = Depends(get_db)):
    return AccountService.release_block(db, block_id)


# --- Closures ---
@router.post("/{account_id}/close/request", response_model=AccountClosureResponse, summary="Request account closure")
def request_closure(
    account_id: UUID,
    req: AccountClosureRequest,
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    return AccountService.request_closure(db, account_id, req, user_id=current_user.id)


@router.post("/{account_id}/close/approve", response_model=AccountClosureResponse, summary="Approve account closure")
def approve_closure(
    account_id: UUID,
    current_user = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    return AccountService.approve_closure(db, account_id, user_id=current_user.id)


# --- Holders, Signatories & Limits ---
@router.post("/{account_id}/holders", response_model=AccountHolderResponse, status_code=status.HTTP_201_CREATED, summary="Add account holder")
def add_holder(account_id: UUID, holder_in: AccountHolderCreate, db: Session = Depends(get_db)):
    return AccountService.add_holder(db, account_id, holder_in)


@router.post("/{account_id}/signatories", response_model=AccountSignatoryResponse, status_code=status.HTTP_201_CREATED, summary="Add account signatory")
def add_signatory(account_id: UUID, sig_in: AccountSignatoryCreate, db: Session = Depends(get_db)):
    return AccountService.add_signatory(db, account_id, sig_in)


@router.post("/{account_id}/limits", response_model=AccountLimitResponse, status_code=status.HTTP_201_CREATED, summary="Set account limit")
def add_limit(account_id: UUID, limit_in: AccountLimitCreate, db: Session = Depends(get_db)):
    return AccountService.add_limit(db, account_id, limit_in)
