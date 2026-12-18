import { api } from "./client";

export interface PaymentChannel {
    id: string;
    code: string;
    name: string;
    channel_code: string;
    channel_domain: string;
    description?: string | null;
    is_instant: boolean;
    is_cross_border: boolean;
    requires_approval: boolean;
    settlement_days: number;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface PaymentProvider {
    id: string;
    institution_id?: string | null;
    code: string;
    name: string;
    provider_type_code: string;
    provider_type_domain: string;
    country_code?: string | null;
    swift_bic?: string | null;
    routing_number?: string | null;
    contact_email?: string | null;
    contact_phone?: string | null;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface ExternalPaymentAccount {
    id: string;
    client_id: string;
    provider_id: string;
    account_identifier: string;
    account_name?: string | null;
    currency_code?: string | null;
    is_default: boolean;
    is_verified: boolean;
    verified_at?: string | null;
    extra_metadata?: any;
    created_at: string;
    updated_at: string;
}

export interface PaymentFee {
    id?: string;
    fee_type_id: string;
    fee_code: string;
    fee_name: string;
    amount: number;
    currency_code: string;
    is_waived?: boolean;
}

export interface PaymentStatusHistory {
    id: string;
    payment_order_id: string;
    from_status_code?: string | null;
    to_status_code: string;
    changed_by?: string | null;
    reason?: string | null;
    changed_at: string;
}

export interface PaymentOrder {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    account_id: string;
    order_number: string;
    order_type_code: string;
    order_type_domain: string;
    payment_channel_id: string;
    beneficiary_name: string;
    beneficiary_account?: string | null;
    beneficiary_bank?: string | null;
    beneficiary_details?: any;
    external_payment_account_id?: string | null;
    amount: number;
    currency_code: string;
    fee_amount: number;
    total_amount?: number | null;
    status_code: "DRAFT" | "SUBMITTED" | "PENDING_APPROVAL" | "PROCESSING" | "COMPLETED" | "FAILED" | "CANCELLED";
    status_domain: string;
    scheduled_for?: string | null;
    submitted_at?: string | null;
    completed_at?: string | null;
    failed_at?: string | null;
    failure_reason?: string | null;
    external_reference?: string | null;
    provider_reference?: string | null;
    created_by?: string | null;
    created_at: string;
    updated_at: string;
    fees?: PaymentFee[];
    status_history?: PaymentStatusHistory[];
}

export interface PaymentOrderCreatePayload {
    institution_id: string;
    branch_id?: string | null;
    account_id: string;
    order_type_code: string;
    payment_channel_id: string;
    beneficiary_name: string;
    beneficiary_account?: string | null;
    beneficiary_bank?: string | null;
    beneficiary_details?: any;
    external_payment_account_id?: string | null;
    amount: number;
    currency_code: string;
    scheduled_for?: string | null;
    external_reference?: string | null;
    created_by?: string | null;
    fees?: {
        fee_type_id: string;
        fee_code: string;
        fee_name: string;
        amount: number;
        currency_code: string;
    }[];
}

export interface TransferRecord {
    id: string;
    institution_id: string;
    from_account_id: string;
    to_account_id?: string | null;
    amount: number;
    fee_amount?: number | null;
    currency_code: string;
    transfer_type_code: "INTERNAL" | "EXTERNAL" | "THIRD_PARTY";
    status_code: string;
    transaction_id?: string | null;
    counterparty_transaction_id?: string | null;
    scheduled_for?: string | null;
    completed_at?: string | null;
    external_reference?: string | null;
    created_by?: string | null;
    approved_by?: string | null;
    created_at: string;
}

export interface TransferCreatePayload {
    institution_id: string;
    from_account_id: string;
    to_account_id?: string | null;
    amount: number;
    fee_amount?: number | null;
    currency_code: string;
    transfer_type_code: "INTERNAL" | "EXTERNAL";
    auto_execute?: boolean;
    scheduled_for?: string | null;
    external_reference?: string | null;
    created_by?: string | null;
    internal_details?: {
        same_institution: boolean;
        same_branch: boolean;
        notes?: string;
    };
    external_details?: {
        external_payment_account_id?: string;
        provider_id?: string;
        beneficiary_name?: string;
        beneficiary_reference?: string;
        provider_reference?: string;
        batch_reference?: string;
    };
}

export interface StandingOrder {
    id: string;
    institution_id: string;
    from_account_id: string;
    to_account_id: string;
    amount: number;
    currency_code: string;
    frequency_code: "WEEKLY" | "MONTHLY";
    schedule_day: number;
    start_date: string;
    end_date?: string | null;
    next_execution_date: string;
    status_code: string;
    failure_reason?: string | null;
    last_executed_at?: string | null;
    execution_count: number;
    external_reference?: string | null;
    notes?: string | null;
    created_by?: string | null;
    approved_by?: string | null;
    created_at: string;
    updated_at: string;
}

export interface StandingOrderExecution {
    id: string;
    standing_order_id: string;
    scheduled_date: string;
    status_code: string;
    transfer_id?: string | null;
    debit_transaction_id?: string | null;
    credit_transaction_id?: string | null;
    fee_amount: number;
    failure_reason?: string | null;
    attempted_at: string;
    completed_at?: string | null;
}

export interface StandingOrderCreatePayload {
    institution_id: string;
    from_account_id: string;
    to_account_id: string;
    amount: number;
    currency_code: string;
    frequency_code: "WEEKLY" | "MONTHLY";
    schedule_day: number;
    start_date: string;
    end_date?: string;
    external_reference?: string;
    notes?: string;
}

export const PaymentsAPI = {
    // Channels
    getChannels: async (isActive?: boolean): Promise<PaymentChannel[]> => {
        const res = await api.get<PaymentChannel[]>("/payments/channels", {
            params: isActive !== undefined ? { is_active: isActive } : undefined,
        });
        return res.data;
    },

    createChannel: async (data: Partial<PaymentChannel>): Promise<PaymentChannel> => {
        const res = await api.post<PaymentChannel>("/payments/channels", data);
        return res.data;
    },

    updateChannel: async (id: string, data: Partial<PaymentChannel>): Promise<PaymentChannel> => {
        const res = await api.patch<PaymentChannel>(`/payments/channels/${id}`, data);
        return res.data;
    },

    // Providers
    getProviders: async (params?: { institution_id?: string; provider_type_code?: string; is_active?: boolean }): Promise<PaymentProvider[]> => {
        const res = await api.get<PaymentProvider[]>("/payments/providers", { params });
        return res.data;
    },

    createProvider: async (data: Partial<PaymentProvider>): Promise<PaymentProvider> => {
        const res = await api.post<PaymentProvider>("/payments/providers", data);
        return res.data;
    },

    // External Accounts
    getExternalAccounts: async (clientId?: string): Promise<ExternalPaymentAccount[]> => {
        const res = await api.get<ExternalPaymentAccount[]>("/payments/external-accounts", {
            params: clientId ? { client_id: clientId } : undefined,
        });
        return res.data;
    },

    createExternalAccount: async (data: Partial<ExternalPaymentAccount>): Promise<ExternalPaymentAccount> => {
        const res = await api.post<ExternalPaymentAccount>("/payments/external-accounts", data);
        return res.data;
    },

    verifyExternalAccount: async (id: string): Promise<ExternalPaymentAccount> => {
        const res = await api.post<ExternalPaymentAccount>(`/payments/external-accounts/${id}/verify`);
        return res.data;
    },

    // Payment Orders
    listOrders: async (params?: {
        account_id?: string;
        institution_id?: string;
        status_code?: string;
        skip?: number;
        limit?: number;
    }): Promise<PaymentOrder[]> => {
        const res = await api.get<PaymentOrder[]>("/payments/orders", { params });
        return res.data;
    },

    getOrder: async (id: string): Promise<PaymentOrder> => {
        const res = await api.get<PaymentOrder>(`/payments/orders/${id}`);
        return res.data;
    },

    createOrder: async (data: PaymentOrderCreatePayload): Promise<PaymentOrder> => {
        const res = await api.post<PaymentOrder>("/payments/orders", data);
        return res.data;
    },

    submitOrder: async (id: string): Promise<PaymentOrder> => {
        const res = await api.post<PaymentOrder>(`/payments/orders/${id}/submit`);
        return res.data;
    },

    completeOrder: async (id: string, providerReference?: string): Promise<PaymentOrder> => {
        const res = await api.post<PaymentOrder>(
            `/payments/orders/${id}/complete`,
            { provider_reference: providerReference || "CBS-COMPLETED" }
        );
        return res.data;
    },

    failOrder: async (id: string, reason: string): Promise<PaymentOrder> => {
        const res = await api.post<PaymentOrder>(`/payments/orders/${id}/fail`, { reason });
        return res.data;
    },

    // Transfers
    listTransfers: async (params?: {
        institution_id?: string;
        from_account_id?: string;
        to_account_id?: string;
        status_code?: string;
        skip?: number;
        limit?: number;
    }): Promise<TransferRecord[]> => {
        const res = await api.get<TransferRecord[]>("/payments/transfers", { params });
        return res.data;
    },

    createTransfer: async (data: TransferCreatePayload): Promise<TransferRecord> => {
        const res = await api.post<TransferRecord>("/payments/transfers", data);
        return res.data;
    },

    approveTransfer: async (id: string): Promise<TransferRecord> => {
        const res = await api.post<TransferRecord>(`/payments/transfers/${id}/approve`);
        return res.data;
    },

    rejectTransfer: async (id: string, reason: string): Promise<TransferRecord> => {
        const res = await api.post<TransferRecord>(`/payments/transfers/${id}/reject`, { reason });
        return res.data;
    },

    listStandingOrders: async (params?: {
        institution_id?: string;
        status_code?: string;
        skip?: number;
        limit?: number;
    }): Promise<StandingOrder[]> => {
        const res = await api.get<StandingOrder[]>("/payments/standing-orders", { params });
        return res.data;
    },

    createStandingOrder: async (data: StandingOrderCreatePayload): Promise<StandingOrder> => {
        const res = await api.post<StandingOrder>("/payments/standing-orders", data);
        return res.data;
    },

    approveStandingOrder: async (id: string): Promise<StandingOrder> => {
        const res = await api.post<StandingOrder>(`/payments/standing-orders/${id}/approve`);
        return res.data;
    },

    rejectStandingOrder: async (id: string, reason: string): Promise<StandingOrder> => {
        const res = await api.post<StandingOrder>(`/payments/standing-orders/${id}/reject`, { reason });
        return res.data;
    },

    updateStandingOrderStatus: async (
        id: string,
        action: "pause" | "resume" | "cancel"
    ): Promise<StandingOrder> => {
        const res = await api.post<StandingOrder>(`/payments/standing-orders/${id}/${action}`);
        return res.data;
    },

    listStandingOrderExecutions: async (id: string): Promise<StandingOrderExecution[]> => {
        const res = await api.get<StandingOrderExecution[]>(`/payments/standing-orders/${id}/executions`);
        return res.data;
    },
};
