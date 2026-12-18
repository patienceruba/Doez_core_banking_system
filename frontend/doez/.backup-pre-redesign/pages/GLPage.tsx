import React, { useState, useMemo } from "react";
import { useSearchParams, useLocation } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { GLAPI } from "../api/gl";
import { InstitutionAPI } from "../api/institution";
import { CurrencyAPI } from "../api/currencies";
import { ReportsAPI, type ReportDataResponse } from "../api/reports";
import { formatErrorMessage } from "../api/client";
import { useAuth, useBalancePrivacy } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { FinancialGLBanner } from "../components/FinancialGLBanner";
import { downloadBrandedCSV } from "../utils/csvExport";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import {
    GL_ACCOUNT_CATEGORY_OPTIONS,
    GL_ACCOUNT_TYPE_OPTIONS,
    GL_USAGE_TYPE_OPTIONS,
    DR_CR_OPTIONS,
    ACCOUNTING_PERIOD_STATUS_OPTIONS,
    JOURNAL_ENTRY_STATUS_OPTIONS,
    getGLCategoryLabel,
    getGLAccountTypeLabel,
    getNormalBalanceLabel,
    getPeriodStatusLabel,
    getJournalEntryStatusLabel,
    getGLUsageLabel,
} from "../constants/cbsLookups";
import type {
    ChartOfAccount,
    ChartOfAccountCreatePayload,
    AccountingPeriod,
    AccountingPeriodCreatePayload,
    JournalEntry,
    JournalEntryLineCreatePayload,
} from "../api/type";

export const GLPage: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();
    const qc = useQueryClient();
    const { user } = useAuth();
    const { formatBalance, isMasked } = useBalancePrivacy();
    const {
        hasPermission,
        isAdmin,
        canCreateGLAccount,
        canUpdateGLAccount,
        canDeleteGLAccount,
        canCreateJournalEntry,
        canPostJournalEntry,
        canReverseJournalEntry,
        canReconcileGL,
        canManageFiscalPeriods,
        canSeedCOA,
    } = usePermissions();

    const canCreateAccount = Boolean(
        isAdmin ||
        canCreateGLAccount ||
        hasPermission("ACCOUNTING_CHARTOFACCOUNT_CREATE") ||
        hasPermission("ACCOUNTING_GLACCOUNT_CREATE") ||
        hasPermission("GL_ACCOUNT_CREATE")
    );
    const canEditAccount = Boolean(
        isAdmin ||
        canUpdateGLAccount ||
        hasPermission("ACCOUNTING_CHARTOFACCOUNT_UPDATE") ||
        hasPermission("ACCOUNTING_GLACCOUNT_UPDATE") ||
        hasPermission("GL_ACCOUNT_UPDATE")
    );
    const canCreateJE = Boolean(
        isAdmin ||
        canCreateJournalEntry ||
        hasPermission("ACCOUNTING_JOURNALENTRY_CREATE") ||
        hasPermission("GL_JOURNALENTRY_CREATE")
    );
    const canPostJE = Boolean(
        isAdmin ||
        canPostJournalEntry ||
        hasPermission("ACCOUNTING_JOURNALENTRY_POST") ||
        hasPermission("ACCOUNTING_JOURNALENTRY_APPROVE") ||
        hasPermission("GL_JOURNALENTRY_POST") ||
        hasPermission("GL_JOURNALENTRY_APPROVE")
    );
    const canReverseJE = Boolean(
        isAdmin ||
        canReverseJournalEntry ||
        hasPermission("ACCOUNTING_JOURNALENTRY_REVERSE") ||
        hasPermission("GL_JOURNALENTRY_REVERSE")
    );
    const canReconcile = Boolean(
        isAdmin ||
        canReconcileGL ||
        hasPermission("ACCOUNTING_GENERALLEDGER_RECONCILE") ||
        hasPermission("GL_RECONCILE_ALL")
    );
    const canManagePeriods = Boolean(
        isAdmin ||
        canManageFiscalPeriods ||
        hasPermission("ACCOUNTING_ACCOUNTINGPERIOD_OPEN") ||
        hasPermission("ACCOUNTING_ACCOUNTINGPERIOD_CLOSE") ||
        hasPermission("GL_PERIOD_OPEN") ||
        hasPermission("GL_PERIOD_CLOSE")
    );
    const canSeedStandardCOA = Boolean(
        isAdmin ||
        canSeedCOA ||
        hasPermission("ACCOUNTING_CHARTOFACCOUNT_SEED") ||
        hasPermission("GL_COA_SEED")
    );

    const tabParam = searchParams.get("tab") as any;
    const [activeTab, setActiveTab] = useState<"income" | "balance_sheet" | "trial" | "coa" | "journal" | "ledger" | "periods">(
        () => {
            if (tabParam && ["income", "balance_sheet", "trial", "coa", "journal", "ledger", "periods"].includes(tabParam)) {
                return tabParam;
            }
            if (location.pathname.includes("balance-sheet")) return "balance_sheet";
            if (location.pathname.includes("income-statement")) return "income";
            return "income";
        }
    );

    React.useEffect(() => {
        if (tabParam && ["income", "balance_sheet", "trial", "coa", "journal", "ledger", "periods"].includes(tabParam)) {
            setActiveTab(tabParam);
        } else if (location.pathname.includes("balance-sheet")) {
            setActiveTab("balance_sheet");
        } else if (location.pathname.includes("income-statement")) {
            setActiveTab("income");
        }
    }, [tabParam, location.pathname]);

    const handleTabChange = (newTab: "income" | "balance_sheet" | "trial" | "coa" | "journal" | "ledger" | "periods") => {
        setActiveTab(newTab);
        setSearchParams({ tab: newTab });
    };

    // Fetch institutions
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );

    React.useEffect(() => {
        if (!selectedInstId && institutions.length > 0) {
            setSelectedInstId(institutions[0].id);
        }
    }, [institutions, selectedInstId]);

    // Fetch currencies
    const { data: currencies = [] } = useQuery({
        queryKey: ["currencies"],
        queryFn: CurrencyAPI.list,
    });

    // Fetch GL Summary KPIs
    const { data: glSummary, isLoading: summaryLoading } = useQuery({
        queryKey: ["gl-summary", selectedInstId],
        queryFn: () => GLAPI.getSummary(selectedInstId),
        enabled: !!selectedInstId,
    });

    // Fetch Chart of Accounts
    const { data: accounts = [], isLoading: accountsLoading } = useQuery({
        queryKey: ["gl-accounts", selectedInstId],
        queryFn: () => GLAPI.listAccounts({ institution_id: selectedInstId }),
        enabled: !!selectedInstId,
    });

    // Fetch Accounting Periods
    const { data: periods = [], isLoading: periodsLoading } = useQuery({
        queryKey: ["gl-periods", selectedInstId],
        queryFn: () => GLAPI.listPeriods(selectedInstId),
        enabled: !!selectedInstId,
    });

    // Fetch Journal Entries
    const [jeStatusFilter, setJeStatusFilter] = useState<string>("");
    const { data: journalEntries = [], isLoading: jeLoading } = useQuery({
        queryKey: ["gl-journal-entries", selectedInstId, jeStatusFilter],
        queryFn: () => GLAPI.listJournalEntries({
            institution_id: selectedInstId,
            status_code: jeStatusFilter || undefined,
        }),
        enabled: !!selectedInstId,
    });

    // ============================================================
    // INCOME STATEMENT (P&L) & BALANCE SHEET STATE & QUERIES
    // ============================================================
    const [pnlStartDate, setPnlStartDate] = useState<string>(
        () => new Date(new Date().getFullYear(), 0, 1).toISOString().split("T")[0]
    );
    const [pnlEndDate, setPnlEndDate] = useState<string>(
        () => new Date().toISOString().split("T")[0]
    );
    const [pnlSearch, setPnlSearch] = useState<string>("");

    const {
        data: pnlReport,
        isLoading: pnlLoading,
        refetch: refetchPnl,
        isFetching: pnlFetching,
    } = useQuery({
        queryKey: ["gl-pnl-report", selectedInstId, pnlStartDate, pnlEndDate],
        queryFn: () =>
            ReportsAPI.executeReport("REP_INCOME_STATEMENT", {
                institution_id: selectedInstId,
                parameters: { start_date: pnlStartDate, end_date: pnlEndDate },
            }),
        enabled: !!selectedInstId && activeTab === "income",
    });

    const [bsAsOfDate, setBsAsOfDate] = useState<string>(
        () => new Date().toISOString().split("T")[0]
    );
    const [bsSearch, setBsSearch] = useState<string>("");

    const {
        data: bsReport,
        isLoading: bsLoading,
        refetch: refetchBs,
        isFetching: bsFetching,
    } = useQuery({
        queryKey: ["gl-bs-report", selectedInstId, bsAsOfDate],
        queryFn: () =>
            ReportsAPI.executeReport("REP_BALANCE_SHEET", {
                institution_id: selectedInstId,
                parameters: { period_date: bsAsOfDate },
            }),
        enabled: !!selectedInstId && activeTab === "balance_sheet",
    });

    const setPnlPreset = (preset: "today" | "this_month" | "this_quarter" | "ytd" | "all_time") => {
        const today = new Date();
        const y = today.getFullYear();
        const m = today.getMonth();
        const todayStr = today.toISOString().split("T")[0];

        if (preset === "today") {
            setPnlStartDate(todayStr);
            setPnlEndDate(todayStr);
        } else if (preset === "this_month") {
            const startOfMonth = new Date(y, m, 1).toISOString().split("T")[0];
            setPnlStartDate(startOfMonth);
            setPnlEndDate(todayStr);
        } else if (preset === "this_quarter") {
            const qStartMonth = Math.floor(m / 3) * 3;
            const startOfQ = new Date(y, qStartMonth, 1).toISOString().split("T")[0];
            setPnlStartDate(startOfQ);
            setPnlEndDate(todayStr);
        } else if (preset === "ytd") {
            const startOfYear = new Date(y, 0, 1).toISOString().split("T")[0];
            setPnlStartDate(startOfYear);
            setPnlEndDate(todayStr);
        } else if (preset === "all_time") {
            setPnlStartDate("2020-01-01");
            setPnlEndDate(todayStr);
        }
    };

    const downloadCSV = (rows: Array<Record<string, any>>, filename: string) => {
        if (!rows || rows.length === 0) return;
        const keys = Object.keys(rows[0]);
        const headers = keys.map((k) => k.replace(/_/g, " ").toUpperCase());
        const dataRows = rows.map((row) => keys.map((k) => row[k]));

        const currentInst = institutions.find((i: any) => i.id === selectedInstId);
        const isPnL = filename.toLowerCase().includes("pnl") || filename.toLowerCase().includes("income");
        const reportTitle = isPnL
            ? "Statement of Comprehensive Income (Profit & Loss)"
            : "Statement of Financial Position (Balance Sheet)";
        const periodStr = isPnL ? `${pnlStartDate} to ${pnlEndDate}` : `As of ${bsAsOfDate}`;

        downloadBrandedCSV({
            filename: `${filename}_${new Date().toISOString().split("T")[0]}`,
            headers,
            rows: dataRows,
            meta: {
                institutionName: currentInst?.name || user?.institution_name,
                institutionCode: currentInst?.code || user?.institution_code,
                institutionLogo: currentInst?.logo_url || user?.institution_logo,
                reportTitle,
                reportCode: isPnL ? "REP_INCOME_STATEMENT" : "REP_BALANCE_SHEET",
                period: periodStr,
                generatedBy: user?.employee_name || user?.username,
                department: user?.department_name || "Financial Control & Accounting",
            },
        });
    };

    // Fetch Trial Balance
    const [trialBalanceDate, setTrialBalanceDate] = useState<string>(
        new Date().toISOString().split("T")[0]
    );
    const [tbCategoryFilter, setTbCategoryFilter] = useState<string>("ALL");
    const [tbSearchQuery, setTbSearchQuery] = useState<string>("");
    const [tbHideZeroBalances, setTbHideZeroBalances] = useState<boolean>(false);
    const [tbViewMode, setTbViewMode] = useState<"grouped" | "flat">("grouped");

    const {
        data: trialBalance,
        isLoading: tbLoading,
        isFetching: tbFetching,
        refetch: refetchTb,
    } = useQuery({
        queryKey: ["gl-trial-balance", selectedInstId, trialBalanceDate],
        queryFn: () => GLAPI.getTrialBalance(selectedInstId, trialBalanceDate),
        enabled: !!selectedInstId && activeTab === "trial",
    });

    const handleSetTbPreset = (preset: "today" | "yesterday" | "this_month" | "last_month" | "ytd") => {
        const now = new Date();
        if (preset === "today") {
            setTrialBalanceDate(now.toISOString().split("T")[0]);
        } else if (preset === "yesterday") {
            const y = new Date(now);
            y.setDate(y.getDate() - 1);
            setTrialBalanceDate(y.toISOString().split("T")[0]);
        } else if (preset === "this_month") {
            const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
            setTrialBalanceDate(end.toISOString().split("T")[0]);
        } else if (preset === "last_month") {
            const end = new Date(now.getFullYear(), now.getMonth(), 0);
            setTrialBalanceDate(end.toISOString().split("T")[0]);
        } else if (preset === "ytd") {
            setTrialBalanceDate(now.toISOString().split("T")[0]);
        }
    };

    const downloadTrialBalanceCSV = () => {
        if (!trialBalance || !trialBalance.items?.length) return;
        const headers = ["Account Code", "Account Name", "Category", "Normal Balance", "Debit (DR)", "Credit (CR)", "Net Balance"];
        const rows = trialBalance.items.map((it) => [
            it.code,
            it.name || "",
            it.category || "",
            it.normal_balance || "",
            Number(it.debit_balance || 0).toFixed(2),
            Number(it.credit_balance || 0).toFixed(2),
            Number(it.net_balance || 0).toFixed(2),
        ]);

        const currentInst = institutions.find((i: any) => i.id === selectedInstId);
        const totalDr = Number(trialBalance.total_debit || 0).toFixed(2);
        const totalCr = Number(trialBalance.total_credit || 0).toFixed(2);
        const netVar = (Number(trialBalance.total_debit || 0) - Number(trialBalance.total_credit || 0)).toFixed(2);

        downloadBrandedCSV({
            filename: `Trial_Balance_${currentInst?.code || selectedInstId}_${trialBalanceDate}`,
            headers,
            rows,
            meta: {
                institutionName: currentInst?.name || user?.institution_name,
                institutionCode: currentInst?.code || user?.institution_code,
                institutionLogo: currentInst?.logo_url || user?.institution_logo,
                reportTitle: "General Ledger Trial Balance Report",
                reportCode: "GL_TRIAL_BALANCE",
                period: `As of ${trialBalanceDate}`,
                generatedBy: user?.employee_name || user?.username,
                department: user?.department_name || "Financial Control & Accounting",
                extraMeta: {
                    "Total Debits": totalDr,
                    "Total Credits": totalCr,
                    "Net Variance": netVar,
                    "Balanced Status": Math.abs(Number(netVar)) < 0.01 ? "BALANCED" : "OUT OF BALANCE",
                },
            },
            footerRows: [
                ["TOTALS", "Grand Total", "", "", totalDr, totalCr, netVar],
            ],
        });
    };

    const tbStats = useMemo(() => {
        if (!trialBalance || !trialBalance.items) return null;
        const items = trialBalance.items;
        const totalDr = Number(trialBalance.total_debit || 0);
        const totalCr = Number(trialBalance.total_credit || 0);
        const variance = Math.abs(totalDr - totalCr);
        const isBalanced = variance < 0.01;

        const byCat: Record<string, { count: number; dr: number; cr: number }> = {
            ASSET: { count: 0, dr: 0, cr: 0 },
            LIABILITY: { count: 0, dr: 0, cr: 0 },
            EQUITY: { count: 0, dr: 0, cr: 0 },
            REVENUE: { count: 0, dr: 0, cr: 0 },
            EXPENSE: { count: 0, dr: 0, cr: 0 },
        };

        let nonZeroCount = 0;
        let drAccountsCount = 0;
        let crAccountsCount = 0;

        for (const it of items) {
            const cat = String(it.category || "ASSET").toUpperCase();
            const dr = Number(it.debit_balance || 0);
            const cr = Number(it.credit_balance || 0);
            if (dr > 0 || cr > 0) nonZeroCount++;
            if (it.normal_balance === "DEBIT") drAccountsCount++;
            else crAccountsCount++;

            if (!byCat[cat]) {
                byCat[cat] = { count: 0, dr: 0, cr: 0 };
            }
            byCat[cat].count++;
            byCat[cat].dr += dr;
            byCat[cat].cr += cr;
        }

        return {
            totalDr,
            totalCr,
            variance,
            isBalanced,
            byCat,
            totalAccounts: items.length,
            nonZeroCount,
            drAccountsCount,
            crAccountsCount,
        };
    }, [trialBalance]);

    const filteredTbItems = useMemo(() => {
        if (!trialBalance?.items) return [];
        return trialBalance.items.filter((it) => {
            if (tbHideZeroBalances) {
                const dr = Number(it.debit_balance || 0);
                const cr = Number(it.credit_balance || 0);
                if (dr === 0 && cr === 0) return false;
            }
            if (tbCategoryFilter !== "ALL") {
                const cat = String(it.category || "").toUpperCase();
                if (cat !== tbCategoryFilter) return false;
            }
            if (tbSearchQuery.trim()) {
                const q = tbSearchQuery.toLowerCase();
                const matchesCode = (it.code || "").toLowerCase().includes(q);
                const matchesName = (it.name || "").toLowerCase().includes(q);
                if (!matchesCode && !matchesName) return false;
            }
            return true;
        });
    }, [trialBalance, tbHideZeroBalances, tbCategoryFilter, tbSearchQuery]);

    // Fetch Granular Ledger Movements
    const [ledgerAccountFilter, setLedgerAccountFilter] = useState<string>("");
    const { data: ledgerEntries = [], isLoading: ledgerLoading } = useQuery({
        queryKey: ["gl-ledger", selectedInstId, ledgerAccountFilter],
        queryFn: () => GLAPI.listLedgerEntries({
            institution_id: selectedInstId,
            gl_account_id: ledgerAccountFilter || undefined,
        }),
        enabled: !!selectedInstId && activeTab === "ledger",
    });

    // Notification toast
    const [actionMsg, setActionMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const triggerMsg = (type: "success" | "error", text: string) => {
        setActionMsg({ type, text });
        setTimeout(() => setActionMsg(null), 5000);
    };

    // --- Filter States for COA ---
    const [coaCategoryFilter, setCoaCategoryFilter] = useState<string>("ALL");
    const [coaUsageFilter, setCoaUsageFilter] = useState<string>("ALL");
    const [coaSearch, setCoaSearch] = useState<string>("");

    const filteredAccounts = useMemo(() => {
        return accounts.filter((acc) => {
            const matchesCat = coaCategoryFilter === "ALL" || acc.account_category_code === coaCategoryFilter;
            const matchesUsage = coaUsageFilter === "ALL" || (acc.usage_type || "GENERAL") === coaUsageFilter;
            const matchesSearch =
                acc.code.toLowerCase().includes(coaSearch.toLowerCase()) ||
                acc.name.toLowerCase().includes(coaSearch.toLowerCase()) ||
                (acc.description && acc.description.toLowerCase().includes(coaSearch.toLowerCase())) ||
                (acc.usage_type && acc.usage_type.toLowerCase().includes(coaSearch.toLowerCase()));
            return matchesCat && matchesUsage && matchesSearch;
        });
    }, [accounts, coaCategoryFilter, coaUsageFilter, coaSearch]);

    // Build hierarchical tree for COA parent selection & multi-level nesting
    const hierarchicalAccounts = React.useMemo(() => {
        const accMap = new Map(accounts.map((a) => [a.id, a]));
        const getDepth = (id: string, visited = new Set<string>()): number => {
            if (visited.has(id)) return 0;
            visited.add(id);
            const acc = accMap.get(id);
            if (!acc || !acc.parent_id) return 0;
            return 1 + getDepth(acc.parent_id, visited);
        };

        return [...accounts].sort((a, b) => {
            if (a.code !== b.code) return a.code.localeCompare(b.code, undefined, { numeric: true });
            return a.name.localeCompare(b.name);
        }).map((a) => {
            const depth = getDepth(a.id);
            const indent = depth === 0 ? "📁 " : "   ".repeat(depth) + "↳ 📁 ";
            const role = !a.is_postable ? (depth === 0 ? "[Root Header]" : `[Sub-Header Lvl ${depth + 1}]`) : "[Detail/Postable]";
            return {
                ...a,
                depth,
                label: `${indent}${a.code} - ${a.name} ${role}`,
            };
        });
    }, [accounts]);

    // Fast lookup for account depth level
    const accountDepthMap = useMemo(() => {
        const accMap = new Map(accounts.map((a) => [a.id, a]));
        const getDepth = (id: string, visited = new Set<string>()): number => {
            if (visited.has(id)) return 0;
            visited.add(id);
            const acc = accMap.get(id);
            if (!acc || !acc.parent_id) return 0;
            return 1 + getDepth(acc.parent_id, visited);
        };
        const map = new Map<string, number>();
        accounts.forEach((a) => map.set(a.id, getDepth(a.id)));
        return map;
    }, [accounts]);

    // ============================================================
    // MODALS STATE
    // ============================================================
    const [showCreateAccountModal, setShowCreateAccountModal] = useState(false);
    const [accountForm, setAccountForm] = useState<ChartOfAccountCreatePayload>({
        institution_id: "",
        code: "",
        name: "",
        description: "",
        account_category_code: "ASSET",
        account_type_code: "CURRENT_ASSET",
        normal_balance_code: "DEBIT",
        usage_type: "GENERAL",
        currency_code: "RWF",
        parent_id: null,
        is_postable: true,
        is_active: true,
    });

    const [showNewJEModal, setShowNewJEModal] = useState(false);
    const [jeForm, setJeForm] = useState<{
        entry_date: string;
        description: string;
        currency_code: string;
        auto_post: boolean;
        lines: {
            gl_account_id: string;
            debit_amount: string;
            credit_amount: string;
            narrative: string;
            cost_center: string;
        }[];
    }>({
        entry_date: new Date().toISOString().split("T")[0],
        description: "",
        currency_code: "RWF",
        auto_post: true,
        lines: [
            { gl_account_id: "", debit_amount: "", credit_amount: "", narrative: "", cost_center: "" },
            { gl_account_id: "", debit_amount: "", credit_amount: "", narrative: "", cost_center: "" },
        ],
    });

    const [showPeriodModal, setShowPeriodModal] = useState(false);
    const [periodForm, setPeriodForm] = useState<AccountingPeriodCreatePayload>({
        institution_id: "",
        name: "",
        period_start: new Date(new Date().getFullYear(), 0, 1).toISOString().split("T")[0],
        period_end: new Date(new Date().getFullYear(), 11, 31).toISOString().split("T")[0],
        status_code: "OPEN",
    });

    const [selectedJE, setSelectedJE] = useState<JournalEntry | null>(null);
    const [showReverseModal, setShowReverseModal] = useState(false);
    const [reverseReason, setReverseReason] = useState("");
    const [showRemasterModal, setShowRemasterModal] = useState(false);

    // Edit Account State
    const [showEditAccountModal, setShowEditAccountModal] = useState(false);
    const [editingAccount, setEditingAccount] = useState<ChartOfAccount | null>(null);
    const [editAccountForm, setEditAccountForm] = useState<ChartOfAccountUpdatePayload>({
        code: "",
        name: "",
        description: "",
        account_category_code: "ASSET",
        account_type_code: "CURRENT_ASSET",
        normal_balance_code: "DEBIT",
        usage_type: "GENERAL",
        currency_code: "RWF",
        parent_id: null,
        is_postable: true,
        is_active: true,
    });

    // ============================================================
    // MUTATIONS
    // ============================================================
    const createAccountMutation = useMutation({
        mutationFn: (payload: ChartOfAccountCreatePayload) => GLAPI.createAccount(payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-accounts"] });
            qc.invalidateQueries({ queryKey: ["gl-summary"] });
            setShowCreateAccountModal(false);
            triggerMsg("success", "GL Account successfully created in Chart of Accounts!");
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    const updateAccountMutation = useMutation({
        mutationFn: ({ accountId, payload }: { accountId: string; payload: ChartOfAccountUpdatePayload }) =>
            GLAPI.updateAccount(accountId, payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-accounts"] });
            qc.invalidateQueries({ queryKey: ["gl-summary"] });
            setShowEditAccountModal(false);
            setEditingAccount(null);
            triggerMsg("success", "GL Account updated successfully!");
        },
        onError: (err: any) => triggerMsg("error", formatErrorMessage(err)),
    });

    const seedCOAMutation = useMutation({
        mutationFn: () => {
            if (!canSeedStandardCOA) {
                const msg = "Unauthorized: You do not have permission to seed or remaster Chart of Accounts.";
                triggerMsg("error", msg);
                throw new Error(msg);
            }
            return GLAPI.seedStandardCOA(selectedInstId, "RWF");
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-accounts"] });
            qc.invalidateQueries({ queryKey: ["gl-summary"] });
            qc.invalidateQueries({ queryKey: ["gl-periods"] });
            triggerMsg("success", "Standard Core Banking Chart of Accounts & Fiscal Period initialized!");
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    const reconcileAllMutation = useMutation({
        mutationFn: () => {
            if (!canReconcile) {
                const msg = "Unauthorized: You do not have permission to reconcile CBS transactions to General Ledger.";
                triggerMsg("error", msg);
                throw new Error(msg);
            }
            return GLAPI.reconcileAll(selectedInstId);
        },
        onSuccess: (res) => {
            qc.invalidateQueries({ queryKey: ["gl-accounts"] });
            qc.invalidateQueries({ queryKey: ["gl-summary"] });
            qc.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            qc.invalidateQueries({ queryKey: ["gl-ledger"] });
            qc.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            triggerMsg("success", res.message || "All core transactions, deposits, and teller tills reconciled into COA!");
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    const createPeriodMutation = useMutation({
        mutationFn: (payload: AccountingPeriodCreatePayload) => {
            if (!canManagePeriods) {
                const msg = "Unauthorized: You do not have permission to open fiscal accounting periods.";
                triggerMsg("error", msg);
                throw new Error(msg);
            }
            return GLAPI.createPeriod(payload);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-periods"] });
            qc.invalidateQueries({ queryKey: ["gl-summary"] });
            setShowPeriodModal(false);
            triggerMsg("success", "Accounting Period successfully created!");
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    const closePeriodMutation = useMutation({
        mutationFn: (periodId: string) => {
            if (!canManagePeriods) {
                const msg = "Unauthorized: You do not have permission to close fiscal accounting periods.";
                triggerMsg("error", msg);
                throw new Error(msg);
            }
            return GLAPI.closePeriod(periodId, user?.id);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-periods"] });
            qc.invalidateQueries({ queryKey: ["gl-summary"] });
            triggerMsg("success", "Accounting Period closed and ledger balances snapshotted!");
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    const createJEMutation = useMutation({
        mutationFn: (payload: any) => {
            if (!canCreateJE) {
                const msg = "Unauthorized: You do not have permission to create manual journal entries.";
                triggerMsg("error", msg);
                throw new Error(msg);
            }
            return GLAPI.createJournalEntry(payload);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            qc.invalidateQueries({ queryKey: ["gl-summary"] });
            qc.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            qc.invalidateQueries({ queryKey: ["gl-ledger"] });
            setShowNewJEModal(false);
            triggerMsg("success", "Journal Entry recorded and posted to General Ledger!");
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    const postJEMutation = useMutation({
        mutationFn: (entryId: string) => {
            if (!canPostJE) {
                const msg = "Unauthorized: You do not have permission to post journal entries to General Ledger.";
                triggerMsg("error", msg);
                throw new Error(msg);
            }
            return GLAPI.postJournalEntry(entryId, user?.id);
        },
        onSuccess: (data) => {
            qc.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            qc.invalidateQueries({ queryKey: ["gl-summary"] });
            qc.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            qc.invalidateQueries({ queryKey: ["gl-ledger"] });
            setSelectedJE(data);
            triggerMsg("success", `Journal Entry #${data.entry_number} successfully posted to General Ledger!`);
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    const reverseJEMutation = useMutation({
        mutationFn: ({ entryId, reason }: { entryId: string; reason: string }) => {
            if (!canReverseJE) {
                const msg = "Unauthorized: You do not have permission to reverse general ledger journal entries.";
                triggerMsg("error", msg);
                throw new Error(msg);
            }
            return GLAPI.reverseJournalEntry(entryId, { reason, reversed_by: user?.id || "" });
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            qc.invalidateQueries({ queryKey: ["gl-summary"] });
            qc.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            qc.invalidateQueries({ queryKey: ["gl-ledger"] });
            setShowReverseModal(false);
            setSelectedJE(null);
            triggerMsg("success", "Journal entry reversed successfully with reversing audit entry!");
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    // Helper: Category auto-sets normal balance & sensible default module usage
    const handleCategoryChange = (cat: string) => {
        let normal = "DEBIT";
        let defaultType = "CURRENT_ASSET";
        let defaultUsage = "ACCOUNT";
        if (cat === "ASSET") {
            normal = "DEBIT";
            defaultType = "CURRENT_ASSET";
            defaultUsage = "LOAN_PRODUCT";
        } else if (cat === "LIABILITY") {
            normal = "CREDIT";
            defaultType = "CURRENT_LIABILITY";
            defaultUsage = "ACCOUNT";
        } else if (cat === "EQUITY") {
            normal = "CREDIT";
            defaultType = "EQUITY";
            defaultUsage = "GENERAL";
        } else if (cat === "REVENUE") {
            normal = "CREDIT";
            defaultType = "OPERATING_REVENUE";
            defaultUsage = "FEES_CHARGES";
        } else if (cat === "EXPENSE") {
            normal = "DEBIT";
            defaultType = "OPERATING_EXPENSE";
            defaultUsage = "INTEREST_EXPENSE";
        }
        setAccountForm({
            ...accountForm,
            account_category_code: cat,
            normal_balance_code: normal,
            account_type_code: defaultType,
            usage_type: defaultUsage,
        });
    };

    const handleOpenEditAccount = (acc: ChartOfAccount) => {
        setEditingAccount(acc);
        setEditAccountForm({
            code: acc.code,
            name: acc.name,
            description: acc.description || "",
            account_category_code: acc.account_category_code,
            account_type_code: acc.account_type_code,
            normal_balance_code: acc.normal_balance_code,
            usage_type: acc.usage_type || "GENERAL",
            currency_code: acc.currency_code || "RWF",
            parent_id: acc.parent_id || null,
            is_postable: acc.is_postable,
            is_active: acc.is_active,
        });
        setShowEditAccountModal(true);
    };

    const handleEditAccountSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingAccount) return;
        if (!editAccountForm.name?.trim()) {
            triggerMsg("error", "Account Name is mandatory.");
            return;
        }
        if (!editAccountForm.code?.trim()) {
            triggerMsg("error", "Account Code is mandatory.");
            return;
        }
        updateAccountMutation.mutate({
            accountId: editingAccount.id,
            payload: editAccountForm,
        });
    };

    // Calculate journal line totals live
    const totalJEDebits = useMemo(() => {
        return jeForm.lines.reduce((acc, l) => acc + (parseFloat(l.debit_amount) || 0), 0);
    }, [jeForm.lines]);

    const totalJECredits = useMemo(() => {
        return jeForm.lines.reduce((acc, l) => acc + (parseFloat(l.credit_amount) || 0), 0);
    }, [jeForm.lines]);

    const isJEBalanced = totalJEDebits > 0 && Math.abs(totalJEDebits - totalJECredits) < 0.0001;

    const handleAddJELine = () => {
        setJeForm({
            ...jeForm,
            lines: [
                ...jeForm.lines,
                { gl_account_id: "", debit_amount: "", credit_amount: "", narrative: "", cost_center: "" },
            ],
        });
    };

    const handleRemoveJELine = (index: number) => {
        if (jeForm.lines.length <= 2) {
            triggerMsg("error", "A double-entry journal entry requires at least 2 lines");
            return;
        }
        const updated = [...jeForm.lines];
        updated.splice(index, 1);
        setJeForm({ ...jeForm, lines: updated });
    };

    const handleJELineChange = (index: number, field: string, value: string) => {
        const updated = [...jeForm.lines];
        updated[index] = { ...updated[index], [field]: value };
        // If debit is typed, clear credit on this line, and vice versa
        if (field === "debit_amount" && parseFloat(value) > 0) {
            updated[index].credit_amount = "";
        } else if (field === "credit_amount" && parseFloat(value) > 0) {
            updated[index].debit_amount = "";
        }
        setJeForm({ ...jeForm, lines: updated });
    };

    const handleSubmitJE = (e: React.FormEvent) => {
        e.preventDefault();
        if (!isJEBalanced) {
            triggerMsg("error", "Total Debits must equal Total Credits before posting.");
            return;
        }
        const cleanedLines: JournalEntryLineCreatePayload[] = jeForm.lines
            .filter((l) => l.gl_account_id && (parseFloat(l.debit_amount) > 0 || parseFloat(l.credit_amount) > 0))
            .map((l) => ({
                gl_account_id: l.gl_account_id,
                debit_amount: parseFloat(l.debit_amount) || 0,
                credit_amount: parseFloat(l.credit_amount) || 0,
                narrative: l.narrative || jeForm.description,
                cost_center: l.cost_center || undefined,
            }));

        if (cleanedLines.length < 2) {
            triggerMsg("error", "Please select valid GL accounts with positive debit/credit amounts.");
            return;
        }

        createJEMutation.mutate({
            institution_id: selectedInstId,
            entry_date: jeForm.entry_date,
            description: jeForm.description,
            currency_code: jeForm.currency_code,
            created_by: user?.id,
            auto_post: jeForm.auto_post,
            lines: cleanedLines,
        });
    };

    const formatMoney = (val?: number | string | null, curr = "RWF") => {
        return formatBalance(val, curr);
    };

    const getCategoryBadgeColor = (cat: string): "blue" | "green" | "red" | "gray" => {
        switch (cat) {
            case "ASSET": return "blue";
            case "LIABILITY": return "red";
            case "EQUITY": return "green";
            case "REVENUE": return "green";
            case "EXPENSE": return "red";
            default: return "gray";
        }
    };

    const getUsageBadgeInfo = (usage?: string) => {
        switch (usage) {
            case "ACCOUNT":
                return { label: "Customer Accounts", icon: "💳", color: "bg-purple-50 text-purple-700 border-purple-200" };
            case "DEPOSIT_PRODUCT":
                return { label: "Deposit Products", icon: "💰", color: "bg-emerald-50 text-emerald-700 border-emerald-200" };
            case "LOAN_PRODUCT":
                return { label: "Loan Portfolio", icon: "📑", color: "bg-blue-50 text-blue-700 border-blue-200" };
            case "TELLER":
                return { label: "Teller & Vault", icon: "🏧", color: "bg-amber-50 text-amber-800 border-amber-200" };
            case "FEES_CHARGES":
                return { label: "Fees & Charges", icon: "🏷️", color: "bg-indigo-50 text-indigo-700 border-indigo-200" };
            case "INTEREST_INCOME":
                return { label: "Interest Income", icon: "📈", color: "bg-teal-50 text-teal-700 border-teal-200" };
            case "INTEREST_EXPENSE":
                return { label: "Interest Expense", icon: "📉", color: "bg-rose-50 text-rose-700 border-rose-200" };
            case "RECONCILIATION":
                return { label: "Settlement & Recon", icon: "⚖️", color: "bg-cyan-50 text-cyan-800 border-cyan-200" };
            case "TAX_REGULATORY":
                return { label: "Tax & Statutory", icon: "🏛️", color: "bg-orange-50 text-orange-700 border-orange-200" };
            case "GENERAL":
            default:
                return { label: "General Ledger", icon: "🏢", color: "bg-slate-100 text-slate-700 border-slate-200" };
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Action Message Banner */}
            {actionMsg && (
                <div
                    className={`p-4 rounded-xl text-sm font-medium flex items-center justify-between shadow-lg transition-all animate-fade-in ${
                        actionMsg.type === "success"
                            ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                            : "bg-red-50 text-red-900 border border-red-200"
                    }`}
                >
                    <div className="flex items-center gap-2.5">
                        <span className="text-lg">{actionMsg.type === "success" ? "✅" : "⚠️"}</span>
                        <span>{actionMsg.text}</span>
                    </div>
                    <button onClick={() => setActionMsg(null)} className="text-slate-400 hover:text-slate-600 font-bold">
                        ✕
                    </button>
                </div>
            )}

            {/* Header with Institution Selector & Global Actions */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200/80">
                <div>
                    <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-700 text-white flex items-center justify-center text-2xl shadow-md shadow-indigo-500/20">
                            📊
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                                General Ledger & Chart of Accounts
                            </h1>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Real-time double-entry core accounting engine, journal postings & financial statements
                            </p>
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    {/* Institution Selector */}
                    {institutions.length > 1 && (
                        <div className="w-64">
                            <Select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                                className="font-medium text-xs bg-slate-50 border-slate-300"
                            >
                                {institutions.map((i) => (
                                    <option key={i.id} value={i.id}>
                                        🏛️ {i.name} ({i.code})
                                    </option>
                                ))}
                            </Select>
                        </div>
                    )}

                    {/* Remaster Standard COA Button */}
                    {canSeedStandardCOA && (
                        <Button
                            onClick={() => setShowRemasterModal(true)}
                            disabled={seedCOAMutation.isPending}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs flex items-center gap-1.5 text-xs py-2 px-3"
                            title="Apply remastered Tier-1 standard banking Chart of Accounts hierarchy, sub-headers, and modules"
                        >
                            <span>✨</span>
                            <span>{seedCOAMutation.isPending ? "Remastering..." : "Remaster Standard COA"}</span>
                        </Button>
                    )}

                    {/* Reconcile Core Transactions & Customer Balances to GL */}
                    {canReconcile && (
                        <Button
                            onClick={() => reconcileAllMutation.mutate()}
                            disabled={reconcileAllMutation.isPending}
                            variant="secondary"
                            className="bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 shadow-xs flex items-center gap-1.5 text-xs py-2 px-3"
                            title="Scan all core customer accounts, teller deposits, and movements to automatically post missing double-entry GL journal entries"
                        >
                            <span className={reconcileAllMutation.isPending ? "animate-spin" : ""}>🔄</span>
                            <span>{reconcileAllMutation.isPending ? "Reconciling..." : "Reconcile to GL"}</span>
                        </Button>
                    )}

                    {/* New Account Button */}
                    {canCreateAccount && (
                        <Button
                            onClick={() => {
                                setAccountForm({
                                    institution_id: selectedInstId,
                                    code: "",
                                    name: "",
                                    description: "",
                                    account_category_code: "ASSET",
                                    account_type_code: "CURRENT_ASSET",
                                    normal_balance_code: "DEBIT",
                                    currency_code: "RWF",
                                    parent_id: null,
                                    is_postable: true,
                                    is_active: true,
                                });
                                setShowCreateAccountModal(true);
                            }}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm flex items-center gap-2 text-xs py-2 px-3.5"
                        >
                            <span>➕</span>
                            <span>Create GL Account</span>
                        </Button>
                    )}

                    {/* New Journal Entry Button */}
                    {canCreateJE && (
                        <Button
                            onClick={() => {
                                setJeForm({
                                    entry_date: new Date().toISOString().split("T")[0],
                                    description: "",
                                    currency_code: "RWF",
                                    auto_post: true,
                                    lines: [
                                        { gl_account_id: "", debit_amount: "", credit_amount: "", narrative: "", cost_center: "" },
                                        { gl_account_id: "", debit_amount: "", credit_amount: "", narrative: "", cost_center: "" },
                                    ],
                                });
                                setShowNewJEModal(true);
                            }}
                            className="bg-violet-600 hover:bg-violet-700 text-white shadow-sm flex items-center gap-2 text-xs py-2 px-3.5"
                        >
                            <span>📝</span>
                            <span>New Journal Entry</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* Financial GL Ledger Warning Banner */}
            <FinancialGLBanner actionContext="posting manual journal entries or ledger balancing transactions" />

            {/* Financial Health KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {/* Total Assets */}
                <Card className="p-4 bg-gradient-to-br from-blue-50/80 to-white border-blue-200/60 shadow-sm relative overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-blue-700 font-semibold uppercase tracking-wider mb-1">
                        <span>Total Assets</span>
                        <span>🏦</span>
                    </div>
                    <div className="text-xl font-extrabold text-blue-950 mt-1">
                        {summaryLoading ? "..." : formatMoney(glSummary?.total_assets)}
                    </div>
                    <div className="text-[11px] text-blue-600/80 font-medium mt-1 flex items-center gap-1">
                        <span>Debit Normal</span>
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                        <span>Active Portfolio</span>
                    </div>
                </Card>

                {/* Total Liabilities */}
                <Card className="p-4 bg-gradient-to-br from-rose-50/80 to-white border-rose-200/60 shadow-sm relative overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-rose-700 font-semibold uppercase tracking-wider mb-1">
                        <span>Total Liabilities</span>
                        <span>📉</span>
                    </div>
                    <div className="text-xl font-extrabold text-rose-950 mt-1">
                        {summaryLoading ? "..." : formatMoney(glSummary?.total_liabilities)}
                    </div>
                    <div className="text-[11px] text-rose-600/80 font-medium mt-1 flex items-center gap-1">
                        <span>Deposits & Payables</span>
                    </div>
                </Card>

                {/* Total Equity & Reserves */}
                <Card className="p-4 bg-gradient-to-br from-purple-50/80 to-white border-purple-200/60 shadow-sm relative overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-purple-700 font-semibold uppercase tracking-wider mb-1">
                        <span>Total Equity</span>
                        <span>💎</span>
                    </div>
                    <div className="text-xl font-extrabold text-purple-950 mt-1">
                        {summaryLoading ? "..." : formatMoney(glSummary?.total_equity)}
                    </div>
                    <div className="text-[11px] text-purple-600/80 font-medium mt-1">
                        <span>Capital & Statutory Reserves</span>
                    </div>
                </Card>

                {/* Net Income / Profit */}
                <Card className="p-4 bg-gradient-to-br from-emerald-50/80 to-white border-emerald-200/60 shadow-sm relative overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-emerald-700 font-semibold uppercase tracking-wider mb-1">
                        <span>Net Surplus / Income</span>
                        <span>📈</span>
                    </div>
                    <div className={`text-xl font-extrabold mt-1 ${parseFloat(String(glSummary?.net_income ?? 0)) >= 0 ? "text-emerald-950" : "text-red-600"}`}>
                        {summaryLoading ? "..." : formatMoney(glSummary?.net_income)}
                    </div>
                    <div className="text-[11px] text-emerald-600/80 font-medium mt-1 flex items-center gap-1">
                        <span>Rev: {formatMoney(glSummary?.total_revenue)}</span>
                    </div>
                </Card>

                {/* Trial Balance Status & Fiscal Period */}
                <Card className="p-4 bg-gradient-to-br from-slate-900 to-slate-950 text-white border-slate-800 shadow-md relative overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-slate-300 font-semibold uppercase tracking-wider mb-1">
                        <span>Accounting Equilibrium</span>
                        <span>⚖️</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                        {glSummary?.is_in_balance ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-500/20 text-emerald-400 px-2.5 py-1 rounded-md border border-emerald-500/30">
                                <span>✅</span> In Balance (0.00)
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-amber-500/20 text-amber-400 px-2.5 py-1 rounded-md border border-amber-500/30">
                                <span>⚠️</span> Variance Found
                            </span>
                        )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-2 truncate">
                        <span>Period: </span>
                        <span className="text-teal-400 font-semibold">{glSummary?.active_period_name || "No Open Period"}</span>
                    </div>
                </Card>
            </div>

            {/* Navigation Tabs */}
            <div className="flex border-b border-slate-200 space-x-2 overflow-x-auto">
                {[
                    { id: "income", label: "Income Statement (P&L)", icon: "📈" },
                    { id: "balance_sheet", label: "Balance Sheet", icon: "🏛️" },
                    { id: "trial", label: "Trial Balance", icon: "⚖️" },
                    { id: "coa", label: "Chart of Accounts", icon: "📊", count: accounts.length },
                    { id: "journal", label: "Journal Entries", icon: "📝", count: journalEntries.length },
                    { id: "ledger", label: "General Ledger Audit", icon: "📜" },
                    { id: "periods", label: "Accounting Periods", icon: "📅", count: periods.length },
                ].map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => handleTabChange(t.id as any)}
                        className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap ${
                            activeTab === t.id
                                ? "border-indigo-600 text-indigo-600 font-semibold bg-indigo-50/50 rounded-t-lg"
                                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
                        }`}
                    >
                        <span>{t.icon}</span>
                        <span>{t.label}</span>
                        {t.count !== undefined && (
                            <span className={`px-2 py-0.5 rounded-full text-[11px] ${
                                activeTab === t.id ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                            }`}>
                                {t.count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* ============================================================ */}
            {/* TAB: PROFIT & LOSS (P&L) / INCOME STATEMENT                  */}
            {/* ============================================================ */}
            {activeTab === "income" && (
                <div className="space-y-6 animate-fade-in">
                    {/* Executive Filter & Toolbar Card */}
                    <Card className="p-5 bg-white shadow-sm border border-slate-200/90 rounded-2xl space-y-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white flex items-center justify-center text-xl shadow-sm">
                                    📈
                                </div>
                                <div>
                                    <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
                                        <span>Profit & Loss (P&L) Income Statement</span>
                                        <Badge variant="success" className="text-[10px] uppercase font-bold tracking-wider">
                                            IFRS Banking Standard
                                        </Badge>
                                    </h2>
                                    <p className="text-xs text-slate-500">
                                        Statement of comprehensive financial performance: Net Interest Margin (NIM), fee revenues, operating overheads & net surplus.
                                    </p>
                                </div>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center flex-wrap gap-2">
                                <Button
                                    variant="secondary"
                                    onClick={() => refetchPnl()}
                                    disabled={pnlLoading || pnlFetching}
                                    className="text-xs py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300 flex items-center gap-1.5"
                                >
                                    <span className={pnlFetching ? "animate-spin" : ""}>🔄</span>
                                    <span>Refresh</span>
                                </Button>
                                <Button
                                    variant="ghost"
                                    onClick={() => window.print()}
                                    className="text-xs py-2 px-3 border border-slate-200 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5"
                                >
                                    <span>🖨️</span>
                                    <span>Print</span>
                                </Button>
                                <Button
                                    variant="ghost"
                                    onClick={() => downloadCSV(pnlReport?.rows || [], "Income_Statement_PnL")}
                                    className="text-xs py-2 px-3 border border-slate-200 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5"
                                >
                                    <span>📥</span>
                                    <span>Export CSV</span>
                                </Button>
                                <Button
                                    onClick={() =>
                                        window.open(
                                            `${ReportsAPI.exportHtmlUrl("REP_INCOME_STATEMENT")}?institution_id=${selectedInstId}&start_date=${pnlStartDate}&end_date=${pnlEndDate}`,
                                            "_blank"
                                        )
                                    }
                                    className="text-xs py-2 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm flex items-center gap-1.5"
                                >
                                    <span>↗️</span>
                                    <span>Official Report</span>
                                </Button>
                            </div>
                        </div>

                        {/* Date Filters & Quick Presets */}
                        <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                                <div className="flex items-center gap-2">
                                    <span className="font-semibold text-slate-600">From:</span>
                                    <Input
                                        type="date"
                                        value={pnlStartDate}
                                        onChange={(e) => setPnlStartDate(e.target.value)}
                                        className="w-38 text-xs font-medium bg-slate-50 border-slate-300"
                                    />
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="font-semibold text-slate-600">To:</span>
                                    <Input
                                        type="date"
                                        value={pnlEndDate}
                                        onChange={(e) => setPnlEndDate(e.target.value)}
                                        className="w-38 text-xs font-medium bg-slate-50 border-slate-300"
                                    />
                                </div>
                            </div>

                            {/* Presets */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">Period:</span>
                                {[
                                    { id: "today", label: "Today" },
                                    { id: "this_month", label: "This Month" },
                                    { id: "this_quarter", label: "This Quarter" },
                                    { id: "ytd", label: "Year to Date (YTD)" },
                                    { id: "all_time", label: "All Time" },
                                ].map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => setPnlPreset(p.id as any)}
                                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </Card>

                    {/* Executive KPI Banner */}
                    {pnlReport?.summary_kpis && pnlReport.summary_kpis.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                            {pnlReport.summary_kpis.slice(0, 5).map((kpi, idx) => (
                                <Card
                                    key={idx}
                                    className={`p-4 shadow-sm border relative overflow-hidden transition hover:shadow-md ${
                                        kpi.color === "green"
                                            ? "bg-gradient-to-br from-emerald-50/90 to-white border-emerald-200/80"
                                            : kpi.color === "teal"
                                            ? "bg-gradient-to-br from-teal-50/90 to-white border-teal-200/80"
                                            : kpi.color === "indigo"
                                            ? "bg-gradient-to-br from-indigo-50/90 to-white border-indigo-200/80"
                                            : kpi.color === "amber"
                                            ? "bg-gradient-to-br from-amber-50/90 to-white border-amber-200/80"
                                            : "bg-gradient-to-br from-slate-50 to-white border-slate-200"
                                    }`}
                                >
                                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                                        <span className="truncate">{kpi.label}</span>
                                        <span>
                                            {idx === 0 ? "📈" : idx === 1 ? "🏷️" : idx === 2 ? "💰" : idx === 3 ? "📉" : "💎"}
                                        </span>
                                    </div>
                                    <div
                                        className={`text-xl font-extrabold mt-1.5 tracking-tight ${
                                            kpi.color === "green"
                                                ? "text-emerald-950"
                                                : kpi.color === "teal"
                                                ? "text-teal-950"
                                                : kpi.color === "indigo"
                                                ? "text-indigo-950"
                                                : kpi.color === "amber"
                                                ? "text-amber-950"
                                                : "text-slate-900"
                                        }`}
                                    >
                                        {formatMoney(kpi.value)}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-medium mt-1 flex items-center gap-1 truncate">
                                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                        <span>{kpi.formatted}</span>
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}

                    {/* Statement Table Card */}
                    <Card className="overflow-hidden shadow-sm border border-slate-200/90 rounded-2xl bg-white">
                        {/* Table Search Toolbar */}
                        <div className="p-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-2 text-xs text-slate-600 font-semibold">
                                <span>Showing Statement Period:</span>
                                <Badge variant="neutral" className="font-mono text-xs">
                                    {pnlStartDate} ➔ {pnlEndDate}
                                </Badge>
                            </div>
                            <div className="w-full sm:w-72">
                                <Input
                                    placeholder="Search line items or code..."
                                    value={pnlSearch}
                                    onChange={(e) => setPnlSearch(e.target.value)}
                                    className="text-xs bg-white border-slate-300"
                                />
                            </div>
                        </div>

                        {pnlLoading ? (
                            <div className="p-16 flex justify-center items-center">
                                <Spinner label="Calculating Income Statement (P&L) balances..." />
                            </div>
                        ) : !pnlReport || !pnlReport.rows || pnlReport.rows.length === 0 ? (
                            <div className="p-16 text-center">
                                <Empty
                                    title="No Income Statement Data"
                                    description="No revenue or expense journal transactions were recorded for the selected period."
                                />
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-slate-900 text-slate-100 font-semibold uppercase tracking-wider text-[11px]">
                                        <tr>
                                            <th className="py-3.5 px-4 w-28">Ref / Code</th>
                                            <th className="py-3.5 px-4">Financial Line Item</th>
                                            <th className="py-3.5 px-4 text-center w-36">Classification</th>
                                            <th className="py-3.5 px-4 text-right w-44">Amount (RWF)</th>
                                            <th className="py-3.5 px-4 text-right w-28">% of Net Rev</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-sans">
                                        {pnlReport.rows
                                            .filter((row) => {
                                                if (!pnlSearch.trim()) return true;
                                                const query = pnlSearch.toLowerCase();
                                                return (
                                                    (row.line_item && String(row.line_item).toLowerCase().includes(query)) ||
                                                    (row.account_code && String(row.account_code).toLowerCase().includes(query)) ||
                                                    (row.category && String(row.category).toLowerCase().includes(query))
                                                );
                                            })
                                            .map((row, idx) => {
                                                const isHeader = row.is_header || String(row.type).toUpperCase() === "HEADER" || String(row.account_code).startsWith("SECTION");
                                                const isMilestone = row.is_highlight || String(row.type).toUpperCase() === "MILESTONE" || String(row.line_item).includes("★");
                                                const isSubtotal = row.is_subtotal || String(row.type).toUpperCase() === "SUBTOTAL" || String(row.account_code).startsWith("SUBTOTAL");
                                                const amt = parseFloat(String(row.amount ?? 0));

                                                if (isHeader) {
                                                    return (
                                                        <tr key={idx} className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white font-bold">
                                                            <td colSpan={5} className="py-3 px-4 uppercase tracking-wider text-xs flex items-center gap-2">
                                                                <span className="text-amber-400 text-sm">📁</span>
                                                                <span className="text-amber-100 font-bold">{row.line_item}</span>
                                                            </td>
                                                        </tr>
                                                    );
                                                }

                                                if (isMilestone) {
                                                    const isProfitable = amt >= 0;
                                                    return (
                                                        <tr
                                                            key={idx}
                                                            className={`font-extrabold text-sm border-y-2 ${
                                                                isProfitable
                                                                    ? "bg-gradient-to-r from-emerald-100/90 via-teal-50 to-white text-emerald-950 border-emerald-400"
                                                                    : "bg-gradient-to-r from-rose-100/90 via-red-50 to-white text-rose-950 border-rose-400"
                                                            }`}
                                                        >
                                                            <td className="py-3 px-4 font-mono text-xs opacity-75">
                                                                {row.account_code || "★"}
                                                            </td>
                                                            <td className="py-3 px-4 tracking-tight flex items-center gap-2">
                                                                <span className="text-amber-500 text-base">★</span>
                                                                <span>{row.line_item}</span>
                                                            </td>
                                                            <td className="py-3 px-4 text-center">
                                                                <span className={`px-2.5 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider ${
                                                                    isProfitable ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"
                                                                }`}>
                                                                    Key Milestone
                                                                </span>
                                                            </td>
                                                            <td className="py-3 px-4 text-right font-mono text-base font-black">
                                                                {formatMoney(amt)}
                                                            </td>
                                                            <td className="py-3 px-4 text-right font-mono text-xs font-bold text-slate-700">
                                                                {row.pct_revenue || "—"}
                                                            </td>
                                                        </tr>
                                                    );
                                                }

                                                if (isSubtotal) {
                                                    return (
                                                        <tr key={idx} className="bg-slate-100/80 font-bold text-slate-900 border-t border-b border-slate-300">
                                                            <td className="py-2.5 px-4 font-mono text-xs text-slate-400">—</td>
                                                            <td className="py-2.5 px-4 uppercase tracking-wider text-xs pl-8">
                                                                {row.line_item}
                                                            </td>
                                                            <td className="py-2.5 px-4 text-center text-slate-400 text-[10px]">SUBTOTAL</td>
                                                            <td className="py-2.5 px-4 text-right font-mono text-sm font-bold text-slate-900">
                                                                {formatMoney(amt)}
                                                            </td>
                                                            <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold text-slate-600">
                                                                {row.pct_revenue || "—"}
                                                            </td>
                                                        </tr>
                                                    );
                                                }

                                                // Detail Line Item
                                                return (
                                                    <tr key={idx} className="hover:bg-indigo-50/30 transition text-slate-700">
                                                        <td className="py-2.5 px-4 font-mono text-indigo-700 font-semibold text-xs">
                                                            {row.account_code}
                                                        </td>
                                                        <td className="py-2.5 px-4 font-medium pl-8 text-slate-900">
                                                            {row.line_item}
                                                        </td>
                                                        <td className="py-2.5 px-4 text-center">
                                                            <Badge variant="neutral" className="text-[10px]">
                                                                {row.category || "OPERATIONS"}
                                                            </Badge>
                                                        </td>
                                                        <td className="py-2.5 px-4 text-right font-mono font-medium text-slate-900">
                                                            {formatMoney(amt)}
                                                        </td>
                                                        <td className="py-2.5 px-4 text-right font-mono text-slate-500 text-xs">
                                                            {row.pct_revenue || "—"}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ============================================================ */}
            {/* TAB: BALANCE SHEET STATEMENT                                 */}
            {/* ============================================================ */}
            {activeTab === "balance_sheet" && (
                <div className="space-y-6 animate-fade-in">
                    {/* Toolbar & Filters */}
                    <Card className="p-5 bg-white shadow-sm border border-slate-200/90 rounded-2xl space-y-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-700 text-white flex items-center justify-center text-xl shadow-sm">
                                    🏛️
                                </div>
                                <div>
                                    <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
                                        <span>Institutional Balance Sheet Statement</span>
                                        <Badge variant="neutral" className="text-[10px] uppercase font-bold tracking-wider">
                                            Financial Position
                                        </Badge>
                                    </h2>
                                    <p className="text-xs text-slate-500">
                                        Cumulative financial position: Total Assets, Customer Liabilities, and Shareholders' Equity reserves.
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center flex-wrap gap-2">
                                <Button
                                    variant="secondary"
                                    onClick={() => refetchBs()}
                                    disabled={bsLoading || bsFetching}
                                    className="text-xs py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300 flex items-center gap-1.5"
                                >
                                    <span className={bsFetching ? "animate-spin" : ""}>🔄</span>
                                    <span>Refresh</span>
                                </Button>
                                <Button
                                    variant="ghost"
                                    onClick={() => window.print()}
                                    className="text-xs py-2 px-3 border border-slate-200 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5"
                                >
                                    <span>🖨️</span>
                                    <span>Print</span>
                                </Button>
                                <Button
                                    variant="ghost"
                                    onClick={() => downloadCSV(bsReport?.rows || [], "Balance_Sheet")}
                                    className="text-xs py-2 px-3 border border-slate-200 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5"
                                >
                                    <span>📥</span>
                                    <span>Export CSV</span>
                                </Button>
                                <Button
                                    onClick={() =>
                                        window.open(
                                            `${ReportsAPI.exportHtmlUrl("REP_BALANCE_SHEET")}?institution_id=${selectedInstId}&period_date=${bsAsOfDate}`,
                                            "_blank"
                                        )
                                    }
                                    className="text-xs py-2 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm flex items-center gap-1.5"
                                >
                                    <span>↗️</span>
                                    <span>Official Report</span>
                                </Button>
                            </div>
                        </div>

                        <div className="pt-3 border-t border-slate-100 flex items-center gap-3 text-xs">
                            <span className="font-semibold text-slate-600">As of Date:</span>
                            <Input
                                type="date"
                                value={bsAsOfDate}
                                onChange={(e) => setBsAsOfDate(e.target.value)}
                                className="w-44 text-xs font-medium bg-slate-50 border-slate-300"
                            />
                        </div>
                    </Card>

                    {/* Equilibrium Banner */}
                    {bsReport?.summary_kpis && bsReport.summary_kpis.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                            {bsReport.summary_kpis.slice(0, 4).map((kpi, idx) => (
                                <Card
                                    key={idx}
                                    className="p-4 bg-white shadow-sm border border-slate-200 rounded-xl relative overflow-hidden"
                                >
                                    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                        {kpi.label}
                                    </div>
                                    <div className="text-xl font-black text-slate-900 mt-1">
                                        {kpi.type === "badge" ? kpi.formatted : formatMoney(kpi.value)}
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}

                    {/* Balance Sheet Table */}
                    <Card className="overflow-hidden shadow-sm border border-slate-200 rounded-2xl bg-white">
                        <div className="p-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="text-xs font-semibold text-slate-600">
                                Institutional Balance Sheet as of <span className="font-mono text-indigo-600">{bsAsOfDate}</span>
                            </div>
                            <div className="w-full sm:w-72">
                                <Input
                                    placeholder="Search Balance Sheet items..."
                                    value={bsSearch}
                                    onChange={(e) => setBsSearch(e.target.value)}
                                    className="text-xs bg-white border-slate-300"
                                />
                            </div>
                        </div>

                        {bsLoading ? (
                            <div className="p-16 flex justify-center items-center">
                                <Spinner label="Loading Balance Sheet statement..." />
                            </div>
                        ) : !bsReport || !bsReport.rows || bsReport.rows.length === 0 ? (
                            <div className="p-16 text-center">
                                <Empty title="No Balance Sheet Data" description="No accounts found for the balance sheet." />
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-slate-900 text-white font-semibold uppercase tracking-wider text-[11px]">
                                        <tr>
                                            <th className="py-3.5 px-4 w-28">Code</th>
                                            <th className="py-3.5 px-4">Account / Financial Line Item</th>
                                            <th className="py-3.5 px-4 text-center w-36">Category</th>
                                            <th className="py-3.5 px-4 text-right w-44">Balance (RWF)</th>
                                            <th className="py-3.5 px-4 text-right w-28">% of Assets</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {bsReport.rows
                                            .filter((row) => {
                                                if (!bsSearch.trim()) return true;
                                                const q = bsSearch.toLowerCase();
                                                return (
                                                    (row.line_item && String(row.line_item).toLowerCase().includes(q)) ||
                                                    (row.account_code && String(row.account_code).toLowerCase().includes(q)) ||
                                                    (row.category && String(row.category).toLowerCase().includes(q))
                                                );
                                            })
                                            .map((row, idx) => (
                                                <tr key={idx} className="hover:bg-slate-50 transition text-slate-700">
                                                    <td className="py-2.5 px-4 font-mono font-bold text-indigo-700 text-xs">
                                                        {row.account_code}
                                                    </td>
                                                    <td className="py-2.5 px-4 font-semibold text-slate-900">
                                                        {row.line_item}
                                                    </td>
                                                    <td className="py-2.5 px-4 text-center">
                                                        <Badge
                                                            variant={row.category === "ASSET" ? "info" : row.category === "LIABILITY" ? "danger" : "neutral"}
                                                            className="text-[10px]"
                                                        >
                                                            {row.category}
                                                        </Badge>
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900">
                                                        {formatMoney(row.amount)}
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right font-mono text-slate-500 text-xs">
                                                        {row.pct_total || "—"}
                                                    </td>
                                                </tr>
                                            ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ============================================================ */}
            {/* TAB: CHART OF ACCOUNTS                                       */}
            {/* ============================================================ */}
            {activeTab === "coa" && (
                <div className="space-y-4">
                    {/* Filter & Search Bar */}
                    <Card className="p-4 bg-white shadow-sm border border-slate-200/80 space-y-3">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">Category:</span>
                                {["ALL", "ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"].map((cat) => (
                                    <button
                                        key={cat}
                                        type="button"
                                        onClick={() => setCoaCategoryFilter(cat)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                                            coaCategoryFilter === cat
                                                ? "bg-slate-900 text-white shadow-sm"
                                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                    >
                                        {cat === "ALL" ? "All Categories" : cat}
                                    </button>
                                ))}
                            </div>

                            <div className="w-full md:w-80">
                                <Input
                                    placeholder="Search Code, Name, Module, Description..."
                                    value={coaSearch}
                                    onChange={(e) => setCoaSearch(e.target.value)}
                                    className="text-xs bg-slate-50"
                                />
                            </div>
                        </div>

                        {/* CBS Module Usage Filter Strip */}
                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">CBS Module:</span>
                            {[
                                { code: "ALL", label: "All Modules", icon: "🌐" },
                                { code: "ACCOUNT", label: "Customer Accounts", icon: "💳" },
                                { code: "DEPOSIT_PRODUCT", label: "Deposit Products", icon: "💰" },
                                { code: "LOAN_PRODUCT", label: "Loan Portfolio", icon: "📑" },
                                { code: "TELLER", label: "Teller & Vault", icon: "🏧" },
                                { code: "FEES_CHARGES", label: "Fees & Charges", icon: "🏷️" },
                                { code: "INTEREST_INCOME", label: "Interest Income", icon: "📈" },
                                { code: "INTEREST_EXPENSE", label: "Interest Expense", icon: "📉" },
                                { code: "RECONCILIATION", label: "Settlement & Recon", icon: "⚖️" },
                                { code: "GENERAL", label: "General Ledger", icon: "🏢" },
                            ].map((m) => (
                                <button
                                    key={m.code}
                                    type="button"
                                    onClick={() => setCoaUsageFilter(m.code)}
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition ${
                                        coaUsageFilter === m.code
                                            ? "bg-indigo-600 text-white font-semibold shadow-sm"
                                            : "bg-slate-50 text-slate-600 hover:bg-slate-200/80 border border-slate-200/60"
                                    }`}
                                >
                                    <span>{m.icon}</span>
                                    <span>{m.label}</span>
                                </button>
                            ))}
                        </div>
                    </Card>

                    {/* COA Table */}
                    <Card className="overflow-hidden shadow-sm border border-slate-200">
                        {accountsLoading ? (
                            <div className="p-12"><Spinner label="Loading Chart of Accounts..." /></div>
                        ) : filteredAccounts.length === 0 ? (
                            <div className="p-12 text-center">
                                <Empty
                                    title="No Accounts in Chart of Accounts"
                                    description="Get started by creating a new account or automatically initializing the Standard CBS Chart of Accounts."
                                    action={
                                        <Button
                                            onClick={() => seedCOAMutation.mutate()}
                                            disabled={seedCOAMutation.isPending}
                                            className="bg-emerald-600 text-white text-xs mt-3"
                                        >
                                            🪄 Initialize Standard COA
                                        </Button>
                                    }
                                />
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-slate-50/90 text-slate-700 font-semibold border-b border-slate-200">
                                        <tr>
                                            <th className="py-3.5 px-4">Account Code</th>
                                            <th className="py-3.5 px-4">Account Title / Name</th>
                                            <th className="py-3.5 px-4">Category</th>
                                            <th className="py-3.5 px-4">CBS Module Usage</th>
                                            <th className="py-3.5 px-4">Account Type</th>
                                            <th className="py-3.5 px-4">Normal Balance</th>
                                            <th className="py-3.5 px-4 text-right">Current Balance</th>
                                            <th className="py-3.5 px-4 text-center">Postable</th>
                                            <th className="py-3.5 px-4 text-center">Status</th>
                                            <th className="py-3.5 px-4 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {filteredAccounts.map((acc) => {
                                            const isHeader = !acc.is_postable;
                                            const depth = accountDepthMap.get(acc.id) || 0;
                                            const usageInfo = getUsageBadgeInfo(acc.usage_type);
                                            return (
                                                <tr
                                                    key={acc.id}
                                                    className={`hover:bg-slate-50/70 transition ${
                                                        isHeader
                                                            ? depth === 0
                                                                ? "bg-slate-100/70 font-black text-slate-900 border-t border-slate-200"
                                                                : "bg-slate-50/60 font-bold text-slate-900"
                                                            : "text-slate-700"
                                                    }`}
                                                >
                                                    <td className="py-3 px-4 font-mono font-bold tracking-tight">
                                                        <div
                                                            className="flex items-center gap-1.5"
                                                            style={{ paddingLeft: `${depth * 20}px` }}
                                                        >
                                                            {depth > 0 && (
                                                                <span className="text-indigo-400 font-black text-xs select-none">
                                                                    ↳
                                                                </span>
                                                            )}
                                                            <span className={
                                                                isHeader
                                                                    ? depth === 0
                                                                        ? "text-indigo-700 text-sm font-black"
                                                                        : "text-indigo-600 font-bold"
                                                                    : "text-slate-800 font-semibold"
                                                            }>
                                                                {acc.code}
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <div className="flex flex-col">
                                                            <div className="flex items-center gap-2">
                                                                <span className={isHeader ? "text-sm font-bold text-slate-900" : "font-medium text-slate-800"}>
                                                                    {acc.name}
                                                                </span>
                                                                {isHeader && (
                                                                    <span className={`text-[10px] uppercase font-bold px-1.5 py-0.5 rounded ${
                                                                        depth === 0
                                                                            ? "bg-indigo-700 text-white"
                                                                            : "bg-indigo-100 text-indigo-700 border border-indigo-200"
                                                                    }`}>
                                                                        {depth === 0 ? "Root Header" : `Sub-Header (Lvl ${depth + 1})`}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            {acc.description && (
                                                                <span className="text-[11px] text-slate-400 truncate max-w-sm">
                                                                    {acc.description}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <Badge color={getCategoryBadgeColor(acc.account_category_code)}>
                                                            {acc.account_category_code}
                                                        </Badge>
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border ${usageInfo.color}`}>
                                                            <span>{usageInfo.icon}</span>
                                                            <span>{usageInfo.label}</span>
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-slate-600 font-medium">
                                                        {getGLAccountTypeLabel(acc.account_type_code).split(" - ")[1] || acc.account_type_code}
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                                                            acc.normal_balance_code === "DEBIT"
                                                                ? "bg-blue-50 text-blue-700 border border-blue-200"
                                                                : "bg-amber-50 text-amber-700 border border-amber-200"
                                                        }`}>
                                                            {acc.normal_balance_code} (DR/CR)
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-right font-mono">
                                                        <div className="flex flex-col items-end">
                                                            <span className={`text-sm tracking-tight ${
                                                                !acc.is_postable
                                                                    ? depth === 0
                                                                        ? "font-black text-slate-900 text-[15px]"
                                                                        : "font-bold text-slate-800"
                                                                    : Number(acc.balance || 0) > 0
                                                                    ? (acc.normal_balance_code === "DEBIT" ? "font-bold text-blue-700" : "font-bold text-emerald-700")
                                                                    : Number(acc.balance || 0) < 0
                                                                    ? "font-black text-rose-600"
                                                                    : "font-medium text-slate-400"
                                                            }`}>
                                                                {formatBalance(acc.balance, acc.currency_code || "RWF")}
                                                            </span>
                                                            {!acc.is_postable && (
                                                                <span className="inline-flex items-center gap-0.5 text-[9px] font-sans font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 rounded mt-0.5 tracking-tight">
                                                                    <span>∑</span>
                                                                    <span>Rollup Total</span>
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4 text-center">
                                                        {acc.is_postable ? (
                                                             <span className="text-emerald-600 font-semibold bg-emerald-50 px-2 py-0.5 rounded text-[10px] border border-emerald-200">
                                                                Posting Account
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded text-[10px] border border-slate-200">
                                                                Header Summary
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-4 text-center">
                                                        <Badge color={acc.is_active ? "green" : "red"}>
                                                            {acc.is_active ? "Active" : "Inactive"}
                                                        </Badge>
                                                    </td>
                                                    <td className="py-3 px-4 text-right">
                                                        {canEditAccount && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenEditAccount(acc)}
                                                                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1 rounded-md transition inline-flex items-center gap-1 cursor-pointer"
                                                                title="Edit GL Account"
                                                            >
                                                                <span>✏️</span>
                                                                <span>Edit</span>
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ============================================================ */}
            {/* TAB 2: JOURNAL ENTRIES                                       */}
            {/* ============================================================ */}
            {activeTab === "journal" && (
                <div className="space-y-4">
                    {/* Filter Bar */}
                    <Card className="p-4 bg-white shadow-sm border border-slate-200/80">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <span className="text-xs font-semibold text-slate-500 uppercase">Filter Status:</span>
                                <div className="flex flex-wrap items-center gap-2">
                                    {["", "POSTED", "DRAFT", "REVERSED"].map((st) => (
                                        <button
                                            key={st}
                                            type="button"
                                            onClick={() => setJeStatusFilter(st)}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                                                jeStatusFilter === st
                                                    ? "bg-slate-900 text-white"
                                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                            }`}
                                        >
                                            {st === "" ? "All Entries" : st}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <Button
                                onClick={() => {
                                    setJeForm({
                                        entry_date: new Date().toISOString().split("T")[0],
                                        description: "",
                                        currency_code: "RWF",
                                        auto_post: true,
                                        lines: [
                                            { gl_account_id: "", debit_amount: "", credit_amount: "", narrative: "", cost_center: "" },
                                            { gl_account_id: "", debit_amount: "", credit_amount: "", narrative: "", cost_center: "" },
                                        ],
                                    });
                                    setShowNewJEModal(true);
                                }}
                                className="bg-indigo-600 text-white text-xs py-2 px-4 shadow-sm"
                            >
                                <span>➕ Post New Journal Entry</span>
                            </Button>
                        </div>
                    </Card>

                    {/* Journal Entries Table */}
                    <Card className="overflow-hidden shadow-sm border border-slate-200">
                        {jeLoading ? (
                            <div className="p-12"><Spinner label="Loading Journal Entries..." /></div>
                        ) : journalEntries.length === 0 ? (
                            <div className="p-12 text-center">
                                <Empty
                                    title="No Journal Entries Found"
                                    description="Post your first balanced manual or system double-entry transaction to record transactions."
                                />
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-slate-50/90 text-slate-700 font-semibold border-b border-slate-200">
                                        <tr>
                                            <th className="py-3.5 px-4">Entry Number</th>
                                            <th className="py-3.5 px-4">Date</th>
                                            <th className="py-3.5 px-4">Description / Reference</th>
                                            <th className="py-3.5 px-4">Lines</th>
                                            <th className="py-3.5 px-4">Total Debits</th>
                                            <th className="py-3.5 px-4">Total Credits</th>
                                            <th className="py-3.5 px-4 text-center">Status</th>
                                            <th className="py-3.5 px-4 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {journalEntries.map((je) => {
                                            const totDr = je.lines?.reduce((s, l) => s + (parseFloat(String(l.debit_amount)) || 0), 0) ?? 0;
                                            const totCr = je.lines?.reduce((s, l) => s + (parseFloat(String(l.credit_amount)) || 0), 0) ?? 0;
                                            return (
                                                <tr key={je.id} className="hover:bg-slate-50/70 transition text-slate-700">
                                                    <td className="py-3 px-4 font-mono font-bold text-indigo-600">
                                                        {je.entry_number}
                                                    </td>
                                                    <td className="py-3 px-4 text-slate-600">
                                                        {je.entry_date}
                                                    </td>
                                                    <td className="py-3 px-4 font-medium text-slate-800 max-w-xs truncate">
                                                        {je.description || "—"}
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded text-[11px] font-semibold">
                                                            {je.lines?.length || 0} lines
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 font-bold text-blue-900 font-mono">
                                                        {formatMoney(totDr, je.currency_code)}
                                                    </td>
                                                    <td className="py-3 px-4 font-bold text-emerald-900 font-mono">
                                                        {formatMoney(totCr, je.currency_code)}
                                                    </td>
                                                    <td className="py-3 px-4 text-center">
                                                        <Badge
                                                            color={
                                                                je.status_code === "POSTED"
                                                                    ? "green"
                                                                    : je.status_code === "REVERSED"
                                                                    ? "red"
                                                                    : "gray"
                                                            }
                                                        >
                                                            {je.status_code}
                                                        </Badge>
                                                    </td>
                                                    <td className="py-3 px-4 text-right">
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedJE(je)}
                                                            className="text-indigo-600 hover:text-indigo-800 font-semibold text-xs underline"
                                                        >
                                                            View Details
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ============================================================ */}
            {/* TAB 3: TRIAL BALANCE REPORT (REMASTERED)                     */}
            {/* ============================================================ */}
            {activeTab === "trial" && (
                <div className="space-y-5">
                    {/* Header, Quick Presets & Export Actions Bar */}
                    <Card className="p-5 bg-white shadow-sm border border-slate-200/90 rounded-2xl">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                            <div className="flex items-center gap-3.5">
                                <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-600 via-teal-600 to-emerald-500 text-white flex items-center justify-center text-xl shadow-md shadow-indigo-600/20 shrink-0">
                                    ⚖️
                                </div>
                                <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h2 className="text-base font-black text-slate-900 tracking-tight">
                                            General Ledger Trial Balance
                                        </h2>
                                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
                                            tbStats?.isBalanced
                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                : "bg-rose-50 text-rose-700 border-rose-200"
                                        }`}>
                                            {tbStats?.isBalanced ? "✅ In Equilibrium" : "⚠️ Out of Balance"}
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Real-time double-entry equilibrium verification across all Chart of Accounts. Total Debits must mathematically match Total Credits.
                                    </p>
                                </div>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center flex-wrap gap-2">
                                <Button
                                    variant="secondary"
                                    onClick={() => refetchTb()}
                                    disabled={tbLoading || tbFetching}
                                    className="text-xs py-2 px-3 bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200 flex items-center gap-1.5"
                                >
                                    <span className={tbFetching ? "animate-spin" : ""}>🔄</span>
                                    <span>Refresh</span>
                                </Button>
                                <Button
                                    variant="ghost"
                                    onClick={() => window.print()}
                                    className="text-xs py-2 px-3 border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center gap-1.5"
                                >
                                    <span>🖨️</span>
                                    <span>Print</span>
                                </Button>
                                <Button
                                    variant="ghost"
                                    onClick={downloadTrialBalanceCSV}
                                    className="text-xs py-2 px-3 border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center gap-1.5"
                                >
                                    <span>📥</span>
                                    <span>Export CSV</span>
                                </Button>
                                <Button
                                    onClick={() =>
                                        window.open(
                                            `${ReportsAPI.exportHtmlUrl("REP_TRIAL_BALANCE")}?institution_id=${selectedInstId}&as_of_date=${trialBalanceDate}`,
                                            "_blank"
                                        )
                                    }
                                    className="text-xs py-2 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs flex items-center gap-1.5 font-semibold"
                                >
                                    <span>↗️</span>
                                    <span>Official Report</span>
                                </Button>
                            </div>
                        </div>

                        {/* Date Controls & Quick Presets */}
                        <div className="pt-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                            <div className="flex items-center gap-2.5">
                                <span className="font-bold text-slate-600 uppercase tracking-wider text-[11px]">As of Date:</span>
                                <Input
                                    type="date"
                                    value={trialBalanceDate}
                                    onChange={(e) => setTrialBalanceDate(e.target.value)}
                                    className="w-44 text-xs font-semibold bg-slate-50 border-slate-200/90 text-slate-900 rounded-xl"
                                />
                            </div>

                            {/* Date Presets */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider mr-1">Presets:</span>
                                {[
                                    { id: "today", label: "Today" },
                                    { id: "yesterday", label: "Yesterday" },
                                    { id: "this_month", label: "Month End" },
                                    { id: "last_month", label: "Prev Month" },
                                    { id: "ytd", label: "Current YTD" },
                                ].map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => handleSetTbPreset(p.id as any)}
                                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </Card>

                    {/* Executive Double-Entry Equilibrium KPI Strip */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                        {/* 1. Total Debits */}
                        <Card className="p-4 bg-white border border-slate-200/90 border-t-4 border-t-teal-500 shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm">
                            <div className="flex items-center justify-between text-[11px] font-bold text-teal-700 uppercase tracking-wider mb-1">
                                <span>Total Debits (DR)</span>
                                <span>📥</span>
                            </div>
                            <div className="text-xl font-black font-mono tracking-tight text-slate-900 mt-0.5 truncate">
                                {tbLoading ? "..." : formatBalance(tbStats?.totalDr || 0)}
                            </div>
                            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500 font-medium">
                                <span>Assets & Expenses</span>
                                <span className="font-bold text-teal-700">{tbStats?.drAccountsCount ?? 0} DR Accounts</span>
                            </div>
                        </Card>

                        {/* 2. Total Credits */}
                        <Card className="p-4 bg-white border border-slate-200/90 border-t-4 border-t-indigo-500 shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm">
                            <div className="flex items-center justify-between text-[11px] font-bold text-indigo-700 uppercase tracking-wider mb-1">
                                <span>Total Credits (CR)</span>
                                <span>📤</span>
                            </div>
                            <div className="text-xl font-black font-mono tracking-tight text-slate-900 mt-0.5 truncate">
                                {tbLoading ? "..." : formatBalance(tbStats?.totalCr || 0)}
                            </div>
                            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500 font-medium">
                                <span>Liab, Equity & Revenue</span>
                                <span className="font-bold text-indigo-700">{tbStats?.crAccountsCount ?? 0} CR Accounts</span>
                            </div>
                        </Card>

                        {/* 3. Equilibrium Status */}
                        <Card className={`p-4 bg-white border shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm ${
                            tbStats?.isBalanced
                                ? "border-slate-200/90 border-t-4 border-t-emerald-500"
                                : "border-rose-200 border-t-4 border-t-rose-500 animate-pulse"
                        }`}>
                            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider mb-1">
                                <span className={tbStats?.isBalanced ? "text-emerald-700" : "text-rose-700"}>
                                    Equilibrium
                                </span>
                                <span>{tbStats?.isBalanced ? "⚖️" : "🚨"}</span>
                            </div>
                            <div className={`text-xl font-black tracking-tight mt-0.5 truncate ${
                                tbStats?.isBalanced ? "text-emerald-700 font-mono" : "text-rose-700 font-mono"
                            }`}>
                                {tbLoading ? "..." : tbStats?.isBalanced ? "100% Balanced" : "Imbalance Detected"}
                            </div>
                            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] font-mono font-bold">
                                <span className="text-slate-500">Variance:</span>
                                <span className={tbStats?.isBalanced ? "text-emerald-700" : "text-rose-700"}>
                                    {formatBalance(tbStats?.variance || 0)}
                                </span>
                            </div>
                        </Card>

                        {/* 4. Active Accounts */}
                        <Card className="p-4 bg-white border border-slate-200/90 border-t-4 border-t-blue-500 shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm">
                            <div className="flex items-center justify-between text-[11px] font-bold text-blue-700 uppercase tracking-wider mb-1">
                                <span>Account Coverage</span>
                                <span>📊</span>
                            </div>
                            <div className="text-xl font-black font-mono tracking-tight text-slate-900 mt-0.5">
                                {tbLoading ? "..." : `${tbStats?.nonZeroCount ?? 0} / ${tbStats?.totalAccounts ?? 0}`}
                            </div>
                            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500 font-medium">
                                <span>Non-Zero vs Total</span>
                                <span className="font-bold text-blue-700 font-mono">
                                    {tbStats?.totalAccounts ? Math.round(((tbStats.nonZeroCount || 0) / tbStats.totalAccounts) * 100) : 0}% Active
                                </span>
                            </div>
                        </Card>

                        {/* 5. Classification Mix */}
                        <Card className="p-4 bg-white border border-slate-200/90 border-t-4 border-t-purple-500 shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm">
                            <div className="flex items-center justify-between text-[11px] font-bold text-purple-700 uppercase tracking-wider mb-1">
                                <span>Classification Mix</span>
                                <span>🗂️</span>
                            </div>
                            <div className="grid grid-cols-2 gap-1 text-[11px] font-mono mt-1 font-semibold text-slate-700">
                                <div>Ast: <span className="text-teal-700 font-bold">{tbStats?.byCat?.ASSET?.count ?? 0}</span></div>
                                <div>Liab: <span className="text-amber-700 font-bold">{tbStats?.byCat?.LIABILITY?.count ?? 0}</span></div>
                                <div>Eq: <span className="text-purple-700 font-bold">{tbStats?.byCat?.EQUITY?.count ?? 0}</span></div>
                                <div>Rev: <span className="text-emerald-700 font-bold">{tbStats?.byCat?.REVENUE?.count ?? 0}</span></div>
                            </div>
                            <div className="mt-1.5 pt-1.5 border-t border-slate-100 text-[10px] text-slate-500 font-medium">
                                Exp: <span className="text-rose-700 font-bold font-mono">{tbStats?.byCat?.EXPENSE?.count ?? 0}</span> Accounts
                            </div>
                        </Card>
                    </div>

                    {/* Interactive Search, Category Filters & View Mode Bar */}
                    <Card className="p-4 bg-white shadow-xs border border-slate-200/90 rounded-2xl space-y-3">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                            {/* Category Filter Pills */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                {[
                                    { key: "ALL", label: "All Accounts", count: tbStats?.totalAccounts ?? 0 },
                                    { key: "ASSET", label: "🏛️ Assets (1000s)", count: tbStats?.byCat?.ASSET?.count ?? 0 },
                                    { key: "LIABILITY", label: "🏦 Liabilities (2000s)", count: tbStats?.byCat?.LIABILITY?.count ?? 0 },
                                    { key: "EQUITY", label: "💎 Equity (3000s)", count: tbStats?.byCat?.EQUITY?.count ?? 0 },
                                    { key: "REVENUE", label: "📈 Revenue (4000s)", count: tbStats?.byCat?.REVENUE?.count ?? 0 },
                                    { key: "EXPENSE", label: "📉 Expenses (5000s)", count: tbStats?.byCat?.EXPENSE?.count ?? 0 },
                                ].map((tab) => (
                                    <button
                                        key={tab.key}
                                        type="button"
                                        onClick={() => setTbCategoryFilter(tab.key)}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                                            tbCategoryFilter === tab.key
                                                ? "bg-indigo-600 text-white shadow-xs"
                                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                    >
                                        <span>{tab.label}</span>
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                                            tbCategoryFilter === tab.key ? "bg-indigo-700/80 text-white" : "bg-slate-200 text-slate-700"
                                        }`}>
                                            {tab.count}
                                        </span>
                                    </button>
                                ))}
                            </div>

                            {/* View Mode Toggle */}
                            <div className="flex items-center gap-2 self-start md:self-auto">
                                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Layout:</span>
                                <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                                    <button
                                        type="button"
                                        onClick={() => setTbViewMode("grouped")}
                                        className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 ${
                                            tbViewMode === "grouped"
                                                ? "bg-white text-indigo-700 shadow-2xs"
                                                : "text-slate-600 hover:text-slate-900"
                                        }`}
                                    >
                                        <span>🗂️</span> Grouped
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTbViewMode("flat")}
                                        className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 ${
                                            tbViewMode === "flat"
                                                ? "bg-white text-indigo-700 shadow-2xs"
                                                : "text-slate-600 hover:text-slate-900"
                                        }`}
                                    >
                                        <span>📋</span> Flat List
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Search and Zero-Balance Toggle */}
                        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                            <div className="relative flex-1 max-w-md">
                                <span className="absolute left-3 top-2.5 text-slate-400">🔍</span>
                                <Input
                                    type="text"
                                    placeholder="Filter by account code (e.g. 1010) or account title..."
                                    value={tbSearchQuery}
                                    onChange={(e) => setTbSearchQuery(e.target.value)}
                                    className="pl-8 text-xs bg-slate-50 border-slate-200 w-full rounded-xl"
                                />
                            </div>

                            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={tbHideZeroBalances}
                                    onChange={(e) => setTbHideZeroBalances(e.target.checked)}
                                    className="w-4 h-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500"
                                />
                                <span className="font-semibold text-slate-700 text-xs">
                                    Suppress Zero-Balance Accounts
                                </span>
                            </label>
                        </div>
                    </Card>

                    {/* Trial Balance Main Document Table */}
                    <Card className="printable-document overflow-hidden shadow-sm border border-slate-200/90 bg-white rounded-2xl">
                        {tbLoading ? (
                            <div className="p-14 text-center">
                                <Spinner label="Calculating real-time General Ledger Trial Balance..." />
                            </div>
                        ) : !trialBalance || filteredTbItems.length === 0 ? (
                            <div className="p-14 text-center">
                                <Empty
                                    title="No Accounts Found"
                                    description={
                                        tbSearchQuery || tbHideZeroBalances || tbCategoryFilter !== "ALL"
                                            ? "No accounts match your current filter parameters. Try clearing the search or filters."
                                            : "Post transactions or initialize the Chart of Accounts to generate the Trial Balance."
                                    }
                                />
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-slate-50 text-slate-700 font-extrabold border-b border-slate-200/90 select-none">
                                        <tr>
                                            <th className="py-3 px-4 w-32">Account Code</th>
                                            <th className="py-3 px-4">Account Title / Line Item</th>
                                            <th className="py-3 px-3 text-center w-28">Category</th>
                                            <th className="py-3 px-3 text-center w-28">Normal Side</th>
                                            <th className="py-3 px-4 text-right w-40">Debit Total (DR)</th>
                                            <th className="py-3 px-4 text-right w-40">Credit Total (CR)</th>
                                            <th className="py-3 px-4 text-right w-44">Net Balance (RWF)</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-slate-700">
                                        {tbViewMode === "grouped" ? (
                                            [
                                                { key: "ASSET", label: "1. ASSETS & LIQUIDITY RESOURCES (1000s)", color: "teal", icon: "🏛️" },
                                                { key: "LIABILITY", label: "2. LIABILITIES & CUSTOMER DEPOSITS (2000s)", color: "amber", icon: "🏦" },
                                                { key: "EQUITY", label: "3. SHAREHOLDERS' EQUITY & CAPITAL (3000s)", color: "purple", icon: "💎" },
                                                { key: "REVENUE", label: "4. OPERATING REVENUE & FEE INCOME (4000s)", color: "emerald", icon: "📈" },
                                                { key: "EXPENSE", label: "5. OPERATING OVERHEADS & EXPENSES (5000s)", color: "rose", icon: "📉" },
                                            ].map((group) => {
                                                const groupItems = filteredTbItems.filter(
                                                    (it) => String(it.category || "").toUpperCase() === group.key
                                                );
                                                if (groupItems.length === 0) return null;

                                                const groupDr = groupItems.reduce((acc, it) => acc + Number(it.debit_balance || 0), 0);
                                                const groupCr = groupItems.reduce((acc, it) => acc + Number(it.credit_balance || 0), 0);
                                                const groupNet = groupItems.reduce((acc, it) => acc + Number(it.net_balance || 0), 0);

                                                return (
                                                    <React.Fragment key={group.key}>
                                                        {/* Category Group Header Banner */}
                                                        <tr className="bg-slate-100/90 text-slate-900 font-extrabold text-xs border-y border-slate-200">
                                                            <td colSpan={7} className="py-2.5 px-4">
                                                                <div className="flex items-center justify-between">
                                                                    <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-900 font-extrabold text-xs tracking-wide shadow-2xs">
                                                                        <span>{group.icon}</span>
                                                                        <span>{group.label}</span>
                                                                    </span>
                                                                    <span className="text-[11px] font-mono text-slate-500 font-medium">
                                                                        {groupItems.length} Accounts
                                                                    </span>
                                                                </div>
                                                            </td>
                                                        </tr>

                                                        {/* Accounts in Category */}
                                                        {groupItems.map((it) => (
                                                            <tr
                                                                key={it.gl_account_id}
                                                                className="hover:bg-indigo-50/20 transition-colors"
                                                            >
                                                                <td className="py-2.5 px-4 font-mono font-bold text-slate-900">
                                                                    {it.code}
                                                                </td>
                                                                <td className="py-2.5 px-4 font-medium text-slate-800">
                                                                    {it.name}
                                                                </td>
                                                                <td className="py-2.5 px-3 text-center">
                                                                    <Badge color={getCategoryBadgeColor(it.category)}>
                                                                        {it.category}
                                                                    </Badge>
                                                                </td>
                                                                <td className="py-2.5 px-3 text-center">
                                                                    <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold font-mono ${
                                                                        it.normal_balance === "DEBIT"
                                                                            ? "bg-blue-50 text-blue-700 border border-blue-200"
                                                                            : "bg-purple-50 text-purple-700 border border-purple-200"
                                                                    }`}>
                                                                        {it.normal_balance}
                                                                    </span>
                                                                </td>
                                                                <td className="py-2.5 px-4 text-right font-mono font-medium text-slate-900">
                                                                    {Number(it.debit_balance || 0) > 0 ? (
                                                                        formatBalance(it.debit_balance)
                                                                    ) : (
                                                                        <span className="text-slate-300 font-normal">—</span>
                                                                    )}
                                                                </td>
                                                                <td className="py-2.5 px-4 text-right font-mono font-medium text-slate-900">
                                                                    {Number(it.credit_balance || 0) > 0 ? (
                                                                        formatBalance(it.credit_balance)
                                                                    ) : (
                                                                        <span className="text-slate-300 font-normal">—</span>
                                                                    )}
                                                                </td>
                                                                <td className={`py-2.5 px-4 text-right font-mono font-bold ${
                                                                    Number(it.net_balance || 0) < 0 ? "text-rose-600" : "text-slate-900"
                                                                }`}>
                                                                    {formatBalance(it.net_balance)}
                                                                </td>
                                                            </tr>
                                                        ))}

                                                        {/* Category Group Subtotal Row */}
                                                        <tr className="bg-slate-50 font-bold text-slate-900 border-t border-b border-slate-200">
                                                            <td colSpan={4} className="py-2.5 px-4 text-right uppercase text-[11px] font-black tracking-wider text-slate-600">
                                                                Subtotal — {group.label.split("(")[0].trim()}
                                                            </td>
                                                            <td className="py-2.5 px-4 text-right font-mono font-black text-teal-900 text-xs">
                                                                {formatBalance(groupDr)}
                                                            </td>
                                                            <td className="py-2.5 px-4 text-right font-mono font-black text-indigo-900 text-xs">
                                                                {formatBalance(groupCr)}
                                                            </td>
                                                            <td className="py-2.5 px-4 text-right font-mono font-black text-slate-900 text-xs">
                                                                {formatBalance(groupNet)}
                                                            </td>
                                                        </tr>
                                                    </React.Fragment>
                                                );
                                            })
                                        ) : (
                                            /* Flat List View */
                                            filteredTbItems.map((it) => (
                                                <tr
                                                    key={it.gl_account_id}
                                                    className="hover:bg-indigo-50/20 transition-colors"
                                                >
                                                    <td className="py-2.5 px-4 font-mono font-bold text-slate-900">
                                                        {it.code}
                                                    </td>
                                                    <td className="py-2.5 px-4 font-medium text-slate-800">
                                                        {it.name}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-center">
                                                        <Badge color={getCategoryBadgeColor(it.category)}>
                                                            {it.category}
                                                        </Badge>
                                                    </td>
                                                    <td className="py-2.5 px-3 text-center">
                                                        <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold font-mono ${
                                                            it.normal_balance === "DEBIT"
                                                                ? "bg-blue-50 text-blue-700 border border-blue-200"
                                                                : "bg-purple-50 text-purple-700 border border-purple-200"
                                                        }`}>
                                                            {it.normal_balance}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right font-mono font-medium text-slate-900">
                                                        {Number(it.debit_balance || 0) > 0 ? (
                                                            formatBalance(it.debit_balance)
                                                        ) : (
                                                            <span className="text-slate-300 font-normal">—</span>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right font-mono font-medium text-slate-900">
                                                        {Number(it.credit_balance || 0) > 0 ? (
                                                            formatBalance(it.credit_balance)
                                                        ) : (
                                                            <span className="text-slate-300 font-normal">—</span>
                                                        )}
                                                    </td>
                                                    <td className={`py-2.5 px-4 text-right font-mono font-bold ${
                                                        Number(it.net_balance || 0) < 0 ? "text-rose-600" : "text-slate-900"
                                                    }`}>
                                                        {formatBalance(it.net_balance)}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>

                                    {/* Grand Totals Footer with Dual-Underline Accounting Standards */}
                                    <tfoot className="bg-slate-900 text-white font-extrabold border-t-2 border-b-4 border-double border-slate-950">
                                        <tr>
                                            <td colSpan={4} className="py-3 px-4 text-right uppercase tracking-wider text-xs font-black text-slate-200">
                                                GRAND TOTALS (REAL-TIME EQUILIBRIUM):
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono text-sm font-black text-teal-300">
                                                {formatBalance(trialBalance.total_debit)}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono text-sm font-black text-indigo-300">
                                                {formatBalance(trialBalance.total_credit)}
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono text-sm font-black">
                                                {trialBalance.is_balanced ? (
                                                    <span className="text-emerald-400">
                                                        {formatBalance(0)} (Balanced)
                                                    </span>
                                                ) : (
                                                    <span className="text-rose-400">
                                                        Δ {formatBalance(
                                                            Number(trialBalance.total_debit || 0) - Number(trialBalance.total_credit || 0)
                                                        )}
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ============================================================ */}
            {/* TAB 4: GENERAL LEDGER AUDIT TRAIL                            */}
            {/* ============================================================ */}
            {activeTab === "ledger" && (
                <div className="space-y-4">
                    {/* Account Filter */}
                    <Card className="p-4 bg-white shadow-sm border border-slate-200/80">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <span className="text-xs font-semibold text-slate-600">Filter Account:</span>
                                <Select
                                    value={ledgerAccountFilter}
                                    onChange={(e) => setLedgerAccountFilter(e.target.value)}
                                    className="w-80 text-xs bg-slate-50"
                                >
                                    <option value="">All GL Accounts (Complete Audit Trail)</option>
                                    {accounts
                                        .filter((a) => a.is_postable)
                                        .map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.code} - {a.name} ({a.account_category_code})
                                            </option>
                                        ))}
                                </Select>
                            </div>
                            <div className="text-xs text-slate-500 font-medium">
                                Showing {ledgerEntries.length} posted ledger movements
                            </div>
                        </div>
                    </Card>

                    {/* Ledger Movements Table */}
                    <Card className="overflow-hidden shadow-sm border border-slate-200">
                        {ledgerLoading ? (
                            <div className="p-12"><Spinner label="Loading General Ledger entries..." /></div>
                        ) : ledgerEntries.length === 0 ? (
                            <div className="p-12 text-center">
                                <Empty
                                    title="No Ledger Postings Found"
                                    description="Posted journal entries will appear in this immutable transaction audit trail."
                                />
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-slate-50/90 text-slate-700 font-semibold border-b border-slate-200">
                                        <tr>
                                            <th className="py-3.5 px-4">Posting Date & Time</th>
                                            <th className="py-3.5 px-4">Entry #</th>
                                            <th className="py-3.5 px-4">Account Code & Name</th>
                                            <th className="py-3.5 px-4">Narrative</th>
                                            <th className="py-3.5 px-4 text-right">Debit (DR)</th>
                                            <th className="py-3.5 px-4 text-right">Credit (CR)</th>
                                            <th className="py-3.5 px-4 text-right">Signed Impact</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {ledgerEntries.map((row) => (
                                            <tr key={row.id} className="hover:bg-slate-50/70 transition text-slate-700">
                                                <td className="py-3 px-4 font-medium text-slate-500">
                                                    {new Date(row.posted_at).toLocaleString()}
                                                </td>
                                                <td className="py-3 px-4 font-mono font-bold text-indigo-600">
                                                    {row.entry_number}
                                                </td>
                                                <td className="py-3 px-4 font-semibold text-slate-900">
                                                    <span className="font-mono text-indigo-700 mr-1.5">{row.account_code}</span>
                                                    <span>{row.account_name}</span>
                                                </td>
                                                <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                                                    {row.narrative || "—"}
                                                </td>
                                                <td className="py-3 px-4 text-right font-mono font-bold text-blue-900">
                                                    {parseFloat(String(row.debit_amount)) > 0
                                                        ? formatMoney(row.debit_amount, row.currency_code)
                                                        : "—"}
                                                </td>
                                                <td className="py-3 px-4 text-right font-mono font-bold text-emerald-900">
                                                    {parseFloat(String(row.credit_amount)) > 0
                                                        ? formatMoney(row.credit_amount, row.currency_code)
                                                        : "—"}
                                                </td>
                                                <td className={`py-3 px-4 text-right font-mono font-bold ${
                                                    parseFloat(String(row.signed_amount)) >= 0 ? "text-blue-700" : "text-emerald-700"
                                                }`}>
                                                    {formatMoney(row.signed_amount, row.currency_code)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ============================================================ */}
            {/* TAB 5: ACCOUNTING PERIODS                                    */}
            {/* ============================================================ */}
            {activeTab === "periods" && (
                <div className="space-y-4">
                    <div className="flex justify-between items-center bg-white p-4 rounded-xl border border-slate-200">
                        <div>
                            <h3 className="font-bold text-sm text-slate-900">Fiscal & Accounting Periods</h3>
                            <p className="text-xs text-slate-500">Manage open reporting periods and execute period-end closing snapshots.</p>
                        </div>
                        {canManagePeriods && (
                            <Button
                                onClick={() => {
                                    setPeriodForm({
                                        institution_id: selectedInstId,
                                        name: "",
                                        period_start: new Date().toISOString().split("T")[0],
                                        period_end: new Date(new Date().getFullYear(), 11, 31).toISOString().split("T")[0],
                                        status_code: "OPEN",
                                    });
                                    setShowPeriodModal(true);
                                }}
                                className="bg-indigo-600 text-white text-xs py-2 px-3.5"
                            >
                                <span>➕ Open New Period</span>
                            </Button>
                        )}
                    </div>

                    <Card className="overflow-hidden shadow-sm border border-slate-200">
                        {periodsLoading ? (
                            <div className="p-12"><Spinner label="Loading Accounting Periods..." /></div>
                        ) : periods.length === 0 ? (
                            <div className="p-12 text-center">
                                <Empty
                                    title="No Accounting Periods Defined"
                                    description="Create an open period covering today's date to allow journal postings."
                                />
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-slate-50/90 text-slate-700 font-semibold border-b border-slate-200">
                                        <tr>
                                            <th className="py-3.5 px-4">Period Name</th>
                                            <th className="py-3.5 px-4">Start Date</th>
                                            <th className="py-3.5 px-4">End Date</th>
                                            <th className="py-3.5 px-4 text-center">Status</th>
                                            <th className="py-3.5 px-4">Opened At</th>
                                            <th className="py-3.5 px-4">Closed At</th>
                                            <th className="py-3.5 px-4 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {periods.map((p) => (
                                            <tr key={p.id} className="hover:bg-slate-50/70 transition text-slate-700">
                                                <td className="py-3 px-4 font-bold text-slate-900">
                                                    {p.name}
                                                </td>
                                                <td className="py-3 px-4 text-slate-600 font-mono">
                                                    {p.period_start}
                                                </td>
                                                <td className="py-3 px-4 text-slate-600 font-mono">
                                                    {p.period_end}
                                                </td>
                                                <td className="py-3 px-4 text-center">
                                                    <Badge
                                                        color={
                                                            p.status_code === "OPEN"
                                                                ? "green"
                                                                : p.status_code === "CLOSED"
                                                                ? "gray"
                                                                : "red"
                                                        }
                                                    >
                                                        {p.status_code}
                                                    </Badge>
                                                </td>
                                                <td className="py-3 px-4 text-slate-500">
                                                    {p.opened_at ? new Date(p.opened_at).toLocaleDateString() : "—"}
                                                </td>
                                                <td className="py-3 px-4 text-slate-500">
                                                    {p.closed_at ? new Date(p.closed_at).toLocaleDateString() : "—"}
                                                </td>
                                                <td className="py-3 px-4 text-right">
                                                    {canManagePeriods && p.status_code === "OPEN" && (
                                                        <Button
                                                            variant="danger"
                                                            size="sm"
                                                            onClick={() => {
                                                                if (window.confirm(`Are you sure you want to close and snapshot period '${p.name}'?`)) {
                                                                    closePeriodMutation.mutate(p.id);
                                                                }
                                                            }}
                                                            disabled={closePeriodMutation.isPending}
                                                        >
                                                            Close Period
                                                        </Button>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ============================================================ */}
            {/* MODAL: CREATE CHART OF ACCOUNT                               */}
            {/* ============================================================ */}
            <Modal
                open={showCreateAccountModal}
                title="Create New GL Account"
                onClose={() => setShowCreateAccountModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createAccountMutation.mutate({
                            ...accountForm,
                            institution_id: selectedInstId,
                        });
                    }}
                    className="space-y-4 text-xs"
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Account Code (e.g., 1010)">
                            <Input
                                required
                                placeholder="e.g. 1010"
                                value={accountForm.code}
                                onChange={(e) => setAccountForm({ ...accountForm, code: e.target.value })}
                            />
                        </Field>

                        <Field label="Account Title / Name">
                            <Input
                                required
                                placeholder="e.g. Cash in Vault"
                                value={accountForm.name}
                                onChange={(e) => setAccountForm({ ...accountForm, name: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Category">
                            <Select
                                value={accountForm.account_category_code}
                                onChange={(e) => handleCategoryChange(e.target.value)}
                            >
                                {GL_ACCOUNT_CATEGORY_OPTIONS.map((c) => (
                                    <option key={c.code} value={c.code}>{c.label}</option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Account Type">
                            <Select
                                value={accountForm.account_type_code}
                                onChange={(e) => setAccountForm({ ...accountForm, account_type_code: e.target.value })}
                            >
                                {GL_ACCOUNT_TYPE_OPTIONS.map((t) => (
                                    <option key={t.code} value={t.code}>{t.label}</option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    {/* CBS Module Usage Mapping */}
                    <div className="p-3 bg-indigo-50/50 border border-indigo-100 rounded-xl space-y-1">
                        <Field
                            label="CBS Module Usage Mapping"
                            helpText="Choose which core banking subledger / module connects to this GL control account"
                        >
                            <Select
                                value={accountForm.usage_type || "GENERAL"}
                                onChange={(e) => setAccountForm({ ...accountForm, usage_type: e.target.value })}
                                className="font-semibold text-indigo-900 bg-white"
                            >
                                {GL_USAGE_TYPE_OPTIONS.map((u) => (
                                    <option key={u.code} value={u.code}>
                                        {u.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        <p className="text-[10px] text-indigo-700 italic">
                            💡 Subledgers (Customer Accounts, Deposit Products, Loan Portfolios, Teller Cash Vaults) will use this mapping to route automated double-entry postings.
                        </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Normal Balance">
                            <Select
                                value={accountForm.normal_balance_code}
                                onChange={(e) => setAccountForm({ ...accountForm, normal_balance_code: e.target.value })}
                            >
                                {DR_CR_OPTIONS.map((d) => (
                                    <option key={d.code} value={d.code}>{d.label}</option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Parent / Header Account (Optional)">
                            <Select
                                value={accountForm.parent_id || ""}
                                onChange={(e) => setAccountForm({ ...accountForm, parent_id: e.target.value || null })}
                            >
                                <option value="">None (Top-Level Category Header)</option>
                                <optgroup label="Header & Summary Accounts (Recommended for Grouping)">
                                    {hierarchicalAccounts
                                        .filter((a) => !a.is_postable)
                                        .map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.label}
                                            </option>
                                        ))}
                                </optgroup>
                                <optgroup label="All Other Sub-Accounts">
                                    {hierarchicalAccounts
                                        .filter((a) => a.is_postable)
                                        .map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.label}
                                            </option>
                                        ))}
                                </optgroup>
                            </Select>
                        </Field>
                    </div>

                    <Field label="Description (Optional)">
                        <Input
                            placeholder="Detailed description or accounting policy note"
                            value={accountForm.description || ""}
                            onChange={(e) => setAccountForm({ ...accountForm, description: e.target.value })}
                        />
                    </Field>

                    <div className="flex items-center gap-6 pt-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={accountForm.is_postable}
                                onChange={(e) => setAccountForm({ ...accountForm, is_postable: e.target.checked })}
                                className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="font-semibold text-slate-700">Is Postable (Accepts Journal Postings)</span>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={accountForm.is_active}
                                onChange={(e) => setAccountForm({ ...accountForm, is_active: e.target.checked })}
                                className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="font-semibold text-slate-700">Active</span>
                        </label>
                    </div>

                    {/* Hierarchy & Sub-Parent Guidance Callout */}
                    <div className="p-3 bg-indigo-50/70 rounded-xl border border-indigo-200/80 text-xs text-indigo-900 space-y-1.5">
                        <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                            <span>🌳</span>
                            <span>Multi-Level Hierarchy & Sub-Parents:</span>
                        </div>
                        <ul className="list-disc list-inside space-y-1 text-[11px] text-indigo-800/90 pl-1">
                            <li>
                                <strong>Sub-Account as a Parent / Group Node:</strong> To create an intermediate group (e.g. <em>100000 ASSETS ➔ 110000 Current Assets ➔ 111000 Cash & Bank</em>), select its parent and uncheck <strong>"Is Postable"</strong>. It will act as a parent for further sub-accounts.
                            </li>
                            <li>
                                <strong>Leaf / Posting Account:</strong> Leave <strong>"Is Postable"</strong> checked to allow direct double-entry postings (e.g. <em>111100 Main Vault Cash</em>).
                            </li>
                        </ul>
                    </div>

                    <div className="flex justify-end gap-3 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setShowCreateAccountModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={createAccountMutation.isPending}
                            className="bg-indigo-600 text-white"
                        >
                            {createAccountMutation.isPending ? "Saving..." : "Create GL Account"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: EDIT GL ACCOUNT                                       */}
            {/* ============================================================ */}
            <Modal
                open={showEditAccountModal}
                title={`Edit GL Account: ${editingAccount?.code || ""} - ${editingAccount?.name || ""}`}
                onClose={() => setShowEditAccountModal(false)}
            >
                <form onSubmit={handleEditAccountSubmit} className="space-y-4 text-xs">
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Account Code *">
                            <Input
                                required
                                placeholder="e.g. 111100"
                                value={editAccountForm.code || ""}
                                onChange={(e) => setEditAccountForm({ ...editAccountForm, code: e.target.value })}
                                className="font-mono font-bold"
                            />
                        </Field>

                        <Field label="Currency">
                            <Select
                                value={editAccountForm.currency_code || "RWF"}
                                onChange={(e) => setEditAccountForm({ ...editAccountForm, currency_code: e.target.value })}
                            >
                                <option value="RWF">RWF - Rwandan Franc</option>
                                <option value="USD">USD - US Dollar</option>
                                <option value="EUR">EUR - Euro</option>
                                <option value="GBP">GBP - British Pound</option>
                                <option value="UGX">UGX - Uganda Shilling</option>
                                <option value="TZS">TZS - Tanzania Shilling</option>
                                <option value="KES">KES - Kenyan Shilling</option>
                            </Select>
                        </Field>
                    </div>

                    <Field label="Account Name / Title *">
                        <Input
                            required
                            placeholder="e.g. Main Vault Cash (RWF)"
                            value={editAccountForm.name || ""}
                            onChange={(e) => setEditAccountForm({ ...editAccountForm, name: e.target.value })}
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Account Category">
                            <Select
                                value={editAccountForm.account_category_code || "ASSET"}
                                onChange={(e) => setEditAccountForm({ ...editAccountForm, account_category_code: e.target.value })}
                            >
                                <option value="ASSET">ASSET (Normal DR)</option>
                                <option value="LIABILITY">LIABILITY (Normal CR)</option>
                                <option value="EQUITY">EQUITY (Normal CR)</option>
                                <option value="REVENUE">REVENUE (Normal CR)</option>
                                <option value="EXPENSE">EXPENSE (Normal DR)</option>
                            </Select>
                        </Field>

                        <Field label="Account Type Classification">
                            <Select
                                value={editAccountForm.account_type_code || "CURRENT_ASSET"}
                                onChange={(e) => setEditAccountForm({ ...editAccountForm, account_type_code: e.target.value })}
                            >
                                {GL_ACCOUNT_TYPE_OPTIONS.map((t) => (
                                    <option key={t.code} value={t.code}>
                                        {t.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    {/* CBS Module Usage Mapping */}
                    <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-100 space-y-2">
                        <Field
                            label="CBS Subledger / Module Usage Type"
                            description="Determines which automated CBS subsystem (Accounts, Loans, Deposits, Vaults, Fees) maps to this GL account."
                        >
                            <Select
                                value={editAccountForm.usage_type || "GENERAL"}
                                onChange={(e) => setEditAccountForm({ ...editAccountForm, usage_type: e.target.value })}
                                className="font-semibold text-indigo-900 bg-white"
                            >
                                {GL_USAGE_TYPE_OPTIONS.map((u) => (
                                    <option key={u.code} value={u.code}>
                                        {u.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Normal Balance">
                            <Select
                                value={editAccountForm.normal_balance_code || "DEBIT"}
                                onChange={(e) => setEditAccountForm({ ...editAccountForm, normal_balance_code: e.target.value })}
                            >
                                {DR_CR_OPTIONS.map((d) => (
                                    <option key={d.code} value={d.code}>{d.label}</option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Parent / Header Account (Optional)">
                            <Select
                                value={editAccountForm.parent_id || ""}
                                onChange={(e) => setEditAccountForm({ ...editAccountForm, parent_id: e.target.value || null })}
                            >
                                <option value="">None (Top-Level Category Header)</option>
                                <optgroup label="Header & Summary Accounts (Recommended for Grouping)">
                                    {hierarchicalAccounts
                                        .filter((a) => !a.is_postable && a.id !== editingAccount?.id)
                                        .map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.label}
                                            </option>
                                        ))}
                                </optgroup>
                                <optgroup label="All Other Sub-Accounts">
                                    {hierarchicalAccounts
                                        .filter((a) => a.is_postable && a.id !== editingAccount?.id)
                                        .map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.label}
                                            </option>
                                        ))}
                                </optgroup>
                            </Select>
                        </Field>
                    </div>

                    <Field label="Description (Optional)">
                        <Input
                            placeholder="Detailed description or accounting policy note"
                            value={editAccountForm.description || ""}
                            onChange={(e) => setEditAccountForm({ ...editAccountForm, description: e.target.value })}
                        />
                    </Field>

                    <div className="flex items-center gap-6 pt-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={editAccountForm.is_postable ?? true}
                                onChange={(e) => setEditAccountForm({ ...editAccountForm, is_postable: e.target.checked })}
                                className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="font-semibold text-slate-700">Is Postable (Accepts Journal Postings)</span>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={editAccountForm.is_active ?? true}
                                onChange={(e) => setEditAccountForm({ ...editAccountForm, is_active: e.target.checked })}
                                className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="font-semibold text-slate-700">Active</span>
                        </label>
                    </div>

                    {/* Hierarchy & Sub-Parent Guidance Callout */}
                    <div className="p-3 bg-indigo-50/70 rounded-xl border border-indigo-200/80 text-xs text-indigo-900 space-y-1.5">
                        <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                            <span>🌳</span>
                            <span>Multi-Level Hierarchy & Sub-Parents:</span>
                        </div>
                        <ul className="list-disc list-inside space-y-1 text-[11px] text-indigo-800/90 pl-1">
                            <li>
                                <strong>Sub-Account as a Parent:</strong> Uncheck <strong>"Is Postable"</strong> to make this account a Group/Summary Header node that child sub-accounts can be nested underneath.
                            </li>
                            <li>
                                <strong>Direct Posting Leaf:</strong> Keep <strong>"Is Postable"</strong> checked to allow direct double-entry transactions and postings.
                            </li>
                        </ul>
                    </div>

                    <div className="flex justify-end gap-3 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setShowEditAccountModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={updateAccountMutation.isPending}
                            className="bg-indigo-600 text-white"
                        >
                            {updateAccountMutation.isPending ? "Updating..." : "Save Changes"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: POST DOUBLE-ENTRY JOURNAL ENTRY                       */}
            {/* ============================================================ */}
            <Modal
                open={showNewJEModal}
                title="Post New Journal Entry (Double-Entry Balanced)"
                onClose={() => setShowNewJEModal(false)}
            >
                <form onSubmit={handleSubmitJE} className="space-y-4 text-xs">
                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Entry Date">
                            <Input
                                type="date"
                                required
                                value={jeForm.entry_date}
                                onChange={(e) => setJeForm({ ...jeForm, entry_date: e.target.value })}
                            />
                        </Field>

                        <Field label="Currency">
                            <Select
                                value={jeForm.currency_code}
                                onChange={(e) => setJeForm({ ...jeForm, currency_code: e.target.value })}
                            >
                                {currencies.map((c) => (
                                    <option key={c.code} value={c.code}>{c.code} - {c.name}</option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Posting Mode">
                            <label className="flex items-center gap-2 mt-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={jeForm.auto_post}
                                    onChange={(e) => setJeForm({ ...jeForm, auto_post: e.target.checked })}
                                    className="rounded text-indigo-600 focus:ring-indigo-500"
                                />
                                <span className="font-semibold text-slate-800">Auto-Post Immediately</span>
                            </label>
                        </Field>
                    </div>

                    <Field label="Description / Transaction Narrative">
                        <Input
                            required
                            placeholder="e.g. End of day cash replenishment from central vault"
                            value={jeForm.description}
                            onChange={(e) => setJeForm({ ...jeForm, description: e.target.value })}
                        />
                    </Field>

                    {/* Multi-Line Double Entry Builder */}
                    <div className="space-y-2 border-t pt-3">
                        <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                                Journal Entry Lines
                            </span>
                            <button
                                type="button"
                                onClick={handleAddJELine}
                                className="text-indigo-600 hover:text-indigo-800 font-bold text-xs flex items-center gap-1"
                            >
                                <span>➕</span> Add Line
                            </button>
                        </div>

                        <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                            {jeForm.lines.map((line, idx) => (
                                <div
                                    key={idx}
                                    className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-lg border border-slate-200"
                                >
                                    <div className="col-span-5">
                                        <Select
                                            required
                                            value={line.gl_account_id}
                                            onChange={(e) => handleJELineChange(idx, "gl_account_id", e.target.value)}
                                            className="text-xs bg-white"
                                        >
                                            <option value="">-- Select GL Account --</option>
                                            {accounts
                                                .filter((a) => a.is_postable)
                                                .map((a) => (
                                                    <option key={a.id} value={a.id}>
                                                        {a.code} - {a.name} ({a.account_category_code})
                                                    </option>
                                                ))}
                                        </Select>
                                    </div>

                                    <div className="col-span-3">
                                        <Input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            placeholder="Debit (DR)"
                                            value={line.debit_amount}
                                            onChange={(e) => handleJELineChange(idx, "debit_amount", e.target.value)}
                                            className="text-xs font-mono font-bold bg-white text-blue-900"
                                        />
                                    </div>

                                    <div className="col-span-3">
                                        <Input
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            placeholder="Credit (CR)"
                                            value={line.credit_amount}
                                            onChange={(e) => handleJELineChange(idx, "credit_amount", e.target.value)}
                                            className="text-xs font-mono font-bold bg-white text-emerald-900"
                                        />
                                    </div>

                                    <div className="col-span-1 text-center">
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveJELine(idx)}
                                            className="text-red-500 hover:text-red-700 font-bold text-sm"
                                            title="Remove line"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Real-time Double-Entry Balance Validator Bar */}
                        <div className={`p-3 rounded-xl flex items-center justify-between font-mono text-xs border ${
                            isJEBalanced
                                ? "bg-emerald-50 text-emerald-900 border-emerald-300"
                                : "bg-amber-50 text-amber-900 border-amber-300"
                        }`}>
                            <div className="flex items-center gap-4 font-bold">
                                <span>Total DR: <span className="text-blue-900">{totalJEDebits.toFixed(2)}</span></span>
                                <span>Total CR: <span className="text-emerald-900">{totalJECredits.toFixed(2)}</span></span>
                            </div>
                            <div>
                                {isJEBalanced ? (
                                    <span className="font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                                        ✅ In Equilibrium (Balanced)
                                    </span>
                                ) : (
                                    <span className="font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded">
                                        ⚠️ Difference: {Math.abs(totalJEDebits - totalJECredits).toFixed(2)}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-end gap-3 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setShowNewJEModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={createJEMutation.isPending || !isJEBalanced}
                            className={`text-white ${isJEBalanced ? "bg-indigo-600 hover:bg-indigo-700" : "bg-slate-400 cursor-not-allowed"}`}
                        >
                            {createJEMutation.isPending ? "Posting..." : jeForm.auto_post ? "Post Journal Entry" : "Save as Draft"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: JOURNAL ENTRY DETAIL & REVERSAL                       */}
            {/* ============================================================ */}
            {selectedJE && (
                <Modal
                    open={!!selectedJE}
                    title={`Journal Entry Details — ${selectedJE.entry_number}`}
                    onClose={() => setSelectedJE(null)}
                >
                    <div className="space-y-4 text-xs">
                        <div className="grid grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <div>
                                <span className="text-slate-500 block">Entry Date</span>
                                <span className="font-bold text-slate-800">{selectedJE.entry_date}</span>
                            </div>
                            <div>
                                <span className="text-slate-500 block">Status</span>
                                <Badge color={selectedJE.status_code === "POSTED" ? "green" : "red"}>
                                    {selectedJE.status_code}
                                </Badge>
                            </div>
                            <div>
                                <span className="text-slate-500 block">Currency</span>
                                <span className="font-bold text-slate-800">{selectedJE.currency_code}</span>
                            </div>
                        </div>

                        <div>
                            <span className="text-slate-500 font-semibold block mb-1">Description / Memo</span>
                            <div className="p-2.5 bg-white rounded-lg border border-slate-200 font-medium text-slate-800">
                                {selectedJE.description || "No memo recorded."}
                            </div>
                        </div>

                        {/* Breakdown of lines */}
                        <div>
                            <span className="text-slate-700 font-bold block mb-2 uppercase tracking-wider text-[11px]">
                                Entry Lines Breakdown
                            </span>
                            <div className="border border-slate-200 rounded-lg overflow-hidden">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-100 font-semibold text-slate-700">
                                        <tr>
                                            <th className="py-2 px-3">#</th>
                                            <th className="py-2 px-3">GL Account</th>
                                            <th className="py-2 px-3 text-right">Debit (DR)</th>
                                            <th className="py-2 px-3 text-right">Credit (CR)</th>
                                            <th className="py-2 px-3">Narrative</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {selectedJE.lines?.map((l) => {
                                            const acc = accounts.find((a) => a.id === l.gl_account_id);
                                            return (
                                                <tr key={l.id}>
                                                    <td className="py-2 px-3 text-slate-400 font-mono">{l.line_number}</td>
                                                    <td className="py-2 px-3 font-semibold text-slate-800">
                                                        <span className="font-mono text-indigo-600 mr-1">{acc?.code}</span>
                                                        <span>{acc?.name || "Account"}</span>
                                                    </td>
                                                    <td className="py-2 px-3 text-right font-mono font-bold text-blue-900">
                                                        {parseFloat(String(l.debit_amount)) > 0
                                                            ? formatMoney(l.debit_amount, selectedJE.currency_code)
                                                            : "—"}
                                                    </td>
                                                    <td className="py-2 px-3 text-right font-mono font-bold text-emerald-900">
                                                        {parseFloat(String(l.credit_amount)) > 0
                                                            ? formatMoney(l.credit_amount, selectedJE.currency_code)
                                                            : "—"}
                                                    </td>
                                                    <td className="py-2 px-3 text-slate-500">{l.narrative || "—"}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="flex justify-between items-center pt-3 border-t">
                            <div>
                                {selectedJE.status_code === "POSTED" && !selectedJE.is_reversal && (
                                    <Button
                                        variant="danger"
                                        size="sm"
                                        onClick={() => {
                                            setReverseReason("");
                                            setShowReverseModal(true);
                                        }}
                                    >
                                        Reverse Journal Entry
                                    </Button>
                                )}
                                {selectedJE.status_code === "DRAFT" && (
                                    <Button
                                        size="sm"
                                        className="bg-emerald-600 text-white"
                                        onClick={() => postJEMutation.mutate(selectedJE.id)}
                                        disabled={postJEMutation.isPending}
                                    >
                                        {postJEMutation.isPending ? "Posting..." : "Post to Ledger Now"}
                                    </Button>
                                )}
                            </div>
                            <Button variant="ghost" onClick={() => setSelectedJE(null)}>
                                Close
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* ============================================================ */}
            {/* MODAL: REVERSE JOURNAL ENTRY                                 */}
            {/* ============================================================ */}
            <Modal
                open={showReverseModal}
                title="Reverse Journal Entry"
                onClose={() => setShowReverseModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!selectedJE || !reverseReason.trim()) return;
                        reverseJEMutation.mutate({
                            entryId: selectedJE.id,
                            reason: reverseReason,
                        });
                    }}
                    className="space-y-4 text-xs"
                >
                    <p className="text-slate-600">
                        This action will post an inverse reversing journal entry swapping all Debits and Credits and mark the original entry as <strong>REVERSED</strong>.
                    </p>

                    <Field label="Reason for Reversal">
                        <Input
                            required
                            placeholder="e.g. Correction of incorrect cost center allocation"
                            value={reverseReason}
                            onChange={(e) => setReverseReason(e.target.value)}
                        />
                    </Field>

                    <div className="flex justify-end gap-3 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setShowReverseModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="danger"
                            disabled={reverseJEMutation.isPending || !reverseReason.trim()}
                        >
                            {reverseJEMutation.isPending ? "Reversing..." : "Confirm Reversal"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: OPEN ACCOUNTING PERIOD                                */}
            {/* ============================================================ */}
            <Modal
                open={showPeriodModal}
                title="Open New Accounting Period"
                onClose={() => setShowPeriodModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createPeriodMutation.mutate({
                            ...periodForm,
                            institution_id: selectedInstId,
                        });
                    }}
                    className="space-y-4 text-xs"
                >
                    <Field label="Period Name (e.g., FY 2026 Q1)">
                        <Input
                            required
                            placeholder="e.g. FY 2026 Q1 or Jan 2026"
                            value={periodForm.name}
                            onChange={(e) => setPeriodForm({ ...periodForm, name: e.target.value })}
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Period Start Date">
                            <Input
                                type="date"
                                required
                                value={periodForm.period_start}
                                onChange={(e) => setPeriodForm({ ...periodForm, period_start: e.target.value })}
                            />
                        </Field>

                        <Field label="Period End Date">
                            <Input
                                type="date"
                                required
                                value={periodForm.period_end}
                                onChange={(e) => setPeriodForm({ ...periodForm, period_end: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="flex justify-end gap-3 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setShowPeriodModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={createPeriodMutation.isPending}
                            className="bg-indigo-600 text-white"
                        >
                            {createPeriodMutation.isPending ? "Creating..." : "Open Period"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: REMASTER STANDARD CHART OF ACCOUNTS                   */}
            {/* ============================================================ */}
            <Modal
                open={showRemasterModal}
                title="✨ Remaster Standard Chart of Accounts"
                onClose={() => setShowRemasterModal(false)}
            >
                <div className="space-y-4 text-xs">
                    <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2">
                        <div className="flex items-center gap-2 font-bold text-emerald-950">
                            <span className="text-base">🏛️</span>
                            <span>Standard Core Banking Framework (Tier-1 Banking Structure)</span>
                        </div>
                        <p className="text-emerald-800 leading-relaxed">
                            This will align your Chart of Accounts with standard multi-tier banking practices:
                        </p>
                        <ul className="list-disc list-inside space-y-1 text-emerald-900 font-medium pl-1">
                            <li><strong>1000 ASSETS:</strong> Vault cash (1011), Tellers (1012, 1600), Central Bank (1020), Nostro (1030), Loans (1200), IFRS 9 ECL (1250), Fixed Assets (1500).</li>
                            <li><strong>2000 LIABILITIES:</strong> Demand Deposits (2010), Savings (2020), Fixed Term (2030), Interest Payable (2040), Taxes & Payables (2200).</li>
                            <li><strong>3000 EQUITY:</strong> Share Capital (3010), Statutory Reserves (3030), Retained Earnings (3050).</li>
                            <li><strong>4000 REVENUE:</strong> Loan Interest (4010), Fees & Commissions (4100), FX Gains (4140).</li>
                            <li><strong>5000 EXPENSES:</strong> Deposit Interest (5010), Salaries (5100), IT & Systems (5200), Premises (5300), IFRS 9 Impairment (5500).</li>
                        </ul>
                    </div>

                    <p className="text-slate-600">
                        🛡️ <strong>Zero Data Loss Guarantee:</strong> All existing account balances, till drawer linkages (such as <code>1601 teller-1</code>), and journal entry histories will be preserved and automatically organized under their parent headers.
                    </p>

                    <div className="flex justify-end gap-3 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setShowRemasterModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            disabled={seedCOAMutation.isPending}
                            onClick={() => {
                                seedCOAMutation.mutate(undefined, {
                                    onSuccess: () => {
                                        setShowRemasterModal(false);
                                        reconcileAllMutation.mutate();
                                    }
                                });
                            }}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-2"
                        >
                            <span>✨</span>
                            <span>{seedCOAMutation.isPending ? "Applying Structure..." : "Apply Remastered Structure"}</span>
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};
