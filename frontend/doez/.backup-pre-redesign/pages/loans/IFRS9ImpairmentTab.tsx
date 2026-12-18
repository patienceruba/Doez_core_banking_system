import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { LoanAPI } from "../../api/loans";
import type { IFRS9LoanClassification, IFRS9Setting } from "../../api/loans";
import { Button, Card, Field, Input, Modal, Select, Spinner, Badge } from "../../components/ui";
import { formatErrorMessage } from "../../api/client";
import { downloadBrandedCSV } from "../../utils/csvExport";

interface IFRS9ImpairmentTabProps {
    institutionId: string;
    isAdmin?: boolean;
}

export const IFRS9ImpairmentTab: React.FC<IFRS9ImpairmentTabProps> = ({
    institutionId,
}) => {
    const qc = useQueryClient();
    const [searchTerm, setSearchTerm] = useState("");
    const [stageFilter, setStageFilter] = useState("ALL");
    const [regFilter, setRegFilter] = useState("ALL");

    // Modals
    const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
    const [overridingLoan, setOverridingLoan] = useState<IFRS9LoanClassification | null>(null);
    const [overrideForm, setOverrideForm] = useState({
        requested_stage: 2,
        reason: "",
    });
    const [actionMessage, setActionMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

    // Query IFRS 9 Report
    const {
        data: report,
        isLoading,
        error,
        refetch,
    } = useQuery({
        queryKey: ["ifrs9-report", institutionId],
        queryFn: () => LoanAPI.getIFRS9Report(institutionId),
        enabled: !!institutionId,
    });

    // Settings form state
    const [settingsForm, setSettingsForm] = useState<Partial<IFRS9Setting>>({});

    const handleOpenSettings = () => {
        if (!report?.settings) return;
        const s = report.settings;
        setSettingsForm({
            stage_1_max_dpd: Number(s.stage_1_max_dpd),
            stage_2_max_dpd: Number(s.stage_2_max_dpd),
            stage_1_pd_rate: Number(s.stage_1_pd_rate),
            stage_2_pd_rate: Number(s.stage_2_pd_rate),
            stage_3_pd_rate: Number(s.stage_3_pd_rate),
            unsecured_lgd_rate: Number(s.unsecured_lgd_rate),
            secured_lgd_rate: Number(s.secured_lgd_rate),
            macroeconomic_overlay_factor: Number(s.macroeconomic_overlay_factor),
            regulatory_normal_rate: Number(s.regulatory_normal_rate),
            regulatory_watch_rate: Number(s.regulatory_watch_rate),
            regulatory_substandard_rate: Number(s.regulatory_substandard_rate),
            regulatory_doubtful_rate: Number(s.regulatory_doubtful_rate),
            regulatory_loss_rate: Number(s.regulatory_loss_rate),
        });
        setIsSettingsModalOpen(true);
    };

    // Mutations
    const updateSettingsMutation = useMutation({
        mutationFn: (payload: Partial<IFRS9Setting>) =>
            LoanAPI.updateIFRS9Settings(payload, institutionId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["ifrs9-report", institutionId] });
            setIsSettingsModalOpen(false);
            setActionMessage({ type: "success", text: "IFRS 9 modeling parameters updated and report recalculated!" });
            setTimeout(() => setActionMessage(null), 4000);
        },
        onError: (err) => {
            setActionMessage({ type: "error", text: formatErrorMessage(err) });
        },
    });

    const overrideMutation = useMutation({
        mutationFn: (payload: { loan_id: string; requested_stage: number; reason: string }) =>
            LoanAPI.overrideIFRS9Stage(payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["ifrs9-report", institutionId] });
            setOverridingLoan(null);
            setActionMessage({ type: "success", text: "Qualitative stage override recorded successfully!" });
            setTimeout(() => setActionMessage(null), 4000);
        },
        onError: (err) => {
            setActionMessage({ type: "error", text: formatErrorMessage(err) });
        },
    });

    const formatMoney = (val: number | string, cur = "RWF") => {
        const n = typeof val === "string" ? parseFloat(val) : val;
        return `${(n || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ${cur}`;
    };

    const loansList = report?.loans || [];
    const summary = report?.portfolio_summary;

    const filteredLoans = useMemo(() => {
        return loansList.filter((l) => {
            const matchesSearch =
                !searchTerm ||
                l.loan_account_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
                l.client_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                l.product_name.toLowerCase().includes(searchTerm.toLowerCase());

            const matchesStage = stageFilter === "ALL" || l.effective_stage.toString() === stageFilter;
            const matchesReg = regFilter === "ALL" || l.regulatory_classification === regFilter;

            return matchesSearch && matchesStage && matchesReg;
        });
    }, [loansList, searchTerm, stageFilter, regFilter]);

    const exportToCSV = () => {
        const headers = [
            "Loan Account #",
            "Borrower Name",
            "Credit Product",
            "Days Past Due (DPD)",
            "IFRS 9 Stage",
            "Overridden",
            "Override Reason",
            "Exposure at Default (EAD)",
            "Outstanding Principal",
            "Outstanding Interest",
            "Net Collateral FSV",
            "Secured EAD",
            "Unsecured EAD",
            "PD Rate (%)",
            "Effective LGD (%)",
            "IFRS 9 ECL Amount",
            "BNR Regulatory Class",
            "BNR Rate (%)",
            "BNR Provision",
            "Regulatory Deficit Reserve",
        ];
        const rows = filteredLoans.map((l) => [
            l.loan_account_number,
            l.client_name,
            l.product_name,
            l.days_past_due,
            `Stage ${l.effective_stage}`,
            l.is_overridden ? "YES" : "NO",
            l.override_reason || "",
            l.ead,
            l.outstanding_principal,
            l.outstanding_interest,
            l.collateral_net_value,
            l.secured_ead,
            l.unsecured_ead,
            l.pd_rate,
            l.effective_lgd,
            l.ecl_amount,
            l.regulatory_classification,
            l.regulatory_rate,
            l.regulatory_provision,
            l.regulatory_deficit,
        ]);
        downloadBrandedCSV({
            filename: `IFRS9_ECL_Report_${new Date().toISOString().split("T")[0]}`,
            headers,
            rows,
            meta: {
                reportTitle: "IFRS 9 Expected Credit Loss (ECL) Impairment Schedule",
                reportCode: "IFRS9_ECL_SCHEDULE",
            },
        });
    };

    return (
        <div className="space-y-6">
            {/* Header info banner */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 rounded-2xl text-white shadow-xl">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <span className="text-xl">📊</span>
                        <h2 className="text-lg font-bold tracking-tight">IFRS 9 Expected Credit Loss (ECL) & Impairment Engine</h2>
                    </div>
                    <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
                        Computes forward-looking 3-Stage impairment provisions combining quantitative Days Past Due (DPD), 
                        collateral haircut mitigation for Loss Given Default ($LGD$), Probability of Default ($PD$), 
                        and macroeconomic forward-looking overlays alongside Central Bank (BNR) prudential reserve comparisons.
                    </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                    <Button
                        variant="secondary"
                        onClick={handleOpenSettings}
                        className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs py-2"
                    >
                        ⚙️ Configure ECL Parameters
                    </Button>
                    <Button
                        onClick={() => refetch()}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs py-2 font-semibold shadow-md"
                    >
                        ↻ Recompute ECL
                    </Button>
                </div>
            </div>

            {actionMessage && (
                <div
                    className={`p-4 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                        actionMessage.type === "success"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-rose-50 text-rose-800 border-rose-200"
                    }`}
                >
                    <span>{actionMessage.type === "success" ? "✓" : "⚠️"}</span>
                    <span>{actionMessage.text}</span>
                </div>
            )}

            {/* Top Macro Summary KPI Cards */}
            {summary && (
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                    <Card className="p-4 border-slate-200 bg-white">
                        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Portfolio EAD</p>
                        <p className="text-xl font-extrabold text-slate-900 mt-1">{formatMoney(summary.total_ead)}</p>
                        <p className="text-[11px] text-slate-500 mt-1">{summary.total_loans} active credit exposures</p>
                    </Card>

                    <Card className="p-4 border-slate-200 bg-white">
                        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Pledged Net Collateral</p>
                        <p className="text-xl font-extrabold text-indigo-900 mt-1">{formatMoney(summary.total_collateral_net_value)}</p>
                        <p className="text-[11px] text-indigo-600 mt-1 font-medium">Haircut-discounted security</p>
                    </Card>

                    <Card className="p-4 border-slate-200 bg-white">
                        <p className="text-[11px] font-bold text-rose-700 uppercase tracking-wider">Total IFRS 9 ECL</p>
                        <p className="text-xl font-extrabold text-rose-900 mt-1">{formatMoney(summary.total_ifrs9_ecl)}</p>
                        <p className="text-[11px] text-rose-600 mt-1 font-bold">
                            Coverage: {Number(summary.weighted_coverage_ratio || 0).toFixed(2)}%
                        </p>
                    </Card>

                    <Card className="p-4 border-slate-200 bg-white">
                        <p className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">BNR Regulatory Provision</p>
                        <p className="text-xl font-extrabold text-slate-900 mt-1">{formatMoney(summary.total_regulatory_provision)}</p>
                        <p className="text-[11px] text-slate-500 mt-1">Prudential standard reserve</p>
                    </Card>

                    <Card className="p-4 border-slate-200 bg-white">
                        <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">Credit Risk Deficit Reserve</p>
                        <p className="text-xl font-extrabold text-amber-900 mt-1">{formatMoney(summary.total_regulatory_deficit)}</p>
                        <p className="text-[11px] text-amber-600 mt-1 font-medium">
                            {Number(summary.total_regulatory_deficit || 0) > 0 ? "Tier-1 capital allocation needed" : "Sufficient ECL coverage"}
                        </p>
                    </Card>
                </div>
            )}

            {/* 3-Stage Impairment Cards */}
            {summary && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* Stage 1 */}
                    <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 relative overflow-hidden">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                STAGE 1: PERFORMING
                            </span>
                            <span className="text-xs font-semibold text-emerald-900">{summary.stage_1_count} loans</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-2 font-medium">
                            0 – {report?.settings?.stage_1_max_dpd || 30} Days Past Due (12-Month ECL)
                        </p>
                        <div className="mt-3 flex items-baseline justify-between pt-2 border-t border-emerald-200">
                            <div>
                                <span className="text-[10px] text-slate-500 uppercase font-semibold">Exposure (EAD)</span>
                                <p className="font-bold text-slate-900 text-sm">{formatMoney(summary.stage_1_ead)}</p>
                            </div>
                            <div className="text-right">
                                <span className="text-[10px] text-emerald-700 uppercase font-semibold">12m ECL Provision</span>
                                <p className="font-extrabold text-emerald-800 text-sm">{formatMoney(summary.stage_1_ecl)}</p>
                            </div>
                        </div>
                    </div>

                    {/* Stage 2 */}
                    <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 relative overflow-hidden">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                STAGE 2: SICR (UNDERPERFORMING)
                            </span>
                            <span className="text-xs font-semibold text-amber-900">{summary.stage_2_count} loans</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-2 font-medium">
                            {Number(report?.settings?.stage_1_max_dpd || 30) + 1} – {report?.settings?.stage_2_max_dpd || 90} DPD (Lifetime ECL)
                        </p>
                        <div className="mt-3 flex items-baseline justify-between pt-2 border-t border-amber-200">
                            <div>
                                <span className="text-[10px] text-slate-500 uppercase font-semibold">Exposure (EAD)</span>
                                <p className="font-bold text-slate-900 text-sm">{formatMoney(summary.stage_2_ead)}</p>
                            </div>
                            <div className="text-right">
                                <span className="text-[10px] text-amber-800 uppercase font-semibold">Lifetime ECL</span>
                                <p className="font-extrabold text-amber-900 text-sm">{formatMoney(summary.stage_2_ecl)}</p>
                            </div>
                        </div>
                    </div>

                    {/* Stage 3 */}
                    <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/40 relative overflow-hidden">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                STAGE 3: CREDIT-IMPAIRED / DEFAULT
                            </span>
                            <span className="text-xs font-semibold text-rose-900">{summary.stage_3_count} loans</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-2 font-medium">
                            &gt; {report?.settings?.stage_2_max_dpd || 90} Days Past Due (Lifetime ECL / Default)
                        </p>
                        <div className="mt-3 flex items-baseline justify-between pt-2 border-t border-rose-200">
                            <div>
                                <span className="text-[10px] text-slate-500 uppercase font-semibold">Exposure (EAD)</span>
                                <p className="font-bold text-slate-900 text-sm">{formatMoney(summary.stage_3_ead)}</p>
                            </div>
                            <div className="text-right">
                                <span className="text-[10px] text-rose-800 uppercase font-semibold">Lifetime ECL</span>
                                <p className="font-extrabold text-rose-900 text-sm">{formatMoney(summary.stage_3_ecl)}</p>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Filter and Action Bar */}
            <div className="flex flex-col md:flex-row items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
                <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                    <Input
                        placeholder="Search loan #, client name, product..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full md:w-72 text-xs py-1.5"
                    />
                    <Select
                        value={stageFilter}
                        onChange={(e) => setStageFilter(e.target.value)}
                        className="text-xs py-1.5 font-medium"
                    >
                        <option value="ALL">All IFRS 9 Stages</option>
                        <option value="1">Stage 1 (Performing)</option>
                        <option value="2">Stage 2 (SICR)</option>
                        <option value="3">Stage 3 (Credit-Impaired)</option>
                    </Select>
                    <Select
                        value={regFilter}
                        onChange={(e) => setRegFilter(e.target.value)}
                        className="text-xs py-1.5 font-medium"
                    >
                        <option value="ALL">All BNR Regulatory Classes</option>
                        <option value="NORMAL">Normal (1%)</option>
                        <option value="WATCH">Watch (5%)</option>
                        <option value="SUBSTANDARD">Substandard (20%)</option>
                        <option value="DOUBTFUL">Doubtful (50%)</option>
                        <option value="LOSS">Loss (100%)</option>
                    </Select>
                </div>

                <div className="flex items-center gap-2 shrink-0 w-full md:w-auto justify-end">
                    <Button variant="secondary" onClick={exportToCSV} className="text-xs py-1.5">
                        📥 Export IFRS 9 Schedule
                    </Button>
                </div>
            </div>

            {/* Loan-by-Loan Staging & ECL Schedule Table */}
            <Card className="overflow-hidden border border-slate-200 shadow-sm rounded-xl">
                {isLoading ? (
                    <div className="p-12 text-center">
                        <Spinner label="Recalculating IFRS 9 expected credit losses..." />
                    </div>
                ) : error ? (
                    <div className="p-8 text-center text-rose-600">
                        <p className="text-sm font-semibold">Failed to load IFRS 9 ECL report</p>
                        <p className="text-xs text-slate-500 mt-1">{formatErrorMessage(error)}</p>
                        <Button variant="secondary" onClick={() => refetch()} className="mt-3 text-xs">
                            Retry
                        </Button>
                    </div>
                ) : filteredLoans.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                        <div className="text-3xl text-slate-400">📊</div>
                        <p className="text-sm font-bold text-slate-700">No Active Loans to Classify</p>
                        <p className="text-xs text-slate-500">
                            {searchTerm || stageFilter !== "ALL" || regFilter !== "ALL"
                                ? "No loans match the current filters."
                                : "No active disbursed loans found for this institution."}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider">
                                    <th className="p-3.5">Loan / Borrower</th>
                                    <th className="p-3.5 text-center">DPD</th>
                                    <th className="p-3.5 text-center">IFRS 9 Stage</th>
                                    <th className="p-3.5 text-right">Exposure (EAD)</th>
                                    <th className="p-3.5 text-right">Collateral FSV</th>
                                    <th className="p-3.5 text-right">Unsecured EAD</th>
                                    <th className="p-3.5 text-center">PD / LGD</th>
                                    <th className="p-3.5 text-right">IFRS 9 ECL</th>
                                    <th className="p-3.5 text-center">BNR Class</th>
                                    <th className="p-3.5 text-right">BNR Prov.</th>
                                    <th className="p-3.5 text-right">Deficit</th>
                                    <th className="p-3.5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredLoans.map((loan) => (
                                    <tr key={loan.loan_id} className="hover:bg-slate-50/60 transition-colors">
                                        <td className="p-3.5">
                                            <p className="font-mono font-bold text-indigo-700">{loan.loan_account_number}</p>
                                            <p className="font-semibold text-slate-900">{loan.client_name}</p>
                                            <p className="text-[10px] text-slate-500">{loan.product_name}</p>
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <span
                                                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                                                    loan.days_past_due === 0
                                                        ? "bg-emerald-50 text-emerald-800"
                                                        : loan.days_past_due <= 30
                                                        ? "bg-slate-100 text-slate-800"
                                                        : loan.days_past_due <= 90
                                                        ? "bg-amber-50 text-amber-800"
                                                        : "bg-rose-50 text-rose-800"
                                                }`}
                                            >
                                                {loan.days_past_due}d
                                            </span>
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <div className="flex flex-col items-center gap-0.5">
                                                <Badge
                                                    color={
                                                        loan.effective_stage === 1
                                                            ? "green"
                                                            : loan.effective_stage === 2
                                                            ? "amber"
                                                            : "red"
                                                    }
                                                >
                                                    Stage {loan.effective_stage}
                                                </Badge>
                                                {loan.is_overridden && (
                                                    <span
                                                        title={`Manually overridden: ${loan.override_reason}`}
                                                        className="text-[10px] text-amber-700 font-bold flex items-center gap-0.5 cursor-help"
                                                    >
                                                        ⚠️ Overridden
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-3.5 text-right font-medium text-slate-900">
                                            {formatMoney(loan.ead, loan.currency_code)}
                                        </td>
                                        <td className="p-3.5 text-right font-medium text-indigo-900">
                                            {Number(loan.collateral_net_value || 0) > 0 ? (
                                                formatMoney(loan.collateral_net_value, loan.currency_code)
                                            ) : (
                                                <span className="text-slate-400 italic">None</span>
                                            )}
                                        </td>
                                        <td className="p-3.5 text-right font-semibold text-rose-800">
                                            {formatMoney(loan.unsecured_ead, loan.currency_code)}
                                        </td>
                                        <td className="p-3.5 text-center text-[11px] text-slate-700">
                                            <div>PD: {Number(loan.pd_rate || 0).toFixed(1)}%</div>
                                            <div className="text-slate-500">LGD: {Number(loan.effective_lgd || 0).toFixed(1)}%</div>
                                        </td>
                                        <td className="p-3.5 text-right font-extrabold text-rose-900">
                                            {formatMoney(loan.ecl_amount, loan.currency_code)}
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <span
                                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                                                    loan.regulatory_classification === "NORMAL"
                                                        ? "bg-slate-100 text-slate-700"
                                                        : loan.regulatory_classification === "WATCH"
                                                        ? "bg-amber-100 text-amber-800"
                                                        : loan.regulatory_classification === "SUBSTANDARD"
                                                        ? "bg-orange-100 text-orange-800"
                                                        : loan.regulatory_classification === "DOUBTFUL"
                                                        ? "bg-rose-100 text-rose-800"
                                                        : "bg-red-200 text-red-900"
                                                }`}
                                            >
                                                {loan.regulatory_classification} ({loan.regulatory_rate}%)
                                            </span>
                                        </td>
                                        <td className="p-3.5 text-right text-slate-800 font-medium">
                                            {formatMoney(loan.regulatory_provision, loan.currency_code)}
                                        </td>
                                        <td className="p-3.5 text-right">
                                            {Number(loan.regulatory_deficit || 0) > 0 ? (
                                                <span className="text-amber-700 font-bold">
                                                    +{formatMoney(loan.regulatory_deficit, loan.currency_code)}
                                                </span>
                                            ) : (
                                                <span className="text-emerald-700 font-medium">0</span>
                                            )}
                                        </td>
                                        <td className="p-3.5 text-right">
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => {
                                                    setOverridingLoan(loan);
                                                    setOverrideForm({
                                                        requested_stage: loan.effective_stage === 1 ? 2 : loan.effective_stage,
                                                        reason: loan.override_reason || "",
                                                    });
                                                }}
                                                className="text-[11px] py-1 px-2.5 text-slate-700 hover:text-slate-900"
                                            >
                                                SICR Override
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* STAGE QUALITATIVE OVERRIDE MODAL */}
            {overridingLoan && (
                <Modal
                    isOpen={!!overridingLoan}
                    onClose={() => setOverridingLoan(null)}
                    title={`Qualitative SICR Override: ${overridingLoan.loan_account_number}`}
                >
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            overrideMutation.mutate({
                                loan_id: overridingLoan.loan_id,
                                requested_stage: Number(overrideForm.requested_stage),
                                reason: overrideForm.reason,
                            });
                        }}
                        className="space-y-4 text-xs"
                    >
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                            <p className="font-bold text-slate-800">
                                Borrower: {overridingLoan.client_name} | DPD: {overridingLoan.days_past_due} days
                            </p>
                            <p className="text-slate-600">
                                Computed DPD Stage: <span className="font-bold">Stage {overridingLoan.computed_stage}</span> | Exposure:{" "}
                                <span className="font-bold">{formatMoney(overridingLoan.ead, overridingLoan.currency_code)}</span>
                            </p>
                        </div>

                        <Field label="Target IFRS 9 Staging Classification">
                            <Select
                                value={overrideForm.requested_stage}
                                onChange={(e) => setOverrideForm({ ...overrideForm, requested_stage: parseInt(e.target.value) || 2 })}
                                required
                            >
                                <option value={1}>Stage 1 — 12-Month ECL (Performing / Low Risk)</option>
                                <option value={2}>Stage 2 — Lifetime ECL (Significant Increase in Credit Risk)</option>
                                <option value={3}>Stage 3 — Lifetime ECL / Default (Credit-Impaired)</option>
                            </Select>
                            <span className="text-[10px] text-slate-500">Select stage based on Significant Increase in Credit Risk (SICR) qualitative triggers</span>
                        </Field>

                        <Field label="Clinical Credit Justification / Override Rationale">
                            <Input
                                value={overrideForm.reason}
                                onChange={(e) => setOverrideForm({ ...overrideForm, reason: e.target.value })}
                                placeholder="e.g. Restructured due to borrower temporary working capital shock"
                                required
                            />
                            <span className="text-[10px] text-slate-500">Mandatory credit committee or auditor justification (e.g. restructuring, litigation, cash flow distress)</span>
                        </Field>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                            <Button variant="secondary" type="button" onClick={() => setOverridingLoan(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={overrideMutation.isPending || !overrideForm.reason.trim()} className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
                                {overrideMutation.isPending ? "Recording..." : "Apply Qualitative Override"}
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* IFRS 9 SETTINGS & PARAMETERS MODAL */}
            {isSettingsModalOpen && (
                <Modal
                    isOpen={isSettingsModalOpen}
                    onClose={() => setIsSettingsModalOpen(false)}
                    title="Configure IFRS 9 ECL Modeling Parameters"
                >
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            updateSettingsMutation.mutate(settingsForm);
                        }}
                        className="space-y-4 text-xs max-h-[80vh] overflow-y-auto pr-1"
                    >
                        {/* Staging DPD Cutoffs */}
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                            <h4 className="font-bold text-slate-800">Days Past Due (DPD) Staging Cutoffs</h4>
                            <div className="grid grid-cols-2 gap-3">
                                <Field label="Stage 1 Max DPD">
                                    <Input
                                        type="number"
                                        min="0"
                                        max="60"
                                        value={settingsForm.stage_1_max_dpd || 30}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_1_max_dpd: parseInt(e.target.value) || 30 })}
                                        required
                                    />
                                    <span className="text-[10px] text-slate-500">Standard: 30 days</span>
                                </Field>

                                <Field label="Stage 2 Max DPD">
                                    <Input
                                        type="number"
                                        min="31"
                                        max="180"
                                        value={settingsForm.stage_2_max_dpd || 90}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_2_max_dpd: parseInt(e.target.value) || 90 })}
                                        required
                                    />
                                    <span className="text-[10px] text-slate-500">Standard: 90 days</span>
                                </Field>
                            </div>
                        </div>

                        {/* Probability of Default (PD) Rates */}
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                            <h4 className="font-bold text-slate-800">Probability of Default (PD %) Parameters</h4>
                            <div className="grid grid-cols-3 gap-3">
                                <Field label="Stage 1 PD (%)">
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        max="100"
                                        value={settingsForm.stage_1_pd_rate || 2.5}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_1_pd_rate: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-slate-500">12-month PD</span>
                                </Field>

                                <Field label="Stage 2 PD (%)">
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        max="100"
                                        value={settingsForm.stage_2_pd_rate || 12.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_2_pd_rate: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-slate-500">Lifetime PD</span>
                                </Field>

                                <Field label="Stage 3 PD (%)">
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        max="100"
                                        value={settingsForm.stage_3_pd_rate || 100.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_3_pd_rate: parseFloat(e.target.value) || 100 })}
                                        required
                                    />
                                    <span className="text-[10px] text-slate-500">Default PD (100%)</span>
                                </Field>
                            </div>
                        </div>

                        {/* Loss Given Default (LGD) Rates */}
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                            <h4 className="font-bold text-slate-800">Loss Given Default (LGD %) & Macroeconomic Overlay</h4>
                            <div className="grid grid-cols-3 gap-3">
                                <Field label="Unsecured LGD (%)">
                                    <Input
                                        type="number"
                                        step="0.1"
                                        min="0"
                                        max="100"
                                        value={settingsForm.unsecured_lgd_rate || 45.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, unsecured_lgd_rate: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-slate-500">Standard: 45.0%</span>
                                </Field>

                                <Field label="Secured LGD (%)">
                                    <Input
                                        type="number"
                                        step="0.1"
                                        min="0"
                                        max="100"
                                        value={settingsForm.secured_lgd_rate || 15.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, secured_lgd_rate: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-slate-500">Standard: 15.0%</span>
                                </Field>

                                <Field label="Macro Overlay Factor">
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0.5"
                                        max="3.0"
                                        value={settingsForm.macroeconomic_overlay_factor || 1.1}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, macroeconomic_overlay_factor: parseFloat(e.target.value) || 1 })}
                                        required
                                    />
                                    <span className="text-[10px] text-slate-500">ECL multiplier (e.g. 1.10x)</span>
                                </Field>
                            </div>
                        </div>

                        {/* Regulatory Rates */}
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                            <h4 className="font-bold text-slate-800">Central Bank (BNR) Prudential Rates (%)</h4>
                            <div className="grid grid-cols-5 gap-2">
                                <Field label="Normal">
                                    <Input
                                        type="number"
                                        step="0.1"
                                        value={settingsForm.regulatory_normal_rate || 1.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, regulatory_normal_rate: parseFloat(e.target.value) || 0 })}
                                    />
                                </Field>
                                <Field label="Watch">
                                    <Input
                                        type="number"
                                        step="0.1"
                                        value={settingsForm.regulatory_watch_rate || 5.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, regulatory_watch_rate: parseFloat(e.target.value) || 0 })}
                                    />
                                </Field>
                                <Field label="Substandard">
                                    <Input
                                        type="number"
                                        step="0.1"
                                        value={settingsForm.regulatory_substandard_rate || 20.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, regulatory_substandard_rate: parseFloat(e.target.value) || 0 })}
                                    />
                                </Field>
                                <Field label="Doubtful">
                                    <Input
                                        type="number"
                                        step="0.1"
                                        value={settingsForm.regulatory_doubtful_rate || 50.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, regulatory_doubtful_rate: parseFloat(e.target.value) || 0 })}
                                    />
                                </Field>
                                <Field label="Loss">
                                    <Input
                                        type="number"
                                        step="0.1"
                                        value={settingsForm.regulatory_loss_rate || 100.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, regulatory_loss_rate: parseFloat(e.target.value) || 0 })}
                                    />
                                </Field>
                            </div>
                        </div>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                            <Button variant="secondary" type="button" onClick={() => setIsSettingsModalOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={updateSettingsMutation.isPending} className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
                                {updateSettingsMutation.isPending ? "Saving..." : "Save Parameters & Recompute"}
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
};
