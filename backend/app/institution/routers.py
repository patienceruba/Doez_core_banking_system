from uuid import UUID
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel
from app.auth.core import get_current_active_user
from sqlalchemy.orm import Session
from app.database import get_db
from app.institution.schemas import (
    LookupValueResponse, LookupValueCreate,
    SystemModuleInfo,
    InstitutionResponse, InstitutionCreate, InstitutionUpdate,
    InstitutionSettingResponse, InstitutionSettingCreate,
    DepartmentResponse, DepartmentCreate, DepartmentUpdate,
    BranchResponse, BranchCreate, BranchUpdate,
    EmployeeResponse, EmployeeCreate, EmployeeUpdate,
    UserResponse, UserCreate,
    StaffUserOnboardCreate, StaffUserDetailResponse, StaffUserUpdate,
    RoleResponse, RoleCreate,
    UserRoleAssignRequest, UserBranchAssignRequest
)
from app.institution.services import InstitutionService

from app.loans.policies import LoanWithdrawalRestrictionPolicy, get_loan_withdrawal_restriction_policy, set_loan_withdrawal_restriction_policy
from app.institution.models import Institution

router = APIRouter(prefix="/institution", tags=["Institution Module"], dependencies=[Depends(get_current_active_user)])


# =====================================================================
# 1. STATIC PATHS (Must be declared before /{institution_id} wildcards)
# =====================================================================

# --- Loan Repayment Withdrawal Restriction Policy ---
@router.get("/policies/loan-withdrawal-restriction", summary="Get active institution's loan repayment withdrawal policy")
def get_current_loan_withdrawal_policy(db: Session = Depends(get_db)):
    return get_loan_withdrawal_restriction_policy(db)


@router.put("/policies/loan-withdrawal-restriction", summary="Update active institution's loan repayment withdrawal policy")
def update_current_loan_withdrawal_policy(
    policy_in: LoanWithdrawalRestrictionPolicy,
    db: Session = Depends(get_db)
):
    inst = db.query(Institution).first()
    if not inst:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No institution found")
    return set_loan_withdrawal_restriction_policy(db, inst.id, policy_in)


# --- Available Modules ---
@router.get("/modules", response_model=List[SystemModuleInfo], summary="List all selectable CBS system modules")
def list_available_modules():
    return InstitutionService.list_available_modules()


# --- Lookups ---
@router.get("/lookups", response_model=List[LookupValueResponse], summary="Get lookup values by domain")
def list_lookups(
    domain: Optional[str] = Query(None, description="Domain (e.g. SALUTATION, MARITAL_STATUS, GENDER)"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db)
):
    return InstitutionService.get_lookups(db, domain=domain, skip=skip, limit=limit)


@router.post("/lookups", response_model=LookupValueResponse, status_code=status.HTTP_201_CREATED, summary="Create a lookup value")
def create_lookup(lookup_in: LookupValueCreate, db: Session = Depends(get_db)):
    return InstitutionService.create_lookup(db, lookup_in)


# --- Branches (Cross-Institution & Direct CRUD) ---
@router.get("/branches", response_model=List[BranchResponse], summary="List all branches across institutions")
def list_all_branches(
    institution_id: Optional[UUID] = Query(None),
    q: Optional[str] = Query(None),
    status_code: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    return InstitutionService.list_branches(db, institution_id=institution_id, q=q, status_code=status_code)


@router.get("/branches/{branch_id}", response_model=BranchResponse, summary="Get branch by ID")
def get_branch(branch_id: UUID, db: Session = Depends(get_db)):
    return InstitutionService.get_branch(db, branch_id)


@router.post("/branches", response_model=BranchResponse, status_code=status.HTTP_201_CREATED, summary="Create branch")
def create_branch(branch_in: BranchCreate, db: Session = Depends(get_db)):
    return InstitutionService.create_branch(db, branch_in)


@router.patch("/branches/{branch_id}", response_model=BranchResponse, summary="Update branch details")
def update_branch(branch_id: UUID, branch_in: BranchUpdate, db: Session = Depends(get_db)):
    return InstitutionService.update_branch(db, branch_id, branch_in)


# --- Departments ---
@router.get("/departments", response_model=List[DepartmentResponse], summary="List all departments")
def list_all_departments(institution_id: Optional[UUID] = Query(None), db: Session = Depends(get_db)):
    return InstitutionService.list_departments(db, institution_id=institution_id)


@router.post("/departments", response_model=DepartmentResponse, status_code=status.HTTP_201_CREATED, summary="Create department")
def create_department(dept_in: DepartmentCreate, db: Session = Depends(get_db)):
    return InstitutionService.create_department(db, dept_in)


@router.patch("/departments/{department_id}", response_model=DepartmentResponse, summary="Update department and token expiration")
def update_department(department_id: UUID, dept_in: DepartmentUpdate, db: Session = Depends(get_db)):
    return InstitutionService.update_department(db, department_id, dept_in)


# --- Employees ---
@router.post("/employees", response_model=EmployeeResponse, status_code=status.HTTP_201_CREATED, summary="Create employee")
def create_employee(emp_in: EmployeeCreate, db: Session = Depends(get_db)):
    return InstitutionService.create_employee(db, emp_in)


@router.patch("/employees/{employee_id}", response_model=EmployeeResponse, summary="Update employee details, department, or branch")
def update_employee(employee_id: UUID, emp_in: EmployeeUpdate, db: Session = Depends(get_db)):
    return InstitutionService.update_employee(db, employee_id, emp_in)


# --- Users & Staff Management ---
@router.post("/users/onboard", response_model=StaffUserDetailResponse, status_code=status.HTTP_201_CREATED, summary="Onboard new staff member and create login user account")
def onboard_staff_user(payload: StaffUserOnboardCreate, db: Session = Depends(get_db)):
    return InstitutionService.onboard_staff_user(db, payload)


@router.get("/users", response_model=List[StaffUserDetailResponse], summary="List staff users with department and branch info")
def list_staff_users(
    institution_id: Optional[UUID] = Query(None, description="Institution ID"),
    department_id: Optional[UUID] = Query(None),
    branch_id: Optional[UUID] = Query(None),
    q: Optional[str] = Query(None, description="Search by name, username, email, or employee number"),
    is_active: Optional[bool] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=500),
    db: Session = Depends(get_db)
):
    return InstitutionService.list_staff_users(
        db,
        institution_id=institution_id,
        department_id=department_id,
        branch_id=branch_id,
        q=q,
        is_active=is_active,
        skip=skip,
        limit=limit
    )


@router.get("/users/{user_id}", response_model=StaffUserDetailResponse, summary="Get staff user details")
def get_staff_user(user_id: UUID, db: Session = Depends(get_db)):
    return InstitutionService.get_staff_user(db, user_id)


@router.patch("/users/{user_id}", response_model=StaffUserDetailResponse, summary="Update staff user details, department, or password")
def update_staff_user(user_id: UUID, payload: StaffUserUpdate, db: Session = Depends(get_db)):
    return InstitutionService.update_staff_user(db, user_id, payload)


@router.post("/users/{user_id}/resend-credentials", summary="Regenerate temporary password and resend login credentials email")
def resend_user_credentials(user_id: UUID, db: Session = Depends(get_db)):
    return InstitutionService.resend_welcome_credentials(db, user_id)


class SendResetLinkRequest(BaseModel):
    frontend_base_url: Optional[str] = None


@router.post("/users/{user_id}/send-reset-link", summary="Send a 30-minute single-use password reset link to the user's email")
def send_user_password_reset_link(
    user_id: UUID,
    payload: Optional[SendResetLinkRequest] = None,
    db: Session = Depends(get_db),
):
    base_url = payload.frontend_base_url if payload else None
    return InstitutionService.send_password_reset_link(db, user_id, frontend_base_url=base_url)


@router.post("/users", response_model=UserResponse, status_code=status.HTTP_201_CREATED, summary="Create user account for existing employee")
def create_user(user_in: UserCreate, db: Session = Depends(get_db)):
    return InstitutionService.create_user(db, user_in)


@router.post("/users/branches", summary="Assign user to branch")
def assign_user_branch(req: UserBranchAssignRequest, db: Session = Depends(get_db)):
    ub = InstitutionService.assign_user_branch(db, req.user_id, req.branch_id, is_default=req.is_default)
    return {"message": "Branch assigned successfully", "user_id": ub.user_id, "branch_id": ub.branch_id, "is_default": ub.is_default}


# --- Roles & Permissions ---
@router.post("/roles", response_model=RoleResponse, status_code=status.HTTP_201_CREATED, summary="Create role")
def create_role(role_in: RoleCreate, db: Session = Depends(get_db)):
    return InstitutionService.create_role(db, role_in)


@router.post("/users/roles", summary="Assign role to user")
def assign_user_role(req: UserRoleAssignRequest, db: Session = Depends(get_db)):
    ur = InstitutionService.assign_role_to_user(db, req.user_id, req.role_id)
    return {"message": "Role assigned successfully", "user_id": ur.user_id, "role_id": ur.role_id}


# --- Current Institution (Single Institution per Database) ---
@router.get("/current", response_model=InstitutionResponse, summary="Get current database institution profile")
@router.get("/profile", response_model=InstitutionResponse, summary="Get current database institution profile")
def get_current_institution(db: Session = Depends(get_db)):
    return InstitutionService.get_current_institution(db)


@router.patch("/current", response_model=InstitutionResponse, summary="Update current database institution profile")
@router.patch("/profile", response_model=InstitutionResponse, summary="Update current database institution profile")
def update_current_institution(inst_in: InstitutionUpdate, db: Session = Depends(get_db)):
    return InstitutionService.update_current_institution(db, inst_in)


# =====================================================================
# 2. INSTITUTION COLLECTION & PARAMETERIZED ROUTES
# =====================================================================

@router.get("", response_model=List[InstitutionResponse], summary="List all institutions")
def list_institutions(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db)
):
    return InstitutionService.list_institutions(db, skip=skip, limit=limit)


@router.post("", response_model=InstitutionResponse, status_code=status.HTTP_201_CREATED, summary="Create or update primary institution")
def create_institution(inst_in: InstitutionCreate, db: Session = Depends(get_db)):
    return InstitutionService.create_institution(db, inst_in)


@router.get("/{institution_id}/branches", response_model=List[BranchResponse], summary="List branches for institution")
def list_institution_branches(institution_id: UUID, db: Session = Depends(get_db)):
    return InstitutionService.list_branches(db, institution_id=institution_id)


@router.get("/{institution_id}/departments", response_model=List[DepartmentResponse], summary="List departments for institution")
def list_departments(institution_id: UUID, db: Session = Depends(get_db)):
    return InstitutionService.list_departments(db, institution_id)


@router.get("/{institution_id}/employees", response_model=List[EmployeeResponse], summary="List employees for institution")
def list_employees(
    institution_id: UUID,
    branch_id: Optional[UUID] = Query(None),
    db: Session = Depends(get_db)
):
    return InstitutionService.list_employees(db, institution_id, branch_id=branch_id)


@router.get("/{institution_id}/settings", response_model=List[InstitutionSettingResponse], summary="Get institution settings")
def get_settings(institution_id: UUID, db: Session = Depends(get_db)):
    return InstitutionService.get_settings(db, institution_id)


@router.post("/{institution_id}/settings", response_model=InstitutionSettingResponse, summary="Upsert institution setting")
def set_setting(institution_id: UUID, setting_in: InstitutionSettingCreate, db: Session = Depends(get_db)):
    return InstitutionService.set_setting(db, institution_id, setting_in)


@router.get("/{institution_id}/policies/loan-withdrawal-restriction", summary="Get institution loan repayment withdrawal policy")
def get_institution_loan_withdrawal_policy(institution_id: UUID, db: Session = Depends(get_db)):
    return get_loan_withdrawal_restriction_policy(db, institution_id)


@router.put("/{institution_id}/policies/loan-withdrawal-restriction", summary="Update institution loan repayment withdrawal policy")
def update_institution_loan_withdrawal_policy(
    institution_id: UUID,
    policy_in: LoanWithdrawalRestrictionPolicy,
    db: Session = Depends(get_db)
):
    return set_loan_withdrawal_restriction_policy(db, institution_id, policy_in)


@router.get("/{institution_id}", response_model=InstitutionResponse, summary="Get institution by ID")
def get_institution(institution_id: UUID, db: Session = Depends(get_db)):
    return InstitutionService.get_institution(db, institution_id)


@router.patch("/{institution_id}", response_model=InstitutionResponse, summary="Update institution details")
def update_institution(institution_id: UUID, inst_in: InstitutionUpdate, db: Session = Depends(get_db)):
    return InstitutionService.update_institution(db, institution_id, inst_in)
