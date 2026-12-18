import React, { useState } from "react";
import type { ReportDataResponse } from "../../api/reports";
import type { AccountingEquationSummary, TrialBalanceEquality, IncomeStatementSummary } from "./types";
import { useLanguage } from "../../context/LanguageContext";

interface ReportHeaderSummaryProps {
    reportData: ReportDataResponse;
    accountingEquation?: AccountingEquationSummary;
    trialBalanceEquality?: TrialBalanceEquality;
    incomeStatementSummary?: IncomeStatementSummary;
    onExportCSV: () => void;
    onCopyTSV: () => void;
    onPrint: () => void;
    isFullScreen: boolean;
    onToggleFullScreen: () => void;
    copySuccess: boolean;
}

export const ReportHeaderSummary: React.FC<ReportHeaderSummaryProps> = ({
    reportData,
    accountingEquation,
    trialBalanceEquality,
    incomeStatementSummary,
    onExportCSV,
    onCopyTSV,
    onPrint,
    isFullScreen,
    onToggleFullScreen,
    copySuccess,
}) => {
    const { t } = useLanguage();
    const [exportDropdownOpen, setExportDropdownOpen] = useState(false);

    return (
        <div className="reports-header-summary-card no-print">
            {/* Top row: Execution Stats & Export Action Bar */}
            <div className="reports-summary-top-row">
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="reports-stat-badge">
                        <span className="reports-stat-badge__dot bg-emerald-400" />
                        <span><strong>{reportData.total_rows}</strong> {t("records")}</span>
                    </span>
                    <span className="reports-stat-badge">
                        <span>⏱ <strong>{reportData.execution_duration_ms} {t("ms")}</strong> {t("execution")}</span>
                    </span>
                    <span className="reports-stat-badge">
                        <span>{new Date(reportData.generated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
                    </span>
                </div>

                {/* Action buttons */}
                <div className="reports-export-actions-group">
                    {/* Copy TSV */}
                    <button
                        type="button"
                        onClick={onCopyTSV}
                        className="btn btn--ghost btn--sm"
                        title={t("Copy rows as TSV for direct paste into Excel or Google Sheets")}
                    >
                        {copySuccess ? (
                            <>
                                <span className="text-emerald-400 font-bold"> {t("Copied to Excel")}</span>
                            </>
                        ) : (
                            <>
                                <svg aria-hidden="true" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                                    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                                </svg>
                                <span>{t("Copy for Excel")}</span>
                            </>
                        )}
                    </button>

                    {/* Export CSV */}
                    <button
                        type="button"
                        onClick={onExportCSV}
                        className="btn btn--ghost btn--sm"
                        title={t("Download official branded CSV spreadsheet")}
                    >
                        <svg aria-hidden="true" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        <span>{t("Export CSV")}</span>
                    </button>

                    {/* Print / Save as PDF */}
                    <button
                        type="button"
                        onClick={onPrint}
                        className="btn btn--primary btn--sm"
                        title={t("Print or Save formal institutional statement PDF")}
                    >
                        <svg aria-hidden="true" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <polyline points="6 9 6 2 18 2 18 9" />
                            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                            <rect width="12" height="8" x="6" y="14" />
                        </svg>
                        <span>{t("Print Statement")}</span>
                    </button>

                    {/* Fullscreen Toggle */}
                    <button
                        type="button"
                        onClick={onToggleFullScreen}
                        className="btn btn--ghost btn--icon btn--sm"
                        title={isFullScreen ? t("Exit Fullscreen") : t("Fullscreen View")}
                    >
                        {isFullScreen ? (
                            <svg aria-hidden="true" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                            </svg>
                        ) : (
                            <svg aria-hidden="true" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                            </svg>
                        )}
                    </button>
                </div>
            </div>

            {/* Reconciliation Indicators */}
            {/* 1. Trial Balance DR/CR Equality */}
            {trialBalanceEquality?.isTrialBalance && (
                <div className={`reports-reconciliation-banner ${trialBalanceEquality.isBalanced ? "is-balanced" : "is-unbalanced"}`}>
                    <div className="flex items-center gap-2">
                        <span className="text-base">{trialBalanceEquality.isBalanced ? "" : ""}</span>
                        <div>
                            <div className="font-bold text-xs  tracking-wide">
                                {trialBalanceEquality.isBalanced ? t("Trial Balance Reconciled & Balanced") : t("Trial Balance Variance Detected")}
                            </div>
                            <div className="text-[11px] opacity-80">
                                {t("Total Debit:")} <strong>{trialBalanceEquality.totalDebit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                {" · "}
                                {t("Total Credit:")} <strong>{trialBalanceEquality.totalCredit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                            </div>
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="text-[10px] font-mono  opacity-75">{t("Net Variance")}</div>
                        <div className="font-mono font-extrabold text-xs">
                            {trialBalanceEquality.variance.toFixed(2)}
                        </div>
                    </div>
                </div>
            )}

            {/* 2. Balance Sheet Fundamental Accounting Equation */}
            {accountingEquation?.isBalanceSheet && (
                <div className={`reports-reconciliation-banner ${accountingEquation.isBalanced ? "is-balanced" : "is-unbalanced"}`}>
                    <div className="flex items-center gap-2">
                        <span className="text-base">{accountingEquation.isBalanced ? "" : ""}</span>
                        <div>
                            <div className="font-bold text-xs  tracking-wide">
                                {t("Fundamental Accounting Equation: Assets = Liabilities + Equity")}
                            </div>
                            <div className="text-[11px] opacity-80">
                                {t("Assets:")} <strong>{accountingEquation.totalAssets.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                {" = "}
                                {t("Liab (")}{accountingEquation.totalLiabilities.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) +
                                {t("Equity (")}{accountingEquation.totalEquity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                            </div>
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="text-[10px] font-mono  opacity-75">{t("Reconciliation Variance")}</div>
                        <div className="font-mono font-extrabold text-xs">
                            {accountingEquation.variance.toFixed(2)}
                        </div>
                    </div>
                </div>
            )}

            {/* 3. Income Statement Highlights */}
            {incomeStatementSummary?.isIncomeStatement && (
                <div className="reports-reconciliation-banner is-balanced bg-blue-500/10 border-blue-500/30 text-blue-200">
                    <div className="flex items-center gap-2">
                        <div>
                            <div className="font-bold text-xs  tracking-wide">
                                {t("Net Financial Performance Summary")}
                            </div>
                            <div className="text-[11px] opacity-80">
                                {t("Total Revenue:")} <strong>{incomeStatementSummary.totalRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                {" · "}
                                {t("Operating Expenses:")} <strong>{incomeStatementSummary.totalExpense.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                            </div>
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="text-[10px] font-mono  opacity-75">{t("Period Net Margin")}</div>
                        <div className="font-mono font-extrabold text-xs">
                            {incomeStatementSummary.profitMarginPercent.toFixed(1)}%
                        </div>
                    </div>
                </div>
            )}

            {/* Executive Summary KPI Cards */}
            {reportData.summary_kpis && reportData.summary_kpis.length > 0 && (
                <div className="reports-kpi-grid">
                    {reportData.summary_kpis.map((kpi, idx) => {
                        return (
                            <div key={idx} className="reports-kpi-card">
                                <span className="reports-kpi-card__label truncate">
                                    {kpi.label}
                                </span>
                                <div className="reports-kpi-card__value truncate">
                                    {kpi.formatted || (typeof kpi.value === "number" ? kpi.value.toLocaleString() : String(kpi.value ?? "—"))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};
