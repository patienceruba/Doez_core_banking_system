from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import List, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.institution.models import (
    Role, Permission, RolePermission, UserRole, User,
    Department, DepartmentPermission, Employee,
)
from app.rbac.schemas import (
    RoleCreate, RoleUpdate,
    GrantPermissionsRequest, GrantPermissionsByCodeRequest,
    RevokePermissionsRequest, RevokePermissionsByCodeRequest,
    AssignRoleRequest, RevokeRoleRequest,
    PermissionGrantResult, PermissionRevokeResult,
    PermissionCheckResult, PermissionOut,
    DepartmentSummaryOut, DepartmentDetailOut,
    UserEffectivePermissionsOut,
)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ── Department Permissions CRUD ────────────────────────────────────────────────

def get_department(db: Session, department_id: UUID) -> Department:
    dept = db.query(Department).filter(Department.id == department_id).first()
    if not dept:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Department not found")
    return dept


def auto_seed_institution_departments(db: Session, institution_id: UUID) -> List[Department]:
    """Auto-provisions standard CBS departments and seeds baseline permission suites from CSV."""
    try:
        from app.seeders.seed_permissions import seed_permissions
        seed_permissions(db)
    except Exception as e:
        db.rollback()

    all_perms = db.query(Permission).all()
    if not all_perms:
        return []

    dept_definitions = [
        {
            "name": "Teller & Cash Operations",
            "token_expiry_minutes": 30,
            "keywords": ["TELLER", "CASH", "EXCHANGE", "DEPOSIT", "WITHDRAWAL", "DRAWER", "VAULTTRANSFER", "TRANSFER", "CONVERTER", "FXCONVERT", "CURRENCY_CONVERTER", "CURRENCY_FXCONVERT", "CURRENCY_EXCHANGERATE_VIEW", "DASHBOARD"],
        },
        {
            "name": "Branch Management & Vault Supervision",
            "token_expiry_minutes": 45,
            "keywords": ["MANAGEMENT", "VAULT", "DRAWER", "VAULTTRANSFER", "TRANSFER", "SUPERVISOR", "AUTHORIZE", "LIMIT", "RECONCILIATION", "CASHCOUNT", "VIEW_OTHERS", "CONVERTER", "CURRENCY", "GL", "BRANCH_VAULT", "REPORT_", "DASHBOARD", "TELLER_CASHSESSION_APPROVE", "TELLER_CASHIN_APPROVE", "TELLER_CASHOUT_APPROVE", "TELLER_CASHTRANSFER_APPROVE", "TRANSACTION_DEPOSIT_APPROVE", "TRANSACTION_WITHDRAWAL_APPROVE", "TRANSACTION_TRANSFER_APPROVE", "BRANCH_BRANCHTRANSACTION_APPROVE"],
        },
        {
            "name": "Credit & Lending Department",
            "token_expiry_minutes": 60,
            "keywords": ["LOAN", "CREDIT", "COLLATERAL", "DISBURSE", "REPAY", "SCHEDULE", "PROVISIONING", "PORTFOLIOREPORT", "ARREARSREPORT", "REPORT_LOANREPORT", "DASHBOARD"],
        },
        {
            "name": "Branch Operations & CASA",
            "token_expiry_minutes": 60,
            "keywords": ["ACCOUNT", "CLIENT", "CUSTOMER", "SAVINGS", "KYC", "IDENTIFICATION", "DOCUMENT", "SIGNATORY", "TRANSFER", "REPORT_ACCOUNTREPORT", "REPORT_DEPOSITREPORT", "REPORT_CLIENTREPORT", "ACCOUNT_ACCOUNTSTATEMENT", "DASHBOARD"],
        },
        {
            "name": "Finance & General Ledger",
            "token_expiry_minutes": 45,
            "keywords": ["ACCOUNTING", "GL", "GENERAL_LEDGER", "JOURNAL", "RECONCILIATION", "EOD", "CURRENCY", "TRANSFER", "CONVERTER", "FXCONVERT", "PROVISIONING", "TRIAL_BALANCE", "REPORT_BALANCESHEET", "REPORT_INCOMESTATEMENT", "REPORT_LEDGERREPORT", "REPORT_TRIALBALANCEREPORT", "REPORT_REGULATORYREPORT", "DASHBOARD"],
        },
        {
            "name": "Internal Audit & Compliance",
            "token_expiry_minutes": 60,
            "keywords": ["VIEW", "EXPORT", "PRINT", "AUDIT", "REPORT", "INSPECT", "LOG", "REGULATORY", "SECURITY_AUDITLOG", "REPORT_AUDITREPORT", "REPORT_TRANSACTIONREPORT", "COMPLIANCE", "DASHBOARD"],
        },
        {
            "name": "System Administration & IT",
            "token_expiry_minutes": 120,
            "keywords": ["ALL"],
        },
    ]

    existing_depts = {
        d.name: d for d in db.query(Department).filter(Department.institution_id == institution_id).all()
    }

    for d_def in dept_definitions:
        d_name = d_def["name"]
        default_expiry = d_def.get("token_expiry_minutes", 60)
        if d_name in existing_depts:
            dept = existing_depts[d_name]
            if not getattr(dept, "token_expiry_minutes", None):
                dept.token_expiry_minutes = default_expiry
        else:
            dept = Department(
                id=uuid.uuid4(),
                institution_id=institution_id,
                name=d_name,
                token_expiry_minutes=default_expiry,
            )
            db.add(dept)
            db.flush()
            existing_depts[d_name] = dept

        existing_perm_ids = {
            dp.permission_id for dp in db.query(DepartmentPermission).filter(DepartmentPermission.department_id == dept.id).all()
        }
        # Only auto-seed permissions for newly created departments or departments with zero permissions configured
        if existing_perm_ids:
            continue

        keywords = d_def["keywords"]
        if "ALL" in keywords:
            matched_perms = all_perms
        else:
            is_it_admin_dept = any(term in d_name.upper() for term in ["SYSTEM", "ADMIN", "IT"])
            is_loan_dept = any(term in d_name.upper() for term in ["CREDIT", "LENDING", "LOAN", "AUDIT"])
            matched_perms = [
                p for p in all_perms
                if any(
                    k in (p.code or "").upper() or
                    k in (p.module or "").upper() or
                    k in (p.resource or "").upper()
                    for k in keywords
                ) and (
                    is_it_admin_dept or
                    not (
                        (p.code or "").startswith("SECURITY_USER") or
                        (p.code or "").startswith("SECURITY_ROLE") or
                        (p.code or "").startswith("SECURITY_PERMISSION") or
                        (p.code or "").startswith("RBAC_") or
                        (p.code or "").startswith("ADMIN_")
                    )
                ) and (
                    is_it_admin_dept or
                    is_loan_dept or
                    not (
                        ((p.code or "").startswith("LOAN_") and not (p.code or "").startswith("LOAN_PROVISIONING_")) or
                        (p.code or "").startswith("PRODUCT_LOANPRODUCT_")
                    )
                )
            ]

        for p in matched_perms:
            if p.id not in existing_perm_ids:
                db.add(DepartmentPermission(
                    id=uuid.uuid4(),
                    department_id=dept.id,
                    permission_id=p.id,
                ))
                existing_perm_ids.add(p.id)

    db.commit()
    return db.query(Department).filter(Department.institution_id == institution_id).order_by(Department.name).all()


def list_departments_with_permissions(
    db: Session,
    institution_id: UUID,
) -> List[DepartmentSummaryOut]:
    """List all departments for an institution with their permission counts and employee counts."""
    departments = (
        db.query(Department)
        .filter(Department.institution_id == institution_id)
        .order_by(Department.name)
        .all()
    )
    if not departments:
        departments = auto_seed_institution_departments(db, institution_id)

    result = []
    for d in departments:
        p_count = db.query(DepartmentPermission).filter(DepartmentPermission.department_id == d.id).count()
        e_count = db.query(Employee).filter(Employee.department_id == d.id).count()
        result.append(DepartmentSummaryOut(
            id=d.id,
            institution_id=d.institution_id,
            name=d.name,
            parent_department_id=d.parent_department_id,
            token_expiry_minutes=d.token_expiry_minutes or 60,
            permission_count=p_count,
            employee_count=e_count,
            created_at=d.created_at,
        ))
    return result


def get_department_permissions(db: Session, department_id: UUID) -> List[Permission]:
    get_department(db, department_id)
    return (
        db.query(Permission)
        .join(DepartmentPermission, DepartmentPermission.permission_id == Permission.id)
        .filter(DepartmentPermission.department_id == department_id)
        .order_by(Permission.module, Permission.resource, Permission.action)
        .all()
    )


def grant_department_permissions(
    db: Session, department_id: UUID, payload: GrantPermissionsRequest
) -> PermissionGrantResult:
    get_department(db, department_id)

    existing_perm_ids = {
        dp.permission_id
        for dp in db.query(DepartmentPermission).filter(DepartmentPermission.department_id == department_id).all()
    }

    granted = 0
    already_had = 0

    for perm_id in payload.permission_ids:
        perm = db.query(Permission).filter(Permission.id == perm_id).first()
        if not perm:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Permission with id {perm_id} not found",
            )
        if perm_id in existing_perm_ids:
            already_had += 1
            continue
        db.add(DepartmentPermission(department_id=department_id, permission_id=perm_id))
        granted += 1

    db.commit()
    return PermissionGrantResult(granted=granted, already_had=already_had)


def grant_department_permissions_by_code(
    db: Session, department_id: UUID, payload: GrantPermissionsByCodeRequest
) -> PermissionGrantResult:
    get_department(db, department_id)

    existing_perm_ids = {
        dp.permission_id
        for dp in db.query(DepartmentPermission).filter(DepartmentPermission.department_id == department_id).all()
    }

    granted = 0
    already_had = 0
    not_found_codes: List[str] = []

    for code in payload.permission_codes:
        perm = db.query(Permission).filter(Permission.code == code.strip().upper()).first()
        if not perm:
            not_found_codes.append(code)
            continue
        if perm.id in existing_perm_ids:
            already_had += 1
            continue
        db.add(DepartmentPermission(department_id=department_id, permission_id=perm.id))
        granted += 1

    db.commit()
    return PermissionGrantResult(
        granted=granted,
        already_had=already_had,
        not_found_codes=not_found_codes,
    )


def revoke_department_permissions(
    db: Session, department_id: UUID, payload: RevokePermissionsRequest
) -> PermissionRevokeResult:
    get_department(db, department_id)
    revoked = 0
    not_had = 0

    for perm_id in payload.permission_ids:
        dp = db.query(DepartmentPermission).filter(
            DepartmentPermission.department_id == department_id,
            DepartmentPermission.permission_id == perm_id,
        ).first()
        if not dp:
            not_had += 1
            continue
        db.delete(dp)
        revoked += 1

    db.commit()
    return PermissionRevokeResult(revoked=revoked, not_had=not_had)


def revoke_department_permissions_by_code(
    db: Session, department_id: UUID, payload: RevokePermissionsByCodeRequest
) -> PermissionRevokeResult:
    get_department(db, department_id)
    revoked = 0
    not_had = 0

    for code in payload.permission_codes:
        perm = db.query(Permission).filter(Permission.code == code.strip().upper()).first()
        if not perm:
            not_had += 1
            continue
        dp = db.query(DepartmentPermission).filter(
            DepartmentPermission.department_id == department_id,
            DepartmentPermission.permission_id == perm.id,
        ).first()
        if not dp:
            not_had += 1
            continue
        db.delete(dp)
        revoked += 1

    db.commit()
    return PermissionRevokeResult(revoked=revoked, not_had=not_had)


def revoke_all_department_permissions(db: Session, department_id: UUID) -> dict:
    get_department(db, department_id)
    count = db.query(DepartmentPermission).filter(DepartmentPermission.department_id == department_id).delete()
    db.commit()
    return {"detail": f"{count} permission(s) revoked from department"}


def clone_department_permissions(
    db: Session, target_department_id: UUID, source_department_id: UUID
) -> PermissionGrantResult:
    """Copies all permissions from source department into target department."""
    get_department(db, target_department_id)
    get_department(db, source_department_id)

    source_perms = db.query(DepartmentPermission).filter(
        DepartmentPermission.department_id == source_department_id
    ).all()

    existing_target_ids = {
        dp.permission_id
        for dp in db.query(DepartmentPermission).filter(
            DepartmentPermission.department_id == target_department_id
        ).all()
    }

    granted = 0
    already_had = 0

    for sp in source_perms:
        if sp.permission_id in existing_target_ids:
            already_had += 1
            continue
        db.add(DepartmentPermission(
            department_id=target_department_id,
            permission_id=sp.permission_id,
        ))
        granted += 1

    db.commit()
    return PermissionGrantResult(granted=granted, already_had=already_had)


# ── Effective Permissions Resolution for a User ───────────────────────────────

def get_user_effective_permissions(db: Session, user_id: UUID) -> UserEffectivePermissionsOut:
    """
    Consolidates permissions for a user:
    1. Direct Department Permissions (inherited via Employee.department_id).
    2. Direct Role Permissions (assigned to User via UserRole).
    """
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    employee = user.employee
    if not employee and user.employee_id:
        employee = db.query(Employee).filter(Employee.id == user.employee_id).first()
    if not employee:
        employee = db.query(Employee).filter(Employee.id == user.id).first()

    # Resolve Department
    department = None
    if employee and employee.department_id:
        department = db.query(Department).filter(Department.id == employee.department_id).first()

    # Fallback to auto-link department if missing on employee
    if not department:
        from app.teller.models import TellerDrawer
        from app.institution.models import Institution
        has_drawer = db.query(TellerDrawer).filter(TellerDrawer.assigned_user_id == user.id).first()
        inst = db.query(Institution).first()
        inst_id = (employee.institution_id if employee else None) or (inst.id if inst else None)
        
        if inst_id:
            if has_drawer or user.gl_account_id:
                department = db.query(Department).filter(
                    Department.institution_id == inst_id,
                    Department.name.ilike("%Teller%")
                ).first()
            if not department:
                department = db.query(Department).filter(Department.institution_id == inst_id).first()
            if not department:
                depts = auto_seed_institution_departments(db, inst_id)
                department = depts[0] if depts else None
            
            if department and employee and not employee.department_id:
                try:
                    employee.department_id = department.id
                    db.commit()
                except Exception:
                    db.rollback()

    # 1. Department permissions
    dept_permissions: List[Permission] = []
    if department:
        dept_permissions = (
            db.query(Permission)
            .join(DepartmentPermission, DepartmentPermission.permission_id == Permission.id)
            .filter(DepartmentPermission.department_id == department.id)
            .all()
        )

    # 2. Role permissions
    role_permissions = (
        db.query(Permission)
        .join(RolePermission, RolePermission.permission_id == Permission.id)
        .join(UserRole, UserRole.role_id == RolePermission.role_id)
        .filter(UserRole.user_id == user_id)
        .all()
    )

    # 3. Direct Drawer Assignment & Role Keywords Auto-Grant
    has_assigned_drawer = False
    try:
        from app.teller.models import TellerDrawer
        from app.config.database import PaymentsSessionLocal
        pay_db = PaymentsSessionLocal()
        try:
            has_assigned_drawer = pay_db.query(TellerDrawer).filter(
                TellerDrawer.assigned_user_id == user_id,
                TellerDrawer.is_active == True
            ).first() is not None
        finally:
            pay_db.close()
    except Exception:
        has_assigned_drawer = False

    user_role_records = (
        db.query(Role)
        .join(UserRole, UserRole.role_id == Role.id)
        .filter(UserRole.user_id == user_id)
        .all()
    )
    user_role_names = [r.name.upper() for r in user_role_records]

    is_teller_user = has_assigned_drawer or bool(user.gl_account_id) or any(
        "TELLER" in r or "CASHIER" in r or "COUNTER" in r for r in user_role_names
    )
    if not is_teller_user and department and (
        "TELLER" in department.name.upper() or "CASH" in department.name.upper()
    ):
        is_teller_user = True

    # 4. Deduplicate & strictly enforce role-based operational permissions
    all_perms_map = {}
    if role_permissions:
        # User has direct role assignments.
        # Direct roles strictly govern what specific operational actions (CREATE, UPDATE, DELETE, APPROVE, REVERSE)
        # the user can execute.
        for p in role_permissions:
            all_perms_map[p.id] = p
        # Only inherit read/view lookups from the department for basic visibility
        for p in dept_permissions:
            act = (p.action or "").upper()
            if act in ["VIEW", "READ", "LIST", "EXPORT"] and p.id not in all_perms_map:
                all_perms_map[p.id] = p
    else:
        # Fallback to department permissions if user has no assigned roles
        for p in dept_permissions:
            all_perms_map[p.id] = p

    sorted_perms = sorted(all_perms_map.values(), key=lambda p: (p.module or "", p.resource or "", p.action or ""))
    emp_name = f"{employee.f_name} {employee.l_name or ''}".strip() if employee else None

    return UserEffectivePermissionsOut(
        user_id=user.id,
        username=user.username,
        employee_id=employee.id if employee else None,
        employee_name=emp_name,
        department_id=department.id if department else None,
        department_name=department.name if department else None,
        department_permissions_count=len(dept_permissions),
        direct_role_permissions_count=len(role_permissions),
        total_effective_permissions=len(sorted_perms),
        permissions=[PermissionOut.model_validate(p) for p in sorted_perms],
        permission_codes=[p.code for p in sorted_perms],
    )


# ── Role CRUD ──────────────────────────────────────────────────────────────────

def list_roles(
    db: Session,
    institution_id: Optional[UUID] = None,
    skip: int = 0,
    limit: int = 100,
) -> List[Role]:
    query = db.query(Role)
    if institution_id:
        query = query.filter(Role.institution_id == institution_id)
    return query.order_by(Role.name).offset(skip).limit(limit).all()


def get_role(db: Session, role_id: UUID) -> Role:
    role = db.query(Role).filter(Role.id == role_id).first()
    if not role:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found")
    return role


def create_role(db: Session, payload: RoleCreate) -> Role:
    existing = db.query(Role).filter(
        Role.institution_id == payload.institution_id,
        Role.name == payload.name,
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Role '{payload.name}' already exists for this institution",
        )
    role = Role(
        institution_id=payload.institution_id,
        name=payload.name,
        description=payload.description,
    )
    db.add(role)
    db.commit()
    db.refresh(role)
    return role


def update_role(db: Session, role_id: UUID, payload: RoleUpdate) -> Role:
    role = get_role(db, role_id)
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(role, field, val)
    db.commit()
    db.refresh(role)
    return role


def delete_role(db: Session, role_id: UUID) -> dict:
    role = get_role(db, role_id)
    user_count = db.query(UserRole).filter(UserRole.role_id == role_id).count()
    if user_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot delete role — {user_count} user(s) still assigned to it. Revoke first.",
        )
    db.delete(role)
    db.commit()
    return {"detail": f"Role '{role.name}' deleted"}


# ── Grant / Revoke permissions on Role ─────────────────────────────────────────

def grant_permissions(
    db: Session, role_id: UUID, payload: GrantPermissionsRequest
) -> PermissionGrantResult:
    get_role(db, role_id)

    existing_perm_ids = {
        rp.permission_id
        for rp in db.query(RolePermission).filter(RolePermission.role_id == role_id).all()
    }

    granted = 0
    already_had = 0

    for perm_id in payload.permission_ids:
        perm = db.query(Permission).filter(Permission.id == perm_id).first()
        if not perm:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Permission with id {perm_id} not found",
            )
        if perm_id in existing_perm_ids:
            already_had += 1
            continue
        db.add(RolePermission(role_id=role_id, permission_id=perm_id))
        granted += 1

    db.commit()
    return PermissionGrantResult(granted=granted, already_had=already_had)


def grant_permissions_by_code(
    db: Session, role_id: UUID, payload: GrantPermissionsByCodeRequest
) -> PermissionGrantResult:
    get_role(db, role_id)

    existing_perm_ids = {
        rp.permission_id
        for rp in db.query(RolePermission).filter(RolePermission.role_id == role_id).all()
    }

    granted = 0
    already_had = 0
    not_found_codes: List[str] = []

    for code in payload.permission_codes:
        perm = db.query(Permission).filter(Permission.code == code.strip().upper()).first()
        if not perm:
            not_found_codes.append(code)
            continue
        if perm.id in existing_perm_ids:
            already_had += 1
            continue
        db.add(RolePermission(role_id=role_id, permission_id=perm.id))
        granted += 1

    db.commit()
    return PermissionGrantResult(
        granted=granted,
        already_had=already_had,
        not_found_codes=not_found_codes,
    )


def revoke_permissions(
    db: Session, role_id: UUID, payload: RevokePermissionsRequest
) -> PermissionRevokeResult:
    get_role(db, role_id)
    revoked = 0
    not_had = 0

    for perm_id in payload.permission_ids:
        rp = db.query(RolePermission).filter(
            RolePermission.role_id == role_id,
            RolePermission.permission_id == perm_id,
        ).first()
        if not rp:
            not_had += 1
            continue
        db.delete(rp)
        revoked += 1

    db.commit()
    return PermissionRevokeResult(revoked=revoked, not_had=not_had)


def revoke_permissions_by_code(
    db: Session, role_id: UUID, payload: RevokePermissionsByCodeRequest
) -> PermissionRevokeResult:
    get_role(db, role_id)
    revoked = 0
    not_had = 0

    for code in payload.permission_codes:
        perm = db.query(Permission).filter(Permission.code == code.strip().upper()).first()
        if not perm:
            not_had += 1
            continue
        rp = db.query(RolePermission).filter(
            RolePermission.role_id == role_id,
            RolePermission.permission_id == perm.id,
        ).first()
        if not rp:
            not_had += 1
            continue
        db.delete(rp)
        revoked += 1

    db.commit()
    return PermissionRevokeResult(revoked=revoked, not_had=not_had)


def revoke_all_permissions(db: Session, role_id: UUID) -> dict:
    get_role(db, role_id)
    count = db.query(RolePermission).filter(RolePermission.role_id == role_id).delete()
    db.commit()
    return {"detail": f"{count} permission(s) revoked from role"}


def get_role_permissions(db: Session, role_id: UUID) -> List[Permission]:
    get_role(db, role_id)
    return (
        db.query(Permission)
        .join(RolePermission, RolePermission.permission_id == Permission.id)
        .filter(RolePermission.role_id == role_id)
        .order_by(Permission.module, Permission.resource, Permission.action)
        .all()
    )


# ── User ↔ Role assignment ─────────────────────────────────────────────────────

def assign_role_to_user(db: Session, payload: AssignRoleRequest) -> UserRole:
    user = db.query(User).filter(User.id == payload.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    get_role(db, payload.role_id)

    existing = db.query(UserRole).filter(
        UserRole.user_id == payload.user_id,
        UserRole.role_id == payload.role_id,
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User already has this role",
        )

    ur = UserRole(user_id=payload.user_id, role_id=payload.role_id)
    db.add(ur)
    db.commit()
    db.refresh(ur)
    return ur


def revoke_role_from_user(db: Session, payload: RevokeRoleRequest) -> dict:
    ur = db.query(UserRole).filter(
        UserRole.user_id == payload.user_id,
        UserRole.role_id == payload.role_id,
    ).first()
    if not ur:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User does not have this role")
    db.delete(ur)
    db.commit()
    return {"detail": "Role revoked from user"}


def list_user_roles(db: Session, user_id: UUID) -> List[UserRole]:
    return (
        db.query(UserRole)
        .filter(UserRole.user_id == user_id)
        .all()
    )


# ── Permission check (Department-First + User Role fallback) ───────────────────

def check_user_permission(
    db: Session, user_id: UUID, permission_code: str
) -> PermissionCheckResult:
    """
    Check whether a user has a given permission via:
    1. Their assigned Department (DepartmentPermission)
    2. Any direct assigned Roles (UserRole -> RolePermission)
    """
    code = permission_code.strip().upper()
    perm = db.query(Permission).filter(Permission.code == code).first()

    if not perm:
        return PermissionCheckResult(
            user_id=user_id,
            permission_code=code,
            has_permission=False,
            via_department=None,
            via_roles=[],
        )

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        return PermissionCheckResult(
            user_id=user_id,
            permission_code=code,
            has_permission=False,
            via_department=None,
            via_roles=[],
        )

    via_dept: Optional[str] = None
    employee = user.employee or (
        db.query(Employee).filter(Employee.id == user.employee_id).first() if user.employee_id else None
    )

    if employee and employee.department_id:
        has_dept_perm = db.query(DepartmentPermission).filter(
            DepartmentPermission.department_id == employee.department_id,
            DepartmentPermission.permission_id == perm.id,
        ).first()
        if has_dept_perm:
            dept = db.query(Department).filter(Department.id == employee.department_id).first()
            via_dept = dept.name if dept else "Department"

    # Also check direct roles
    matching_roles = (
        db.query(Role.name)
        .join(UserRole, UserRole.role_id == Role.id)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .filter(
            UserRole.user_id == user_id,
            RolePermission.permission_id == perm.id,
        )
        .all()
    )
    via_roles = [r[0] for r in matching_roles]

    user_has_roles = db.query(UserRole).filter(UserRole.user_id == user_id).first() is not None
    if user_has_roles:
        # If user has explicit assigned roles, operational mutation/transaction actions must be in their roles!
        act = (perm.action or "").upper()
        if act in ["VIEW", "READ", "LIST", "EXPORT"]:
            has_permission = (via_dept is not None) or (len(via_roles) > 0)
        else:
            has_permission = len(via_roles) > 0
    else:
        has_permission = (via_dept is not None) or (len(via_roles) > 0)

    return PermissionCheckResult(
        user_id=user_id,
        permission_code=code,
        has_permission=has_permission,
        via_department=via_dept,
        via_roles=via_roles,
    )


def list_permissions(
    db: Session,
    module: Optional[str] = None,
    resource: Optional[str] = None,
    action: Optional[str] = None,
    search: Optional[str] = None,
    skip: int = 0,
    limit: int = 1000,
) -> List[Permission]:
    from app.seeders.seed_permissions import seed_permissions, load_csv_rows
    try:
        count = db.query(Permission).count()
        csv_count = len(load_csv_rows())
    except Exception:
        db.rollback()
        count = 0
        csv_count = 0

    if count < csv_count or db.query(Permission).filter(Permission.code == "ACCOUNT_SAVINGS_OPEN").first() is None:
        seed_permissions(db)

    q = db.query(Permission)
    if module:
        q = q.filter(Permission.module == module)
    if resource:
        q = q.filter(Permission.resource == resource)
    if action:
        q = q.filter(Permission.action == action)
    if search:
        q = q.filter(
            Permission.code.ilike(f"%{search}%") |
            Permission.name.ilike(f"%{search}%")
        )
    return q.order_by(Permission.module, Permission.resource, Permission.action).offset(skip).limit(limit).all()


