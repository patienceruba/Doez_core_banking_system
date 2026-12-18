import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    BackupAPI,
    type BackupItem,
    type DatabaseBackupResult,
    type ImagesBackupResult,
    type FullSystemBackupResult,
} from "../api/backup";
import { formatErrorMessage } from "../api/client";
import { Button, Card, Modal, Badge } from "../components/ui";

export const BackupsPage: React.FC = () => {
    const queryClient = useQueryClient();
    const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [downloadingFilename, setDownloadingFilename] = useState<string | null>(null);
    const [activeResultModal, setActiveResultModal] = useState<{
        type: "DB" | "IMAGES" | "FULL";
        data: DatabaseBackupResult | ImagesBackupResult | FullSystemBackupResult;
    } | null>(null);

    // Fetch list of available backups
    const {
        data: backups = [],
        isLoading,
        isFetching,
        refetch,
    } = useQuery({
        queryKey: ["admin-backups"],
        queryFn: () => BackupAPI.listBackups(),
        refetchInterval: 15000,
    });

    // Database Backup Mutation
    const dbBackupMutation = useMutation({
        mutationFn: () => BackupAPI.backupDatabase(),
        onSuccess: (data) => {
            setErrorMessage(null);
            queryClient.invalidateQueries({ queryKey: ["admin-backups"] });
            setActiveResultModal({ type: "DB", data });
        },
        onError: (err: any) => {
            setErrorMessage(formatErrorMessage(err));
        },
    });

    // Images Backup Mutation
    const imagesBackupMutation = useMutation({
        mutationFn: () => BackupAPI.backupImages(),
        onSuccess: (data) => {
            setErrorMessage(null);
            queryClient.invalidateQueries({ queryKey: ["admin-backups"] });
            setActiveResultModal({ type: "IMAGES", data });
        },
        onError: (err: any) => {
            setErrorMessage(formatErrorMessage(err));
        },
    });

    // Full System Backup Mutation
    const fullBackupMutation = useMutation({
        mutationFn: () => BackupAPI.backupFullSystem(),
        onSuccess: (data) => {
            setErrorMessage(null);
            queryClient.invalidateQueries({ queryKey: ["admin-backups"] });
            setActiveResultModal({ type: "FULL", data });
        },
        onError: (err: any) => {
            setErrorMessage(formatErrorMessage(err));
        },
    });

    const isPerformingBackup =
        dbBackupMutation.isPending || imagesBackupMutation.isPending || fullBackupMutation.isPending;

    const filteredBackups = backups.filter((b) => {
        if (selectedCategory === "ALL") return true;
        return b.category === selectedCategory;
    });

    const totalDatabaseBackups = backups.filter((b) => b.category === "DATABASE").length;
    const totalImagesBackups = backups.filter((b) => b.category === "IMAGES").length;
    const totalFullBackups = backups.filter((b) => b.category === "FULL_SYSTEM").length;

    const getCategoryBadge = (category: string) => {
        switch (category) {
            case "DATABASE":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/10 text-indigo-700 border border-indigo-200">🗄️ DATABASE</span>;
            case "IMAGES":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-700 border border-emerald-200">🖼️ MEDIA / IMAGES</span>;
            case "FULL_SYSTEM":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-700 border border-purple-200">🚀 FULL SYSTEM</span>;
            default:
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">{category}</span>;
        }
    };

    const handleDownload = async (category: string, filename: string) => {
        try {
            setDownloadingFilename(filename);
            await BackupAPI.downloadBackup(category, filename);
        } catch (err: any) {
            setErrorMessage(formatErrorMessage(err));
        } finally {
            setDownloadingFilename(null);
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6 pb-12">
            {/* Header */}
            <div className="bg-white rounded-3xl p-6 shadow-xs border border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2 text-indigo-600 font-bold text-xs uppercase tracking-wider mb-1">
                        <span>🛡️ System Administration</span>
                        <span>•</span>
                        <span>Disaster Recovery & Archiving</span>
                    </div>
                    <h1 className="text-2xl font-black text-slate-900 tracking-tight">
                        Enterprise System Backup Center
                    </h1>
                    <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                        Trigger live on-demand backups directly from the CBS system. Export full relational database tables, media assets, institution logos, KYC files, and disaster recovery snapshots.
                    </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={() => refetch()}
                        disabled={isFetching}
                        className="text-xs font-bold px-3.5 py-2 rounded-xl flex items-center gap-1.5"
                    >
                        <span>🔄</span>
                        <span>{isFetching ? "Refreshing..." : "Refresh Catalog"}</span>
                    </Button>
                </div>
            </div>

            {/* Error Banner */}
            {errorMessage && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-3 shadow-xs animate-fadeIn">
                    <div className="flex items-center gap-2">
                        <span className="text-base">⚠️</span>
                        <span className="font-semibold">{errorMessage}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setErrorMessage(null)}
                        className="text-rose-500 hover:text-rose-800 font-bold text-xs px-2 py-1 rounded-lg hover:bg-rose-100 transition"
                    >
                        ✕ Dismiss
                    </button>
                </div>
            )}

            {/* Quick KPI Overview */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-2xl text-indigo-600 shrink-0 font-bold">
                        💾
                    </div>
                    <div>
                        <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Archives</div>
                        <div className="text-xl font-black text-slate-900 mt-0.5">{backups.length}</div>
                        <div className="text-[10px] text-slate-500">Stored on server storage</div>
                    </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-2xl text-blue-600 shrink-0 font-bold">
                        🗄️
                    </div>
                    <div>
                        <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Database Dumps</div>
                        <div className="text-xl font-black text-slate-900 mt-0.5">{totalDatabaseBackups}</div>
                        <div className="text-[10px] text-indigo-600 font-semibold">PostgreSQL & JSON</div>
                    </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-2xl text-emerald-600 shrink-0 font-bold">
                        🖼️
                    </div>
                    <div>
                        <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Media Archives</div>
                        <div className="text-xl font-black text-slate-900 mt-0.5">{totalImagesBackups}</div>
                        <div className="text-[10px] text-emerald-600 font-semibold">Logos, KYC, Avatars</div>
                    </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-purple-50 border border-purple-100 flex items-center justify-center text-2xl text-purple-600 shrink-0 font-bold">
                        🚀
                    </div>
                    <div>
                        <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Full Snapshots</div>
                        <div className="text-xl font-black text-slate-900 mt-0.5">{totalFullBackups}</div>
                        <div className="text-[10px] text-purple-600 font-semibold">Complete System Bundles</div>
                    </div>
                </div>
            </div>

            {/* Direct On-Demand Backup Action Panels */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {/* 1. Database Backup */}
                <div className="bg-gradient-to-b from-indigo-900 to-slate-900 text-white rounded-3xl p-6 shadow-xl border border-indigo-700/50 flex flex-col justify-between space-y-5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-8 text-7xl opacity-10 pointer-events-none font-bold">
                        🗄️
                    </div>
                    <div className="space-y-3 relative z-10">
                        <div className="flex items-center justify-between">
                            <span className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-xl">
                                🗄️
                            </span>
                            <span className="text-[10px] font-mono uppercase bg-indigo-500/30 text-indigo-200 px-2 py-0.5 rounded-full border border-indigo-400/30">
                                Relational Data
                            </span>
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white">Database Schema & Records</h3>
                            <p className="text-xs text-indigo-200/80 mt-1 leading-relaxed">
                                Exports all 40+ PostgreSQL tables (GL, Accounts, Clients, Transactions, Permissions, RBAC) into compressed gzip and SQL dump files.
                            </p>
                        </div>
                        <div className="text-[11px] text-indigo-300 font-mono space-y-1 pt-1">
                            <div>• Compressed `.json.gz` & `.dump` format</div>
                            <div>• Zero downtime live extraction</div>
                        </div>
                    </div>

                    <Button
                        type="button"
                        onClick={() => dbBackupMutation.mutate()}
                        disabled={isPerformingBackup}
                        className="w-full bg-indigo-500 hover:bg-indigo-400 text-white font-extrabold text-xs py-3 rounded-2xl shadow-lg transition flex items-center justify-center gap-2 relative z-10 disabled:opacity-50"
                    >
                        {dbBackupMutation.isPending ? (
                            <>
                                <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                                <span>Exporting Database...</span>
                            </>
                        ) : (
                            <>
                                <span>⚡</span>
                                <span>Perform Database Backup</span>
                            </>
                        )}
                    </Button>
                </div>

                {/* 2. Media & Images Backup */}
                <div className="bg-gradient-to-b from-emerald-950 to-slate-900 text-white rounded-3xl p-6 shadow-xl border border-emerald-700/50 flex flex-col justify-between space-y-5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-8 text-7xl opacity-10 pointer-events-none font-bold">
                        🖼️
                    </div>
                    <div className="space-y-3 relative z-10">
                        <div className="flex items-center justify-between">
                            <span className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-xl">
                                🖼️
                            </span>
                            <span className="text-[10px] font-mono uppercase bg-emerald-500/30 text-emerald-200 px-2 py-0.5 rounded-full border border-emerald-400/30">
                                Media & Files
                            </span>
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white">Images, Logos & KYC Files</h3>
                            <p className="text-xs text-emerald-200/80 mt-1 leading-relaxed">
                                Archives all institution brand logos, user profile avatars, client KYC identification photos, signatures, and document uploads into a ZIP bundle.
                            </p>
                        </div>
                        <div className="text-[11px] text-emerald-300 font-mono space-y-1 pt-1">
                            <div>• Packaged ZIP archive with category folders</div>
                            <div>• Extracts base64 images & disk uploads</div>
                        </div>
                    </div>

                    <Button
                        type="button"
                        onClick={() => imagesBackupMutation.mutate()}
                        disabled={isPerformingBackup}
                        className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs py-3 rounded-2xl shadow-lg transition flex items-center justify-center gap-2 relative z-10 disabled:opacity-50"
                    >
                        {imagesBackupMutation.isPending ? (
                            <>
                                <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                                <span>Archiving Media Assets...</span>
                            </>
                        ) : (
                            <>
                                <span>📸</span>
                                <span>Perform Images Backup</span>
                            </>
                        )}
                    </Button>
                </div>

                {/* 3. Full System Snapshot */}
                <div className="bg-gradient-to-b from-purple-950 to-slate-900 text-white rounded-3xl p-6 shadow-xl border border-purple-700/50 flex flex-col justify-between space-y-5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-8 text-7xl opacity-10 pointer-events-none font-bold">
                        🚀
                    </div>
                    <div className="space-y-3 relative z-10">
                        <div className="flex items-center justify-between">
                            <span className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-xl">
                                🚀
                            </span>
                            <span className="text-[10px] font-mono uppercase bg-purple-500/30 text-purple-200 px-2 py-0.5 rounded-full border border-purple-400/30">
                                1-Click Complete
                            </span>
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white">Full CBS System Snapshot</h3>
                            <p className="text-xs text-purple-200/80 mt-1 leading-relaxed">
                                Complete disaster recovery archive bundling the complete database dump, all media assets, and manifest metadata into a single master package.
                            </p>
                        </div>
                        <div className="text-[11px] text-purple-300 font-mono space-y-1 pt-1">
                            <div>• Master disaster recovery bundle</div>
                            <div>• Database + Media assets combined</div>
                        </div>
                    </div>

                    <Button
                        type="button"
                        onClick={() => fullBackupMutation.mutate()}
                        disabled={isPerformingBackup}
                        className="w-full bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-xs py-3 rounded-2xl shadow-lg transition flex items-center justify-center gap-2 relative z-10 disabled:opacity-50"
                    >
                        {fullBackupMutation.isPending ? (
                            <>
                                <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                                <span>Creating Full Snapshot...</span>
                            </>
                        ) : (
                            <>
                                <span>🚀</span>
                                <span>Create Full System Snapshot</span>
                            </>
                        )}
                    </Button>
                </div>
            </div>

            {/* Backup Catalog & Archive List */}
            <div className="bg-white rounded-3xl shadow-xs border border-slate-200/80 overflow-hidden">
                {/* Section Header */}
                <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-base font-bold text-slate-900">Stored Backup Archives Catalog</h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Browse, inspect, and download generated backup archives directly from server storage.
                        </p>
                    </div>

                    {/* Filter Tabs */}
                    <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
                        {[
                            { id: "ALL", label: "All Archives", count: backups.length },
                            { id: "DATABASE", label: "Database", count: totalDatabaseBackups },
                            { id: "IMAGES", label: "Media", count: totalImagesBackups },
                            { id: "FULL_SYSTEM", label: "Full System", count: totalFullBackups },
                        ].map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setSelectedCategory(tab.id)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                                    selectedCategory === tab.id
                                        ? "bg-white text-slate-900 shadow-xs"
                                        : "text-slate-500 hover:text-slate-900"
                                }`}
                            >
                                <span>{tab.label}</span>
                                <span className="text-[10px] px-1.5 py-0.2 bg-slate-200/60 rounded-full font-mono">
                                    {tab.count}
                                </span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Table Content */}
                {isLoading ? (
                    <div className="p-12 text-center text-slate-400 space-y-2">
                        <div className="w-8 h-8 mx-auto rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
                        <div className="text-xs font-semibold">Loading backup archives catalog...</div>
                    </div>
                ) : filteredBackups.length === 0 ? (
                    <div className="p-12 text-center text-slate-400 space-y-3">
                        <div className="text-4xl">💾</div>
                        <div className="text-sm font-bold text-slate-700">No backup archives found</div>
                        <p className="text-xs text-slate-400 max-w-sm mx-auto">
                            Use the action cards above to perform your first Database, Images, or Full System backup directly from the system.
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs text-slate-600">
                            <thead className="bg-slate-50 text-[11px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100">
                                <tr>
                                    <th className="px-6 py-3.5">Category</th>
                                    <th className="px-6 py-3.5">Filename</th>
                                    <th className="px-6 py-3.5">Archive Size</th>
                                    <th className="px-6 py-3.5">Created Date & Time</th>
                                    <th className="px-6 py-3.5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredBackups.map((item, idx) => (
                                    <tr key={idx} className="hover:bg-slate-50/70 transition">
                                        <td className="px-6 py-4">{getCategoryBadge(item.category)}</td>
                                        <td className="px-6 py-4">
                                            <div className="font-mono font-bold text-slate-800 text-xs flex items-center gap-1.5">
                                                <span>📄</span>
                                                <span className="truncate max-w-md" title={item.filename}>
                                                    {item.filename}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 font-mono font-semibold text-slate-700">
                                            {item.size_human}
                                        </td>
                                        <td className="px-6 py-4 text-slate-500">
                                            {new Date(item.created_at).toLocaleString()}
                                        </td>
                                        <td className="px-6 py-4 text-right">
                                            <Button
                                                type="button"
                                                size="sm"
                                                disabled={downloadingFilename === item.filename}
                                                onClick={() => handleDownload(item.category, item.filename)}
                                                className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold px-3 py-1.5 rounded-xl border border-indigo-200 transition flex items-center gap-1.5 ml-auto"
                                            >
                                                {downloadingFilename === item.filename ? (
                                                    <>
                                                        <span className="w-3 h-3 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" />
                                                        <span>Downloading...</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <span>📥</span>
                                                        <span>Download</span>
                                                    </>
                                                )}
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Backup Result Success Modal */}
            {activeResultModal && (
                <Modal
                    isOpen={!!activeResultModal}
                    onClose={() => setActiveResultModal(null)}
                    title="🎉 Backup Completed Successfully"
                    maxWidth="max-w-2xl"
                >
                    <div className="space-y-4">
                        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-start gap-3">
                            <div className="text-2xl">✅</div>
                            <div>
                                <h3 className="text-sm font-bold">Archive Generated & Stored</h3>
                                <p className="text-xs text-emerald-700 mt-0.5">
                                    The backup archive was successfully processed, compressed, and saved to the server backup repository.
                                </p>
                            </div>
                        </div>

                        {/* Details Breakdown */}
                        <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-2.5 text-xs">
                            <div className="flex justify-between border-b border-slate-200/60 pb-2">
                                <span className="text-slate-500">Archive Name:</span>
                                <span className="font-mono font-bold text-slate-900">
                                    {activeResultModal.data.backup_name}
                                </span>
                            </div>
                            <div className="flex justify-between border-b border-slate-200/60 pb-2">
                                <span className="text-slate-500">Archive Size:</span>
                                <span className="font-mono font-bold text-indigo-600">
                                    {activeResultModal.data.file_size_human}
                                </span>
                            </div>
                            <div className="flex justify-between border-b border-slate-200/60 pb-2">
                                <span className="text-slate-500">Timestamp:</span>
                                <span className="text-slate-700 font-medium">
                                    {new Date(activeResultModal.data.timestamp).toLocaleString()}
                                </span>
                            </div>

                            {/* Database specific breakdown */}
                            {activeResultModal.type === "DB" && (
                                <div className="pt-1 space-y-1.5">
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Total Tables Exported:</span>
                                        <span className="font-bold text-slate-800">
                                            {(activeResultModal.data as DatabaseBackupResult).total_tables} tables
                                        </span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Total Database Records:</span>
                                        <span className="font-bold text-slate-800">
                                            {(activeResultModal.data as DatabaseBackupResult).total_records.toLocaleString()} rows
                                        </span>
                                    </div>
                                </div>
                            )}

                            {/* Images specific breakdown */}
                            {activeResultModal.type === "IMAGES" && (
                                <div className="pt-1 space-y-1.5">
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Total Images / Files Archived:</span>
                                        <span className="font-bold text-emerald-600">
                                            {(activeResultModal.data as ImagesBackupResult).total_images_extracted} files
                                        </span>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Modal Action Buttons */}
                        <div className="flex items-center justify-end gap-3 pt-2">
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => setActiveResultModal(null)}
                                className="text-xs font-bold px-4 py-2"
                            >
                                Close
                            </Button>
                            <Button
                                type="button"
                                onClick={() => {
                                    const cat =
                                        activeResultModal.type === "DB"
                                            ? "DATABASE"
                                            : activeResultModal.type === "IMAGES"
                                            ? "IMAGES"
                                            : "FULL_SYSTEM";
                                    handleDownload(cat, activeResultModal.data.backup_name);
                                }}
                                className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs px-5 py-2 rounded-xl shadow-md flex items-center gap-1.5"
                            >
                                <span>📥</span>
                                <span>Download Archive Now</span>
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    );
};
