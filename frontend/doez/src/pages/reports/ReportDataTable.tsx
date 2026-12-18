import React, { useState, useMemo } from "react";
import type { ReportDataResponse, ColumnMeta } from "../../api/reports";
import type { SortDirection } from "./types";
import { useLanguage } from "../../context/LanguageContext";

interface ReportDataTableProps {
    reportData: ReportDataResponse;
    processedRows: Array<Record<string, any>>;
    sortColumn: string | null;
    sortDirection: SortDirection;
    onSort: (columnKey: string) => void;
    tableSearch: string;
    onTableSearchChange: (search: string) => void;
}

export const ReportDataTable: React.FC<ReportDataTableProps> = ({
    reportData,
    processedRows,
    sortColumn,
    sortDirection,
    onSort,
    tableSearch,
    onTableSearchChange,
}) => {
    const { t } = useLanguage();
    const [currentPage, setCurrentPage] = useState<number>(1);
    const [pageSize, setPageSize] = useState<number>(50);

    const cols = reportData.columns;

    // Filter rows based on in-table search
    const filteredRows = useMemo(() => {
        if (!tableSearch.trim()) return processedRows;
        const q = tableSearch.toLowerCase();
        return processedRows.filter((r) => {
            return Object.values(r).some((val) =>
                val !== null && val !== undefined && String(val).toLowerCase().includes(q)
            );
        });
    }, [processedRows, tableSearch]);

    // Paginated slice
    const paginatedRows = useMemo(() => {
        if (pageSize === -1) return filteredRows;
        const start = (currentPage - 1) * pageSize;
        return filteredRows.slice(start, start + pageSize);
    }, [filteredRows, currentPage, pageSize]);

    const totalPages = pageSize === -1 ? 1 : Math.ceil(filteredRows.length / pageSize);

    // Automated Column Summary Totals
    const columnTotals = useMemo(() => {
        const totals: Record<string, number> = {};
        cols.forEach((col) => {
            const isNum = col.type === "currency" || col.type === "number";
            if (!isNum) return;

            let sum = 0;
            let hasValid = false;

            filteredRows.forEach((r) => {
                if (r.is_subtotal || r.is_total || r.account_code === "TOTAL") return;
                const val = r[col.key];
                const num = typeof val === "number" ? val : parseFloat(String(val || 0).replace(/[^0-9.-]/g, ""));
                if (!isNaN(num)) {
                    sum += num;
                    hasValid = true;
                }
            });

            if (hasValid) totals[col.key] = sum;
        });
        return totals;
    }, [cols, filteredRows]);

    const formatCell = (val: any, col: ColumnMeta) => {
        if (val === null || val === undefined || val === "") return "—";

        if (col.type === "currency" || (typeof val === "number" && col.type !== "number")) {
            const num = typeof val === "number" ? val : parseFloat(String(val).replace(/[^0-9.-]/g, ""));
            if (isNaN(num)) return String(val);
            return num.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            });
        }

        if (col.type === "number") {
            const num = typeof val === "number" ? val : parseFloat(String(val));
            if (isNaN(num)) return String(val);
            return num.toLocaleString();
        }

        if (col.type === "badge") {
            const s = String(val).toUpperCase();
            let badgeClass = "bg-slate-700/50 text-slate-300 border-slate-600/40";
            if (s.includes("ACTIVE") || s.includes("NORMAL") || s.includes("SUCCESS") || s.includes("VERIFIED") || s.includes("PAID")) {
                badgeClass = "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
            } else if (s.includes("PENDING") || s.includes("WATCH") || s.includes("DORMANT")) {
                badgeClass = "bg-amber-500/15 text-amber-300 border-amber-500/30";
            } else if (s.includes("FAILED") || s.includes("OVERDUE") || s.includes("LOSS") || s.includes("DOUBTFUL") || s.includes("SUBSTANDARD")) {
                badgeClass = "bg-rose-500/15 text-rose-300 border-rose-500/30";
            }
            return (
                <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${badgeClass}`}>
                    {String(val)}
                </span>
            );
        }

        return String(val);
    };

    return (
        <div className="reports-table-card">
            {/* Table Quick Search Bar & Controls */}
            <div className="reports-table-toolbar no-print">
                <div className="reports-table-search-box">
                    <svg aria-hidden="true" className="w-4 h-4 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="11" cy="11" r="8" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    <input
                        type="text"
                        value={tableSearch}
                        onChange={(e) => {
                            onTableSearchChange(e.target.value);
                            setCurrentPage(1);
                        }}
                        placeholder={t("Search within report results...")}
                    />
                    {tableSearch && (
                        <button
                            type="button"
                            onClick={() => {
                                onTableSearchChange("");
                                setCurrentPage(1);
                            }}
                            className="reports-search-clear"
                        >
                            
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-3">
                    <span className="text-xs text-muted font-mono">
                        {t("Showing")} <strong>{filteredRows.length}</strong> {t("of")} {processedRows.length} {t("rows")}
                    </span>

                    {/* Page Size Selector */}
                    <select
                        value={pageSize}
                        onChange={(e) => {
                            setPageSize(Number(e.target.value));
                            setCurrentPage(1);
                        }}
                        className="reports-pagesize-select"
                    >
                        <option value={25}>{t("25 / page")}</option>
                        <option value={50}>{t("50 / page")}</option>
                        <option value={100}>{t("100 / page")}</option>
                        <option value={250}>{t("250 / page")}</option>
                        <option value={-1}>{t("All Rows")}</option>
                    </select>
                </div>
            </div>

            {/* Scrollable Data Table */}
            <div className="reports-table-scroll-wrap">
                <table className="reports-data-table">
                    <thead>
                        <tr>
                            {cols.map((col) => {
                                const isSorted = sortColumn === col.key;
                                const isNum = col.type === "currency" || col.type === "number";
                                const align = col.align || (isNum ? "right" : "left");

                                return (
                                    <th
                                        key={col.key}
                                        onClick={() => onSort(col.key)}
                                        className={`reports-th text-${align} ${isSorted ? "is-sorted" : ""}`}
                                    >
                                        <div className={`reports-th-inner flex items-center gap-1.5 ${align === "right" ? "justify-end" : ""}`}>
                                            <span>{col.label || col.key}</span>
                                            <span className="reports-sort-indicator">
                                                {isSorted && sortDirection === "asc" ? "▲" : isSorted && sortDirection === "desc" ? "▼" : "↕"}
                                            </span>
                                        </div>
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    <tbody>
                        {paginatedRows.length === 0 ? (
                            <tr>
                                <td colSpan={cols.length} className="text-center py-12 text-muted font-medium">
                                    {t("No records match current filter criteria.")}
                                </td>
                            </tr>
                        ) : (
                            paginatedRows.map((row, idx) => {
                                const isSubtotal =
                                    row.is_subtotal ||
                                    row.is_total ||
                                    row.account_code === "TOTAL" ||
                                    String(row.account_name || "").toUpperCase().includes("TOTAL");
                                const isSection = row.is_section || row.is_header;

                                let rowClass = "reports-tr";
                                if (isSubtotal) rowClass += " reports-tr--subtotal";
                                if (isSection) rowClass += " reports-tr--section";

                                return (
                                    <tr key={idx} className={rowClass}>
                                        {cols.map((col) => {
                                            const val = row[col.key];
                                            const isNum = col.type === "currency" || col.type === "number" || typeof val === "number";
                                            const align = col.align || (isNum ? "right" : "left");

                                            return (
                                                <td key={col.key} className={`reports-td text-${align} ${isNum ? "font-mono" : ""}`}>
                                                    {formatCell(val, col)}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })
                        )}
                    </tbody>

                    {/* Column Summary Totals Footer */}
                    {Object.keys(columnTotals).length > 0 && (
                        <tfoot>
                            <tr className="reports-tfoot-row">
                                {cols.map((col, idx) => {
                                    const total = columnTotals[col.key];
                                    const isNum = col.type === "currency" || col.type === "number";
                                    const align = col.align || (isNum ? "right" : "left");

                                    if (idx === 0) {
                                        return (
                                            <td key={col.key} className="reports-tfoot-td font-extrabold  text-slate-300">
                                                {t("TOTAL SUMMARY")}
                                            </td>
                                        );
                                    }

                                    return (
                                        <td key={col.key} className={`reports-tfoot-td text-${align} font-mono font-bold text-white`}>
                                            {total !== undefined
                                                ? total.toLocaleString(undefined, {
                                                      minimumFractionDigits: 2,
                                                      maximumFractionDigits: 2,
                                                  })
                                                : ""}
                                        </td>
                                    );
                                })}
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>

            {/* Pagination Controls */}
            {pageSize !== -1 && totalPages > 1 && (
                <div className="reports-pagination-bar no-print">
                    <span className="text-xs text-muted">
                        {t("Page")} <strong>{currentPage}</strong> {t("of")} <strong>{totalPages}</strong>
                    </span>

                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => setCurrentPage(1)}
                            disabled={currentPage === 1}
                            className="reports-page-btn"
                        >
                            {t("« First")}
                        </button>
                        <button
                            type="button"
                            onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                            disabled={currentPage === 1}
                            className="reports-page-btn"
                        >
                            {t("‹ Prev")}
                        </button>
                        <span className="font-mono text-xs px-2 text-slate-300">
                            {currentPage}
                        </span>
                        <button
                            type="button"
                            onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                            disabled={currentPage === totalPages}
                            className="reports-page-btn"
                        >
                            {t("Next ›")}
                        </button>
                        <button
                            type="button"
                            onClick={() => setCurrentPage(totalPages)}
                            disabled={currentPage === totalPages}
                            className="reports-page-btn"
                        >
                            {t("Last »")}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};
