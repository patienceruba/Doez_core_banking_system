import { api } from "./client";

export interface ReportDefinition {
    id: string;
    institution_id?: string | null;
    code: string;
    name: string;
    description?: string | null;
    category_code: "ACCOUNTING" | "CUSTOMER" | "LENDING" | "OPERATIONS" | "COMPLIANCE" | "REGULATORY" | string;
    default_format_code: string;
    source_type: string;
    required_permission?: string | null;
    is_public: boolean;
    is_active: boolean;
    version: number;
    created_at?: string | null;
    updated_at?: string | null;
}

export interface ReportParameter {
    id: string;
    report_definition_id: string;
    name: string;
    label: string;
    description?: string | null;
    parameter_type_code: string;
    position: number;
    is_required: boolean;
    default_value?: string | null;
    options?: Array<{ label: string; value: any }> | null;
}

export interface ColumnMeta {
    key: string;
    label: string;
    type: "text" | "currency" | "number" | "date" | "badge" | "boolean" | string;
    align?: "left" | "right" | "center";
}

export interface KPIItem {
    label: string;
    value: any;
    formatted: string;
    type?: string;
    color?: string;
}

export interface ChartDataset {
    label: string;
    data: number[];
    backgroundColor?: string | string[];
    borderColor?: string | string[];
}

export interface ChartData {
    type: "bar" | "doughnut" | "line" | "pie";
    labels: string[];
    datasets: ChartDataset[];
}

export interface ReportDataResponse {
    report_code: string;
    report_name: string;
    category_code: string;
    description?: string | null;
    generated_at: string;
    parameters_used: Record<string, any>;
    columns: ColumnMeta[];
    rows: Array<Record<string, any>>;
    total_rows: number;
    summary_kpis: KPIItem[];
    chart_data?: ChartData | null;
    execution_duration_ms: number;
}

export interface ReportLog {
    id: string;
    institution_id?: string | null;
    institution_name?: string | null;
    report_definition_id: string;
    report_name?: string | null;
    report_code?: string | null;
    category_code?: string | null;
    report_schedule_id?: string | null;
    triggered_by?: string | null;
    triggered_by_username?: string | null;
    triggered_at: string;
    parameter_values?: Record<string, any> | null;
    format_code: string;
    status_code: "RUNNING" | "SUCCESS" | "FAILED" | "CANCELLED" | string;
    output_path?: string | null;
    row_count?: number | null;
    started_at: string;
    completed_at?: string | null;
    duration_ms?: number | null;
    error_message?: string | null;
}

export const ReportsAPI = {
    listDefinitions: (params?: { category_code?: string; active_only?: boolean }) =>
        api.get<ReportDefinition[]>("/reports/definitions", { params }).then((r) => r.data),

    getDefinition: (defnId: string) =>
        api.get<ReportDefinition>(`/reports/definitions/${defnId}`).then((r) => r.data),

    getDefinitionByCode: (code: string) =>
        api.get<ReportDefinition>(`/reports/definitions/by-code/${code}`).then((r) => r.data),

    listParameters: (defnId: string) =>
        api.get<ReportParameter[]>(`/reports/definitions/${defnId}/parameters`).then((r) => r.data),

    executeReport: (code: string, payload?: { parameters?: Record<string, any>; limit?: number }) =>
        api.post<ReportDataResponse>(`/reports/execute/${code}`, payload || {}).then((r) => r.data),

    execute: (code: string, payload?: { parameters?: Record<string, any>; limit?: number }) =>
        api.post<ReportDataResponse>(`/reports/execute/${code}`, payload || {}).then((r) => r.data),

    listRuns: (params?: { status_code?: string; limit?: number }) =>
        api.get<ReportLog[]>("/reports/runs", { params }).then((r) => r.data),

    seedStandards: () =>
        api.post<{ seeded_count: number }>("/reports/seed-standards").then((r) => r.data),

    exportHtmlUrl: (code: string) => `/api/v1/reports/export-html/${code}`,
    exportCsvUrl: (code: string) => `/api/v1/reports/export-csv/${code}`,
};

