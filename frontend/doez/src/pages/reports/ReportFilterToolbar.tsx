import React from "react";
import type { ReportDefinition, ReportParameter } from "../../api/reports";
import { type DatePreset, type StudioTab, CATEGORIES_CONFIG } from "./types";
import { useLanguage } from "../../context/LanguageContext";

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
    tellerOptions: Array<{ value: string; label: string }>;
    isLoadingTellerOptions: boolean;
    tellerOptionsError: string | null;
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
    tellerOptions,
    isLoadingTellerOptions,
    tellerOptionsError,
    onExecute,
    isExecuting,
    studioTab,
    onStudioTabChange,
}) => {
    const { t } = useLanguage();
    const meta = selectedDef ? CATEGORIES_CONFIG[selectedDef.category_code] : null;
    const availableParameters = Array.isArray(parameters) ? parameters : [];
    const availableTellerOptions = Array.isArray(tellerOptions) ? tellerOptions : [];
    const currentParamInputs = paramInputs ?? {};

    // Filter out date parameters from dynamic list since start/end date controls handle them
    const sharedDateParameterNames = new Set([
        "start_date",
        "from_date",
        "end_date",
        "to_date",
        "period_date",
        "as_of_date",
    ]);
    const dynamicParams = availableParameters.filter((parameter) => !sharedDateParameterNames.has(parameter.name.toLowerCase()));

    return (
        <div className="reports-filter-panel no-print">
            {/* Top Bar: Title & View Mode Switcher */}
            <div className="reports-filter-panel__top">
                <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                        {meta && (
                            <span className="reports-badge-category">
                                <span>{meta.icon}</span>
                                <span>{t(meta.label)}</span>
                            </span>
                        )}
                        <h3 className="text-base font-extrabold text-white tracking-tight truncate">
                            {selectedDef?.name || t("Select a Report")}
                        </h3>
                        {selectedDef?.code && (
                            <span className="font-mono text-[10px] text-muted bg-paper-2/5 border border-white/10 px-2 py-0.5 rounded">
                                {selectedDef.code}
                            </span>
                        )}
                    </div>
                    {selectedDef?.description && (
                        <p className="text-xs text-muted line-clamp-1">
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
                        title={t("Tabular Data View")}
                    >
                        <svg aria-hidden="true" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect width="18" height="18" x="3" y="3" rx="2" />
                            <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
                        </svg>
                        <span>{t("Data Table")}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onStudioTabChange("ANALYTICS")}
                        className={`reports-view-tab ${studioTab === "ANALYTICS" ? "is-active" : ""}`}
                        title={t("Interactive Visual Analytics & Charts")}
                    >
                        <svg aria-hidden="true" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M3 3v18h18" />
                            <path d="m19 9-5 5-4-4-3 3" />
                        </svg>
                        <span>{t("Visual Analytics")}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onStudioTabChange("SPLIT")}
                        className={`reports-view-tab ${studioTab === "SPLIT" ? "is-active" : ""}`}
                        title={t("Split Dashboard: Charts + Table")}
                    >
                        <svg aria-hidden="true" className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect width="18" height="18" x="3" y="3" rx="2" />
                            <path d="M12 3v18" />
                        </svg>
                        <span>{t("Split View")}</span>
                    </button>
                </div>
            </div>

            {/* Filter Controls Row */}
            <div className="reports-filter-controls">
                {/* Quick Date Presets */}
                <div className="reports-date-presets-row">
                    <span className="text-[11px] font-bold text-muted ">
                        {t("Period:")}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {(
                            [
                                { key: "ALL_TIME", label: t("All Time") },
                                { key: "TODAY", label: t("Today") },
                                { key: "YESTERDAY", label: t("Yesterday") },
                                { key: "MTD", label: t("Month-to-Date") },
                                { key: "QTD", label: t("Quarter") },
                                { key: "YTD", label: t("Year-to-Date") },
                                { key: "LAST_30_DAYS", label: t("Last 30D") },
                                { key: "CUSTOM", label: t("Custom Dates") },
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
                        <label>{t("Start Date")}</label>
                        <input
                            type="date"
                            value={startDate}
                            onChange={(e) => onStartDateChange(e.target.value)}
                        />
                    </div>

                    {/* To Date */}
                    <div className="reports-filter-input-group">
                        <label>{t("As-Of / End Date")}</label>
                        <input
                            type="date"
                            value={endDate}
                            onChange={(e) => onEndDateChange(e.target.value)}
                        />
                    </div>

                    {selectedDef?.code === "REP_VAULT_CASH_MOVEMENT" && (
                        <div className="reports-filter-input-group">
                            <label>{t("Teller / User")}</label>
                            <select
                                value={currentParamInputs.teller_id || ""}
                                onChange={(e) => onParamInputChange("teller_id", e.target.value)}
                                disabled={isLoadingTellerOptions}
                                aria-describedby={tellerOptionsError ? "vault-report-teller-error" : undefined}
                            >
                                <option value="">{t("All Tellers")}</option>
                                {availableTellerOptions.map((option) => (
                                    <option key={option.value} value={option.value}>
                                        {option.label}
                                    </option>
                                ))}
                            </select>
                            {tellerOptionsError && (
                                <span id="vault-report-teller-error" className="text-xs text-red-300" role="alert">
                                    {tellerOptionsError}
                                </span>
                            )}
                        </div>
                    )}

                    {/* Dynamic parameters if present */}
                    {dynamicParams.map((param) => {
                        const val = currentParamInputs[param.name] ?? param.default_value ?? "";
                        return (
                            <div key={param.id || param.name} className="reports-filter-input-group">
                                <label>{param.label || param.name}</label>
                                {Array.isArray(param.options) && param.options.length > 0 ? (
                                    <select
                                        value={val}
                                        onChange={(e) => onParamInputChange(param.name, e.target.value)}
                                    >
                                        <option value="">{t("All / Default")}</option>
                                        {param.options.map((opt, i) => (
                                            <option key={i} value={opt.value}>
                                                {opt.label}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        type={param.parameter_type_code.toUpperCase() === "DATE"
                                            ? "date"
                                            : ["NUMBER", "INTEGER", "DECIMAL", "CURRENCY"].includes(param.parameter_type_code.toUpperCase())
                                                ? "number"
                                                : "text"}
                                        step={["DECIMAL", "CURRENCY"].includes(param.parameter_type_code.toUpperCase()) ? "any" : undefined}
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
                                    <svg aria-hidden="true" className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                    </svg>
                                    {t("Executing Report...")}
                                </>
                            ) : (
                                <>
                                    <svg aria-hidden="true" className="w-4 h-4 mr-1.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <polygon points="5 3 19 12 5 21 5 3" />
                                    </svg>
                                    {t("Generate Live Report")}
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
