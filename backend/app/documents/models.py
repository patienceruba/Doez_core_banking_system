"""
Documents Module — SQLAlchemy Models
Tables: document_types, documents, document_versions, document_links
"""
import uuid
from datetime import datetime
from sqlalchemy import (
    Column, String, Boolean, Integer, BigInteger,
    Text, DateTime, ForeignKey, CheckConstraint, UniqueConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class DocumentType(Base):
    """
    Registry of supported document types (NATIONAL_ID, PASSPORT,
    UTILITY_BILL, BANK_STATEMENT, LOAN_AGREEMENT, etc.)
    """
    __tablename__ = "document_types"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    code            = Column(String(50), nullable=False, unique=True)
    name            = Column(String(150), nullable=False)
    description     = Column(Text)

    # Lookup domain classification (e.g. DOCUMENT_TYPE)
    category_code   = Column(String(50))        # e.g. KYC, LOAN, COLLATERAL
    # category_domain is generated in DB

    # Constraints / behaviour
    requires_expiry = Column(Boolean, nullable=False, default=False)
    max_size_mb     = Column(Integer)           # file size limit in MB
    allowed_mime_types = Column(Text)           # comma-separated, e.g. "application/pdf,image/jpeg"

    is_active       = Column(Boolean, nullable=False, default=True)
    created_at      = Column(DateTime, default=datetime.utcnow)
    updated_at      = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    documents       = relationship("Document", back_populates="document_type")


class Document(Base):
    """
    Core document record — one row per logical document (e.g. a client's passport).
    Physical file storage is tracked via storage_path / storage_backend.
    Versioning is handled by document_versions.
    """
    __tablename__ = "documents"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    institution_id      = Column(UUID(as_uuid=True), ForeignKey("institutions.id", ondelete="RESTRICT"), nullable=False)
    document_type_id    = Column(UUID(as_uuid=True), ForeignKey("document_types.id", ondelete="RESTRICT"), nullable=False)

    # Human-readable reference
    document_number     = Column(String(100))
    title               = Column(String(255), nullable=False)
    description         = Column(Text)

    # Expiry / validity
    issue_date          = Column(DateTime)
    expiry_date         = Column(DateTime)
    issuing_authority   = Column(String(200))
    issuing_country     = Column(String(5))

    # Storage
    file_name           = Column(String(255))        # original file name
    file_size_bytes     = Column(BigInteger)         # bytes
    mime_type           = Column(String(100))        # e.g. application/pdf
    storage_backend     = Column(String(50))         # e.g. S3, LOCAL, AZURE_BLOB
    storage_path        = Column(String(1000))       # bucket/key or local path
    checksum_sha256     = Column(String(64))         # integrity hash

    # Lifecycle
    status_code         = Column(String(50), nullable=False, default="ACTIVE")
    # ACTIVE | EXPIRED | REVOKED | PENDING_REVIEW

    is_verified         = Column(Boolean, nullable=False, default=False)
    verified_by         = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    verified_at         = Column(DateTime)
    rejection_reason    = Column(Text)

    # Version tracking
    current_version     = Column(Integer, nullable=False, default=1)

    created_by          = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at          = Column(DateTime, default=datetime.utcnow)
    updated_at          = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        CheckConstraint(
            "expiry_date IS NULL OR issue_date IS NULL OR expiry_date >= issue_date",
            name="chk_document_dates",
        ),
        CheckConstraint("current_version >= 1", name="chk_document_version"),
    )

    # Relationships
    document_type       = relationship("DocumentType", back_populates="documents")
    versions            = relationship("DocumentVersion", back_populates="document", cascade="all, delete-orphan")
    links               = relationship("DocumentLink", back_populates="document", cascade="all, delete-orphan")


class DocumentVersion(Base):
    """
    Every time a document file is replaced, a new version row is added.
    Provides a complete audit trail of document file changes.
    """
    __tablename__ = "document_versions"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id     = Column(UUID(as_uuid=True), ForeignKey("documents.id", ondelete="CASCADE"), nullable=False)

    version_number  = Column(Integer, nullable=False)
    change_summary  = Column(Text)

    # Storage for this specific version
    file_name       = Column(String(255))
    file_size_bytes = Column(BigInteger)
    mime_type       = Column(String(100))
    storage_backend = Column(String(50))
    storage_path    = Column(String(1000))
    checksum_sha256 = Column(String(64))

    uploaded_by     = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at      = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("document_id", "version_number", name="uq_document_version"),
        CheckConstraint("version_number >= 1", name="chk_doc_version_number"),
    )

    # Relationships
    document        = relationship("Document", back_populates="versions")


class DocumentLink(Base):
    """
    Polymorphic entity ↔ document association.
    entity_type can be: CLIENT, ACCOUNT, LOAN, SAVINGS, COLLATERAL, etc.
    This replaces separate bridge tables on every module.
    """
    __tablename__ = "document_links"

    id              = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id     = Column(UUID(as_uuid=True), ForeignKey("documents.id", ondelete="CASCADE"), nullable=False)

    # Polymorphic link
    entity_type     = Column(String(50), nullable=False)    # e.g. CLIENT, LOAN, ACCOUNT
    entity_id       = Column(UUID(as_uuid=True), nullable=False)

    # Optional sub-classification (e.g. PRIMARY_ID, COLLATERAL_DEED)
    link_type       = Column(String(50))

    is_primary      = Column(Boolean, nullable=False, default=False)
    notes           = Column(Text)

    created_by      = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at      = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("document_id", "entity_type", "entity_id", name="uq_document_link"),
        CheckConstraint("entity_type <> ''", name="chk_doc_link_entity_type"),
    )

    # Relationships
    document        = relationship("Document", back_populates="links")
