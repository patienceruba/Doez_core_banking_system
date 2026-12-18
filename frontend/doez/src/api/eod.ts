import { api } from "./client";

export interface BusinessDateOut {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    current_date: string;
    previous_date?: string | null;
    system_date?: string | null;
    status_code: "OPEN" | "EOD_RUNNING" | "CLOSED" | string;
    opened_at?: string | null;
    closed_at?: string | null;
    eod_started_at?: string | null;
    eod_completed_at?: string | null;
    updated_at?: string | null;
    is_eod_overdue?: boolean;
    overdue_days?: number;
    can_transact?: boolean;
    lockout_reason?: string | null;
    eod_completed_today?: boolean;
    can_run_eod?: boolean;
    is_current_day?: boolean;
    latest_run_status?: string | null;
    latest_run_failed?: boolean;
    latest_run_error?: string | null;
    latest_run_id?: string | null;
}

export interface EODRunStepOut {
    id: string;
    step_order: number;
    step_code: string;
    step_name: string;
    status_code: "PENDING" | "RUNNING" | "COMPLETED" | "SKIPPED" | "FAILED" | string;
    started_at?: string | null;
    completed_at?: string | null;
    records_processed: number;
    error_message?: string | null;
}

export interface EODRunSummary {
    id: string;
    institution_id: string;
    business_date: string;
    status_code: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "ROLLED_BACK" | string;
    started_at?: string | null;
    completed_at?: string | null;
    total_accounts_processed: number;
    total_loans_processed: number;
    total_interest_accrued: number | string;
    total_penalties_accrued: number | string;
    cumulative_interest_accrued: number | string;
    cumulative_penalties_accrued: number | string;
    total_dormant_marked: number;
}

export interface EODRunOut extends EODRunSummary {
    initiated_by?: string | null;
    error_message?: string | null;
    created_at: string;
    steps: EODRunStepOut[];
    catch_up_runs_count?: number;
    processed_dates?: string[];
}

export interface InterestAccrualOut {
    id: string;
    account_id: string;
    accrual_date: string;
    opening_balance: number | string;
    interest_rate: number | string;
    accrued_amount: number | string;
    status_code: string;
    posted_at?: string | null;
    transaction_id?: string | null;
}

export interface LoanPenaltyAccrualOut {
    id: string;
    loan_id: string;
    accrual_date: string;
    days_past_due: number;
    outstanding_principal: number | string;
    penalty_rate: number | string;
    accrued_amount: number | string;
    status_code: string;
    posted_at?: string | null;
}

export interface EODBalanceSnapshotOut {
    id: string;
    account_id: string;
    snapshot_date: string;
    ledger_balance: number | string;
    available_balance: number | string;
    blocked_amount: number | string;
    accrued_interest: number | string;
}

export interface DormancyEventOut {
    id: string;
    account_id: string;
    event_date: string;
    event_type_code: string;
    days_inactive: number;
    previous_status: string;
    new_status: string;
}

export interface EODRunInitiate {
    institution_id: string;
    business_date?: string | null;
    use_system_date?: boolean;
    catch_up_overdue?: boolean;
    include_current_day?: boolean;
}

export const eodApi = {
    getBusinessDate: async (institutionId: string): Promise<BusinessDateOut> => {
        const res = await api.get<BusinessDateOut>(`/eod/business-date/${institutionId}`);
        return res.data;
    },

    advanceBusinessDate: async (institutionId: string, newDate?: string | null): Promise<BusinessDateOut> => {
        const res = await api.post<BusinessDateOut>("/eod/business-date/advance", {
            institution_id: institutionId,
            new_date: newDate || null,
        });
        return res.data;
    },

    runEOD: async (payload: EODRunInitiate): Promise<EODRunOut> => {
        const res = await api.post<EODRunOut>("/eod/run", payload);
        return res.data;
    },

    getEODRun: async (eodRunId: string): Promise<EODRunOut> => {
        const res = await api.get<EODRunOut>(`/eod/run/${eodRunId}`);
        return res.data;
    },

    listEODRuns: async (institutionId: string, skip = 0, limit = 30): Promise<EODRunSummary[]> => {
        const res = await api.get<EODRunSummary[]>("/eod/runs", {
            params: { institution_id: institutionId, skip, limit },
        });
        return res.data;
    },

    listInterestAccruals: async (eodRunId: string, skip = 0, limit = 100): Promise<InterestAccrualOut[]> => {
        const res = await api.get<InterestAccrualOut[]>(`/eod/run/${eodRunId}/interest-accruals`, {
            params: { skip, limit },
        });
        return res.data;
    },

    listPenaltyAccruals: async (eodRunId: string, skip = 0, limit = 100): Promise<LoanPenaltyAccrualOut[]> => {
        const res = await api.get<LoanPenaltyAccrualOut[]>(`/eod/run/${eodRunId}/penalty-accruals`, {
            params: { skip, limit },
        });
        return res.data;
    },

    listBalanceSnapshots: async (eodRunId: string, skip = 0, limit = 100): Promise<EODBalanceSnapshotOut[]> => {
        const res = await api.get<EODBalanceSnapshotOut[]>(`/eod/run/${eodRunId}/balance-snapshots`, {
            params: { skip, limit },
        });
        return res.data;
    },

    listDormancyEvents: async (eodRunId: string, skip = 0, limit = 100): Promise<DormancyEventOut[]> => {
        const res = await api.get<DormancyEventOut[]>(`/eod/run/${eodRunId}/dormancy-events`, {
            params: { skip, limit },
        });
        return res.data;
    },
};
