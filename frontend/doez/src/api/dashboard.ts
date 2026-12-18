import { api } from "./client";

export interface StatCard {
    label: string;
    value: string;
    raw_value: number;
    delta: string;
    delta_type: "up" | "down" | "good" | "bad";
    note?: string | null;
    sparkline: number[];
}

export interface ChartTrendData {
    period: string;
    labels: string[];
    credits: number[];
    debits: number[];
    total_volume: number;
    total_volume_formatted: string;
    peak_formatted: string;
    svg_current_path: string;
    svg_prev_path: string;
    svg_area_path: string;
    peak_cx: number;
    peak_cy: number;
}

export interface LoanProductBreakdown {
    name: string;
    amount: number;
    amount_formatted: string;
    count: number;
    percentage: number;
    color: string;
    dash_array: string;
    dash_offset: string;
}

export interface LoanPortfolioSummary {
    total_portfolio: number;
    total_portfolio_formatted: string;
    currency_code: string;
    products: LoanProductBreakdown[];
}

export interface RecentTransactionItem {
    ref: string;
    name: string;
    initials: string;
    type: string;
    amount: string;
    inOut: "in" | "out";
    channel: string;
    status: string;
    tagClass: string;
    category: "all" | "pending" | "flagged";
    posted_at?: string | null;
}

export interface PendingApprovalItem {
    id: string;
    title: string;
    subtitle: string;
    amount: string;
    priority: "High" | "Medium" | "Low";
    route: string;
}

export interface RiskAlertItem {
    title: string;
    subtitle: string;
    severity: "High" | "Med" | "Low";
    severity_class: "bad" | "warn";
    route: string;
}

export interface BranchCashPosition {
    branch_name: string;
    vault_name: string;
    balance: number;
    balance_formatted: string;
    percentage: number;
    color_gradient: string;
}

export interface DashboardOverviewResponse {
    institution_id?: string | null;
    institution_name: string;
    currency_code: string;
    greeting: string;
    user_display_name: string;
    branch_name: string;
    business_date?: string | null;
    is_eod_overdue: boolean;
    eod_label: string;
    stats: {
        deposits: StatCard;
        loans: StatCard;
        accounts: StatCard;
        npl: StatCard;
    };
    trend_chart: ChartTrendData;
    loan_portfolio: LoanPortfolioSummary;
    recent_transactions: RecentTransactionItem[];
    total_transactions_count: number;
    pending_approvals: PendingApprovalItem[];
    total_pending_count: number;
    risk_alerts: RiskAlertItem[];
    total_alerts_count: number;
    branch_positions: BranchCashPosition[];
    timestamp: string;
}

export const DashboardAPI = {
    getOverview: async (params?: { institution_id?: string | null; period?: "12M" | "6M" | "30D" }): Promise<DashboardOverviewResponse> => {
        const res = await api.get<DashboardOverviewResponse>("/dashboard/overview", { params });
        return res.data;
    },
};
