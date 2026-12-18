import { api } from './client';

export interface FeeTier {
  id?: string;
  tier_order: number;
  min_amount: number;
  max_amount: number | null;
  fee_amount: number;
  percentage_rate: number;
}

export interface FeeDefinition {
  id: string;
  institution_id: string;
  code: string;
  name: string;
  description: string | null;
  category_code: string;
  fee_type_code: 'FLAT' | 'PERCENTAGE' | 'TIERED_FLAT' | 'TIERED_PERCENTAGE' | 'HYBRID';
  currency_code: string;
  flat_amount: number;
  percentage_rate: number;
  min_fee: number | null;
  max_fee: number | null;
  is_taxable: boolean;
  tax_percentage: number;
  income_gl_account_id: string | null;
  tax_gl_account_id: string | null;
  income_gl_name?: string | null;
  income_gl_code?: string | null;
  is_active: boolean;
  effective_from: string;
  effective_to: string | null;
  created_at: string;
  updated_at: string;
  tiers: FeeTier[];
}

export interface FeeCalculationRequest {
  fee_definition_code?: string;
  fee_definition_id?: string;
  category_code?: string;
  amount: number;
  currency_code: string;
}

export interface FeeCalculationResponse {
  base_fee: number;
  tax_amount: number;
  total_fee: number;
  calculation_breakdown: string;
  currency_code: string;
  fee_definition_id: string | null;
  fee_definition_code: string | null;
}

export interface FeeCorrection {
  id: string;
  institution_id: string;
  branch_id: string | null;
  correction_number: string;
  account_id: string;
  account_number: string | null;
  client_name: string | null;
  transaction_id: string | null;
  transaction_reference: string | null;
  fee_definition_id: string | null;
  fee_definition_name: string | null;
  correction_type_code: string;
  original_fee_amount: number;
  corrected_fee_amount: number;
  adjustment_amount: number;
  currency_code: string;
  reason_code: string;
  reason_narrative: string;
  status_code: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'POSTED' | 'CANCELLED';
  maker_user_id: string;
  maker_name: string | null;
  checker_user_id: string | null;
  checker_name: string | null;
  checker_notes: string | null;
  posted_transaction_id: string | null;
  posted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeeStats {
  total_fee_definitions: number;
  active_fee_definitions: number;
  pending_corrections: number;
  total_refunded_amount: number;
  currency_code: string;
  monthly_maintenance_charged_count?: number;
  monthly_maintenance_total_collected?: number;
  waiting_maintenance_fees_count?: number;
  waiting_maintenance_fees_total?: number;
}

export interface MonthlyMaintenanceFeeItem {
  account_id: string;
  account_number: string;
  account_type_code: string;
  client_name: string | null;
  billing_month: string;
  days_past?: number | null;
  base_fee: number;
  tax_amount: number;
  total_fee: number;
  currency_code: string;
  status: 'CHARGED' | 'ALREADY_CHARGED' | 'ADDED_TO_WAITING_FEE' | 'DEDUCTED_FROM_WAITING' | 'SKIPPED_INSUFFICIENT_FUNDS';
  transaction_id: string | null;
  reference: string | null;
  narrative: string | null;
  charged_at: string | null;
}

export interface MonthlyMaintenanceFeeChargeResponse {
  billing_months_processed: string[];
  accounts_evaluated: number;
  accounts_charged: number;
  already_charged_count: number;
  skipped_insufficient_funds: number;
  added_to_waiting_count?: number;
  total_fee_collected: number;
  total_tax_collected: number;
  currency_code: string;
  items: MonthlyMaintenanceFeeItem[];
}

export interface WaitingFee {
  id: string;
  institution_id: string;
  branch_id: string | null;
  account_id: string;
  account_number: string | null;
  account_type_code: string | null;
  client_name: string | null;
  current_balance: number;
  fee_definition_id: string | null;
  fee_code: string;
  fee_name: string;
  billing_period: string;
  cycle_number: number;
  due_date: string;
  days_past_when_assessed: number;
  base_fee: number;
  tax_amount: number;
  total_fee: number;
  currency_code: string;
  status_code: 'WAITING' | 'DEDUCTED' | 'WAIVED' | 'CANCELLED';
  reference: string;
  deducted_transaction_id: string | null;
  deducted_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export const feesApi = {
  getStats: async (): Promise<FeeStats> => {
    const res = await api.get('/fees/stats');
    return res.data;
  },

  getDefinitions: async (params?: { category_code?: string; currency_code?: string; is_active?: boolean }): Promise<FeeDefinition[]> => {
    const res = await api.get('/fees/definitions', { params });
    return res.data;
  },

  getDefinition: async (id: string): Promise<FeeDefinition> => {
    const res = await api.get(`/fees/definitions/${id}`);
    return res.data;
  },

  createDefinition: async (data: Partial<FeeDefinition>): Promise<FeeDefinition> => {
    const res = await api.post('/fees/definitions', data);
    return res.data;
  },

  updateDefinition: async (id: string, data: Partial<FeeDefinition>): Promise<FeeDefinition> => {
    const res = await api.put(`/fees/definitions/${id}`, data);
    return res.data;
  },

  calculate: async (payload: FeeCalculationRequest): Promise<FeeCalculationResponse> => {
    const res = await api.post('/fees/calculate', payload);
    return res.data;
  },

  seedDefaults: async (): Promise<{ message: string }> => {
    const res = await api.post('/fees/seed-defaults');
    return res.data;
  },

  getCorrections: async (params?: { status_code?: string; account_id?: string }): Promise<FeeCorrection[]> => {
    const res = await api.get('/fees/corrections', { params });
    return res.data;
  },

  createCorrection: async (data: {
    account_id: string;
    transaction_id?: string;
    fee_definition_id?: string;
    correction_type_code: string;
    original_fee_amount: number;
    corrected_fee_amount: number;
    currency_code: string;
    reason_code: string;
    reason_narrative: string;
  }): Promise<FeeCorrection> => {
    const res = await api.post('/fees/corrections', data);
    return res.data;
  },

  decideCorrection: async (id: string, data: { decision: 'APPROVE' | 'REJECT'; checker_notes?: string }): Promise<FeeCorrection> => {
    const res = await api.post(`/fees/corrections/${id}/decision`, data);
    return res.data;
  },

  chargeMonthlyMaintenance: async (data?: {
    billing_month?: string;
    include_current_month?: boolean;
    include_savings?: boolean;
    account_id?: string;
  }): Promise<MonthlyMaintenanceFeeChargeResponse> => {
    const res = await api.post('/fees/charge-monthly-maintenance', data || {});
    return res.data;
  },

  getMonthlyMaintenanceHistory: async (params?: { billing_month?: string; limit?: number }): Promise<MonthlyMaintenanceFeeItem[]> => {
    const res = await api.get('/fees/monthly-maintenance-history', { params });
    return res.data;
  },

  getWaitingFees: async (params?: { status_code?: string; account_id?: string; limit?: number }): Promise<WaitingFee[]> => {
    const res = await api.get('/fees/waiting-fees', { params });
    return res.data;
  },

  collectWaitingFees: async (accountId: string): Promise<MonthlyMaintenanceFeeItem[]> => {
    const res = await api.post(`/fees/waiting-fees/${accountId}/collect`);
    return res.data;
  }
};
