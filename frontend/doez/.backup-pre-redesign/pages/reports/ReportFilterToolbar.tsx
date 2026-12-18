import React from "react";
import type { ReportDefinition, ReportParameter } from "../../api/reports";
import { type DatePreset, type StudioTab, CATEGORIES_CONFIG } from "./types";

interface ReportFilterToolbarProps {
    selectedDef?: ReportDefinition;
    parameters: ReportParameter[];
    startDate: string;
    endDate: string;
    activePreset: DatePreset;
    onPresetChange: (preset: DatePreset) => void;
    onStartDateChange: (date: string) => void;
    onEndDateChange: (date: string) => void;
    paramInputs: Record<string, any>;
    onParamInputChange: (key: string, value: any) => void;
    onExecute: () => void;
    isExecuting: boolean;
    studioTab: StudioTab;
    onStudioTabChange: (tab: StudioTab) => void;
}

export const ReportFilterToolbar: React.FC<ReportFilterToolbarProps> = ({
    selectedDef,
    parameters,
    startDate,
    endDate,
    activePreset,
    onPresetChange,
    onStartDateChange,
    onEndDateChange,
    paramInputs,
    onParamInputChange,
    onExecute,
    isExecuting,
    studioTab,
    onStudioTabChange,
}) => {
    const meta = selectedDef ? CATEGORIES_CONFIG[selectedDef.category_code] : null;

    // Filter out date parameters from dynamic list since start/end date controls handle them
    const dynamicParams = parameters.filter((p) => {
        const k = p.name.toLowerCase();
        return !k.includes("date") && !k.includes("from") && !k.includes("to");
    });

    return (
        <div className="reports-filter-panel no-print">
            {/* Top Bar: Title & View Mode Switcher */}
            <div className="reports-filter-panel__top">
                <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                        {meta && (
                            <span className="reports-badge-category">
                                <span>{meta.icon}</span>
                                <span>{meta.label}</span>
                            </span>
                        )}
                        <h3 className="text-base font-extrabold text-white tracking-tight truncate">
                            {selectedDef?.name || "Select a Report"}
                        </h3>
                        {selectedDef?.code && (
                            <span className="font-mono text-[10px] text-slate-400 bg-white/5 border border-white/10 px-2 py-0.5 rounded">
                                {selectedDef.code}
                            </span>
                        )}
                    </div>
                    {selectedDef?.description && (
                        <p className="text-xs text-slate-400 line-clamp-1">
                            {selectedDef.description}
                        </p>
                    )}
                </div>

                {/* Studio Tab Switcher (Table / Analytics / Split / Print) */}
                <div className="reports-view-mode-tabs">
                    <button
                        type="button"
                        onClick={() => onStudioTabChange("TABLE")}
                        className={`reports-view-tab ${studioTab === "TABLE" ? "is-active" : ""}`}
                        title="Tabular Data View"
                    >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect width="18" height="18" x="3" y="3" rx="2" />
                            <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
                        </svg>
                        <span>Data Table</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onStudioTabChange("ANALYTICS")}
                        className={`reports-view-tab ${studioTab === "ANALYTICS" ? "is-active" : ""}`}
                        title="Interactive Visual Analytics & Charts"
                    >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M3 3v18h18" />
                            <path d="m19 9-5 5-4-4-3 3" />
                        </svg>
                        <span>Visual Analytics</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onStudioTabChange("SPLIT")}
                        className={`reports-view-tab ${studioTab === "SPLIT" ? "is-active" : ""}`}
                        title="Split Dashboard: Charts + Table"
                    >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect width="18" height="18" x="3" y="3" rx="2" />
                            <path d="M12 3v18" />
                        </svg>
                        <span>Split View</span>
                    </button>
                </div>
            </div>

            {/* Filter Controls Row */}
            <div className="reports-filter-controls">
                {/* Quick Date Presets */}
                <div className="reports-date-presets-row">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Period:
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {(
                            [
                                { key: "TODAY", label: "Today" },
                                { key: "YESTERDAY", label: "Yesterday" },
                                { key: "MTD", label: "Month-to-Date" },
                                { key: "QTD", label: "Quarter" },
                                { key: "YTD", label: "Year-to-Date" },
                                { key: "LAST_30_DAYS", label: "Last 30D" },
                                { key: "CUSTOM", label: "Custom Dates" },
                            ] as Array<{ key: DatePreset; label: string }>
                        ).map((p) => (
                            <button
                                key={p.key}
                                type="button"
                                onClick={() => onPresetChange(p.key)}
                                className={`reports-preset-pill ${activePreset === p.key ? "is-active" : ""}`}
                            >
                                {p.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Date Inputs & Dynamic Filters */}
                <div className="reports-filter-inputs-grid">
                    {/* From Date */}
                    <div className="reports-filter-input-group">
                        <label>Start Date</label>
                        <input
                            type="date"
                            value={startDate}
                            onChange={(e) => onStartDateChange(e.target.value)}
                        />
                    </div>

                    {/* To Date */}
                    <div className="reports-filter-input-group">
                        <label>As-Of / End Date</label>
                        <input
                            type="date"
                            value={endDate}
                            onChange={(e) => onEndDateChange(e.target.value)}
                        />
                    </div>

                    {/* Dynamic parameters if present */}
                    {dynamicParams.map((param) => {
                        const val = paramInputs[param.name] ?? param.default_value ?? "";
                        return (
                            <div key={param.id || param.name} className="reports-filter-input-group">
                                <label>{param.label || param.name}</label>
                                {param.options && param.options.length > 0 ? (
                                    <select
                                        value={val}
                                        onChange={(e) => onParamInputChange(param.name, e.target.value)}
                                    >
                                        <option value="">All / Default</option>
                                        {param.options.map((opt, i) => (
                                            <option key={i} value={opt.value}>
                                                {opt.label}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        value={val}
                                        onChange={(e) => onParamInputChange(param.name, e.target.value)}
                                        placeholder={`Filter ${param.label || param.name}...`}
                                    />
                                )}
                            </div>
                        );
                    })}

                    {/* Execute Button */}
                    <div className="reports-filter-execute-wrap">
                        <button
                            type="button"
                            onClick={onExecute}
                            disabled={isExecuting}
                            className="btn btn--primary w-full reports-execute-btn"
                        >
                            {isExecuting ? (
                                <>
                                    <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                    </svg>
                                    Executing Report...
                                </>
                            ) : (
                                <>
                                    <svg className="w-4 h-4 mr-1.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <polygon points="5 3 19 12 5 21 5 3" />
                                    </svg>
                                    Generate Live Report
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

