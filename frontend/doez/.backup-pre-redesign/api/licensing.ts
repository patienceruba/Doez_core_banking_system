import { api } from "./client";

export interface LicenseQuotaUsage {
    branches_count: number;
    max_branches?: number | null;
    branches_unlimited: boolean;

    users_count: number;
    max_users?: number | null;
    users_unlimited: boolean;

    accounts_count: number;
    max_accounts?: number | null;
    accounts_unlimited: boolean;

    clients_count: number;
    max_clients?: number | null;
    clients_unlimited: boolean;
}

export interface LicenseStatusResponse {
    is_licensed: boolean;
    status_code: "ACTIVE" | "GRACE_PERIOD" | "EXPIRED" | "INVALID" | "UNLICENSED" | "REVOKED" | "SUPERSEDED" | string;
    status_label: string;
    license_type: "TRIAL" | "STANDARD" | "ENTERPRISE" | "PERPETUAL" | "EVALUATION" | string;
    tier: string;
    environment: "PRODUCTION" | "UAT" | "PILOT" | "DEVELOPMENT" | string;
    serial_number?: string | null;
    license_key?: string | null;
    issued_to?: string | null;
    issuer?: string | null;
    valid_from?: string | null;
    valid_until?: string | null;
    is_perpetual: boolean;
    days_remaining?: number | null;
    in_grace_period: boolean;
    grace_days_remaining?: number | null;
    signature_valid: boolean;
    hardware_fingerprint_match: boolean;
    current_node_fingerprint: string;
    enabled_modules: string[];
    quota_usage: LicenseQuotaUsage;
    activated_at?: string | null;
}

/**
 * Core Banking System Licensing Client (Port 8000)
 * Operations: Check license health, validate incoming certificates, and activate on-premise tokens.
 */
export const LicensingAPI = {
    getStatus: async (institutionId: string): Promise<LicenseStatusResponse> => {
        const res = await api.get<LicenseStatusResponse>("/licensing/status", {
            params: { institution_id: institutionId },
        });
        return res.data;
    },

    getFingerprint: async (): Promise<{ hardware_fingerprint: string; algorithm: string }> => {
        const res = await api.get<{ hardware_fingerprint: string; algorithm: string }>("/licensing/fingerprint");
        return res.data;
    },

    validateToken: async (licenseToken: string): Promise<any> => {
        const res = await api.post("/licensing/validate", { license_token: licenseToken });
        return res.data;
    },

    activateLicense: async (payload: { institution_id: string; license_token: string }): Promise<any> => {
        const res = await api.post("/licensing/activate", payload);
        return res.data;
    },
};

// =============================================================================
// Sovereign License Generation Authority Engine Client (Port 8005)
// =============================================================================

export interface EngineHealthResponse {
    service: string;
    status: string;
    port: number;
    security_boundary: string;
    signing_algorithm: string;
    authority_ready: boolean;
    timestamp: string;
    cbs_core_port: number;
    version: string;
}

export interface LicensePresetItem {
    id: string;
    name: string;
    license_type: string;
    tier: string;
    environment: string;
    valid_until?: string | null;
    is_perpetual: boolean;
    grace_period_days: number;
    max_branches?: number | null;
    max_users?: number | null;
    max_accounts?: number | null;
    max_clients?: number | null;
    description: string;
}

export interface LicensePresetsResponse {
    presets: LicensePresetItem[];
}

export interface LicenseGenerateRequest {
    institution_id?: string;
    institution_name: string;
    license_key?: string;
    serial_number?: string;
    license_type: "ENTERPRISE" | "STANDARD" | "TRIAL" | "PERPETUAL" | "EVALUATION" | string;
    tier: "TIER_1" | "TIER_2" | "TIER_3" | "TIER_4" | string;
    environment: "PRODUCTION" | "UAT" | "PILOT" | "DEVELOPMENT" | string;
    valid_from?: string;
    valid_until?: string | null;
    grace_period_days?: number;
    max_branches?: number | null;
    max_users?: number | null;
    max_accounts?: number | null;
    max_clients?: number | null;
    enabled_modules?: string[];
    hardware_fingerprint?: string | null;
}

export interface LicenseGenerateResponse {
    license_key: string;
    serial_number: string;
    license_token: string;
    payload: Record<string, any>;
    signature: string;
}

export interface LicenseVerifyRequest {
    license_token: string;
}

export interface LicenseVerifyResponse {
    valid: boolean;
    is_expired: boolean;
    days_remaining?: number | null;
    signature: string;
    payload: Record<string, any>;
    algorithm: string;
}

const DEFAULT_ENGINE_URL = "/license-authority";
const DEFAULT_AUTHORITY_KEY = "DOEZ-LIC-AUTHORITY-MASTER-2026";

export const LicenseAuthorityStorage = {
    getEngineUrl: (): string => {
        return localStorage.getItem("doez_lic_engine_url") || DEFAULT_ENGINE_URL;
    },
    setEngineUrl: (url: string) => {
        localStorage.setItem("doez_lic_engine_url", url);
    },
    getAuthorityKey: (): string => {
        return localStorage.getItem("doez_lic_authority_key") || DEFAULT_AUTHORITY_KEY;
    },
    setAuthorityKey: (key: string) => {
        localStorage.setItem("doez_lic_authority_key", key);
    },
    resetDefaults: () => {
        localStorage.removeItem("doez_lic_engine_url");
        localStorage.removeItem("doez_lic_authority_key");
    },
};

/**
 * Helper to execute requests against Sovereign Authority Engine on Port 8005
 * Works through the Vite reverse proxy (/license-authority) or direct URL (e.g. http://localhost:8005).
 */
async function authorityFetch<T>(
    endpoint: string,
    options: RequestInit = {},
    customEngineUrl?: string,
    customKey?: string
): Promise<T> {
    const rawBase = customEngineUrl || LicenseAuthorityStorage.getEngineUrl();
    const cleanBase = rawBase.endsWith("/") ? rawBase.slice(0, -1) : rawBase;
    const url = `${cleanBase}/api/v1/license${endpoint}`;

    const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-License-Authority-Key": customKey || LicenseAuthorityStorage.getAuthorityKey(),
        ...((options.headers as Record<string, string>) || {}),
    };

    let res: Response;
    try {
        res = await fetch(url, {
            ...options,
            headers,
        });
    } catch (err: any) {
        // If reverse proxy failed, attempt fallback directly to localhost:8005
        if (cleanBase === "/license-authority") {
            try {
                const fallbackUrl = `http://localhost:8005/api/v1/license${endpoint}`;
                res = await fetch(fallbackUrl, { ...options, headers });
            } catch (fallbackErr: any) {
                throw new Error(`Cannot connect to License Authority Engine (Port 8005): ${err.message}`);
            }
        } else {
            throw new Error(`Cannot connect to License Authority Engine: ${err.message}`);
        }
    }

    if (!res.ok) {
        let errorMsg = `Authority Engine returned status ${res.status}`;
        try {
            const errJson = await res.json();
            if (errJson.detail) {
                errorMsg = typeof errJson.detail === "string" ? errJson.detail : JSON.stringify(errJson.detail);
            }
        } catch {
            // keep status msg
        }
        throw new Error(errorMsg);
    }

    return (await res.json()) as T;
}

export const LicenseAuthorityAPI = {
    getHealth: async (customUrl?: string, customKey?: string): Promise<EngineHealthResponse> => {
        return authorityFetch<EngineHealthResponse>("/health", { method: "GET" }, customUrl, customKey);
    },

    getPresets: async (customUrl?: string, customKey?: string): Promise<LicensePresetItem[]> => {
        const data = await authorityFetch<LicensePresetsResponse>("/presets", { method: "GET" }, customUrl, customKey);
        return data.presets || [];
    },

    getFingerprint: async (customUrl?: string, customKey?: string): Promise<{ hardware_fingerprint: string; algorithm: string }> => {
        return authorityFetch<{ hardware_fingerprint: string; algorithm: string }>("/fingerprint", { method: "GET" }, customUrl, customKey);
    },

    generateLicense: async (
        payload: LicenseGenerateRequest,
        customKey?: string,
        customUrl?: string
    ): Promise<LicenseGenerateResponse> => {
        return authorityFetch<LicenseGenerateResponse>(
            "/generate",
            {
                method: "POST",
                body: JSON.stringify(payload),
            },
            customUrl,
            customKey
        );
    },

    verifyLicense: async (
        token: string,
        customKey?: string,
        customUrl?: string
    ): Promise<LicenseVerifyResponse> => {
        return authorityFetch<LicenseVerifyResponse>(
            "/verify",
            {
                method: "POST",
                body: JSON.stringify({ license_token: token }),
            },
            customUrl,
            customKey
        );
    },
};
