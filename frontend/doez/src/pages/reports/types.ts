import type { ColumnMeta, KPIItem, ChartData } from "../../api/reports";

export type CategoryFilter =
    | "ALL"
    | "ACCOUNTING"
    | "CUSTOMER"
    | "LENDING"
    | "OPERATIONS"
    | "COMPLIANCE"
    | "REGULATORY";

export interface CategoryMeta {
    label: string;
    icon: string;
    color: string;
    bgBadge: string;
    textBadge: string;
    borderBadge: string;
    accentGlow: string;
    description: string;
}

export const CATEGORIES_CONFIG: Record<string, CategoryMeta> = {
    ACCOUNTING: {
        label: "Financial & Accounting",
        icon: "📊",
        color: "indigo",
        bgBadge: "bg-indigo-500/15",
        textBadge: "text-indigo-400",
        borderBadge: "border-indigo-500/30",
        accentGlow: "from-indigo-500/20 to-blue-500/10",
        description: "General Ledger, Trial Balance, Balance Sheet, Income Statement (P&L), and Chart of Accounts structure.",
    },
    CUSTOMER: {
        label: "Customer CASA Accounts",
        icon: "💳",
        color: "teal",
        bgBadge: "bg-teal-500/15",
        textBadge: "text-teal-400",
        borderBadge: "border-teal-500/30",
        accentGlow: "from-teal-500/20 to-emerald-500/10",
        description: "Current, savings, term deposit accounts, high-value depositors, and dormancy monitoring.",
    },
    LENDING: {
        label: "Lending & Credit Risk",
        icon: "💸",
        color: "amber",
        bgBadge: "bg-amber-500/15",
        textBadge: "text-amber-400",
        borderBadge: "border-amber-500/30",
        accentGlow: "from-amber-500/20 to-orange-500/10",
        description: "Credit portfolio exposure, Portfolio At Risk (PAR 30-90+), NPL provisions, and collateral coverage.",
    },
    OPERATIONS: {
        label: "Teller & Branch Operations",
        icon: "🏧",
        color: "blue",
        bgBadge: "bg-blue-500/15",
        textBadge: "text-blue-400",
        borderBadge: "border-blue-500/30",
        accentGlow: "from-blue-500/20 to-cyan-500/10",
        description: "Cash counter till balances, head office vault cash flows, and foreign exchange currency register.",
    },
    COMPLIANCE: {
        label: "Compliance, KYC & Audit",
        icon: "🛡️",
        color: "purple",
        bgBadge: "bg-purple-500/15",
        textBadge: "text-purple-400",
        borderBadge: "border-purple-500/30",
        accentGlow: "from-purple-500/20 to-pink-500/10",
        description: "Customer KYC verification tiers, Anti-Money Laundering (AML) declarations, and security logs.",
    },
    REGULATORY: {
        label: "Prudential & Regulatory",
        icon: "🏛️",
        color: "rose",
        bgBadge: "bg-rose-500/15",
        textBadge: "text-rose-400",
        borderBadge: "border-rose-500/30",
        accentGlow: "from-rose-500/20 to-red-500/10",
        description: "Capital Adequacy Ratio (CAR), Statutory Liquidity (SLR / CRR), and central bank returns.",
    },
};

export type DatePreset = "ALL_TIME" | "TODAY" | "YESTERDAY" | "MTD" | "QTD" | "YTD" | "LAST_30_DAYS" | "CUSTOM";

export type SortDirection = "asc" | "desc" | null;

export type StudioTab = "TABLE" | "ANALYTICS" | "SPLIT" | "PRINT_PREVIEW";

export interface AccountingEquationSummary {
    isBalanceSheet: boolean;
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
    shareCapital: number;
    periodNetIncome: number;
    totalLiabilitiesAndEquity: number;
    variance: number;
    isBalanced: boolean;
}

export interface IncomeStatementSummary {
    isIncomeStatement: boolean;
    totalRevenue: number;
    totalExpense: number;
    netIncome: number;
    profitMarginPercent: number;
}

export interface TrialBalanceEquality {
    isTrialBalance: boolean;
    totalDebit: number;
    totalCredit: number;
    variance: number;
    isBalanced: boolean;
}

// Quick date helper
export const calculatePresetDates = (preset: DatePreset): { start: string; end: string } => {
    const today = new Date();
    const formatDate = (d: Date) => {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
    };

    switch (preset) {
        case "TODAY":
            return { start: formatDate(today), end: formatDate(today) };
        case "YESTERDAY": {
            const y = new Date(today);
            y.setDate(y.getDate() - 1);
            return { start: formatDate(y), end: formatDate(y) };
        }
        case "MTD": {
            const mStart = new Date(today.getFullYear(), today.getMonth(), 1);
            return { start: formatDate(mStart), end: formatDate(today) };
        }
        case "QTD": {
            const quarter = Math.floor(today.getMonth() / 3);
            const qStart = new Date(today.getFullYear(), quarter * 3, 1);
            return { start: formatDate(qStart), end: formatDate(today) };
        }
        case "YTD": {
            const yStart = new Date(today.getFullYear(), 0, 1);
            return { start: formatDate(yStart), end: formatDate(today) };
        }
        case "LAST_30_DAYS": {
            const past30 = new Date(today);
            past30.setDate(past30.getDate() - 30);
            return { start: formatDate(past30), end: formatDate(today) };
        }
        default:
            return { start: "", end: "" };
    }
};

