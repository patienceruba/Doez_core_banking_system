import React, { useState, useMemo } from "react";
import type { ReportLog } from "../../api/reports";
import { Spinner } from "../../components/ui";
import { useLanguage } from "../../context/LanguageContext";

interface ReportAuditHistoryProps {
    runs: ReportLog[];
    isLoading: boolean;
    onRerun: (reportCode: string) => void;
    onExportAuditCSV: () => void;
}

export const ReportAuditHistory: React.FC<ReportAuditHistoryProps> = ({
    runs,
    isLoading,
    onRerun,
    onExportAuditCSV,
}) => {
    const { t } = useLanguage();
    const [statusFilter, setStatusFilter] = useState<string>("ALL");
    const [searchQuery, setSearchQuery] = useState<string>("");

    const filteredRuns = useMemo(() => {
        return runs.filter((r) => {
            if (statusFilter !== "ALL" && r.status_code !== statusFilter) return false;
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase();
                const matchName = (r.report_name || "").toLowerCase().includes(q);
                const matchCode = (r.report_code || "").toLowerCase().includes(q);
                const matchUser = (r.triggered_by_username || "").toLowerCase().includes(q);
                return matchName || matchCode || matchUser;
            }
            return true;
        });
    }, [runs, statusFilter, searchQuery]);

    const getStatusBadge = (status: string) => {
        switch (status) {
            case "SUCCESS":
                return <span className="reports-status-badge is-success"> {t("SUCCESS")}</span>;
            case "RUNNING":
                return <span className="reports-status-badge is-running">{t("RUNNING")}</span>;
            case "FAILED":
                return <span className="reports-status-badge is-failed"> {t("FAILED")}</span>;
            default:
                return <span className="reports-status-badge">{status}</span>;
        }
    };

    return (
        <div className="reports-audit-history-card">
            {/* Header & Controls */}
            <div className="reports-audit-header">
                <div>
                    <h3 className="text-base font-extrabold text-white">{t("Report Execution Audit Trail")}</h3>
                    <p className="text-xs text-muted mt-0.5">
                        {t("Immutable record of all live and scheduled report generation events, durations, and delivery statuses.")}
                    </p>
                </div>

                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={onExportAuditCSV}
                        className="btn btn--ghost btn--sm"
                    >
                        <svg aria-hidden="true" className="w-3.5 h-3.5 mr-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        {t("Export Audit Log")}
                    </button>
                </div>
            </div>

            {/* Filter Toolbar */}
            <div className="reports-audit-toolbar">
                <div className="reports-search-box max-w-xs">
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={t("Search audit events...")}
                    />
                </div>

                <div className="flex items-center gap-2">
                    {["ALL", "SUCCESS", "RUNNING", "FAILED"].map((s) => (
                        <button
                            key={s}
                            type="button"
                            onClick={() => setStatusFilter(s)}
                            className={`reports-preset-pill ${statusFilter === s ? "is-active" : ""}`}
                        >
                            {t(s)}
                        </button>
                    ))}
                </div>
            </div>

            {/* Audit Table */}
            <div className="reports-table-scroll-wrap">
                {isLoading ? (
                    <div className="p-12 text-center">
                        <Spinner label={t("Loading audit trail...")} />
                    </div>
                ) : filteredRuns.length === 0 ? (
                    <div className="p-12 text-center text-muted">
                        {t("No report execution events recorded yet.")}
                    </div>
                ) : (
                    <table className="reports-data-table">
                        <thead>
                            <tr>
                                <th>{t("Timestamp")}</th>
                                <th>{t("Report Name & Code")}</th>
                                <th>{t("Triggered By")}</th>
                                <th>{t("Status")}</th>
                                <th className="text-right">{t("Rows")}</th>
                                <th className="text-right">{t("Execution Time")}</th>
                                <th className="text-center">{t("Action")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredRuns.map((run) => (
                                <tr key={run.id} className="reports-tr">
                                    <td className="font-mono text-xs text-muted whitespace-nowrap">
                                        {new Date(run.started_at || run.triggered_at).toLocaleString()}
                                    </td>
                                    <td>
                                        <div className="font-bold text-slate-200">{run.report_name || t("Banking Report")}</div>
                                        <div className="font-mono text-[10px] text-muted">{run.report_code}</div>
                                    </td>
                                    <td className="text-xs text-slate-300">
                                        {run.triggered_by_username || t("System Worker")}
                                    </td>
                                    <td>{getStatusBadge(run.status_code)}</td>
                                    <td className="text-right font-mono text-xs font-bold text-white">
                                        {run.row_count !== null && run.row_count !== undefined ? run.row_count.toLocaleString() : "—"}
                                    </td>
                                    <td className="text-right font-mono text-xs text-blue-400">
                                        {run.duration_ms ? `${run.duration_ms} ms` : "—"}
                                    </td>
                                    <td className="text-center">
                                        {run.report_code && (
                                            <button
                                                type="button"
                                                onClick={() => onRerun(run.report_code!)}
                                                className="btn btn--ghost btn--xs"
                                                title={t("Open and run this report in Studio")}
                                            >{t("Run Now")}
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
};
