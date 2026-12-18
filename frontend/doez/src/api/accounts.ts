import { api } from "./client";
import type {
    Account,
    AccountDetail,
    AccountOpenPayload,
    AccountBalance,
    AccountBalanceHistory,
    AccountProduct,
    AccountHolder,
    AccountSignatory,
    AccountLimit,
    AccountFreeze,
    AccountBlock,
    AccountClosure,
    AccountInterestSummary,
} from "./type";

export const AccountAPI = {
    // --- Accounts Listing & Search ---
    list: async (params: {
        institution_id: string;
        branch_id?: string;
        account_number?: string;
        account_type?: string;
        status?: string;
        currency?: string;
        client_id?: string;
        skip?: number;
        limit?: number;
    }): Promise<Account[]> => {
        const res = await api.get<Account[]>("/accounts", { params });
        return res.data;
    },

    // --- Account 360 Details ---
    get: async (accountId: string): Promise<AccountDetail> => {
        const res = await api.get<AccountDetail>(`/accounts/${accountId}`);
        return res.data;
    },

    // --- Open New Account ---
    open: async (payload: AccountOpenPayload): Promise<Account> => {
        const res = await api.post<Account>("/accounts", payload);
        return res.data;
    },

    approve: async (accountId: string, notes?: string): Promise<Account> => {
        const res = await api.post<Account>(`/accounts/${accountId}/approve`, null, { params: { notes } });
        return res.data;
    },

    reject: async (accountId: string, reason?: string): Promise<Account> => {
        const res = await api.post<Account>(`/accounts/${accountId}/reject`, null, { params: { reason } });
        return res.data;
    },

    // --- Update Account Metadata ---
    update: async (accountId: string, payload: Partial<Account>): Promise<Account> => {
        const res = await api.patch<Account>(`/accounts/${accountId}`, payload);
        return res.data;
    },

    // --- Interest & Accruals ---
    getInterestSummary: async (accountId: string): Promise<AccountInterestSummary> => {
        const res = await api.get<AccountInterestSummary>(`/accounts/${accountId}/interest-summary`);
        return res.data;
    },

    capitalizeInterest: async (accountId: string, notes?: string): Promise<any> => {
        const res = await api.post(`/accounts/${accountId}/capitalize-interest`, null, { params: { notes } });
        return res.data;
    },

    // --- Balances & History ---
    getBalance: async (accountId: string): Promise<AccountBalance> => {
        const res = await api.get<AccountBalance>(`/accounts/${accountId}/balance`);
        return res.data;
    },

    getBalanceHistory: async (accountId: string, limit: number = 50): Promise<AccountBalanceHistory[]> => {
        const res = await api.get<AccountBalanceHistory[]>(`/accounts/${accountId}/balance/history`, {
            params: { limit },
        });
        return res.data;
    },

    getStatement: async (accountId: string, params?: { start_date?: string; end_date?: string; limit?: number }): Promise<any> => {
        const res = await api.get<any>(`/accounts/${accountId}/statement`, {
            params,
        });
        return res.data;
    },

    // --- Account Products Catalogue ---
    listProducts: async (institution_id: string, is_active?: boolean): Promise<AccountProduct[]> => {
        const res = await api.get<AccountProduct[]>("/accounts/products", {
            params: { institution_id, is_active },
        });
        return res.data;
    },

    createProduct: async (payload: Partial<AccountProduct>): Promise<AccountProduct> => {
        const res = await api.post<AccountProduct>("/accounts/products", payload);
        return res.data;
    },

    updateProduct: async (productId: string, payload: Partial<AccountProduct>): Promise<AccountProduct> => {
        const res = await api.patch<AccountProduct>(`/accounts/products/${productId}`, payload);
        return res.data;
    },

    // --- Freezes & Blocks ---
    freeze: async (accountId: string, reason: string): Promise<AccountFreeze> => {
        const res = await api.post<AccountFreeze>(`/accounts/${accountId}/freeze`, { reason });
        return res.data;
    },

    unfreeze: async (accountId: string): Promise<AccountFreeze> => {
        const res = await api.post<AccountFreeze>(`/accounts/${accountId}/unfreeze`);
        return res.data;
    },

    blockAmount: async (accountId: string, payload: { amount: number | string; reason: string }): Promise<AccountBlock> => {
        const res = await api.post<AccountBlock>(`/accounts/${accountId}/blocks`, payload);
        return res.data;
    },

    releaseBlock: async (blockId: string): Promise<AccountBlock> => {
        const res = await api.patch<AccountBlock>(`/accounts/blocks/${blockId}/release`);
        return res.data;
    },

    // --- Account Closure Lifecycle ---
    requestClosure: async (accountId: string, reason: string): Promise<AccountClosure> => {
        const res = await api.post<AccountClosure>(`/accounts/${accountId}/close/request`, { reason });
        return res.data;
    },

    approveClosure: async (accountId: string): Promise<AccountClosure> => {
        const res = await api.post<AccountClosure>(`/accounts/${accountId}/close/approve`);
        return res.data;
    },

    // --- Holders, Signatories & Limits ---
    addHolder: async (accountId: string, payload: { client_id: string; holder_role_code: string }): Promise<AccountHolder> => {
        const res = await api.post<AccountHolder>(`/accounts/${accountId}/holders`, payload);
        return res.data;
    },

    addSignatory: async (accountId: string, payload: { client_id: string; signing_order: number }): Promise<AccountSignatory> => {
        const res = await api.post<AccountSignatory>(`/accounts/${accountId}/signatories`, payload);
        return res.data;
    },

    addLimit: async (accountId: string, payload: {
        limit_type_code: string;
        period_code: string;
        limit_amount: number | string;
        currency_code?: string;
        is_active?: boolean;
    }): Promise<AccountLimit> => {
        const res = await api.post<AccountLimit>(`/accounts/${accountId}/limits`, payload);
        return res.data;
    },

    // --- Savings Interest & Accruals ---
    getInterestSummary: async (accountId: string): Promise<AccountInterestSummary> => {
        const res = await api.get<AccountInterestSummary>(`/accounts/${accountId}/interest-summary`);
        return res.data;
    },

    capitalizeInterest: async (accountId: string, notes?: string): Promise<{
        success: boolean;
        message: string;
        amount_capitalized: number;
        currency_code: string;
        new_ledger_balance: number;
        new_available_balance: number;
        transaction_id: string;
        journal_entry_number: string;
    }> => {
        const res = await api.post(`/accounts/${accountId}/capitalize-interest`, null, {
            params: notes ? { notes } : undefined,
        });
        return res.data;
    },

    // --- Withdrawal Eligibility Pre-check ---
    checkWithdrawalEligibility: async (accountId: string, amount: number = 0): Promise<{
        allowed: boolean;
        violation_type?: string;
        reason?: string;
        policy?: any;
        conflicts?: Array<{
            loan_id: string;
            loan_number: string;
            installment_number: number;
            due_date: string;
            days_remaining: number;
            is_overdue: boolean;
            net_due: number;
            currency_code: string;
        }>;
        total_due?: number;
        total_overdue?: number;
        total_upcoming?: number;
        max_allowed_withdrawal?: number;
    }> => {
        const res = await api.get(`/accounts/${accountId}/withdrawal-eligibility`, {
            params: { amount },
        });
        return res.data;
    },
};

export const AccountsAPI = AccountAPI; // Alias for flexibility
