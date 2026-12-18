"""
Mobile App Monitoring Module — SQLAlchemy Models
Tables:
  - mobile_channel_configs
  - mobile_devices
  - mobile_activity_logs
  - mobile_security_alerts
"""
import uuid
from datetime import datetime
from sqlalchemy import (
    Column,
    String,
    Boolean,
    Integer,
    Numeric,
    Text,
    DateTime,
    ForeignKey,
)
from sqlalchemy.dialects.postgresql import UUID
from app.database import Base


class MobileChannelConfig(Base):
    """Per-institution Mobile Banking App configuration, version control, limits & kill-switch."""
    __tablename__ = "mobile_channel_configs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, unique=True)

    # Maintenance & Availability
    maintenance_mode = Column(Boolean, nullable=False, default=False)
    maintenance_message = Column(Text, default="Mobile banking is temporarily undergoing scheduled maintenance. Please try again shortly.")

    # App Version Governance
    android_latest_version = Column(String(30), nullable=False, default="3.4.2")
    android_min_version = Column(String(30), nullable=False, default="3.2.0")
    ios_latest_version = Column(String(30), nullable=False, default="3.4.2")
    ios_min_version = Column(String(30), nullable=False, default="3.2.0")
    force_update_enabled = Column(Boolean, nullable=False, default=True)

    # Security & Session Policy
    max_pin_attempts = Column(Integer, nullable=False, default=3)
    session_timeout_minutes = Column(Integer, nullable=False, default=5)
    block_rooted_devices = Column(Boolean, nullable=False, default=True)
    require_biometric_above_limit = Column(Boolean, nullable=False, default=True)

    # Transaction Limits
    daily_transfer_limit = Column(Numeric(20, 4), nullable=False, default=2000000)
    per_transaction_limit = Column(Numeric(20, 4), nullable=False, default=500000)
    biometric_threshold_amount = Column(Numeric(20, 4), nullable=False, default=100000)
    currency_code = Column(String(10), nullable=False, default="RWF")

    # Feature Toggles
    enable_p2p_transfers = Column(Boolean, nullable=False, default=True)
    enable_momo_wallet = Column(Boolean, nullable=False, default=True)
    enable_qr_payments = Column(Boolean, nullable=False, default=True)
    enable_mobile_loans = Column(Boolean, nullable=False, default=True)
    enable_bill_payments = Column(Boolean, nullable=False, default=True)
    enable_biometric_login = Column(Boolean, nullable=False, default=True)

    updated_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class MobileDevice(Base):
    """Registered customer mobile devices accessing the CBS Mobile App."""
    __tablename__ = "mobile_devices"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=True)

    client_name = Column(String(150))
    client_number = Column(String(50))
    phone_number = Column(String(40))

    device_fingerprint = Column(String(120), nullable=False)
    device_name = Column(String(150), nullable=False)
    device_model = Column(String(120), nullable=False)
    os_platform = Column(String(30), nullable=False, default="ANDROID")  # ANDROID | IOS | HARMONYOS
    os_version = Column(String(40), nullable=False, default="14.0")
    app_version = Column(String(30), nullable=False, default="3.4.2")

    biometric_enabled = Column(Boolean, nullable=False, default=True)
    is_trusted = Column(Boolean, nullable=False, default=True)
    is_rooted_or_jailbroken = Column(Boolean, nullable=False, default=False)
    failed_pin_attempts = Column(Integer, nullable=False, default=0)
    session_active = Column(Boolean, nullable=False, default=False)

    status_code = Column(String(40), nullable=False, default="ACTIVE")  # ACTIVE | LOCKED | SUSPENDED | PENDING_VERIFICATION
    last_ip = Column(String(60))
    last_location = Column(String(150))
    network_carrier = Column(String(80))
    last_active_at = Column(DateTime, default=datetime.utcnow)
    registered_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class MobileActivityLog(Base):
    """Real-time mobile app API & transaction telemetry log."""
    __tablename__ = "mobile_activity_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)
    device_id = Column(UUID(as_uuid=True), ForeignKey("mobile_devices.id", ondelete="SET NULL"), nullable=True)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="SET NULL"), nullable=True)
    account_id = Column(UUID(as_uuid=True), ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)

    client_name = Column(String(150))
    account_number = Column(String(60))
    device_model = Column(String(120))
    os_platform = Column(String(30))
    app_version = Column(String(30))

    activity_type = Column(String(60), nullable=False)  # LOGIN, BALANCE_INQUIRY, P2P_TRANSFER, MOMO_PUSH, MOMO_PULL, QR_PAYMENT, BILL_PAYMENT, LOAN_REQUEST, MINI_STATEMENT
    endpoint = Column(String(200), nullable=False)
    http_method = Column(String(16), nullable=False, default="POST")
    http_status = Column(Integer, nullable=False, default=200)
    latency_ms = Column(Integer, nullable=False, default=85)

    amount = Column(Numeric(20, 4), nullable=True)
    fee_amount = Column(Numeric(20, 4), nullable=True, default=0)
    currency_code = Column(String(10), default="RWF")
    direction = Column(String(20), default="DEBIT")  # DEBIT | CREDIT
    beneficiary_name = Column(String(150))
    beneficiary_account = Column(String(100))
    narration = Column(String(255))
    status_code = Column(String(40), nullable=False, default="COMPLETED")  # COMPLETED | PENDING | PROCESSING | FAILED | REVERSED | SUCCESS
    reference_number = Column(String(100))
    ip_address = Column(String(60))
    geo_location = Column(String(150))
    risk_score = Column(Integer, nullable=False, default=10)  # 0 - 100
    error_message = Column(Text)

    created_at = Column(DateTime, default=datetime.utcnow)


class MobileSecurityAlert(Base):
    """Security, fraud, and device integrity alerts from the Mobile Banking channel."""
    __tablename__ = "mobile_security_alerts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)
    device_id = Column(UUID(as_uuid=True), ForeignKey("mobile_devices.id", ondelete="SET NULL"), nullable=True)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="SET NULL"), nullable=True)

    client_name = Column(String(150))
    device_model = Column(String(120))
    alert_type = Column(String(60), nullable=False)  # ROOT_JAILBREAK_DETECTED, SIM_SWAP_DETECTED, MULTIPLE_PIN_FAILURES, VELOCITY_LIMIT_EXCEEDED, IMPOSSIBLE_TRAVEL, UNTRUSTED_DEVICE
    severity = Column(String(30), nullable=False, default="HIGH")  # CRITICAL | HIGH | MEDIUM | LOW
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=False)
    ip_address = Column(String(60))
    geo_location = Column(String(150))

    status_code = Column(String(40), nullable=False, default="OPEN")  # OPEN | INVESTIGATING | RESOLVED | DEVICE_BLOCKED
    resolved_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    resolved_at = Column(DateTime, nullable=True)
    resolution_notes = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow)
