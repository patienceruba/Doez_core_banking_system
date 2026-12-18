import { api } from "./client";

export interface AssetCategory {
    id: string;
    institution_id: string;
    code: string;
    name: string;
    description?: string | null;
    default_useful_life_months: number;
    depreciation_method: string;
    default_annual_depreciation_rate?: number | string | null;
    asset_gl_account_id?: string | null;
    accumulated_depreciation_gl_account_id?: string | null;
    depreciation_expense_gl_account_id?: string | null;
    gain_loss_gl_account_id?: string | null;
    is_active: boolean;
    created_at: string;
    updated_at: string;
    asset_gl_name?: string | null;
    asset_gl_code?: string | null;
    accumulated_depreciation_gl_name?: string | null;
    accumulated_depreciation_gl_code?: string | null;
    depreciation_expense_gl_name?: string | null;
    depreciation_expense_gl_code?: string | null;
}

export interface AssetCategoryCreatePayload {
    institution_id: string;
    code: string;
    name: string;
    description?: string;
    default_useful_life_months?: number;
    depreciation_method?: string;
    default_annual_depreciation_rate?: number;
    asset_gl_account_id?: string | null;
    accumulated_depreciation_gl_account_id?: string | null;
    depreciation_expense_gl_account_id?: string | null;
    gain_loss_gl_account_id?: string | null;
    is_active?: boolean;
}

export interface AssetCategoryUpdatePayload {
    name?: string;
    description?: string;
    default_useful_life_months?: number;
    depreciation_method?: string;
    default_annual_depreciation_rate?: number;
    asset_gl_account_id?: string | null;
    accumulated_depreciation_gl_account_id?: string | null;
    depreciation_expense_gl_account_id?: string | null;
    gain_loss_gl_account_id?: string | null;
    is_active?: boolean;
}

export interface Asset {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    branch_name?: string | null;
    category_id: string;
    category_name?: string | null;
    asset_number: string;
    name: string;
    description?: string | null;
    serial_number?: string | null;
    model?: string | null;
    location?: string | null;
    custodian_name?: string | null;

    acquisition_date: string;
    acquisition_cost: string | number;
    salvage_value: string | number;
    currency_code: string;

    useful_life_months: number;
    depreciation_method: string;
    annual_depreciation_rate?: string | number | null;

    status_code: "DRAFT" | "ACTIVE" | "FULLY_DEPRECIATED" | "DISPOSED" | "WRITTEN_OFF";
    accumulated_depreciation: string | number;
    current_book_value: string | number;
    last_depreciation_date?: string | null;

    disposal_date?: string | null;
    disposal_proceeds?: string | number | null;
    disposal_notes?: string | null;
    disposal_journal_entry_id?: string | null;

    asset_gl_account_id?: string | null;
    asset_gl_name?: string | null;
    accumulated_depreciation_gl_account_id?: string | null;
    accumulated_depreciation_gl_name?: string | null;
    depreciation_expense_gl_account_id?: string | null;
    depreciation_expense_gl_name?: string | null;

    created_at: string;
    updated_at: string;
}

export interface AssetCreatePayload {
    institution_id: string;
    branch_id?: string | null;
    category_id: string;
    asset_number?: string;
    name: string;
    description?: string;
    serial_number?: string;
    model?: string;
    location?: string;
    custodian_name?: string;
    acquisition_date: string;
    acquisition_cost: number;
    salvage_value?: number;
    currency_code?: string;
    useful_life_months?: number;
    depreciation_method?: string;
    annual_depreciation_rate?: number;
    status_code?: string;
    asset_gl_account_id?: string | null;
    accumulated_depreciation_gl_account_id?: string | null;
    depreciation_expense_gl_account_id?: string | null;
    gain_loss_gl_account_id?: string | null;
}

export interface AssetUpdatePayload {
    category_id?: string;
    branch_id?: string | null;
    name?: string;
    description?: string;
    serial_number?: string;
    model?: string;
    location?: string;
    custodian_name?: string;
    salvage_value?: number;
    useful_life_months?: number;
    status_code?: string;
    asset_gl_account_id?: string | null;
    accumulated_depreciation_gl_account_id?: string | null;
    depreciation_expense_gl_account_id?: string | null;
    gain_loss_gl_account_id?: string | null;
}

export interface AssetDisposePayload {
    disposal_date: string;
    disposal_proceeds: number;
    disposal_notes?: string;
    settlement_gl_account_id?: string | null;
}

export interface AssetDepreciationEntry {
    id: string;
    asset_id: string;
    period_date: string;
    period_name: string;
    beginning_book_value: string | number;
    depreciation_amount: string | number;
    accumulated_depreciation_after: string | number;
    ending_book_value: string | number;
    journal_entry_id?: string | null;
    is_posted: boolean;
    created_at: string;
}

export interface DepreciationScheduleForecastItem {
    month_index: number;
    period_date: string;
    period_name: string;
    beginning_book_value: string | number;
    depreciation_amount: string | number;
    accumulated_depreciation: string | number;
    ending_book_value: string | number;
    is_historical: boolean;
}

export interface AssetDetail extends Asset {
    depreciation_history: AssetDepreciationEntry[];
    depreciation_schedule: DepreciationScheduleForecastItem[];
}

export interface DepreciationRun {
    id: string;
    institution_id: string;
    run_date: string;
    period_name: string;
    period_date: string;
    assets_count: number;
    total_depreciation_amount: string | number;
    currency_code: string;
    journal_entry_id?: string | null;
    journal_entry_number?: string | null;
    status: string;
    notes?: string | null;
    created_at: string;
}

export interface DepreciationRunPayload {
    institution_id: string;
    period_date?: string;
    notes?: string;
}

export interface CategorySummary {
    category_id: string;
    category_name: string;
    category_code: string;
    count: number;
    total_cost: string | number;
    total_accumulated_depreciation: string | number;
    total_net_book_value: string | number;
}

export interface AssetsSummary {
    total_assets_count: number;
    active_assets_count: number;
    fully_depreciated_count: number;
    disposed_count: number;
    total_acquisition_cost: string | number;
    total_accumulated_depreciation: string | number;
    total_net_book_value: string | number;
    current_month_depreciation: string | number;
    currency_code: string;
    categories_summary: CategorySummary[];
}

export const AssetsAPI = {
    // Categories
    listCategories: async (institution_id: string, is_active?: boolean): Promise<AssetCategory[]> => {
        const res = await api.get<AssetCategory[]>("/assets/categories", {
            params: { institution_id, is_active },
        });
        return res.data;
    },

    createCategory: async (payload: AssetCategoryCreatePayload): Promise<AssetCategory> => {
        const res = await api.post<AssetCategory>("/assets/categories", payload);
        return res.data;
    },

    updateCategory: async (category_id: string, payload: AssetCategoryUpdatePayload): Promise<AssetCategory> => {
        const res = await api.patch<AssetCategory>(`/assets/categories/${category_id}`, payload);
        return res.data;
    },

    seedDefaultCategories: async (institution_id: string): Promise<AssetCategory[]> => {
        const res = await api.post<AssetCategory[]>("/assets/categories/seed-defaults", null, {
            params: { institution_id },
        });
        return res.data;
    },

    // Assets Register
    listAssets: async (params: {
        institution_id: string;
        category_id?: string;
        branch_id?: string;
        status_code?: string;
        search?: string;
    }): Promise<Asset[]> => {
        const res = await api.get<Asset[]>("/assets", { params });
        return res.data;
    },

    getAsset: async (asset_id: string): Promise<AssetDetail> => {
        const res = await api.get<AssetDetail>(`/assets/${asset_id}`);
        return res.data;
    },

    createAsset: async (payload: AssetCreatePayload): Promise<Asset> => {
        const res = await api.post<Asset>("/assets", payload);
        return res.data;
    },

    updateAsset: async (asset_id: string, payload: AssetUpdatePayload): Promise<Asset> => {
        const res = await api.patch<Asset>(`/assets/${asset_id}`, payload);
        return res.data;
    },

    disposeAsset: async (asset_id: string, payload: AssetDisposePayload): Promise<Asset> => {
        const res = await api.post<Asset>(`/assets/${asset_id}/dispose`, payload);
        return res.data;
    },

    getSummary: async (institution_id: string): Promise<AssetsSummary> => {
        const res = await api.get<AssetsSummary>("/assets/summary", {
            params: { institution_id },
        });
        return res.data;
    },

    // Depreciation Runs
    runDepreciation: async (payload: DepreciationRunPayload): Promise<DepreciationRun> => {
        const res = await api.post<DepreciationRun>("/assets/depreciation/run", payload);
        return res.data;
    },

    listDepreciationRuns: async (institution_id: string): Promise<DepreciationRun[]> => {
        const res = await api.get<DepreciationRun[]>("/assets/depreciation/runs", {
            params: { institution_id },
        });
        return res.data;
    },
};
