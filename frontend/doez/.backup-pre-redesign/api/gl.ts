import { api } from "./client";
import type {
    ChartOfAccount,
    ChartOfAccountCreatePayload,
    ChartOfAccountUpdatePayload,
    AccountingPeriod,
    AccountingPeriodCreatePayload,
    JournalEntry,
    JournalEntryCreatePayload,
    TrialBalanceReport,
    GeneralLedgerDetail,
    GLSummary,
} from "./type";

export const GLAPI = {
    // --- Chart of Accounts ---
    listAccounts: async (params?: {
        institution_id?: string;
        category_code?: string;
        usage_type?: string;
        is_active?: boolean;
    }): Promise<ChartOfAccount[]> => {
        const res = await api.get<ChartOfAccount[]>("/gl/accounts", { params });
        return res.data;
    },

    getAccount: async (accountId: string): Promise<ChartOfAccount> => {
        const res = await api.get<ChartOfAccount>(`/gl/accounts/${accountId}`);
        return res.data;
    },

    createAccount: async (payload: ChartOfAccountCreatePayload): Promise<ChartOfAccount> => {
        const res = await api.post<ChartOfAccount>("/gl/accounts", payload);
        return res.data;
    },

    updateAccount: async (accountId: string, payload: ChartOfAccountUpdatePayload): Promise<ChartOfAccount> => {
        const res = await api.patch<ChartOfAccount>(`/gl/accounts/${accountId}`, payload);
        return res.data;
    },

    seedStandardCOA: async (institution_id: string, currency_code: string = "RWF"): Promise<ChartOfAccount[]> => {
        const res = await api.post<ChartOfAccount[]>("/gl/accounts/seed-standard", {
            institution_id,
            currency_code,
        });
        return res.data;
    },

    // --- Accounting Periods ---
    listPeriods: async (institution_id?: string): Promise<AccountingPeriod[]> => {
        const res = await api.get<AccountingPeriod[]>("/gl/periods", {
            params: institution_id ? { institution_id } : undefined,
        });
        return res.data;
    },

    getPeriod: async (periodId: string): Promise<AccountingPeriod> => {
        const res = await api.get<AccountingPeriod>(`/gl/periods/${periodId}`);
        return res.data;
    },

    createPeriod: async (payload: AccountingPeriodCreatePayload): Promise<AccountingPeriod> => {
        const res = await api.post<AccountingPeriod>("/gl/periods", payload);
        return res.data;
    },

    closePeriod: async (periodId: string, closed_by?: string): Promise<AccountingPeriod> => {
        const res = await api.post<AccountingPeriod>(`/gl/periods/${periodId}/close`, null, {
            params: closed_by ? { closed_by } : undefined,
        });
        return res.data;
    },

    // --- Journal Entries ---
    listJournalEntries: async (params?: {
        institution_id?: string;
        status_code?: string;
        from_date?: string;
        to_date?: string;
        skip?: number;
        limit?: number;
    }): Promise<JournalEntry[]> => {
        const res = await api.get<JournalEntry[]>("/gl/journal-entries", { params });
        return res.data;
    },

    getJournalEntry: async (entryId: string): Promise<JournalEntry> => {
        const res = await api.get<JournalEntry>(`/gl/journal-entries/${entryId}`);
        return res.data;
    },

    createJournalEntry: async (payload: JournalEntryCreatePayload): Promise<JournalEntry> => {
        const res = await api.post<JournalEntry>("/gl/journal-entries", payload);
        return res.data;
    },

    postJournalEntry: async (entryId: string, user_id?: string): Promise<JournalEntry> => {
        const res = await api.post<JournalEntry>(`/gl/journal-entries/${entryId}/post`, null, {
            params: user_id ? { user_id } : undefined,
        });
        return res.data;
    },

    reverseJournalEntry: async (entryId: string, payload: { reason: string; reversed_by: string }): Promise<JournalEntry> => {
        const res = await api.post<JournalEntry>(`/gl/journal-entries/${entryId}/reverse`, payload);
        return res.data;
    },

    // --- Reports & Movements ---
    getTrialBalance: async (institution_id: string, as_of_date?: string): Promise<TrialBalanceReport> => {
        const res = await api.get<TrialBalanceReport>("/gl/trial-balance", {
            params: { institution_id, as_of_date },
        });
        return res.data;
    },

    getSummary: async (institution_id: string): Promise<GLSummary> => {
        const res = await api.get<GLSummary>("/gl/summary", {
            params: { institution_id },
        });
        return res.data;
    },

    listLedgerEntries: async (params?: {
        institution_id?: string;
        gl_account_id?: string;
        from_date?: string;
        to_date?: string;
        skip?: number;
        limit?: number;
    }): Promise<GeneralLedgerDetail[]> => {
        const res = await api.get<GeneralLedgerDetail[]>("/gl/ledger", { params });
        return res.data;
    },

    reconcileAll: async (institution_id?: string): Promise<{ status: string; message: string; total_reconciled: number }> => {
        const res = await api.post<{ status: string; message: string; total_reconciled: number }>("/gl/reconcile-all", null, {
            params: institution_id ? { institution_id } : undefined,
        });
        return res.data;
    },
};
