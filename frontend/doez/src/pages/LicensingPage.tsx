import React, { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
    Activity,
    Blocks,
    Building2,
    Check,
    Clock3,
    Copy,
    Fingerprint,
    Gauge,
    KeyRound,
    RefreshCw,
    ShieldCheck,
    SlidersHorizontal,
} from "lucide-react";
import {
    LicensingAPI,
} from "../api/licensing";
import { InstitutionAPI } from "../api/institution";
import { useAuth } from "../context";
import { useLanguage } from "../context/LanguageContext";
import { Button, Card, Spinner } from "../components/ui";

const CBS_MODULE_DEFINITIONS: Record<
    string,
    { name: string; category: "Core Operations" | "Credit & Risk" | "Accounting & Treasury" | "Security & Governance"; icon: string; desc: string }
> = {
    TELLER: { name: "Teller & Cash Counter", category: "Core Operations", icon: "", desc: "Front-desk teller operations, cash deposits, withdrawals, vault transfers, and till balancing." },
    ACCOUNTS: { name: "Current & Savings (CASA)", category: "Core Operations", icon: "", desc: "Customer deposit accounts, interest configurations, fee schedules, and balance tracking." },
    DEPOSITS: { name: "Fixed Term Deposits", category: "Core Operations", icon: "", desc: "Fixed-term deposits, maturity management, rollover rules, and term interest accrual." },
    PAYMENTS: { name: "Interbank & Switch Payments", category: "Core Operations", icon: "", desc: "RSwitch eCash switch, internal book transfers, payment routing, and ISO8583 messaging." },
    TRANSACTIONS: { name: "Double-Entry Transaction Engine", category: "Core Operations", icon: "", desc: "High-throughput double-entry ledger processing, transaction auditing, and reversal controls." },
    LOANS: { name: "Credit & Lending Suite", category: "Credit & Risk", icon: "", desc: "Loan underwriting, annuity/degressive amortization schedules, disbursements, and repayments." },
    PROVISIONING: { name: "Loan Loss Provisioning (IFRS-9 / BNR)", category: "Credit & Risk", icon: "", desc: "Regulatory credit classification (Normal, Watch, Substandard, Doubtful, Loss) and impairment." },
    RECONCILIATION: { name: "Automated Reconciliation", category: "Credit & Risk", icon: "", desc: "Interbank statement reconciliation, settlement variance matching, and exception tracking." },
    GL: { name: "General Ledger & Chart of Accounts", category: "Accounting & Treasury", icon: "", desc: "Multi-currency Chart of Accounts, manual journal entries, financial statements, and balance locking." },
    EOD: { name: "End of Day (EOD) Batch Engine", category: "Accounting & Treasury", icon: "⏱", desc: "Automated daily interest accrual, late loan penalty calculation, ledger rollover, and trial balance." },
    FOREX: { name: "Forex & Multi-Currency Engine", category: "Accounting & Treasury", icon: "", desc: "Live market exchange rates, currency conversions, revaluations, and FX gain/loss accounting." },
    REPORTS: { name: "Regulatory & Financial Reporting", category: "Accounting & Treasury", icon: "", desc: "Central bank regulatory reports (BNR), balance sheets, P&L statements, and cash flows." },
    CLIENTS: { name: "Customer & KYC Management", category: "Security & Governance", icon: "", desc: "Individual, corporate, and group customer onboarding, photo/signature verification, and AML risk." },
    USERS: { name: "Staff & User Access Control", category: "Security & Governance", icon: "", desc: "Multi-branch staff management, maker-checker authorization, dual control, and session tracking." },
    PERMISSIONS: { name: "Granular RBAC Matrix", category: "Security & Governance", icon: "", desc: "Department-level and resource-level role permissions, privilege matrices, and audit logging." },
    BRANCHES: { name: "Multi-Branch & Agency Banking", category: "Security & Governance", icon: "", desc: "Branch hierarchy, physical vault limits, agency banking agents, and location management." },
    LOOKUPS: { name: "System Lookups & Parameters", category: "Security & Governance", icon: "", desc: "Central bank compliant regulatory lookup codes, system parameters, and fee definitions." },
    DOCUMENTS: { name: "Document & KYC Repository", category: "Security & Governance", icon: "", desc: "Encrypted document storage for customer identity verification, contracts, and compliance files." },
    NOTIFICATIONS: { name: "Real-time Notification Center", category: "Security & Governance", icon: "", desc: "In-app alerts, EOD batch summaries, security alarms, and operational event broadcasting." },
    FACE_AUTH: { name: "Facial Biometric Authentication", category: "Security & Governance", icon: "", desc: "Real-time facial verification for high-value vault approvals and teller disbursements." },
    INTEGRATION: { name: "Open Banking & Webhook APIs", category: "Security & Governance", icon: "", desc: "External REST APIs, webhook listeners, API keys, and third-party fintech integrations." },
};

import { LicenseAuthorityStudio } from "../components/licensing/LicenseAuthorityStudio";
import { LicenseAuditPanel } from "../components/licensing/LicenseAuditPanel";

type ApplianceTab = "overview" | "studio" | "audit" | "activate" | "modules" | "diagnostics";

interface LicensingPageProps {
    standalone?: boolean;
    initialTab?: ApplianceTab;
}

export const LicensingPage: React.FC<LicensingPageProps> = ({ standalone = false, initialTab }) => {
    const { t } = useLanguage();
    const qc = useQueryClient();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { user } = useAuth();
    const isAuthorityStudioEnabled = import.meta.env.VITE_ENABLE_LICENSE_AUTHORITY_STUDIO === "true";

    const queryTab = searchParams.get("tab") as ApplianceTab | null;
    const validTabs: ApplianceTab[] = isAuthorityStudioEnabled
        ? ["overview", "studio", "audit", "activate", "modules", "diagnostics"]
        : ["overview", "audit", "activate", "modules", "diagnostics"];

    const computedInitialTab = initialTab && validTabs.includes(initialTab) ? initialTab : null;
    const computedQueryTab = queryTab && validTabs.includes(queryTab) ? queryTab : null;

    const [activeTab, setActiveTab] = useState<ApplianceTab>(
        computedInitialTab || computedQueryTab || "overview"
    );
    const [actionBanner, setActionBanner] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null);
    const [copiedFingerprint, setCopiedFingerprint] = useState(false);
    const [auditTargetToken, setAuditTargetToken] = useState<string>("");

    // Fetch institutions
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );

    useEffect(() => {
        if (!selectedInstId && institutions.length > 0) {
            setSelectedInstId(institutions[0].id);
        }
    }, [institutions, selectedInstId]);

    // Fetch License Status
    const {
        data: licenseStatus,
        isLoading: statusLoading,
        refetch: refetchStatus,
    } = useQuery({
        queryKey: ["license-status", selectedInstId],
        queryFn: () => LicensingAPI.getStatus(selectedInstId),
        enabled: !!selectedInstId,
        refetchInterval: 15000,
    });

    // Fetch Machine Fingerprint
    const { data: fingerprintData } = useQuery({
        queryKey: ["hardware-fingerprint"],
        queryFn: LicensingAPI.getFingerprint,
    });

    // Activation State
    const [licenseTokenInput, setLicenseTokenInput] = useState("");
    const [validationPreview, setValidationPreview] = useState<any>(null);

    // Module Matrix Filter State
    const [moduleSearch, setModuleSearch] = useState("");
    const [moduleCategoryFilter, setModuleCategoryFilter] = useState<string>("ALL");

    // Activation Mutation
    const activateMutation = useMutation({
        mutationFn: (token: string) =>
            LicensingAPI.activateLicense({
                institution_id: selectedInstId,
                license_token: token,
            }),
        onSuccess: (data) => {
            qc.invalidateQueries({ queryKey: ["license-status", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["licensing-status"] });
            qc.invalidateQueries({ queryKey: ["institutions"] });
            setLicenseTokenInput("");
            setValidationPreview(null);
            setActionBanner({
                type: "success",
                message: ` License activated & node bound successfully for ${data.license_key || "Institution"}! Core Banking operations are now unlocked.`,
            });
            setActiveTab("overview");
        },
        onError: (err: any) => {
            const msg = err?.response?.data?.detail || err.message || "License activation failed";
            setActionBanner({ type: "error", message: `Activation Error: ${msg}` });
        },
    });

    // Validate Mutation (Pre-flight check)
    const validateMutation = useMutation({
        mutationFn: (token: string) => LicensingAPI.validateToken(token),
        onSuccess: (data) => {
            setValidationPreview(data);
            setActionBanner({
                type: "info",
                message: " Cryptographic license payload decoded successfully. Ready for node binding.",
            });
        },
        onError: (err: any) => {
            const msg = err?.response?.data?.detail || err.message || "Invalid license package";
            setActionBanner({ type: "error", message: `Validation Failed: ${msg}` });
            setValidationPreview(null);
        },
    });

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            const content = (event.target?.result as string) || "";
            setLicenseTokenInput(content.trim());
            validateMutation.mutate(content.trim());
        };
        reader.readAsText(file);
    };

    const handleCopyFingerprint = () => {
        const fp = fingerprintData?.hardware_fingerprint || licenseStatus?.current_node_fingerprint;
        if (fp) {
            navigator.clipboard.writeText(fp);
            setCopiedFingerprint(true);
            setTimeout(() => setCopiedFingerprint(false), 3000);
        }
    };

    const isNodeOperable = Boolean(
        licenseStatus?.is_licensed &&
        licenseStatus?.signature_valid &&
        licenseStatus?.hardware_fingerprint_match &&
        licenseStatus?.status_code !== "EXPIRED"
    );

    const currentInst = institutions.find((i) => i.id === selectedInstId);

    const filteredModules = Object.entries(CBS_MODULE_DEFINITIONS).filter(([code, def]) => {
        const matchesCategory = moduleCategoryFilter === "ALL" || def.category === moduleCategoryFilter;
        const matchesSearch =
            code.toLowerCase().includes(moduleSearch.toLowerCase()) ||
            def.name.toLowerCase().includes(moduleSearch.toLowerCase()) ||
            def.desc.toLowerCase().includes(moduleSearch.toLowerCase());
        return matchesCategory && matchesSearch;
    });

    const pageContent = (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* ============================================================ */}
            {/* 1. HEADER HERO (Matching Accounts, Integrations, Dashboard)  */}
            {/* ============================================================ */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 bg-paper-2 p-6 rounded-card border border-rule shadow-card">
                <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-lg bg-accent-soft border border-accent/20 text-accent flex items-center justify-center shrink-0">
                        <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <h1 className="text-xl font-display font-semibold text-ink tracking-tight">
                                {t("Node Licensing & Cryptographic Authority")}
                            </h1>
                            <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                    isNodeOperable
                                        ? "bg-success/10 text-success border-success/30"
                                        : licenseStatus?.status_code === "GRACE_PERIOD"
                                        ? "bg-warning/10 text-warning border-warning/30"
                                        : "bg-error/10 text-error border-error/30"
                                }`}
                            >
                                <span className={`w-1.5 h-1.5 rounded-full ${isNodeOperable ? "bg-success" : "bg-error"}`} />
                                {statusLoading
                                    ? t("VERIFYING NODE...")
                                    : isNodeOperable
                                    ? t("NODE LICENSED · SECURE")
                                    : licenseStatus?.status_code === "GRACE_PERIOD"
                                    ? `${t("GRACE PERIOD")} (${licenseStatus?.grace_days_remaining}D)`
                                    : t("UNLICENSED · LOCKED")}
                            </span>
                        </div>
                        <p className="text-xs text-muted mt-1.5 flex items-center gap-2 flex-wrap">
                            <span>{t("Host cryptographic verification, authorized CBS modules, capacity quotas, and hardware node binding.")}</span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-accent-soft text-accent border border-accent/20">
                                {t("Appliance")} v2.4 LTS
                            </span>
                        </p>
                    </div>
                </div>

                {/* Top Actions & Controls */}
                <div className="flex flex-wrap items-center gap-3">
                    {/* Hardware Fingerprint Chip */}
                    <button
                        onClick={handleCopyFingerprint}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--panel-2)] hover:bg-[var(--surface)] border border-[var(--line)] text-slate-300 text-xs font-mono transition shadow-xs"
                        title={t("Click to copy host hardware fingerprint")}
                    >
                        {copiedFingerprint ? (
                            <Check className="w-3.5 h-3.5 text-success" />
                        ) : (
                            <Copy className="w-3.5 h-3.5 text-muted" />
                        )}
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                            {(fingerprintData?.hardware_fingerprint || licenseStatus?.current_node_fingerprint || "NODE-HW").slice(0, 10)}...
                        </span>
                        <span className="text-[10px] text-[var(--muted)] font-sans border-l border-[var(--line)] pl-2">
                            {copiedFingerprint ? t("Copied") : t("Copy")}
                        </span>
                    </button>

                    {/* Tenant Selector */}
                    {institutions.length > 1 && (
                        <div className="flex items-center gap-2 bg-[var(--panel-2)] border border-[var(--line)] px-3 py-1 rounded-xl text-xs">
                            <span className="text-[var(--muted)]">{t("Tenant:")}</span>
                            <select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                                className="bg-transparent text-white font-bold outline-none cursor-pointer py-1"
                            >
                                {institutions.map((inst) => (
                                    <option key={inst.id} value={inst.id} className="bg-[#0f1624] text-white">
                                        {inst.name} ({inst.code})
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}

                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => refetchStatus()}
                        className="text-xs flex items-center gap-1.5"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {t("Sync Status")}
                    </Button>

                    {isAuthorityStudioEnabled && (
                        <Button
                            size="sm"
                            onClick={() => setActiveTab("studio")}
                            className="text-xs flex items-center gap-1.5 bg-chrome hover:from-indigo-500 hover:to-blue-500 text-white font-bold shadow-md shadow-indigo-600/20"
                        >
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                                {t("Authority Studio")}
                        </Button>
                    )}
                </div>
            </div>

            {/* ============================================================ */}
            {/* 2. ACTION BANNER                                             */}
            {/* ============================================================ */}
            {actionBanner && (
                <div
                    className={`p-4 rounded-xl border flex items-center justify-between text-xs font-medium animate-fadeIn ${
                        actionBanner.type === "success"
                            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                            : actionBanner.type === "error"
                            ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                            : "bg-blue-500/10 border-blue-500/30 text-blue-300"
                    }`}
                >
                    <div className="flex items-center gap-2.5">
                        <span className="text-base">
                            {actionBanner.type === "success" ? "" : actionBanner.type === "error" ? "" : "ℹ"}
                        </span>
                        <span>{actionBanner.message}</span>
                    </div>
                    <button
                        onClick={() => setActionBanner(null)}
                        className="text-muted hover:text-white px-2 py-0.5 rounded text-xs"
                    >
                        
                    </button>
                </div>
            )}

            {/* ============================================================ */}
            {/* 3. METRIC KPI CARDS                                          */}
            {/* ============================================================ */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-5 bg-paper-2 border-rule shadow-card">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted">{t("License Edition")}</span>
                        <span className="w-9 h-9 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
                            <Building2 className="w-4 h-4" />
                        </span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-lg xl:text-xl font-display font-semibold tabular-nums break-words text-ink">{licenseStatus?.license_type || "COMMERCIAL"}</span>
                        <span className="text-xs text-accent font-bold bg-accent-soft px-2 py-0.5 rounded border border-accent/20">
                            {licenseStatus?.tier || "ENTERPRISE"}
                        </span>
                    </div>
                    <div className="mt-2 text-[11px] text-muted">
                        {licenseStatus?.environment ? `${t("Env:")} ${licenseStatus.environment.toUpperCase()}` : t("Production Cluster")}
                    </div>
                </Card>

                <Card className="p-5 bg-paper-2 border-rule shadow-card">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted">{t("Validity Countdown")}</span>
                        <span className="w-9 h-9 rounded-lg bg-success/10 text-success flex items-center justify-center">
                            <Clock3 className="w-4 h-4" />
                        </span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-lg xl:text-xl font-display font-semibold tabular-nums break-words text-ink">
                            {licenseStatus?.is_perpetual ? "PERPETUAL" : `${licenseStatus?.days_remaining ?? "—"}d`}
                        </span>
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                            licenseStatus?.is_perpetual || ((licenseStatus?.days_remaining ?? 0) > 30)
                                ? "bg-success/10 text-success border-success/20"
                                : "bg-warning/10 text-warning border-warning/20"
                        }`}>
                            {licenseStatus?.is_perpetual ? t("Permanent") : t("Active")}
                        </span>
                    </div>
                    <div className="mt-2 text-[11px] text-muted">
                        {licenseStatus?.valid_until ? `${t("Valid until:")} ${new Date(licenseStatus.valid_until).toLocaleDateString()}` : t("Permanent Enterprise License")}
                    </div>
                </Card>

                <Card className="p-5 bg-paper-2 border-rule shadow-card">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted">SHA-256 Signature</span>
                        <span className="w-9 h-9 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
                            <Fingerprint className="w-4 h-4" />
                        </span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className={`text-lg xl:text-xl font-display font-semibold tabular-nums break-words ${licenseStatus?.signature_valid ? "text-success" : "text-error"}`}>
                            {licenseStatus?.signature_valid ? "VERIFIED" : "UNVERIFIED"}
                        </span>
                    </div>
                    <div className="mt-2 text-[11px] text-muted flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${licenseStatus?.hardware_fingerprint_match ? "bg-success" : "bg-warning"}`} />
                        {licenseStatus?.hardware_fingerprint_match ? t("Hardware Bound Node") : t("Machine Verification Pending")}
                    </div>
                </Card>

                <Card className="p-5 bg-paper-2 border-rule shadow-card">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted">{t("Authorized Modules")}</span>
                        <span className="w-9 h-9 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
                            <Blocks className="w-4 h-4" />
                        </span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-lg xl:text-xl font-display font-semibold tabular-nums break-words text-ink">
                            {licenseStatus?.enabled_modules.length || 0}
                        </span>
                        <span className="text-xs text-muted font-medium">/ {t("21 Platform Modules")}</span>
                    </div>
                    <div className="mt-2 text-[11px] text-muted">
                        {t("Teller, CASA, Loans, Payments, GL, Reports, KYC")}
                    </div>
                </Card>
            </div>

            {/* ============================================================ */}
            {/* 4. NAVIGATION TABS                                           */}
            {/* ============================================================ */}
            <div className="flex border-b border-rule gap-2 overflow-x-auto text-xs font-semibold pb-2">
                <button
                    onClick={() => setActiveTab("overview")}
                    className={`px-4 py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "overview"
                            ? "bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/25"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)]"
                    }`}
                >
                    <Gauge className="w-3.5 h-3.5" />
                    {t("Overview & Quotas")}
                </button>
                {isAuthorityStudioEnabled && (
                    <button
                        onClick={() => setActiveTab("studio")}
                        className={`px-4 py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                            activeTab === "studio"
                                ? "bg-chrome text-white border-accent shadow-md shadow-indigo-600/25"
                                : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)]"
                        }`}
                    >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        {t("Sovereign Authority Studio")}
                    </button>
                )}
                <button
                    onClick={() => setActiveTab("audit")}
                    className={`px-4 py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "audit"
                            ? "bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/25"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)]"
                    }`}
                >
                    <Fingerprint className="w-3.5 h-3.5" />
                    {t("Token Verifier & Auditor")}
                </button>
                <button
                    onClick={() => setActiveTab("activate")}
                    className={`px-4 py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "activate"
                            ? "bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/25"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)]"
                    }`}
                >
                    <KeyRound className="w-3.5 h-3.5" />
                    {t("Activate & Bind")}
                </button>
                <button
                    onClick={() => setActiveTab("modules")}
                    className={`px-4 py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "modules"
                            ? "bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/25"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)]"
                    }`}
                >
                    <Blocks className="w-3.5 h-3.5" />
                    {t("Modules")} ({licenseStatus?.enabled_modules.length || 0}/21)
                </button>
                <button
                    onClick={() => setActiveTab("diagnostics")}
                    className={`px-4 py-2.5 rounded-xl border flex items-center gap-2 transition whitespace-nowrap ${
                        activeTab === "diagnostics"
                            ? "bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/25"
                            : "bg-[var(--panel)] border-[var(--line)] text-[var(--muted)] hover:text-white hover:bg-[var(--panel-2)]"
                    }`}
                >
                    <Activity className="w-3.5 h-3.5" />
                    {t("Node Diagnostics")}
                </button>
            </div>

            {/* ============================================================ */}
            {/* 5. TAB CONTENTS                                              */}
            {/* ============================================================ */}
            {statusLoading ? (
                <div className="p-16 text-center space-y-4 bg-[var(--panel)] rounded-2xl border border-[var(--line)]">
                    <Spinner label={t("Verifying Cryptographic Host Signature & Capacity Quotas...")} />
                </div>
            ) : (
                <>
                    {/* TAB 1: OVERVIEW & CAPACITY QUOTAS */}
                    {activeTab === "overview" && licenseStatus && (
                        <div className="space-y-6">
                            {/* Primary Certificate Card */}
                            <div className="relative overflow-hidden rounded-2xl p-6 bg-gradient-to-br from-[#101b35] via-[var(--panel)] to-[var(--panel-2)] border border-blue-500/30 shadow-lg space-y-6">
                                <div className="flex flex-wrap items-start justify-between gap-4">
                                    <div className="space-y-2">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-xs  font-extrabold  px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30">
                                                {licenseStatus.license_type} EDITION
                                            </span>
                                            <span className="text-xs  font-bold  px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                                                {licenseStatus.tier}
                                            </span>
                                            <span className="text-xs font-mono text-muted">
                                                ENV: {licenseStatus.environment}
                                            </span>
                                        </div>

                                        <h2 className="text-lg xl:text-xl font-bold tabular-nums break-words text-white tracking-tight">
                                            {licenseStatus.issued_to || currentInst?.name || "Licensed Financial Institution"}
                                        </h2>

                                        <div className="flex items-center gap-3 text-xs text-blue-300 font-mono flex-wrap">
                                            <span>License Key: <strong>{licenseStatus.license_key || "UNLICENSED-EVALUATION-KEY"}</strong></span>
                                            {licenseStatus.serial_number && (
                                                <span>• SN: <strong>{licenseStatus.serial_number}</strong></span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-col items-end gap-2">
                                        <span
                                            className={`inline-flex items-center gap-2 text-xs font-black px-4 py-1.5 rounded-full shadow-md ${
                                                licenseStatus.status_code === "ACTIVE"
                                                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                                    : licenseStatus.status_code === "GRACE_PERIOD"
                                                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                                    : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                            }`}
                                        >
                                            <span className="w-2.5 h-2.5 rounded-full bg-current animate-pulse" />
                                            {licenseStatus.status_label}
                                        </span>

                                        <span className="text-[11px] text-[var(--muted)]">
                                            Issuer: <strong>{licenseStatus.issuer || "Doez CBS Authority"}</strong>
                                        </span>
                                    </div>
                                </div>

                                {/* Security Badges Ribbon */}
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[var(--line)] text-xs">
                                    <div className="p-3.5 bg-black/20 rounded-xl border border-white/5">
                                        <span className="text-[10px] text-blue-300 block  font-bold">Validity Period</span>
                                        <span className="font-bold text-white text-sm mt-0.5 block">
                                            {licenseStatus.is_perpetual ? "Perpetual (No Expiry)" : licenseStatus.valid_until ? new Date(licenseStatus.valid_until).toLocaleDateString() : "—"}
                                        </span>
                                    </div>

                                    <div className="p-3.5 bg-black/20 rounded-xl border border-white/5">
                                        <span className="text-[10px] text-blue-300 block  font-bold">Countdown</span>
                                        <span className={`font-bold text-sm mt-0.5 block ${(licenseStatus.days_remaining ?? 31) <= 30 ? "text-amber-400" : "text-emerald-400"}`}>
                                            {licenseStatus.is_perpetual ? "∞ Permanent" : `${licenseStatus.days_remaining ?? 0} Days Active`}
                                        </span>
                                    </div>

                                    <div className="p-3.5 bg-black/20 rounded-xl border border-white/5">
                                        <span className="text-[10px] text-blue-300 block  font-bold">Cryptographic Signature</span>
                                        <span className={`font-bold text-sm mt-0.5 block ${licenseStatus.signature_valid ? "text-emerald-400" : "text-rose-400"}`}>
                                            {licenseStatus.signature_valid ? " SHA-256 Valid" : " Unverified Signature"}
                                        </span>
                                    </div>

                                    <div className="p-3.5 bg-black/20 rounded-xl border border-white/5">
                                        <span className="text-[10px] text-blue-300 block  font-bold">Node Hardware Lock</span>
                                        <span className={`font-bold text-sm mt-0.5 block ${licenseStatus.hardware_fingerprint_match ? "text-emerald-400" : "text-amber-400"}`}>
                                            {licenseStatus.hardware_fingerprint_match ? " Machine Bound" : " Unbound Node"}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Capacity Quota Consumption Meters */}
                            <div className="bg-[var(--panel)] rounded-2xl p-6 border border-[var(--line)] space-y-4 shadow-xs">
                                <div>
                                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
 {t("Licensed Capacity & Allocation Meters")}
                                    </h3>
                                    <p className="text-xs text-[var(--muted)]">
                                        {t("Real-time resource utilization tracking active branches, staff users, and customer entities.")}
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                    {/* Branches */}
                                    <div className="p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-slate-300"> {t("Operating Branches")}</span>
                                            <span className="font-mono font-black text-indigo-400">
                                                {licenseStatus.quota_usage.branches_count} / {licenseStatus.quota_usage.branches_unlimited ? "∞" : licenseStatus.quota_usage.max_branches}
                                            </span>
                                        </div>
                                        <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                                            <div
                                                className="bg-indigo-500 h-full rounded-full transition-colors duration-500"
                                                style={{
                                                    width: licenseStatus.quota_usage.branches_unlimited
                                                        ? "15%"
                                                        : `${Math.min(100, (licenseStatus.quota_usage.branches_count / (licenseStatus.quota_usage.max_branches || 1)) * 100)}%`,
                                                }}
                                            />
                                        </div>
                                        <span className="text-[10px] text-[var(--muted)] block">
                                            {licenseStatus.quota_usage.branches_unlimited ? t("Unlimited Branches") : t("Physical Branch Limit")}
                                        </span>
                                    </div>

                                    {/* Staff */}
                                    <div className="p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-slate-300"> {t("Active Staff Users")}</span>
                                            <span className="font-mono font-black text-blue-400">
                                                {licenseStatus.quota_usage.users_count} / {licenseStatus.quota_usage.users_unlimited ? "∞" : licenseStatus.quota_usage.max_users}
                                            </span>
                                        </div>
                                        <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                                            <div
                                                className="bg-blue-500 h-full rounded-full transition-colors duration-500"
                                                style={{
                                                    width: licenseStatus.quota_usage.users_unlimited
                                                        ? "20%"
                                                        : `${Math.min(100, (licenseStatus.quota_usage.users_count / (licenseStatus.quota_usage.max_users || 1)) * 100)}%`,
                                                }}
                                            />
                                        </div>
                                        <span className="text-[10px] text-[var(--muted)] block">
                                            {licenseStatus.quota_usage.users_unlimited ? t("Unlimited Seats") : t("Operator Seats")}
                                        </span>
                                    </div>

                                    {/* Accounts */}
                                    <div className="p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-slate-300">{t("Deposit & Loan Accounts")}</span>
                                            <span className="font-mono font-black text-emerald-400">
                                                {licenseStatus.quota_usage.accounts_count} / {licenseStatus.quota_usage.accounts_unlimited ? "∞" : licenseStatus.quota_usage.max_accounts}
                                            </span>
                                        </div>
                                        <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                                            <div
                                                className="bg-emerald-500 h-full rounded-full transition-colors duration-500"
                                                style={{
                                                    width: licenseStatus.quota_usage.accounts_unlimited
                                                        ? "25%"
                                                        : `${Math.min(100, (licenseStatus.quota_usage.accounts_count / (licenseStatus.quota_usage.max_accounts || 1)) * 100)}%`,
                                                }}
                                            />
                                        </div>
                                        <span className="text-[10px] text-[var(--muted)] block">
                                            {licenseStatus.quota_usage.accounts_unlimited ? t("Unlimited Ledgers") : t("Ledger Accounts Limit")}
                                        </span>
                                    </div>

                                    {/* Clients */}
                                    <div className="p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-slate-300">{t("Onboarded KYC Clients")}</span>
                                            <span className="font-mono font-black text-purple-400">
                                                {licenseStatus.quota_usage.clients_count} / {licenseStatus.quota_usage.clients_unlimited ? "∞" : licenseStatus.quota_usage.max_clients}
                                            </span>
                                        </div>
                                        <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                                            <div
                                                className="bg-purple-500 h-full rounded-full transition-colors duration-500"
                                                style={{
                                                    width: licenseStatus.quota_usage.clients_unlimited
                                                        ? "25%"
                                                        : `${Math.min(100, (licenseStatus.quota_usage.clients_count / (licenseStatus.quota_usage.max_clients || 1)) * 100)}%`,
                                                }}
                                            />
                                        </div>
                                        <span className="text-[10px] text-[var(--muted)] block">
                                            {licenseStatus.quota_usage.clients_unlimited ? "Unlimited KYC" : "Registered Customer Entities"}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 2: SOVEREIGN AUTHORITY STUDIO (PORT 8005) - VENDOR ONLY */}
                    {isAuthorityStudioEnabled && activeTab === "studio" && (
                        <LicenseAuthorityStudio
                            currentNodeFingerprint={fingerprintData?.hardware_fingerprint || licenseStatus?.current_node_fingerprint}
                            defaultInstitutionName={currentInst?.name || "Doez Commercial Bank"}
                            defaultInstitutionId={selectedInstId}
                            onDeployToCbs={(token) => {
                                activateMutation.mutate(token);
                            }}
                            onSendToAudit={(token) => {
                                setAuditTargetToken(token);
                                setActiveTab("audit");
                            }}
                        />
                    )}

                    {/* TAB 3: TOKEN AUDITOR & VERIFIER */}
                    {activeTab === "audit" && (
                        <LicenseAuditPanel
                            initialToken={auditTargetToken}
                            onDeployToCbs={(token) => {
                                activateMutation.mutate(token);
                            }}
                        />
                    )}

                    {/* TAB 4: ACTIVATE & BIND TOKEN */}
                    {activeTab === "activate" && (
                        <div className="space-y-6 max-w-4xl mx-auto">
                            {/* Shortcut card to Authority Studio (Vendor Only) */}
                            {isAuthorityStudioEnabled && (
                                <div className="p-4 bg-gradient-to-r from-indigo-950/60 via-[var(--panel)] to-blue-950/60 border border-accent/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-xs">
                                    <div className="flex items-center gap-3">
                                        <div>
                                            <span className="font-bold text-white block">{t("Need to mint a new cryptographic license or upgrade quotas?")}</span>
                                            <span className="text-[var(--muted)]">{t("Use the Sovereign Authority Studio to generate and sign custom HMAC-SHA256 licenses.")}</span>
                                        </div>
                                    </div>
                                    <Button
                                        size="sm"
                                        onClick={() => setActiveTab("studio")}
                                        className="text-xs bg-accent hover:bg-accent-hover text-white font-bold whitespace-nowrap self-start sm:self-auto shadow-sm"
                                    >
                                        {t("Open Authority Studio")}</Button>
                                </div>
                            )}

                            <div className="bg-[var(--panel)] rounded-2xl p-6 sm:p-8 border border-[var(--line)] space-y-6 shadow-xs">
                                <div className="space-y-1">
                                    <h2 className="text-lg font-bold text-white flex items-center gap-2">
 {t("Activate Cryptographic License Package")}
                                    </h2>
                                    <p className="text-xs text-[var(--muted)]">
                                        {t("Upload a signed")} <strong>.lic</strong> {t("certificate file or paste your armored license token to bind this server node.")}
                                    </p>
                                </div>

                                {/* Dropzone */}
                                <div className="border-2 border-dashed border-accent/40 hover:border-indigo-400 rounded-2xl p-8 text-center cursor-pointer transition bg-[var(--panel-2)]/60 relative group">
                                    <input
                                        type="file"
                                        accept=".lic,.txt,.json"
                                        onChange={handleFileUpload}
                                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                                    />
                                    <div className="space-y-2">
                                        <p className="text-sm font-bold text-white">
                                            {t("Click or Drag & Drop")} <strong>.lic</strong> {t("License Certificate")}
                                        </p>
                                        <p className="text-xs text-[var(--muted)]">
                                            {t("Doez CBS Cryptographic Armored Certificate File")}
                                        </p>
                                    </div>
                                </div>

                                {/* Text Token Area */}
                                <div className="space-y-2">
                                    <label className="text-xs font-bold text-slate-300 block">
                                        {t("Or Paste Armored Cryptographic License Token:")}
                                    </label>
                                    <textarea
                                        rows={5}
                                        value={licenseTokenInput}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setLicenseTokenInput(val);
                                            if (val.trim().length > 40) {
                                                validateMutation.mutate(val.trim());
                                            }
                                        }}
                                        placeholder="eyJhbGciOiJITUFDLVNIQTI1NiIsInR5cCI6IkRPRVotQ0JTLUxJQyIsInZlcnNpb24iOiIxLjAifQ..."
                                        className="w-full p-4 font-mono text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-emerald-400 placeholder:text-ink-2 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                                    />
                                </div>

                                {/* Decoded Token Preflight Preview */}
                                {validationPreview && (
                                    <div className="p-5 bg-black/20 border border-[var(--line)] rounded-xl space-y-4 shadow-xs">
                                        <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
                                            <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
                                                <span> {t("SHA-256 Signature Verified")}</span>
                                                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">
                                                    {t("Ready for Node Activation")}
                                                </span>
                                            </div>
                                            <span className="text-[11px] font-mono text-muted">
                                                SN: {validationPreview.payload.serial_number}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                            <div className="p-3 bg-paper-2/5 rounded-xl">
                                                <span className="text-[var(--muted)] text-[10px] block">{t("Licensed Entity")}</span>
                                                <span className="font-bold text-white">{validationPreview.payload.issued_to}</span>
                                            </div>
                                            <div className="p-3 bg-paper-2/5 rounded-xl">
                                                <span className="text-[var(--muted)] text-[10px] block">{t("Tier / Type")}</span>
                                                <span className="font-bold text-blue-300">
                                                    {validationPreview.payload.license_type} ({validationPreview.payload.tier})
                                                </span>
                                            </div>
                                            <div className="p-3 bg-paper-2/5 rounded-xl">
                                                <span className="text-[var(--muted)] text-[10px] block">{t("Validity")}</span>
                                                <span className="font-bold text-white">
                                                    {validationPreview.payload.valid_until ? new Date(validationPreview.payload.valid_until).toLocaleDateString() : t("Perpetual")}
                                                </span>
                                            </div>
                                            <div className="p-3 bg-paper-2/5 rounded-xl">
                                                <span className="text-[var(--muted)] text-[10px] block">{t("Modules Authorized")}</span>
                                                <span className="font-bold text-emerald-400">
                                                    {validationPreview.payload.enabled_modules?.length || 0} {t("Modules")}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* CTA Buttons */}
                                <div className="flex items-center justify-end gap-3 pt-2">
                                    <button
                                        onClick={() => {
                                            setLicenseTokenInput("");
                                            setValidationPreview(null);
                                        }}
                                        className="px-4 py-2 rounded-xl text-xs text-[var(--muted)] hover:text-white transition"
                                    >
                                        Clear Input
                                    </button>

                                    <Button
                                        onClick={() => activateMutation.mutate(licenseTokenInput.trim())}
                                        loading={activateMutation.isPending}
                                        disabled={!licenseTokenInput.trim()}
                                        className="bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs py-2.5 px-6 rounded-xl shadow-md shadow-blue-600/25"
                                    >
                                        Confirm & Bind to Node
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 3: MODULES & ENTITLEMENTS CATALOG */}
                    {activeTab === "modules" && licenseStatus && (
                        <div className="space-y-6">
                            {/* Search & Category Filter Toolbar */}
                            <div className="bg-[var(--panel)] rounded-2xl p-4 border border-[var(--line)] flex flex-col sm:flex-row items-center justify-between gap-4">
                                <div className="flex items-center gap-2 w-full sm:w-80 bg-[var(--panel-2)] border border-[var(--line)] rounded-xl px-3 py-2 text-xs">
                                    <input
                                        type="text"
                                        value={moduleSearch}
                                        onChange={(e) => setModuleSearch(e.target.value)}
                                        placeholder={t("Search banking modules...")}
                                        className="bg-transparent text-white outline-none w-full"
                                    />
                                </div>

                                <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto">
                                    {["ALL", "Core Operations", "Credit & Risk", "Accounting & Treasury", "Security & Governance"].map((cat) => (
                                        <button
                                            key={cat}
                                            onClick={() => setModuleCategoryFilter(cat)}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                                                moduleCategoryFilter === cat
                                                    ? "bg-blue-600 text-white"
                                                    : "bg-[var(--panel-2)] text-[var(--muted)] hover:text-white"
                                            }`}
                                        >
                                            {cat}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Modules Grid */}
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {filteredModules.map(([code, def]) => {
                                    const isLicensed = licenseStatus.enabled_modules.includes(code);
                                    return (
                                        <div
                                            key={code}
                                            className={`p-5 rounded-2xl border transition-colors flex items-start gap-4 ${
                                                isLicensed
                                                    ? "bg-[var(--panel)] border-[var(--line)] hover:border-blue-500/50 shadow-xs"
                                                    : "bg-[var(--panel)]/40 border-dashed border-slate-800 opacity-60"
                                            }`}
                                        >
                                            <div className="text-3xl p-3 rounded-2xl bg-[var(--panel-2)] border border-[var(--line)] flex items-center justify-center shrink-0">
                                                {def.icon}
                                            </div>

                                            <div className="space-y-1.5 flex-1 min-w-0">
                                                <div className="flex items-center justify-between gap-1">
                                                    <h4 className="text-xs font-bold text-white truncate">
                                                        {def.name}
                                                    </h4>
                                                    <span
                                                        className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                                                            isLicensed
                                                                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                                                : "bg-slate-800 text-muted border border-slate-700"
                                                        }`}
                                                    >
                                                        {isLicensed ? "ACTIVE" : "LOCKED"}
                                                    </span>
                                                </div>

                                                <p className="text-[11px] text-[var(--muted)] line-clamp-2 leading-relaxed">
                                                    {def.desc}
                                                </p>

                                                <div className="flex items-center justify-between text-[10px] text-blue-400 font-mono pt-1">
                                                    <span>CODE: {code}</span>
                                                    <span className="text-[var(--muted)]">{def.category}</span>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* TAB 4: NODE APPLIANCE DIAGNOSTICS */}
                    {activeTab === "diagnostics" && (
                        <div className="space-y-6 max-w-4xl mx-auto">
                            <div className="bg-[var(--panel)] rounded-2xl p-6 sm:p-8 border border-[var(--line)] space-y-6 shadow-xs">
                                <div className="space-y-1">
                                    <h2 className="text-lg font-bold text-white flex items-center gap-2">
 Host Appliance Hardware & Cryptography
                                    </h2>
                                    <p className="text-xs text-[var(--muted)]">
                                        Low-level hardware binding parameters and cryptographic signature telemetry.
                                    </p>
                                </div>

                                {/* Multi-Port Isolation Architecture Matrix */}
                                <div className="p-5 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] space-y-3">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-white flex items-center gap-2">
 Multi-Port Security Architecture Matrix
                                        </span>
                                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30">
                                            Strict Defense-in-Depth
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                                        <div className="p-3 bg-[var(--panel)] rounded-xl border border-[var(--line)] space-y-1">
                                            <div className="flex items-center justify-between">
                                                <span className="text-[var(--muted)] text-[10px]  font-bold">Core Banking (CBS)</span>
                                                <span className="font-mono text-emerald-400 font-extrabold text-[11px]">PORT 8000</span>
                                            </div>
                                            <span className="text-[11px] text-slate-300 block">Operational Banking Node</span>
                                            <span className="text-[10px] text-[var(--muted)] block">
                                                Restricted: Minting Disabled (Verifier Only)
                                            </span>
                                        </div>

                                        <div className="p-3 bg-[var(--panel)] rounded-xl border border-[var(--line)] space-y-1">
                                            <div className="flex items-center justify-between">
                                                <span className="text-[var(--muted)] text-[10px]  font-bold">Licensing Authority</span>
                                                <span className="font-mono text-blue-400 font-extrabold text-[11px]">PORT 8005</span>
                                            </div>
                                            <span className="text-[11px] text-slate-300 block">Sovereign KMS Engine</span>
                                            <span className="text-[10px] text-[var(--muted)] block">
                                                Holds Master SHA-256 Authority Seeds
                                            </span>
                                        </div>

                                        <div className="p-3 bg-[var(--panel)] rounded-xl border border-[var(--line)] space-y-1">
                                            <div className="flex items-center justify-between">
                                                <span className="text-[var(--muted)] text-[10px]  font-bold">Web Frontend / TLS</span>
                                                <span className="font-mono text-purple-400 font-extrabold text-[11px]">PORT 5173 / 443</span>
                                            </div>
                                            <span className="text-[11px] text-slate-300 block">Dedicated CBS Client</span>
                                            <span className="text-[10px] text-[var(--muted)] block">
                                                Isolated Core Banking UI
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                                    <div className="p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] space-y-1">
                                        <span className="text-[var(--muted)] block text-[10px]  font-bold">Node Hardware Fingerprint</span>
                                        <span className="font-mono text-emerald-400 font-bold break-all block">
                                            {fingerprintData?.hardware_fingerprint || licenseStatus?.current_node_fingerprint || "DA5675CF57A20560E122AD0F1F282443"}
                                        </span>
                                    </div>

                                    <div className="p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] space-y-1">
                                        <span className="text-[var(--muted)] block text-[10px]  font-bold">Signature Algorithm</span>
                                        <span className="font-mono text-blue-300 font-bold block">
                                            HMAC-SHA256 (Armored Base64 Claims)
                                        </span>
                                    </div>

                                    <div className="p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] space-y-1">
                                        <span className="text-[var(--muted)] block text-[10px]  font-bold">Enforcement Engine</span>
                                        <span className="font-semibold text-white block">
                                            Strict FastAPI HTTP 403 License Gating + React Route Interceptor
                                        </span>
                                    </div>

                                    <div className="p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] space-y-1">
                                        <span className="text-[var(--muted)] block text-[10px]  font-bold">Target Operating Environment</span>
                                        <span className="font-semibold text-white block">
                                            Debian 12 Bookworm / Ubuntu LTS On-Premise Appliance
                                        </span>
                                    </div>
                                </div>

                                <div className="p-4 bg-blue-500/10 rounded-xl border border-blue-500/20 text-xs text-blue-200 space-y-2">
                                    <p className="font-bold flex items-center gap-1.5">
 Port Separation & Security Enforcement Policy:
                                    </p>
                                    <ul className="list-disc pl-5 space-y-1 text-slate-300 text-[11px]">
                                        <li><strong>Port Isolation:</strong> Core Banking on Port 8000 does not possess license minting privileges. It is strictly a verifier node.</li>
                                        <li><strong>Authority Segregation:</strong> The License Generation Authority runs on Port 8005, protected by master signing seeds and authority keys.</li>
                                        <li><strong>Hardware Locking:</strong> Licenses are cryptographically bound to host CPU ID, MAC hashes, and node fingerprints.</li>
                                        <li><strong>Tamper Proof:</strong> Any tampering with payload claims or limits invalidates the cryptographic signature immediately.</li>
                                    </ul>
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );

    if (standalone) {
        return (
            <div className="min-h-screen bg-paper text-ink flex flex-col font-sans p-6">
                <header className="h-16 border-b border-rule bg-paper-2 px-6 flex items-center justify-between gap-4 rounded-card mb-6 shadow-sm">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-chrome text-chrome-ink flex items-center justify-center text-sm font-bold">DC</div>
                        <div>
                            <span className="font-bold text-sm text-ink">Doez CBS Appliance Portal</span>
                            <p className="text-xs text-muted">Node Cryptographic Verification</p>
                        </div>
                    </div>
                    <button
                        onClick={() => navigate("/login")}
                        className="btn btn--primary text-xs"
                    >
                        Return to Sign In</button>
                </header>
                <div className="max-w-[1600px] w-full mx-auto">
                    {pageContent}
                </div>
            </div>
        );
    }

    return pageContent;
};
