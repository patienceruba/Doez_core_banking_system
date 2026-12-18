"""
Security Module — SQLAlchemy Models
Tables: password_history, user_sessions, two_factor_auth,
        security_events, access_logs
"""
import uuid
from datetime import datetime
from sqlalchemy import (
    Column, String, Boolean, Integer, Text,
    DateTime, ForeignKey, JSON, CheckConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class PasswordHistory(Base):
    __tablename__ = "password_history"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id             = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)

    password_hash       = Column(Text, nullable=False)

    change_reason_code  = Column(String(50), nullable=False, default="USER_INITIATED")
    # change_reason_domain is generated column in DB; omit from ORM inserts

    changed_at          = Column(DateTime, nullable=False, default=datetime.utcnow)
    changed_by          = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    changed_from_ip     = Column(String(45))
    changed_from_agent  = Column(String(500))

    is_current          = Column(Boolean, nullable=False, default=True)
    created_at          = Column(DateTime, default=datetime.utcnow)

    # Relationships
    user                = relationship("User", foreign_keys=[user_id], backref="password_history")
    changed_by_user     = relationship("User", foreign_keys=[changed_by])


class UserSession(Base):
    __tablename__ = "user_sessions"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id             = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)

    session_token       = Column(String(255), nullable=False, unique=True)
    refresh_token       = Column(String(255), unique=True)

    ip_address          = Column(String(45))
    user_agent          = Column(String(500))
    device_type_code    = Column(String(50))
    device_fingerprint  = Column(String(100))

    institution_id      = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="SET NULL"), nullable=True)
    branch_id           = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True)

    created_at          = Column(DateTime, nullable=False, default=datetime.utcnow)
    last_activity_at    = Column(DateTime, nullable=False, default=datetime.utcnow)
    expires_at          = Column(DateTime, nullable=False)
    ended_at            = Column(DateTime)

    status_code         = Column(String(50), nullable=False, default="ACTIVE")
    # status_domain is generated column in DB

    end_reason          = Column(String(100))
    ended_by            = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    is_mfa_verified     = Column(Boolean, nullable=False, default=False)
    mfa_verified_at     = Column(DateTime)

    __table_args__ = (
        CheckConstraint("expires_at > created_at", name="chk_user_sessions_dates"),
    )

    # Relationships
    user                = relationship("User", foreign_keys=[user_id], backref="sessions")
    ended_by_user       = relationship("User", foreign_keys=[ended_by])
    security_events     = relationship("SecurityEvent", back_populates="session", cascade="all, delete-orphan")


class TwoFactorAuth(Base):
    __tablename__ = "two_factor_auth"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id         = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)

    method_code     = Column(String(50), nullable=False)
    # method_domain is generated

    status_code     = Column(String(50), nullable=False, default="PENDING")
    # status_domain is generated

    secret          = Column(Text)
    backup_codes    = Column(JSON)          # list of hashed backup codes
    destination     = Column(String(255))   # phone / email

    enrolled_at     = Column(DateTime)
    enabled_at      = Column(DateTime)
    disabled_at     = Column(DateTime)
    disabled_by     = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    disable_reason  = Column(Text)

    last_used_at    = Column(DateTime)
    use_count       = Column(Integer, nullable=False, default=0)

    is_primary      = Column(Boolean, nullable=False, default=False)
    is_active       = Column(Boolean, nullable=False, default=True)

    created_at      = Column(DateTime, default=datetime.utcnow)
    updated_at      = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("use_count >= 0", name="chk_two_factor_use_count"),
    )

    # Relationships
    user            = relationship("User", foreign_keys=[user_id], backref="two_factor_methods")
    disabled_by_user = relationship("User", foreign_keys=[disabled_by])


class SecurityEvent(Base):
    __tablename__ = "security_events"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    user_id             = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    username_attempted  = Column(String(50))

    event_type_code     = Column(String(50), nullable=False)
    # event_type_domain is generated

    severity_code       = Column(String(50), nullable=False, default="INFO")
    # severity_domain is generated

    ip_address          = Column(String(45))
    user_agent          = Column(String(500))
    session_id          = Column(UUID(as_uuid=True), ForeignKey("user_sessions.id", ondelete="SET NULL"), nullable=True)

    details             = Column(JSON)
    description         = Column(Text)
    country_code        = Column(String(5))
    city                = Column(String(100))

    occurred_at         = Column(DateTime, nullable=False, default=datetime.utcnow)

    # Relationships
    user                = relationship("User", backref="security_events")
    session             = relationship("UserSession", back_populates="security_events")


class AccessLog(Base):
    __tablename__ = "access_logs"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    user_id         = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    session_id      = Column(UUID(as_uuid=True), ForeignKey("user_sessions.id", ondelete="SET NULL"), nullable=True)

    method_code     = Column(String(50))
    # method_domain is generated

    endpoint        = Column(String(500))
    action_code     = Column(String(50), nullable=False)
    # action_domain is generated

    resource        = Column(String(100), nullable=False)
    resource_id     = Column(UUID(as_uuid=True))
    institution_id  = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="SET NULL"), nullable=True)

    is_successful   = Column(Boolean, nullable=False, default=True)
    http_status_code = Column(Integer)
    error_message   = Column(Text)

    ip_address      = Column(String(45))
    user_agent      = Column(String(500))

    accessed_at     = Column(DateTime, nullable=False, default=datetime.utcnow)
    duration_ms     = Column(Integer)

    old_value       = Column(JSON)
    new_value       = Column(JSON)

    __table_args__ = (
        CheckConstraint(
            "http_status_code IS NULL OR http_status_code BETWEEN 100 AND 599",
            name="chk_access_logs_http_status"
        ),
        CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="chk_access_logs_duration"),
    )

    # Relationships
    user            = relationship("User", backref="access_logs")


class OTPRecord(Base):
    __tablename__ = "otp_records"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id         = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    otp_code        = Column(String(10), nullable=False)
    purpose         = Column(String(50), nullable=False, default="LOGIN")
    destination     = Column(String(255), nullable=True)
    expires_at      = Column(DateTime, nullable=False, index=True)
    is_consumed     = Column(Boolean, nullable=False, default=False)
    consumed_at     = Column(DateTime, nullable=True)
    attempts_count  = Column(Integer, nullable=False, default=0)
    max_attempts    = Column(Integer, nullable=False, default=5)
    ip_address      = Column(String(45), nullable=True)
    user_agent      = Column(String(500), nullable=True)
    created_at      = Column(DateTime, default=datetime.utcnow)

    user            = relationship("User", backref="otp_records")
