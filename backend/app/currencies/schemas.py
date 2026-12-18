from uuid import UUID
from datetime import datetime
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel, Field, ConfigDict

# --- Currency Schemas ---
class CurrencyBase(BaseModel):
    code: str = Field(..., max_length=5, description="ISO 4217 Currency Code (e.g. RWF, USD)")
    name: str = Field(..., max_length=100, description="Currency Name (e.g. Rwandan Franc)")
    symbol: Optional[str] = Field(None, max_length=30, description="Currency Symbol (e.g. FRw, $, Sh.So.)")
    decimal_places: int = Field(2, ge=0, le=4, description="Number of decimal places")
    is_active: bool = Field(True, description="Active status")

class CurrencyCreate(CurrencyBase):
    pass

class CurrencyUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=100)
    symbol: Optional[str] = Field(None, max_length=30)
    decimal_places: Optional[int] = Field(None, ge=0, le=4)
    is_active: Optional[bool] = None

class CurrencyResponse(CurrencyBase):
    id: UUID
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Currency Denomination Schemas ---
class CurrencyDenominationBase(BaseModel):
    currency_code: str = Field(..., max_length=5)
    denomination_value: Decimal = Field(..., gt=0, description="Nominal value of note or coin")
    type_code: str = Field(..., description="NOTES or COINS")

class CurrencyDenominationCreate(CurrencyDenominationBase):
    pass

class CurrencyDenominationResponse(CurrencyDenominationBase):
    id: UUID
    type_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Currency Rate Schemas ---
class CurrencyRateBase(BaseModel):
    base_currency_code: str = Field(..., max_length=5)
    target_currency_code: str = Field(..., max_length=5)
    rate: Decimal = Field(..., gt=0, description="Exchange rate from base to target")
    effective_date: Optional[datetime] = None

class CurrencyRateCreate(CurrencyRateBase):
    pass

class CurrencyRateUpdate(BaseModel):
    rate: Decimal = Field(..., gt=0)
    effective_date: Optional[datetime] = None

class CurrencyRateResponse(CurrencyRateBase):
    id: UUID
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Exchange Rate History Schemas ---
class ExchangeRateHistoryResponse(BaseModel):
    id: UUID
    currency_rate_id: UUID
    rate: Decimal
    recorded_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Conversion Helper Schema ---
class CurrencyConvertRequest(BaseModel):
    from_currency: str = Field(..., max_length=5)
    to_currency: str = Field(..., max_length=5)
    amount: Decimal = Field(..., gt=0)

class CurrencyConvertResponse(BaseModel):
    from_currency: str
    to_currency: str
    amount: Decimal
    rate: Decimal
    converted_amount: Decimal
    effective_date: datetime
