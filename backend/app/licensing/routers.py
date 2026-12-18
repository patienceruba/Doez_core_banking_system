import uuid
from typing import Dict, Any, Optional
from fastapi import APIRouter, Depends, Query, status, HTTPException
from sqlalchemy.orm import Session
from app.database import get_db
from app.auth.core import get_current_active_user
from app.institution.models import User
from app.licensing import schemas, services

router = APIRouter(prefix="/licensing", tags=["Core Licensing & Modules"])


@router.get("/fingerprint", summary="Get node hardware fingerprint")
def get_hardware_fingerprint():
    """Retrieve the unique machine / node hardware fingerprint to request an on-premise license."""
    return {
        "hardware_fingerprint": services.get_system_fingerprint(),
        "algorithm": "SHA-256 Node Signature"
    }


@router.get("/status", response_model=schemas.LicenseStatusResponse, summary="Get real-time license health & quotas")
def get_license_status(
    institution_id: uuid.UUID = Query(..., description="Institution UUID to check license status"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get active license status, validity period, capacity meters, and module matrix."""
    return services.get_license_summary(db, institution_id)


def _assert_can_activate_license(user: User, db: Session) -> None:
    if getattr(user, "is_admin", False) or getattr(user, "username", "").lower() == "admin":
        return

    try:
        from app.institution.models import UserRole, Role, RolePermission, Permission, DepartmentPermission, Employee
        # Check privileged admin/manager roles
        admin_role = (
            db.query(Role)
            .join(UserRole, UserRole.role_id == Role.id)
            .filter(
                UserRole.user_id == user.id,
                Role.name.in_(["ADMIN", "SUPER_ADMIN", "ADMINISTRATOR", "MANAGER", "BRANCH_MANAGER", "SYSTEM_ADMIN"])
            )
            .first()
        )
        if admin_role:
            return

        # Check explicit RBAC permissions
        allowed_codes = [
            "INSTITUTION_LICENSE_ACTIVATE",
            "LICENSING_LICENSE_ACTIVATE",
            "INSTITUTION_INSTITUTION_UPDATE",
            "INSTITUTION_INSTITUTION_ACTIVATE",
            "SYSTEM_SYSTEM_SETTINGS",
            "*"
        ]
        perm = (
            db.query(Permission)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .join(UserRole, UserRole.role_id == RolePermission.role_id)
            .filter(
                UserRole.user_id == user.id,
                Permission.code.in_(allowed_codes)
            )
            .first()
        )
        if perm:
            return

        # Check Department permissions
        if hasattr(user, "employee_id") and user.employee_id:
            emp = db.query(Employee).filter(Employee.id == user.employee_id).first()
            if emp and emp.department_id:
                dept_perm = (
                    db.query(Permission)
                    .join(DepartmentPermission, DepartmentPermission.permission_id == Permission.id)
                    .filter(
                        DepartmentPermission.department_id == emp.department_id,
                        Permission.code.in_(allowed_codes)
                    )
                    .first()
                )
                if dept_perm:
                    return
    except Exception:
        pass

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Permission Denied: You do not have permission to activate or manage institution licenses (requires 'INSTITUTION_LICENSE_ACTIVATE' or Administrator role)."
    )


@router.post("/validate", summary="Validate a license token without activating")
def validate_license(
    payload: schemas.LicenseValidationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Cryptographically inspect and validate a license token string."""
    _assert_can_activate_license(current_user, db)
    return services.validate_license_token(payload.license_token)


@router.post("/activate", summary="Activate a cryptographically signed license")
def activate_license(
    payload: schemas.LicenseActivationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Activate and bind a cryptographically verified license to the institution."""
    _assert_can_activate_license(current_user, db)
    lic = services.activate_license(
        db=db,
        institution_id=payload.institution_id,
        license_token=payload.license_token,
        activated_by=current_user.id
    )
    return {
        "status": "success",
        "message": f"License successfully activated for {lic.issued_to}.",
        "license_key": lic.license_key,
        "serial_number": lic.serial_number,
        "tier": lic.tier,
        "valid_until": lic.valid_until,
        "enabled_modules": lic.enabled_modules
    }


@router.post("/generate", summary="Master license generator (Disabled on Core Banking Port 8000)")
def generate_license():
    """
    Security Barrier Enforcement:
    License generation has been physically separated from Core Banking System (Port 8000).
    Sovereign license minting must be performed through the dedicated License Generation
    Authority Engine running on Port 8005.
    """
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=(
            "Security Architecture Policy: License generation is disabled on Core Banking Port 8000. "
            "To issue new cryptographic licenses, connect to the dedicated License Generation Authority Engine on Port 8005."
        )
    )
