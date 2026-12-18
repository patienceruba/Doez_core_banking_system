import React, { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { InstitutionAPI } from "../api/institution";
import { CurrencyAPI } from "../api/currencies";
import { GLAPI } from "../api/gl";
import { formatErrorMessage } from "../api/client";
import { useBalancePrivacy } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { LicensingAPI, type LicenseStatusResponse } from "../api/licensing";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import { BrandLogo } from "../components/BrandLogo";
import {
    INSTITUTION_STATUS_OPTIONS,
    GL_ACCOUNT_CATEGORY_OPTIONS,
    GL_ACCOUNT_TYPE_OPTIONS,
    GL_USAGE_TYPE_OPTIONS,
    DR_CR_OPTIONS,
    getGLCategoryLabel,
    getGLAccountTypeLabel,
    getGLUsageLabel,
} from "../constants/cbsLookups";
import type { Branch, Employee, Institution } from "../api/types";
import type { ChartOfAccount, ChartOfAccountCreatePayload } from "../api/type";

type Tab = "overview" | "coa" | "modules" | "license" | "settings" | "departments" | "branches" | "employees";

export const InstitutionDetailPage: React.FC = () => {
    const { id = "" } = useParams();
    const qc = useQueryClient();
    const { canActivateLicense, isAdmin } = usePermissions();
    const [tab, setTab] = useState<Tab>("overview");
    const [openEdit, setOpenEdit] = useState(false);
    const [editForm, setEditForm] = useState<Partial<Institution>>({});
    const [error, setError] = useState<string | null>(null);

    const { data: inst, isLoading } = useQuery({
        queryKey: ["institution", id],
        queryFn: () => InstitutionAPI.get(id),
        enabled: !!id,
    });

    const { data: licenseStatus, refetch: refetchLicense } = useQuery({
        queryKey: ["license-status", id],
        queryFn: () => LicensingAPI.getStatus(id),
        enabled: !!id,
    });

    const { data: availableModules = [] } = useQuery({
        queryKey: ["system-modules"],
        queryFn: () => InstitutionAPI.listModules(),
    });

    const { data: currencies = [] } = useQuery({
        queryKey: ["currencies"],
        queryFn: () => CurrencyAPI.list(),
    });

    const updateMut = useMutation({
        mutationFn: (data: Partial<Institution>) => InstitutionAPI.update(id, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["institution", id] });
            qc.invalidateQueries({ queryKey: ["institutions"] });
            setOpenEdit(false);
            setError(null);
        },
        onError: (e: any) => setError(formatErrorMessage(e)),
    });

    const handleOpenEdit = () => {
        if (!inst) return;
        setEditForm({
            name: inst.name,
            code: inst.code || "",
            license_number: inst.license_number || "",
            currency_code: inst.currency_code || "RWF",
            status_code: inst.status_code || "ACTIVE",
            address: inst.address || "",
            logo: inst.logo || "",
            subscribed_modules: inst.subscribed_modules || [],
        });
        setError(null);
        setOpenEdit(true);
    };

    const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
            setError("Logo image file must be under 5MB.");
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            setEditForm((prev) => ({ ...prev, logo: reader.result as string }));
        };
        reader.readAsDataURL(file);
    };

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        updateMut.mutate({
            name: editForm.name?.trim(),
            code: editForm.code?.trim().toUpperCase() || undefined,
            license_number: editForm.license_number?.trim() || undefined,
            currency_code: editForm.currency_code?.trim().toUpperCase() || "RWF",
            status_code: editForm.status_code?.toUpperCase(),
            address: editForm.address?.trim() || undefined,
            logo: editForm.logo || undefined,
            subscribed_modules: editForm.subscribed_modules,
        });
    };

    const handleToggleFormModule = (code: string) => {
        setEditForm((prev) => {
            const current = prev.subscribed_modules || [];
            if (current.includes(code)) {
                return { ...prev, subscribed_modules: current.filter((c) => c !== code) };
            } else {
                return { ...prev, subscribed_modules: [...current, code] };
            }
        });
    };

    if (isLoading || !inst) {
        return (
            <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto flex items-center justify-center min-h-[300px]">
                <Spinner />
            </div>
        );
    }

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-5">
            {/* Header Hero */}
            <Card className="p-6 bg-white border border-slate-200/90 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="flex items-center gap-4">
                        {inst.logo ? (
                            <BrandLogo
                                src={inst.logo}
                                alt={inst.name}
                                className="w-16 h-16 object-contain bg-transparent flex-shrink-0"
                            />
                        ) : (
                            <div className="w-16 h-16 rounded-xl bg-gradient-to-tr from-indigo-600 to-indigo-700 text-white flex items-center justify-center font-bold text-2xl shadow-md shadow-indigo-600/20 flex-shrink-0">
                                {inst.name.charAt(0)}
                            </div>
                        )}
                        <div>
                            <div className="flex items-center gap-3">
                                <h1 className="text-2xl font-bold tracking-tight text-slate-900">{inst.name}</h1>
                                {inst.code && (
                                    <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-slate-100 text-slate-800 border border-slate-200">
                                        {inst.code}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-slate-500 mt-1 flex items-center gap-3">
                                <span>License: <strong className="text-slate-800 font-mono">{inst.license_number || "—"}</strong></span>
                                <span>•</span>
                                <span>Base Currency: <strong className="text-indigo-600">{inst.currency_code || "RWF"}</strong></span>
                                <span>•</span>
                                <span>Modules: <strong className="text-emerald-700">{inst.subscribed_modules?.length ?? (availableModules.length || 18)} active</strong></span>
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        {licenseStatus?.is_licensed ? (
                            <button
                                type="button"
                                onClick={() => setTab("license")}
                                className="cursor-pointer px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5 hover:bg-emerald-100 transition shadow-sm"
                            >
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                <span>{licenseStatus.tier} LICENSED</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => setTab("license")}
                                className="cursor-pointer px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1.5 hover:bg-rose-100 transition shadow-sm"
                            >
                                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                                <span>UNLICENSED (Activate Key)</span>
                            </button>
                        )}
                        <Badge color={inst.status_code === "ACTIVE" ? "green" : inst.status_code === "SUSPENDED" ? "red" : "gray"}>
                            {inst.status_code}
                        </Badge>
                        <Button onClick={handleOpenEdit} variant="ghost">
                            Edit Institution
                        </Button>
                    </div>
                </div>
            </Card>

            <div className="flex gap-1 border-b overflow-x-auto">
                {(["overview", "coa", "modules", "license", "settings", "departments", "branches", "employees"] as Tab[]).map((t) => (
                    <button
                        key={t}
                        onClick={() => setTab(t)}
                        className={`px-4 py-2 text-sm capitalize border-b-2 -mb-px transition whitespace-nowrap flex items-center gap-1.5 ${
                            tab === t ? "border-indigo-600 text-indigo-600 font-semibold" : "border-transparent text-slate-600 hover:text-slate-900"
                        }`}
                    >
                        {t === "coa"
                            ? "📊 Chart of Accounts (COA)"
                            : t === "modules"
                            ? "🧩 Subscribed Modules"
                            : t === "license"
                            ? "🔐 License & Activation"
                            : t}
                        {t === "license" && (
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full uppercase ${
                                licenseStatus?.is_licensed ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                            }`}>
                                {licenseStatus?.is_licensed ? "Active" : "Activate"}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {tab === "overview" && (
                <Overview
                    inst={inst}
                    licenseStatus={licenseStatus}
                    availableModules={availableModules}
                    onEdit={handleOpenEdit}
                    onNavigateToModules={() => setTab("modules")}
                    onNavigateToLicense={() => setTab("license")}
                />
            )}
            {tab === "coa" && <COATab institutionId={id} currencyCode={inst.currency_code || "RWF"} institutionName={inst.name} />}
            {tab === "modules" && <ModulesTab institution={inst} availableModules={availableModules} onSaved={() => qc.invalidateQueries({ queryKey: ["institution", id] })} />}
            {tab === "license" && (
                <LicenseTab
                    institution={inst}
                    licenseStatus={licenseStatus}
                    onLicenseUpdated={() => {
                        refetchLicense();
                        qc.invalidateQueries({ queryKey: ["institution", id] });
                        qc.invalidateQueries({ queryKey: ["institutions"] });
                    }}
                    canActivate={canActivateLicense}
                />
            )}
            {tab === "settings" && <SettingsTab institutionId={id} />}
            {tab === "departments" && <DepartmentsTab institutionId={id} />}
            {tab === "branches" && <BranchesTab institutionId={id} />}
            {tab === "employees" && <EmployeesTab institutionId={id} />}

            {/* Edit Modal */}
            <Modal open={openEdit} title={`Edit Institution — ${inst.name}`} onClose={() => setOpenEdit(false)}>
                <form onSubmit={handleSave} className="space-y-4">
                    {error && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {error}
                        </div>
                    )}

                    <Field label="Institution Legal Name *">
                        <Input
                            value={editForm.name || ""}
                            onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Short Code">
                            <Input
                                value={editForm.code || ""}
                                onChange={(e) => setEditForm({ ...editForm, code: e.target.value.toUpperCase() })}
                            />
                        </Field>

                        <Field label="License Number (BNR)">
                            <Input
                                value={editForm.license_number || ""}
                                onChange={(e) => setEditForm({ ...editForm, license_number: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Operating Base Currency *">
                            <Select
                                value={editForm.currency_code || "RWF"}
                                onChange={(e) => setEditForm({ ...editForm, currency_code: e.target.value })}
                            >
                                {currencies.map((c) => (
                                    <option key={c.id} value={c.code}>{c.code} - {c.name}</option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Status *">
                            <Select
                                value={editForm.status_code || "ACTIVE"}
                                onChange={(e) => setEditForm({ ...editForm, status_code: e.target.value })}
                            >
                                {INSTITUTION_STATUS_OPTIONS.map((s) => (
                                    <option key={s.code} value={s.code}>{s.label}</option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label="Headquarters Address">
                        <Input
                            value={editForm.address || ""}
                            onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                        />
                    </Field>

                    <Field label="Institution Logo">
                        {editForm.logo ? (
                            <div className="flex items-center gap-3 p-2 bg-slate-50 rounded-lg border border-slate-200">
                                <BrandLogo
                                    src={editForm.logo}
                                    alt="Logo Preview"
                                    className="w-12 h-12 object-contain bg-transparent"
                                />
                                <div className="flex-1 min-w-0">
                                    <p className="text-xs font-semibold text-slate-800">Logo Loaded</p>
                                    <p className="text-[11px] text-emerald-600 font-medium">✓ Ready to update</p>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="danger"
                                    onClick={() => setEditForm({ ...editForm, logo: "" })}
                                >
                                    Remove
                                </Button>
                            </div>
                        ) : (
                            <div className="border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-white rounded-lg p-3 text-center transition">
                                <label className="cursor-pointer flex flex-col items-center">
                                    <span className="text-2xl">🏛️</span>
                                    <span className="text-xs font-semibold text-indigo-600 mt-1">Upload New Logo</span>
                                    <span className="text-[10px] text-slate-400">PNG, JPG up to 5MB</span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={handleLogoUpload}
                                    />
                                </label>
                            </div>
                        )}
                    </Field>

                    {/* Subscribed Modules Selector in Edit Modal */}
                    <div className="pt-2 border-t border-slate-200 space-y-2">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                <span>🧩</span> Subscribed Modules ({editForm.subscribed_modules?.length || 0})
                            </label>
                            <span className="text-[11px] text-slate-500">Toggle enabled features</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                            {availableModules.map((m) => {
                                const active = (editForm.subscribed_modules || []).includes(m.code);
                                return (
                                    <div
                                        key={m.code}
                                        onClick={() => handleToggleFormModule(m.code)}
                                        className={`p-2 rounded border cursor-pointer text-xs flex items-center gap-2 select-none transition ${
                                            active ? "border-indigo-500 bg-indigo-50/50 text-slate-900 font-medium" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={active}
                                            onChange={() => {}}
                                            className="h-3.5 w-3.5 rounded text-indigo-600"
                                        />
                                        <span className="truncate">{m.icon} {m.name}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenEdit(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={updateMut.isPending || !editForm.name}>
                            {updateMut.isPending ? "Saving..." : "Save Changes"}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};

const Overview: React.FC<{
    inst: any;
    licenseStatus?: LicenseStatusResponse;
    availableModules: any[];
    onEdit: () => void;
    onNavigateToModules: () => void;
    onNavigateToLicense: () => void;
}> = ({ inst, licenseStatus, availableModules, onEdit, onNavigateToModules, onNavigateToLicense }) => {
    const subscribedList = inst.subscribed_modules || [];

    const isLicensed = Boolean(licenseStatus?.is_licensed);

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-5 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Institutional Parameters</h4>
                <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-100">
                        <span className="text-slate-500 block">Short Code</span>
                        <span className="font-mono font-bold text-slate-800 text-sm mt-0.5 block">{inst.code ?? "—"}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-100">
                        <span className="text-slate-500 block">Regulatory License #</span>
                        <span className="font-mono font-semibold text-slate-800 text-sm mt-0.5 block">{inst.license_number ?? "—"}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-100">
                        <span className="text-slate-500 block">Base Accounting Currency</span>
                        <span className="font-bold text-indigo-700 text-sm mt-0.5 block">{inst.currency_code ?? "RWF"}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-100">
                        <span className="text-slate-500 block">Current Status</span>
                        <span className="font-bold text-emerald-700 text-sm mt-0.5 block">{inst.status_code || "ACTIVE"}</span>
                    </div>
                </div>
                <div className="p-2.5 bg-slate-50 rounded border border-slate-100 text-xs">
                    <span className="text-slate-500 block">Physical Headquarters Address</span>
                    <span className="font-medium text-slate-800 mt-0.5 block">{inst.address ?? "No address registered"}</span>
                </div>
            </Card>

            {/* License & Cryptographic Status Card */}
            <Card className={`p-5 space-y-3 border-2 ${isLicensed ? "border-emerald-200/80 bg-emerald-50/20" : "border-rose-200/80 bg-rose-50/20"}`}>
                <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                        <span>🔐</span> Cryptographic Node License
                    </h4>
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        isLicensed ? "bg-emerald-100 text-emerald-800 border border-emerald-300" : "bg-rose-100 text-rose-800 border border-rose-300 animate-pulse"
                    }`}>
                        {isLicensed ? `${licenseStatus?.tier || "ACTIVE"} LICENSED` : "UNLICENSED"}
                    </span>
                </div>
                <div className="space-y-2 text-xs">
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="p-2 bg-white/80 rounded border border-slate-200/80">
                            <span className="text-slate-500 block">Tier / Type</span>
                            <span className="font-bold text-slate-800">{licenseStatus?.tier || "Unlicensed"}</span>
                        </div>
                        <div className="p-2 bg-white/80 rounded border border-slate-200/80">
                            <span className="text-slate-500 block">Node Lock Match</span>
                            <span className={licenseStatus?.hardware_fingerprint_match ? "font-bold text-emerald-700" : "font-bold text-rose-700"}>
                                {licenseStatus?.hardware_fingerprint_match ? "✓ Matched" : "Node Locked"}
                            </span>
                        </div>
                    </div>
                    <div className="p-2 bg-white/80 rounded border border-slate-200/80 text-[11px]">
                        <span className="text-slate-500 block">Validity</span>
                        <span className="font-medium text-slate-800">
                            {licenseStatus?.is_perpetual ? "Perpetual License (No Expiry)" : licenseStatus?.valid_until ? `Valid until ${new Date(licenseStatus.valid_until).toLocaleDateString()} (${licenseStatus.days_remaining} days left)` : "No active cryptographic key applied"}
                        </span>
                    </div>
                </div>
                <div className="pt-2 border-t border-slate-200/60 flex justify-between items-center">
                    <span className="text-xs text-slate-500">{isLicensed ? "Manage cryptographic key & quotas" : "Activate license for this institution"}</span>
                    <Button size="sm" onClick={onNavigateToLicense} className={isLicensed ? "bg-slate-800 text-white hover:bg-slate-700" : "bg-indigo-600 text-white hover:bg-indigo-500"}>
                        {isLicensed ? "License Details →" : "🔐 Activate License →"}
                    </Button>
                </div>
            </Card>

            <Card className="p-5 space-y-4">
                <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Subscribed CBS Modules</h4>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {Math.min(subscribedList.length, availableModules.length || 22)} of {availableModules.length || 22} Modules Active
                    </span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                    {availableModules
                        .filter((m) => subscribedList.includes(m.code))
                        .map((m) => (
                            <span
                                key={m.code}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs border bg-indigo-50 text-indigo-900 border-indigo-200 font-medium"
                            >
                                <span>{m.icon}</span>
                                <span>{m.name}</span>
                            </span>
                        ))}
                    {availableModules.filter((m) => subscribedList.includes(m.code)).length === 0 && (
                        <span className="text-xs text-slate-400 italic">No modules subscribed</span>
                    )}
                </div>
                <div className="pt-2 border-t border-slate-100 flex justify-between items-center">
                    <span className="text-xs text-slate-500">Modify licensed core banking modules</span>
                    <Button size="sm" variant="ghost" onClick={onNavigateToModules}>
                        Configure Modules →
                    </Button>
                </div>
            </Card>

            <Card className="p-5 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Audit & System Record</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-100">
                        <span className="text-slate-500 block">System Entity UUID</span>
                        <span className="font-mono text-slate-700 mt-0.5 block truncate">{inst.id}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-100">
                        <span className="text-slate-500 block">Created Timestamp</span>
                        <span className="font-medium text-slate-800 mt-0.5 block">{new Date(inst.created_at).toLocaleString()}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded border border-slate-100">
                        <span className="text-slate-500 block">Last Modified</span>
                        <span className="font-medium text-slate-800 mt-0.5 block">{new Date(inst.updated_at).toLocaleString()}</span>
                    </div>
                </div>
                <div className="pt-2">
                    <Button size="sm" variant="ghost" onClick={onEdit}>
                        Edit Institutional Record
                    </Button>
                </div>
            </Card>
        </div>
    );
};

const ModulesTab: React.FC<{
    institution: Institution;
    availableModules: any[];
    onSaved: () => void;
}> = ({ institution, availableModules, onSaved }) => {
    const qc = useQueryClient();
    const initialModules = institution.subscribed_modules || [];

    const [selectedModules, setSelectedModules] = useState<string[]>(initialModules);
    const [savedNotice, setSavedNotice] = useState(false);

    const saveMut = useMutation({
        mutationFn: (modules: string[]) => InstitutionAPI.update(institution.id, { subscribed_modules: modules }),
        onSuccess: () => {
            onSaved();
            qc.invalidateQueries({ queryKey: ["institutions"] });
            setSavedNotice(true);
            setTimeout(() => setSavedNotice(false), 3000);
        },
    });

    const handleToggle = (code: string) => {
        setSelectedModules((prev) =>
            prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
        );
    };

    const handlePreset = (preset: "ALL" | "CORE" | "MICROFINANCE" | "CLEAR") => {
        if (preset === "ALL") {
            setSelectedModules(availableModules.map((m) => m.code));
        } else if (preset === "CORE") {
            setSelectedModules([
                "TELLER", "CLIENTS", "ACCOUNTS", "DEPOSITS", "PAYMENTS",
                "GL", "EOD", "REPORTS", "RECONCILIATION", "USERS",
                "BRANCHES", "LOOKUPS", "DOCUMENTS", "NOTIFICATIONS"
            ]);
        } else if (preset === "MICROFINANCE") {
            setSelectedModules([
                "CLIENTS", "ACCOUNTS", "LOANS", "PROVISIONING",
                "GL", "REPORTS", "USERS", "PERMISSIONS", "DOCUMENTS", "NOTIFICATIONS"
            ]);
        } else if (preset === "CLEAR") {
            setSelectedModules([]);
        }
    };

    const categories = Array.from(new Set(availableModules.map((m) => m.category || "General")));

    return (
        <div className="space-y-5">
            <Card className="p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                            <span>🧩</span> Module Subscription Management
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Control which CBS business modules are licensed and available to users in <strong>{institution.name}</strong>.
                        </p>
                    </div>

                    <div className="flex items-center gap-2">
                        {savedNotice && (
                            <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200 animate-fade-in">
                                ✓ Subscriptions Saved!
                            </span>
                        )}
                        <Button
                            onClick={() => saveMut.mutate(selectedModules)}
                            disabled={saveMut.isPending}
                        >
                            {saveMut.isPending ? "Saving Changes..." : "Save Module Changes"}
                        </Button>
                    </div>
                </div>

                {/* Preset Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-700 mr-1">Quick Presets:</span>
                        <button
                            type="button"
                            onClick={() => handlePreset("ALL")}
                            className="px-2.5 py-1 font-medium rounded bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 transition"
                        >
                            🌟 Full Suite (All)
                        </button>
                        <button
                            type="button"
                            onClick={() => handlePreset("CORE")}
                            className="px-2.5 py-1 font-medium rounded bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 transition"
                        >
                            🏦 Core Banking
                        </button>
                        <button
                            type="button"
                            onClick={() => handlePreset("MICROFINANCE")}
                            className="px-2.5 py-1 font-medium rounded bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 transition"
                        >
                            💸 Microfinance & Loans
                        </button>
                        <button
                            type="button"
                            onClick={() => handlePreset("CLEAR")}
                            className="px-2.5 py-1 font-medium rounded bg-white hover:bg-rose-50 border border-slate-300 text-rose-600 transition"
                        >
                            Clear All
                        </button>
                    </div>

                    <span className="font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-md border border-indigo-200">
                        {selectedModules.length} of {availableModules.length} Selected
                    </span>
                </div>
            </Card>

            {/* Modules by Category */}
            {categories.map((category) => {
                const categoryModules = availableModules.filter((m) => (m.category || "General") === category);
                return (
                    <Card key={category} className="p-5 space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                                {category}
                            </h4>
                            <span className="text-xs text-slate-400">
                                {categoryModules.filter((m) => selectedModules.includes(m.code)).length} of {categoryModules.length} enabled
                            </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {categoryModules.map((mod) => {
                                const isSubscribed = selectedModules.includes(mod.code);
                                return (
                                    <div
                                        key={mod.code}
                                        onClick={() => handleToggle(mod.code)}
                                        className={`p-3.5 rounded-xl border cursor-pointer transition select-none flex flex-col justify-between ${
                                            isSubscribed
                                                ? "border-indigo-500 bg-indigo-50/40 shadow-xs"
                                                : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60 opacity-80"
                                        }`}
                                    >
                                        <div>
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xl p-1.5 bg-white rounded-lg border border-slate-200/80 shadow-xs">
                                                        {mod.icon || "📦"}
                                                    </span>
                                                    <div>
                                                        <h5 className="text-xs font-bold text-slate-900 leading-tight">
                                                            {mod.name}
                                                        </h5>
                                                        <span className="font-mono text-[10px] text-slate-400 uppercase font-semibold">
                                                            {mod.code}
                                                        </span>
                                                    </div>
                                                </div>

                                                <input
                                                    type="checkbox"
                                                    checked={isSubscribed}
                                                    onChange={() => {}}
                                                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 mt-0.5"
                                                />
                                            </div>

                                            <p className="text-[11px] text-slate-600 mt-2 line-clamp-2 leading-relaxed">
                                                {mod.description}
                                            </p>
                                        </div>

                                        <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-slate-100 text-[10px]">
                                            <span className="font-mono text-slate-400">{mod.route}</span>
                                            {isSubscribed ? (
                                                <span className="text-emerald-700 font-semibold flex items-center gap-1">
                                                    ● Licensed
                                                </span>
                                            ) : (
                                                <span className="text-slate-400 font-medium">
                                                    ○ Disabled
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </Card>
                );
            })}
        </div>
    );
};

const LoanWithdrawalProtectionCard: React.FC<{ institutionId: string }> = ({ institutionId }) => {
    const qc = useQueryClient();
    const { data: policy, isLoading } = useQuery({
        queryKey: ["loan-withdrawal-policy", institutionId],
        queryFn: () => InstitutionAPI.getLoanWithdrawalPolicy(institutionId),
    });

    const [enabled, setEnabled] = useState<boolean>(true);
    const [daysBeforeDue, setDaysBeforeDue] = useState<number>(3);
    const [mode, setMode] = useState<"BLOCK_ALL" | "RESERVE_INSTALLMENT">("BLOCK_ALL");
    const [blockOverdue, setBlockOverdue] = useState<boolean>(true);
    const [allowOverride, setAllowOverride] = useState<boolean>(false);
    const [customMessage, setCustomMessage] = useState<string>("");
    const [savedSuccess, setSavedSuccess] = useState<boolean>(false);

    React.useEffect(() => {
        if (policy) {
            setEnabled(policy.enabled ?? true);
            setDaysBeforeDue(policy.days_before_due ?? 3);
            setMode(policy.restriction_mode ?? "BLOCK_ALL");
            setBlockOverdue(policy.block_overdue ?? true);
            setAllowOverride(policy.allow_supervisor_override ?? false);
            setCustomMessage(policy.custom_message || "");
        }
    }, [policy]);

    const mut = useMutation({
        mutationFn: () =>
            InstitutionAPI.updateLoanWithdrawalPolicy(institutionId, {
                enabled,
                days_before_due: Number(daysBeforeDue),
                restriction_mode: mode,
                block_overdue: blockOverdue,
                allow_supervisor_override: allowOverride,
                custom_message: customMessage.trim() || undefined,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loan-withdrawal-policy", institutionId] });
            setSavedSuccess(true);
            setTimeout(() => setSavedSuccess(false), 4000);
        },
    });

    const presetDays = [1, 2, 3, 5, 7, 10, 14, 30];

    return (
        <Card className="p-6 space-y-5 border-l-4 border-l-indigo-600 shadow-sm bg-gradient-to-br from-white to-slate-50/50">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-xl shadow-inner">
                        🛡️
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h4 className="font-bold text-slate-900 text-base">
                                Loan Repayment Withdrawal Protection Policy
                            </h4>
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase ${
                                enabled ? "bg-emerald-100 text-emerald-800 border border-emerald-200" : "bg-slate-100 text-slate-600 border border-slate-200"
                            }`}>
                                {enabled ? "● Enforced" : "○ Disabled"}
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Prevent borrowers from withdrawing or transferring funds when repayment installments are approaching due date or in arrears.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setEnabled(!enabled)}
                        className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            enabled ? "bg-indigo-600" : "bg-slate-300"
                        }`}
                    >
                        <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                enabled ? "translate-x-5" : "translate-x-0"
                            }`}
                        />
                    </button>
                    <span className="text-xs font-semibold text-slate-700">
                        {enabled ? "Policy Active" : "Policy Inactive"}
                    </span>
                </div>
            </div>

            {isLoading ? (
                <div className="py-6 text-center text-xs text-slate-400">Loading policy settings...</div>
            ) : (
                <div className={`space-y-5 transition-opacity ${enabled ? "opacity-100" : "opacity-60 pointer-events-none"}`}>
                    {/* Days Threshold Slider & Quick Chips */}
                    <div className="space-y-2 bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                <span>⏳</span> Restriction Window (Days Before Due Date)
                            </label>
                            <span className="px-3 py-1 bg-indigo-50 border border-indigo-200 text-indigo-700 font-mono font-bold text-sm rounded-lg">
                                {daysBeforeDue} day{daysBeforeDue === 1 ? "" : "s"} before due date
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                            Withdrawals will be restricted when an active loan installment is scheduled within this number of calendar days.
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                            {presetDays.map((d) => (
                                <button
                                    key={d}
                                    type="button"
                                    onClick={() => setDaysBeforeDue(d)}
                                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                                        daysBeforeDue === d
                                            ? "bg-indigo-600 text-white shadow-sm"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                    }`}
                                >
                                    {d} {d === 1 ? "Day" : "Days"}{d === 3 ? " (Standard)" : ""}
                                </button>
                            ))}
                            <div className="flex items-center gap-1 ml-auto">
                                <span className="text-xs text-slate-400">Custom:</span>
                                <input
                                    type="number"
                                    min="0"
                                    max="90"
                                    value={daysBeforeDue}
                                    onChange={(e) => setDaysBeforeDue(Math.max(0, parseInt(e.target.value) || 0))}
                                    className="w-16 px-2 py-1 text-xs border border-slate-300 rounded font-bold font-mono text-center outline-none focus:border-indigo-500"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Restriction Mode Cards */}
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                            <span>⚙️</span> Protection Enforcement Mode
                        </label>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div
                                onClick={() => setMode("BLOCK_ALL")}
                                className={`p-4 rounded-xl border-2 cursor-pointer transition flex flex-col justify-between ${
                                    mode === "BLOCK_ALL"
                                        ? "border-rose-500 bg-rose-50/40 shadow-xs"
                                        : "border-slate-200 bg-white hover:border-slate-300"
                                }`}
                            >
                                <div className="space-y-1">
                                    <div className="flex items-center justify-between">
                                        <div className="font-bold text-xs text-rose-950 flex items-center gap-1.5">
                                            <span>🚫</span> Complete Withdrawal Lockout
                                        </div>
                                        {mode === "BLOCK_ALL" && (
                                            <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                                        )}
                                    </div>
                                    <p className="text-[11px] text-slate-600 leading-relaxed">
                                        Strict policy: Completely blocks any cash withdrawals or outgoing book transfers when an installment is due within {daysBeforeDue} days. Customer must repay loan first.
                                    </p>
                                </div>
                                <span className="text-[10px] font-bold text-rose-700 mt-2 block">
                                    Recommended for high-risk portfolios & seasonal loans
                                </span>
                            </div>

                            <div
                                onClick={() => setMode("RESERVE_INSTALLMENT")}
                                className={`p-4 rounded-xl border-2 cursor-pointer transition flex flex-col justify-between ${
                                    mode === "RESERVE_INSTALLMENT"
                                        ? "border-indigo-600 bg-indigo-50/40 shadow-xs"
                                        : "border-slate-200 bg-white hover:border-slate-300"
                                }`}
                            >
                                <div className="space-y-1">
                                    <div className="flex items-center justify-between">
                                        <div className="font-bold text-xs text-indigo-950 flex items-center gap-1.5">
                                            <span>⚖️</span> Dynamic Repayment Reserve Hold
                                        </div>
                                        {mode === "RESERVE_INSTALLMENT" && (
                                            <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
                                        )}
                                    </div>
                                    <p className="text-[11px] text-slate-600 leading-relaxed">
                                        Flexible policy: Allows withdrawals but reserves the upcoming repayment amount. Customers can freely withdraw any excess available balance above the installment due.
                                    </p>
                                </div>
                                <span className="text-[10px] font-bold text-indigo-700 mt-2 block">
                                    Balanced: protects loan repayment without locking excess liquidity
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Secondary Toggles & Custom Message */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-white p-4 rounded-xl border border-slate-200/80">
                        <div className="space-y-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={blockOverdue}
                                    onChange={(e) => setBlockOverdue(e.target.checked)}
                                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                />
                                <div>
                                    <span className="text-xs font-bold text-slate-800 block">
                                        Strict Arrears / Overdue Lockout
                                    </span>
                                    <span className="text-[11px] text-slate-500">
                                        Always block withdrawals if any installment is past due / in arrears
                                    </span>
                                </div>
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={allowOverride}
                                    onChange={(e) => setAllowOverride(e.target.checked)}
                                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                />
                                <div>
                                    <span className="text-xs font-bold text-slate-800 block">
                                        Teller Supervisor Override Discretion
                                    </span>
                                    <span className="text-[11px] text-slate-500">
                                        Allow authorized supervisors to approve exceptions at counter
                                    </span>
                                </div>
                            </label>
                        </div>

                        <div>
                            <label className="text-xs font-bold text-slate-800 block mb-1">
                                Custom Policy Advisory Message (Optional)
                            </label>
                            <textarea
                                rows={2}
                                value={customMessage}
                                onChange={(e) => setCustomMessage(e.target.value)}
                                placeholder="e.g., Loan repayment due shortly. Please settle your installment before cash withdrawal."
                                className="w-full text-xs p-2 bg-slate-50 border border-slate-200 rounded-lg outline-none focus:border-indigo-500 resize-none"
                            />
                        </div>
                    </div>

                    {/* Live Simulation Preview */}
                    <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 flex items-start gap-2 text-xs text-amber-900">
                        <span className="text-base">💡</span>
                        <div>
                            <span className="font-bold">Active Policy Rule: </span>
                            {mode === "BLOCK_ALL" ? (
                                <span>
                                    Any client with an active loan installment due within <strong>{daysBeforeDue} days</strong> (or overdue) will be <strong>strictly blocked</strong> from withdrawing funds until the installment is repaid.
                                </span>
                            ) : (
                                <span>
                                    Any client with an active loan installment due within <strong>{daysBeforeDue} days</strong> can withdraw, but must maintain at least the installment amount in their account as a protected reserve.
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Save Footer */}
                    <div className="flex items-center justify-between pt-2">
                        <div>
                            {savedSuccess && (
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-200">
                                    ✓ Institution Policy Updated Successfully!
                                </span>
                            )}
                        </div>
                        <Button
                            onClick={() => mut.mutate()}
                            disabled={mut.isPending}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs px-5 py-2"
                        >
                            {mut.isPending ? "Saving Policy..." : "💾 Save Protection Policy"}
                        </Button>
                    </div>
                </div>
            )}
        </Card>
    );
};

const SettingsTab: React.FC<{ institutionId: string }> = ({ institutionId }) => {
    const qc = useQueryClient();
    const { data: settings = [] } = useQuery({
        queryKey: ["settings", institutionId],
        queryFn: () => InstitutionAPI.getSettings(institutionId),
    });

    const { data: workingDays = [], isLoading: loadingDays } = useQuery({
        queryKey: ["working-days", institutionId],
        queryFn: () => InstitutionAPI.getWorkingDays(institutionId),
    });

    const [key, setKey] = useState("");
    const [value, setValue] = useState("");

    const mut = useMutation({
        mutationFn: () => InstitutionAPI.setSetting(institutionId, { settings_key: key, settings_value: value }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["settings", institutionId] });
            setKey(""); setValue("");
        },
    });

    const updateDayMut = useMutation({
        mutationFn: (dayData: any) => InstitutionAPI.upsertWorkingDay(dayData),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["working-days", institutionId] });
        },
    });

    const seedDaysMut = useMutation({
        mutationFn: () => InstitutionAPI.seedWorkingDays(institutionId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["working-days", institutionId] });
        },
    });

    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

    return (
        <div className="space-y-6">
            {/* 🛡️ Loan Repayment Withdrawal Protection Policy */}
            <LoanWithdrawalProtectionCard institutionId={institutionId} />

            {/* Working Days & Operating Hours Schedule */}
            <Card className="p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                        <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                            <span>📅</span> Operating Schedule & Working Days (7 Days)
                        </h4>
                        <p className="text-xs text-slate-500">
                            Configure daily branch counter opening/closing times and non-operational holiday/weekend cutoff schedules.
                        </p>
                    </div>
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => seedDaysMut.mutate()}
                        disabled={seedDaysMut.isPending}
                        className="text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100"
                    >
                        🔄 Reset Standard Schedule (Mon–Sat)
                    </Button>
                </div>

                {loadingDays ? (
                    <div className="py-8 text-center text-xs text-slate-400">Loading working schedule...</div>
                ) : workingDays.length === 0 ? (
                    <div className="py-8 text-center space-y-3">
                        <p className="text-xs text-slate-500">No working days initialized for this institution.</p>
                        <Button size="sm" onClick={() => seedDaysMut.mutate()}>Initialize Standard Mon-Sat Schedule</Button>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead>
                                <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px]">
                                    <th className="text-left py-2 px-3">Day of Week</th>
                                    <th className="text-left py-2 px-3">Operational Status</th>
                                    <th className="text-left py-2 px-3">Opening Time</th>
                                    <th className="text-left py-2 px-3">Closing Time</th>
                                    <th className="text-right py-2 px-3">Quick Toggle</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {workingDays.map((wd) => {
                                    const dayName = dayNames[wd.day_of_week_number] || wd.day_of_week_code;
                                    return (
                                        <tr key={wd.id || wd.day_of_week_number} className="hover:bg-slate-50/80 transition">
                                            <td className="py-2.5 px-3 font-semibold text-slate-900 flex items-center gap-2">
                                                <span className="w-2 h-2 rounded-full" style={{ background: wd.is_working ? "#10b981" : "#ef4444" }} />
                                                <span>{dayName}</span>
                                            </td>
                                            <td className="py-2.5 px-3">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                    wd.is_working ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"
                                                }`}>
                                                    {wd.is_working ? "● Working Day" : "○ Closed / Weekend"}
                                                </span>
                                            </td>
                                            <td className="py-2.5 px-3">
                                                {wd.is_working ? (
                                                    <input
                                                        type="time"
                                                        value={wd.opening_time ? wd.opening_time.slice(0, 5) : "08:00"}
                                                        onChange={(e) => updateDayMut.mutate({
                                                            institution_id: institutionId,
                                                            day_of_week_code: wd.day_of_week_code,
                                                            day_of_week_number: wd.day_of_week_number,
                                                            is_working: true,
                                                            opening_time: e.target.value ? `${e.target.value}:00` : null,
                                                            closing_time: wd.closing_time,
                                                        })}
                                                        className="px-2 py-1 bg-white border border-slate-200 rounded text-xs text-slate-800 outline-none focus:border-indigo-500 font-mono"
                                                    />
                                                ) : (
                                                    <span className="text-slate-400">—</span>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-3">
                                                {wd.is_working ? (
                                                    <input
                                                        type="time"
                                                        value={wd.closing_time ? wd.closing_time.slice(0, 5) : "17:00"}
                                                        onChange={(e) => updateDayMut.mutate({
                                                            institution_id: institutionId,
                                                            day_of_week_code: wd.day_of_week_code,
                                                            day_of_week_number: wd.day_of_week_number,
                                                            is_working: true,
                                                            opening_time: wd.opening_time,
                                                            closing_time: e.target.value ? `${e.target.value}:00` : null,
                                                        })}
                                                        className="px-2 py-1 bg-white border border-slate-200 rounded text-xs text-slate-800 outline-none focus:border-indigo-500 font-mono"
                                                    />
                                                ) : (
                                                    <span className="text-slate-400">—</span>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-3 text-right">
                                                <Button
                                                    size="sm"
                                                    variant={wd.is_working ? "ghost" : "primary"}
                                                    onClick={() => updateDayMut.mutate({
                                                        institution_id: institutionId,
                                                        day_of_week_code: wd.day_of_week_code,
                                                        day_of_week_number: wd.day_of_week_number,
                                                        is_working: !wd.is_working,
                                                        opening_time: !wd.is_working ? "08:00:00" : null,
                                                        closing_time: !wd.is_working ? "17:00:00" : null,
                                                    })}
                                                    className="text-xs"
                                                >
                                                    {wd.is_working ? "Set as Closed" : "Set as Open"}
                                                </Button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* Custom Institution Settings Key-Value Store */}
            <Card className="p-5 space-y-4">
                <h4 className="font-bold text-slate-900 text-sm">Institution Custom Parameter Overrides</h4>
                <div className="grid grid-cols-3 gap-2 items-end">
                    <Field label="Key"><Input value={key} placeholder="e.g. SWIFT_BIC_CODE" onChange={(e) => setKey(e.target.value)} /></Field>
                    <Field label="Value"><Input value={value} placeholder="Value" onChange={(e) => setValue(e.target.value)} /></Field>
                    <Button onClick={() => mut.mutate()} disabled={!key}>Save Override</Button>
                </div>
                {!settings?.length ? <Empty message="No custom overrides saved." /> : (
                    <table className="w-full text-sm">
                        <thead className="text-xs text-slate-500 uppercase border-b">
                            <tr><th className="text-left py-2">Key</th><th className="text-left py-2">Value</th></tr>
                        </thead>
                        <tbody>
                            {settings.map((s) => (
                                <tr key={s.id} className="border-b last:border-0">
                                    <td className="py-2 font-mono text-xs text-indigo-700">{s.settings_key}</td>
                                    <td className="py-2 font-medium text-slate-800">{s.settings_value ?? "—"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </Card>
        </div>
    );
};

const DepartmentsTab: React.FC<{ institutionId: string }> = ({ institutionId }) => {
    const qc = useQueryClient();
    const { data } = useQuery({
        queryKey: ["departments", institutionId],
        queryFn: () => InstitutionAPI.listDepartments(institutionId),
    });
    const [open, setOpen] = useState(false);
    const [editingDept, setEditingDept] = useState<Department | null>(null);
    const [name, setName] = useState("");
    const [expiryMinutes, setExpiryMinutes] = useState<number>(60);

    const createMut = useMutation({
        mutationFn: () => InstitutionAPI.createDepartment({
            institution_id: institutionId,
            name,
            token_expiry_minutes: expiryMinutes || 60,
        } as any),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["departments", institutionId] });
            handleClose();
        },
    });

    const updateMut = useMutation({
        mutationFn: () => {
            if (!editingDept) return Promise.resolve();
            return InstitutionAPI.updateDepartment(editingDept.id, {
                name,
                token_expiry_minutes: expiryMinutes || 60,
            });
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["departments", institutionId] });
            handleClose();
        },
    });

    const handleOpenAdd = () => {
        setEditingDept(null);
        setName("");
        setExpiryMinutes(60);
        setOpen(true);
    };

    const handleOpenEdit = (dept: Department) => {
        setEditingDept(dept);
        setName(dept.name);
        setExpiryMinutes(dept.token_expiry_minutes || 60);
        setOpen(true);
    };

    const handleClose = () => {
        setOpen(false);
        setEditingDept(null);
        setName("");
        setExpiryMinutes(60);
    };

    return (
        <Card className="p-5">
            <div className="flex justify-between items-center mb-3">
                <div>
                    <h4 className="font-bold text-slate-800">Departments & Token Lifecycles</h4>
                    <p className="text-xs text-slate-500">Configure department access units and customized session expiration timeouts.</p>
                </div>
                <Button size="sm" onClick={handleOpenAdd}>+ Add Department</Button>
            </div>
            {!data?.length ? <Empty /> : (
                <ul className="divide-y divide-slate-100">
                    {data.map((d) => (
                        <li key={d.id} className="py-2.5 text-sm flex items-center justify-between gap-3 hover:bg-slate-50 px-2 rounded-lg transition">
                            <div className="flex items-center gap-2">
                                <span className="text-base">🏢</span>
                                <div>
                                    <span className="font-semibold text-slate-900">{d.name}</span>
                                    {d.parent_department_id && (
                                        <span className="ml-2 text-xs text-slate-400">sub of {d.parent_department_id.slice(0, 8)}…</span>
                                    )}
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                    ⏱️ {d.token_expiry_minutes || 60} min token
                                </span>
                                <Button size="sm" variant="ghost" onClick={() => handleOpenEdit(d)} className="text-xs h-7 px-2">
                                    ✎ Edit Policy
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
            <Modal open={open} title={editingDept ? `Edit Department Policy: ${editingDept.name}` : "New Department"} onClose={handleClose}>
                <div className="space-y-4">
                    <Field label="Department Name">
                        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Teller & Cash Operations" />
                    </Field>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-slate-800">⏱️ Session Token Expiry (Minutes)</label>
                            <span className="text-xs font-extrabold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                                {expiryMinutes} min
                            </span>
                        </div>
                        <Input
                            type="number"
                            min={1}
                            max={10080}
                            value={expiryMinutes}
                            onChange={(e) => setExpiryMinutes(Math.max(1, parseInt(e.target.value) || 1))}
                        />
                        <div className="flex flex-wrap gap-1 pt-1">
                            {[
                                { label: "15m (Cashier)", val: 15 },
                                { label: "30m (Teller)", val: 30 },
                                { label: "60m (Standard)", val: 60 },
                                { label: "120m (IT)", val: 120 },
                            ].map((p) => (
                                <button
                                    key={p.val}
                                    type="button"
                                    onClick={() => setExpiryMinutes(p.val)}
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                                        expiryMinutes === p.val ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-slate-700 border-slate-200"
                                    }`}
                                >
                                    {p.label}
                                </button>
                            ))}
                        </div>
                        <p className="text-[10px] text-slate-500">
                            Users belonging to this department will receive authentication tokens with this duration.
                        </p>
                    </div>
                    <div className="flex justify-end gap-2 mt-4 pt-2 border-t border-slate-100">
                        <Button variant="ghost" onClick={handleClose}>Cancel</Button>
                        <Button
                            onClick={() => (editingDept ? updateMut.mutate() : createMut.mutate())}
                            disabled={!name.trim() || createMut.isPending || updateMut.isPending}
                        >
                            Save Department
                        </Button>
                    </div>
                </div>
            </Modal>
        </Card>
    );
};

const BranchesTab: React.FC<{ institutionId: string }> = ({ institutionId }) => {
    const qc = useQueryClient();
    const { data } = useQuery({
        queryKey: ["branches", institutionId],
        queryFn: () => InstitutionAPI.listBranches(institutionId),
    });
    const [open, setOpen] = useState(false);
    const [form, setForm] = useState<Partial<Branch>>({ code: "", name: "" });
    const mut = useMutation({
        mutationFn: () => InstitutionAPI.createBranch({ ...form, institution_id: institutionId } as any),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["branches", institutionId] });
            setOpen(false); setForm({ code: "", name: "" });
        },
    });

    return (
        <Card className="p-5">
            <div className="flex justify-between items-center mb-3">
                <h4 className="font-medium">Branches</h4>
                <Button size="sm" onClick={() => setOpen(true)}>+ Add</Button>
            </div>
            {!data?.length ? <Empty /> : (
                <table className="w-full text-sm">
                    <thead className="text-xs text-slate-500 uppercase border-b">
                        <tr><th className="text-left py-2">Code</th><th className="text-left py-2">Name</th><th className="text-left py-2">Status</th></tr>
                    </thead>
                    <tbody>
                        {data.map((b) => (
                            <tr key={b.id} className="border-b last:border-0 hover:bg-slate-50">
                                <td className="py-2 font-mono font-semibold text-xs">{b.code}</td>
                                <td className="py-2">
                                    <Link to={`/branches/${b.id}`} className="text-indigo-600 hover:text-indigo-800 hover:underline font-medium">
                                        {b.name}
                                    </Link>
                                </td>
                                <td className="py-2"><Badge color={b.is_open ? "green" : "red"}>{b.status_code}</Badge></td>
                                <td className="py-2 text-right">
                                    <Link to={`/branches/${b.id}`} className="text-xs text-indigo-600 hover:underline font-medium">
                                        View 360° →
                                    </Link>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <Modal open={open} title="New Branch" onClose={() => setOpen(false)}>
                <div className="space-y-3">
                    <Field label="Code"><Input value={form.code ?? ""} maxLength={10} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
                    <Field label="Name"><Input value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                </div>
                <div className="flex justify-end gap-2 mt-4">
                    <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                    <Button onClick={() => mut.mutate()} disabled={!form.code || !form.name}>Save</Button>
                </div>
            </Modal>
        </Card>
    );
};

const EmployeesTab: React.FC<{ institutionId: string }> = ({ institutionId }) => {
    const qc = useQueryClient();
    const { data } = useQuery({
        queryKey: ["employees", institutionId],
        queryFn: () => InstitutionAPI.listEmployees(institutionId),
    });
    const [open, setOpen] = useState(false);
    const [form, setForm] = useState<Partial<Employee>>({ employee_number: "", f_name: "" });
    const mut = useMutation({
        mutationFn: () => InstitutionAPI.createEmployee({ ...form, institution_id: institutionId } as any),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["employees", institutionId] });
            setOpen(false); setForm({ employee_number: "", f_name: "" });
        },
    });

    return (
        <Card className="p-5">
            <div className="flex justify-between items-center mb-3">
                <h4 className="font-medium">Employees</h4>
                <Button size="sm" onClick={() => setOpen(true)}>+ Add</Button>
            </div>
            {!data?.length ? <Empty /> : (
                <table className="w-full text-sm">
                    <thead className="text-xs text-slate-500 uppercase border-b">
                        <tr>
                            <th className="text-left py-2">Emp #</th><th className="text-left py-2">Name</th>
                            <th className="text-left py-2">Job Title</th><th className="text-left py-2">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.map((e) => (
                            <tr key={e.id} className="border-b last:border-0">
                                <td className="py-2 font-mono">{e.employee_number}</td>
                                <td className="py-2">{e.f_name} {e.l_name ?? ""}</td>
                                <td className="py-2">{e.job_title ?? "—"}</td>
                                <td className="py-2"><Badge color={e.status_code === "ACTIVE" ? "green" : "gray"}>{e.status_code}</Badge></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <Modal open={open} title="New Employee" onClose={() => setOpen(false)}>
                <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Employee #"><Input value={form.employee_number ?? ""} onChange={(e) => setForm({ ...form, employee_number: e.target.value })} /></Field>
                        <Field label="Job Title"><Input value={form.job_title ?? ""} onChange={(e) => setForm({ ...form, job_title: e.target.value })} /></Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="First Name"><Input value={form.f_name ?? ""} onChange={(e) => setForm({ ...form, f_name: e.target.value })} /></Field>
                        <Field label="Last Name"><Input value={form.l_name ?? ""} onChange={(e) => setForm({ ...form, l_name: e.target.value })} /></Field>
                    </div>
                    <Field label="National ID"><Input value={form.national_identity ?? ""} onChange={(e) => setForm({ ...form, national_identity: e.target.value })} /></Field>
                </div>
                <div className="flex justify-end gap-2 mt-4">
                    <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                    <Button onClick={() => mut.mutate()} disabled={!form.employee_number || !form.f_name}>Save</Button>
                </div>
            </Modal>
        </Card>
    );
};

/* ============================================================ */
/* CHART OF ACCOUNTS (COA) TAB FOR INSTITUTION                  */
/* ============================================================ */
interface COATabProps {
    institutionId: string;
    currencyCode: string;
    institutionName: string;
}

const COATab: React.FC<COATabProps> = ({ institutionId, currencyCode, institutionName }) => {
    const qc = useQueryClient();
    const { formatBalance } = useBalancePrivacy();

    const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
    const [usageFilter, setUsageFilter] = useState<string>("ALL");
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [openCreate, setOpenCreate] = useState(false);
    const [actionMsg, setActionMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

    const [form, setForm] = useState<Partial<ChartOfAccountCreatePayload>>({
        code: "",
        name: "",
        account_category_code: "ASSET",
        account_type_code: "CURRENT_ASSET",
        normal_balance_code: "DEBIT",
        usage_type: "LOAN_PRODUCT",
        currency_code: currencyCode,
        is_postable: true,
        is_active: true,
        description: "",
    });

    const triggerMsg = (type: "success" | "error", text: string) => {
        setActionMsg({ type, text });
        setTimeout(() => setActionMsg(null), 5000);
    };

    // Fetch accounts for this specific institution
    const { data: accounts = [], isLoading } = useQuery({
        queryKey: ["gl-accounts", institutionId],
        queryFn: () => GLAPI.listAccounts({ institution_id: institutionId }),
        enabled: !!institutionId,
    });

    // Seed Standard COA mutation
    const seedMut = useMutation({
        mutationFn: () => GLAPI.seedStandardCOA(institutionId, currencyCode || "RWF"),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-accounts", institutionId] });
            qc.invalidateQueries({ queryKey: ["gl-summary", institutionId] });
            triggerMsg("success", "Standard Core Banking Chart of Accounts successfully initialized!");
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    // Create GL Account mutation
    const createMut = useMutation({
        mutationFn: (payload: ChartOfAccountCreatePayload) => GLAPI.createAccount(payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-accounts", institutionId] });
            qc.invalidateQueries({ queryKey: ["gl-summary", institutionId] });
            setOpenCreate(false);
            setForm({
                code: "",
                name: "",
                account_category_code: "ASSET",
                account_type_code: "CURRENT_ASSET",
                normal_balance_code: "DEBIT",
                usage_type: "LOAN_PRODUCT",
                currency_code: currencyCode,
                is_postable: true,
                is_active: true,
                description: "",
            });
            triggerMsg("success", "GL Account created successfully in Chart of Accounts!");
        },
        onError: (err) => triggerMsg("error", formatErrorMessage(err)),
    });

    const handleCategoryChange = (cat: string) => {
        let normal = "DEBIT";
        let defaultType = "CURRENT_ASSET";
        let defaultUsage = "LOAN_PRODUCT";
        if (cat === "ASSET") {
            normal = "DEBIT";
            defaultType = "CURRENT_ASSET";
            defaultUsage = "LOAN_PRODUCT";
        } else if (cat === "LIABILITY") {
            normal = "CREDIT";
            defaultType = "CURRENT_LIABILITY";
            defaultUsage = "ACCOUNT";
        } else if (cat === "EQUITY") {
            normal = "CREDIT";
            defaultType = "EQUITY";
            defaultUsage = "GENERAL";
        } else if (cat === "REVENUE") {
            normal = "CREDIT";
            defaultType = "OPERATING_REVENUE";
            defaultUsage = "FEES_CHARGES";
        } else if (cat === "EXPENSE") {
            normal = "DEBIT";
            defaultType = "OPERATING_EXPENSE";
            defaultUsage = "INTEREST_EXPENSE";
        }
        setForm((prev) => ({
            ...prev,
            account_category_code: cat,
            normal_balance_code: normal,
            account_type_code: defaultType,
            usage_type: defaultUsage,
        }));
    };

    const handleCreateSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.code || !form.name) return;
        createMut.mutate({
            institution_id: institutionId,
            code: form.code.trim().toUpperCase(),
            name: form.name.trim(),
            account_category_code: form.account_category_code || "ASSET",
            account_type_code: form.account_type_code || "CURRENT_ASSET",
            normal_balance_code: form.normal_balance_code || "DEBIT",
            usage_type: form.usage_type || "GENERAL",
            currency_code: form.currency_code || currencyCode || "RWF",
            parent_id: form.parent_id || undefined,
            is_postable: form.is_postable ?? true,
            is_active: form.is_active ?? true,
            description: form.description?.trim() || undefined,
        });
    };

    // Filter accounts
    const filteredAccounts = React.useMemo(() => {
        return accounts.filter((acc) => {
            const matchesCat = categoryFilter === "ALL" || acc.account_category_code === categoryFilter;
            const matchesUsage = usageFilter === "ALL" || (acc.usage_type || "GENERAL") === usageFilter;
            const q = searchQuery.toLowerCase().trim();
            const matchesSearch =
                !q ||
                acc.code.toLowerCase().includes(q) ||
                acc.name.toLowerCase().includes(q) ||
                (acc.description && acc.description.toLowerCase().includes(q));
            return matchesCat && matchesUsage && matchesSearch;
        });
    }, [accounts, categoryFilter, usageFilter, searchQuery]);

    // Financial KPI stats
    const totalAssets = accounts
        .filter((a) => a.account_category_code === "ASSET")
        .reduce((sum, a) => sum + (Number(a.balance) || 0), 0);

    const totalLiabilities = accounts
        .filter((a) => a.account_category_code === "LIABILITY")
        .reduce((sum, a) => sum + (Number(a.balance) || 0), 0);

    const totalEquity = accounts
        .filter((a) => a.account_category_code === "EQUITY")
        .reduce((sum, a) => sum + (Number(a.balance) || 0), 0);

    const getCategoryBadgeColor = (cat: string): "blue" | "green" | "red" | "gray" => {
        switch (cat) {
            case "ASSET": return "blue";
            case "LIABILITY": return "red";
            case "EQUITY": return "green";
            case "REVENUE": return "green";
            case "EXPENSE": return "red";
            default: return "gray";
        }
    };

    const getUsageBadgeInfo = (usage?: string) => {
        switch (usage) {
            case "ACCOUNT":
                return { label: "Customer Accounts", icon: "💳", color: "bg-purple-50 text-purple-700 border-purple-200" };
            case "DEPOSIT_PRODUCT":
                return { label: "Deposit Products", icon: "💰", color: "bg-emerald-50 text-emerald-700 border-emerald-200" };
            case "LOAN_PRODUCT":
                return { label: "Loan Portfolio", icon: "📑", color: "bg-blue-50 text-blue-700 border-blue-200" };
            case "TELLER":
                return { label: "Teller & Vault", icon: "🏧", color: "bg-amber-50 text-amber-800 border-amber-200" };
            case "FEES_CHARGES":
                return { label: "Fees & Charges", icon: "🏷️", color: "bg-indigo-50 text-indigo-700 border-indigo-200" };
            case "INTEREST_INCOME":
                return { label: "Interest Income", icon: "📈", color: "bg-teal-50 text-teal-700 border-teal-200" };
            case "INTEREST_EXPENSE":
                return { label: "Interest Expense", icon: "📉", color: "bg-rose-50 text-rose-700 border-rose-200" };
            default:
                return { label: "General GL", icon: "🏢", color: "bg-slate-50 text-slate-700 border-slate-200" };
        }
    };

    return (
        <div className="space-y-5">
            {/* Action notification toast */}
            {actionMsg && (
                <div
                    className={`p-3 rounded-lg border text-xs font-semibold flex items-center justify-between ${
                        actionMsg.type === "success"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-rose-50 text-rose-800 border-rose-200"
                    }`}
                >
                    <span>{actionMsg.text}</span>
                    <button onClick={() => setActionMsg(null)} className="text-slate-400 hover:text-slate-700 font-bold">×</button>
                </div>
            )}

            {/* Quick KPI Summary Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Card className="p-3 bg-white border border-slate-200/80">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total GL Accounts</p>
                    <p className="text-xl font-bold text-slate-800 mt-0.5">{accounts.length}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                        {accounts.filter((a) => a.is_postable).length} postable accounts
                    </p>
                </Card>

                <Card className="p-3 bg-white border border-slate-200/80">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">Total Assets Balance</p>
                    <p className="text-xl font-bold text-blue-700 mt-0.5 font-mono">
                        {formatBalance(totalAssets, currencyCode)}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Loans, Cash & Reserves</p>
                </Card>

                <Card className="p-3 bg-white border border-slate-200/80">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600">Total Liabilities Balance</p>
                    <p className="text-xl font-bold text-amber-700 mt-0.5 font-mono">
                        {formatBalance(totalLiabilities, currencyCode)}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Client Deposits & Borrowings</p>
                </Card>

                <Card className="p-3 bg-white border border-slate-200/80">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600">Total Equity & Capital</p>
                    <p className="text-xl font-bold text-emerald-700 mt-0.5 font-mono">
                        {formatBalance(totalEquity, currencyCode)}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Share Capital & Retained Earnings</p>
                </Card>
            </div>

            {/* Controls Bar */}
            <Card className="p-4 bg-white border border-slate-200/80 shadow-sm space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex flex-1 items-center gap-3">
                        <Input
                            placeholder="🔍 Search GL code, account name or description..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="max-w-md text-xs"
                        />
                        <Select
                            value={usageFilter}
                            onChange={(e) => setUsageFilter(e.target.value)}
                            className="text-xs max-w-[200px]"
                        >
                            <option value="ALL">All CBS Usages</option>
                            {GL_USAGE_TYPE_OPTIONS.map((u) => (
                                <option key={u.code} value={u.code}>{u.label}</option>
                            ))}
                        </Select>
                    </div>

                    <div className="flex items-center gap-2">
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => seedMut.mutate()}
                            disabled={seedMut.isPending}
                            className="text-xs text-emerald-700 border border-emerald-200 hover:bg-emerald-50"
                        >
                            {seedMut.isPending ? "Initializing..." : "🪄 Seed Standard COA"}
                        </Button>
                        <Button
                            size="sm"
                            onClick={() => setOpenCreate(true)}
                            className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
                        >
                            + Add GL Account
                        </Button>
                    </div>
                </div>

                {/* Category Pills Filter */}
                <div className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-slate-100">
                    {[
                        { code: "ALL", label: "All Categories", count: accounts.length },
                        { code: "ASSET", label: "Assets (1xxxx)", count: accounts.filter((a) => a.account_category_code === "ASSET").length },
                        { code: "LIABILITY", label: "Liabilities (2xxxx)", count: accounts.filter((a) => a.account_category_code === "LIABILITY").length },
                        { code: "EQUITY", label: "Equity (3xxxx)", count: accounts.filter((a) => a.account_category_code === "EQUITY").length },
                        { code: "REVENUE", label: "Revenue (4xxxx)", count: accounts.filter((a) => a.account_category_code === "REVENUE").length },
                        { code: "EXPENSE", label: "Expenses (5xxxx)", count: accounts.filter((a) => a.account_category_code === "EXPENSE").length },
                    ].map((c) => (
                        <button
                            key={c.code}
                            onClick={() => setCategoryFilter(c.code)}
                            className={`px-3 py-1 rounded-full text-xs font-medium transition whitespace-nowrap ${
                                categoryFilter === c.code
                                    ? "bg-slate-900 text-white font-semibold shadow-sm"
                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                        >
                            {c.label} <span className="opacity-70 text-[10px]">({c.count})</span>
                        </button>
                    ))}
                </div>
            </Card>

            {/* Chart of Accounts Table */}
            <Card className="overflow-hidden shadow-sm border border-slate-200">
                {isLoading ? (
                    <div className="p-12"><Spinner label="Loading Chart of Accounts..." /></div>
                ) : filteredAccounts.length === 0 ? (
                    <div className="p-12 text-center">
                        <Empty
                            title="No Accounts in Chart of Accounts"
                            description={`There are no GL accounts matching the criteria for ${institutionName}.`}
                            action={
                                <Button
                                    onClick={() => seedMut.mutate()}
                                    disabled={seedMut.isPending}
                                    className="bg-emerald-600 text-white text-xs mt-3"
                                >
                                    🪄 Initialize Standard COA for {institutionName}
                                </Button>
                            }
                        />
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead className="bg-slate-50/90 text-slate-700 font-semibold border-b border-slate-200">
                                <tr>
                                    <th className="py-3.5 px-4">Account Code</th>
                                    <th className="py-3.5 px-4">Account Title / Name</th>
                                    <th className="py-3.5 px-4">Category</th>
                                    <th className="py-3.5 px-4">CBS Module Usage</th>
                                    <th className="py-3.5 px-4">Account Type</th>
                                    <th className="py-3.5 px-4">Normal Balance</th>
                                    <th className="py-3.5 px-4 text-right">Current Balance</th>
                                    <th className="py-3.5 px-4 text-center">Postable</th>
                                    <th className="py-3.5 px-4 text-center">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredAccounts.map((acc) => {
                                    const isHeader = !acc.is_postable;
                                    const usageInfo = getUsageBadgeInfo(acc.usage_type);
                                    return (
                                        <tr
                                            key={acc.id}
                                            className={`hover:bg-slate-50/70 transition ${
                                                isHeader ? "bg-slate-50/50 font-bold text-slate-900" : "text-slate-700"
                                            }`}
                                        >
                                            <td className="py-3 px-4 font-mono font-bold tracking-tight">
                                                <span className={isHeader ? "text-indigo-700 text-sm" : "text-slate-800"}>
                                                    {acc.code}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <div className="flex flex-col">
                                                    <span className={isHeader ? "text-sm font-bold text-slate-900" : "font-medium text-slate-800"}>
                                                        {acc.name}
                                                    </span>
                                                    {acc.description && (
                                                        <span className="text-[11px] text-slate-400 truncate max-w-sm">
                                                            {acc.description}
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="py-3 px-4">
                                                <Badge color={getCategoryBadgeColor(acc.account_category_code)}>
                                                    {acc.account_category_code}
                                                </Badge>
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border ${usageInfo.color}`}>
                                                    <span>{usageInfo.icon}</span>
                                                    <span>{usageInfo.label}</span>
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-slate-600 font-medium">
                                                {getGLAccountTypeLabel(acc.account_type_code).split(" - ")[1] || acc.account_type_code}
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                                                    acc.normal_balance_code === "DEBIT"
                                                        ? "bg-blue-50 text-blue-700 border border-blue-200"
                                                        : "bg-amber-50 text-amber-700 border border-amber-200"
                                                }`}>
                                                    {acc.normal_balance_code} (DR/CR)
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-right font-mono font-bold">
                                                <span className={
                                                    Number(acc.balance || 0) > 0
                                                        ? (acc.normal_balance_code === "DEBIT" ? "text-blue-700" : "text-emerald-700")
                                                        : Number(acc.balance || 0) < 0
                                                        ? "text-rose-600 font-black"
                                                        : "text-slate-500 font-normal"
                                                }>
                                                    {formatBalance(acc.balance, acc.currency_code || currencyCode || "RWF")}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-center">
                                                {acc.is_postable ? (
                                                    <span className="text-emerald-600 font-semibold bg-emerald-50 px-2 py-0.5 rounded text-[10px] border border-emerald-200">
                                                        Posting Account
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded text-[10px] border border-slate-200">
                                                        Header Summary
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-3 px-4 text-center">
                                                <Badge color={acc.is_active ? "green" : "red"}>
                                                    {acc.is_active ? "Active" : "Inactive"}
                                                </Badge>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* Create GL Account Modal */}
            <Modal open={openCreate} title="Create Chart of Account (GL Account)" onClose={() => setOpenCreate(false)}>
                <form onSubmit={handleCreateSubmit} className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Account Code (e.g. 11110) *">
                            <Input
                                placeholder="11110"
                                value={form.code || ""}
                                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                                required
                            />
                        </Field>

                        <Field label="Account Title / Name *">
                            <Input
                                placeholder="Vault Cash Rwandan Francs"
                                value={form.name || ""}
                                onChange={(e) => setForm({ ...form, name: e.target.value })}
                                required
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Category *">
                            <Select
                                value={form.account_category_code || "ASSET"}
                                onChange={(e) => handleCategoryChange(e.target.value)}
                            >
                                {GL_ACCOUNT_CATEGORY_OPTIONS.map((c) => (
                                    <option key={c.code} value={c.code}>{c.label}</option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="CBS Module Usage *">
                            <Select
                                value={form.usage_type || "GENERAL"}
                                onChange={(e) => setForm({ ...form, usage_type: e.target.value })}
                            >
                                {GL_USAGE_TYPE_OPTIONS.map((u) => (
                                    <option key={u.code} value={u.code}>{u.label}</option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Account Classification Type *">
                            <Select
                                value={form.account_type_code || "CURRENT_ASSET"}
                                onChange={(e) => setForm({ ...form, account_type_code: e.target.value })}
                            >
                                {GL_ACCOUNT_TYPE_OPTIONS.map((t) => (
                                    <option key={t.code} value={t.code}>{t.label}</option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Normal Balance (DR/CR) *">
                            <Select
                                value={form.normal_balance_code || "DEBIT"}
                                onChange={(e) => setForm({ ...form, normal_balance_code: e.target.value })}
                            >
                                {DR_CR_OPTIONS.map((o) => (
                                    <option key={o.code} value={o.code}>{o.label}</option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label="Parent Header Account (Optional)">
                        <Select
                            value={form.parent_id || ""}
                            onChange={(e) => setForm({ ...form, parent_id: e.target.value || undefined })}
                        >
                            <option value="">-- No Parent (Top Level Category) --</option>
                            {accounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.code} - {a.name} ({a.account_category_code})
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <Field label="Account Description / Narrative">
                        <Input
                            placeholder="Detailed operational purpose in core banking workflow..."
                            value={form.description || ""}
                            onChange={(e) => setForm({ ...form, description: e.target.value })}
                        />
                    </Field>

                    <div className="flex items-center gap-6 pt-2">
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                            <input
                                type="checkbox"
                                checked={form.is_postable ?? true}
                                onChange={(e) => setForm({ ...form, is_postable: e.target.checked })}
                                className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                            />
                            <span>Allow Direct Journal Posting (Postable Account)</span>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                            <input
                                type="checkbox"
                                checked={form.is_active ?? true}
                                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                                className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                            />
                            <span>Account is Active</span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                        <Button type="button" variant="ghost" onClick={() => setOpenCreate(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={createMut.isPending || !form.code || !form.name}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white"
                        >
                            {createMut.isPending ? "Creating Account..." : "Create GL Account"}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};

const LicenseTab: React.FC<{
    institution: any;
    licenseStatus?: LicenseStatusResponse;
    onLicenseUpdated: () => void;
    canActivate: boolean;
}> = ({ institution, licenseStatus, onLicenseUpdated, canActivate }) => {
    const [tokenInput, setTokenInput] = useState("");
    const [validating, setValidating] = useState(false);
    const [validationResult, setValidationResult] = useState<any>(null);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [copiedNode, setCopiedNode] = useState(false);

    const { data: fingerprintData } = useQuery({
        queryKey: ["node-fingerprint"],
        queryFn: () => LicensingAPI.getFingerprint(),
    });

    const currentNode = licenseStatus?.current_node_fingerprint || fingerprintData?.hardware_fingerprint || "UNKNOWN";

    const activateMut = useMutation({
        mutationFn: (token: string) => LicensingAPI.activateLicense({
            institution_id: institution.id,
            license_token: token.trim(),
        }),
        onSuccess: (data) => {
            setSuccessMessage(`✅ License activated successfully! Key: ${data.license_key || data.serial_number || "Active"}`);
            setError(null);
            setTokenInput("");
            setValidationResult(null);
            onLicenseUpdated();
        },
        onError: (err: any) => {
            setError(formatErrorMessage(err) || "Failed to activate license.");
            setSuccessMessage(null);
        }
    });

    const handleCopyFingerprint = () => {
        if (currentNode) {
            navigator.clipboard.writeText(currentNode);
            setCopiedNode(true);
            setTimeout(() => setCopiedNode(false), 2500);
        }
    };

    const handleValidateToken = async () => {
        if (!tokenInput.trim()) {
            setError("Please paste a license token to validate.");
            return;
        }
        setError(null);
        setValidating(true);
        try {
            const res = await LicensingAPI.validateToken(tokenInput.trim());
            setValidationResult(res);
        } catch (err: any) {
            setError(formatErrorMessage(err) || "Invalid license token or signature.");
            setValidationResult(null);
        } finally {
            setValidating(false);
        }
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const text = reader.result as string;
            setTokenInput(text.trim());
            setError(null);
        };
        reader.readAsText(file);
    };

    const isLicensed = Boolean(licenseStatus?.is_licensed);

    return (
        <div className="space-y-6">
            {/* Permission Banner */}
            {!canActivate ? (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-3">
                    <span className="text-xl">🔒</span>
                    <div>
                        <span className="font-bold">Read-Only License View:</span> You have permission to view licensing status and hardware signatures. Activating or updating license keys requires the <strong className="font-mono text-amber-900">INSTITUTION_LICENSE_ACTIVATE</strong> permission or Administrator role.
                    </div>
                </div>
            ) : (
                <div className="p-4 rounded-xl bg-indigo-50/80 border border-indigo-200 text-indigo-900 text-xs flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <span className="text-lg">🛡️</span>
                        <div>
                            <span className="font-bold">License Management & Activation Authorized:</span> You have permissions to input and bind cryptographic node licenses for <strong className="text-indigo-950">{institution.name}</strong>.
                        </div>
                    </div>
                    <span className="text-[10px] font-mono uppercase bg-indigo-100 px-2 py-0.5 rounded text-indigo-800 font-bold shrink-0">
                        INSTITUTION_LICENSE_ACTIVATE
                    </span>
                </div>
            )}

            {/* Top Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Real-time Status Card */}
                <Card className="p-5 space-y-4">
                    <div className="flex items-center justify-between border-b pb-3">
                        <div className="flex items-center gap-2">
                            <span className="text-lg">🏛️</span>
                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                                License Status & Health
                            </h4>
                        </div>
                        <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                            isLicensed
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                : "bg-rose-100 text-rose-800 border border-rose-300 animate-pulse"
                        }`}>
                            {isLicensed ? `${licenseStatus?.tier || "ACTIVE"} LICENSED` : "UNLICENSED / INACTIVE"}
                        </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                            <span className="text-slate-500 block text-[11px]">License Tier</span>
                            <span className="font-bold text-slate-800 text-sm mt-0.5 block">{licenseStatus?.tier || "—"}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                            <span className="text-slate-500 block text-[11px]">Environment</span>
                            <span className="font-bold text-slate-800 text-sm mt-0.5 block">{licenseStatus?.environment || "PRODUCTION"}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                            <span className="text-slate-500 block text-[11px]">Valid Until</span>
                            <span className="font-semibold text-slate-800 text-xs mt-0.5 block">
                                {licenseStatus?.is_perpetual ? "Perpetual License" : licenseStatus?.valid_until ? new Date(licenseStatus.valid_until).toLocaleDateString() : "—"}
                            </span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                            <span className="text-slate-500 block text-[11px]">Days Remaining</span>
                            <span className="font-bold text-indigo-600 text-sm mt-0.5 block">
                                {licenseStatus?.is_perpetual ? "∞ Unlimited" : licenseStatus?.days_remaining != null ? `${licenseStatus.days_remaining} Days` : "0 Days"}
                            </span>
                        </div>
                    </div>

                    {licenseStatus?.license_key && (
                        <div className="p-2.5 bg-slate-900 text-slate-100 rounded-xl font-mono text-[11px] flex items-center justify-between">
                            <span className="truncate">Key: {licenseStatus.license_key}</span>
                            <span className="text-[10px] text-emerald-400 bg-emerald-950 px-2 py-0.5 rounded border border-emerald-700">ACTIVE</span>
                        </div>
                    )}
                </Card>

                {/* Node Hardware Lock Card */}
                <Card className="p-5 space-y-4">
                    <div className="flex items-center justify-between border-b pb-3">
                        <div className="flex items-center gap-2">
                            <span className="text-lg">🖥️</span>
                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                                Server Hardware Node Lock
                            </h4>
                        </div>
                        <span className="text-[10px] font-mono text-slate-500 uppercase bg-slate-100 px-2 py-0.5 rounded">
                            SHA-256 Signature
                        </span>
                    </div>

                    <div className="space-y-2">
                        <p className="text-xs text-slate-600">
                            On-premise core banking licenses are cryptographically bound to this physical server / node fingerprint:
                        </p>
                        <div className="p-3 bg-slate-950 text-emerald-400 font-mono text-xs rounded-xl border border-slate-800 flex items-center justify-between gap-3 shadow-inner">
                            <span className="truncate select-all">{currentNode}</span>
                            <button
                                type="button"
                                onClick={handleCopyFingerprint}
                                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-[11px] font-sans font-bold shrink-0 transition"
                            >
                                {copiedNode ? "✓ Copied" : "📋 Copy"}
                            </button>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
                            <span className="text-emerald-600 font-bold">✓ Node Bound:</span>
                            <span>Copy and send this hardware signature to DOEZ Authority to request a signed license token.</span>
                        </div>
                    </div>
                </Card>
            </div>

            {/* Quota Usage Metering */}
            {licenseStatus?.quota_usage && (
                <Card className="p-5 space-y-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                        Operational Capacity & Resource Limits
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1.5">
                            <div className="flex items-center justify-between text-slate-500 text-[11px]">
                                <span>Branches</span>
                                <span className="font-bold text-slate-800">
                                    {licenseStatus.quota_usage.branches_count} / {licenseStatus.quota_usage.branches_unlimited ? "∞" : licenseStatus.quota_usage.max_branches ?? "∞"}
                                </span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-indigo-600 rounded-full"
                                    style={{
                                        width: licenseStatus.quota_usage.branches_unlimited
                                            ? "20%"
                                            : `${Math.min(100, (licenseStatus.quota_usage.branches_count / (licenseStatus.quota_usage.max_branches || 1)) * 100)}%`
                                    }}
                                />
                            </div>
                        </div>

                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1.5">
                            <div className="flex items-center justify-between text-slate-500 text-[11px]">
                                <span>Staff Accounts</span>
                                <span className="font-bold text-slate-800">
                                    {licenseStatus.quota_usage.users_count} / {licenseStatus.quota_usage.users_unlimited ? "∞" : licenseStatus.quota_usage.max_users ?? "∞"}
                                </span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-emerald-600 rounded-full"
                                    style={{
                                        width: licenseStatus.quota_usage.users_unlimited
                                            ? "20%"
                                            : `${Math.min(100, (licenseStatus.quota_usage.users_count / (licenseStatus.quota_usage.max_users || 1)) * 100)}%`
                                    }}
                                />
                            </div>
                        </div>

                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1.5">
                            <div className="flex items-center justify-between text-slate-500 text-[11px]">
                                <span>Deposit / GL Accounts</span>
                                <span className="font-bold text-slate-800">
                                    {licenseStatus.quota_usage.accounts_count} / {licenseStatus.quota_usage.accounts_unlimited ? "∞" : licenseStatus.quota_usage.max_accounts ?? "∞"}
                                </span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-blue-600 rounded-full"
                                    style={{
                                        width: licenseStatus.quota_usage.accounts_unlimited
                                            ? "15%"
                                            : `${Math.min(100, (licenseStatus.quota_usage.accounts_count / (licenseStatus.quota_usage.max_accounts || 1)) * 100)}%`
                                    }}
                                />
                            </div>
                        </div>

                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1.5">
                            <div className="flex items-center justify-between text-slate-500 text-[11px]">
                                <span>Registered Clients</span>
                                <span className="font-bold text-slate-800">
                                    {licenseStatus.quota_usage.clients_count} / {licenseStatus.quota_usage.clients_unlimited ? "∞" : licenseStatus.quota_usage.max_clients ?? "∞"}
                                </span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-purple-600 rounded-full"
                                    style={{
                                        width: licenseStatus.quota_usage.clients_unlimited
                                            ? "15%"
                                            : `${Math.min(100, (licenseStatus.quota_usage.clients_count / (licenseStatus.quota_usage.max_clients || 1)) * 100)}%`
                                    }}
                                />
                            </div>
                        </div>
                    </div>
                </Card>
            )}

            {/* Activation & Key Input Card */}
            <Card className="p-6 space-y-5 border-2 border-indigo-100 bg-gradient-to-b from-white to-slate-50/50">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
                    <div>
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                            <span>🔑</span>
                            <span>Input & Activate License Key</span>
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Paste or upload the cryptographically signed license package provided by DOEZ CBS Authority for {institution.name}.
                        </p>
                    </div>

                    <div className="flex items-center gap-2">
                        <label className="cursor-pointer px-3 py-1.5 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-semibold rounded-xl shadow-sm transition flex items-center gap-1.5">
                            <span>📁 Upload .lic File</span>
                            <input type="file" accept=".lic,.key,.txt" onChange={handleFileUpload} className="hidden" />
                        </label>
                    </div>
                </div>

                {/* Notifications */}
                {successMessage && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                        <span>{successMessage}</span>
                    </div>
                )}

                {error && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                        <span>⚠️</span>
                        <span>{error}</span>
                    </div>
                )}

                {/* Token Textarea */}
                <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-700">
                        License Cryptographic Token String *
                    </label>
                    <textarea
                        rows={5}
                        value={tokenInput}
                        onChange={(e) => setTokenInput(e.target.value)}
                        placeholder="Paste cryptographic license token here (e.g. eyJhbGciOiJSU0EyNTYiLCJ0eXAiOiJKV1QifQ...)"
                        className="w-full p-3 font-mono text-xs bg-white border border-slate-300 rounded-xl focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 shadow-inner"
                    />
                </div>

                {/* Validation Preview Drawer */}
                {validationResult && (
                    <div className="p-4 rounded-xl bg-slate-900 text-slate-200 text-xs space-y-2 border border-slate-800 shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                            <span className="font-bold text-emerald-400 flex items-center gap-1.5">
                                <span>✓</span> Valid Cryptographic Signature Verified
                            </span>
                            <span className="text-[10px] font-mono text-slate-400">
                                {validationResult.payload?.tier} TIER
                            </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                            <div>Issued To: <strong className="text-white">{validationResult.payload?.issued_to}</strong></div>
                            <div>Valid Until: <strong className="text-white">{validationResult.payload?.valid_until}</strong></div>
                            <div>Node Signature Match: <strong className={validationResult.hw_match ? "text-emerald-400" : "text-rose-400"}>{validationResult.hw_match ? "MATCHED" : "MISMATCH"}</strong></div>
                            <div>Modules Bound: <strong className="text-white">{validationResult.payload?.enabled_modules?.length || 0} modules</strong></div>
                        </div>
                    </div>
                )}

                {/* Submit Actions */}
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-200/80">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={validating || !tokenInput.trim()}
                        onClick={handleValidateToken}
                        className="w-full sm:w-auto text-xs text-slate-700"
                    >
                        {validating ? "Validating Token..." : "🔍 Validate & Inspect Token"}
                    </Button>

                    <Button
                        type="button"
                        disabled={!canActivate || activateMut.isPending || !tokenInput.trim()}
                        onClick={() => activateMut.mutate(tokenInput)}
                        className="w-full sm:w-auto px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-lg shadow-indigo-600/20 disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                        <span>🔐</span>
                        <span>{activateMut.isPending ? "Activating License..." : `Activate License for ${institution.name}`}</span>
                    </Button>
                </div>
            </Card>
        </div>
    );
};