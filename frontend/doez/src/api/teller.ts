import { api } from "./client";
import type {
    TellerVault,
    TellerDrawer,
    MyTillInfo,
    CashDenomination,
    TellerSession,
    TellerTransaction,
    TellerDenominationCount,
    VaultTransfer,
} from "./types";

export const TellerAPI = {
    // Vaults
    listVaults: (params?: { institution_id?: string; branch_id?: string; active_only?: boolean }) =>
        api.get<TellerVault[]>("/teller/vaults", { params }).then((r) => r.data),
    getVault: (id: string) => api.get<TellerVault>(`/teller/vaults/${id}`).then((r) => r.data),
    createVault: (data: Partial<TellerVault>) =>
        api.post<TellerVault>("/teller/vaults", data).then((r) => r.data),
    updateVault: (id: string, data: Partial<TellerVault>) =>
        api.patch<TellerVault>(`/teller/vaults/${id}`, data).then((r) => r.data),

    // Drawers / Tills
    getMyTill: () => api.get<MyTillInfo>("/teller/my-till").then((r) => r.data),
    listDrawers: (params?: { branch_id?: string; assigned_user_id?: string; active_only?: boolean }) =>
        api.get<TellerDrawer[]>("/teller/drawers", { params }).then((r) => r.data),
    getDrawer: (id: string) => api.get<TellerDrawer>(`/teller/drawers/${id}`).then((r) => r.data),
    createDrawer: (data: Partial<TellerDrawer>) =>
        api.post<TellerDrawer>("/teller/drawers", data).then((r) => r.data),
    updateDrawer: (id: string, data: Partial<TellerDrawer>) =>
        api.patch<TellerDrawer>(`/teller/drawers/${id}`, data).then((r) => r.data),
    setDrawerPin: (id: string, data: { current_pin?: string; new_pin: string; enable_pin_auth?: boolean }) =>
        api.post<{ success: boolean; message: string; has_pin: boolean; is_pin_required: boolean }>(`/teller/drawers/${id}/set-pin`, data).then((r) => r.data),
    verifyDrawerPin: (id: string, data: { pin: string }) =>
        api.post<{ valid: boolean; has_pin: boolean; is_pin_required: boolean }>(`/teller/drawers/${id}/verify-pin`, data).then((r) => r.data),

    // Cash Denominations
    listDenominations: (params?: { currency_code?: string; active_only?: boolean }) =>
        api.get<CashDenomination[]>("/teller/denominations", { params }).then((r) => r.data),
    createDenomination: (data: Partial<CashDenomination>) =>
        api.post<CashDenomination>("/teller/denominations", data).then((r) => r.data),

    // Shifts & Sessions
    listSessions: (params?: {
        drawer_id?: string;
        teller_user_id?: string;
        branch_id?: string;
        status?: string;
        limit?: number;
        offset?: number;
    }) => api.get<TellerSession[]>("/teller/sessions", { params }).then((r) => r.data),
    getSession: (id: string) => api.get<TellerSession>(`/teller/sessions/${id}`).then((r) => r.data),
    openSession: (data: {
        drawer_id: string;
        teller_user_id: string;
        branch_id: string;
        session_number: string;
        currency_code: string;
        opening_balance: number;
        opened_by?: string;
        notes?: string;
        auto_approve?: boolean;
        counter_pin?: string;
    }) => api.post<TellerSession>("/teller/sessions", data).then((r) => r.data),
    approveOpenSession: (id: string, data?: { approved_by?: string; notes?: string }) =>
        api.post<TellerSession>(`/teller/sessions/${id}/approve-open`, data || {}).then((r) => r.data),
    rejectOpenSession: (id: string, data: { rejected_by?: string; reason: string }) =>
        api.post<TellerSession>(`/teller/sessions/${id}/reject-open`, data).then((r) => r.data),
    closeSession: (id: string, data: { counted_balance: number; notes?: string; closed_by?: string; auto_approve?: boolean; counter_pin?: string }) =>
        api.post<TellerSession>(`/teller/sessions/${id}/close`, data).then((r) => r.data),
    approveCloseSession: (id: string, data?: { approved_by?: string; notes?: string }) =>
        api.post<TellerSession>(`/teller/sessions/${id}/approve-close`, data || {}).then((r) => r.data),
    rejectCloseSession: (id: string, data: { rejected_by?: string; reason: string }) =>
        api.post<TellerSession>(`/teller/sessions/${id}/reject-close`, data).then((r) => r.data),
    reviewSession: (id: string, data: { reviewed_by: string; notes?: string }) =>
        api.post<TellerSession>(`/teller/sessions/${id}/review`, data).then((r) => r.data),

    // Counter Transactions
    listTransactions: (params?: {
        session_id?: string;
        drawer_id?: string;
        branch_id?: string;
        transaction_type?: string;
        limit?: number;
        offset?: number;
    }) => api.get<TellerTransaction[]>("/teller/transactions", { params }).then((r) => r.data),
    postTransaction: (data: {
        session_id: string;
        drawer_id: string;
        reference_number: string;
        transaction_type: string;
        direction: "IN" | "OUT";
        amount: number;
        currency_code: string;
        fee_amount?: number;
        fees?: any[];
        fx_rate?: number;
        fx_amount?: number;
        fx_currency_code?: string;
        account_id?: string;
        client_id?: string;
        transaction_id?: string;
        description?: string;
        counter_pin?: string;
        denominations?: Record<string, number>;
    }) => api.post<TellerTransaction>("/teller/transactions", data).then((r) => r.data),
    reverseTransaction: (id: string, data?: { reason?: string; reversed_by?: string; supervisor_id?: string; supervisor_notes?: string; counter_pin?: string }) =>
        api.post<TellerTransaction>(`/teller/transactions/${id}/reverse`, data || {}).then((r) => r.data),
    requestReversal: (id: string, data: {
        reason: string;
        supervisor_id?: string;
        counter_pin?: string;
        cash_returned_amount?: number;
        cash_return_confirmed?: boolean;
    }) =>
        api.post<TellerTransaction>(`/teller/transactions/${id}/request-reversal`, data).then((r) => r.data),
    approveReversal: (id: string, data?: { supervisor_notes?: string; counter_pin?: string }) =>
        api.post<TellerTransaction>(`/teller/transactions/${id}/approve-reversal`, data || {}).then((r) => r.data),
    rejectReversal: (id: string, data: { reason: string }) =>
        api.post<TellerTransaction>(`/teller/transactions/${id}/reject-reversal`, data).then((r) => r.data),

    // Denomination Counts
    recordDenominationCounts: (
        sessionId: string,
        data: {
            count_type: "OPENING" | "CLOSING" | "INTERIM";
            counts: { denomination_id: string; quantity: number }[];
            counted_by?: string;
        }
    ) => api.post<TellerDenominationCount[]>(`/teller/sessions/${sessionId}/denomination-counts`, data).then((r) => r.data),
    getDenominationCounts: (sessionId: string, countType?: string) =>
        api
            .get<TellerDenominationCount[]>(`/teller/sessions/${sessionId}/denomination-counts`, {
                params: { count_type: countType },
            })
            .then((r) => r.data),

    // Vault Transfers
    listVaultTransfers: (params?: { vault_id?: string; drawer_id?: string; status?: string; direction?: string; limit?: number; offset?: number }) =>
        api.get<VaultTransfer[]>("/teller/vault-transfers", { params }).then((r) => r.data),
    createVaultTransfer: (data: {
        vault_id: string;
        drawer_id: string;
        session_id?: string;
        transfer_number: string;
        direction: "VAULT_TO_DRAWER" | "DRAWER_TO_VAULT";
        amount: number;
        currency_code: string;
        reason?: string;
        auto_execute?: boolean;
        requested_by?: string;
        authorized_by?: string;
        executed_by?: string;
        counter_pin?: string;
    }) => api.post<VaultTransfer>("/teller/vault-transfers", data).then((r) => r.data),
    approveVaultTransfer: (transferId: string, data?: { approved_by?: string; notes?: string }) =>
        api.post<VaultTransfer>(`/teller/vault-transfers/${transferId}/approve`, data || {}).then((r) => r.data),
    rejectVaultTransfer: (transferId: string, data?: { rejected_by?: string; rejection_reason?: string }) =>
        api.post<VaultTransfer>(`/teller/vault-transfers/${transferId}/reject`, data || {}).then((r) => r.data),
    executeVaultTransfer: (transferId: string, data?: { executed_by?: string; notes?: string; denominations?: Record<string, number>; counter_pin?: string }) =>
        api.post<VaultTransfer>(`/teller/vault-transfers/${transferId}/transfer`, data || {}).then((r) => r.data),
    cancelVaultTransfer: (transferId: string, params?: { user_id?: string }) =>
        api.post<VaultTransfer>(`/teller/vault-transfers/${transferId}/cancel`, null, { params }).then((r) => r.data),
};
