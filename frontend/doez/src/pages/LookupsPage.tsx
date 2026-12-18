import React, { useState, useMemo } from "react";
import { useLanguage } from "../context/LanguageContext";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { InstitutionAPI } from "../api/institution";
import { SystemAPI, type SystemActivityOperation } from "../api/system";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import type { LookupValue } from "../api/types";

const POPULAR_DOMAINS = [
    "ACCOUNT_STATUS", "ACCOUNT_TYPE", "ACCOUNT_OWNERSHIP", "ACCOUNT_HOLDER_ROLE",
    "CLIENT_TYPE", "CLIENT_STATUS", "KYC_STATUS", "ID_TYPE", "SALUTATION", "MARITAL_STATUS", "GENDER",
    "ECONOMIC_SECTOR", "OCCUPATION", "LEGAL_STATUS", "INCOME_FREQUENCY",
    "BRANCH_CATEGORY", "BRANCH_STATUS", "PROVINCE_LIST", "DISTRICT_CODE", "DISTRICT_LIST",
    "TRANSACTION_TYPE", "TRANSACTION_CHANNEL", "TRANSACTION_CODE", "PAYMENT_METHOD",
    "CURRENCY", "COLLATERAL_TYPE", "LOAN_COLLATERAL_TYPE", "LOAN_RESCHEDULE_TYPE",
    "INSTITUTION_STATUS", "EMPLOYEE_STATUS", "STAFF_STATUS", "ROLE_CODE", "FRAUD_TYPE", "FRL_LINES"
];

const MODULE_OPTIONS = [
    "ALL", "TRANSACTIONS", "TELLER", "LOANS", "SAVINGS", "PAYMENTS", "EOD", "PROVISIONING", "COMPLIANCE", "SYSTEM"
];

export const LookupsPage: React.FC = () => {
    const { t } = useLanguage();
    const qc = useQueryClient();
    const [activeTab, setActiveTab] = useState<"lookups" | "system_activities">("lookups");

    // Master Lookups State
    const [domain, setDomain] = useState<string>("");
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [open, setOpen] = useState(false);
    const [syncResult, setSyncResult] = useState<string | null>(null);
    const [form, setForm] = useState<Partial<LookupValue>>({ domain: "ACCOUNT_STATUS", code: "", name: "", sort_order: 0, is_active: true });
    const [error, setError] = useState<string | null>(null);

    // System Activity Operations State
    const [activityModuleFilter, setActivityModuleFilter] = useState<string>("ALL");
    const [activitySearchQuery, setActivitySearchQuery] = useState<string>("");
    const [selectedActivityForEdit, setSelectedActivityForEdit] = useState<SystemActivityOperation | null>(null);
    const [openActivityEditModal, setOpenActivityEditModal] = useState<boolean>(false);
    const [activityEditForm, setActivityEditForm] = useState<Partial<SystemActivityOperation>>({});

    // Queries
    const { data: allLookups = [], isLoading } = useQuery({
        queryKey: ["lookups", domain],
        queryFn: () => InstitutionAPI.listLookups(domain || undefined),
    });

    const { data: activityOps = [], isLoading: loadingOps } = useQuery({
        queryKey: ["system-activity-operations"],
        queryFn: () => SystemAPI.listActivityOperations(),
    });

    // Mutations
    const mut = useMutation({
        mutationFn: InstitutionAPI.createLookup,
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["lookups"] });
            setOpen(false);
            setForm({ domain: form.domain, code: "", name: "", sort_order: 0, is_active: true });
            setError(null);
        },
        onError: (e: any) => setError(e.message),
    });

    const syncCsvMut = useMutation({
        mutationFn: InstitutionAPI.seedCSVLookups,
        onSuccess: (res) => {
            qc.invalidateQueries({ queryKey: ["lookups"] });
            setSyncResult(`Successfully synced ${res.files_processed} CSV files (${res.lookups_inserted} inserted, ${res.lookups_updated} updated, ${res.currencies_seeded} currencies).`);
            setTimeout(() => setSyncResult(null), 6000);
        },
        onError: (e: any) => {
            setError(e.message || t("Failed to synchronize CSV lookups"));
            setTimeout(() => setError(null), 6000);
        },
    });

    const seedActivityOpsMut = useMutation({
        mutationFn: () => SystemAPI.seedActivityOperations(),
        onSuccess: (data) => {
            qc.invalidateQueries({ queryKey: ["system-activity-operations"] });
            setSyncResult(`Successfully seeded ${data.length} standard system activity operations.`);
            setTimeout(() => setSyncResult(null), 6000);
        },
        onError: (e: any) => {
            setError(e.response?.data?.detail || e.message || t("Failed to seed default activity operations"));
            setTimeout(() => setError(null), 6000);
        },
    });

    const updateActivityOpMut = useMutation({
        mutationFn: ({ id, data }: { id: string; data: Partial<SystemActivityOperation> }) =>
            SystemAPI.updateActivityOperation(id, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["system-activity-operations"] });
            setOpenActivityEditModal(false);
            setSelectedActivityForEdit(null);
        },
        onError: (e: any) => {
            setError(e.response?.data?.detail || e.message || t("Failed to update system activity operation"));
            setTimeout(() => setError(null), 6000);
        },
    });

    // Unique domains from active query dataset
    const availableDomains = useMemo(() => {
        const set = new Set<string>(POPULAR_DOMAINS);
        allLookups.forEach((l) => {
            if (l.domain) set.add(l.domain);
        });
        return Array.from(set).sort();
    }, [allLookups]);

    const filteredLookups = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return allLookups;
        return allLookups.filter((l) =>
            l.code?.toLowerCase().includes(q) ||
            l.name?.toLowerCase().includes(q) ||
            l.domain?.toLowerCase().includes(q) ||
            l.description?.toLowerCase().includes(q)
        );
    }, [allLookups, searchQuery]);

    const filteredActivityOps = useMemo(() => {
        let list = activityOps;
        if (activityModuleFilter !== "ALL") {
            list = list.filter((op) => op.module === activityModuleFilter);
        }
        const q = activitySearchQuery.trim().toLowerCase();
        if (q) {
            list = list.filter(
                (op) =>
                    op.activity_code?.toLowerCase().includes(q) ||
                    op.activity_name?.toLowerCase().includes(q) ||
                    op.operation_type_code?.toLowerCase().includes(q) ||
                    op.operation_type_name?.toLowerCase().includes(q) ||
                    op.description?.toLowerCase().includes(q)
            );
        }
        return list;
    }, [activityOps, activityModuleFilter, activitySearchQuery]);

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold tracking-tight text-ink">{t("System Configuration & Lookups")}</h2>
                    <p className="text-sm text-muted">{t("Configure core banking operations, reference codes, and master parameter tables")}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {activeTab === "lookups" ? (
                        <>
                            <Button
                                variant="ghost"
                                onClick={() => syncCsvMut.mutate()}
                                disabled={syncCsvMut.isPending}
                                className="border border-rule bg-paper-2 hover:bg-paper-3 text-ink-2 shadow-xs text-xs font-semibold"
                            >
                                {syncCsvMut.isPending ? "Syncing CSVs..." : " Sync All from CSV"}
                            </Button>
                            <Button onClick={() => setOpen(true)} className="text-xs font-semibold">
                                {t("+ New Value")}
                            </Button>
                        </>
                    ) : (
                        <Button
                            variant="ghost"
                            onClick={() => seedActivityOpsMut.mutate()}
                            disabled={seedActivityOpsMut.isPending}
                            className="border border-rule bg-paper-2 hover:bg-paper-3 text-accent shadow-xs text-xs font-semibold"
                        >
                            {seedActivityOpsMut.isPending ? "Seeding..." : "Seed Default Core Operations"}
                        </Button>
                    )}
                </div>
            </div>

            {/* Tab Navigation */}
            <div className="flex border-b border-rule gap-6 text-sm font-semibold">
                <button
                    type="button"
                    onClick={() => setActiveTab("lookups")}
                    className={`pb-2.5 transition border-b-2 flex items-center gap-2 ${
                        activeTab === "lookups"
                            ? "border-accent text-accent font-bold"
                            : "border-transparent text-muted hover:text-ink"
                    }`}
                >
                    <span> {t("Master Lookups & Reference Codes")}</span>
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-paper-3 text-ink-2">
                        {allLookups.length}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("system_activities")}
                    className={`pb-2.5 transition border-b-2 flex items-center gap-2 ${
                        activeTab === "system_activities"
                            ? "border-accent text-accent font-bold"
                            : "border-transparent text-muted hover:text-ink"
                    }`}
                >
                    <span>{t("System Activity Operations Configuration")}</span>
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-indigo-100 text-accent font-bold">
                        {activityOps.length}
                    </span>
                </button>
            </div>

            {syncResult && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-medium flex items-center justify-between shadow-xs">
                    <span>{syncResult}</span>
                    <button type="button" onClick={() => setSyncResult(null)} className="text-emerald-600 hover:text-emerald-900 font-medium cursor-pointer">Dismiss</button>
                </div>
            )}

            {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-medium flex items-center justify-between shadow-xs">
                    <span>{error}</span>
                    <button type="button" onClick={() => setError(null)} className="text-rose-600 hover:text-rose-900 font-medium cursor-pointer">{t("Dismiss")}</button>
                </div>
            )}

            {/* TAB 1: Master Lookups */}
            {activeTab === "lookups" && (
                <>
                    {/* Filter Toolbar */}
                    <div className="flex flex-col sm:flex-row gap-3">
                        <div className="w-full sm:w-72">
                            <Select value={domain} onChange={(e) => setDomain(e.target.value)}>
                                <option value="">{t("All Domains (")} {availableDomains.length})</option>
                                {availableDomains.map((d) => (
                                    <option key={d} value={d}>{d}</option>
                                ))}
                            </Select>
                        </div>
                        <div className="flex-1">
                            <Input
                                placeholder={t("Search code, name, description...")}
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                        </div>
                    </div>

                    <Card className="overflow-hidden border border-rule/90 shadow-sm">
                        {isLoading ? (
                            <div className="p-12 flex justify-center"><Spinner /></div>
                        ) : !filteredLookups.length ? (
                            <Empty title={t("No lookup values found")} description={t("Try selecting another domain or click 'Sync All from CSV'.")} />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="text-left text-xs  font-semibold text-muted bg-paper-3 border-b border-rule">
                                        <tr>
                                            <th className="px-4 py-3">{t("Domain")}</th>
                                            <th className="px-4 py-3">{t("Code")}</th>
                                            <th className="px-4 py-3">{t("Name")}</th>
                                            <th className="px-4 py-3">{t("Description")}</th>
                                            <th className="px-4 py-3 text-center">{t("Order")}</th>
                                            <th className="px-4 py-3 text-center">{t("Active")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule">
                                        {filteredLookups.map((l) => (
                                            <tr key={l.id || `${l.domain}-${l.code}`} className="hover:bg-paper-3/70 transition">
                                                <td className="px-4 py-2.5 font-mono text-xs font-bold text-accent bg-indigo-50/30 w-48">
                                                    {l.domain}
                                                </td>
                                                <td className="px-4 py-2.5 font-mono font-bold text-ink w-28">
                                                    {l.code}
                                                </td>
                                                <td className="px-4 py-2.5 font-medium text-ink">
                                                    {l.name}
                                                </td>
                                                <td className="px-4 py-2.5 text-xs text-muted max-w-xs truncate">
                                                    {l.description || "—"}
                                                </td>
                                                <td className="px-4 py-2.5 text-center text-xs font-mono text-muted">
                                                    {l.sort_order}
                                                </td>
                                                <td className="px-4 py-2.5 text-center">
                                                    <Badge color={l.is_active ? "green" : "gray"}>
                                                        {l.is_active ? "ACTIVE" : "INACTIVE"}
                                                    </Badge>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </>
            )}

            {/* TAB 2: System Activity Operations */}
            {activeTab === "system_activities" && (
                <>
                    {/* Activity Filter Toolbar */}
                    <div className="flex flex-col sm:flex-row gap-3">
                        <div className="w-full sm:w-64">
                            <Select value={activityModuleFilter} onChange={(e) => setActivityModuleFilter(e.target.value)}>
                                {MODULE_OPTIONS.map((m) => (
                                    <option key={m} value={m}>{m === "ALL" ? "All Modules" : `Module: ${m}`}</option>
                                ))}
                            </Select>
                        </div>
                        <div className="flex-1">
                            <Input
                                placeholder={t("Search activity code, name, operation type, description...")}
                                value={activitySearchQuery}
                                onChange={(e) => setActivitySearchQuery(e.target.value)}
                            />
                        </div>
                    </div>

                    <Card className="overflow-hidden border border-rule/90 shadow-sm">
                        {loadingOps ? (
                            <div className="p-12 flex justify-center"><Spinner /></div>
                        ) : !filteredActivityOps.length ? (
                            <Empty
                                title={t("No system activity operations found")}
                                description="Click 'Seed Default Core Operations' above to initialize standard CBS activities."
                            />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <thead className="text-left  font-semibold text-muted bg-paper-3 border-b border-rule">
                                        <tr>
                                            <th className="px-4 py-3">{t("Activity")}</th>
                                            <th className="px-4 py-3">{t("Module")}</th>
                                            <th className="px-4 py-3">{t("Linked Operation Type")}</th>
                                            <th className="px-4 py-3 text-center">{t("Direction")}</th>
                                            <th className="px-4 py-3">{t("GL Posting Impact")}</th>
                                            <th className="px-4 py-3 text-center">{t("Fee Applicable")}</th>
                                            <th className="px-4 py-3 text-center">{t("Dual Approval")}</th>
                                            <th className="px-4 py-3 text-center">{t("Status")}</th>
                                            <th className="px-4 py-3 text-right">{t("Actions")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule">
                                        {filteredActivityOps.map((op) => (
                                            <tr key={op.id} className="hover:bg-paper-3/70 transition">
                                                <td className="px-4 py-3">
                                                    <span className="font-mono font-bold text-ink block">{op.activity_code}</span>
                                                    <span className="text-[11px] text-muted block">{op.activity_name}</span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-paper-3 text-ink-2 border border-rule font-mono">
                                                        {op.module}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className="font-mono font-semibold text-accent block">{op.operation_type_code}</span>
                                                    <span className="text-[10px] text-muted block">{op.operation_type_name}</span>
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-paper-3 text-ink-2 border border-rule">
                                                        {op.direction_code}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                                        op.gl_impact_type === "DIRECT_POSTING"
                                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                            : op.gl_impact_type === "SUSPENSE_CLEARING"
                                                            ? "bg-amber-50 text-amber-700 border-amber-200"
                                                            : "bg-paper-3 text-ink-2 border-rule"
                                                    }`}>
                                                        {op.gl_impact_type}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    {op.is_fee_applicable ? (
                                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200" title={op.default_fee_code || "Applicable"}>
                                                             {t("Fee Linked")}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted text-[11px]">{t("No Fee")}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    {op.requires_approval ? (
                                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200" title={`Threshold: ${op.approval_threshold_amount || 0}`}>{t("Checker")}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted text-[11px]">{t("Auto")}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    <Badge color={op.is_active ? "green" : "gray"}>
                                                        {op.is_active ? "ACTIVE" : "INACTIVE"}
                                                    </Badge>
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedActivityForEdit(op);
                                                            setActivityEditForm({
                                                                operation_type_code: op.operation_type_code,
                                                                operation_type_name: op.operation_type_name,
                                                                gl_impact_type: op.gl_impact_type,
                                                                is_fee_applicable: op.is_fee_applicable,
                                                                default_fee_code: op.default_fee_code,
                                                                requires_approval: op.requires_approval,
                                                                approval_threshold_amount: op.approval_threshold_amount,
                                                                requires_otp: op.requires_otp,
                                                                is_active: op.is_active,
                                                                description: op.description,
                                                            });
                                                            setOpenActivityEditModal(true);
                                                        }}
                                                        className="px-2.5 py-1 text-xs font-semibold text-accent bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-md transition"
                                                    >{t("Configure")}
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </>
            )}

            {/* Modal: Create Master Lookup */}
            <Modal open={open} title={t("Create Custom Lookup Value")} onClose={() => setOpen(false)}>
                <div className="space-y-3">
                    <Field label={t("Domain")}>
                        <Input value={form.domain ?? ""} onChange={(e) => setForm({ ...form, domain: e.target.value.toUpperCase() })} />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={t("Code")}><Input value={form.code ?? ""} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></Field>
                        <Field label={t("Sort Order")}>
                            <Input type="number" value={form.sort_order ?? 0}
                                onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })} />
                        </Field>
                    </div>
                    <Field label={t("Name")}><Input value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                    <Field label={t("Description")}><Input value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <div className="flex justify-end gap-2 pt-2">
                        <Button variant="ghost" onClick={() => setOpen(false)}>{t("Cancel")}</Button>
                        <Button onClick={() => mut.mutate(form)} disabled={!form.domain || !form.code || !form.name}>{t("Save")}</Button>
                    </div>
                </div>
            </Modal>

            {/* Modal: Configure System Activity Operation */}
            {selectedActivityForEdit && (
                <Modal
                    open={openActivityEditModal}
                    title={`Configure Activity: ${selectedActivityForEdit.activity_code}`}
                    onClose={() => {
                        setOpenActivityEditModal(false);
                        setSelectedActivityForEdit(null);
                    }}
                >
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            if (selectedActivityForEdit) {
                                updateActivityOpMut.mutate({
                                    id: selectedActivityForEdit.id,
                                    data: activityEditForm,
                                });
                            }
                        }}
                        className="space-y-4"
                    >
                        <div className="p-3 bg-paper-3 border border-rule rounded-xl text-xs space-y-1">
                            <span className="font-bold text-ink block">{selectedActivityForEdit.activity_name}</span>
                            <span className="text-muted block">{t("Module:")} <strong className="font-mono text-accent">{selectedActivityForEdit.module}</strong> • {t("Category:")} {selectedActivityForEdit.category_code}</span>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Operation Type Code *")}>
                                <Input
                                    required
                                    value={activityEditForm.operation_type_code || ""}
                                    onChange={(e) => setActivityEditForm({ ...activityEditForm, operation_type_code: e.target.value.toUpperCase() })}
                                />
                            </Field>
                            <Field label={t("Operation Type Name *")}>
                                <Input
                                    required
                                    value={activityEditForm.operation_type_name || ""}
                                    onChange={(e) => setActivityEditForm({ ...activityEditForm, operation_type_name: e.target.value })}
                                />
                            </Field>
                        </div>

                        <Field label={t("GL Impact Classification *")}>
                            <Select
                                value={activityEditForm.gl_impact_type || "DIRECT_POSTING"}
                                onChange={(e) => setActivityEditForm({ ...activityEditForm, gl_impact_type: e.target.value })}
                            >
                                <option value="DIRECT_POSTING">DIRECT_POSTING ({t("Instant Double-Entry Posting")})</option>
                                <option value="SUSPENSE_CLEARING">SUSPENSE_CLEARING ({t("Post to Suspense & Clear")})</option>
                                <option value="BATCH_SETTLEMENT">BATCH_SETTLEMENT ({t("Settled during EOD batch")})</option>
                                <option value="MEMORANDUM">MEMORANDUM ({t("Off-balance sheet record")})</option>
                                <option value="NO_GL">NO_GL ({t("No accounting ledger impact")})</option>
                            </Select>
                        </Field>

                        <div className="p-3 bg-paper-3 rounded-xl border border-rule space-y-3">
                            <span className="text-xs font-bold text-ink-2 block  tracking-wide">{t("Business Rules & Dual Control")}</span>
                            
                            <div className="grid grid-cols-2 gap-3">
                                <label className="flex items-center gap-2 cursor-pointer text-xs">
                                    <input
                                        type="checkbox"
                                        checked={activityEditForm.is_fee_applicable || false}
                                        onChange={(e) => setActivityEditForm({ ...activityEditForm, is_fee_applicable: e.target.checked })}
                                        className="rounded text-accent"
                                    />
                                    <span className="font-semibold text-ink">{t("Fee Applicable")}</span>
                                </label>
                                <label className="flex items-center gap-2 cursor-pointer text-xs">
                                    <input
                                        type="checkbox"
                                        checked={activityEditForm.requires_approval || false}
                                        onChange={(e) => setActivityEditForm({ ...activityEditForm, requires_approval: e.target.checked })}
                                        className="rounded text-accent"
                                    />
                                    <span className="font-semibold text-ink">{t("Requires Checker Approval")}</span>
                                </label>
                            </div>

                            {activityEditForm.is_fee_applicable && (
                                <Field label={t("Default Fee Definition Code")}>
                                    <Input
                                        placeholder={t("e.g. INTERNAL_TRANSFER_FEE")}
                                        value={activityEditForm.default_fee_code || ""}
                                        onChange={(e) => setActivityEditForm({ ...activityEditForm, default_fee_code: e.target.value.toUpperCase() })}
                                    />
                                </Field>
                            )}

                            {activityEditForm.requires_approval && (
                                <Field label={t("Dual-Control Threshold Amount")}>
                                    <Input
                                        type="number"
                                        placeholder={t("0 for all amounts, or threshold amount")}
                                        value={activityEditForm.approval_threshold_amount || ""}
                                        onChange={(e) => setActivityEditForm({ ...activityEditForm, approval_threshold_amount: e.target.value ? Number(e.target.value) : null })}
                                    />
                                </Field>
                            )}

                            <div className="grid grid-cols-2 gap-3 pt-1">
                                <label className="flex items-center gap-2 cursor-pointer text-xs">
                                    <input
                                        type="checkbox"
                                        checked={activityEditForm.requires_otp || false}
                                        onChange={(e) => setActivityEditForm({ ...activityEditForm, requires_otp: e.target.checked })}
                                        className="rounded text-accent"
                                    />
                                    <span className="text-ink-2">{t("Requires Client OTP")}</span>
                                </label>
                                <label className="flex items-center gap-2 cursor-pointer text-xs">
                                    <input
                                        type="checkbox"
                                        checked={activityEditForm.is_active ?? true}
                                        onChange={(e) => setActivityEditForm({ ...activityEditForm, is_active: e.target.checked })}
                                        className="rounded text-accent"
                                    />
                                    <span className="text-ink-2 font-semibold">{t("Active Status")}</span>
                                </label>
                            </div>
                        </div>

                        <Field label={t("Description")}>
                            <Input
                                value={activityEditForm.description || ""}
                                onChange={(e) => setActivityEditForm({ ...activityEditForm, description: e.target.value })}
                            />
                        </Field>

                        <div className="flex justify-end gap-2 pt-3 border-t border-rule">
                            <Button
                                variant="ghost"
                                onClick={() => {
                                    setOpenActivityEditModal(false);
                                    setSelectedActivityForEdit(null);
                                }}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                variant="primary"
                                disabled={updateActivityOpMut.isPending}
                            >
                                {updateActivityOpMut.isPending ? "Saving..." : "Save Configuration"}
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
};

export default LookupsPage;
