import uuid
from datetime import datetime, date
from sqlalchemy import (
    Column, String, Text, Boolean, DateTime, Date, Numeric, BigInteger, ForeignKey, UniqueConstraint, CheckConstraint
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database import Base


class Client(Base):
    __tablename__ = "client"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    institution_id = Column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False, index=True)
    branch_id = Column(UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), nullable=True, index=True)

    # Classification
    client_type_code = Column(String(50), nullable=False, index=True)
    client_type_domain = Column(String(50), nullable=False, default="CLIENT_TYPE")

    # Personal details
    salutation_code = Column(String(50), nullable=True)
    salutation_domain = Column(String(50), nullable=False, default="SALUTATION")
    client_number = Column(String(20), nullable=False)
    f_name = Column(String(100), nullable=False)
    l_name = Column(String(100), nullable=True)
    middle_name = Column(String(100), nullable=True)
    date_of_birth = Column(Date, nullable=True)
    place_of_birth = Column(String(100), nullable=True)

    gender_code = Column(String(50), nullable=True)
    gender_domain = Column(String(50), nullable=False, default="GENDER")
    marital_status_code = Column(String(50), nullable=True)
    marital_status_domain = Column(String(50), nullable=False, default="MARITAL_STATUS")

    # Regulatory / Socio-economic
    legal_status_code = Column(String(50), nullable=True)
    legal_status_domain = Column(String(50), nullable=False, default="LEGAL_STATUS")
    economic_sector_code = Column(String(50), nullable=True)
    economic_sector_domain = Column(String(50), nullable=False, default="ECONOMIC_SECTOR")
    occupation_code = Column(String(50), nullable=True)
    occupation_domain = Column(String(50), nullable=False, default="OCCUPATION")
    income_frequency_code = Column(String(50), nullable=True)
    income_frequency_domain = Column(String(50), nullable=False, default="INCOME_FREQUENCY")

    # Lifecycle & KYC
    status_code = Column(String(50), nullable=False, default="0", index=True)
    status_domain = Column(String(50), nullable=False, default="CLIENT_STATUS")
    kyc_status_code = Column(String(50), nullable=False, default="PENDING", index=True)
    kyc_status_domain = Column(String(50), nullable=False, default="KYC_STATUS")
    fatca_status_code = Column(String(50), nullable=True)
    fatca_status_domain = Column(String(50), nullable=False, default="FATCA_STATUS")

    # Business identifiers
    national_identity = Column(String(16), nullable=True)
    tax_identification_no = Column(String(20), nullable=True)
    registration_number = Column(String(50), nullable=True)

    # Direct contact
    email = Column(String(100), nullable=True)
    phone = Column(String(30), nullable=True)

    # Mobile App Access Control
    is_mobile_app_enabled = Column(Boolean, nullable=False, default=True)

    # Media & Files (saved on backend storage & database)
    photo_url = Column(Text, nullable=True)
    signature_url = Column(Text, nullable=True)
    logo_url = Column(Text, nullable=True)
    signature_verified = Column(Boolean, nullable=False, default=False)
    signature_date = Column(DateTime, nullable=True)

    # Metadata
    onboarded_at = Column(DateTime, default=datetime.utcnow)
    closed_at = Column(DateTime, nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    # Loan officer assigned to this client (the officer who brought the client / first originated a loan)
    loan_officer_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    addresses = relationship("ClientAddress", back_populates="client", cascade="all, delete-orphan")
    contacts = relationship("ClientContact", back_populates="client", cascade="all, delete-orphan")
    identifications = relationship("ClientIdentification", back_populates="client", cascade="all, delete-orphan")
    next_of_kin = relationship("ClientNextOfKin", back_populates="client", cascade="all, delete-orphan")
    relationships = relationship("ClientRelationship", foreign_keys="ClientRelationship.client_id", back_populates="client", cascade="all, delete-orphan")
    relatives = relationship("ClientRelative", back_populates="client", cascade="all, delete-orphan")
    employment = relationship("ClientEmployment", back_populates="client", cascade="all, delete-orphan")
    consents = relationship("ClientConsent", back_populates="client", cascade="all, delete-orphan")
    notes = relationship("ClientNote", back_populates="client", cascade="all, delete-orphan")
    documents = relationship("ClientDocument", back_populates="client", cascade="all, delete-orphan")

    __table_args__ = (
        UniqueConstraint("institution_id", "client_number", name="uq_client_number_per_inst"),
        UniqueConstraint("institution_id", "national_identity", name="uq_client_national_id"),
    )


class ClientAddress(Base):
    __tablename__ = "client_addresses"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    address_type_code = Column(String(50), nullable=False)
    address_type_domain = Column(String(50), nullable=False, default="ADDRESS_TYPE")
    line1 = Column(String(255), nullable=True)
    line2 = Column(String(255), nullable=True)
    province = Column(String(100), nullable=True)
    district = Column(String(100), nullable=True)
    sector = Column(String(100), nullable=True)
    cell = Column(String(100), nullable=True)
    village = Column(String(100), nullable=True)
    postal_code = Column(String(20), nullable=True)
    country_code = Column(String(5), nullable=True)
    is_primary = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    client = relationship("Client", back_populates="addresses")


class ClientContact(Base):
    __tablename__ = "client_contacts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    contact_type_code = Column(String(50), nullable=False)
    contact_type_domain = Column(String(50), nullable=False, default="CONTACT_TYPE")
    value = Column(String(255), nullable=False)
    is_primary = Column(Boolean, nullable=False, default=False)
    is_verified = Column(Boolean, nullable=False, default=False)
    verified_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    client = relationship("Client", back_populates="contacts")

    __table_args__ = (
        UniqueConstraint("client_id", "contact_type_code", "value", name="uq_client_contact"),
    )


class ClientIdentification(Base):
    __tablename__ = "client_identifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    id_type_code = Column(String(50), nullable=False)
    id_type_domain = Column(String(50), nullable=False, default="ID_TYPE")
    id_number = Column(String(50), nullable=False)
    issuing_country = Column(String(5), nullable=True)
    issue_date = Column(Date, nullable=True)
    expiry_date = Column(Date, nullable=True)
    is_verified = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    client = relationship("Client", back_populates="identifications")

    __table_args__ = (
        UniqueConstraint("client_id", "id_type_code", "id_number", name="uq_client_id"),
    )


class ClientNextOfKin(Base):
    __tablename__ = "client_next_of_kin"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    f_name = Column(String(100), nullable=False)
    l_name = Column(String(100), nullable=True)
    relationship_code = Column(String(50), nullable=False)
    relationship_domain = Column(String(50), nullable=False, default="RELATIONSHIP_TYPE")
    phone = Column(String(30), nullable=True)
    email = Column(String(100), nullable=True)
    address = Column(String(255), nullable=True)
    is_primary = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    client = relationship("Client", back_populates="next_of_kin")


class ClientRelationship(Base):
    __tablename__ = "client_relationships"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    related_client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    relationship_code = Column(String(50), nullable=False)
    relationship_domain = Column(String(50), nullable=False, default="RELATIONSHIP_TYPE")
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    client = relationship("Client", foreign_keys=[client_id], back_populates="relationships")
    related_client = relationship("Client", foreign_keys=[related_client_id])

    __table_args__ = (
        UniqueConstraint("client_id", "related_client_id", "relationship_code", name="uq_client_relationship"),
        CheckConstraint("client_id <> related_client_id", name="chk_client_rel_no_self"),
    )


class ClientRelative(Base):
    __tablename__ = "client_relatives"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    relative_name = Column(String(200), nullable=False)
    relationship_code = Column(String(50), nullable=False)
    relationship_domain = Column(String(50), nullable=False, default="RELATIONSHIP_TYPE")
    phone = Column(String(30), nullable=True)
    email = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    client = relationship("Client", back_populates="relatives")


class ClientEmployment(Base):
    __tablename__ = "client_employment"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    employer_name = Column(String(200), nullable=False)
    job_title = Column(String(100), nullable=True)
    occupation_code = Column(String(50), nullable=True)
    occupation_domain = Column(String(50), nullable=False, default="OCCUPATION")
    economic_sector_code = Column(String(50), nullable=True)
    economic_sector_domain = Column(String(50), nullable=False, default="ECONOMIC_SECTOR")
    income_frequency_code = Column(String(50), nullable=True)
    income_frequency_domain = Column(String(50), nullable=False, default="INCOME_FREQUENCY")
    monthly_income = Column(Numeric(18, 2), nullable=True)
    annual_income = Column(Numeric(18, 2), nullable=True)
    employer_address = Column(String(255), nullable=True)
    employer_phone = Column(String(30), nullable=True)
    start_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    is_current = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    client = relationship("Client", back_populates="employment")


class ClientConsent(Base):
    __tablename__ = "client_consents"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    consent_type_code = Column(String(50), nullable=False)
    consent_type_domain = Column(String(50), nullable=False, default="CONSENT_TYPE")
    granted_at = Column(DateTime, default=datetime.utcnow)
    revoked_at = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    client = relationship("Client", back_populates="consents")

    __table_args__ = (
        UniqueConstraint("client_id", "consent_type_code", name="uq_client_consent"),
    )


class ClientNote(Base):
    __tablename__ = "client_notes"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    author_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    note = Column(Text, nullable=False)
    is_pinned = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    client = relationship("Client", back_populates="notes")


class ClientDocument(Base):
    __tablename__ = "client_documents"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(UUID(as_uuid=True), ForeignKey("client.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    type_code = Column(String(50), nullable=False, default="OTHER")
    file_name = Column(String(255), nullable=False)
    file_path = Column(Text, nullable=False)
    file_url = Column(Text, nullable=False)
    file_size_bytes = Column(BigInteger, nullable=True)
    mime_type = Column(String(100), nullable=True)
    is_verified = Column(Boolean, nullable=False, default=False)
    verified_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    verified_at = Column(DateTime, nullable=True)
    uploaded_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    uploaded_at = Column(DateTime, default=datetime.utcnow)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    client = relationship("Client", back_populates="documents")
