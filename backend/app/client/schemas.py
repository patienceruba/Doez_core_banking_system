from uuid import UUID
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel, Field, EmailStr, ConfigDict, field_validator, model_validator

# --- Sub-entity Create Schemas for Nested Onboarding ---
class ClientAddressCreate(BaseModel):
    address_type_code: str = Field(..., max_length=50)
    line1: Optional[str] = Field(None, max_length=255)
    line2: Optional[str] = Field(None, max_length=255)
    province: Optional[str] = Field(None, max_length=100)
    district: Optional[str] = Field(None, max_length=100)
    sector: Optional[str] = Field(None, max_length=100)
    cell: Optional[str] = Field(None, max_length=100)
    village: Optional[str] = Field(None, max_length=100)
    postal_code: Optional[str] = Field(None, max_length=20)
    country_code: Optional[str] = Field(None, max_length=5)
    is_primary: bool = False

class ClientAddressResponse(ClientAddressCreate):
    id: UUID
    client_id: UUID
    address_type_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ClientContactCreate(BaseModel):
    contact_type_code: str = Field(..., max_length=50)
    value: str = Field(..., max_length=255)
    is_primary: bool = False

class ClientContactResponse(ClientContactCreate):
    id: UUID
    client_id: UUID
    contact_type_domain: str
    is_verified: bool
    verified_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ClientIdentificationCreate(BaseModel):
    id_type_code: str = Field(..., max_length=50)
    id_number: str = Field(..., max_length=50)
    issuing_country: Optional[str] = Field(None, max_length=5)
    issue_date: Optional[date] = None
    expiry_date: Optional[date] = None

class ClientIdentificationResponse(ClientIdentificationCreate):
    id: UUID
    client_id: UUID
    id_type_domain: str
    is_verified: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ClientNextOfKinCreate(BaseModel):
    f_name: str = Field(..., max_length=100)
    l_name: Optional[str] = Field(None, max_length=100)
    relationship_code: str = Field(..., max_length=50)
    phone: Optional[str] = Field(None, max_length=30)
    email: Optional[EmailStr] = None
    address: Optional[str] = Field(None, max_length=255)
    is_primary: bool = False

class ClientNextOfKinResponse(ClientNextOfKinCreate):
    id: UUID
    client_id: UUID
    relationship_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ClientRelationshipCreate(BaseModel):
    related_client_id: UUID
    relationship_code: str = Field(..., max_length=50)
    notes: Optional[str] = None

class ClientRelationshipResponse(ClientRelationshipCreate):
    id: UUID
    client_id: UUID
    relationship_domain: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ClientEmploymentCreate(BaseModel):
    employer_name: str = Field(..., max_length=200)
    job_title: Optional[str] = Field(None, max_length=100)
    occupation_code: Optional[str] = Field(None, max_length=50)
    economic_sector_code: Optional[str] = Field(None, max_length=50)
    income_frequency_code: Optional[str] = Field(None, max_length=50)
    monthly_income: Optional[Decimal] = None
    annual_income: Optional[Decimal] = None
    employer_address: Optional[str] = Field(None, max_length=255)
    employer_phone: Optional[str] = Field(None, max_length=30)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    is_current: bool = True

class ClientEmploymentResponse(ClientEmploymentCreate):
    id: UUID
    client_id: UUID
    occupation_domain: str
    economic_sector_domain: str
    income_frequency_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ClientConsentCreate(BaseModel):
    consent_type_code: str = Field(..., max_length=50)
    granted_at: Optional[datetime] = None
    notes: Optional[str] = None

class ClientConsentResponse(ClientConsentCreate):
    id: UUID
    client_id: UUID
    consent_type_domain: str
    revoked_at: Optional[datetime] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ClientNoteCreate(BaseModel):
    note: str
    is_pinned: bool = False

class ClientNoteResponse(ClientNoteCreate):
    id: UUID
    client_id: UUID
    author_id: Optional[UUID] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# --- Client Core Schemas ---
class ClientBase(BaseModel):
    institution_id: UUID
    branch_id: Optional[UUID] = None
    client_type_code: str = Field(..., max_length=50, description="IND, CORP, GOV, NGO, GRP")
    salutation_code: Optional[str] = Field(None, max_length=50)
    f_name: str = Field(..., max_length=100)
    l_name: Optional[str] = Field(None, max_length=100)
    middle_name: Optional[str] = Field(None, max_length=100)
    date_of_birth: Optional[date] = None
    place_of_birth: Optional[str] = Field(None, max_length=100)
    gender_code: Optional[str] = Field(None, max_length=50)
    marital_status_code: Optional[str] = Field(None, max_length=50)
    legal_status_code: Optional[str] = Field(None, max_length=50)
    economic_sector_code: Optional[str] = Field(None, max_length=50)
    occupation_code: Optional[str] = Field(None, max_length=50)
    income_frequency_code: Optional[str] = Field(None, max_length=50)
    status_code: Optional[str] = Field("PENDING_APPROVAL", max_length=50)
    kyc_status_code: Optional[str] = Field("PENDING", max_length=50)
    fatca_status_code: Optional[str] = Field(None, max_length=50)
    national_identity: Optional[str] = Field(None, max_length=16)
    tax_identification_no: Optional[str] = Field(None, max_length=20)
    registration_number: Optional[str] = Field(None, max_length=50)
    email: Optional[str] = Field(None, max_length=100)
    phone: Optional[str] = Field(None, max_length=30)
    is_mobile_app_enabled: Optional[bool] = True
    photo_url: Optional[str] = None
    signature_url: Optional[str] = None
    logo_url: Optional[str] = None
    signature_verified: Optional[bool] = False
    signature_date: Optional[datetime] = None

    @field_validator("*", mode="before")
    @classmethod
    def empty_str_to_none(cls, v):
        if isinstance(v, str) and not v.strip():
            return None
        return v

    @model_validator(mode="after")
    def validate_nid_and_dob_alignment(self):
        nid = self.national_identity
        dob = self.date_of_birth
        if nid and dob:
            clean_nid = str(nid).strip().replace(" ", "").replace("-", "")
            if len(clean_nid) == 16 and clean_nid.isdigit():
                try:
                    nid_year = int(clean_nid[1:5])
                except (ValueError, IndexError):
                    raise ValueError("National Identity number contains invalid birth year encoding")
                
                dob_year = dob.year if hasattr(dob, "year") else int(str(dob).split("-")[0])
                if dob_year != nid_year:
                    raise ValueError(
                        f"Date of birth year ({dob_year}) does not align with birth year ({nid_year}) encoded in National Identity ({nid})."
                    )
        return self

class ClientCreate(ClientBase):
    client_number: Optional[str] = Field(None, max_length=20, description="Auto-generated if not provided")
    addresses: Optional[List[ClientAddressCreate]] = []
    contacts: Optional[List[ClientContactCreate]] = []
    identifications: Optional[List[ClientIdentificationCreate]] = []

class ClientUpdate(BaseModel):
    branch_id: Optional[UUID] = None
    client_type_code: Optional[str] = Field(None, max_length=50)
    salutation_code: Optional[str] = Field(None, max_length=50)
    f_name: Optional[str] = Field(None, max_length=100)
    l_name: Optional[str] = Field(None, max_length=100)
    middle_name: Optional[str] = Field(None, max_length=100)
    date_of_birth: Optional[date] = None
    place_of_birth: Optional[str] = Field(None, max_length=100)
    gender_code: Optional[str] = Field(None, max_length=50)
    marital_status_code: Optional[str] = Field(None, max_length=50)
    legal_status_code: Optional[str] = Field(None, max_length=50)
    economic_sector_code: Optional[str] = Field(None, max_length=50)
    occupation_code: Optional[str] = Field(None, max_length=50)
    income_frequency_code: Optional[str] = Field(None, max_length=50)
    status_code: Optional[str] = Field(None, max_length=50)
    kyc_status_code: Optional[str] = Field(None, max_length=50)
    fatca_status_code: Optional[str] = Field(None, max_length=50)
    national_identity: Optional[str] = Field(None, max_length=16)
    tax_identification_no: Optional[str] = Field(None, max_length=20)
    registration_number: Optional[str] = Field(None, max_length=50)
    email: Optional[str] = Field(None, max_length=100)
    phone: Optional[str] = Field(None, max_length=30)
    is_mobile_app_enabled: Optional[bool] = True
    photo_url: Optional[str] = None
    signature_url: Optional[str] = None
    logo_url: Optional[str] = None
    signature_verified: Optional[bool] = None
    signature_date: Optional[datetime] = None

    @field_validator("*", mode="before")
    @classmethod
    def empty_str_to_none(cls, v):
        if isinstance(v, str) and not v.strip():
            return None
        return v

    @model_validator(mode="after")
    def validate_nid_and_dob_alignment(self):
        nid = self.national_identity
        dob = self.date_of_birth
        if nid and dob:
            clean_nid = str(nid).strip().replace(" ", "").replace("-", "")
            if len(clean_nid) == 16 and clean_nid.isdigit():
                try:
                    nid_year = int(clean_nid[1:5])
                except (ValueError, IndexError):
                    raise ValueError("National Identity number contains invalid birth year encoding")
                
                dob_year = dob.year if hasattr(dob, "year") else int(str(dob).split("-")[0])
                if dob_year != nid_year:
                    raise ValueError(
                        f"Date of birth year ({dob_year}) does not align with birth year ({nid_year}) encoded in National Identity ({nid})."
                    )
        return self

class ClientResponse(ClientBase):
    id: UUID
    client_number: str
    client_type_domain: str
    salutation_domain: str
    gender_domain: str
    marital_status_domain: str
    legal_status_domain: str
    economic_sector_domain: str
    occupation_domain: str
    income_frequency_domain: str
    status_domain: str
    kyc_status_domain: str
    fatca_status_domain: str
    onboarded_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None
    loan_officer_id: Optional[UUID] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

class ClientDocumentCreate(BaseModel):
    title: str = Field(..., max_length=255)
    type_code: str = Field("OTHER", max_length=50)
    file_name: str = Field(..., max_length=255)
    file_data: str = Field(..., description="Base64 Data URL or raw base64 string")

class ClientDocumentResponse(BaseModel):
    id: UUID
    client_id: UUID
    title: str
    type_code: str
    file_name: str
    file_url: str
    file_size_bytes: Optional[int] = None
    mime_type: Optional[str] = None
    is_verified: bool = False
    verified_by: Optional[UUID] = None
    verified_at: Optional[datetime] = None
    uploaded_by: Optional[UUID] = None
    uploaded_at: datetime
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

class ClientMediaUpdate(BaseModel):
    photo_url: Optional[str] = None
    signature_url: Optional[str] = None
    logo_url: Optional[str] = None
    signature_verified: Optional[bool] = None
    signature_date: Optional[datetime] = None

class ClientMediaResponse(BaseModel):
    photo_url: Optional[str] = None
    signature_url: Optional[str] = None
    logo_url: Optional[str] = None
    signature_verified: bool = False
    signature_date: Optional[datetime] = None
    documents: List[ClientDocumentResponse] = []

    model_config = ConfigDict(from_attributes=True)

class ClientDetailResponse(ClientResponse):
    addresses: List[ClientAddressResponse] = []
    contacts: List[ClientContactResponse] = []
    identifications: List[ClientIdentificationResponse] = []
    next_of_kin: List[ClientNextOfKinResponse] = []
    employment: List[ClientEmploymentResponse] = []
    consents: List[ClientConsentResponse] = []
    notes: List[ClientNoteResponse] = []
    documents: List[ClientDocumentResponse] = []

    model_config = ConfigDict(from_attributes=True)

