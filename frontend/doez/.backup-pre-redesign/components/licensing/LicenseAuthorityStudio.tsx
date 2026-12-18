import React, { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
    LicenseAuthorityAPI,
    LicenseAuthorityStorage,
    type LicenseGenerateRequest,
    type LicenseGenerateResponse,
    type LicensePresetItem,
    type EngineHealthResponse,
} from "../../api/licensing";
import { Button, Spinner } from "../ui";

export const CBS_MODULE_DEFINITIONS: Record<
    string,
    { name: string; category: "Core Operations" | "Credit & Risk" | "Accounting & Treasury" | "Security & Governance"; icon: string; desc: string }
> = {
    TELLER: { name: "Teller & Cash Counter", category: "Core Operations", icon: "🏧", desc: "Front-desk teller operations, cash deposits, withdrawals, vault transfers, and till balancing." },
    ACCOUNTS: { name: "Current & Savings (CASA)", category: "Core Operations", icon: "💳", desc: "Customer deposit accounts, interest configurations, fee schedules, and balance tracking." },
    DEPOSITS: { name: "Fixed Term Deposits", category: "Core Operations", icon: "📈", desc: "Fixed-term deposits, maturity management, rollover rules, and term interest accrual." },
    PAYMENTS: { name: "Interbank & Switch Payments", category: "Core Operations", icon: "⚡", desc: "RSwitch eCash switch, internal book transfers, payment routing, and ISO8583 messaging." },
    TRANSACTIONS: { name: "Double-Entry Transaction Engine", category: "Core Operations", icon: "🔄", desc: "High-throughput double-entry ledger processing, transaction auditing, and reversal controls." },
    LOANS: { name: "Credit & Lending Suite", category: "Credit & Risk", icon: "📑", desc: "Loan underwriting, annuity/degressive amortization schedules, disbursements, and repayments." },
    PROVISIONING: { name: "Loan Loss Provisioning (IFRS-9 / BNR)", category: "Credit & Risk", icon: "⚖️", desc: "Regulatory credit classification (Normal, Watch, Substandard, Doubtful, Loss) and impairment." },
    RECONCILIATION: { name: "Automated Reconciliation", category: "Credit & Risk", icon: "🔍", desc: "Interbank statement reconciliation, settlement variance matching, and exception tracking." },
    GL: { name: "General Ledger & Chart of Accounts", category: "Accounting & Treasury", icon: "🏛️", desc: "Multi-currency Chart of Accounts, manual journal entries, financial statements, and balance locking." },
    EOD: { name: "End of Day (EOD) Batch Engine", category: "Accounting & Treasury", icon: "⏱️", desc: "Automated daily interest accrual, late loan penalty calculation, ledger rollover, and trial balance." },
    FOREX: { name: "Forex & Multi-Currency Engine", category: "Accounting & Treasury", icon: "💱", desc: "Live market exchange rates, currency conversions, revaluations, and FX gain/loss accounting." },
    REPORTS: { name: "Regulatory & Financial Reporting", category: "Accounting & Treasury", icon: "📊", desc: "Central bank regulatory reports (BNR), balance sheets, P&L statements, and cash flows." },
    CLIENTS: { name: "Customer & KYC Management", category: "Security & Governance", icon: "👥", desc: "Individual, corporate, and group customer onboarding, photo/signature verification, and AML risk." },
    USERS: { name: "Staff & User Access Control", category: "Security & Governance", icon: "👤", desc: "Multi-branch staff management, maker-checker authorization, dual control, and session tracking." },
    PERMISSIONS: { name: "Granular RBAC Matrix", category: "Security & Governance", icon: "🛡️", desc: "Department-level and resource-level role permissions, privilege matrices, and audit logging." },
    BRANCHES: { name: "Multi-Branch & Agency Banking", category: "Security & Governance", icon: "🏢", desc: "Branch hierarchy, physical vault limits, agency banking agents, and location management." },
    LOOKUPS: { name: "System Lookups & Parameters", category: "Security & Governance", icon: "⚙️", desc: "Central bank compliant regulatory lookup codes, system parameters, and fee definitions." },
    DOCUMENTS: { name: "Document & KYC Repository", category: "Security & Governance", icon: "📁", desc: "Encrypted document storage for customer identity verification, contracts, and compliance files." },
    NOTIFICATIONS: { name: "Real-time Notification Center", category: "Security & Governance", icon: "🔔", desc: "In-app alerts, EOD batch summaries, security alarms, and operational event broadcasting." },
    FACE_AUTH: { name: "Facial Biometric Authentication", category: "Security & Governance", icon: "👤", desc: "Real-time facial verification for high-value vault approvals and teller disbursements." },
    INTEGRATION: { name: "Open Banking & Webhook APIs", category: "Security & Governance", icon: "🔌", desc: "External REST APIs, webhook listeners, API keys, and third-party fintech integrations." },
};

interface LicenseAuthorityStudioProps {
    currentNodeFingerprint?: string;
    defaultInstitutionName?: string;
    defaultInstitutionId?: string;
    onDeployToCbs?: (licenseToken: string) => void;
    onSendToAudit?: (licenseToken: string) => void;
}

export const LicenseAuthorityStudio: React.FC<LicenseAuthorityStudioProps> = ({
    currentNodeFingerprint,
    defaultInstitutionName = "Doez Commercial Bank",
    defaultInstitutionId,
    onDeployToCbs,
    onSendToAudit,
}) => {
    // Engine config state
    const [engineUrl, setEngineUrl] = useState<string>(LicenseAuthorityStorage.getEngineUrl());
    const [authorityKey, setAuthorityKey] = useState<string>(LicenseAuthorityStorage.getAuthorityKey());
    const [showConfigModal, setShowConfigModal] = useState<boolean>(false);
    const [configSaveSuccess, setConfigSaveSuccess] = useState<boolean>(false);

    // Form inputs
    const [institutionName, setInstitutionName] = useState<string>(defaultInstitutionName);
    const [institutionId, setInstitutionId] = useState<string>(defaultInstitutionId || "");
    const [licenseType, setLicenseType] = useState<string>("ENTERPRISE");
    const [licenseTier, setLicenseTier] = useState<string>("TIER_1");
    const [environment, setEnvironment] = useState<string>("PRODUCTION");
    const [isPerpetual, setIsPerpetual] = useState<boolean>(false);
    const [validUntil, setValidUntil] = useState<string>(() => {
        const d = new Date();
        d.setFullYear(d.getFullYear() + 1);
        return d.toISOString().split("T")[0];
    });
    const [gracePeriodDays, setGracePeriodDays] = useState<number>(30);
    const [hardwareFingerprint, setHardwareFingerprint] = useState<string>("");

    // Quotas
    const [maxBranches, setMaxBranches] = useState<number | "">(50);
    const [maxUsers, setMaxUsers] = useState<number | "">(500);
    const [maxAccounts, setMaxAccounts] = useState<number | "">(250000);
    const [maxClients, setMaxClients] = useState<number | "">(100000);

    // Modules
    const [selectedModules, setSelectedModules] = useState<Set<string>>(
        new Set(Object.keys(CBS_MODULE_DEFINITIONS))
    );
    const [moduleCategoryFilter, setModuleCategoryFilter] = useState<string>("ALL");
    const [moduleSearch, setModuleSearch] = useState<string>("");

    // Issued result
    const [issuedResult, setIssuedResult] = useState<LicenseGenerateResponse | null>(null);
    const [copiedToken, setCopiedToken] = useState<boolean>(false);
    const [toastMessage, setToastMessage] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

    const showToast = (text: string, type: "success" | "error" | "info" = "info") => {
        setToastMessage({ type, text });
        setTimeout(() => setToastMessage(null), 4500);
    };

    // Engine Health Query
    const {
        data: engineHealth,
        isLoading: isHealthLoading,
        isError: isHealthError,
        refetch: refetchHealth,
    } = useQuery<EngineHealthResponse>({
        queryKey: ["authority-engine-health", engineUrl, authorityKey],
        queryFn: () => LicenseAuthorityAPI.getHealth(engineUrl, authorityKey),
        retry: 1,
        refetchInterval: 20000,
    });

    // Presets Query
    const { data: presets = [] } = useQuery<LicensePresetItem[]>({
        queryKey: ["authority-engine-presets", engineUrl, authorityKey],
        queryFn: () => LicenseAuthorityAPI.getPresets(engineUrl, authorityKey),
        enabled: !isHealthError,
    });

    // Apply Preset Handler
    const handleApplyPreset = (preset: LicensePresetItem) => {
        setLicenseType(preset.license_type);
        setLicenseTier(preset.tier);
        setEnvironment(preset.environment);
        setIsPerpetual(preset.is_perpetual);
        setGracePeriodDays(preset.grace_period_days);
        setMaxBranches(preset.max_branches ?? "");
        setMaxUsers(preset.max_users ?? "");
        setMaxAccounts(preset.max_accounts ?? "");
        setMaxClients(preset.max_clients ?? "");

        if (preset.valid_until) {
            setValidUntil(preset.valid_until.split("T")[0]);
        } else if (preset.is_perpetual) {
            setValidUntil("");
        }

        // Enable all 21 modules for standard presets
        setSelectedModules(new Set(Object.keys(CBS_MODULE_DEFINITIONS)));
        showToast(`Applied preset: ${preset.name}`, "info");
    };

    // Auto-detect Hardware Node Fingerprint
    const handleAutofillHardware = async () => {
        try {
            if (currentNodeFingerprint) {
                setHardwareFingerprint(currentNodeFingerprint);
                showToast("✓ Synced node hardware signature from active CBS node", "success");
                return;
            }
            const res = await LicenseAuthorityAPI.getFingerprint(engineUrl, authorityKey);
            if (res.hardware_fingerprint) {
                setHardwareFingerprint(res.hardware_fingerprint);
                showToast("✓ Detected hardware fingerprint from Authority Engine", "success");
            }
        } catch (err: any) {
            showToast(`Could not auto-detect hardware fingerprint: ${err.message}`, "error");
        }
    };

    // Mint License Mutation
    const mintMutation = useMutation({
        mutationFn: async () => {
            if (!institutionName.trim()) {
                throw new Error("Institution Legal Name is required.");
            }

            const payload: LicenseGenerateRequest = {
                institution_name: institutionName.trim(),
                institution_id: institutionId.trim() || undefined,
                license_type: licenseType,
                tier: licenseTier,
                environment: environment,
                valid_from: new Date().toISOString(),
                valid_until: isPerpetual ? null : (validUntil ? new Date(validUntil).toISOString() : null),
                grace_period_days: Number(gracePeriodDays) || 30,
                max_branches: maxBranches === "" ? null : Number(maxBranches),
                max_users: maxUsers === "" ? null : Number(maxUsers),
                max_accounts: maxAccounts === "" ? null : Number(maxAccounts),
                max_clients: maxClients === "" ? null : Number(maxClients),
                enabled_modules: Array.from(selectedModules),
                hardware_fingerprint: hardwareFingerprint.trim() || null,
            };

            return LicenseAuthorityAPI.generateLicense(payload, authorityKey, engineUrl);
        },
        onSuccess: (data) => {
            setIssuedResult(data);
            showToast(`🎉 Cryptographic license ${data.serial_number} minted successfully!`, "success");
        },
        onError: (err: any) => {
            showToast(err.message || "Failed to mint license package.", "error");
        },
    });

    // Copy Token Action
    const handleCopyToken = () => {
        if (!issuedResult?.license_token) return;
        navigator.clipboard.writeText(issuedResult.license_token);
        setCopiedToken(true);
        showToast("✓ Armored license token copied to clipboard", "success");
        setTimeout(() => setCopiedToken(false), 3000);
    };

    // Download .lic File Action
    const handleDownloadLic = () => {
        if (!issuedResult?.license_token) return;
        const blob = new Blob([issuedResult.license_token], { type: "application/octet-stream" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `DOEZ-CBS-${issuedResult.serial_number || "LICENSE"}.lic`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast("📥 License package (.lic) downloaded", "success");
    };

    // Module Toggles
    const toggleModule = (code: string) => {
        const next = new Set(selectedModules);
        if (next.has(code)) {
            next.delete(code);
        } else {
            next.add(code);
        }
        setSelectedModules(next);
    };

    const handleSelectAllModules = () => {
        setSelectedModules(new Set(Object.keys(CBS_MODULE_DEFINITIONS)));
    };

    const handleClearAllModules = () => {
        setSelectedModules(new Set());
    };

    // Filter modules
    const filteredModules = Object.entries(CBS_MODULE_DEFINITIONS).filter(([code, def]) => {
        const matchesCategory = moduleCategoryFilter === "ALL" || def.category === moduleCategoryFilter;
        const matchesSearch =
            code.toLowerCase().includes(moduleSearch.toLowerCase()) ||
            def.name.toLowerCase().includes(moduleSearch.toLowerCase()) ||
            def.desc.toLowerCase().includes(moduleSearch.toLowerCase());
        return matchesCategory && matchesSearch;
    });

    const isEngineOnline = !isHealthError && engineHealth?.status === "ONLINE";

    return (
        <div className="space-y-6">
            {/* ============================================================ */}
            {/* AUTHORITY ENGINE STATUS & PRESETS STRIP                       */}
            {/* ============================================================ */}
            <div className="bg-[var(--panel)] rounded-2xl p-5 border border-[var(--line)] shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                {/* Left: Engine connection badge */}
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-indigo-600 flex items-center justify-center text-xl shadow-md font-bold text-white shrink-0">
                        ⚡
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h2 className="text-sm font-bold text-white tracking-tight">
                                Sovereign License Authority Studio
                            </h2>
                            <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                    isHealthLoading
                                        ? "bg-slate-800 text-slate-400 border-slate-700"
                                        : isEngineOnline
                                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                        : "bg-rose-500/15 text-rose-300 border-rose-500/30"
                                }`}
                            >
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        isEngineOnline ? "bg-emerald-400 animate-pulse" : "bg-rose-400"
                                    }`}
                                />
                                {isHealthLoading
                                    ? "CHECKING ENGINE..."
                                    : isEngineOnline
                                    ? `ENGINE ONLINE · PORT ${engineHealth?.port || 8005}`
                                    : "ENGINE OFFLINE · CHECK PORT 8005"}
                            </span>
                        </div>
                        <p className="text-xs text-[var(--muted)] mt-0.5 flex items-center gap-2 flex-wrap">
                            <span>Sovereign Ed25519 Root Key Authority</span>
                            <span className="text-[10px] font-mono text-emerald-400">
                                {engineHealth?.signing_algorithm || "Ed25519 (Asymmetric Root Signature)"}
                            </span>
                        </p>
                    </div>
                </div>

                {/* Right: Actions and Settings */}
                <div className="flex items-center gap-2.5 flex-wrap">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => refetchHealth()}
                        className="text-xs flex items-center gap-1.5"
                    >
                        <span>🔄</span> Ping Authority
                    </Button>

                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowConfigModal(true)}
                        className="text-xs flex items-center gap-1.5 border-[var(--line)]"
                    >
                        <span>⚙️</span> Engine Settings
                    </Button>
                </div>
            </div>

            {/* Presets Quick-Select Ribbon */}
            <div className="bg-[var(--panel-2)] p-4 rounded-2xl border border-[var(--line)] space-y-2.5">
                <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5 uppercase tracking-wider">
                        <span>📋</span> Official Banking Tier Presets
                    </span>
                    <span className="text-[11px] text-[var(--muted)]">
                        Click preset to automatically populate regulatory quotas and claims
                    </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {presets.length > 0 ? (
                        presets.map((preset) => (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() => handleApplyPreset(preset)}
                                className="p-3 text-left rounded-xl bg-[var(--panel)] hover:bg-[var(--surface)] border border-[var(--line)] hover:border-indigo-500/50 transition group shadow-xs"
                            >
                                <div className="flex items-center justify-between text-xs font-bold text-white mb-1">
                                    <span className="truncate group-hover:text-indigo-400 transition-colors">
                                        {preset.name}
                                    </span>
                                </div>
                                <p className="text-[11px] text-[var(--muted)] line-clamp-1 mb-2">
                                    {preset.description}
                                </p>
                                <div className="flex items-center gap-2 text-[10px] font-mono text-blue-300">
                                    <span>{preset.is_perpetual ? "Perpetual" : "1 Year"}</span>
                                    <span>•</span>
                                    <span>{preset.max_branches ?? "∞"} Branches</span>
                                    <span>•</span>
                                    <span>{preset.max_users ?? "∞"} Users</span>
                                </div>
                            </button>
                        ))
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={() =>
                                    handleApplyPreset({
                                        id: "ENTERPRISE_TIER1",
                                        name: "Commercial Bank (Tier 1 Full Suite)",
                                        license_type: "ENTERPRISE",
                                        tier: "TIER_1",
                                        environment: "PRODUCTION",
                                        is_perpetual: false,
                                        grace_period_days: 30,
                                        max_branches: 50,
                                        max_users: 500,
                                        max_accounts: 250000,
                                        max_clients: 100000,
                                        description: "Commercial Bank Tier 1 Full Suite",
                                    })
                                }
                                className="p-3 text-left rounded-xl bg-[var(--panel)] hover:bg-[var(--surface)] border border-[var(--line)] hover:border-indigo-500/50 transition group"
                            >
                                <span className="text-xs font-bold text-white block group-hover:text-indigo-400">
                                    Commercial Bank (Tier 1)
                                </span>
                                <span className="text-[11px] text-[var(--muted)] block mt-0.5">
                                    50 Branches • 500 Staff • 250k Accounts
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() =>
                                    handleApplyPreset({
                                        id: "SACCO_TIER2",
                                        name: "SACCO / Microfinance (Tier 2)",
                                        license_type: "ENTERPRISE",
                                        tier: "TIER_2",
                                        environment: "PRODUCTION",
                                        is_perpetual: false,
                                        grace_period_days: 21,
                                        max_branches: 15,
                                        max_users: 60,
                                        max_accounts: 50000,
                                        max_clients: 25000,
                                        description: "SACCO & Microfinance",
                                    })
                                }
                                className="p-3 text-left rounded-xl bg-[var(--panel)] hover:bg-[var(--surface)] border border-[var(--line)] hover:border-indigo-500/50 transition group"
                            >
                                <span className="text-xs font-bold text-white block group-hover:text-indigo-400">
                                    SACCO / Microfinance (Tier 2)
                                </span>
                                <span className="text-[11px] text-[var(--muted)] block mt-0.5">
                                    15 Branches • 60 Staff • 50k Accounts
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() =>
                                    handleApplyPreset({
                                        id: "TRIAL_30",
                                        name: "30-Day Evaluation & Pilot",
                                        license_type: "TRIAL",
                                        tier: "TIER_1",
                                        environment: "PILOT",
                                        is_perpetual: false,
                                        grace_period_days: 7,
                                        max_branches: 3,
                                        max_users: 15,
                                        max_accounts: 5000,
                                        max_clients: 2000,
                                        description: "30-Day Evaluation License",
                                    })
                                }
                                className="p-3 text-left rounded-xl bg-[var(--panel)] hover:bg-[var(--surface)] border border-[var(--line)] hover:border-indigo-500/50 transition group"
                            >
                                <span className="text-xs font-bold text-white block group-hover:text-indigo-400">
                                    30-Day Evaluation & Pilot
                                </span>
                                <span className="text-[11px] text-[var(--muted)] block mt-0.5">
                                    3 Branches • 15 Staff • 5k Accounts
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() =>
                                    handleApplyPreset({
                                        id: "PERPETUAL",
                                        name: "Perpetual Enterprise License",
                                        license_type: "PERPETUAL",
                                        tier: "TIER_1",
                                        environment: "PRODUCTION",
                                        is_perpetual: true,
                                        grace_period_days: 60,
                                        max_branches: null,
                                        max_users: null,
                                        max_accounts: null,
                                        max_clients: null,
                                        description: "Unrestricted Lifetime Perpetual License",
                                    })
                                }
                                className="p-3 text-left rounded-xl bg-[var(--panel)] hover:bg-[var(--surface)] border border-[var(--line)] hover:border-indigo-500/50 transition group"
                            >
                                <span className="text-xs font-bold text-white block group-hover:text-indigo-400">
                                    Perpetual Lifetime Enterprise
                                </span>
                                <span className="text-[11px] text-[var(--muted)] block mt-0.5">
                                    Unlimited Quotas • Permanent Lifetime
                                </span>
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Toast Banner */}
            {toastMessage && (
                <div
                    className={`p-4 rounded-xl border flex items-center justify-between text-xs font-medium animate-fadeIn ${
                        toastMessage.type === "success"
                            ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                            : toastMessage.type === "error"
                            ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                            : "bg-blue-500/15 border-blue-500/30 text-blue-300"
                    }`}
                >
                    <div className="flex items-center gap-2.5">
                        <span className="text-base">
                            {toastMessage.type === "success" ? "✓" : toastMessage.type === "error" ? "⚠️" : "ℹ️"}
                        </span>
                        <span>{toastMessage.text}</span>
                    </div>
                    <button
                        onClick={() => setToastMessage(null)}
                        className="text-slate-400 hover:text-white px-2 py-0.5 rounded text-xs"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* ============================================================ */}
            {/* TWO-COLUMN STUDIO: FORM (LEFT) & OUTPUT (RIGHT)             */}
            {/* ============================================================ */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* ------------------------------------------------------------ */}
                {/* LEFT PANE: MINTING SPECIFICATION FORM (7 cols)               */}
                {/* ------------------------------------------------------------ */}
                <div className="lg:col-span-7 bg-[var(--panel)] rounded-2xl p-6 sm:p-7 border border-[var(--line)] space-y-6 shadow-xs">
                    <div className="flex items-center justify-between border-b border-[var(--line)] pb-4">
                        <div>
                            <h3 className="text-base font-bold text-white flex items-center gap-2">
                                <span>🛠️</span> License Specifications
                            </h3>
                            <p className="text-xs text-[var(--muted)] mt-0.5">
                                Configure cryptographic claims, regulatory quotas, and node binding locks.
                            </p>
                        </div>
                        <span className="text-[10px] font-mono uppercase px-2.5 py-1 rounded-md bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                            Port 8005 Authority
                        </span>
                    </div>

                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            mintMutation.mutate();
                        }}
                        className="space-y-5"
                    >
                        {/* 1. Target Institution Identity */}
                        <div className="space-y-3">
                            <div>
                                <label className="text-xs font-bold text-slate-300 block mb-1.5">
                                    Institution Legal Name <span className="text-rose-400">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={institutionName}
                                    onChange={(e) => setInstitutionName(e.target.value)}
                                    placeholder="e.g. Doez Commercial Bank / SACCO Ltd"
                                    className="w-full px-4 py-2.5 text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                            </div>

                            <div>
                                <label className="text-xs font-bold text-slate-300 block mb-1.5">
                                    Institution Tenant ID (Optional UUID)
                                </label>
                                <input
                                    type="text"
                                    value={institutionId}
                                    onChange={(e) => setInstitutionId(e.target.value)}
                                    placeholder="e.g. ffe9f3af-4fb2-4842-9a0b-40d56878fa82 (auto-generated if empty)"
                                    className="w-full px-4 py-2.5 font-mono text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-slate-300 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                            </div>
                        </div>

                        {/* 2. License Classification Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                                <label className="text-xs font-bold text-slate-300 block mb-1.5">
                                    License Type
                                </label>
                                <select
                                    value={licenseType}
                                    onChange={(e) => setLicenseType(e.target.value)}
                                    className="w-full px-3 py-2.5 text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                    <option value="ENTERPRISE">ENTERPRISE (Full Suite)</option>
                                    <option value="STANDARD">STANDARD</option>
                                    <option value="TRIAL">TRIAL (Evaluation)</option>
                                    <option value="PERPETUAL">PERPETUAL (Lifetime)</option>
                                    <option value="EVALUATION">EVALUATION</option>
                                </select>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-slate-300 block mb-1.5">
                                    Regulatory Tier
                                </label>
                                <select
                                    value={licenseTier}
                                    onChange={(e) => setLicenseTier(e.target.value)}
                                    className="w-full px-3 py-2.5 text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                    <option value="TIER_1">TIER 1 (Commercial Banks)</option>
                                    <option value="TIER_2">TIER 2 (SACCO / Microfinance)</option>
                                    <option value="TIER_3">TIER 3 (Community Lending)</option>
                                    <option value="TIER_4">TIER 4 (Fintech / Payment)</option>
                                </select>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-slate-300 block mb-1.5">
                                    Environment
                                </label>
                                <select
                                    value={environment}
                                    onChange={(e) => setEnvironment(e.target.value)}
                                    className="w-full px-3 py-2.5 text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                    <option value="PRODUCTION">PRODUCTION</option>
                                    <option value="UAT">UAT / Staging</option>
                                    <option value="PILOT">PILOT</option>
                                    <option value="DEVELOPMENT">DEVELOPMENT</option>
                                </select>
                            </div>
                        </div>

                        {/* 3. Validity & Grace Period Controls */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)]">
                            <div>
                                <div className="flex items-center justify-between mb-1.5">
                                    <label className="text-xs font-bold text-slate-300">
                                        Expiration Date
                                    </label>
                                    <label className="flex items-center gap-1.5 text-xs text-indigo-300 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={isPerpetual}
                                            onChange={(e) => setIsPerpetual(e.target.checked)}
                                            className="rounded border-[var(--line)] text-indigo-600 focus:ring-0"
                                        />
                                        <span>Perpetual</span>
                                    </label>
                                </div>
                                <input
                                    type="date"
                                    disabled={isPerpetual}
                                    value={validUntil}
                                    onChange={(e) => setValidUntil(e.target.value)}
                                    className={`w-full px-3 py-2 text-xs bg-[var(--panel)] border border-[var(--line)] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                                        isPerpetual ? "opacity-40 cursor-not-allowed" : ""
                                    }`}
                                />
                            </div>

                            <div>
                                <label className="text-xs font-bold text-slate-300 block mb-1.5">
                                    Grace Period (Days)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    max="120"
                                    value={gracePeriodDays}
                                    onChange={(e) => setGracePeriodDays(Number(e.target.value))}
                                    className="w-full px-3 py-2 text-xs bg-[var(--panel)] border border-[var(--line)] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                                <span className="text-[10px] text-[var(--muted)] mt-1 block">
                                    Allowed operational buffer before strict hard lock
                                </span>
                            </div>
                        </div>

                        {/* 4. Hardware Node Binding Lock */}
                        <div>
                            <div className="flex items-center justify-between mb-1.5">
                                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                                    <span>🔒</span> Hardware Node Binding Lock (SHA-256)
                                </label>
                                <button
                                    type="button"
                                    onClick={handleAutofillHardware}
                                    className="text-xs text-indigo-400 hover:text-indigo-300 font-bold transition flex items-center gap-1"
                                >
                                    <span>🔍</span> Auto-detect Current Node
                                </button>
                            </div>
                            <input
                                type="text"
                                value={hardwareFingerprint}
                                onChange={(e) => setHardwareFingerprint(e.target.value)}
                                placeholder="Optional: SHA-256 host hardware fingerprint (Leave blank for portable / multi-node cluster)"
                                className="w-full px-4 py-2.5 font-mono text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-emerald-400 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <span className="text-[10px] text-[var(--muted)] mt-1 block">
                                When provided, CBS verifies this exact host CPU / MAC hardware signature before operating.
                            </span>
                        </div>

                        {/* 5. Scale & Regulatory Quotas */}
                        <div className="space-y-3">
                            <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                                Regulatory Capacity Quotas (Blank = Unlimited)
                            </span>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div>
                                    <label className="text-[11px] text-[var(--muted)] block mb-1">
                                        Max Branches
                                    </label>
                                    <input
                                        type="number"
                                        min="1"
                                        placeholder="∞"
                                        value={maxBranches}
                                        onChange={(e) => setMaxBranches(e.target.value === "" ? "" : Number(e.target.value))}
                                        className="w-full px-3 py-2 text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white font-mono"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] text-[var(--muted)] block mb-1">
                                        Max Staff Users
                                    </label>
                                    <input
                                        type="number"
                                        min="1"
                                        placeholder="∞"
                                        value={maxUsers}
                                        onChange={(e) => setMaxUsers(e.target.value === "" ? "" : Number(e.target.value))}
                                        className="w-full px-3 py-2 text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white font-mono"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] text-[var(--muted)] block mb-1">
                                        Max Accounts
                                    </label>
                                    <input
                                        type="number"
                                        min="1"
                                        placeholder="∞"
                                        value={maxAccounts}
                                        onChange={(e) => setMaxAccounts(e.target.value === "" ? "" : Number(e.target.value))}
                                        className="w-full px-3 py-2 text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white font-mono"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] text-[var(--muted)] block mb-1">
                                        Max Clients
                                    </label>
                                    <input
                                        type="number"
                                        min="1"
                                        placeholder="∞"
                                        value={maxClients}
                                        onChange={(e) => setMaxClients(e.target.value === "" ? "" : Number(e.target.value))}
                                        className="w-full px-3 py-2 text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white font-mono"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* 6. Authorized Core Banking Modules (21) */}
                        <div className="space-y-3 pt-2">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                                        Authorized CBS Modules
                                    </span>
                                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30">
                                        {selectedModules.size} / {Object.keys(CBS_MODULE_DEFINITIONS).length}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2 text-xs">
                                    <button
                                        type="button"
                                        onClick={handleSelectAllModules}
                                        className="text-indigo-400 hover:text-indigo-300 font-bold transition"
                                    >
                                        Select All
                                    </button>
                                    <span className="text-slate-600">•</span>
                                    <button
                                        type="button"
                                        onClick={handleClearAllModules}
                                        className="text-[var(--muted)] hover:text-white transition"
                                    >
                                        Clear All
                                    </button>
                                </div>
                            </div>

                            {/* Category Filter Chips */}
                            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                                {["ALL", "Core Operations", "Credit & Risk", "Accounting & Treasury", "Security & Governance"].map((cat) => (
                                    <button
                                        key={cat}
                                        type="button"
                                        onClick={() => setModuleCategoryFilter(cat)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap ${
                                            moduleCategoryFilter === cat
                                                ? "bg-indigo-600 text-white shadow-xs"
                                                : "bg-[var(--panel-2)] text-[var(--muted)] hover:text-white"
                                        }`}
                                    >
                                        {cat}
                                    </button>
                                ))}
                            </div>

                            {/* Search */}
                            <input
                                type="text"
                                value={moduleSearch}
                                onChange={(e) => setModuleSearch(e.target.value)}
                                placeholder="Filter modules..."
                                className="w-full px-3 py-1.5 text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white placeholder:text-slate-600 focus:outline-none"
                            />

                            {/* Module Checkbox Grid */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                                {filteredModules.map(([code, def]) => {
                                    const isSelected = selectedModules.has(code);
                                    return (
                                        <div
                                            key={code}
                                            onClick={() => toggleModule(code)}
                                            className={`p-2.5 rounded-xl border cursor-pointer transition flex items-center justify-between gap-2.5 select-none ${
                                                isSelected
                                                    ? "bg-indigo-600/10 border-indigo-500/40 text-white"
                                                    : "bg-[var(--panel-2)] border-[var(--line)] text-slate-400 opacity-60 hover:opacity-100"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="text-base shrink-0">{def.icon}</span>
                                                <div className="min-w-0">
                                                    <span className="text-xs font-bold block truncate">
                                                        {def.name}
                                                    </span>
                                                    <span className="text-[10px] font-mono text-[var(--muted)]">
                                                        {code}
                                                    </span>
                                                </div>
                                            </div>
                                            <input
                                                type="checkbox"
                                                readOnly
                                                checked={isSelected}
                                                className="rounded border-[var(--line)] text-indigo-600 pointer-events-none"
                                            />
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Submit Button */}
                        <div className="pt-4 border-t border-[var(--line)]">
                            <Button
                                type="submit"
                                loading={mintMutation.isPending}
                                className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 via-blue-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white font-bold text-sm shadow-md shadow-indigo-600/25 flex items-center justify-center gap-2"
                            >
                                <span>✨</span> Mint Sovereign License Certificate (.lic)
                            </Button>
                        </div>
                    </form>
                </div>

                {/* ------------------------------------------------------------ */}
                {/* RIGHT PANE: ISSUED CERTIFICATE & ARMORED TOKEN (5 cols)      */}
                {/* ------------------------------------------------------------ */}
                <div className="lg:col-span-5 space-y-5">
                    {issuedResult ? (
                        <div className="space-y-5 animate-fadeIn">
                            {/* Certificate Badge Card */}
                            <div className="p-6 rounded-2xl bg-gradient-to-br from-[#0c1830] via-[var(--panel)] to-[#0f172a] border border-indigo-500/40 shadow-xl space-y-5">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <span className="text-[10px] uppercase font-black tracking-widest px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                            Ed25519 ASYMMETRIC SIGNED
                                        </span>
                                        <h3 className="text-lg font-bold text-white mt-2">
                                            {issuedResult.payload.institution_name || institutionName}
                                        </h3>
                                        <div className="text-xs font-mono text-blue-300 mt-0.5">
                                            SN: <strong>{issuedResult.serial_number}</strong>
                                        </div>
                                    </div>
                                    <span className="text-3xl">🛡️</span>
                                </div>

                                <div className="grid grid-cols-2 gap-2.5 text-xs pt-3 border-t border-white/10">
                                    <div className="p-2.5 bg-black/20 rounded-xl">
                                        <span className="text-[10px] text-blue-300 uppercase block font-bold">Tier / Edition</span>
                                        <span className="font-bold text-white mt-0.5 block">
                                            {issuedResult.payload.license_type} ({issuedResult.payload.tier})
                                        </span>
                                    </div>
                                    <div className="p-2.5 bg-black/20 rounded-xl">
                                        <span className="text-[10px] text-blue-300 uppercase block font-bold">Environment</span>
                                        <span className="font-bold text-white mt-0.5 block">
                                            {issuedResult.payload.environment}
                                        </span>
                                    </div>
                                    <div className="p-2.5 bg-black/20 rounded-xl">
                                        <span className="text-[10px] text-blue-300 uppercase block font-bold">Validity</span>
                                        <span className="font-bold text-emerald-400 mt-0.5 block">
                                            {issuedResult.payload.valid_until
                                                ? new Date(issuedResult.payload.valid_until).toLocaleDateString()
                                                : "Perpetual (No Expiry)"}
                                        </span>
                                    </div>
                                    <div className="p-2.5 bg-black/20 rounded-xl">
                                        <span className="text-[10px] text-blue-300 uppercase block font-bold">Modules</span>
                                        <span className="font-bold text-white mt-0.5 block">
                                            {issuedResult.payload.enabled_modules?.length || 0} CBS Modules
                                        </span>
                                    </div>
                                </div>

                                {issuedResult.payload.hardware_fingerprint && (
                                    <div className="p-2.5 bg-black/20 rounded-xl text-xs font-mono">
                                        <span className="text-[10px] text-blue-300 uppercase block font-bold">Machine Binding</span>
                                        <span className="text-emerald-400 font-bold break-all">
                                            {issuedResult.payload.hardware_fingerprint}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Armored Token Box */}
                            <div className="bg-[var(--panel)] rounded-2xl p-5 border border-[var(--line)] space-y-3 shadow-xs">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5 uppercase tracking-wider">
                                        <span>📜</span> Armored License Token (.lic)
                                    </span>
                                    <span className="text-[10px] font-mono text-[var(--muted)]">
                                        {issuedResult.license_token.length} chars
                                    </span>
                                </div>

                                <textarea
                                    readOnly
                                    rows={6}
                                    value={issuedResult.license_token}
                                    className="w-full p-3.5 font-mono text-[11px] bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-emerald-400 focus:outline-none resize-none leading-relaxed select-all"
                                />

                                {/* Action Buttons */}
                                <div className="space-y-2 pt-1">
                                    {/* 1-Click Deploy to Current CBS Node */}
                                    {onDeployToCbs && (
                                        <Button
                                            type="button"
                                            onClick={() => onDeployToCbs(issuedResult.license_token)}
                                            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20"
                                        >
                                            <span>⚡</span> One-Click Activate into Current CBS Node
                                        </Button>
                                    )}

                                    <div className="grid grid-cols-2 gap-2">
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            onClick={handleCopyToken}
                                            className="text-xs flex items-center justify-center gap-1.5"
                                        >
                                            <span>{copiedToken ? "✓" : "📋"}</span>
                                            {copiedToken ? "Copied" : "Copy Token"}
                                        </Button>

                                        <Button
                                            type="button"
                                            variant="secondary"
                                            onClick={handleDownloadLic}
                                            className="text-xs flex items-center justify-center gap-1.5"
                                        >
                                            <span>📥</span> Download .lic
                                        </Button>
                                    </div>

                                    {onSendToAudit && (
                                        <button
                                            type="button"
                                            onClick={() => onSendToAudit(issuedResult.license_token)}
                                            className="w-full py-2 text-xs text-indigo-400 hover:text-indigo-300 font-bold text-center transition flex items-center justify-center gap-1"
                                        >
                                            <span>🔍</span> Inspect & Audit in Cryptographic Verifier →
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="bg-[var(--panel)] rounded-2xl p-8 border border-[var(--line)] text-center space-y-4 shadow-xs">
                            <div className="w-16 h-16 rounded-2xl bg-[var(--panel-2)] border border-[var(--line)] mx-auto flex items-center justify-center text-3xl shadow-inner">
                                🔏
                            </div>
                            <div className="space-y-1">
                                <h3 className="text-sm font-bold text-white">
                                    No License Minted Yet
                                </h3>
                                <p className="text-xs text-[var(--muted)] max-w-sm mx-auto leading-relaxed">
                                    Select an official tier preset or configure custom institution claims, quotas, and modules, then click <strong>"Mint Sovereign License Certificate"</strong>.
                                </p>
                            </div>
                            <div className="p-3.5 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] text-left text-xs text-slate-300 space-y-1.5">
                                <span className="font-bold text-indigo-400 block text-[11px] uppercase tracking-wider">
                                    Features & Guarantees:
                                </span>
                                <ul className="list-disc pl-4 space-y-1 text-[11px] text-[var(--muted)]">
                                    <li>Cryptographic Ed25519 Curve25519 asymmetric signing</li>
                                    <li>Optional machine hardware lock (CPU/MAC binding)</li>
                                    <li>Direct 1-click activation into Port 8000 Core Banking System</li>
                                    <li>Compliant with BNR / Central Bank regulatory quotas</li>
                                </ul>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* ============================================================ */}
            {/* AUTHORITY ENGINE CONFIG MODAL                                 */}
            {/* ============================================================ */}
            {showConfigModal && (
                <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-[var(--panel)] rounded-2xl max-w-lg w-full p-6 border border-[var(--line)] shadow-2xl space-y-5 animate-scaleIn">
                        <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
                            <h3 className="text-sm font-bold text-white flex items-center gap-2">
                                <span>⚙️</span> Authority Engine Connection Settings
                            </h3>
                            <button
                                onClick={() => {
                                    setShowConfigModal(false);
                                    setConfigSaveSuccess(false);
                                }}
                                className="text-slate-400 hover:text-white"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="space-y-4 text-xs">
                            <div>
                                <label className="font-bold text-slate-300 block mb-1">
                                    Authority Engine URL / Reverse Proxy Path
                                </label>
                                <input
                                    type="text"
                                    value={engineUrl}
                                    onChange={(e) => setEngineUrl(e.target.value)}
                                    placeholder="/license-authority or http://localhost:8005"
                                    className="w-full px-3 py-2 bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white font-mono"
                                />
                                <span className="text-[10px] text-[var(--muted)] mt-1 block">
                                    Default: <code>/license-authority</code> (Vite proxy to Port 8005) or <code>http://localhost:8005</code>
                                </span>
                            </div>

                            <div>
                                <label className="font-bold text-slate-300 block mb-1">
                                    Master Authority Secret Key (X-License-Authority-Key)
                                </label>
                                <input
                                    type="password"
                                    value={authorityKey}
                                    onChange={(e) => setAuthorityKey(e.target.value)}
                                    placeholder="DOEZ-LIC-AUTHORITY-MASTER-2026"
                                    className="w-full px-3 py-2 bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-white font-mono"
                                />
                                <span className="text-[10px] text-[var(--muted)] mt-1 block">
                                    The vendor microservice secret key required to sign and mint cryptographic tokens.
                                </span>
                            </div>

                            {configSaveSuccess && (
                                <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 rounded-xl text-xs">
                                    ✓ Authority settings saved to local browser storage!
                                </div>
                            )}
                        </div>

                        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--line)]">
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    LicenseAuthorityStorage.resetDefaults();
                                    setEngineUrl(LicenseAuthorityStorage.getEngineUrl());
                                    setAuthorityKey(LicenseAuthorityStorage.getAuthorityKey());
                                    setConfigSaveSuccess(true);
                                    refetchHealth();
                                }}
                                className="text-xs text-[var(--muted)]"
                            >
                                Reset Defaults
                            </Button>

                            <Button
                                size="sm"
                                onClick={() => {
                                    LicenseAuthorityStorage.setEngineUrl(engineUrl);
                                    LicenseAuthorityStorage.setAuthorityKey(authorityKey);
                                    setConfigSaveSuccess(true);
                                    refetchHealth();
                                    setTimeout(() => {
                                        setShowConfigModal(false);
                                        setConfigSaveSuccess(false);
                                    }, 1000);
                                }}
                                className="text-xs bg-indigo-600 hover:bg-indigo-500 text-white font-bold"
                            >
                                Save Settings
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
