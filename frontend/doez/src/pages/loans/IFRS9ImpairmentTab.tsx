import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { LoanAPI } from "../../api/loans";
import type { IFRS9LoanClassification, IFRS9Setting } from "../../api/loans";
import { Button, Card, Field, Input, Modal, Select, Spinner, Badge } from "../../components/ui";
import { formatErrorMessage } from "../../api/client";
import { downloadBrandedCSV } from "../../utils/csvExport";
import { useLanguage } from "../../context/LanguageContext";

interface IFRS9ImpairmentTabProps {
    institutionId: string;
    isAdmin?: boolean;
}

export const IFRS9ImpairmentTab: React.FC<IFRS9ImpairmentTabProps> = ({
    institutionId,
}) => {
    const { t } = useLanguage();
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
        });
        setIsSettingsModalOpen(true);
    };

    // Mutations
    const updateSettingsMutation = useMutation({
        mutationFn: (payload: Partial<IFRS9Setting>) =>
            LoanAPI.updateIFRS9Settings({
                stage1_max_dpd: payload.stage_1_max_dpd,
                stage2_max_dpd: payload.stage_2_max_dpd,
                stage1_pd_rate: payload.stage_1_pd_rate === undefined ? undefined : payload.stage_1_pd_rate / 100,
                stage2_pd_rate: payload.stage_2_pd_rate === undefined ? undefined : payload.stage_2_pd_rate / 100,
                stage3_pd_rate: payload.stage_3_pd_rate === undefined ? undefined : payload.stage_3_pd_rate / 100,
                unsecured_lgd_baseline: payload.unsecured_lgd_rate === undefined ? undefined : payload.unsecured_lgd_rate / 100,
                secured_lgd_baseline: payload.secured_lgd_rate === undefined ? undefined : payload.secured_lgd_rate / 100,
                macroeconomic_overlay: payload.macroeconomic_overlay_factor,
            }, institutionId),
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
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-chrome p-6 rounded-2xl text-white shadow-xl">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <h2 className="text-lg font-bold tracking-tight">{t("IFRS 9 Expected Credit Loss (ECL) & Impairment Engine")}</h2>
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
                        className="bg-paper-2/10 hover:bg-paper-2/20 text-white border-white/20 text-xs py-2"
                    >{t("Configure ECL Parameters")}</Button>
                    <Button
                        onClick={() => refetch()}
                        className="bg-accent hover:bg-accent-hover text-white text-xs py-2 font-semibold shadow-md"
                    >
                        {t("↻ Recompute ECL")}</Button>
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
                    <span>{actionMessage.type === "success" ? "" : ""}</span>
                    <span>{actionMessage.text}</span>
                </div>
            )}

            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                {t("This ECL estimate uses configured stage PD/LGD rates and a macro overlay. It does not yet include probability-weighted macro scenarios, discounted expected cash flows, or historical PD calibration. Use the separate Provisioning report for the BNR calculation; the comparison below is informational and is not an IFRS 9 journal.")}
            </div>

            {/* Top Macro Summary KPI Cards */}
            {summary && (
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
                    <Card className="p-4 border-rule bg-paper-2">
                        <p className="text-[11px] font-bold text-muted ">{t("Total Portfolio EAD")}</p>
                        <p className="text-xl font-extrabold text-ink mt-1">{formatMoney(summary.total_ead)}</p>
                        <p className="text-[11px] text-muted mt-1">{summary.total_loans} {t("active credit exposures")}</p>
                    </Card>

                    <Card className="p-4 border-rule bg-paper-2">
                        <p className="text-[11px] font-bold text-muted ">{t("Pledged Net Collateral")}</p>
                        <p className="text-xl font-extrabold text-indigo-900 mt-1">{formatMoney(summary.total_collateral_net_value)}</p>
                        <p className="text-[11px] text-accent mt-1 font-medium">{t("Haircut-discounted security")}</p>
                    </Card>

                    <Card className="p-4 border-rule bg-paper-2">
                        <p className="text-[11px] font-bold text-rose-700 ">{t("Total IFRS 9 ECL")}</p>
                        <p className="text-xl font-extrabold text-rose-900 mt-1">{formatMoney(summary.total_ifrs9_ecl)}</p>
                        <p className="text-[11px] text-rose-600 mt-1 font-bold">
                            {t("Coverage:")}{Number(summary.weighted_coverage_ratio || 0).toFixed(2)}%
                        </p>
                    </Card>

                    <Card className="p-4 border-rule bg-paper-2">
                        <p className="text-[11px] font-bold text-ink-2 ">{t("BNR Regulatory Provision")}</p>
                        <p className="text-xl font-extrabold text-ink mt-1">
                            {summary.regulatory_policy_configured ? formatMoney(summary.total_regulatory_provision) : "—"}
                        </p>
                        <p className="text-[11px] text-muted mt-1">
                            {!report?.settings.regulatory_comparison_enabled
                                ? t("Comparison disabled")
                                : !summary.regulatory_policy_configured
                                ? t("Configure policies in Provisioning")
                                : summary.regulatory_unclassified_loan_count > 0
                                ? t("{{count}} loans have no matching policy", { count: summary.regulatory_unclassified_loan_count })
                                : t("Based on active provisioning policies")}
                        </p>
                    </Card>

                    <Card className="p-4 border-rule bg-paper-2">
                        <p className="text-[11px] font-bold text-amber-700 ">{t("BNR Provision Above IFRS 9 ECL")}</p>
                        <p className="text-xl font-extrabold text-amber-900 mt-1">
                            {summary.regulatory_policy_configured ? formatMoney(summary.total_regulatory_deficit) : "—"}
                        </p>
                        <p className="text-[11px] text-amber-600 mt-1 font-medium">
                            {summary.regulatory_policy_configured
                                ? Number(summary.total_regulatory_deficit || 0) > 0
                                    ? t("Assess separate prudential reserve treatment")
                                    : t("No BNR excess over ECL")
                                : t("Informational comparison unavailable")}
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
                                {t("STAGE 1: PERFORMING")}</span>
                            <span className="text-xs font-semibold text-emerald-900">{summary.stage_1_count} {t("loans")}</span>
                        </div>
                        <p className="text-[11px] text-ink-2 mt-2 font-medium">
                            0, {report?.settings?.stage_1_max_dpd || 30} {t("Days Past Due (12-Month ECL)")}</p>
                        <div className="mt-3 flex items-baseline justify-between pt-2 border-t border-emerald-200">
                            <div>
                                <span className="text-[10px] text-muted  font-semibold">{t("Exposure (EAD)")}</span>
                                <p className="font-bold text-ink text-sm">{formatMoney(summary.stage_1_ead)}</p>
                            </div>
                            <div className="text-right">
                                <span className="text-[10px] text-emerald-700  font-semibold">{t("12m ECL Provision")}</span>
                                <p className="font-extrabold text-emerald-800 text-sm">{formatMoney(summary.stage_1_ecl)}</p>
                            </div>
                        </div>
                    </div>

                    {/* Stage 2 */}
                    <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 relative overflow-hidden">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                {t("STAGE 2: SICR (UNDERPERFORMING)")}</span>
                            <span className="text-xs font-semibold text-amber-900">{summary.stage_2_count} {t("loans")}</span>
                        </div>
                        <p className="text-[11px] text-ink-2 mt-2 font-medium">
                            {Number(report?.settings?.stage_1_max_dpd || 30) + 1}, {report?.settings?.stage_2_max_dpd || 90} {t("DPD (Lifetime ECL)")}</p>
                        <div className="mt-3 flex items-baseline justify-between pt-2 border-t border-amber-200">
                            <div>
                                <span className="text-[10px] text-muted  font-semibold">{t("Exposure (EAD)")}</span>
                                <p className="font-bold text-ink text-sm">{formatMoney(summary.stage_2_ead)}</p>
                            </div>
                            <div className="text-right">
                                <span className="text-[10px] text-amber-800  font-semibold">{t("Lifetime ECL")}</span>
                                <p className="font-extrabold text-amber-900 text-sm">{formatMoney(summary.stage_2_ecl)}</p>
                            </div>
                        </div>
                    </div>

                    {/* Stage 3 */}
                    <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/40 relative overflow-hidden">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                {t("STAGE 3: CREDIT-IMPAIRED / DEFAULT")}</span>
                            <span className="text-xs font-semibold text-rose-900">{summary.stage_3_count} {t("loans")}</span>
                        </div>
                        <p className="text-[11px] text-ink-2 mt-2 font-medium">
                            &gt; {report?.settings?.stage_2_max_dpd || 90} {t("Days Past Due (Lifetime ECL / Default)")}</p>
                        <div className="mt-3 flex items-baseline justify-between pt-2 border-t border-rose-200">
                            <div>
                                <span className="text-[10px] text-muted  font-semibold">{t("Exposure (EAD)")}</span>
                                <p className="font-bold text-ink text-sm">{formatMoney(summary.stage_3_ead)}</p>
                            </div>
                            <div className="text-right">
                                <span className="text-[10px] text-rose-800  font-semibold">{t("Lifetime ECL")}</span>
                                <p className="font-extrabold text-rose-900 text-sm">{formatMoney(summary.stage_3_ecl)}</p>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Filter and Action Bar */}
            <div className="flex flex-col md:flex-row items-center justify-between gap-3 bg-paper-2 p-3.5 rounded-xl border border-rule">
                <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                    <Input
                        placeholder={t("Search loan #, client name, product...")}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full md:w-72 text-xs py-1.5"
                    />
                    <Select
                        value={stageFilter}
                        onChange={(e) => setStageFilter(e.target.value)}
                        className="text-xs py-1.5 font-medium"
                    >
                        <option value="ALL">{t("All IFRS 9 Stages")}</option>
                        <option value="1">{t("Stage 1 (Performing)")}</option>
                        <option value="2">{t("Stage 2 (SICR)")}</option>
                        <option value="3">{t("Stage 3 (Credit-Impaired)")}</option>
                    </Select>
                    <Select
                        value={regFilter}
                        onChange={(e) => setRegFilter(e.target.value)}
                        className="text-xs py-1.5 font-medium"
                    >
                        <option value="ALL">{t("All BNR Regulatory Classes")}</option>
                        <option value="NORMAL">{t("Normal (1%)")}</option>
                        <option value="WATCH">{t("Watch (5%)")}</option>
                        <option value="SUBSTANDARD">{t("Substandard (20%)")}</option>
                        <option value="DOUBTFUL">{t("Doubtful (50%)")}</option>
                        <option value="LOSS">{t("Loss (100%)")}</option>
                    </Select>
                </div>

                <div className="flex items-center gap-2 shrink-0 w-full md:w-auto justify-end">
                    <Button variant="secondary" onClick={exportToCSV} className="text-xs py-1.5">
                         {t("Export IFRS 9 Schedule")}</Button>
                </div>
            </div>

            {/* Loan-by-Loan Staging & ECL Schedule Table */}
            <Card className="overflow-hidden border border-rule shadow-sm rounded-xl">
                {isLoading ? (
                    <div className="p-12 text-center">
                        <Spinner label={t("Recalculating IFRS 9 expected credit losses...")} />
                    </div>
                ) : error ? (
                    <div className="p-8 text-center text-rose-600">
                        <p className="text-sm font-semibold">{t("Failed to load IFRS 9 ECL report")}</p>
                        <p className="text-xs text-muted mt-1">{formatErrorMessage(error)}</p>
                        <Button variant="secondary" onClick={() => refetch()} className="mt-3 text-xs">
                            {t("Retry")}</Button>
                    </div>
                ) : filteredLoans.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                        <div className="text-3xl text-muted"></div>
                        <p className="text-sm font-bold text-ink-2">{t("No Active Loans to Classify")}</p>
                        <p className="text-xs text-muted">
                            {searchTerm || stageFilter !== "ALL" || regFilter !== "ALL"
                                ? "No loans match the current filters."
                                : "No active disbursed loans found for this institution."}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-paper-3/80 border-b border-rule text-ink-2 font-semibold ">
                                    <th className="p-3.5">{t("Loan / Borrower")}</th>
                                    <th className="p-3.5 text-center">{t("DPD")}</th>
                                    <th className="p-3.5 text-center">{t("IFRS 9 Stage")}</th>
                                    <th className="p-3.5 text-right">{t("Exposure (EAD)")}</th>
                                    <th className="p-3.5 text-right">{t("Collateral FSV")}</th>
                                    <th className="p-3.5 text-right">{t("Unsecured EAD")}</th>
                                    <th className="p-3.5 text-center">{t("PD / LGD")}</th>
                                    <th className="p-3.5 text-right">{t("IFRS 9 ECL")}</th>
                                    <th className="p-3.5 text-center">{t("BNR Class")}</th>
                                    <th className="p-3.5 text-right">{t("BNR Prov.")}</th>
                                    <th className="p-3.5 text-right">{t("Deficit")}</th>
                                    <th className="p-3.5 text-right">{t("Actions")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
                                {filteredLoans.map((loan) => (
                                    <tr key={loan.loan_id} className="hover:bg-paper-3/60 transition-colors">
                                        <td className="p-3.5">
                                            <p className="font-mono font-bold text-accent">{loan.loan_account_number}</p>
                                            <p className="font-semibold text-ink">{loan.client_name}</p>
                                            <p className="text-[10px] text-muted">{loan.product_name}</p>
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <span
                                                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                                                    loan.days_past_due === 0
                                                        ? "bg-emerald-50 text-emerald-800"
                                                        : loan.days_past_due <= 30
                                                        ? "bg-paper-3 text-ink"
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
                                                    {t("Stage")}{loan.effective_stage}
                                                </Badge>
                                                {loan.is_overridden && (
                                                    <span
                                                        title={t("Manually overridden: {{reason}}", { reason: loan.override_reason })}
                                                        className="text-[10px] text-amber-700 font-bold flex items-center gap-0.5 cursor-help"
                                                    >{t("Overridden")}</span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-3.5 text-right font-medium text-ink">
                                            {formatMoney(loan.ead, loan.currency_code)}
                                        </td>
                                        <td className="p-3.5 text-right font-medium text-indigo-900">
                                            {Number(loan.collateral_net_value || 0) > 0 ? (
                                                formatMoney(loan.collateral_net_value, loan.currency_code)
                                            ) : (
                                                <span className="text-muted italic">{t("None")}</span>
                                            )}
                                        </td>
                                        <td className="p-3.5 text-right font-semibold text-rose-800">
                                            {formatMoney(loan.unsecured_ead, loan.currency_code)}
                                        </td>
                                        <td className="p-3.5 text-center text-[11px] text-ink-2">
                                            <div>{t("PD:")}{Number(loan.pd_rate || 0).toFixed(1)}%</div>
                                            <div className="text-muted">{t("LGD:")}{Number(loan.effective_lgd || 0).toFixed(1)}%</div>
                                        </td>
                                        <td className="p-3.5 text-right font-extrabold text-rose-900">
                                            {formatMoney(loan.ecl_amount, loan.currency_code)}
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <span
                                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                                                    loan.regulatory_classification === "NORMAL"
                                                        ? "bg-paper-3 text-ink-2"
                                                        : loan.regulatory_classification === "WATCH"
                                                        ? "bg-amber-100 text-amber-800"
                                                        : loan.regulatory_classification === "SUBSTANDARD"
                                                        ? "bg-orange-100 text-orange-800"
                                                        : loan.regulatory_classification === "DOUBTFUL"
                                                        ? "bg-rose-100 text-rose-800"
                                                        : "bg-red-200 text-red-900"
                                                }`}
                                            >
                                                {t(loan.regulatory_classification)} ({loan.regulatory_rate}%)
                                            </span>
                                        </td>
                                        <td className="p-3.5 text-right text-ink font-medium">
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
                                                className="text-[11px] py-1 px-2.5 text-ink-2 hover:text-ink"
                                            >
                                                {t("SICR Override")}</Button>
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
                    title={t("Qualitative SICR Override: {{account}}", { account: overridingLoan.loan_account_number })}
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
                        <div className="p-3 bg-paper-3 border border-rule rounded-xl space-y-1">
                            <p className="font-bold text-ink">
                                {t("Borrower:")}{overridingLoan.client_name} {t("| DPD:")}{overridingLoan.days_past_due} {t("days")}</p>
                            <p className="text-ink-2">
                                {t("Computed DPD Stage:")}<span className="font-bold">{t("Stage")}{overridingLoan.computed_stage}</span> {t("| Exposure:")}{" "}
                                <span className="font-bold">{formatMoney(overridingLoan.ead, overridingLoan.currency_code)}</span>
                            </p>
                        </div>

                        <Field label={t("Target IFRS 9 Staging Classification")}>
                            <Select
                                value={overrideForm.requested_stage}
                                onChange={(e) => setOverrideForm({ ...overrideForm, requested_stage: parseInt(e.target.value) || 2 })}
                                required
                            >
                                <option value={1}>{t("Stage 1, 12-Month ECL (Performing / Low Risk)")}</option>
                                <option value={2}>{t("Stage 2, Lifetime ECL (Significant Increase in Credit Risk)")}</option>
                                <option value={3}>{t("Stage 3, Lifetime ECL / Default (Credit-Impaired)")}</option>
                            </Select>
                            <span className="text-[10px] text-muted">{t("Select stage based on Significant Increase in Credit Risk (SICR) qualitative triggers")}</span>
                        </Field>

                        <Field label={t("Clinical Credit Justification / Override Rationale")}>
                            <Input
                                value={overrideForm.reason}
                                onChange={(e) => setOverrideForm({ ...overrideForm, reason: e.target.value })}
                                placeholder={t("e.g. Restructured due to borrower temporary working capital shock")}
                                required
                            />
                            <span className="text-[10px] text-muted">{t("Mandatory credit committee or auditor justification (e.g. restructuring, litigation, cash flow distress)")}</span>
                        </Field>

                        <div className="flex justify-end gap-3 pt-3 border-t border-rule">
                            <Button variant="secondary" type="button" onClick={() => setOverridingLoan(null)}>
                                {t("Cancel")}</Button>
                            <Button type="submit" disabled={overrideMutation.isPending || !overrideForm.reason.trim()} className="bg-accent hover:bg-accent-hover text-white font-semibold">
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
                    title={t("Configure IFRS 9 ECL Modeling Parameters")}
                >
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            updateSettingsMutation.mutate(settingsForm);
                        }}
                        className="space-y-4 text-xs max-h-[80vh] overflow-y-auto pr-1"
                    >
                        {/* Staging DPD Cutoffs */}
                        <div className="p-3 bg-paper-3 border border-rule rounded-xl space-y-3">
                            <h4 className="font-bold text-ink">{t("Days Past Due (DPD) Staging Cutoffs")}</h4>
                            <div className="grid grid-cols-2 gap-3">
                                <Field label={t("Stage 1 Max DPD")}>
                                    <Input
                                        type="number"
                                        min="0"
                                        max="60"
                                        value={settingsForm.stage_1_max_dpd ?? 30}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_1_max_dpd: parseInt(e.target.value, 10) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-muted">{t("Standard: 30 days")}</span>
                                </Field>

                                <Field label={t("Stage 2 Max DPD")}>
                                    <Input
                                        type="number"
                                        min="31"
                                        max="180"
                                        value={settingsForm.stage_2_max_dpd ?? 90}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_2_max_dpd: parseInt(e.target.value, 10) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-muted">{t("Standard: 90 days")}</span>
                                </Field>
                            </div>
                        </div>

                        {/* Probability of Default (PD) Rates */}
                        <div className="p-3 bg-paper-3 border border-rule rounded-xl space-y-3">
                            <h4 className="font-bold text-ink">{t("Probability of Default (PD %) Parameters")}</h4>
                            <div className="grid grid-cols-3 gap-3">
                                <Field label={t("Stage 1 PD (%)")}>
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        max="100"
                                        value={settingsForm.stage_1_pd_rate ?? 2.5}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_1_pd_rate: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-muted">{t("12-month PD")}</span>
                                </Field>

                                <Field label={t("Stage 2 PD (%)")}>
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        max="100"
                                        value={settingsForm.stage_2_pd_rate ?? 15.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_2_pd_rate: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-muted">{t("Lifetime PD")}</span>
                                </Field>

                                <Field label={t("Stage 3 PD (%)")}>
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        max="100"
                                        value={settingsForm.stage_3_pd_rate ?? 100.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, stage_3_pd_rate: parseFloat(e.target.value) || 100 })}
                                        required
                                    />
                                    <span className="text-[10px] text-muted">{t("Default PD (100%)")}</span>
                                </Field>
                            </div>
                        </div>

                        {/* Loss Given Default (LGD) Rates */}
                        <div className="p-3 bg-paper-3 border border-rule rounded-xl space-y-3">
                            <h4 className="font-bold text-ink">{t("Loss Given Default (LGD %) & Macroeconomic Overlay")}</h4>
                            <div className="grid grid-cols-3 gap-3">
                                <Field label={t("Unsecured LGD (%)")}>
                                    <Input
                                        type="number"
                                        step="0.1"
                                        min="0"
                                        max="100"
                                        value={settingsForm.unsecured_lgd_rate ?? 45.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, unsecured_lgd_rate: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-muted">{t("Standard: 45.0%")}</span>
                                </Field>

                                <Field label={t("Secured LGD (%)")}>
                                    <Input
                                        type="number"
                                        step="0.1"
                                        min="0"
                                        max="100"
                                        value={settingsForm.secured_lgd_rate ?? 10.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, secured_lgd_rate: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                    <span className="text-[10px] text-muted">{t("Standard: 15.0%")}</span>
                                </Field>

                                <Field label={t("Macro Overlay Factor")}>
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0.5"
                                        max="3.0"
                                        value={settingsForm.macroeconomic_overlay_factor ?? 1.0}
                                        onChange={(e) => setSettingsForm({ ...settingsForm, macroeconomic_overlay_factor: parseFloat(e.target.value) || 1 })}
                                        required
                                    />
                                    <span className="text-[10px] text-muted">{t("ECL multiplier (e.g. 1.10x)")}</span>
                                </Field>
                            </div>
                        </div>

                        <div className="flex justify-end gap-3 pt-3 border-t border-rule">
                            <Button variant="secondary" type="button" onClick={() => setIsSettingsModalOpen(false)}>
                                {t("Cancel")}</Button>
                            <Button type="submit" disabled={updateSettingsMutation.isPending} className="bg-accent hover:bg-accent-hover text-white font-semibold">
                                {updateSettingsMutation.isPending ? t("Saving...") : "Save Parameters & Recompute"}
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
};
