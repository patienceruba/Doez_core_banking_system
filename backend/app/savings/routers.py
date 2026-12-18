import uuid
from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from app.auth.core import get_current_active_user
from sqlalchemy.orm import Session

from app.database import get_db
from app.savings import schemas, services

router = APIRouter(prefix="/savings", tags=["Savings & Fixed Deposits"], dependencies=[Depends(get_current_active_user)])


# ==================== DEPOSIT PRODUCTS ====================
@router.post("/products", response_model=schemas.DepositProductOut, status_code=status.HTTP_201_CREATED)
def create_deposit_product(payload: schemas.DepositProductCreate, db: Session = Depends(get_db)):
    """Define a savings or fixed deposit catalogue product with terms and interest tiers."""
    return services.create_deposit_product(db, payload)


@router.get("/products", response_model=List[schemas.DepositProductOut])
def list_deposit_products(
    institution_id: Optional[uuid.UUID] = Query(None),
    product_type_code: Optional[str] = Query(None),
    is_active: Optional[bool] = Query(None),
    db: Session = Depends(get_db)
):
    """List deposit products with optional filters."""
    return services.list_deposit_products(
        db,
        institution_id=institution_id,
        product_type_code=product_type_code,
        is_active=is_active
    )


@router.get("/products/{product_id}", response_model=schemas.DepositProductOut)
def get_deposit_product(product_id: uuid.UUID, db: Session = Depends(get_db)):
    """Get deposit product details including terms and interest tiers."""
    return services.get_deposit_product(db, product_id)


@router.patch("/products/{product_id}", response_model=schemas.DepositProductOut)
def update_deposit_product(
    product_id: uuid.UUID,
    payload: schemas.DepositProductUpdate,
    db: Session = Depends(get_db)
):
    """Update deposit product attributes."""
    return services.update_deposit_product(db, product_id, payload)


# ==================== FIXED DEPOSITS ====================
@router.post("/fixed-deposits", response_model=schemas.FixedDepositOut, status_code=status.HTTP_201_CREATED)
def open_fixed_deposit(payload: schemas.FixedDepositCreate, db: Session = Depends(get_db)):
    """Open and book a new Fixed Deposit contract certificate with automatic account allocation."""
    return services.open_fixed_deposit(db, payload)


@router.get("/fixed-deposits", response_model=List[schemas.FixedDepositOut])
def list_fixed_deposits(
    institution_id: Optional[uuid.UUID] = Query(None),
    client_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db)
):
    """List fixed deposit contracts."""
    return services.list_fixed_deposits(
        db,
        institution_id=institution_id,
        client_id=client_id,
        status_code=status_code,
        skip=skip,
        limit=limit
    )


@router.get("/fixed-deposits/{fd_id}", response_model=schemas.FixedDepositOut)
def get_fixed_deposit(fd_id: uuid.UUID, db: Session = Depends(get_db)):
    """Get fixed deposit details."""
    return services.get_fixed_deposit(db, fd_id)


@router.post("/fixed-deposits/{fd_id}/accrue", response_model=schemas.FixedDepositInterestOut)
def accrue_fd_interest(
    fd_id: uuid.UUID,
    accrual_date: Optional[date] = Query(None),
    db: Session = Depends(get_db)
):
    """Calculate and record daily interest accrual on a fixed deposit."""
    return services.accrue_fixed_deposit_interest(db, fd_id, accrual_date=accrual_date)


@router.post("/fixed-deposits/{fd_id}/withdraw", response_model=schemas.DepositWithdrawalOut)
def withdraw_or_liquidate_fd(
    fd_id: uuid.UUID,
    payload: schemas.FixedDepositWithdrawRequest,
    db: Session = Depends(get_db)
):
    """Liquidate a fixed deposit at maturity or premature early withdrawal, crediting payout account."""
    return services.withdraw_or_liquidate_fd(db, fd_id, payload)


@router.post("/fixed-deposits/{fd_id}/rollover", response_model=schemas.FixedDepositOut)
def rollover_fixed_deposit(
    fd_id: uuid.UUID,
    payload: schemas.FixedDepositRolloverRequest,
    db: Session = Depends(get_db)
):
    """Roll over a matured fixed deposit into a new certificate term."""
    return services.rollover_fixed_deposit(db, fd_id, payload)


@router.get("/withdrawals", response_model=List[schemas.DepositWithdrawalOut])
def list_deposit_withdrawals(
    fixed_deposit_id: Optional[uuid.UUID] = Query(None),
    account_id: Optional[uuid.UUID] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db)
):
    """List deposit withdrawals & liquidations."""
    return services.list_deposit_withdrawals(
        db,
        fixed_deposit_id=fixed_deposit_id,
        account_id=account_id,
        skip=skip,
        limit=limit
    )

