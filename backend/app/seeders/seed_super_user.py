import uuid
from datetime import datetime
from sqlalchemy.orm import Session
from app.auth.core import hash_password
from app.institution.models import Institution, Branch, Department, Employee, User, Role, UserRole, Permission, RolePermission

def seed_super_user(db: Session) -> dict:
    """
    Provisions or updates super user accounts ('superuser' and 'admin')
    with full system-wide administrative access, is_admin=True, and SUPER_ADMIN role.
    """
    # 1. Resolve Primary Institution
    inst = db.query(Institution).filter(Institution.status_code == "ACTIVE").first() or db.query(Institution).first()
    if not inst:
        inst = Institution(
            id=uuid.uuid4(),
            name="Doez Core Banking System",
            code="001",
            status_code="ACTIVE",
        )
        db.add(inst)
        db.flush()

    # 2. Resolve Primary Branch
    branch = db.query(Branch).filter(Branch.institution_id == inst.id).first()
    if not branch:
        branch = Branch(
            id=uuid.uuid4(),
            institution_id=inst.id,
            name="Headquarters & Master Branch",
            code="HQ01",
            status_code="ACTIVE",
        )
        db.add(branch)
        db.flush()

    # 3. Resolve Executive / IT Department
    dept = db.query(Department).filter(
        Department.institution_id == inst.id,
        Department.name.in_(["System Administration & IT", "Executive Management", "Information Technology", "HQ"])
    ).first()
    if not dept:
        dept = Department(
            id=uuid.uuid4(),
            institution_id=inst.id,
            name="System Administration & IT",
            token_expiry_minutes=120,
        )
        db.add(dept)
        db.flush()

    # 4. Resolve SUPER_ADMIN Role
    role = db.query(Role).filter(Role.name == "SUPER_ADMIN", Role.institution_id == inst.id).first()
    if not role:
        role = Role(
            id=uuid.uuid4(),
            institution_id=inst.id,
            name="SUPER_ADMIN",
            description="Super Administrator with unrestricted access across all CBS modules and controls",
        )
        db.add(role)
        db.flush()

    # Ensure wildcard permission is mapped to SUPER_ADMIN role if exists
    wildcard_perm = db.query(Permission).filter(Permission.code == "*").first()
    if not wildcard_perm:
        wildcard_perm = Permission(
            id=uuid.uuid4(),
            code="*",
            name="Wildcard Full System Access",
            module="ALL",
            resource="ALL",
            action="ALL",
        )
        db.add(wildcard_perm)
        db.flush()

    existing_rp = db.query(RolePermission).filter(
        RolePermission.role_id == role.id,
        RolePermission.permission_id == wildcard_perm.id
    ).first()
    if not existing_rp:
        db.add(RolePermission(role_id=role.id, permission_id=wildcard_perm.id))
        db.flush()

    # 5. Accounts to Provision
    super_accounts = [
        {
            "username": "superuser",
            "email": "superuser@doez.rw",
            "password": "Superuser@123",
            "f_name": "Super",
            "l_name": "User",
            "job_title": "Chief System Super Administrator",
            "emp_num": "EMP-SU-001",
        },
        {
            "username": "admin",
            "email": "admin@doez.rw",
            "password": "Admin@123",
            "f_name": "System",
            "l_name": "Admin",
            "job_title": "System Administrator",
            "emp_num": "EMP-ADM-001",
        }
    ]

    provisioned = []

    for acc_info in super_accounts:
        user = db.query(User).filter(User.username.ilike(acc_info["username"])).first()
        if not user:
            # Create Employee profile
            emp = Employee(
                id=uuid.uuid4(),
                institution_id=inst.id,
                branch_id=branch.id,
                department_id=dept.id,
                employee_number=acc_info["emp_num"],
                f_name=acc_info["f_name"],
                l_name=acc_info["l_name"],
                job_title=acc_info["job_title"],
                hire_date=datetime.utcnow(),
                status_code="ACTIVE",
            )
            db.add(emp)
            db.flush()

            # Create User
            user = User(
                id=uuid.uuid4(),
                employee_id=emp.id,
                username=acc_info["username"],
                email=acc_info["email"],
                password_hash=hash_password(acc_info["password"]),
                is_active=True,
                is_admin=True,
            )
            db.add(user)
            db.flush()

            # Link Role
            db.add(UserRole(user_id=user.id, role_id=role.id))
            provisioned.append(f"Created @{acc_info['username']}")
        else:
            # Ensure superadmin status is fully active
            user.is_admin = True
            user.is_active = True
            user.password_hash = hash_password(acc_info["password"])
            if user.email is None:
                user.email = acc_info["email"]

            has_role = db.query(UserRole).filter(UserRole.user_id == user.id, UserRole.role_id == role.id).first()
            if not has_role:
                db.add(UserRole(user_id=user.id, role_id=role.id))

            provisioned.append(f"Updated @{acc_info['username']}")

        # Ensure active record exists in password_history
        from app.security.services import record_password_history
        from app.security.models import PasswordHistory
        has_history = db.query(PasswordHistory).filter(PasswordHistory.user_id == user.id, PasswordHistory.is_current == True).first()
        if not has_history:
            record_password_history(
                db=db,
                user_id=user.id,
                password_hash=user.password_hash,
                reason_code="FIRST_LOGIN",
            )

    db.commit()
    return {
        "status": "success",
        "accounts": provisioned,
        "superuser_credentials": {
            "username": "superuser",
            "default_password": "Superuser@123",
            "admin_username": "admin",
            "admin_default_password": "Admin@123"
        }
    }
