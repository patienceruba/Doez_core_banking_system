"""
Reporting Module — SQLAlchemy Models
Tables: report_definitions, report_parameters, report_schedules, report_logs
"""
import uuid
from datetime import datetime
from sqlalchemy import (
    Column, String, Boolean, Integer, BigInteger,
    Text, DateTime, ForeignKey, JSON, Numeric, CheckConstraint, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class ReportDefinition(Base):
    """
    Catalogue of available reports — global (institution_id=NULL) or
    institution-specific. Holds the source query/proc reference.
    """
    __tablename__ = "report_definitions"

    id                   = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id       = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=True)

    code                 = Column(String(50), nullable=False)
    name                 = Column(String(200), nullable=False)
    description          = Column(Text)

    category_code        = Column(String(50), nullable=False)
    # category_domain generated

    default_format_code  = Column(String(50), nullable=False, default="PDF")
    # default_format_domain generated

    # Source: SQL, STORED_PROC, EXTERNAL_API
    source_type          = Column(String(50), nullable=False, default="SQL")
    source_reference     = Column(Text)          # raw SQL or procedure name

    # Access control
    required_permission  = Column(String(100))
    is_public            = Column(Boolean, nullable=False, default=False)

    is_active            = Column(Boolean, nullable=False, default=True)
    version              = Column(Integer, nullable=False, default=1)

    created_by           = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at           = Column(DateTime, default=datetime.utcnow)
    updated_at           = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("version > 0", name="chk_report_def_version"),
        CheckConstraint(
            "source_type IN ('SQL','STORED_PROC','EXTERNAL_API')",
            name="chk_report_def_source_type",
        ),
    )

    # Relationships
    parameters  = relationship("ReportParameter", back_populates="report_definition",
                               cascade="all, delete-orphan", order_by="ReportParameter.position")
    schedules   = relationship("ReportSchedule", back_populates="report_definition", cascade="all, delete-orphan")
    logs        = relationship("ReportLog", back_populates="report_definition")


class ReportParameter(Base):
    """
    Declares the input parameters a report accepts.
    Types: TEXT, INTEGER, DECIMAL, BOOLEAN, DATE, DATETIME, UUID,
           LOOKUP, SELECT, MULTI_SELECT
    """
    __tablename__ = "report_parameters"

    id                    = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_definition_id  = Column(UUID(as_uuid=True), ForeignKey("report_definitions.id", ondelete="CASCADE"), nullable=False)

    name                  = Column(String(100), nullable=False)  # machine name
    label                 = Column(String(200), nullable=False)  # human label
    description           = Column(Text)

    parameter_type_code   = Column(String(50), nullable=False)
    # parameter_type_domain generated

    position              = Column(Integer, nullable=False, default=1)

    is_required           = Column(Boolean, nullable=False, default=True)
    default_value         = Column(Text)

    validation_regex      = Column(String(500))
    min_value             = Column(Numeric(20, 4))
    max_value             = Column(Numeric(20, 4))
    lookup_domain         = Column(String(50))   # if type=LOOKUP, which domain?
    options               = Column(JSON)          # [{label,value}] for SELECT types

    created_at            = Column(DateTime, default=datetime.utcnow)
    updated_at            = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("report_definition_id", "name", name="uq_report_parameter_name"),
        UniqueConstraint("report_definition_id", "position", name="uq_report_parameter_pos"),
        CheckConstraint("position > 0", name="chk_report_param_position"),
        CheckConstraint(
            "max_value IS NULL OR min_value IS NULL OR max_value >= min_value",
            name="chk_report_param_range",
        ),
    )

    # Relationships
    report_definition     = relationship("ReportDefinition", back_populates="parameters")


class ReportSchedule(Base):
    """
    Cron-based scheduled execution of a report.
    Lifecycle: ACTIVE → PAUSED | COMPLETED | FAILED
    """
    __tablename__ = "report_schedules"

    id                     = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id         = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False)
    report_definition_id   = Column(UUID(as_uuid=True), ForeignKey("report_definitions.id", ondelete="CASCADE"), nullable=False)

    name                   = Column(String(150), nullable=False)
    description            = Column(Text)

    cron_expression        = Column(String(100), nullable=False)
    timezone               = Column(String(50), nullable=False, default="UTC")
    frequency_code         = Column(String(50), nullable=False, default="DAILY")
    # frequency_domain generated

    parameter_values       = Column(JSON)
    format_code            = Column(String(50), nullable=False, default="PDF")
    # format_domain generated

    recipients             = Column(JSON, nullable=False, default=list)
    delivery_channel_code  = Column(String(50), nullable=False, default="EMAIL")
    # delivery_channel_domain generated

    status_code            = Column(String(50), nullable=False, default="ACTIVE")
    # status_domain generated

    last_run_at            = Column(DateTime)
    next_run_at            = Column(DateTime)

    created_by             = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at             = Column(DateTime, default=datetime.utcnow)
    updated_at             = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    report_definition      = relationship("ReportDefinition", back_populates="schedules")
    logs                   = relationship("ReportLog", back_populates="schedule")


class ReportLog(Base):
    """
    Append-only execution log — one row per report run (manual or scheduled).
    Lifecycle: RUNNING → SUCCESS | FAILED | CANCELLED
    """
    __tablename__ = "report_logs"

    id                    = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id        = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="SET NULL"), nullable=True)
    report_definition_id  = Column(UUID(as_uuid=True), ForeignKey("report_definitions.id", ondelete="CASCADE"), nullable=False)
    report_schedule_id    = Column(UUID(as_uuid=True), ForeignKey("report_schedules.id", ondelete="SET NULL"), nullable=True)

    triggered_by          = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    triggered_at          = Column(DateTime, nullable=False, default=datetime.utcnow)

    parameter_values      = Column(JSON)
    format_code           = Column(String(50), nullable=False, default="JSON")

    status_code           = Column(String(50), nullable=False, default="RUNNING")
    # status_domain generated

    output_path           = Column(String(500))
    output_size_bytes     = Column(BigInteger)
    row_count             = Column(BigInteger)

    started_at            = Column(DateTime, nullable=False, default=datetime.utcnow)
    completed_at          = Column(DateTime)
    duration_ms           = Column(Integer)

    error_message         = Column(Text)

    delivered_at          = Column(DateTime)
    delivery_status       = Column(String(50))
    delivery_notes        = Column(Text)

    created_at            = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("output_size_bytes IS NULL OR output_size_bytes >= 0", name="chk_rlog_output_size"),
        CheckConstraint("row_count IS NULL OR row_count >= 0", name="chk_rlog_row_count"),
        CheckConstraint("duration_ms IS NULL OR duration_ms >= 0", name="chk_rlog_duration"),
        CheckConstraint(
            "status_code IN ('RUNNING','SUCCESS','FAILED','CANCELLED')",
            name="chk_rlog_status",
        ),
    )

    # Relationships
    report_definition     = relationship("ReportDefinition", back_populates="logs")
    schedule              = relationship("ReportSchedule", back_populates="logs")
    user                  = relationship("app.institution.models.User", foreign_keys=[triggered_by], lazy="joined")
    institution           = relationship("app.institution.models.Institution", foreign_keys=[institution_id], lazy="joined")
