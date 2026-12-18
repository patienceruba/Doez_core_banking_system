-- ============================================================
-- DOEZ CBS — Client module
-- Depends on:
--   db_init_institution_module.sql  (institutions, branches, users,
--                                    lookup_values, set_updated_at)
--   db_load_lookups.sql             (SALUTATION, GENDER, MARITAL_STATUS,
--                                    CLIENT_TYPE, CLIENT_STATUS, KYC_STATUS,
--                                    LEGAL_STATUS, ECONOMIC_SECTOR,
--                                    OCCUPATION, INCOME_FREQUENCY,
--                                    ADDRESS_TYPE, CONTACT_TYPE, ID_TYPE,
--                                    CONSENT_TYPE, RELATIONSHIP_TYPE,
--                                    FATCA_STATUS)
--   db_init_documents.sql           (documents, document_types)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_init_client_module.sql
-- ============================================================

-- ============================================================
-- 1. CLIENT
-- ============================================================
CREATE TABLE client (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Ownership
    institution_id           UUID NOT NULL,
    branch_id                UUID,
    created_by               UUID,

    -- Classification
    client_type_code         VARCHAR(50) NOT NULL,
    client_type_domain       VARCHAR(50) GENERATED ALWAYS AS ('CLIENT_TYPE') STORED,

    -- Identity
    salutation_code          VARCHAR(50),
    salutation_domain        VARCHAR(50) GENERATED ALWAYS AS ('SALUTATION') STORED,

    client_number            VARCHAR(20)  NOT NULL,
    f_name                   VARCHAR(100) NOT NULL,
    l_name                   VARCHAR(100),
    middle_name              VARCHAR(100),
    date_of_birth            DATE,
    place_of_birth           VARCHAR(100),

    gender_code              VARCHAR(50),
    gender_domain            VARCHAR(50) GENERATED ALWAYS AS ('GENDER') STORED,

    marital_status_code      VARCHAR(50),
    marital_status_domain    VARCHAR(50) GENERATED ALWAYS AS ('MARITAL_STATUS') STORED,

    -- Regulatory / FATCA-CRS
    legal_status_code        VARCHAR(50),
    legal_status_domain      VARCHAR(50) GENERATED ALWAYS AS ('LEGAL_STATUS') STORED,

    economic_sector_code     VARCHAR(50),
    economic_sector_domain   VARCHAR(50) GENERATED ALWAYS AS ('ECONOMIC_SECTOR') STORED,

    occupation_code          VARCHAR(50),
    occupation_domain        VARCHAR(50) GENERATED ALWAYS AS ('OCCUPATION') STORED,

    income_frequency_code    VARCHAR(50),
    income_frequency_domain  VARCHAR(50) GENERATED ALWAYS AS ('INCOME_FREQUENCY') STORED,

    fatca_status_code        VARCHAR(50),
    fatca_status_domain      VARCHAR(50) GENERATED ALWAYS AS ('FATCA_STATUS') STORED,

    -- Lifecycle
    status_code              VARCHAR(50) NOT NULL,
    status_domain            VARCHAR(50) GENERATED ALWAYS AS ('CLIENT_STATUS') STORED,

    kyc_status_code          VARCHAR(50) NOT NULL,
    kyc_status_domain        VARCHAR(50) GENERATED ALWAYS AS ('KYC_STATUS') STORED,

    -- Business identifiers
    national_identity        VARCHAR(16),
    tax_identification_no    VARCHAR(20),
    registration_number      VARCHAR(50),

    -- Contact
    email                    VARCHAR(100),
    phone                    VARCHAR(30),

    -- Metadata
    onboarded_at             TIMESTAMP,
    closed_at                TIMESTAMP,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    -- FKs
    CONSTRAINT client_fk_to_institution
        FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_branch
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,

    CONSTRAINT client_fk_to_created_by
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT client_fk_to_client_type
        FOREIGN KEY (client_type_domain, client_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_salutation
        FOREIGN KEY (salutation_domain, salutation_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_gender
        FOREIGN KEY (gender_domain, gender_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_marital_status
        FOREIGN KEY (marital_status_domain, marital_status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_legal_status
        FOREIGN KEY (legal_status_domain, legal_status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_economic_sector
        FOREIGN KEY (economic_sector_domain, economic_sector_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_occupation
        FOREIGN KEY (occupation_domain, occupation_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_income_frequency
        FOREIGN KEY (income_frequency_domain, income_frequency_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_fatca_status
        FOREIGN KEY (fatca_status_domain, fatca_status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_status
        FOREIGN KEY (status_domain, status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_fk_to_kyc_status
        FOREIGN KEY (kyc_status_domain, kyc_status_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    -- Business rules
    CONSTRAINT uq_client_number_per_inst
        UNIQUE (institution_id, client_number),

    CONSTRAINT uq_client_national_id
        UNIQUE (institution_id, national_identity)
);

CREATE INDEX idx_client_inst        ON client(institution_id);
CREATE INDEX idx_client_branch      ON client(branch_id);
CREATE INDEX idx_client_type        ON client(client_type_code);
CREATE INDEX idx_client_status      ON client(status_code);
CREATE INDEX idx_client_kyc         ON client(kyc_status_code);
CREATE INDEX idx_client_created_at  ON client(created_at DESC);

CREATE TRIGGER trg_client_updated
    BEFORE UPDATE ON client
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 2. CLIENT ADDRESSES
-- ============================================================
CREATE TABLE client_addresses (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id            UUID NOT NULL,
    address_type_code    VARCHAR(50) NOT NULL,
    address_type_domain  VARCHAR(50) GENERATED ALWAYS AS ('ADDRESS_TYPE') STORED,
    line1                VARCHAR(255),
    line2                VARCHAR(255),
    province             VARCHAR(100),
    district             VARCHAR(100),
    sector               VARCHAR(100),
    cell                 VARCHAR(100),
    village              VARCHAR(100),
    postal_code          VARCHAR(20),
    country_code         VARCHAR(5),
    is_primary           BOOLEAN NOT NULL DEFAULT FALSE,
    created_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_addresses_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_addresses_fk_to_type
        FOREIGN KEY (address_type_domain, address_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE INDEX idx_client_addresses_client ON client_addresses(client_id);
CREATE UNIQUE INDEX uq_client_primary_address
    ON client_addresses(client_id) WHERE is_primary = TRUE;

CREATE TRIGGER trg_client_addresses_updated
    BEFORE UPDATE ON client_addresses
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 3. CLIENT CONTACTS
-- ============================================================
CREATE TABLE client_contacts (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id            UUID NOT NULL,
    contact_type_code    VARCHAR(50) NOT NULL,
    contact_type_domain  VARCHAR(50) GENERATED ALWAYS AS ('CONTACT_TYPE') STORED,
    value                VARCHAR(255) NOT NULL,
    is_primary           BOOLEAN NOT NULL DEFAULT FALSE,
    is_verified          BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at          TIMESTAMP,
    created_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_contacts_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_contacts_fk_to_type
        FOREIGN KEY (contact_type_domain, contact_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_client_contact UNIQUE (client_id, contact_type_code, value)
);

CREATE INDEX idx_client_contacts_client ON client_contacts(client_id);

CREATE TRIGGER trg_client_contacts_updated
    BEFORE UPDATE ON client_contacts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 4. CLIENT IDENTIFICATIONS
-- ============================================================
CREATE TABLE client_identifications (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id          UUID NOT NULL,
    id_type_code       VARCHAR(50) NOT NULL,
    id_type_domain     VARCHAR(50) GENERATED ALWAYS AS ('ID_TYPE') STORED,
    id_number          VARCHAR(50) NOT NULL,
    issuing_country    VARCHAR(5),
    issue_date         DATE,
    expiry_date        DATE,
    is_verified        BOOLEAN NOT NULL DEFAULT FALSE,
    document_id        UUID,
    created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_identifications_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_identifications_fk_to_type
        FOREIGN KEY (id_type_domain, id_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_identifications_fk_to_document
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL,

    CONSTRAINT uq_client_id UNIQUE (client_id, id_type_code, id_number),

    CONSTRAINT chk_client_id_dates
        CHECK (expiry_date IS NULL OR issue_date IS NULL OR expiry_date >= issue_date)
);

CREATE INDEX idx_client_identifications_client ON client_identifications(client_id);

CREATE TRIGGER trg_client_identifications_updated
    BEFORE UPDATE ON client_identifications
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 5. CLIENT NEXT OF KIN
-- ============================================================
CREATE TABLE client_next_of_kin (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id             UUID NOT NULL,
    f_name                VARCHAR(100) NOT NULL,
    l_name                VARCHAR(100),
    relationship_code     VARCHAR(50) NOT NULL,
    relationship_domain   VARCHAR(50) GENERATED ALWAYS AS ('RELATIONSHIP_TYPE') STORED,
    phone                 VARCHAR(30),
    email                 VARCHAR(100),
    address               VARCHAR(255),
    is_primary            BOOLEAN NOT NULL DEFAULT FALSE,
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_nok_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_nok_fk_to_relationship
        FOREIGN KEY (relationship_domain, relationship_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE INDEX idx_client_nok_client ON client_next_of_kin(client_id);

CREATE TRIGGER trg_client_nok_updated
    BEFORE UPDATE ON client_next_of_kin
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 6. CLIENT RELATIONSHIPS (client ↔ client)
-- ============================================================
CREATE TABLE client_relationships (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id            UUID NOT NULL,
    related_client_id    UUID NOT NULL,
    relationship_code    VARCHAR(50) NOT NULL,
    relationship_domain  VARCHAR(50) GENERATED ALWAYS AS ('RELATIONSHIP_TYPE') STORED,
    notes                TEXT,
    created_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_rel_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_rel_fk_to_related
        FOREIGN KEY (related_client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_rel_fk_to_type
        FOREIGN KEY (relationship_domain, relationship_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_client_relationship
        UNIQUE (client_id, related_client_id, relationship_code),

    CONSTRAINT chk_client_rel_no_self
        CHECK (client_id <> related_client_id)
);

CREATE INDEX idx_client_rel_client  ON client_relationships(client_id);
CREATE INDEX idx_client_rel_related ON client_relationships(related_client_id);

-- ============================================================
-- 7. CLIENT RELATIVES (free-text, non-client)
-- ============================================================
CREATE TABLE client_relatives (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id             UUID NOT NULL,
    relative_name         VARCHAR(200) NOT NULL,
    relationship_code     VARCHAR(50)  NOT NULL,
    relationship_domain   VARCHAR(50) GENERATED ALWAYS AS ('RELATIONSHIP_TYPE') STORED,
    phone                 VARCHAR(30),
    email                 VARCHAR(100),
    created_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_relatives_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_relatives_fk_to_type
        FOREIGN KEY (relationship_domain, relationship_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT
);

CREATE INDEX idx_client_relatives_client ON client_relatives(client_id);

-- ============================================================
-- 8. CLIENT EMPLOYMENT
-- ============================================================
CREATE TABLE client_employment (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id                UUID NOT NULL,
    employer_name            VARCHAR(200) NOT NULL,
    job_title                VARCHAR(100),
    occupation_code          VARCHAR(50),
    occupation_domain        VARCHAR(50) GENERATED ALWAYS AS ('OCCUPATION') STORED,
    economic_sector_code     VARCHAR(50),
    economic_sector_domain   VARCHAR(50) GENERATED ALWAYS AS ('ECONOMIC_SECTOR') STORED,
    income_frequency_code    VARCHAR(50),
    income_frequency_domain  VARCHAR(50) GENERATED ALWAYS AS ('INCOME_FREQUENCY') STORED,
    monthly_income           NUMERIC(18,2) CHECK (monthly_income >= 0),
    annual_income            NUMERIC(18,2) CHECK (annual_income  >= 0),
    employer_address         VARCHAR(255),
    employer_phone           VARCHAR(30),
    start_date               DATE,
    end_date                 DATE,
    is_current               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_employment_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_employment_fk_to_occupation
        FOREIGN KEY (occupation_domain, occupation_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_employment_fk_to_sector
        FOREIGN KEY (economic_sector_domain, economic_sector_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT client_employment_fk_to_income_freq
        FOREIGN KEY (income_frequency_domain, income_frequency_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT chk_employment_dates
        CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

CREATE INDEX idx_client_employment_client ON client_employment(client_id);
CREATE UNIQUE INDEX uq_client_current_employment
    ON client_employment(client_id) WHERE is_current = TRUE;

CREATE TRIGGER trg_client_employment_updated
    BEFORE UPDATE ON client_employment
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 9. CLIENT CONSENTS
-- ============================================================
CREATE TABLE client_consents (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id            UUID NOT NULL,
    consent_type_code    VARCHAR(50) NOT NULL,
    consent_type_domain  VARCHAR(50) GENERATED ALWAYS AS ('CONSENT_TYPE') STORED,
    granted_at           TIMESTAMP,
    revoked_at           TIMESTAMP,
    notes                TEXT,
    created_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_consents_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_consents_fk_to_type
        FOREIGN KEY (consent_type_domain, consent_type_code)
        REFERENCES lookup_values(domain, code) ON DELETE RESTRICT,

    CONSTRAINT uq_client_consent UNIQUE (client_id, consent_type_code),

    CONSTRAINT chk_consent_dates
        CHECK (revoked_at IS NULL OR granted_at IS NULL OR revoked_at >= granted_at)
);

CREATE INDEX idx_client_consents_client ON client_consents(client_id);

-- ============================================================
-- 10. CLIENT NOTES
-- ============================================================
CREATE TABLE client_notes (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id    UUID NOT NULL,
    author_id    UUID,
    note         TEXT NOT NULL,
    is_pinned    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_notes_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_notes_fk_to_author
        FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX idx_client_notes_client ON client_notes(client_id);
CREATE INDEX idx_client_notes_author ON client_notes(author_id);

CREATE TRIGGER trg_client_notes_updated
    BEFORE UPDATE ON client_notes
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- 11. CLIENT DOCUMENTS (link to documents module)
-- ============================================================
CREATE TABLE client_documents (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id         UUID NOT NULL,
    document_id       UUID NOT NULL,
    document_type_id  UUID NOT NULL,
    is_verified       BOOLEAN NOT NULL DEFAULT FALSE,
    verified_by       UUID,
    verified_at       TIMESTAMP,
    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT client_documents_fk_to_client
        FOREIGN KEY (client_id) REFERENCES client(id) ON DELETE CASCADE,

    CONSTRAINT client_documents_fk_to_document
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,

    CONSTRAINT client_documents_fk_to_type
        FOREIGN KEY (document_type_id) REFERENCES document_types(id) ON DELETE RESTRICT,

    CONSTRAINT client_documents_fk_to_verifier
        FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,

    CONSTRAINT uq_client_document UNIQUE (client_id, document_id)
);

CREATE INDEX idx_client_documents_client ON client_documents(client_id);
CREATE INDEX idx_client_documents_doc    ON client_documents(document_id);

-- ============================================================
-- DONE
-- ============================================================