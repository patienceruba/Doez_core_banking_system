import { api } from "./client";
import type {
    DepositProduct,
    FixedDeposit,
    FixedDepositBookingPayload,
    FixedDepositWithdrawPayload,
    FixedDepositRolloverPayload,
    FixedDepositInterestRecord,
    DepositWithdrawalRecord,
} from "./type";

export const SavingsAPI = {
    // --- Deposit Products Catalogue ---
    listProducts: async (params?: {
        institution_id?: string;
        product_type_code?: string;
        is_active?: boolean;
    }): Promise<DepositProduct[]> => {
        const res = await api.get<DepositProduct[]>("/savings/products", { params });
        return res.data;
    },

    getProduct: async (productId: string): Promise<DepositProduct> => {
        const res = await api.get<DepositProduct>(`/savings/products/${productId}`);
        return res.data;
    },

    createProduct: async (payload: Partial<DepositProduct>): Promise<DepositProduct> => {
        const res = await api.post<DepositProduct>("/savings/products", payload);
        return res.data;
    },

    updateProduct: async (productId: string, payload: Partial<DepositProduct>): Promise<DepositProduct> => {
        const res = await api.patch<DepositProduct>(`/savings/products/${productId}`, payload);
        return res.data;
    },

    // --- Fixed & Term Deposits ---
    listFixedDeposits: async (params?: {
        institution_id?: string;
        client_id?: string;
        status_code?: string;
        skip?: number;
        limit?: number;
    }): Promise<FixedDeposit[]> => {
        const res = await api.get<FixedDeposit[]>("/savings/fixed-deposits", { params });
        return res.data;
    },

    getFixedDeposit: async (fdId: string): Promise<FixedDeposit> => {
        const res = await api.get<FixedDeposit>(`/savings/fixed-deposits/${fdId}`);
        return res.data;
    },

    openFixedDeposit: async (payload: FixedDepositBookingPayload): Promise<FixedDeposit> => {
        const res = await api.post<FixedDeposit>("/savings/fixed-deposits", payload);
        return res.data;
    },

    accrueInterest: async (fdId: string, accrual_date?: string): Promise<FixedDepositInterestRecord> => {
        const res = await api.post<FixedDepositInterestRecord>(`/savings/fixed-deposits/${fdId}/accrue`, null, {
            params: { accrual_date },
        });
        return res.data;
    },

    withdrawOrLiquidate: async (fdId: string, payload: FixedDepositWithdrawPayload): Promise<DepositWithdrawalRecord> => {
        const res = await api.post<DepositWithdrawalRecord>(`/savings/fixed-deposits/${fdId}/withdraw`, payload);
        return res.data;
    },

    rollover: async (fdId: string, payload: FixedDepositRolloverPayload): Promise<FixedDeposit> => {
        const res = await api.post<FixedDeposit>(`/savings/fixed-deposits/${fdId}/rollover`, payload);
        return res.data;
    },
};

export const DepositsAPI = SavingsAPI; // Alias
