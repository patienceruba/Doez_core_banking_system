import React, { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { eodApi } from "../api/eod";
import { InstitutionAPI } from "../api/institution";
import { formatErrorMessage } from "../api/client";
import { useAuth } from "../context";
import { useLanguage } from "../context/LanguageContext";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";

export const EODPage: React.FC = () => {
    const { t } = useLanguage();
    const qc = useQueryClient();
    const { user } = useAuth();

    // Fetch institutions
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );

    useEffect(() => {
        if (!selectedInstId && institutions.length > 0) {
            setSelectedInstId(institutions[0].id);
        }
    }, [institutions, selectedInstId]);

    // Query Business Date
    const { data: businessDate, isLoading: bdLoading, refetch: refetchBd } = useQuery({
        queryKey: ["eod-business-date", selectedInstId],
        queryFn: () => eodApi.getBusinessDate(selectedInstId),
        enabled: !!selectedInstId,
    });

    // Query EOD Runs History
    const { data: eodRuns = [], isLoading: runsLoading, refetch: refetchRuns } = useQuery({
        queryKey: ["eod-runs", selectedInstId],
        queryFn: () => eodApi.listEODRuns(selectedInstId),
        enabled: !!selectedInstId,
    });

    useEffect(() => {
        if (businessDate?.status_code !== "EOD_RUNNING") return;

        const intervalId = window.setInterval(() => {
            void Promise.all([refetchBd(), refetchRuns()]);
        }, 5000);

        return () => window.clearInterval(intervalId);
    }, [businessDate?.status_code, refetchBd, refetchRuns]);

    // Modals & Active Selections
    const [showRunModal, setShowRunModal] = useState(false);
    const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
    const [auditTab, setAuditTab] = useState<"steps" | "interest" | "penalties" | "dormancy" | "snapshots">("steps");

    // Single EOD Run Details Query
    const { data: selectedRunDetails, isLoading: detailsLoading } = useQuery({
        queryKey: ["eod-run-details", selectedRunId],
        queryFn: () => eodApi.getEODRun(selectedRunId!),
        enabled: !!selectedRunId,
    });

    // Audit sub-queries
    const { data: interestAccruals = [], isLoading: interestLoading } = useQuery({
        queryKey: ["eod-interest-accruals", selectedRunId],
        queryFn: () => eodApi.listInterestAccruals(selectedRunId!),
        enabled: !!selectedRunId && auditTab === "interest",
    });

    const { data: penaltyAccruals = [], isLoading: penaltiesLoading } = useQuery({
        queryKey: ["eod-penalty-accruals", selectedRunId],
        queryFn: () => eodApi.listPenaltyAccruals(selectedRunId!),
        enabled: !!selectedRunId && auditTab === "penalties",
    });

    const { data: dormancyEvents = [], isLoading: dormancyLoading } = useQuery({
        queryKey: ["eod-dormancy-events", selectedRunId],
        queryFn: () => eodApi.listDormancyEvents(selectedRunId!),
        enabled: !!selectedRunId && auditTab === "dormancy",
    });

    const { data: balanceSnapshots = [], isLoading: snapshotsLoading } = useQuery({
        queryKey: ["eod-balance-snapshots", selectedRunId],
        queryFn: () => eodApi.listBalanceSnapshots(selectedRunId!),
        enabled: !!selectedRunId && auditTab === "snapshots",
    });

    const [includeCurrentDay, setIncludeCurrentDay] = useState(true);

    // Mutations
    const runEodMutation = useMutation({
        mutationFn: (payload: {
            institution_id: string;
            business_date?: string | null;
            use_system_date?: boolean;
            catch_up_overdue?: boolean;
            include_current_day?: boolean;
        }) => eodApi.runEOD(payload),
        onSuccess: (newRun) => {
            qc.invalidateQueries({ queryKey: ["eod-business-date", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["eod-runs", selectedInstId] });
            setShowRunModal(false);
            setSelectedRunId(newRun.id);
            setAuditTab("steps");
        },
        onError: (err) => {
            alert(formatErrorMessage(err));
            void qc.invalidateQueries({ queryKey: ["eod-business-date", selectedInstId] });
            void qc.invalidateQueries({ queryKey: ["eod-runs", selectedInstId] });
        },
    });

    const formatMoney = (val?: number | string | null) => {
        const num = Number(val || 0);
        return new Intl.NumberFormat("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(num);
    };

    const getStatusColor = (status: string) => {
        switch (status?.toUpperCase()) {
            case "COMPLETED":
            case "OPEN":
                return "green";
            case "RUNNING":
            case "EOD_RUNNING":
                return "blue";
            case "FAILED":
            case "CLOSED":
                return "red";
            default:
                return "gray";
        }
    };

    const latestRun = eodRuns[0];

    const latestCumulativeInterest = latestRun
        ? Number(latestRun.cumulative_interest_accrued || 0)
        : 0;
    const selectedRunCumulativeInterest = selectedRunDetails
        ? Number(selectedRunDetails.cumulative_interest_accrued || 0)
        : 0;

    const latestCumulativePenalty = latestRun
        ? Number(latestRun.cumulative_penalties_accrued || 0)
        : 0;
    const selectedRunCumulativePenalty = selectedRunDetails
        ? Number(selectedRunDetails.cumulative_penalties_accrued || 0)
        : 0;

    const isCurrentDay = Boolean(
        businessDate?.is_current_day ||
        (businessDate?.current_date &&
            businessDate?.system_date &&
            businessDate?.current_date === businessDate?.system_date)
    );
    const isEodRunning = Boolean(
        businessDate?.status_code === "EOD_RUNNING" ||
        (latestRun && ["RUNNING", "PENDING", "INITIATED", "IN_PROGRESS"].includes(latestRun.status_code?.toUpperCase()))
    );
    const isOverdue = Boolean(businessDate?.is_eod_overdue);
    const hasFailedRun = Boolean(latestRun?.status_code === "FAILED" || businessDate?.latest_run_failed);
    const canInitiateEod = !isEodRunning && !runEodMutation.isPending && (isOverdue || hasFailedRun || !businessDate?.eod_completed_today);

    const pipelineStepsConfig = [
        { code: "LOCK_BUSINESS_DATE", name: "1. Lock Business Date", icon: "", desc: "Freeze transactions and flag system state" },
        { code: "INTEREST_ACCRUAL", name: "2. Interest Accrual", icon: "", desc: "Calculate daily interest on savings/deposit accounts" },
        { code: "LOAN_DPD_UPDATE", name: "3. Loan DPD Update", icon: "", desc: "Refresh Days Past Due across all active loans" },
        { code: "LOAN_PENALTY_ACCRUAL", name: "4. Penalty Accrual", icon: "", desc: "Accrue late fees on delinquent loan portfolios" },
        { code: "DORMANCY_CHECK", name: "5. Dormancy Flagging", icon: "", desc: "Detect inactive accounts exceeding dormancy threshold" },
        { code: "MONTHLY_MAINTENANCE_FEE", name: "6. Monthly Maintenance Fee", icon: "", desc: "Charge monthly account maintenance ledger fees" },
        { code: "BALANCE_SNAPSHOT", name: "7. Balance Snapshot", icon: "", desc: "Capture immutable EOD ledger and available balances" },
        { code: "ADVANCE_BUSINESS_DATE", name: "8. Advance Date", icon: "⏭", desc: "Roll institution date forward to next working day" },
    ];

    return (
        <div className="p-4 sm:p-6 w-full max-w-[1600px] mx-auto space-y-6">
            {/* Header with Institution Selector & Action Buttons */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-paper-2 p-5 rounded-2xl shadow-sm border border-rule/80">
                <div className="flex items-center gap-4">
                    <div>
                        <div className="flex items-center gap-3">
                            <h1 className="text-xl font-extrabold text-ink tracking-tight">{t("End-of-Day (EOD) Processing")}</h1>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-accent border border-indigo-200/60">
                                {t("Batch Lifecycle")}
                            </span>
                        </div>
                        <p className="text-xs text-muted mt-0.5">
                            {t("Orchestrate daily interest accruals, loan DPD refreshes, penalties, dormancy checks, and ledger snapshots.")}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {/* Institution Selector */}
                    {institutions.length > 1 && (
                        <div className="w-64">
                            <Select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                                className="bg-paper-3 font-medium text-xs py-1.5"
                            >
                                {institutions.map((i) => (
                                    <option key={i.id} value={i.id}>
                                        {i.name} ({i.code})
                                    </option>
                                ))}
                            </Select>
                        </div>
                    )}

                    <Button
                        variant="ghost"
                        onClick={() => {
                            refetchBd();
                            refetchRuns();
                        }}
                        className="text-xs py-2 px-3 border-rule hover:bg-paper-3"
                        title={t("Refresh status")}
                    >{t("Refresh")}
                    </Button>

                    <Button
                        onClick={() => setShowRunModal(true)}
                        disabled={!canInitiateEod}
                        className={`flex items-center gap-2 text-xs py-2 px-4 font-semibold transition-colors ${
                            isEodRunning
                                ? "bg-amber-600 text-white cursor-not-allowed shadow-sm opacity-80"
                                : isOverdue
                                ? "bg-chrome hover:from-rose-700 hover:to-red-700 text-white shadow-md shadow-rose-600/25 animate-pulse"
                                : hasFailedRun
                                ? "bg-chrome hover:from-red-700 hover:to-rose-800 text-white shadow-md shadow-red-600/25"
                                : businessDate?.eod_completed_today
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-300 cursor-not-allowed shadow-none"
                                : "bg-chrome hover:from-indigo-700 hover:to-violet-700 text-white shadow-md shadow-indigo-600/25"
                        }`}
                        title={
                            isEodRunning
                                ? t("An End-of-Day run is already initiated and active. Multiple requests are prohibited.")
                                : isOverdue
                                ? `${t("Execute EOD catch-up: processes all missed days (")}${businessDate?.overdue_days} ${t("days overdue) before executing current EOD.")}`
                                : hasFailedRun
                                ? `${t("Retry failed daily batch for business date")} ${businessDate?.current_date}.`
                                : businessDate?.eod_completed_today
                                ? t("End-of-Day batch processing has already been successfully executed for today.")
                                : `${t("Execute End-of-Day batch processing for current business day (")}${businessDate?.current_date}).`
                        }
                    >
                        <span>{isEodRunning ? "" : isOverdue ? "" : hasFailedRun ? "" : businessDate?.eod_completed_today ? "" : ""}</span>
                        <span>
                            {isEodRunning
                                ? "EOD In Progress..."
                                : isOverdue
                                ? `Execute Catch-Up Batch (${businessDate?.overdue_days}d behind)`
                                : hasFailedRun
                                ? `Retry Failed Batch (${businessDate?.current_date})`
                                : businessDate?.eod_completed_today
                                ? "EOD Completed for Today"
                                : `Execute Daily Batch (${businessDate?.current_date})`}
                        </span>
                    </Button>
                </div>
            </div>

            {/* Latest EOD Run Failed Alert Banner */}
            {hasFailedRun && (
                <div className="p-4 rounded-2xl bg-chrome border-2 border-red-500/50 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div>
                            <h3 className="text-sm font-black text-red-950 flex items-center gap-2">
                                <span>{t("CRITICAL: Previous Daily Batch Run Failed!")}</span>
                                <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold ">
                                    {t("Date:")} {latestRun?.business_date || businessDate?.current_date}
                                </span>
                            </h3>
                            <p className="text-xs text-red-800 mt-0.5 leading-relaxed">
                                {t("The End-of-Day batch execution encountered an error:")} {latestRun?.error_message || businessDate?.latest_run_error || t("Execution terminated unexpectedly")}.
                                {t("Financial operations and transactions remain restricted until the batch is re-run and completed successfully.")}
                            </p>
                        </div>
                    </div>
                    <Button
                        onClick={() => setShowRunModal(true)}
                        disabled={isEodRunning || runEodMutation.isPending}
                        className="bg-red-700 hover:bg-red-800 text-white text-xs font-bold py-2 px-4 shadow-md flex-shrink-0 flex items-center gap-1.5"
                    >
                        <span>{t("Retry Daily Batch Now")}</span>
                    </Button>
                </div>
            )}

            {/* EOD Overdue / Operational Lockout Notice Banner */}
            {businessDate?.is_eod_overdue && (
                <div className="p-4 rounded-2xl bg-chrome border-2 border-rose-500/40 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 animate-pulse">
                    <div className="flex items-start gap-3">
                        <div>
                            <h3 className="text-sm font-black text-rose-900 flex items-center gap-2">
                                <span>{t("CRITICAL: Daily Batch Processing is Overdue!")}</span>
                                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold ">
                                    {businessDate.overdue_days} {t("Day(s) Overdue")}
                                </span>
                            </h3>
                            <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                                {businessDate.lockout_reason ||
                                    `${businessDate.overdue_days} ${t("day(s) have passed without running daily batch. All transaction posting, teller cash counters, and loan disbursements are strictly frozen until executed.")}`}
                            </p>
                        </div>
                    </div>
                    <Button
                        onClick={() => setShowRunModal(true)}
                        className="bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold py-2 px-4 shadow-md flex-shrink-0 flex items-center gap-1.5"
                    >
                        <span>{t("Execute Catch-Up Batch Now")}</span>
                    </Button>
                </div>
            )}

            {/* Active Current Business Day Protected Banner */}
            {isCurrentDay && !isOverdue && (
                <div className="p-3.5 rounded-2xl bg-emerald-50/90 border border-emerald-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-900">
                    <div className="flex items-center gap-2.5">
                        <div>
                            <span className="font-bold">{t("Banking Day Active:")}</span>{" "}
                            <span>
                                {t("Active business date is")} <strong>{businessDate?.current_date}</strong> {t("(Today). Transactions and teller counters are actively open. The ongoing business day cannot be closed until business hours end.")}
                            </span>
                        </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[10px]  border border-emerald-300 flex-shrink-0 self-start sm:self-auto flex items-center gap-1">
                        <span>{t("Current Day Protected")}</span>
                    </span>
                </div>
            )}

            {/* Business Date Already Completed Banner (Historical) */}
            {!isCurrentDay && businessDate?.eod_completed_today && !isOverdue && (
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 shadow-xs flex items-center justify-between text-xs text-emerald-900">
                    <div className="flex items-center gap-2.5">
                        <div>
                            <span className="font-bold">{t("EOD Lifecycle Up-to-Date:")}</span>{" "}
                            <span>
                                {t("EOD has already executed for today. Active business date is")} <strong>{businessDate.current_date}</strong>. {t("System is open for regular banking transactions.")}
                            </span>
                        </div>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[10px]  border border-emerald-300">
                        {t("Once Per Day Enforced")}
                    </span>
                </div>
            )}

            {/* KPI Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
                {/* Current Business Date */}
                <div className={`p-4 rounded-2xl bg-paper-2 border shadow-xs relative overflow-hidden transition-colors duration-200 hover:shadow-sm ${
                    businessDate?.is_eod_overdue
                        ? "border-rose-200 border-t-4 border-t-rose-500"
                        : "border-rule/90 border-t-4 border-t-indigo-500"
                }`}>
                    <div className="flex items-center justify-between text-[11px] font-bold text-muted  mb-1.5">
                        <span className={businessDate?.is_eod_overdue ? "text-rose-700 font-extrabold" : "text-accent font-extrabold"}>
                            {t("Business Date")}
                        </span>
                    </div>
                    <div className="text-xl sm:text-lg xl:text-xl font-bold tabular-nums break-words font-mono tracking-tight text-ink mt-0.5">
                        {bdLoading ? "..." : businessDate?.current_date || "N/A"}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-rule flex items-center justify-between gap-1 flex-wrap">
                        {businessDate?.is_eod_overdue ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide whitespace-nowrap bg-rose-50 text-rose-700 border border-rose-200 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                                {businessDate.overdue_days} {t("Overdue")}
                            </span>
                        ) : isCurrentDay ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                {t("Current Day (Open)")}
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                {businessDate?.status_code || "OPEN"}
                            </span>
                        )}
                        <span className="text-[10px] text-muted font-mono whitespace-nowrap" title={t("Server system clock date")}>
                            {t("OS")}: {businessDate?.system_date || new Date().toISOString().split("T")[0]}
                        </span>
                    </div>
                </div>

                {/* Last Run Status */}
                <div className="p-4 rounded-2xl bg-paper-2 border border-rule/90 border-t-4 border-t-emerald-500 shadow-xs relative overflow-hidden transition-colors duration-200 hover:shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold text-muted  mb-1.5">
                        <span className="text-emerald-700 font-extrabold">{t("Last EOD Run")}</span>
                    </div>
                    <div className="text-xl sm:text-lg xl:text-xl font-bold tabular-nums break-words font-mono tracking-tight text-ink mt-0.5">
                        {runsLoading ? "..." : latestRun ? latestRun.business_date : "No runs yet"}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-rule flex items-center justify-between gap-1 flex-wrap">
                        {latestRun ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                {latestRun.status_code}
                            </span>
                        ) : (
                            <span className="text-[10px] font-medium text-muted">{t("Ready")}</span>
                        )}
                        {latestRun && (
                            <span className="text-[10px] text-muted font-medium whitespace-nowrap">
                                {latestRun.total_accounts_processed} {t("Accounts")}
                            </span>
                        )}
                    </div>
                </div>

                {/* Total Interest Accrued (Last Run) */}
                <div className="p-4 rounded-2xl bg-paper-2 border border-rule/90 border-t-4 border-t-blue-500 shadow-xs relative overflow-hidden transition-colors duration-200 hover:shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold text-muted  mb-1.5">
                        <span className="text-blue-700 font-extrabold">{t("Interest Accrued")}</span>
                    </div>
                    <div className="text-xl sm:text-lg xl:text-xl font-bold tabular-nums break-words font-mono tracking-tight text-ink mt-0.5 truncate">
                        {runsLoading ? "..." : formatMoney(latestCumulativeInterest)}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-rule flex items-center justify-between text-[10px] text-muted">
                        <span>{t("Cumulative Interest")}</span>
                        <span className="font-mono font-bold text-ink-2">RWF</span>
                    </div>
                </div>

                {/* Loan Penalties Accrued */}
                <div className="p-4 rounded-2xl bg-paper-2 border border-rule/90 border-t-4 border-t-amber-500 shadow-xs relative overflow-hidden transition-colors duration-200 hover:shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold text-muted  mb-1.5">
                        <span className="text-amber-700 font-extrabold">{t("Penalties Accrued")}</span>
                    </div>
                    <div className="text-xl sm:text-lg xl:text-xl font-bold tabular-nums break-words font-mono tracking-tight text-ink mt-0.5 truncate">
                        {runsLoading ? "..." : formatMoney(latestCumulativePenalty)}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-rule flex items-center justify-between text-[10px] text-muted">
                        <span>{t("Cumulative Penalties")}</span>
                        <span className="font-medium text-ink-2">{latestRun?.total_loans_processed || 0} {t("Evaluated")}</span>
                    </div>
                </div>

                {/* Dormant Accounts Marked */}
                <div className="p-4 rounded-2xl bg-paper-2 border border-rule/90 border-t-4 border-t-purple-500 shadow-xs relative overflow-hidden transition-colors duration-200 hover:shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold text-muted  mb-1.5">
                        <span className="text-purple-700 font-extrabold">{t("Dormancy Flags")}</span>
                    </div>
                    <div className="text-xl sm:text-lg xl:text-xl font-bold tabular-nums break-words font-mono tracking-tight text-ink mt-0.5">
                        {runsLoading ? "..." : latestRun?.total_dormant_marked || 0}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-rule flex items-center justify-between text-[10px] text-muted">
                        <span>{t("Inactive Accounts")}</span>
                        <span className="font-medium text-ink-2">{t("Monitored")}</span>
                    </div>
                </div>
            </div>

            {/* Visual 7-Step Pipeline Diagram Card */}
            <Card className="p-5 border-rule">
                <div className="flex items-center justify-between mb-3">
                    <div>
                        <h2 className="text-sm font-bold text-ink tracking-tight flex items-center gap-2">
                            <span>{t("Automated EOD Pipeline Architecture")}</span>
                        </h2>
                        <p className="text-xs text-muted">
                            {t("When EOD is triggered, all 7 processes run atomically in sequence with complete transactional safety.")}
                        </p>
                    </div>
                    <span className="text-xs font-semibold px-2 py-1 rounded bg-paper-3 text-ink-2">
                        {t("7 Automated Stages")}
                    </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5 pt-2">
                    {pipelineStepsConfig.map((st) => (
                        <div
                            key={st.code}
                            className="p-3 rounded-xl border border-rule/80 bg-paper-3/60 hover:bg-paper-2 hover:border-indigo-300 transition shadow-sm space-y-1"
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-base">{st.icon}</span>
                                <span className="text-[10px] font-bold text-accent bg-indigo-50 px-1.5 py-0.5 rounded">
                                    {t("Step")} {st.name.charAt(0)}
                                </span>
                            </div>
                            <h3 className="text-xs font-bold text-ink leading-tight pt-1">
                                {st.name.replace(/^\d+\.\s*/, "")}
                            </h3>
                            <p className="text-[10px] text-muted leading-tight">
                                {st.desc}
                            </p>
                        </div>
                    ))}
                </div>
            </Card>

            {/* Historical EOD Runs Table */}
            <Card className="overflow-hidden border-rule">
                <div className="p-4 bg-paper-3/80 border-b border-rule/80 flex items-center justify-between">
                    <div>
                        <h2 className="text-sm font-bold text-ink">{t("EOD Run History & Execution Log")}</h2>
                        <p className="text-xs text-muted">{t("Past End-of-Day runs, performance metrics, and audit records.")}</p>
                    </div>
                    <span className="text-xs text-muted font-medium">
                        {eodRuns.length} {t("Total Runs Found")}
                    </span>
                </div>

                {runsLoading ? (
                    <Spinner label={t("Loading EOD History...")} />
                ) : eodRuns.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                        <div className="text-4xl"></div>
                        <p className="text-sm font-semibold text-ink-2">{t("No EOD runs recorded yet for this institution.")}</p>
                        <p className="text-xs text-muted max-w-sm mx-auto">
                            {t("Click")} <strong>{t("Run End of Day (EOD)")}</strong> {t("above to initiate the first batch processing cycle.")}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs text-ink-2">
                            <thead className="bg-paper-3 text-ink-2  font-semibold text-[10px]  border-b border-rule">
                                <tr>
                                    <th className="p-3">{t("Business Date")}</th>
                                    <th className="p-3">{t("Status")}</th>
                                    <th className="p-3 text-right">{t("Accounts")}</th>
                                    <th className="p-3 text-right">{t("Cumulative Interest Accrued")}</th>
                                    <th className="p-3 text-right">{t("Cumulative Loans / Penalties")}</th>
                                    <th className="p-3 text-right">{t("Dormant")}</th>
                                    <th className="p-3">{t("Execution Time")}</th>
                                    <th className="p-3 text-center">{t("Actions")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
                                {eodRuns.map((run) => (
                                    <tr key={run.id} className="hover:bg-paper-3/80 transition">
                                        <td className="p-3 font-bold text-ink flex items-center gap-2">
                                            <span>{run.business_date}</span>
                                        </td>
                                        <td className="p-3">
                                            <Badge color={getStatusColor(run.status_code)}>
                                                {run.status_code}
                                            </Badge>
                                        </td>
                                        <td className="p-3 text-right font-medium text-ink">
                                            {run.total_accounts_processed}
                                        </td>
                                        <td className="p-3 text-right font-semibold text-blue-700">
                                            {formatMoney(run.cumulative_interest_accrued)}
                                        </td>
                                        <td className="p-3 text-right">
                                            <span className="font-semibold text-amber-700">{formatMoney(run.cumulative_penalties_accrued)}</span>
                                            <span className="text-[10px] text-muted ml-1">({run.total_loans_processed} {t("loans")})</span>
                                        </td>
                                        <td className="p-3 text-right font-medium text-purple-700">
                                            {run.total_dormant_marked}
                                        </td>
                                        <td className="p-3 text-muted text-[11px]">
                                            {run.started_at ? new Date(run.started_at).toLocaleTimeString() : "N/A"}
                                            {run.completed_at ? ` - ${new Date(run.completed_at).toLocaleTimeString()}` : ""}
                                        </td>
                                        <td className="p-3 text-center">
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => {
                                                    setSelectedRunId(run.id);
                                                    setAuditTab("steps");
                                                }}
                                                className="text-xs text-accent hover:text-indigo-900 hover:bg-indigo-50 border-indigo-200"
                                            >{t("View Audit Details")}
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* ============================================================ */}
            {/* MODAL: RUN END OF DAY                                        */}
            {/* ============================================================ */}
            <Modal
                open={showRunModal}
                title={t("Initiate End-of-Day (EOD) Batch Run")}
                onClose={() => {
                    if (runEodMutation.isPending) return;
                    setShowRunModal(false);
                }}
            >
                <div className="space-y-4">
                    {isEodRunning ? (
                        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl space-y-1.5 text-xs text-amber-950">
                            <p className="font-bold flex items-center gap-1.5 text-amber-950">
                                <span>⏳</span>
                                <span>{t("EOD Run Already Initiated:")}</span>
                            </p>
                            <p>
                                {t("An End-of-Day processing run is already active or in progress for this institution. Under strict core banking safety controls,")} <strong>{t("multiple requests on an already initiated run are blocked")}</strong>{t(". Please monitor the existing run in the audit log below.")}
                            </p>
                        </div>
                    ) : isOverdue && (businessDate?.overdue_days || 0) > 1 ? (
                        <div className="p-4 bg-amber-50/90 border border-amber-300 rounded-2xl space-y-3 text-xs text-amber-950">
                            <div className="font-bold flex items-center gap-2 text-amber-900 text-sm">
                                <span>{t("Multi-Day Overdue Catch-Up (")}{businessDate.overdue_days} {t("Days Behind)")}</span>
                            </div>
                            <p className="leading-relaxed">
                                {t("End-of-Day has not run since")} <strong>{businessDate.current_date}</strong>.
                                {t(". The system will automatically process all")} <strong>{businessDate.overdue_days} {t("missed EODs")}</strong> {t("in chronological sequence (calculating daily interest, loan penalties, dormancy checks, and balance snapshots for each day) before executing the current EOD.")}
                            </p>
                            <div className="pt-2 border-t border-amber-200/80 space-y-2">
                                <span className="text-[11px] font-bold text-ink  block">{t("Execution Scope:")}</span>
                                <div className="space-y-2">
                                    <label className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition cursor-pointer ${includeCurrentDay ? "bg-paper-2 border-amber-400 shadow-xs" : "bg-amber-100/40 border-amber-200 hover:bg-paper-2"}`}>
                                        <input
                                            type="radio"
                                            name="eod_scope"
                                            checked={includeCurrentDay}
                                            onChange={() => setIncludeCurrentDay(true)}
                                            className="mt-0.5 text-accent focus:ring-accent"
                                        />
                                        <div>
                                            <span className="font-bold text-ink block">{t("Process All Missed Days & Execute Current EOD (")}{businessDate.system_date})</span>
                                            <span className="text-[11px] text-muted">
                                                {t("Sequentially closes all overdue days and executes current day EOD close.")}
                                            </span>
                                        </div>
                                    </label>
                                    <label className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition cursor-pointer ${!includeCurrentDay ? "bg-paper-2 border-amber-400 shadow-xs" : "bg-amber-100/40 border-amber-200 hover:bg-paper-2"}`}>
                                        <input
                                            type="radio"
                                            name="eod_scope"
                                            checked={!includeCurrentDay}
                                            onChange={() => setIncludeCurrentDay(false)}
                                            className="mt-0.5 text-accent focus:ring-accent"
                                        />
                                        <div>
                                            <span className="font-bold text-ink block">{t("Process Missed Days & Open Today (")}{businessDate.system_date})</span>
                                            <span className="text-[11px] text-muted">
                                                {t("Sequentially closes overdue days up to yesterday and opens Today for regular banking operations.")}
                                            </span>
                                        </div>
                                    </label>
                                </div>
                            </div>
                        </div>
                    ) : isOverdue ? (
                        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-1.5 text-xs text-amber-900">
                            <p className="font-bold flex items-center gap-1.5 text-amber-950">
                                <span>{t("Overdue EOD Processing Notice:")}</span>
                            </p>
                            <p>
                                {t("Business date is")} {businessDate?.current_date}. {t("Executing EOD will calculate interest accruals, loan DPD refreshes, penalty charges, dormancy checks, and balance snapshots, then advance the date to today")} ({businessDate?.system_date}).
                            </p>
                        </div>
                    ) : (
                        <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl space-y-1.5 text-xs text-indigo-950">
                            <p className="font-bold flex items-center gap-1.5 text-indigo-900">
                                <span>{t("End-of-Day Batch Execution Notice:")}</span>
                            </p>
                            <p>
                                {t("Starting EOD batch will lock financial transactions while executing daily interest accruals, loan DPD updates, penalty calculations, dormancy checks, and ledger snapshots for")} <strong>{businessDate?.current_date}</strong>.
                            </p>
                        </div>
                    )}

                    <div className="p-4 bg-paper-3 border border-rule rounded-2xl space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-ink-2 ">
                                {t("Business Date & System Date")}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-300  flex items-center gap-1">
                                <span>{t("Max = System Date")}</span>
                            </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-1">
                            <div className="p-2.5 bg-paper-2 rounded-xl border border-rule">
                                <span className="text-[10px] text-muted  font-bold block">{t("Current Business Date")}</span>
                                <div className="text-lg font-black text-indigo-950 font-mono tracking-tight mt-0.5">
                                    {businessDate?.current_date || "—"}
                                </div>
                            </div>

                            <div className="p-2.5 bg-paper-2 rounded-xl border border-rule">
                                <span className="text-[10px] text-muted  font-bold block">{t("Calendar System Date")}</span>
                                <div className="text-lg font-black text-emerald-950 font-mono tracking-tight mt-0.5">
                                    {businessDate?.system_date || new Date().toISOString().split("T")[0]}
                                </div>
                            </div>
                        </div>

                        <p className="text-[11px] text-muted pt-1">
                            {isEodRunning
                                ? t("EOD batch processing is currently running. New submissions are temporarily blocked.")
                                : businessDate?.eod_completed_today
                                ? t("EOD has already completed for today. Operations are in standard cycle.")
                                : businessDate?.is_eod_overdue
                                ? `${t("The system will process all missed days starting from")} ${businessDate.current_date} ${t("up to")} ${includeCurrentDay ? businessDate.system_date : t("yesterday")}.`
                                : `${t("Executing EOD will complete day close for")} ${businessDate?.current_date}.`}
                        </p>
                    </div>

                    <div className="pt-2 border-t flex justify-end gap-2.5">
                        <Button
                            variant="ghost"
                            disabled={runEodMutation.isPending}
                            onClick={() => setShowRunModal(false)}
                        >
                            {t("Cancel")}
                        </Button>
                        <Button
                            disabled={runEodMutation.isPending || isEodRunning || !canInitiateEod}
                            onClick={() => {
                                if (isEodRunning || runEodMutation.isPending || !canInitiateEod) return;
                                runEodMutation.mutate({
                                    institution_id: selectedInstId,
                                    catch_up_overdue: true,
                                    include_current_day: isOverdue ? includeCurrentDay : true,
                                    use_system_date: isOverdue ? includeCurrentDay : false,
                                });
                            }}
                            className={
                                isEodRunning
                                    ? "bg-amber-600 text-white cursor-not-allowed opacity-80 text-xs font-semibold shadow-none"
                                    : runEodMutation.isPending
                                    ? "bg-indigo-400 text-white cursor-wait text-xs font-semibold"
                                    : isOverdue
                                    ? "bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-600/20 text-xs font-semibold"
                                    : hasFailedRun
                                    ? "bg-red-600 hover:bg-red-700 text-white shadow-md shadow-red-600/20 text-xs font-semibold"
                                    : businessDate?.eod_completed_today
                                    ? "bg-slate-200 text-muted cursor-not-allowed border border-rule-2 text-xs font-semibold shadow-none"
                                    : "bg-accent hover:bg-accent-hover text-white shadow-md shadow-indigo-600/20 text-xs font-semibold"
                            }
                        >
                            {runEodMutation.isPending
                                ? t("Executing Daily Batch Pipeline (Running Sequential Catch-up)...")
                                : isEodRunning
                                ? t("Daily Batch Already Initiated & Running")
                                : isOverdue
                                ? includeCurrentDay
                                    ? `Catch-Up All Missed Days & Execute Batch (${businessDate?.system_date})`
                                    : `Catch-Up Missed Days & Open Today (${businessDate?.system_date})`
                                : hasFailedRun
                                ? `Retry Failed Daily Batch (${businessDate?.current_date})`
                                : businessDate?.eod_completed_today
                                ? t("Daily Batch Completed for Today")
                                : `Confirm & Execute Daily Batch (${businessDate?.current_date || "Today"})`}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: RUN AUDIT DRILLDOWN DETAILS                          */}
            {/* ============================================================ */}
            <Modal
                open={!!selectedRunId}
                title={`${t("EOD Run Audit Log,")} ${selectedRunDetails?.business_date || ""}`}
                onClose={() => setSelectedRunId(null)}
            >
                <div className="space-y-4">
                    {detailsLoading ? (
                        <Spinner label={t("Fetching detailed run audit logs...")} />
                    ) : selectedRunDetails ? (
                        <>
                            {/* Summary strip */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-paper-3 p-3 rounded-xl border border-rule">
                                <div>
                                    <span className="text-[10px] text-muted block ">{t("Status")}</span>
                                    <Badge color={getStatusColor(selectedRunDetails.status_code)}>
                                        {selectedRunDetails.status_code}
                                    </Badge>
                                </div>
                                <div>
                                    <span className="text-[10px] text-muted block ">{t("Accounts")}</span>
                                    <span className="font-bold text-ink">{selectedRunDetails.total_accounts_processed}</span>
                                </div>
                                <div>
                                    <span className="text-[10px] text-muted block ">{t("Interest Accrued")}</span>
                                    <span className="font-bold text-blue-700">{formatMoney(selectedRunCumulativeInterest)}</span>
                                </div>
                                <div>
                                    <span className="text-[10px] text-muted block ">{t("Penalties")}</span>
                                    <span className="font-bold text-amber-700">{formatMoney(selectedRunCumulativePenalty)}</span>
                                </div>
                            </div>

                            {/* Error Message banner if failed */}
                            {selectedRunDetails.error_message && (
                                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
                                    <strong>{t("Error:")}</strong> {selectedRunDetails.error_message}
                                </div>
                            )}

                            {/* Sub-Tabs */}
                            <div className="flex border-b border-rule gap-2 text-xs font-semibold">
                                {[
                                    { id: "steps", label: `${t("Pipeline Steps")} (${selectedRunDetails.steps.length})`, icon: "" },
                                    { id: "interest", label: t("Interest Accruals"), icon: "" },
                                    { id: "penalties", label: t("Loan Penalties"), icon: "" },
                                    { id: "dormancy", label: t("Dormancy Events"), icon: "" },
                                    { id: "snapshots", label: t("Balance Snapshots"), icon: "" },
                                ].map((tab) => (
                                    <button
                                        key={tab.id}
                                        onClick={() => setAuditTab(tab.id as any)}
                                        className={`pb-2 px-1 border-b-2 transition flex items-center gap-1.5 ${
                                            auditTab === tab.id
                                                ? "border-accent text-accent font-bold"
                                                : "border-transparent text-muted hover:text-ink"
                                        }`}
                                    >
                                        <span>{tab.icon}</span>
                                        <span>{tab.label}</span>
                                    </button>
                                ))}
                            </div>

                            {/* Tab Content: Steps */}
                            {auditTab === "steps" && (
                                <div className="space-y-2">
                                    {selectedRunDetails.steps.map((st) => (
                                        <div
                                            key={st.id}
                                            className="p-3 bg-paper-2 border border-rule rounded-xl flex items-center justify-between text-xs shadow-xs"
                                        >
                                            <div className="space-y-0.5">
                                                <div className="font-bold text-ink flex items-center gap-2">
                                                    <span>{st.step_order}.</span>
                                                    <span>{st.step_name}</span>
                                                    <span className="text-[10px] text-muted">({st.step_code})</span>
                                                </div>
                                                <div className="text-[11px] text-muted">
                                                    {t("Processed:")} <strong>{st.records_processed}</strong> {t("records")}
                                                </div>
                                                {st.error_message && (
                                                    <p className="text-[10px] text-red-600">{st.error_message}</p>
                                                )}
                                            </div>
                                            <div className="text-right">
                                                <Badge color={getStatusColor(st.status_code)}>
                                                    {st.status_code}
                                                </Badge>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Tab Content: Interest Accruals */}
                            {auditTab === "interest" && (
                                <div className="overflow-x-auto border border-rule rounded-xl">
                                    {interestLoading ? (
                                        <Spinner label={t("Loading interest accruals...")} />
                                    ) : interestAccruals.length === 0 ? (
                                        <Empty message={t("No interest accruals generated in this run.")} />
                                    ) : (
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-paper-3 text-ink-2 font-semibold border-b">
                                                <tr>
                                                    <th className="p-2.5">{t("Account ID")}</th>
                                                    <th className="p-2.5 text-right">{t("Balance")}</th>
                                                    <th className="p-2.5 text-right">{t("Rate %")}</th>
                                                    <th className="p-2.5 text-right">{t("Accrued Amount")}</th>
                                                    <th className="p-2.5">{t("Status")}</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-rule">
                                                {interestAccruals.map((ia) => (
                                                    <tr key={ia.id}>
                                                        <td className="p-2.5 font-mono text-[11px]">{ia.account_id}</td>
                                                        <td className="p-2.5 text-right font-medium">{formatMoney(ia.opening_balance)}</td>
                                                        <td className="p-2.5 text-right">{ia.interest_rate}%</td>
                                                        <td className="p-2.5 text-right font-bold text-blue-700">{formatMoney(ia.accrued_amount)}</td>
                                                        <td className="p-2.5"><Badge color="green">{ia.status_code}</Badge></td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            )}

                            {/* Tab Content: Loan Penalties */}
                            {auditTab === "penalties" && (
                                <div className="overflow-x-auto border border-rule rounded-xl">
                                    {penaltiesLoading ? (
                                        <Spinner label={t("Loading loan penalties...")} />
                                    ) : penaltyAccruals.length === 0 ? (
                                        <Empty message={t("No loan penalties accrued in this run.")} />
                                    ) : (
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-paper-3 text-ink-2 font-semibold border-b">
                                                <tr>
                                                    <th className="p-2.5">{t("Loan ID")}</th>
                                                    <th className="p-2.5 text-right">{t("DPD (Days Past Due)")}</th>
                                                    <th className="p-2.5 text-right">{t("Overdue Principal")}</th>
                                                    <th className="p-2.5 text-right">{t("Penalty Accrued")}</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-rule">
                                                {penaltyAccruals.map((pa) => (
                                                    <tr key={pa.id}>
                                                        <td className="p-2.5 font-mono text-[11px]">{pa.loan_id}</td>
                                                        <td className="p-2.5 text-right font-bold text-amber-700">{pa.days_past_due} {t("days")}</td>
                                                        <td className="p-2.5 text-right">{formatMoney(pa.outstanding_principal)}</td>
                                                        <td className="p-2.5 text-right font-bold text-red-600">{formatMoney(pa.accrued_amount)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            )}

                            {/* Tab Content: Dormancy */}
                            {auditTab === "dormancy" && (
                                <div className="overflow-x-auto border border-rule rounded-xl">
                                    {dormancyLoading ? (
                                        <Spinner label={t("Loading dormancy events...")} />
                                    ) : dormancyEvents.length === 0 ? (
                                        <Empty message={t("No accounts marked dormant or reactivated in this run.")} />
                                    ) : (
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-paper-3 text-ink-2 font-semibold border-b">
                                                <tr>
                                                    <th className="p-2.5">{t("Account ID")}</th>
                                                    <th className="p-2.5">{t("Event")}</th>
                                                    <th className="p-2.5 text-right">{t("Days Inactive")}</th>
                                                    <th className="p-2.5">{t("Previous Status")}</th>
                                                    <th className="p-2.5">{t("New Status")}</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-rule">
                                                {dormancyEvents.map((de) => (
                                                    <tr key={de.id}>
                                                        <td className="p-2.5 font-mono text-[11px]">{de.account_id}</td>
                                                        <td className="p-2.5 font-semibold text-purple-700">{de.event_type_code}</td>
                                                        <td className="p-2.5 text-right">{de.days_inactive} {t("days")}</td>
                                                        <td className="p-2.5">{de.previous_status}</td>
                                                        <td className="p-2.5 font-bold text-red-600">{de.new_status}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            )}

                            {/* Tab Content: Snapshots */}
                            {auditTab === "snapshots" && (
                                <div className="overflow-x-auto border border-rule rounded-xl">
                                    {snapshotsLoading ? (
                                        <Spinner label={t("Loading balance snapshots...")} />
                                    ) : balanceSnapshots.length === 0 ? (
                                        <Empty message={t("No balance snapshots captured in this run.")} />
                                    ) : (
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-paper-3 text-ink-2 font-semibold border-b">
                                                <tr>
                                                    <th className="p-2.5">{t("Account ID")}</th>
                                                    <th className="p-2.5 text-right">{t("Ledger Balance")}</th>
                                                    <th className="p-2.5 text-right">{t("Available Balance")}</th>
                                                    <th className="p-2.5 text-right">{t("Accrued Interest")}</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-rule">
                                                {balanceSnapshots.map((bs) => (
                                                    <tr key={bs.id}>
                                                        <td className="p-2.5 font-mono text-[11px]">{bs.account_id}</td>
                                                        <td className="p-2.5 text-right font-bold text-ink">{formatMoney(bs.ledger_balance)}</td>
                                                        <td className="p-2.5 text-right font-semibold text-emerald-700">{formatMoney(bs.available_balance)}</td>
                                                        <td className="p-2.5 text-right text-blue-700">{formatMoney(bs.accrued_interest)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            )}
                        </>
                    ) : null}
                </div>
            </Modal>
        </div>
    );
};
