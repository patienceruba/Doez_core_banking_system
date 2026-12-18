import React, { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { eodApi } from "../api/eod";
import { InstitutionAPI } from "../api/institution";
import { formatErrorMessage } from "../api/client";
import { useAuth } from "../context";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";

export const EODPage: React.FC = () => {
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
        { code: "LOCK_BUSINESS_DATE", name: "1. Lock Business Date", icon: "🔒", desc: "Freeze transactions and flag system state" },
        { code: "INTEREST_ACCRUAL", name: "2. Interest Accrual", icon: "💰", desc: "Calculate daily interest on savings/deposit accounts" },
        { code: "LOAN_DPD_UPDATE", name: "3. Loan DPD Update", icon: "📅", desc: "Refresh Days Past Due across all active loans" },
        { code: "LOAN_PENALTY_ACCRUAL", name: "4. Penalty Accrual", icon: "⚠️", desc: "Accrue late fees on delinquent loan portfolios" },
        { code: "DORMANCY_CHECK", name: "5. Dormancy Flagging", icon: "💤", desc: "Detect inactive accounts exceeding dormancy threshold" },
        { code: "MONTHLY_MAINTENANCE_FEE", name: "6. Monthly Maintenance Fee", icon: "🏦", desc: "Charge monthly account maintenance ledger fees" },
        { code: "BALANCE_SNAPSHOT", name: "7. Balance Snapshot", icon: "📸", desc: "Capture immutable EOD ledger and available balances" },
        { code: "ADVANCE_BUSINESS_DATE", name: "8. Advance Date", icon: "⏭️", desc: "Roll institution date forward to next working day" },
    ];

    return (
        <div className="p-4 sm:p-6 w-full max-w-[1600px] mx-auto space-y-6">
            {/* Header with Institution Selector & Action Buttons */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl shadow-sm border border-slate-200/80">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-white text-2xl shadow-md shadow-indigo-500/20">
                        🌙
                    </div>
                    <div>
                        <div className="flex items-center gap-3">
                            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">End-of-Day (EOD) Processing</h1>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/60">
                                Batch Lifecycle
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Orchestrate daily interest accruals, loan DPD refreshes, penalties, dormancy checks, and ledger snapshots.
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
                                className="bg-slate-50 font-medium text-xs py-1.5"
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
                        className="text-xs py-2 px-3 border-slate-200 hover:bg-slate-50"
                        title="Refresh status"
                    >
                        🔄 Refresh
                    </Button>

                    <Button
                        onClick={() => setShowRunModal(true)}
                        disabled={!canInitiateEod}
                        className={`flex items-center gap-2 text-xs py-2 px-4 font-semibold transition-all ${
                            isEodRunning
                                ? "bg-amber-600 text-white cursor-not-allowed shadow-sm opacity-80"
                                : isOverdue
                                ? "bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 text-white shadow-md shadow-rose-600/25 animate-pulse"
                                : hasFailedRun
                                ? "bg-gradient-to-r from-red-600 to-rose-700 hover:from-red-700 hover:to-rose-800 text-white shadow-md shadow-red-600/25"
                                : businessDate?.eod_completed_today
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-300 cursor-not-allowed shadow-none"
                                : "bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white shadow-md shadow-indigo-600/25"
                        }`}
                        title={
                            isEodRunning
                                ? "An End-of-Day run is already initiated and active. Multiple requests are prohibited."
                                : isOverdue
                                ? `Execute EOD catch-up: processes all missed days (${businessDate?.overdue_days} days overdue) before executing current EOD.`
                                : hasFailedRun
                                ? `Retry failed daily batch for business date ${businessDate?.current_date}.`
                                : businessDate?.eod_completed_today
                                ? "End-of-Day batch processing has already been successfully executed for today."
                                : `Execute End-of-Day batch processing for current business day (${businessDate?.current_date}).`
                        }
                    >
                        <span>{isEodRunning ? "⚡" : isOverdue ? "🚨" : hasFailedRun ? "⚠️" : businessDate?.eod_completed_today ? "✅" : "🌙"}</span>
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
                <div className="p-4 rounded-2xl bg-gradient-to-r from-red-600/15 via-rose-500/10 to-amber-500/10 border-2 border-red-500/50 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-red-600 text-white flex items-center justify-center text-xl flex-shrink-0 shadow-md">
                            ❌
                        </div>
                        <div>
                            <h3 className="text-sm font-black text-red-950 flex items-center gap-2">
                                <span>CRITICAL: Previous Daily Batch Run Failed!</span>
                                <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold uppercase">
                                    Date: {latestRun?.business_date || businessDate?.current_date}
                                </span>
                            </h3>
                            <p className="text-xs text-red-800 mt-0.5 leading-relaxed">
                                The End-of-Day batch execution encountered an error: {latestRun?.error_message || businessDate?.latest_run_error || "Execution terminated unexpectedly"}.
                                Financial operations and transactions remain restricted until the batch is re-run and completed successfully.
                            </p>
                        </div>
                    </div>
                    <Button
                        onClick={() => setShowRunModal(true)}
                        disabled={isEodRunning || runEodMutation.isPending}
                        className="bg-red-700 hover:bg-red-800 text-white text-xs font-bold py-2 px-4 shadow-md flex-shrink-0 flex items-center gap-1.5"
                    >
                        <span>🔄</span>
                        <span>Retry Daily Batch Now</span>
                    </Button>
                </div>
            )}

            {/* EOD Overdue / Operational Lockout Notice Banner */}
            {businessDate?.is_eod_overdue && (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-rose-500/15 via-red-500/10 to-amber-500/10 border-2 border-rose-500/40 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 animate-pulse">
                    <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center text-xl flex-shrink-0 shadow-md">
                            🚨
                        </div>
                        <div>
                            <h3 className="text-sm font-black text-rose-900 flex items-center gap-2">
                                <span>CRITICAL: Daily Batch Processing is Overdue!</span>
                                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold uppercase">
                                    {businessDate.overdue_days} Day(s) Overdue
                                </span>
                            </h3>
                            <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                                {businessDate.lockout_reason ||
                                    `${businessDate.overdue_days} day(s) have passed without running daily batch. All transaction posting, teller cash counters, and loan disbursements are strictly frozen until executed.`}
                            </p>
                        </div>
                    </div>
                    <Button
                        onClick={() => setShowRunModal(true)}
                        className="bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold py-2 px-4 shadow-md flex-shrink-0 flex items-center gap-1.5"
                    >
                        <span>🚀</span>
                        <span>Execute Catch-Up Batch Now</span>
                    </Button>
                </div>
            )}

            {/* Active Current Business Day Protected Banner */}
            {isCurrentDay && !isOverdue && (
                <div className="p-3.5 rounded-2xl bg-emerald-50/90 border border-emerald-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-900">
                    <div className="flex items-center gap-2.5">
                        <span className="text-xl">🟢</span>
                        <div>
                            <span className="font-bold">Banking Day Active:</span>{" "}
                            <span>
                                Active business date is <strong>{businessDate?.current_date}</strong> (Today). Transactions and teller counters are actively open. The ongoing business day cannot be closed until business hours end.
                            </span>
                        </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[10px] uppercase tracking-wider border border-emerald-300 flex-shrink-0 self-start sm:self-auto flex items-center gap-1">
                        <span>🛡️</span>
                        <span>Current Day Protected</span>
                    </span>
                </div>
            )}

            {/* Business Date Already Completed Banner (Historical) */}
            {!isCurrentDay && businessDate?.eod_completed_today && !isOverdue && (
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 shadow-xs flex items-center justify-between text-xs text-emerald-900">
                    <div className="flex items-center gap-2.5">
                        <span className="text-lg">✅</span>
                        <div>
                            <span className="font-bold">EOD Lifecycle Up-to-Date:</span>{" "}
                            <span>
                                EOD has already executed for today. Active business date is <strong>{businessDate.current_date}</strong>. System is open for regular banking transactions.
                            </span>
                        </div>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[10px] uppercase tracking-wider border border-emerald-300">
                        Once Per Day Enforced
                    </span>
                </div>
            )}

            {/* KPI Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
                {/* Current Business Date */}
                <div className={`p-4 rounded-2xl bg-white border shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm ${
                    businessDate?.is_eod_overdue
                        ? "border-rose-200 border-t-4 border-t-rose-500"
                        : "border-slate-200/90 border-t-4 border-t-indigo-500"
                }`}>
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        <span className={businessDate?.is_eod_overdue ? "text-rose-700 font-extrabold" : "text-indigo-700 font-extrabold"}>
                            Business Date
                        </span>
                        <span className="text-sm">📅</span>
                    </div>
                    <div className="text-xl sm:text-2xl font-black font-mono tracking-tight text-slate-900 mt-0.5">
                        {bdLoading ? "..." : businessDate?.current_date || "N/A"}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-1 flex-wrap">
                        {businessDate?.is_eod_overdue ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide whitespace-nowrap bg-rose-50 text-rose-700 border border-rose-200 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                                {businessDate.overdue_days}d Overdue
                            </span>
                        ) : isCurrentDay ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                Current Day (Open)
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                {businessDate?.status_code || "OPEN"}
                            </span>
                        )}
                        <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap" title="Server system clock date">
                            OS: {businessDate?.system_date || new Date().toISOString().split("T")[0]}
                        </span>
                    </div>
                </div>

                {/* Last Run Status */}
                <div className="p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-emerald-500 shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        <span className="text-emerald-700 font-extrabold">Last EOD Run</span>
                        <span className="text-sm">✅</span>
                    </div>
                    <div className="text-xl sm:text-2xl font-black font-mono tracking-tight text-slate-900 mt-0.5">
                        {runsLoading ? "..." : latestRun ? latestRun.business_date : "No runs yet"}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-1 flex-wrap">
                        {latestRun ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                {latestRun.status_code}
                            </span>
                        ) : (
                            <span className="text-[10px] font-medium text-slate-400">Ready</span>
                        )}
                        {latestRun && (
                            <span className="text-[10px] text-slate-500 font-medium whitespace-nowrap">
                                {latestRun.total_accounts_processed} Accounts
                            </span>
                        )}
                    </div>
                </div>

                {/* Total Interest Accrued (Last Run) */}
                <div className="p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-blue-500 shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        <span className="text-blue-700 font-extrabold">Interest Accrued</span>
                        <span className="text-sm">💰</span>
                    </div>
                    <div className="text-xl sm:text-2xl font-black font-mono tracking-tight text-slate-900 mt-0.5 truncate">
                        {runsLoading ? "..." : formatMoney(latestRun?.total_interest_accrued)}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500">
                        <span>Savings / CASA</span>
                        <span className="font-mono font-bold text-slate-600">RWF</span>
                    </div>
                </div>

                {/* Loan Penalties Accrued */}
                <div className="p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-amber-500 shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        <span className="text-amber-700 font-extrabold">Penalties Accrued</span>
                        <span className="text-sm">⚖️</span>
                    </div>
                    <div className="text-xl sm:text-2xl font-black font-mono tracking-tight text-slate-900 mt-0.5 truncate">
                        {runsLoading ? "..." : formatMoney(latestRun?.total_penalties_accrued)}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500">
                        <span>Delinquent Loans</span>
                        <span className="font-medium text-slate-600">{latestRun?.total_loans_processed || 0} Evaluated</span>
                    </div>
                </div>

                {/* Dormant Accounts Marked */}
                <div className="p-4 rounded-2xl bg-white border border-slate-200/90 border-t-4 border-t-purple-500 shadow-xs relative overflow-hidden transition-all duration-200 hover:shadow-sm">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        <span className="text-purple-700 font-extrabold">Dormancy Flags</span>
                        <span className="text-sm">💤</span>
                    </div>
                    <div className="text-xl sm:text-2xl font-black font-mono tracking-tight text-slate-900 mt-0.5">
                        {runsLoading ? "..." : latestRun?.total_dormant_marked || 0}
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500">
                        <span>Inactive Accounts</span>
                        <span className="font-medium text-slate-600">Monitored</span>
                    </div>
                </div>
            </div>

            {/* Visual 7-Step Pipeline Diagram Card */}
            <Card className="p-5 border-slate-200">
                <div className="flex items-center justify-between mb-3">
                    <div>
                        <h2 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
                            <span>⚙️</span>
                            <span>Automated EOD Pipeline Architecture</span>
                        </h2>
                        <p className="text-xs text-slate-500">
                            When EOD is triggered, all 7 processes run atomically in sequence with complete transactional safety.
                        </p>
                    </div>
                    <span className="text-xs font-semibold px-2 py-1 rounded bg-slate-100 text-slate-600">
                        7 Automated Stages
                    </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5 pt-2">
                    {pipelineStepsConfig.map((st) => (
                        <div
                            key={st.code}
                            className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-white hover:border-indigo-300 transition shadow-sm space-y-1"
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-base">{st.icon}</span>
                                <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                    Step {st.name.charAt(0)}
                                </span>
                            </div>
                            <h3 className="text-xs font-bold text-slate-800 leading-tight pt-1">
                                {st.name.replace(/^\d+\.\s*/, "")}
                            </h3>
                            <p className="text-[10px] text-slate-500 leading-tight">
                                {st.desc}
                            </p>
                        </div>
                    ))}
                </div>
            </Card>

            {/* Historical EOD Runs Table */}
            <Card className="overflow-hidden border-slate-200">
                <div className="p-4 bg-slate-50/80 border-b border-slate-200/80 flex items-center justify-between">
                    <div>
                        <h2 className="text-sm font-bold text-slate-900">EOD Run History & Execution Log</h2>
                        <p className="text-xs text-slate-500">Past End-of-Day runs, performance metrics, and audit records.</p>
                    </div>
                    <span className="text-xs text-slate-500 font-medium">
                        {eodRuns.length} Total Runs Found
                    </span>
                </div>

                {runsLoading ? (
                    <Spinner label="Loading EOD History..." />
                ) : eodRuns.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                        <div className="text-4xl">🌙</div>
                        <p className="text-sm font-semibold text-slate-700">No EOD runs recorded yet for this institution.</p>
                        <p className="text-xs text-slate-500 max-w-sm mx-auto">
                            Click <strong>"Run End of Day (EOD)"</strong> above to initiate the first batch processing cycle.
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs text-slate-600">
                            <thead className="bg-slate-100 text-slate-700 uppercase font-semibold text-[10px] tracking-wider border-b border-slate-200">
                                <tr>
                                    <th className="p-3">Business Date</th>
                                    <th className="p-3">Status</th>
                                    <th className="p-3 text-right">Accounts</th>
                                    <th className="p-3 text-right">Interest Accrued</th>
                                    <th className="p-3 text-right">Loans / Penalties</th>
                                    <th className="p-3 text-right">Dormant</th>
                                    <th className="p-3">Execution Time</th>
                                    <th className="p-3 text-center">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {eodRuns.map((run) => (
                                    <tr key={run.id} className="hover:bg-slate-50/80 transition">
                                        <td className="p-3 font-bold text-slate-900 flex items-center gap-2">
                                            <span>📅</span>
                                            <span>{run.business_date}</span>
                                        </td>
                                        <td className="p-3">
                                            <Badge color={getStatusColor(run.status_code)}>
                                                {run.status_code}
                                            </Badge>
                                        </td>
                                        <td className="p-3 text-right font-medium text-slate-800">
                                            {run.total_accounts_processed}
                                        </td>
                                        <td className="p-3 text-right font-semibold text-blue-700">
                                            {formatMoney(run.total_interest_accrued)}
                                        </td>
                                        <td className="p-3 text-right">
                                            <span className="font-semibold text-amber-700">{formatMoney(run.total_penalties_accrued)}</span>
                                            <span className="text-[10px] text-slate-400 ml-1">({run.total_loans_processed} loans)</span>
                                        </td>
                                        <td className="p-3 text-right font-medium text-purple-700">
                                            {run.total_dormant_marked}
                                        </td>
                                        <td className="p-3 text-slate-500 text-[11px]">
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
                                                className="text-xs text-indigo-600 hover:text-indigo-900 hover:bg-indigo-50 border-indigo-200"
                                            >
                                                🔍 View Audit Details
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
                title="Initiate End-of-Day (EOD) Batch Run"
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
                                <span>EOD Run Already Initiated:</span>
                            </p>
                            <p>
                                An End-of-Day processing run is already active or in progress for this institution. Under strict core banking safety controls, <strong>multiple requests on an already initiated run are blocked</strong>. Please monitor the existing run in the audit log below.
                            </p>
                        </div>
                    ) : isOverdue && (businessDate?.overdue_days || 0) > 1 ? (
                        <div className="p-4 bg-amber-50/90 border border-amber-300 rounded-2xl space-y-3 text-xs text-amber-950">
                            <div className="font-bold flex items-center gap-2 text-amber-900 text-sm">
                                <span>⚡</span>
                                <span>Multi-Day Overdue Catch-Up ({businessDate.overdue_days} Days Behind)</span>
                            </div>
                            <p className="leading-relaxed">
                                End-of-Day has not run since <strong>{businessDate.current_date}</strong>.
                                The system will automatically process all <strong>{businessDate.overdue_days} missed EODs</strong> in chronological sequence (calculating daily interest, loan penalties, dormancy checks, and balance snapshots for each day) before executing the current EOD.
                            </p>
                            <div className="pt-2 border-t border-amber-200/80 space-y-2">
                                <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wider block">Execution Scope:</span>
                                <div className="space-y-2">
                                    <label className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition cursor-pointer ${includeCurrentDay ? "bg-white border-amber-400 shadow-xs" : "bg-amber-100/40 border-amber-200 hover:bg-white"}`}>
                                        <input
                                            type="radio"
                                            name="eod_scope"
                                            checked={includeCurrentDay}
                                            onChange={() => setIncludeCurrentDay(true)}
                                            className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                                        />
                                        <div>
                                            <span className="font-bold text-slate-900 block">Process All Missed Days & Execute Current EOD ({businessDate.system_date})</span>
                                            <span className="text-[11px] text-slate-500">
                                                Sequentially closes all overdue days and executes current day EOD close.
                                            </span>
                                        </div>
                                    </label>
                                    <label className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition cursor-pointer ${!includeCurrentDay ? "bg-white border-amber-400 shadow-xs" : "bg-amber-100/40 border-amber-200 hover:bg-white"}`}>
                                        <input
                                            type="radio"
                                            name="eod_scope"
                                            checked={!includeCurrentDay}
                                            onChange={() => setIncludeCurrentDay(false)}
                                            className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                                        />
                                        <div>
                                            <span className="font-bold text-slate-900 block">Process Missed Days & Open Today ({businessDate.system_date})</span>
                                            <span className="text-[11px] text-slate-500">
                                                Sequentially closes overdue days up to yesterday and opens Today for regular banking operations.
                                            </span>
                                        </div>
                                    </label>
                                </div>
                            </div>
                        </div>
                    ) : isOverdue ? (
                        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-1.5 text-xs text-amber-900">
                            <p className="font-bold flex items-center gap-1.5 text-amber-950">
                                <span>⚠️</span>
                                <span>Overdue EOD Processing Notice:</span>
                            </p>
                            <p>
                                Business date is {businessDate?.current_date}. Executing EOD will calculate interest accruals, loan DPD refreshes, penalty charges, dormancy checks, and balance snapshots, then advance the date to today ({businessDate?.system_date}).
                            </p>
                        </div>
                    ) : (
                        <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl space-y-1.5 text-xs text-indigo-950">
                            <p className="font-bold flex items-center gap-1.5 text-indigo-900">
                                <span>🌙</span>
                                <span>End-of-Day Batch Execution Notice:</span>
                            </p>
                            <p>
                                Starting EOD batch will lock financial transactions while executing daily interest accruals, loan DPD updates, penalty calculations, dormancy checks, and ledger snapshots for <strong>{businessDate?.current_date}</strong>.
                            </p>
                        </div>
                    )}

                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                Business Date & System Date
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-300 uppercase tracking-wider flex items-center gap-1">
                                <span>🔒</span>
                                <span>Max = System Date</span>
                            </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-1">
                            <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                                <span className="text-[10px] text-slate-500 uppercase font-bold block">Current Business Date</span>
                                <div className="text-lg font-black text-indigo-950 font-mono tracking-tight mt-0.5">
                                    {businessDate?.current_date || "—"}
                                </div>
                            </div>

                            <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                                <span className="text-[10px] text-slate-500 uppercase font-bold block">Calendar System Date</span>
                                <div className="text-lg font-black text-emerald-950 font-mono tracking-tight mt-0.5">
                                    {businessDate?.system_date || new Date().toISOString().split("T")[0]}
                                </div>
                            </div>
                        </div>

                        <p className="text-[11px] text-slate-500 pt-1">
                            {isEodRunning
                                ? "EOD batch processing is currently running. New submissions are temporarily blocked."
                                : businessDate?.eod_completed_today
                                ? "EOD has already completed for today. Operations are in standard cycle."
                                : businessDate?.is_eod_overdue
                                ? `The system will process all missed days starting from ${businessDate.current_date} up to ${includeCurrentDay ? businessDate.system_date : "yesterday"}.`
                                : `Executing EOD will complete day close for ${businessDate?.current_date}.`}
                        </p>
                    </div>

                    <div className="pt-2 border-t flex justify-end gap-2.5">
                        <Button
                            variant="ghost"
                            disabled={runEodMutation.isPending}
                            onClick={() => setShowRunModal(false)}
                        >
                            Cancel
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
                                    ? "bg-slate-200 text-slate-400 cursor-not-allowed border border-slate-300 text-xs font-semibold shadow-none"
                                    : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/20 text-xs font-semibold"
                            }
                        >
                            {runEodMutation.isPending
                                ? "Executing Daily Batch Pipeline (Running Sequential Catch-up)..."
                                : isEodRunning
                                ? "Daily Batch Already Initiated & Running"
                                : isOverdue
                                ? includeCurrentDay
                                    ? `Catch-Up All Missed Days & Execute Batch (${businessDate?.system_date})`
                                    : `Catch-Up Missed Days & Open Today (${businessDate?.system_date})`
                                : hasFailedRun
                                ? `Retry Failed Daily Batch (${businessDate?.current_date})`
                                : businessDate?.eod_completed_today
                                ? "Daily Batch Completed for Today"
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
                title={`EOD Run Audit Log — ${selectedRunDetails?.business_date || ""}`}
                onClose={() => setSelectedRunId(null)}
            >
                <div className="space-y-4 max-h-[80vh] overflow-y-auto pr-1">
                    {detailsLoading ? (
                        <Spinner label="Fetching detailed run audit logs..." />
                    ) : selectedRunDetails ? (
                        <>
                            {/* Summary strip */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                                <div>
                                    <span className="text-[10px] text-slate-500 block uppercase">Status</span>
                                    <Badge color={getStatusColor(selectedRunDetails.status_code)}>
                                        {selectedRunDetails.status_code}
                                    </Badge>
                                </div>
                                <div>
                                    <span className="text-[10px] text-slate-500 block uppercase">Accounts</span>
                                    <span className="font-bold text-slate-800">{selectedRunDetails.total_accounts_processed}</span>
                                </div>
                                <div>
                                    <span className="text-[10px] text-slate-500 block uppercase">Interest Accrued</span>
                                    <span className="font-bold text-blue-700">{formatMoney(selectedRunDetails.total_interest_accrued)}</span>
                                </div>
                                <div>
                                    <span className="text-[10px] text-slate-500 block uppercase">Penalties</span>
                                    <span className="font-bold text-amber-700">{formatMoney(selectedRunDetails.total_penalties_accrued)}</span>
                                </div>
                            </div>

                            {/* Error Message banner if failed */}
                            {selectedRunDetails.error_message && (
                                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
                                    <strong>Error:</strong> {selectedRunDetails.error_message}
                                </div>
                            )}

                            {/* Sub-Tabs */}
                            <div className="flex border-b border-slate-200 gap-2 text-xs font-semibold">
                                {[
                                    { id: "steps", label: `Pipeline Steps (${selectedRunDetails.steps.length})`, icon: "🪜" },
                                    { id: "interest", label: "Interest Accruals", icon: "💰" },
                                    { id: "penalties", label: "Loan Penalties", icon: "⚖️" },
                                    { id: "dormancy", label: "Dormancy Events", icon: "💤" },
                                    { id: "snapshots", label: "Balance Snapshots", icon: "📸" },
                                ].map((tab) => (
                                    <button
                                        key={tab.id}
                                        onClick={() => setAuditTab(tab.id as any)}
                                        className={`pb-2 px-1 border-b-2 transition flex items-center gap-1.5 ${
                                            auditTab === tab.id
                                                ? "border-indigo-600 text-indigo-600 font-bold"
                                                : "border-transparent text-slate-500 hover:text-slate-800"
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
                                            className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between text-xs shadow-xs"
                                        >
                                            <div className="space-y-0.5">
                                                <div className="font-bold text-slate-900 flex items-center gap-2">
                                                    <span>{st.step_order}.</span>
                                                    <span>{st.step_name}</span>
                                                    <span className="text-[10px] text-slate-400">({st.step_code})</span>
                                                </div>
                                                <div className="text-[11px] text-slate-500">
                                                    Processed: <strong>{st.records_processed}</strong> records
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
                                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                                    {interestLoading ? (
                                        <Spinner label="Loading interest accruals..." />
                                    ) : interestAccruals.length === 0 ? (
                                        <Empty message="No interest accruals generated in this run." />
                                    ) : (
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-slate-50 text-slate-700 font-semibold border-b">
                                                <tr>
                                                    <th className="p-2.5">Account ID</th>
                                                    <th className="p-2.5 text-right">Balance</th>
                                                    <th className="p-2.5 text-right">Rate %</th>
                                                    <th className="p-2.5 text-right">Accrued Amount</th>
                                                    <th className="p-2.5">Status</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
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
                                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                                    {penaltiesLoading ? (
                                        <Spinner label="Loading loan penalties..." />
                                    ) : penaltyAccruals.length === 0 ? (
                                        <Empty message="No loan penalties accrued in this run." />
                                    ) : (
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-slate-50 text-slate-700 font-semibold border-b">
                                                <tr>
                                                    <th className="p-2.5">Loan ID</th>
                                                    <th className="p-2.5 text-right">DPD (Days Past Due)</th>
                                                    <th className="p-2.5 text-right">Overdue Principal</th>
                                                    <th className="p-2.5 text-right">Penalty Accrued</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {penaltyAccruals.map((pa) => (
                                                    <tr key={pa.id}>
                                                        <td className="p-2.5 font-mono text-[11px]">{pa.loan_id}</td>
                                                        <td className="p-2.5 text-right font-bold text-amber-700">{pa.days_past_due} days</td>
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
                                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                                    {dormancyLoading ? (
                                        <Spinner label="Loading dormancy events..." />
                                    ) : dormancyEvents.length === 0 ? (
                                        <Empty message="No accounts marked dormant or reactivated in this run." />
                                    ) : (
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-slate-50 text-slate-700 font-semibold border-b">
                                                <tr>
                                                    <th className="p-2.5">Account ID</th>
                                                    <th className="p-2.5">Event</th>
                                                    <th className="p-2.5 text-right">Days Inactive</th>
                                                    <th className="p-2.5">Previous Status</th>
                                                    <th className="p-2.5">New Status</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {dormancyEvents.map((de) => (
                                                    <tr key={de.id}>
                                                        <td className="p-2.5 font-mono text-[11px]">{de.account_id}</td>
                                                        <td className="p-2.5 font-semibold text-purple-700">{de.event_type_code}</td>
                                                        <td className="p-2.5 text-right">{de.days_inactive} days</td>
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
                                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                                    {snapshotsLoading ? (
                                        <Spinner label="Loading balance snapshots..." />
                                    ) : balanceSnapshots.length === 0 ? (
                                        <Empty message="No balance snapshots captured in this run." />
                                    ) : (
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-slate-50 text-slate-700 font-semibold border-b">
                                                <tr>
                                                    <th className="p-2.5">Account ID</th>
                                                    <th className="p-2.5 text-right">Ledger Balance</th>
                                                    <th className="p-2.5 text-right">Available Balance</th>
                                                    <th className="p-2.5 text-right">Accrued Interest</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {balanceSnapshots.map((bs) => (
                                                    <tr key={bs.id}>
                                                        <td className="p-2.5 font-mono text-[11px]">{bs.account_id}</td>
                                                        <td className="p-2.5 text-right font-bold text-slate-800">{formatMoney(bs.ledger_balance)}</td>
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
