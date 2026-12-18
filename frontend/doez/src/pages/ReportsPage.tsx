import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import "./Reports.css";
import {
    ReportsAPI,
    type ReportDefinition,
    type ReportDataResponse,
    type ReportLog,
    type ReportParameter,
} from "../api/reports";
import { useAuth, toast } from "../context";
import { useLanguage } from "../context/LanguageContext";
import { usePermissions } from "../hooks/usePermissions";
import { formatErrorMessage } from "../api/client";
import { InstitutionAPI } from "../api/institution";
import { downloadBrandedCSV } from "../utils/csvExport";

// Modular Remastered Components
import {
    type CategoryFilter,
    type DatePreset,
    type StudioTab,
    type SortDirection,
    type AccountingEquationSummary,
    type IncomeStatementSummary,
    type TrialBalanceEquality,
    CATEGORIES_CONFIG,
    calculatePresetDates,
} from "./reports/types";
import { printBankingStatement } from "./reports/statementPrinter";
import { ReportCatalogueSidebar } from "./reports/ReportCatalogueSidebar";
import { ReportFilterToolbar } from "./reports/ReportFilterToolbar";
import { ReportHeaderSummary } from "./reports/ReportHeaderSummary";
import { ReportVisualAnalytics } from "./reports/ReportVisualAnalytics";
import { ReportDataTable } from "./reports/ReportDataTable";
import { ReportAuditHistory } from "./reports/ReportAuditHistory";

export const ReportsPage: React.FC = () => {
    const { t } = useLanguage();
    const { user } = useAuth();
    const { hasPermission, isModuleSubscribed, isAdmin } = usePermissions();
    const [searchParams] = useSearchParams();
    const urlCategory = (searchParams.get("category") || "").toUpperCase() as CategoryFilter;

    // ── Catalog & Selection States ──
    const [definitions, setDefinitions] = useState<ReportDefinition[]>([]);
    const [selectedCode, setSelectedCode] = useState<string>("");
    const [activeCategory, setActiveCategory] = useState<CategoryFilter>(() =>
        ["ALL", "ACCOUNTING", "CUSTOMER", "LENDING", "OPERATIONS", "COMPLIANCE", "REGULATORY"].includes(urlCategory)
            ? urlCategory
            : "ALL"
    );

    useEffect(() => {
        if (urlCategory && ["ALL", "ACCOUNTING", "CUSTOMER", "LENDING", "OPERATIONS", "COMPLIANCE", "REGULATORY"].includes(urlCategory)) {
            setActiveCategory(urlCategory);
        }
    }, [urlCategory]);
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [isLoadingDefs, setIsLoadingDefs] = useState<boolean>(true);
    const [definitionLoadError, setDefinitionLoadError] = useState<string | null>(null);
    const [reportParameters, setReportParameters] = useState<ReportParameter[]>([]);
    const [parametersForCode, setParametersForCode] = useState<string>("");
    const [parameterLoadError, setParameterLoadError] = useState<string | null>(null);
    const [tellerOptions, setTellerOptions] = useState<Array<{ value: string; label: string }>>([]);
    const [isLoadingTellerOptions, setIsLoadingTellerOptions] = useState(false);
    const [tellerOptionsError, setTellerOptionsError] = useState<string | null>(null);
    const autoRunCodeRef = useRef<string>("");

    // ── Live Execution & View Mode States ──
    const [isExecuting, setIsExecuting] = useState<boolean>(false);
    const [reportData, setReportData] = useState<ReportDataResponse | null>(null);
    const [activeView, setActiveView] = useState<"STUDIO" | "HISTORY">("STUDIO");
    const [studioTab, setStudioTab] = useState<StudioTab>("TABLE");
    const [isFullScreen, setIsFullScreen] = useState<boolean>(false);
    const [copySuccess, setCopySuccess] = useState<boolean>(false);

    // ── Filters & Parameters ──
    const [activePreset, setActivePreset] = useState<DatePreset>("ALL_TIME");
    const [startDate, setStartDate] = useState<string>(() => calculatePresetDates("ALL_TIME").start);
    const [endDate, setEndDate] = useState<string>(() => calculatePresetDates("ALL_TIME").end);
    const [paramInputs, setParamInputs] = useState<Record<string, any>>({});

    // ── Table Sorting & Search ──
    const [sortColumn, setSortColumn] = useState<string | null>(null);
    const [sortDirection, setSortDirection] = useState<SortDirection>(null);
    const [tableSearch, setTableSearch] = useState<string>("");

    // ── Audit Runs ──
    const [runs, setRuns] = useState<ReportLog[]>([]);
    const [isLoadingRuns, setIsLoadingRuns] = useState<boolean>(false);

    // ── Dynamic Permission Evaluator ──
    const canAccessReport = useCallback(
        (d: ReportDefinition): boolean => {
            if (!user) return false;
            if (isAdmin) return true;

            // Module subscription boundary
            if (d.category_code === "ACCOUNTING" && !isModuleSubscribed("GL")) return false;
            if (d.category_code === "LENDING" && !isModuleSubscribed("LOANS") && !isModuleSubscribed("PROVISIONING")) return false;
            if (d.category_code === "CUSTOMER" && !isModuleSubscribed("ACCOUNTS") && !isModuleSubscribed("DEPOSITS") && !isModuleSubscribed("CLIENTS")) return false;
            if (d.category_code === "OPERATIONS" && !isModuleSubscribed("TELLER") && !isModuleSubscribed("BRANCHES")) return false;
            if ((d.category_code === "COMPLIANCE" || d.category_code === "REGULATORY") && !isModuleSubscribed("REPORTS") && !isModuleSubscribed("SYSTEM")) return false;

            const exactPerm = (d.required_permission || `REPORT_${d.code}_VIEW`).toUpperCase();
            if (hasPermission(exactPerm)) return true;
            if (hasPermission(`REPORT_${d.code}_VIEW`) || hasPermission(`REPORT_${d.code}`) || hasPermission(d.code)) return true;

            return false;
        },
        [user, isAdmin, isModuleSubscribed, hasPermission]
    );

    // Filter permitted definitions
    const permittedDefinitions = useMemo(() => {
        return definitions.filter(canAccessReport);
    }, [definitions, canAccessReport]);

    // Active Category Counts
    const categoryCounts = useMemo(() => {
        const counts: Record<string, number> = { ALL: permittedDefinitions.length };
        permittedDefinitions.forEach((d) => {
            counts[d.category_code] = (counts[d.category_code] || 0) + 1;
        });
        return counts;
    }, [permittedDefinitions]);

    // Filtered Definitions for Sidebar
    const filteredDefinitions = useMemo(() => {
        return permittedDefinitions.filter((d) => {
            if (activeCategory !== "ALL" && d.category_code !== activeCategory) return false;
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase();
                const matchName = d.name.toLowerCase().includes(q);
                const matchCode = d.code.toLowerCase().includes(q);
                const matchDesc = (d.description || "").toLowerCase().includes(q);
                return matchName || matchCode || matchDesc;
            }
            return true;
        });
    }, [permittedDefinitions, activeCategory, searchQuery]);

    // Group filtered definitions by category
    const groupedByCategory = useMemo(() => {
        const groups: Record<string, ReportDefinition[]> = {};
        filteredDefinitions.forEach((d) => {
            if (!groups[d.category_code]) groups[d.category_code] = [];
            groups[d.category_code].push(d);
        });
        return groups;
    }, [filteredDefinitions]);

    const selectedDef = useMemo(() => {
        return definitions.find((d) => d.code === selectedCode);
    }, [definitions, selectedCode]);

    const loadReportParameters = useCallback(async (reportId: string, reportCode: string) => {
        setParametersForCode("");
        setReportParameters([]);
        setParameterLoadError(null);
        setParamInputs({});
        try {
            const parameters = await ReportsAPI.listParameters(reportId);
            setReportParameters(parameters);
            setParamInputs(
                Object.fromEntries(
                    parameters
                        .filter((parameter) => parameter.default_value !== null && parameter.default_value !== undefined)
                        .map((parameter) => [parameter.name, parameter.default_value])
                )
            );
            setParametersForCode(reportCode);
        } catch (error) {
            console.error(`Failed to load parameters for report ${reportCode}`, error);
            setParameterLoadError(formatErrorMessage(error));
        }
    }, []);

    useEffect(() => {
        if (!selectedDef) {
            setReportParameters([]);
            setParametersForCode("");
            return;
        }
        void loadReportParameters(selectedDef.id, selectedDef.code);
    }, [selectedDef, loadReportParameters]);

    // ── Load Definitions ──
    const loadDefinitions = useCallback(async () => {
        setIsLoadingDefs(true);
        setDefinitionLoadError(null);
        try {
            const data = await ReportsAPI.listDefinitions({ active_only: true });
            setDefinitions(data);
        } catch (e) {
            console.error("Failed to load report definitions", e);
            setDefinitionLoadError(formatErrorMessage(e));
        } finally {
            setIsLoadingDefs(false);
        }
    }, []);

    useEffect(() => {
        loadDefinitions();
    }, [loadDefinitions]);

    useEffect(() => {
        if (selectedCode !== "REP_VAULT_CASH_MOVEMENT") {
            setTellerOptions([]);
            setTellerOptionsError(null);
            return;
        }

        let isCurrent = true;
        setIsLoadingTellerOptions(true);
        setTellerOptionsError(null);
        InstitutionAPI.listStaffUsers({
            institution_id: user?.institution_id || undefined,
            is_active: true,
        })
            .then((staff) => {
                if (!isCurrent) return;
                setTellerOptions(
                    staff
                        .map((person) => ({
                            value: person.id,
                            label: person.full_name && person.full_name !== person.username
                                ? `${person.full_name} (@${person.username})`
                                : person.username,
                        }))
                        .sort((a, b) => a.label.localeCompare(b.label))
                );
            })
            .catch((error) => {
                console.error("Failed to load teller users for vault cash movement report", error);
                if (isCurrent) setTellerOptionsError(formatErrorMessage(error));
            })
            .finally(() => {
                if (isCurrent) setIsLoadingTellerOptions(false);
            });

        return () => {
            isCurrent = false;
        };
    }, [selectedCode, user?.institution_id]);

    // Auto-select first permitted report when catalogue or category changes
    useEffect(() => {
        if (filteredDefinitions.length > 0 && !filteredDefinitions.some((d) => d.code === selectedCode)) {
            setSelectedCode(filteredDefinitions[0].code);
        } else if (!selectedCode && permittedDefinitions.length > 0) {
            setSelectedCode(permittedDefinitions[0].code);
        }
    }, [selectedCode, filteredDefinitions, permittedDefinitions]);

    // ── Load Audit Runs ──
    const loadAuditRuns = useCallback(async () => {
        setIsLoadingRuns(true);
        try {
            const data = await ReportsAPI.listRuns({ limit: 100 });
            setRuns(data);
        } catch (e) {
            console.error("Failed to load report runs", e);
        } finally {
            setIsLoadingRuns(false);
        }
    }, []);

    useEffect(() => {
        if (activeView === "HISTORY") {
            loadAuditRuns();
        }
    }, [activeView, loadAuditRuns]);

    // ── Execute Report ──
    const executeSelectedReport = useCallback(
        async (targetCode?: string, showToastNotice: boolean = true) => {
            const codeToRun = targetCode || selectedCode;
            if (!codeToRun) {
                toast.warning(t("Select a Report"), t("Please choose a report from the catalogue before generating."));
                return;
            }
            if (parametersForCode !== codeToRun) {
                toast.error(t("Report Filters Failed"), parameterLoadError || t("Report filters are still loading. Please retry."));
                return;
            }
            if (startDate && endDate && startDate > endDate) {
                toast.warning(t("Invalid Date Range"), t("The start date must be on or before the end date."));
                return;
            }

            setIsExecuting(true);
            try {
                const params: Record<string, any> = {
                    ...paramInputs,
                    from_date: startDate || undefined,
                    start_date: startDate || undefined,
                    to_date: endDate || undefined,
                    end_date: endDate || undefined,
                    as_of_date: endDate || undefined,
                    period_date: endDate || undefined,
                };
                const result = await ReportsAPI.executeReport(codeToRun, {
                    parameters: params,
                    limit: 5000,
                });
                setReportData(result);
                if (showToastNotice) {
                    toast.success(
                        t("Live Report Generated"),
                        `${result.report_name || codeToRun} compiled: ${result.total_rows} records generated (${result.execution_duration_ms}ms).`
                    );
                }
            } catch (e: any) {
                console.error("Failed to execute report", e);
                const msg = formatErrorMessage(e);
                toast.error(t("Report Generation Failed"), msg);
            } finally {
                setIsExecuting(false);
            }
        },
        [selectedCode, startDate, endDate, paramInputs, parametersForCode, parameterLoadError, t]
    );

    // Auto-run once after the selected report's filters have loaded.
    useEffect(() => {
        if (!selectedCode || parametersForCode !== selectedCode || autoRunCodeRef.current === selectedCode) return;
        autoRunCodeRef.current = selectedCode;
        executeSelectedReport(selectedCode, false);
    }, [selectedCode, parametersForCode, executeSelectedReport]);

    // Handle Preset Change
    const handlePresetChange = (preset: DatePreset) => {
        setActivePreset(preset);
        if (preset !== "CUSTOM") {
            const { start, end } = calculatePresetDates(preset);
            setStartDate(start);
            setEndDate(end);
        }
    };

    const handleStartDateChange = (value: string) => {
        setActivePreset("CUSTOM");
        setStartDate(value);
    };

    const handleEndDateChange = (value: string) => {
        setActivePreset("CUSTOM");
        setEndDate(value);
    };

    // ── Sorting ──
    const handleSort = (colKey: string) => {
        if (sortColumn === colKey) {
            if (sortDirection === "asc") setSortDirection("desc");
            else if (sortDirection === "desc") {
                setSortColumn(null);
                setSortDirection(null);
            }
        } else {
            setSortColumn(colKey);
            setSortDirection("asc");
        }
    };

    // ── Processed & Sorted Rows ──
    const processedRows = useMemo(() => {
        if (!reportData) return [];
        let rows = [...reportData.rows];

        if (sortColumn && sortDirection) {
            const col = reportData.columns.find((c) => c.key === sortColumn);
            const isNumeric = col?.type === "currency" || col?.type === "number";

            rows.sort((a, b) => {
                // Keep subtotal and total rows pinned
                if (a.is_subtotal || a.is_total || a.account_code === "TOTAL") return 1;
                if (b.is_subtotal || b.is_total || b.account_code === "TOTAL") return -1;

                const valA = a[sortColumn];
                const valB = b[sortColumn];

                if (valA === valB) return 0;
                if (valA === null || valA === undefined) return 1;
                if (valB === null || valB === undefined) return -1;

                if (isNumeric) {
                    const numA = typeof valA === "number" ? valA : parseFloat(String(valA).replace(/[^0-9.-]/g, "")) || 0;
                    const numB = typeof valB === "number" ? valB : parseFloat(String(valB).replace(/[^0-9.-]/g, "")) || 0;
                    return sortDirection === "asc" ? numA - numB : numB - numA;
                }

                return sortDirection === "asc"
                    ? String(valA).localeCompare(String(valB))
                    : String(valB).localeCompare(String(valA));
            });
        }

        return rows;
    }, [reportData, sortColumn, sortDirection]);

    // ── Accounting Equations & Financial Reconciliations ──
    const accountingEquation = useMemo((): AccountingEquationSummary | undefined => {
        if (!reportData || (!selectedCode.includes("BALANCE_SHEET") && !reportData.report_code.includes("BALANCE_SHEET"))) {
            return undefined;
        }

        let totalAssets = 0;
        let totalLiabilities = 0;
        let totalEquity = 0;
        let shareCapital = 0;
        let periodNetIncome = 0;

        // Try extracting from server verified summary_kpis
        (reportData.summary_kpis || []).forEach((kpi) => {
            const lbl = (kpi.label || "").trim().toUpperCase();
            // Strictly exclude ratios, percentages, and equality badges
            if (lbl.includes("RATIO") || lbl.includes("%") || kpi.type === "badge" || lbl.includes("EQUALITY")) return;
            const val = typeof kpi.value === "number" ? kpi.value : parseFloat(String(kpi.value || 0).replace(/[^0-9.-]/g, "")) || 0;

            if (lbl === "TOTAL INSTITUTIONAL ASSETS" || lbl === "TOTAL ASSETS" || (lbl.includes("ASSET") && lbl.includes("TOTAL"))) {
                totalAssets = Math.abs(val);
            } else if (lbl === "TOTAL LIABILITIES" || (lbl.includes("LIABILIT") && lbl.includes("TOTAL"))) {
                totalLiabilities = Math.abs(val);
            } else if (lbl === "TOTAL SHAREHOLDERS' EQUITY" || lbl === "TOTAL EQUITY" || (lbl.includes("EQUITY") && lbl.includes("TOTAL"))) {
                totalEquity = Math.abs(val);
            } else if (lbl.includes("NET INCOME") || lbl.includes("NET PROFIT")) {
                periodNetIncome = val;
            }
        });

        // Compute from rows if KPIs were not explicit
        if (totalAssets === 0 && totalLiabilities === 0 && totalEquity === 0) {
            processedRows.forEach((r) => {
                if (r.is_subtotal || r.is_total || r.is_parent) return;
                const cat = (r.category || r.type || "").toUpperCase();
                const code = String(r.account_code || "");
                const rawVal = r.amount ?? r.balance ?? 0;
                const bal = typeof rawVal === "number" ? rawVal : parseFloat(String(rawVal).replace(/[^0-9.-]/g, "")) || 0;

                if (cat === "ASSET" || code.startsWith("1")) totalAssets += bal;
                else if (cat === "LIABILITY" || code.startsWith("2")) totalLiabilities += bal;
                else if (cat === "EQUITY" || code.startsWith("3")) totalEquity += bal;
            });
            totalAssets = Math.abs(totalAssets);
            totalLiabilities = Math.abs(totalLiabilities);
            totalEquity = Math.abs(totalEquity);
        }

        const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;
        const variance = Math.abs(totalAssets - totalLiabilitiesAndEquity);
        const isBalanced = variance < 1.0;

        return {
            isBalanceSheet: true,
            totalAssets,
            totalLiabilities,
            totalEquity,
            shareCapital,
            periodNetIncome,
            totalLiabilitiesAndEquity,
            variance,
            isBalanced,
        };
    }, [reportData, selectedCode, processedRows]);

    // Trial Balance DR/CR Equality
    const trialBalanceEquality = useMemo((): TrialBalanceEquality | undefined => {
        if (!reportData || (!selectedCode.includes("TRIAL_BALANCE") && !reportData.report_code.includes("TRIAL_BALANCE"))) {
            return undefined;
        }

        let totalDebit = 0;
        let totalCredit = 0;

        processedRows.forEach((r) => {
            if (r.is_subtotal || r.is_total || r.account_code === "TOTAL") return;
            const dr = typeof r.debit === "number" ? r.debit : parseFloat(String(r.debit || 0).replace(/[^0-9.-]/g, "")) || 0;
            const cr = typeof r.credit === "number" ? r.credit : parseFloat(String(r.credit || 0).replace(/[^0-9.-]/g, "")) || 0;
            totalDebit += dr;
            totalCredit += cr;
        });

        const variance = Math.abs(totalDebit - totalCredit);
        const isBalanced = variance < 0.01;

        return {
            isTrialBalance: true,
            totalDebit,
            totalCredit,
            variance,
            isBalanced,
        };
    }, [reportData, selectedCode, processedRows]);

    // Income Statement Net Profit
    const incomeStatementSummary = useMemo((): IncomeStatementSummary | undefined => {
        if (!reportData || (!selectedCode.includes("INCOME_STATEMENT") && !selectedCode.includes("PROFIT_LOSS") && !reportData.report_code.includes("INCOME_STATEMENT"))) {
            return undefined;
        }

        let totalRevenue = 0;
        let totalExpense = 0;

        (reportData.summary_kpis || []).forEach((kpi) => {
            const lbl = (kpi.label || "").trim().toUpperCase();
            if (lbl.includes("RATIO") || lbl.includes("%") || kpi.type === "badge") return;
            const val = typeof kpi.value === "number" ? kpi.value : parseFloat(String(kpi.value || 0).replace(/[^0-9.-]/g, "")) || 0;
            if (lbl === "TOTAL NET OPERATING REVENUE" || lbl === "TOTAL REVENUE" || (lbl.includes("REVENUE") && lbl.includes("TOTAL"))) {
                totalRevenue = Math.abs(val);
            } else if (lbl === "TOTAL OPERATING EXPENSES" || lbl === "TOTAL EXPENSE" || (lbl.includes("EXPENSE") && lbl.includes("TOTAL"))) {
                totalExpense = Math.abs(val);
            }
        });

        // Fallback to row sub-totals if KPIs weren't available
        if (totalRevenue === 0 && totalExpense === 0) {
            processedRows.forEach((r) => {
                const code = String(r.account_code || "");
                const rawVal = r.amount ?? r.balance ?? 0;
                const amt = typeof rawVal === "number" ? rawVal : parseFloat(String(rawVal).replace(/[^0-9.-]/g, "")) || 0;
                if (code.includes("TOTAL_REV") || code === " TOTAL_REV") totalRevenue = Math.abs(amt);
                if (code.includes("TOTAL_OPEX") || code === " TOTAL_OPEX") totalExpense = Math.abs(amt);
            });
        }

        const netIncome = totalRevenue - totalExpense;
        const profitMarginPercent = totalRevenue > 0 ? (netIncome / totalRevenue) * 100 : 0;

        return {
            isIncomeStatement: true,
            totalRevenue,
            totalExpense,
            netIncome,
            profitMarginPercent,
        };
    }, [reportData, selectedCode, processedRows]);

    // ── Export Actions ──
    const handleExportCSV = () => {
        if (!reportData) return;
        const cols = reportData.columns;
        const csvRows = processedRows.map((r) => {
            const rowObj: Record<string, any> = {};
            cols.forEach((col) => {
                rowObj[col.label || col.key] = r[col.key] ?? "";
            });
            return rowObj;
        });

        downloadBrandedCSV({
            filename: `${selectedCode}_${new Date().toISOString().split("T")[0]}.csv`,
            rows: csvRows,
            headerMeta: {
                institutionName: user?.institution_name || "DOEZ CORE BANKING SYSTEM",
                institutionCode: user?.institution_code,
                institutionLogo: user?.institution_logo,
                reportTitle: reportData.report_name,
                reportCode: selectedCode,
                period: `${startDate || "Open"} to ${endDate || "Present"}`,
                generatedBy: user?.employee_name || user?.username,
                department: user?.department_name,
            },
        });
    };

    const handleCopyTSV = () => {
        if (!reportData) return;
        const cols = reportData.columns;
        const header = cols.map((c) => c.label || c.key).join("\t");
        const body = processedRows
            .map((r) => cols.map((c) => String(r[c.key] ?? "").replace(/[\t\n\r]/g, " ")).join("\t"))
            .join("\n");
        const fullTsv = `${header}\n${body}`;

        navigator.clipboard.writeText(fullTsv).then(() => {
            setCopySuccess(true);
            setTimeout(() => setCopySuccess(false), 2500);
        });
    };

    const handlePrintStatement = () => {
        if (!reportData) return;
        printBankingStatement({
            reportData,
            processedRows,
            orientation: reportData.columns.length > 7 ? "landscape" : "portrait",
            accountingEquation,
            trialBalanceEquality,
            user,
            activeParameters: {
                ...paramInputs,
                from_date: startDate,
                start_date: startDate,
                to_date: endDate,
                end_date: endDate,
                as_of_date: endDate,
                period_date: endDate,
            },
        });
    };

    return (
        <div className={`reports-page ${isFullScreen ? "is-fullscreen" : ""}`}>
            {/* Page Header */}
            <div className="page-head no-print">
                <div>
                    <div className="flex items-center gap-3">
                        <h2>{t("Financial Reports & Analytics")}</h2>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-400 font-mono font-bold select-none">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            {t("REMASTERED SUITE 2.0")}
                        </span>
                    </div>
                    <p>
                        <span>{permittedDefinitions.length} {t("Authorized Reports")}</span>
                        <i className="sep" />
                        <span>{Object.keys(categoryCounts).filter((k) => k !== "ALL" && (categoryCounts[k] || 0) > 0).length} {t("Accessible Domains")}</span>
                        <i className="sep" />
                        <span style={{ color: "#00c48c", fontWeight: 600 }}>{t("IFRS & Audit Compliant")}</span>
                    </p>
                </div>

                <div className="page-head__actions">
                    <div className="seg">
                        <button
                            type="button"
                            onClick={() => setActiveView("STUDIO")}
                            className={activeView === "STUDIO" ? "on" : ""}
                        >{t("Report Studio")}
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveView("HISTORY")}
                            className={activeView === "HISTORY" ? "on" : ""}
                        >
                             {t("Execution Audit Trail")}
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={async () => {
                            setDefinitionLoadError(null);
                            try {
                                await ReportsAPI.seedStandards();
                                await loadDefinitions();
                            } catch (e) {
                                console.error("Failed to synchronize report definitions", e);
                                setDefinitionLoadError(formatErrorMessage(e));
                            }
                        }}
                        className="btn btn--ghost"
                        title={t("Synchronize standard core banking report catalogue")}
                    >
                        <svg aria-hidden="true" className="w-4 h-4 mr-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                            <path d="M3 3v5h5" />
                            <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                            <path d="M16 21h5v-5" />
                        </svg>
                        {t("Sync Suite")}
                    </button>
                </div>
            </div>

            {definitionLoadError && (
                <div
                    className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
                    role="alert"
                >
                    <span>{t("Unable to load the report catalogue:")} {definitionLoadError}</span>
                    <button
                        type="button"
                        onClick={() => void loadDefinitions()}
                        className="font-semibold underline underline-offset-2"
                    >
                        {t("Retry")}
                    </button>
                </div>
            )}

            {/* Main Content Area */}
            {activeView === "STUDIO" ? (
                <div className="reports-studio-layout">
                    {/* Left Rail: Catalogue Navigation */}
                    <ReportCatalogueSidebar
                        definitions={permittedDefinitions}
                        filteredDefinitions={filteredDefinitions}
                        groupedByCategory={groupedByCategory}
                        selectedCode={selectedCode}
                        onSelectReport={(code) => setSelectedCode(code)}
                        activeCategory={activeCategory}
                        onSelectCategory={(cat) => setActiveCategory(cat)}
                        searchQuery={searchQuery}
                        onSearchChange={(q) => setSearchQuery(q)}
                        isLoading={isLoadingDefs}
                        categoryCounts={categoryCounts}
                    />

                    {/* Right Area: Filters, Executive Summary, Visual Analytics & Table */}
                    <main className="space-y-4 min-w-0">
                        {parameterLoadError && selectedDef && (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">
                                <span>{t("Unable to load report filters:")} {parameterLoadError}</span>
                                <button
                                    type="button"
                                    onClick={() => void loadReportParameters(selectedDef.id, selectedDef.code)}
                                    className="font-semibold underline underline-offset-2"
                                >
                                    {t("Retry")}
                                </button>
                            </div>
                        )}

                        {/* Filter Toolbar */}
                        <ReportFilterToolbar
                            selectedDef={selectedDef}
                            parameters={reportParameters}
                            startDate={startDate}
                            endDate={endDate}
                            activePreset={activePreset}
                            onPresetChange={handlePresetChange}
                            onStartDateChange={handleStartDateChange}
                            onEndDateChange={handleEndDateChange}
                            paramInputs={paramInputs}
                            onParamInputChange={(k, v) => setParamInputs((prev) => ({ ...prev, [k]: v }))}
                            tellerOptions={tellerOptions}
                            isLoadingTellerOptions={isLoadingTellerOptions}
                            tellerOptionsError={tellerOptionsError}
                            onExecute={() => executeSelectedReport(selectedCode, true)}
                            isExecuting={isExecuting}
                            studioTab={studioTab}
                            onStudioTabChange={(tab) => setStudioTab(tab)}
                        />

                        {reportData && (
                            <>
                                {/* Executive KPI & Reconciliation Summary Header */}
                                <ReportHeaderSummary
                                    reportData={reportData}
                                    accountingEquation={accountingEquation}
                                    trialBalanceEquality={trialBalanceEquality}
                                    incomeStatementSummary={incomeStatementSummary}
                                    onExportCSV={handleExportCSV}
                                    onCopyTSV={handleCopyTSV}
                                    onPrint={handlePrintStatement}
                                    isFullScreen={isFullScreen}
                                    onToggleFullScreen={() => setIsFullScreen((prev) => !prev)}
                                    copySuccess={copySuccess}
                                />

                                {/* Tab Views */}
                                {studioTab === "ANALYTICS" && (
                                    <ReportVisualAnalytics
                                        reportData={reportData}
                                        processedRows={processedRows}
                                    />
                                )}

                                {studioTab === "TABLE" && (
                                    <ReportDataTable
                                        reportData={reportData}
                                        processedRows={processedRows}
                                        sortColumn={sortColumn}
                                        sortDirection={sortDirection}
                                        onSort={handleSort}
                                        tableSearch={tableSearch}
                                        onTableSearchChange={(s) => setTableSearch(s)}
                                    />
                                )}

                                {studioTab === "SPLIT" && (
                                    <div className="space-y-4">
                                        <ReportVisualAnalytics
                                            reportData={reportData}
                                            processedRows={processedRows}
                                        />
                                        <ReportDataTable
                                            reportData={reportData}
                                            processedRows={processedRows}
                                            sortColumn={sortColumn}
                                            sortDirection={sortDirection}
                                            onSort={handleSort}
                                            tableSearch={tableSearch}
                                            onTableSearchChange={(s) => setTableSearch(s)}
                                        />
                                    </div>
                                )}
                            </>
                        )}
                    </main>
                </div>
            ) : (
                /* Execution Audit Trail View */
                <ReportAuditHistory
                    runs={runs}
                    isLoading={isLoadingRuns}
                    onRerun={(code) => {
                        setSelectedCode(code);
                        setActiveView("STUDIO");
                    }}
                    onExportAuditCSV={() => {
                        const csvRows = runs.map((r) => ({
                            Timestamp: r.started_at || r.triggered_at,
                            "Report Name": r.report_name,
                            "Report Code": r.report_code,
                            Category: r.category_code,
                            "Triggered By": r.triggered_by_username || "System",
                            Status: r.status_code,
                            "Row Count": r.row_count ?? "",
                            "Duration (ms)": r.duration_ms ?? "",
                        }));
                        downloadBrandedCSV({
                            filename: `REPORT_EXECUTION_AUDIT_${new Date().toISOString().split("T")[0]}.csv`,
                            rows: csvRows,
                            headerMeta: {
                                institutionName: user?.institution_name || "DOEZ CORE BANKING SYSTEM",
                                institutionCode: user?.institution_code,
                                reportTitle: "Report Execution Audit Trail",
                                reportCode: "AUDIT_REPORTS",
                                generatedBy: user?.employee_name || user?.username,
                            },
                        });
                    }}
                />
            )}
        </div>
    );
};

export default ReportsPage;
