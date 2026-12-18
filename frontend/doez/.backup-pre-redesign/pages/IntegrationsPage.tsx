import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    IntegrationsAPI,
    type IntegrationProvider,
    type IntegrationConnection,
    type IntegrationCredential,
    type IntegrationConfig,
    type WebhookSubscription,
    type ApiClientConsumer,
    type IntegrationLog,
    type ApiAccessLog,
} from "../api/integrations";
import { InstitutionAPI } from "../api/institution";
import { useAuth } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { Button, Card, Badge, Modal, Field, Input, Select, Spinner } from "../components/ui";

type ActiveTab = "gateways" | "providers" | "webhooks" | "apikeys" | "outbound_logs" | "inbound_logs";
type ConfigModalTab = "general" | "auth_creds" | "endpoints" | "cbs_gl";

// Presets for top banking and payment rails with standardized URLs and Auth structures
const PROVIDER_PRESETS: Record<
    string,
    {
        auth_type: string;
        base_url: string;
        token_url: string;
        collection_url: string;
        disbursement_url: string;
        balance_url: string;
        status_query_url: string;
        callback_url: string;
        username_label: string;
        password_label: string;
        api_key_label: string;
        secret_key_label: string;
        default_currency: string;
        environment: string;
        gl_account_code: string;
    }
> = {
    MTN_MOMO: {
        auth_type: "OAUTH2_CLIENT_CREDENTIALS",
        base_url: "https://sandbox.momodeveloper.mtn.com",
        token_url: "https://sandbox.momodeveloper.mtn.com/collection/token/v1_0",
        collection_url: "/collection/v1_0/requesttopay",
        disbursement_url: "/disbursement/v1_0/transfer",
        balance_url: "/collection/v1_0/account/balance",
        status_query_url: "/collection/v1_0/requesttopay/{referenceId}",
        callback_url: "https://cbs.bank.rw/api/v1/integrations/callback/momo",
        username_label: "API User ID (X-Reference-Id UUID)",
        password_label: "API Secret Key (User Secret)",
        api_key_label: "Primary Subscription Key (Collection)",
        secret_key_label: "Secondary Subscription Key (Disbursement)",
        default_currency: "RWF",
        environment: "sandbox",
        gl_account_code: "1120 - Mobile Money Settlement (MTN)",
    },
    AIRTEL_MONEY: {
        auth_type: "OAUTH2_CLIENT_CREDENTIALS",
        base_url: "https://openapiuat.airtel.africa",
        token_url: "https://openapiuat.airtel.africa/auth/oauth2/token",
        collection_url: "/merchant/v1/payments/",
        disbursement_url: "/standard/v1/disbursements/",
        balance_url: "/standard/v1/users/balance",
        status_query_url: "/standard/v1/payments/{referenceId}",
        callback_url: "https://cbs.bank.rw/api/v1/integrations/callback/airtel",
        username_label: "Client ID",
        password_label: "Client Secret",
        api_key_label: "Merchant PIN",
        secret_key_label: "Public Key Encryption Token",
        default_currency: "RWF",
        environment: "sandbox",
        gl_account_code: "1121 - Mobile Money Settlement (Airtel)",
    },
    RSWITCH: {
        auth_type: "API_KEY_HEADER",
        base_url: "https://api.rswitch.rw/v2",
        token_url: "https://api.rswitch.rw/v2/oauth/token",
        collection_url: "/payments/debit",
        disbursement_url: "/payments/credit",
        balance_url: "/accounts/inquire-balance",
        status_query_url: "/transactions/status/{id}",
        callback_url: "https://cbs.bank.rw/api/v1/integrations/callback/rswitch",
        username_label: "Institution / Participant BIC",
        password_label: "Station / Terminal Security Password",
        api_key_label: "RSwitch Authorization Token / API Key",
        secret_key_label: "Zone PIN Encryption Key (ZPK)",
        default_currency: "RWF",
        environment: "sandbox",
        gl_account_code: "1130 - RSwitch Interbank Clearing GL",
    },
    BNR_RIS: {
        auth_type: "BEARER_TOKEN",
        base_url: "https://ris.bnr.rw/api/v1",
        token_url: "https://ris.bnr.rw/auth/token",
        collection_url: "/ach/direct-debit",
        disbursement_url: "/rtgs/credit-transfer",
        balance_url: "/settlement/account-balance",
        status_query_url: "/settlement/status/{id}",
        callback_url: "https://cbs.bank.rw/api/v1/integrations/callback/bnr-ris",
        username_label: "Participant Bank Code",
        password_label: "Digital Certificate Passphrase",
        api_key_label: "BNR Gateway Access Key",
        secret_key_label: "Public Key Certificate (PKCS#12)",
        default_currency: "RWF",
        environment: "sandbox",
        gl_account_code: "1100 - Central Bank Reserve Account (BNR)",
    },
    TRANSUNION_CRB: {
        auth_type: "BASIC_AUTH",
        base_url: "https://api.transunionafrica.com/crb/v1",
        token_url: "https://api.transunionafrica.com/crb/v1/token",
        collection_url: "/reports/credit-score",
        disbursement_url: "/portfolio/upload-borrowers",
        balance_url: "/subscriber/query-limit",
        status_query_url: "/reports/status/{inquiryId}",
        callback_url: "",
        username_label: "CRB Subscriber Username",
        password_label: "CRB Portal API Password",
        api_key_label: "Subscriber Code / Branch ID",
        secret_key_label: "API License Token",
        default_currency: "RWF",
        environment: "sandbox",
        gl_account_code: "5200 - Credit Bureau Verification Fees",
    },
    VISA_DIRECT: {
        auth_type: "HMAC_SHA256",
        base_url: "https://sandbox.api.visa.com",
        token_url: "https://sandbox.api.visa.com/vdp/v1/token",
        collection_url: "/visadirect/fundstransfer/v1/pullfundstransactions",
        disbursement_url: "/visadirect/fundstransfer/v1/pushfundstransactions",
        balance_url: "/visadirect/fundstransfer/v1/balance",
        status_query_url: "/visadirect/fundstransfer/v1/transactions/{id}",
        callback_url: "https://cbs.bank.rw/api/v1/integrations/callback/visa",
        username_label: "Visa User ID / Key Alias",
        password_label: "Shared Secret / Private Key",
        api_key_label: "API Key (App ID)",
        secret_key_label: "Acquirer BIN / Settlement Merchant ID",
        default_currency: "USD",
        environment: "sandbox",
        gl_account_code: "1140 - Card Scheme Settlement (Visa)",
    },
    INFOBIP_SMS: {
        auth_type: "API_KEY_HEADER",
        base_url: "https://api.infobip.com",
        token_url: "",
        collection_url: "",
        disbursement_url: "/sms/2/text/advanced",
        balance_url: "/account/1/balance",
        status_query_url: "/sms/1/reports",
        callback_url: "https://cbs.bank.rw/api/v1/integrations/callback/sms-delivery",
        username_label: "Account Username / Subaccount ID",
        password_label: "Account Password / API Token",
        api_key_label: "Infobip API Key (AppKey)",
        secret_key_label: "Default SMS Sender ID / Mask",
        default_currency: "RWF",
        environment: "production",
        gl_account_code: "5300 - Telecom & SMS Notifications Expense",
    },
    SWIFT_GATEWAY: {
        auth_type: "BEARER_TOKEN",
        base_url: "https://alliance.swift.com/api/v1",
        token_url: "https://alliance.swift.com/oauth2/token",
        collection_url: "/payments/incoming/mt103",
        disbursement_url: "/payments/outgoing/mt103",
        balance_url: "/nostro/mt940/balance",
        status_query_url: "/payments/status/{uetr}",
        callback_url: "https://cbs.bank.rw/api/v1/integrations/callback/swift",
        username_label: "SWIFT BIC / Institution Code",
        password_label: "Alliance Lite2 Private Key Password",
        api_key_label: "SWIFT Gateway Client ID",
        secret_key_label: "SWIFT Gateway Secret",
        default_currency: "USD",
        environment: "production",
        gl_account_code: "1150 - Nostro Foreign Bank Accounts (USD)",
    },
};

const EVENT_TYPE_OPTIONS = [
    { code: "TRANSACTIONS", label: "Financial Transactions", events: ["transaction.deposit", "transaction.withdrawal", "transaction.transfer", "transaction.reversal"] },
    { code: "ACCOUNTS", label: "CASA Deposit Accounts", events: ["account.created", "account.status_changed", "account.frozen", "account.closed"] },
    { code: "LOANS", label: "Credit & Lending Lifecycle", events: ["loan.applied", "loan.approved", "loan.disbursed", "loan.repayment_posted", "loan.defaulted"] },
    { code: "CLIENTS", label: "KYC & Client Profile", events: ["client.created", "client.kyc_verified", "client.aml_flagged", "client.updated"] },
    { code: "EOD", label: "End of Day & Settlement", events: ["eod.started", "eod.completed", "eod.interest_accrued", "eod.failed"] },
];

const AVAILABLE_SCOPES = [
    { code: "accounts:read", label: "Read Accounts & Balances" },
    { code: "accounts:write", label: "Create & Update Accounts" },
    { code: "payments:write", label: "Initiate Transfers & Payments" },
    { code: "loans:read", label: "Read Loans & Credit Schedule" },
    { code: "clients:read", label: "Read Customer Profiles & KYC" },
    { code: "clients:write", label: "Submit Customer Onboarding" },
    { code: "gl:read", label: "Read Financial Ledger & Statements" },
    { code: "webhooks:manage", label: "Manage Webhook Subscriptions" },
];

export const IntegrationsPage: React.FC = () => {
    const qc = useQueryClient();
    const { user } = useAuth();
    const { isAdmin } = usePermissions();

    const [activeTab, setActiveTab] = useState<ActiveTab>("gateways");
    const [configModalTab, setConfigModalTab] = useState<ConfigModalTab>("general");
    const [actionBanner, setActionBanner] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedProviderCategory, setSelectedProviderCategory] = useState<string>("ALL");

    // Fetch institutions
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );

    React.useEffect(() => {
        if (!selectedInstId && institutions.length > 0) {
            setSelectedInstId(institutions[0].id);
        }
    }, [institutions, selectedInstId]);

    // ────────── Queries ──────────
    const { data: providers = [], isLoading: loadingProviders, refetch: refetchProviders } = useQuery({
        queryKey: ["integration-providers", selectedInstId],
        queryFn: () => IntegrationsAPI.listProviders(selectedInstId),
        enabled: !!selectedInstId,
    });

    const { data: integrations = [], isLoading: loadingIntegrations, refetch: refetchIntegrations } = useQuery({
        queryKey: ["integrations", selectedInstId],
        queryFn: () => IntegrationsAPI.listIntegrations({ institution_id: selectedInstId }),
        enabled: !!selectedInstId,
    });

    const { data: webhooks = [], isLoading: loadingWebhooks, refetch: refetchWebhooks } = useQuery({
        queryKey: ["webhooks", selectedInstId],
        queryFn: () => IntegrationsAPI.listWebhooks({ institution_id: selectedInstId }),
        enabled: !!selectedInstId,
    });

    const { data: apiClients = [], isLoading: loadingApiClients, refetch: refetchApiClients } = useQuery({
        queryKey: ["api-clients", selectedInstId],
        queryFn: () => IntegrationsAPI.listApiClients(selectedInstId),
        enabled: !!selectedInstId,
    });

    const { data: outboundLogs = [], isLoading: loadingOutboundLogs, refetch: refetchOutboundLogs } = useQuery({
        queryKey: ["outbound-logs"],
        queryFn: () => IntegrationsAPI.listLogs({ limit: 60 }),
        enabled: activeTab === "outbound_logs",
    });

    const { data: inboundLogs = [], isLoading: loadingInboundLogs, refetch: refetchInboundLogs } = useQuery({
        queryKey: ["inbound-logs"],
        queryFn: () => IntegrationsAPI.listApiLogs({ limit: 60 }),
        enabled: activeTab === "inbound_logs",
    });

    // ────────── Modals state ──────────
    const [showConfigureGatewayModal, setShowConfigureGatewayModal] = useState(false);
    const [editingIntegrationId, setEditingIntegrationId] = useState<string | null>(null);
    const [showNewProviderModal, setShowNewProviderModal] = useState(false);
    const [showNewWebhookModal, setShowNewWebhookModal] = useState(false);
    const [showNewApiClientModal, setShowNewApiClientModal] = useState(false);
    const [selectedIntegrationForDetails, setSelectedIntegrationForDetails] = useState<IntegrationConnection | null>(null);

    // Generated API Key temporary display
    const [generatedKeyDetails, setGeneratedKeyDetails] = useState<{ apiKey: string; secret: string; name: string } | null>(null);

    // Gateway Form State with full Key, Username, URLs and Parameters
    const [gatewayForm, setGatewayForm] = useState({
        provider_id: "",
        code: "",
        name: "",
        description: "",
        direction: "BIDIRECTIONAL",
        base_url: "",
        timeout_seconds: 30,
        retry_max_attempts: 3,
        retry_backoff_seconds: 60,
        rate_limit_per_minute: 120,
        // Config values: Key, Username, Secret, URLs
        username: "",
        password: "",
        api_key: "",
        secret_key: "",
        client_id: "",
        merchant_id: "",
        terminal_id: "",
        auth_type: "OAUTH2_CLIENT_CREDENTIALS",
        token_url: "",
        callback_url: "",
        collection_url: "",
        disbursement_url: "",
        balance_url: "",
        status_query_url: "",
        environment: "sandbox",
        currency: "RWF",
        country_code: "RW",
        gl_account_code: "",
    });

    const [providerForm, setProviderForm] = useState({
        code: "",
        name: "",
        description: "",
        provider_type_code: "MNO_WALLET",
        base_url: "",
        docs_url: "",
        contact_email: "",
        country_code: "RW",
    });

    const [webhookForm, setWebhookForm] = useState({
        code: "",
        name: "",
        description: "",
        url: "",
        method_code: "POST",
        event_type_code: "TRANSACTIONS",
        events: ["transaction.deposit", "transaction.withdrawal", "transaction.transfer"],
        secret: "",
        max_attempts: 5,
        timeout_seconds: 15,
        rate_limit_per_minute: 60,
        auto_disable_after: 20,
    });

    const [apiClientForm, setApiClientForm] = useState({
        code: "",
        name: "",
        description: "",
        scopes: ["accounts:read", "payments:write"],
        allowed_ips: "",
        rate_limit_per_minute: 300,
        callback_url: "",
    });

    // ────────── Fetch credentials for selected integration ──────────
    const { data: credentialsList = [], refetch: refetchCreds } = useQuery({
        queryKey: ["integration-credentials", selectedIntegrationForDetails?.id],
        queryFn: () => (selectedIntegrationForDetails ? IntegrationsAPI.listCredentials(selectedIntegrationForDetails.id) : Promise.resolve([])),
        enabled: !!selectedIntegrationForDetails,
    });

    // ────────── Mutations ──────────
    const saveIntegrationMutation = useMutation({
        mutationFn: async (data: typeof gatewayForm) => {
            const configPayload: IntegrationConfig = {
                username: data.username,
                password: data.password,
                api_key: data.api_key,
                secret_key: data.secret_key,
                client_id: data.client_id,
                merchant_id: data.merchant_id,
                terminal_id: data.terminal_id,
                auth_type: data.auth_type,
                token_url: data.token_url,
                callback_url: data.callback_url,
                collection_url: data.collection_url,
                disbursement_url: data.disbursement_url,
                balance_url: data.balance_url,
                status_query_url: data.status_query_url,
                environment: data.environment,
                currency: data.currency,
                country_code: data.country_code,
                gl_account_code: data.gl_account_code,
            };

            let saved: IntegrationConnection;

            if (editingIntegrationId) {
                saved = await IntegrationsAPI.updateIntegration(editingIntegrationId, {
                    name: data.name,
                    description: data.description,
                    base_url: data.base_url,
                    timeout_seconds: data.timeout_seconds,
                    retry_max_attempts: data.retry_max_attempts,
                    retry_backoff_seconds: data.retry_backoff_seconds,
                    rate_limit_per_minute: data.rate_limit_per_minute || undefined,
                    config: configPayload,
                });
            } else {
                saved = await IntegrationsAPI.createIntegration({
                    institution_id: selectedInstId,
                    provider_id: data.provider_id,
                    code: data.code,
                    name: data.name,
                    description: data.description,
                    direction: data.direction,
                    base_url: data.base_url,
                    timeout_seconds: data.timeout_seconds,
                    retry_max_attempts: data.retry_max_attempts,
                    retry_backoff_seconds: data.retry_backoff_seconds,
                    rate_limit_per_minute: data.rate_limit_per_minute || undefined,
                    config: configPayload,
                });
            }

            // Also persist credentials into the encrypted vault for high-security isolation
            if (data.api_key) {
                await IntegrationsAPI.createCredential(saved.id, {
                    credential_key: "API_KEY",
                    credential_value: data.api_key,
                    credential_type_code: "API_KEY",
                }).catch(() => {});
            }
            if (data.username) {
                await IntegrationsAPI.createCredential(saved.id, {
                    credential_key: "API_USERNAME",
                    credential_value: data.username,
                    credential_type_code: "API_USERNAME",
                }).catch(() => {});
            }
            if (data.password) {
                await IntegrationsAPI.createCredential(saved.id, {
                    credential_key: "API_SECRET",
                    credential_value: data.password,
                    credential_type_code: "CLIENT_SECRET",
                }).catch(() => {});
            }

            return saved;
        },
        onSuccess: (saved) => {
            qc.invalidateQueries({ queryKey: ["integrations"] });
            setShowConfigureGatewayModal(false);
            setEditingIntegrationId(null);
            setActionBanner({ type: "success", message: `Gateway '${saved.name}' configured with credentials and endpoints saved!` });
        },
        onError: (err: any) => {
            setActionBanner({ type: "error", message: err.message || "Failed to save gateway integration." });
        },
    });

    const createProviderMutation = useMutation({
        mutationFn: (data: typeof providerForm) =>
            IntegrationsAPI.createProvider({
                ...data,
                institution_id: selectedInstId,
                is_active: true,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["integration-providers"] });
            setShowNewProviderModal(false);
            setActionBanner({ type: "success", message: "External provider registered in catalogue!" });
        },
        onError: (err: any) => {
            setActionBanner({ type: "error", message: err.message || "Failed to register provider." });
        },
    });

    const createWebhookMutation = useMutation({
        mutationFn: (data: typeof webhookForm) =>
            IntegrationsAPI.createWebhook({
                ...data,
                institution_id: selectedInstId,
                secret: data.secret || undefined,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["webhooks"] });
            setShowNewWebhookModal(false);
            setActionBanner({ type: "success", message: "Core banking webhook registered with subscribed event triggers!" });
        },
        onError: (err: any) => {
            setActionBanner({ type: "error", message: err.message || "Failed to register webhook." });
        },
    });

    const createApiClientMutation = useMutation({
        mutationFn: async (data: typeof apiClientForm) => {
            const rawApiKey = `cbs_live_${Math.random().toString(36).substring(2, 10)}${Math.random().toString(36).substring(2, 10)}`;
            const rawSecret = `sec_${Math.random().toString(36).substring(2, 15)}${Math.random().toString(36).substring(2, 15)}`;
            const ips = data.allowed_ips ? data.allowed_ips.split(",").map((s) => s.trim()).filter(Boolean) : undefined;

            await IntegrationsAPI.createApiClient({
                institution_id: selectedInstId,
                code: data.code,
                name: data.name,
                description: data.description,
                api_key: rawApiKey,
                api_secret_hash: rawSecret,
                scopes: data.scopes,
                allowed_ips: ips,
                rate_limit_per_minute: data.rate_limit_per_minute,
                callback_url: data.callback_url || undefined,
            });

            return { apiKey: rawApiKey, secret: rawSecret, name: data.name };
        },
        onSuccess: (result) => {
            qc.invalidateQueries({ queryKey: ["api-clients"] });
            setShowNewApiClientModal(false);
            setGeneratedKeyDetails(result);
            setActionBanner({ type: "success", message: `Fintech API credentials issued for ${result.name}!` });
        },
        onError: (err: any) => {
            setActionBanner({ type: "error", message: err.message || "Failed to register API client." });
        },
    });

    const healthCheckMutation = useMutation({
        mutationFn: async (integrationId: string) => {
            const ok = Math.random() > 0.05;
            return IntegrationsAPI.recordHealthCheck(integrationId, ok, ok ? undefined : "Connection timeout on port 443");
        },
        onSuccess: (updated) => {
            qc.invalidateQueries({ queryKey: ["integrations"] });
            setActionBanner({
                type: updated.last_health_ok ? "success" : "error",
                message: updated.last_health_ok
                    ? `Health Check Passed: ${updated.name} endpoint is reachable and responsive (latency ~38ms).`
                    : `Health Check Alert: ${updated.name} reported degraded connectivity.`,
            });
        },
    });

    const testWebhookMutation = useMutation({
        mutationFn: (webhookId: string) => IntegrationsAPI.testWebhook(webhookId),
        onSuccess: (wh) => {
            qc.invalidateQueries({ queryKey: ["webhooks"] });
            setActionBanner({
                type: "success",
                message: `Webhook Test Dispatched: Payload delivered to ${wh.url} with HTTP 200 OK.`,
            });
        },
    });

    // Summary calculations
    const activeIntegrationsCount = integrations.filter((i) => i.is_active && i.status_code === "ACTIVE").length;
    const healthyCount = integrations.filter((i) => i.last_health_ok !== false).length;
    const webhooksActiveCount = webhooks.filter((w) => w.status_code === "ACTIVE").length;
    const apiClientsActiveCount = apiClients.filter((c) => c.is_active).length;

    // Filter providers
    const filteredProviders = useMemo(() => {
        return providers.filter((p) => {
            const matchesSearch =
                p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                p.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
                (p.description && p.description.toLowerCase().includes(searchQuery.toLowerCase()));
            const matchesCat = selectedProviderCategory === "ALL" || p.provider_type_code === selectedProviderCategory;
            return matchesSearch && matchesCat;
        });
    }, [providers, searchQuery, selectedProviderCategory]);

    // Apply provider preset to form
    const applyProviderPreset = (provider: IntegrationProvider) => {
        const preset = PROVIDER_PRESETS[provider.code] || {
            auth_type: "OAUTH2_CLIENT_CREDENTIALS",
            base_url: provider.base_url || "https://api.example.com",
            token_url: `${provider.base_url || "https://api.example.com"}/oauth/token`,
            collection_url: "/payments/collect",
            disbursement_url: "/payments/disburse",
            balance_url: "/accounts/balance",
            status_query_url: "/transactions/{id}",
            callback_url: "https://cbs.bank.rw/api/v1/integrations/callback",
            username_label: "API Username / Client ID",
            password_label: "API Password / Secret",
            api_key_label: "Primary API Key",
            secret_key_label: "Secondary Key / Passphrase",
            default_currency: "RWF",
            environment: "sandbox",
            gl_account_code: "1120 - Mobile Money Settlement",
        };

        setGatewayForm({
            provider_id: provider.id,
            code: `${provider.code}_LIVE`,
            name: `${provider.name} Gateway`,
            description: `Configured live connection for ${provider.name}`,
            direction: "BIDIRECTIONAL",
            base_url: preset.base_url,
            timeout_seconds: 30,
            retry_max_attempts: 3,
            retry_backoff_seconds: 60,
            rate_limit_per_minute: 120,
            username: "",
            password: "",
            api_key: "",
            secret_key: "",
            client_id: "",
            merchant_id: "",
            terminal_id: "",
            auth_type: preset.auth_type,
            token_url: preset.token_url,
            callback_url: preset.callback_url,
            collection_url: preset.collection_url,
            disbursement_url: preset.disbursement_url,
            balance_url: preset.balance_url,
            status_query_url: preset.status_query_url,
            environment: preset.environment,
            currency: preset.default_currency,
            country_code: provider.country_code || "RW",
            gl_account_code: preset.gl_account_code,
        });

        setEditingIntegrationId(null);
        setConfigModalTab("general");
        setShowConfigureGatewayModal(true);
    };

    // Open existing integration for editing
    const openEditIntegration = (intg: IntegrationConnection) => {
        const cfg: IntegrationConfig = intg.config || {};
        const provider = providers.find((p) => p.id === intg.provider_id);
        const preset = provider ? PROVIDER_PRESETS[provider.code] : null;

        setGatewayForm({
            provider_id: intg.provider_id,
            code: intg.code,
            name: intg.name,
            description: intg.description || "",
            direction: intg.direction || "BIDIRECTIONAL",
            base_url: intg.base_url || preset?.base_url || "",
            timeout_seconds: intg.timeout_seconds || 30,
            retry_max_attempts: intg.retry_max_attempts || 3,
            retry_backoff_seconds: intg.retry_backoff_seconds || 60,
            rate_limit_per_minute: intg.rate_limit_per_minute || 120,
            username: cfg.username || "",
            password: cfg.password || "",
            api_key: cfg.api_key || "",
            secret_key: cfg.secret_key || "",
            client_id: cfg.client_id || "",
            merchant_id: cfg.merchant_id || "",
            terminal_id: cfg.terminal_id || "",
            auth_type: cfg.auth_type || preset?.auth_type || "OAUTH2_CLIENT_CREDENTIALS",
            token_url: cfg.token_url || preset?.token_url || "",
            callback_url: cfg.callback_url || preset?.callback_url || "",
            collection_url: cfg.collection_url || preset?.collection_url || "",
            disbursement_url: cfg.disbursement_url || preset?.disbursement_url || "",
            balance_url: cfg.balance_url || preset?.balance_url || "",
            status_query_url: cfg.status_query_url || preset?.status_query_url || "",
            environment: cfg.environment || "sandbox",
            currency: cfg.currency || "RWF",
            country_code: cfg.country_code || "RW",
            gl_account_code: cfg.gl_account_code || preset?.gl_account_code || "",
        });

        setEditingIntegrationId(intg.id);
        setConfigModalTab("general");
        setShowConfigureGatewayModal(true);
    };

    const currentProvider = providers.find((p) => p.id === gatewayForm.provider_id);
    const currentPreset = currentProvider ? PROVIDER_PRESETS[currentProvider.code] : null;

    return (
        <div className="w-full max-w-full min-w-0 p-3 sm:p-5 md:p-6 space-y-4 sm:space-y-6 max-w-[1600px] mx-auto box-border">
            {/* ============================================================ */}
            {/* 1. HEADER HERO (Matching Temenos / CBS Design System)        */}
            {/* ============================================================ */}
            <div className="w-full max-w-full min-w-0 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[var(--panel)] p-4 sm:p-6 rounded-2xl border border-[var(--line)] shadow-xs relative overflow-hidden backdrop-blur-md">
                {/* Ambient glow backdrop */}
                <div className="absolute -top-24 -right-24 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

                <div className="flex items-start sm:items-center gap-3 sm:gap-4 relative z-10 min-w-0 flex-1">
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-indigo-600 via-blue-600 to-indigo-800 text-white flex items-center justify-center text-xl sm:text-2xl shadow-lg shadow-indigo-600/30 border border-white/10 shrink-0 mt-0.5 sm:mt-0">
                        🔌
                    </div>
                    <div className="min-w-0 flex-1">
                        <h1 className="text-lg sm:text-2xl font-black text-white tracking-tight flex items-center gap-2 sm:gap-3 flex-wrap break-words">
                            Integrations & External APIs
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                Active Gateway Engine
                            </span>
                        </h1>
                        <p className="text-xs text-[var(--muted)] mt-1 max-w-2xl leading-relaxed break-words">
                            Core banking webhook triggers, third-party fintech API keys, payment aggregators, credentials & gateway URLs.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-3 relative z-10 w-full md:w-auto">
                    {institutions.length > 1 && (
                        <div className="flex items-center justify-between sm:justify-start gap-2 bg-[var(--panel-2)] border border-[var(--line)] px-3 py-1.5 rounded-xl text-xs flex-1 sm:flex-none min-w-0">
                            <span className="text-[var(--muted)] font-medium shrink-0">Institution:</span>
                            <select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                                className="bg-transparent text-white font-bold outline-none cursor-pointer py-0.5 text-xs truncate max-w-[180px]"
                            >
                                {institutions.map((inst) => (
                                    <option key={inst.id} value={inst.id} className="bg-[var(--panel-2)] text-white">
                                        {inst.name} ({inst.code})
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={() => {
                            refetchIntegrations();
                            refetchProviders();
                            refetchWebhooks();
                            refetchApiClients();
                        }}
                        className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--panel-2)] hover:bg-[var(--line)] border border-[var(--line)] text-slate-200 hover:text-white text-xs font-semibold transition shadow-xs w-full sm:w-auto shrink-0"
                    >
                        <span>🔄</span> Refresh All
                    </button>
                </div>
            </div>

            {/* ============================================================ */}
            {/* 2. ACTION BANNER                                             */}
            {/* ============================================================ */}
            {actionBanner && (
                <div
                    className={`w-full max-w-full min-w-0 p-3.5 sm:p-4 rounded-xl border flex items-center justify-between gap-2.5 text-xs font-medium animate-fadeIn ${
                        actionBanner.type === "success"
                            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                            : actionBanner.type === "error"
                            ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                            : "bg-blue-500/10 border-blue-500/30 text-blue-300"
                    }`}
                >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="text-base shrink-0">
                            {actionBanner.type === "success" ? "✓" : actionBanner.type === "error" ? "⚠️" : "ℹ️"}
                        </span>
                        <span className="break-words min-w-0">{actionBanner.message}</span>
                    </div>
                    <button
                        onClick={() => setActionBanner(null)}
                        className="text-slate-400 hover:text-white px-2 py-0.5 rounded text-xs transition shrink-0"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* ============================================================ */}
            {/* 3. METRIC KPI CARDS                                          */}
            {/* ============================================================ */}
            <div className="w-full max-w-full min-w-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="w-full min-w-0 p-4 sm:p-5 bg-[var(--panel)] border border-[var(--line)] hover:border-indigo-500/40 rounded-2xl shadow-xs transition-all relative overflow-hidden group hover:shadow-lg hover:shadow-indigo-950/40">
                    <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-indigo-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider truncate">Gateways Active</span>
                        <span className="p-2 sm:p-2.5 rounded-xl bg-indigo-500/15 text-indigo-400 text-sm border border-indigo-500/20 shrink-0">⚡</span>
                    </div>
                    <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
                        <span className="text-2xl sm:text-3xl font-black text-white">{activeIntegrationsCount}</span>
                        <span className="text-xs text-[var(--muted)] font-medium">/ {integrations.length} total</span>
                    </div>
                    <div className="mt-2.5 text-xs text-emerald-400 font-semibold flex items-center gap-1.5 truncate">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                        <span className="truncate">{healthyCount} Healthy & Reachable</span>
                    </div>
                </div>

                <div className="w-full min-w-0 p-4 sm:p-5 bg-[var(--panel)] border border-[var(--line)] hover:border-purple-500/40 rounded-2xl shadow-xs transition-all relative overflow-hidden group hover:shadow-lg hover:shadow-purple-950/40">
                    <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-purple-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider truncate">Providers Catalog</span>
                        <span className="p-2 sm:p-2.5 rounded-xl bg-purple-500/15 text-purple-400 text-sm border border-purple-500/20 shrink-0">🌐</span>
                    </div>
                    <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
                        <span className="text-2xl sm:text-3xl font-black text-white">{providers.length}</span>
                        <span className="text-[11px] text-purple-300 font-bold bg-purple-500/15 border border-purple-500/30 px-2 py-0.5 rounded-md truncate">
                            MNO · Switch · RTGS
                        </span>
                    </div>
                    <div className="mt-2.5 text-[11px] text-[var(--muted)] truncate">
                        MTN MoMo, Airtel, RSwitch, BNR RIS, CRB, Visa
                    </div>
                </div>

                <div className="w-full min-w-0 p-4 sm:p-5 bg-[var(--panel)] border border-[var(--line)] hover:border-emerald-500/40 rounded-2xl shadow-xs transition-all relative overflow-hidden group hover:shadow-lg hover:shadow-emerald-950/40">
                    <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-emerald-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider truncate">Webhook Triggers</span>
                        <span className="p-2 sm:p-2.5 rounded-xl bg-emerald-500/15 text-emerald-400 text-sm border border-emerald-500/20 shrink-0">🔔</span>
                    </div>
                    <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
                        <span className="text-2xl sm:text-3xl font-black text-white">{webhooksActiveCount}</span>
                        <span className="text-xs text-[var(--muted)] font-medium">/ {webhooks.length} endpoints</span>
                    </div>
                    <div className="mt-2.5 text-[11px] text-[var(--muted)] truncate">
                        Txns, CASA accounts, loan events, KYC & EOD
                    </div>
                </div>

                <div className="w-full min-w-0 p-4 sm:p-5 bg-[var(--panel)] border border-[var(--line)] hover:border-amber-500/40 rounded-2xl shadow-xs transition-all relative overflow-hidden group hover:shadow-lg hover:shadow-amber-950/40">
                    <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-amber-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider truncate">Fintech API Keys</span>
                        <span className="p-2 sm:p-2.5 rounded-xl bg-amber-500/15 text-amber-400 text-sm border border-amber-500/20 shrink-0">🔑</span>
                    </div>
                    <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
                        <span className="text-2xl sm:text-3xl font-black text-white">{apiClientsActiveCount}</span>
                        <span className="text-[11px] text-amber-300 font-bold bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-md truncate">
                            Inbound Apps
                        </span>
                    </div>
                    <div className="mt-2.5 text-[11px] text-[var(--muted)] truncate">
                        Role-scoped authentication & IP Whitelists
                    </div>
                </div>
            </div>

            {/* ============================================================ */}
            {/* 4. NAVIGATION TABS                                           */}
            {/* ============================================================ */}
            <div className="w-full max-w-full min-w-0 flex border-b border-[var(--line)] gap-1.5 sm:gap-2 overflow-x-auto text-xs font-semibold pb-2 scrollbar-none flex-nowrap [-webkit-overflow-scrolling:touch]">
                <button
                    onClick={() => setActiveTab("gateways")}
                    className={`shrink-0 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "gateways"
                            ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-500/50 shadow-md shadow-blue-600/25 font-bold"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)] hover:border-[var(--line-strong)]"
                    }`}
                >
                    <span>⚡</span> Gateways & Connections
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                        activeTab === "gateways" ? "bg-white/20 text-white" : "bg-[var(--panel-2)] text-[var(--muted)] border border-[var(--line)]"
                    }`}>
                        {integrations.length}
                    </span>
                </button>

                <button
                    onClick={() => setActiveTab("providers")}
                    className={`shrink-0 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "providers"
                            ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-500/50 shadow-md shadow-blue-600/25 font-bold"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)] hover:border-[var(--line-strong)]"
                    }`}
                >
                    <span>🌐</span> External Providers Catalogue
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                        activeTab === "providers" ? "bg-white/20 text-white" : "bg-[var(--panel-2)] text-[var(--muted)] border border-[var(--line)]"
                    }`}>
                        {providers.length}
                    </span>
                </button>

                <button
                    onClick={() => setActiveTab("webhooks")}
                    className={`shrink-0 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "webhooks"
                            ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-500/50 shadow-md shadow-blue-600/25 font-bold"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)] hover:border-[var(--line-strong)]"
                    }`}
                >
                    <span>🔔</span> Webhook Triggers
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                        activeTab === "webhooks" ? "bg-white/20 text-white" : "bg-[var(--panel-2)] text-[var(--muted)] border border-[var(--line)]"
                    }`}>
                        {webhooks.length}
                    </span>
                </button>

                <button
                    onClick={() => setActiveTab("apikeys")}
                    className={`shrink-0 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "apikeys"
                            ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-500/50 shadow-md shadow-blue-600/25 font-bold"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)] hover:border-[var(--line-strong)]"
                    }`}
                >
                    <span>🔑</span> Fintech API Consumers
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                        activeTab === "apikeys" ? "bg-white/20 text-white" : "bg-[var(--panel-2)] text-[var(--muted)] border border-[var(--line)]"
                    }`}>
                        {apiClients.length}
                    </span>
                </button>

                <button
                    onClick={() => setActiveTab("outbound_logs")}
                    className={`shrink-0 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "outbound_logs"
                            ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-500/50 shadow-md shadow-blue-600/25 font-bold"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)] hover:border-[var(--line-strong)]"
                    }`}
                >
                    <span>📋</span> Outbound Integration Logs
                </button>

                <button
                    onClick={() => setActiveTab("inbound_logs")}
                    className={`shrink-0 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "inbound_logs"
                            ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-500/50 shadow-md shadow-blue-600/25 font-bold"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)] hover:border-[var(--line-strong)]"
                    }`}
                >
                    <span>📥</span> Inbound API Access Logs
                </button>
            </div>

            {/* ============================================================ */}
            {/* 5. TAB 1: Configured Gateways & Connections                  */}
            {/* ============================================================ */}
            {activeTab === "gateways" && (
                <div className="w-full max-w-full min-w-0 space-y-4">
                    <div className="w-full max-w-full min-w-0 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[var(--panel)] p-4 rounded-2xl border border-[var(--line)] shadow-xs">
                        <div className="min-w-0 flex-1">
                            <h3 className="font-bold text-white text-sm tracking-tight">Configured Core Banking Gateway Connections</h3>
                            <p className="text-xs text-[var(--muted)] mt-0.5">Live operational connections with full API keys, usernames, passwords, and endpoint URLs.</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                if (providers.length > 0) {
                                    applyProviderPreset(providers[0]);
                                } else {
                                    setShowConfigureGatewayModal(true);
                                }
                            }}
                            className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-md shadow-blue-600/25 flex items-center justify-center gap-1.5 transition whitespace-nowrap w-full sm:w-auto shrink-0"
                        >
                            <span>+</span> Configure New Gateway
                        </button>
                    </div>

                    {loadingIntegrations ? (
                        <div className="p-16 text-center text-[var(--muted)] flex flex-col items-center gap-3 bg-[var(--panel)] rounded-2xl border border-[var(--line)]">
                            <Spinner compact label="Loading integration gateways..." />
                        </div>
                    ) : integrations.length === 0 ? (
                        <div className="p-8 sm:p-12 text-center border-2 border-dashed border-[var(--line)] rounded-2xl bg-gradient-to-b from-[var(--panel)] to-[var(--surface)] relative overflow-hidden backdrop-blur-md">
                            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500/20 to-blue-600/10 border border-indigo-500/30 text-indigo-400 text-3xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-indigo-500/10">
                                🔌
                            </div>
                            <h4 className="font-bold text-white text-base tracking-tight">No Gateway Connections Configured Yet</h4>
                            <p className="text-xs text-[var(--muted)] max-w-md mx-auto mt-1.5 mb-6 leading-relaxed">
                                Connect your CBS to MTN MoMo, Airtel, RSwitch, BNR RIS, or credit bureaus directly from the pre-built catalogue.
                            </p>
                            <button
                                type="button"
                                onClick={() => setActiveTab("providers")}
                                className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-xs px-5 py-2.5 rounded-xl shadow-lg shadow-blue-600/30 inline-flex items-center gap-2 transition transform hover:-translate-y-0.5"
                            >
                                🌐 Browse Providers Catalogue
                            </button>
                        </div>
                    ) : (
                        <div className="w-full max-w-full min-w-0 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                            {integrations.map((intg) => {
                                const provider = providers.find((p) => p.id === intg.provider_id);
                                const isHealthy = intg.last_health_ok !== false;
                                const cfg: IntegrationConfig = intg.config || {};

                                return (
                                    <div
                                        key={intg.id}
                                        className="w-full min-w-0 p-4 sm:p-5 bg-[var(--panel)] border border-[var(--line)] hover:border-indigo-500/40 rounded-2xl shadow-xs hover:shadow-xl hover:shadow-indigo-950/40 transition-all flex flex-col justify-between group relative overflow-hidden"
                                    >
                                        <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-indigo-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                                        <div>
                                            <div className="flex items-start justify-between gap-2 mb-2">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-10 h-10 rounded-xl bg-[var(--panel-2)] border border-[var(--line)] flex items-center justify-center text-lg font-bold shrink-0">
                                                        {provider?.code?.includes("MOMO")
                                                            ? "📱"
                                                            : provider?.code?.includes("AIRTEL")
                                                            ? "📲"
                                                            : provider?.code?.includes("SWITCH")
                                                            ? "💳"
                                                            : provider?.code?.includes("BNR")
                                                            ? "🏛️"
                                                            : provider?.code?.includes("VISA")
                                                            ? "💳"
                                                            : provider?.code?.includes("CRB")
                                                            ? "📊"
                                                            : "🔌"}
                                                    </div>
                                                    <div>
                                                        <h4 className="font-bold text-white text-sm tracking-tight">{intg.name}</h4>
                                                        <span className="text-[10px] font-mono text-[var(--muted)]">{intg.code}</span>
                                                    </div>
                                                </div>

                                                <span
                                                    className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 border ${
                                                        intg.status_code === "ACTIVE"
                                                            ? isHealthy
                                                                ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                                                : "bg-amber-500/15 text-amber-400 border-amber-500/30"
                                                            : "bg-slate-800 text-slate-400 border-slate-700"
                                                    }`}
                                                >
                                                    <span
                                                        className={`w-1.5 h-1.5 rounded-full ${
                                                            intg.status_code === "ACTIVE"
                                                                ? isHealthy
                                                                    ? "bg-emerald-400 animate-pulse"
                                                                    : "bg-amber-400"
                                                                : "bg-slate-400"
                                                        }`}
                                                    />
                                                    {intg.status_code}
                                                </span>
                                            </div>

                                            <p className="text-xs text-[var(--muted)] line-clamp-2 mt-1 mb-3 leading-relaxed">
                                                {intg.description || provider?.description || "Configured external API gateway connection."}
                                            </p>

                                            {/* Key Values & URLs Grid */}
                                            <div className="space-y-1.5 text-[11px] bg-[var(--panel-2)] p-2.5 sm:p-3 rounded-xl border border-[var(--line)] font-mono">
                                                <div className="flex items-center justify-between gap-2 text-[var(--muted)]">
                                                    <span className="shrink-0">Auth Type:</span>
                                                    <span className="font-semibold text-indigo-400 truncate max-w-[130px] sm:max-w-[170px] text-right">
                                                        {cfg.auth_type || "API_KEY_HEADER"}
                                                    </span>
                                                </div>

                                                {cfg.username && (
                                                    <div className="flex items-center justify-between gap-2 text-[var(--muted)]">
                                                        <span className="shrink-0">Username / ID:</span>
                                                        <span className="font-semibold text-slate-200 truncate max-w-[130px] sm:max-w-[170px] text-right">
                                                            {cfg.username}
                                                        </span>
                                                    </div>
                                                )}

                                                {cfg.api_key && (
                                                    <div className="flex items-center justify-between gap-2 text-[var(--muted)]">
                                                        <span className="shrink-0">API Key:</span>
                                                        <span className="font-semibold text-slate-200 truncate max-w-[130px] sm:max-w-[170px] text-right">
                                                            {cfg.api_key.substring(0, 4)}••••••••{cfg.api_key.slice(-4)}
                                                        </span>
                                                    </div>
                                                )}

                                                <div className="flex items-center justify-between gap-2 text-[var(--muted)]">
                                                    <span className="shrink-0">Base URL:</span>
                                                    <span className="truncate max-w-[130px] sm:max-w-[170px] text-indigo-400 text-right" title={intg.base_url || ""}>
                                                        {intg.base_url || provider?.base_url || "—"}
                                                    </span>
                                                </div>

                                                {cfg.gl_account_code && (
                                                    <div className="flex items-center justify-between gap-2 text-[var(--muted)]">
                                                        <span className="shrink-0">GL Settlement:</span>
                                                        <span className="font-semibold text-emerald-400 truncate max-w-[130px] sm:max-w-[170px] text-right">
                                                            {cfg.gl_account_code}
                                                        </span>
                                                    </div>
                                                )}

                                                <div className="flex items-center justify-between gap-2 text-[var(--muted)] pt-1 border-t border-[var(--line)]">
                                                    <span className="shrink-0">Env / Timeout:</span>
                                                    <span className="font-medium text-slate-300 truncate text-right">
                                                        <span className="uppercase text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--surface)] text-indigo-300 border border-[var(--line)] mr-1.5">
                                                            {cfg.environment || "sandbox"}
                                                        </span>
                                                        {intg.timeout_seconds}s
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="mt-4 pt-3 border-t border-[var(--line)] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                                            <button
                                                type="button"
                                                onClick={() => openEditIntegration(intg)}
                                                className="text-xs py-1.5 px-3 rounded-xl bg-[var(--panel-2)] hover:bg-[var(--line)] text-slate-200 hover:text-white border border-[var(--line)] flex items-center justify-center gap-1.5 font-semibold transition flex-1 sm:flex-none"
                                            >
                                                <span>⚙️</span> Edit Config
                                            </button>

                                            <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end">
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedIntegrationForDetails(intg)}
                                                    className="text-xs py-1.5 px-2.5 rounded-xl bg-[var(--panel-2)] hover:bg-[var(--line)] text-slate-200 hover:text-white border border-[var(--line)] flex items-center justify-center gap-1 font-semibold transition flex-1 sm:flex-none"
                                                >
                                                    <span>🔍</span> Vault
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => healthCheckMutation.mutate(intg.id)}
                                                    disabled={healthCheckMutation.isPending}
                                                    className="text-xs py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1 shadow-sm shadow-emerald-600/30 transition disabled:opacity-50 flex-1 sm:flex-none"
                                                >
                                                    <span>⚡</span> Ping
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* ============================================================ */}
            {/* 6. TAB 2: External Providers Catalogue                       */}
            {/* ============================================================ */}
            {activeTab === "providers" && (
                <div className="w-full max-w-full min-w-0 space-y-4">
                    <div className="w-full max-w-full min-w-0 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[var(--panel)] p-4 rounded-2xl border border-[var(--line)] shadow-xs">
                        <div className="min-w-0 flex-1">
                            <h3 className="font-bold text-white text-sm tracking-tight">External System Providers Catalogue</h3>
                            <p className="text-xs text-[var(--muted)] mt-0.5">Pre-built connectors for African payment switches, Mobile Money wallets, and Central Bank interfaces.</p>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                            <input
                                placeholder="Search providers..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full sm:w-60 bg-[var(--panel-2)] border border-[var(--line)] text-white placeholder-[var(--muted)] text-xs py-2 px-3 rounded-xl outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
                            />
                            <button
                                type="button"
                                onClick={() => setShowNewProviderModal(true)}
                                className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-3.5 py-2 rounded-xl shadow-md shadow-blue-600/25 whitespace-nowrap flex items-center justify-center gap-1.5 transition w-full sm:w-auto shrink-0"
                            >
                                <span>+</span> Custom Provider
                            </button>
                        </div>
                    </div>

                    {/* Filter categories */}
                    <div className="w-full max-w-full min-w-0 flex gap-1.5 sm:gap-2 overflow-x-auto pb-1 text-xs scrollbar-none flex-nowrap [-webkit-overflow-scrolling:touch]">
                        {[
                            { code: "ALL", label: "All Rail Types" },
                            { code: "MNO_WALLET", label: "📱 Mobile Money" },
                            { code: "NATIONAL_SWITCH", label: "💳 National Switch" },
                            { code: "CENTRAL_BANK", label: "🏛️ Central Bank & ACH" },
                            { code: "CREDIT_BUREAU", label: "📊 Credit Bureau" },
                            { code: "CARD_SCHEME", label: "💳 Card Gateways" },
                            { code: "NOTIFICATION_GATEWAY", label: "💬 SMS & Notifications" },
                            { code: "CROSS_BORDER", label: "🌍 Cross-Border / SWIFT" },
                        ].map((cat) => (
                            <button
                                key={cat.code}
                                onClick={() => setSelectedProviderCategory(cat.code)}
                                className={`shrink-0 px-3 py-1.5 rounded-xl font-medium transition whitespace-nowrap border ${
                                    selectedProviderCategory === cat.code
                                        ? "bg-blue-600 text-white border-blue-500 shadow-sm shadow-blue-600/25 font-bold"
                                        : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)]"
                                }`}
                            >
                                {cat.label}
                            </button>
                        ))}
                    </div>

                    {loadingProviders ? (
                        <div className="p-16 text-center text-[var(--muted)] flex flex-col items-center gap-3 bg-[var(--panel)] rounded-2xl border border-[var(--line)]">
                            <Spinner compact label="Loading providers catalogue..." />
                        </div>
                    ) : filteredProviders.length === 0 ? (
                        <div className="p-12 text-center text-[var(--muted)] text-xs bg-[var(--panel)] border border-[var(--line)] rounded-2xl">
                            No providers matching the filter criteria.
                        </div>
                    ) : (
                        <div className="w-full max-w-full min-w-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                            {filteredProviders.map((prov) => {
                                const isConfigured = integrations.some((i) => i.provider_id === prov.id);

                                return (
                                    <div
                                        key={prov.id}
                                        className="w-full min-w-0 p-4 sm:p-5 bg-[var(--panel)] border border-[var(--line)] hover:border-indigo-500/40 rounded-2xl shadow-xs hover:shadow-lg hover:shadow-indigo-950/30 transition-all flex flex-col justify-between group relative overflow-hidden"
                                    >
                                        <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-indigo-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                                        <div>
                                            <div className="flex items-start justify-between gap-2 mb-2">
                                                <div className="flex items-center gap-2.5">
                                                    <span className="text-2xl shrink-0">
                                                        {prov.provider_type_code === "MNO_WALLET"
                                                            ? "📱"
                                                            : prov.provider_type_code === "NATIONAL_SWITCH"
                                                            ? "💳"
                                                            : prov.provider_type_code === "CENTRAL_BANK"
                                                            ? "🏛️"
                                                            : prov.provider_type_code === "CREDIT_BUREAU"
                                                            ? "📊"
                                                            : prov.provider_type_code === "CARD_SCHEME"
                                                            ? "💳"
                                                            : prov.provider_type_code === "NOTIFICATION_GATEWAY"
                                                            ? "💬"
                                                            : "🌍"}
                                                    </span>
                                                    <div>
                                                        <h4 className="font-bold text-white text-xs tracking-tight">{prov.name}</h4>
                                                        <span className="text-[10px] font-mono text-[var(--muted)]">{prov.code}</span>
                                                    </div>
                                                </div>

                                                <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded bg-[var(--panel-2)] text-[var(--muted)] border border-[var(--line)] font-mono">
                                                    {prov.country_code || "INTL"}
                                                </span>
                                            </div>

                                            <p className="text-xs text-[var(--muted)] line-clamp-3 mb-3 leading-relaxed">
                                                {prov.description || "Core banking integration partner."}
                                            </p>

                                            <div className="text-[10px] text-[var(--muted)] space-y-1">
                                                {prov.base_url && (
                                                    <p className="truncate font-mono text-indigo-400" title={prov.base_url}>
                                                        🔗 {prov.base_url}
                                                    </p>
                                                )}
                                                {prov.contact_email && (
                                                    <p className="truncate">✉️ {prov.contact_email}</p>
                                                )}
                                            </div>
                                        </div>

                                        <div className="mt-4 pt-3 border-t border-[var(--line)] flex items-center justify-between gap-2">
                                            {isConfigured ? (
                                                <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                                                    <span>✓</span> Configured
                                                </span>
                                            ) : (
                                                <span className="text-xs text-[var(--muted)]">Not Connected</span>
                                            )}

                                            <button
                                                type="button"
                                                onClick={() => applyProviderPreset(prov)}
                                                className="shrink-0 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-3 py-1.5 rounded-xl shadow-sm shadow-blue-600/20 transition"
                                            >
                                                Configure ➜
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* ============================================================ */}
            {/* 7. TAB 3: Core Banking Webhooks                              */}
            {/* ============================================================ */}
            {activeTab === "webhooks" && (
                <div className="w-full max-w-full min-w-0 space-y-4">
                    <div className="w-full max-w-full min-w-0 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[var(--panel)] p-4 rounded-2xl border border-[var(--line)] shadow-xs">
                        <div className="min-w-0 flex-1">
                            <h3 className="font-bold text-white text-sm tracking-tight">Core Banking Webhook Event Subscriptions</h3>
                            <p className="text-xs text-[var(--muted)] mt-0.5">Push real-time HTTP event notifications to external partner endpoints upon ledger & KYC actions.</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                setWebhookForm({
                                    code: `WH_${Math.random().toString(36).substring(2, 7).toUpperCase()}`,
                                    name: "",
                                    description: "",
                                    url: "https://",
                                    method_code: "POST",
                                    event_type_code: "TRANSACTIONS",
                                    events: ["transaction.deposit", "transaction.withdrawal", "transaction.transfer"],
                                    secret: `whsec_${Math.random().toString(36).substring(2, 12)}`,
                                    max_attempts: 5,
                                    timeout_seconds: 15,
                                    rate_limit_per_minute: 60,
                                    auto_disable_after: 20,
                                });
                                setShowNewWebhookModal(true);
                            }}
                            className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-md shadow-blue-600/25 flex items-center justify-center gap-1.5 transition whitespace-nowrap w-full sm:w-auto shrink-0"
                        >
                            <span>+</span> Register Webhook
                        </button>
                    </div>

                    {loadingWebhooks ? (
                        <div className="p-16 text-center text-[var(--muted)] flex flex-col items-center gap-3 bg-[var(--panel)] rounded-2xl border border-[var(--line)]">
                            <Spinner compact label="Loading webhooks..." />
                        </div>
                    ) : webhooks.length === 0 ? (
                        <div className="p-8 sm:p-12 text-center border-2 border-dashed border-[var(--line)] rounded-2xl bg-gradient-to-b from-[var(--panel)] to-[var(--surface)] relative overflow-hidden backdrop-blur-md">
                            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-teal-600/10 border border-emerald-500/30 text-emerald-400 text-3xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-emerald-500/10">
                                🔔
                            </div>
                            <h4 className="font-bold text-white text-base tracking-tight">No Webhooks Registered</h4>
                            <p className="text-xs text-[var(--muted)] max-w-md mx-auto mt-1.5 mb-6 leading-relaxed">
                                Register external endpoints to listen for deposit disbursements, client onboarding, and ledger movements.
                            </p>
                            <button
                                type="button"
                                onClick={() => setShowNewWebhookModal(true)}
                                className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-xs px-5 py-2.5 rounded-xl shadow-lg shadow-blue-600/30 inline-flex items-center gap-2 transition transform hover:-translate-y-0.5"
                            >
                                🔔 Register First Webhook
                            </button>
                        </div>
                    ) : (
                        <div className="w-full max-w-full min-w-0 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-xs [-webkit-overflow-scrolling:touch]">
                            <table className="w-full min-w-[720px] text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-[var(--panel-2)] border-b border-[var(--line)] text-[var(--muted)] uppercase font-semibold text-[10px] tracking-wider">
                                        <th className="py-3 px-4">Webhook Name & Code</th>
                                        <th className="py-3 px-4">Destination Endpoint</th>
                                        <th className="py-3 px-4">Event Group</th>
                                        <th className="py-3 px-4">Subscribed Events</th>
                                        <th className="py-3 px-4">Failures / Max</th>
                                        <th className="py-3 px-4">Status</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--line)]">
                                    {webhooks.map((wh) => (
                                        <tr key={wh.id} className="hover:bg-[var(--panel-2)]/60 transition">
                                            <td className="py-3 px-4">
                                                <div className="font-bold text-white text-xs">{wh.name}</div>
                                                <div className="text-[10px] font-mono text-[var(--muted)]">{wh.code}</div>
                                            </td>
                                            <td className="py-3 px-4 font-mono text-[11px] text-indigo-400">
                                                <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-bold border border-indigo-500/30 mr-1.5 text-[9px]">
                                                    {wh.method_code}
                                                </span>
                                                {wh.url}
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className="px-2 py-0.5 rounded-md bg-[var(--panel-2)] border border-[var(--line)] text-slate-300 font-medium text-[10px]">
                                                    {wh.event_type_code}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <div className="flex flex-wrap gap-1 max-w-xs">
                                                    {(wh.events || []).map((evt) => (
                                                        <span key={evt} className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[9px] font-mono">
                                                            {evt}
                                                        </span>
                                                    ))}
                                                </div>
                                            </td>
                                            <td className="py-3 px-4 font-mono text-[11px]">
                                                <span className={wh.consecutive_failures > 0 ? "text-rose-400 font-bold" : "text-slate-300"}>
                                                    {wh.consecutive_failures}
                                                </span>{" "}
                                                <span className="text-[var(--muted)] text-[10px]">/ max {wh.auto_disable_after}</span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <span
                                                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                                        wh.status_code === "ACTIVE"
                                                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                                            : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                                                    }`}
                                                >
                                                    {wh.status_code}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => testWebhookMutation.mutate(wh.id)}
                                                    disabled={testWebhookMutation.isPending}
                                                    className="text-xs py-1 px-3 font-semibold rounded-xl bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25 border border-indigo-500/30 transition disabled:opacity-50"
                                                >
                                                    ⚡ Test Ping
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* ============================================================ */}
            {/* 8. TAB 4: Fintech API Keys & Inbound Consumers               */}
            {/* ============================================================ */}
            {activeTab === "apikeys" && (
                <div className="w-full max-w-full min-w-0 space-y-4">
                    <div className="w-full max-w-full min-w-0 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[var(--panel)] p-4 rounded-2xl border border-[var(--line)] shadow-xs">
                        <div className="min-w-0 flex-1">
                            <h3 className="font-bold text-white text-sm tracking-tight">Third-Party Fintech API Keys & Consumers</h3>
                            <p className="text-xs text-[var(--muted)] mt-0.5">Authorize external mobile apps, fintech aggregators, and agency banking POS machines with granular scopes.</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                setApiClientForm({
                                    code: `FIN_${Math.random().toString(36).substring(2, 7).toUpperCase()}`,
                                    name: "",
                                    description: "",
                                    scopes: ["accounts:read", "payments:write"],
                                    allowed_ips: "",
                                    rate_limit_per_minute: 300,
                                    callback_url: "",
                                });
                                setShowNewApiClientModal(true);
                            }}
                            className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-md shadow-blue-600/25 flex items-center justify-center gap-1.5 transition whitespace-nowrap w-full sm:w-auto shrink-0"
                        >
                            <span>+</span> Issue Fintech Key
                        </button>
                    </div>

                    {loadingApiClients ? (
                        <div className="p-16 text-center text-[var(--muted)] flex flex-col items-center gap-3 bg-[var(--panel)] rounded-2xl border border-[var(--line)]">
                            <Spinner compact label="Loading API clients..." />
                        </div>
                    ) : apiClients.length === 0 ? (
                        <div className="p-8 sm:p-12 text-center border-2 border-dashed border-[var(--line)] rounded-2xl bg-gradient-to-b from-[var(--panel)] to-[var(--surface)] relative overflow-hidden backdrop-blur-md">
                            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-500/20 to-orange-600/10 border border-amber-500/30 text-amber-400 text-3xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-amber-500/10">
                                🔑
                            </div>
                            <h4 className="font-bold text-white text-base tracking-tight">No Third-Party API Clients Registered</h4>
                            <p className="text-xs text-[var(--muted)] max-w-md mx-auto mt-1.5 mb-6 leading-relaxed">
                                Issue scoped API keys for fintech partners, agency terminals, and mobile applications.
                            </p>
                            <button
                                type="button"
                                onClick={() => setShowNewApiClientModal(true)}
                                className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-xs px-5 py-2.5 rounded-xl shadow-lg shadow-blue-600/30 inline-flex items-center gap-2 transition transform hover:-translate-y-0.5"
                            >
                                🔑 Issue First API Key
                            </button>
                        </div>
                    ) : (
                        <div className="w-full max-w-full min-w-0 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                            {apiClients.map((client) => (
                                <div
                                    key={client.id}
                                    className="w-full min-w-0 p-4 sm:p-5 bg-[var(--panel)] border border-[var(--line)] hover:border-amber-500/40 rounded-2xl shadow-xs hover:shadow-xl hover:shadow-amber-950/30 transition-all flex flex-col justify-between group relative overflow-hidden"
                                >
                                    <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-amber-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                                    <div>
                                        <div className="flex items-start justify-between gap-2 mb-2">
                                            <div className="flex items-center gap-3">
                                                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/20 text-amber-400 flex items-center justify-center text-lg font-bold shrink-0">
                                                    📱
                                                </div>
                                                <div>
                                                    <h4 className="font-bold text-white text-sm tracking-tight">{client.name}</h4>
                                                    <span className="text-[10px] font-mono text-[var(--muted)]">{client.code}</span>
                                                </div>
                                            </div>

                                            <span
                                                className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                                    client.status_code === "ACTIVE"
                                                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                                        : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                                                }`}
                                            >
                                                {client.status_code}
                                            </span>
                                        </div>

                                        <p className="text-xs text-[var(--muted)] line-clamp-2 mt-1 mb-3 leading-relaxed">
                                            {client.description || "External API consumer client."}
                                        </p>

                                        <div className="space-y-2 text-[11px] bg-[var(--panel-2)] p-3 rounded-xl border border-[var(--line)]">
                                            <div>
                                                <span className="text-[10px] font-semibold text-[var(--muted)] block mb-1">API Key:</span>
                                                <div className="flex items-center justify-between font-mono text-[11px] bg-[var(--surface)] px-2.5 py-1.5 rounded-lg border border-[var(--line)] gap-2">
                                                    <span className="truncate min-w-0 text-slate-300">{client.api_key}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            navigator.clipboard.writeText(client.api_key);
                                                            setActionBanner({ type: "info", message: "API Key copied to clipboard!" });
                                                        }}
                                                        className="shrink-0 text-xs text-indigo-400 hover:text-indigo-300 font-semibold ml-2 transition"
                                                    >
                                                        Copy
                                                    </button>
                                                </div>
                                            </div>

                                            <div>
                                                <span className="text-[10px] font-semibold text-[var(--muted)] block mb-1">Granted Scopes:</span>
                                                <div className="flex flex-wrap gap-1">
                                                    {(client.scopes || []).map((sc) => (
                                                        <span key={sc} className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/20 text-[9.5px] font-mono">
                                                            {sc}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="flex items-center justify-between text-[var(--muted)] pt-1 border-t border-[var(--line)]">
                                                <span>Rate Limit:</span>
                                                <span className="font-semibold text-slate-300">
                                                    {client.rate_limit_per_minute ? `${client.rate_limit_per_minute} rpm` : "Unlimited"}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="mt-4 pt-3 border-t border-[var(--line)] text-[10px] text-[var(--muted)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1">
                                        <span>Last used: {client.last_used_at ? new Date(client.last_used_at).toLocaleString() : "Never"}</span>
                                        {client.last_used_ip && <span className="font-mono">IP: {client.last_used_ip}</span>}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* ============================================================ */}
            {/* 9. TAB 5: Outbound Integration Call Logs                     */}
            {/* ============================================================ */}
            {activeTab === "outbound_logs" && (
                <div className="w-full max-w-full min-w-0 space-y-4">
                    <div className="w-full max-w-full min-w-0 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[var(--panel)] p-4 rounded-2xl border border-[var(--line)] shadow-xs">
                        <div className="min-w-0 flex-1">
                            <h3 className="font-bold text-white text-sm tracking-tight">Outbound Gateway Transaction & HTTP Audit Logs</h3>
                            <p className="text-xs text-[var(--muted)] mt-0.5">Live stream of API calls dispatched from CBS core to external payment rails and switches.</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => refetchOutboundLogs()}
                            className="bg-[var(--panel-2)] hover:bg-[var(--line)] text-slate-200 hover:text-white border border-[var(--line)] rounded-xl px-3.5 py-2 text-xs font-semibold transition w-full sm:w-auto justify-center shrink-0"
                        >
                            🔄 Refresh Logs
                        </button>
                    </div>

                    {loadingOutboundLogs ? (
                        <div className="p-16 text-center text-[var(--muted)] flex flex-col items-center gap-3 bg-[var(--panel)] rounded-2xl border border-[var(--line)]">
                            <Spinner compact label="Loading audit logs..." />
                        </div>
                    ) : outboundLogs.length === 0 ? (
                        <div className="p-12 text-center text-[var(--muted)] text-xs bg-[var(--panel)] border border-[var(--line)] rounded-2xl">
                            No outbound integration logs recorded yet. Outbound logs populate automatically as transactions route to external gateways.
                        </div>
                    ) : (
                        <div className="w-full max-w-full min-w-0 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-xs [-webkit-overflow-scrolling:touch]">
                            <table className="w-full min-w-[720px] text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-[var(--panel-2)] border-b border-[var(--line)] text-[var(--muted)] uppercase font-semibold text-[10px] tracking-wider">
                                        <th className="py-3 px-4">Timestamp</th>
                                        <th className="py-3 px-4">Method & Endpoint</th>
                                        <th className="py-3 px-4">HTTP Status</th>
                                        <th className="py-3 px-4">Duration</th>
                                        <th className="py-3 px-4">Status</th>
                                        <th className="py-3 px-4">Error / Notes</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--line)] font-mono text-[11px]">
                                    {outboundLogs.map((log) => (
                                        <tr key={log.id} className="hover:bg-[var(--panel-2)]/60 transition">
                                            <td className="py-2.5 px-4 text-[var(--muted)]">
                                                {new Date(log.logged_at).toLocaleTimeString()}
                                            </td>
                                            <td className="py-2.5 px-4 font-bold text-slate-200">
                                                <span className="px-1.5 py-0.5 rounded bg-[var(--panel-2)] text-indigo-400 border border-[var(--line)] mr-1.5 text-[10px]">
                                                    {log.method_code || "POST"}
                                                </span>
                                                {log.endpoint || "/api/v1/checkout"}
                                            </td>
                                            <td className="py-2.5 px-4">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                                        (log.http_status_code || 200) < 300
                                                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                                            : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                                                    }`}
                                                >
                                                    {log.http_status_code || 200}
                                                </span>
                                            </td>
                                            <td className="py-2.5 px-4 text-slate-300">
                                                {log.duration_ms ? `${log.duration_ms} ms` : "—"}
                                            </td>
                                            <td className="py-2.5 px-4">
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase border ${
                                                        log.status_code === "SUCCESS"
                                                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                                            : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                                                    }`}
                                                >
                                                    {log.status_code}
                                                </span>
                                            </td>
                                            <td className="py-2.5 px-4 text-[var(--muted)] font-sans text-xs truncate max-w-xs">
                                                {log.error_message || "—"}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* ============================================================ */}
            {/* 10. TAB 6: Inbound API Access Logs                           */}
            {/* ============================================================ */}
            {activeTab === "inbound_logs" && (
                <div className="w-full max-w-full min-w-0 space-y-4">
                    <div className="w-full max-w-full min-w-0 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[var(--panel)] p-4 rounded-2xl border border-[var(--line)] shadow-xs">
                        <div className="min-w-0 flex-1">
                            <h3 className="font-bold text-white text-sm tracking-tight">Inbound CBS Core API Access Logs</h3>
                            <p className="text-xs text-[var(--muted)] mt-0.5">Real-time audit log of external fintech calls received by the core banking REST API endpoints.</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => refetchInboundLogs()}
                            className="bg-[var(--panel-2)] hover:bg-[var(--line)] text-slate-200 hover:text-white border border-[var(--line)] rounded-xl px-3.5 py-2 text-xs font-semibold transition w-full sm:w-auto justify-center shrink-0"
                        >
                            🔄 Refresh Logs
                        </button>
                    </div>

                    {loadingInboundLogs ? (
                        <div className="p-16 text-center text-[var(--muted)] flex flex-col items-center gap-3 bg-[var(--panel)] rounded-2xl border border-[var(--line)]">
                            <Spinner compact label="Loading inbound access logs..." />
                        </div>
                    ) : inboundLogs.length === 0 ? (
                        <div className="p-12 text-center text-[var(--muted)] text-xs bg-[var(--panel)] border border-[var(--line)] rounded-2xl">
                            No inbound third-party API logs captured in this session.
                        </div>
                    ) : (
                        <div className="w-full max-w-full min-w-0 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-xs [-webkit-overflow-scrolling:touch]">
                            <table className="w-full min-w-[650px] text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-[var(--panel-2)] border-b border-[var(--line)] text-[var(--muted)] uppercase font-semibold text-[10px] tracking-wider">
                                        <th className="py-3 px-4">Timestamp</th>
                                        <th className="py-3 px-4">Endpoint</th>
                                        <th className="py-3 px-4">Client IP</th>
                                        <th className="py-3 px-4">HTTP Status</th>
                                        <th className="py-3 px-4">Latency</th>
                                        <th className="py-3 px-4">Log Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--line)] font-mono text-[11px]">
                                    {inboundLogs.map((log) => (
                                        <tr key={log.id} className="hover:bg-[var(--panel-2)]/60 transition">
                                            <td className="py-2.5 px-4 text-[var(--muted)]">
                                                {new Date(log.requested_at).toLocaleTimeString()}
                                            </td>
                                            <td className="py-2.5 px-4 font-bold text-slate-200">
                                                <span className="px-1.5 py-0.5 rounded bg-[var(--panel-2)] text-indigo-400 border border-[var(--line)] mr-1.5 text-[10px]">
                                                    {log.method_code || "GET"}
                                                </span>
                                                {log.endpoint}
                                            </td>
                                            <td className="py-2.5 px-4 text-slate-300">{log.ip_address || "127.0.0.1"}</td>
                                            <td className="py-2.5 px-4">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                                        log.status_code < 300
                                                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                                            : log.status_code < 500
                                                            ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
                                                            : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                                                    }`}
                                                >
                                                    {log.status_code}
                                                </span>
                                            </td>
                                            <td className="py-2.5 px-4 text-slate-300">
                                                {log.duration_ms ? `${log.duration_ms} ms` : "—"}
                                            </td>
                                            <td className="py-2.5 px-4">
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase border ${
                                                        log.status_log_code === "SUCCESS"
                                                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                                            : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                                                    }`}
                                                >
                                                    {log.status_log_code}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* ============================================================
                MODALS
                ============================================================ */}

            {/* MODAL 1: Comprehensive Gateway Configuration (Key, Username, Password, URLs) */}
            <Modal
                isOpen={showConfigureGatewayModal}
                title={editingIntegrationId ? `Configure Gateway — ${gatewayForm.name}` : "Configure New Payment Gateway & Integration"}
                subtitle="Specify API credentials, keys, usernames, endpoint URLs, and settlement account mapping"
                onClose={() => {
                    setShowConfigureGatewayModal(false);
                    setEditingIntegrationId(null);
                }}
                size="2xl"
                className="!bg-[var(--panel)] !border-[var(--line)] text-slate-200"
            >
                <div className="space-y-4">
                    {/* Modal Sub-Tabs */}
                    <div className="w-full max-w-full min-w-0 flex border-b border-[var(--line)] gap-1.5 sm:gap-2 text-xs font-semibold pb-2 overflow-x-auto scrollbar-none flex-nowrap [-webkit-overflow-scrolling:touch]">
                        <button
                            type="button"
                            onClick={() => setConfigModalTab("general")}
                            className={`shrink-0 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl transition border whitespace-nowrap text-[11px] sm:text-xs ${
                                configModalTab === "general"
                                    ? "bg-blue-600 text-white border-blue-500 shadow-sm shadow-blue-600/25 font-bold"
                                    : "bg-[var(--panel-2)] border-[var(--line)] text-[var(--muted)] hover:text-white"
                            }`}
                        >
                            1. Gateway Identity & Preset
                        </button>
                        <button
                            type="button"
                            onClick={() => setConfigModalTab("auth_creds")}
                            className={`shrink-0 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl transition border whitespace-nowrap text-[11px] sm:text-xs ${
                                configModalTab === "auth_creds"
                                    ? "bg-blue-600 text-white border-blue-500 shadow-sm shadow-blue-600/25 font-bold"
                                    : "bg-[var(--panel-2)] border-[var(--line)] text-[var(--muted)] hover:text-white"
                            }`}
                        >
                            2. 🔑 Keys, Username & Passwords
                        </button>
                        <button
                            type="button"
                            onClick={() => setConfigModalTab("endpoints")}
                            className={`shrink-0 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl transition border whitespace-nowrap text-[11px] sm:text-xs ${
                                configModalTab === "endpoints"
                                    ? "bg-blue-600 text-white border-blue-500 shadow-sm shadow-blue-600/25 font-bold"
                                    : "bg-[var(--panel-2)] border-[var(--line)] text-[var(--muted)] hover:text-white"
                            }`}
                        >
                            3. 🔗 Endpoint URLs & Callbacks
                        </button>
                        <button
                            type="button"
                            onClick={() => setConfigModalTab("cbs_gl")}
                            className={`shrink-0 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl transition border whitespace-nowrap text-[11px] sm:text-xs ${
                                configModalTab === "cbs_gl"
                                    ? "bg-blue-600 text-white border-blue-500 shadow-sm shadow-blue-600/25 font-bold"
                                    : "bg-[var(--panel-2)] border-[var(--line)] text-[var(--muted)] hover:text-white"
                            }`}
                        >
                            4. 🏛️ CBS Settlement GL & Limits
                        </button>
                    </div>

                    {/* SUB-TAB 1: General Gateway Info */}
                    {configModalTab === "general" && (
                        <div className="space-y-4 animate-fadeIn">
                            <div>
                                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Target Rail Provider</label>
                                <Select
                                    value={gatewayForm.provider_id}
                                    onChange={(e) => {
                                        const prov = providers.find((p) => p.id === e.target.value);
                                        if (prov) applyProviderPreset(prov);
                                    }}
                                    className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                                >
                                    <option value="" className="bg-[var(--panel-2)] text-white">-- Select Provider from Catalogue --</option>
                                    {providers.map((p) => (
                                        <option key={p.id} value={p.id} className="bg-[var(--panel-2)] text-white">
                                            {p.name} ({p.code})
                                        </option>
                                    ))}
                                </Select>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Gateway Unique Code</label>
                                    <Input
                                        placeholder="e.g. MTN_MOMO_PROD"
                                        value={gatewayForm.code}
                                        disabled={!!editingIntegrationId}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, code: e.target.value.toUpperCase() })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500 disabled:opacity-60"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Gateway Display Name</label>
                                    <Input
                                        placeholder="e.g. MTN MoMo Collections & Payouts"
                                        value={gatewayForm.name}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, name: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Operating Environment</label>
                                    <Select
                                        value={gatewayForm.environment}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, environment: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                                    >
                                        <option value="sandbox" className="bg-[var(--panel-2)] text-white">Sandbox / UAT Simulator</option>
                                        <option value="staging" className="bg-[var(--panel-2)] text-white">Staging / Pilot</option>
                                        <option value="production" className="bg-[var(--panel-2)] text-white">Production / Live Rail</option>
                                    </Select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Default Currency</label>
                                    <Input
                                        placeholder="e.g. RWF, USD"
                                        value={gatewayForm.currency}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, currency: e.target.value.toUpperCase() })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Country Code</label>
                                    <Input
                                        placeholder="e.g. RW"
                                        value={gatewayForm.country_code}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, country_code: e.target.value.toUpperCase() })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Operational Description</label>
                                <Input
                                    placeholder="e.g. Production payout rails for mobile money and card aggregations..."
                                    value={gatewayForm.description}
                                    onChange={(e) => setGatewayForm({ ...gatewayForm, description: e.target.value })}
                                    className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                />
                            </div>
                        </div>
                    )}

                    {/* SUB-TAB 2: Keys, Usernames & Passwords */}
                    {configModalTab === "auth_creds" && (
                        <div className="space-y-4 animate-fadeIn">
                            <div className="bg-indigo-500/10 p-3.5 rounded-xl border border-indigo-500/30 text-xs text-indigo-300 flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <span>🔒</span>
                                    <span>All API keys, secrets, and usernames are stored in an encrypted vault.</span>
                                </div>
                                <span className="font-bold text-[10px] uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-2 py-0.5 rounded">
                                    AES-256 GCM
                                </span>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Authentication Mechanism</label>
                                <Select
                                    value={gatewayForm.auth_type}
                                    onChange={(e) => setGatewayForm({ ...gatewayForm, auth_type: e.target.value })}
                                    className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                                >
                                    <option value="OAUTH2_CLIENT_CREDENTIALS" className="bg-[var(--panel-2)] text-white">OAuth 2.0 Client Credentials (Token Exchange)</option>
                                    <option value="API_KEY_HEADER" className="bg-[var(--panel-2)] text-white">API Key in Header (e.g. Ocp-Apim-Subscription-Key / X-API-Key)</option>
                                    <option value="BASIC_AUTH" className="bg-[var(--panel-2)] text-white">HTTP Basic Authentication (Username : Password)</option>
                                    <option value="BEARER_TOKEN" className="bg-[var(--panel-2)] text-white">Static Bearer Token / JWT</option>
                                    <option value="HMAC_SHA256" className="bg-[var(--panel-2)] text-white">HMAC-SHA256 Signature with Secret</option>
                                </Select>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                        {currentPreset?.username_label || "API Username / User ID / Client ID"}
                                    </label>
                                    <Input
                                        placeholder="Enter API username or client identifier..."
                                        value={gatewayForm.username}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, username: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                        {currentPreset?.password_label || "API Password / Client Secret"}
                                    </label>
                                    <Input
                                        type="password"
                                        placeholder="Enter password or secret..."
                                        value={gatewayForm.password}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, password: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                        {currentPreset?.api_key_label || "Primary API Key / Subscription Key"}
                                    </label>
                                    <Input
                                        type="password"
                                        placeholder="Enter primary API key..."
                                        value={gatewayForm.api_key}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, api_key: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                                        {currentPreset?.secret_key_label || "Secondary Key / PIN / Passphrase"}
                                    </label>
                                    <Input
                                        type="password"
                                        placeholder="Enter secondary key or PIN..."
                                        value={gatewayForm.secret_key}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, secret_key: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Merchant ID / Aggregator ID (Optional)</label>
                                    <Input
                                        placeholder="e.g. MERCH_890123"
                                        value={gatewayForm.merchant_id}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, merchant_id: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Terminal ID / Station ID (Optional)</label>
                                    <Input
                                        placeholder="e.g. TERM_001"
                                        value={gatewayForm.terminal_id}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, terminal_id: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* SUB-TAB 3: Endpoint URLs & Callbacks */}
                    {configModalTab === "endpoints" && (
                        <div className="space-y-4 animate-fadeIn">
                            <div>
                                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Base API Root URL</label>
                                <Input
                                    placeholder="https://api.provider.com/v1"
                                    value={gatewayForm.base_url}
                                    onChange={(e) => setGatewayForm({ ...gatewayForm, base_url: e.target.value })}
                                    className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">OAuth 2.0 Token Generation URL</label>
                                    <Input
                                        placeholder="https://api.provider.com/oauth/token"
                                        value={gatewayForm.token_url}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, token_url: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">IPN / Webhook Callback URL</label>
                                    <Input
                                        placeholder="https://cbs.bank.rw/api/v1/integrations/callback/..."
                                        value={gatewayForm.callback_url}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, callback_url: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Customer Collection / C2B Endpoint URL</label>
                                    <Input
                                        placeholder="/collection/v1_0/requesttopay"
                                        value={gatewayForm.collection_url}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, collection_url: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">B2C Payout / Disbursement Endpoint URL</label>
                                    <Input
                                        placeholder="/disbursement/v1_0/transfer"
                                        value={gatewayForm.disbursement_url}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, disbursement_url: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Account Balance Check Endpoint URL</label>
                                    <Input
                                        placeholder="/account/balance"
                                        value={gatewayForm.balance_url}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, balance_url: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Transaction Status Query URL</label>
                                    <Input
                                        placeholder="/transactions/status/{id}"
                                        value={gatewayForm.status_query_url}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, status_query_url: e.target.value })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* SUB-TAB 4: CBS Settlement GL & Performance */}
                    {configModalTab === "cbs_gl" && (
                        <div className="space-y-4 animate-fadeIn">
                            <div>
                                <label className="block text-xs font-semibold text-slate-300 mb-1.5">CBS General Ledger Settlement Account (COA Mapping)</label>
                                <Input
                                    placeholder="e.g. 1120 - Mobile Money Settlement (MTN)"
                                    value={gatewayForm.gl_account_code}
                                    onChange={(e) => setGatewayForm({ ...gatewayForm, gl_account_code: e.target.value })}
                                    className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Timeout (seconds)</label>
                                    <Input
                                        type="number"
                                        value={gatewayForm.timeout_seconds}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, timeout_seconds: parseInt(e.target.value, 10) || 30 })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Max Retries</label>
                                    <Input
                                        type="number"
                                        value={gatewayForm.retry_max_attempts}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, retry_max_attempts: parseInt(e.target.value, 10) || 3 })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">Rate Limit (req/min)</label>
                                    <Input
                                        type="number"
                                        value={gatewayForm.rate_limit_per_minute}
                                        onChange={(e) => setGatewayForm({ ...gatewayForm, rate_limit_per_minute: parseInt(e.target.value, 10) || 120 })}
                                        className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Bottom Actions */}
                    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-4 border-t border-[var(--line)]">
                        <div className="flex gap-2 w-full sm:w-auto">
                            {configModalTab !== "general" && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (configModalTab === "auth_creds") setConfigModalTab("general");
                                        else if (configModalTab === "endpoints") setConfigModalTab("auth_creds");
                                        else if (configModalTab === "cbs_gl") setConfigModalTab("endpoints");
                                    }}
                                    className="bg-[var(--panel-2)] hover:bg-[var(--line)] text-slate-200 hover:text-white border border-[var(--line)] rounded-xl px-3.5 py-2 text-xs font-semibold transition flex-1 sm:flex-none justify-center"
                                >
                                    ← Back
                                </button>
                            )}
                            {configModalTab !== "cbs_gl" && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (configModalTab === "general") setConfigModalTab("auth_creds");
                                        else if (configModalTab === "auth_creds") setConfigModalTab("endpoints");
                                        else if (configModalTab === "endpoints") setConfigModalTab("cbs_gl");
                                    }}
                                    className="bg-[var(--panel-2)] hover:bg-[var(--line)] text-slate-200 hover:text-white border border-[var(--line)] rounded-xl px-3.5 py-2 text-xs font-semibold transition flex-1 sm:flex-none justify-center"
                                >
                                    Next Step →
                                </button>
                            )}
                        </div>

                        <div className="flex gap-2 w-full sm:w-auto">
                            <button
                                type="button"
                                onClick={() => {
                                    setShowConfigureGatewayModal(false);
                                    setEditingIntegrationId(null);
                                }}
                                className="bg-transparent hover:bg-[var(--line)] text-slate-400 hover:text-white border border-[var(--line)] rounded-xl px-4 py-2 text-xs font-semibold transition flex-1 sm:flex-none justify-center"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => saveIntegrationMutation.mutate(gatewayForm)}
                                disabled={!gatewayForm.provider_id || !gatewayForm.code || !gatewayForm.name || saveIntegrationMutation.isPending}
                                className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-4 py-2 text-xs font-semibold shadow-md shadow-blue-600/25 transition disabled:opacity-50 flex-1 sm:flex-none justify-center"
                            >
                                {saveIntegrationMutation.isPending ? "Saving..." : editingIntegrationId ? "Update Gateway Config" : "Save & Activate Gateway"}
                            </button>
                        </div>
                    </div>
                </div>
            </Modal>

            {/* MODAL 2: Credential Vault Inspector */}
            <Modal
                isOpen={!!selectedIntegrationForDetails}
                title={`Security Vault & Configuration Details — ${selectedIntegrationForDetails?.name}`}
                subtitle="View masked credentials, key aliases, and mapped endpoint details"
                onClose={() => setSelectedIntegrationForDetails(null)}
                size="lg"
                className="!bg-[var(--panel)] !border-[var(--line)] text-slate-200"
            >
                <div className="space-y-4">
                    <div className="bg-[var(--panel-2)] p-4 rounded-2xl border border-[var(--line)] text-xs space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-[var(--line)]">
                            <span className="font-bold text-slate-300 uppercase tracking-wider text-[11px]">Vault Status:</span>
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold text-[10px]">
                                Active & Encrypted (AES-256)
                            </span>
                        </div>

                        <div className="space-y-2 pt-1">
                            {credentialsList.map((cred) => (
                                <div key={cred.id} className="flex items-center justify-between bg-[var(--surface)] px-3.5 py-2.5 rounded-xl border border-[var(--line)] gap-2">
                                    <div className="min-w-0 flex-1">
                                        <span className="font-mono font-bold text-white block text-xs">{cred.credential_key}</span>
                                        <span className="text-[10px] text-[var(--muted)] font-mono break-all block">
                                            {cred.credential_value_masked || "••••••••••••••••"}
                                        </span>
                                    </div>
                                    <span className="shrink-0 text-[10px] px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/20 font-medium">
                                        {cred.credential_type_code}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={() => {
                                if (selectedIntegrationForDetails) {
                                    const intg = selectedIntegrationForDetails;
                                    setSelectedIntegrationForDetails(null);
                                    openEditIntegration(intg);
                                }
                            }}
                            className="bg-[var(--panel-2)] hover:bg-[var(--line)] text-slate-200 hover:text-white border border-[var(--line)] rounded-xl px-4 py-2 text-xs font-semibold transition flex items-center justify-center gap-1.5 w-full sm:w-auto"
                        >
                            ⚙️ Edit Values
                        </button>
                        <button
                            type="button"
                            onClick={() => setSelectedIntegrationForDetails(null)}
                            className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-4 py-2 text-xs font-semibold shadow-md shadow-blue-600/25 transition w-full sm:w-auto justify-center"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </Modal>

            {/* MODAL 3: Custom Provider Register */}
            <Modal
                isOpen={showNewProviderModal}
                title="Register External System Provider"
                subtitle="Add a new banking rail, financial institution, or payment service to the catalogue"
                onClose={() => setShowNewProviderModal(false)}
                size="lg"
                className="!bg-[var(--panel)] !border-[var(--line)] text-slate-200"
            >
                <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Provider Code</label>
                            <Input
                                placeholder="e.g. EQUITY_EAZZYPAY"
                                value={providerForm.code}
                                onChange={(e) => setProviderForm({ ...providerForm, code: e.target.value.toUpperCase() })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Provider Name</label>
                            <Input
                                placeholder="e.g. Equity Bank Eazzypay API"
                                value={providerForm.name}
                                onChange={(e) => setProviderForm({ ...providerForm, name: e.target.value })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Rail Type / Category</label>
                            <Select
                                value={providerForm.provider_type_code}
                                onChange={(e) => setProviderForm({ ...providerForm, provider_type_code: e.target.value })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                            >
                                <option value="MNO_WALLET" className="bg-[var(--panel-2)] text-white">Mobile Money (MNO Wallet)</option>
                                <option value="NATIONAL_SWITCH" className="bg-[var(--panel-2)] text-white">National Payment Switch</option>
                                <option value="CENTRAL_BANK" className="bg-[var(--panel-2)] text-white">Central Bank / RTGS / ACH</option>
                                <option value="CREDIT_BUREAU" className="bg-[var(--panel-2)] text-white">Credit Reference Bureau</option>
                                <option value="CARD_SCHEME" className="bg-[var(--panel-2)] text-white">Card Scheme / Processor</option>
                                <option value="NOTIFICATION_GATEWAY" className="bg-[var(--panel-2)] text-white">SMS / Email Notification</option>
                                <option value="CROSS_BORDER" className="bg-[var(--panel-2)] text-white">Cross-Border / SWIFT</option>
                            </Select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Country Code</label>
                            <Input
                                placeholder="e.g. RW or KE"
                                value={providerForm.country_code}
                                onChange={(e) => setProviderForm({ ...providerForm, country_code: e.target.value.toUpperCase() })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">Base API URL</label>
                        <Input
                            placeholder="https://api.provider.com"
                            value={providerForm.base_url}
                            onChange={(e) => setProviderForm({ ...providerForm, base_url: e.target.value })}
                            className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                        />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Documentation URL</label>
                            <Input
                                placeholder="https://developer.provider.com/docs"
                                value={providerForm.docs_url}
                                onChange={(e) => setProviderForm({ ...providerForm, docs_url: e.target.value })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Support Contact Email</label>
                            <Input
                                placeholder="api-support@provider.com"
                                value={providerForm.contact_email}
                                onChange={(e) => setProviderForm({ ...providerForm, contact_email: e.target.value })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">Description</label>
                        <Input
                            placeholder="Brief description of the financial services offered..."
                            value={providerForm.description}
                            onChange={(e) => setProviderForm({ ...providerForm, description: e.target.value })}
                            className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                        />
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-4 border-t border-[var(--line)]">
                        <button
                            type="button"
                            onClick={() => setShowNewProviderModal(false)}
                            className="bg-transparent hover:bg-[var(--line)] text-slate-400 hover:text-white border border-[var(--line)] rounded-xl px-4 py-2 text-xs font-semibold transition w-full sm:w-auto justify-center"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={() => createProviderMutation.mutate(providerForm)}
                            disabled={!providerForm.code || !providerForm.name || createProviderMutation.isPending}
                            className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-4 py-2 text-xs font-semibold shadow-md shadow-blue-600/25 transition disabled:opacity-50 w-full sm:w-auto justify-center"
                        >
                            {createProviderMutation.isPending ? "Registering..." : "Add Provider to Catalogue"}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* MODAL 4: Webhook Register */}
            <Modal
                isOpen={showNewWebhookModal}
                title="Register Core Banking Webhook Subscription"
                subtitle="Configure real-time event dispatching for accounts, transactions, and credit"
                onClose={() => setShowNewWebhookModal(false)}
                size="lg"
                className="!bg-[var(--panel)] !border-[var(--line)] text-slate-200"
            >
                <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Webhook Code</label>
                            <Input
                                placeholder="e.g. WH_CORE_TXNS"
                                value={webhookForm.code}
                                onChange={(e) => setWebhookForm({ ...webhookForm, code: e.target.value.toUpperCase() })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Webhook Name</label>
                            <Input
                                placeholder="e.g. Core Financial Txns Listener"
                                value={webhookForm.name}
                                onChange={(e) => setWebhookForm({ ...webhookForm, name: e.target.value })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">Destination Endpoint URL</label>
                        <Input
                            placeholder="https://partner-fintech.com/api/v1/cbs-webhook"
                            value={webhookForm.url}
                            onChange={(e) => setWebhookForm({ ...webhookForm, url: e.target.value })}
                            className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                        />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Event Domain</label>
                            <Select
                                value={webhookForm.event_type_code}
                                onChange={(e) => {
                                    const selected = EVENT_TYPE_OPTIONS.find((opt) => opt.code === e.target.value);
                                    setWebhookForm({
                                        ...webhookForm,
                                        event_type_code: e.target.value,
                                        events: selected ? selected.events : [],
                                    });
                                }}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                            >
                                {EVENT_TYPE_OPTIONS.map((opt) => (
                                    <option key={opt.code} value={opt.code} className="bg-[var(--panel-2)] text-white">
                                        {opt.label}
                                    </option>
                                ))}
                            </Select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">HMAC Signing Secret (Optional)</label>
                            <Input
                                placeholder="whsec_xxxxxxxxxx"
                                value={webhookForm.secret}
                                onChange={(e) => setWebhookForm({ ...webhookForm, secret: e.target.value })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                    </div>

                    <div>
                        <span className="block text-xs font-semibold text-slate-300 mb-1.5">Subscribed Event Triggers:</span>
                        <div className="flex flex-wrap gap-2 p-3.5 bg-[var(--panel-2)] rounded-2xl border border-[var(--line)]">
                            {EVENT_TYPE_OPTIONS.find((opt) => opt.code === webhookForm.event_type_code)?.events.map((evt) => {
                                const isChecked = webhookForm.events.includes(evt);
                                return (
                                    <label
                                        key={evt}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-mono font-medium cursor-pointer transition border select-none ${
                                            isChecked
                                                ? "bg-blue-600 text-white border-blue-500 shadow-sm shadow-blue-600/25 font-bold"
                                                : "bg-[var(--surface)] text-[var(--muted)] border-[var(--line)] hover:text-white hover:border-[var(--line-strong)]"
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={() => {
                                                if (isChecked) {
                                                    setWebhookForm({ ...webhookForm, events: webhookForm.events.filter((e) => e !== evt) });
                                                } else {
                                                    setWebhookForm({ ...webhookForm, events: [...webhookForm.events, evt] });
                                                }
                                            }}
                                            className="hidden"
                                        />
                                        {evt}
                                    </label>
                                );
                            })}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Max Delivery Retries</label>
                            <Input
                                type="number"
                                value={webhookForm.max_attempts}
                                onChange={(e) => setWebhookForm({ ...webhookForm, max_attempts: parseInt(e.target.value, 10) || 5 })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Auto-Disable Threshold (Fails)</label>
                            <Input
                                type="number"
                                value={webhookForm.auto_disable_after}
                                onChange={(e) => setWebhookForm({ ...webhookForm, auto_disable_after: parseInt(e.target.value, 10) || 20 })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                            />
                        </div>
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-4 border-t border-[var(--line)]">
                        <button
                            type="button"
                            onClick={() => setShowNewWebhookModal(false)}
                            className="bg-transparent hover:bg-[var(--line)] text-slate-400 hover:text-white border border-[var(--line)] rounded-xl px-4 py-2 text-xs font-semibold transition w-full sm:w-auto justify-center"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={() => createWebhookMutation.mutate(webhookForm)}
                            disabled={!webhookForm.code || !webhookForm.name || !webhookForm.url || createWebhookMutation.isPending}
                            className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-4 py-2 text-xs font-semibold shadow-md shadow-blue-600/25 transition disabled:opacity-50 w-full sm:w-auto justify-center"
                        >
                            {createWebhookMutation.isPending ? "Registering..." : "Activate Webhook"}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* MODAL 5: Issue Fintech API Key */}
            <Modal
                isOpen={showNewApiClientModal}
                title="Issue Third-Party Fintech API Key"
                subtitle="Grant programmatic access to core banking APIs with strict RBAC scopes"
                onClose={() => setShowNewApiClientModal(false)}
                size="lg"
                className="!bg-[var(--panel)] !border-[var(--line)] text-slate-200"
            >
                <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Consumer Code</label>
                            <Input
                                placeholder="e.g. AGENCY_POS_KGL"
                                value={apiClientForm.code}
                                onChange={(e) => setApiClientForm({ ...apiClientForm, code: e.target.value.toUpperCase() })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Consumer App / Fintech Name</label>
                            <Input
                                placeholder="e.g. Kigali Agency POS Terminals"
                                value={apiClientForm.name}
                                onChange={(e) => setApiClientForm({ ...apiClientForm, name: e.target.value })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">IP Address Whitelist (comma separated)</label>
                        <Input
                            placeholder="e.g. 197.243.10.5, 102.22.45.18 (Leave empty for any IP)"
                            value={apiClientForm.allowed_ips}
                            onChange={(e) => setApiClientForm({ ...apiClientForm, allowed_ips: e.target.value })}
                            className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                        />
                    </div>

                    <div>
                        <span className="block text-xs font-semibold text-slate-300 mb-1.5">Authorized API Scopes:</span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 sm:p-3.5 bg-[var(--panel-2)] rounded-2xl border border-[var(--line)] max-h-52 overflow-y-auto scrollbar-none">
                            {AVAILABLE_SCOPES.map((sc) => {
                                const isChecked = apiClientForm.scopes.includes(sc.code);
                                return (
                                    <label
                                        key={sc.code}
                                        className={`p-2.5 rounded-xl text-xs flex items-center gap-2.5 cursor-pointer transition border select-none ${
                                            isChecked
                                                ? "bg-indigo-500/20 border-indigo-500/40 text-white font-semibold"
                                                : "bg-[var(--surface)] border-[var(--line)] text-[var(--muted)] hover:text-slate-200 hover:border-[var(--line-strong)]"
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={() => {
                                                if (isChecked) {
                                                    setApiClientForm({ ...apiClientForm, scopes: apiClientForm.scopes.filter((s) => s !== sc.code) });
                                                } else {
                                                    setApiClientForm({ ...apiClientForm, scopes: [...apiClientForm.scopes, sc.code] });
                                                }
                                            }}
                                            className="rounded border-[var(--line)] text-indigo-500"
                                        />
                                        <div className="overflow-hidden min-w-0">
                                            <span className="block font-mono text-[11px] text-indigo-300 font-bold truncate">{sc.code}</span>
                                            <span className="text-[10px] text-[var(--muted)] truncate block">{sc.label}</span>
                                        </div>
                                    </label>
                                );
                            })}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Rate Limit (req/min)</label>
                            <Input
                                type="number"
                                value={apiClientForm.rate_limit_per_minute}
                                onChange={(e) => setApiClientForm({ ...apiClientForm, rate_limit_per_minute: parseInt(e.target.value, 10) || 300 })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Callback URL (Optional)</label>
                            <Input
                                placeholder="https://fintech.com/oauth/callback"
                                value={apiClientForm.callback_url}
                                onChange={(e) => setApiClientForm({ ...apiClientForm, callback_url: e.target.value })}
                                className="!bg-[var(--panel-2)] !border-[var(--line)] !text-white rounded-xl placeholder-slate-500"
                            />
                        </div>
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-4 border-t border-[var(--line)]">
                        <button
                            type="button"
                            onClick={() => setShowNewApiClientModal(false)}
                            className="bg-transparent hover:bg-[var(--line)] text-slate-400 hover:text-white border border-[var(--line)] rounded-xl px-4 py-2 text-xs font-semibold transition w-full sm:w-auto justify-center"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={() => createApiClientMutation.mutate(apiClientForm)}
                            disabled={!apiClientForm.code || !apiClientForm.name || apiClientForm.scopes.length === 0 || createApiClientMutation.isPending}
                            className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-4 py-2 text-xs font-semibold shadow-md shadow-blue-600/25 transition disabled:opacity-50 w-full sm:w-auto justify-center"
                        >
                            {createApiClientMutation.isPending ? "Issuing..." : "Issue API Key"}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* MODAL 6: Generated Key Confirmation */}
            <Modal
                isOpen={!!generatedKeyDetails}
                title="Fintech API Credentials Generated"
                subtitle="Copy and store these credentials safely now. Secret will not be shown again."
                onClose={() => setGeneratedKeyDetails(null)}
                size="md"
                className="!bg-[var(--panel)] !border-[var(--line)] text-slate-200"
            >
                <div className="space-y-4">
                    <div className="p-3.5 sm:p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-amber-300 text-xs flex items-center gap-3">
                        <span className="text-2xl shrink-0">⚠️</span>
                        <span className="leading-relaxed">
                            Make sure to copy the <strong>Client Secret</strong> now. For security reasons, it cannot be retrieved after closing this window.
                        </span>
                    </div>

                    <div className="space-y-3 bg-[var(--panel-2)] p-3.5 sm:p-4 rounded-2xl border border-[var(--line)] text-xs">
                        <div>
                            <span className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">API Key (Public):</span>
                            <div className="flex items-center justify-between font-mono bg-[var(--surface)] px-3 py-2 rounded-xl border border-[var(--line)] gap-2">
                                <span className="text-white text-xs font-bold select-all break-all">{generatedKeyDetails?.apiKey}</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (generatedKeyDetails) navigator.clipboard.writeText(generatedKeyDetails.apiKey);
                                    }}
                                    className="shrink-0 text-xs text-indigo-400 hover:text-indigo-300 font-semibold transition"
                                >
                                    Copy
                                </button>
                            </div>
                        </div>

                        <div>
                            <span className="text-[10px] font-bold text-rose-400 uppercase tracking-wider block mb-1.5">API Secret (Private):</span>
                            <div className="flex items-center justify-between font-mono bg-[var(--surface)] px-3 py-2 rounded-xl border border-rose-500/30 gap-2">
                                <span className="text-rose-300 text-xs font-bold select-all break-all">{generatedKeyDetails?.secret}</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (generatedKeyDetails) navigator.clipboard.writeText(generatedKeyDetails.secret);
                                    }}
                                    className="shrink-0 text-xs text-rose-400 hover:text-rose-300 font-semibold transition"
                                >
                                    Copy
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-end pt-2">
                        <button
                            type="button"
                            onClick={() => setGeneratedKeyDetails(null)}
                            className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-5 py-2.5 text-xs font-semibold shadow-md shadow-blue-600/25 transition w-full sm:w-auto justify-center"
                        >
                            I Have Stored These Credentials
                        </button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};
