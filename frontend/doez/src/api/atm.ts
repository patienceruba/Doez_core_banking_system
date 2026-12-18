import { api } from "./client";

export interface AtmSummary {
    total_terminals: number;
    online_terminals: number;
    offline_or_maintenance: number;
    low_cash_terminals: number;
    total_cash_in_atms: string | number;
    total_cards: number;
    active_cards: number;
    blocked_cards: number;
    total_transactions: number;
    total_withdrawal_volume: string | number;
}

export interface AtmTerminal {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    terminal_code: string;
    terminal_name: string;
    location: string;
    currency: string;
    cash_gl_account_code: string;
    cash_balance: string | number;
    max_capacity: string | number;
    low_cash_threshold: string | number;
    status: "ONLINE" | "OFFLINE" | "MAINTENANCE" | "OUT_OF_CASH";
    last_heartbeat_at?: string | null;
}

export interface AtmCard {
    id: string;
    institution_id: string;
    account_id: string;
    account_number: string;
    card_number_masked: string;
    card_holder_name: string;
    card_type: string;
    daily_withdrawal_limit: string | number;
    fee_amount?: string | number;
    fee_waived?: boolean;
    status: "ACTIVE" | "BLOCKED" | "EXPIRED" | "CANCELLED";
    issued_at: string;
    expires_at?: string | null;
}

export interface AtmTransaction {
    id: string;
    institution_id: string;
    terminal_id: string;
    card_id?: string | null;
    account_id: string;
    transaction_type: "WITHDRAWAL" | "DEPOSIT" | "BALANCE_INQUIRY";
    amount: string | number;
    currency: string;
    fee_amount: string | number;
    status: "APPROVED" | "DECLINED";
    decline_reason?: string | null;
    reference_number: string;
    created_at: string;
}

export const AtmAPI = {
    getSummary: () => api.get<AtmSummary>("/atm/summary").then((r) => r.data),
    listTerminals: (status?: string) =>
        api.get<AtmTerminal[]>("/atm/terminals", { params: status ? { status } : undefined }).then((r) => r.data),
    createTerminal: (data: {
        terminal_code: string;
        terminal_name: string;
        location: string;
        currency?: string;
        initial_cash_balance?: number;
        max_capacity?: number;
        low_cash_threshold?: number;
    }) => api.post<AtmTerminal>("/atm/terminals", data).then((r) => r.data),
    updateTerminalStatus: (terminalId: string, status: AtmTerminal["status"]) =>
        api.patch<AtmTerminal>(`/atm/terminals/${terminalId}/status`, { status }).then((r) => r.data),
    replenishTerminal: (terminalId: string, data: { operation_type: "LOAD" | "UNLOAD"; amount: number; notes?: string }) =>
        api.post<AtmTerminal>(`/atm/terminals/${terminalId}/replenish`, data).then((r) => r.data),
    listCards: (params?: { account_id?: string; status?: string }) =>
        api.get<AtmCard[]>("/atm/cards", { params }).then((r) => r.data),
    issueCard: (data: { account_id: string; card_holder_name: string; card_type: "DEBIT" | "PREPAID"; daily_withdrawal_limit: number; waive_fee?: boolean }) =>
        api.post<AtmCard>("/atm/cards", data).then((r) => r.data),
    updateCardStatus: (cardId: string, status: AtmCard["status"]) =>
        api.patch<AtmCard>(`/atm/cards/${cardId}/status`, { status }).then((r) => r.data),
    listTransactions: (params?: { terminal_id?: string; account_id?: string }) =>
        api.get<AtmTransaction[]>("/atm/transactions", { params }).then((r) => r.data),
    processTransaction: (data: {
        terminal_id: string;
        card_id?: string;
        account_id?: string;
        transaction_type: "WITHDRAWAL" | "DEPOSIT" | "BALANCE_INQUIRY";
        amount: number;
    }) => api.post<AtmTransaction>("/atm/transactions", data).then((r) => r.data),
};
