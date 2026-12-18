from uuid import UUID
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from app.auth.core import get_current_active_user
from sqlalchemy.orm import Session
from app.database import get_db
from app.currencies.schemas import (
    CurrencyResponse, CurrencyCreate, CurrencyUpdate,
    CurrencyDenominationResponse, CurrencyDenominationCreate,
    CurrencyRateResponse, CurrencyRateCreate,
    ExchangeRateHistoryResponse,
    CurrencyConvertRequest, CurrencyConvertResponse
)
from app.currencies.services import CurrencyService

router = APIRouter(prefix="/currencies", tags=["Currencies Module"], dependencies=[Depends(get_current_active_user)])

# --- Exchange Rates & Conversions (Registered before /{code} to prevent route collisions) ---
@router.post("/sync-live-rates", summary="Sync real-time exchange rates from ExchangeRate-API")
def sync_live_exchange_rates(
    base_code: str = Query("USD", description="Base currency code for rate sync"),
    db: Session = Depends(get_db)
):
    return CurrencyService.sync_live_rates(db, base_code=base_code)


@router.get("/live-rates", summary="Fetch real-time rates directly from ExchangeRate-API")
def get_live_rates(
    base_code: str = Query("USD", description="Base currency code"),
):
    return CurrencyService.fetch_live_rates_from_api(base_code=base_code)


@router.get("/rates/{base_code}/{target_code}", response_model=CurrencyRateResponse, summary="Get latest exchange rate")
def get_exchange_rate(base_code: str, target_code: str, db: Session = Depends(get_db)):
    return CurrencyService.get_latest_rate(db, base_code, target_code)


@router.post("/rates", response_model=CurrencyRateResponse, summary="Set exchange rate for a currency pair")
def set_exchange_rate(rate_in: CurrencyRateCreate, db: Session = Depends(get_db)):
    return CurrencyService.set_currency_rate(db, rate_in)


@router.get("/rates/{rate_id}/history", response_model=List[ExchangeRateHistoryResponse], summary="Get rate audit history")
def get_rate_history(rate_id: UUID, db: Session = Depends(get_db)):
    return CurrencyService.get_rate_history(db, rate_id)


@router.post("/convert", response_model=CurrencyConvertResponse, summary="Convert amount between currencies")
def convert_currency(req: CurrencyConvertRequest, db: Session = Depends(get_db)):
    return CurrencyService.convert_currency(db, req)


# --- Denominations ---
@router.post("/denominations", response_model=CurrencyDenominationResponse, status_code=status.HTTP_201_CREATED, summary="Create currency denomination")
def create_denomination(denom_in: CurrencyDenominationCreate, db: Session = Depends(get_db)):
    return CurrencyService.create_denomination(db, denom_in)


@router.delete("/denominations/{denomination_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete currency denomination")
def delete_denomination(denomination_id: UUID, db: Session = Depends(get_db)):
    CurrencyService.delete_denomination(db, denomination_id)


# --- Currencies ---
@router.get("", response_model=List[CurrencyResponse], summary="List all currencies")
def list_currencies(
    skip: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=1000),
    is_active: Optional[bool] = None,
    db: Session = Depends(get_db)
):
    return CurrencyService.get_currencies(db, skip=skip, limit=limit, is_active=is_active)


@router.post("", response_model=CurrencyResponse, status_code=status.HTTP_201_CREATED, summary="Create a new currency")
def create_currency(currency_in: CurrencyCreate, db: Session = Depends(get_db)):
    return CurrencyService.create_currency(db, currency_in)


@router.get("/{code}/denominations", response_model=List[CurrencyDenominationResponse], summary="Get denominations for a currency")
def get_denominations(code: str, db: Session = Depends(get_db)):
    return CurrencyService.get_denominations(db, code)


@router.get("/{code}", response_model=CurrencyResponse, summary="Get currency by ISO code")
def get_currency(code: str, db: Session = Depends(get_db)):
    return CurrencyService.get_currency_by_code(db, code)


@router.patch("/{code}", response_model=CurrencyResponse, summary="Update currency details")
def update_currency(code: str, currency_in: CurrencyUpdate, db: Session = Depends(get_db)):
    return CurrencyService.update_currency(db, code, currency_in)
