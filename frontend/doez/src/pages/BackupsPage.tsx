import React, { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock, Play, Save } from "lucide-react";
import {
    BackupAPI,
    type BackupItem,
    type DatabaseBackupResult,
    type ImagesBackupResult,
    type FullSystemBackupResult,
    type AutoBackupSchedule,
} from "../api/backup";
import { formatErrorMessage } from "../api/client";
import { useLanguage } from "../context/LanguageContext";
import { Button, Card, Modal, Badge } from "../components/ui";

export const BackupsPage: React.FC = () => {
    const { t } = useLanguage();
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

    // Automated Backup Schedule state & queries
    const [scheduleEnabled, setScheduleEnabled] = useState(true);
    const [intervalMinutes, setIntervalMinutes] = useState(60);
    const [scheduleType, setScheduleType] = useState<"DATABASE" | "IMAGES" | "FULL_SYSTEM">("DATABASE");
    const [retentionCount, setRetentionCount] = useState(24);
    const [scheduleSavedMsg, setScheduleSavedMsg] = useState<string | null>(null);
    const [scheduleInitialized, setScheduleInitialized] = useState(false);

    const { data: schedule } = useQuery<AutoBackupSchedule>({
        queryKey: ["admin-backup-schedule"],
        queryFn: () => BackupAPI.getSchedule(),
        refetchInterval: 15000,
    });

    useEffect(() => {
        if (schedule && !scheduleInitialized) {
            setScheduleEnabled(schedule.enabled);
            setIntervalMinutes(schedule.interval_minutes);
            setScheduleType(schedule.backup_type);
            setRetentionCount(schedule.retention_count);
            setScheduleInitialized(true);
        }
    }, [schedule, scheduleInitialized]);

    const saveScheduleMutation = useMutation({
        mutationFn: () =>
            BackupAPI.updateSchedule({
                enabled: scheduleEnabled,
                interval_minutes: Math.max(5, Math.min(10080, Number(intervalMinutes) || 60)),
                backup_type: scheduleType,
                retention_count: Math.max(0, Math.min(500, Number(retentionCount) || 0)),
            }),
        onSuccess: (updated) => {
            setErrorMessage(null);
            setScheduleEnabled(updated.enabled);
            setIntervalMinutes(updated.interval_minutes);
            setScheduleType(updated.backup_type);
            setRetentionCount(updated.retention_count);
            queryClient.setQueryData(["admin-backup-schedule"], updated);
            setScheduleSavedMsg("Auto-backup schedule saved.");
            window.setTimeout(() => setScheduleSavedMsg(null), 4000);
        },
        onError: (err: any) => {
            setErrorMessage(formatErrorMessage(err));
        },
    });

    const runScheduledNowMutation = useMutation({
        mutationFn: () => BackupAPI.runScheduledNow(),
        onSuccess: (updated) => {
            setErrorMessage(null);
            queryClient.setQueryData(["admin-backup-schedule"], updated);
            queryClient.invalidateQueries({ queryKey: ["admin-backups"] });
            setScheduleSavedMsg("Scheduled backup completed.");
            window.setTimeout(() => setScheduleSavedMsg(null), 4000);
        },
        onError: (err: any) => {
            setErrorMessage(formatErrorMessage(err));
        },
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
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/10 text-accent border border-indigo-200"> DATABASE</span>;
            case "IMAGES":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-700 border border-emerald-200"> MEDIA / IMAGES</span>;
            case "FULL_SYSTEM":
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-700 border border-purple-200"> FULL SYSTEM</span>;
            default:
                return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-paper-3 text-ink-2">{category}</span>;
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
            <div className="bg-paper-2 rounded-3xl p-6 shadow-xs border border-rule/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2 text-accent font-bold text-xs  mb-1">
                        <span>{t("System Administration")}</span>
                        <span>•</span>
                        <span>{t("Disaster Recovery & Archiving")}</span>
                    </div>
                    <h1 className="text-lg xl:text-xl font-bold tabular-nums break-words text-ink tracking-tight">
                        {t("Enterprise System Backup Center")}
                    </h1>
                    <p className="text-xs text-muted mt-1 max-w-2xl">
                        {t("Trigger live on-demand backups directly from the CBS system. Export full relational database tables, media assets, institution logos, KYC files, and disaster recovery snapshots.")}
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
                        <span>{isFetching ? t("Refreshing...") : t("Refresh Catalog")}</span>
                    </Button>
                </div>
            </div>

            {/* Error Banner */}
            {errorMessage && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-3 shadow-xs animate-fadeIn">
                    <div className="flex items-center gap-2">
                        <span className="font-semibold">{errorMessage}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setErrorMessage(null)}
                        className="text-rose-500 hover:text-rose-800 font-bold text-xs px-2 py-1 rounded-lg hover:bg-rose-100 transition"
                    >
                         {t("Dismiss")}
                    </button>
                </div>
            )}

            {/* Quick KPI Overview */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-paper-2 p-4 rounded-2xl border border-rule/80 shadow-xs flex items-center gap-3.5">
                    <div>
                        <div className="text-[11px] font-bold text-muted ">{t("Total Archives")}</div>
                        <div className="text-xl font-black text-ink mt-0.5">{backups.length}</div>
                        <div className="text-[10px] text-muted">{t("Stored on server storage")}</div>
                    </div>
                </div>

                <div className="bg-paper-2 p-4 rounded-2xl border border-rule/80 shadow-xs flex items-center gap-3.5">
                    <div>
                        <div className="text-[11px] font-bold text-muted ">{t("Database Dumps")}</div>
                        <div className="text-xl font-black text-ink mt-0.5">{totalDatabaseBackups}</div>
                        <div className="text-[10px] text-accent font-semibold">{t("Single .zip (.sql.gz)")}</div>
                    </div>
                </div>

                <div className="bg-paper-2 p-4 rounded-2xl border border-rule/80 shadow-xs flex items-center gap-3.5">
                    <div>
                        <div className="text-[11px] font-bold text-muted ">{t("Media Archives")}</div>
                        <div className="text-xl font-black text-ink mt-0.5">{totalImagesBackups}</div>
                        <div className="text-[10px] text-emerald-600 font-semibold">{t("Logos, KYC, Avatars")}</div>
                    </div>
                </div>

                <div className="bg-paper-2 p-4 rounded-2xl border border-rule/80 shadow-xs flex items-center gap-3.5">
                    <div>
                        <div className="text-[11px] font-bold text-muted ">{t("Full Snapshots")}</div>
                        <div className="text-xl font-black text-ink mt-0.5">{totalFullBackups}</div>
                        <div className="text-[10px] text-purple-600 font-semibold">{t("Complete System Bundles")}</div>
                    </div>
                </div>
            </div>

            {/* Direct On-Demand Backup Action Panels */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {/* 1. Database Backup */}
                <div className="bg-chrome text-white rounded-3xl p-6 shadow-xl border border-indigo-700/50 flex flex-col justify-between space-y-5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-8 text-7xl opacity-10 pointer-events-none font-bold">
                        
                    </div>
                    <div className="space-y-3 relative z-10">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono  bg-indigo-500/30 text-indigo-200 px-2 py-0.5 rounded-full border border-indigo-400/30">
                                {t("Relational Data")}
                            </span>
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white">{t("Database Schema & Records")}</h3>
                            <p className="text-xs text-indigo-200/80 mt-1 leading-relaxed">
                                {t("Exports all 8 CBS PostgreSQL databases (Identity, Accounts, Ledger, Loans, Assets, Payments, Reporting, Core) as `.sql.gz` files packaged into a single `.zip` archive.")}
                            </p>
                        </div>
                        <div className="text-[11px] text-indigo-300 font-mono space-y-1 pt-1">
                            <div>• {t("Single `.zip` containing all 8 `.sql.gz` dumps")}</div>
                            <div>• {t("Zero downtime live extraction")}</div>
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
                                <span>{t("Exporting Database...")}</span>
                            </>
                        ) : (
                            <>
                                <span>{t("Perform Database Backup")}</span>
                            </>
                        )}
                    </Button>
                </div>

                {/* 2. Media & Images Backup */}
                <div className="bg-chrome text-white rounded-3xl p-6 shadow-xl border border-emerald-700/50 flex flex-col justify-between space-y-5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-8 text-7xl opacity-10 pointer-events-none font-bold">
                        
                    </div>
                    <div className="space-y-3 relative z-10">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono  bg-emerald-500/30 text-emerald-200 px-2 py-0.5 rounded-full border border-emerald-400/30">
                                {t("Media & Files")}
                            </span>
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white">{t("Images, Logos & KYC Files")}</h3>
                            <p className="text-xs text-emerald-200/80 mt-1 leading-relaxed">
                                {t("Archives all institution brand logos, user profile avatars, client KYC identification photos, signatures, and document uploads into a ZIP bundle.")}
                            </p>
                        </div>
                        <div className="text-[11px] text-emerald-300 font-mono space-y-1 pt-1">
                            <div>• {t("Packaged ZIP archive with category folders")}</div>
                            <div>• {t("Extracts base64 images & disk uploads")}</div>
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
                                <span>{t("Archiving Media Assets...")}</span>
                            </>
                        ) : (
                            <>
                                <span>{t("Perform Images Backup")}</span>
                            </>
                        )}
                    </Button>
                </div>

                {/* 3. Full System Snapshot */}
                <div className="bg-chrome text-white rounded-3xl p-6 shadow-xl border border-purple-700/50 flex flex-col justify-between space-y-5 relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-8 text-7xl opacity-10 pointer-events-none font-bold">
                        
                    </div>
                    <div className="space-y-3 relative z-10">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono  bg-purple-500/30 text-purple-200 px-2 py-0.5 rounded-full border border-purple-400/30">
                                {t("1-Click Complete")}
                            </span>
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white">{t("Full CBS System Snapshot")}</h3>
                            <p className="text-xs text-purple-200/80 mt-1 leading-relaxed">
                                {t("Complete disaster recovery archive bundling the complete database dump, all media assets, and manifest metadata into a single master package.")}
                            </p>
                        </div>
                        <div className="text-[11px] text-purple-300 font-mono space-y-1 pt-1">
                            <div>• {t("Master disaster recovery bundle")}</div>
                            <div>• {t("Database + Media assets combined")}</div>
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
                                <span>{t("Creating Full Snapshot...")}</span>
                            </>
                        ) : (
                            <>
                                <span>{t("Create Full System Snapshot")}</span>
                            </>
                        )}
                    </Button>
                </div>
            </div>

            {/* Automated Backup Schedule Panel */}
            <div className="bg-paper-2 rounded-3xl p-5 sm:p-6 shadow-xs border border-rule/80 space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-rule pb-4">
                    <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0 mt-0.5">
                            <Clock className="w-4 h-4" />
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <h2 className="text-base font-bold text-ink">{t("Automated Scheduled Backups")}</h2>
                                {schedule?.is_running ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                        {t("RUNNING NOW")}
                                    </span>
                                ) : schedule?.enabled ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        {t("ACTIVE · EVERY")} {schedule.interval_minutes >= 60 && schedule.interval_minutes % 60 === 0
                                            ? `${schedule.interval_minutes / 60}h`
                                            : `${schedule.interval_minutes}m`}
                                    </span>
                                ) : (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-paper-3 text-muted border border-rule">
                                        {t("PAUSED")}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-muted mt-0.5">
                                {t("Automatically backs up all CBS databases on a recurring schedule (default: every 1 hour) and prunes old archives beyond your retention limit.")}
                            </p>
                        </div>
                    </div>

                    <label className="inline-flex items-center gap-2.5 cursor-pointer select-none shrink-0">
                        <input
                            type="checkbox"
                            checked={scheduleEnabled}
                            onChange={(e) => setScheduleEnabled(e.target.checked)}
                            className="w-4 h-4 rounded text-accent"
                        />
                        <span className="text-xs font-bold text-ink">{t("Enable Auto-Backup")}</span>
                    </label>
                </div>

                {scheduleSavedMsg && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                        {scheduleSavedMsg}
                    </div>
                )}

                {schedule?.last_error && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                        <span className="font-bold">{t("Last Scheduled Error:")}</span> {schedule.last_error}
                    </div>
                )}

                {/* Quick Interval Presets */}
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-muted mr-1">{t("Quick Interval:")}</span>
                    {[
                        { label: "15m", mins: 15 },
                        { label: "30m", mins: 30 },
                        { label: t("1 hour"), mins: 60 },
                        { label: t("2 hours"), mins: 120 },
                        { label: t("6 hours"), mins: 360 },
                        { label: t("12 hours"), mins: 720 },
                        { label: t("Daily (24h)"), mins: 1440 },
                    ].map((preset) => (
                        <button
                            key={preset.mins}
                            type="button"
                            onClick={() => setIntervalMinutes(preset.mins)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                                intervalMinutes === preset.mins
                                    ? "bg-accent text-white border-accent shadow-xs"
                                    : "bg-paper-3 text-ink-2 border-rule hover:border-accent/50"
                            }`}
                        >
                            {preset.label}
                        </button>
                    ))}
                </div>

                {/* Configurable Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
                    <div>
                        <label className="block text-[11px] font-bold text-muted mb-1">
                            {t("Interval (Minutes, 5–10080)")}
                        </label>
                        <input
                            type="number"
                            min={5}
                            max={10080}
                            value={intervalMinutes}
                            onChange={(e) => setIntervalMinutes(parseInt(e.target.value, 10) || 60)}
                            className="w-full px-3 py-2 bg-paper-3 border border-rule rounded-xl text-sm font-mono text-ink"
                        />
                    </div>

                    <div>
                        <label className="block text-[11px] font-bold text-muted mb-1">
                            {t("Backup Scope")}
                        </label>
                        <select
                            value={scheduleType}
                            onChange={(e) => setScheduleType(e.target.value as "DATABASE" | "IMAGES" | "FULL_SYSTEM")}
                            className="w-full px-3 py-2 bg-paper-3 border border-rule rounded-xl text-sm text-ink"
                        >
                            <option value="DATABASE">{t("All Databases (.zip of .sql.gz)")}</option>
                            <option value="FULL_SYSTEM">{t("Full System (Databases + Media)")}</option>
                            <option value="IMAGES">{t("Media & Images Only (.zip)")}</option>
                        </select>
                    </div>

                    <div>
                        <label className="block text-[11px] font-bold text-muted mb-1">
                            {t("Retention Limit (0 = Keep All)")}
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={500}
                            value={retentionCount}
                            onChange={(e) => setRetentionCount(parseInt(e.target.value, 10) || 0)}
                            className="w-full px-3 py-2 bg-paper-3 border border-rule rounded-xl text-sm font-mono text-ink"
                        />
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                        <Button
                            type="button"
                            onClick={() => saveScheduleMutation.mutate()}
                            disabled={saveScheduleMutation.isPending}
                            className="flex-1 bg-accent hover:bg-accent-hover text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xs flex items-center justify-center gap-1.5"
                        >
                            <Save className="w-3.5 h-3.5" />
                            <span>{saveScheduleMutation.isPending ? t("Saving...") : t("Save Schedule")}</span>
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => runScheduledNowMutation.mutate()}
                            disabled={runScheduledNowMutation.isPending || isPerformingBackup || schedule?.is_running}
                            className="text-xs font-bold px-3 py-2.5 rounded-xl border border-rule flex items-center justify-center gap-1.5"
                        >
                            <Play className="w-3.5 h-3.5" />
                            <span>{runScheduledNowMutation.isPending ? t("Running...") : t("Run Now")}</span>
                        </Button>
                    </div>
                </div>

                {/* Live Schedule Telemetry */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-rule text-xs">
                    <div className="bg-paper-3 rounded-xl px-3.5 py-2.5">
                        <div className="text-[10px] font-bold text-muted">{t("Next Scheduled Run")}</div>
                        <div className="font-mono font-semibold text-ink mt-0.5">
                            {schedule?.enabled && schedule?.next_run_at
                                ? new Date(schedule.next_run_at).toLocaleString()
                                : t("Paused")}
                        </div>
                    </div>
                    <div className="bg-paper-3 rounded-xl px-3.5 py-2.5">
                        <div className="text-[10px] font-bold text-muted">{t("Last Automated Run")}</div>
                        <div className="font-mono font-semibold text-ink mt-0.5">
                            {schedule?.last_run_at ? new Date(schedule.last_run_at).toLocaleString() : t("Not run yet")}
                        </div>
                    </div>
                    <div className="bg-paper-3 rounded-xl px-3.5 py-2.5">
                        <div className="text-[10px] font-bold text-muted">{t("Last Scheduled Archive")}</div>
                        <div className="font-mono font-semibold text-ink mt-0.5 truncate" title={schedule?.last_backup_name || ""}>
                            {schedule?.last_backup_name || "—"}
                        </div>
                    </div>
                </div>
            </div>

            {/* Backup Catalog & Archive List */}
            <div className="bg-paper-2 rounded-3xl shadow-xs border border-rule/80 overflow-hidden">
                {/* Section Header */}
                <div className="p-6 border-b border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-base font-bold text-ink">{t("Stored Backup Archives Catalog")}</h2>
                        <p className="text-xs text-muted mt-0.5">
                            {t("Browse, inspect, and download generated backup archives directly from server storage.")}
                        </p>
                    </div>

                    {/* Filter Tabs */}
                    <div className="flex items-center gap-1.5 bg-paper-3 p-1 rounded-2xl">
                        {[
                            { id: "ALL", label: t("All Archives"), count: backups.length },
                            { id: "DATABASE", label: t("Database"), count: totalDatabaseBackups },
                            { id: "IMAGES", label: t("Media"), count: totalImagesBackups },
                            { id: "FULL_SYSTEM", label: t("Full System"), count: totalFullBackups },
                        ].map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setSelectedCategory(tab.id)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                                    selectedCategory === tab.id
                                        ? "bg-paper-2 text-ink shadow-xs"
                                        : "text-muted hover:text-ink"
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
                    <div className="p-12 text-center text-muted space-y-2">
                        <div className="w-8 h-8 mx-auto rounded-full border-2 border-accent border-t-transparent animate-spin" />
                        <div className="text-xs font-semibold">{t("Loading backup archives catalog...")}</div>
                    </div>
                ) : filteredBackups.length === 0 ? (
                    <div className="p-12 text-center text-muted space-y-3">
                        <div className="text-4xl"></div>
                        <div className="text-sm font-bold text-ink-2">{t("No backup archives found")}</div>
                        <p className="text-xs text-muted max-w-sm mx-auto">
                            {t("Use the action cards above to perform your first Database, Images, or Full System backup directly from the system.")}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs text-ink-2">
                            <thead className="bg-paper-3 text-[11px] font-bold text-muted  border-b border-rule">
                                <tr>
                                    <th className="px-6 py-3.5">{t("Category")}</th>
                                    <th className="px-6 py-3.5">{t("Filename")}</th>
                                    <th className="px-6 py-3.5">{t("Archive Size")}</th>
                                    <th className="px-6 py-3.5">{t("Created Date & Time")}</th>
                                    <th className="px-6 py-3.5 text-right">{t("Actions")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
                                {filteredBackups.map((item, idx) => (
                                    <tr key={idx} className="hover:bg-paper-3/70 transition">
                                        <td className="px-6 py-4">{getCategoryBadge(item.category)}</td>
                                        <td className="px-6 py-4">
                                            <div className="font-mono font-bold text-ink text-xs flex items-center gap-1.5">
                                                <span className="truncate max-w-md" title={item.filename}>
                                                    {item.filename}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 font-mono font-semibold text-ink-2">
                                            {item.size_human}
                                        </td>
                                        <td className="px-6 py-4 text-muted">
                                            {new Date(item.created_at).toLocaleString()}
                                        </td>
                                        <td className="px-6 py-4 text-right">
                                            <Button
                                                type="button"
                                                size="sm"
                                                disabled={downloadingFilename === item.filename}
                                                onClick={() => handleDownload(item.category, item.filename)}
                                                className="bg-indigo-50 hover:bg-indigo-100 text-accent text-xs font-bold px-3 py-1.5 rounded-xl border border-indigo-200 transition flex items-center gap-1.5 ml-auto"
                                            >
                                                {downloadingFilename === item.filename ? (
                                                    <>
                                                        <span className="w-3 h-3 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                                                        <span>{t("Downloading...")}</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <span>{t("Download")}</span>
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
                    title={t("Backup Completed Successfully")}
                    maxWidth="max-w-2xl"
                >
                    <div className="space-y-4">
                        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-start gap-3">
                            <div className="text-2xl"></div>
                            <div>
                                <h3 className="text-sm font-bold">{t("Archive Generated & Stored")}</h3>
                                <p className="text-xs text-emerald-700 mt-0.5">
                                    {t("The backup archive was successfully processed, compressed, and saved to the server backup repository.")}
                                </p>
                            </div>
                        </div>

                        {/* Details Breakdown */}
                        <div className="bg-paper-3 p-4 rounded-2xl border border-rule/80 space-y-2.5 text-xs">
                            <div className="flex justify-between border-b border-rule/60 pb-2">
                                <span className="text-muted">{t("Archive Name:")}</span>
                                <span className="font-mono font-bold text-ink">
                                    {activeResultModal.data.backup_name}
                                </span>
                            </div>
                            <div className="flex justify-between border-b border-rule/60 pb-2">
                                <span className="text-muted">{t("Archive Size:")}</span>
                                <span className="font-mono font-bold text-accent">
                                    {activeResultModal.data.file_size_human}
                                </span>
                            </div>
                            <div className="flex justify-between border-b border-rule/60 pb-2">
                                <span className="text-muted">{t("Timestamp:")}</span>
                                <span className="text-ink-2 font-medium">
                                    {new Date(activeResultModal.data.timestamp).toLocaleString()}
                                </span>
                            </div>

                            {/* Database specific breakdown */}
                            {activeResultModal.type === "DB" && (
                                <div className="pt-1 space-y-1.5">
                                    <div className="flex justify-between">
                                        <span className="text-muted">{t("Total Tables Exported:")}</span>
                                        <span className="font-bold text-ink">
                                            {(activeResultModal.data as DatabaseBackupResult).total_tables} {t("tables")}
                                        </span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-muted">{t("Total Database Records:")}</span>
                                        <span className="font-bold text-ink">
                                            {(activeResultModal.data as DatabaseBackupResult).total_records.toLocaleString()} {t("rows")}
                                        </span>
                                    </div>
                                </div>
                            )}

                            {/* Images specific breakdown */}
                            {activeResultModal.type === "IMAGES" && (
                                <div className="pt-1 space-y-1.5">
                                    <div className="flex justify-between">
                                        <span className="text-muted">{t("Total Images / Files Archived:")}</span>
                                        <span className="font-bold text-emerald-600">
                                            {(activeResultModal.data as ImagesBackupResult).total_images_extracted} {t("files")}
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
                                {t("Close")}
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
                                className="bg-accent hover:bg-accent-hover text-white font-bold text-xs px-5 py-2 rounded-xl shadow-md flex items-center gap-1.5"
                            >
                                <span>Download Archive Now</span>
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    );
};
