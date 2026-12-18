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
            setError("Please select an institution.");
            return;
        }
        if (!form.name.trim() || !form.code.trim()) {
            setError("Branch Name and Branch Code are mandatory.");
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
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                        Branch Management
                    </h1>
                    <p className="text-sm text-slate-500 mt-1">
                        Configure bank outlets, head offices, regional branches, and daily operational status.
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    {canCreateBranch && (
                        <Button onClick={handleOpenCreate} className="shadow-sm">
                            <span className="mr-1.5 text-base">+</span> New Branch
                        </Button>
                    )}
                </div>
            </div>

            {/* Metrics Row */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Card className="p-4 bg-gradient-to-br from-indigo-50/50 to-white border-indigo-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-900/70">
                            Total Branches
                        </p>
                        <span className="text-lg">🏢</span>
                    </div>
                    <p className="text-2xl font-bold text-slate-900 mt-2">{stats.total}</p>
                    <p className="text-xs text-slate-500 mt-0.5">Total banking outlets</p>
                </Card>

                <Card className="p-4 bg-gradient-to-br from-emerald-50/50 to-white border-emerald-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-900/70">
                            Active Outlets
                        </p>
                        <span className="text-lg">✅</span>
                    </div>
                    <p className="text-2xl font-bold text-emerald-700 mt-2">{stats.active}</p>
                    <p className="text-xs text-slate-500 mt-0.5">Operational branches</p>
                </Card>

                <Card className="p-4 bg-gradient-to-br from-blue-50/50 to-white border-blue-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold uppercase tracking-wider text-blue-900/70">
                            Open for Today
                        </p>
                        <span className="text-lg">🟢</span>
                    </div>
                    <p className="text-2xl font-bold text-blue-700 mt-2">{stats.currentlyOpen}</p>
                    <p className="text-xs text-slate-500 mt-0.5">Currently serving clients</p>
                </Card>

                <Card className="p-4 bg-gradient-to-br from-amber-50/50 to-white border-amber-100">
                    <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold uppercase tracking-wider text-amber-900/70">
                            Inactive / Suspended
                        </p>
                        <span className="text-lg">⚠️</span>
                    </div>
                    <p className="text-2xl font-bold text-amber-700 mt-2">{stats.inactive}</p>
                    <p className="text-xs text-slate-500 mt-0.5">Closed or maintenance</p>
                </Card>
            </div>

            {/* Filter Toolbar */}
            <Card className="p-4">
                <div className="flex flex-col md:flex-row items-center gap-3">
                    <div className="w-full md:w-96">
                        <Input
                            placeholder="Search branch by name or code (e.g., HQ01, Kigali)..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>

                    <div className="w-full md:w-48">
                        <Select
                            value={selectedStatus}
                            onChange={(e) => setSelectedStatus(e.target.value)}
                        >
                            <option value="ALL">All Statuses</option>
                            {BRANCH_STATUS_OPTIONS.map((s) => (
                                <option key={s.code} value={s.code}>
                                    {s.label}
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
                            Reset Filters
                        </Button>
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
                        <p className="text-sm text-slate-700 font-medium">
                            {(queryError as any)?.message || "Failed to load branch records."}
                        </p>
                        <Button size="sm" variant="ghost" onClick={() => refetch()}>
                            Retry
                        </Button>
                    </div>
                ) : filteredBranches.length === 0 ? (
                    <Empty message={searchTerm ? "No branches match your search criteria." : "No branches configured yet."} />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="text-xs uppercase bg-slate-50 text-slate-500 border-b border-slate-200">
                                <tr>
                                    <th className="px-4 py-3 font-semibold">Code</th>
                                    <th className="px-4 py-3 font-semibold">Branch Name</th>
                                    <th className="px-4 py-3 font-semibold">Institution</th>
                                    <th className="px-4 py-3 font-semibold">Opened Date</th>
                                    <th className="px-4 py-3 font-semibold">Counter Status</th>
                                    <th className="px-4 py-3 font-semibold">Status</th>
                                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                                {filteredBranches.map((branch) => (
                                    <tr
                                        key={branch.id}
                                        className="hover:bg-slate-50/80 transition-colors"
                                    >
                                        <td className="px-4 py-3">
                                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-mono font-bold bg-slate-100 text-slate-800 border border-slate-200">
                                                {branch.code}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3">
                                            <Link
                                                to={`/branches/${branch.id}`}
                                                className="font-medium text-indigo-600 hover:text-indigo-800 hover:underline"
                                            >
                                                {branch.name}
                                            </Link>
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 text-xs">
                                            {instMap.get(branch.institution_id) || "—"}
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 text-xs">
                                            {branch.opened_date
                                                ? new Date(branch.opened_date).toLocaleDateString()
                                                : "—"}
                                        </td>
                                        <td className="px-4 py-3">
                                            {branch.is_open ? (
                                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                                    Open
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                                                    Closed
                                                </span>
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
                                                className="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition"
                                            >
                                                View 360°
                                            </Link>
                                            {canUpdateBranch && (
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() => handleOpenEdit(branch)}
                                                >
                                                    Edit
                                                </Button>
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
                title={editingBranch ? `Edit Branch — ${editingBranch.name}` : "Create New Branch Outlet"}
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
                        <Field label="Branch Code * (Max 10 Chars)">
                            <Input
                                placeholder="e.g. HQ01, KGL01"
                                maxLength={10}
                                value={form.code}
                                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                                required
                            />
                        </Field>

                        <Field label="Opening Date">
                            <Input
                                type="date"
                                value={form.opened_date}
                                onChange={(e) => setForm({ ...form, opened_date: e.target.value })}
                            />
                        </Field>
                    </div>

                    <Field label="Branch Name *">
                        <Input
                            placeholder="e.g. Kigali Head Office Branch"
                            value={form.name}
                            onChange={(e) => setForm({ ...form, name: e.target.value })}
                            required
                        />
                    </Field>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Status Code *">
                            <Select
                                value={form.status_code}
                                onChange={(e) => setForm({ ...form, status_code: e.target.value })}
                            >
                                {BRANCH_STATUS_OPTIONS.map((opt) => (
                                    <option key={opt.code} value={opt.code}>
                                        {opt.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Counter Operations State">
                            <div className="mt-2 flex items-center gap-3">
                                <label className="inline-flex items-center cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={form.is_open}
                                        onChange={(e) => setForm({ ...form, is_open: e.target.checked })}
                                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                    />
                                    <span className="ml-2 text-xs font-medium text-slate-700">
                                        Open for transactions
                                    </span>
                                </label>
                            </div>
                        </Field>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                setOpenModal(false);
                                setEditingBranch(null);
                            }}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={createMut.isPending || updateMut.isPending}
                        >
                            {createMut.isPending || updateMut.isPending ? "Saving..." : editingBranch ? "Save Changes" : "Create Branch"}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
export default BranchesPage;
