"""
Notifications Module — SQLAlchemy Models
Tables: notification_channels, notification_templates,
        notifications, notification_logs
"""
import uuid
from datetime import datetime
from decimal import Decimal
from sqlalchemy import (
    Column, String, Boolean, Integer, Text,
    DateTime, ForeignKey, JSON, Numeric, CheckConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class NotificationChannel(Base):
    __tablename__ = "notification_channels"

    id                   = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    channel_code         = Column(String(50), nullable=False)
    # channel_domain is generated in DB

    code                 = Column(String(30), nullable=False, unique=True)
    name                 = Column(String(100), nullable=False)
    description          = Column(Text)

    is_instant           = Column(Boolean, nullable=False, default=True)
    supports_attachments = Column(Boolean, nullable=False, default=False)
    supports_html        = Column(Boolean, nullable=False, default=False)
    max_length           = Column(Integer)

    provider             = Column(String(100))
    provider_config      = Column(JSON)

    is_active            = Column(Boolean, nullable=False, default=True)
    created_at           = Column(DateTime, default=datetime.utcnow)
    updated_at           = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("max_length IS NULL OR max_length > 0", name="chk_channel_max_length"),
    )

    # Relationships
    templates            = relationship("NotificationTemplate", back_populates="channel")
    notifications        = relationship("Notification", back_populates="channel")


class NotificationTemplate(Base):
    __tablename__ = "notification_templates"

    id               = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id   = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=True)

    code             = Column(String(50), nullable=False)
    name             = Column(String(150), nullable=False)
    description      = Column(Text)

    channel_id       = Column(UUID(as_uuid=True), ForeignKey("notification_channels.id", ondelete="RESTRICT"), nullable=False)

    category_code    = Column(String(50), nullable=False, default="TRANSACTIONAL")
    # category_domain is generated

    language_code    = Column(String(50), nullable=False, default="EN")
    # language_domain is generated

    subject_template = Column(String(255))
    body_template    = Column(Text, nullable=False)

    priority_code    = Column(String(50), nullable=False, default="NORMAL")
    # priority_domain is generated

    variables        = Column(JSON)   # list of expected placeholder names
    is_active        = Column(Boolean, nullable=False, default=True)
    version          = Column(Integer, nullable=False, default=1)

    created_by       = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at       = Column(DateTime, default=datetime.utcnow)
    updated_at       = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("version > 0", name="chk_notif_template_version"),
    )

    # Relationships
    channel          = relationship("NotificationChannel", back_populates="templates")
    notifications    = relationship("Notification", back_populates="template")


class Notification(Base):
    __tablename__ = "notifications"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    institution_id      = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="RESTRICT"), nullable=False)
    template_id         = Column(UUID(as_uuid=True), ForeignKey("notification_templates.id", ondelete="SET NULL"), nullable=True)
    channel_id          = Column(UUID(as_uuid=True), ForeignKey("notification_channels.id", ondelete="RESTRICT"), nullable=False)

    recipient_type_code = Column(String(50), nullable=False, default="USER")
    # recipient_type_domain is generated

    user_id             = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    department_id       = Column(UUID(as_uuid=True), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    client_id           = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="SET NULL"), nullable=True)

    destination         = Column(String(255), nullable=False)   # email/phone/device token/URL

    subject             = Column(String(255))
    body                = Column(Text, nullable=False)
    variables           = Column(JSON)

    entity_type         = Column(String(50))    # optional back-reference (e.g. "transaction")
    entity_id           = Column(UUID(as_uuid=True))

    activity_type       = Column(String(100))   # e.g. "VAULT_APPROVAL", "LOAN_DECISION", "KYC_VERIFICATION", "EOD_BATCH"
    required_permission = Column(String(150))   # required permission code or prefix
    action_url          = Column(String(255))   # link to relevant CBS screen e.g. "/loans", "/teller", "/eod"

    category_code       = Column(String(50), nullable=False, default="TRANSACTIONAL")
    priority_code       = Column(String(50), nullable=False, default="NORMAL")
    status_code         = Column(String(50), nullable=False, default="QUEUED")

    scheduled_for       = Column(DateTime)
    expires_at          = Column(DateTime)

    attempt_count       = Column(Integer, nullable=False, default=0)
    max_attempts        = Column(Integer, nullable=False, default=3)
    last_attempt_at     = Column(DateTime)
    next_attempt_at     = Column(DateTime)
    sent_at             = Column(DateTime)
    delivered_at        = Column(DateTime)
    read_at             = Column(DateTime)
    failed_at           = Column(DateTime)
    failure_reason      = Column(Text)
    provider_reference  = Column(String(100))

    created_by          = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at          = Column(DateTime, default=datetime.utcnow)
    updated_at          = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("attempt_count >= 0", name="chk_notif_attempt_count"),
        CheckConstraint("max_attempts > 0", name="chk_notif_max_attempts"),
    )

    # Relationships
    template            = relationship("NotificationTemplate", back_populates="notifications")
    channel             = relationship("NotificationChannel", back_populates="notifications")
    logs                = relationship("NotificationLog", back_populates="notification", cascade="all, delete-orphan")


class NotificationLog(Base):
    __tablename__ = "notification_logs"

    id                 = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    notification_id    = Column(UUID(as_uuid=True), ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False)
    channel_id         = Column(UUID(as_uuid=True), ForeignKey("notification_channels.id", ondelete="SET NULL"), nullable=True)

    attempt_number     = Column(Integer, nullable=False)
    status_code        = Column(String(50), nullable=False)
    # status_domain is generated

    provider           = Column(String(100))
    provider_reference = Column(String(100))
    request_payload    = Column(JSON)
    response_payload   = Column(JSON)

    error_code         = Column(String(50))
    error_message      = Column(Text)

    attempted_at       = Column(DateTime, nullable=False, default=datetime.utcnow)
    completed_at       = Column(DateTime)
    duration_ms        = Column(Integer)

    cost_amount        = Column(Numeric(20, 4))
    cost_currency      = Column(String(5), ForeignKey("currencies.code", ondelete="RESTRICT"), nullable=True)

    created_at         = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("attempt_number > 0", name="chk_notif_log_attempt_number"),
        CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="chk_notif_log_duration"),
        CheckConstraint("cost_amount IS NULL OR cost_amount >= 0", name="chk_notif_log_cost"),
    )

    # Relationships
    notification       = relationship("Notification", back_populates="logs")
