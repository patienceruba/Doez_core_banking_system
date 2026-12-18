import React, { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { InstitutionAPI } from "../api/institution";
import { TellerAPI } from "../api/teller";
import { CurrencyAPI } from "../api/currencies";
import { formatErrorMessage } from "../api/client";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import {
    BRANCH_STATUS_OPTIONS,
    SUB_BRANCH_FLAG_OPTIONS,
    BRANCH_CATEGORY_OPTIONS,
    PROVINCE_OPTIONS,
    DISTRICT_OPTIONS,
} from "../constants/cbsLookups";
import { usePermissions } from "../hooks/usePermissions";
import type { Branch, Employee, TellerVault, TellerDrawer, StaffUserDetailResponse } from "../api/types";
import { useLanguage } from "../context";

export const BranchDetailPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
    const { id } = useParams<{ id: string }>();
    const qc = useQueryClient();
    const { canViewOtherVaults } = usePermissions();

    const [activeTab, setActiveTab] = useState<"overview" | "drawers" | "vaults" | "staff">("overview");

    // Modal states
    const [openEditModal, setOpenEditModal] = useState(false);
    const [openVaultModal, setOpenVaultModal] = useState(false);
    const [openDrawerModal, setOpenDrawerModal] = useState(false);
    const [openEditDrawerModal, setOpenEditDrawerModal] = useState(false);
    const [editingDrawer, setEditingDrawer] = useState<TellerDrawer | null>(null);
    const [openStaffModal, setOpenStaffModal] = useState(false);
    const [modalError, setModalError] = useState<string | null>(null);

    // Form states
    const [branchForm, setBranchForm] = useState<{
        name: string;
        code: string;
        opened_date: string;
        status_code: string;
        is_open: boolean;
    }>({
        name: "",
        code: "",
        opened_date: "",
        status_code: "ACTIVE",
        is_open: true,
    });

    const [vaultForm, setVaultForm] = useState({
        code: "",
        name: "",
        currency_code: "RWF",
        balance: "0",
        min_balance: "0",
        max_balance: "",
    });

    const [openEditVaultModal, setOpenEditVaultModal] = useState(false);
    const [editingVault, setEditingVault] = useState<TellerVault | null>(null);
    const [editVaultForm, setEditVaultForm] = useState({
        name: "",
        balance: "0",
        min_balance: "0",
        max_balance: "",
        is_active: true,
    });

    const [drawerForm, setDrawerForm] = useState({
        code: "",
        name: "",
        currency_code: "RWF",
        vault_id: "",
        assigned_user_id: "",
        min_balance: "0",
        max_balance: "",
    });

    const [editDrawerForm, setEditDrawerForm] = useState({
        name: "",
        vault_id: "",
        assigned_user_id: "",
        min_balance: "0",
        max_balance: "",
        is_active: true,
    });

    const [staffForm, setStaffForm] = useState({
        employee_number: "",
        f_name: "",
        l_name: "",
        job_title: "",
        national_identity: "",
        status_code: "ACTIVE",
    });

    // 1. Fetch Branch Details
    const {
        data: branch,
        isLoading: branchLoading,
        isError: branchError,
    } = useQuery({
        queryKey: ["branch", id],
        queryFn: () => InstitutionAPI.getBranch(id!),
        enabled: !!id,
    });

    // 2. Fetch Parent Institution
    const { data: institution } = useQuery({
        queryKey: ["institution", branch?.institution_id],
        queryFn: () => InstitutionAPI.get(branch!.institution_id),
        enabled: !!branch?.institution_id,
    });

    // 3. Fetch Branch Employees / Staff
    const {
        data: employees = [],
        isLoading: employeesLoading,
    } = useQuery({
        queryKey: ["employees", branch?.institution_id, id],
        queryFn: () => InstitutionAPI.listEmployees(branch!.institution_id, id),
        enabled: !!branch?.institution_id && !!id,
    });

    // 4. Fetch Branch Vaults
    const {
        data: vaults = [],
        isLoading: vaultsLoading,
    } = useQuery({
        queryKey: ["vaults", id],
        queryFn: () => TellerAPI.listVaults({ branch_id: id, active_only: false }),
        enabled: !!id,
    });

    // 5. Fetch Branch Drawers
    const {
        data: drawers = [],
        isLoading: drawersLoading,
    } = useQuery({
        queryKey: ["drawers", id],
        queryFn: () => TellerAPI.listDrawers({ branch_id: id, active_only: false }),
        enabled: !!id,
    });

    // 6. Fetch Currencies
    const { data: currencies = [] } = useQuery({
        queryKey: ["currencies"],
        queryFn: () => CurrencyAPI.list(),
    });

    // 7. Fetch Staff Users for Drawer & Vault Assignment
    const { data: staffUsers = [] } = useQuery({
        queryKey: ["staffUsers", branch?.institution_id, id],
        queryFn: () => (branch?.institution_id ? InstitutionAPI.listStaffUsers({ institution_id: branch.institution_id, is_active: true }) : Promise.resolve([])),
        enabled: !!branch?.institution_id,
    });

    const staffUserMap = React.useMemo(() => {
        const map = new Map<string, StaffUserDetailResponse>();
        staffUsers.forEach((u) => map.set(u.id, u));
        return map;
    }, [staffUsers]);

    // Update Branch Mutation
    const updateBranchMut = useMutation({
        mutationFn: (data: Partial<Branch>) => InstitutionAPI.updateBranch(id!, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["branch", id] });
            qc.invalidateQueries({ queryKey: ["branches"] });
            setOpenEditModal(false);
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    // Create Vault Mutation
    const createVaultMut = useMutation({
        mutationFn: (data: Partial<TellerVault>) => TellerAPI.createVault(data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["vaults", id] });
            setOpenVaultModal(false);
            setVaultForm({ code: "", name: "", currency_code: "RWF", balance: "0", min_balance: "0", max_balance: "" });
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    // Update Vault Mutation (Fund safe or update limits)
    const updateVaultMut = useMutation({
        mutationFn: ({ vaultId, data }: { vaultId: string; data: Partial<TellerVault> }) =>
            TellerAPI.updateVault(vaultId, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["vaults", id] });
            qc.invalidateQueries({ queryKey: ["tellerVaults"] });
            setOpenEditVaultModal(false);
            setEditingVault(null);
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    // Create Drawer Mutation
    const createDrawerMut = useMutation({
        mutationFn: (data: Partial<TellerDrawer>) => TellerAPI.createDrawer(data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["drawers", id] });
            qc.invalidateQueries({ queryKey: ["tellerDrawers"] });
            setOpenDrawerModal(false);
            setDrawerForm({ code: "", name: "", currency_code: "RWF", vault_id: "", assigned_user_id: "", min_balance: "0", max_balance: "" });
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    // Update Drawer Mutation (Reassign Teller or change limits)
    const updateDrawerMut = useMutation({
        mutationFn: ({ drawerId, data }: { drawerId: string; data: Partial<TellerDrawer> }) =>
            TellerAPI.updateDrawer(drawerId, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["drawers", id] });
            qc.invalidateQueries({ queryKey: ["tellerDrawers"] });
            setOpenEditDrawerModal(false);
            setEditingDrawer(null);
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    // Create Staff Mutation
    const createStaffMut = useMutation({
        mutationFn: (data: Partial<Employee>) => InstitutionAPI.createEmployee(data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["employees", branch?.institution_id, id] });
            setOpenStaffModal(false);
            setStaffForm({ employee_number: "", f_name: "", l_name: "", job_title: "", national_identity: "", status_code: "ACTIVE" });
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    if (branchLoading) {
        return (
            <div className="p-16 flex items-center justify-center">
                <Spinner />
            </div>
        );
    }

    if (branchError || !branch) {
        return (
            <div className="p-8 text-center space-y-4">
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-red-100 text-red-600 font-bold">
                    !
                </div>
                <h2 className="text-xl font-bold text-ink">{translate("Branch Not Found")}</h2>
                <p className="text-sm text-muted">{translate("The requested branch ID does not exist or was deleted.")}</p>
                <Link to="/branches">
                    <Button variant="ghost">{translate("Back to Branches")}</Button>
                </Link>
            </div>
        );
    }

    const openEditForm = () => {
        setBranchForm({
            name: branch.name,
            code: branch.code,
            opened_date: branch.opened_date ? branch.opened_date.split("T")[0] : "",
            status_code: branch.status_code,
            is_open: branch.is_open,
        });
        setModalError(null);
        setOpenEditModal(true);
    };

    const openEditDrawer = (d: TellerDrawer) => {
        setEditingDrawer(d);
        setEditDrawerForm({
            name: d.name,
            vault_id: d.vault_id || "",
            assigned_user_id: d.assigned_user_id || "",
            min_balance: String(d.min_balance ?? "0"),
            max_balance: d.max_balance !== null && d.max_balance !== undefined ? String(d.max_balance) : "",
            is_active: d.is_active,
        });
        setModalError(null);
        setOpenEditDrawerModal(true);
    };

    const handleBranchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        updateBranchMut.mutate({
            name: branchForm.name,
            code: branchForm.code.toUpperCase(),
            opened_date: branchForm.opened_date ? new Date(branchForm.opened_date).toISOString() : undefined,
            status_code: branchForm.status_code,
            is_open: branchForm.is_open,
        });
    };

    const handleVaultSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        createVaultMut.mutate({
            institution_id: branch.institution_id,
            branch_id: branch.id,
            code: vaultForm.code.trim().toUpperCase(),
            name: vaultForm.name.trim(),
            currency_code: vaultForm.currency_code,
            balance: Number(vaultForm.balance) || 0,
            min_balance: Number(vaultForm.min_balance) || 0,
            max_balance: vaultForm.max_balance ? Number(vaultForm.max_balance) : undefined,
        });
    };

    const openEditVault = (vault: TellerVault) => {
        setEditingVault(vault);
        setEditVaultForm({
            name: vault.name,
            balance: vault.balance?.toString() || "0",
            min_balance: vault.min_balance?.toString() || "0",
            max_balance: vault.max_balance?.toString() || "",
            is_active: vault.is_active,
        });
        setModalError(null);
        setOpenEditVaultModal(true);
    };

    const handleEditVaultSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingVault) return;
        updateVaultMut.mutate({
            vaultId: editingVault.id,
            data: {
                name: editVaultForm.name.trim(),
                balance: Number(editVaultForm.balance) || 0,
                min_balance: Number(editVaultForm.min_balance) || 0,
                max_balance: editVaultForm.max_balance ? Number(editVaultForm.max_balance) : null,
                is_active: editVaultForm.is_active,
            },
        });
    };

    const handleDrawerSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        createDrawerMut.mutate({
            institution_id: branch.institution_id,
            branch_id: branch.id,
            vault_id: drawerForm.vault_id || undefined,
            assigned_user_id: drawerForm.assigned_user_id || undefined,
            code: drawerForm.code.trim().toUpperCase(),
            name: drawerForm.name.trim(),
            currency_code: drawerForm.currency_code,
            min_balance: Number(drawerForm.min_balance) || 0,
            max_balance: drawerForm.max_balance ? Number(drawerForm.max_balance) : undefined,
        });
    };

    const handleEditDrawerSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingDrawer) return;
        updateDrawerMut.mutate({
            drawerId: editingDrawer.id,
            data: {
                name: editDrawerForm.name.trim(),
                vault_id: editDrawerForm.vault_id || null,
                assigned_user_id: editDrawerForm.assigned_user_id || null,
                min_balance: Number(editDrawerForm.min_balance) || 0,
                max_balance: editDrawerForm.max_balance ? Number(editDrawerForm.max_balance) : null,
                is_active: editDrawerForm.is_active,
            },
        });
    };

    const handleStaffSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        createStaffMut.mutate({
            institution_id: branch.institution_id,
            branch_id: branch.id,
            employee_number: staffForm.employee_number.trim(),
            f_name: staffForm.f_name.trim(),
            l_name: staffForm.l_name.trim() || undefined,
            job_title: staffForm.job_title.trim() || undefined,
            national_identity: staffForm.national_identity.trim() || undefined,
            status_code: staffForm.status_code,
        });
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Navigation Breadcrumb */}
            <div className="flex items-center gap-2 text-xs text-muted">
                <Link to="/branches" className="hover:text-accent transition">
                    {translate("Branches")}</Link>
                <span>/</span>
                <span className="font-semibold text-ink">{branch.name}</span>
            </div>

            {/* Branch Header Profile */}
            <Card className="p-6 bg-chrome text-white shadow-md border-0">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="flex items-start gap-4">
                        <div>
                            <div className="flex items-center gap-3">
                                <h1 className="text-2xl font-bold tracking-tight">{branch.name}</h1>
                                <span className="px-2.5 py-0.5 rounded text-xs font-mono font-bold bg-paper-2/20 border border-white/30 text-white">
                                    {branch.code}
                                </span>
                            </div>
                            <p className="text-xs text-slate-300 mt-1 flex items-center gap-3">
                                <span>{translate("Institution:")}{' '}<strong className="text-white">{institution?.name || "..."}</strong></span>
                                <span>•</span>
                                <span>{translate("Opened:")}{' '}<strong className="text-white">{branch.opened_date ? new Date(branch.opened_date).toLocaleDateString() : translate("—")}</strong></span>
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        {branch.is_open ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                {translate("Counter Active (Open)")}</span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-500/20 text-red-300 border border-red-500/30">
                                {translate("Counter Closed")}</span>
                        )}

                        <span className="px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-200 border border-accent/30">
                            {branch.status_code}
                        </span>

                        <Button onClick={openEditForm} variant="ghost" className="text-white border-white/30 hover:bg-paper-2/10">
                            {translate("Edit Branch")}</Button>
                    </div>
                </div>

                {/* Sub stats row inside hero */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-6 pt-6 border-t border-white/10 text-xs">
                    <div>
                        <span className="text-muted block">{translate("Master Vaults")}</span>
                        <span className="text-lg font-bold text-white mt-0.5 block">{vaults.length} {translate("Safe(s)")}</span>
                    </div>
                    <div>
                        <span className="text-muted block">{translate("Teller Tills / Drawers")}</span>
                        <span className="text-lg font-bold text-white mt-0.5 block">{drawers.length} {translate("Drawer(s)")}</span>
                    </div>
                    <div>
                        <span className="text-muted block">{translate("Assigned Personnel")}</span>
                        <span className="text-lg font-bold text-white mt-0.5 block">{employees.length} {translate("Staff")}</span>
                    </div>
                    <div>
                        <span className="text-muted block">{translate("System Identifier")}</span>
                        <span className="text-xs font-mono text-slate-300 mt-1 block truncate" title={branch.id}>
                            {branch.id}
                        </span>
                    </div>
                </div>
            </Card>

            {/* Tab Navigation */}
            <div className="flex border-b border-rule gap-6 text-sm font-medium">
                <button
                    onClick={() => setActiveTab("overview")}
                    className={`pb-3 border-b-2 transition ${
                        activeTab === "overview"
                            ? "border-accent text-accent font-semibold"
                            : "border-transparent text-muted hover:text-ink-2"
                    }`}
                >
                    {translate("Overview & Parameters")}</button>
                {canViewOtherVaults && (
                    <>
                        <button
                            onClick={() => setActiveTab("vaults")}
                            className={`pb-3 border-b-2 transition flex items-center gap-2 ${
                                activeTab === "vaults"
                                    ? "border-accent text-accent font-semibold"
                                    : "border-transparent text-muted hover:text-ink-2"
                            }`}
                        >
                            {translate("Branch Vaults")}<span className="px-1.5 py-0.5 text-xs rounded-full bg-paper-3 text-ink-2">
                                {vaults.length}
                            </span>
                        </button>
                        <button
                            onClick={() => setActiveTab("drawers")}
                            className={`pb-3 border-b-2 transition flex items-center gap-2 ${
                                activeTab === "drawers"
                                    ? "border-accent text-accent font-semibold"
                                    : "border-transparent text-muted hover:text-ink-2"
                            }`}
                        >
                            {translate("Teller Drawers & Tills")}<span className="px-1.5 py-0.5 text-xs rounded-full bg-paper-3 text-ink-2">
                                {drawers.length}
                            </span>
                        </button>
                    </>
                )}
                <button
                    onClick={() => setActiveTab("staff")}
                    className={`pb-3 border-b-2 transition flex items-center gap-2 ${
                        activeTab === "staff"
                            ? "border-accent text-accent font-semibold"
                            : "border-transparent text-muted hover:text-ink-2"
                    }`}
                >
                    {translate("Assigned Personnel")}<span className="px-1.5 py-0.5 text-xs rounded-full bg-paper-3 text-ink-2">
                        {employees.length}
                    </span>
                </button>
            </div>

            {/* TAB CONTENT: Overview */}
            {activeTab === "overview" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <Card className="p-5 space-y-4">
                        <h3 className="text-sm font-semibold  text-ink-2 ">
                            {translate("Branch Configuration")}</h3>
                        <div className="grid grid-cols-2 gap-4 text-xs">
                            <div className="p-3 bg-paper-3 rounded-lg border border-rule">
                                <span className="text-muted block">{translate("Branch Code")}</span>
                                <span className="font-mono font-bold text-ink text-sm mt-0.5 block">
                                    {branch.code}
                                </span>
                            </div>

                            <div className="p-3 bg-paper-3 rounded-lg border border-rule">
                                <span className="text-muted block">{translate("Operational Status")}</span>
                                <span className="font-semibold text-ink text-sm mt-0.5 block">
                                    {branch.status_code}
                                </span>
                            </div>

                            <div className="p-3 bg-paper-3 rounded-lg border border-rule">
                                <span className="text-muted block">{translate("Daily Service Counter")}</span>
                                <span className={`font-semibold text-sm mt-0.5 block ${branch.is_open ? "text-emerald-600" : "text-ink-2"}`}>
                                    {branch.is_open ? translate("OPEN (Accepting Txns)") : translate("CLOSED")}
                                </span>
                            </div>

                            <div className="p-3 bg-paper-3 rounded-lg border border-rule">
                                <span className="text-muted block">{translate("Date of Opening")}</span>
                                <span className="font-semibold text-ink text-sm mt-0.5 block">
                                    {branch.opened_date ? new Date(branch.opened_date).toLocaleDateString() : translate("—")}
                                </span>
                            </div>
                        </div>

                        <div className="p-3 bg-indigo-50/50 rounded-lg border border-indigo-100 text-xs">
                            <span className="text-indigo-950 font-semibold block mb-1">{translate("Parent Institution Information")}</span>
                            <div className="space-y-1 text-ink-2">
                                <p><strong>{translate("Name:")}</strong> {institution?.name || "..."}</p>
                                <p><strong>{translate("Code:")}</strong> {institution?.code || "—"}</p>
                                <p><strong>{translate("Base Currency:")}</strong> {institution?.currency_code || "RWF"}</p>
                                <p><strong>{translate("License No:")}</strong> {institution?.license_number || "—"}</p>
                            </div>
                        </div>
                    </Card>

                    {canViewOtherVaults && (
                        <Card className="p-5 space-y-4">
                            <h3 className="text-sm font-semibold  text-ink-2 ">
                                {translate("Cash & Vault Quick Health")}</h3>
                            <div className="space-y-3 text-xs">
                                <div className="flex items-center justify-between p-3 bg-paper-3 rounded-lg">
                                    <div>
                                        <span className="font-medium text-ink">{translate("Master Vaults")}</span>
                                        <p className="text-muted">{vaults.length} {translate("registered vault(s)")}</p>
                                    </div>
                                    <Button size="sm" variant="ghost" onClick={() => setActiveTab("vaults")}>
                                        {translate("View Vaults")}</Button>
                                </div>

                                <div className="flex items-center justify-between p-3 bg-paper-3 rounded-lg">
                                    <div>
                                        <span className="font-medium text-ink">{translate("Teller Drawers")}</span>
                                        <p className="text-muted">{drawers.length} {translate("cash tills in service")}</p>
                                    </div>
                                    <Button size="sm" variant="ghost" onClick={() => setActiveTab("drawers")}>
                                        {translate("View Tills")}</Button>
                                </div>

                                <div className="flex items-center justify-between p-3 bg-paper-3 rounded-lg">
                                    <div>
                                        <span className="font-medium text-ink">{translate("Assigned Branch Staff")}</span>
                                        <p className="text-muted">{employees.length} {translate("employees")}</p>
                                    </div>
                                    <Button size="sm" variant="ghost" onClick={() => setActiveTab("staff")}>
                                        {translate("View Staff")}</Button>
                                </div>
                            </div>
                        </Card>
                    )}
                </div>
            )}

            {/* TAB CONTENT: Vaults */}
            {canViewOtherVaults && activeTab === "vaults" && (
                <Card className="p-5 space-y-4">
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="text-base font-semibold text-ink">{translate("Branch Cash Vaults")}</h3>
                            <p className="text-xs text-muted">{translate("Master cash safes per currency holding physical reserves for this branch.")}</p>
                        </div>
                        <Button size="sm" onClick={() => setOpenVaultModal(true)}>
                            {translate("+ Add Branch Vault")}</Button>
                    </div>

                    {vaultsLoading ? (
                        <div className="p-8"><Spinner /></div>
                    ) : vaults.length === 0 ? (
                        <Empty message="No branch vaults registered yet. Create a vault to enable teller transfers." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left">
                                <thead className="text-xs  bg-paper-3 text-muted border-b">
                                    <tr>
                                        <th className="px-4 py-3">{translate("Vault Code")}</th>
                                        <th className="px-4 py-3">{translate("Safe Name")}</th>
                                        <th className="px-4 py-3">{translate("Currency")}</th>
                                        <th className="px-4 py-3">{translate("Current Balance")}</th>
                                        <th className="px-4 py-3">{translate("Min / Max Balance")}</th>
                                        <th className="px-4 py-3">{translate("Status")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Action")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {vaults.map((vault) => (
                                        <tr key={vault.id} className="hover:bg-paper-3">
                                            <td className="px-4 py-3 font-mono font-bold text-xs">{vault.code}</td>
                                            <td className="px-4 py-3 font-medium text-ink">{vault.name}</td>
                                            <td className="px-4 py-3 font-semibold text-accent">{vault.currency_code}</td>
                                            <td className="px-4 py-3 font-bold text-ink">
                                                {Number(vault.balance || 0).toLocaleString()} {vault.currency_code}
                                            </td>
                                            <td className="px-4 py-3 text-xs text-ink-2">
                                                {translate("Min:")}{' '}{Number(vault.min_balance || 0).toLocaleString()} {translate("/ Max:")}{' '}{vault.max_balance ? Number(vault.max_balance).toLocaleString() : translate("∞")}
                                            </td>
                                            <td className="px-4 py-3">
                                                <Badge color={vault.is_active ? "green" : "gray"}>
                                                    {vault.is_active ? translate("ACTIVE") : translate("INACTIVE")}
                                                </Badge>
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <Button size="sm" variant="ghost" onClick={() => openEditVault(vault)}>{translate("Edit / Fund Safe")}</Button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {/* TAB CONTENT: Drawers */}
            {canViewOtherVaults && activeTab === "drawers" && (
                <Card className="p-5 space-y-4">
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="text-base font-semibold text-ink">{translate("Teller Drawers (Tills)")}</h3>
                            <p className="text-xs text-muted">{translate("Individual teller till cash boxes operating under this branch.")}</p>
                        </div>
                        <Button size="sm" onClick={() => setOpenDrawerModal(true)}>
                            {translate("+ Add Teller Drawer")}</Button>
                    </div>

                    {drawersLoading ? (
                        <div className="p-8"><Spinner /></div>
                    ) : drawers.length === 0 ? (
                        <Empty message="No teller drawers configured. Create one to assign till boxes to cashiers." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left">
                                <thead className="text-xs  bg-paper-3 text-muted border-b">
                                    <tr>
                                        <th className="px-4 py-3">{translate("Drawer Code")}</th>
                                        <th className="px-4 py-3">{translate("Drawer Name")}</th>
                                        <th className="px-4 py-3">{translate("Assigned Teller")}</th>
                                        <th className="px-4 py-3">{translate("Parent Vault")}</th>
                                        <th className="px-4 py-3">{translate("Currency")}</th>
                                        <th className="px-4 py-3">{translate("Current Balance")}</th>
                                        <th className="px-4 py-3">{translate("Min / Max Limit")}</th>
                                        <th className="px-4 py-3">{translate("Status")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Action")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {drawers.map((drawer) => {
                                        const assignedUser = drawer.assigned_user_id ? staffUserMap.get(drawer.assigned_user_id) : null;
                                        const parentVault = drawer.vault_id ? vaults.find((v) => v.id === drawer.vault_id) : null;
                                        return (
                                            <tr key={drawer.id} className="hover:bg-paper-3">
                                                <td className="px-4 py-3 font-mono font-bold text-xs">{drawer.code}</td>
                                                <td className="px-4 py-3 font-medium text-ink">{drawer.name}</td>
                                                <td className="px-4 py-3">
                                                    {assignedUser ? (
                                                        <div className="flex items-center gap-2">
                                                            <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center text-[10px] font-bold">
                                                                
                                                            </div>
                                                            <div>
                                                                <span className="text-xs font-semibold text-ink block">
                                                                    {assignedUser.employee_name || assignedUser.username}
                                                                </span>
                                                                <span className="text-[10px] text-muted block">
                                                                    @{assignedUser.username} {assignedUser.department_name ? `· ${assignedUser.department_name}` : translate("")}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200">
                                                            {translate("Unassigned Till")}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-xs text-ink-2">
                                                    {parentVault ? `${parentVault.name} (${parentVault.code})` : translate("—")}
                                                </td>
                                                <td className="px-4 py-3 font-semibold text-accent">{drawer.currency_code}</td>
                                                <td className="px-4 py-3 font-bold text-ink">
                                                    {Number(drawer.balance || 0).toLocaleString()} {drawer.currency_code}
                                                </td>
                                                <td className="px-4 py-3 text-xs text-ink-2">
                                                    {translate("Min:")}{' '}{Number(drawer.min_balance || 0).toLocaleString()} {translate("/ Max:")}{' '}{drawer.max_balance ? Number(drawer.max_balance).toLocaleString() : translate("∞")}
                                                </td>
                                                <td className="px-4 py-3">
                                                    <Badge color={drawer.is_active ? "green" : "gray"}>
                                                        {drawer.is_active ? translate("ACTIVE") : translate("INACTIVE")}
                                                    </Badge>
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    <Button size="sm" variant="ghost" onClick={() => openEditDrawer(drawer)}>{translate("Edit / Assign")}</Button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {/* TAB CONTENT: Staff */}
            {activeTab === "staff" && (
                <Card className="p-5 space-y-4">
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="text-base font-semibold text-ink">{translate("Assigned Branch Staff")}</h3>
                            <p className="text-xs text-muted">{translate("Bank officers, tellers, branch managers, and operational staff at this location.")}</p>
                        </div>
                        <Button size="sm" onClick={() => setOpenStaffModal(true)}>
                            {translate("+ Assign Employee")}</Button>
                    </div>

                    {employeesLoading ? (
                        <div className="p-8"><Spinner /></div>
                    ) : employees.length === 0 ? (
                        <Empty message="No personnel assigned to this branch yet." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left">
                                <thead className="text-xs  bg-paper-3 text-muted border-b">
                                    <tr>
                                        <th className="px-4 py-3">{translate("Employee #")}</th>
                                        <th className="px-4 py-3">{translate("Full Name")}</th>
                                        <th className="px-4 py-3">{translate("Job Title")}</th>
                                        <th className="px-4 py-3">{translate("National ID")}</th>
                                        <th className="px-4 py-3">{translate("Status")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {employees.map((emp) => (
                                        <tr key={emp.id} className="hover:bg-paper-3">
                                            <td className="px-4 py-3 font-mono font-bold text-xs">{emp.employee_number}</td>
                                            <td className="px-4 py-3 font-medium text-ink">
                                                {emp.f_name} {emp.l_name || ""}
                                            </td>
                                            <td className="px-4 py-3 text-ink-2 text-xs">{emp.job_title || "Staff Member"}</td>
                                            <td className="px-4 py-3 font-mono text-xs text-ink-2">{emp.national_identity || "—"}</td>
                                            <td className="px-4 py-3">
                                                <Badge color={emp.status_code === "ACTIVE" ? "green" : "gray"}>
                                                    {emp.status_code}
                                                </Badge>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {/* Edit Branch Modal */}
            <Modal
                open={openEditModal}
                title={translate("Edit Branch Settings")}
                onClose={() => setOpenEditModal(false)}
            >
                <form onSubmit={handleBranchSubmit} className="space-y-4">
                    {modalError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {modalError}
                        </div>
                    )}

                    <Field label={translate("Branch Code *")}>
                        <Input
                            value={branchForm.code}
                            onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value.toUpperCase() })}
                            required
                        />
                    </Field>

                    <Field label={translate("Branch Name *")}>
                        <Input
                            value={branchForm.name}
                            onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-4">
                        <Field label={translate("Status")}>
                            <Select
                                value={branchForm.status_code}
                                onChange={(e) => setBranchForm({ ...branchForm, status_code: e.target.value })}
                            >
                                {BRANCH_STATUS_OPTIONS.map((opt) => (
                                    <option key={opt.code} value={opt.code}>{translate(opt.label)}</option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Counter Operations State")}>
                            <div className="mt-2">
                                <label className="inline-flex items-center cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={branchForm.is_open}
                                        onChange={(e) => setBranchForm({ ...branchForm, is_open: e.target.checked })}
                                        className="rounded border-rule-2 text-accent focus:ring-accent w-4 h-4"
                                    />
                                    <span className="ml-2 text-xs font-medium text-ink-2">{translate("Open for service")}</span>
                                </label>
                            </div>
                        </Field>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenEditModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button type="submit" disabled={updateBranchMut.isPending}>
                            {updateBranchMut.isPending ? translate("Saving...") : translate("Save Changes")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Create Vault Modal */}
            <Modal
                open={openVaultModal}
                title={translate("Create Master Branch Cash Vault")}
                onClose={() => setOpenVaultModal(false)}
            >
                <form onSubmit={handleVaultSubmit} className="space-y-4">
                    {modalError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {modalError}
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-4">
                        <Field label={translate("Vault Code *")}>
                            <Input
                                placeholder={translate("e.g. VLT-01")}
                                value={vaultForm.code}
                                onChange={(e) => setVaultForm({ ...vaultForm, code: e.target.value.toUpperCase() })}
                                required
                            />
                        </Field>
                        <Field label={translate("Currency *")}>
                            <Select
                                value={vaultForm.currency_code}
                                onChange={(e) => setVaultForm({ ...vaultForm, currency_code: e.target.value })}
                                required
                            >
                                {currencies.map((c) => (
                                    <option key={c.id} value={c.code}>{c.code} - {c.name}</option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label={translate("Vault Name *")}>
                        <Input
                            placeholder={translate("e.g. Main Cash Safe RWF")}
                            value={vaultForm.name}
                            onChange={(e) => setVaultForm({ ...vaultForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label={translate("Initial Cash Balance / Fund Safe (Optional)")}>
                        <Input
                            type="number"
                            placeholder={translate("0.00")}
                            value={vaultForm.balance}
                            onChange={(e) => setVaultForm({ ...vaultForm, balance: e.target.value })}
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-4">
                        <Field label={translate("Minimum Balance")}>
                            <Input
                                type="number"
                                value={vaultForm.min_balance}
                                onChange={(e) => setVaultForm({ ...vaultForm, min_balance: e.target.value })}
                            />
                        </Field>
                        <Field label={translate("Maximum Balance (Optional)")}>
                            <Input
                                type="number"
                                placeholder={translate("No limit")}
                                value={vaultForm.max_balance}
                                onChange={(e) => setVaultForm({ ...vaultForm, max_balance: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenVaultModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button type="submit" disabled={createVaultMut.isPending}>
                            {createVaultMut.isPending ? translate("Creating...") : translate("Create Vault")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Edit / Fund Vault Safe Modal */}
            <Modal
                open={openEditVaultModal}
                title={`Edit & Fund Vault Safe: ${editingVault?.name || ""}`}
                onClose={() => setOpenEditVaultModal(false)}
            >
                <form onSubmit={handleEditVaultSubmit} className="space-y-4">
                    {modalError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {modalError}
                        </div>
                    )}

                    <Field label={translate("Safe / Vault Name *")}>
                        <Input
                            value={editVaultForm.name}
                            onChange={(e) => setEditVaultForm({ ...editVaultForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label={`Safe Cash Balance (${editingVault?.currency_code || "RWF"}) *`}>
                        <Input
                            type="number"
                            placeholder={translate("0.00")}
                            value={editVaultForm.balance}
                            onChange={(e) => setEditVaultForm({ ...editVaultForm, balance: e.target.value })}
                            required
                        />
                        <span className="text-[11px] text-muted mt-1 block">
                            {translate("Set or replenish the physical master safe cash reserves for teller float distributions.")}</span>
                    </Field>

                    <div className="grid grid-cols-2 gap-4">
                        <Field label={translate("Minimum Safe Balance")}>
                            <Input
                                type="number"
                                value={editVaultForm.min_balance}
                                onChange={(e) => setEditVaultForm({ ...editVaultForm, min_balance: e.target.value })}
                            />
                        </Field>
                        <Field label={translate("Maximum Safe Balance")}>
                            <Input
                                type="number"
                                placeholder={translate("No limit")}
                                value={editVaultForm.max_balance}
                                onChange={(e) => setEditVaultForm({ ...editVaultForm, max_balance: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                        <input
                            type="checkbox"
                            id="edit_vault_is_active"
                            checked={editVaultForm.is_active}
                            onChange={(e) => setEditVaultForm({ ...editVaultForm, is_active: e.target.checked })}
                            className="rounded text-accent focus:ring-accent"
                        />
                        <label htmlFor="edit_vault_is_active" className="text-sm font-medium text-ink-2">
                            {translate("Vault Safe is Active & Operational")}</label>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenEditVaultModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button type="submit" disabled={updateVaultMut.isPending}>
                            {updateVaultMut.isPending ? translate("Saving...") : translate("Save & Update Safe")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Create Drawer Modal */}
            <Modal
                open={openDrawerModal}
                title={translate("Create Teller Till / Drawer")}
                onClose={() => setOpenDrawerModal(false)}
            >
                <form onSubmit={handleDrawerSubmit} className="space-y-4">
                    {modalError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {modalError}
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-4">
                        <Field label={translate("Till Code *")}>
                            <Input
                                placeholder={translate("e.g. TILL-01")}
                                value={drawerForm.code}
                                onChange={(e) => setDrawerForm({ ...drawerForm, code: e.target.value.toUpperCase() })}
                                required
                            />
                        </Field>
                        <Field label={translate("Currency *")}>
                            <Select
                                value={drawerForm.currency_code}
                                onChange={(e) => setDrawerForm({ ...drawerForm, currency_code: e.target.value })}
                                required
                            >
                                {currencies.map((c) => (
                                    <option key={c.id} value={c.code}>{c.code} - {c.name}</option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label={translate("Drawer / Till Name *")}>
                        <Input
                            placeholder={translate("e.g. Counter 1 Cash Box")}
                            value={drawerForm.name}
                            onChange={(e) => setDrawerForm({ ...drawerForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label={translate("Assign Teller (Staff User)")}>
                        <Select
                            value={drawerForm.assigned_user_id}
                            onChange={(e) => setDrawerForm({ ...drawerForm, assigned_user_id: e.target.value })}
                        >
                            <option value="">{translate("-- No Teller Assigned (Unassigned Till) --")}</option>
                            {staffUsers.map((u) => (
                                <option key={u.id} value={u.id}>
                                    {u.employee_name || u.username} (@{u.username}) {u.department_name ? `· ${u.department_name}` : translate("")}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    {vaults.length > 0 && (
                        <Field label={translate("Linked Parent Vault (Optional)")}>
                            <Select
                                value={drawerForm.vault_id}
                                onChange={(e) => setDrawerForm({ ...drawerForm, vault_id: e.target.value })}
                            >
                                <option value="">{translate("Select Parent Vault...")}</option>
                                {vaults.map((v) => (
                                    <option key={v.id} value={v.id}>{v.name} ({v.code} - {v.currency_code})</option>
                                ))}
                            </Select>
                        </Field>
                    )}

                    <div className="grid grid-cols-2 gap-4">
                        <Field label={translate("Minimum Cash Limit")}>
                            <Input
                                type="number"
                                value={drawerForm.min_balance}
                                onChange={(e) => setDrawerForm({ ...drawerForm, min_balance: e.target.value })}
                            />
                        </Field>
                        <Field label={translate("Maximum Cash Limit")}>
                            <Input
                                type="number"
                                placeholder={translate("No limit")}
                                value={drawerForm.max_balance}
                                onChange={(e) => setDrawerForm({ ...drawerForm, max_balance: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenDrawerModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button type="submit" disabled={createDrawerMut.isPending}>
                            {createDrawerMut.isPending ? translate("Creating...") : translate("Create Drawer")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Edit / Reassign Drawer Modal */}
            <Modal
                open={openEditDrawerModal}
                title={`Edit / Reassign Till (${editingDrawer?.code || ""})`}
                onClose={() => setOpenEditDrawerModal(false)}
            >
                <form onSubmit={handleEditDrawerSubmit} className="space-y-4">
                    {modalError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {modalError}
                        </div>
                    )}

                    <Field label={translate("Drawer / Till Name *")}>
                        <Input
                            value={editDrawerForm.name}
                            onChange={(e) => setEditDrawerForm({ ...editDrawerForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label={translate("Assign Teller (Staff User)")}>
                        <Select
                            value={editDrawerForm.assigned_user_id}
                            onChange={(e) => setEditDrawerForm({ ...editDrawerForm, assigned_user_id: e.target.value })}
                        >
                            <option value="">{translate("-- No Teller Assigned (Unassigned Till) --")}</option>
                            {staffUsers.map((u) => (
                                <option key={u.id} value={u.id}>
                                    {u.employee_name || u.username} (@{u.username}) {u.department_name ? `· ${u.department_name}` : translate("")}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    {vaults.length > 0 && (
                        <Field label={translate("Linked Parent Vault")}>
                            <Select
                                value={editDrawerForm.vault_id}
                                onChange={(e) => setEditDrawerForm({ ...editDrawerForm, vault_id: e.target.value })}
                            >
                                <option value="">{translate("Select Parent Vault...")}</option>
                                {vaults.map((v) => (
                                    <option key={v.id} value={v.id}>{v.name} ({v.code} - {v.currency_code})</option>
                                ))}
                            </Select>
                        </Field>
                    )}

                    <div className="grid grid-cols-2 gap-4">
                        <Field label={translate("Minimum Cash Limit")}>
                            <Input
                                type="number"
                                value={editDrawerForm.min_balance}
                                onChange={(e) => setEditDrawerForm({ ...editDrawerForm, min_balance: e.target.value })}
                            />
                        </Field>
                        <Field label={translate("Maximum Cash Limit")}>
                            <Input
                                type="number"
                                placeholder={translate("No limit")}
                                value={editDrawerForm.max_balance}
                                onChange={(e) => setEditDrawerForm({ ...editDrawerForm, max_balance: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                        <input
                            type="checkbox"
                            id="edit_drawer_active"
                            checked={editDrawerForm.is_active}
                            onChange={(e) => setEditDrawerForm({ ...editDrawerForm, is_active: e.target.checked })}
                            className="rounded border-rule-2 text-accent focus:ring-accent"
                        />
                        <label htmlFor="edit_drawer_active" className="text-xs font-semibold text-ink-2">
                            {translate("Till is Active & Enabled for Counter Shift")}</label>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenEditDrawerModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button type="submit" disabled={updateDrawerMut.isPending}>
                            {updateDrawerMut.isPending ? translate("Saving...") : translate("Save Changes")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Create Staff Modal */}
            <Modal
                open={openStaffModal}
                title={translate("Assign Employee to Branch")}
                onClose={() => setOpenStaffModal(false)}
            >
                <form onSubmit={handleStaffSubmit} className="space-y-4">
                    {modalError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {modalError}
                        </div>
                    )}

                    <div className="grid grid-cols-2 gap-4">
                        <Field label={translate("Employee Number *")}>
                            <Input
                                placeholder={translate("e.g. EMP001")}
                                value={staffForm.employee_number}
                                onChange={(e) => setStaffForm({ ...staffForm, employee_number: e.target.value.toUpperCase() })}
                                required
                            />
                        </Field>
                        <Field label={translate("Job Title")}>
                            <Input
                                placeholder={translate("e.g. Senior Teller")}
                                value={staffForm.job_title}
                                onChange={(e) => setStaffForm({ ...staffForm, job_title: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <Field label={translate("First Name *")}>
                            <Input
                                placeholder={translate("First Name")}
                                value={staffForm.f_name}
                                onChange={(e) => setStaffForm({ ...staffForm, f_name: e.target.value })}
                                required
                            />
                        </Field>
                        <Field label={translate("Last Name")}>
                            <Input
                                placeholder={translate("Last Name")}
                                value={staffForm.l_name}
                                onChange={(e) => setStaffForm({ ...staffForm, l_name: e.target.value })}
                            />
                        </Field>
                    </div>

                    <Field label={translate("National Identity (16 digits)")}>
                        <Input
                            placeholder={translate("1199...")}
                            maxLength={16}
                            value={staffForm.national_identity}
                            onChange={(e) => setStaffForm({ ...staffForm, national_identity: e.target.value })}
                        />
                    </Field>

                    <div className="flex justify-end gap-3 pt-4 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenStaffModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button type="submit" disabled={createStaffMut.isPending}>
                            {createStaffMut.isPending ? translate("Assigning...") : translate("Assign Staff")}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
export default BranchDetailPage;
