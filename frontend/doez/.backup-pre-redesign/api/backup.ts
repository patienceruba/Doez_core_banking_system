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

export const BackupAPI = {
    // List all existing backups
    listBackups: async (): Promise<BackupItem[]> => {
        const res = await api.get<BackupItem[]>("/admin/backups");
        return res.data;
    },

    // Trigger instant database backup
    backupDatabase: async (): Promise<DatabaseBackupResult> => {
        const res = await api.post<DatabaseBackupResult>("/admin/backup/db");
        return res.data;
    },

    // Trigger instant images and media backup
    backupImages: async (): Promise<ImagesBackupResult> => {
        const res = await api.post<ImagesBackupResult>("/admin/backup/images");
        return res.data;
    },

    // Trigger full system snapshot backup
    backupFullSystem: async (): Promise<FullSystemBackupResult> => {
        const res = await api.post<FullSystemBackupResult>("/admin/backup/full");
        return res.data;
    },

    // Download backup archive file securely with Bearer authentication
    downloadBackup: async (category: string, filename: string): Promise<void> => {
        const res = await api.get(`/admin/backup/download/${category}/${filename}`, {
            responseType: "blob",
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
};
