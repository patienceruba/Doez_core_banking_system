"""
Integration Module — SQLAlchemy Models
Tables: integration_providers, integrations, integration_credentials,
        integration_logs, integration_transactions,
        webhooks, api_clients, api_logs
"""
import uuid
from datetime import datetime
from sqlalchemy import (
    Column, String, Boolean, Integer, BigInteger,
    Text, DateTime, ForeignKey, JSON, CheckConstraint, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class IntegrationProvider(Base):
    """Catalogue of external systems (MNO, PSP, Credit Bureau, Regulator…)."""
    __tablename__ = "integration_providers"

    id               = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id   = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=True)

    code             = Column(String(30), nullable=False)
    name             = Column(String(150), nullable=False)
    description      = Column(Text)

    provider_type_code   = Column(String(50), nullable=False)
    # provider_type_domain is generated in DB

    base_url         = Column(String(500))
    docs_url         = Column(String(500))
    contact_email    = Column(String(100))
    contact_phone    = Column(String(30))
    country_code     = Column(String(5))

    is_active        = Column(Boolean, nullable=False, default=True)
    created_by       = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at       = Column(DateTime, default=datetime.utcnow)
    updated_at       = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    integrations     = relationship("Integration", back_populates="provider")


class Integration(Base):
    """A configured connection between institution and a provider."""
    __tablename__ = "integrations"

    id                     = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id         = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)
    provider_id            = Column(UUID(as_uuid=True), ForeignKey("integration_providers.id", ondelete="RESTRICT"), nullable=False)

    code                   = Column(String(50), nullable=False)
    name                   = Column(String(150), nullable=False)
    description            = Column(Text)

    direction              = Column(String(20), nullable=False, default="OUTBOUND")
    base_url               = Column(String(500))
    timeout_seconds        = Column(Integer, nullable=False, default=30)
    retry_max_attempts     = Column(Integer, nullable=False, default=3)
    retry_backoff_seconds  = Column(Integer, nullable=False, default=60)
    rate_limit_per_minute  = Column(Integer)

    status_code            = Column(String(50), nullable=False, default="INACTIVE")
    # status_domain is generated

    last_health_check_at   = Column(DateTime)
    last_health_ok         = Column(Boolean)
    last_error_message     = Column(Text)

    config                 = Column(JSON)
    is_active              = Column(Boolean, nullable=False, default=True)

    created_by             = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at             = Column(DateTime, default=datetime.utcnow)
    updated_at             = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_integration_code"),
        CheckConstraint("direction IN ('INBOUND','OUTBOUND','BIDIRECTIONAL')", name="chk_integration_direction"),
        CheckConstraint("timeout_seconds > 0", name="chk_integration_timeout"),
        CheckConstraint("retry_max_attempts >= 0", name="chk_integration_retry_attempts"),
        CheckConstraint("retry_backoff_seconds >= 0", name="chk_integration_retry_backoff"),
    )

    # Relationships
    provider        = relationship("IntegrationProvider", back_populates="integrations")
    credentials     = relationship("IntegrationCredential", back_populates="integration", cascade="all, delete-orphan")
    logs            = relationship("IntegrationLog", back_populates="integration", cascade="all, delete-orphan")
    transactions    = relationship("IntegrationTransaction", back_populates="integration", cascade="all, delete-orphan")
    webhooks        = relationship("Webhook", back_populates="integration")


class IntegrationCredential(Base):
    """Encrypted key/value credentials per integration (API keys, secrets, OAuth)."""
    __tablename__ = "integration_credentials"

    id                     = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    integration_id         = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="CASCADE"), nullable=False)

    credential_key         = Column(String(100), nullable=False)
    credential_value       = Column(Text, nullable=False)   # encrypted by app layer
    credential_type_code   = Column(String(50), nullable=False, default="API_KEY")
    # credential_type_domain is generated

    is_encrypted           = Column(Boolean, nullable=False, default=True)

    valid_from             = Column(DateTime)
    expires_at             = Column(DateTime)
    last_rotated_at        = Column(DateTime)
    rotated_by             = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    is_active              = Column(Boolean, nullable=False, default=True)
    created_at             = Column(DateTime, default=datetime.utcnow)
    updated_at             = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("integration_id", "credential_key", name="uq_integration_credential"),
        CheckConstraint(
            "expires_at IS NULL OR valid_from IS NULL OR expires_at >= valid_from",
            name="chk_integration_credential_dates",
        ),
    )

    # Relationships
    integration    = relationship("Integration", back_populates="credentials")


class IntegrationLog(Base):
    """Append-only log of every request/response to/from an external system."""
    __tablename__ = "integration_logs"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    integration_id      = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="CASCADE"), nullable=False)

    correlation_id      = Column(String(100))
    request_id          = Column(String(100))

    method_code         = Column(String(50))
    # method_domain is generated
    endpoint            = Column(String(500))

    request_payload     = Column(JSON)
    response_payload    = Column(JSON)

    http_status_code    = Column(Integer)
    duration_ms         = Column(Integer)

    status_code         = Column(String(50), nullable=False, default="SUCCESS")
    # status_domain is generated

    error_code          = Column(String(50))
    error_message       = Column(Text)

    attempt_number      = Column(Integer, nullable=False, default=1)
    is_retry            = Column(Boolean, nullable=False, default=False)

    entity_type         = Column(String(50))
    entity_id           = Column(UUID(as_uuid=True))
    transaction_id      = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)

    logged_at           = Column(DateTime, nullable=False, default=datetime.utcnow)

    __table_args__ = (
        CheckConstraint(
            "http_status_code IS NULL OR http_status_code BETWEEN 100 AND 599",
            name="chk_ilog_http_status",
        ),
        CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="chk_ilog_duration"),
        CheckConstraint("attempt_number > 0", name="chk_ilog_attempt"),
    )

    # Relationships
    integration         = relationship("Integration", back_populates="logs")


class Webhook(Base):
    """Outbound webhooks — CBS pushes events to registered URLs."""
    __tablename__ = "webhooks"

    id                    = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id        = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)
    integration_id        = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="CASCADE"), nullable=True)

    code                  = Column(String(50), nullable=False)
    name                  = Column(String(150), nullable=False)
    description           = Column(Text)

    url                   = Column(String(500), nullable=False)
    method_code           = Column(String(50), nullable=False, default="POST")
    # method_domain is generated

    event_type_code       = Column(String(50), nullable=False)
    # event_type_domain is generated
    events                = Column(JSON, nullable=False, default=list)

    secret                = Column(String(255))    # HMAC signing key
    custom_headers        = Column(JSON)

    max_attempts          = Column(Integer, nullable=False, default=5)
    timeout_seconds       = Column(Integer, nullable=False, default=15)
    rate_limit_per_minute = Column(Integer)

    status_code           = Column(String(50), nullable=False, default="ACTIVE")
    # status_domain is generated

    last_triggered_at     = Column(DateTime)
    last_success_at       = Column(DateTime)
    last_failure_at       = Column(DateTime)
    consecutive_failures  = Column(Integer, nullable=False, default=0)
    auto_disable_after    = Column(Integer, nullable=False, default=20)

    created_by            = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at            = Column(DateTime, default=datetime.utcnow)
    updated_at            = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_webhook_code"),
        CheckConstraint("max_attempts > 0", name="chk_webhook_max_attempts"),
        CheckConstraint("timeout_seconds > 0", name="chk_webhook_timeout"),
        CheckConstraint("consecutive_failures >= 0", name="chk_webhook_consec_failures"),
        CheckConstraint("auto_disable_after >= 0", name="chk_webhook_auto_disable"),
    )

    # Relationships
    integration           = relationship("Integration", back_populates="webhooks")


class IntegrationTransaction(Base):
    """Maps a CBS transaction to its external system reference for reconciliation."""
    __tablename__ = "integration_transactions"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    integration_id      = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="CASCADE"), nullable=False)

    transaction_id      = Column(UUID(as_uuid=True), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)
    external_reference  = Column(String(150))

    direction           = Column(String(20), nullable=False, default="OUTBOUND")
    payload             = Column(JSON)

    status_code         = Column(String(50), nullable=False, default="PENDING")
    # status_domain is generated

    error_message       = Column(Text)
    attempt_count       = Column(Integer, nullable=False, default=0)
    last_attempt_at     = Column(DateTime)
    completed_at        = Column(DateTime)

    created_at          = Column(DateTime, default=datetime.utcnow)
    updated_at          = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("integration_id", "external_reference", name="uq_integration_transaction_ref"),
        CheckConstraint("direction IN ('INBOUND','OUTBOUND')", name="chk_itxn_direction"),
        CheckConstraint("attempt_count >= 0", name="chk_itxn_attempt_count"),
    )

    # Relationships
    integration         = relationship("Integration", back_populates="transactions")


class ApiClient(Base):
    """External consumers of the CBS API (partner apps, regulator, reporting tools)."""
    __tablename__ = "api_clients"

    id                    = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id        = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)

    code                  = Column(String(50), nullable=False)
    name                  = Column(String(150), nullable=False)
    description           = Column(Text)

    api_key               = Column(String(100), nullable=False, unique=True)
    api_secret_hash       = Column(Text, nullable=False)

    scopes                = Column(JSON, nullable=False, default=list)
    allowed_ips           = Column(JSON)

    rate_limit_per_minute = Column(Integer)

    status_code           = Column(String(50), nullable=False, default="ACTIVE")
    # status_domain is generated

    last_used_at          = Column(DateTime)
    last_used_ip          = Column(String(45))
    expires_at            = Column(DateTime)
    callback_url          = Column(String(500))

    is_active             = Column(Boolean, nullable=False, default=True)
    created_by            = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at            = Column(DateTime, default=datetime.utcnow)
    updated_at            = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("institution_id", "code", name="uq_api_client_code"),
    )

    # Relationships
    api_logs              = relationship("ApiLog", back_populates="api_client", cascade="all, delete-orphan")


class ApiLog(Base):
    """Append-only inbound API request log for every call to the CBS."""
    __tablename__ = "api_logs"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    api_client_id       = Column(UUID(as_uuid=True), ForeignKey("api_clients.id", ondelete="CASCADE"), nullable=False)

    request_id          = Column(String(100))
    correlation_id      = Column(String(100))

    method_code         = Column(String(50))
    # method_domain is generated
    endpoint            = Column(String(500), nullable=False)
    query_string        = Column(Text)

    ip_address          = Column(String(45))
    user_agent          = Column(String(500))

    status_code         = Column(Integer, nullable=False)
    response_size_bytes = Column(BigInteger)

    requested_at        = Column(DateTime, nullable=False, default=datetime.utcnow)
    response_at         = Column(DateTime)
    duration_ms         = Column(Integer)

    status_log_code     = Column(String(50), nullable=False, default="SUCCESS")
    # status_log_domain is generated

    error_code          = Column(String(50))
    error_message       = Column(Text)

    request_payload     = Column(JSON)
    response_payload    = Column(JSON)

    __table_args__ = (
        CheckConstraint("status_code BETWEEN 100 AND 599", name="chk_api_log_status"),
        CheckConstraint("response_size_bytes IS NULL OR response_size_bytes >= 0", name="chk_api_log_resp_size"),
        CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="chk_api_log_duration"),
    )

    # Relationships
    api_client          = relationship("ApiClient", back_populates="api_logs")
