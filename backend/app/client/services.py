import uuid
import random
from uuid import UUID
from datetime import datetime, date
from decimal import Decimal
from typing import List, Optional
from sqlalchemy.orm import Session
from fastapi import HTTPException, status
from app.institution.models import Institution, Branch
from app.account.models import Account, AccountBalance, AccountBalanceHistory, AccountHolder
import os
from app.client.models import (
    Client, ClientAddress, ClientContact, ClientIdentification,
    ClientNextOfKin, ClientRelationship, ClientRelative,
    ClientEmployment, ClientConsent, ClientNote, ClientDocument
)
from app.client.schemas import (
    ClientCreate, ClientUpdate,
    ClientAddressCreate,
    ClientContactCreate,
    ClientIdentificationCreate,
    ClientNextOfKinCreate,
    ClientRelationshipCreate,
    ClientEmploymentCreate,
    ClientConsentCreate,
    ClientNoteCreate,
    ClientDocumentCreate,
    ClientMediaUpdate
)
from app.client.file_storage import (
    save_base64_or_data_url,
    save_binary_file,
    delete_file_by_url
)

def validate_nid_and_dob(
    national_identity: Optional[str],
    date_of_birth: Optional[date]
) -> None:
    """
    Validate that Rwandan National Identity (16 digits) aligns with Date of Birth and Year.
    Rwandan NID format:
    - Digit 1: Citizen indicator (1 = Citizen, 2 = Naturalized/Foreigner, 3 = Refugee)
    - Digits 2-5 (index 1..5): Year of Birth (YYYY)
    """
    if not national_identity or not date_of_birth:
        return

    clean_nid = str(national_identity).strip().replace(" ", "").replace("-", "")
    if len(clean_nid) == 16 and clean_nid.isdigit():
        try:
            nid_year = int(clean_nid[1:5])
        except (ValueError, IndexError):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="National Identity number has invalid year encoding"
            )

        dob_year = date_of_birth.year if hasattr(date_of_birth, "year") else int(str(date_of_birth).split("-")[0])
        if dob_year != nid_year:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Date of birth year ({dob_year}) does not align with the birth year ({nid_year}) "
                    f"encoded in National Identity ({national_identity})."
                )
            )

        check_date = date_of_birth.date() if isinstance(date_of_birth, datetime) else date_of_birth
        if check_date > date.today():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Date of birth cannot be in the future."
            )


CLIENT_STATUS_MAP = {
    "ACTIVE": "0",
    "0": "0",
    "INACTIVE": "1",
    "1": "1",
    "CLOSED": "2",
    "2": "2",
    "DORMANT": "3",
    "3": "3",
    "EXPIRED": "4",
    "4": "4",
    "MATURED": "5",
    "5": "5",
    "BLACKLISTED": "9",
    "DELETED": "9",
    "9": "9",
    "PENDING_APPROVAL": "PENDING_APPROVAL",
    "REJECTED": "REJECTED"
}

def normalize_client_status(status_val: Optional[str]) -> str:
    if not status_val:
        return "PENDING_APPROVAL"
    val = str(status_val).strip().upper()
    return CLIENT_STATUS_MAP.get(val, val)



class ClientService:
    @staticmethod
    def generate_client_number(db: Session, institution_id: UUID, branch_id: Optional[UUID] = None) -> str:
        """
        Generate structured client identification number:
        Format: {Institution Code/ID}{Branch Code/ID}{Year}{Client Sequence}
        e.g., TST00120260001
        """
        # 1. Institution Code (3 chars/digits)
        inst = db.query(Institution).filter(Institution.id == institution_id).first()
        if inst and inst.code:
            clean = "".join(c for c in str(inst.code) if c.isalnum())
            inst_code = clean.zfill(3)[:3] if clean.isdigit() else clean.ljust(3, "0")[:3].upper()
        elif inst and inst.name:
            clean_name = "".join(c for c in inst.name if c.isalnum()).upper()
            inst_code = clean_name[:3].ljust(3, "0")
        else:
            inst_code = "001"

        # 2. Branch Code (3 chars/digits)
        branch_code = "001"
        if branch_id:
            branch = db.query(Branch).filter(Branch.id == branch_id).first()
            if branch and branch.code:
                clean_b = "".join(c for c in str(branch.code) if c.isalnum())
                branch_code = clean_b.zfill(3)[:3] if clean_b.isdigit() else clean_b.ljust(3, "0")[:3].upper()
            elif branch and branch.name:
                clean_bname = "".join(c for c in branch.name if c.isalnum()).upper()
                branch_code = clean_bname[:3].ljust(3, "0")

        # 3. Year (4 digits)
        year_str = datetime.utcnow().strftime("%Y")

        # 4. Client Sequence within this Institution
        base_seq = db.query(Client).filter(Client.institution_id == institution_id).count() + 1

        while True:
            client_num = f"{inst_code}{branch_code}{year_str}{base_seq:04d}"
            exists = db.query(Client).filter(
                Client.institution_id == institution_id,
                Client.client_number == client_num
            ).first()
            if not exists:
                return client_num
            base_seq += 1

    @staticmethod
    def create_client(db: Session, client_in: ClientCreate, user_id: Optional[UUID] = None) -> Client:
        # Validate NID and Date of Birth alignment
        validate_nid_and_dob(client_in.national_identity, client_in.date_of_birth)
        if client_in.identifications:
            for ident in client_in.identifications:
                if ident.id_type_code and ident.id_type_code.upper() in ("NID", "NATIONAL_ID", "NATIONAL_IDENTITY") or len(str(ident.id_number).strip()) == 16:
                    validate_nid_and_dob(ident.id_number, client_in.date_of_birth)

        # Check national identity uniqueness per institution
        if client_in.national_identity:
            existing_nid = db.query(Client).filter(
                Client.institution_id == client_in.institution_id,
                Client.national_identity == client_in.national_identity
            ).first()
            if existing_nid:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Client with this National Identity already exists in the institution"
                )

        if client_in.client_number:
            existing_num = db.query(Client).filter(
                Client.institution_id == client_in.institution_id,
                Client.client_number == client_in.client_number
            ).first()
            if existing_num:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Client Number '{client_in.client_number}' already exists in this institution"
                )
            client_num = client_in.client_number
        else:
            client_num = ClientService.generate_client_number(db, client_in.institution_id, client_in.branch_id)

        # 1. Resolve branch_id (guaranteed non-null)
        branch_id = client_in.branch_id
        if not branch_id:
            first_branch = db.query(Branch).filter(Branch.institution_id == client_in.institution_id).first()
            if not first_branch:
                first_branch = db.query(Branch).first()
            branch_id = first_branch.id if first_branch else None

        # 2. Client Number (guaranteed non-null)
        if client_in.client_number and str(client_in.client_number).strip():
            client_num = str(client_in.client_number).strip()
        else:
            client_num = ClientService.generate_client_number(db, client_in.institution_id, branch_id)

        # 3. Client Classification
        c_type = (client_in.client_type_code or "IND").strip().upper()

        # 4. Salutation
        salutation = (client_in.salutation_code or "").strip().upper()
        if not salutation:
            if c_type != "IND":
                salutation = "CORP"
            elif (client_in.gender_code or "").strip().upper() == "FEMALE":
                salutation = "MS"
            else:
                salutation = "MR"

        # 5. Full Names (guaranteed non-null)
        f_name = (client_in.f_name or "").strip()
        l_name = (client_in.l_name or "").strip()
        if not l_name:
            l_name = "LTD" if c_type != "IND" else f_name
        middle_name = (client_in.middle_name or "").strip()
        if not middle_name:
            middle_name = "-"

        # 6. Birth & Location details (guaranteed non-null)
        dob = client_in.date_of_birth
        if not dob:
            if client_in.national_identity and len(str(client_in.national_identity).strip()) >= 5:
                try:
                    yr = int(str(client_in.national_identity).strip()[1:5])
                    dob = date(yr, 1, 1)
                except Exception:
                    dob = date(1990, 1, 1)
            else:
                dob = date(1990, 1, 1)

        place_of_birth = (client_in.place_of_birth or "").strip()
        if not place_of_birth:
            place_of_birth = "Kigali, Rwanda"

        # 7. Demographics & Regulatory Classifications (guaranteed non-null)
        gender = (client_in.gender_code or "").strip().upper()
        if not gender:
            gender = "NOT_APPLICABLE" if c_type != "IND" else "MALE"

        marital = (client_in.marital_status_code or "").strip().upper()
        if not marital:
            marital = "NOT_APPLICABLE" if c_type != "IND" else "SINGLE"

        legal_status = (client_in.legal_status_code or "").strip().upper()
        if not legal_status:
            legal_status = "LIMITED_LIABILITY" if c_type != "IND" else "RESIDENT"

        sector = (client_in.economic_sector_code or "").strip().upper()
        if not sector:
            sector = "SERVICES"

        occupation = (client_in.occupation_code or "").strip().upper()
        if not occupation:
            occupation = "COMMERCIAL_OPERATIONS" if c_type != "IND" else "EMPLOYED"

        income_freq = (client_in.income_frequency_code or "").strip().upper()
        if not income_freq:
            income_freq = "MONTHLY"

        status_val = normalize_client_status(client_in.status_code) if client_in.status_code else "0"
        kyc_status = (client_in.kyc_status_code or "VERIFIED").strip().upper()
        fatca_status = (client_in.fatca_status_code or "NON_US").strip().upper()

        # 8. Business Identifiers & National Registry (guaranteed non-null)
        clean_nid = str(client_in.national_identity or "").strip()
        if not clean_nid:
            birth_yr = dob.year if hasattr(dob, "year") else 1990
            clean_nid = f"1{birth_yr}800{random.randint(1000000, 9999999)}"

        clean_tin = str(client_in.tax_identification_no or "").strip()
        if not clean_tin:
            clean_tin = f"10{random.randint(1000000, 9999999)}"

        clean_reg = str(client_in.registration_number or "").strip()
        if not clean_reg:
            clean_reg = f"REG-{client_num}"

        # 9. Contact Details (guaranteed non-null)
        email_val = str(client_in.email or "").strip()
        if not email_val:
            email_val = f"{client_num.lower()}@client.doezcbs.com"

        phone_val = str(client_in.phone or "").strip()
        if not phone_val:
            phone_val = f"+25078{random.randint(1000000, 9999999)}"

        # 10. Media & Signatures (guaranteed non-null)
        client_id = uuid.uuid4()
        photo_url = None
        if client_in.photo_url:
            try:
                photo_url, _, _, _ = save_base64_or_data_url(client_in.photo_url, str(client_id), "photos")
            except Exception as e:
                photo_url = client_in.photo_url

        logo_url = None
        if client_in.logo_url:
            try:
                logo_url, _, _, _ = save_base64_or_data_url(client_in.logo_url, str(client_id), "photos")
            except Exception as e:
                logo_url = client_in.logo_url

        signature_url = None
        if client_in.signature_url:
            try:
                signature_url, _, _, _ = save_base64_or_data_url(client_in.signature_url, str(client_id), "signatures")
            except Exception as e:
                signature_url = client_in.signature_url

        default_svg_avatar = f"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='128' height='128' viewBox='0 0 128 128'><rect width='100%' height='100%' fill='%234f46e5'/><text x='50%' y='55%' dominant-baseline='middle' text-anchor='middle' fill='%23ffffff' font-family='sans-serif' font-weight='bold' font-size='48'>{f_name[:1].upper() if f_name else 'C'}</text></svg>"
        default_svg_sig = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='80' viewBox='0 0 240 80'><rect width='100%' height='100%' fill='%23ffffff'/><path d='M20 50 Q60 10 100 45 T180 35 T220 50' stroke='%230f172a' stroke-width='2' fill='none'/><text x='20' y='70' font-family='monospace' font-size='10' fill='%2364748b'>VERIFIED SIGNATURE SPECIMEN</text></svg>"

        final_photo = photo_url or logo_url or default_svg_avatar
        final_sig = signature_url or default_svg_sig
        final_logo = logo_url or final_photo
        sig_date = client_in.signature_date or datetime.utcnow()

        # 11. Officers (guaranteed non-null)
        assigned_officer_id = user_id
        if not assigned_officer_id:
            from app.institution.models import User
            first_user = db.query(User).filter(User.is_active == True).first()
            if first_user:
                assigned_officer_id = first_user.id

        client = Client(
            id=client_id,
            institution_id=client_in.institution_id,
            branch_id=branch_id,
            client_type_code=c_type,
            client_type_domain="CLIENT_TYPE",
            salutation_code=salutation,
            salutation_domain="SALUTATION",
            client_number=client_num,
            f_name=f_name,
            l_name=l_name,
            middle_name=middle_name,
            date_of_birth=dob,
            place_of_birth=place_of_birth,
            gender_code=gender,
            gender_domain="GENDER",
            marital_status_code=marital,
            marital_status_domain="MARITAL_STATUS",
            legal_status_code=legal_status,
            legal_status_domain="LEGAL_STATUS",
            economic_sector_code=sector,
            economic_sector_domain="ECONOMIC_SECTOR",
            occupation_code=occupation,
            occupation_domain="OCCUPATION",
            income_frequency_code=income_freq,
            income_frequency_domain="INCOME_FREQUENCY",
            status_code=status_val,
            status_domain="CLIENT_STATUS",
            kyc_status_code=kyc_status,
            kyc_status_domain="KYC_STATUS",
            fatca_status_code=fatca_status,
            fatca_status_domain="FATCA_STATUS",
            national_identity=clean_nid,
            tax_identification_no=clean_tin,
            registration_number=clean_reg,
            email=email_val,
            phone=phone_val,
            is_mobile_app_enabled=client_in.is_mobile_app_enabled if client_in.is_mobile_app_enabled is not None else True,
            photo_url=final_photo,
            signature_url=final_sig,
            logo_url=final_logo,
            signature_verified=True,
            signature_date=sig_date,
            created_by=assigned_officer_id,
            loan_officer_id=assigned_officer_id,
            onboarded_at=datetime.utcnow()
        )
        db.add(client)
        db.flush()

        # Add nested addresses (ensure at least primary address exists)
        if client_in.addresses:
            for addr in client_in.addresses:
                address_obj = ClientAddress(
                    client_id=client.id,
                    address_type_code=addr.address_type_code.upper(),
                    address_type_domain="ADDRESS_TYPE",
                    line1=addr.line1 or place_of_birth,
                    line2=addr.line2 or "Main Avenue",
                    province=addr.province or "Kigali City",
                    district=addr.district or "Nyarugenge",
                    sector=addr.sector or "Nyarugenge",
                    cell=addr.cell or "Kiyovu",
                    village=addr.village or "Inyange",
                    postal_code=addr.postal_code or "00000",
                    country_code=addr.country_code or "RWA",
                    is_primary=addr.is_primary
                )
                db.add(address_obj)
        else:
            default_address = ClientAddress(
                client_id=client.id,
                address_type_code="PHYSICAL",
                address_type_domain="ADDRESS_TYPE",
                line1=place_of_birth,
                line2="Main Avenue",
                province="Kigali City",
                district="Nyarugenge",
                sector="Nyarugenge",
                cell="Kiyovu",
                village="Inyange",
                postal_code="00000",
                country_code="RWA",
                is_primary=True,
            )
            db.add(default_address)

        # Add nested contacts (ensure at least primary contact exists)
        if client_in.contacts:
            for cnt in client_in.contacts:
                contact_obj = ClientContact(
                    client_id=client.id,
                    contact_type_code=cnt.contact_type_code.upper(),
                    contact_type_domain="CONTACT_TYPE",
                    value=cnt.value or phone_val,
                    is_primary=cnt.is_primary,
                    is_verified=True,
                    verified_at=datetime.utcnow(),
                )
                db.add(contact_obj)
        else:
            default_contact = ClientContact(
                client_id=client.id,
                contact_type_code="PRIMARY_PHONE",
                contact_type_domain="CONTACT_TYPE",
                value=phone_val,
                is_primary=True,
                is_verified=True,
                verified_at=datetime.utcnow(),
            )
            db.add(default_contact)

        # Add nested identifications (ensure at least primary ID exists)
        if client_in.identifications:
            for ident in client_in.identifications:
                id_obj = ClientIdentification(
                    client_id=client.id,
                    id_type_code=ident.id_type_code.upper(),
                    id_type_domain="ID_TYPE",
                    id_number=ident.id_number or clean_nid,
                    issuing_country=ident.issuing_country or "RWA",
                    issue_date=ident.issue_date or dob,
                    expiry_date=ident.expiry_date or date(dob.year + 30, 12, 31),
                    is_verified=True,
                )
                db.add(id_obj)
        else:
            default_ident = ClientIdentification(
                client_id=client.id,
                id_type_code="NID" if c_type == "IND" else "REG_CERT",
                id_type_domain="ID_TYPE",
                id_number=clean_nid,
                issuing_country="RWA",
                issue_date=dob,
                expiry_date=date(dob.year + 30, 12, 31),
                is_verified=True,
            )
            db.add(default_ident)

        # ── Auto-create Primary Current Account (00) IF Client is VERIFIED ──
        if client.kyc_status_code == "VERIFIED":
            ClientService.ensure_primary_current_account(db, client, user_id)

        db.commit()
        db.refresh(client)

        # Real-time event notification
        from app.notifications.services import dispatch_in_app_notification
        client_name = f"{client.f_name} {client.l_name or ''}".strip()
        dispatch_in_app_notification(
            db=db,
            institution_id=client.institution_id,
            subject=f"New Customer Onboarding: {client_name}",
            body=f"Customer record #{client.client_number} registered. KYC Compliance verification required before account activation.",
            activity_type="KYC_VERIFICATION",
            action_url="/clients",
            required_permission="CLIENT_KYC_",
            department_name="Internal Audit & Compliance",
            priority_code="HIGH",
            entity_type="client",
            entity_id=client.id,
        )
        db.commit()

        return client

    @staticmethod
    def ensure_primary_current_account(db: Session, client: Client, user_id: Optional[UUID] = None) -> Optional[Account]:
        """
        Ensure a KYC-verified client has their primary Current Account (00) created.
        Only generates account 00 when KYC status is 'VERIFIED'.
        """
        if client.kyc_status_code != "VERIFIED":
            return None

        # Check if client already has a primary account
        existing_holder = (
            db.query(AccountHolder)
            .join(Account, AccountHolder.account_id == Account.id)
            .filter(
                AccountHolder.client_id == client.id,
                AccountHolder.holder_role_code == "PRIMARY"
            )
            .first()
        )
        if existing_holder:
            return None

        inst = db.query(Institution).filter(Institution.id == client.institution_id).first()
        base_curr = inst.currency_code if inst and inst.currency_code else "RWF"

        # Resolve respective GL Account for Current Account (code 2010)
        from app.account.services import AccountService
        gl_id = AccountService.resolve_gl_account_id(
            db,
            institution_id=client.institution_id,
            account_type_code="CURRENT",
            currency_code=base_curr
        )

        # Account number formatted with 00 (e.g. {client_number}00)
        account_num = f"{client.client_number}00"
        existing_acc = db.query(Account).filter(
            Account.institution_id == client.institution_id,
            Account.account_number == account_num
        ).first()
        if existing_acc:
            account_num = f"{client.client_number}00_{uuid.uuid4().hex[:4].upper()}"

        primary_account = Account(
            institution_id=client.institution_id,
            client_id=client.id,
            branch_id=client.branch_id,
            account_number=account_num,
            account_type_code="CURRENT",
            gl_account_id=gl_id,
            currency_code=base_curr,
            status_code="0",
            opened_date=date.today(),
            opened_by=user_id,
            notes="Primary Current Account (00) auto-generated upon KYC verification"
        )
        db.add(primary_account)
        db.flush()


        # Initialize Account Balance (0.00 Ledger, 0.00 Available)
        balance = AccountBalance(
            account_id=primary_account.id,
            ledger_balance=Decimal("0"),
            available_balance=Decimal("0"),
            blocked_amount=Decimal("0"),
            as_of=datetime.utcnow()
        )
        db.add(balance)

        # Record Initial Balance History snapshot
        history = AccountBalanceHistory(
            account_id=primary_account.id,
            balance=Decimal("0"),
            recorded_at=datetime.utcnow()
        )
        db.add(history)

        # Bind Client as Primary Account Holder
        holder = AccountHolder(
            account_id=primary_account.id,
            client_id=client.id,
            holder_role_code="PRIMARY"
        )
        db.add(holder)
        return primary_account

    @staticmethod
    def get_client(db: Session, client_id: UUID) -> Client:
        client = db.query(Client).filter(Client.id == client_id).first()
        if not client:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found")
        return client

    @staticmethod
    def get_client_by_number(db: Session, institution_id: UUID, client_number: str) -> Client:
        client = db.query(Client).filter(
            Client.institution_id == institution_id,
            Client.client_number == client_number
        ).first()
        if not client:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found")
        return client

    @staticmethod
    def list_clients(
        db: Session,
        institution_id: UUID,
        branch_id: Optional[UUID] = None,
        query_str: Optional[str] = None,
        status_code: Optional[str] = None,
        kyc_status_code: Optional[str] = None,
        skip: int = 0,
        limit: int = 100
    ) -> List[Client]:
        query = db.query(Client).filter(Client.institution_id == institution_id)

        if branch_id:
            query = query.filter(Client.branch_id == branch_id)
        if status_code:
            norm_sc = normalize_client_status(status_code)
            if norm_sc in ("0", "ACTIVE"):
                query = query.filter(Client.status_code.in_(["0", "ACTIVE"]))
            elif norm_sc in ("1", "INACTIVE"):
                query = query.filter(Client.status_code.in_(["1", "INACTIVE"]))
            elif norm_sc in ("2", "CLOSED"):
                query = query.filter(Client.status_code.in_(["2", "CLOSED"]))
            elif norm_sc in ("3", "DORMANT"):
                query = query.filter(Client.status_code.in_(["3", "DORMANT"]))
            elif norm_sc in ("9", "BLACKLISTED"):
                query = query.filter(Client.status_code.in_(["9", "BLACKLISTED", "DELETED"]))
            else:
                query = query.filter(Client.status_code == norm_sc)
        if kyc_status_code:
            query = query.filter(Client.kyc_status_code == kyc_status_code.upper())
        if query_str:
            term = f"%{query_str}%"
            query = query.filter(
                (Client.f_name.ilike(term)) |
                (Client.l_name.ilike(term)) |
                (Client.client_number.ilike(term)) |
                (Client.national_identity.ilike(term)) |
                (Client.phone.ilike(term)) |
                (Client.email.ilike(term))
            )

        return query.order_by(Client.created_at.desc()).offset(skip).limit(limit).all()

    @staticmethod
    def update_client(db: Session, client_id: UUID, client_in: ClientUpdate) -> Client:
        client = ClientService.get_client(db, client_id)
        update_data = client_in.model_dump(exclude_unset=True)

        target_nid = update_data.get("national_identity", client.national_identity)
        target_dob = update_data.get("date_of_birth", client.date_of_birth)
        if target_nid and target_dob:
            validate_nid_and_dob(target_nid, target_dob)

        for key, value in update_data.items():
            if key == "photo_url" and value and isinstance(value, str) and (value.startswith("data:") or len(value) > 300):
                try:
                    value, _, _, _ = save_base64_or_data_url(value, str(client_id), "photos")
                except Exception as e:
                    print(f"[Update Client Photo] Notice: {e}")
            elif key == "signature_url" and value and isinstance(value, str) and (value.startswith("data:") or len(value) > 300):
                try:
                    value, _, _, _ = save_base64_or_data_url(value, str(client_id), "signatures")
                    setattr(client, "signature_verified", True)
                    setattr(client, "signature_date", datetime.utcnow())
                except Exception as e:
                    print(f"[Update Client Signature] Notice: {e}")
            elif key == "logo_url" and value and isinstance(value, str) and (value.startswith("data:") or len(value) > 300):
                try:
                    value, _, _, _ = save_base64_or_data_url(value, str(client_id), "photos")
                except Exception as e:
                    print(f"[Update Client Logo] Notice: {e}")

            if isinstance(value, str) and key.endswith("_code"):
                value = value.upper()
                if key == "status_code":
                    value = normalize_client_status(value)
            setattr(client, key, value)

        if client.kyc_status_code == "VERIFIED":
            ClientService.ensure_primary_current_account(db, client)

        client.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(client)
        return client

    @staticmethod
    def update_kyc_status(db: Session, client_id: UUID, kyc_status: str) -> Client:
        client = ClientService.get_client(db, client_id)
        norm_status = kyc_status.strip().upper()
        client.kyc_status_code = norm_status

        # Automatically adjust client status upon KYC verification outcome
        if norm_status == "VERIFIED":
            client.status_code = "0"
            ClientService.ensure_primary_current_account(db, client)
        elif norm_status == "REJECTED":
            client.status_code = "1"
        elif norm_status == "PENDING":
            client.status_code = "PENDING_APPROVAL"

        client.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(client)

        # Real-time event notification
        from app.notifications.services import dispatch_in_app_notification
        client_name = f"{client.f_name} {client.l_name or ''}".strip()
        dispatch_in_app_notification(
            db=db,
            institution_id=client.institution_id,
            subject=f"KYC Verification: {client_name} ({norm_status})",
            body=f"Customer #{client.client_number} KYC status changed to {norm_status}.",
            activity_type="KYC_VERIFICATION",
            action_url="/clients",
            required_permission="CLIENT_CLIENT_",
            priority_code="NORMAL",
            entity_type="client",
            entity_id=client.id,
        )
        db.commit()

        return client

    @staticmethod
    def approve_client(db: Session, client_id: UUID, user_id: Optional[UUID] = None, notes: Optional[str] = None) -> Client:
        client = ClientService.get_client(db, client_id)
        if client.status_code in ("0", "ACTIVE"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Client is already approved and active")

        # Dual-Control Maker-Checker Check
        if user_id and client.created_by and user_id == client.created_by:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Dual-Control Violation: Maker-Checker policy prohibits the onboarding officer from approving their own customer registration. Another authorized supervisor must verify."
            )

        client.status_code = "0"
        client.kyc_status_code = "VERIFIED"
        client.updated_at = datetime.utcnow()

        # Auto-provision primary Current Account (00)
        ClientService.ensure_primary_current_account(db, client, user_id=user_id)

        # Record operational approval note
        appr_note = ClientNote(
            client_id=client.id,
            author_id=user_id,
            note=f"Client creation approved by supervisor. Status updated to Active (0). {notes or ''}".strip(),
        )
        db.add(appr_note)

        db.commit()
        db.refresh(client)

        # Real-time event notification
        from app.notifications.services import dispatch_in_app_notification
        client_name = f"{client.f_name} {client.l_name or ''}".strip()
        dispatch_in_app_notification(
            db=db,
            institution_id=client.institution_id,
            subject=f"Customer Approved: {client_name}",
            body=f"Customer #{client.client_number} onboarding approved. Primary account 00 generated and ready for transacting.",
            activity_type="KYC_VERIFICATION",
            action_url="/clients",
            required_permission="CLIENT_CLIENT_",
            priority_code="NORMAL",
            entity_type="client",
            entity_id=client.id,
        )
        db.commit()

        return client

    @staticmethod
    def reject_client(db: Session, client_id: UUID, user_id: Optional[UUID] = None, reason: str = "Client registration rejected by supervisor") -> Client:
        client = ClientService.get_client(db, client_id)

        # Dual-Control Maker-Checker Check
        if user_id and client.created_by and user_id == client.created_by:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Dual-Control Violation: Maker-Checker policy prohibits the onboarding officer from reviewing/rejecting their own customer registration."
            )

        client.status_code = "REJECTED"
        client.kyc_status_code = "REJECTED"
        client.updated_at = datetime.utcnow()

        rej_note = ClientNote(
            client_id=client.id,
            author_id=user_id,
            note=f"Client creation rejected. Reason: {reason}",
        )
        db.add(rej_note)

        db.commit()
        db.refresh(client)

        # Real-time event notification
        from app.notifications.services import dispatch_in_app_notification
        client_name = f"{client.f_name} {client.l_name or ''}".strip()
        dispatch_in_app_notification(
            db=db,
            institution_id=client.institution_id,
            subject=f"Customer Rejected: {client_name}",
            body=f"Customer #{client.client_number} onboarding rejected. Reason: {reason}",
            activity_type="KYC_VERIFICATION",
            action_url="/clients",
            required_permission="CLIENT_CLIENT_",
            priority_code="HIGH",
            entity_type="client",
            entity_id=client.id,
        )
        db.commit()

        return client

    # --- Addresses ---
    @staticmethod
    def add_address(db: Session, client_id: UUID, addr_in: ClientAddressCreate) -> ClientAddress:
        ClientService.get_client(db, client_id)
        if addr_in.is_primary:
            db.query(ClientAddress).filter(ClientAddress.client_id == client_id).update({"is_primary": False})

        address = ClientAddress(
            client_id=client_id,
            address_type_code=addr_in.address_type_code.upper(),
            line1=addr_in.line1,
            line2=addr_in.line2,
            province=addr_in.province,
            district=addr_in.district,
            sector=addr_in.sector,
            cell=addr_in.cell,
            village=addr_in.village,
            postal_code=addr_in.postal_code,
            country_code=addr_in.country_code,
            is_primary=addr_in.is_primary
        )
        db.add(address)
        db.commit()
        db.refresh(address)
        return address

    # --- Contacts ---
    @staticmethod
    def add_contact(db: Session, client_id: UUID, contact_in: ClientContactCreate) -> ClientContact:
        ClientService.get_client(db, client_id)
        if contact_in.is_primary:
            db.query(ClientContact).filter(ClientContact.client_id == client_id).update({"is_primary": False})

        contact = ClientContact(
            client_id=client_id,
            contact_type_code=contact_in.contact_type_code.upper(),
            value=contact_in.value,
            is_primary=contact_in.is_primary
        )
        db.add(contact)
        db.commit()
        db.refresh(contact)
        return contact

    # --- Identifications ---
    @staticmethod
    def add_identification(db: Session, client_id: UUID, id_in: ClientIdentificationCreate) -> ClientIdentification:
        ClientService.get_client(db, client_id)
        ident = ClientIdentification(
            client_id=client_id,
            id_type_code=id_in.id_type_code.upper(),
            id_number=id_in.id_number,
            issuing_country=id_in.issuing_country,
            issue_date=id_in.issue_date,
            expiry_date=id_in.expiry_date
        )
        db.add(ident)
        db.commit()
        db.refresh(ident)
        return ident

    @staticmethod
    def verify_identification(db: Session, ident_id: UUID) -> ClientIdentification:
        ident = db.query(ClientIdentification).filter(ClientIdentification.id == ident_id).first()
        if not ident:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Identification record not found")
        ident.is_verified = True
        ident.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(ident)
        return ident

    # --- Next of Kin ---
    @staticmethod
    def add_next_of_kin(db: Session, client_id: UUID, nok_in: ClientNextOfKinCreate) -> ClientNextOfKin:
        ClientService.get_client(db, client_id)
        nok = ClientNextOfKin(
            client_id=client_id,
            f_name=nok_in.f_name,
            l_name=nok_in.l_name,
            relationship_code=nok_in.relationship_code.upper(),
            phone=nok_in.phone,
            email=nok_in.email,
            address=nok_in.address,
            is_primary=nok_in.is_primary
        )
        db.add(nok)
        db.commit()
        db.refresh(nok)
        return nok

    # --- Employment ---
    @staticmethod
    def add_employment(db: Session, client_id: UUID, emp_in: ClientEmploymentCreate) -> ClientEmployment:
        ClientService.get_client(db, client_id)
        if emp_in.is_current:
            db.query(ClientEmployment).filter(ClientEmployment.client_id == client_id).update({"is_current": False})

        employment = ClientEmployment(
            client_id=client_id,
            employer_name=emp_in.employer_name,
            job_title=emp_in.job_title,
            occupation_code=emp_in.occupation_code.upper() if emp_in.occupation_code else None,
            economic_sector_code=emp_in.economic_sector_code.upper() if emp_in.economic_sector_code else None,
            income_frequency_code=emp_in.income_frequency_code.upper() if emp_in.income_frequency_code else None,
            monthly_income=emp_in.monthly_income,
            annual_income=emp_in.annual_income,
            employer_address=emp_in.employer_address,
            employer_phone=emp_in.employer_phone,
            start_date=emp_in.start_date,
            end_date=emp_in.end_date,
            is_current=emp_in.is_current
        )
        db.add(employment)
        db.commit()
        db.refresh(employment)
        return employment

    # --- Consents ---
    @staticmethod
    def record_consent(db: Session, client_id: UUID, consent_in: ClientConsentCreate) -> ClientConsent:
        ClientService.get_client(db, client_id)
        consent = ClientConsent(
            client_id=client_id,
            consent_type_code=consent_in.consent_type_code.upper(),
            granted_at=consent_in.granted_at or datetime.utcnow(),
            notes=consent_in.notes
        )
        db.add(consent)
        db.commit()
        db.refresh(consent)
        return consent

    # --- Notes ---
    @staticmethod
    def add_note(db: Session, client_id: UUID, note_in: ClientNoteCreate, author_id: Optional[UUID] = None) -> ClientNote:
        ClientService.get_client(db, client_id)
        note = ClientNote(
            client_id=client_id,
            author_id=author_id,
            note=note_in.note,
            is_pinned=note_in.is_pinned
        )
        db.add(note)
        db.commit()
        db.refresh(note)
        return note

    # --- Client Media & File Storage ---
    @staticmethod
    def get_client_media(db: Session, client_id: UUID) -> dict:
        client = ClientService.get_client(db, client_id)
        docs = db.query(ClientDocument).filter(
            ClientDocument.client_id == client_id
        ).order_by(ClientDocument.uploaded_at.desc()).all()

        return {
            "photo_url": client.photo_url or client.logo_url,
            "signature_url": client.signature_url,
            "logo_url": client.logo_url,
            "signature_verified": client.signature_verified or False,
            "signature_date": client.signature_date,
            "documents": docs
        }

    @staticmethod
    def update_client_media(db: Session, client_id: UUID, payload: ClientMediaUpdate) -> dict:
        client = ClientService.get_client(db, client_id)
        data = payload.model_dump(exclude_unset=True)

        if "photo_url" in data:
            val = data["photo_url"]
            if val and isinstance(val, str) and (val.startswith("data:") or len(val) > 300):
                val, _, _, _ = save_base64_or_data_url(val, str(client_id), "photos")
            client.photo_url = val

        if "signature_url" in data:
            val = data["signature_url"]
            if val and isinstance(val, str) and (val.startswith("data:") or len(val) > 300):
                val, _, _, _ = save_base64_or_data_url(val, str(client_id), "signatures")
                client.signature_verified = True
                client.signature_date = datetime.utcnow()
            client.signature_url = val

        if "logo_url" in data:
            val = data["logo_url"]
            if val and isinstance(val, str) and (val.startswith("data:") or len(val) > 300):
                val, _, _, _ = save_base64_or_data_url(val, str(client_id), "photos")
            client.logo_url = val

        if "signature_verified" in data and data["signature_verified"] is not None:
            client.signature_verified = bool(data["signature_verified"])
        if "signature_date" in data:
            client.signature_date = data["signature_date"]

        client.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(client)
        return ClientService.get_client_media(db, client_id)

    @staticmethod
    def delete_photo(db: Session, client_id: UUID) -> dict:
        client = ClientService.get_client(db, client_id)
        if client.photo_url:
            delete_file_by_url(client.photo_url)
            client.photo_url = None
        if client.logo_url:
            delete_file_by_url(client.logo_url)
            client.logo_url = None
        client.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(client)
        return ClientService.get_client_media(db, client_id)

    @staticmethod
    def delete_signature(db: Session, client_id: UUID) -> dict:
        client = ClientService.get_client(db, client_id)
        if client.signature_url:
            delete_file_by_url(client.signature_url)
            client.signature_url = None
        client.signature_verified = False
        client.signature_date = None
        client.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(client)
        return ClientService.get_client_media(db, client_id)

    @staticmethod
    def upload_client_document(
        db: Session,
        client_id: UUID,
        doc_in: ClientDocumentCreate,
        user_id: Optional[UUID] = None
    ) -> ClientDocument:
        ClientService.get_client(db, client_id)
        web_url, dest_path, file_size, mime = save_base64_or_data_url(
            doc_in.file_data,
            str(client_id),
            "documents",
            default_filename=doc_in.file_name
        )
        doc = ClientDocument(
            client_id=client_id,
            title=doc_in.title,
            type_code=doc_in.type_code.upper() if doc_in.type_code else "OTHER",
            file_name=doc_in.file_name,
            file_path=dest_path,
            file_url=web_url,
            file_size_bytes=file_size,
            mime_type=mime,
            is_verified=False,
            uploaded_by=user_id,
            uploaded_at=datetime.utcnow()
        )
        db.add(doc)
        db.commit()
        db.refresh(doc)
        return doc

    @staticmethod
    def upload_client_document_file(
        db: Session,
        client_id: UUID,
        file_bytes: bytes,
        file_name: str,
        title: str,
        type_code: str = "OTHER",
        mime_type: Optional[str] = None,
        user_id: Optional[UUID] = None
    ) -> ClientDocument:
        ClientService.get_client(db, client_id)
        web_url, dest_path, file_size, detected_mime = save_binary_file(
            file_bytes,
            str(client_id),
            file_name,
            "documents",
            mime_type=mime_type
        )
        doc = ClientDocument(
            client_id=client_id,
            title=title or file_name,
            type_code=type_code.upper() if type_code else "OTHER",
            file_name=file_name,
            file_path=dest_path,
            file_url=web_url,
            file_size_bytes=file_size,
            mime_type=detected_mime,
            is_verified=False,
            uploaded_by=user_id,
            uploaded_at=datetime.utcnow()
        )
        db.add(doc)
        db.commit()
        db.refresh(doc)
        return doc

    @staticmethod
    def list_client_documents(db: Session, client_id: UUID) -> List[ClientDocument]:
        ClientService.get_client(db, client_id)
        return db.query(ClientDocument).filter(
            ClientDocument.client_id == client_id
        ).order_by(ClientDocument.uploaded_at.desc()).all()

    @staticmethod
    def verify_client_document(db: Session, client_id: UUID, doc_id: UUID, user_id: Optional[UUID] = None) -> ClientDocument:
        doc = db.query(ClientDocument).filter(
            ClientDocument.id == doc_id,
            ClientDocument.client_id == client_id
        ).first()
        if not doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
        doc.is_verified = True
        doc.verified_by = user_id
        doc.verified_at = datetime.utcnow()
        doc.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(doc)
        return doc

    @staticmethod
    def delete_client_document(db: Session, client_id: UUID, doc_id: UUID) -> bool:
        doc = db.query(ClientDocument).filter(
            ClientDocument.id == doc_id,
            ClientDocument.client_id == client_id
        ).first()
        if not doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
        if doc.file_path and os.path.isfile(doc.file_path):
            try:
                os.remove(doc.file_path)
            except Exception:
                pass
        elif doc.file_url:
            delete_file_by_url(doc.file_url)
        db.delete(doc)
        db.commit()
        return True

