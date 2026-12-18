import React from "react";
import type { ReportDefinition } from "../../api/reports";
import { Spinner } from "../../components/ui";
import { useLanguage } from "../../context/LanguageContext";
import { CATEGORIES_CONFIG, type CategoryFilter } from "./types";

interface ReportCatalogueSidebarProps {
    definitions: ReportDefinition[];
    filteredDefinitions: ReportDefinition[];
    groupedByCategory: Record<string, ReportDefinition[]>;
    selectedCode: string;
    onSelectReport: (code: string) => void;
    activeCategory: CategoryFilter;
    onSelectCategory: (category: CategoryFilter) => void;
    searchQuery: string;
    onSearchChange: (query: string) => void;
    isLoading: boolean;
    categoryCounts: Record<string, number>;
}

export const ReportCatalogueSidebar: React.FC<ReportCatalogueSidebarProps> = ({
    definitions,
    filteredDefinitions,
    groupedByCategory,
    selectedCode,
    onSelectReport,
    activeCategory,
    onSelectCategory,
    searchQuery,
    onSearchChange,
    isLoading,
    categoryCounts,
}) => {
    const { t } = useLanguage();
    return (
        <aside className="reports-catalogue-box no-print">
            {/* Search & Header */}
            <div className="reports-catalogue-filter">
                <div className="reports-catalogue-filter__top">
                    <span className="text-[11px] font-extrabold text-slate-300  flex items-center gap-1.5">
                        <svg aria-hidden="true" className="w-3.5 h-3.5 text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z" />
                            <path d="M6 6h10M6 10h10M6 14h6" />
                        </svg>
                        {t("Report Catalogue")}
                    </span>
                    <span className="text-[10px] text-muted font-mono font-bold bg-paper-2/5 px-2 py-0.5 rounded-full border border-white/5">
                        {filteredDefinitions.length} / {definitions.length}
                    </span>
                </div>

                {/* Search input */}
                <div className="reports-search-box">
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder={t("Search reports by title or code...")}
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => onSearchChange("")}
                            className="reports-search-box__clear"
                            title={t("Clear search")}
                        >
                            
                        </button>
                    )}
                </div>
            </div>

            {/* Scrollable list */}
            <div className="reports-catalogue-scroll">
                {isLoading ? (
                    <div className="p-8 text-center bg-slate-900/60 rounded-2xl border border-slate-800">
                        <Spinner label={t("Loading catalogue...")} />
                    </div>
                ) : filteredDefinitions.length === 0 ? (
                    <div className="p-8 text-center bg-slate-900/60 rounded-2xl border border-slate-800">
                        <p className="text-xs text-muted font-medium">
                            {definitions.length === 0
                                ? t("No reports are available for this account.")
                                : t("No reports match your search criteria.")}
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                onSelectCategory("ALL");
                                onSearchChange("");
                            }}
                            className="mt-3 text-xs text-blue-400 font-bold hover:underline"
                        >
                            {t("Reset filters")}
                        </button>
                    </div>
                ) : (
                    Object.entries(groupedByCategory).map(([catKey, reports]) => {
                        const meta = CATEGORIES_CONFIG[catKey] || {
                            label: catKey,
                            icon: "",
                            color: "gray",
                            bgBadge: "bg-slate-500/15",
                            textBadge: "text-muted",
                            borderBadge: "border-slate-500/30",
                            accentGlow: "from-slate-500/10 to-transparent",
                            description: "",
                        };

                        return (
                            <div key={catKey} className="space-y-1 mb-4">
                                {/* Category Section Header */}
                                <div className="reports-cat-header-label">
                                    <div className="flex items-center gap-1.5 font-bold">
                                        <span>{meta.icon}</span>
                                        <span>{t(meta.label)}</span>
                                    </div>
                                    <span className="text-[10px] text-muted font-mono font-semibold bg-slate-800/80 px-1.5 py-0.5 rounded">
                                        {reports.length}
                                    </span>
                                </div>

                                {/* Report Cards */}
                                <div className="space-y-1">
                                    {reports.map((report) => {
                                        const isSelected = selectedCode === report.code;
                                        return (
                                            <button
                                                key={report.id || report.code}
                                                type="button"
                                                onClick={() => onSelectReport(report.code)}
                                                className={`reports-cat-item group ${isSelected ? "is-selected" : ""}`}
                                            >
                                                <div className="reports-cat-item__indicator" />
                                                <div className="reports-cat-item__content min-w-0">
                                                    <div className="flex items-center justify-between gap-1 mb-0.5">
                                                        <span className="reports-cat-item__title truncate font-semibold">
                                                            {report.name}
                                                        </span>
                                                        <span className="reports-cat-item__code font-mono text-[9px] px-1 py-0.2 rounded bg-paper-2/5 text-muted group-hover:text-blue-300">
                                                            {report.code.replace(/^REP_/, "")}
                                                        </span>
                                                    </div>
                                                    {report.description && (
                                                        <p className="reports-cat-item__desc line-clamp-1 text-[11px] text-muted group-hover:text-muted">
                                                            {report.description}
                                                        </p>
                                                    )}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </aside>
    );
};
