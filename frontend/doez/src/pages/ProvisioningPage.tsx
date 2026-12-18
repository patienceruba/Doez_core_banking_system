import React, { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    ProvisioningAPI,
    type ProvisionPolicy,
    type ProvisionRun,
    type ProvisionRunSummary,
    type ProvisionEntry,
    type LoanClassification,
    type ProvisionPolicyPayload,
    type ProvisionBatchRunPayload,
} from "../api/provisioning";
import { useAuth } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { Button, Input, Select, Badge, Card, Modal, Spinner, Empty, Field } from "../components/ui";
import { useLanguage } from "../context";

export const ProvisioningPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
    const { user } = useAuth();
    const {
        isAdmin,
        hasPermission,
        canExecuteProvisioning,
        canManageProvisioningPolicies,
    } = usePermissions();
    const queryClient = useQueryClient();

    const canExecute = Boolean(
        isAdmin ||
        canExecuteProvisioning ||
        hasPermission("PROVISIONING_RUN_CREATE") ||
        hasPermission("PROVISIONING_RUN_EXECUTE") ||
        hasPermission("LOAN_PROVISIONING_CREATE")
    );

    const canManagePolicies = Boolean(
        isAdmin ||
        canManageProvisioningPolicies ||
        hasPermission("PROVISIONING_POLICY_CREATE") ||
        hasPermission("PROVISIONING_POLICY_UPDATE") ||
        hasPermission("LOAN_PROVISIONING_UPDATE")
    );

    const [activeTab, setActiveTab] = useState<"RUNS" | "PORTFOLIO" | "POLICIES">("RUNS");
    const [searchTerm, setSearchTerm] = useState("");
    const [selectedStageFilter, setSelectedStageFilter] = useState("ALL");

    // Modal States
    const [showRunModal, setShowRunModal] = useState(false);
    const [showPolicyModal, setShowPolicyModal] = useState(false);
    const [showRunDetailModal, setShowRunDetailModal] = useState(false);
    const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
    const [editingPolicy, setEditingPolicy] = useState<ProvisionPolicy | null>(null);

    // Form States
    const [runMode, setRunMode] = useState<"SEQUENTIAL_CATCH_UP" | "MONTHLY_BATCH" | "SINGLE">("SEQUENTIAL_CATCH_UP");
    const [runFormDate, setRunFormDate] = useState<string>(new Date().toISOString().split("T")[0]);

    const [policyForm, setPolicyForm] = useState<ProvisionPolicyPayload>({
        institution_id: user?.institution_id || "",
        classification_code: "SUBSTANDARD",
        classification_name: "Sub-Standard",
        min_dpd: 30,
        max_dpd: 59,
        provision_rate: 20.0,
        description: "Loans past due between 30 and 59 days.",
    });

    const institutionId = user?.institution_id || "";

    // ── Queries ──
    const { data: policies = [], isLoading: loadingPolicies } = useQuery({
        queryKey: ["provision-policies", institutionId],
        queryFn: () => (institutionId ? ProvisioningAPI.listPolicies(institutionId, false) : Promise.resolve([])),
        enabled: !!institutionId,
    });

    const { data: runs = [], isLoading: loadingRuns } = useQuery({
        queryKey: ["provision-runs", institutionId],
        queryFn: () => (institutionId ? ProvisioningAPI.listRuns(institutionId, 0, 50) : Promise.resolve([])),
        enabled: !!institutionId,
        refetchInterval: 15000,
    });

    const { data: provStatus, isLoading: loadingStatus, refetch: refetchStatus } = useQuery({
        queryKey: ["provision-status", institutionId],
        queryFn: () => (institutionId ? ProvisioningAPI.getStatus(institutionId) : Promise.resolve(null)),
        enabled: !!institutionId,
        refetchInterval: 15000,
    });

    useEffect(() => {
        if (provStatus?.business_date) {
            setRunFormDate(provStatus.business_date);
        }
    }, [provStatus?.business_date]);

    const { data: classifications = [], isLoading: loadingClassifications } = useQuery({
        queryKey: ["loan-classifications", institutionId, selectedStageFilter],
        queryFn: () =>
            institutionId
                ? ProvisioningAPI.listClassifications(
                      institutionId,
                      selectedStageFilter === "ALL" ? undefined : selectedStageFilter,
                      0,
                      200
                  )
                : Promise.resolve([]),
        enabled: !!institutionId,
    });

    const { data: selectedRunDetail, isLoading: loadingRunDetail } = useQuery({
        queryKey: ["provision-run-detail", selectedRunId],
        queryFn: () => (selectedRunId ? ProvisioningAPI.getRun(selectedRunId) : Promise.resolve(null)),
        enabled: !!selectedRunId && showRunDetailModal,
    });

    const { data: selectedRunEntries = [], isLoading: loadingRunEntries } = useQuery({
        queryKey: ["provision-run-entries", selectedRunId],
        queryFn: () => (selectedRunId ? ProvisioningAPI.listRunEntries(selectedRunId, undefined, 0, 100) : Promise.resolve([])),
        enabled: !!selectedRunId && showRunDetailModal,
    });

    // ── Mutations ──
    const executeRunMut = useMutation({
        mutationFn: ({ runDate }: { runDate?: string }) => ProvisioningAPI.executeRun(institutionId, runDate),
        onSuccess: (newRun) => {
            queryClient.invalidateQueries({ queryKey: ["provision-runs"] });
            queryClient.invalidateQueries({ queryKey: ["loan-classifications"] });
            queryClient.invalidateQueries({ queryKey: ["provision-status"] });
            setShowRunModal(false);
            setSelectedRunId(newRun.id);
            setShowRunDetailModal(true);
            alert(`Provisioning Run Executed! Assessed ${newRun.total_loans_assessed} loans. Required reserve: ${formatMoney(newRun.total_required_provision)}.`);
        },
        onError: (err: any) => alert(`Execution error: ${err?.response?.data?.detail || err.message}`),
    });

    const rerunMut = useMutation({
        mutationFn: (runId: string) => ProvisioningAPI.rerunRun(runId),
        onSuccess: (rerun) => {
            queryClient.invalidateQueries({ queryKey: ["provision-runs"] });
            queryClient.invalidateQueries({ queryKey: ["loan-classifications"] });
            queryClient.invalidateQueries({ queryKey: ["provision-status"] });
            setSelectedRunId(rerun.id);
            setShowRunDetailModal(true);
            alert(`Provisioning rerun completed for ${rerun.run_date}. Assessed ${rerun.total_loans_assessed} loans; required reserve: ${formatMoney(rerun.total_required_provision)}. The original run was preserved.`);
        },
        onError: (err: any) => alert(`Rerun error: ${err?.response?.data?.detail || err.message}`),
    });

    const retryMut = useMutation({
        mutationFn: (runId: string) => ProvisioningAPI.retryRun(runId),
        onSuccess: (retried) => {
            queryClient.invalidateQueries({ queryKey: ["provision-runs"] });
            queryClient.invalidateQueries({ queryKey: ["loan-classifications"] });
            queryClient.invalidateQueries({ queryKey: ["provision-status"] });
            setSelectedRunId(retried.id);
            setShowRunDetailModal(true);
            alert(`Failed provisioning run retried successfully for ${retried.run_date}. Assessed ${retried.total_loans_assessed} loans; required reserve: ${formatMoney(retried.total_required_provision)}.`);
        },
        onError: (err: any) => alert(`Retry error: ${err?.response?.data?.detail || err.message}`),
    });

    const executeBatchMut = useMutation({
        mutationFn: (payload: ProvisionBatchRunPayload) => ProvisioningAPI.executeBatchRun(payload),
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: ["provision-runs"] });
            queryClient.invalidateQueries({ queryKey: ["loan-classifications"] });
            queryClient.invalidateQueries({ queryKey: ["provision-status"] });
            setShowRunModal(false);
            alert(`Batch Provisioning Completed! Executed ${data.runs_executed_count} run(s) across dates (${data.processed_dates.join(", ")}). Total assessed: ${data.total_loans_assessed} loans.`);
        },
        onError: (err: any) => alert(`Batch execution error: ${err?.response?.data?.detail || err.message}`),
    });

    const seedPoliciesMut = useMutation({
        mutationFn: () => ProvisioningAPI.seedDefaultPolicies(institutionId, true),
        onSuccess: (seeded) => {
            queryClient.invalidateQueries({ queryKey: ["provision-policies"] });
            alert(`BNR default classification policies initialized (${seeded.length} bands configured).`);
        },
        onError: (err: any) => alert(`Policy seed error: ${err?.response?.data?.detail || err.message}`),
    });

    const savePolicyMut = useMutation({
        mutationFn: (payload: ProvisionPolicyPayload) => {
            if (editingPolicy) {
                return ProvisioningAPI.updatePolicy(editingPolicy.id, payload);
            }
            return ProvisioningAPI.createPolicy(payload);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["provision-policies"] });
            setShowPolicyModal(false);
            setEditingPolicy(null);
            alert(translate("Provisioning policy saved successfully!"));
        },
        onError: (err: any) => alert(`Policy error: ${err?.response?.data?.detail || err.message}`),
    });

    // ── Metrics & Aggregates ──
    const latestRun = useMemo(
        () => runs.find((run) => !run.rerun_of_run_id) || null,
        [runs]
    );
    const ledgerRuns = useMemo(
        () => runs.filter((run) => !run.rerun_of_run_id),
        [runs]
    );

    const portfolioMetrics = useMemo(() => {
        let totalBase = 0;
        let totalRequired = 0;
        let par30Count = 0;
        let nplCount = 0;
        let stageCounts = { PASS: 0, WATCH: 0, SUBSTANDARD: 0, DOUBTFUL: 0, LOSS: 0 };

        classifications.forEach((c) => {
            const base = typeof c.provision_base === "string" ? parseFloat(c.provision_base) : Number(c.provision_base) || 0;
            const req = typeof c.required_provision === "string" ? parseFloat(c.required_provision) : Number(c.required_provision) || 0;
            totalBase += base;
            totalRequired += req;

            if (c.days_past_due >= 30) par30Count++;
            if (c.days_past_due >= 90) nplCount++;

            const code = c.classification_code.toUpperCase();
            if (code in stageCounts) {
                stageCounts[code as keyof typeof stageCounts]++;
            }
        });

        const coverageRate = totalBase > 0 ? ((totalRequired / totalBase) * 100).toFixed(2) : "0.00";

        return {
            totalLoans: classifications.length,
            totalBase,
            totalRequired,
            coverageRate,
            par30Count,
            nplCount,
            stageCounts,
        };
    }, [classifications]);

    const formatMoney = (val?: number | string | null) => {
        if (val === null || val === undefined || val === "") return "0.00";
        const n = typeof val === "string" ? parseFloat(val) : val;
        return isNaN(n) ? "0.00" : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };

    const getStageBadge = (code: string) => {
        switch (code.toUpperCase()) {
            case "PASS":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">{translate("PASS / NORMAL (1%)")}</span>;
            case "WATCH":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300">{translate("WATCH (5%)")}</span>;
            case "SUBSTANDARD":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-orange-100 text-orange-800 border border-orange-300">{translate("SUBSTANDARD (20%)")}</span>;
            case "DOUBTFUL":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-300">{translate("DOUBTFUL (50%)")}</span>;
            case "LOSS":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-900 text-white border border-slate-700">{translate("LOSS (100%)")}</span>;
            default:
                return <Badge color="gray">{code}</Badge>;
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h2 className="text-xl font-black text-ink tracking-tight flex items-center gap-2">
                        <span>{translate("Loan Loss Provisioning & IFRS 9 Engine")}</span>
                    </h2>
                    <p className="text-xs text-muted mt-0.5">
                        {translate("Automated credit risk asset classification, Expected Credit Loss (ECL), and regulatory provision reserves")}</p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    {canManagePolicies && policies.length === 0 && (
                        <Button
                            variant="secondary"
                            onClick={() => seedPoliciesMut.mutate()}
                            disabled={seedPoliciesMut.isPending}
                            className="bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100 text-xs font-bold"
                        >{translate("Seed BNR Rules")}</Button>
                    )}

                    {canManagePolicies && (
                        <Button
                            variant="secondary"
                            onClick={() => {
                                setEditingPolicy(null);
                                setShowPolicyModal(true);
                            }}
                            className="text-xs font-bold"
                        >
                            {translate("+ Configure Band")}</Button>
                    )}

                    {canExecute && (
                        <Button
                            onClick={() => {
                                if (provStatus?.is_monthly_batch_required) {
                                    setRunMode("MONTHLY_BATCH");
                                } else if ((provStatus?.skipped_days_count ?? 0) > 0) {
                                    setRunMode("SEQUENTIAL_CATCH_UP");
                                } else {
                                    setRunMode("SINGLE");
                                }
                                setShowRunModal(true);
                            }}
                            className={`text-white text-xs font-bold transition-colors shadow-md flex items-center gap-1.5 ${
                                provStatus?.is_monthly_batch_required
                                    ? "bg-chrome hover:from-amber-700 hover:to-orange-700 shadow-amber-600/30 animate-pulse"
                                    : (provStatus?.skipped_days_count ?? 0) > 0 || provStatus?.is_overdue
                                    ? "bg-chrome hover:from-rose-700 hover:to-red-700 shadow-rose-600/30 animate-pulse"
                                    : provStatus?.latest_run_failed
                                    ? "bg-chrome hover:from-red-700 hover:to-rose-800 shadow-red-600/30"
                                    : "bg-accent hover:bg-accent-hover shadow-indigo-600/30"
                            }`}
                        >
                            <span>
                                {provStatus?.is_monthly_batch_required
                                    ? translate("")
                                    : (provStatus?.skipped_days_count ?? 0) > 0 || provStatus?.is_overdue
                                    ? translate("")
                                    : provStatus?.latest_run_failed
                                    ? translate("")
                                    : translate("")}
                            </span>
                            <span>
                                {provStatus?.is_monthly_batch_required
                                    ? `Run Monthly Batch (${provStatus.required_month_name || ""})`
                                    : (provStatus?.skipped_days_count ?? 0) > 0
                                    ? `Execute Catch-Up Batch (${provStatus?.skipped_days_count ?? 0}d skipped)`
                                    : provStatus?.is_overdue
                                    ? `Execute Catch-Up Provisioning (${provStatus?.overdue_days ?? 0}d behind)`
                                    : provStatus?.latest_run_failed
                                    ? translate("Retry Failed Provisioning Batch")
                                    : translate("Run Provisioning Batch")}
                            </span>
                        </Button>
                    )}
                </div>
            </div>

            {/* Mandatory Monthly Provisioning Batch Alert Banner */}
            {provStatus && provStatus.is_monthly_batch_required && (
                <div className="p-4 rounded-2xl bg-chrome border-2 border-amber-500/60 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 animate-pulse">
                    <div className="flex items-start gap-3">
                        <div>
                            <h3 className="text-sm font-black text-amber-950 flex items-center gap-2">
                                <span>{translate("MANDATORY: Monthly Loan Loss Provisioning Batch Required!")}</span>
                                <span className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-extrabold ">
                                    {provStatus.required_month_name} {translate("Month-End Close")}</span>
                            </h3>
                            <p className="text-xs text-amber-900 mt-0.5 leading-relaxed">
                                {translate("A new calendar month has started. Central bank regulations and accounting standards mandate executing the monthly loan loss provisioning batch for")}{' '}<strong>{provStatus.required_month_name}</strong> {translate("(as of")}{' '}{provStatus.required_month_date}{translate(") before closing the books. Credit risk staging and balance sheet reserves must be finalized.")}</p>
                        </div>
                    </div>
                    {canExecute && (
                        <Button
                            onClick={() => {
                                setRunMode("MONTHLY_BATCH");
                                setShowRunModal(true);
                            }}
                            className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold py-2 px-4 shadow-md flex-shrink-0 flex items-center gap-1.5"
                        >
                            <span>{translate("Execute Monthly Batch (")}{provStatus.required_month_name})</span>
                        </Button>
                    )}
                </div>
            )}

            {/* Skipped Days Detected Backlog Banner */}
            {provStatus && (provStatus.skipped_days_count > 0) && !provStatus.is_monthly_batch_required && (
                <div className="p-4 rounded-2xl bg-chrome border-2 border-rose-500/40 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 animate-pulse">
                    <div className="flex items-start gap-3">
                        <div>
                            <h3 className="text-sm font-black text-rose-950 flex items-center gap-2">
                                <span>{translate("BACKLOG DETECTED:")}{' '}{provStatus.skipped_days_count} {translate("Skipped Provisioning Day(s)")}</span>
                                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold ">
                                    {provStatus.skipped_dates[0]} {translate("to")}{' '}{provStatus.skipped_dates[provStatus.skipped_dates.length - 1]}
                                </span>
                            </h3>
                            <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                                {provStatus.skipped_days_count} {translate("date(s) were skipped without completed loan loss provisioning calculations. Execute a sequential catch-up batch to update credit risk staging and reserve movements across all skipped dates.")}</p>
                        </div>
                    </div>
                    {canExecute && (
                        <Button
                            onClick={() => {
                                setRunMode("SEQUENTIAL_CATCH_UP");
                                setShowRunModal(true);
                            }}
                            className="bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold py-2 px-4 shadow-md flex-shrink-0 flex items-center gap-1.5"
                        >
                            <span>{translate("Run Catch-Up Batch (")}{provStatus.skipped_days_count} {translate("Days)")}</span>
                        </Button>
                    )}
                </div>
            )}

            {/* Latest Provisioning Run Failed Alert Banner */}
            {provStatus?.latest_run_failed && (
                <div className="p-4 rounded-2xl bg-chrome border-2 border-red-500/50 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div>
                            <h3 className="text-sm font-black text-red-950 flex items-center gap-2">
                                <span>{translate("CRITICAL: Previous Loan Provisioning Batch Run Failed!")}</span>
                                <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold ">
                                    {translate("Date:")}{' '}{provStatus.latest_run_date}
                                </span>
                            </h3>
                            <p className="text-xs text-red-800 mt-0.5 leading-relaxed">
                                {translate("The loan loss provisioning batch execution encountered an error:")}{' '}{provStatus.latest_run_error || "Execution terminated unexpectedly"}{translate(". Regulatory risk reserves and loan portfolio staging are out of sync. Please retry the batch calculation.")}</p>
                        </div>
                    </div>
                    {canExecute && (
                        <Button
                            onClick={() => setShowRunModal(true)}
                            disabled={executeRunMut.isPending || executeBatchMut.isPending}
                            className="bg-red-700 hover:bg-red-800 text-white text-xs font-bold py-2 px-4 shadow-md flex-shrink-0 flex items-center gap-1.5"
                        >
                            <span>{translate("Retry Provisioning Batch Now")}</span>
                        </Button>
                    )}
                </div>
            )}

            {/* Provisioning Overdue Alert Banner */}
            {provStatus?.is_overdue && !provStatus?.is_monthly_batch_required && (provStatus?.skipped_days_count ?? 0) === 0 && (
                <div className="p-4 rounded-2xl bg-chrome border-2 border-rose-500/40 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 animate-pulse">
                    <div className="flex items-start gap-3">
                        <div>
                            <h3 className="text-sm font-black text-rose-900 flex items-center gap-2">
                                <span>{translate("CRITICAL: Loan Provisioning Batch is Overdue!")}</span>
                                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold ">
                                    {provStatus.overdue_days} {translate("Day(s) Overdue")}</span>
                            </h3>
                            <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                                {provStatus.lockout_reason ||
                                    `${provStatus.overdue_days} day(s) have passed without running loan provisioning. Active business date is ${provStatus.business_date}. Regulatory credit loss reserves and IFRS 9 loan staging must be updated.`}
                            </p>
                        </div>
                    </div>
                    {canExecute && (
                        <Button
                            onClick={() => setShowRunModal(true)}
                            className="bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold py-2 px-4 shadow-md flex-shrink-0 flex items-center gap-1.5"
                        >
                            <span>{translate("Execute Catch-Up Batch Now")}</span>
                        </Button>
                    )}
                </div>
            )}

            {/* Risk & Portfolio KPI Overview */}
            <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
                <Card className="p-4 bg-paper-2 border border-rule shadow-xs">
                    <div className="flex items-center justify-between text-xs text-muted">
                        <span className="font-semibold">{translate("Gross Loan Base")}</span>
                    </div>
                    <div className="mt-2 text-xl font-black text-ink font-mono tracking-tight">
                        {formatMoney(portfolioMetrics.totalBase)}
                    </div>
                    <span className="text-[10px] text-muted font-medium">{translate("Principal + accrued interest")}</span>
                </Card>

                <Card className="p-4 bg-paper-2 border border-rule shadow-xs">
                    <div className="flex items-center justify-between text-xs text-rose-600 font-semibold">
                        <span>{translate("Total Provision Reserve")}</span>
                    </div>
                    <div className="mt-2 text-xl font-black text-rose-700 font-mono tracking-tight">
                        {formatMoney(portfolioMetrics.totalRequired)}
                    </div>
                    <span className="text-[10px] text-rose-600 font-medium">{portfolioMetrics.coverageRate}{translate("% total coverage ratio")}</span>
                </Card>

                <Card className="p-4 bg-paper-2 border border-rule shadow-xs">
                    <div className="flex items-center justify-between text-xs text-amber-600 font-semibold">
                        <span>{translate("PAR 30+ Loans")}</span>
                    </div>
                    <div className="mt-2 text-lg xl:text-xl font-bold tabular-nums break-words text-amber-700 font-mono">
                        {portfolioMetrics.par30Count}
                    </div>
                    <span className="text-[10px] text-amber-600 font-medium">{translate("Overdue")}{' '}{translate(">")} {translate("30 days")}</span>
                </Card>

                <Card className="p-4 bg-paper-2 border border-rule shadow-xs">
                    <div className="flex items-center justify-between text-xs text-rose-600 font-semibold">
                        <span>{translate("NPL 90+ Default")}</span>
                    </div>
                    <div className="mt-2 text-lg xl:text-xl font-bold tabular-nums break-words text-rose-800 font-mono">
                        {portfolioMetrics.nplCount}
                    </div>
                    <span className="text-[10px] text-rose-700 font-medium">{translate("Non-performing book")}</span>
                </Card>

                <Card className="p-4 bg-paper-2 border border-rule shadow-xs">
                    <div className="flex items-center justify-between text-xs text-accent font-semibold">
                        <span>{translate("Latest Run Movement")}</span>
                    </div>
                    <div className="mt-2 text-xl font-black text-accent font-mono tracking-tight">
                        {latestRun ? formatMoney(latestRun.total_provision_movement) : translate("0.00")}
                    </div>
                    <span className="text-[10px] text-accent font-medium">
                        {latestRun ? `As of ${latestRun.run_date}` : translate("No completed runs")}
                    </span>
                </Card>
            </div>

            {/* Tabs Navigation */}
            <div className="flex items-center gap-2 border-b border-rule pb-2 text-xs font-bold select-none">
                <button
                    type="button"
                    onClick={() => setActiveTab("RUNS")}
                    className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
                        activeTab === "RUNS"
                            ? "bg-slate-900 text-white shadow-sm"
                            : "text-ink-2 hover:bg-slate-200/70"
                    }`}
                >
                    <span>{translate("Provisioning Runs Ledger (")}{ledgerRuns.length})</span>
                </button>

                <button
                    type="button"
                    onClick={() => setActiveTab("PORTFOLIO")}
                    className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
                        activeTab === "PORTFOLIO"
                            ? "bg-slate-900 text-white shadow-sm"
                            : "text-ink-2 hover:bg-slate-200/70"
                    }`}
                >
                    <span>{translate("Loan Asset Quality & Staging (")}{classifications.length})</span>
                </button>

                <button
                    type="button"
                    onClick={() => setActiveTab("POLICIES")}
                    className={`px-4 py-2 rounded-xl transition flex items-center gap-1.5 ${
                        activeTab === "POLICIES"
                            ? "bg-slate-900 text-white shadow-sm"
                            : "text-ink-2 hover:bg-slate-200/70"
                    }`}
                >
                    <span>{translate("Classification Policies (")}{policies.length})</span>
                </button>
            </div>

            {/* ═════════════════ TAB 1: RUNS LEDGER ═════════════════ */}
            {activeTab === "RUNS" && (
                <div className="space-y-4">
                    {loadingRuns ? (
                        <Spinner label={translate("Loading Provisioning Runs...")} />
                    ) : ledgerRuns.length === 0 ? (
                        <Empty message="No provisioning runs executed yet. Click 'Run Provisioning Batch' to evaluate loan portfolio." />
                    ) : (
                        <div className="bg-paper-2 rounded-2xl border border-rule overflow-hidden shadow-xs">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-paper-3 text-ink-2 font-bold border-b border-rule  text-[10px]">
                                        <tr>
                                            <th className="py-3 px-4">{translate("Run Date")}</th>
                                            <th className="py-3 px-4">{translate("Status")}</th>
                                            <th className="py-3 px-4 text-center">{translate("Loans Assessed")}</th>
                                            <th className="py-3 px-4 text-right">{translate("Required Provision")}</th>
                                            <th className="py-3 px-4 text-right">{translate("Provision Movement")}</th>
                                            <th className="py-3 px-4">{translate("Completed At")}</th>
                                            <th className="py-3 px-4 text-right">{translate("Actions")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule font-medium">
                                        {ledgerRuns.map((r) => {
                                            const movement = typeof r.total_provision_movement === "string" ? parseFloat(r.total_provision_movement) : Number(r.total_provision_movement) || 0;
                                            return (
                                                <tr key={r.id} className="hover:bg-paper-3/80 transition">
                                                    <td className="py-3.5 px-4 font-mono font-bold text-ink">{r.run_date}
                                                        {r.rerun_of_run_id && (
                                                            <span className="ml-2 text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-full px-1.5 py-0.5">
                                                                {translate("RERUN")}</span>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4">
                                                        <Badge color={r.status_code === "COMPLETED" ? "green" : r.status_code === "FAILED" ? "red" : "yellow"}>
                                                            {r.status_code}
                                                        </Badge>
                                                    </td>
                                                    <td className="py-3.5 px-4 text-center font-mono font-bold text-ink">
                                                        {r.total_loans_assessed} {translate("loans")}</td>
                                                    <td className="py-3.5 px-4 text-right font-mono font-extrabold text-ink">
                                                        {formatMoney(r.total_required_provision)}
                                                    </td>
                                                    <td className={`py-3.5 px-4 text-right font-mono font-bold ${movement >= 0 ? "text-rose-600" : "text-emerald-600"}`}>
                                                        {movement > 0 ? `+${formatMoney(movement)}` : formatMoney(movement)}
                                                    </td>
                                                    <td className="py-3.5 px-4 font-mono text-[11px] text-muted">
                                                        {r.completed_at ? new Date(r.completed_at).toLocaleString() : translate("In Progress")}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                                        {canExecute && r.status_code === "FAILED" && (
                                                            <button
                                                                type="button"
                                                                disabled={retryMut.isPending}
                                                                onClick={() => {
                                                                    const confirmed = window.confirm(
                                                                        `Retry provisioning for ${r.run_date} without creating a rerun record?`
                                                                    );
                                                                    if (confirmed) retryMut.mutate(r.id);
                                                                }}
                                                                className="mr-2 px-2.5 py-1 text-xs font-bold text-red-700 hover:text-red-900 hover:bg-red-50 rounded-lg transition disabled:opacity-50"
                                                            >
                                                                {retryMut.isPending ? translate("Retrying...") : translate("Retry")}
                                                            </button>
                                                        )}
                                                        {canExecute && r.status_code === "COMPLETED" && r.id === latestRun?.id && (
                                                            <button
                                                                type="button"
                                                                disabled={rerunMut.isPending}
                                                                onClick={() => {
                                                                    const confirmed = window.confirm(
                                                                        `Re-run provisioning for ${r.run_date} using current loan balances and active policies? A new audit run will be created and the original run will be preserved.`
                                                                    );
                                                                    if (confirmed) rerunMut.mutate(r.id);
                                                                }}
                                                                className="px-2.5 py-1 text-xs font-bold text-amber-700 hover:text-amber-900 hover:bg-amber-50 rounded-lg transition disabled:opacity-50"
                                                            >
                                                                {rerunMut.isPending ? translate("Rerunning...") : translate("Re-run")}
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setSelectedRunId(r.id);
                                                                setShowRunDetailModal(true);
                                                            }}
                                                            className="px-2.5 py-1 text-xs font-bold text-accent hover:text-indigo-800 hover:bg-indigo-50 rounded-lg transition"
                                                        >
                                                            {translate("View Drilldown")}</button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* ═════════════════ TAB 2: LOAN ASSET QUALITY ═════════════════ */}
            {activeTab === "PORTFOLIO" && (
                <div className="space-y-4">
                    {/* Filter Bar */}
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-paper-2 p-3.5 rounded-2xl border border-rule shadow-xs">
                        <div className="flex-1 w-full sm:w-auto">
                            <Input
                                placeholder={translate("Search by loan reference ID...")}
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="text-xs"
                            />
                        </div>

                        <div className="flex items-center gap-2 w-full sm:w-auto">
                            <Select
                                value={selectedStageFilter}
                                onChange={(e) => setSelectedStageFilter(e.target.value)}
                                className="text-xs w-44"
                            >
                                <option value="ALL">{translate("All Risk Stages")}</option>
                                <option value="PASS"> {translate("Stage 1: Pass (0 DPD)")}</option>
                                <option value="WATCH"> {translate("Stage 2: Watch (1–29 DPD)")}</option>
                                <option value="SUBSTANDARD"> {translate("Stage 3: Sub-Standard (30–59 DPD)")}</option>
                                <option value="DOUBTFUL"> {translate("Stage 3: Doubtful (60–89 DPD)")}</option>
                                <option value="LOSS"> {translate("Stage 3: Loss (90+ DPD)")}</option>
                            </Select>
                        </div>
                    </div>

                    {loadingClassifications ? (
                        <Spinner label={translate("Loading Asset Classifications...")} />
                    ) : classifications.length === 0 ? (
                        <Empty message="No loan classifications recorded. Execute a provisioning run to categorize portfolio risk." />
                    ) : (
                        <div className="bg-paper-2 rounded-2xl border border-rule overflow-hidden shadow-xs">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-paper-3 text-ink-2 font-bold border-b border-rule  text-[10px]">
                                        <tr>
                                            <th className="py-3 px-4">{translate("Loan ID")}</th>
                                            <th className="py-3 px-4">{translate("Risk Classification")}</th>
                                            <th className="py-3 px-4 text-center">{translate("Days Past Due (DPD)")}</th>
                                            <th className="py-3 px-4 text-right">{translate("Outstanding Principal")}</th>
                                            <th className="py-3 px-4 text-right">{translate("Provision Base")}</th>
                                            <th className="py-3 px-4 text-center">{translate("Provision Rate")}</th>
                                            <th className="py-3 px-4 text-right">{translate("Required Reserve")}</th>
                                            <th className="py-3 px-4">{translate("Classified Date")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule font-medium">
                                        {classifications
                                            .filter((c) => !searchTerm || c.loan_id.toLowerCase().includes(searchTerm.toLowerCase()))
                                            .map((c) => (
                                                <tr key={c.id} className="hover:bg-paper-3/80 transition">
                                                    <td className="py-3 px-4 font-mono font-bold text-accent truncate max-w-[150px]">
                                                        {c.loan_id}
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        {getStageBadge(c.classification_code)}
                                                    </td>
                                                    <td className="py-3 px-4 text-center font-mono font-bold">
                                                        <span className={`px-2 py-0.5 rounded-full ${c.days_past_due > 0 ? "bg-rose-100 text-rose-800" : "bg-paper-3 text-ink-2"}`}>
                                                            {c.days_past_due} {translate("days")}</span>
                                                    </td>
                                                    <td className="py-3 px-4 text-right font-mono text-ink-2">
                                                        {formatMoney(c.outstanding_principal)}
                                                    </td>
                                                    <td className="py-3 px-4 text-right font-mono font-bold text-ink">
                                                        {formatMoney(c.provision_base)}
                                                    </td>
                                                    <td className="py-3 px-4 text-center font-mono font-extrabold text-ink">
                                                        {c.provision_rate}%
                                                    </td>
                                                    <td className="py-3 px-4 text-right font-mono font-black text-rose-700">
                                                        {formatMoney(c.required_provision)}
                                                    </td>
                                                    <td className="py-3 px-4 font-mono text-[11px] text-muted">
                                                        {c.classification_date}
                                                    </td>
                                                </tr>
                                            ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* ═════════════════ TAB 3: POLICIES CONFIG ═════════════════ */}
            {activeTab === "POLICIES" && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <p className="text-xs text-muted">
                            {translate("Configurable BNR prudential classification rules and reserve percentages. Default DPD bands are 0, 1–29, 30–59, 60–89, and 90+ days.")}</p>
                        {canManagePolicies && (
                            <Button size="sm" onClick={() => seedPoliciesMut.mutate()} disabled={seedPoliciesMut.isPending}>
                                {translate("Reset BNR Defaults (5 Bands)")}</Button>
                        )}
                    </div>

                    {loadingPolicies ? (
                        <Spinner label={translate("Loading Policies...")} />
                    ) : policies.length === 0 ? (
                        <Empty message="No provisioning policies defined yet. Click 'Reset BNR Defaults' to configure default bands." />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {policies.map((p) => (
                                <Card key={p.id} className="p-4 bg-paper-2 border border-rule shadow-xs relative flex flex-col justify-between">
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            {getStageBadge(p.classification_code)}
                                            <span className="text-xl font-black text-ink font-mono">
                                                {p.provision_rate}%
                                            </span>
                                        </div>

                                        <h4 className="text-sm font-bold text-ink">{p.classification_name}</h4>
                                        <p className="text-xs text-muted mt-1">{p.description || "Regulatory asset quality threshold."}</p>

                                        <div className="mt-3 p-2 rounded-xl bg-paper-3 border border-rule flex items-center justify-between text-xs font-mono">
                                            <span className="text-muted">{translate("DPD Range:")}</span>
                                            <span className="font-bold text-ink">
                                                {p.min_dpd}, {p.max_dpd !== null ? `${p.max_dpd} days` : translate("Unlimited (Default)")}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="mt-4 pt-3 border-t border-rule flex items-center justify-between text-xs">
                                        <Badge color={p.is_active ? "green" : "gray"}>
                                            {p.is_active ? translate("Active Rule") : translate("Inactive")}
                                        </Badge>
                                        {canManagePolicies && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditingPolicy(p);
                                                    setPolicyForm({
                                                        institution_id: p.institution_id,
                                                        classification_code: p.classification_code,
                                                        classification_name: p.classification_name,
                                                        min_dpd: p.min_dpd,
                                                        max_dpd: p.max_dpd,
                                                        provision_rate: typeof p.provision_rate === "string" ? parseFloat(p.provision_rate) : Number(p.provision_rate),
                                                        description: p.description || "",
                                                    });
                                                    setShowPolicyModal(true);
                                                }}
                                                className="font-bold text-accent hover:text-indigo-800"
                                            >
                                                {translate("Edit Rule")}</button>
                                        )}
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* ═════════════════ MODAL: EXECUTE RUN ═════════════════ */}
            <Modal
                isOpen={showRunModal}
                onClose={() => setShowRunModal(false)}
                title={translate("Execute Loan Loss Provisioning")}
                subtitle="Evaluates portfolio loans and establishes regulatory credit reserves"
                size="md"
            >
                <div className="space-y-4">
                    {/* Execution Mode Selector */}
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-ink-2 block">{translate("Select Processing Mode")}</label>
                        <div className="space-y-2">
                            {/* Monthly Batch Option */}
                            {provStatus && provStatus.is_monthly_batch_required && (
                                <label
                                    onClick={() => setRunMode("MONTHLY_BATCH")}
                                    className={`p-3 rounded-xl border flex items-start gap-3 cursor-pointer transition ${
                                        runMode === "MONTHLY_BATCH"
                                            ? "bg-amber-500/10 border-amber-500 text-amber-950 font-bold"
                                            : "border-rule hover:bg-paper-3 text-ink-2"
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name="runMode"
                                        checked={runMode === "MONTHLY_BATCH"}
                                        onChange={() => setRunMode("MONTHLY_BATCH")}
                                        className="mt-1"
                                    />
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-black text-amber-950">{translate("Monthly Batch Close:")}{' '}{provStatus.required_month_name}
                                            </span>
                                            <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white text-[9px] font-extrabold ">
                                                {translate("Required")}</span>
                                        </div>
                                        <p className="text-[11px] font-normal text-amber-900/80 mt-0.5">
                                            {translate("Executes mandatory month-end loan loss provisioning as of")}{' '}<strong>{provStatus.required_month_date}</strong>{translate(". Required to close the prior calendar month.")}</p>
                                    </div>
                                </label>
                            )}

                            {/* Sequential Catch-Up Option */}
                            {provStatus && (provStatus.skipped_days_count > 0) && (
                                <label
                                    onClick={() => setRunMode("SEQUENTIAL_CATCH_UP")}
                                    className={`p-3 rounded-xl border flex items-start gap-3 cursor-pointer transition ${
                                        runMode === "SEQUENTIAL_CATCH_UP"
                                            ? "bg-indigo-500/10 border-accent text-indigo-950 font-bold"
                                            : "border-rule hover:bg-paper-3 text-ink-2"
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name="runMode"
                                        checked={runMode === "SEQUENTIAL_CATCH_UP"}
                                        onChange={() => setRunMode("SEQUENTIAL_CATCH_UP")}
                                        className="mt-1"
                                    />
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-black text-indigo-950">{translate("Batch Catch-Up: All")}{' '}{provStatus.skipped_days_count} {translate("Skipped Days")}</span>
                                            <span className="px-1.5 py-0.5 rounded bg-accent text-white text-[9px] font-extrabold ">
                                                {translate("Recommended")}</span>
                                        </div>
                                        <p className="text-[11px] font-normal text-indigo-900/80 mt-0.5">
                                            {translate("Executes sequential batch calculation across all skipped dates (")}{provStatus.skipped_dates[0]} {translate("to")}{' '}{provStatus.skipped_dates[provStatus.skipped_dates.length - 1]}).
                                        </p>
                                    </div>
                                </label>
                            )}

                            {/* Single Date Option */}
                            <label
                                onClick={() => setRunMode("SINGLE")}
                                className={`p-3 rounded-xl border flex items-start gap-3 cursor-pointer transition ${
                                    runMode === "SINGLE"
                                        ? "bg-paper-3 border-slate-600 text-ink font-bold"
                                        : "border-rule hover:bg-paper-3 text-ink-2"
                                }`}
                            >
                                <input
                                    type="radio"
                                    name="runMode"
                                    checked={runMode === "SINGLE"}
                                    onChange={() => setRunMode("SINGLE")}
                                    className="mt-1"
                                />
                                <div>
                                    <span className="text-xs font-black text-ink">
                                         {translate("Single Date Assessment")}</span>
                                    <p className="text-[11px] font-normal text-ink-2 mt-0.5">
                                        {translate("Run provisioning for a single custom or current date.")}</p>
                                </div>
                            </label>
                        </div>
                    </div>

                    {/* Single Date Input */}
                    {runMode === "SINGLE" && (
                        <div className="space-y-2">
                            <Field label={translate("Assessment Effective Date (Must Match Active EOD Business Day)")}>
                                <Input
                                    type="date"
                                    value={runFormDate}
                                    onChange={(e) => setRunFormDate(e.target.value)}
                                    className="font-mono text-xs"
                                />
                            </Field>
                            {provStatus?.business_date && runFormDate !== provStatus.business_date && (
                                <p className="text-[11px] text-rose-700 font-semibold bg-rose-50 p-2 rounded-lg border border-rose-200">{translate("Active EOD Business Day is")}{' '}<strong>{provStatus.business_date}</strong>{translate(". Loan provisioning can only be run when the target date matches the active business day.")}</p>
                            )}
                            {provStatus?.business_date && runFormDate === provStatus.business_date && (
                                <p className="text-[11px] text-emerald-700 font-medium bg-emerald-50 p-2 rounded-lg border border-emerald-200">{translate("Target date matches active EOD Business Day (")}<strong>{provStatus.business_date}</strong>).
                                </p>
                            )}
                        </div>
                    )}

                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
                        <p className="font-bold">{translate("Regulatory Batch Processing Note:")}</p>
                        <p className="text-[11px] leading-relaxed">
                            {runMode === "MONTHLY_BATCH"
                                ? `This will finalize prior month provisions for ${provStatus?.required_month_name || "the prior month"} as of ${provStatus?.required_month_date || "month-end"}, computing IFRS 9 staging and GL movements.`
                                : runMode === "SEQUENTIAL_CATCH_UP"
                                ? `This will run sequentially across all ${provStatus?.skipped_days_count || 0} missing dates, computing DPD changes and updating stage classifications in chronological order.`
                                : `This batch will calculate DPD across all disbursed loans for ${runFormDate}, determine loan staging, and establish required allowance reserves.`}
                        </p>
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-rule">
                        <Button variant="ghost" onClick={() => setShowRunModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button
                            variant="primary"
                            onClick={() => {
                                if (runMode === "MONTHLY_BATCH") {
                                    executeBatchMut.mutate({
                                        institution_id: institutionId,
                                        is_monthly_batch: true,
                                        run_mode: "MONTHLY_BATCH",
                                    });
                                } else if (runMode === "SEQUENTIAL_CATCH_UP") {
                                    executeBatchMut.mutate({
                                        institution_id: institutionId,
                                        dates: provStatus?.skipped_dates || [],
                                        run_mode: "SEQUENTIAL_CATCH_UP",
                                    });
                                } else {
                                    executeRunMut.mutate({ runDate: runFormDate });
                                }
                            }}
                            disabled={
                                executeRunMut.isPending ||
                                executeBatchMut.isPending ||
                                (runMode === "SINGLE" && !!provStatus?.business_date && runFormDate !== provStatus.business_date)
                            }
                            className={
                                runMode === "MONTHLY_BATCH"
                                    ? "bg-amber-600 hover:bg-amber-700"
                                    : runMode === "SEQUENTIAL_CATCH_UP"
                                    ? "bg-accent hover:bg-accent-hover"
                                    : undefined
                            }
                        >
                            {executeRunMut.isPending || executeBatchMut.isPending
                                ? translate("Executing Provisioning...")
                                : runMode === "MONTHLY_BATCH"
                                ? ` Execute ${provStatus?.required_month_name || "Monthly"} Batch`
                                : runMode === "SEQUENTIAL_CATCH_UP"
                                ? `Run Batch Catch-Up (${provStatus?.skipped_days_count || 0} Days)`
                                : translate(" Run Batch Calculation")}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ═════════════════ MODAL: POLICY CREATE/EDIT ═════════════════ */}
            <Modal
                isOpen={showPolicyModal}
                onClose={() => {
                    setShowPolicyModal(false);
                    setEditingPolicy(null);
                }}
                title={editingPolicy ? translate("Edit Classification Policy") : translate("Create Provisioning Policy")}
                size="md"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        savePolicyMut.mutate(policyForm);
                    }}
                    className="space-y-3.5"
                >
                    <Field label={translate("Classification Code *")}>
                        <Input
                            value={policyForm.classification_code}
                            onChange={(e) => setPolicyForm({ ...policyForm, classification_code: e.target.value.toUpperCase() })}
                            required
                            disabled={!!editingPolicy}
                            className="font-mono text-xs "
                        />
                    </Field>

                    <Field label={translate("Classification Name *")}>
                        <Input
                            value={policyForm.classification_name}
                            onChange={(e) => setPolicyForm({ ...policyForm, classification_name: e.target.value })}
                            required
                            className="text-xs"
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Min DPD (Days) *")}>
                            <Input
                                type="number"
                                min={0}
                                value={policyForm.min_dpd}
                                onChange={(e) => setPolicyForm({ ...policyForm, min_dpd: parseInt(e.target.value, 10) || 0 })}
                                required
                                className="font-mono text-xs"
                            />
                        </Field>
                        <Field label={translate("Max DPD (Leave empty for Loss)")}>
                            <Input
                                type="number"
                                min={0}
                                value={policyForm.max_dpd ?? ""}
                                onChange={(e) => setPolicyForm({ ...policyForm, max_dpd: e.target.value ? parseInt(e.target.value, 10) : null })}
                                className="font-mono text-xs"
                            />
                        </Field>
                    </div>

                    <Field label={translate("Provision Rate % *")}>
                        <Input
                            type="number"
                            step="0.01"
                            min={0}
                            max={100}
                            value={policyForm.provision_rate}
                            onChange={(e) => setPolicyForm({ ...policyForm, provision_rate: parseFloat(e.target.value) || 0 })}
                            required
                            className="font-mono text-xs font-bold"
                        />
                    </Field>

                    <Field label={translate("Description")}>
                        <Input
                            value={policyForm.description || ""}
                            onChange={(e) => setPolicyForm({ ...policyForm, description: e.target.value })}
                            className="text-xs"
                        />
                    </Field>

                    <div className="flex justify-end gap-2 pt-2 border-t border-rule">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => {
                                setShowPolicyModal(false);
                                setEditingPolicy(null);
                            }}
                        >
                            {translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={savePolicyMut.isPending}>
                            {savePolicyMut.isPending ? translate("Saving...") : translate("Save Policy")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ═════════════════ MODAL: RUN DRILLDOWN ═════════════════ */}
            <Modal
                isOpen={showRunDetailModal}
                onClose={() => setShowRunDetailModal(false)}
                title={translate("Provisioning Run Drilldown & Breakdown")}
                subtitle={selectedRunDetail ? `Run Date: ${selectedRunDetail.run_date} • ${selectedRunDetail.total_loans_assessed} Loans Assessed` : undefined}
                size="xl"
            >
                {selectedRunDetail && (
                    <div className="space-y-4">
                        {/* Staging Summary */}
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs">
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                                <span className="text-[10px] font-bold text-emerald-800  block">{translate("Pass / Normal (1%)")}</span>
                                <span className="text-base font-black text-emerald-900 font-mono">{selectedRunDetail.pass_count} {translate("loans")}</span>
                                <span className="text-[10px] text-emerald-700 font-mono block">{formatMoney(selectedRunDetail.pass_provision)}</span>
                            </div>
                            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                                <span className="text-[10px] font-bold text-amber-800  block">{translate("Watch (5%)")}</span>
                                <span className="text-base font-black text-amber-900 font-mono">{selectedRunDetail.watch_count} {translate("loans")}</span>
                                <span className="text-[10px] text-amber-700 font-mono block">{formatMoney(selectedRunDetail.watch_provision)}</span>
                            </div>
                            <div className="p-3 rounded-xl bg-orange-50 border border-orange-200">
                                <span className="text-[10px] font-bold text-orange-800  block">{translate("Substandard (20%)")}</span>
                                <span className="text-base font-black text-orange-900 font-mono">{selectedRunDetail.substandard_count} {translate("loans")}</span>
                                <span className="text-[10px] text-orange-700 font-mono block">{formatMoney(selectedRunDetail.substandard_provision)}</span>
                            </div>
                            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                                <span className="text-[10px] font-bold text-rose-800  block">{translate("Doubtful (50%)")}</span>
                                <span className="text-base font-black text-rose-900 font-mono">{selectedRunDetail.doubtful_count} {translate("loans")}</span>
                                <span className="text-[10px] text-rose-700 font-mono block">{formatMoney(selectedRunDetail.doubtful_provision)}</span>
                            </div>
                            <div className="p-3 rounded-xl bg-slate-900 text-white border border-slate-700">
                                <span className="text-[10px] font-bold text-slate-300  block">{translate("Loss (100%)")}</span>
                                <span className="text-base font-black text-white font-mono">{selectedRunDetail.loss_count} {translate("loans")}</span>
                                <span className="text-[10px] text-slate-300 font-mono block">{formatMoney(selectedRunDetail.loss_provision)}</span>
                            </div>
                        </div>

                        {/* Per-Loan Entries */}
                        <div className="max-h-[350px] overflow-y-auto border border-rule rounded-xl">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-paper-3 text-ink-2 font-bold sticky top-0 border-b border-rule  text-[10px]">
                                    <tr>
                                        <th className="py-2.5 px-3">{translate("Loan ID")}</th>
                                        <th className="py-2.5 px-3">{translate("Classification")}</th>
                                        <th className="py-2.5 px-3 text-center">{translate("DPD")}</th>
                                        <th className="py-2.5 px-3 text-right">{translate("Provision Base")}</th>
                                        <th className="py-2.5 px-3 text-center">{translate("Rate")}</th>
                                        <th className="py-2.5 px-3 text-right">{translate("Required Provision")}</th>
                                        <th className="py-2.5 px-3 text-right">{translate("Net Movement")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule font-medium">
                                    {selectedRunEntries.map((e) => {
                                        const move = typeof e.provision_movement === "string" ? parseFloat(e.provision_movement) : Number(e.provision_movement) || 0;
                                        return (
                                            <tr key={e.id} className="hover:bg-paper-3 transition">
                                                <td className="py-2 px-3 font-mono font-bold text-accent truncate max-w-[120px]">
                                                    {e.loan_id}
                                                </td>
                                                <td className="py-2 px-3">{getStageBadge(e.classification_code)}</td>
                                                <td className="py-2 px-3 text-center font-mono">{e.days_past_due}{translate("d")}</td>
                                                <td className="py-2 px-3 text-right font-mono">{formatMoney(e.provision_base)}</td>
                                                <td className="py-2 px-3 text-center font-mono">{e.provision_rate}%</td>
                                                <td className="py-2 px-3 text-right font-mono font-black text-ink">{formatMoney(e.required_provision)}</td>
                                                <td className={`py-2 px-3 text-right font-mono font-bold ${move >= 0 ? "text-rose-600" : "text-emerald-600"}`}>
                                                    {move > 0 ? `+${formatMoney(move)}` : formatMoney(move)}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        <div className="flex justify-end pt-2 border-t border-rule">
                            <Button variant="secondary" onClick={() => setShowRunDetailModal(false)}>
                                {translate("Close")}</Button>
                        </div>
                    </div>
                )}
            </Modal>
        </div>
    );
};
