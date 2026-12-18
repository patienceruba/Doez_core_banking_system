import uuid
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, List
from pydantic import BaseModel, ConfigDict, Field, computed_field


# ==================== LOAN PRODUCT ====================
class LoanProductBase(BaseModel):
    institution_id: uuid.UUID
    code: str
    name: str
    description: Optional[str] = None
    currency_code: str
    interest_method_code: str = "DECLINING_BALANCE"
    interest_rate: Decimal = Field(..., ge=0)
    penalty_rate: Optional[Decimal] = Field(None, ge=0)
    min_amount: Decimal = Field(..., gt=0)
    max_amount: Decimal = Field(..., gt=0)
    min_term_months: int = Field(..., gt=0)
    max_term_months: int = Field(..., gt=0)
    grace_period_months: int = Field(0, ge=0)
    repayment_frequency_code: str = "MONTHLY"
    payment_flow: Optional[str] = "PENALTIES_INTEREST_PRINCIPAL"
    requires_collateral: bool = False
    requires_guarantor: bool = False
    portfolio_gl_account_id: Optional[uuid.UUID] = None
    interest_income_gl_account_id: Optional[uuid.UUID] = None
    funding_gl_account_id: Optional[uuid.UUID] = None
    fee_income_gl_account_id: Optional[uuid.UUID] = None
    is_active: bool = True


class LoanProductCreate(LoanProductBase):
    pass


class LoanProductUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    interest_method_code: Optional[str] = None
    repayment_frequency_code: Optional[str] = None
    payment_flow: Optional[str] = None
    interest_rate: Optional[Decimal] = None
    penalty_rate: Optional[Decimal] = None
    min_amount: Optional[Decimal] = None
    max_amount: Optional[Decimal] = None
    min_term_months: Optional[int] = None
    max_term_months: Optional[int] = None
    grace_period_months: Optional[int] = None
    requires_collateral: Optional[bool] = None
    requires_guarantor: Optional[bool] = None
    portfolio_gl_account_id: Optional[uuid.UUID] = None
    interest_income_gl_account_id: Optional[uuid.UUID] = None
    funding_gl_account_id: Optional[uuid.UUID] = None
    fee_income_gl_account_id: Optional[uuid.UUID] = None
    is_active: Optional[bool] = None


class LoanProductOut(LoanProductBase):
    id: uuid.UUID
    interest_method_domain: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== GUARANTORS & COLLATERALS ====================
class LoanGuarantorCreate(BaseModel):
    client_id: uuid.UUID
    guaranteed_amount: Decimal = Field(..., gt=0)
    relationship_code: Optional[str] = None
    notes: Optional[str] = None


class LoanGuarantorOut(BaseModel):
    id: uuid.UUID
    loan_id: Optional[uuid.UUID] = None
    client_id: Optional[uuid.UUID] = None
    guaranteed_amount: Optional[Decimal] = None
    relationship_code: Optional[str] = None
    notes: Optional[str] = None
    added_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# ==================== COLLATERAL SETTINGS & PREFERENCES ====================
class CollateralTypeSettingBase(BaseModel):
    collateral_type_code: str
    collateral_name: str
    category: str = "OTHER"
    standard_haircut_percentage: Decimal = Field(default=Decimal("20.00"), ge=0, le=100)
    max_ltv_percentage: Decimal = Field(default=Decimal("80.00"), ge=0, le=200)
    valuation_validity_months: int = Field(default=24, ge=1)
    revaluation_frequency_months: int = Field(default=24, ge=1)
    requires_insurance: bool = False
    requires_lien_registration: bool = False
    is_depreciable: bool = False
    annual_depreciation_rate: Decimal = Field(default=Decimal("0.00"), ge=0, le=100)
    is_active: bool = True
    description: Optional[str] = None

    @computed_field
    @property
    def haircut_percentage(self) -> Decimal:
        return self.standard_haircut_percentage

    @computed_field
    @property
    def is_insurance_mandatory(self) -> bool:
        return self.requires_insurance

    @computed_field
    @property
    def is_lien_mandatory(self) -> bool:
        return self.requires_lien_registration

    @computed_field
    @property
    def depreciation_rate_annual(self) -> Decimal:
        return self.annual_depreciation_rate


class CollateralTypeSettingCreate(CollateralTypeSettingBase):
    institution_id: uuid.UUID


class CollateralTypeSettingUpdate(BaseModel):
    collateral_name: Optional[str] = None
    category: Optional[str] = None
    standard_haircut_percentage: Optional[Decimal] = Field(None, ge=0, le=100)
    haircut_percentage: Optional[Decimal] = Field(None, ge=0, le=100)
    max_ltv_percentage: Optional[Decimal] = Field(None, ge=0, le=200)
    valuation_validity_months: Optional[int] = Field(None, ge=1)
    revaluation_frequency_months: Optional[int] = Field(None, ge=1)
    requires_insurance: Optional[bool] = None
    is_insurance_mandatory: Optional[bool] = None
    requires_lien_registration: Optional[bool] = None
    is_lien_mandatory: Optional[bool] = None
    is_depreciable: Optional[bool] = None
    annual_depreciation_rate: Optional[Decimal] = Field(None, ge=0, le=100)
    depreciation_rate_annual: Optional[Decimal] = Field(None, ge=0, le=100)
    is_active: Optional[bool] = None
    description: Optional[str] = None


class CollateralTypeSettingOut(CollateralTypeSettingBase):
    id: uuid.UUID
    institution_id: uuid.UUID
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class CollateralValuationCreate(BaseModel):
    valuation_date: date
    market_value: Decimal = Field(..., gt=0)
    haircut_percentage: Optional[Decimal] = Field(default=None, ge=0, le=100)
    valuer_name: Optional[str] = None
    valuer_firm: Optional[str] = None
    valuer_license_number: Optional[str] = None
    valuation_type: Optional[str] = "PERIODIC_REVALUATION"
    notes: Optional[str] = None


class CollateralValuationOut(BaseModel):
    id: uuid.UUID
    collateral_id: uuid.UUID
    institution_id: uuid.UUID
    valuation_date: date
    market_value: Decimal
    haircut_percentage: Decimal
    forced_sale_value: Decimal
    net_value: Decimal
    valuer_name: Optional[str] = None
    valuer_firm: Optional[str] = None
    valuer_license_number: Optional[str] = None
    valuation_type: str
    notes: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class LoanCollateralCreate(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    client_id: Optional[uuid.UUID] = None
    loan_id: Optional[uuid.UUID] = None
    loan_application_id: Optional[uuid.UUID] = None

    collateral_type_code: str
    collateral_type_domain: Optional[str] = "LOAN_COLLATERAL_TYPE"
    description: str

    owner_name: Optional[str] = None
    owner_national_id: Optional[str] = None
    title_deed_or_serial_number: Optional[str] = None
    location_address: Optional[str] = None

    market_value: Optional[Decimal] = Field(default=Decimal("0"), ge=0)
    estimated_value: Optional[Decimal] = Field(default=None, ge=0)
    haircut_percentage: Optional[Decimal] = Field(default=None, ge=0, le=100)

    valuer_name: Optional[str] = None
    valuer_license_number: Optional[str] = None
    valuation_date: Optional[date] = None
    valuation_expiry_date: Optional[date] = None

    insurance_required: Optional[bool] = False
    insurance_company: Optional[str] = None
    insurance_policy_number: Optional[str] = None
    insured_amount: Optional[Decimal] = Field(default=Decimal("0"), ge=0)
    insurance_expiry_date: Optional[date] = None
    is_insured: Optional[bool] = False

    lien_registered: Optional[bool] = False
    lien_reference_number: Optional[str] = None
    lien_registration_date: Optional[date] = None

    status_code: Optional[str] = "PLEDGED"
    notes: Optional[str] = None


class LoanCollateralUpdate(BaseModel):
    collateral_type_code: Optional[str] = None
    description: Optional[str] = None
    owner_name: Optional[str] = None
    owner_national_id: Optional[str] = None
    title_deed_or_serial_number: Optional[str] = None
    location_address: Optional[str] = None
    market_value: Optional[Decimal] = Field(None, ge=0)
    haircut_percentage: Optional[Decimal] = Field(None, ge=0, le=100)
    valuer_name: Optional[str] = None
    valuer_license_number: Optional[str] = None
    valuation_date: Optional[date] = None
    valuation_expiry_date: Optional[date] = None
    insurance_required: Optional[bool] = None
    insurance_company: Optional[str] = None
    insurance_policy_number: Optional[str] = None
    insured_amount: Optional[Decimal] = Field(None, ge=0)
    insurance_expiry_date: Optional[date] = None
    is_insured: Optional[bool] = None
    lien_registered: Optional[bool] = None
    lien_reference_number: Optional[str] = None
    lien_registration_date: Optional[date] = None
    status_code: Optional[str] = None
    notes: Optional[str] = None


class LoanCollateralOut(BaseModel):
    id: uuid.UUID
    institution_id: Optional[uuid.UUID] = None
    client_id: Optional[uuid.UUID] = None
    client_name: Optional[str] = None
    client_code: Optional[str] = None
    loan_id: Optional[uuid.UUID] = None
    loan_number: Optional[str] = None
    loan_application_id: Optional[uuid.UUID] = None

    collateral_code: Optional[str] = None
    collateral_type_code: Optional[str] = None
    collateral_type_domain: Optional[str] = "LOAN_COLLATERAL_TYPE"
    collateral_type_label: Optional[str] = None
    category: Optional[str] = None
    description: Optional[str] = None

    owner_name: Optional[str] = None
    owner_national_id: Optional[str] = None
    title_deed_or_serial_number: Optional[str] = None
    location_address: Optional[str] = None

    market_value: Optional[Decimal] = None
    estimated_value: Optional[Decimal] = None
    haircut_percentage: Optional[Decimal] = None
    forced_sale_value: Optional[Decimal] = None
    net_appraised_value: Optional[Decimal] = None

    valuer_name: Optional[str] = None
    valuer_license_number: Optional[str] = None
    valuation_date: Optional[date] = None
    valuation_expiry_date: Optional[date] = None

    insurance_required: Optional[bool] = False
    insurance_company: Optional[str] = None
    insurance_policy_number: Optional[str] = None
    insured_amount: Optional[Decimal] = None
    insurance_expiry_date: Optional[date] = None
    is_insured: Optional[bool] = False

    lien_registered: Optional[bool] = False
    lien_reference_number: Optional[str] = None
    lien_registration_date: Optional[date] = None

    status_code: Optional[str] = "PLEDGED"
    is_released: Optional[bool] = False
    released_at: Optional[datetime] = None
    notes: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class CollateralReleaseRequest(BaseModel):
    release_notes: Optional[str] = None
    approver_id: Optional[uuid.UUID] = None


# ==================== IFRS 9 SETTINGS & ECL SCHEMAS ====================
class IFRS9SettingBase(BaseModel):
    stage1_max_dpd: int = Field(default=30, ge=0)
    stage2_max_dpd: int = Field(default=90, ge=1)
    stage1_pd_rate: Decimal = Field(default=Decimal("0.0250"), ge=0, le=1)
    stage2_pd_rate: Decimal = Field(default=Decimal("0.1500"), ge=0, le=1)
    stage3_pd_rate: Decimal = Field(default=Decimal("1.0000"), ge=0, le=1)
    unsecured_lgd_baseline: Decimal = Field(default=Decimal("0.4500"), ge=0, le=1)
    secured_lgd_baseline: Decimal = Field(default=Decimal("0.1000"), ge=0, le=1)
    macroeconomic_overlay: Decimal = Field(default=Decimal("1.0000"), ge=0, le=3)
    regulatory_comparison_enabled: bool = True
    auto_stage_override_allowed: bool = True
    notes: Optional[str] = None

    @computed_field
    @property
    def stage_1_max_dpd(self) -> int:
        return self.stage1_max_dpd

    @computed_field
    @property
    def stage_2_max_dpd(self) -> int:
        return self.stage2_max_dpd

    @computed_field
    @property
    def stage_1_pd_rate(self) -> Decimal:
        return self.stage1_pd_rate * Decimal("100")

    @computed_field
    @property
    def stage_2_pd_rate(self) -> Decimal:
        return self.stage2_pd_rate * Decimal("100")

    @computed_field
    @property
    def stage_3_pd_rate(self) -> Decimal:
        return self.stage3_pd_rate * Decimal("100")

    @computed_field
    @property
    def unsecured_lgd_rate(self) -> Decimal:
        return self.unsecured_lgd_baseline * Decimal("100")

    @computed_field
    @property
    def secured_lgd_rate(self) -> Decimal:
        return self.secured_lgd_baseline * Decimal("100")

    @computed_field
    @property
    def macroeconomic_overlay_factor(self) -> Decimal:
        return self.macroeconomic_overlay


class IFRS9SettingCreate(IFRS9SettingBase):
    institution_id: uuid.UUID


class IFRS9SettingUpdate(BaseModel):
    stage1_max_dpd: Optional[int] = Field(None, ge=0)
    stage2_max_dpd: Optional[int] = Field(None, ge=1)
    stage1_pd_rate: Optional[Decimal] = Field(None, ge=0, le=1)
    stage2_pd_rate: Optional[Decimal] = Field(None, ge=0, le=1)
    stage3_pd_rate: Optional[Decimal] = Field(None, ge=0, le=1)
    unsecured_lgd_baseline: Optional[Decimal] = Field(None, ge=0, le=1)
    secured_lgd_baseline: Optional[Decimal] = Field(None, ge=0, le=1)
    macroeconomic_overlay: Optional[Decimal] = Field(None, ge=0, le=3)
    regulatory_comparison_enabled: Optional[bool] = None
    auto_stage_override_allowed: Optional[bool] = None
    notes: Optional[str] = None


class IFRS9SettingOut(IFRS9SettingBase):
    id: uuid.UUID
    institution_id: uuid.UUID
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class IFRS9LoanClassificationOut(BaseModel):
    loan_id: uuid.UUID
    loan_number: str
    client_id: uuid.UUID
    currency_code: str
    client_name: str
    client_code: Optional[str] = None
    product_code: str
    product_name: str
    currency_code: str

    disbursement_date: Optional[date] = None
    maturity_date: Optional[date] = None
    days_past_due: int

    # Staging
    stage: int
    stage_label: str
    is_stage_overridden: bool = False
    stage_override_reason: Optional[str] = None

    # Financial Exposure (EAD)
    principal_amount: Decimal
    outstanding_principal: Decimal
    outstanding_interest: Decimal
    outstanding_fees: Decimal
    exposure_at_default: Decimal

    # Collateral integration
    collateral_count: int
    total_collateral_market_value: Decimal
    total_collateral_net_value: Decimal
    collateral_coverage_ratio: Decimal
    secured_exposure: Decimal
    unsecured_exposure: Decimal

    # IFRS 9 ECL Computation
    pd_rate: Decimal
    lgd_rate: Decimal
    macro_overlay: Decimal
    ecl_provision: Decimal
    ecl_coverage_percentage: Decimal

    # Regulatory Comparison
    regulatory_classification: str
    regulatory_provision_rate: Decimal
    regulatory_provision: Decimal
    regulatory_variance: Decimal

    @computed_field
    @property
    def loan_account_number(self) -> str:
        return self.loan_number

    @computed_field
    @property
    def effective_stage(self) -> int:
        return self.stage

    @computed_field
    @property
    def computed_stage(self) -> int:
        return self.stage

    @computed_field
    @property
    def is_overridden(self) -> bool:
        return self.is_stage_overridden

    @computed_field
    @property
    def override_reason(self) -> Optional[str]:
        return self.stage_override_reason

    @computed_field
    @property
    def ead(self) -> Decimal:
        return self.exposure_at_default

    @computed_field
    @property
    def collateral_market_value(self) -> Decimal:
        return self.total_collateral_market_value

    @computed_field
    @property
    def collateral_net_value(self) -> Decimal:
        return self.total_collateral_net_value

    @computed_field
    @property
    def secured_ead(self) -> Decimal:
        return self.secured_exposure

    @computed_field
    @property
    def unsecured_ead(self) -> Decimal:
        return self.unsecured_exposure

    @computed_field
    @property
    def effective_lgd(self) -> Decimal:
        return self.lgd_rate

    @computed_field
    @property
    def ecl_amount(self) -> Decimal:
        return self.ecl_provision

    @computed_field
    @property
    def regulatory_rate(self) -> Decimal:
        return self.regulatory_provision_rate

    @computed_field
    @property
    def regulatory_deficit(self) -> Decimal:
        return max(Decimal("0"), self.regulatory_variance)


class IFRS9PortfolioSummaryOut(BaseModel):
    institution_id: uuid.UUID
    as_of_date: date
    total_loans_count: int
    total_exposure_at_default: Decimal
    total_collateral_market_value: Decimal
    total_collateral_net_value: Decimal
    overall_collateral_coverage_ratio: Decimal

    # Total Provisions
    total_ifrs9_ecl: Decimal
    total_regulatory_provision: Decimal
    net_regulatory_reserve_deficit: Decimal
    regulatory_policy_configured: bool
    regulatory_unclassified_loan_count: int

    # Staging Breakdowns
    stage1_count: int
    stage1_ead: Decimal
    stage1_ecl: Decimal
    stage1_ecl_coverage: Decimal

    stage2_count: int
    stage2_ead: Decimal
    stage2_ecl: Decimal
    stage2_ecl_coverage: Decimal

    stage3_count: int
    stage3_ead: Decimal
    stage3_ecl: Decimal
    stage3_ecl_coverage: Decimal

    @computed_field
    @property
    def total_loans(self) -> int:
        return self.total_loans_count

    @computed_field
    @property
    def total_ead(self) -> Decimal:
        return self.total_exposure_at_default

    @computed_field
    @property
    def stage_1_count(self) -> int:
        return self.stage1_count

    @computed_field
    @property
    def stage_1_ead(self) -> Decimal:
        return self.stage1_ead

    @computed_field
    @property
    def stage_1_ecl(self) -> Decimal:
        return self.stage1_ecl

    @computed_field
    @property
    def stage_2_count(self) -> int:
        return self.stage2_count

    @computed_field
    @property
    def stage_2_ead(self) -> Decimal:
        return self.stage2_ead

    @computed_field
    @property
    def stage_2_ecl(self) -> Decimal:
        return self.stage2_ecl

    @computed_field
    @property
    def stage_3_count(self) -> int:
        return self.stage3_count

    @computed_field
    @property
    def stage_3_ead(self) -> Decimal:
        return self.stage3_ead

    @computed_field
    @property
    def stage_3_ecl(self) -> Decimal:
        return self.stage3_ecl

    @computed_field
    @property
    def total_regulatory_deficit(self) -> Decimal:
        return self.net_regulatory_reserve_deficit

    @computed_field
    @property
    def weighted_coverage_ratio(self) -> Decimal:
        if self.total_exposure_at_default > 0:
            return ((self.total_ifrs9_ecl / self.total_exposure_at_default) * Decimal("100")).quantize(Decimal("0.01"))
        return Decimal("0.00")


class IFRS9ReportOut(BaseModel):
    summary: IFRS9PortfolioSummaryOut
    settings: IFRS9SettingOut
    loans: List[IFRS9LoanClassificationOut]

    @computed_field
    @property
    def portfolio_summary(self) -> IFRS9PortfolioSummaryOut:
        return self.summary


class IFRS9StageOverrideCreate(BaseModel):
    loan_id: uuid.UUID
    override_stage: int = Field(..., ge=1, le=3)
    reason_code: str = "SICR"
    justification: str = Field(..., min_length=5)


# ==================== LOAN APPLICATION ====================
class LoanApplicationCreate(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    client_id: uuid.UUID
    loan_product_id: uuid.UUID
    requested_amount: Decimal = Field(..., gt=0)
    requested_term_months: int = Field(..., gt=0)
    requested_rate: Optional[Decimal] = None
    purpose: Optional[str] = None
    interest_method_code: Optional[str] = None
    fee_amount: Optional[Decimal] = Field(default=Decimal("0"), ge=0)
    fee_waiver_amount: Optional[Decimal] = Field(default=Decimal("0"), ge=0)
    fee_account_id: Optional[uuid.UUID] = None
    fee_notes: Optional[str] = None
    collect_fee_now: Optional[bool] = False
    created_by: Optional[uuid.UUID] = None
    loan_officer_id: Optional[uuid.UUID] = None  # defaults to the originating (logged-in) user
    guarantors: Optional[List[LoanGuarantorCreate]] = None
    collaterals: Optional[List[LoanCollateralCreate]] = None


class LoanApplicationDecision(BaseModel):
    decision_code: str  # APPROVED, REJECTED
    approver_id: uuid.UUID
    comments: Optional[str] = None
    fee_correction_type: Optional[str] = None  # WAIVER, PARTIAL_ADJUSTMENT, REFUND
    corrected_fee_amount: Optional[Decimal] = None
    fee_waiver_reason: Optional[str] = None


class LoanApplicationFeeCorrectionRequest(BaseModel):
    corrected_fee_amount: Decimal = Field(..., ge=0)
    reason_code: str = "GOODWILL_WAIVER"
    reason_narrative: str = "Loan Application Fee Concession / Waiver"
    account_id: Optional[uuid.UUID] = None
    approver_id: Optional[uuid.UUID] = None


class LoanApprovalOut(BaseModel):
    id: uuid.UUID
    loan_application_id: uuid.UUID
    approver_id: uuid.UUID
    step_order: int
    decision_code: str
    decision_domain: str
    comments: Optional[str] = None
    decided_at: datetime

    model_config = ConfigDict(from_attributes=True)


class LoanApplicationOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    client_id: uuid.UUID
    loan_product_id: uuid.UUID
    application_number: str
    requested_amount: Decimal
    requested_term_months: int
    requested_rate: Optional[Decimal] = None
    purpose: Optional[str] = None
    fee_amount: Optional[Decimal] = None
    fee_waiver_amount: Optional[Decimal] = None
    net_fee_amount: Optional[Decimal] = None
    fee_status: Optional[str] = None
    fee_notes: Optional[str] = None
    fee_account_id: Optional[uuid.UUID] = None
    fee_transaction_id: Optional[uuid.UUID] = None
    loan_officer_id: Optional[uuid.UUID] = None
    created_by: Optional[uuid.UUID] = None
    status_code: str
    status_domain: str
    submitted_at: Optional[datetime] = None
    decided_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    approvals: List[LoanApprovalOut] = []

    model_config = ConfigDict(from_attributes=True)


# ==================== LOAN DISBURSEMENT & SCHEDULES ====================
class LoanDisbursementCreate(BaseModel):
    amount: Decimal = Field(..., gt=0)
    disbursement_account_id: Optional[uuid.UUID] = None
    source_gl_account_id: Optional[uuid.UUID] = None
    disbursed_by: Optional[uuid.UUID] = None
    fee_amount: Optional[Decimal] = Field(default=Decimal("0"), ge=0)
    fee_name: Optional[str] = "Loan Processing & Origination Fee"
    deduct_fee_from_disbursement: Optional[bool] = True
    notes: Optional[str] = None


class LoanCashDisbursementRequestCreate(BaseModel):
    teller_session_id: uuid.UUID
    fee_amount: Optional[Decimal] = Field(default=None, ge=0)
    counter_pin: Optional[str] = None
    notes: Optional[str] = None


class LoanDisbursementRequestCreate(BaseModel):
    disbursement_account_id: uuid.UUID
    fee_amount: Optional[Decimal] = Field(default=None, ge=0)
    notes: Optional[str] = None


class LoanDisbursementRequestOut(BaseModel):
    id: uuid.UUID
    loan_id: uuid.UUID
    loan_number: str
    client_id: uuid.UUID
    currency_code: str
    teller_session_id: Optional[uuid.UUID] = None
    teller_drawer_id: Optional[uuid.UUID] = None
    disbursement_account_id: Optional[uuid.UUID] = None
    requested_by: uuid.UUID
    requested_at: datetime
    amount: Decimal
    fee_amount: Decimal = Decimal("0")
    net_disbursed_amount: Decimal
    notes: Optional[str] = None
    status_code: str
    approved_by: Optional[uuid.UUID] = None
    approved_at: Optional[datetime] = None
    rejected_by: Optional[uuid.UUID] = None
    rejected_at: Optional[datetime] = None
    rejection_reason: Optional[str] = None
    last_error: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class LoanDisbursementOut(BaseModel):
    id: uuid.UUID
    loan_id: Optional[uuid.UUID] = None
    disbursement_request_id: Optional[uuid.UUID] = None
    amount: Optional[Decimal] = Decimal("0")
    fee_amount: Optional[Decimal] = Decimal("0")
    net_disbursed_amount: Optional[Decimal] = Decimal("0")
    disbursed_at: Optional[datetime] = None
    disbursed_by: Optional[uuid.UUID] = None
    disbursement_account_id: Optional[uuid.UUID] = None
    source_gl_account_id: Optional[uuid.UUID] = None
    transaction_id: Optional[uuid.UUID] = None
    teller_transaction_id: Optional[uuid.UUID] = None
    fee_transaction_id: Optional[uuid.UUID] = None
    journal_entry_number: Optional[str] = None
    fee_journal_entry_number: Optional[str] = None
    notes: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class LoanChargeFeeCreate(BaseModel):
    amount: Decimal = Field(..., gt=0)
    fee_name: str = "Loan Administration Fee"
    fee_code: Optional[str] = "LOAN_FEE"
    account_id: Optional[uuid.UUID] = None
    notes: Optional[str] = None


class LoanChargeFeeOut(BaseModel):
    loan_id: uuid.UUID
    amount: Decimal
    fee_name: str
    transaction_id: Optional[uuid.UUID] = None
    journal_entry_number: Optional[str] = None
    charged_at: datetime
    notes: Optional[str] = None


class LoanInstallmentPaymentOut(BaseModel):
    repayment_id: uuid.UUID
    payment_amount: Decimal
    applied_amount: Decimal
    currency_code: str
    paid_at: Optional[datetime] = None
    value_date: date
    channel_code: Optional[str] = None
    notes: Optional[str] = None
    principal_paid: Decimal = Decimal("0")
    interest_paid: Decimal = Decimal("0")
    fees_paid: Decimal = Decimal("0")
    penalty_paid: Decimal = Decimal("0")
    source_debit_transaction_id: Optional[uuid.UUID] = None
    source_debit_reference: Optional[str] = None
    source_debit_status: Optional[str] = None
    loan_credit_transaction_id: Optional[uuid.UUID] = None
    loan_credit_reference: Optional[str] = None
    loan_credit_status: Optional[str] = None


class LoanScheduleLineOut(BaseModel):
    id: uuid.UUID
    loan_payment_schedule_id: uuid.UUID
    installment_number: int
    due_date: date
    principal_due: Decimal
    interest_due: Decimal
    fees_due: Decimal
    penalty_due: Optional[Decimal] = Decimal("0")
    days_past_due: Optional[int] = 0
    principal_paid: Decimal
    interest_paid: Decimal
    fees_paid: Decimal
    penalty_paid: Decimal
    fees_remaining: Optional[Decimal] = Decimal("0")
    penalty_remaining: Optional[Decimal] = Decimal("0")
    status_code: str
    status_domain: str
    paid_at: Optional[datetime] = None
    payments: List[LoanInstallmentPaymentOut] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


class LoanAccrualSummary(BaseModel):
    current_cycle_installment: int
    cycle_start_date: date
    cycle_due_date: date
    days_in_cycle: int
    days_elapsed: int
    expected_monthly_interest: Decimal
    daily_accrual_rate: Decimal
    accrued_interest_to_date: Decimal
    interest_already_paid: Decimal
    accrued_interest_payable_today: Decimal
    principal_due: Decimal
    principal_already_paid: Decimal
    principal_payable_today: Decimal
    fees_due: Optional[Decimal] = Decimal("0")
    fees_already_paid: Optional[Decimal] = Decimal("0")
    fees_payable_today: Optional[Decimal] = Decimal("0")
    outstanding_fees: Optional[Decimal] = Decimal("0")
    total_payable_today: Decimal


class LoanPaymentScheduleOut(BaseModel):
    id: uuid.UUID
    loan_id: uuid.UUID
    generated_at: datetime
    total_installments: int
    is_current: bool
    notes: Optional[str] = None
    lines: List[LoanScheduleLineOut] = []
    accrual_summary: Optional[LoanAccrualSummary] = None
    total_fees_due: Optional[Decimal] = Decimal("0")
    total_fees_paid: Optional[Decimal] = Decimal("0")
    total_fees_remaining: Optional[Decimal] = Decimal("0")
    total_penalty_due: Optional[Decimal] = Decimal("0")
    total_penalty_paid: Optional[Decimal] = Decimal("0")
    total_penalty_remaining: Optional[Decimal] = Decimal("0")

    model_config = ConfigDict(from_attributes=True)


# ==================== LOAN REPAYMENT ====================
class LoanRepaymentCreate(BaseModel):
    amount: Decimal = Field(..., gt=0)
    currency_code: str
    repayment_account_id: Optional[uuid.UUID] = None
    channel_code: Optional[str] = "TELLER"
    notes: Optional[str] = None
    waive_interest: Optional[bool] = False
    created_by: Optional[uuid.UUID] = None


class LoanAutoRepaymentMandateCreate(BaseModel):
    funding_account_id: uuid.UUID
    consent_reference: str = Field(..., min_length=1, max_length=200)


class LoanAutoRepaymentMandateRevoke(BaseModel):
    reason: Optional[str] = Field(None, max_length=500)


class LoanAutoRepaymentMandateOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    client_id: uuid.UUID
    currency_code: str
    funding_account_id: uuid.UUID
    status_code: str
    consent_reference: str
    authorized_by: Optional[uuid.UUID] = None
    authorized_at: datetime
    revoked_by: Optional[uuid.UUID] = None
    revoked_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class LoanRepaymentAllocationOut(BaseModel):
    id: uuid.UUID
    loan_schedule_line_id: uuid.UUID
    principal_paid: Decimal
    interest_paid: Decimal
    fees_paid: Decimal
    penalty_paid: Decimal
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class LoanRepaymentOut(BaseModel):
    id: uuid.UUID
    loan_id: uuid.UUID
    transaction_id: Optional[uuid.UUID] = None
    amount: Decimal
    currency_code: str
    paid_at: datetime
    value_date: date
    channel_code: Optional[str] = None
    notes: Optional[str] = None
    allocations: List[LoanRepaymentAllocationOut] = []

    model_config = ConfigDict(from_attributes=True)


class LoanRepaymentCorrectionCreate(BaseModel):
    repayment_id: Optional[uuid.UUID] = None
    account_transaction_id: Optional[uuid.UUID] = None
    amount: Optional[Decimal] = Field(None, gt=0)
    apply_to_loan: bool = False
    reverse_orphan_repayment: bool = False
    reason: str = Field(..., min_length=5, max_length=1000)


class LoanRepaymentCorrectionReject(BaseModel):
    reason: str = Field(..., min_length=5, max_length=1000)


class LoanRepaymentCandidate(BaseModel):
    repayment_id: uuid.UUID
    amount: Decimal
    corrected_amount: Decimal
    remaining_amount: Decimal
    currency_code: str
    value_date: date
    channel_code: Optional[str] = None
    source_debit_transaction_id: Optional[uuid.UUID] = None
    source_debit_candidates: List[uuid.UUID] = []
    orphaned: bool = False


class LoanRepaymentDebitCandidate(BaseModel):
    transaction_id: uuid.UUID
    account_id: uuid.UUID
    account_number: str
    amount: Decimal
    currency_code: str
    value_date: date
    created_at: datetime
    channel_code: str
    narrative: Optional[str] = None
    corrected_amount: Decimal
    remaining_amount: Decimal


class LoanRepaymentCorrectionCandidates(BaseModel):
    repayments: List[LoanRepaymentCandidate] = Field(default_factory=list)
    unlinked_account_debits: List[LoanRepaymentDebitCandidate] = Field(default_factory=list)


class LoanRepaymentCorrectionOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    loan_id: uuid.UUID
    repayment_id: Optional[uuid.UUID] = None
    account_transaction_id: uuid.UUID
    refund_transaction_id: Optional[uuid.UUID] = None
    loan_account_transaction_id: Optional[uuid.UUID] = None
    correction_type_code: str
    amount: Decimal
    currency_code: str
    reason: str
    status_code: str
    requested_by: uuid.UUID
    requested_at: datetime
    approved_by: Optional[uuid.UUID] = None
    approved_at: Optional[datetime] = None
    rejected_by: Optional[uuid.UUID] = None
    rejected_at: Optional[datetime] = None
    rejection_reason: Optional[str] = None
    last_error: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


# ==================== LOAN ====================
class LoanCreate(BaseModel):
    institution_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    client_id: uuid.UUID
    loan_product_id: uuid.UUID
    loan_application_id: Optional[uuid.UUID] = None
    disbursement_account_id: Optional[uuid.UUID] = None
    principal_amount: Decimal = Field(..., gt=0)
    interest_rate: Optional[Decimal] = None
    interest_method_code: Optional[str] = None
    term_months: int = Field(..., gt=0)
    repayment_frequency_code: str = "MONTHLY"
    disbursement_date: Optional[date] = None
    created_by: Optional[uuid.UUID] = None
    guarantors: Optional[List[LoanGuarantorCreate]] = None
    collaterals: Optional[List[LoanCollateralCreate]] = None


class LoanOut(BaseModel):
    id: uuid.UUID
    institution_id: Optional[uuid.UUID] = None
    branch_id: Optional[uuid.UUID] = None
    client_id: uuid.UUID
    loan_product_id: uuid.UUID
    loan_application_id: Optional[uuid.UUID] = None
    account_id: Optional[uuid.UUID] = None
    disbursement_account_id: Optional[uuid.UUID] = None
    loan_officer_id: Optional[uuid.UUID] = None
    created_by: Optional[uuid.UUID] = None
    loan_number: str
    currency_code: Optional[str] = "RWF"
    principal_amount: Optional[Decimal] = Decimal("0")
    interest_rate: Optional[Decimal] = Decimal("0")
    interest_method_code: Optional[str] = "DECLINING_BALANCE"
    interest_method_domain: Optional[str] = "LOAN_INTEREST_METHOD"
    term_months: Optional[int] = 12
    repayment_frequency_code: Optional[str] = "MTH"
    status_code: str
    status_domain: Optional[str] = "LOAN_STATUS"
    disbursement_date: Optional[date] = None
    maturity_date: Optional[date] = None
    total_principal_paid: Optional[Decimal] = Decimal("0")
    total_interest_paid: Optional[Decimal] = Decimal("0")
    total_fees_paid: Optional[Decimal] = Decimal("0")
    total_fees_due: Optional[Decimal] = Decimal("0")
    outstanding_fees: Optional[Decimal] = Decimal("0")
    total_penalty_paid: Optional[Decimal] = Decimal("0")
    outstanding_principal: Optional[Decimal] = Decimal("0")
    outstanding_interest: Optional[Decimal] = Decimal("0")
    days_past_due: Optional[int] = 0
    closed_at: Optional[datetime] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    disbursements: List[LoanDisbursementOut] = []
    guarantors: List[LoanGuarantorOut] = []
    collaterals: List[LoanCollateralOut] = []
    accrual_summary: Optional[LoanAccrualSummary] = None

    model_config = ConfigDict(from_attributes=True)


class LoanFeeCorrectionCreate(BaseModel):
    amount: Decimal = Field(..., gt=0)
    correction_type: str = "WAIVER"  # "WAIVER" (waive unpaid fee) or "REFUND" (refund collected fee to CASA)
    fee_name: Optional[str] = "Loan Fee Concession"
    reason_code: Optional[str] = "CREDIT_COMMITTEE_DECISION"
    reason_narrative: Optional[str] = "Fee concession / correction granted on loan"
    account_id: Optional[uuid.UUID] = None


class LoanFeeCorrectionOut(BaseModel):
    loan_id: uuid.UUID
    correction_number: str
    correction_type: str
    amount: Decimal
    total_fees_due: Decimal
    total_fees_paid: Decimal
    remaining_fees_after: Decimal
    fee_name: str
    notes: Optional[str] = None
    processed_at: datetime
