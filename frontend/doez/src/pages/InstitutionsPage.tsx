import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { InstitutionAPI } from "../api/institution";
import { useLanguage } from "../context/LanguageContext";
import { CurrencyAPI } from "../api/currencies";
import { LicensingAPI } from "../api/licensing";
import { formatErrorMessage } from "../api/client";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import { BrandLogo } from "../components/BrandLogo";
import { INSTITUTION_STATUS_OPTIONS } from "../constants/cbsLookups";
import type { Institution } from "../api/types";

interface InstitutionFormData {
    name: string;
    code: string;
    license_number: string;
    currency_code: string;
    status_code: string;
    address: string;
    logo: string;
    subscribed_modules: string[];
}

const emptyForm: InstitutionFormData = {
    name: "",
    code: "",
    license_number: "",
    currency_code: "RWF",
    status_code: "ACTIVE",
    address: "",
    logo: "",
    subscribed_modules: [
        "TELLER", "CLIENTS", "ACCOUNTS", "DEPOSITS", "LOANS", "GL", "EOD", "REPORTS",
        "CURRENCIES", "USERS", "PERMISSIONS", "BRANCHES", "LOOKUPS", "PROVISIONING",
        "PAYMENTS", "RECONCILIATION", "DOCUMENTS", "NOTIFICATIONS", "FACE_AUTH"
    ],
};

export const InstitutionsPage: React.FC = () => {
    const { t } = useLanguage();
    const qc = useQueryClient();
    const [openModal, setOpenModal] = useState(false);
    const [form, setForm] = useState<InstitutionFormData>(emptyForm);
    const [error, setError] = useState<string | null>(null);

    // Fetch primary current institution
    const {
        data: primaryInst = null,
        isLoading,
        isError,
        error: queryError,
        refetch,
    } = useQuery({
        queryKey: ["current-institution-profile"],
        queryFn: async () => {
            try {
                return await InstitutionAPI.getCurrent();
            } catch {
                const list = await InstitutionAPI.list();
                return list && list.length > 0 ? list[0] : null;
            }
        },
    });

    // Fetch license status
    const { data: licenseStatus } = useQuery({
        queryKey: ["license-status", primaryInst?.id],
        queryFn: () => (primaryInst?.id ? LicensingAPI.getStatus(primaryInst.id) : Promise.resolve(null)),
        enabled: !!primaryInst?.id,
    });

    // Fetch branches count
    const { data: branches = [] } = useQuery({
        queryKey: ["branches"],
        queryFn: () => InstitutionAPI.listBranches(),
    });

    // Fetch available system modules
    const { data: availableModules = [] } = useQuery({
        queryKey: ["system-modules"],
        queryFn: () => InstitutionAPI.listModules(),
    });

    // Fetch available currencies for currency dropdown
    const { data: currencies = [] } = useQuery({
        queryKey: ["currencies"],
        queryFn: () => CurrencyAPI.list(),
    });

    // Update mutation
    const updateMut = useMutation({
        mutationFn: async (data: Partial<Institution>) => {
            try {
                return await InstitutionAPI.updateCurrent(data);
            } catch {
                if (primaryInst?.id) {
                    return await InstitutionAPI.update(primaryInst.id, data);
                }
                return await InstitutionAPI.create(data);
            }
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["current-institution-profile"] });
            qc.invalidateQueries({ queryKey: ["institutions"] });
            qc.invalidateQueries({ queryKey: ["current-institution-branding"] });
            setOpenModal(false);
            setError(null);
        },
        onError: (e: any) => setError(formatErrorMessage(e)),
    });

    const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
            setError(t("Logo image file must be under 5MB."));
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            setForm((prev) => ({ ...prev, logo: reader.result as string }));
        };
        reader.readAsDataURL(file);
    };

    const handleToggleModule = (moduleCode: string) => {
        setForm((prev) => {
            const current = prev.subscribed_modules || [];
            if (current.includes(moduleCode)) {
                return { ...prev, subscribed_modules: current.filter((c) => c !== moduleCode) };
            } else {
                return { ...prev, subscribed_modules: [...current, moduleCode] };
            }
        });
    };

    const handleSelectPreset = (preset: "ALL" | "CORE" | "MICROFINANCE" | "CLEAR") => {
        if (preset === "ALL") {
            const allCodes = availableModules.length > 0
                ? availableModules.map((m) => m.code)
                : emptyForm.subscribed_modules;
            setForm((prev) => ({ ...prev, subscribed_modules: allCodes }));
        } else if (preset === "CORE") {
            setForm((prev) => ({
                ...prev,
                subscribed_modules: [
                    "TELLER", "CLIENTS", "ACCOUNTS", "DEPOSITS", "PAYMENTS",
                    "GL", "EOD", "REPORTS", "RECONCILIATION", "USERS",
                    "BRANCHES", "LOOKUPS", "DOCUMENTS", "NOTIFICATIONS"
                ],
            }));
        } else if (preset === "MICROFINANCE") {
            setForm((prev) => ({
                ...prev,
                subscribed_modules: [
                    "CLIENTS", "ACCOUNTS", "LOANS", "PROVISIONING",
                    "GL", "REPORTS", "USERS", "PERMISSIONS", "DOCUMENTS", "NOTIFICATIONS"
                ],
            }));
        } else if (preset === "CLEAR") {
            setForm((prev) => ({ ...prev, subscribed_modules: [] }));
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        if (!form.name.trim()) {
            setError(t("Institution Name is required."));
            return;
        }

        const payload: Partial<Institution> = {
            name: form.name.trim(),
            code: form.code.trim().toUpperCase() || undefined,
            license_number: form.license_number.trim() || undefined,
            currency_code: form.currency_code.trim().toUpperCase() || "RWF",
            status_code: form.status_code.toUpperCase(),
            address: form.address.trim() || undefined,
            logo: form.logo || undefined,
            subscribed_modules: form.subscribed_modules,
        };

        updateMut.mutate(payload);
    };

    const handleOpenEdit = () => {
        const allCodes = availableModules.length > 0
            ? availableModules.map((m) => m.code)
            : emptyForm.subscribed_modules;

        if (primaryInst) {
            const existingModules = primaryInst.subscribed_modules && primaryInst.subscribed_modules.length > 0
                ? primaryInst.subscribed_modules
                : allCodes;

            setForm({
                name: primaryInst.name,
                code: primaryInst.code || "",
                license_number: primaryInst.license_number || "",
                currency_code: primaryInst.currency_code || "RWF",
                status_code: primaryInst.status_code || "ACTIVE",
                address: primaryInst.address || "",
                logo: primaryInst.logo || "",
                subscribed_modules: existingModules,
            });
        } else {
            setForm({
                ...emptyForm,
                currency_code: currencies[0]?.code || "RWF",
                subscribed_modules: allCodes,
            });
        }
        setError(null);
        setOpenModal(true);
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center p-24">
                <Spinner />
            </div>
        );
    }

    if (isError) {
        return (
            <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
                <Card className="p-8 text-center space-y-3">
                    <p className="text-red-600 font-semibold">{t("Failed to load institution profile")}</p>
                    <p className="text-xs text-muted">{formatErrorMessage(queryError)}</p>
                    <Button onClick={() => refetch()} variant="ghost" size="sm">
                        {t("Retry")}
                    </Button>
                </Card>
            </div>
        );
    }

    if (!primaryInst) {
        return (
            <Card className="p-12 text-center max-w-lg mx-auto my-12 space-y-4">
                <div>
                    <h2 className="text-lg font-bold text-ink">{t("No Institution Profile Configured")}</h2>
                    <p className="text-xs text-muted mt-1">
                        {t("Initialize your single financial institution profile to configure branding, operating currency, and modules.")}
                    </p>
                </div>
                <Button onClick={handleOpenEdit} className="w-full">
                    {t("Setup Primary Institution Profile")}
                </Button>
            </Card>
        );
    }

    const isLicensed = primaryInst.is_licensed || (licenseStatus && licenseStatus.is_licensed);
    const activeModuleCount = primaryInst.subscribed_modules ? primaryInst.subscribed_modules.length : 0;

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header & Hero */}
            <div className="bg-paper-2 rounded-2xl border border-rule/90 p-6 shadow-xs">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="flex items-center gap-5">
                        <div className="w-20 h-20 rounded-2xl bg-slate-900/90 border border-slate-700/80 flex items-center justify-center overflow-hidden flex-shrink-0 shadow-md p-1.5">
                            {primaryInst.logo ? (
                                <BrandLogo
                                    src={primaryInst.logo}
                                    alt={primaryInst.name}
                                    className="w-full h-full object-contain"
                                />
                            ) : (
                                <span className="font-display text-lg font-bold text-white">
                                    {(primaryInst.code || primaryInst.name || "CB").slice(0, 2).toUpperCase()}
                                </span>
                            )}
                        </div>
                        <div>
                            <div className="flex items-center gap-3">
                                <h1 className="text-lg xl:text-xl font-bold tabular-nums break-words text-ink tracking-tight">
                                    {primaryInst.name}
                                </h1>
                                <Badge color={isLicensed ? "green" : "red"}>
                                    {isLicensed ? t("Licensed & Active") : t("Unlicensed")}
                                </Badge>
                                <Badge color="indigo">
                                    {primaryInst.code || "PRIMARY"}
                                </Badge>
                            </div>
                            <p className="text-xs text-muted mt-1 flex items-center gap-2">
                                <span> {primaryInst.address || t("Headquarters / Central Campus")}</span>
                                <span>•</span>
                                <span> {t("Base Currency:")} <strong>{primaryInst.currency_code || "RWF"}</strong></span>
                                {primaryInst.license_number && (
                                    <>
                                        <span>•</span>
                                        <span>{t("BNR License:")} <strong>{primaryInst.license_number}</strong></span>
                                    </>
                                )}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <Link
                            to="/licensing"
                            className="px-3.5 py-2 text-xs font-bold rounded-lg bg-indigo-50 text-accent border border-indigo-200 hover:bg-indigo-100 transition flex items-center gap-1.5 shadow-xs"
                        >
 {t("Licensing Hub")}
                        </Link>
                        <Button onClick={handleOpenEdit} className="shadow-sm">
 {t("Edit Profile & Branding")}
                        </Button>
                    </div>
                </div>
            </div>

            {/* Quick Metrics */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Card className="p-4 bg-chrome border-indigo-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold  text-indigo-900/70">
                            {t("Operating Currency")}
                        </p>
                    </div>
                    <p className="text-lg xl:text-xl font-bold tabular-nums break-words text-ink mt-2">{primaryInst.currency_code || "RWF"}</p>
                    <p className="text-xs text-muted mt-0.5">{t("Base ledger denomination")}</p>
                </Card>

                <Card className="p-4 bg-chrome border-emerald-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold  text-emerald-900/70">
                            {t("License Status")}
                        </p>
                    </div>
                    <p className="text-2xl font-bold text-emerald-700 mt-2">{isLicensed ? "ACTIVE" : "UNLICENSED"}</p>
                    <p className="text-xs text-muted mt-0.5">
                        {licenseStatus?.is_licensed ? t("Hardware Verified") : t("Verification required")}
                    </p>
                </Card>

                <Card className="p-4 bg-chrome border-blue-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold  text-blue-900/70">
                            {t("Active Modules")}
                        </p>
                    </div>
                    <p className="text-2xl font-bold text-blue-700 mt-2">{activeModuleCount}</p>
                    <p className="text-xs text-muted mt-0.5">{t("Core & peripheral services")}</p>
                </Card>

                <Card className="p-4 bg-chrome border-purple-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold  text-purple-900/70">
                            {t("Registered Outlets")}
                        </p>
                    </div>
                    <p className="text-2xl font-bold text-purple-700 mt-2">{branches.length}</p>
                    <p className="text-xs text-muted mt-0.5">{t("Head office & branch network")}</p>
                </Card>
            </div>

            {/* Subscribed System Modules Section */}
            <Card className="p-6">
                <div className="flex items-center justify-between pb-4 border-b border-rule">
                    <div>
                        <h3 className="text-base font-bold text-ink flex items-center gap-2">
 {t("Subscribed CBS System Modules")}
                        </h3>
                        <p className="text-xs text-muted mt-0.5">
                            {t("Core banking capabilities and peripheral service modules activated for this deployment.")}
                        </p>
                    </div>
                    <Button onClick={handleOpenEdit} variant="ghost" size="sm">
                        {t("Configure Modules")}
                    </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 mt-5">
                    {availableModules
                        .filter((mod) => (primaryInst.subscribed_modules ? primaryInst.subscribed_modules.includes(mod.code) : true))
                        .map((mod) => (
                            <div
                                key={mod.code}
                                className="p-4 rounded-xl border bg-paper-2 border-rule/90 shadow-xs hover:border-indigo-300 transition-colors"
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-2.5">
                                        <span className="text-2xl">{mod.icon}</span>
                                        <div>
                                            <h4 className="text-xs font-bold text-ink">{mod.name}</h4>
                                            <span className="text-[10px] font-mono font-semibold text-muted">
                                                {mod.code}
                                            </span>
                                        </div>
                                    </div>
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        Active
                                    </span>
                                </div>
                                <p className="text-[11px] text-muted mt-2.5 line-clamp-2">
                                    {mod.description}
                                </p>
                            </div>
                        ))}
                    {availableModules.filter((mod) => (primaryInst.subscribed_modules ? primaryInst.subscribed_modules.includes(mod.code) : true)).length === 0 && (
                        <div className="col-span-full p-8 text-center text-muted text-xs bg-paper-3 rounded-xl border border-dashed border-rule">
                            {t('No active modules subscribed. Click "Configure Modules" to enable banking modules.')}
                        </div>
                    )}
                </div>
            </Card>

            {/* Modal: Edit Institution Profile & Branding */}
            <Modal
                open={openModal}
                title={t("Edit Institution Profile & System Settings")}
                onClose={() => setOpenModal(false)}
            >
                <form onSubmit={handleSubmit} className="space-y-4">
                    {error && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {error}
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label={t("Institution Legal Name *")}>
                            <Input
                                value={form.name}
                                onChange={(e) => setForm({ ...form, name: e.target.value })}
                                placeholder={t("e.g. Doez Microfinance Bank")}
                                required
                            />
                        </Field>

                        <Field label={t("Short Code / Tenant Code *")}>
                            <Input
                                value={form.code}
                                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                                placeholder={t("e.g. DOEZ-HQ")}
                                maxLength={12}
                                required
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label={t("Regulatory License / Registration #")}>
                            <Input
                                value={form.license_number}
                                onChange={(e) => setForm({ ...form, license_number: e.target.value })}
                                placeholder={t("e.g. BNR/MFI/2026/044")}
                            />
                        </Field>

                        <Field label={t("Base Operating Currency *")}>
                            <Select
                                value={form.currency_code}
                                onChange={(e) => setForm({ ...form, currency_code: e.target.value })}
                            >
                                {currencies.map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {c.code}, {c.name} ({c.symbol})
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label={t("Physical Address / Headquarters Location")}>
                        <Input
                            value={form.address}
                            onChange={(e) => setForm({ ...form, address: e.target.value })}
                            placeholder={t("e.g. KN 3 Ave, Kigali City Tower, Kigali, Rwanda")}
                        />
                    </Field>

                    {/* Logo upload */}
                    <div className="space-y-2">
                        <label className="text-xs font-semibold text-ink-2">{t("Official Brand Logo")}</label>
                        <div className="flex items-center gap-4">
                            <div className="w-14 h-14 rounded-xl bg-slate-900/90 border border-slate-700/80 flex items-center justify-center overflow-hidden flex-shrink-0 p-1">
                                {form.logo ? (
                                    <BrandLogo src={form.logo} alt={t("Logo")} className="w-full h-full object-contain" />
                                ) : (
                                    <span className="text-xs font-semibold text-white">{t("Logo")}</span>
                                )}
                            </div>
                            <input
                                type="file"
                                accept="image/*"
                                onChange={handleLogoUpload}
                                className="text-xs text-ink-2 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-accent hover:file:bg-indigo-100 cursor-pointer"
                            />
                        </div>
                    </div>

                    {/* Module Selection */}
                    <div className="space-y-2 pt-2 border-t border-rule">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-ink">{t("Subscribed System Modules")}</label>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => handleSelectPreset("ALL")}
                                    className="text-[10px] font-bold text-accent hover:underline"
                                >
                                    {t("Select All")}
                                </button>
                                <span className="text-slate-300">•</span>
                                <button
                                    type="button"
                                    onClick={() => handleSelectPreset("MICROFINANCE")}
                                    className="text-[10px] font-bold text-accent hover:underline"
                                >
                                    {t("Microfinance Preset")}
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto p-2 border border-rule rounded-lg bg-paper-3/50">
                            {availableModules.map((m) => {
                                const checked = form.subscribed_modules.includes(m.code);
                                return (
                                    <label
                                        key={m.code}
                                        className={`flex items-center gap-2 p-1.5 rounded text-xs cursor-pointer select-none transition ${
                                            checked ? "bg-indigo-50 text-indigo-900 font-semibold" : "text-ink-2 hover:bg-paper-3"
                                        }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => handleToggleModule(m.code)}
                                            className="rounded text-accent focus:ring-accent h-3.5 w-3.5"
                                        />
                                        <span>{m.icon}</span>
                                        <span className="truncate">{m.name}</span>
                                    </label>
                                );
                            })}
                        </div>
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-4 border-t border-rule">
                        <Button type="button" variant="ghost" onClick={() => setOpenModal(false)}>
                            {t("Cancel")}
                        </Button>
                        <Button type="submit" disabled={updateMut.isPending}>
                            {updateMut.isPending ? t("Saving...") : t("Save Profile & Settings")}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};