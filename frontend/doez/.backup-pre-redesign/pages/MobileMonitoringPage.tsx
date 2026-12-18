import React, { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    MobileMonitoringAPI,
    type MobileDevice,
    type MobileActivityLog,
    type MobileSecurityAlert,
    type MobileChannelConfig,
} from "../api/mobile";
import { InstitutionAPI } from "../api/institution";
import { ClientAPI } from "../api/clients";
import { formatErrorMessage } from "../api/client";
import { useAuth, useBalancePrivacy, toast } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import {
    Badge,
    Button,
    Card,
    Empty,
    Field,
    Input,
    Modal,
    Select,
    Spinner,
    MotionCard,
    StaggerContainer,
    StaggerItem,
} from "../components/ui";

type ActiveTab = "overview" | "transactions" | "devices" | "security" | "config";

const normalizeTxnStatus = (status?: string | null): string => {
    const s = (status || "COMPLETED").toUpperCase();
    return s === "SUCCESS" ? "COMPLETED" : s;
};

export const MobileMonitoringPage: React.FC = () => {
    const qc = useQueryClient();
    const { user } = useAuth();
    const { formatBalance } = useBalancePrivacy();
    const { isAdmin, hasAnyPermission } = usePermissions();

    const canManageMobile =
        isAdmin ||
        hasAnyPermission([
            "MOBILE_MONITORING_MANAGE",
            "MOBILE_DEVICE_MANAGE",
            "SYSTEM_INTEGRATION_UPDATE",
            "INTEGRATION_INTEGRATION_UPDATE",
            "SYSTEM_SYSTEMSETTING_UPDATE",
            "SECURITY_USER_UPDATE",
        ]);

    const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
    const [deviceStatusFilter, setDeviceStatusFilter] = useState<string>("ALL");
    const [deviceOsFilter, setDeviceOsFilter] = useState<string>("ALL");
    const [deviceSearch, setDeviceSearch] = useState<string>("");

    const [logTypeFilter, setLogTypeFilter] = useState<string>("ALL");
    const [logStatusFilter, setLogStatusFilter] = useState<string>("ALL");
    const [txnSearch, setTxnSearch] = useState<string>("");
    const [selectedTransaction, setSelectedTransaction] = useState<MobileActivityLog | null>(null);

    const [alertStatusFilter, setAlertStatusFilter] = useState<string>("ALL");
    const [alertSeverityFilter, setAlertSeverityFilter] = useState<string>("ALL");

    // Modals
    const [showRegisterDeviceModal, setShowRegisterDeviceModal] = useState(false);
    const [showSimulateLogModal, setShowSimulateLogModal] = useState(false);
    const [selectedAlertForResolve, setSelectedAlertForResolve] = useState<MobileSecurityAlert | null>(null);
    const [resolveNotes, setResolveNotes] = useState("");
    const [resolveBlockDevice, setResolveBlockDevice] = useState(false);

    // Institution selector
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });
    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );
    const institutionId = selectedInstId || (institutions[0]?.id ?? "");

    useEffect(() => {
        if (!selectedInstId && institutions[0]?.id) {
            setSelectedInstId(institutions[0].id);
        }
    }, [institutions, selectedInstId]);

    // Queries
    const { data: overview, isLoading: loadingOverview } = useQuery({
        queryKey: ["mobile-overview", institutionId],
        queryFn: () => MobileMonitoringAPI.getOverview(institutionId),
        enabled: !!institutionId,
        refetchInterval: 15000,
    });

    const { data: devices = [], isLoading: loadingDevices } = useQuery({
        queryKey: ["mobile-devices", institutionId, deviceStatusFilter, deviceOsFilter, deviceSearch],
        queryFn: () =>
            MobileMonitoringAPI.listDevices({
                institution_id: institutionId,
                status_code: deviceStatusFilter,
                os_platform: deviceOsFilter,
                search: deviceSearch || undefined,
            }),
        enabled: !!institutionId,
        refetchInterval: 15000,
    });

    const { data: logs = [], isLoading: loadingLogs } = useQuery({
        queryKey: ["mobile-logs", institutionId, logTypeFilter, logStatusFilter],
        queryFn: () =>
            MobileMonitoringAPI.listLogs({
                institution_id: institutionId,
                activity_type: logTypeFilter,
                status_code: logStatusFilter,
                limit: 150,
            }),
        enabled: !!institutionId,
        refetchInterval: 15000,
    });

    const filteredLogs = useMemo(() => {
        if (!txnSearch.trim()) return logs;
        const q = txnSearch.toLowerCase().trim();
        return logs.filter(
            (l) =>
                (l.reference_number || "").toLowerCase().includes(q) ||
                (l.client_name || "").toLowerCase().includes(q) ||
                (l.account_number || "").toLowerCase().includes(q) ||
                (l.beneficiary_name || "").toLowerCase().includes(q) ||
                (l.beneficiary_account || "").toLowerCase().includes(q) ||
                (l.narration || "").toLowerCase().includes(q) ||
                (l.activity_type || "").toLowerCase().includes(q)
        );
    }, [logs, txnSearch]);

    const { data: alerts = [], isLoading: loadingAlerts } = useQuery({
        queryKey: ["mobile-alerts", institutionId, alertStatusFilter, alertSeverityFilter],
        queryFn: () =>
            MobileMonitoringAPI.listAlerts({
                institution_id: institutionId,
                status_code: alertStatusFilter,
                severity: alertSeverityFilter,
            }),
        enabled: !!institutionId,
        refetchInterval: 15000,
    });

    const { data: clients = [] } = useQuery({
        queryKey: ["clients", institutionId],
        queryFn: () => ClientAPI.list({ institution_id: institutionId, limit: 500 }),
        enabled: !!institutionId,
    });

    // Config Form State
    const [configForm, setConfigForm] = useState<Partial<MobileChannelConfig>>({});
    useEffect(() => {
        if (overview?.config) {
            setConfigForm(overview.config);
        }
    }, [overview?.config]);

    // New Device Form
    const [newDeviceForm, setNewDeviceForm] = useState({
        client_id: "",
        phone_number: "+250 788 ",
        device_name: "",
        device_model: "Samsung Galaxy S24",
        os_platform: "ANDROID",
        os_version: "14.0",
        app_version: "3.4.2",
        biometric_enabled: true,
        is_trusted: true,
        network_carrier: "MTN Rwanda",
        last_location: "Kigali, Rwanda",
    });

    // Simulate Mobile Transaction Form
    const [simForm, setSimForm] = useState({
        device_id: "",
        activity_type: "P2P_TRANSFER",
        endpoint: "/api/mobile/v1/transfers/p2p",
        http_status: 200,
        latency_ms: 88,
        amount: 75000,
        fee_amount: 500,
        currency_code: "RWF",
        direction: "DEBIT",
        beneficiary_name: "Marie Claire Uwase",
        beneficiary_account: "1000492817",
        narration: "Mobile App P2P Transfer",
        status_code: "COMPLETED",
        risk_score: 10,
    });

    const invalidateAll = () => {
        qc.invalidateQueries({ queryKey: ["mobile-overview"] });
        qc.invalidateQueries({ queryKey: ["mobile-devices"] });
        qc.invalidateQueries({ queryKey: ["mobile-logs"] });
        qc.invalidateQueries({ queryKey: ["mobile-alerts"] });
    };

    const updateConfigMut = useMutation({
        mutationFn: (payload: Partial<MobileChannelConfig>) =>
            MobileMonitoringAPI.updateConfig(payload, institutionId),
        onSuccess: () => {
            invalidateAll();
            toast.success("Mobile Channel Configuration Saved", "App version rules, transaction limits, and feature flags updated.");
        },
        onError: (err) => toast.error("Update Failed", formatErrorMessage(err)),
    });

    const deviceActionMut = useMutation({
        mutationFn: ({ id, action, reason }: { id: string; action: string; reason?: string }) =>
            MobileMonitoringAPI.deviceAction(id, action, reason),
        onSuccess: (res, vars) => {
            invalidateAll();
            toast.success(
                "Device Action Applied",
                `Action '${vars.action}' executed on ${res.device_name} (${res.device_model}).`
            );
        },
        onError: (err) => toast.error("Action Failed", formatErrorMessage(err)),
    });

    const registerDeviceMut = useMutation({
        mutationFn: () =>
            MobileMonitoringAPI.registerDevice({
                institution_id: institutionId,
                client_id: newDeviceForm.client_id || undefined,
                phone_number: newDeviceForm.phone_number,
                device_name: newDeviceForm.device_name || "Customer Mobile Handset",
                device_model: newDeviceForm.device_model,
                os_platform: newDeviceForm.os_platform,
                os_version: newDeviceForm.os_version,
                app_version: newDeviceForm.app_version,
                biometric_enabled: newDeviceForm.biometric_enabled,
                is_trusted: newDeviceForm.is_trusted,
                network_carrier: newDeviceForm.network_carrier,
                last_location: newDeviceForm.last_location,
            }),
        onSuccess: (res) => {
            invalidateAll();
            setShowRegisterDeviceModal(false);
            toast.success("Device Registered", `Bound ${res.device_name} (${res.device_fingerprint}) to ${res.client_name}.`);
        },
        onError: (err) => toast.error("Registration Failed", formatErrorMessage(err)),
    });

    const simulateLogMut = useMutation({
        mutationFn: () =>
            MobileMonitoringAPI.recordLog({
                institution_id: institutionId,
                device_id: simForm.device_id || undefined,
                activity_type: simForm.activity_type,
                endpoint: simForm.endpoint,
                http_method:
                    simForm.activity_type === "BALANCE_INQUIRY" || simForm.activity_type === "MINI_STATEMENT"
                        ? "GET"
                        : "POST",
                http_status: simForm.status_code === "FAILED" ? 400 : Number(simForm.http_status),
                latency_ms: Number(simForm.latency_ms),
                amount: simForm.amount > 0 ? Number(simForm.amount) : undefined,
                fee_amount: Number(simForm.fee_amount || 0),
                currency_code: simForm.currency_code,
                direction: simForm.direction,
                beneficiary_name: simForm.beneficiary_name,
                beneficiary_account: simForm.beneficiary_account,
                narration: simForm.narration,
                status_code: simForm.status_code,
                risk_score: Number(simForm.risk_score),
            }),
        onSuccess: (res) => {
            invalidateAll();
            setShowSimulateLogModal(false);
            toast.success(
                "Mobile Transaction Recorded",
                `Logged ${res.activity_type} (${res.reference_number}) with status ${res.status_code}.`
            );
        },
        onError: (err) => toast.error("Failed to Record Telemetry", formatErrorMessage(err)),
    });

    const updateTxnStatusMut = useMutation({
        mutationFn: ({ id, status_code, notes }: { id: string; status_code: string; notes?: string }) =>
            MobileMonitoringAPI.updateTransactionStatus(id, { status_code, notes }),
        onSuccess: (res) => {
            invalidateAll();
            setSelectedTransaction(res);
            toast.success(
                "Mobile Transaction Status Updated",
                `Transaction ${res.reference_number} is now ${res.status_code}.`
            );
        },
        onError: (err) => toast.error("Status Update Failed", formatErrorMessage(err)),
    });

    const resolveAlertMut = useMutation({
        mutationFn: () => {
            if (!selectedAlertForResolve) throw new Error("No alert selected");
            return MobileMonitoringAPI.resolveAlert(selectedAlertForResolve.id, {
                status_code: resolveBlockDevice ? "DEVICE_BLOCKED" : "RESOLVED",
                resolution_notes: resolveNotes,
                block_device: resolveBlockDevice,
            });
        },
        onSuccess: () => {
            invalidateAll();
            setSelectedAlertForResolve(null);
            setResolveNotes("");
            setResolveBlockDevice(false);
            toast.success("Security Alert Updated", "Alert status and device security posture have been updated.");
        },
        onError: (err) => toast.error("Resolution Failed", formatErrorMessage(err)),
    });

    const renderOsBadge = (os?: string | null) => {
        const key = (os || "").toUpperCase();
        if (key === "IOS") {
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-900 text-white">
                    <span>🍎</span> iOS
                </span>
            );
        }
        if (key === "HARMONYOS") {
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                    <span>🌐</span> HarmonyOS
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                <span>🤖</span> Android
            </span>
        );
    };

    const renderDeviceStatusBadge = (d: MobileDevice) => {
        if (d.status_code === "SUSPENDED") {
            return <Badge color="red">🚫 SUSPENDED</Badge>;
        }
        if (d.status_code === "LOCKED") {
            return <Badge color="yellow">🔒 PIN LOCKED</Badge>;
        }
        return <Badge color="green">✓ ACTIVE</Badge>;
    };

    const renderTxnStatusBadge = (status?: string | null) => {
        const st = normalizeTxnStatus(status);
        switch (st) {
            case "COMPLETED":
                return <Badge color="green">✓ COMPLETED</Badge>;
            case "PENDING":
                return <Badge color="yellow">⏳ PENDING</Badge>;
            case "PROCESSING":
                return <Badge color="blue">⚙️ PROCESSING</Badge>;
            case "FAILED":
                return <Badge color="red">✕ FAILED</Badge>;
            case "REVERSED":
                return <Badge color="gray">↩️ REVERSED</Badge>;
            default:
                return <Badge color="gray">{st}</Badge>;
        }
    };

    const curr = overview?.config?.currency_code || "RWF";

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Page Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-5 sm:p-6 rounded-2xl shadow-lg border border-slate-800">
                <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                            Digital Channels Telemetry
                        </span>
                        {overview?.config?.maintenance_mode ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-rose-500/30 text-rose-200 border border-rose-400/40 animate-pulse">
                                ⚠️ Maintenance Kill-Switch Active
                            </span>
                        ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                                ● Mobile Gateway Online
                            </span>
                        )}
                    </div>
                    <h1 className="text-xl sm:text-2xl font-black tracking-tight flex items-center gap-2.5">
                        <span>📱 Mobile Banking App Monitoring & Transactions</span>
                    </h1>
                    <p className="text-xs text-slate-300 max-w-3xl">
                        Live mobile app transactions and settlement status, customer device bindings, API microservice latency, root/jailbreak fraud detection, and app version governance.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    {institutions.length > 1 && (
                        <Select
                            value={selectedInstId}
                            onChange={(e) => setSelectedInstId(e.target.value)}
                            className="text-xs py-1.5 bg-slate-800 text-white border-slate-700"
                        >
                            {institutions.map((i) => (
                                <option key={i.id} value={i.id}>
                                    {i.name}
                                </option>
                            ))}
                        </Select>
                    )}

                    <Button
                        variant="secondary"
                        onClick={() => {
                            MobileMonitoringAPI.seedSampleTelemetry(institutionId).then(() => {
                                invalidateAll();
                                toast.success(
                                    "Live Telemetry Synchronized",
                                    "Synchronized real CBS transactions, customer devices, API access logs, and security events."
                                );
                            });
                        }}
                        className="text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border-white/20"
                    >
                        🔄 Sync Live Telemetry
                    </Button>

                    {canManageMobile && (
                        <Button
                            variant="primary"
                            onClick={() => setShowRegisterDeviceModal(true)}
                            className="text-xs font-bold !bg-indigo-600 hover:!bg-indigo-500 shadow-md"
                        >
                            + Bind Customer Device
                        </Button>
                    )}
                </div>
            </div>

            {/* KPI Summary Strip */}
            <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Settled Volume</span>
                            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center text-sm">💸</span>
                        </div>
                        <p className="text-lg font-black text-emerald-700 mt-2 font-mono truncate">
                            {formatBalance(overview?.total_transaction_volume ?? 0, curr)}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                            ✓ {overview?.successful_transactions ?? 0} completed txns
                        </p>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Pending / In-Flight</span>
                            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center text-sm">⏳</span>
                        </div>
                        <p className="text-2xl font-black text-amber-600 mt-2">
                            {overview?.pending_transactions ?? 0}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 font-mono truncate">
                            Vol: {formatBalance(overview?.pending_transaction_volume ?? 0, curr)}
                        </p>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Failed / Reversed</span>
                            <span className="w-8 h-8 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center text-sm">✕</span>
                        </div>
                        <p className="text-2xl font-black text-rose-600 mt-2">
                            {(overview?.failed_transactions ?? 0) + (overview?.reversed_transactions ?? 0)}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                            ✕ {overview?.failed_transactions ?? 0} failed · ↩️ {overview?.reversed_transactions ?? 0} reversed
                        </p>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Registered Devices</span>
                            <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center text-sm">📱</span>
                        </div>
                        <p className="text-2xl font-black text-slate-900 mt-2">
                            {overview?.total_registered_devices ?? 0}
                        </p>
                        <p className="text-[11px] text-emerald-600 font-semibold mt-0.5">
                            🟢 {overview?.active_sessions_count ?? 0} live sessions
                        </p>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">API Latency & SLA</span>
                            <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center text-sm">⚡</span>
                        </div>
                        <p className="text-2xl font-black text-teal-700 mt-2 font-mono">
                            {overview?.avg_api_latency_ms ?? 0} ms
                        </p>
                        <p className="text-[11px] text-emerald-600 font-semibold mt-0.5">
                            {overview?.api_success_rate ?? 100}% HTTP 2xx SLA
                        </p>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Security Alerts</span>
                            <span className="w-8 h-8 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center text-sm">🛡️</span>
                        </div>
                        <p className="text-2xl font-black text-rose-600 mt-2">
                            {overview?.open_security_alerts ?? 0}
                        </p>
                        <p className="text-[11px] text-rose-600 font-semibold mt-0.5">
                            {overview?.critical_security_alerts ?? 0} critical · {overview?.rooted_flagged_devices ?? 0} rooted
                        </p>
                    </MotionCard>
                </StaggerItem>
            </StaggerContainer>

            {/* Navigation Tabs */}
            <div className="flex gap-1 border-b border-slate-200 overflow-x-auto text-xs sm:text-sm">
                {[
                    { id: "overview", label: "Overview & Live Transactions", icon: "📊" },
                    { id: "transactions", label: "Mobile App Transactions & Status", icon: "💸", count: logs.length },
                    { id: "devices", label: "Registered Devices & Sessions", icon: "📱", count: devices.length },
                    { id: "security", label: "Security & Fraud Alerts", icon: "🛡️", count: overview?.open_security_alerts || 0 },
                    { id: "config", label: "App Versions, Limits & Kill-Switch", icon: "⚙️" },
                ].map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id as ActiveTab)}
                        className={`px-4 py-3 font-semibold border-b-2 transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                            activeTab === t.id
                                ? "border-indigo-600 text-indigo-600 bg-indigo-50/40"
                                : "border-transparent text-slate-600 hover:text-slate-900"
                        }`}
                    >
                        <span>{t.icon}</span>
                        <span>{t.label}</span>
                        {typeof t.count === "number" && (
                            <span
                                className={`px-1.5 py-0.5 rounded-full text-[11px] font-mono ${
                                    activeTab === t.id ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-600"
                                }`}
                            >
                                {t.count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* TAB 1: OVERVIEW & LIVE MOBILE TRANSACTIONS */}
            {activeTab === "overview" && (
                <div className="space-y-6">
                    {loadingOverview ? (
                        <div className="p-12 flex justify-center">
                            <Spinner />
                        </div>
                    ) : (
                        <>
                            {/* Live Mobile App Transactions & Status Feed on Overview */}
                            <Card className="p-5 bg-white border border-slate-200/90 shadow-xs space-y-4">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                            <span>💸 Live Mobile Banking App Transactions & Status</span>
                                        </h3>
                                        <p className="text-xs text-slate-500">
                                            Real-time financial transactions initiated from customer mobile devices with settlement status
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        {[
                                            { label: "Completed", count: overview?.status_breakdown?.COMPLETED ?? overview?.successful_transactions ?? 0, color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
                                            { label: "Pending", count: overview?.status_breakdown?.PENDING ?? 0, color: "bg-amber-50 text-amber-800 border-amber-200" },
                                            { label: "Processing", count: overview?.status_breakdown?.PROCESSING ?? 0, color: "bg-blue-50 text-blue-700 border-blue-200" },
                                            { label: "Failed", count: overview?.status_breakdown?.FAILED ?? overview?.failed_transactions ?? 0, color: "bg-rose-50 text-rose-700 border-rose-200" },
                                            { label: "Reversed", count: overview?.status_breakdown?.REVERSED ?? overview?.reversed_transactions ?? 0, color: "bg-slate-100 text-slate-700 border-slate-300" },
                                        ].map((s) => (
                                            <span
                                                key={s.label}
                                                className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${s.color}`}
                                            >
                                                {s.label}: {s.count}
                                            </span>
                                        ))}
                                        <Button
                                            size="sm"
                                            variant="secondary"
                                            onClick={() => setActiveTab("transactions")}
                                            className="text-xs"
                                        >
                                            View All Mobile Transactions →
                                        </Button>
                                    </div>
                                </div>

                                <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                        <thead className="bg-slate-50 text-slate-600 uppercase font-semibold">
                                            <tr>
                                                <th className="px-3 py-2.5">Ref & Time</th>
                                                <th className="px-3 py-2.5">Customer & Source Account</th>
                                                <th className="px-3 py-2.5">Type</th>
                                                <th className="px-3 py-2.5">Beneficiary / Counterparty</th>
                                                <th className="px-3 py-2.5 text-right">Amount</th>
                                                <th className="px-3 py-2.5 text-right">Fee</th>
                                                <th className="px-3 py-2.5 text-center">Transaction Status</th>
                                                <th className="px-3 py-2.5 text-right">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {(overview?.recent_transactions || []).map((tx) => (
                                                <tr key={tx.id} className="hover:bg-slate-50/80 transition">
                                                    <td className="px-3 py-2.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedTransaction(tx)}
                                                            className="font-mono font-bold text-indigo-600 hover:underline cursor-pointer"
                                                        >
                                                            {tx.reference_number}
                                                        </button>
                                                        <p className="text-[10px] text-slate-400">
                                                            {tx.created_at ? new Date(tx.created_at).toLocaleTimeString() : "—"}
                                                        </p>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <p className="font-semibold text-slate-900">{tx.client_name || "Mobile Customer"}</p>
                                                        <p className="font-mono text-[11px] text-slate-500">Acct: {tx.account_number || "—"}</p>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                            {tx.activity_type.replace(/_/g, " ")}
                                                        </span>
                                                        <span
                                                            className={`ml-1.5 text-[10px] font-bold ${
                                                                tx.direction === "CREDIT" ? "text-emerald-600" : "text-slate-500"
                                                            }`}
                                                        >
                                                            ({tx.direction || "DEBIT"})
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <p className="font-medium text-slate-800">{tx.beneficiary_name || "Counterparty"}</p>
                                                        <p className="font-mono text-[11px] text-slate-500">{tx.beneficiary_account || "—"}</p>
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                                                        {tx.amount ? formatBalance(tx.amount, tx.currency_code || curr) : "—"}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right font-mono text-slate-500">
                                                        {tx.fee_amount ? formatBalance(tx.fee_amount, tx.currency_code || curr) : "0"}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-center">
                                                        {renderTxnStatusBadge(tx.status_code)}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right">
                                                        <Button
                                                            size="xs"
                                                            variant="ghost"
                                                            onClick={() => setSelectedTransaction(tx)}
                                                            className="text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[11px]"
                                                        >
                                                            Details
                                                        </Button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </Card>

                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                {/* Microservice Endpoint Health Table */}
                                <Card className="lg:col-span-2 p-5 bg-white border border-slate-200/90 shadow-xs space-y-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <h3 className="text-sm font-bold text-slate-900">Mobile API Microservice Health & Latency</h3>
                                            <p className="text-xs text-slate-500">Live response time and HTTP availability across mobile banking endpoints</p>
                                        </div>
                                        <Badge color="green">GATEWAY HEALTHY</Badge>
                                    </div>

                                    <div className="overflow-x-auto">
                                        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                            <thead className="bg-slate-50 text-slate-600 uppercase font-semibold">
                                                <tr>
                                                    <th className="px-3 py-2.5">Service / Endpoint</th>
                                                    <th className="px-3 py-2.5 text-right">Calls</th>
                                                    <th className="px-3 py-2.5 text-right">Avg Latency</th>
                                                    <th className="px-3 py-2.5 text-right">Success Rate</th>
                                                    <th className="px-3 py-2.5 text-center">Health</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {(overview?.endpoint_metrics || []).map((m) => (
                                                    <tr key={m.endpoint} className="hover:bg-slate-50/80">
                                                        <td className="px-3 py-2.5">
                                                            <p className="font-semibold text-slate-900">{m.service_name}</p>
                                                            <p className="font-mono text-[11px] text-indigo-600">{m.endpoint}</p>
                                                        </td>
                                                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-700">
                                                            {m.requests_count}
                                                        </td>
                                                        <td className="px-3 py-2.5 text-right font-mono">
                                                            <span
                                                                className={`px-2 py-0.5 rounded font-bold ${
                                                                    m.avg_latency_ms < 120
                                                                        ? "bg-emerald-50 text-emerald-700"
                                                                        : m.avg_latency_ms < 220
                                                                        ? "bg-amber-50 text-amber-700"
                                                                        : "bg-rose-50 text-rose-700"
                                                                }`}
                                                            >
                                                                {m.avg_latency_ms} ms
                                                            </span>
                                                        </td>
                                                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">
                                                            {m.success_rate}%
                                                        </td>
                                                        <td className="px-3 py-2.5 text-center">
                                                            <Badge color={m.status === "HEALTHY" ? "green" : "yellow"}>
                                                                {m.status}
                                                            </Badge>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </Card>

                                {/* Platform & Channel Activity Breakdown */}
                                <div className="space-y-6">
                                    <Card className="p-5 bg-white border border-slate-200/90 shadow-xs space-y-4">
                                        <h3 className="text-sm font-bold text-slate-900">Mobile OS Distribution</h3>
                                        <div className="space-y-3 text-xs">
                                            {[
                                                {
                                                    label: "🤖 Google Android",
                                                    count: overview?.android_count || 0,
                                                    color: "bg-emerald-500",
                                                },
                                                {
                                                    label: "🍎 Apple iOS",
                                                    count: overview?.ios_count || 0,
                                                    color: "bg-slate-900",
                                                },
                                                {
                                                    label: "🌐 Huawei HarmonyOS",
                                                    count: overview?.harmony_count || 0,
                                                    color: "bg-rose-500",
                                                },
                                            ].map((os) => {
                                                const total = Math.max(overview?.total_registered_devices || 1, 1);
                                                const pct = Math.round((os.count / total) * 100);
                                                return (
                                                    <div key={os.label} className="space-y-1">
                                                        <div className="flex justify-between font-semibold text-slate-700">
                                                            <span>{os.label}</span>
                                                            <span>
                                                                {os.count} devices ({pct}%)
                                                            </span>
                                                        </div>
                                                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                                            <div
                                                                className={`h-full ${os.color} rounded-full`}
                                                                style={{ width: `${pct}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </Card>

                                    <Card className="p-5 bg-white border border-slate-200/90 shadow-xs space-y-3">
                                        <h3 className="text-sm font-bold text-slate-900">Channel Activity Mix</h3>
                                        <div className="space-y-2 text-xs">
                                            {Object.entries(overview?.activity_breakdown || {}).map(([act, count]) => (
                                                <div
                                                    key={act}
                                                    className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-slate-50 border border-slate-200/70"
                                                >
                                                    <span className="font-mono font-semibold text-slate-700">
                                                        {act.replace(/_/g, " ")}
                                                    </span>
                                                    <span className="px-2 py-0.5 rounded-full font-mono font-bold bg-indigo-100 text-indigo-700">
                                                        {count}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </Card>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* TAB 2: MOBILE APP TRANSACTIONS & STATUS */}
            {activeTab === "transactions" && (
                <Card className="p-5 bg-white border border-slate-200/90 shadow-xs space-y-4">
                    {/* Status Filter Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                        {[
                            { key: "ALL", label: "All Mobile Txns", count: overview?.total_mobile_transactions ?? logs.length, tone: "border-slate-200 bg-slate-50 text-slate-800" },
                            { key: "COMPLETED", label: "✓ Completed", count: overview?.status_breakdown?.COMPLETED ?? overview?.successful_transactions ?? 0, tone: "border-emerald-200 bg-emerald-50/70 text-emerald-800" },
                            { key: "PENDING", label: "⏳ Pending", count: overview?.status_breakdown?.PENDING ?? 0, tone: "border-amber-200 bg-amber-50/70 text-amber-800" },
                            { key: "PROCESSING", label: "⚙️ Processing", count: overview?.status_breakdown?.PROCESSING ?? 0, tone: "border-blue-200 bg-blue-50/70 text-blue-800" },
                            { key: "FAILED", label: "✕ Failed", count: overview?.status_breakdown?.FAILED ?? overview?.failed_transactions ?? 0, tone: "border-rose-200 bg-rose-50/70 text-rose-800" },
                            { key: "REVERSED", label: "↩️ Reversed", count: overview?.status_breakdown?.REVERSED ?? overview?.reversed_transactions ?? 0, tone: "border-slate-300 bg-slate-100 text-slate-700" },
                        ].map((st) => (
                            <button
                                key={st.key}
                                type="button"
                                onClick={() => setLogStatusFilter(st.key)}
                                className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                                    logStatusFilter === st.key
                                        ? "ring-2 ring-indigo-600 border-indigo-600 bg-indigo-50/60"
                                        : st.tone
                                }`}
                            >
                                <p className="text-[11px] font-bold uppercase tracking-wider">{st.label}</p>
                                <p className="text-xl font-black mt-0.5 font-mono">{st.count}</p>
                            </button>
                        ))}
                    </div>

                    {/* Operation Type & Search Bar */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-slate-600 mr-1">Channel Type:</span>
                            {[
                                "ALL",
                                "MOMO_PULL",
                                "MOMO_PUSH",
                                "P2P_TRANSFER",
                                "LOAN_REPAYMENT",
                                "LOAN_DISBURSEMENT",
                            ].map((tp) => (
                                <button
                                    key={tp}
                                    type="button"
                                    onClick={() => setLogTypeFilter(tp)}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                        logTypeFilter === tp
                                            ? "bg-indigo-600 text-white"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                    }`}
                                >
                                    {tp.replace(/_/g, " ")}
                                </button>
                            ))}
                        </div>

                        <div className="w-full md:w-80">
                            <Input
                                placeholder="Search ref #, customer, account, beneficiary..."
                                value={txnSearch}
                                onChange={(e) => setTxnSearch(e.target.value)}
                                className="text-xs"
                            />
                        </div>
                    </div>

                    {loadingLogs ? (
                        <div className="p-12 flex justify-center">
                            <Spinner />
                        </div>
                    ) : filteredLogs.length === 0 ? (
                        <Empty message="No mobile app transactions match the selected filters." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                <thead className="bg-slate-50 text-slate-600 uppercase font-semibold">
                                    <tr>
                                        <th className="px-3 py-3">Ref & Timestamp</th>
                                        <th className="px-3 py-3">Customer & Debit Acct</th>
                                        <th className="px-3 py-3">Transaction Type</th>
                                        <th className="px-3 py-3">Beneficiary / Counterparty</th>
                                        <th className="px-3 py-3 text-right">Amount & Fee</th>
                                        <th className="px-3 py-3">Device & Location</th>
                                        <th className="px-3 py-3 text-center">Risk</th>
                                        <th className="px-3 py-3 text-center">Status</th>
                                        <th className="px-3 py-3 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {filteredLogs.map((l) => {
                                        const normSt = normalizeTxnStatus(l.status_code);
                                        return (
                                            <tr key={l.id} className="hover:bg-slate-50/80 transition">
                                                <td className="px-3 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedTransaction(l)}
                                                        className="font-mono font-bold text-indigo-600 hover:underline cursor-pointer"
                                                    >
                                                        {l.reference_number}
                                                    </button>
                                                    <p className="text-[11px] text-slate-400">
                                                        {l.created_at ? new Date(l.created_at).toLocaleString() : "—"}
                                                    </p>
                                                </td>
                                                <td className="px-3 py-3">
                                                    <p className="font-semibold text-slate-900">{l.client_name || "Mobile User"}</p>
                                                    <p className="font-mono text-[11px] text-slate-500">Acct: {l.account_number || "—"}</p>
                                                </td>
                                                <td className="px-3 py-3">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                            {l.activity_type.replace(/_/g, " ")}
                                                        </span>
                                                        <span
                                                            className={`text-[10px] font-bold ${
                                                                l.direction === "CREDIT" ? "text-emerald-600" : "text-slate-500"
                                                            }`}
                                                        >
                                                            {l.direction || "DEBIT"}
                                                        </span>
                                                    </div>
                                                    <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[200px]" title={l.narration || l.endpoint}>
                                                        {l.narration || l.endpoint}
                                                    </p>
                                                    {l.error_message && (
                                                        <p className="text-[11px] text-rose-600 font-semibold mt-0.5">
                                                            ⚠️ {l.error_message}
                                                        </p>
                                                    )}
                                                </td>
                                                <td className="px-3 py-3">
                                                    <p className="font-semibold text-slate-800">{l.beneficiary_name || "—"}</p>
                                                    <p className="font-mono text-[11px] text-slate-500">{l.beneficiary_account || "—"}</p>
                                                </td>
                                                <td className="px-3 py-3 text-right font-mono">
                                                    <p className="font-bold text-slate-900">
                                                        {l.amount ? formatBalance(l.amount, l.currency_code || curr) : "—"}
                                                    </p>
                                                    {Number(l.fee_amount || 0) > 0 && (
                                                        <p className="text-[10px] text-amber-700">
                                                            Fee: {formatBalance(Number(l.fee_amount), l.currency_code || curr)}
                                                        </p>
                                                    )}
                                                </td>
                                                <td className="px-3 py-3">
                                                    <div className="flex items-center gap-1.5">
                                                        {renderOsBadge(l.os_platform)}
                                                        <span className="font-mono text-[11px] text-slate-600">{l.device_model}</span>
                                                    </div>
                                                    <p className="text-[10px] text-slate-400 mt-0.5">
                                                        {l.latency_ms}ms · {l.geo_location}
                                                    </p>
                                                </td>
                                                <td className="px-3 py-3 text-center font-mono">
                                                    <span
                                                        className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                                                            l.risk_score >= 60
                                                                ? "bg-rose-100 text-rose-800 border border-rose-300"
                                                                : l.risk_score >= 25
                                                                ? "bg-amber-100 text-amber-800"
                                                                : "bg-emerald-50 text-emerald-700"
                                                        }`}
                                                    >
                                                        {l.risk_score}/100
                                                    </span>
                                                </td>
                                                <td className="px-3 py-3 text-center">
                                                    {renderTxnStatusBadge(l.status_code)}
                                                </td>
                                                <td className="px-3 py-3 text-right">
                                                    <div className="inline-flex items-center justify-end gap-1">
                                                        {canManageMobile && (normSt === "PENDING" || normSt === "PROCESSING") && (
                                                            <Button
                                                                size="xs"
                                                                variant="primary"
                                                                onClick={() =>
                                                                    updateTxnStatusMut.mutate({
                                                                        id: l.id,
                                                                        status_code: "COMPLETED",
                                                                        notes: "Settled & confirmed via CBS Mobile Monitor",
                                                                    })
                                                                }
                                                                className="!bg-emerald-600 hover:!bg-emerald-700 text-[11px]"
                                                            >
                                                                ✓ Settle
                                                            </Button>
                                                        )}
                                                        {canManageMobile && normSt === "FAILED" && (
                                                            <Button
                                                                size="xs"
                                                                variant="secondary"
                                                                onClick={() =>
                                                                    updateTxnStatusMut.mutate({
                                                                        id: l.id,
                                                                        status_code: "COMPLETED",
                                                                        notes: "Reprocessed & settled by operations",
                                                                    })
                                                                }
                                                                className="text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[11px]"
                                                            >
                                                                ↻ Retry
                                                            </Button>
                                                        )}
                                                        <Button
                                                            size="xs"
                                                            variant="ghost"
                                                            onClick={() => setSelectedTransaction(l)}
                                                            className="text-slate-700 bg-slate-100 hover:bg-slate-200 text-[11px]"
                                                        >
                                                            Receipt
                                                        </Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {/* TAB 3: REGISTERED DEVICES & ACTIVE SESSIONS */}
            {activeTab === "devices" && (
                <Card className="p-5 bg-white border border-slate-200/90 shadow-xs space-y-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-600">Status:</span>
                            {["ALL", "ACTIVE", "LOCKED", "SUSPENDED"].map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setDeviceStatusFilter(st)}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                        deviceStatusFilter === st
                                            ? "bg-indigo-600 text-white"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                    }`}
                                >
                                    {st}
                                </button>
                            ))}

                            <span className="text-xs font-semibold text-slate-600 ml-2">OS:</span>
                            {["ALL", "ANDROID", "IOS", "HARMONYOS"].map((os) => (
                                <button
                                    key={os}
                                    type="button"
                                    onClick={() => setDeviceOsFilter(os)}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                        deviceOsFilter === os
                                            ? "bg-slate-900 text-white"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                    }`}
                                >
                                    {os}
                                </button>
                            ))}
                        </div>

                        <div className="w-full md:w-80">
                            <Input
                                placeholder="Search customer, model, phone, fingerprint..."
                                value={deviceSearch}
                                onChange={(e) => setDeviceSearch(e.target.value)}
                                className="text-xs"
                            />
                        </div>
                    </div>

                    {loadingDevices ? (
                        <div className="p-12 flex justify-center">
                            <Spinner />
                        </div>
                    ) : devices.length === 0 ? (
                        <Empty message="No registered mobile devices match the current filters." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                <thead className="bg-slate-50 text-slate-600 uppercase font-semibold">
                                    <tr>
                                        <th className="px-4 py-3">Customer</th>
                                        <th className="px-4 py-3">Device & Fingerprint</th>
                                        <th className="px-4 py-3">OS & App Version</th>
                                        <th className="px-4 py-3">Security Posture</th>
                                        <th className="px-4 py-3">Network & Location</th>
                                        <th className="px-4 py-3 text-center">Session / Status</th>
                                        <th className="px-4 py-3 text-right">Controls</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {devices.map((d) => (
                                        <tr key={d.id} className="hover:bg-slate-50/80 transition">
                                            <td className="px-4 py-3">
                                                <p className="font-bold text-slate-900">{d.client_name || "Customer"}</p>
                                                <p className="font-mono text-[11px] text-slate-500">
                                                    {d.client_number} · {d.phone_number}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3">
                                                <p className="font-semibold text-slate-800">{d.device_name}</p>
                                                <p className="font-mono text-[11px] text-indigo-600">
                                                    {d.device_model} · {d.device_fingerprint}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3 space-y-1">
                                                <div>{renderOsBadge(d.os_platform)} <span className="text-slate-500 font-mono">v{d.os_version}</span></div>
                                                <div className="font-mono text-[11px] text-slate-600">
                                                    App: <strong>v{d.app_version}</strong>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 space-y-1">
                                                <div className="flex flex-wrap gap-1">
                                                    {d.biometric_enabled ? (
                                                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                                                            🫆 Biometric ON
                                                        </span>
                                                    ) : (
                                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                                                            PIN Only
                                                        </span>
                                                    )}
                                                    {d.is_rooted_or_jailbroken && (
                                                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold">
                                                            ⚠️ ROOTED / JAILBROKEN
                                                        </span>
                                                    )}
                                                </div>
                                                {d.failed_pin_attempts > 0 && (
                                                    <p className="text-[11px] text-amber-700 font-semibold">
                                                        Failed PIN attempts: {d.failed_pin_attempts}/3
                                                    </p>
                                                )}
                                            </td>
                                            <td className="px-4 py-3">
                                                <p className="font-medium text-slate-800">{d.last_location || "Kigali, Rwanda"}</p>
                                                <p className="font-mono text-[11px] text-slate-500">
                                                    {d.network_carrier} · {d.last_ip}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3 text-center space-y-1">
                                                <div>{renderDeviceStatusBadge(d)}</div>
                                                {d.session_active ? (
                                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600">
                                                        ● Live Session
                                                    </span>
                                                ) : (
                                                    <span className="text-[10px] text-slate-400">Offline</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                {canManageMobile ? (
                                                    <div className="inline-flex flex-wrap justify-end gap-1">
                                                        {d.session_active && (
                                                            <Button
                                                                size="xs"
                                                                variant="ghost"
                                                                onClick={() =>
                                                                    deviceActionMut.mutate({
                                                                        id: d.id,
                                                                        action: "TERMINATE_SESSION",
                                                                    })
                                                                }
                                                                className="text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[11px]"
                                                            >
                                                                Kill Session
                                                            </Button>
                                                        )}
                                                        {d.failed_pin_attempts > 0 && (
                                                            <Button
                                                                size="xs"
                                                                variant="ghost"
                                                                onClick={() =>
                                                                    deviceActionMut.mutate({
                                                                        id: d.id,
                                                                        action: "RESET_PIN",
                                                                    })
                                                                }
                                                                className="text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[11px]"
                                                            >
                                                                Reset PIN
                                                            </Button>
                                                        )}
                                                        {d.status_code === "ACTIVE" ? (
                                                            <Button
                                                                size="xs"
                                                                variant="danger"
                                                                onClick={() =>
                                                                    deviceActionMut.mutate({
                                                                        id: d.id,
                                                                        action: "SUSPEND",
                                                                    })
                                                                }
                                                                className="text-[11px]"
                                                            >
                                                                Block
                                                            </Button>
                                                        ) : (
                                                            <Button
                                                                size="xs"
                                                                variant="primary"
                                                                onClick={() =>
                                                                    deviceActionMut.mutate({
                                                                        id: d.id,
                                                                        action: "UNLOCK",
                                                                    })
                                                                }
                                                                className="!bg-emerald-600 hover:!bg-emerald-700 text-[11px]"
                                                            >
                                                                Unlock
                                                            </Button>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-400 text-[11px]">View Only</span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {/* TAB 4: SECURITY & FRAUD ALERTS */}
            {activeTab === "security" && (
                <Card className="p-5 bg-white border border-slate-200/90 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-600">Status:</span>
                            {["ALL", "OPEN", "INVESTIGATING", "RESOLVED", "DEVICE_BLOCKED"].map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setAlertStatusFilter(st)}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                        alertStatusFilter === st
                                            ? "bg-indigo-600 text-white"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                    }`}
                                >
                                    {st.replace(/_/g, " ")}
                                </button>
                            ))}
                        </div>

                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-600">Severity:</span>
                            {["ALL", "CRITICAL", "HIGH", "MEDIUM", "LOW"].map((sev) => (
                                <button
                                    key={sev}
                                    type="button"
                                    onClick={() => setAlertSeverityFilter(sev)}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                        alertSeverityFilter === sev
                                            ? "bg-rose-600 text-white"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                    }`}
                                >
                                    {sev}
                                </button>
                            ))}
                        </div>
                    </div>

                    {loadingAlerts ? (
                        <div className="p-12 flex justify-center">
                            <Spinner />
                        </div>
                    ) : alerts.length === 0 ? (
                        <Empty message="No mobile security or fraud alerts match the current filter." />
                    ) : (
                        <div className="space-y-3">
                            {alerts.map((a) => (
                                <div
                                    key={a.id}
                                    className={`p-4 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                                        a.severity === "CRITICAL"
                                            ? "bg-rose-50/60 border-rose-200"
                                            : a.severity === "HIGH"
                                            ? "bg-amber-50/50 border-amber-200"
                                            : "bg-slate-50 border-slate-200"
                                    }`}
                                >
                                    <div className="space-y-1.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Badge
                                                color={
                                                    a.severity === "CRITICAL" || a.severity === "HIGH"
                                                        ? "red"
                                                        : a.severity === "MEDIUM"
                                                        ? "yellow"
                                                        : "gray"
                                                }
                                            >
                                                {a.severity}
                                            </Badge>
                                            <span className="font-mono text-xs font-bold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                                                {a.alert_type}
                                            </span>
                                            <Badge
                                                color={
                                                    a.status_code === "RESOLVED"
                                                        ? "green"
                                                        : a.status_code === "DEVICE_BLOCKED"
                                                        ? "red"
                                                        : "yellow"
                                                }
                                            >
                                                {a.status_code}
                                            </Badge>
                                            <span className="text-xs text-slate-400">
                                                {a.created_at ? new Date(a.created_at).toLocaleString() : ""}
                                            </span>
                                        </div>

                                        <h4 className="text-sm font-bold text-slate-900">{a.title}</h4>
                                        <p className="text-xs text-slate-600">{a.description}</p>

                                        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 pt-1">
                                            <span>
                                                Customer: <strong className="text-slate-800">{a.client_name || "Unknown"}</strong>
                                            </span>
                                            <span>
                                                Device: <strong className="text-slate-800">{a.device_model || "Mobile Handset"}</strong>
                                            </span>
                                            <span>
                                                IP / Location: <strong className="font-mono">{a.ip_address} ({a.geo_location})</strong>
                                            </span>
                                        </div>
                                        {a.resolution_notes && (
                                            <p className="text-xs text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded border border-emerald-200 mt-1">
                                                <strong>Resolution Note:</strong> {a.resolution_notes}
                                            </p>
                                        )}
                                    </div>

                                    {canManageMobile && (a.status_code === "OPEN" || a.status_code === "INVESTIGATING") && (
                                        <div className="flex items-center gap-2 shrink-0">
                                            <Button
                                                size="sm"
                                                variant="primary"
                                                onClick={() => {
                                                    setSelectedAlertForResolve(a);
                                                    setResolveNotes("");
                                                    setResolveBlockDevice(a.severity === "CRITICAL");
                                                }}
                                            >
                                                Review & Resolve
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </Card>
            )}

            {/* TAB 5: APP VERSIONS, LIMITS & KILL-SWITCH */}
            {activeTab === "config" && (
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        updateConfigMut.mutate(configForm);
                    }}
                    className="space-y-6"
                >
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Maintenance Kill-Switch & App Versions */}
                        <Card className="p-5 bg-white border border-slate-200/90 shadow-xs space-y-4">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900">App Version Control & Kill-Switch</h3>
                                    <p className="text-xs text-slate-500">Enforce minimum build versions or place the mobile channel in maintenance mode</p>
                                </div>
                                <label className="inline-flex items-center gap-2 text-xs font-bold text-rose-700 bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-200 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(configForm.maintenance_mode)}
                                        onChange={(e) =>
                                            setConfigForm({ ...configForm, maintenance_mode: e.target.checked })
                                        }
                                        disabled={!canManageMobile}
                                    />
                                    <span>Maintenance Kill-Switch</span>
                                </label>
                            </div>

                            <Field label="Maintenance Banner Message (Displayed in Mobile App)">
                                <Input
                                    value={configForm.maintenance_message || ""}
                                    onChange={(e) =>
                                        setConfigForm({ ...configForm, maintenance_message: e.target.value })
                                    }
                                    disabled={!canManageMobile}
                                />
                            </Field>

                            <div className="grid grid-cols-2 gap-4">
                                <Field label="Android Latest Version">
                                    <Input
                                        value={configForm.android_latest_version || ""}
                                        onChange={(e) =>
                                            setConfigForm({ ...configForm, android_latest_version: e.target.value })
                                        }
                                        disabled={!canManageMobile}
                                    />
                                </Field>
                                <Field label="Android Min Enforced Version">
                                    <Input
                                        value={configForm.android_min_version || ""}
                                        onChange={(e) =>
                                            setConfigForm({ ...configForm, android_min_version: e.target.value })
                                        }
                                        disabled={!canManageMobile}
                                    />
                                </Field>
                                <Field label="iOS Latest Version">
                                    <Input
                                        value={configForm.ios_latest_version || ""}
                                        onChange={(e) =>
                                            setConfigForm({ ...configForm, ios_latest_version: e.target.value })
                                        }
                                        disabled={!canManageMobile}
                                    />
                                </Field>
                                <Field label="iOS Min Enforced Version">
                                    <Input
                                        value={configForm.ios_min_version || ""}
                                        onChange={(e) =>
                                            setConfigForm({ ...configForm, ios_min_version: e.target.value })
                                        }
                                        disabled={!canManageMobile}
                                    />
                                </Field>
                            </div>
                        </Card>

                        {/* Transaction Limits & Security Policy */}
                        <Card className="p-5 bg-white border border-slate-200/90 shadow-xs space-y-4">
                            <div className="border-b border-slate-100 pb-3">
                                <h3 className="text-sm font-bold text-slate-900">Mobile Transaction Limits & Security Policy</h3>
                                <p className="text-xs text-slate-500">Per-transaction caps, daily velocity limits, and biometric step-up rules</p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <Field label="Daily Mobile Transfer Limit">
                                    <Input
                                        type="number"
                                        value={configForm.daily_transfer_limit ?? 2000000}
                                        onChange={(e) =>
                                            setConfigForm({
                                                ...configForm,
                                                daily_transfer_limit: Number(e.target.value),
                                            })
                                        }
                                        disabled={!canManageMobile}
                                    />
                                </Field>
                                <Field label="Single Transaction Limit">
                                    <Input
                                        type="number"
                                        value={configForm.per_transaction_limit ?? 500000}
                                        onChange={(e) =>
                                            setConfigForm({
                                                ...configForm,
                                                per_transaction_limit: Number(e.target.value),
                                            })
                                        }
                                        disabled={!canManageMobile}
                                    />
                                </Field>
                                <Field label="Biometric Step-Up Threshold">
                                    <Input
                                        type="number"
                                        value={configForm.biometric_threshold_amount ?? 100000}
                                        onChange={(e) =>
                                            setConfigForm({
                                                ...configForm,
                                                biometric_threshold_amount: Number(e.target.value),
                                            })
                                        }
                                        disabled={!canManageMobile}
                                    />
                                </Field>
                                <Field label="Max Failed PIN Attempts">
                                    <Input
                                        type="number"
                                        value={configForm.max_pin_attempts ?? 3}
                                        onChange={(e) =>
                                            setConfigForm({
                                                ...configForm,
                                                max_pin_attempts: Number(e.target.value),
                                            })
                                        }
                                        disabled={!canManageMobile}
                                    />
                                </Field>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5 pt-2 text-xs">
                                {[
                                    { key: "enable_p2p_transfers", label: "Enable P2P Account Transfers" },
                                    { key: "enable_momo_wallet", label: "Enable Mobile Money Push/Pull" },
                                    { key: "enable_qr_payments", label: "Enable Merchant QR Payments" },
                                    { key: "enable_mobile_loans", label: "Enable Instant Mobile Loans" },
                                    { key: "enable_bill_payments", label: "Enable Utility & Bill Payments" },
                                    { key: "block_rooted_devices", label: "Auto-Block Rooted / Jailbroken Devices" },
                                ].map((item) => (
                                    <label
                                        key={item.key}
                                        className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer font-medium text-slate-700"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={Boolean((configForm as any)[item.key])}
                                            onChange={(e) =>
                                                setConfigForm({
                                                    ...configForm,
                                                    [item.key]: e.target.checked,
                                                })
                                            }
                                            disabled={!canManageMobile}
                                        />
                                        <span>{item.label}</span>
                                    </label>
                                ))}
                            </div>
                        </Card>
                    </div>

                    {canManageMobile && (
                        <div className="flex justify-end">
                            <Button
                                type="submit"
                                variant="primary"
                                disabled={updateConfigMut.isPending}
                                className="px-6 font-bold"
                            >
                                {updateConfigMut.isPending ? "Saving Configuration..." : "Save Mobile Channel Settings"}
                            </Button>
                        </div>
                    )}
                </form>
            )}

            {/* MODAL: Mobile Transaction Receipt & Status Inspector */}
            <Modal
                open={Boolean(selectedTransaction)}
                title="Mobile App Transaction Details & Status"
                onClose={() => setSelectedTransaction(null)}
            >
                {selectedTransaction && (
                    <div className="space-y-4 text-xs">
                        <div className="p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                            <div>
                                <span className="text-[10px] uppercase tracking-widest text-slate-400 block">
                                    Mobile Channel Reference
                                </span>
                                <span className="text-base font-mono font-black text-indigo-300">
                                    {selectedTransaction.reference_number}
                                </span>
                            </div>
                            <div className="text-right">
                                {renderTxnStatusBadge(selectedTransaction.status_code)}
                                <p className="text-[10px] text-slate-400 mt-1">
                                    {selectedTransaction.created_at
                                        ? new Date(selectedTransaction.created_at).toLocaleString()
                                        : ""}
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Customer</span>
                                <strong className="text-slate-900">{selectedTransaction.client_name || "Mobile User"}</strong>
                                <span className="font-mono text-[11px] text-slate-500 block">
                                    Source Acct: {selectedTransaction.account_number || "—"}
                                </span>
                            </div>
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Beneficiary / Counterparty</span>
                                <strong className="text-slate-900">{selectedTransaction.beneficiary_name || "—"}</strong>
                                <span className="font-mono text-[11px] text-slate-500 block">
                                    Dest: {selectedTransaction.beneficiary_account || "—"}
                                </span>
                            </div>
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Transaction Amount</span>
                                <strong className="text-sm font-mono text-emerald-700">
                                    {selectedTransaction.amount
                                        ? formatBalance(selectedTransaction.amount, selectedTransaction.currency_code || curr)
                                        : "0 RWF"}
                                </strong>
                            </div>
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Mobile Channel Fee</span>
                                <strong className="font-mono text-slate-800">
                                    {formatBalance(Number(selectedTransaction.fee_amount || 0), selectedTransaction.currency_code || curr)}
                                </strong>
                            </div>
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Device & OS</span>
                                <span className="font-semibold text-slate-800">
                                    {selectedTransaction.device_model} ({selectedTransaction.os_platform} v{selectedTransaction.app_version})
                                </span>
                            </div>
                            <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">Network & Latency</span>
                                <span className="font-mono text-slate-700">
                                    {selectedTransaction.ip_address} · {selectedTransaction.latency_ms}ms · Risk {selectedTransaction.risk_score}/100
                                </span>
                            </div>
                        </div>

                        {selectedTransaction.narration && (
                            <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-200 text-indigo-950">
                                <strong>Narration:</strong> {selectedTransaction.narration}
                            </div>
                        )}

                        {selectedTransaction.error_message && (
                            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-medium">
                                <strong>Failure / Reversal Reason:</strong> {selectedTransaction.error_message}
                            </div>
                        )}

                        {canManageMobile && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                                <span className="text-[11px] font-bold text-slate-500">Update Transaction Status:</span>
                                <div className="flex flex-wrap gap-1.5">
                                    {normalizeTxnStatus(selectedTransaction.status_code) !== "COMPLETED" && (
                                        <Button
                                            size="sm"
                                            variant="primary"
                                            disabled={updateTxnStatusMut.isPending}
                                            onClick={() =>
                                                updateTxnStatusMut.mutate({
                                                    id: selectedTransaction.id,
                                                    status_code: "COMPLETED",
                                                    notes: "Manually settled via Mobile Monitor",
                                                })
                                            }
                                            className="!bg-emerald-600 hover:!bg-emerald-700"
                                        >
                                            ✓ Mark Completed
                                        </Button>
                                    )}
                                    {normalizeTxnStatus(selectedTransaction.status_code) === "COMPLETED" && (
                                        <Button
                                            size="sm"
                                            variant="danger"
                                            disabled={updateTxnStatusMut.isPending}
                                            onClick={() =>
                                                updateTxnStatusMut.mutate({
                                                    id: selectedTransaction.id,
                                                    status_code: "REVERSED",
                                                    notes: "Reversed by operations supervisor",
                                                })
                                            }
                                        >
                                            ↩️ Reverse Transaction
                                        </Button>
                                    )}
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => setSelectedTransaction(null)}
                                    >
                                        Close
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </Modal>

            {/* MODAL: Bind Customer Mobile Device */}
            <Modal
                open={showRegisterDeviceModal}
                title="Bind Customer Mobile Banking Device"
                onClose={() => setShowRegisterDeviceModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        registerDeviceMut.mutate();
                    }}
                    className="space-y-4"
                >
                    <Field label="Select CBS Customer *">
                        <Select
                            required
                            value={newDeviceForm.client_id}
                            onChange={(e) => {
                                const cid = e.target.value;
                                const found = clients.find((c) => c.id === cid);
                                const fullName = found
                                    ? found.client_type_code === "CORP"
                                        ? found.f_name
                                        : `${found.f_name} ${found.l_name || ""}`.trim()
                                    : "";
                                setNewDeviceForm({
                                    ...newDeviceForm,
                                    client_id: cid,
                                    phone_number: found?.phone || newDeviceForm.phone_number,
                                    device_name: fullName ? `${fullName} (${found?.client_number})` : newDeviceForm.device_name,
                                });
                            }}
                        >
                            <option value="">Select customer...</option>
                            {clients.map((c) => {
                                const name =
                                    c.client_type_code === "CORP"
                                        ? c.f_name
                                        : `${c.f_name} ${c.l_name || ""}`.trim();
                                return (
                                    <option key={c.id} value={c.id}>
                                        {name} ({c.client_number})
                                    </option>
                                );
                            })}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Device Nickname *">
                            <Input
                                required
                                placeholder="e.g. Jean's iPhone 15"
                                value={newDeviceForm.device_name}
                                onChange={(e) => setNewDeviceForm({ ...newDeviceForm, device_name: e.target.value })}
                            />
                        </Field>
                        <Field label="Hardware Model *">
                            <Input
                                required
                                placeholder="e.g. SM-S928B / iPhone16,2"
                                value={newDeviceForm.device_model}
                                onChange={(e) => setNewDeviceForm({ ...newDeviceForm, device_model: e.target.value })}
                            />
                        </Field>
                        <Field label="OS Platform">
                            <Select
                                value={newDeviceForm.os_platform}
                                onChange={(e) => setNewDeviceForm({ ...newDeviceForm, os_platform: e.target.value })}
                            >
                                <option value="ANDROID">Android</option>
                                <option value="IOS">iOS</option>
                                <option value="HARMONYOS">HarmonyOS</option>
                            </Select>
                        </Field>
                        <Field label="Registered Phone Number">
                            <Input
                                value={newDeviceForm.phone_number}
                                onChange={(e) => setNewDeviceForm({ ...newDeviceForm, phone_number: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                        <Button type="button" variant="ghost" onClick={() => setShowRegisterDeviceModal(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" variant="primary" disabled={registerDeviceMut.isPending}>
                            {registerDeviceMut.isPending ? "Binding..." : "Bind & Activate Device"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: Simulate Mobile Transaction / API Probe */}
            <Modal
                open={showSimulateLogModal}
                title="Simulate Mobile Banking Transaction"
                onClose={() => setShowSimulateLogModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        simulateLogMut.mutate();
                    }}
                    className="space-y-4"
                >
                    <Field label="Registered Device">
                        <Select
                            value={simForm.device_id}
                            onChange={(e) => setSimForm({ ...simForm, device_id: e.target.value })}
                        >
                            <option value="">Auto-select active device...</option>
                            {devices.map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.client_name} — {d.device_name} ({d.os_platform})
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Transaction Type">
                            <Select
                                value={simForm.activity_type}
                                onChange={(e) => {
                                    const tp = e.target.value;
                                    const epMap: Record<string, string> = {
                                        P2P_TRANSFER: "/api/mobile/v1/transfers/p2p",
                                        MOMO_PUSH: "/api/mobile/v1/wallet/momo-push",
                                        MOMO_PULL: "/api/mobile/v1/wallet/momo-pull",
                                        QR_PAYMENT: "/api/mobile/v1/payments/qr-pay",
                                        BILL_PAYMENT: "/api/mobile/v1/bills/eucl-prepaid",
                                        LOAN_REQUEST: "/api/mobile/v1/loans/instant-apply",
                                        BALANCE_INQUIRY: "/api/mobile/v1/accounts/balances",
                                    };
                                    setSimForm({
                                        ...simForm,
                                        activity_type: tp,
                                        endpoint: epMap[tp] || "/api/mobile/v1/transfers/p2p",
                                    });
                                }}
                            >
                                <option value="P2P_TRANSFER">P2P Account Transfer</option>
                                <option value="MOMO_PUSH">Mobile Money Push (Bank ➔ MoMo)</option>
                                <option value="MOMO_PULL">Mobile Money Pull (MoMo ➔ Bank)</option>
                                <option value="QR_PAYMENT">Merchant QR Payment</option>
                                <option value="BILL_PAYMENT">Utility Bill Payment</option>
                                <option value="LOAN_REQUEST">Instant Mobile Loan Apply</option>
                                <option value="BALANCE_INQUIRY">Balance Inquiry</option>
                            </Select>
                        </Field>

                        <Field label="Transaction Status">
                            <Select
                                value={simForm.status_code}
                                onChange={(e) => setSimForm({ ...simForm, status_code: e.target.value })}
                            >
                                <option value="COMPLETED">✓ COMPLETED</option>
                                <option value="PENDING">⏳ PENDING</option>
                                <option value="PROCESSING">⚙️ PROCESSING</option>
                                <option value="FAILED">✕ FAILED</option>
                                <option value="REVERSED">↩️ REVERSED</option>
                            </Select>
                        </Field>

                        <Field label="Amount (RWF)">
                            <Input
                                type="number"
                                value={simForm.amount}
                                onChange={(e) => setSimForm({ ...simForm, amount: Number(e.target.value) })}
                            />
                        </Field>

                        <Field label="Fee (RWF)">
                            <Input
                                type="number"
                                value={simForm.fee_amount}
                                onChange={(e) => setSimForm({ ...simForm, fee_amount: Number(e.target.value) })}
                            />
                        </Field>

                        <Field label="Beneficiary / Counterparty">
                            <Input
                                value={simForm.beneficiary_name}
                                onChange={(e) => setSimForm({ ...simForm, beneficiary_name: e.target.value })}
                            />
                        </Field>

                        <Field label="Destination Account / Wallet">
                            <Input
                                value={simForm.beneficiary_account}
                                onChange={(e) => setSimForm({ ...simForm, beneficiary_account: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                        <Button type="button" variant="ghost" onClick={() => setShowSimulateLogModal(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" variant="primary" disabled={simulateLogMut.isPending}>
                            {simulateLogMut.isPending ? "Recording..." : "Record Mobile Transaction"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: Resolve Security Alert */}
            <Modal
                open={Boolean(selectedAlertForResolve)}
                title="Resolve Mobile Security Alert"
                onClose={() => setSelectedAlertForResolve(null)}
            >
                {selectedAlertForResolve && (
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            resolveAlertMut.mutate();
                        }}
                        className="space-y-4"
                    >
                        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs space-y-1">
                            <p className="font-bold text-rose-900">{selectedAlertForResolve.title}</p>
                            <p className="text-rose-700">{selectedAlertForResolve.description}</p>
                        </div>

                        <Field label="Resolution / Investigation Notes *">
                            <Input
                                required
                                placeholder="Enter security officer review notes..."
                                value={resolveNotes}
                                onChange={(e) => setResolveNotes(e.target.value)}
                            />
                        </Field>

                        <label className="flex items-center gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-rose-700 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={resolveBlockDevice}
                                onChange={(e) => setResolveBlockDevice(e.target.checked)}
                            />
                            <span>Immediately suspend & untrust associated mobile device</span>
                        </label>

                        <div className="flex justify-end gap-2 pt-2">
                            <Button type="button" variant="ghost" onClick={() => setSelectedAlertForResolve(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" variant="primary" disabled={resolveAlertMut.isPending}>
                                {resolveAlertMut.isPending ? "Updating..." : "Confirm Resolution"}
                            </Button>
                        </div>
                    </form>
                )}
            </Modal>
        </div>
    );
};
