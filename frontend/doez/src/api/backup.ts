import { api } from "./client";

export interface BackupItem {
    category: "DATABASE" | "IMAGES" | "FULL_SYSTEM";
    filename: string;
    file_path: string;
    size_bytes: number;
    size_human: string;
    created_at: string;
}

export interface DatabaseBackupResult {
    status: string;
    type: string;
    backup_name: string;
    file_path: string;
    file_size_bytes: number;
    file_size_human: string;
    total_tables: number;
    total_records: number;
    table_breakdown: Record<string, number>;
    timestamp: string;
}

export interface ImagesBackupResult {
    status: string;
    type: string;
    backup_name: string;
    file_path: string;
    file_size_bytes: number;
    file_size_human: string;
    total_images_extracted: number;
    category_breakdown: Record<string, number>;
    timestamp: string;
}

export interface FullSystemBackupResult {
    status: string;
    type: string;
    backup_name: string;
    file_path: string;
    file_size_human: string;
    database_backup: DatabaseBackupResult;
    images_backup: ImagesBackupResult;
    timestamp: string;
}

export interface AutoBackupSchedule {
    enabled: boolean;
    interval_minutes: number;
    backup_type: "DATABASE" | "IMAGES" | "FULL_SYSTEM";
    retention_count: number;
    last_run_at: string | null;
    next_run_at: string | null;
    last_status: "SUCCESS" | "ERROR" | null;
    last_backup_name: string | null;
    last_error: string | null;
    is_running: boolean;
    scheduler_active: boolean;
}

export interface AutoBackupScheduleUpdate {
    enabled?: boolean;
    interval_minutes?: number;
    backup_type?: "DATABASE" | "IMAGES" | "FULL_SYSTEM";
    retention_count?: number;
}

export const BackupAPI = {
    // List all existing backups
    listBackups: async (): Promise<BackupItem[]> => {
        const res = await api.get<BackupItem[]>("/admin/backups");
        return res.data;
    },

    // Trigger instant database backup (all 8 databases — extended 5m timeout)
    backupDatabase: async (): Promise<DatabaseBackupResult> => {
        const res = await api.post<DatabaseBackupResult>("/admin/backup/db", undefined, { timeout: 300000 });
        return res.data;
    },

    // Trigger instant images and media backup
    backupImages: async (): Promise<ImagesBackupResult> => {
        const res = await api.post<ImagesBackupResult>("/admin/backup/images", undefined, { timeout: 300000 });
        return res.data;
    },

    // Trigger full system snapshot backup
    backupFullSystem: async (): Promise<FullSystemBackupResult> => {
        const res = await api.post<FullSystemBackupResult>("/admin/backup/full", undefined, { timeout: 300000 });
        return res.data;
    },

    // Download backup archive file securely with Bearer authentication
    downloadBackup: async (category: string, filename: string): Promise<void> => {
        const res = await api.get(`/admin/backup/download/${category}/${filename}`, {
            responseType: "blob",
            timeout: 300000,
        });
        const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
        const link = document.createElement("a");
        link.href = blobUrl;
        link.setAttribute("download", filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(blobUrl);
    },

    getDownloadUrl: (category: string, filename: string): string => {
        return `/api/v1/admin/backup/download/${category}/${filename}`;
    },

    // Automated backup schedule
    getSchedule: async (): Promise<AutoBackupSchedule> => {
        const res = await api.get<AutoBackupSchedule>("/admin/backup/schedule");
        return res.data;
    },

    updateSchedule: async (payload: AutoBackupScheduleUpdate): Promise<AutoBackupSchedule> => {
        const res = await api.put<AutoBackupSchedule>("/admin/backup/schedule", payload);
        return res.data;
    },

    runScheduledNow: async (): Promise<AutoBackupSchedule> => {
        const res = await api.post<AutoBackupSchedule>("/admin/backup/schedule/run-now", undefined, { timeout: 300000 });
        return res.data;
    },
};
