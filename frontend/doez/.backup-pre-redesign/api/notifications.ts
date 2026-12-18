import { api } from "./client";

export interface NotificationChannel {
    id: string;
    channel_code: "SMS" | "EMAIL" | "PUSH" | "WEBHOOK" | "IN_APP";
    code: string;
    name: string;
    description?: string;
    is_instant: boolean;
    supports_attachments: boolean;
    supports_html: boolean;
    max_length?: number;
    provider?: string;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface NotificationTemplate {
    id: string;
    institution_id?: string;
    code: string;
    name: string;
    description?: string;
    channel_id: string;
    category_code: "TRANSACTIONAL" | "MARKETING" | "SECURITY" | "STATEMENT" | "SYSTEM";
    language_code: string;
    subject_template?: string;
    body_template: string;
    priority_code: "LOW" | "NORMAL" | "HIGH" | "URGENT";
    variables?: string[];
    is_active: boolean;
    version: number;
    created_at?: string;
    updated_at?: string;
}

export interface NotificationItem {
    id: string;
    institution_id: string;
    template_id?: string;
    channel_id: string;
    recipient_type_code: "USER" | "CLIENT" | "SYSTEM" | "PHONE" | "EMAIL" | "ALL_STAFF" | "ORGANIZATION" | "DEPARTMENT";
    user_id?: string;
    department_id?: string;
    client_id?: string;
    destination: string;
    subject?: string;
    body: string;
    entity_type?: string;
    entity_id?: string;
    activity_type?: string;
    required_permission?: string;
    action_url?: string;
    category_code: string;
    priority_code: string;
    status_code: "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED" | "RETRYING";
    scheduled_for?: string;
    expires_at?: string;
    attempt_count: number;
    max_attempts: number;
    last_attempt_at?: string;
    sent_at?: string;
    delivered_at?: string;
    read_at?: string;
    failed_at?: string;
    failure_reason?: string;
    provider_reference?: string;
    created_at?: string;
}

export interface NotificationLogItem {
    id: string;
    notification_id: string;
    channel_id?: string;
    attempt_number: number;
    status_code: string;
    provider?: string;
    provider_reference?: string;
    error_code?: string;
    error_message?: string;
    attempted_at: string;
    completed_at?: string;
    duration_ms?: number;
}

export interface CreateNotificationPayload {
    institution_id: string;
    channel_id: string;
    template_id?: string;
    recipient_type_code: string;
    destination: string;
    user_id?: string;
    department_id?: string;
    client_id?: string;
    subject?: string;
    body: string;
    variables?: Record<string, any>;
    activity_type?: string;
    required_permission?: string;
    action_url?: string;
    category_code?: string;
    priority_code?: string;
}

export const NotificationAPI = {
    // Channels
    listChannels: (activeOnly: boolean = false) =>
        api.get<NotificationChannel[]>("/notifications/channels", { params: { active_only: activeOnly } }).then((r) => r.data),
    
    getChannel: (id: string) =>
        api.get<NotificationChannel>(`/notifications/channels/${id}`).then((r) => r.data),
    
    createChannel: (data: Partial<NotificationChannel>) =>
        api.post<NotificationChannel>("/notifications/channels", data).then((r) => r.data),
    
    updateChannel: (id: string, data: Partial<NotificationChannel>) =>
        api.patch<NotificationChannel>(`/notifications/channels/${id}`, data).then((r) => r.data),

    // Templates
    listTemplates: (params?: { institution_id?: string; channel_id?: string; active_only?: boolean }) =>
        api.get<NotificationTemplate[]>("/notifications/templates", { params }).then((r) => r.data),
    
    getTemplate: (id: string) =>
        api.get<NotificationTemplate>(`/notifications/templates/${id}`).then((r) => r.data),
    
    createTemplate: (data: Partial<NotificationTemplate>) =>
        api.post<NotificationTemplate>("/notifications/templates", data).then((r) => r.data),
    
    updateTemplate: (id: string, data: Partial<NotificationTemplate>) =>
        api.patch<NotificationTemplate>(`/notifications/templates/${id}`, data).then((r) => r.data),

    // Notifications (Queue / Dispatched)
    listNotifications: (params?: {
        institution_id?: string;
        status_code?: string;
        channel_id?: string;
        user_id?: string;
        department_id?: string;
        activity_type?: string;
        filter_by_permissions?: boolean;
        limit?: number;
        offset?: number;
    }) =>
        api.get<NotificationItem[]>("/notifications", { params }).then((r) => r.data),
    
    getNotification: (id: string) =>
        api.get<NotificationItem>(`/notifications/${id}`).then((r) => r.data),
    
    queueNotification: (data: CreateNotificationPayload) =>
        api.post<NotificationItem>("/notifications", data).then((r) => r.data),
    
    sendDirect: (data: CreateNotificationPayload) =>
        api.post<NotificationItem>("/notifications/send-direct", data).then((r) => r.data),

    listLogs: (notificationId: string) =>
        api.get<NotificationLogItem[]>(`/notifications/${notificationId}/logs`).then((r) => r.data),

    markRead: (id: string) =>
        api.post<NotificationItem>(`/notifications/${id}/read`).then((r) => r.data),

    markAllRead: (institutionId?: string) =>
        api.post<{ status: string; updated_count: number }>("/notifications/mark-all-read", null, { params: { institution_id: institutionId } }).then((r) => r.data),

    seedDefaults: (institutionId?: string) =>
        api.post<{ status: string; channels_count: number; templates_created: number; activities_seeded?: number }>("/notifications/seed-defaults", null, { params: { institution_id: institutionId } }).then((r) => r.data),
};
