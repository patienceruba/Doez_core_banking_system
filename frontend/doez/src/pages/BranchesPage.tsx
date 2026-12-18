import React, { useState, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { InstitutionAPI } from "../api/institution";
import { usePermissions } from "../hooks/usePermissions";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import {
    BRANCH_STATUS_OPTIONS,
    SUB_BRANCH_FLAG_OPTIONS,
    BRANCH_CATEGORY_OPTIONS,
    PROVINCE_OPTIONS,
    DISTRICT_OPTIONS,
} from "../constants/cbsLookups";
import type { Branch } from "../api/types";
import { useLanguage } from "../context";

interface BranchFormData {
    institution_id: string;
    name: string;
    code: string;
    opened_date: string;
    status_code: string;
    is_open: boolean;
}

const emptyForm: BranchFormData = {
    institution_id: "",
    name: "",
    code: "",
    opened_date: new Date().toISOString().split("T")[0],
    status_code: "ACTIVE",
    is_open: true,
};

export const BranchesPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
    const qc = useQueryClient();
    const { hasPermission, isAdmin } = usePermissions();
    const canCreateBranch = isAdmin || hasPermission("BRANCH_BRANCH_CREATE");
    const canUpdateBranch = isAdmin || hasPermission("BRANCH_BRANCH_UPDATE");

    const [openModal, setOpenModal] = useState(false);
    const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
    const [form, setForm] = useState<BranchFormData>(emptyForm);
    const [error, setError] = useState<string | null>(null);

    // Search and filter states
    const [searchTerm, setSearchTerm] = useState("");
    const [selectedStatus, setSelectedStatus] = useState<string>("ALL");

    // Load institutions for default institution ID
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    // Auto-select first institution
    React.useEffect(() => {
        if (institutions.length > 0 && !form.institution_id) {
            setForm((f) => ({ ...f, institution_id: institutions[0].id }));
        }
    }, [institutions]);

    // Load branches
    const {
        data: branches = [],
        isLoading,
        isError,
        error: queryError,
        refetch,
    } = useQuery({
        queryKey: ["branches"],
        queryFn: () => InstitutionAPI.listBranches(),
    });

    // Create / Update mutations
    const createMut = useMutation({
        mutationFn: (data: Partial<Branch>) => InstitutionAPI.createBranch(data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["branches"] });
            setOpenModal(false);
            setForm(emptyForm);
            setError(null);
        },
        onError: (e: any) => setError(formatErrorMessage(e)),
    });

    const updateMut = useMutation({
        mutationFn: ({ id, data }: { id: string; data: Partial<Branch> }) =>
            InstitutionAPI.updateBranch(id, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["branches"] });
            setOpenModal(false);
            setEditingBranch(null);
            setForm(emptyForm);
            setError(null);
        },
        onError: (e: any) => setError(formatErrorMessage(e)),
    });

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        if (!form.institution_id) {
            setError(translate("Please select an institution."));
            return;
        }
        if (!form.name.trim() || !form.code.trim()) {
            setError(translate("Branch Name and Branch Code are mandatory."));
            return;
        }

        const payload = {
            institution_id: form.institution_id,
            name: form.name.trim(),
            code: form.code.trim().toUpperCase(),
            opened_date: form.opened_date ? new Date(form.opened_date).toISOString() : new Date().toISOString(),
            status_code: form.status_code,
            is_open: form.is_open,
        };

        if (editingBranch) {
            updateMut.mutate({ id: editingBranch.id, data: payload });
        } else {
            createMut.mutate(payload);
        }
    };

    const handleOpenEdit = (branch: Branch) => {
        setEditingBranch(branch);
        setForm({
            institution_id: branch.institution_id,
            name: branch.name,
            code: branch.code,
            opened_date: branch.opened_date ? branch.opened_date.split("T")[0] : "",
            status_code: branch.status_code,
            is_open: branch.is_open,
        });
        setError(null);
        setOpenModal(true);
    };

    const handleOpenCreate = () => {
        setEditingBranch(null);
        setForm({
            ...emptyForm,
            institution_id: institutions[0]?.id || "",
            opened_date: new Date().toISOString().split("T")[0],
        });
        setError(null);
        setOpenModal(true);
    };

    // Filter branches in memory
    const filteredBranches = useMemo(() => {
        return branches.filter((b) => {
            const matchesSearch =
                searchTerm === "" ||
                b.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                b.code.toLowerCase().includes(searchTerm.toLowerCase());

            const matchesStatus =
                selectedStatus === "ALL" || b.status_code === selectedStatus;

            return matchesSearch && matchesStatus;
        });
    }, [branches, searchTerm, selectedStatus]);

    // Summary Statistics
    const stats = useMemo(() => {
        const total = branches.length;
        const active = branches.filter((b) => b.status_code === "ACTIVE").length;
        const currentlyOpen = branches.filter((b) => b.is_open).length;
        const inactive = branches.filter((b) => b.status_code !== "ACTIVE").length;
        return { total, active, currentlyOpen, inactive };
    }, [branches]);

    const instMap = useMemo(() => {
        const map = new Map<string, string>();
        institutions.forEach((i) => map.set(i.id, i.name));
        return map;
    }, [institutions]);

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-ink">
                        {translate("Branch Management")}</h1>
                    <p className="text-sm text-muted mt-1">
                        {translate("Configure bank outlets, head offices, regional branches, and daily operational status.")}</p>
                </div>
                <div className="flex items-center gap-3">
                    {canCreateBranch && (
                        <Button onClick={handleOpenCreate} className="shadow-sm">
                            <span className="mr-1.5 text-base">+</span> {translate("New Branch")}</Button>
                    )}
                </div>
            </div>

            {/* Metrics Row */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Card className="p-4 bg-chrome border-indigo-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold  text-indigo-900/70">
                            {translate("Total Branches")}</p>
                    </div>
                    <p className="text-2xl font-bold text-ink mt-2">{stats.total}</p>
                    <p className="text-xs text-muted mt-0.5">{translate("Total banking outlets")}</p>
                </Card>

                <Card className="p-4 bg-chrome border-emerald-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold  text-emerald-900/70">
                            {translate("Active Outlets")}</p>
                    </div>
                    <p className="text-2xl font-bold text-emerald-700 mt-2">{stats.active}</p>
                    <p className="text-xs text-muted mt-0.5">{translate("Operational branches")}</p>
                </Card>

                <Card className="p-4 bg-chrome border-blue-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold  text-blue-900/70">
                            {translate("Open for Today")}</p>
                    </div>
                    <p className="text-2xl font-bold text-blue-700 mt-2">{stats.currentlyOpen}</p>
                    <p className="text-xs text-muted mt-0.5">{translate("Currently serving clients")}</p>
                </Card>

                <Card className="p-4 bg-chrome border-amber-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold  text-amber-900/70">
                            {translate("Inactive / Suspended")}</p>
                    </div>
                    <p className="text-2xl font-bold text-amber-700 mt-2">{stats.inactive}</p>
                    <p className="text-xs text-muted mt-0.5">{translate("Closed or maintenance")}</p>
                </Card>
            </div>

            {/* Filter Toolbar */}
            <Card className="p-4">
                <div className="flex flex-col md:flex-row items-center gap-3">
                    <div className="w-full md:w-96">
                        <Input
                            placeholder={translate("Search branch by name or code (e.g., HQ01, Kigali)...")}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>

                    <div className="w-full md:w-48">
                        <Select
                            value={selectedStatus}
                            onChange={(e) => setSelectedStatus(e.target.value)}
                        >
                            <option value="ALL">{translate("All Statuses")}</option>
                            {BRANCH_STATUS_OPTIONS.map((s) => (
                                <option key={s.code} value={s.code}>
                                    {translate(s.label)}
                                </option>
                            ))}
                        </Select>
                    </div>

                    {(searchTerm || selectedStatus !== "ALL") && (
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                                setSearchTerm("");
                                setSelectedStatus("ALL");
                            }}
                        >
                            {translate("Reset Filters")}</Button>
                    )}
                </div>
            </Card>

            {/* Branch Table */}
            <Card>
                {isLoading ? (
                    <div className="p-12">
                        <Spinner />
                    </div>
                ) : isError ? (
                    <div className="p-8 text-center space-y-3">
                        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-red-100 text-red-600 font-bold">
                            !
                        </div>
                        <p className="text-sm text-ink-2 font-medium">
                            {(queryError as any)?.message || "Failed to load branch records."}
                        </p>
                        <Button size="sm" variant="ghost" onClick={() => refetch()}>
                            {translate("Retry")}</Button>
                    </div>
                ) : filteredBranches.length === 0 ? (
                    <Empty message={searchTerm ? "No branches match your search criteria." : "No branches configured yet."} />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="text-xs  bg-paper-3 text-muted border-b border-rule">
                                <tr>
                                    <th className="px-4 py-3 font-semibold">{translate("Code")}</th>
                                    <th className="px-4 py-3 font-semibold">{translate("Branch Name")}</th>
                                    <th className="px-4 py-3 font-semibold">{translate("Institution")}</th>
                                    <th className="px-4 py-3 font-semibold">{translate("Opened Date")}</th>
                                    <th className="px-4 py-3 font-semibold">{translate("Counter Status")}</th>
                                    <th className="px-4 py-3 font-semibold">{translate("Status")}</th>
                                    <th className="px-4 py-3 font-semibold text-right">{translate("Actions")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
                                {filteredBranches.map((branch) => (
                                    <tr
                                        key={branch.id}
                                        className="hover:bg-paper-3/80 transition-colors"
                                    >
                                        <td className="px-4 py-3">
                                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-mono font-bold bg-paper-3 text-ink border border-rule">
                                                {branch.code}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3">
                                            <Link
                                                to={`/branches/${branch.id}`}
                                                className="font-medium text-accent hover:text-indigo-800 hover:underline"
                                            >
                                                {branch.name}
                                            </Link>
                                        </td>
                                        <td className="px-4 py-3 text-ink-2 text-xs">
                                            {instMap.get(branch.institution_id) || "—"}
                                        </td>
                                        <td className="px-4 py-3 text-ink-2 text-xs">
                                            {branch.opened_date
                                                ? new Date(branch.opened_date).toLocaleDateString()
                                                : translate("—")}
                                        </td>
                                        <td className="px-4 py-3">
                                            {branch.is_open ? (
                                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                    {translate("Open")}</span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-paper-3 text-ink-2 border border-rule">
                                                    {translate("Closed")}</span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3">
                                            <Badge
                                                color={
                                                    branch.status_code === "ACTIVE"
                                                        ? "green"
                                                        : branch.status_code === "CLOSED"
                                                        ? "red"
                                                        : "gray"
                                                }
                                            >
                                                {branch.status_code}
                                            </Badge>
                                        </td>
                                        <td className="px-4 py-3 text-right space-x-2">
                                            <Link
                                                to={`/branches/${branch.id}`}
                                                className="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded text-accent bg-indigo-50 hover:bg-indigo-100 transition"
                                            >
                                                {translate("View 360°")}</Link>
                                            {canUpdateBranch && (
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() => handleOpenEdit(branch)}
                                                >
                                                    {translate("Edit")}</Button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* Create / Edit Branch Modal */}
            <Modal
                open={openModal}
                title={editingBranch ? `Edit Branch, ${editingBranch.name}` : translate("Create New Branch Outlet")}
                onClose={() => {
                    setOpenModal(false);
                    setEditingBranch(null);
                }}
            >
                <form onSubmit={handleSubmit} className="space-y-4">
                    {error && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {error}
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label={translate("Branch Code * (Max 10 Chars)")}>
                            <Input
                                placeholder={translate("e.g. HQ01, KGL01")}
                                maxLength={10}
                                value={form.code}
                                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                                required
                            />
                        </Field>

                        <Field label={translate("Opening Date")}>
                            <Input
                                type="date"
                                value={form.opened_date}
                                onChange={(e) => setForm({ ...form, opened_date: e.target.value })}
                            />
                        </Field>
                    </div>

                    <Field label={translate("Branch Name *")}>
                        <Input
                            placeholder={translate("e.g. Kigali Head Office Branch")}
                            value={form.name}
                            onChange={(e) => setForm({ ...form, name: e.target.value })}
                            required
                        />
                    </Field>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label={translate("Status Code *")}>
                            <Select
                                value={form.status_code}
                                onChange={(e) => setForm({ ...form, status_code: e.target.value })}
                            >
                                {BRANCH_STATUS_OPTIONS.map((opt) => (
                                    <option key={opt.code} value={opt.code}>
                                        {translate(opt.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Counter Operations State")}>
                            <div className="mt-2 flex items-center gap-3">
                                <label className="inline-flex items-center cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={form.is_open}
                                        onChange={(e) => setForm({ ...form, is_open: e.target.checked })}
                                        className="rounded border-rule-2 text-accent focus:ring-accent w-4 h-4"
                                    />
                                    <span className="ml-2 text-xs font-medium text-ink-2">
                                        {translate("Open for transactions")}</span>
                                </label>
                            </div>
                        </Field>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t border-rule">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                setOpenModal(false);
                                setEditingBranch(null);
                            }}
                        >
                            {translate("Cancel")}</Button>
                        <Button
                            type="submit"
                            disabled={createMut.isPending || updateMut.isPending}
                        >
                            {createMut.isPending || updateMut.isPending ? translate("Saving...") : editingBranch ? translate("Save Changes") : translate("Create Branch")}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
export default BranchesPage;
