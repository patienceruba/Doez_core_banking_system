import { api } from "./client";

export interface IntegrationProvider {
    id: string;
    institution_id?: string | null;
    code: string;
    name: string;
    description?: string | null;
    provider_type_code: string;
    base_url?: string | null;
    docs_url?: string | null;
    contact_email?: string | null;
    country_code?: string | null;
    is_active: boolean;
    created_at?: string | null;
    updated_at?: string | null;
}

export interface IntegrationConfig {
    username?: string;
    password?: string;
    api_key?: string;
    secret_key?: string;
    client_id?: string;
    merchant_id?: string;
    terminal_id?: string;
    auth_type?: "API_KEY_HEADER" | "BEARER_TOKEN" | "BASIC_AUTH" | "OAUTH2_CLIENT_CREDENTIALS" | "HMAC_SHA256" | string;
    token_url?: string;
    callback_url?: string;
    collection_url?: string;
    disbursement_url?: string;
    balance_url?: string;
    status_query_url?: string;
    environment?: "sandbox" | "staging" | "production" | string;
    currency?: string;
    country_code?: string;
    gl_account_code?: string;
    subscription_key_primary?: string;
    subscription_key_secondary?: string;
    custom_headers?: Record<string, string>;
    extra_params?: Record<string, any>;
}

export interface IntegrationConnection {
    id: string;
    institution_id: string;
    provider_id: string;
    code: string;
    name: string;
    description?: string | null;
    direction: "INBOUND" | "OUTBOUND" | "BIDIRECTIONAL" | string;
    base_url?: string | null;
    timeout_seconds: number;
    retry_max_attempts: number;
    retry_backoff_seconds: number;
    rate_limit_per_minute?: number | null;
    config?: IntegrationConfig | null;
    status_code: "ACTIVE" | "INACTIVE" | "DEGRADED" | "ERROR" | "TESTING" | string;
    last_health_check_at?: string | null;
    last_health_ok?: boolean | null;
    last_error_message?: string | null;
    is_active: boolean;
    created_at?: string | null;
    updated_at?: string | null;
}

export interface IntegrationCredential {
    id: string;
    integration_id: string;
    credential_key: string;
    credential_type_code: string;
    credential_value_masked?: string | null;
    is_encrypted: boolean;
    is_active: boolean;
    valid_from?: string | null;
    expires_at?: string | null;
    last_rotated_at?: string | null;
    created_at?: string | null;
}

export interface IntegrationLog {
    id: string;
    integration_id: string;
    correlation_id?: string | null;
    request_id?: string | null;
    method_code?: string | null;
    endpoint?: string | null;
    http_status_code?: number | null;
    duration_ms?: number | null;
    status_code: "SUCCESS" | "FAILED" | "TIMEOUT" | "RETRY" | string;
    error_code?: string | null;
    error_message?: string | null;
    attempt_number: number;
    is_retry: boolean;
    entity_type?: string | null;
    entity_id?: string | null;
    transaction_id?: string | null;
    logged_at: string;
}

export interface WebhookSubscription {
    id: string;
    institution_id: string;
    integration_id?: string | null;
    code: string;
    name: string;
    description?: string | null;
    url: string;
    method_code: string;
    event_type_code: string;
    events: string[];
    secret?: string | null;
    max_attempts: number;
    timeout_seconds: number;
    status_code: "ACTIVE" | "DISABLED" | "PAUSED" | string;
    last_triggered_at?: string | null;
    last_success_at?: string | null;
    last_failure_at?: string | null;
    consecutive_failures: number;
    auto_disable_after: number;
    created_at?: string | null;
    updated_at?: string | null;
}

export interface IntegrationTransaction {
    id: string;
    integration_id: string;
    transaction_id?: string | null;
    external_reference?: string | null;
    direction: "INBOUND" | "OUTBOUND" | string;
    status_code: "PENDING" | "SUCCESS" | "FAILED" | "RECONCILED" | string;
    error_message?: string | null;
    attempt_count: number;
    last_attempt_at?: string | null;
    completed_at?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
}

export interface ApiClientConsumer {
    id: string;
    institution_id: string;
    code: string;
    name: string;
    description?: string | null;
    api_key: string;
    scopes: string[];
    allowed_ips?: string[] | null;
    rate_limit_per_minute?: number | null;
    status_code: "ACTIVE" | "REVOKED" | "SUSPENDED" | string;
    last_used_at?: string | null;
    last_used_ip?: string | null;
    expires_at?: string | null;
    callback_url?: string | null;
    is_active: boolean;
    created_at?: string | null;
    updated_at?: string | null;
}

export interface ApiAccessLog {
    id: string;
    api_client_id: string;
    request_id?: string | null;
    correlation_id?: string | null;
    method_code?: string | null;
    endpoint: string;
    ip_address?: string | null;
    status_code: number;
    response_size_bytes?: number | null;
    requested_at: string;
    duration_ms?: number | null;
    status_log_code: "SUCCESS" | "CLIENT_ERROR" | "SERVER_ERROR" | string;
    error_code?: string | null;
    error_message?: string | null;
}

export const IntegrationsAPI = {
    // ────────── Providers ──────────
    listProviders: async (institutionId?: string, activeOnly: boolean = false): Promise<IntegrationProvider[]> => {
        const res = await api.get<IntegrationProvider[]>("/integrations/providers", {
            params: { institution_id: institutionId, active_only: activeOnly },
        });
        return res.data;
    },

    createProvider: async (payload: Partial<IntegrationProvider>): Promise<IntegrationProvider> => {
        const res = await api.post<IntegrationProvider>("/integrations/providers", payload);
        return res.data;
    },

    updateProvider: async (id: string, payload: Partial<IntegrationProvider>): Promise<IntegrationProvider> => {
        const res = await api.patch<IntegrationProvider>(`/integrations/providers/${id}`, payload);
        return res.data;
    },

    // ────────── Integrations / Connections ──────────
    listIntegrations: async (params?: {
        institution_id?: string;
        provider_id?: string;
        status_code?: string;
        active_only?: boolean;
    }): Promise<IntegrationConnection[]> => {
        const res = await api.get<IntegrationConnection[]>("/integrations", { params });
        return res.data;
    },

    getIntegration: async (id: string): Promise<IntegrationConnection> => {
        const res = await api.get<IntegrationConnection>(`/integrations/${id}`);
        return res.data;
    },

    createIntegration: async (payload: {
        institution_id: string;
        provider_id: string;
        code: string;
        name: string;
        description?: string;
        direction?: string;
        base_url?: string;
        timeout_seconds?: number;
        retry_max_attempts?: number;
        retry_backoff_seconds?: number;
        rate_limit_per_minute?: number;
        config?: Record<string, any>;
    }): Promise<IntegrationConnection> => {
        const res = await api.post<IntegrationConnection>("/integrations", payload);
        return res.data;
    },

    updateIntegration: async (id: string, payload: Partial<IntegrationConnection>): Promise<IntegrationConnection> => {
        const res = await api.patch<IntegrationConnection>(`/integrations/${id}`, payload);
        return res.data;
    },

    recordHealthCheck: async (id: string, ok: boolean, errorMessage?: string): Promise<IntegrationConnection> => {
        const res = await api.post<IntegrationConnection>(`/integrations/${id}/health`, {
            last_health_ok: ok,
            last_error_message: errorMessage,
        });
        return res.data;
    },

    // ────────── Credentials ──────────
    listCredentials: async (integrationId: string, activeOnly: boolean = true): Promise<IntegrationCredential[]> => {
        const res = await api.get<IntegrationCredential[]>(`/integrations/${integrationId}/credentials`, {
            params: { active_only: activeOnly },
        });
        return res.data;
    },

    createCredential: async (
        integrationId: string,
        payload: {
            credential_key: string;
            credential_value: string;
            credential_type_code?: string;
            is_encrypted?: boolean;
            valid_from?: string;
            expires_at?: string;
        }
    ): Promise<IntegrationCredential> => {
        const res = await api.post<IntegrationCredential>(`/integrations/${integrationId}/credentials`, {
            ...payload,
            integration_id: integrationId,
        });
        return res.data;
    },

    rotateCredential: async (credentialId: string, newValue: string): Promise<IntegrationCredential> => {
        const res = await api.post<IntegrationCredential>(`/integrations/credentials/${credentialId}/rotate`, null, {
            params: { new_value: newValue },
        });
        return res.data;
    },

    // ────────── Integration Outbound Logs ──────────
    listLogs: async (params?: {
        integration_id?: string;
        status_code?: string;
        entity_type?: string;
        entity_id?: string;
        limit?: number;
        offset?: number;
    }): Promise<IntegrationLog[]> => {
        const res = await api.get<IntegrationLog[]>("/integrations/logs", { params });
        return res.data;
    },

    writeLog: async (integrationId: string, payload: Partial<IntegrationLog>): Promise<IntegrationLog> => {
        const res = await api.post<IntegrationLog>(`/integrations/${integrationId}/logs`, payload);
        return res.data;
    },

    // ────────── Webhooks ──────────
    listWebhooks: async (params?: {
        institution_id?: string;
        event_type_code?: string;
        active_only?: boolean;
    }): Promise<WebhookSubscription[]> => {
        const res = await api.get<WebhookSubscription[]>("/integrations/webhooks", { params });
        return res.data;
    },

    createWebhook: async (payload: {
        institution_id: string;
        integration_id?: string;
        code: string;
        name: string;
        description?: string;
        url: string;
        method_code?: string;
        event_type_code: string;
        events: string[];
        secret?: string;
        custom_headers?: Record<string, string>;
        max_attempts?: number;
        timeout_seconds?: number;
        rate_limit_per_minute?: number;
        auto_disable_after?: number;
    }): Promise<WebhookSubscription> => {
        const res = await api.post<WebhookSubscription>("/integrations/webhooks", payload);
        return res.data;
    },

    updateWebhook: async (id: string, payload: Partial<WebhookSubscription>): Promise<WebhookSubscription> => {
        const res = await api.patch<WebhookSubscription>(`/integrations/webhooks/${id}`, payload);
        return res.data;
    },

    testWebhook: async (id: string): Promise<WebhookSubscription> => {
        const res = await api.post<WebhookSubscription>(`/integrations/webhooks/${id}/test`);
        return res.data;
    },

    recordWebhookDelivery: async (id: string, success: boolean): Promise<WebhookSubscription> => {
        const res = await api.post<WebhookSubscription>(`/integrations/webhooks/${id}/delivery`, null, {
            params: { success },
        });
        return res.data;
    },

    // ────────── API Clients (Inbound Fintech Consumers) ──────────
    listApiClients: async (institutionId?: string, activeOnly: boolean = false): Promise<ApiClientConsumer[]> => {
        const res = await api.get<ApiClientConsumer[]>("/integrations/api-clients", {
            params: { institution_id: institutionId, active_only: activeOnly },
        });
        return res.data;
    },

    createApiClient: async (payload: {
        institution_id: string;
        code: string;
        name: string;
        description?: string;
        api_key: string;
        api_secret_hash: string;
        scopes: string[];
        allowed_ips?: string[];
        rate_limit_per_minute?: number;
        expires_at?: string;
        callback_url?: string;
    }): Promise<ApiClientConsumer> => {
        const res = await api.post<ApiClientConsumer>("/integrations/api-clients", payload);
        return res.data;
    },

    updateApiClient: async (id: string, payload: Partial<ApiClientConsumer>): Promise<ApiClientConsumer> => {
        const res = await api.patch<ApiClientConsumer>(`/integrations/api-clients/${id}`, payload);
        return res.data;
    },

    // ────────── Inbound API Logs ──────────
    listApiLogs: async (params?: {
        api_client_id?: string;
        status_log_code?: string;
        limit?: number;
        offset?: number;
    }): Promise<ApiAccessLog[]> => {
        const res = await api.get<ApiAccessLog[]>("/integrations/api-logs", { params });
        return res.data;
    },

    // ────────── Integration Transactions / Reconciliation ──────────
    listTransactions: async (params?: {
        integration_id?: string;
        status_code?: string;
        limit?: number;
        offset?: number;
    }): Promise<IntegrationTransaction[]> => {
        const res = await api.get<IntegrationTransaction[]>("/integrations/transactions", { params });
        return res.data;
    },
};
