import React, { useState, useRef, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NotificationAPI, type NotificationItem } from "../api/notifications";
import { useAuth } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { Modal, Badge, Button, Spinner } from "./ui";

export const NotificationBell: React.FC = () => {
    const { user } = useAuth();
    const { isAdmin, departmentName, canAccessRoute } = usePermissions();
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const [isOpen, setIsOpen] = useState(false);
    const [selectedNotif, setSelectedNotif] = useState<NotificationItem | null>(null);
    const [filter, setFilter] = useState<"ALL" | "ACTIVITIES" | "UNREAD">("ALL");
    const dropdownRef = useRef<HTMLDivElement>(null);

    const institutionId = user?.institution_id;

    // Fetch live notifications filtered by staff department permissions
    const { data: notifications = [], isLoading, refetch } = useQuery({
        queryKey: ["navbar-notifications", institutionId, user?.id],
        queryFn: () =>
            NotificationAPI.listNotifications({
                institution_id: institutionId || undefined,
                filter_by_permissions: true,
                limit: 40,
            }),
        refetchInterval: 8000,
        staleTime: 4000,
        retry: 2,
        retryDelay: 1000,
    });

    // Calculate unread / pending count
    const unreadCount = useMemo(() => {
        return notifications.filter((n) => n.status_code !== "READ" && n.status_code !== "FAILED").length;
    }, [notifications]);

    // Filter notifications based on tab
    const filteredNotifications = useMemo(() => {
        return notifications.filter((n) => {
            if (filter === "UNREAD") return n.status_code !== "READ";
            if (filter === "ACTIVITIES") return Boolean(n.activity_type || n.action_url);
            return true;
        });
    }, [notifications, filter]);

    // Mark as read mutation
    const markReadMutation = useMutation({
        mutationFn: (id: string) => NotificationAPI.markRead(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["navbar-notifications"] });
            queryClient.invalidateQueries({ queryKey: ["notifications-queue"] });
        },
    });

    // Mark all read mutation
    const markAllReadMutation = useMutation({
        mutationFn: () => NotificationAPI.markAllRead(institutionId),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["navbar-notifications"] });
            queryClient.invalidateQueries({ queryKey: ["notifications-queue"] });
        },
    });

    // Close dropdown on outside click
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        if (isOpen) {
            document.addEventListener("mousedown", handleClickOutside);
        }
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, [isOpen]);

    const handleItemClick = (item: NotificationItem) => {
        setSelectedNotif(item);
        if (item.status_code !== "READ") {
            markReadMutation.mutate(item.id);
        }
    };

    const handleExecuteAction = (actionUrl?: string) => {
        if (!actionUrl) return;
        setIsOpen(false);
        setSelectedNotif(null);
        navigate(actionUrl);
    };

    const getActivityBadge = (activityType?: string) => {
        if (!activityType) return null;
        switch (activityType) {
            case "TELLER_SHIFT":
                return { label: "Teller Shift", color: "bg-amber-100 text-amber-800 border-amber-300", icon: "🕒" };
            case "VAULT_APPROVAL":
                return { label: "Vault Approval", color: "bg-amber-100 text-amber-800 border-amber-300", icon: "🏧" };
            case "LOAN_DECISION":
                return { label: "Loan Decision", color: "bg-emerald-100 text-emerald-800 border-emerald-300", icon: "💸" };
            case "KYC_VERIFICATION":
                return { label: "KYC Verification", color: "bg-purple-100 text-purple-800 border-purple-300", icon: "🛡️" };
            case "EOD_BATCH":
                return { label: "EOD Batch", color: "bg-indigo-100 text-indigo-800 border-indigo-300", icon: "🌙" };
            case "PROVISIONING_RUN":
                return { label: "Loan Provisioning", color: "bg-amber-100 text-amber-800 border-amber-300", icon: "📉" };
            case "SYSTEM_BACKUP":
                return { label: "System Backup", color: "bg-blue-100 text-blue-800 border-blue-300", icon: "💾" };
            case "CASH_TRANSACTION":
                return { label: "Cash Operation", color: "bg-blue-100 text-blue-800 border-blue-300", icon: "💵" };
            default:
                return { label: activityType, color: "bg-slate-100 text-slate-700 border-slate-300", icon: "⚡" };
        }
    };

    const getChannelIcon = (type?: string, dest?: string) => {
        if (type === "SMS" || dest?.includes("+") || (dest && /^\d+$/.test(dest))) return "📱";
        if (type === "EMAIL" || dest?.includes("@")) return "✉️";
        if (type === "PUSH") return "🔔";
        if (type === "WEBHOOK") return "🌐";
        return "💬";
    };

    const formatRelativeTime = (dateStr?: string) => {
        if (!dateStr) return "Just now";
        const date = new Date(dateStr);
        const now = new Date();
        const diffSecs = Math.floor((now.getTime() - date.getTime()) / 1000);

        if (diffSecs < 60) return "Just now";
        if (diffSecs < 3600) return `${Math.floor(diffSecs / 60)}m ago`;
        if (diffSecs < 86400) return `${Math.floor(diffSecs / 3600)}h ago`;
        return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    };

    return (
        <div className="relative" ref={dropdownRef}>
            {/* Bell Trigger Button */}
            <button
                type="button"
                id="navbar-notification-bell-btn"
                onClick={() => setIsOpen((prev) => !prev)}
                className={`relative p-2 rounded-xl border transition flex items-center justify-center group ${
                    isOpen
                        ? "bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-600/30"
                        : "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200/80"
                }`}
                title="Notifications"
                aria-label="Notifications"
            >
                {/* SVG Bell Icon */}
                <svg
                    className={`w-4 h-4 transition-transform group-hover:scale-110 ${unreadCount > 0 ? "animate-[wiggle_1s_ease-in-out_infinite]" : ""}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                    />
                </svg>

                {/* Unread Counter Badge */}
                {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-extrabold text-white shadow-xs animate-bounce">
                        {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                )}
            </button>

            {/* Dropdown Menu */}
            {isOpen && (
                <div className="absolute right-0 mt-2.5 w-[min(420px,calc(100vw-24px))] max-w-[calc(100vw-24px)] rounded-2xl bg-white border border-slate-200 shadow-2xl shadow-slate-900/20 z-50 overflow-hidden flex flex-col animate-in fade-in slide-in-from-top-2 duration-150">
                    {/* Header */}
                    <div className="p-3.5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
                        <div className="flex items-center gap-2 overflow-hidden">
                            <span className="text-base flex-shrink-0">🔔</span>
                            <div className="overflow-hidden">
                                <div className="flex items-center gap-1.5">
                                    <h3 className="text-xs font-bold tracking-tight">Notification Hub</h3>
                                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-500/30 text-indigo-300 font-semibold border border-indigo-500/40 truncate max-w-[150px]">
                                        {departmentName || (isAdmin ? "Admin Rights" : "Staff User")}
                                    </span>
                                </div>
                                <p className="text-[10px] text-slate-400">
                                    {unreadCount > 0 ? `${unreadCount} actionable alert${unreadCount > 1 ? "s" : ""}` : "All department activities caught up"}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                            {unreadCount > 0 && (
                                <button
                                    type="button"
                                    onClick={() => markAllReadMutation.mutate()}
                                    disabled={markAllReadMutation.isPending}
                                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[10px] font-semibold transition flex items-center gap-1 border border-slate-700"
                                    title="Mark all as read"
                                >
                                    <span>✓</span>
                                    <span>Read all</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => refetch()}
                                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white text-xs transition"
                                title="Refresh"
                            >
                                🔄
                            </button>
                        </div>
                    </div>

                    {/* Filter Tabs */}
                    <div className="flex border-b border-slate-100 bg-slate-50/80 px-2 pt-1 gap-1 text-[11px] font-medium">
                        <button
                            type="button"
                            onClick={() => setFilter("ALL")}
                            className={`px-3 py-1.5 rounded-t-lg transition border-b-2 font-bold ${
                                filter === "ALL"
                                    ? "border-indigo-600 text-indigo-600 bg-white"
                                    : "border-transparent text-slate-500 hover:text-slate-800"
                            }`}
                        >
                            All ({notifications.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setFilter("ACTIVITIES")}
                            className={`px-3 py-1.5 rounded-t-lg transition border-b-2 font-bold flex items-center gap-1 ${
                                filter === "ACTIVITIES"
                                    ? "border-indigo-600 text-indigo-600 bg-white"
                                    : "border-transparent text-slate-500 hover:text-slate-800"
                            }`}
                        >
                            <span>⚡ Tasks & Activities</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setFilter("UNREAD")}
                            className={`px-3 py-1.5 rounded-t-lg transition border-b-2 font-bold ${
                                filter === "UNREAD"
                                    ? "border-indigo-600 text-indigo-600 bg-white"
                                    : "border-transparent text-slate-500 hover:text-slate-800"
                            }`}
                        >
                            Unread ({unreadCount})
                        </button>
                    </div>

                    {/* Notifications List */}
                    <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
                        {isLoading && (
                            <div className="p-8 flex flex-col items-center justify-center gap-2 text-slate-400">
                                <Spinner size="sm" />
                                <span className="text-xs">Checking department activity rights...</span>
                            </div>
                        )}

                        {!isLoading && filteredNotifications.length === 0 && (
                            <div className="p-8 text-center flex flex-col items-center justify-center gap-2">
                                <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-xl">
                                    📭
                                </div>
                                <p className="text-xs font-bold text-slate-700">No activity alerts for your department</p>
                                <p className="text-[11px] text-slate-400">
                                    {filter === "UNREAD"
                                        ? "All required department activities have been resolved!"
                                        : "No operational activities match your department's access permissions."}
                                </p>
                            </div>
                        )}

                        {!isLoading &&
                            filteredNotifications.map((n) => {
                                const isUnread = n.status_code !== "READ";
                                const actBadge = getActivityBadge(n.activity_type);

                                return (
                                    <div
                                        key={n.id}
                                        onClick={() => handleItemClick(n)}
                                        className={`p-3.5 transition cursor-pointer hover:bg-slate-50/90 flex gap-3 relative group ${
                                            isUnread ? "bg-indigo-50/30 font-medium" : "bg-white text-slate-600"
                                        }`}
                                    >
                                        {/* Unread indicator bar */}
                                        {isUnread && (
                                            <div className="absolute left-0 top-0 bottom-0 w-1 bg-indigo-600 rounded-r" />
                                        )}

                                        {/* Channel/Activity Icon */}
                                        <div className="w-9 h-9 rounded-xl bg-slate-100 group-hover:bg-white border border-slate-200/80 flex items-center justify-center text-sm flex-shrink-0 shadow-xs">
                                            {actBadge ? actBadge.icon : getChannelIcon(n.category_code, n.destination)}
                                        </div>

                                        {/* Content */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center justify-between gap-1 mb-0.5">
                                                <span className="text-xs font-bold text-slate-800 truncate">
                                                    {n.subject || n.category_code || "Operational Alert"}
                                                </span>
                                                <span className="text-[10px] text-slate-400 font-medium flex-shrink-0">
                                                    {formatRelativeTime(n.created_at || n.sent_at)}
                                                </span>
                                            </div>

                                            <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                                                {n.body}
                                            </p>

                                            <div className="mt-2 flex items-center justify-between gap-1.5 flex-wrap">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    {actBadge && (
                                                        <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold border ${actBadge.color}`}>
                                                            {actBadge.label}
                                                        </span>
                                                    )}

                                                    <span
                                                        className={`text-[9px] px-1.5 py-0.2 rounded-full font-bold uppercase ${
                                                            n.status_code === "DELIVERED" || n.status_code === "READ"
                                                                ? "bg-emerald-100 text-emerald-700"
                                                                : n.status_code === "FAILED"
                                                                ? "bg-rose-100 text-rose-700"
                                                                : "bg-amber-100 text-amber-700"
                                                        }`}
                                                    >
                                                        {n.status_code}
                                                    </span>

                                                    {n.priority_code === "URGENT" && (
                                                        <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-rose-600 text-white font-black animate-pulse">
                                                            URGENT
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Action Button */}
                                                {n.action_url && (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleExecuteAction(n.action_url);
                                                        }}
                                                        className={`py-0.5 px-2 rounded-lg text-white text-[10px] font-bold transition flex items-center gap-1 shadow-xs ${
                                                            n.activity_type === "EOD_BATCH" || n.activity_type === "PROVISIONING_RUN"
                                                                ? "bg-rose-600 hover:bg-rose-700 animate-pulse"
                                                                : "bg-indigo-600 hover:bg-indigo-700"
                                                        }`}
                                                    >
                                                        <span>{n.activity_type === "EOD_BATCH" || n.activity_type === "PROVISIONING_RUN" ? "Execute Batch" : "Act Now"}</span>
                                                        <span>→</span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                    </div>

                    {/* Footer Actions */}
                    <div className="p-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                setIsOpen(false);
                                navigate("/notifications");
                            }}
                            className="flex-1 py-1.5 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs transition text-center flex items-center justify-center gap-1.5 border border-indigo-200/60"
                        >
                            <span>Open Notification Hub</span>
                            <span>→</span>
                        </button>
                    </div>
                </div>
            )}

            {/* Notification Detail Inspection Modal */}
            <Modal
                isOpen={!!selectedNotif}
                onClose={() => setSelectedNotif(null)}
                title="Operational Activity & Message Details"
                subtitle={selectedNotif ? `ID: ${selectedNotif.id}` : undefined}
                size="md"
            >
                {selectedNotif && (
                    <div className="space-y-4">
                        {/* Header card */}
                        <div className="p-4 rounded-2xl bg-slate-900 text-white flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-slate-800 flex items-center justify-center text-lg">
                                    {selectedNotif.activity_type
                                        ? getActivityBadge(selectedNotif.activity_type)?.icon
                                        : getChannelIcon(selectedNotif.category_code, selectedNotif.destination)}
                                </div>
                                <div>
                                    <h4 className="text-sm font-bold">{selectedNotif.subject || "Operational Activity"}</h4>
                                    <p className="text-[10px] text-slate-400 font-mono">Recipient: {selectedNotif.destination}</p>
                                </div>
                            </div>
                            <Badge
                                color={
                                    selectedNotif.status_code === "DELIVERED" || selectedNotif.status_code === "READ"
                                        ? "green"
                                        : selectedNotif.status_code === "FAILED"
                                        ? "red"
                                        : "yellow"
                                }
                            >
                                {selectedNotif.status_code}
                            </Badge>
                        </div>

                        {/* Body Message */}
                        <div>
                            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                Activity Description / Payload
                            </label>
                            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 font-mono whitespace-pre-wrap leading-relaxed">
                                {selectedNotif.body}
                            </div>
                        </div>

                        {/* Activity Rights & Department Requirement */}
                        <div className="p-3.5 rounded-xl bg-indigo-50/50 border border-indigo-100 flex items-center justify-between">
                            <div>
                                <span className="text-[10px] uppercase font-bold text-indigo-700 block">
                                    Required Department Permission
                                </span>
                                <span className="text-xs font-mono font-bold text-slate-800">
                                    {selectedNotif.required_permission || "GENERAL_STAFF_ACCESS"}
                                </span>
                            </div>
                            {selectedNotif.action_url && canAccessRoute(selectedNotif.action_url) && (
                                <Button
                                    variant={selectedNotif.activity_type === "EOD_BATCH" || selectedNotif.activity_type === "PROVISIONING_RUN" ? "danger" : "primary"}
                                    size="sm"
                                    onClick={() => handleExecuteAction(selectedNotif.action_url)}
                                >
                                    <span>
                                        {selectedNotif.activity_type === "PROVISIONING_RUN"
                                            ? "Execute Provisioning Batch →"
                                            : selectedNotif.activity_type === "EOD_BATCH"
                                            ? "Execute Daily Batch →"
                                            : "Execute Activity Screen →"}
                                    </span>
                                </Button>
                            )}
                        </div>

                        {/* Metadata Grid */}
                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                <span className="text-[10px] text-slate-400 uppercase font-bold block">Activity Type</span>
                                <span className="font-semibold text-slate-700">{selectedNotif.activity_type || "DIRECT_ALERT"}</span>
                            </div>
                            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                <span className="text-[10px] text-slate-400 uppercase font-bold block">Priority</span>
                                <span className="font-semibold text-slate-700">{selectedNotif.priority_code || "NORMAL"}</span>
                            </div>
                            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                <span className="text-[10px] text-slate-400 uppercase font-bold block">Created Timestamp</span>
                                <span className="font-mono text-slate-700 text-[11px]">
                                    {selectedNotif.created_at ? new Date(selectedNotif.created_at).toLocaleString() : "N/A"}
                                </span>
                            </div>
                            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                <span className="text-[10px] text-slate-400 uppercase font-bold block">Status</span>
                                <span className="font-mono text-slate-700 text-[11px]">
                                    {selectedNotif.status_code}
                                </span>
                            </div>
                        </div>

                        <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                            <Button variant="secondary" onClick={() => setSelectedNotif(null)}>
                                Close
                            </Button>
                            <Button
                                variant="primary"
                                onClick={() => {
                                    setSelectedNotif(null);
                                    setIsOpen(false);
                                    navigate("/notifications");
                                }}
                            >
                                Open Full Notification Hub
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>
        </div>
    );
};
