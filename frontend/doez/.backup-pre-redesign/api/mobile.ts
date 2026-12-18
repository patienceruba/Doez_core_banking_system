import { api } from "./client";

export interface MobileChannelConfig {
    id: string;
    institution_id: string;
    maintenance_mode: boolean;
    maintenance_message?: string;
    android_latest_version: string;
    android_min_version: string;
    ios_latest_version: string;
    ios_min_version: string;
    force_update_enabled: boolean;
    max_pin_attempts: number;
    session_timeout_minutes: number;
    block_rooted_devices: boolean;
    require_biometric_above_limit: boolean;
    daily_transfer_limit: number;
    per_transaction_limit: number;
    biometric_threshold_amount: number;
    currency_code: string;
    enable_p2p_transfers: boolean;
    enable_momo_wallet: boolean;
    enable_qr_payments: boolean;
    enable_mobile_loans: boolean;
    enable_bill_payments: boolean;
    enable_biometric_login: boolean;
    updated_at?: string;
}

export interface MobileDevice {
    id: string;
    institution_id: string;
    client_id?: string | null;
    client_name?: string | null;
    client_number?: string | null;
    phone_number?: string | null;
    device_fingerprint: string;
    device_name: string;
    device_model: string;
    os_platform: "ANDROID" | "IOS" | "HARMONYOS" | string;
    os_version: string;
    app_version: string;
    biometric_enabled: boolean;
    is_trusted: boolean;
    is_rooted_or_jailbroken: boolean;
    failed_pin_attempts: number;
    session_active: boolean;
    status_code: "ACTIVE" | "LOCKED" | "SUSPENDED" | "PENDING_VERIFICATION" | string;
    last_ip?: string | null;
    last_location?: string | null;
    network_carrier?: string | null;
    last_active_at?: string | null;
    registered_at?: string | null;
}

export interface MobileActivityLog {
    id: string;
    institution_id: string;
    device_id?: string | null;
    client_id?: string | null;
    account_id?: string | null;
    client_name?: string | null;
    account_number?: string | null;
    device_model?: string | null;
    os_platform?: string | null;
    app_version?: string | null;
    activity_type: string;
    endpoint: string;
    http_method: string;
    http_status: number;
    latency_ms: number;
    amount?: number | null;
    fee_amount?: number | null;
    currency_code?: string | null;
    direction?: "DEBIT" | "CREDIT" | string | null;
    beneficiary_name?: string | null;
    beneficiary_account?: string | null;
    narration?: string | null;
    status_code: "COMPLETED" | "PENDING" | "PROCESSING" | "FAILED" | "REVERSED" | "SUCCESS" | string;
    reference_number?: string | null;
    ip_address?: string | null;
    geo_location?: string | null;
    risk_score: number;
    error_message?: string | null;
    created_at?: string | null;
}

export interface MobileSecurityAlert {
    id: string;
    institution_id: string;
    device_id?: string | null;
    client_id?: string | null;
    client_name?: string | null;
    device_model?: string | null;
    alert_type: string;
    severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | string;
    title: string;
    description: string;
    ip_address?: string | null;
    geo_location?: string | null;
    status_code: "OPEN" | "INVESTIGATING" | "RESOLVED" | "DEVICE_BLOCKED" | string;
    resolved_by?: string | null;
    resolved_at?: string | null;
    resolution_notes?: string | null;
    created_at?: string | null;
}

export interface EndpointMetric {
    endpoint: string;
    service_name: string;
    requests_count: number;
    avg_latency_ms: number;
    success_rate: number;
    status: "HEALTHY" | "DEGRADED" | "DOWN" | string;
}

export interface MobileMonitoringOverview {
    total_registered_devices: number;
    active_sessions_count: number;
    locked_or_suspended_devices: number;
    rooted_flagged_devices: number;
    android_count: number;
    ios_count: number;
    harmony_count: number;
    total_mobile_transactions: number;
    successful_transactions: number;
    pending_transactions: number;
    failed_transactions: number;
    reversed_transactions: number;
    total_transaction_volume: number;
    pending_transaction_volume: number;
    failed_transaction_volume: number;
    avg_api_latency_ms: number;
    api_success_rate: number;
    open_security_alerts: number;
    critical_security_alerts: number;
    up_to_date_version_pct: number;
    endpoint_metrics: EndpointMetric[];
    activity_breakdown: Record<string, number>;
    status_breakdown: Record<string, number>;
    recent_transactions: MobileActivityLog[];
    config: MobileChannelConfig;
}

export const MobileMonitoringAPI = {
    getOverview: (institutionId?: string) =>
        api
            .get<MobileMonitoringOverview>("/mobile/overview", {
                params: institutionId ? { institution_id: institutionId } : undefined,
            })
            .then((r) => r.data),

    getConfig: (institutionId?: string) =>
        api
            .get<MobileChannelConfig>("/mobile/config", {
                params: institutionId ? { institution_id: institutionId } : undefined,
            })
            .then((r) => r.data),

    updateConfig: (payload: Partial<MobileChannelConfig>, institutionId?: string) =>
        api
            .put<MobileChannelConfig>("/mobile/config", payload, {
                params: institutionId ? { institution_id: institutionId } : undefined,
            })
            .then((r) => r.data),

    listDevices: (params?: {
        institution_id?: string;
        status_code?: string;
        os_platform?: string;
        search?: string;
    }) =>
        api.get<MobileDevice[]>("/mobile/devices", { params }).then((r) => r.data),

    registerDevice: (payload: {
        institution_id: string;
        client_id?: string;
        client_name?: string;
        phone_number?: string;
        device_name: string;
        device_model: string;
        os_platform: string;
        os_version: string;
        app_version: string;
        biometric_enabled: boolean;
        is_trusted: boolean;
        network_carrier?: string;
        last_location?: string;
    }) => api.post<MobileDevice>("/mobile/devices", payload).then((r) => r.data),

    deviceAction: (deviceId: string, action: string, reason?: string) =>
        api
            .post<MobileDevice>(`/mobile/devices/${deviceId}/action`, { action, reason })
            .then((r) => r.data),

    listLogs: (params?: {
        institution_id?: string;
        activity_type?: string;
        status_code?: string;
        limit?: number;
    }) =>
        api.get<MobileActivityLog[]>("/mobile/logs", { params }).then((r) => r.data),

    recordLog: (payload: {
        institution_id: string;
        device_id?: string;
        client_id?: string;
        account_id?: string;
        activity_type: string;
        endpoint: string;
        http_method?: string;
        http_status?: number;
        latency_ms?: number;
        amount?: number;
        fee_amount?: number;
        currency_code?: string;
        direction?: string;
        beneficiary_name?: string;
        beneficiary_account?: string;
        narration?: string;
        status_code?: string;
        risk_score?: number;
        error_message?: string;
    }) => api.post<MobileActivityLog>("/mobile/logs", payload).then((r) => r.data),

    updateTransactionStatus: (
        logId: string,
        payload: { status_code: string; notes?: string }
    ) =>
        api
            .patch<MobileActivityLog>(`/mobile/logs/${logId}/status`, payload)
            .then((r) => r.data),

    listAlerts: (params?: {
        institution_id?: string;
        status_code?: string;
        severity?: string;
    }) =>
        api.get<MobileSecurityAlert[]>("/mobile/alerts", { params }).then((r) => r.data),

    resolveAlert: (
        alertId: string,
        payload: {
            status_code: string;
            resolution_notes?: string;
            block_device?: boolean;
        }
    ) =>
        api
            .post<MobileSecurityAlert>(`/mobile/alerts/${alertId}/resolve`, payload)
            .then((r) => r.data),

    seedTelemetry: (institutionId?: string) =>
        api
            .post("/mobile/seed", null, {
                params: institutionId ? { institution_id: institutionId } : undefined,
            })
            .then((r) => r.data),
};
