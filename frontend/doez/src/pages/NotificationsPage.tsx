import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NotificationAPI, type NotificationItem, type NotificationTemplate, type NotificationChannel, type CreateNotificationPayload } from "../api/notifications";
import { InstitutionAPI } from "../api/institution";
import type { StaffUserDetail } from "../api/type";
import { ClientAPI } from "../api/clients";
import { useAuth, toast } from "../context";
import { useLanguage } from "../context/LanguageContext";
import { usePermissions } from "../hooks/usePermissions";
import { Button, Input, Select, Badge, Card, Modal, Spinner, Empty, Field } from "../components/ui";
import "./Notifications.css";

export const NotificationsPage: React.FC = () => {
    const { t } = useLanguage();
    const { user } = useAuth();
    const { isAdmin, hasPermission } = usePermissions();
    const queryClient = useQueryClient();

    const [activeTab, setActiveTab] = useState<"LOGS" | "TEMPLATES" | "CHANNELS" | "SEND">("LOGS");
    const [searchTerm, setSearchTerm] = useState("");
    const [selectedChannelFilter, setSelectedChannelFilter] = useState("ALL");
    const [selectedStatusFilter, setSelectedStatusFilter] = useState("ALL");
    const [selectedActivityFilter, setSelectedActivityFilter] = useState("ALL");

    // Modal states
    const [showSendModal, setShowSendModal] = useState(false);
    const [showTemplateModal, setShowTemplateModal] = useState(false);
    const [showDetailModal, setShowDetailModal] = useState(false);
    const [selectedNotification, setSelectedNotification] = useState<NotificationItem | null>(null);
    const [editingTemplate, setEditingTemplate] = useState<NotificationTemplate | null>(null);

    // Target recipient selector state (specified users only — no org-wide broadcast)
    const [targetAudience, setTargetAudience] = useState<"USER" | "DEPARTMENT" | "DIRECT">("USER");
    const [selectedStaffUserId, setSelectedStaffUserId] = useState<string>("");
    const [selectedStaffUserIds, setSelectedStaffUserIds] = useState<string[]>([]);
    const [selectedDepartmentId, setSelectedDepartmentId] = useState<string>("");
    const [selectedClientId, setSelectedClientId] = useState<string>("");

    const institutionId = user?.institution_id || "";

    // ── Queries ──
    const { data: channels = [], isLoading: loadingChannels } = useQuery({
        queryKey: ["notification-channels"],
        queryFn: () => NotificationAPI.listChannels(false),
    });

    const { data: templates = [], isLoading: loadingTemplates } = useQuery({
        queryKey: ["notification-templates", institutionId],
        queryFn: () => NotificationAPI.listTemplates({ institution_id: institutionId || undefined, active_only: false }),
    });

    const { data: notifications = [], isLoading: loadingNotifications, refetch: refetchNotifs } = useQuery({
        queryKey: ["notifications-queue", institutionId, selectedStatusFilter, selectedChannelFilter, selectedActivityFilter],
        queryFn: () =>
            NotificationAPI.listNotifications({
                institution_id: institutionId || undefined,
                status_code: selectedStatusFilter === "ALL" ? undefined : selectedStatusFilter,
                channel_id: selectedChannelFilter === "ALL" ? undefined : selectedChannelFilter,
                activity_type: selectedActivityFilter === "ALL" ? undefined : selectedActivityFilter,
                filter_by_permissions: !isAdmin,
                limit: 100,
            }),
        refetchInterval: 12000,
    });

    const { data: staffUsers = [], isLoading: loadingStaffUsers } = useQuery({
        queryKey: ["staff-users-notification", institutionId],
        queryFn: () => (institutionId ? InstitutionAPI.listStaffUsers(institutionId) : Promise.resolve([])),
    });

    const { data: departments = [], isLoading: loadingDepartments } = useQuery({
        queryKey: ["departments-notification", institutionId],
        queryFn: () => (institutionId ? InstitutionAPI.listDepartments(institutionId) : Promise.resolve([])),
    });

    const { data: deliveryLogs = [] } = useQuery({
        queryKey: ["notification-logs", selectedNotification?.id],
        queryFn: () => (selectedNotification ? NotificationAPI.listLogs(selectedNotification.id) : Promise.resolve([])),
        enabled: !!selectedNotification && showDetailModal,
    });

    const { data: clients = [] } = useQuery({
        queryKey: ["clients-brief", institutionId],
        queryFn: () => ClientAPI.list({ institution_id: institutionId, limit: 100 }),
    });

    // ── Send Notification State ──
    const [sendForm, setSendForm] = useState<CreateNotificationPayload>({
        institution_id: institutionId,
        channel_id: "",
        recipient_type_code: "USER",
        destination: "",
        subject: "",
        body: "",
        category_code: "TRANSACTIONAL",
        priority_code: "HIGH",
    });

    // ── Template Form State ──
    const [templateForm, setTemplateForm] = useState<{
        code: string;
        name: string;
        description: string;
        channel_id: string;
        category_code: "TRANSACTIONAL" | "MARKETING" | "SECURITY" | "STATEMENT" | "SYSTEM";
        language_code: string;
        subject_template: string;
        body_template: string;
        priority_code: "LOW" | "NORMAL" | "HIGH" | "URGENT";
        variables: string;
        is_active: boolean;
    }>({
        code: "",
        name: "",
        description: "",
        channel_id: "",
        category_code: "TRANSACTIONAL",
        language_code: "EN",
        subject_template: "",
        body_template: "",
        priority_code: "NORMAL",
        variables: "customer_name, account_number, amount, balance, reference",
        is_active: true,
    });

    // ── Mutations ──
    const seedDefaultsMut = useMutation({
        mutationFn: () => NotificationAPI.seedDefaults(institutionId || undefined),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: ["notification-channels"] });
            queryClient.invalidateQueries({ queryKey: ["notification-templates"] });
            alert(`${t("Notification Hub Initialized! Verified")} ${res.channels_count} ${t("channels and configured templates.")}`);
        },
        onError: (err: any) => alert(`${t("Initialization error:")} ${err?.response?.data?.detail || err.message}`),
    });

    const sendDirectMut = useMutation({
        mutationFn: async (payload: CreateNotificationPayload) => {
            if (targetAudience === "USER" && selectedStaffUserIds.length > 0) {
                const results = await Promise.all(
                    selectedStaffUserIds.map((uid) => {
                        const found = staffUsers.find((u) => u.id === uid);
                        return NotificationAPI.sendDirect({
                            ...payload,
                            recipient_type_code: "USER",
                            user_id: uid,
                            department_id: found?.department_id || undefined,
                            destination: found?.email || found?.username || payload.destination,
                        });
                    })
                );
                return results;
            }
            return NotificationAPI.sendDirect(payload);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["notifications-queue"] });
            setShowSendModal(false);
            setSendForm({
                institution_id: institutionId,
                channel_id: channels[0]?.id || "",
                recipient_type_code: "USER",
                destination: "",
                subject: "",
                body: "",
                category_code: "TRANSACTIONAL",
                priority_code: "HIGH",
            });
            setSelectedStaffUserId("");
            setSelectedStaffUserIds([]);
            setSelectedDepartmentId("");
            setSelectedClientId("");
            setTargetAudience("USER");
            toast.success(t("Notification Dispatched"), t("Targeted notification sent to the specified recipient(s)."));
        },
        onError: (err: any) => toast.error(t("Send Failed"), err?.response?.data?.detail || err.message),
    });

    const createTemplateMut = useMutation({
        mutationFn: (data: any) => NotificationAPI.createTemplate(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["notification-templates"] });
            setShowTemplateModal(false);
            alert(t("Notification template created successfully!"));
        },
        onError: (err: any) => alert(`${t("Template error:")} ${err?.response?.data?.detail || err.message}`),
    });

    const updateTemplateMut = useMutation({
        mutationFn: ({ id, data }: { id: string; data: any }) => NotificationAPI.updateTemplate(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["notification-templates"] });
            setShowTemplateModal(false);
            setEditingTemplate(null);
            alert(t("Notification template updated!"));
        },
        onError: (err: any) => alert(`${t("Update error:")} ${err?.response?.data?.detail || err.message}`),
    });

    // ── Filtered Notifications ──
    const filteredNotifications = useMemo(() => {
        return notifications.filter((n) => {
            const matchesSearch =
                !searchTerm ||
                n.destination.toLowerCase().includes(searchTerm.toLowerCase()) ||
                (n.subject && n.subject.toLowerCase().includes(searchTerm.toLowerCase())) ||
                n.body.toLowerCase().includes(searchTerm.toLowerCase()) ||
                (n.provider_reference && n.provider_reference.toLowerCase().includes(searchTerm.toLowerCase()));
            return matchesSearch;
        });
    }, [notifications, searchTerm]);

    // ── Metrics ──
    const stats = useMemo(() => {
        const total = notifications.length;
        const delivered = notifications.filter((n) => n.status_code === "DELIVERED" || n.status_code === "READ").length;
        const failed = notifications.filter((n) => n.status_code === "FAILED").length;
        const rate = total > 0 ? ((delivered / total) * 100).toFixed(1) : "100";
        return { total, delivered, failed, rate, activeChannels: channels.filter((c) => c.is_active).length, templatesCount: templates.length };
    }, [notifications, channels, templates]);

    const handleSelectTemplateForSend = (templateId: string) => {
        const tmpl = templates.find((t) => t.id === templateId);
        if (tmpl) {
            setSendForm((prev) => ({
                ...prev,
                channel_id: tmpl.channel_id,
                template_id: tmpl.id,
                subject: tmpl.subject_template || "",
                body: tmpl.body_template,
                category_code: tmpl.category_code,
                priority_code: tmpl.priority_code,
            }));
        }
    };

    const handleOpenEditTemplate = (tmpl: NotificationTemplate) => {
        setEditingTemplate(tmpl);
        setTemplateForm({
            code: tmpl.code,
            name: tmpl.name,
            description: tmpl.description || "",
            channel_id: tmpl.channel_id,
            category_code: tmpl.category_code as any,
            language_code: tmpl.language_code || "EN",
            subject_template: tmpl.subject_template || "",
            body_template: tmpl.body_template,
            priority_code: tmpl.priority_code as any,
            variables: (tmpl.variables || []).join(", "),
            is_active: tmpl.is_active,
        });
        setShowTemplateModal(true);
    };

    const handleOpenCreateTemplate = () => {
        setEditingTemplate(null);
        setTemplateForm({
            code: "",
            name: "",
            description: "",
            channel_id: channels[0]?.id || "",
            category_code: "TRANSACTIONAL",
            language_code: "EN",
            subject_template: "",
            body_template: "",
            priority_code: "NORMAL",
            variables: "customer_name, account_number, amount, balance, reference",
            is_active: true,
        });
        setShowTemplateModal(true);
    };

    return (
        <div className="notif-hub">
            {/* Header Title & Actions */}
            <div className="notif-header">
                <div className="notif-header-info">
                    <div className="notif-hero-icon"></div>
                    <div>
                        <h1 className="notif-header-title">
                            {t("Notification & Alert Hub")}
                            <span className="notif-live-pill">
                                <span className="notif-live-dot" />
                                {t("Live Gateways Sync")}
                            </span>
                        </h1>
                        <p className="notif-header-subtitle">
                            {t("Real-time transactional SMS, Email statements, push alerts, and high-frequency gateway dispatch telemetry")}
                        </p>
                    </div>
                </div>

                <div className="notif-header-actions">
                    {channels.length === 0 && (
                        <button
                            type="button"
                            onClick={() => seedDefaultsMut.mutate()}
                            disabled={seedDefaultsMut.isPending}
                            className="notif-btn notif-btn-teal"
                        >{t("Initialize Default Channels")}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={handleOpenCreateTemplate}
                        className="notif-btn notif-btn-secondary"
                    >
                        {t("+ Create Template")}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            const defaultUser = staffUsers[0];
                            setSendForm((prev) => ({
                                ...prev,
                                channel_id: prev.channel_id || channels[0]?.id || "",
                                recipient_type_code: defaultUser ? "USER" : prev.recipient_type_code || "USER",
                                user_id: defaultUser ? defaultUser.id : prev.user_id,
                                department_id: defaultUser?.department_id || undefined,
                                destination: defaultUser ? (defaultUser.email || defaultUser.username) : prev.destination,
                            }));
                            if (defaultUser) {
                                setSelectedStaffUserId(defaultUser.id);
                                setTargetAudience("USER");
                            }
                            setShowSendModal(true);
                        }}
                        className="notif-btn notif-btn-primary"
                    >
                        {t("Dispatch Alert")}
                    </button>
                </div>
            </div>

            {/* Metric KPI Cards */}
            <div className="notif-stat-grid">
                <div className="notif-stat-card stat-indigo">
                    <div className="notif-stat-top">
                        <span>{t("Total Dispatched")}</span>
                    </div>
                    <div className="notif-stat-value tabular-nums">
                        {stats.total}
                    </div>
                    <div className="notif-stat-foot">
                        <span>{t("All queued & sent dispatches")}</span>
                    </div>
                </div>

                <div className="notif-stat-card stat-emerald">
                    <div className="notif-stat-top">
                        <span>{t("Delivered Success")}</span>
                    </div>
                    <div className="notif-stat-value tabular-nums">
                        {stats.delivered}
                    </div>
                    <div className="notif-stat-foot">
                        <span>{stats.rate}% {t("% delivery rate")}</span>
                    </div>
                    <div className="notif-stat-rate-bar">
                        <div
                            className="notif-stat-rate-fill"
                            style={{ width: `${Math.min(100, Math.max(0, parseFloat(stats.rate) || 0))}%` }}
                        />
                    </div>
                </div>

                <div className="notif-stat-card stat-rose">
                    <div className="notif-stat-top">
                        <span>{t("Failed / Retrying")}</span>
                    </div>
                    <div className="notif-stat-value tabular-nums">
                        {stats.failed}
                    </div>
                    <div className="notif-stat-foot">
                        <span>{t("Delivery exceptions")}</span>
                    </div>
                </div>

                <div className="notif-stat-card stat-cyan">
                    <div className="notif-stat-top">
                        <span>{t("Active Channels")}</span>
                    </div>
                    <div className="notif-stat-value tabular-nums">
                        {stats.activeChannels}
                    </div>
                    <div className="notif-stat-foot">
                        <span>SMS, Email, Push</span>
                    </div>
                </div>

                <div className="notif-stat-card stat-purple">
                    <div className="notif-stat-top">
                        <span>{t("Alert Templates")}</span>
                    </div>
                    <div className="notif-stat-value tabular-nums">
                        {stats.templatesCount}
                    </div>
                    <div className="notif-stat-foot">
                        <span>{t("Configured alert presets")}</span>
                    </div>
                </div>
            </div>

            {/* Segmented Navigation Tabs */}
            <div className="notif-tab-bar">
                <button
                    type="button"
                    onClick={() => setActiveTab("LOGS")}
                    className={`notif-tab-btn ${activeTab === "LOGS" ? "is-active" : ""}`}
                >
                    <span>{t("Live Dispatch Log & Queue")}</span>
                    <span className="notif-tab-count">{notifications.length}</span>
                </button>

                <button
                    type="button"
                    onClick={() => setActiveTab("TEMPLATES")}
                    className={`notif-tab-btn ${activeTab === "TEMPLATES" ? "is-active" : ""}`}
                >
                    <span>{t("Message Templates")}</span>
                    <span className="notif-tab-count">{templates.length}</span>
                </button>

                <button
                    type="button"
                    onClick={() => setActiveTab("CHANNELS")}
                    className={`notif-tab-btn ${activeTab === "CHANNELS" ? "is-active" : ""}`}
                >
                    <span>{t("Gateway Channels")}</span>
                    <span className="notif-tab-count">{channels.length}</span>
                </button>
            </div>

            {/* ═════════════════ TAB 1: DISPATCH LOGS ═════════════════ */}
            {activeTab === "LOGS" && (
                <div className="space-y-4">
                    {/* Filters Toolbar */}
                    <div className="notif-toolbar">
                        <div className="notif-search-wrap">
                            <input
                                type="text"
                                placeholder={t("Search by recipient destination, subject, message or reference...")}
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="notif-search-input font-mono"
                            />
                        </div>

                        <div className="notif-filters-group">
                            <select
                                value={selectedActivityFilter}
                                onChange={(e) => setSelectedActivityFilter(e.target.value)}
                                className="notif-select"
                            >
                                <option value="ALL">{t("All Activities")}</option>
                                <option value="VAULT_APPROVAL">{t("Vault Approvals")}</option>
                                <option value="LOAN_DECISION">{t("Loan Decisions")}</option>
                                <option value="KYC_VERIFICATION">{t("KYC Verifications")}</option>
                                <option value="EOD_BATCH">{t("EOD Batches")}</option>
                                <option value="SYSTEM_BACKUP">{t("System Backups")}</option>
                            </select>

                            <select
                                value={selectedChannelFilter}
                                onChange={(e) => setSelectedChannelFilter(e.target.value)}
                                className="notif-select"
                            >
                                <option value="ALL">{t("All Channels")}</option>
                                {channels.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.channel_code}: {c.name}
                                    </option>
                                ))}
                            </select>

                            <select
                                value={selectedStatusFilter}
                                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                                className="notif-select"
                            >
                                <option value="ALL">{t("All Statuses")}</option>
                                <option value="DELIVERED">{t("Delivered")}</option>
                                <option value="SENT">{t("Sent")}</option>
                                <option value="QUEUED">{t("Queued")}</option>
                                <option value="RETRYING">{t("Retrying")}</option>
                                <option value="FAILED">{t("Failed")}</option>
                            </select>

                            <button
                                type="button"
                                className="notif-btn-icon"
                                onClick={() => refetchNotifs()}
                                title={t("Sync Live Dispatch Queue")}
                            >
                                <span className="notif-refresh-icon">↺</span>
                            </button>
                        </div>
                    </div>

                    {loadingNotifications ? (
                        <Spinner label={t("Loading Dispatch Queue...")} />
                    ) : filteredNotifications.length === 0 ? (
                        <Empty message={t("No notification records match the current filter or department rights.")} />
                    ) : (
                        <div className="notif-table-wrapper">
                            <div className="notif-table-scroll">
                                <table className="notif-table">
                                    <thead>
                                        <tr>
                                            <th>{t("Channel")}</th>
                                            <th>{t("Activity & Subject")}</th>
                                            <th>{t("Recipient Target")}</th>
                                            <th>{t("Message Preview")}</th>
                                            <th>{t("Required Permission")}</th>
                                            <th>{t("Status")}</th>
                                            <th>{t("Timestamp")}</th>
                                            <th style={{ textAlign: "right" }}>{t("Actions")}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredNotifications.map((n) => {
                                            const ch = channels.find((c) => c.id === n.channel_id);
                                            const channelCode = ch?.channel_code || "ALERT";
                                            const channelClass =
                                                channelCode === "SMS"
                                                    ? "chan-sms"
                                                    : channelCode === "EMAIL"
                                                        ? "chan-email"
                                                        : channelCode === "PUSH"
                                                            ? "chan-push"
                                                            : "chan-default";

                                            const statusClass =
                                                n.status_code === "DELIVERED"
                                                    ? "status-delivered"
                                                    : n.status_code === "SENT"
                                                        ? "status-sent"
                                                        : n.status_code === "FAILED"
                                                            ? "status-failed"
                                                            : n.status_code === "RETRYING"
                                                                ? "status-retrying"
                                                                : "status-queued";

                                            // Resolve recipient display
                                            const matchedStaff = staffUsers.find((u) => u.id === n.user_id);
                                            const matchedDept = departments.find((d) => d.id === n.department_id);

                                            return (
                                                <tr key={n.id}>
                                                    <td>
                                                        <span className={`notif-chan-pill ${channelClass}`}>
                                                            <span>{channelCode === "SMS" ? "" : channelCode === "EMAIL" ? "" : ""}</span>
                                                            <span>{channelCode}</span>
                                                        </span>
                                                    </td>
                                                    <td>
                                                        <div className="space-y-1">
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                {n.activity_type && (
                                                                    <span className="notif-activity-tag">{n.activity_type}
                                                                    </span>
                                                                )}
                                                                <span className="notif-category-tag">
                                                                    {n.category_code}
                                                                </span>
                                                            </div>
                                                            <p className="font-bold text-white truncate max-w-xs" style={{ margin: "2px 0 0" }}>
                                                                {n.subject || "Direct Alert"}
                                                            </p>
                                                        </div>
                                                    </td>
                                                    <td>
                                                        {n.recipient_type_code === "ALL_STAFF" || n.recipient_type_code === "ORGANIZATION" ? (
                                                            <span className="notif-target-badge target-org">
                                                                <span>{t("Entire Organization")}</span>
                                                            </span>
                                                        ) : n.recipient_type_code === "DEPARTMENT" || n.department_id ? (
                                                            <span className="notif-target-badge target-dept">
                                                                <span>Dept: {matchedDept?.name || n.destination.replace(/^DEPARTMENT:\s*/i, "")}</span>
                                                            </span>
                                                        ) : n.recipient_type_code === "USER" || n.user_id ? (
                                                            <div className="space-y-1">
                                                                <span className="notif-target-badge target-user">
                                                                    <span>{matchedStaff?.full_name || matchedStaff?.username || "Staff User"}</span>
                                                                </span>
                                                                <div className="text-[10.5px] font-mono text-muted truncate max-w-[200px]" style={{ paddingLeft: "4px" }}>
                                                                    {n.destination}
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <span className="notif-target-badge target-direct font-mono">
                                                                <span>{n.destination}</span>
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="max-w-xs truncate text-slate-300 font-mono text-[11.5px]">
                                                        {n.body}
                                                    </td>
                                                    <td>
                                                        {n.required_permission ? (
                                                            <span className="notif-perm-tag">
                                                                <span>{n.required_permission}</span>
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted text-[11px]">{t("General / Public")}</span>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <span className={`notif-status-badge ${statusClass}`}>
                                                            <span className="notif-status-dot" />
                                                            <span>{n.status_code}</span>
                                                        </span>
                                                    </td>
                                                    <td className="font-mono text-[11px] text-muted whitespace-nowrap">
                                                        {n.created_at ? new Date(n.created_at).toLocaleString() : "—"}
                                                    </td>
                                                    <td style={{ textAlign: "right" }} className="whitespace-nowrap">
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            {n.action_url && (
                                                                <a
                                                                    href={n.action_url}
                                                                    className="notif-action-btn"
                                                                >
                                                                    Act Now</a>
                                                            )}
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedNotification(n);
                                                                    setShowDetailModal(true);
                                                                }}
                                                                className="notif-diag-btn"
                                                            >
                                                                <span>{t("Diagnostics")}</span>
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* ═════════════════ TAB 2: TEMPLATES ═════════════════ */}
            {activeTab === "TEMPLATES" && (
                <div className="space-y-4">
                    <div className="notif-toolbar">
                        <p className="text-xs text-slate-300 font-medium">
                            {t("Configured message templates with dynamic variable tokens")} <code className="notif-token-chip">{"{{variable_name}}"}</code>
                        </p>
                        <button
                            type="button"
                            onClick={handleOpenCreateTemplate}
                            className="notif-btn notif-btn-primary"
                        >
                            {t("+ Add New Template")}
                        </button>
                    </div>

                    {loadingTemplates ? (
                        <Spinner label="Loading Templates..." />
                    ) : templates.length === 0 ? (
                        <Empty message={t("No notification templates found. Click 'Initialize Default Channels' above to generate standard banking templates.")} />
                    ) : (
                        <div className="notif-template-grid">
                            {templates.map((tmpl) => {
                                const ch = channels.find((c) => c.id === tmpl.channel_id);
                                const channelCode = ch?.channel_code || "ALERT";
                                const channelClass =
                                    channelCode === "SMS"
                                        ? "chan-sms"
                                        : channelCode === "EMAIL"
                                            ? "chan-email"
                                            : channelCode === "PUSH"
                                                ? "chan-push"
                                                : "chan-default";

                                return (
                                    <div key={tmpl.id} className="notif-template-card">
                                        <div className="space-y-2">
                                            <div className="notif-tmpl-top">
                                                <div className="flex items-center gap-1.5">
                                                    <span className={`notif-chan-pill ${channelClass}`}>
                                                        <span>{channelCode === "SMS" ? "" : channelCode === "EMAIL" ? "" : ""}</span>
                                                        <span>{channelCode} • {tmpl.category_code}</span>
                                                    </span>
                                                </div>
                                                <span className={`notif-status-badge ${tmpl.is_active ? "status-delivered" : "status-retrying"}`}>
                                                    <span className="notif-status-dot" />
                                                    <span>{tmpl.is_active ? "Active" : "Disabled"}</span>
                                                </span>
                                            </div>

                                            <h3 className="notif-tmpl-title">
                                                {tmpl.name}
                                            </h3>
                                            <p className="notif-tmpl-code">
                                                ID: {tmpl.code}
                                            </p>

                                            {tmpl.subject_template && (
                                                <div className="notif-tmpl-subject font-mono">
                                                    Subj: {tmpl.subject_template}
                                                </div>
                                            )}

                                            <div className="notif-tmpl-body">
                                                {tmpl.body_template}
                                            </div>

                                            {tmpl.variables && tmpl.variables.length > 0 && (
                                                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                                    {tmpl.variables.map((v) => (
                                                        <span key={v} className="notif-token-chip">
                                                            {`{{${v}}}`}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        <div className="notif-tmpl-foot">
                                            <span className="notif-tmpl-version">
                                                v{tmpl.version} • Priority: {tmpl.priority_code}
                                            </span>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenEditTemplate(tmpl)}
                                                    className="notif-diag-btn"
                                                >
                                                    {t("Edit")}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        handleSelectTemplateForSend(tmpl.id);
                                                        setShowSendModal(true);
                                                    }}
                                                    className="notif-action-btn"
                                                >
                                                    {t("Test Dispatch")}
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

            {/* ═════════════════ TAB 3: CHANNELS ═════════════════ */}
            {activeTab === "CHANNELS" && (
                <div className="space-y-4">
                    <div className="notif-channel-grid">
                        {channels.map((ch) => (
                            <div key={ch.id} className="notif-channel-card">
                                <div className="notif-channel-top">
                                    <div className="notif-channel-icon-wrap">
                                        <span className="notif-channel-icon">
                                            {ch.channel_code === "SMS" ? "" : ch.channel_code === "EMAIL" ? "" : ""}
                                        </span>
                                        <div>
                                            <h3 className="notif-channel-name">{ch.name}</h3>
                                            <span className="notif-channel-code">{ch.code}</span>
                                        </div>
                                    </div>
                                    <span className={`notif-status-badge ${ch.is_active ? "status-delivered" : "status-retrying"}`}>
                                        <span className="notif-status-dot" />
                                        <span>{ch.is_active ? "Operational" : "Disabled"}</span>
                                    </span>
                                </div>

                                <p className="notif-channel-desc">
                                    {ch.description || "Active messaging channel provider engine configured for enterprise broadcast."}
                                </p>

                                <div className="notif-channel-meta">
                                    <div className="notif-channel-row">
                                        <span>{t("Provider Engine:")}</span>
                                        <strong>{ch.provider || "Integrated Gateway"}</strong>
                                    </div>
                                    <div className="notif-channel-row">
                                        <span>{t("Instant Delivery:")}</span>
                                        <strong style={{ color: "#00c48c" }}>{ch.is_instant ? "Yes (Real-time)" : "Batched"}</strong>
                                    </div>
                                    <div className="notif-channel-row">
                                        <span>{t("Attachments Supported:")}</span>
                                        <strong>{ch.supports_attachments ? "Yes" : "No"}</strong>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* ═════════════════ SEND NOTIFICATION MODAL ═════════════════ */}
            <Modal
                isOpen={showSendModal}
                onClose={() => setShowSendModal(false)}
                title={t("Dispatch Manual / Transactional Alert")}
                size="lg"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (targetAudience === "USER") {
                            if (selectedStaffUserIds.length === 0 && !sendForm.user_id) {
                                toast.error(t("Recipient Required"), t("Please select at least one specified staff user."));
                                return;
                            }
                            if (!sendForm.body.trim()) {
                                toast.error(t("Message Required"), t("Message body is mandatory."));
                                return;
                            }
                            sendDirectMut.mutate(sendForm);
                            return;
                        }
                        if (!sendForm.destination.trim() || !sendForm.body.trim()) {
                            toast.error(t("Validation Error"), t("Destination and message body are mandatory."));
                            return;
                        }
                        sendDirectMut.mutate(sendForm);
                    }}
                    className="notif-modal-form"
                >
                    {/* Destination Target Scope Selector (No Broadcast) */}
                    <div>
                        <label className="block text-xs font-semibold text-ink-2 mb-2">
                            {t("Recipient Destination Target *")}
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setTargetAudience("USER");
                                    const defaultUser = staffUsers[0];
                                    if (defaultUser) {
                                        setSelectedStaffUserId(defaultUser.id);
                                        setSelectedStaffUserIds((prev) => (prev.length ? prev : [defaultUser.id]));
                                        setSendForm({
                                            ...sendForm,
                                            recipient_type_code: "USER",
                                            user_id: defaultUser.id,
                                            department_id: defaultUser.department_id || undefined,
                                            destination: defaultUser.email || defaultUser.username,
                                        });
                                    } else {
                                        setSendForm({
                                            ...sendForm,
                                            recipient_type_code: "USER",
                                        });
                                    }
                                }}
                                className={`notif-audience-btn ${targetAudience === "USER" ? "is-selected" : ""}`}
                            >
                                <span className="notif-audience-title">{t("Specified User(s)")}</span>
                                <span className="notif-audience-sub">{t("Select one or more staff")}</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setTargetAudience("DEPARTMENT");
                                    setSelectedStaffUserId("");
                                    setSelectedStaffUserIds([]);
                                    const defaultDept = departments[0];
                                    if (defaultDept) {
                                        setSelectedDepartmentId(defaultDept.id);
                                        setSendForm({
                                            ...sendForm,
                                            recipient_type_code: "DEPARTMENT",
                                            department_id: defaultDept.id,
                                            user_id: undefined,
                                            destination: `DEPARTMENT: ${defaultDept.name}`,
                                        });
                                    } else {
                                        setSendForm({
                                            ...sendForm,
                                            recipient_type_code: "DEPARTMENT",
                                            user_id: undefined,
                                        });
                                    }
                                }}
                                className={`notif-audience-btn ${targetAudience === "DEPARTMENT" ? "is-selected target-dept-selected" : ""}`}
                            >
                                <span className="notif-audience-title">Department</span>
                                <span className="notif-audience-sub">{t("Group / Unit staff")}</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setTargetAudience("DIRECT");
                                    setSelectedStaffUserId("");
                                    setSelectedStaffUserIds([]);
                                    setSelectedDepartmentId("");
                                    setSendForm({
                                        ...sendForm,
                                        recipient_type_code: "PHONE",
                                        user_id: undefined,
                                        department_id: undefined,
                                        destination: "",
                                    });
                                }}
                                className={`notif-audience-btn ${targetAudience === "DIRECT" ? "is-selected target-direct-selected" : ""}`}
                            >
                                <span className="notif-audience-title">{t("External / Client")}</span>
                                <span className="notif-audience-sub">{t("Phone / Email / Client")}</span>
                            </button>
                        </div>
                    </div>

                    {/* Dynamic Recipient Target Sub-Forms */}
                    {targetAudience === "USER" && (
                        <div className="p-3.5 bg-paper-3 rounded-lg border border-rule space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-ink-2">
                                    Select Specified Staff User(s) ({selectedStaffUserIds.length} selected)
                                </span>
                                {selectedStaffUserIds.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedStaffUserIds([]);
                                            setSelectedStaffUserId("");
                                            setSendForm({ ...sendForm, user_id: undefined, destination: "" });
                                        }}
                                        className="text-xs text-accent hover:underline cursor-pointer"
                                    >
                                        {t("Clear selection")}
                                    </button>
                                )}
                            </div>
                            <div className="max-h-44 overflow-y-auto divide-y divide-rule rounded-lg border border-rule bg-paper-2">
                                {staffUsers.map((u) => {
                                    const checked = selectedStaffUserIds.includes(u.id);
                                    return (
                                        <label
                                            key={u.id}
                                            className={`flex items-center justify-between gap-3 px-3 py-2 text-xs cursor-pointer transition-colors ${checked ? "bg-blue-500/10" : "hover:bg-paper-3"
                                                }`}
                                        >
                                            <span className="flex items-center gap-2.5 min-w-0">
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => {
                                                        setSelectedStaffUserIds((prev) => {
                                                            const next = prev.includes(u.id)
                                                                ? prev.filter((id) => id !== u.id)
                                                                : [...prev, u.id];
                                                            const first = staffUsers.find((s) => s.id === next[0]);
                                                            setSelectedStaffUserId(first?.id || "");
                                                            setSendForm((f) => ({
                                                                ...f,
                                                                recipient_type_code: "USER",
                                                                user_id: first?.id,
                                                                department_id: first?.department_id || undefined,
                                                                destination: first ? first.email || first.username : "",
                                                            }));
                                                            return next;
                                                        });
                                                    }}
                                                    className="w-4 h-4 rounded border-rule-2 text-accent"
                                                />
                                                <span className="truncate">
                                                    <strong className="text-ink">{u.full_name}</strong>{" "}
                                                    <span className="text-muted font-mono">@{u.username}</span>
                                                </span>
                                            </span>
                                            <span className="text-muted text-[11px] truncate shrink-0">
                                                {u.department_name || "General Staff"}
                                            </span>
                                        </label>
                                    );
                                })}
                                {staffUsers.length === 0 && (
                                    <div className="p-3 text-center text-xs text-muted">{t("No staff users found.")}</div>
                                )}
                            </div>
                        </div>
                    )}

                    {targetAudience === "DEPARTMENT" && (
                        <div className="notif-dept-banner">
                            <Field label={t("Select Destination Department *")}>
                                <Select
                                    value={sendForm.department_id || selectedDepartmentId}
                                    onChange={(e) => {
                                        const deptId = e.target.value;
                                        setSelectedDepartmentId(deptId);
                                        const dept = departments.find((d) => d.id === deptId);
                                        if (dept) {
                                            setSendForm({
                                                ...sendForm,
                                                recipient_type_code: "DEPARTMENT",
                                                department_id: dept.id,
                                                user_id: undefined,
                                                destination: `DEPARTMENT: ${dept.name}`,
                                            });
                                        }
                                    }}
                                    required
                                >
                                    <option value="">{t("-- Select Destination Department --")}</option>
                                    {departments.map((d) => (
                                        <option key={d.id} value={d.id}>{d.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <p className="text-xs text-amber-300/80 leading-relaxed">
                                ℹ {t("This alert will be routed to all staff members assigned to the selected operational department.")}
                            </p>
                        </div>
                    )}

                    {targetAudience === "DIRECT" && (
                        <div className="p-3.5 bg-slate-900/80 rounded-xl border border-teal-500/30 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <Field label={t("Direct Destination (Phone # / Email) *")}>
                                    <Input
                                        placeholder={t("e.g. +250792549582 or client@example.com")}
                                        value={sendForm.destination}
                                        onChange={(e) => setSendForm({ ...sendForm, destination: e.target.value })}
                                        className="font-mono text-xs"
                                        required
                                    />
                                </Field>

                                <Field label={t("Or Select Registered Client")}>
                                    <Select
                                        value={selectedClientId}
                                        onChange={(e) => {
                                            const cid = e.target.value;
                                            setSelectedClientId(cid);
                                            const c = clients.find((client) => client.id === cid);
                                            if (c) {
                                                const dest = c.phone_number || c.email || `${c.first_name} ${c.last_name}`;
                                                setSendForm({
                                                    ...sendForm,
                                                    recipient_type_code: "CLIENT",
                                                    client_id: c.id,
                                                    destination: dest,
                                                });
                                            }
                                        }}
                                    >
                                        <option value="">-- Pick Client (Optional) --</option>
                                        {clients.map((c) => (
                                            <option key={c.id} value={c.id}>
                                                {c.first_name} {c.last_name} ({c.client_number})
                                            </option>
                                        ))}
                                    </Select>
                                </Field>
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <Field label={t("Dispatch Channel *")}>
                            <Select
                                value={sendForm.channel_id}
                                onChange={(e) => setSendForm({ ...sendForm, channel_id: e.target.value })}
                                required
                            >
                                <option value="">-- Select Channel --</option>
                                {channels.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.channel_code}: {c.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={t("Predefined Template (Optional)")}>
                            <Select
                                value={sendForm.template_id || ""}
                                onChange={(e) => handleSelectTemplateForSend(e.target.value)}
                            >
                                <option value="">{t("-- Custom Direct Message --")}</option>
                                {templates.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.name} ({t.code})
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <Field label={t("Priority Tier")}>
                            <Select
                                value={sendForm.priority_code}
                                onChange={(e) => setSendForm({ ...sendForm, priority_code: e.target.value })}
                            >
                                <option value="HIGH">{t("High (Immediate OTP / Alert)")}</option>
                                <option value="NORMAL">{t("Normal (Transactional)")}</option>
                                <option value="LOW">{t("Low (Marketing / General)")}</option>
                            </Select>
                        </Field>

                        <Field label={t("Activity Task Type")}>
                            <Select
                                value={sendForm.activity_type || ""}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    let url = "";
                                    let perm = "";
                                    if (val === "VAULT_APPROVAL") { url = "/teller"; perm = "TELLER_CASHTRANSACTION_"; }
                                    else if (val === "LOAN_DECISION") { url = "/loans"; perm = "LOAN_LOAN_"; }
                                    else if (val === "KYC_VERIFICATION") { url = "/clients"; perm = "CLIENT_KYC_"; }
                                    else if (val === "EOD_BATCH") { url = "/eod"; perm = "ACCOUNTING_"; }
                                    else if (val === "SYSTEM_BACKUP") { url = "/backups"; perm = "SYSTEM_BACKUP_"; }
                                    setSendForm({
                                        ...sendForm,
                                        activity_type: val || undefined,
                                        action_url: url || undefined,
                                        required_permission: perm || undefined,
                                    });
                                }}
                            >
                                <option value="">-- None (Direct Alert) --</option>
                                <option value="VAULT_APPROVAL"> Vault Replenishment / Transfer Approval</option>
                                <option value="LOAN_DECISION"> Loan Facility Appraisal & Decision</option>
                                <option value="KYC_VERIFICATION">High-Risk KYC Verification</option>
                                <option value="EOD_BATCH"> End of Day (EOD) Batch Closure</option>
                                <option value="SYSTEM_BACKUP"> System Backup Archive</option>
                            </Select>
                        </Field>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <Field label={t("Subject / Header (For Email & In-App)")}>
                            <Input
                                placeholder={t("e.g. Official Transaction Notice")}
                                value={sendForm.subject || ""}
                                onChange={(e) => setSendForm({ ...sendForm, subject: e.target.value })}
                                className="text-xs"
                            />
                        </Field>

                        <Field label={t("Action Target Screen (Optional)")}>
                            <Input
                                placeholder={t("e.g. /teller or /loans")}
                                value={sendForm.action_url || ""}
                                onChange={(e) => setSendForm({ ...sendForm, action_url: e.target.value })}
                                className="text-xs font-mono"
                            />
                        </Field>
                    </div>

                    <Field label={t("Message Body *")}>
                        <textarea
                            rows={4}
                            required
                            placeholder={t("Type the message body to be dispatched...")}
                            value={sendForm.body}
                            onChange={(e) => setSendForm({ ...sendForm, body: e.target.value })}
                            className="notif-textarea"
                        />
                    </Field>

                    <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-700/60">
                        <Button type="button" variant="ghost" onClick={() => setShowSendModal(false)}>
                            Cancel
                        </Button>
                        <button
                            type="submit"
                            disabled={sendDirectMut.isPending}
                            className="notif-btn notif-btn-primary"
                        >
                            {sendDirectMut.isPending ? "Sending..." : " Send Notification"}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* ═════════════════ TEMPLATE CREATE/EDIT MODAL ═════════════════ */}
            <Modal
                isOpen={showTemplateModal}
                onClose={() => setShowTemplateModal(false)}
                title={editingTemplate ? "Edit Notification Template" : "Create Notification Template"}
                size="lg"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        const payload = {
                            ...templateForm,
                            institution_id: institutionId || undefined,
                            variables: templateForm.variables.split(",").map((v) => v.trim()).filter(Boolean),
                        };

                        if (editingTemplate) {
                            updateTemplateMut.mutate({ id: editingTemplate.id, data: payload });
                        } else {
                            createTemplateMut.mutate(payload);
                        }
                    }}
                    className="notif-modal-form"
                >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <Field label={t("Template Code (Unique) *")}>
                            <Input
                                placeholder={t("e.g. CASA_DEPOSIT_SMS")}
                                value={templateForm.code}
                                onChange={(e) => setTemplateForm({ ...templateForm, code: e.target.value.toUpperCase() })}
                                className="font-mono text-xs "
                                required
                                disabled={!!editingTemplate}
                            />
                        </Field>

                        <Field label={t("Template Title *")}>
                            <Input
                                placeholder={t("e.g. CASA Deposit Alert")}
                                value={templateForm.name}
                                onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
                                className="text-xs"
                                required
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <Field label={t("Channel *")}>
                            <Select
                                value={templateForm.channel_id}
                                onChange={(e) => setTemplateForm({ ...templateForm, channel_id: e.target.value })}
                                required
                            >
                                <option value="">-- Select Channel --</option>
                                {channels.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.channel_code}: {c.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={t("Category")}>
                            <Select
                                value={templateForm.category_code}
                                onChange={(e) => setTemplateForm({ ...templateForm, category_code: e.target.value as any })}
                            >
                                <option value="TRANSACTIONAL">Transactional</option>
                                <option value="SECURITY">Security / OTP</option>
                                <option value="STATEMENT">Statement / Report</option>
                                <option value="MARKETING">Marketing / Broadcast</option>
                            </Select>
                        </Field>
                    </div>

                    <Field label={t("Subject Template (Optional for SMS)")}>
                        <Input
                            placeholder={t("e.g. Official Credit Notice - Account {{account_number}}")}
                            value={templateForm.subject_template}
                            onChange={(e) => setTemplateForm({ ...templateForm, subject_template: e.target.value })}
                            className="text-xs"
                        />
                    </Field>

                    <Field label={t("Body Template * (Use {{token}} placeholders)")}>
                        <textarea
                            rows={4}
                            required
                            placeholder={t("e.g. Dear {{customer_name}}, your account {{account_number}} was credited with {{amount}} {{currency}}.")}
                            value={templateForm.body_template}
                            onChange={(e) => setTemplateForm({ ...templateForm, body_template: e.target.value })}
                            className="notif-textarea"
                        />
                    </Field>

                    <Field label={t("Variables (Comma separated list)")}>
                        <Input
                            placeholder={t("customer_name, account_number, amount, currency, balance, reference")}
                            value={templateForm.variables}
                            onChange={(e) => setTemplateForm({ ...templateForm, variables: e.target.value })}
                            className="font-mono text-xs"
                        />
                    </Field>

                    <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-700/60">
                        <Button type="button" variant="ghost" onClick={() => setShowTemplateModal(false)}>
                            Cancel
                        </Button>
                        <button
                            type="submit"
                            disabled={createTemplateMut.isPending || updateTemplateMut.isPending}
                            className="notif-btn notif-btn-primary"
                        >
                            {editingTemplate ? "Save Changes" : "Create Template"}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* ═════════════════ DETAIL & DELIVERY LOGS MODAL ═════════════════ */}
            <Modal
                isOpen={showDetailModal}
                onClose={() => setShowDetailModal(false)}
                title={t("Notification Delivery Diagnostics & Logs")}
                size="lg"
            >
                {selectedNotification && (() => {
                    const matchedStaff = staffUsers.find((u) => u.id === selectedNotification.user_id);
                    const matchedDept = departments.find((d) => d.id === selectedNotification.department_id);

                    return (
                        <div className="space-y-4 text-xs">
                            <div className="p-4 bg-slate-900/90 rounded-xl border border-slate-700/60 grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                                <div>
                                    <span className="text-muted block text-[10px]  font-bold">Status</span>
                                    <span className="font-bold text-white text-xs">{selectedNotification.status_code}</span>
                                </div>
                                <div>
                                    <span className="text-muted block text-[10px]  font-bold">{t("Recipient Scope")}</span>
                                    <span className="font-bold text-indigo-400 truncate block text-xs">
                                        {selectedNotification.recipient_type_code === "ALL_STAFF" || selectedNotification.recipient_type_code === "ORGANIZATION"
                                            ? " Entire Org"
                                            : selectedNotification.recipient_type_code === "DEPARTMENT" || selectedNotification.department_id
                                                ? `Dept: ${matchedDept?.name || "Department"}`
                                                : selectedNotification.recipient_type_code === "USER" || selectedNotification.user_id
                                                    ? ` User: ${matchedStaff?.full_name || "Staff"}`
                                                    : " Direct / Client"}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-muted block text-[10px]  font-bold">Destination</span>
                                    <span className="font-bold text-slate-200 truncate block text-xs">{selectedNotification.destination}</span>
                                </div>
                                <div>
                                    <span className="text-muted block text-[10px]  font-bold">Reference</span>
                                    <span className="font-bold text-indigo-300 truncate block text-xs">{selectedNotification.provider_reference || "—"}</span>
                                </div>
                            </div>

                            <div className="p-4 bg-slate-900/90 rounded-xl border border-slate-700/60 space-y-2">
                                <span className="font-bold text-slate-300 block text-xs ">Rendered Content</span>
                                {selectedNotification.subject && (
                                    <p className="font-bold text-white text-xs">Subject: {selectedNotification.subject}</p>
                                )}
                                <div className="notif-tmpl-body whitespace-pre-wrap">
                                    {selectedNotification.body}
                                </div>
                            </div>

                            {/* Delivery Attempts List */}
                            <div className="space-y-2">
                                <h4 className="font-bold text-slate-300 text-xs ">
                                    {t("Delivery Attempts History (")}{deliveryLogs.length})
                                </h4>
                                {deliveryLogs.length === 0 ? (
                                    <p className="text-muted italic">{t("No attempt logs recorded yet.")}</p>
                                ) : (
                                    <div className="notif-diag-grid">
                                        {deliveryLogs.map((log) => (
                                            <div key={log.id} className="notif-diag-card">
                                                <div className="notif-diag-head">
                                                    <span className="font-bold text-white">
                                                        Attempt #{log.attempt_number} • {log.provider || "Gateway Engine"}
                                                    </span>
                                                    <span className={`notif-status-badge ${log.status_code === "DELIVERED" ? "status-delivered" : "status-failed"}`}>
                                                        <span className="notif-status-dot" />
                                                        <span>{log.status_code}</span>
                                                    </span>
                                                </div>
                                                <div className="text-muted flex items-center justify-between text-[11px]">
                                                    <span>Duration: {log.duration_ms ? `${log.duration_ms}ms` : "—"}</span>
                                                    <span>{log.attempted_at ? new Date(log.attempted_at).toLocaleString() : ""}</span>
                                                </div>
                                                {log.error_message && (
                                                    <div className="notif-diag-error">
                                                        Error: {log.error_message}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="flex justify-end pt-3 border-t border-slate-700/60">
                                <Button variant="ghost" onClick={() => setShowDetailModal(false)}>
                                    Close
                                </Button>
                            </div>
                        </div>
                    );
                })()}
            </Modal>
        </div>
    );
};
