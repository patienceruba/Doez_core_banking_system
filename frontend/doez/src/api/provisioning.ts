import { api } from "./client";

export interface ProvisionPolicy {
    id: string;
    institution_id: string;
    classification_code: "PASS" | "WATCH" | "SUBSTANDARD" | "DOUBTFUL" | "LOSS" | string;
    classification_name: string;
    min_dpd: number;
    max_dpd?: number | null;
    provision_rate: number | string;
    description?: string | null;
    is_active: boolean;
    created_at?: string;
}

export interface ProvisionRun {
    id: string;
    institution_id: string;
    eod_run_id?: string | null;
    rerun_of_run_id?: string | null;
    run_date: string;
    status_code: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
    started_at?: string | null;
    completed_at?: string | null;
    error_message?: string | null;
    total_loans_assessed: number;
    total_provision_base: number | string;
    total_required_provision: number | string;
    total_existing_provision: number | string;
    total_provision_movement: number | string;
    pass_count: number;
    watch_count: number;
    substandard_count: number;
    doubtful_count: number;
    loss_count: number;
    pass_provision: number | string;
    watch_provision: number | string;
    substandard_provision: number | string;
    doubtful_provision: number | string;
    loss_provision: number | string;
    created_at?: string;
}

export interface ProvisionRunSummary {
    id: string;
    institution_id: string;
    rerun_of_run_id?: string | null;
    run_date: string;
    status_code: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
    total_loans_assessed: number;
    total_required_provision: number | string;
    total_provision_movement: number | string;
    completed_at?: string | null;
}

export interface ProvisionEntry {
    id: string;
    loan_id: string;
    run_date: string;
    days_past_due: number;
    classification_code: "PASS" | "WATCH" | "SUBSTANDARD" | "DOUBTFUL" | "LOSS" | string;
    outstanding_principal: number | string;
    outstanding_interest: number | string;
    provision_base: number | string;
    provision_rate: number | string;
    required_provision: number | string;
    previous_provision: number | string;
    provision_movement: number | string;
    status_code: "COMPUTED" | "POSTED" | "REVERSED";
    posted_at?: string | null;
    journal_entry_id?: string | null;
    created_at?: string;
}

export interface LoanClassification {
    id: string;
    loan_id: string;
    institution_id: string;
    classification_date: string;
    days_past_due: number;
    classification_code: "PASS" | "WATCH" | "SUBSTANDARD" | "DOUBTFUL" | "LOSS" | string;
    provision_rate: number | string;
    outstanding_principal: number | string;
    outstanding_interest: number | string;
    provision_base: number | string;
    required_provision: number | string;
    is_current: boolean;
    created_at?: string;
}

export interface ProvisionPolicyPayload {
    institution_id: string;
    classification_code: string;
    classification_name: string;
    min_dpd: number;
    max_dpd?: number | null;
    provision_rate: number;
    description?: string;
}

export interface ProvisioningStatusOut {
    institution_id: string;
    business_date: string;
    system_date: string;
    latest_run_id?: string | null;
    latest_run_date?: string | null;
    latest_run_status?: string | null;
    latest_run_failed: boolean;
    latest_run_error?: string | null;
    is_overdue: boolean;
    overdue_days: number;
    skipped_dates: string[];
    skipped_days_count: number;
    active_loans_count: number;
    can_execute: boolean;
    lockout_reason?: string | null;

    // New Month Regulatory Requirement
    is_monthly_batch_required: boolean;
    required_month_name?: string | null;
    required_month_date?: string | null;
    monthly_batch_completed: boolean;
}

export interface ProvisionBatchRunPayload {
    institution_id: string;
    start_date?: string;
    end_date?: string;
    dates?: string[];
    is_monthly_batch?: boolean;
    run_mode?: "SEQUENTIAL_CATCH_UP" | "MONTHLY_BATCH" | "DATE_RANGE" | string;
}

export interface ProvisionBatchRunOut {
    institution_id: string;
    runs_executed_count: number;
    processed_dates: string[];
    total_loans_assessed: number;
    total_required_provision: number | string;
    total_provision_movement: number | string;
    runs: ProvisionRunSummary[];
    message: string;
}

export const ProvisioningAPI = {
    // ── Policies ──
    listPolicies: (institutionId: string, activeOnly: boolean = true) =>
        api.get<ProvisionPolicy[]>("/provisioning/policies", {
            params: { institution_id: institutionId, active_only: activeOnly },
        }).then((r) => r.data),

    createPolicy: (payload: ProvisionPolicyPayload) =>
        api.post<ProvisionPolicy>("/provisioning/policies", payload).then((r) => r.data),

    updatePolicy: (policyId: string, payload: Partial<ProvisionPolicyPayload> & { is_active?: boolean }) =>
        api.put<ProvisionPolicy>(`/provisioning/policies/${policyId}`, payload).then((r) => r.data),

    deletePolicy: (policyId: string) =>
        api.delete(`/provisioning/policies/${policyId}`).then((r) => r.data),

    seedDefaultPolicies: (institutionId: string, overwrite: boolean = false) =>
        api.post<ProvisionPolicy[]>("/provisioning/policies/seed-defaults", {
            institution_id: institutionId,
            overwrite: overwrite,
        }).then((r) => r.data),

    // ── Runs ──
    listRuns: (institutionId: string, skip: number = 0, limit: number = 30) =>
        api.get<ProvisionRunSummary[]>("/provisioning/runs", {
            params: { institution_id: institutionId, skip, limit },
        }).then((r) => r.data),

    getRun: (runId: string) =>
        api.get<ProvisionRun>(`/provisioning/runs/${runId}`).then((r) => r.data),

    executeRun: (institutionId: string, runDate?: string, eodRunId?: string) =>
        api.post<ProvisionRun>("/provisioning/runs", {
            institution_id: institutionId,
            run_date: runDate || undefined,
            eod_run_id: eodRunId || undefined,
        }).then((r) => r.data),

    rerunRun: (runId: string) =>
        api.post<ProvisionRun>(`/provisioning/runs/${runId}/rerun`).then((r) => r.data),

    retryRun: (runId: string) =>
        api.post<ProvisionRun>(`/provisioning/runs/${runId}/retry`).then((r) => r.data),

    executeBatchRun: (payload: ProvisionBatchRunPayload) =>
        api.post<ProvisionBatchRunOut>("/provisioning/runs/batch", payload).then((r) => r.data),

    listRunEntries: (runId: string, classificationCode?: string, skip: number = 0, limit: number = 100) =>
        api.get<ProvisionEntry[]>(`/provisioning/runs/${runId}/entries`, {
            params: { classification_code: classificationCode, skip, limit },
        }).then((r) => r.data),

    // ── Classifications ──
    listClassifications: (institutionId: string, classificationCode?: string, skip: number = 0, limit: number = 100) =>
        api.get<LoanClassification[]>("/provisioning/classifications", {
            params: { institution_id: institutionId, classification_code: classificationCode, skip, limit },
        }).then((r) => r.data),

    getLoanClassification: (loanId: string) =>
        api.get<LoanClassification>(`/provisioning/loans/${loanId}/classification`).then((r) => r.data),

    listLoanClassificationHistory: (loanId: string, skip: number = 0, limit: number = 24) =>
        api.get<LoanClassification[]>(`/provisioning/loans/${loanId}/classification/history`, {
            params: { skip, limit },
        }).then((r) => r.data),

    // ── Operational Status ──
    getStatus: (institutionId: string) =>
        api.get<ProvisioningStatusOut>(`/provisioning/status/${institutionId}`).then((r) => r.data),
};
