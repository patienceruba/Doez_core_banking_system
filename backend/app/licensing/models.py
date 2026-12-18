import uuid
from datetime import datetime
from sqlalchemy import Column, String, DateTime, Boolean, Integer, ForeignKey, Text
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from app.config.database import Base


class SystemLicense(Base):
    __tablename__ = "system_licenses"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False, index=True)
    license_key = Column(String(500), nullable=False, index=True)
    serial_number = Column(String(100), nullable=False, index=True)

    # Metadata & Issuer
    issued_to = Column(String(255), nullable=False)
    issuer = Column(String(255), nullable=False, default="Doez Technologies Ltd - Core Banking Licensing Authority")
    license_type = Column(String(50), nullable=False, default="ENTERPRISE")  # TRIAL, STANDARD, ENTERPRISE, PERPETUAL
    tier = Column(String(50), nullable=False, default="TIER_1")              # TIER_1, TIER_2, TIER_3
    environment = Column(String(50), nullable=False, default="PRODUCTION")   # PRODUCTION, UAT, PILOT, DEVELOPMENT

    # Validity
    valid_from = Column(DateTime, nullable=False, default=datetime.utcnow)
    valid_until = Column(DateTime, nullable=True)  # None = Perpetual
    grace_period_days = Column(Integer, nullable=False, default=14)

    # Capacity & Quota Limits (None / 0 = Unlimited)
    max_branches = Column(Integer, nullable=True)
    max_users = Column(Integer, nullable=True)
    max_accounts = Column(Integer, nullable=True)
    max_clients = Column(Integer, nullable=True)

    # Entitled CBS Modules (List of strings)
    enabled_modules = Column(JSONB, nullable=False, default=list)

    # Hardware Lock (Optional Server UUID/MAC fingerprint)
    hardware_fingerprint = Column(String(255), nullable=True)

    # Cryptographic Signature & Raw Token Payload
    signature = Column(Text, nullable=False)
    raw_license_payload = Column(JSONB, nullable=False)

    # Status
    status_code = Column(String(50), nullable=False, default="ACTIVE")  # ACTIVE, EXPIRED, REVOKED, SUSPENDED
    is_active = Column(Boolean, nullable=False, default=True)
    activated_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    activated_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    institution = relationship("Institution", backref="licenses")
