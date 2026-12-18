import uuid
from datetime import datetime
from sqlalchemy import Column, String, Numeric, Boolean, DateTime, Text, Integer
from sqlalchemy.dialects.postgresql import UUID
from .database import Base


class MoMoTransaction(Base):
    __tablename__ = "momo_transactions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reference_id = Column(UUID(as_uuid=True), unique=True, nullable=False, index=True)
    external_id = Column(String(100), nullable=True, index=True)
    financial_transaction_id = Column(String(100), nullable=True, index=True)
    
    # "PUSH" = RequestToPay (Deposit from user phone to CBS/Service)
    # "PULL" = Transfer/Disbursement (Withdrawal from CBS/Service to user phone)
    direction = Column(String(20), nullable=False, index=True)
    
    amount = Column(Numeric(18, 2), nullable=False)
    currency = Column(String(10), default="RWF", nullable=False)
    phone_number = Column(String(50), nullable=False, index=True)
    
    # CBS Integration metadata
    cbs_account_number = Column(String(50), nullable=True, index=True)
    cbs_synced = Column(Boolean, default=False)
    cbs_transaction_id = Column(String(100), nullable=True)
    sync_status = Column(String(50), default="SYNCED", nullable=True, index=True)  # SYNCED, QUEUED_FOR_CBS, RETRYING, FAILED
    sync_attempts = Column(Integer, default=0, nullable=False)
    last_sync_attempt_at = Column(DateTime, nullable=True)
    
    payer_message = Column(String(255), nullable=True)
    payee_note = Column(String(255), nullable=True)
    
    # Status: PENDING | SUCCESSFUL | FAILED | REJECTED | TIMEOUT
    status = Column(String(50), default="PENDING", nullable=False, index=True)
    failure_reason = Column(Text, nullable=True)
    
    raw_request = Column(Text, nullable=True)
    raw_response = Column(Text, nullable=True)
    
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class MoMoWallet(Base):
    __tablename__ = "momo_wallets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    phone_number = Column(String(50), unique=True, nullable=False, index=True)
    holder_name = Column(String(150), nullable=False)
    cbs_account_number = Column(String(50), nullable=True, index=True)
    balance = Column(Numeric(18, 2), default=0.00, nullable=False)
    currency = Column(String(10), default="RWF", nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class MoMoAuditLog(Base):
    __tablename__ = "momo_audit_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    action = Column(String(100), nullable=False)
    direction = Column(String(20), nullable=True)
    reference_id = Column(String(100), nullable=True)
    status_code = Column(Integer, nullable=True)
    detail = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class MoMoClientCredential(Base):
    __tablename__ = "momo_client_credentials"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    phone_number = Column(String(50), unique=True, nullable=False, index=True)
    cbs_client_id = Column(String(100), nullable=False)
    pin_hash = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    failed_attempts = Column(Integer, default=0, nullable=False)
    last_login_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class MoMoClientOtp(Base):
    __tablename__ = "momo_client_otps"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    identifier = Column(String(100), nullable=False, index=True)
    email = Column(String(150), nullable=False)
    otp_code = Column(String(10), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    is_used = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

