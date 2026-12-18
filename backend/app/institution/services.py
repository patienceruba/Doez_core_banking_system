import uuid
import hashlib
from uuid import UUID
from datetime import datetime
from typing import List, Optional, Dict, Any
from sqlalchemy.orm import Session
from fastapi import HTTPException, status
from app.institution.models import (
    LookupValue, Institution, InstitutionSetting,
    Department, Branch, Employee, User, UserGLAccount,
    UserBranch, Role, Permission, UserRole, RolePermission,
    AuditLog, LoginHistory
)
from app.gl.models import ChartOfAccount
from app.institution.schemas import (
    LookupValueCreate, InstitutionCreate, InstitutionUpdate,
    InstitutionSettingCreate,
    DepartmentCreate, DepartmentUpdate,
    BranchCreate, BranchUpdate,
    EmployeeCreate, EmployeeUpdate,
    UserCreate, UserUpdate,
    StaffUserOnboardCreate, StaffUserDetailResponse, StaffUserUpdate, UserGLAccountItem,
    RoleCreate
)

from app.auth.core import hash_password, verify_password


AVAILABLE_SYSTEM_MODULES: List[Dict[str, Any]] = [
    {
        "code": "TELLER",
        "name": "Teller & Cash Operations",
        "description": "Teller cash drawers, vault cash flows, counter deposit/withdrawal operations, till reconciliation.",
        "icon": "🏧",
        "category": "Front Desk & Operations",
        "route": "/teller",
        "is_core": False,
    },
    {
        "code": "CLIENTS",
        "name": "Clients & KYC Management",
        "description": "Customer onboarding, identity verification tiers, corporate/individual profiles, biometric KYC.",
        "icon": "👥",
        "category": "Front Desk & Operations",
        "route": "/clients",
        "is_core": True,
    },
    {
        "code": "ACCOUNTS",
        "name": "CASA Accounts & Balances",
        "description": "Savings and current account lifecycles, balance enquiries, ledger holds, account statements.",
        "icon": "💳",
        "category": "Front Desk & Operations",
        "route": "/accounts",
        "is_core": True,
    },
    {
        "code": "DEPOSITS",
        "name": "Savings & Term Deposits",
        "description": "Fixed deposit contracts, term deposit products, maturity roll-overs, interest accrual rules.",
        "icon": "🏦",
        "category": "Products & Lending",
        "route": "/deposits",
        "is_core": False,
    },
    {
        "code": "LOANS",
        "name": "Loans & Credit Facilities",
        "description": "Credit facility origination, collateral management, repayment schedules, PAR & arrears recovery.",
        "icon": "💸",
        "category": "Products & Lending",
        "route": "/loans",
        "is_core": False,
    },
    {
        "code": "GL",
        "name": "General Ledger & Accounting",
        "description": "Multi-currency Chart of Accounts (COA), manual and automated double-entry journal postings.",
        "icon": "📊",
        "category": "Finance & Accounting",
        "route": "/gl",
        "is_core": True,
    },
    {
        "code": "EOD",
        "name": "End of Day (EOD) Processing",
        "description": "Automated batch settlement, daily interest accruals, dormant account processing, cutoff audit.",
        "icon": "🌙",
        "category": "Finance & Accounting",
        "route": "/eod",
        "is_core": False,
    },
    {
        "code": "REPORTS",
        "name": "Financial & Regulatory Reports",
        "description": "Trial balance, Balance sheet, P&L, Prudential liquidity, Central bank regulatory returns.",
        "icon": "📈",
        "category": "Finance & Accounting",
        "route": "/reports",
        "is_core": False,
    },
    {
        "code": "CURRENCIES",
        "name": "Foreign Exchange (FX) & Currencies",
        "description": "Multi-currency registry, denominations, real-time ExchangeRate-API feeds, FX converter.",
        "icon": "💱",
        "category": "System & Administration",
        "route": "/currencies",
        "is_core": False,
    },
    {
        "code": "USERS",
        "name": "Staff & User Management",
        "description": "Bank staff accounts, department assignments, security credentials, active session tracking.",
        "icon": "👥",
        "category": "System & Administration",
        "route": "/users",
        "is_core": True,
    },
    {
        "code": "PERMISSIONS",
        "name": "Department Permissions & RBAC",
        "description": "Granular department-level matrix access control, role overrides, compliance enforcement.",
        "icon": "🛡️",
        "category": "System & Administration",
        "route": "/permissions",
        "is_core": True,
    },
    {
        "code": "BRANCHES",
        "name": "Branch Network Management",
        "description": "Multi-branch hierarchy, branch vault limits, regional operations management.",
        "icon": "🏢",
        "category": "System & Administration",
        "route": "/branches",
        "is_core": False,
    },
    {
        "code": "LOOKUPS",
        "name": "System Lookups & Codes",
        "description": "Dynamic domain reference lookups, operational codes, and system parameters.",
        "icon": "📋",
        "category": "System & Administration",
        "route": "/lookups",
        "is_core": True,
    },
    {
        "code": "PROVISIONING",
        "name": "Loan Loss Provisioning (IFRS 9 / BNR)",
        "description": "ECL Stage 1/2/3 staging, BNR regulatory classification matrices, automated impairment calculations, and reserve entries.",
        "icon": "📉",
        "category": "Products & Lending",
        "route": "/provisioning",
        "is_core": False,
    },
    {
        "code": "PAYMENTS",
        "name": "Transfers & Payments (RSwitch eCash)",
        "description": "Interbank electronic fund transfers via RSwitch (eCash national switch), customer payment orders, and CBS account-to-account book transfers.",
        "icon": "💸",
        "category": "Front Desk & Operations",
        "route": "/payments",
        "is_core": False,
    },
    {
        "code": "CHEQUES",
        "name": "Cheques & Clearing",
        "description": "Cheque book requests, registration & issuance, leaf lifecycle tracking, inward/outward clearing, and stop-payment instructions.",
        "icon": "🧾",
        "category": "Front Desk & Operations",
        "route": "/cheques",
        "is_core": False,
    },
    {
        "code": "ATM",
        "name": "ATM Terminals & Cards",
        "description": "ATM terminal fleet monitoring, cash cassette replenishment, debit card issuance, PIN/status controls, and switch settlement.",
        "icon": "💳",
        "category": "Front Desk & Operations",
        "route": "/atm",
        "is_core": False,
    },
    {
        "code": "RECONCILIATION",
        "name": "Bank & Statement Reconciliation",
        "description": "Automated matching engine, internal vs external account pairings, batch reconciliation settlement, and exception adjustments.",
        "icon": "⚖️",
        "category": "Finance & Accounting",
        "route": "/reconciliation",
        "is_core": False,
    },
    {
        "code": "DOCUMENTS",
        "name": "Document Management System (DMS)",
        "description": "Centralized KYC document vault, customer ID attachments, file versioning, and document approval/rejection verification workflows.",
        "icon": "📁",
        "category": "System & Administration",
        "route": "/documents",
        "is_core": False,
    },
    {
        "code": "NOTIFICATIONS",
        "name": "Notification & Alert Hub",
        "description": "Automated customer SMS & Email transaction alerts, broadcast campaign templates, delivery queue monitoring, and dispatch logs.",
        "icon": "🔔",
        "category": "System & Administration",
        "route": "/notifications",
        "is_core": False,
    },
    {
        "code": "FACE_AUTH",
        "name": "Biometric Face Recognition & 3D Liveness Auth",
        "description": "3D multi-angle biometric face authentication, liveness detection, passwordless staff sign-in, and transaction biometric authorization.",
        "icon": "🎭",
        "category": "Security & Biometrics",
        "route": "/login",
        "is_core": False,
    },
    {
        "code": "SECURITY",
        "name": "Security Audits & Access Logs",
        "description": "Enterprise audit trails, real-time HTTP request logging, IP access controls, and forensic security logging.",
        "icon": "🛡️",
        "category": "Security & Biometrics",
        "route": "/security/access-logs",
        "is_core": False,
    },
    {
        "code": "INTEGRATION",
        "name": "Integrations & External APIs",
        "description": "Core banking webhook triggers, third-party fintech API keys, payment aggregators, and external gateways.",
        "icon": "🔌",
        "category": "System & Administration",
        "route": "/integrations",
        "is_core": False,
    },
    {
        "code": "LICENSING",
        "name": "Cryptographic Licensing & Node Lock",
        "description": "On-premise hardware node locking, cryptographic activation keys, module subscriptions, and capacity enforcement.",
        "icon": "🔐",
        "category": "System & Administration",
        "route": "/licensing",
        "is_core": True,
    },
]

ALL_MODULE_CODES = [m["code"] for m in AVAILABLE_SYSTEM_MODULES]


class InstitutionService:
    @staticmethod
    def list_available_modules() -> List[Dict[str, Any]]:
        return AVAILABLE_SYSTEM_MODULES

    # --- Lookups ---
    @staticmethod
    def get_lookups(db: Session, domain: Optional[str] = None, skip: int = 0, limit: int = 100) -> List[LookupValue]:
        query = db.query(LookupValue)
        if domain:
            query = query.filter(LookupValue.domain == domain.upper())
        return query.order_by(LookupValue.domain, LookupValue.sort_order, LookupValue.name).offset(skip).limit(limit).all()

    @staticmethod
    def create_lookup(db: Session, lookup_in: LookupValueCreate) -> LookupValue:
        existing = db.query(LookupValue).filter(
            LookupValue.domain == lookup_in.domain.upper(),
            LookupValue.code == lookup_in.code.upper()
        ).first()
        if existing:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Lookup code in domain already exists")
        
        lookup = LookupValue(
            domain=lookup_in.domain.upper(),
            code=lookup_in.code.upper(),
            name=lookup_in.name,
            description=lookup_in.description,
            sort_order=lookup_in.sort_order,
            is_active=lookup_in.is_active
        )
        db.add(lookup)
        db.commit()
        db.refresh(lookup)
        return lookup

    # --- Institutions ---
    @staticmethod
    def _attach_license_info(db: Session, inst: Institution) -> Dict[str, Any]:
        from app.licensing.services import check_institution_license_fast

        is_licensed, reason = check_institution_license_fast(db, inst.id)
        license_status_code = "ACTIVE" if is_licensed else "UNLICENSED"
        license_status_label = "Licensed (Active)" if is_licensed else f"Unlicensed ({reason})"

        return {
            "id": inst.id,
            "name": inst.name,
            "code": inst.code,
            "license_number": inst.license_number,
            "currency_code": inst.currency_code,
            "status_code": inst.status_code or "ACTIVE",
            "status_domain": inst.status_domain,
            "logo": inst.logo,
            "address": inst.address,
            "subscribed_modules": inst.subscribed_modules or [],
            "created_at": inst.created_at,
            "updated_at": inst.updated_at,
            "is_licensed": is_licensed,
            "license_status_code": license_status_code,
            "license_status_label": license_status_label
        }

    @staticmethod
    def list_institutions(db: Session, skip: int = 0, limit: int = 100) -> List[Dict[str, Any]]:
        institutions = db.query(Institution).order_by(Institution.name).offset(skip).limit(limit).all()
        return [InstitutionService._attach_license_info(db, inst) for inst in institutions]

    @staticmethod
    def get_institution(db: Session, institution_id: UUID) -> Dict[str, Any]:
        inst = db.query(Institution).filter(Institution.id == institution_id).first()
        if not inst:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found")
        return InstitutionService._attach_license_info(db, inst)

    @staticmethod
    def get_current_institution(db: Session) -> Dict[str, Any]:
        inst = db.query(Institution).first()
        if not inst:
            inst = Institution(
                name="Doez Microfinance Bank",
                code="DOEZ-HQ",
                currency_code="RWF",
                status_code="ACTIVE",
                subscribed_modules=ALL_MODULE_CODES,
            )
            db.add(inst)
            db.commit()
            db.refresh(inst)
        return InstitutionService._attach_license_info(db, inst)

    @staticmethod
    def update_current_institution(db: Session, inst_in: InstitutionUpdate) -> Dict[str, Any]:
        inst = db.query(Institution).first()
        if not inst:
            inst = Institution(
                name=inst_in.name or "Doez Microfinance Bank",
                code=inst_in.code or "DOEZ-HQ",
                currency_code=inst_in.currency_code or "RWF",
                status_code="ACTIVE",
                subscribed_modules=ALL_MODULE_CODES,
            )
            db.add(inst)
            db.commit()
            db.refresh(inst)
        
        update_data = inst_in.model_dump(exclude_unset=True)
        if "currency_code" in update_data and update_data["currency_code"]:
            update_data["currency_code"] = update_data["currency_code"].upper()
        if "status_code" in update_data and update_data["status_code"]:
            update_data["status_code"] = update_data["status_code"].upper()

        for key, value in update_data.items():
            setattr(inst, key, value)
        inst.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(inst)
        return InstitutionService._attach_license_info(db, inst)

    @staticmethod
    def create_institution(db: Session, inst_in: InstitutionCreate) -> Dict[str, Any]:
        # Single-institution enforcement: if an institution exists in DB, update it instead of creating duplicates
        existing = db.query(Institution).first()
        if existing:
            update_data = inst_in.model_dump(exclude_unset=True)
            for key, value in update_data.items():
                if value is not None:
                    setattr(existing, key, value)
            existing.updated_at = datetime.utcnow()
            db.commit()
            db.refresh(existing)
            return InstitutionService._attach_license_info(db, existing)

        modules = inst_in.subscribed_modules if inst_in.subscribed_modules is not None and len(inst_in.subscribed_modules) > 0 else ALL_MODULE_CODES

        inst = Institution(
            name=inst_in.name,
            code=inst_in.code,
            license_number=inst_in.license_number,
            currency_code=inst_in.currency_code.upper() if inst_in.currency_code else "RWF",
            status_code="ACTIVE",
            logo=inst_in.logo,
            address=inst_in.address,
            subscribed_modules=modules,
        )
        db.add(inst)
        db.commit()
        db.refresh(inst)
        return InstitutionService._attach_license_info(db, inst)

    @staticmethod
    def update_institution(db: Session, institution_id: UUID, inst_in: InstitutionUpdate) -> Dict[str, Any]:
        inst = db.query(Institution).filter(Institution.id == institution_id).first()
        if not inst:
            # Fallback to the single institution in DB
            inst = db.query(Institution).first()
        if not inst:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Institution not found")
            
        update_data = inst_in.model_dump(exclude_unset=True)
        if "currency_code" in update_data and update_data["currency_code"]:
            update_data["currency_code"] = update_data["currency_code"].upper()
        if "status_code" in update_data and update_data["status_code"]:
            update_data["status_code"] = update_data["status_code"].upper()

        for key, value in update_data.items():
            setattr(inst, key, value)
        inst.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(inst)
        return InstitutionService._attach_license_info(db, inst)

    # --- Settings ---
    @staticmethod
    def get_settings(db: Session, institution_id: UUID) -> List[InstitutionSetting]:
        InstitutionService.get_institution(db, institution_id)
        return db.query(InstitutionSetting).filter(InstitutionSetting.institution_id == institution_id).all()

    @staticmethod
    def set_setting(db: Session, institution_id: UUID, setting_in: InstitutionSettingCreate) -> InstitutionSetting:
        InstitutionService.get_institution(db, institution_id)
        setting = db.query(InstitutionSetting).filter(
            InstitutionSetting.institution_id == institution_id,
            InstitutionSetting.settings_key == setting_in.settings_key
        ).first()

        if setting:
            setting.settings_value = setting_in.settings_value
            setting.updated_at = datetime.utcnow()
        else:
            setting = InstitutionSetting(
                institution_id=institution_id,
                settings_key=setting_in.settings_key,
                settings_value=setting_in.settings_value
            )
            db.add(setting)

        db.commit()
        db.refresh(setting)
        return setting

    # --- Departments ---
    @staticmethod
    def list_departments(db: Session, institution_id: Optional[UUID] = None) -> List[Department]:
        query = db.query(Department)
        if institution_id:
            query = query.filter(Department.institution_id == institution_id)
        return query.order_by(Department.name).all()

    @staticmethod
    def create_department(db: Session, dept_in: DepartmentCreate) -> Department:
        InstitutionService.get_institution(db, dept_in.institution_id)
        if dept_in.parent_department_id:
            parent = db.query(Department).filter(Department.id == dept_in.parent_department_id).first()
            if not parent:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parent department not found")
        
        dept = Department(
            institution_id=dept_in.institution_id,
            name=dept_in.name,
            parent_department_id=dept_in.parent_department_id,
            token_expiry_minutes=dept_in.token_expiry_minutes or 60,
        )
        db.add(dept)
        db.commit()
        db.refresh(dept)
        return dept

    @staticmethod
    def update_department(db: Session, department_id: UUID, dept_in: DepartmentUpdate) -> Department:
        dept = db.query(Department).filter(Department.id == department_id).first()
        if not dept:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Department not found")
        if dept_in.name is not None:
            dept.name = dept_in.name
        if dept_in.parent_department_id is not None:
            if dept_in.parent_department_id == department_id:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Department cannot be its own parent")
            dept.parent_department_id = dept_in.parent_department_id
        if dept_in.token_expiry_minutes is not None:
            dept.token_expiry_minutes = dept_in.token_expiry_minutes
        db.commit()
        db.refresh(dept)
        return dept

    # --- Branches ---
    @staticmethod
    def list_branches(
        db: Session,
        institution_id: Optional[UUID] = None,
        q: Optional[str] = None,
        status_code: Optional[str] = None
    ) -> List[Branch]:
        query = db.query(Branch)
        if institution_id:
            query = query.filter(Branch.institution_id == institution_id)
        if status_code:
            query = query.filter(Branch.status_code == status_code.upper())
        if q:
            term = f"%{q}%"
            query = query.filter((Branch.name.ilike(term)) | (Branch.code.ilike(term)))
        return query.order_by(Branch.code).all()

    @staticmethod
    def get_branch(db: Session, branch_id: UUID) -> Branch:
        branch = db.query(Branch).filter(Branch.id == branch_id).first()
        if not branch:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Branch not found")
        return branch

    @staticmethod
    def create_branch(db: Session, branch_in: BranchCreate) -> Branch:
        InstitutionService.get_institution(db, branch_in.institution_id)
        existing = db.query(Branch).filter(
            Branch.institution_id == branch_in.institution_id,
            Branch.code == branch_in.code
        ).first()
        if existing:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Branch code already exists in this institution")

        branch = Branch(
            institution_id=branch_in.institution_id,
            name=branch_in.name,
            code=branch_in.code,
            opened_date=branch_in.opened_date or datetime.utcnow(),
            status_code=branch_in.status_code.upper(),
            is_open=branch_in.is_open
        )
        db.add(branch)
        db.commit()
        db.refresh(branch)
        return branch

    @staticmethod
    def update_branch(db: Session, branch_id: UUID, branch_in: BranchUpdate) -> Branch:
        branch = InstitutionService.get_branch(db, branch_id)
        update_data = branch_in.model_dump(exclude_unset=True)
        if "status_code" in update_data and update_data["status_code"]:
            update_data["status_code"] = update_data["status_code"].upper()

        for key, value in update_data.items():
            setattr(branch, key, value)
        branch.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(branch)
        return branch

    # --- Employees ---
    @staticmethod
    def list_employees(db: Session, institution_id: UUID, branch_id: Optional[UUID] = None) -> List[Employee]:
        InstitutionService.get_institution(db, institution_id)
        query = db.query(Employee).filter(Employee.institution_id == institution_id)
        if branch_id:
            query = query.filter(Employee.branch_id == branch_id)
        return query.order_by(Employee.employee_number).all()

    @staticmethod
    def create_employee(db: Session, emp_in: EmployeeCreate) -> Employee:
        InstitutionService.get_institution(db, emp_in.institution_id)
        existing = db.query(Employee).filter(
            Employee.institution_id == emp_in.institution_id,
            Employee.employee_number == emp_in.employee_number
        ).first()
        if existing:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Employee number already exists in this institution")

        if emp_in.national_identity:
            existing_nid = db.query(Employee).filter(Employee.national_identity == emp_in.national_identity).first()
            if existing_nid:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="National identity already exists")

        emp = Employee(
            institution_id=emp_in.institution_id,
            branch_id=emp_in.branch_id,
            department_id=emp_in.department_id,
            employee_number=emp_in.employee_number,
            f_name=emp_in.f_name,
            l_name=emp_in.l_name,
            hire_date=emp_in.hire_date or datetime.utcnow(),
            job_title=emp_in.job_title,
            national_identity=emp_in.national_identity,
            status_code=emp_in.status_code.upper()
        )
        db.add(emp)
        db.commit()
        db.refresh(emp)
        return emp

    @staticmethod
    def update_employee(db: Session, employee_id: UUID, emp_in: EmployeeUpdate) -> Employee:
        emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if not emp:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found")

        if emp_in.f_name is not None:
            emp.f_name = emp_in.f_name.strip()
        if emp_in.l_name is not None:
            emp.l_name = emp_in.l_name.strip() if emp_in.l_name else None
        if emp_in.department_id is not None:
            emp.department_id = emp_in.department_id
        if emp_in.branch_id is not None:
            emp.branch_id = emp_in.branch_id
        if emp_in.job_title is not None:
            emp.job_title = emp_in.job_title.strip() if emp_in.job_title else None
        if emp_in.status_code is not None:
            emp.status_code = emp_in.status_code.upper()
        if emp_in.physical_address is not None:
            emp.physical_address = emp_in.physical_address.strip() if emp_in.physical_address else None
        if emp_in.profile_image is not None:
            emp.profile_image = emp_in.profile_image

        emp.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(emp)
        return emp

    # --- Users ---
    @staticmethod
    def create_user(db: Session, user_in: UserCreate) -> User:
        emp = db.query(Employee).filter(Employee.id == user_in.employee_id).first()
        if not emp:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employee not found")

        existing_user = db.query(User).filter(
            (User.username == user_in.username) | (User.employee_id == user_in.employee_id)
        ).first()
        if existing_user:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Username or Employee already has an account")

        new_hash = hash_password(user_in.password)
        user = User(
            employee_id=user_in.employee_id,
            username=user_in.username,
            email=user_in.email,
            password_hash=new_hash,
            is_active=user_in.is_active
        )
        db.add(user)
        db.flush()

        from app.security.services import record_password_history
        record_password_history(
            db=db,
            user_id=user.id,
            password_hash=new_hash,
            reason_code="FIRST_LOGIN",
        )

        db.commit()
        db.refresh(user)
        return user

    @staticmethod
    def _build_staff_user_detail(db: Session, user: User) -> StaffUserDetailResponse:
        emp = user.employee or (
            db.query(Employee).filter(Employee.id == user.employee_id).first() if user.employee_id else None
        )
        if not emp:
            emp = db.query(Employee).filter(Employee.id == user.id).first()
        if not emp and user.email:
            emp = db.query(Employee).filter(Employee.email == user.email).first()

        inst = db.query(Institution).first()
        if not emp:
            emp = Employee(
                id=user.id,
                institution_id=inst.id if inst else uuid.uuid4(),
                employee_number=f"EMP-{str(user.id)[:4].upper()}",
                f_name=user.username,
                l_name="",
                status_code="ACTIVE",
            )
            db.add(emp)
            user.employee_id = emp.id
            try:
                db.commit()
            except Exception:
                db.rollback()

        dept = emp.department if (emp and emp.department) else (
            db.query(Department).filter(Department.id == emp.department_id).first() if (emp and emp.department_id) else None
        )
        branch = emp.branch if (emp and emp.branch) else (
            db.query(Branch).filter(Branch.id == emp.branch_id).first() if (emp and emp.branch_id) else None
        )

        roles = [
            r[0] for r in db.query(Role.name)
            .join(UserRole, UserRole.role_id == Role.id)
            .filter(UserRole.user_id == user.id)
            .all()
        ]

        f_name = emp.f_name if emp else user.username
        l_name = emp.l_name if emp else ""
        full_name = f"{f_name} {l_name}".strip()
        img = user.profile_image or (emp.profile_image if emp else None)
        addr = user.physical_address or (emp.physical_address if emp else None)

        # GL Chart of Account linking (Check User, UserGLAccount, and TellerDrawer)
        resolved_gl_id = user.gl_account_id
        
        user_gls = db.query(UserGLAccount).filter(UserGLAccount.user_id == user.id).all()
        if not resolved_gl_id and user_gls:
            default_ug = next((ug for ug in user_gls if ug.is_default), user_gls[0])
            resolved_gl_id = default_ug.gl_account_id

        if not resolved_gl_id:
            try:
                from app.teller.services import ensure_teller_columns
                ensure_teller_columns(db)
                from app.teller.models import TellerDrawer
                drawer = db.query(TellerDrawer).filter(TellerDrawer.assigned_user_id == user.id).first()
                if drawer and drawer.gl_account_id:
                    resolved_gl_id = drawer.gl_account_id
            except Exception:
                db.rollback()

        gl_acc_code = None
        gl_acc_name = None
        gl_acc_category = None
        gl_acc_usage = None
        if resolved_gl_id:
            gl = db.query(ChartOfAccount).filter(ChartOfAccount.id == resolved_gl_id).first()
            if gl:
                gl_acc_code = gl.code
                gl_acc_name = gl.name
                gl_acc_category = gl.account_category_code
                gl_acc_usage = gl.usage_type
                # Auto-persist user.gl_account_id if missing
                if not user.gl_account_id:
                    try:
                        user.gl_account_id = resolved_gl_id
                        db.commit()
                    except Exception:
                        db.rollback()

        gl_items: List[UserGLAccountItem] = []
        for ug in user_gls:
            gl_obj = ug.gl_account or db.query(ChartOfAccount).filter(ChartOfAccount.id == ug.gl_account_id).first()
            if gl_obj:
                gl_items.append(UserGLAccountItem(
                    id=ug.id,
                    gl_account_id=ug.gl_account_id,
                    code=gl_obj.code,
                    name=gl_obj.name,
                    category_code=gl_obj.account_category_code,
                    usage_type=gl_obj.usage_type,
                    currency_code=gl_obj.currency_code,
                    account_role=ug.account_role,
                    is_default=ug.is_default
                ))

        if not gl_items and resolved_gl_id and gl_acc_code:
            gl_items.append(UserGLAccountItem(
                id=uuid.uuid4(),
                gl_account_id=resolved_gl_id,
                code=gl_acc_code,
                name=gl_acc_name or "",
                category_code=gl_acc_category,
                usage_type=gl_acc_usage,
                currency_code=None,
                account_role="PRIMARY_TILL",
                is_default=True
            ))

        return StaffUserDetailResponse(
            id=user.id,
            employee_id=emp.id if emp else user.id,
            username=user.username,
            email=user.email,
            profile_image=img,
            physical_address=addr,
            is_active=user.is_active,
            is_admin=getattr(user, "is_admin", False),
            last_login_at=user.last_login_at,
            created_at=user.created_at,
            f_name=f_name,
            l_name=l_name,
            full_name=full_name,
            employee_number=emp.employee_number if emp else "EMP-000",
            job_title=emp.job_title if emp else None,
            national_identity=emp.national_identity if emp else None,
            institution_id=(emp.institution_id if emp and emp.institution_id else None) or (inst.id if inst else uuid.uuid4()),
            branch_id=branch.id if branch else None,
            branch_name=branch.name if branch else None,
            department_id=dept.id if dept else None,
            department_name=dept.name if dept else None,
            roles=roles,
            gl_account_id=resolved_gl_id,
            gl_account_code=gl_acc_code,
            gl_account_name=gl_acc_name,
            gl_account_category=gl_acc_category,
            gl_account_usage_type=gl_acc_usage,
            gl_accounts=gl_items,
        )

    @staticmethod
    def _generate_unique_username(db: Session, f_name: str, l_name: Optional[str] = None) -> str:
        import re
        clean_f = re.sub(r"[^a-z0-9]", "", (f_name or "").strip().lower())
        clean_l = re.sub(r"[^a-z0-9]", "", (l_name or "").strip().lower())
        base = f"{clean_f}.{clean_l}" if (clean_f and clean_l) else (clean_f or clean_l or "staff")
        base = base[:44]
        candidate = base
        suffix = 2
        while db.query(User).filter(User.username.ilike(candidate)).first():
            candidate = f"{base[:44 - len(str(suffix))]}{suffix}"
            suffix += 1
        return candidate

    @staticmethod
    def _generate_secure_password(length: int = 12) -> str:
        import secrets
        upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
        lower = "abcdefghijkmnpqrstuvwxyz"
        digits = "23456789"
        symbols = "!@#$%&*"
        all_chars = upper + lower + digits + symbols
        chars = [
            secrets.choice(upper),
            secrets.choice(lower),
            secrets.choice(digits),
            secrets.choice(symbols),
        ] + [secrets.choice(all_chars) for _ in range(max(4, length - 4))]
        secrets.SystemRandom().shuffle(chars)
        return "".join(chars)

    @staticmethod
    def onboard_staff_user(db: Session, payload: StaffUserOnboardCreate) -> StaffUserDetailResponse:
        inst = InstitutionService.get_institution(db, payload.institution_id)

        clean_email = (payload.email or "").strip()
        if not clean_email or "@" not in clean_email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A valid work email address is required so login credentials can be sent to the user.",
            )

        existing_email = db.query(User).filter(User.email.ilike(clean_email)).first()
        if existing_email:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Email '{clean_email}' is already in use")

        # Auto-generate unique username if not provided
        if payload.username and payload.username.strip():
            resolved_username = payload.username.strip().lower()
            existing_username = db.query(User).filter(User.username.ilike(resolved_username)).first()
            if existing_username:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Username '{resolved_username}' is already in use")
        else:
            resolved_username = InstitutionService._generate_unique_username(db, payload.f_name, payload.l_name)

        # Auto-generate strong password if not provided
        plain_password = (
            payload.password.strip()
            if (payload.password and payload.password.strip())
            else InstitutionService._generate_secure_password(12)
        )

        # Generate Employee Number if not provided
        emp_num = payload.employee_number
        if not emp_num:
            count = db.query(Employee).filter(Employee.institution_id == payload.institution_id).count() + 1
            emp_num = f"EMP-{count:04d}"

        # Check national identity uniqueness
        if payload.national_identity:
            existing_nid = db.query(Employee).filter(Employee.national_identity == payload.national_identity.strip()).first()
            if existing_nid:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="National Identity is already registered")

        # Check Face Biometric Uniqueness across all enrolled users
        if payload.profile_image:
            from app.auth.services import check_face_uniqueness
            uniq_res = check_face_uniqueness(db, payload.profile_image, threshold=75.0)
            if not uniq_res.get("is_unique"):
                conflicting_name = uniq_res.get("conflicting_full_name") or uniq_res.get("conflicting_username")
                conflicting_user = uniq_res.get("conflicting_username")
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Biometric Conflict: This face is already enrolled to another user (@{conflicting_user} - {conflicting_name}). One physical face cannot be used for multiple user accounts."
                )

        addr_clean = payload.physical_address.strip() if payload.physical_address else None

        # 1. Create Employee
        emp = Employee(
            id=uuid.uuid4(),
            institution_id=payload.institution_id,
            branch_id=payload.branch_id,
            department_id=payload.department_id,
            employee_number=emp_num,
            f_name=payload.f_name.strip(),
            l_name=payload.l_name.strip() if payload.l_name else None,
            job_title=payload.job_title.strip() if payload.job_title else "Banking Officer",
            national_identity=payload.national_identity.strip() if payload.national_identity else None,
            physical_address=addr_clean,
            profile_image=payload.profile_image,
            hire_date=datetime.utcnow(),
            status_code="ACTIVE"
        )
        db.add(emp)
        db.flush()

        pwd_hash = hash_password(plain_password)
        user = User(
            id=uuid.uuid4(),
            employee_id=emp.id,
            username=resolved_username,
            email=clean_email,
            password_hash=pwd_hash,
            physical_address=addr_clean,
            profile_image=payload.profile_image,
            is_active=payload.is_active,
            is_admin=bool(payload.is_admin and (resolved_username.lower() in ["admin", "superuser", "superadmin"])),
            gl_account_id=payload.gl_account_id
        )
        db.add(user)
        db.flush()

        from app.security.services import record_password_history
        record_password_history(
            db=db,
            user_id=user.id,
            password_hash=pwd_hash,
            reason_code="FIRST_LOGIN",
        )

        # 3. Link User to Chart of Accounts (UserGLAccount records)
        target_gl_ids = []
        if payload.gl_account_id:
            target_gl_ids.append(payload.gl_account_id)
        if payload.gl_account_ids:
            for gid in payload.gl_account_ids:
                if gid and gid not in target_gl_ids:
                    target_gl_ids.append(gid)

        for idx, gid in enumerate(target_gl_ids):
            db.add(UserGLAccount(
                id=uuid.uuid4(),
                user_id=user.id,
                gl_account_id=gid,
                account_role="PRIMARY_TILL" if idx == 0 else "GENERAL",
                is_default=(idx == 0)
            ))
            # Automatically link any teller drawer sharing this GL account
            from app.teller.models import TellerDrawer
            db.query(TellerDrawer).filter(TellerDrawer.gl_account_id == gid).update({"assigned_user_id": user.id})

        # 4. Assign Default Branch if provided
        if payload.branch_id:
            user_branch = UserBranch(
                id=uuid.uuid4(),
                user_id=user.id,
                branch_id=payload.branch_id,
                is_default=True
            )
            db.add(user_branch)

        # 5. Assign Direct Roles if selected
        if payload.role_ids:
            for role_id in payload.role_ids:
                db.add(UserRole(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    role_id=role_id
                ))

        db.commit()
        db.refresh(user)

        # Dispatch auto-generated credentials to the staff member's email in the background
        full_name = f"{emp.f_name} {emp.l_name or ''}".strip() or resolved_username
        inst_name = (
            (inst.get("name") if isinstance(inst, dict) else getattr(inst, "name", None))
            or "DOEZ Core Banking System"
        )
        try:
            from app.notifications.email_service import dispatch_welcome_credentials_email_async
            dispatch_welcome_credentials_email_async(
                to_email=clean_email,
                full_name=full_name,
                username=resolved_username,
                password=plain_password,
                institution_name=inst_name,
            )
            emailed = True
        except Exception as exc:
            print(f"[DOEZ CBS USER ONBOARD] Failed to dispatch welcome email to {clean_email}: {exc}", flush=True)
            emailed = False

        detail = InstitutionService._build_staff_user_detail(db, user)
        detail.credentials_emailed = emailed
        return detail

    @staticmethod
    def resend_welcome_credentials(db: Session, user_id: UUID) -> dict:
        """
        Generates a fresh temporary password and synchronously emails the user's
        username and temporary password to their registered work email.
        """
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
        clean_email = (user.email or "").strip()
        if not clean_email or "@" not in clean_email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This user does not have a valid email address on file. Please edit their profile to add an email first.",
            )

        emp = user.employee or (db.query(Employee).filter(Employee.id == user.employee_id).first() if user.employee_id else None)
        full_name = f"{emp.f_name} {emp.l_name or ''}".strip() if emp else user.username
        inst = db.query(Institution).first()
        inst_name = inst.name if inst and inst.name else "DOEZ Core Banking System"

        plain_password = InstitutionService._generate_secure_password(12)
        new_hash = hash_password(plain_password)
        user.password_hash = new_hash
        user.updated_at = datetime.utcnow()

        from app.security.services import record_password_history
        record_password_history(
            db=db,
            user_id=user.id,
            password_hash=new_hash,
            reason_code="ADMIN_RESET",
        )
        db.commit()

        from app.notifications.email_service import send_welcome_credentials_email
        sent = send_welcome_credentials_email(
            to_email=clean_email,
            full_name=full_name,
            username=user.username,
            password=plain_password,
            institution_name=inst_name,
        )
        if not sent:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Failed to send email to {clean_email}. Check SMTP/internet connectivity and try again.",
            )
        return {
            "sent": True,
            "username": user.username,
            "email": clean_email,
            "detail": f"Login credentials for @{user.username} have been emailed to {clean_email}.",
        }

    @staticmethod
    def send_password_reset_link(db: Session, user_id: UUID, frontend_base_url: Optional[str] = None) -> dict:
        """
        Mints a 30-minute single-use password reset link and emails it to the user.
        """
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
        clean_email = (user.email or "").strip()
        if not clean_email or "@" not in clean_email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This user does not have a valid email address on file. Please edit their profile to add an email first.",
            )

        emp = user.employee or (db.query(Employee).filter(Employee.id == user.employee_id).first() if user.employee_id else None)
        full_name = f"{emp.f_name} {emp.l_name or ''}".strip() if emp else user.username
        inst = db.query(Institution).first()
        inst_name = inst.name if inst and inst.name else "DOEZ Core Banking System"

        from app.auth.core import create_password_reset_token
        token = create_password_reset_token(user, expire_minutes=30)
        base = (frontend_base_url or "http://localhost:5173").rstrip("/")
        reset_link = f"{base}/reset-password?token={token}"

        from app.notifications.email_service import send_password_reset_link_email
        sent = send_password_reset_link_email(
            to_email=clean_email,
            full_name=full_name,
            username=user.username,
            reset_link=reset_link,
            expires_in_minutes=30,
            institution_name=inst_name,
        )
        if not sent:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Failed to send password reset link to {clean_email}. Check SMTP/internet connectivity and try again.",
            )
        return {
            "sent": True,
            "username": user.username,
            "email": clean_email,
            "expires_in_minutes": 30,
            "detail": f"Password reset link sent to {clean_email} (valid for 30 minutes).",
        }

    @staticmethod
    def list_staff_users(
        db: Session,
        institution_id: Optional[UUID] = None,
        department_id: Optional[UUID] = None,
        branch_id: Optional[UUID] = None,
        q: Optional[str] = None,
        is_active: Optional[bool] = None,
        skip: int = 0,
        limit: int = 200
    ) -> List[StaffUserDetailResponse]:
        inst = db.query(Institution).first()
        if inst and not institution_id:
            try:
                db.query(Employee).filter(
                    (Employee.institution_id.is_(None)) | (Employee.institution_id != inst.id)
                ).update({"institution_id": inst.id}, synchronize_session=False)
                db.commit()
            except Exception:
                db.rollback()

        query = db.query(User).outerjoin(Employee, Employee.id == User.employee_id)

        if institution_id:
            query = query.filter(Employee.institution_id == institution_id)
        if department_id:
            query = query.filter(Employee.department_id == department_id)
        if branch_id:
            query = query.filter(Employee.branch_id == branch_id)
        if is_active is not None:
            query = query.filter(User.is_active == is_active)
        if q:
            term = f"%{q}%"
            query = query.filter(
                (User.username.ilike(term)) |
                (User.email.ilike(term)) |
                (Employee.f_name.ilike(term)) |
                (Employee.l_name.ilike(term)) |
                (Employee.employee_number.ilike(term))
            )

        users = query.order_by(User.created_at.desc()).offset(skip).limit(limit).all()
        results = []
        for u in users:
            try:
                results.append(InstitutionService._build_staff_user_detail(db, u))
            except Exception as e:
                db.rollback()
                results.append(StaffUserDetailResponse(
                    id=u.id,
                    username=u.username,
                    email=u.email or "",
                    is_active=u.is_active,
                    is_admin=getattr(u, "is_admin", False),
                    created_at=u.created_at,
                    f_name=u.username,
                    l_name="",
                    full_name=u.username,
                    roles=[],
                ))
        return results

    @staticmethod
    def get_staff_user(db: Session, user_id: UUID) -> StaffUserDetailResponse:
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
        return InstitutionService._build_staff_user_detail(db, user)

    @staticmethod
    def update_staff_user(db: Session, user_id: UUID, payload: StaffUserUpdate) -> StaffUserDetailResponse:
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

        emp = user.employee or db.query(Employee).filter(Employee.id == user.employee_id).first()

        if payload.email is not None:
            user.email = payload.email.strip() if payload.email else None
        if payload.is_active is not None:
            user.is_active = payload.is_active
        if payload.is_admin is not None:
            if not payload.is_admin or (user.username and user.username.lower() in ["admin", "superuser", "superadmin"]):
                user.is_admin = payload.is_admin
            else:
                user.is_admin = False
        if payload.password:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Direct modification of another user's password is prohibited. Use 'Send Password Reset Link' instead.",
            )
        if payload.gl_account_id is not None:
            user.gl_account_id = payload.gl_account_id

        # Update UserGLAccount records if supplied
        if payload.gl_account_ids is not None or payload.gl_account_id is not None:
            target_gl_ids = []
            if payload.gl_account_id:
                target_gl_ids.append(payload.gl_account_id)
            if payload.gl_account_ids:
                for gid in payload.gl_account_ids:
                    if gid and gid not in target_gl_ids:
                        target_gl_ids.append(gid)

            if payload.gl_account_ids is not None:
                db.query(UserGLAccount).filter(UserGLAccount.user_id == user.id).delete()
                from app.teller.models import TellerDrawer
                for idx, gid in enumerate(target_gl_ids):
                    db.add(UserGLAccount(
                        id=uuid.uuid4(),
                        user_id=user.id,
                        gl_account_id=gid,
                        account_role="PRIMARY_TILL" if idx == 0 else "GENERAL",
                        is_default=(idx == 0)
                    ))
                    db.query(TellerDrawer).filter(TellerDrawer.gl_account_id == gid).update({"assigned_user_id": user.id})
            elif payload.gl_account_id is not None:
                existing = db.query(UserGLAccount).filter(UserGLAccount.user_id == user.id, UserGLAccount.gl_account_id == payload.gl_account_id).first()
                if not existing and payload.gl_account_id:
                    db.add(UserGLAccount(
                        id=uuid.uuid4(),
                        user_id=user.id,
                        gl_account_id=payload.gl_account_id,
                        account_role="PRIMARY_TILL",
                        is_default=True
                    ))
                if payload.gl_account_id:
                    from app.teller.models import TellerDrawer
                    db.query(TellerDrawer).filter(TellerDrawer.gl_account_id == payload.gl_account_id).update({"assigned_user_id": user.id})

        if payload.profile_image is not None and payload.profile_image != "":
            from app.auth.services import check_face_uniqueness
            uniq_res = check_face_uniqueness(db, payload.profile_image, exclude_user_id=user.id, threshold=75.0)
            if not uniq_res.get("is_unique"):
                conflicting_name = uniq_res.get("conflicting_full_name") or uniq_res.get("conflicting_username")
                conflicting_user = uniq_res.get("conflicting_username")
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Biometric Conflict: This face is already enrolled to another user (@{conflicting_user} - {conflicting_name}). One physical face cannot be used for multiple user accounts."
                )
            user.profile_image = payload.profile_image
        elif payload.profile_image == "":
            user.profile_image = None

        if payload.physical_address is not None:
            user.physical_address = payload.physical_address.strip() if payload.physical_address else None

        if emp:
            if payload.f_name is not None:
                emp.f_name = payload.f_name.strip()
            if payload.l_name is not None:
                emp.l_name = payload.l_name.strip() if payload.l_name else None
            if payload.job_title is not None:
                emp.job_title = payload.job_title.strip() if payload.job_title else None
            if payload.department_id is not None:
                emp.department_id = payload.department_id
            if payload.branch_id is not None:
                emp.branch_id = payload.branch_id
            if payload.profile_image is not None:
                emp.profile_image = payload.profile_image
            if payload.physical_address is not None:
                emp.physical_address = payload.physical_address.strip() if payload.physical_address else None

        if payload.role_ids is not None:
            db.query(UserRole).filter(UserRole.user_id == user.id).delete()
            for r_id in payload.role_ids:
                db.add(UserRole(
                    id=uuid.uuid4(),
                    user_id=user.id,
                    role_id=r_id
                ))

        user.updated_at = datetime.utcnow()
        if emp:
            emp.updated_at = datetime.utcnow()

        db.commit()
        db.refresh(user)
        return InstitutionService._build_staff_user_detail(db, user)

    @staticmethod
    def assign_user_branch(db: Session, user_id: UUID, branch_id: UUID, is_default: bool = False) -> UserBranch:
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
        InstitutionService.get_branch(db, branch_id)

        if is_default:
            # Set other branches for user to non-default
            db.query(UserBranch).filter(UserBranch.user_id == user_id).update({"is_default": False})

        user_branch = db.query(UserBranch).filter(
            UserBranch.user_id == user_id,
            UserBranch.branch_id == branch_id
        ).first()

        if user_branch:
            user_branch.is_default = is_default
        else:
            user_branch = UserBranch(user_id=user_id, branch_id=branch_id, is_default=is_default)
            db.add(user_branch)

        db.commit()
        db.refresh(user_branch)
        return user_branch

    # --- Roles & Permissions ---
    @staticmethod
    def create_role(db: Session, role_in: RoleCreate) -> Role:
        InstitutionService.get_institution(db, role_in.institution_id)
        existing = db.query(Role).filter(
            Role.institution_id == role_in.institution_id,
            Role.name == role_in.name
        ).first()
        if existing:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Role name already exists in this institution")

        role = Role(
            institution_id=role_in.institution_id,
            name=role_in.name,
            description=role_in.description
        )
        db.add(role)
        db.flush()

        if role_in.permission_ids:
            for perm_id in role_in.permission_ids:
                rp = RolePermission(role_id=role.id, permission_id=perm_id)
                db.add(rp)

        db.commit()
        db.refresh(role)
        return role

    @staticmethod
    def assign_role_to_user(db: Session, user_id: UUID, role_id: UUID) -> UserRole:
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
        role = db.query(Role).filter(Role.id == role_id).first()
        if not role:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found")

        existing = db.query(UserRole).filter(UserRole.user_id == user_id, UserRole.role_id == role_id).first()
        if existing:
            return existing

        user_role = UserRole(user_id=user_id, role_id=role_id)
        db.add(user_role)
        db.commit()
        db.refresh(user_role)
        return user_role

    @staticmethod
    def record_audit_log(
        db: Session,
        action: str,
        entity_type: str,
        entity_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None,
        old_value: Optional[Dict[str, Any]] = None,
        new_value: Optional[Dict[str, Any]] = None,
    ) -> Optional[AuditLog]:
        try:
            log = AuditLog(
                user_id=user_id,
                action=action,
                entity_type=entity_type,
                entity_id=entity_id,
                old_value=old_value,
                new_value=new_value,
                created_at=datetime.utcnow(),
            )
            db.add(log)
            db.commit()
            db.refresh(log)
            return log
        except Exception as e:
            print(f"[Audit Log Error]: {e}")
            db.rollback()
            return None

    @staticmethod
    def list_audit_logs(
        db: Session,
        limit: int = 100,
        offset: int = 0,
        user_id: Optional[UUID] = None,
        action: Optional[str] = None,
        entity_type: Optional[str] = None,
    ) -> List[AuditLog]:
        q = db.query(AuditLog)
        if user_id:
            q = q.filter(AuditLog.user_id == user_id)
        if action:
            q = q.filter(AuditLog.action.ilike(f"%{action}%"))
        if entity_type:
            q = q.filter(AuditLog.entity_type.ilike(f"%{entity_type}%"))
        return q.order_by(AuditLog.created_at.desc()).offset(offset).limit(limit).all()

