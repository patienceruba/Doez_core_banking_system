import uuid
from datetime import datetime
from sqlalchemy import Column, String, SmallInteger, Boolean, DateTime, Numeric, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base

class Currency(Base):
    __tablename__ = "currencies"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String(5), unique=True, nullable=False, index=True)
    name = Column(String(100), nullable=False)
    symbol = Column(String(30), nullable=True)
    decimal_places = Column(SmallInteger, nullable=False, default=2)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    denominations = relationship("CurrencyDenomination", back_populates="currency", cascade="all, delete-orphan")
    base_rates = relationship("CurrencyRate", foreign_keys="CurrencyRate.base_currency_code", back_populates="base_currency")
    target_rates = relationship("CurrencyRate", foreign_keys="CurrencyRate.target_currency_code", back_populates="target_currency")


class CurrencyDenomination(Base):
    __tablename__ = "currency_denominations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    currency_code = Column(String(5), ForeignKey("currencies.code", ondelete="CASCADE"), nullable=False, index=True)
    denomination_value = Column(Numeric(18, 2), nullable=False)
    type_code = Column(String(50), nullable=False)  # NOTES, COINS
    type_domain = Column(String(50), nullable=False, default="DENOMINATION_TYPE")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    currency = relationship("Currency", back_populates="denominations")


class CurrencyRate(Base):
    __tablename__ = "currency_rates"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    base_currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False, index=True)
    target_currency_code = Column(String(5), ForeignKey("currencies.code"), nullable=False, index=True)
    rate = Column(Numeric(20, 8), nullable=False)
    effective_date = Column(DateTime, default=datetime.utcnow, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    base_currency = relationship("Currency", foreign_keys=[base_currency_code], back_populates="base_rates")
    target_currency = relationship("Currency", foreign_keys=[target_currency_code], back_populates="target_rates")
    history = relationship("ExchangeRateHistory", back_populates="currency_rate", cascade="all, delete-orphan")


class ExchangeRateHistory(Base):
    __tablename__ = "exchange_rate_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    currency_rate_id = Column(UUID(as_uuid=True), ForeignKey("currency_rates.id", ondelete="CASCADE"), nullable=False, index=True)
    rate = Column(Numeric(20, 8), nullable=False)
    recorded_at = Column(DateTime, default=datetime.utcnow, index=True)

    currency_rate = relationship("CurrencyRate", back_populates="history")
