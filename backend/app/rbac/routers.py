from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.core import get_current_active_user, require_permission
from app.institution.models import User, Employee, DepartmentPermission
from app.rbac import services
from app.rbac.schemas import (
    RoleCreate, RoleUpdate, RoleOut, RoleDetailOut,
    GrantPermissionsRequest, GrantPermissionsByCodeRequest,
    RevokePermissionsRequest, RevokePermissionsByCodeRequest,
    AssignRoleRequest, RevokeRoleRequest,
    UserRoleOut, PermissionOut,
    PermissionGrantResult, PermissionRevokeResult,
    PermissionCheckResult,
    DepartmentSummaryOut, DepartmentDetailOut,
    DepartmentCloneRequest, DepartmentUpdateIn,
    UserEffectivePermissionsOut,
)

router = APIRouter(
    prefix="/rbac",
    tags=["RBAC - Roles & Permissions"],
    dependencies=[Depends(get_current_active_user)],
)


# ══════════════════════════════════════════════════════════════════════════════
#  PERMISSIONS (read-only — seeded from CSV)
# ══════════════════════════════════════════════════════════════════════════════

@router.get(
    "/permissions",
    response_model=List[PermissionOut],
    summary="List all seeded permissions",
    description="Filter by module, resource, action, or free-text search.",
)
def list_permissions(
    module: Optional[str] = Query(None, description="e.g. Account, Loan, GL"),
    resource: Optional[str] = Query(None, description="e.g. Account, LoanRepayment"),
    action: Optional[str] = Query(None, description="e.g. CREATE, VIEW, APPROVE"),
    search: Optional[str] = Query(None, description="Search in code or description"),
    skip: int = Query(0, ge=0),
    limit: int = Query(1000, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    return services.list_permissions(db, module=module, resource=resource,
                                     action=action, search=search,
                                     skip=skip, limit=limit)


@router.post(
    "/seed-permissions",
    summary="Seed/sync all permissions from the CSV catalogue",
)
def seed_permissions(db: Session = Depends(get_db)):
    from app.seeders.seed_permissions import seed_permissions as _seed
    return _seed(db)


# ══════════════════════════════════════════════════════════════════════════════
#  DEPARTMENT PERMISSIONS (Primary RBAC Assignment Unit)
# ══════════════════════════════════════════════════════════════════════════════

@router.get(
    "/departments",
    response_model=List[DepartmentSummaryOut],
    summary="List departments with permission stats for an institution",
)
def list_departments_with_permissions(
    institution_id: UUID = Query(...),
    db: Session = Depends(get_db),
):
    return services.list_departments_with_permissions(db, institution_id)


@router.post(
    "/institutions/{institution_id}/seed-departments",
    response_model=List[DepartmentSummaryOut],
    summary="Seed standard banking departments with initial permission bundles for an institution",
)
def seed_institution_departments(
    institution_id: UUID,
    db: Session = Depends(get_db),
):
    services.auto_seed_institution_departments(db, institution_id)
    return services.list_departments_with_permissions(db, institution_id)


@router.get(
    "/departments/{department_id}",
    response_model=DepartmentDetailOut,
    summary="Get department details and full list of granted permissions",
)
def get_department_detail(department_id: UUID, db: Session = Depends(get_db)):
    dept = services.get_department(db, department_id)
    perms = services.get_department_permissions(db, department_id)
    return DepartmentDetailOut(
        id=dept.id,
        institution_id=dept.institution_id,
        name=dept.name,
        parent_department_id=dept.parent_department_id,
        token_expiry_minutes=dept.token_expiry_minutes or 60,
        created_at=dept.created_at,
        permission_count=len(perms),
        permissions=[PermissionOut.model_validate(p) for p in perms],
    )


@router.patch(
    "/departments/{department_id}",
    response_model=DepartmentSummaryOut,
    summary="Update department parameters and token expiration policy",
)
def update_department_rbac(
    department_id: UUID,
    payload: DepartmentUpdateIn,
    db: Session = Depends(get_db),
):
    dept = services.get_department(db, department_id)
    if payload.name is not None and payload.name.strip():
        dept.name = payload.name.strip()
    if payload.token_expiry_minutes is not None:
        dept.token_expiry_minutes = payload.token_expiry_minutes
    if payload.parent_department_id is not None:
        if payload.parent_department_id == department_id:
            from fastapi import HTTPException
            raise HTTPException(status_code=400, detail="Department cannot be its own parent")
        dept.parent_department_id = payload.parent_department_id
    db.commit()
    db.refresh(dept)
    p_count = db.query(DepartmentPermission).filter(DepartmentPermission.department_id == dept.id).count()
    e_count = db.query(Employee).filter(Employee.department_id == dept.id).count()
    return DepartmentSummaryOut(
        id=dept.id,
        institution_id=dept.institution_id,
        name=dept.name,
        parent_department_id=dept.parent_department_id,
        token_expiry_minutes=dept.token_expiry_minutes or 60,
        permission_count=p_count,
        employee_count=e_count,
        created_at=dept.created_at,
    )


@router.get(
    "/departments/{department_id}/permissions",
    response_model=List[PermissionOut],
    summary="List permissions currently granted to a department",
)
def get_department_permissions(department_id: UUID, db: Session = Depends(get_db)):
    perms = services.get_department_permissions(db, department_id)
    return [PermissionOut.model_validate(p) for p in perms]


@router.post(
    "/departments/{department_id}/permissions/grant",
    response_model=PermissionGrantResult,
    summary="Grant permissions to a department by permission ID",
)
def grant_department_permissions(
    department_id: UUID,
    payload: GrantPermissionsRequest,
    current_user=Depends(require_permission("PERMISSION_DEPARTMENT_GRANT", "SECURITY_PERMISSION_UPDATE", "SECURITY_ROLE_CREATE")),
    db: Session = Depends(get_db),
):
    return services.grant_department_permissions(db, department_id, payload)


@router.post(
    "/departments/{department_id}/permissions/grant-by-code",
    response_model=PermissionGrantResult,
    summary="Grant permissions to a department by permission code",
)
def grant_department_permissions_by_code(
    department_id: UUID,
    payload: GrantPermissionsByCodeRequest,
    current_user=Depends(require_permission("PERMISSION_DEPARTMENT_GRANT", "SECURITY_PERMISSION_UPDATE", "SECURITY_ROLE_CREATE")),
    db: Session = Depends(get_db),
):
    return services.grant_department_permissions_by_code(db, department_id, payload)


@router.post(
    "/departments/{department_id}/permissions/revoke",
    response_model=PermissionRevokeResult,
    summary="Revoke permissions from a department by permission ID",
)
def revoke_department_permissions(
    department_id: UUID,
    payload: RevokePermissionsRequest,
    current_user=Depends(require_permission("PERMISSION_DEPARTMENT_GRANT", "SECURITY_PERMISSION_UPDATE", "SECURITY_ROLE_CREATE")),
    db: Session = Depends(get_db),
):
    return services.revoke_department_permissions(db, department_id, payload)


@router.post(
    "/departments/{department_id}/permissions/revoke-by-code",
    response_model=PermissionRevokeResult,
    summary="Revoke permissions from a department by permission code",
)
def revoke_department_permissions_by_code(
    department_id: UUID,
    payload: RevokePermissionsByCodeRequest,
    current_user=Depends(require_permission("PERMISSION_DEPARTMENT_GRANT", "SECURITY_PERMISSION_UPDATE", "SECURITY_ROLE_CREATE")),
    db: Session = Depends(get_db),
):
    return services.revoke_department_permissions_by_code(db, department_id, payload)


@router.delete(
    "/departments/{department_id}/permissions",
    summary="Revoke ALL permissions from a department",
)
def revoke_all_department_permissions(department_id: UUID, db: Session = Depends(get_db)):
    return services.revoke_all_department_permissions(db, department_id)


@router.post(
    "/departments/{department_id}/clone-permissions",
    response_model=PermissionGrantResult,
    summary="Clone permissions from another department template",
)
def clone_department_permissions(
    department_id: UUID,
    payload: DepartmentCloneRequest,
    db: Session = Depends(get_db),
):
    return services.clone_department_permissions(db, target_department_id=department_id, source_department_id=payload.source_department_id)


# ══════════════════════════════════════════════════════════════════════════════
#  USER EFFECTIVE PERMISSIONS & CURRENT SESSION
# ══════════════════════════════════════════════════════════════════════════════

@router.get(
    "/me/permissions",
    response_model=UserEffectivePermissionsOut,
    summary="Get effective permissions for current logged-in user",
)
def get_my_permissions(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.get_user_effective_permissions(db, current_user.id)


@router.get(
    "/users/{user_id}/effective-permissions",
    response_model=UserEffectivePermissionsOut,
    summary="Get all effective permissions for any user (Department + Roles)",
)
def get_user_effective_permissions(user_id: UUID, db: Session = Depends(get_db)):
    return services.get_user_effective_permissions(db, user_id)


@router.get(
    "/users/{user_id}/check-permission",
    response_model=PermissionCheckResult,
    summary="Check if a user has a specific permission (via Department or Role)",
)
def check_permission(
    user_id: UUID,
    permission_code: str = Query(..., description="e.g. ACCOUNT_ACCOUNT_CREATE"),
    db: Session = Depends(get_db),
):
    return services.check_user_permission(db, user_id, permission_code)


# ══════════════════════════════════════════════════════════════════════════════
#  ROLES (Supplementary User Roles)
# ══════════════════════════════════════════════════════════════════════════════

@router.get(
    "/roles",
    response_model=List[RoleOut],
    summary="List all roles (optionally filtered by institution)",
)
def list_roles(
    institution_id: Optional[UUID] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    return services.list_roles(db, institution_id, skip=skip, limit=limit)


@router.post(
    "/roles",
    response_model=RoleOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new role",
)
def create_role(payload: RoleCreate, db: Session = Depends(get_db)):
    return services.create_role(db, payload)


@router.get(
    "/roles/{role_id}",
    response_model=RoleDetailOut,
    summary="Get a role with its full list of granted permissions",
)
def get_role(role_id: UUID, db: Session = Depends(get_db)):
    role = services.get_role(db, role_id)
    perms = services.get_role_permissions(db, role_id)
    return RoleDetailOut(
        id=role.id,
        institution_id=role.institution_id,
        name=role.name,
        description=role.description,
        created_at=role.created_at,
        permissions=[PermissionOut.model_validate(p) for p in perms],
    )


@router.put(
    "/roles/{role_id}",
    response_model=RoleOut,
    summary="Update a role name or description",
)
def update_role(role_id: UUID, payload: RoleUpdate, db: Session = Depends(get_db)):
    return services.update_role(db, role_id, payload)


@router.delete(
    "/roles/{role_id}",
    summary="Delete a role",
)
def delete_role(role_id: UUID, db: Session = Depends(get_db)):
    return services.delete_role(db, role_id)


@router.get(
    "/roles/{role_id}/permissions",
    response_model=List[PermissionOut],
    summary="List permissions currently granted to a role",
)
def get_role_permissions(role_id: UUID, db: Session = Depends(get_db)):
    return services.get_role_permissions(db, role_id)


@router.post(
    "/roles/{role_id}/permissions/grant",
    response_model=PermissionGrantResult,
    summary="Grant permissions to a role by permission ID",
)
def grant_permissions(
    role_id: UUID,
    payload: GrantPermissionsRequest,
    db: Session = Depends(get_db),
):
    return services.grant_permissions(db, role_id, payload)


@router.post(
    "/roles/{role_id}/permissions/grant-by-code",
    response_model=PermissionGrantResult,
    summary="Grant permissions to a role by permission code",
)
def grant_permissions_by_code(
    role_id: UUID,
    payload: GrantPermissionsByCodeRequest,
    db: Session = Depends(get_db),
):
    return services.grant_permissions_by_code(db, role_id, payload)


@router.post(
    "/roles/{role_id}/permissions/revoke",
    response_model=PermissionRevokeResult,
    summary="Revoke specific permissions from a role by permission ID",
)
def revoke_permissions(
    role_id: UUID,
    payload: RevokePermissionsRequest,
    db: Session = Depends(get_db),
):
    return services.revoke_permissions(db, role_id, payload)


@router.post(
    "/roles/{role_id}/permissions/revoke-by-code",
    response_model=PermissionRevokeResult,
    summary="Revoke specific permissions from a role by permission code",
)
def revoke_permissions_by_code(
    role_id: UUID,
    payload: RevokePermissionsByCodeRequest,
    db: Session = Depends(get_db),
):
    return services.revoke_permissions_by_code(db, role_id, payload)


@router.delete(
    "/roles/{role_id}/permissions",
    summary="Revoke ALL permissions from a role",
)
def revoke_all_permissions(role_id: UUID, db: Session = Depends(get_db)):
    return services.revoke_all_permissions(db, role_id)


# ══════════════════════════════════════════════════════════════════════════════
#  USER ↔ ROLE ASSIGNMENT
# ══════════════════════════════════════════════════════════════════════════════

@router.post(
    "/users/assign-role",
    response_model=UserRoleOut,
    status_code=status.HTTP_201_CREATED,
    summary="Assign a role to a user",
)
def assign_role(payload: AssignRoleRequest, db: Session = Depends(get_db)):
    ur = services.assign_role_to_user(db, payload)
    role = services.get_role(db, ur.role_id)
    return UserRoleOut(
        id=ur.id,
        user_id=ur.user_id,
        role_id=ur.role_id,
        role_name=role.name,
        assigned_at=ur.assigned_at,
    )


@router.post(
    "/users/revoke-role",
    summary="Revoke a role from a user",
)
def revoke_role(payload: RevokeRoleRequest, db: Session = Depends(get_db)):
    return services.revoke_role_from_user(db, payload)


@router.get(
    "/users/{user_id}/roles",
    response_model=List[UserRoleOut],
    summary="List all roles assigned to a user",
)
def list_user_roles(user_id: UUID, db: Session = Depends(get_db)):
    user_roles = services.list_user_roles(db, user_id)
    result = []
    for ur in user_roles:
        result.append(UserRoleOut(
            id=ur.id,
            user_id=ur.user_id,
            role_id=ur.role_id,
            role_name=ur.role.name,
            assigned_at=ur.assigned_at,
        ))
    return result
