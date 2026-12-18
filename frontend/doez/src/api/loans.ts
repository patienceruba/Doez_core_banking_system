import { api } from "./client";

export interface LoanProduct {
    id: string;
    institution_id: string;
    code: string;
    name: string;
    description?: string | null;
    currency_code: string;
    interest_method_code: "DEGRESSIVE_VARIABLE" | "FLAT" | "REDUCING_BALANCE" | "AMORTIZED" | "DECLINING_BALANCE" | string;
    interest_method_domain: string;
    interest_rate: number | string;
    penalty_rate?: number | string | null;
    min_amount: number | string;
    max_amount: number | string;
    min_term_months: number;
    max_term_months: number;
    grace_period_months: number;
    repayment_frequency_code: "DAILY" | "WEEKLY" | "BI_WEEKLY" | "MONTHLY" | "QUARTERLY" | string;
    payment_flow?: string | null;
    requires_collateral: boolean;
    requires_guarantor: boolean;
    portfolio_gl_account_id?: string | null;
    interest_income_gl_account_id?: string | null;
    funding_gl_account_id?: string | null;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface LoanProductCreatePayload {
    institution_id: string;
    code: string;
    name: string;
    description?: string | null;
    currency_code: string;
    interest_method_code?: string;
    interest_rate: number;
    penalty_rate?: number | null;
    min_amount: number;
    max_amount: number;
    min_term_months: number;
    max_term_months: number;
    grace_period_months?: number;
    repayment_frequency_code?: string;
    payment_flow?: string;
    requires_collateral?: boolean;
    requires_guarantor?: boolean;
    portfolio_gl_account_id?: string | null;
    interest_income_gl_account_id?: string | null;
    funding_gl_account_id?: string | null;
    is_active?: boolean;
}

export interface LoanApplication {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    client_id: string;
    loan_product_id: string;
    application_number: string;
    requested_amount: number | string;
    requested_term_months: number;
    requested_rate?: number | string | null;
    purpose?: string | null;
    fee_amount?: number | string | null;
    fee_waiver_amount?: number | string | null;
    net_fee_amount?: number | string | null;
    fee_status?: "STANDARD" | "WAIVED" | "PARTIALLY_ADJUSTED" | "COLLECTED" | "PENDING" | string;
    fee_notes?: string | null;
    fee_account_id?: string | null;
    fee_transaction_id?: string | null;
    loan_officer_id?: string | null;
    created_by?: string | null;
    status_code: "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED" | "RETURNED" | string;
    status_domain: string;
    submitted_at?: string | null;
    decided_at?: string | null;
    created_at: string;
    updated_at: string;
    approvals?: LoanApproval[];
}

export interface LoanApproval {
    id: string;
    loan_application_id: string;
    approver_id: string;
    step_order: number;
    decision_code: "APPROVED" | "REJECTED" | "RETURNED" | string;
    decision_domain: string;
    comments?: string | null;
    decided_at: string;
}

export interface LoanApplicationCreatePayload {
    institution_id: string;
    branch_id?: string | null;
    client_id: string;
    loan_product_id: string;
    requested_amount: number;
    requested_term_months: number;
    requested_rate?: number | null;
    purpose?: string | null;
    fee_amount?: number;
    fee_waiver_amount?: number;
    fee_account_id?: string | null;
    fee_notes?: string | null;
    collect_fee_now?: boolean;
    created_by?: string | null;
    loan_officer_id?: string | null;
    guarantors?: Array<{
        client_id: string;
        guaranteed_amount: number;
        relationship_code?: string;
        notes?: string;
    }>;
    collaterals?: Array<{
        collateral_type_code: string;
        description: string;
        market_value?: number;
        estimated_value?: number;
        valuation_date?: string;
    }>;
}

export interface LoanApplicationFeeCorrectionPayload {
    corrected_fee_amount: number;
    reason_code?: string;
    reason_narrative?: string;
    account_id?: string | null;
    approver_id?: string | null;
}

export interface LoanDisbursement {
    id: string;
    loan_id: string;
    disbursement_request_id?: string | null;
    amount: number | string;
    fee_amount?: number | string;
    net_disbursed_amount?: number | string;
    disbursed_at: string;
    disbursed_by?: string | null;
    disbursement_account_id?: string | null;
    source_gl_account_id?: string | null;
    transaction_id?: string | null;
    teller_transaction_id?: string | null;
    fee_transaction_id?: string | null;
    journal_entry_number?: string | null;
    fee_journal_entry_number?: string | null;
    notes?: string | null;
}

export interface LoanDisbursementRequest {
    id: string;
    loan_id: string;
    loan_number: string;
    client_id: string;
    currency_code: string;
    teller_session_id?: string | null;
    teller_drawer_id?: string | null;
    disbursement_account_id?: string | null;
    requested_by: string;
    requested_at: string;
    amount: number | string;
    fee_amount: number | string;
    net_disbursed_amount: number | string;
    notes?: string | null;
    status_code: "PENDING_APPROVAL" | "AWAITING_TELLER_CONFIRMATION" | "PROCESSING" | "APPROVED" | "REJECTED" | "FAILED" | string;
    approved_by?: string | null;
    approved_at?: string | null;
    rejected_by?: string | null;
    rejected_at?: string | null;
    rejection_reason?: string | null;
    last_error?: string | null;
}

export interface LoanDisbursementRequestPayload {
    disbursement_account_id: string;
    fee_amount?: number;
    notes?: string;
}

export interface LoanChargeFeePayload {
    amount: number;
    fee_name: string;
    fee_code?: string;
    account_id?: string | null;
    notes?: string;
}

export interface LoanChargeFeeResponse {
    loan_id: string;
    amount: number;
    fee_name: string;
    transaction_id?: string;
    journal_entry_number?: string;
    charged_at: string;
    notes?: string;
}

export interface LoanFeeCorrectionPayload {
    amount: number;
    correction_type?: "WAIVER" | "CHARGE" | "REFUND" | string;
    fee_name?: string;
    reason_code?: string;
    reason_narrative?: string;
    account_id?: string | null;
}

export interface LoanFeeCorrectionResponse {
    loan_id: string;
    correction_number: string;
    correction_type: string;
    amount: number;
    total_fees_due: number;
    total_fees_paid: number;
    remaining_fees_after: number;
    fee_name: string;
    notes?: string;
    processed_at: string;
}

export interface LoanScheduleLine {
    id: string;
    loan_payment_schedule_id: string;
    installment_number: number;
    due_date: string;
    principal_due: number | string;
    interest_due: number | string;
    fees_due: number | string;
    penalty_due?: number | string;
    days_past_due?: number;
    principal_paid: number | string;
    interest_paid: number | string;
    fees_paid: number | string;
    penalty_paid: number | string;
    fees_remaining?: number | string;
    penalty_remaining?: number | string;
    status_code: "PENDING" | "PARTIALLY_PAID" | "PAID" | "OVERDUE" | string;
    status_domain: string;
    paid_at?: string | null;
    payments: LoanInstallmentPayment[];
}

export interface LoanInstallmentPayment {
    repayment_id: string;
    payment_amount: number | string;
    applied_amount: number | string;
    currency_code: string;
    paid_at?: string | null;
    value_date: string;
    channel_code?: string | null;
    notes?: string | null;
    principal_paid: number | string;
    interest_paid: number | string;
    fees_paid: number | string;
    penalty_paid: number | string;
    source_debit_transaction_id?: string | null;
    source_debit_reference?: string | null;
    source_debit_status?: string | null;
    loan_credit_transaction_id?: string | null;
    loan_credit_reference?: string | null;
    loan_credit_status?: string | null;
}

export interface LoanAccrualSummary {
    current_cycle_installment: number;
    cycle_start_date: string;
    cycle_due_date: string;
    days_in_cycle: number;
    days_elapsed: number;
    expected_monthly_interest: number | string;
    daily_accrual_rate: number | string;
    accrued_interest_to_date: number | string;
    interest_already_paid: number | string;
    accrued_interest_payable_today: number | string;
    principal_due: number | string;
    principal_already_paid: number | string;
    principal_payable_today: number | string;
    fees_due?: number | string;
    fees_already_paid?: number | string;
    fees_payable_today?: number | string;
    outstanding_fees?: number | string;
    total_payable_today: number | string;
}

export interface LoanPaymentSchedule {
    id: string;
    loan_id: string;
    generated_at: string;
    total_installments: number;
    is_current: boolean;
    notes?: string | null;
    lines: LoanScheduleLine[];
    accrual_summary?: LoanAccrualSummary | null;
    total_fees_due?: number | string;
    total_fees_paid?: number | string;
    total_fees_remaining?: number | string;
    total_penalty_due?: number | string;
    total_penalty_paid?: number | string;
    total_penalty_remaining?: number | string;
}

export interface LoanRepayment {
    id: string;
    loan_id: string;
    transaction_id?: string | null;
    amount: number | string;
    currency_code: string;
    paid_at: string;
    value_date: string;
    channel_code?: string | null;
    notes?: string | null;
}

export interface LoanRepaymentCorrectionCandidate {
    repayment_id: string;
    amount: number | string;
    corrected_amount: number | string;
    remaining_amount: number | string;
    currency_code: string;
    value_date: string;
    channel_code?: string | null;
    source_debit_transaction_id?: string | null;
    source_debit_candidates: string[];
    orphaned: boolean;
}

export interface LoanRepaymentDebitCandidate {
    transaction_id: string;
    account_id: string;
    account_number: string;
    amount: number | string;
    currency_code: string;
    value_date: string;
    created_at: string;
    channel_code: string;
    narrative?: string | null;
    corrected_amount: number | string;
    remaining_amount: number | string;
}

export interface LoanRepaymentCorrectionCandidates {
    repayments: LoanRepaymentCorrectionCandidate[];
    unlinked_account_debits: LoanRepaymentDebitCandidate[];
}

export interface LoanRepaymentCorrection {
    id: string;
    institution_id: string;
    loan_id: string;
    repayment_id?: string | null;
    account_transaction_id: string;
    refund_transaction_id?: string | null;
    loan_account_transaction_id?: string | null;
    correction_type_code: "REPAYMENT" | "ACCOUNT_DEBIT" | string;
    amount: number | string;
    currency_code: string;
    reason: string;
    status_code: "PENDING_APPROVAL" | "PROCESSING" | "APPROVED" | "REJECTED" | string;
    requested_by: string;
    requested_at: string;
    approved_by?: string | null;
    approved_at?: string | null;
    rejected_by?: string | null;
    rejected_at?: string | null;
    rejection_reason?: string | null;
    last_error?: string | null;
}

export interface Loan {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    client_id: string;
    loan_product_id: string;
    loan_application_id?: string | null;
    account_id: string;
    disbursement_account_id?: string | null;
    loan_officer_id?: string | null;
    created_by?: string | null;
    loan_number: string;
    currency_code: string;
    principal_amount: number | string;
    interest_rate: number | string;
    interest_method_code: string;
    interest_method_domain: string;
    term_months: number;
    repayment_frequency_code: string;
    status_code: "PENDING" | "ACTIVE" | "DELINQUENT" | "CLOSED" | "DEFAULT" | string;
    status_domain: string;
    disbursement_date?: string | null;
    maturity_date?: string | null;
    total_principal_paid: number | string;
    total_interest_paid: number | string;
    total_fees_paid: number | string;
    total_fees_due?: number | string;
    outstanding_fees?: number | string;
    total_penalty_paid: number | string;
    outstanding_principal: number | string;
    outstanding_interest: number | string;
    days_past_due: number;
    closed_at?: string | null;
    created_at: string;
    updated_at: string;
    disbursements?: LoanDisbursement[];
    accrual_summary?: LoanAccrualSummary | null;
}

export interface LoanCreatePayload {
    institution_id: string;
    branch_id?: string | null;
    client_id: string;
    loan_product_id: string;
    loan_application_id?: string | null;
    disbursement_account_id?: string | null;
    principal_amount: number;
    interest_rate?: number | null;
    interest_method_code?: string;
    term_months: number;
    repayment_frequency_code?: string;
    disbursement_date?: string | null;
    created_by?: string | null;
}

export interface CollateralTypeSetting {
    id: string;
    institution_id: string;
    collateral_type_code: string;
    collateral_type_domain: string;
    haircut_percentage: number;
    max_ltv_percentage: number;
    valuation_validity_months: number;
    is_insurance_mandatory: boolean;
    is_lien_mandatory: boolean;
    depreciation_rate_annual: number;
    description?: string | null;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface CollateralValuation {
    id: string;
    collateral_id: string;
    valuation_date: string;
    market_value: number;
    haircut_percentage: number;
    forced_sale_value: number;
    net_appraised_value: number;
    valuer_name?: string | null;
    valuer_license_number?: string | null;
    valuation_report_ref?: string | null;
    valuation_expiry_date?: string | null;
    notes?: string | null;
    created_at: string;
}

export interface LoanCollateral {
    id: string;
    loan_id?: string | null;
    institution_id: string;
    client_id?: string | null;
    loan_application_id?: string | null;
    collateral_code: string;
    collateral_type_code: string;
    collateral_type_domain: string;
    description?: string | null;
    owner_name?: string | null;
    owner_national_id?: string | null;
    title_deed_or_serial_number?: string | null;
    location_address?: string | null;
    currency_code: string;
    market_value: number;
    haircut_percentage: number;
    forced_sale_value: number;
    net_appraised_value: number;
    appraised_value: number;
    appraised_at?: string | null;
    valuation_expiry_date?: string | null;
    valuer_name?: string | null;
    valuer_license_number?: string | null;
    insurance_required: boolean;
    is_insured: boolean;
    insurance_company?: string | null;
    insurance_policy_number?: string | null;
    insured_amount?: number | null;
    insurance_expiry_date?: string | null;
    lien_registered: boolean;
    lien_reference_number?: string | null;
    lien_registration_date?: string | null;
    status_code: "PLEDGED" | "RELEASED" | "LIQUIDATED" | "SUBSTITUTED" | string;
    status_domain: string;
    notes?: string | null;
    created_at: string;
    updated_at?: string;
    client?: {
        id: string;
        client_number: string;
        first_name: string;
        last_name: string;
    } | null;
    loan?: {
        id: string;
        account_number: string;
        outstanding_principal: number;
        status_code: string;
    } | null;
    valuations?: CollateralValuation[];
}

export interface IFRS9Setting {
    id: string;
    institution_id: string;
    stage_1_max_dpd: number;
    stage_2_max_dpd: number;
    stage_1_pd_rate: number;
    stage_2_pd_rate: number;
    stage_3_pd_rate: number;
    unsecured_lgd_rate: number;
    secured_lgd_rate: number;
    macroeconomic_overlay_factor: number;
    regulatory_comparison_enabled: boolean;
    auto_stage_override_allowed: boolean;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface IFRS9SettingUpdate {
    stage1_max_dpd?: number;
    stage2_max_dpd?: number;
    stage1_pd_rate?: number;
    stage2_pd_rate?: number;
    stage3_pd_rate?: number;
    unsecured_lgd_baseline?: number;
    secured_lgd_baseline?: number;
    macroeconomic_overlay?: number;
    regulatory_comparison_enabled?: boolean;
    auto_stage_override_allowed?: boolean;
    notes?: string | null;
}

export interface IFRS9LoanClassification {
    loan_id: string;
    loan_account_number: string;
    client_id: string;
    client_name: string;
    product_name: string;
    currency_code: string;
    days_past_due: number;
    computed_stage: number;
    effective_stage: number;
    is_overridden: boolean;
    override_reason?: string | null;
    outstanding_principal: number;
    outstanding_interest: number;
    outstanding_fees: number;
    ead: number;
    collateral_market_value: number;
    collateral_net_value: number;
    secured_ead: number;
    unsecured_ead: number;
    effective_lgd: number;
    pd_rate: number;
    ecl_amount: number;
    regulatory_classification: string;
    regulatory_rate: number;
    regulatory_provision: number;
    regulatory_deficit: number;
}

export interface IFRS9PortfolioSummary {
    total_loans: number;
    total_ead: number;
    total_collateral_net_value: number;
    stage_1_count: number;
    stage_1_ead: number;
    stage_1_ecl: number;
    stage_2_count: number;
    stage_2_ead: number;
    stage_2_ecl: number;
    stage_3_count: number;
    stage_3_ead: number;
    stage_3_ecl: number;
    total_ifrs9_ecl: number;
    total_regulatory_provision: number;
    total_regulatory_deficit: number;
    regulatory_policy_configured: boolean;
    regulatory_unclassified_loan_count: number;
    weighted_coverage_ratio: number;
}

export interface IFRS9Report {
    institution_id: string;
    as_of_date: string;
    settings: IFRS9Setting;
    portfolio_summary: IFRS9PortfolioSummary;
    loans: IFRS9LoanClassification[];
}

export interface LoanAutoRepaymentMandate {
    id: string;
    institution_id: string;
    client_id: string;
    currency_code: string;
    funding_account_id: string;
    status_code: "ACTIVE" | "REVOKED";
    consent_reference: string;
    authorized_by?: string | null;
    authorized_at: string;
    revoked_by?: string | null;
    revoked_at?: string | null;
    created_at: string;
    updated_at: string;
}

export const LoanAPI = {
    // Products
    listProducts: async (params?: { institution_id?: string; is_active?: boolean }): Promise<LoanProduct[]> => {
        const res = await api.get<LoanProduct[]>("/loans/products", { params });
        return res.data;
    },

    getProduct: async (productId: string): Promise<LoanProduct> => {
        const res = await api.get<LoanProduct>(`/loans/products/${productId}`);
        return res.data;
    },

    createProduct: async (payload: LoanProductCreatePayload): Promise<LoanProduct> => {
        const res = await api.post<LoanProduct>("/loans/products", payload);
        return res.data;
    },

    updateProduct: async (productId: string, payload: Partial<LoanProductCreatePayload>): Promise<LoanProduct> => {
        const res = await api.patch<LoanProduct>(`/loans/products/${productId}`, payload);
        return res.data;
    },

    // Applications
    listApplications: async (params?: {
        institution_id?: string;
        client_id?: string;
        status_code?: string;
        skip?: number;
        limit?: number;
    }): Promise<LoanApplication[]> => {
        const res = await api.get<LoanApplication[]>("/loans/applications", { params });
        return res.data;
    },

    getApplication: async (applicationId: string): Promise<LoanApplication> => {
        const res = await api.get<LoanApplication>(`/loans/applications/${applicationId}`);
        return res.data;
    },

    createApplication: async (payload: LoanApplicationCreatePayload): Promise<LoanApplication> => {
        const res = await api.post<LoanApplication>("/loans/applications", payload);
        return res.data;
    },

    decideApplication: async (
        applicationId: string,
        payload: {
            decision_code: "APPROVED" | "REJECTED";
            approver_id?: string;
            comments?: string;
            fee_correction_type?: string;
            corrected_fee_amount?: number;
            fee_waiver_reason?: string;
        }
    ): Promise<LoanApplication> => {
        const res = await api.post<LoanApplication>(`/loans/applications/${applicationId}/decide`, payload);
        return res.data;
    },

    correctApplicationFee: async (
        applicationId: string,
        payload: LoanApplicationFeeCorrectionPayload
    ): Promise<LoanApplication> => {
        const res = await api.post<LoanApplication>(`/loans/applications/${applicationId}/correct-fee`, payload);
        return res.data;
    },

    // Loans
    listLoans: async (params?: {
        institution_id?: string;
        client_id?: string;
        status_code?: string;
        skip?: number;
        limit?: number;
    }): Promise<Loan[]> => {
        const res = await api.get<Loan[]>("/loans", { params });
        return res.data;
    },

    getLoan: async (loanId: string): Promise<Loan> => {
        const res = await api.get<Loan>(`/loans/${loanId}`);
        return res.data;
    },

    createLoan: async (payload: LoanCreatePayload): Promise<Loan> => {
        const res = await api.post<Loan>("/loans", payload);
        return res.data;
    },

    disburseLoan: async (
        loanId: string,
        payload: {
            amount: number;
            fee_amount?: number;
            fee_name?: string;
            deduct_fee_from_disbursement?: boolean;
            disbursement_account_id?: string | null;
            source_gl_account_id?: string | null;
            notes?: string;
        }
    ): Promise<LoanDisbursement> => {
        const res = await api.post<LoanDisbursement>(`/loans/${loanId}/disburse`, payload);
        return res.data;
    },

    listDisbursementRequests: async (params?: {
        institution_id?: string;
        status_code?: string;
    }): Promise<LoanDisbursementRequest[]> => {
        const res = await api.get<LoanDisbursementRequest[]>("/loans/disbursement-requests", { params });
        return res.data;
    },

    createDisbursementRequest: async (
        loanId: string,
        payload: LoanDisbursementRequestPayload,
    ): Promise<LoanDisbursementRequest> => {
        const res = await api.post<LoanDisbursementRequest>(`/loans/${loanId}/disbursement-requests`, payload);
        return res.data;
    },

    approveDisbursementRequest: async (requestId: string): Promise<LoanDisbursementRequest> => {
        const res = await api.post<LoanDisbursementRequest>(`/loans/disbursement-requests/${requestId}/approve`);
        return res.data;
    },

    rejectDisbursementRequest: async (requestId: string, reason?: string): Promise<LoanDisbursementRequest> => {
        const res = await api.post<LoanDisbursementRequest>(
            `/loans/disbursement-requests/${requestId}/reject`,
            null,
            { params: reason ? { reason } : undefined },
        );
        return res.data;
    },

    chargeFee: async (
        loanId: string,
        payload: LoanChargeFeePayload
    ): Promise<LoanChargeFeeResponse> => {
        const res = await api.post<LoanChargeFeeResponse>(`/loans/${loanId}/charge-fee`, payload);
        return res.data;
    },

    correctLoanFee: async (
        loanId: string,
        payload: LoanFeeCorrectionPayload
    ): Promise<LoanFeeCorrectionResponse> => {
        const res = await api.post<LoanFeeCorrectionResponse>(`/loans/${loanId}/correct-fee`, payload);
        return res.data;
    },

    repayLoan: async (
        loanId: string,
        payload: {
            amount: number;
            currency_code: string;
            repayment_account_id?: string | null;
            channel_code?: string;
            notes?: string;
            waive_interest?: boolean;
        }
    ): Promise<LoanRepayment> => {
        const res = await api.post<LoanRepayment>(`/loans/${loanId}/repay`, payload);
        return res.data;
    },

    getRepaymentCorrectionCandidates: async (
        loanId: string
    ): Promise<LoanRepaymentCorrectionCandidates> => {
        const res = await api.get<LoanRepaymentCorrectionCandidates>(
            `/loans/${loanId}/repayment-corrections/candidates`
        );
        return res.data;
    },

    listRepaymentCorrections: async (
        loanId: string
    ): Promise<LoanRepaymentCorrection[]> => {
        const res = await api.get<LoanRepaymentCorrection[]>(
            `/loans/${loanId}/repayment-corrections`
        );
        return res.data;
    },

    requestRepaymentCorrection: async (
        loanId: string,
        payload: {
            repayment_id?: string;
            account_transaction_id?: string;
            amount?: number;
            apply_to_loan?: boolean;
            reverse_orphan_repayment?: boolean;
            reason: string;
        }
    ): Promise<LoanRepaymentCorrection> => {
        const res = await api.post<LoanRepaymentCorrection>(
            `/loans/${loanId}/repayment-corrections`,
            payload
        );
        return res.data;
    },

    approveRepaymentCorrection: async (
        loanId: string,
        correctionId: string
    ): Promise<LoanRepaymentCorrection> => {
        const res = await api.post<LoanRepaymentCorrection>(
            `/loans/${loanId}/repayment-corrections/${correctionId}/approve`
        );
        return res.data;
    },

    rejectRepaymentCorrection: async (
        loanId: string,
        correctionId: string,
        reason: string
    ): Promise<LoanRepaymentCorrection> => {
        const res = await api.post<LoanRepaymentCorrection>(
            `/loans/${loanId}/repayment-corrections/${correctionId}/reject`,
            { reason }
        );
        return res.data;
    },

    listAutoRepaymentMandates: async (clientId: string): Promise<LoanAutoRepaymentMandate[]> => {
        const res = await api.get<LoanAutoRepaymentMandate[]>(
            `/loans/clients/${clientId}/auto-repayment-mandates`
        );
        return res.data;
    },

    authorizeAutoRepaymentMandate: async (
        clientId: string,
        payload: { funding_account_id: string; consent_reference: string }
    ): Promise<LoanAutoRepaymentMandate> => {
        const res = await api.put<LoanAutoRepaymentMandate>(
            `/loans/clients/${clientId}/auto-repayment-mandates`,
            payload
        );
        return res.data;
    },

    revokeAutoRepaymentMandate: async (
        mandateId: string,
        reason?: string
    ): Promise<LoanAutoRepaymentMandate> => {
        const res = await api.post<LoanAutoRepaymentMandate>(
            `/loans/auto-repayment-mandates/${mandateId}/revoke`,
            { reason }
        );
        return res.data;
    },

    getSchedule: async (loanId: string): Promise<LoanPaymentSchedule> => {
        const res = await api.get<LoanPaymentSchedule>(`/loans/${loanId}/schedule`);
        return res.data;
    },

    regenerateSchedule: async (loanId: string, rate?: number, method?: string): Promise<LoanPaymentSchedule> => {
        const params: Record<string, any> = {};
        if (rate !== undefined) params.rate = rate;
        if (method !== undefined) params.method = method;
        const res = await api.post<LoanPaymentSchedule>(
            `/loans/${loanId}/regenerate-schedule`,
            null,
            { params }
        );
        return res.data;
    },

    seedLoans: async (): Promise<{ products_created: number; loans_created: number; total_active_loans: number }> => {
        const res = await api.post<{ products_created: number; loans_created: number; total_active_loans: number }>("/loans/seed");
        return res.data;
    },

    // Collateral Settings & Preferences
    getCollateralSettings: async (institutionId?: string): Promise<CollateralTypeSetting[]> => {
        const params: Record<string, any> = {};
        if (institutionId) params.institution_id = institutionId;
        const res = await api.get<CollateralTypeSetting[]>("/loans/collateral/settings", { params });
        return res.data;
    },

    createCollateralSetting: async (payload: Partial<CollateralTypeSetting>): Promise<CollateralTypeSetting> => {
        const res = await api.post<CollateralTypeSetting>("/loans/collateral/settings", payload);
        return res.data;
    },

    updateCollateralSetting: async (id: string, payload: Partial<CollateralTypeSetting>): Promise<CollateralTypeSetting> => {
        const res = await api.patch<CollateralTypeSetting>(`/loans/collateral/settings/${id}`, payload);
        return res.data;
    },

    resetCollateralSettings: async (institutionId?: string): Promise<CollateralTypeSetting[]> => {
        const params: Record<string, any> = {};
        if (institutionId) params.institution_id = institutionId;
        const res = await api.post<CollateralTypeSetting[]>("/loans/collateral/settings/reset", null, { params });
        return res.data;
    },

    // Collateral Registry
    listCollaterals: async (params?: { institution_id?: string; loan_id?: string; client_id?: string; status_code?: string }): Promise<LoanCollateral[]> => {
        const res = await api.get<LoanCollateral[]>("/loans/collateral", { params });
        return res.data;
    },

    getCollateral: async (id: string): Promise<LoanCollateral> => {
        const res = await api.get<LoanCollateral>(`/loans/collateral/${id}`);
        return res.data;
    },

    createCollateral: async (payload: Partial<LoanCollateral>): Promise<LoanCollateral> => {
        const res = await api.post<LoanCollateral>("/loans/collateral", payload);
        return res.data;
    },

    updateCollateral: async (id: string, payload: Partial<LoanCollateral>): Promise<LoanCollateral> => {
        const res = await api.patch<LoanCollateral>(`/loans/collateral/${id}`, payload);
        return res.data;
    },

    revalueCollateral: async (id: string, payload: {
        valuation_date?: string;
        market_value: number;
        haircut_percentage?: number;
        valuer_name?: string;
        valuer_license_number?: string;
        valuation_report_ref?: string;
        valuation_expiry_date?: string;
        notes?: string;
    }): Promise<LoanCollateral> => {
        const res = await api.post<LoanCollateral>(`/loans/collateral/${id}/revalue`, payload);
        return res.data;
    },

    releaseCollateral: async (id: string, payload: { release_reason: string }): Promise<LoanCollateral> => {
        const res = await api.post<LoanCollateral>(`/loans/collateral/${id}/release`, payload);
        return res.data;
    },

    // IFRS 9 & ECL Impairment
    getIFRS9Settings: async (institutionId?: string): Promise<IFRS9Setting> => {
        const params: Record<string, any> = {};
        if (institutionId) params.institution_id = institutionId;
        const res = await api.get<IFRS9Setting>("/loans/ifrs9/settings", { params });
        return res.data;
    },

    updateIFRS9Settings: async (payload: IFRS9SettingUpdate, institutionId?: string): Promise<IFRS9Setting> => {
        const params: Record<string, any> = {};
        if (institutionId) params.institution_id = institutionId;
        const res = await api.post<IFRS9Setting>("/loans/ifrs9/settings", payload, { params });
        return res.data;
    },

    getIFRS9Report: async (institutionId?: string): Promise<IFRS9Report> => {
        const params: Record<string, any> = {};
        if (institutionId) params.institution_id = institutionId;
        const res = await api.get<IFRS9Report>("/loans/ifrs9/report", { params });
        return res.data;
    },

    overrideIFRS9Stage: async (payload: { loan_id: string; requested_stage: number; reason: string }): Promise<any> => {
        const res = await api.post("/loans/ifrs9/override-stage", payload);
        return res.data;
    },
};

export const LoansAPI = LoanAPI;


