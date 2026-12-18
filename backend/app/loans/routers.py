import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.auth.core import get_current_active_user, is_admin_or_supervisor, require_permission
from sqlalchemy.orm import Session

from app.database import get_atomic_repayment_db, get_db, get_loans_db
from app.loans import corrections, policies, schemas, services

router = APIRouter(prefix="/loans", tags=["Loan Management"], dependencies=[Depends(get_current_active_user)])


def _is_global_admin(user) -> bool:
    return bool(
        getattr(user, "is_admin", False)
        or getattr(user, "username", "").lower() in {"admin", "superuser", "superadmin"}
    )


def _has_loan_disbursement_supervisor_role(user, db: Session) -> bool:
    if not user:
        return False
    from app.institution.models import Role, UserRole

    return db.query(Role.id).join(
        UserRole,
        UserRole.role_id == Role.id,
    ).filter(
        UserRole.user_id == user.id,
        Role.name == "SUPERVISOR",
    ).first() is not None


def _has_loan_disbursement_approval_permission(user, db: Session) -> bool:
    if not user:
        return False
    from app.rbac.services import check_user_permission

    return check_user_permission(
        db,
        user.id,
        "LOAN_LOANDISBURSEMENT_APPROVE",
    ).has_permission


# ==================== LOAN PRODUCTS ====================
@router.post("/products", response_model=schemas.LoanProductOut, status_code=status.HTTP_201_CREATED)
def create_loan_product(
    payload: schemas.LoanProductCreate,
    current_user=Depends(require_permission("LOAN_LOANPRODUCT_CREATE", "PRODUCT_LOANPRODUCT_CREATE")),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    """Create a loan product configuration with interest rules, limits, and terms."""
    return services.create_loan_product(db, payload, cbs_db=cbs_db)


@router.get("/products", response_model=List[schemas.LoanProductOut])
def list_loan_products(
    institution_id: Optional[str] = Query(None),
    is_active: Optional[bool] = Query(None),
    current_user=Depends(require_permission("LOAN_LOANPRODUCT_VIEW", "PRODUCT_LOANPRODUCT_VIEW", "LOAN_LOAN_VIEW", "LOAN_LOANAPPLICATION_VIEW")),
    db: Session = Depends(get_loans_db)
):
    """List loan products."""
    inst_uuid = None
    if institution_id and institution_id.strip() and institution_id.strip().upper() != "ALL":
        try:
            inst_uuid = uuid.UUID(institution_id.strip())
        except (ValueError, AttributeError):
            inst_uuid = None
    return services.list_loan_products(db, institution_id=inst_uuid, is_active=is_active)


@router.get("/products/{product_id}", response_model=schemas.LoanProductOut)
def get_loan_product(
    product_id: uuid.UUID,
    current_user=Depends(require_permission("LOAN_LOANPRODUCT_VIEW", "PRODUCT_LOANPRODUCT_VIEW", "LOAN_LOAN_VIEW", "LOAN_LOANAPPLICATION_VIEW")),
    db: Session = Depends(get_loans_db)
):
    """Get loan product details."""
    return services.get_loan_product(db, product_id)


@router.patch("/products/{product_id}", response_model=schemas.LoanProductOut)
def update_loan_product(
    product_id: uuid.UUID,
    payload: schemas.LoanProductUpdate,
    current_user=Depends(require_permission("LOAN_LOANPRODUCT_UPDATE", "PRODUCT_LOANPRODUCT_UPDATE", "LOAN_LOANPRODUCT_ACTIVATE", "LOAN_LOANPRODUCT_DEACTIVATE")),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    """Update loan product parameters."""
    return services.update_loan_product(db, product_id, payload, cbs_db=cbs_db)


@router.get(
    "/clients/{client_id}/auto-repayment-mandates",
    response_model=List[schemas.LoanAutoRepaymentMandateOut],
)
def list_client_auto_repayment_mandates(
    client_id: uuid.UUID,
    current_user=Depends(require_permission(
        "LOAN_LOAN_VIEW",
        "LOAN_LOANREPAYMENT_VIEW",
        "LOAN_LOANREPAYMENT_CREATE",
        "LOAN_LOANREPAYMENT_APPROVE",
    )),
    db: Session = Depends(get_loans_db),
):
    if not current_user.institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User has no institution assigned.")
    return policies.list_auto_repayment_mandates(db, client_id, current_user.institution_id)


@router.put(
    "/clients/{client_id}/auto-repayment-mandates",
    response_model=schemas.LoanAutoRepaymentMandateOut,
)
def authorize_client_auto_repayment_mandate(
    client_id: uuid.UUID,
    payload: schemas.LoanAutoRepaymentMandateCreate,
    current_user=Depends(require_permission("LOAN_LOAN_UPDATE", "LOAN_LOANREPAYMENT_CREATE")),
    db: Session = Depends(get_atomic_repayment_db),
    cbs_db: Session = Depends(get_atomic_repayment_db),
):
    if not current_user.institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User has no institution assigned.")
    return policies.set_auto_repayment_mandate(
        db,
        cbs_db,
        client_id,
        payload.funding_account_id,
        payload.consent_reference,
        current_user.id,
        institution_id=current_user.institution_id,
    )


@router.post(
    "/auto-repayment-mandates/{mandate_id}/revoke",
    response_model=schemas.LoanAutoRepaymentMandateOut,
)
def revoke_client_auto_repayment_mandate(
    mandate_id: uuid.UUID,
    payload: schemas.LoanAutoRepaymentMandateRevoke,
    current_user=Depends(require_permission("LOAN_LOAN_UPDATE", "LOAN_LOANREPAYMENT_CREATE")),
    db: Session = Depends(get_loans_db),
):
    if not current_user.institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User has no institution assigned.")
    return policies.revoke_auto_repayment_mandate(
        db,
        mandate_id,
        current_user.institution_id,
        current_user.id,
        payload.reason,
    )


# ==================== LOAN APPLICATIONS ====================
@router.post("/applications", response_model=schemas.LoanApplicationOut, status_code=status.HTTP_201_CREATED)
def create_loan_application(
    payload: schemas.LoanApplicationCreate,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_LOANAPPLICATION_CREATE", "LOAN_LOANAPPLICATION_SUBMIT", "LOAN_APPLICATION_CREATE", "LOAN_LOAN_CREATE")),
):
    """Submit a loan application from a client; the submitting loan officer is assigned to the client."""
    if not payload.created_by:
        payload.created_by = current_user.id
    return services.create_loan_application(db, payload, cbs_db=cbs_db)


@router.get("/applications", response_model=List[schemas.LoanApplicationOut])
def list_loan_applications(
    institution_id: Optional[str] = Query(None),
    client_id: Optional[str] = Query(None),
    status_code: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user=Depends(require_permission("LOAN_LOANAPPLICATION_VIEW", "LOAN_LOANAPPROVAL_VIEW", "LOAN_LOAN_VIEW", "LOAN_APPLICATION_VIEW")),
    db: Session = Depends(get_loans_db)
):
    """List loan applications."""
    inst_uuid = None
    if institution_id and institution_id.strip() and institution_id.strip().upper() != "ALL":
        try:
            inst_uuid = uuid.UUID(institution_id.strip())
        except (ValueError, AttributeError):
            inst_uuid = None

    c_uuid = None
    if client_id and client_id.strip() and client_id.strip().upper() != "ALL":
        try:
            c_uuid = uuid.UUID(client_id.strip())
        except (ValueError, AttributeError):
            c_uuid = None

    st_code = status_code.strip() if status_code and status_code.strip() and status_code.strip().upper() != "ALL" else None

    return services.list_loan_applications(
        db,
        institution_id=inst_uuid,
        client_id=c_uuid,
        status_code=st_code,
        skip=skip,
        limit=limit
    )


@router.get("/applications/{application_id}", response_model=schemas.LoanApplicationOut)
def get_loan_application(
    application_id: uuid.UUID,
    current_user=Depends(require_permission("LOAN_LOANAPPLICATION_VIEW", "LOAN_LOANAPPROVAL_VIEW", "LOAN_LOAN_VIEW", "LOAN_APPLICATION_VIEW")),
    db: Session = Depends(get_loans_db)
):
    """Get loan application details."""
    return services.get_loan_application(db, application_id)


@router.post("/applications/{application_id}/decide", response_model=schemas.LoanApplicationOut)
def decide_loan_application(
    application_id: uuid.UUID,
    payload: schemas.LoanApplicationDecision,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission(
        "LOAN_LOANAPPROVAL_APPROVE",
        "LOAN_LOANAPPROVAL_REJECT",
        "LOAN_LOANAPPROVAL_RETURN",
        "LOAN_APPLICATION_APPROVE",
        "LOAN_APPLICATION_DECIDE",
        "LOAN_APPLICATION_REJECT",
        "LOAN_LOAN_APPROVE",
    ))
):
    """Approve or reject a loan application, optionally applying fee corrections/waivers during underwriting."""
    if not payload.approver_id:
        payload.approver_id = current_user.id
    return services.decide_loan_application(db, application_id, payload, cbs_db=cbs_db)


@router.post("/applications/{application_id}/correct-fee", response_model=schemas.LoanApplicationOut)
def correct_loan_application_fee(
    application_id: uuid.UUID,
    payload: schemas.LoanApplicationFeeCorrectionRequest,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission(
        "LOAN_LOANAPPLICATION_UPDATE",
        "LOAN_LOANAPPROVAL_APPROVE",
        "TRANSACTION_FEE_WAIVE",
        "TRANSACTION_FEE_UPDATE",
        "LOAN_APPLICATION_APPROVE",
        "LOAN_APPLICATION_UPDATE",
    ))
):
    """Correct, adjust or waive application fee directly within the loan application process."""
    if not payload.approver_id:
        payload.approver_id = current_user.id
    return services.correct_loan_application_fee(db, application_id, payload, cbs_db=cbs_db)


# ==================== LOANS ====================
@router.post("/seed", summary="Auto-provision standard loan products and initial demo loans")
def seed_loans(
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_LOANPRODUCT_CREATE", "LOAN_LOAN_CREATE", "SYSTEM_SYSTEMSETTING_UPDATE"))
):
    """Seed standard core loan products and active loans for the current institution."""
    from app.seeders.seed_loans import seed_loans_and_products
    return seed_loans_and_products(cbs_db, loans_db=db)


@router.post("", response_model=schemas.LoanOut, status_code=status.HTTP_201_CREATED)
def create_loan(
    payload: schemas.LoanCreate,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_LOAN_CREATE", "LOAN_LOANAPPROVAL_APPROVE", "LOAN_APPLICATION_APPROVE")),
):
    """Book a new loan and generate its initial payment schedule."""
    if not payload.created_by:
        payload.created_by = current_user.id
    return services.create_loan(db, payload, cbs_db=cbs_db)


@router.get("", response_model=List[schemas.LoanOut])
def list_loans(
    institution_id: Optional[str] = Query(None),
    client_id: Optional[str] = Query(None),
    status_code: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user=Depends(require_permission(
        "LOAN_LOAN_VIEW",
        "LOAN_LOANAPPLICATION_VIEW",
        "LOAN_COLLATERAL_VIEW",
        "LOAN_LOANDISBURSEMENT_VIEW",
        "LOAN_LOANREPAYMENT_VIEW",
        "LOAN_PROVISIONING_VIEW",
        "PROVISIONING_CLASSIFICATION_VIEW",
    )),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    """List loans with optional filters."""
    inst_uuid = None
    if institution_id and institution_id.strip() and institution_id.strip().upper() != "ALL":
        try:
            inst_uuid = uuid.UUID(institution_id.strip())
        except (ValueError, AttributeError):
            inst_uuid = None

    c_uuid = None
    if client_id and client_id.strip() and client_id.strip().upper() != "ALL":
        try:
            c_uuid = uuid.UUID(client_id.strip())
        except (ValueError, AttributeError):
            c_uuid = None

    st_code = status_code.strip() if status_code and status_code.strip() and status_code.strip().upper() != "ALL" else None

    try:
        raw_loans = services.list_loans(
            db,
            institution_id=inst_uuid,
            client_id=c_uuid,
            status_code=st_code,
            skip=skip,
            limit=limit,
            cbs_db=cbs_db,
        )

        out: List[schemas.LoanOut] = []
        for l in raw_loans:
            try:
                out.append(schemas.LoanOut.model_validate(l))
            except Exception as val_err:
                import traceback
                print(f"[Loan serialization fallback for {getattr(l, 'id', None)}]: {val_err}\n{traceback.format_exc()}")
                safe_item = schemas.LoanOut(
                    id=l.id,
                    institution_id=l.institution_id,
                    branch_id=l.branch_id,
                    client_id=l.client_id,
                    loan_product_id=l.loan_product_id,
                    loan_application_id=l.loan_application_id,
                    account_id=l.account_id,
                    disbursement_account_id=l.disbursement_account_id,
                    loan_officer_id=l.loan_officer_id,
                    created_by=l.created_by,
                    loan_number=l.loan_number or f"LN-{str(l.id)[:8]}",
                    currency_code=l.currency_code or "RWF",
                    principal_amount=l.principal_amount or 0,
                    interest_rate=l.interest_rate or 0,
                    interest_method_code=l.interest_method_code or "DECLINING_BALANCE",
                    interest_method_domain=l.interest_method_domain or "LOAN_INTEREST_METHOD",
                    term_months=l.term_months or 12,
                    repayment_frequency_code=l.repayment_frequency_code or "MTH",
                    status_code=l.status_code or "ACTIVE",
                    status_domain=l.status_domain or "LOAN_STATUS",
                    disbursement_date=l.disbursement_date,
                    maturity_date=l.maturity_date,
                    total_principal_paid=l.total_principal_paid or 0,
                    total_interest_paid=l.total_interest_paid or 0,
                    total_fees_paid=l.total_fees_paid or 0,
                    total_fees_due=getattr(l, "total_fees_due", 0),
                    outstanding_fees=getattr(l, "outstanding_fees", 0),
                    total_penalty_paid=l.total_penalty_paid or 0,
                    outstanding_principal=l.outstanding_principal or 0,
                    outstanding_interest=l.outstanding_interest or 0,
                    days_past_due=l.days_past_due or 0,
                    closed_at=l.closed_at,
                    created_at=l.created_at,
                    updated_at=l.updated_at,
                    disbursements=[],
                    guarantors=[],
                    collaterals=[],
                    accrual_summary=getattr(l, "accrual_summary", None)
                )
                out.append(safe_item)
        return out
    except Exception as e:
        import traceback
        tb = traceback.format_exc()
        print(f"[FATAL in list_loans]: {tb}")
        from fastapi import HTTPException
        raise HTTPException(status_code=500, detail=f"Loan query error: {str(e)}")


# ==================== COLLATERAL SETTINGS & PREFERENCES ====================
@router.get("/collateral/settings", response_model=List[schemas.CollateralTypeSettingOut], summary="List Collateral Type Preferences and Haircuts")
def list_collateral_settings(
    institution_id: Optional[str] = Query(None),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission(
        "LOAN_COLLATERAL_VIEW",
        "LOAN_LOANPRODUCT_VIEW",
        "LOAN_LOAN_VIEW",
        "LOAN_LOANAPPLICATION_VIEW",
        "LOAN_LOANAPPLICATION_CREATE",
        "LOAN_APPLICATION_CREATE",
    ))
):
    inst_uuid = None
    if institution_id and institution_id.strip() and institution_id.strip().upper() != "ALL":
        try:
            inst_uuid = uuid.UUID(institution_id.strip())
        except (ValueError, AttributeError):
            inst_uuid = None
    if not inst_uuid:
        inst_uuid = current_user.institution_id
    if not inst_uuid:
        from app.institution.models import Institution
        inst = cbs_db.query(Institution).first()
        inst_uuid = inst.id if inst else None

    return services.list_collateral_type_settings(db, institution_id=inst_uuid)


@router.post("/collateral/settings", response_model=schemas.CollateralTypeSettingOut, status_code=status.HTTP_201_CREATED, summary="Create Collateral Type Setting")
def create_collateral_setting(
    payload: schemas.CollateralTypeSettingCreate,
    db: Session = Depends(get_loans_db),
    current_user=Depends(require_permission("LOAN_COLLATERAL_CREATE", "LOAN_COLLATERAL_UPDATE", "LOAN_LOANPRODUCT_CREATE", "LOAN_LOAN_CREATE", "SYSTEM_SYSTEMSETTING_UPDATE"))
):
    return services.create_collateral_type_setting(db, payload)


@router.patch("/collateral/settings/{setting_id}", response_model=schemas.CollateralTypeSettingOut, summary="Update Collateral Haircut and LTV Preferences")
def update_collateral_setting(
    setting_id: uuid.UUID,
    payload: schemas.CollateralTypeSettingUpdate,
    db: Session = Depends(get_loans_db),
    current_user=Depends(require_permission("LOAN_COLLATERAL_UPDATE", "LOAN_LOANPRODUCT_UPDATE", "LOAN_LOAN_UPDATE", "SYSTEM_SYSTEMSETTING_UPDATE"))
):
    return services.update_collateral_type_setting(db, setting_id, payload)


@router.post("/collateral/settings/reset", response_model=List[schemas.CollateralTypeSettingOut], summary="Reset to Regulatory Standard Collateral Rules")
def reset_collateral_settings(
    institution_id: Optional[str] = Query(None),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_COLLATERAL_UPDATE", "LOAN_LOANPRODUCT_UPDATE", "LOAN_LOAN_UPDATE", "SYSTEM_SYSTEMSETTING_UPDATE"))
):
    inst_uuid = None
    if institution_id and institution_id.strip() and institution_id.strip().upper() != "ALL":
        try:
            inst_uuid = uuid.UUID(institution_id.strip())
        except (ValueError, AttributeError):
            inst_uuid = None
    if not inst_uuid:
        inst_uuid = current_user.institution_id
    if not inst_uuid:
        from app.institution.models import Institution
        inst = cbs_db.query(Institution).first()
        inst_uuid = inst.id if inst else None

    return services.seed_default_collateral_settings(db, inst_uuid)


# ==================== COLLATERAL REGISTRY ====================
@router.get("/collateral", response_model=List[schemas.LoanCollateralOut], summary="List Pledged and Registered Collaterals")
def list_collaterals(
    institution_id: Optional[str] = Query(None),
    client_id: Optional[str] = Query(None),
    loan_id: Optional[str] = Query(None),
    status_code: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_COLLATERAL_VIEW", "LOAN_LOAN_VIEW", "LOAN_LOANAPPLICATION_VIEW"))
):
    inst_uuid = None
    if institution_id and institution_id.strip() and institution_id.strip().upper() != "ALL":
        try:
            inst_uuid = uuid.UUID(institution_id.strip())
        except (ValueError, AttributeError):
            inst_uuid = None

    c_uuid = None
    if client_id and client_id.strip() and client_id.strip().upper() != "ALL":
        try:
            c_uuid = uuid.UUID(client_id.strip())
        except (ValueError, AttributeError):
            c_uuid = None

    l_uuid = None
    if loan_id and loan_id.strip() and loan_id.strip().upper() != "ALL":
        try:
            l_uuid = uuid.UUID(loan_id.strip())
        except (ValueError, AttributeError):
            l_uuid = None

    return services.list_collaterals(
        db,
        institution_id=inst_uuid,
        client_id=c_uuid,
        loan_id=l_uuid,
        status_code=status_code,
        skip=skip,
        limit=limit,
        cbs_db=cbs_db,
    )


@router.post("/collateral", response_model=schemas.LoanCollateralOut, status_code=status.HTTP_201_CREATED, summary="Register New Collateral Asset")
def create_collateral(
    payload: schemas.LoanCollateralCreate,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_COLLATERAL_CREATE", "LOAN_LOAN_CREATE", "LOAN_LOANAPPLICATION_CREATE"))
):
    col = services.create_collateral(db, payload, current_user_id=current_user.id, cbs_db=cbs_db)
    return services.list_collaterals(db, loan_id=col.loan_id, client_id=col.client_id, limit=1, cbs_db=cbs_db)[0]


@router.get("/collateral/{collateral_id}", response_model=schemas.LoanCollateralOut, summary="Get Collateral Details")
def get_collateral(
    collateral_id: uuid.UUID,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_COLLATERAL_VIEW", "LOAN_LOAN_VIEW", "LOAN_LOANAPPLICATION_VIEW"))
):
    col = services.get_collateral(db, collateral_id)
    return services.list_collaterals(db, loan_id=col.loan_id, client_id=col.client_id, limit=1, cbs_db=cbs_db)[0] if col else None


@router.patch("/collateral/{collateral_id}", response_model=schemas.LoanCollateralOut, summary="Update Collateral Asset")
def update_collateral(
    collateral_id: uuid.UUID,
    payload: schemas.LoanCollateralUpdate,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_COLLATERAL_UPDATE", "LOAN_LOAN_UPDATE"))
):
    col = services.update_collateral(db, collateral_id, payload, current_user_id=current_user.id)
    return services.list_collaterals(db, loan_id=col.loan_id, client_id=col.client_id, limit=1, cbs_db=cbs_db)[0]


@router.post("/collateral/{collateral_id}/revalue", response_model=schemas.LoanCollateralOut, summary="Record Collateral Revaluation Appraisal")
def revalue_collateral(
    collateral_id: uuid.UUID,
    payload: schemas.CollateralValuationCreate,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_COLLATERAL_VERIFY", "LOAN_COLLATERAL_UPDATE", "LOAN_LOAN_UPDATE"))
):
    col = services.revalue_collateral(db, collateral_id, payload, current_user_id=current_user.id)
    return services.list_collaterals(db, loan_id=col.loan_id, client_id=col.client_id, limit=1, cbs_db=cbs_db)[0]


@router.post("/collateral/{collateral_id}/release", response_model=schemas.LoanCollateralOut, summary="Release Pledged Collateral")
def release_collateral(
    collateral_id: uuid.UUID,
    payload: schemas.CollateralReleaseRequest,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_COLLATERAL_RELEASE", "LOAN_COLLATERAL_UPDATE", "LOAN_LOAN_UPDATE"))
):
    col = services.release_collateral(db, collateral_id, payload, current_user_id=current_user.id)
    return services.list_collaterals(db, loan_id=col.loan_id, client_id=col.client_id, limit=1, cbs_db=cbs_db)[0]


# ==================== IFRS 9 ECL & STAGING ====================
@router.get("/ifrs9/settings", response_model=schemas.IFRS9SettingOut, summary="Get Institutional IFRS 9 Parameters")
def get_ifrs9_settings(
    institution_id: Optional[str] = Query(None),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_PROVISIONING_VIEW", "PROVISIONING_POLICY_VIEW", "PROVISIONING_CLASSIFICATION_VIEW", "LOAN_LOAN_VIEW"))
):
    inst_uuid = None
    if institution_id and institution_id.strip() and institution_id.strip().upper() != "ALL":
        try:
            inst_uuid = uuid.UUID(institution_id.strip())
        except (ValueError, AttributeError):
            inst_uuid = None
    if not inst_uuid:
        inst_uuid = current_user.institution_id
    if not inst_uuid:
        from app.institution.models import Institution
        inst = cbs_db.query(Institution).first()
        inst_uuid = inst.id if inst else None

    return services.get_or_create_ifrs9_settings(db, inst_uuid)


@router.post("/ifrs9/settings", response_model=schemas.IFRS9SettingOut, summary="Update Institutional IFRS 9 Parameters")
def update_ifrs9_settings(
    payload: schemas.IFRS9SettingUpdate,
    institution_id: Optional[str] = Query(None),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_PROVISIONING_UPDATE", "PROVISIONING_POLICY_UPDATE", "LOAN_LOAN_UPDATE", "SYSTEM_SYSTEMSETTING_UPDATE"))
):
    inst_uuid = None
    if institution_id and institution_id.strip() and institution_id.strip().upper() != "ALL":
        try:
            inst_uuid = uuid.UUID(institution_id.strip())
        except (ValueError, AttributeError):
            inst_uuid = None
    if not inst_uuid:
        inst_uuid = current_user.institution_id
    if not inst_uuid:
        from app.institution.models import Institution
        inst = cbs_db.query(Institution).first()
        inst_uuid = inst.id if inst else None

    return services.update_ifrs9_settings(db, inst_uuid, payload)


@router.get("/ifrs9/report", response_model=schemas.IFRS9ReportOut, summary="Execute Portfolio IFRS 9 Staging & ECL Calculation")
def get_ifrs9_report(
    institution_id: Optional[str] = Query(None),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_PROVISIONING_VIEW", "PROVISIONING_CLASSIFICATION_VIEW", "PROVISIONING_RUN_VIEW", "LOAN_LOAN_VIEW"))
):
    inst_uuid = None
    if institution_id and institution_id.strip() and institution_id.strip().upper() != "ALL":
        try:
            inst_uuid = uuid.UUID(institution_id.strip())
        except (ValueError, AttributeError):
            inst_uuid = None
    if not inst_uuid:
        inst_uuid = current_user.institution_id
    if not inst_uuid:
        from app.institution.models import Institution
        inst = cbs_db.query(Institution).first()
        inst_uuid = inst.id if inst else None

    return services.calculate_ifrs9_ecl_report(db, inst_uuid, cbs_db=cbs_db)


@router.post("/ifrs9/override-stage", response_model=schemas.IFRS9LoanClassificationOut, summary="Record Manual SICR Qualitative Stage Override")
def override_ifrs9_stage(
    payload: schemas.IFRS9StageOverrideCreate,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user=Depends(require_permission("LOAN_PROVISIONING_APPROVE", "LOAN_PROVISIONING_UPDATE", "PROVISIONING_RUN_EXECUTE", "PROVISIONING_RUN_CREATE", "LOAN_LOAN_UPDATE"))
):
    services.create_ifrs9_stage_override(db, payload, current_user_id=current_user.id)
    report = services.calculate_ifrs9_ecl_report(db, current_user.institution_id, cbs_db=cbs_db)
    matched = next((l for l in report.loans if l.loan_id == payload.loan_id), None)
    if not matched:
        from fastapi import HTTPException
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loan calculation record not found")
    return matched


@router.get("/disbursement-requests", response_model=List[schemas.LoanDisbursementRequestOut])
def list_disbursement_requests(
    institution_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    current_user=Depends(get_current_active_user),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    if not is_admin_or_supervisor(current_user, cbs_db):
        from app.rbac.services import check_user_permission

        has_request_permission = any(
            check_user_permission(cbs_db, current_user.id, code).has_permission
            for code in (
                "LOAN_LOANDISBURSEMENT_VIEW",
                "LOAN_LOANDISBURSEMENT_CREATE",
                "TELLER_CASHOUT_VIEW",
                "TELLER_CASHOUT_CREATE",
            )
        )
        if not has_request_permission:
            raise HTTPException(status_code=403, detail="Teller disbursement request access is required")
    user_institution_id = getattr(current_user, "institution_id", None)
    if not user_institution_id and not _is_global_admin(current_user):
        raise HTTPException(status_code=403, detail="A user institution is required to view disbursement requests")
    if user_institution_id and institution_id and institution_id != user_institution_id and not _is_global_admin(current_user):
        raise HTTPException(status_code=403, detail="Cannot view disbursement requests for another institution")
    scoped_institution_id = institution_id or user_institution_id
    return services.list_loan_disbursement_requests(
        db,
        institution_id=scoped_institution_id,
        status_code=status_code,
    )


@router.get("/{loan_id}", response_model=schemas.LoanOut)
def get_loan(
    loan_id: uuid.UUID,
    current_user=Depends(require_permission("LOAN_LOAN_VIEW", "LOAN_LOANAPPLICATION_VIEW", "LOAN_COLLATERAL_VIEW")),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    """Get full loan details including disbursements, guarantors, and collaterals."""
    try:
        raw_loan = services.get_loan(db, loan_id, cbs_db=cbs_db)
        try:
            return schemas.LoanOut.model_validate(raw_loan)
        except Exception:
            return schemas.LoanOut(
                id=raw_loan.id,
                institution_id=raw_loan.institution_id,
                branch_id=raw_loan.branch_id,
                client_id=raw_loan.client_id,
                loan_product_id=raw_loan.loan_product_id,
                loan_application_id=raw_loan.loan_application_id,
                account_id=raw_loan.account_id,
                disbursement_account_id=raw_loan.disbursement_account_id,
                loan_officer_id=raw_loan.loan_officer_id,
                created_by=raw_loan.created_by,
                loan_number=raw_loan.loan_number or f"LN-{str(raw_loan.id)[:8]}",
                currency_code=raw_loan.currency_code or "RWF",
                principal_amount=raw_loan.principal_amount or 0,
                interest_rate=raw_loan.interest_rate or 0,
                interest_method_code=raw_loan.interest_method_code or "DECLINING_BALANCE",
                interest_method_domain=raw_loan.interest_method_domain or "LOAN_INTEREST_METHOD",
                term_months=raw_loan.term_months or 12,
                repayment_frequency_code=raw_loan.repayment_frequency_code or "MTH",
                status_code=raw_loan.status_code or "ACTIVE",
                status_domain=raw_loan.status_domain or "LOAN_STATUS",
                disbursement_date=raw_loan.disbursement_date,
                maturity_date=raw_loan.maturity_date,
                total_principal_paid=raw_loan.total_principal_paid or 0,
                total_interest_paid=raw_loan.total_interest_paid or 0,
                total_fees_paid=raw_loan.total_fees_paid or 0,
                total_fees_due=getattr(raw_loan, "total_fees_due", 0),
                outstanding_fees=getattr(raw_loan, "outstanding_fees", 0),
                total_penalty_paid=raw_loan.total_penalty_paid or 0,
                outstanding_principal=raw_loan.outstanding_principal or 0,
                outstanding_interest=raw_loan.outstanding_interest or 0,
                days_past_due=raw_loan.days_past_due or 0,
                closed_at=raw_loan.closed_at,
                created_at=raw_loan.created_at,
                updated_at=raw_loan.updated_at,
                disbursements=[],
                guarantors=[],
                collaterals=[],
                accrual_summary=getattr(raw_loan, "accrual_summary", None)
            )
    except Exception as e:
        from fastapi import HTTPException
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{loan_id}/disburse", response_model=schemas.LoanDisbursementOut)
def disburse_loan(
    loan_id: uuid.UUID,
    payload: schemas.LoanDisbursementCreate,
    db: Session = Depends(get_atomic_repayment_db),
    cbs_db: Session = Depends(get_atomic_repayment_db),
    current_user=Depends(get_current_active_user),
):
    if not _has_loan_disbursement_approval_permission(current_user, cbs_db):
        raise HTTPException(
            status_code=403,
            detail="The LOAN_LOANDISBURSEMENT_APPROVE permission is required",
        )
    if not _has_loan_disbursement_supervisor_role(current_user, cbs_db):
        raise HTTPException(
            status_code=403,
            detail="Supervisor status and loan disbursement approval permission are required",
        )
    if not getattr(current_user, "institution_id", None) and not _is_global_admin(current_user):
        raise HTTPException(status_code=403, detail="A supervisor institution is required to disburse this loan")
    result = services.execute_approved_loan_disbursement(
        db,
        cbs_db,
        loan_id,
        payload,
        current_user.id,
        institution_id=getattr(current_user, "institution_id", None),
    )
    return result


@router.post(
    "/{loan_id}/disbursement-requests",
    response_model=schemas.LoanDisbursementRequestOut,
    status_code=status.HTTP_201_CREATED,
)
def create_disbursement_request(
    loan_id: uuid.UUID,
    payload: schemas.LoanDisbursementRequestCreate,
    current_user=Depends(require_permission("LOAN_LOANDISBURSEMENT_CREATE", "LOAN_DISBURSEMENT_CREATE")),
    db: Session = Depends(get_atomic_repayment_db),
    cbs_db: Session = Depends(get_atomic_repayment_db),
):
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Disbursement requests are no longer used. Execute an approved pending loan from the loan portfolio.",
    )


@router.post(
    "/disbursement-requests/{request_id}/approve",
    response_model=schemas.LoanDisbursementRequestOut,
)
def approve_disbursement_request(
    request_id: uuid.UUID,
    current_user=Depends(get_current_active_user),
    db: Session = Depends(get_atomic_repayment_db),
    cbs_db: Session = Depends(get_atomic_repayment_db),
):
    if not _has_loan_disbursement_approval_permission(current_user, cbs_db):
        raise HTTPException(
            status_code=403,
            detail="The LOAN_LOANDISBURSEMENT_APPROVE permission is required",
        )
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Request approval is no longer used. Execute an approved pending loan from the loan portfolio.",
    )


@router.post(
    "/disbursement-requests/{request_id}/reject",
    response_model=schemas.LoanDisbursementRequestOut,
)
def reject_disbursement_request(
    request_id: uuid.UUID,
    reason: Optional[str] = None,
    current_user=Depends(require_permission("LOAN_LOANDISBURSEMENT_APPROVE")),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    if not _has_loan_disbursement_supervisor_role(current_user, cbs_db):
        raise HTTPException(status_code=403, detail="Supervisor status and loan disbursement approval permission are required")
    institution_id = getattr(current_user, "institution_id", None)
    if not institution_id and not _is_global_admin(current_user):
        raise HTTPException(status_code=403, detail="A supervisor institution is required to review this request")
    return services.reject_loan_disbursement_request(
        db,
        request_id,
        current_user.id,
        reason,
        institution_id=institution_id,
    )


@router.post("/{loan_id}/charge-fee", response_model=schemas.LoanChargeFeeOut)
def charge_loan_fee(
    loan_id: uuid.UUID,
    payload: schemas.LoanChargeFeeCreate,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user = Depends(require_permission("LOAN_LOAN_UPDATE", "LOAN_LOANAPPLICATION_UPDATE", "TRANSACTION_FEE_CREATE", "TRANSACTION_FEE_UPDATE"))
):
    """Charge a fee to a loan borrower, debiting client account and recording fee income journal entries."""
    return services.charge_loan_fee(db, loan_id, payload, current_user_id=current_user.id, cbs_db=cbs_db)


@router.post("/{loan_id}/correct-fee", response_model=schemas.LoanFeeCorrectionOut)
def correct_loan_fee(
    loan_id: uuid.UUID,
    payload: schemas.LoanFeeCorrectionCreate,
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
    current_user = Depends(require_permission("LOAN_LOAN_UPDATE", "LOAN_LOANAPPLICATION_UPDATE", "TRANSACTION_FEE_WAIVE", "TRANSACTION_FEE_UPDATE"))
):
    """Correct, adjust, concede, waive or refund fees on an active loan."""
    return services.correct_loan_fee(db, loan_id, payload, current_user_id=current_user.id, cbs_db=cbs_db)


@router.post("/{loan_id}/repay", response_model=schemas.LoanRepaymentOut)
def repay_loan(
    loan_id: uuid.UUID,
    payload: schemas.LoanRepaymentCreate,
    current_user = Depends(require_permission("LOAN_LOANREPAYMENT_CREATE", "LOAN_LOANREPAYMENT_APPROVE", "LOAN_REPAYMENT_CREATE", "TRANSACTION_DEPOSIT_CREATE", "TELLER_CASHIN_CREATE")),
    db: Session = Depends(get_atomic_repayment_db),
    cbs_db: Session = Depends(get_atomic_repayment_db),
):
    """Post loan repayment with automated waterfall schedule allocation (Penalty -> Fee -> Interest -> Principal)."""
    return services.repay_loan(db, loan_id, payload, cbs_db=cbs_db)


@router.get(
    "/{loan_id}/repayment-corrections/candidates",
    response_model=schemas.LoanRepaymentCorrectionCandidates,
)
def list_repayment_correction_candidates(
    loan_id: uuid.UUID,
    current_user=Depends(require_permission(
        "LOAN_LOANREPAYMENT_VIEW",
        "LOAN_LOANREPAYMENT_CREATE",
        "LOAN_LOANREPAYMENT_APPROVE",
    )),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    loan = services.get_loan(db, loan_id)
    if current_user.institution_id and loan.institution_id != current_user.institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Loan belongs to another institution.")
    return corrections.list_correction_candidates(db, cbs_db, loan_id)


@router.get(
    "/{loan_id}/repayment-corrections",
    response_model=List[schemas.LoanRepaymentCorrectionOut],
)
def list_repayment_corrections(
    loan_id: uuid.UUID,
    current_user=Depends(require_permission(
        "LOAN_LOANREPAYMENT_VIEW",
        "LOAN_LOANREPAYMENT_CREATE",
        "LOAN_LOANREPAYMENT_APPROVE",
    )),
    db: Session = Depends(get_loans_db),
):
    loan = services.get_loan(db, loan_id)
    if current_user.institution_id and loan.institution_id != current_user.institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Loan belongs to another institution.")
    return corrections.list_corrections(db, loan_id)


@router.post(
    "/{loan_id}/repayment-corrections",
    response_model=schemas.LoanRepaymentCorrectionOut,
    status_code=status.HTTP_201_CREATED,
)
def request_repayment_correction(
    loan_id: uuid.UUID,
    payload: schemas.LoanRepaymentCorrectionCreate,
    current_user=Depends(require_permission("LOAN_LOANREPAYMENT_CREATE")),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    loan = services.get_loan(db, loan_id)
    if not current_user.institution_id or loan.institution_id != current_user.institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Loan institution does not match the current user.")
    return corrections.request_correction(db, cbs_db, loan_id, payload, current_user.id)


@router.post(
    "/{loan_id}/repayment-corrections/{correction_id}/approve",
    response_model=schemas.LoanRepaymentCorrectionOut,
)
def approve_repayment_correction(
    loan_id: uuid.UUID,
    correction_id: uuid.UUID,
    current_user=Depends(require_permission("LOAN_LOANREPAYMENT_APPROVE")),
    db: Session = Depends(get_atomic_repayment_db),
    cbs_db: Session = Depends(get_atomic_repayment_db),
):
    loan = services.get_loan(db, loan_id)
    if not current_user.institution_id or loan.institution_id != current_user.institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Loan institution does not match the current user.")
    return corrections.approve_correction(db, cbs_db, loan_id, correction_id, current_user.id)


@router.post(
    "/{loan_id}/repayment-corrections/{correction_id}/reject",
    response_model=schemas.LoanRepaymentCorrectionOut,
)
def reject_repayment_correction(
    loan_id: uuid.UUID,
    correction_id: uuid.UUID,
    payload: schemas.LoanRepaymentCorrectionReject,
    current_user=Depends(require_permission("LOAN_LOANREPAYMENT_APPROVE")),
    db: Session = Depends(get_loans_db),
):
    loan = services.get_loan(db, loan_id)
    if not current_user.institution_id or loan.institution_id != current_user.institution_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Loan institution does not match the current user.")
    return corrections.reject_correction(db, loan_id, correction_id, current_user.id, payload.reason)


@router.get("/{loan_id}/schedule", response_model=schemas.LoanPaymentScheduleOut)
def get_loan_schedule(
    loan_id: uuid.UUID,
    current_user = Depends(require_permission("LOAN_LOANSCHEDULE_VIEW", "LOAN_LOAN_VIEW", "LOAN_LOANREPAYMENT_VIEW")),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    """Get the active amortization payment schedule with line-by-line breakdown."""
    return services.get_loan_schedule(db, loan_id, cbs_db=cbs_db)


@router.post("/{loan_id}/regenerate-schedule", response_model=schemas.LoanPaymentScheduleOut)
def regenerate_loan_schedule(
    loan_id: uuid.UUID,
    rate: Optional[float] = Query(None, description="Optional new annual interest rate percentage (e.g. 24 for 24%)"),
    method: Optional[str] = Query(None, description="Optional new interest calculation method code (e.g. DAILY_INTEREST_ACCRUAL)"),
    current_user = Depends(require_permission("LOAN_LOANSCHEDULE_RECALCULATE", "LOAN_LOANSCHEDULE_UPDATE", "LOAN_LOAN_UPDATE")),
    db: Session = Depends(get_loans_db),
    cbs_db: Session = Depends(get_db),
):
    """Regenerate or recalculate the amortization payment schedule."""
    from decimal import Decimal
    rate_dec = Decimal(str(rate)) if rate is not None else None
    return services.regenerate_loan_schedule(
        db, loan_id, new_rate=rate_dec, new_method=method, cbs_db=cbs_db
    )


