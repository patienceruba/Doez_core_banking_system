import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../context";
import { InstitutionAPI } from "../api/institution";
import { RbacAPI } from "../api/rbac";
import type {
    DepartmentSummary,
    Permission,
    Employee,
    StaffUserDetail,
    UserEffectivePermissions,
} from "../api/type";
import { Button, Input, Select, Field, Badge, Modal } from "../components/ui";

// Color mappings for permission actions
const ACTION_COLORS: Record<string, { bg: string; text: string; border: string }> = {
    CREATE: { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
    APPROVE: { bg: "bg-blue-50", text: "text-blue-700", border: "border-blue-200" },
    REJECT: { bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200" },
    REQUEST: { bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200" },
    TRANSFER: { bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200" },
    ASSIGN: { bg: "bg-violet-50", text: "text-violet-700", border: "border-violet-200" },
    UNASSIGN: { bg: "bg-slate-100", text: "text-slate-700", border: "border-slate-300" },
    DISBURSE: { bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200" },
    REPAY: { bg: "bg-teal-50", text: "text-teal-700", border: "border-teal-200" },
    UPDATE: { bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200" },
    DELETE: { bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200" },
    EXECUTE: { bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-200" },
    CLOSE: { bg: "bg-orange-50", text: "text-orange-700", border: "border-orange-200" },
    VIEW: { bg: "bg-slate-50", text: "text-slate-600", border: "border-slate-200" },
    VIEW_OTHERS: { bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-200" },
};

// Preset Banking Templates for quick one-click bundle assignment
const PRESET_TEMPLATES: Array<{
    name: string;
    icon: string;
    description: string;
    keywords: string[];
}> = [
        {
            name: "Branch Management & Vault Supervision",
            icon: "🏛️",
            description: "Dual-control approvals, vault float transfers, teller drawer assignments, cash limits & reconciliation authorizations.",
            keywords: ["MANAGEMENT", "VAULT", "DRAWER", "VAULTTRANSFER", "SUPERVISOR", "AUTHORIZE", "LIMIT", "VIEW_OTHERS", "CONVERTER", "GL", "CURRENCY", "ACCOUNTING", "DASHBOARD", "TELLER_CASHSESSION_APPROVE", "TELLER_CASHIN_APPROVE", "TELLER_CASHOUT_APPROVE", "TELLER_CASHTRANSFER_APPROVE", "TRANSACTION_DEPOSIT_APPROVE", "TRANSACTION_WITHDRAWAL_APPROVE", "TRANSACTION_TRANSFER_APPROVE"],
        },
        {
            name: "Teller & Cash Counter Desk",
            icon: "🏧",
            description: "Counter deposits, cash withdrawals, till balancing, vault transfer requests, bureau FX & client verification.",
            keywords: ["TELLER", "CASH", "EXCHANGE", "DEPOSIT", "WITHDRAWAL", "DRAWER", "VAULTTRANSFER", "CONVERTER", "FXCONVERT", "CURRENCY_CONVERTER", "CURRENCY_FXCONVERT", "CURRENCY_EXCHANGERATE_VIEW"],
        },
        {
            name: "Credit & Loan Committee",
            icon: "💳",
            description: "Loan applications, credit risk scoring, collateral, approvals, schedule management & disbursements.",
            keywords: ["LOAN", "CREDIT", "COLLATERAL", "DISBURSE", "REPAY", "PROVISIONING", "DASHBOARD"],
        },
        {
            name: "Branch Operations & CASA",
            icon: "🏢",
            description: "Customer onboarding, KYC review, CASA account opening, freezes, signatories & balance checks.",
            keywords: ["ACCOUNT", "CLIENT", "CUSTOMER", "KYC", "SAVINGS", "DASHBOARD"],
        },
        {
            name: "Finance, Treasury & GL",
            icon: "📊",
            description: "Chart of Accounts, journal postings, trial balance, ledger reconciliation & End-of-Day EOD.",
            keywords: ["GL", "GENERAL_LEDGER", "JOURNAL", "RECONCILIATION", "EOD", "CURRENCY", "CONVERTER", "FXCONVERT", "PROVISIONING", "ACCOUNTING", "CHARTOFACCOUNT", "TRIAL_BALANCE", "DASHBOARD"],
        },
        {
            name: "Audit, Risk & Compliance",
            icon: "🛡️",
            description: "Read-only access across all operational records, audit logging, KYC monitoring & fraud checks.",
            keywords: ["VIEW", "AUDIT", "REPORT", "INSPECT", "DASHBOARD"],
        },
    ];

export const PermissionsPage: React.FC = () => {
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const { user } = useAuth();

    // ── STATE ──
    const [selectedInstId, setSelectedInstId] = useState<string>("");
    const [selectedDeptId, setSelectedDeptId] = useState<string>("");
    const [searchTerm, setSearchTerm] = useState<string>("");
    const [selectedModuleFilter, setSelectedModuleFilter] = useState<string>("ALL");
    const [selectedActionFilter, setSelectedActionFilter] = useState<string>("ALL");
    const [showOnlyGranted, setShowOnlyGranted] = useState<boolean>(false);

    // Modals
    const [showCreateDeptModal, setShowCreateDeptModal] = useState<boolean>(false);
    const [newDeptName, setNewDeptName] = useState<string>("");
    const [newDeptParentId, setNewDeptParentId] = useState<string>("");
    const [newDeptExpiryMinutes, setNewDeptExpiryMinutes] = useState<number>(60);

    const [showEditDeptModal, setShowEditDeptModal] = useState<boolean>(false);
    const [editDeptName, setEditDeptName] = useState<string>("");
    const [editDeptParentId, setEditDeptParentId] = useState<string>("");
    const [editDeptExpiryMinutes, setEditDeptExpiryMinutes] = useState<number>(60);

    const [showCloneModal, setShowCloneModal] = useState<boolean>(false);
    const [cloneSourceDeptId, setCloneSourceDeptId] = useState<string>("");

    const [showAssignStaffModal, setShowAssignStaffModal] = useState<boolean>(false);
    const [selectedStaffUserIds, setSelectedStaffUserIds] = useState<string[]>([]);
    const [staffAssignFilter, setStaffAssignFilter] = useState<string>("");

    // Staff Inspector
    const [selectedInspectorUserId, setSelectedInspectorUserId] = useState<string>("");
    const [inspectorSearchQuery, setInspectorSearchQuery] = useState<string>("");

    // ── 1. INSTITUTIONS ──
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    React.useEffect(() => {
        if (!selectedInstId && institutions.length > 0) {
            if (user?.institution_id && institutions.some((i) => i.id === user.institution_id)) {
                setSelectedInstId(user.institution_id);
            } else {
                setSelectedInstId(institutions[0].id);
            }
        }
    }, [institutions, selectedInstId, user?.institution_id]);

    // ── 2. DEPARTMENTS ──
    const { data: departments = [], isLoading: isLoadingDepts } = useQuery({
        queryKey: ["rbacDepartments", selectedInstId],
        queryFn: () => (selectedInstId ? RbacAPI.listDepartments(selectedInstId) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    React.useEffect(() => {
        if (departments.length > 0 && (!selectedDeptId || !departments.some((d) => d.id === selectedDeptId))) {
            setSelectedDeptId(departments[0].id);
        }
    }, [departments, selectedDeptId]);

    const activeDepartment = useMemo(
        () => departments.find((d) => d.id === selectedDeptId) || null,
        [departments, selectedDeptId]
    );

    // ── 3. ALL SYSTEM PERMISSIONS CATALOGUE ──
    const { data: allPermissions = [], isLoading: isLoadingPerms } = useQuery({
        queryKey: ["allPermissions"],
        queryFn: () => RbacAPI.listPermissions({ limit: 1000 }),
    });

    // ── 4. CURRENT DEPARTMENT'S GRANTED PERMISSIONS ──
    const { data: deptPermissions = [], isLoading: isLoadingDeptPerms } = useQuery({
        queryKey: ["deptPermissions", selectedDeptId],
        queryFn: () => (selectedDeptId ? RbacAPI.getDepartmentPermissions(selectedDeptId) : Promise.resolve([])),
        enabled: !!selectedDeptId,
    });

    const deptPermissionIdSet = useMemo(
        () => new Set(deptPermissions.map((p) => p.id)),
        [deptPermissions]
    );

    // ── 5. STAFF & EMPLOYEES IN INSTITUTION ──
    const { data: staffUsers = [] } = useQuery({
        queryKey: ["staffUsers", selectedInstId],
        queryFn: () => (selectedInstId ? InstitutionAPI.listStaffUsers(selectedInstId) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    const { data: rawEmployees = [] } = useQuery({
        queryKey: ["institutionEmployees", selectedInstId],
        queryFn: () => (selectedInstId ? InstitutionAPI.listEmployees(selectedInstId) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    const allStaffMembers = useMemo(() => {
        const list: Array<{
            id: string;
            employee_id: string;
            user_id?: string | null;
            full_name: string;
            f_name: string;
            l_name?: string | null;
            username: string;
            employee_number: string;
            job_title?: string | null;
            department_id?: string | null;
            department_name?: string | null;
            is_user: boolean;
        }> = [];

        const seenEmpIds = new Set<string>();

        // 1. Add from staffUsers (accounts with login)
        staffUsers.forEach((u) => {
            if (u.employee_id) seenEmpIds.add(u.employee_id);
            list.push({
                id: u.id,
                employee_id: u.employee_id || u.id,
                user_id: u.id,
                full_name: u.full_name || `${u.f_name} ${u.l_name || ""}`.trim(),
                f_name: u.f_name,
                l_name: u.l_name,
                username: u.username,
                employee_number: u.employee_number,
                job_title: u.job_title,
                department_id: u.department_id,
                department_name: u.department_name,
                is_user: true,
            });
        });

        // 2. Add from rawEmployees (registered staff who might not have a login account yet)
        rawEmployees.forEach((emp) => {
            if (!seenEmpIds.has(emp.id)) {
                seenEmpIds.add(emp.id);
                const dept = departments.find((d) => d.id === emp.department_id);
                list.push({
                    id: emp.id,
                    employee_id: emp.id,
                    user_id: null,
                    full_name: `${emp.f_name} ${emp.l_name || ""}`.trim(),
                    f_name: emp.f_name,
                    l_name: emp.l_name,
                    username: emp.employee_number.toLowerCase(),
                    employee_number: emp.employee_number,
                    job_title: emp.job_title,
                    department_id: emp.department_id,
                    department_name: dept?.name || null,
                    is_user: false,
                });
            }
        });

        return list;
    }, [staffUsers, rawEmployees, departments]);

    const activeDeptStaff = useMemo(() => {
        if (!selectedDeptId) return [];
        return allStaffMembers.filter((s) => s.department_id === selectedDeptId);
    }, [allStaffMembers, selectedDeptId]);

    const unassignedStaff = useMemo(() => {
        return allStaffMembers.filter((s) => !s.department_id);
    }, [allStaffMembers]);

    // ── 6. STAFF EFFECTIVE PERMISSIONS INSPECTOR ──
    const { data: userEffectivePerms, isLoading: isLoadingEffective } = useQuery({
        queryKey: ["userEffectivePerms", selectedInspectorUserId],
        queryFn: () =>
            selectedInspectorUserId
                ? RbacAPI.getUserEffectivePermissions(selectedInspectorUserId)
                : Promise.resolve(null),
        enabled: !!selectedInspectorUserId,
    });

    // ── DERIVED MODULES & ACTIONS FOR FILTERS ──
    const availableModules = useMemo(() => {
        const set = new Set<string>();
        allPermissions.forEach((p) => {
            if (p.module) set.add(p.module.toUpperCase());
        });
        return Array.from(set).sort();
    }, [allPermissions]);

    const availableActions = useMemo(() => {
        const set = new Set<string>();
        allPermissions.forEach((p) => {
            if (p.action) set.add(p.action.toUpperCase());
        });
        return Array.from(set).sort();
    }, [allPermissions]);

    // ── FILTERED PERMISSIONS MATRIX ──
    const filteredPermissions = useMemo(() => {
        const search = searchTerm.toLowerCase().trim();
        return allPermissions.filter((p) => {
            const matchesSearch =
                !search ||
                p.code.toLowerCase().includes(search) ||
                p.name.toLowerCase().includes(search) ||
                (p.resource && p.resource.toLowerCase().includes(search));

            const matchesModule =
                selectedModuleFilter === "ALL" ||
                (p.module && p.module.toUpperCase() === selectedModuleFilter);

            const matchesAction =
                selectedActionFilter === "ALL" ||
                (p.action && p.action.toUpperCase() === selectedActionFilter);

            const isGranted = deptPermissionIdSet.has(p.id);
            const matchesGrantedOnly = !showOnlyGranted || isGranted;

            return matchesSearch && matchesModule && matchesAction && matchesGrantedOnly;
        });
    }, [
        allPermissions,
        searchTerm,
        selectedModuleFilter,
        selectedActionFilter,
        showOnlyGranted,
        deptPermissionIdSet,
    ]);

    // Group filtered permissions by module for clear visual hierarchy
    const groupedPermissions = useMemo(() => {
        const groups = new Map<string, Permission[]>();
        filteredPermissions.forEach((p) => {
            const mod = p.module || "GENERAL";
            if (!groups.has(mod)) groups.set(mod, []);
            groups.get(mod)!.push(p);
        });
        return groups;
    }, [filteredPermissions]);

    // ── MUTATIONS ──
    const grantPermsMutation = useMutation({
        mutationFn: (permissionIds: string[]) => {
            if (!selectedDeptId) throw new Error("No department selected");
            return RbacAPI.grantDepartmentPermissions(selectedDeptId, permissionIds);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["deptPermissions", selectedDeptId] });
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments", selectedInstId] });
            queryClient.invalidateQueries({ queryKey: ["userEffectivePerms"] });
        },
    });

    const revokePermsMutation = useMutation({
        mutationFn: (permissionIds: string[]) => {
            if (!selectedDeptId) throw new Error("No department selected");
            return RbacAPI.revokeDepartmentPermissions(selectedDeptId, permissionIds);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["deptPermissions", selectedDeptId] });
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments", selectedInstId] });
            queryClient.invalidateQueries({ queryKey: ["userEffectivePerms"] });
        },
    });

    const revokeAllMutation = useMutation({
        mutationFn: () => {
            if (!selectedDeptId) throw new Error("No department selected");
            return RbacAPI.revokeAllDepartmentPermissions(selectedDeptId);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["deptPermissions", selectedDeptId] });
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments", selectedInstId] });
            queryClient.invalidateQueries({ queryKey: ["userEffectivePerms"] });
        },
    });

    const cloneMutation = useMutation({
        mutationFn: (sourceDeptId: string) => {
            if (!selectedDeptId) throw new Error("Target department not selected");
            return RbacAPI.cloneDepartmentPermissions(selectedDeptId, sourceDeptId);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["deptPermissions", selectedDeptId] });
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments", selectedInstId] });
            setShowCloneModal(false);
        },
    });

    const createDeptMutation = useMutation({
        mutationFn: (payload: { name: string; parent_id?: string | null; token_expiry_minutes?: number }) => {
            if (!selectedInstId) throw new Error("No institution selected");
            return RbacAPI.createDepartment({
                institution_id: selectedInstId,
                name: payload.name,
                parent_department_id: payload.parent_id || null,
                token_expiry_minutes: payload.token_expiry_minutes || 60,
            });
        },
        onSuccess: (created) => {
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments", selectedInstId] });
            setSelectedDeptId(created.id);
            setShowCreateDeptModal(false);
            setNewDeptName("");
            setNewDeptParentId("");
            setNewDeptExpiryMinutes(60);
        },
    });

    const updateDeptMutation = useMutation({
        mutationFn: (payload: { name: string; parent_id?: string | null; token_expiry_minutes: number }) => {
            if (!selectedDeptId) throw new Error("No department selected");
            return RbacAPI.updateDepartment(selectedDeptId, {
                name: payload.name,
                parent_department_id: payload.parent_id || null,
                token_expiry_minutes: payload.token_expiry_minutes,
            });
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments", selectedInstId] });
            queryClient.invalidateQueries({ queryKey: ["deptPermissions", selectedDeptId] });
            setShowEditDeptModal(false);
        },
    });

    const handleOpenEditDept = () => {
        if (!activeDepartment) return;
        setEditDeptName(activeDepartment.name);
        setEditDeptParentId(activeDepartment.parent_department_id || "");
        setEditDeptExpiryMinutes(activeDepartment.token_expiry_minutes || 60);
        setShowEditDeptModal(true);
    };

    const seedPermissionsMutation = useMutation({
        mutationFn: () => RbacAPI.seedPermissions(),
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: ["allPermissions"] });
            queryClient.invalidateQueries({ queryKey: ["deptPermissions"] });
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments"] });
            alert(`✅ Synchronized ${data.inserted} new permissions from CSV (Total in CSV: ${data.total_in_csv})`);
        },
    });

    const seedDepartmentsMutation = useMutation({
        mutationFn: () => {
            if (!selectedInstId) throw new Error("No institution selected");
            return RbacAPI.seedDepartments(selectedInstId);
        },
        onSuccess: (depts) => {
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments", selectedInstId] });
            queryClient.invalidateQueries({ queryKey: ["deptPermissions"] });
            queryClient.invalidateQueries({ queryKey: ["allPermissions"] });
            if (depts && depts.length > 0) {
                setSelectedDeptId(depts[0].id);
            }
        },
    });

    const assignStaffMutation = useMutation({
        mutationFn: async (targetStaffIds: string[]) => {
            if (!selectedDeptId) return;
            const toAdd = allStaffMembers.filter((s) => targetStaffIds.includes(s.id) && s.department_id !== selectedDeptId);
            const toRemove = allStaffMembers.filter((s) => !targetStaffIds.includes(s.id) && s.department_id === selectedDeptId);

            const promises = [
                ...toAdd.map((s) => {
                    if (s.is_user && s.user_id) {
                        return InstitutionAPI.updateStaffUser(s.user_id, { department_id: selectedDeptId });
                    } else {
                        return InstitutionAPI.updateEmployee(s.employee_id, { department_id: selectedDeptId });
                    }
                }),
                ...toRemove.map((s) => {
                    if (s.is_user && s.user_id) {
                        return InstitutionAPI.updateStaffUser(s.user_id, { department_id: null });
                    } else {
                        return InstitutionAPI.updateEmployee(s.employee_id, { department_id: null });
                    }
                }),
            ];
            await Promise.all(promises);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["staffUsers", selectedInstId] });
            queryClient.invalidateQueries({ queryKey: ["institutionEmployees", selectedInstId] });
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments", selectedInstId] });
            setShowAssignStaffModal(false);
        },
    });

    // ── HANDLERS ──
    const handleTogglePermission = (permission: Permission) => {
        const isCurrentlyGranted = deptPermissionIdSet.has(permission.id);
        if (isCurrentlyGranted) {
            revokePermsMutation.mutate([permission.id]);
        } else {
            grantPermsMutation.mutate([permission.id]);
        }
    };

    const handleGrantModuleAll = (permsInModule: Permission[]) => {
        const ungrantedIds = permsInModule
            .filter((p) => !deptPermissionIdSet.has(p.id))
            .map((p) => p.id);
        if (ungrantedIds.length > 0) {
            grantPermsMutation.mutate(ungrantedIds);
        }
    };

    const handleRevokeModuleAll = (permsInModule: Permission[]) => {
        const grantedIds = permsInModule
            .filter((p) => deptPermissionIdSet.has(p.id))
            .map((p) => p.id);
        if (grantedIds.length > 0) {
            revokePermsMutation.mutate(grantedIds);
        }
    };

    const handleApplyPresetTemplate = (template: (typeof PRESET_TEMPLATES)[0]) => {
        const matchingPerms = allPermissions.filter((p) => {
            const fullText = `${p.module} ${p.resource || ""} ${p.action || ""} ${p.code}`.toUpperCase();
            return template.keywords.some((k) => fullText.includes(k));
        });
        const permIds = matchingPerms.map((p) => p.id);
        if (permIds.length > 0) {
            grantPermsMutation.mutate(permIds);
        }
    };

    return (
        <div className="p-4 sm:p-6 w-full max-w-[1600px] mx-auto space-y-6">
            {/* ═══════════════════ 1. TOP HEADER & CONTEXT ═══════════════════ */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
                <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-xl shadow-xs">
                            🛡️
                        </div>
                        <div>
                            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
                                Department Permissions & Access Control
                            </h1>
                            <p className="text-xs text-slate-500">
                                Permissions are assigned directly to <strong>Departments</strong>. All staff members in a department automatically inherit and execute operational capabilities based on department authorization.
                            </p>
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {institutions.length > 1 && (
                        <div className="w-60">
                            <Select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                                className="font-semibold text-xs py-2 bg-slate-50"
                            >
                                {institutions.map((inst) => (
                                    <option key={inst.id} value={inst.id}>
                                        🏛️ {inst.name}
                                    </option>
                                ))}
                            </Select>
                        </div>
                    )}

                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={seedDepartmentsMutation.isPending || !selectedInstId}
                        onClick={() => seedDepartmentsMutation.mutate()}
                        className="text-xs font-bold gap-1.5 bg-indigo-50 text-indigo-800 border border-indigo-300 hover:bg-indigo-100"
                    >
                        {seedDepartmentsMutation.isPending ? "Provisioning..." : "⚡ Provision Standard Departments"}
                    </Button>

                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={seedPermissionsMutation.isPending}
                        onClick={() => seedPermissionsMutation.mutate()}
                        className="text-xs font-bold gap-1.5 bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100"
                    >
                        {seedPermissionsMutation.isPending ? "Syncing..." : "⚡ Sync CSV Permissions"}
                    </Button>

                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowCloneModal(true)}
                        disabled={!activeDepartment || departments.length < 2}
                        className="text-xs font-bold gap-1.5"
                    >
                        📑 Clone Template
                    </Button>

                    <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => setShowCreateDeptModal(true)}
                        className="text-xs font-bold gap-1.5 bg-indigo-600 hover:bg-indigo-700 shadow-xs"
                    >
                        + New Department
                    </Button>
                </div>
            </div>

            {/* ═══════════════════ 2. KEY STATS PILLS ═══════════════════ */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Total CBS Permissions</span>
                        <div className="text-lg font-black text-slate-800">
                            {isLoadingPerms ? (
                                <span className="text-slate-400 text-sm font-normal animate-pulse">Loading...</span>
                            ) : (
                                allPermissions.length
                            )}
                        </div>
                    </div>
                    <span className="text-xl">📜</span>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Active Departments</span>
                        <div className="text-lg font-black text-indigo-700">
                            {isLoadingDepts ? (
                                <span className="text-slate-400 text-sm font-normal animate-pulse">Loading...</span>
                            ) : (
                                departments.length
                            )}
                        </div>
                    </div>
                    <span className="text-xl">🏢</span>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                            {activeDepartment?.name || "Selected Dept"} Grants
                        </span>
                        <div className="text-lg font-black text-emerald-700">
                            {isLoadingDeptPerms || isLoadingPerms ? (
                                <span className="text-slate-400 text-sm font-normal animate-pulse">Loading...</span>
                            ) : (
                                `${deptPermissions.length} / ${allPermissions.length}`
                            )}
                        </div>
                    </div>
                    <span className="text-xl">🔑</span>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
                    <div className="min-w-0 pr-2">
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider truncate block" title={activeDepartment ? `${activeDepartment.name} Staff` : "Dept Inheriting Staff"}>
                            {activeDepartment ? `${activeDepartment.name} Staff` : "Dept Inheriting Staff"}
                        </span>
                        <div className="text-lg font-black text-slate-800 flex items-center gap-2 flex-wrap">
                            <span>{activeDeptStaff.length} Members</span>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    setSelectedStaffUserIds(activeDeptStaff.map((s) => s.id));
                                    setShowAssignStaffModal(true);
                                }}
                                className="text-[11px] h-6 px-2 py-0 font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100"
                                title="Assign / Reassign staff to this department"
                            >
                                ⚙️ Assign / Manage Staff
                            </Button>
                        </div>
                    </div>
                    <span className="text-xl flex-shrink-0">👥</span>
                </div>
            </div>

            {/* ═══════════════════ 3. MAIN 3-COLUMN WORKSTATION ═══════════════════ */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* ────────────────── COLUMN 1: DEPARTMENTS SIDEBAR (3 cols) ────────────────── */}
                <div className="lg:col-span-3 space-y-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                            <span className="font-extrabold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                🏢 Departments ({departments.length})
                            </span>
                            <span className="text-[10px] text-slate-500 font-semibold">
                                👥 {staffUsers.length} Total Staff
                            </span>
                        </div>

                        {/* Department Cards List */}
                        <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
                            {departments.map((dept) => {
                                const isSelected = dept.id === selectedDeptId;
                                const staffCount = staffUsers.filter((s) => s.department_id === dept.id).length;

                                return (
                                    <div
                                        key={dept.id}
                                        onClick={() => setSelectedDeptId(dept.id)}
                                        className={`p-3 rounded-xl border cursor-pointer transition flex flex-col justify-between gap-2 ${isSelected
                                            ? "bg-indigo-50/80 border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs"
                                            : "bg-white hover:bg-slate-50 border-slate-200"
                                            }`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="font-bold text-slate-900 text-xs line-clamp-2 leading-tight" title={dept.name}>
                                                {dept.name}
                                            </span>
                                            {isSelected && (
                                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-600 text-white flex-shrink-0">
                                                    ACTIVE
                                                </span>
                                            )}
                                        </div>

                                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-100/80">
                                            <span className="text-slate-500 flex items-center gap-1">
                                                👥 <strong>{staffCount}</strong> staff
                                            </span>
                                            <div className="flex items-center gap-1">
                                                <span className="font-bold px-1.5 py-0.2 rounded-full text-[10px] bg-amber-50 text-amber-700 border border-amber-200" title={`User session token expires in ${dept.token_expiry_minutes || 60} minutes`}>
                                                    ⏱️ {dept.token_expiry_minutes || 60}m
                                                </span>
                                                <span className={`font-bold px-1.5 py-0.2 rounded-full text-[10px] ${dept.permission_count > 0 ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"
                                                    }`}>
                                                    🔑 {dept.permission_count} Perms
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}

                            {departments.length === 0 && !isLoadingDepts && (
                                <div className="p-5 text-center bg-slate-50 rounded-xl border border-dashed border-slate-300 space-y-3">
                                    <div className="text-2xl">🏢</div>
                                    <div>
                                        <div className="text-xs font-bold text-slate-800">No departments registered yet</div>
                                        <p className="text-[11px] text-slate-500 mt-1">
                                            Initialize standard banking departments (Teller, Branch Management, Credit & Lending, CASA, Finance & GL, Audit, IT) with pre-configured RBAC bundles.
                                        </p>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="primary"
                                        size="sm"
                                        disabled={seedDepartmentsMutation.isPending || !selectedInstId}
                                        onClick={() => seedDepartmentsMutation.mutate()}
                                        className="w-full text-xs font-bold bg-indigo-600 hover:bg-indigo-700 shadow-xs"
                                    >
                                        {seedDepartmentsMutation.isPending ? "Provisioning..." : "⚡ Seed Standard Banking Departments"}
                                    </Button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Department Staff Roster Card */}
                    {activeDepartment && (
                        <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-4 space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                                <span className="font-extrabold text-[11px] text-slate-700 uppercase tracking-wider">
                                    👥 Inheriting Staff ({activeDeptStaff.length})
                                </span>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setSelectedStaffUserIds(activeDeptStaff.map((s) => s.id));
                                        setShowAssignStaffModal(true);
                                    }}
                                    className="text-[10px] h-5 px-1.5 py-0 font-bold text-indigo-700 hover:bg-indigo-100"
                                >
                                    + Assign Staff
                                </Button>
                            </div>

                            <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                {activeDeptStaff.map((staff) => (
                                    <div
                                        key={staff.id}
                                        className="p-2 bg-white rounded-lg border border-slate-200 text-xs flex items-center justify-between"
                                    >
                                        <div>
                                            <div className="font-bold text-slate-800">
                                                {staff.full_name || `${staff.f_name} ${staff.l_name || ""}`}
                                            </div>
                                            <div className="text-[10px] text-slate-400">
                                                {staff.job_title || "Staff"} • @{staff.username} • #{staff.employee_number}
                                            </div>
                                        </div>
                                        <Badge color="green">INHERITING</Badge>
                                    </div>
                                ))}

                                {activeDeptStaff.length === 0 && (
                                    <div className="py-3 px-2 text-center text-slate-500 text-xs space-y-2">
                                        <p className="text-[11px] text-slate-500">
                                            No employees currently assigned to <strong>{activeDepartment.name}</strong>.
                                        </p>
                                        {staffUsers.length > 0 && (
                                            <p className="text-[10px] text-slate-400">
                                                ({staffUsers.length} staff registered in institution, {unassignedStaff.length} unassigned)
                                            </p>
                                        )}
                                        <Button
                                            type="button"
                                            variant="primary"
                                            size="sm"
                                            onClick={() => {
                                                setSelectedStaffUserIds(activeDeptStaff.map((s) => s.id));
                                                setShowAssignStaffModal(true);
                                            }}
                                            className="w-full text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs"
                                        >
                                            👥 Assign Staff to {activeDepartment.name}
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Quick Preset Templates Card */}
                    <div className="bg-gradient-to-br from-indigo-900 to-slate-900 text-white rounded-2xl p-4 shadow-md space-y-3">
                        <div>
                            <span className="text-[10px] uppercase font-bold text-indigo-300 tracking-wider block">
                                Quick One-Click Presets
                            </span>
                            <h3 className="font-extrabold text-xs text-white">Banking Role Bundles</h3>
                        </div>
                        <p className="text-[11px] text-slate-300">
                            Apply industry-standard CBS permissions package to <strong>{activeDepartment?.name || "department"}</strong>:
                        </p>

                        <div className="space-y-1.5">
                            {PRESET_TEMPLATES.map((tmpl) => (
                                <button
                                    key={tmpl.name}
                                    type="button"
                                    disabled={!activeDepartment || grantPermsMutation.isPending}
                                    onClick={() => handleApplyPresetTemplate(tmpl)}
                                    className="w-full text-left p-2 rounded-xl bg-white/10 hover:bg-white/20 transition border border-white/10 text-xs flex items-center justify-between group disabled:opacity-50"
                                >
                                    <div className="flex items-center gap-2">
                                        <span>{tmpl.icon}</span>
                                        <span className="font-semibold text-slate-200 group-hover:text-white text-[11px]">
                                            {tmpl.name}
                                        </span>
                                    </div>
                                    <span className="text-[10px] text-indigo-300 font-bold">Apply ➔</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* ────────────────── COLUMN 2: PERMISSION MATRIX WORKSPACE (6 cols) ────────────────── */}
                <div className="lg:col-span-6 space-y-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                        {/* Active Department Banner */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                            <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xl">🏢</span>
                                    <h2 className="text-base font-extrabold text-slate-900">
                                        {activeDepartment?.name || "Select a Department"}
                                    </h2>
                                    {activeDepartment && (
                                        <button
                                            type="button"
                                            onClick={handleOpenEditDept}
                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition shadow-2xs cursor-pointer"
                                            title="Click to edit token expiration parameter"
                                        >
                                            ⏱️ Token Expiry: <strong>{activeDepartment.token_expiry_minutes || 60}m</strong> ✎
                                        </button>
                                    )}
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Configuring access matrix and token lifecycle. Staff tokens expire after {activeDepartment?.token_expiry_minutes || 60} minutes. Changes affect all {activeDeptStaff.length} staff members.
                                </p>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={!activeDepartment}
                                    onClick={handleOpenEditDept}
                                    className="text-xs font-bold bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-300 shadow-2xs gap-1"
                                    title="Configure department name and token expiration timeout"
                                >
                                    ⚙️ Expiry & Policy
                                </Button>
                                <Button
                                    type="button"
                                    variant="danger"
                                    size="sm"
                                    disabled={!activeDepartment || deptPermissions.length === 0 || revokeAllMutation.isPending}
                                    onClick={() => {
                                        if (window.confirm(`Revoke all ${deptPermissions.length} permissions from ${activeDepartment?.name}?`)) {
                                            revokeAllMutation.mutate();
                                        }
                                    }}
                                    className="text-xs font-bold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-300 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                                >
                                    Revoke All
                                </Button>
                            </div>
                        </div>

                        {/* Search & Filtering Toolbar */}
                        <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                                <div className="sm:col-span-6">
                                    <Input
                                        placeholder="🔍 Search permission name, code (e.g. DEPOSIT, APPROVE)..."
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        className="text-xs py-2 w-full"
                                    />
                                </div>

                                <div className="sm:col-span-3">
                                    <Select
                                        value={selectedModuleFilter}
                                        onChange={(e) => setSelectedModuleFilter(e.target.value)}
                                        className="text-xs py-2 font-medium w-full"
                                    >
                                        <option value="ALL">📦 All Modules</option>
                                        {availableModules.map((m) => (
                                            <option key={m} value={m}>
                                                {m}
                                            </option>
                                        ))}
                                    </Select>
                                </div>

                                <div className="sm:col-span-3">
                                    <Select
                                        value={selectedActionFilter}
                                        onChange={(e) => setSelectedActionFilter(e.target.value)}
                                        className="text-xs py-2 font-medium w-full"
                                    >
                                        <option value="ALL">⚡ All Actions</option>
                                        {availableActions.map((a) => (
                                            <option key={a} value={a}>
                                                {a}
                                            </option>
                                        ))}
                                    </Select>
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100">
                                <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-semibold">
                                    <input
                                        type="checkbox"
                                        checked={showOnlyGranted}
                                        onChange={(e) => setShowOnlyGranted(e.target.checked)}
                                        className="rounded text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <span>Show only granted permissions for this department</span>
                                </label>

                                <span className="text-slate-400 text-[11px] whitespace-nowrap">
                                    Showing <strong>{filteredPermissions.length}</strong> of {allPermissions.length} permissions
                                </span>
                            </div>
                        </div>

                        {/* Grouped Permissions Matrix */}
                        <div className="space-y-4 max-h-[700px] overflow-y-auto pr-1">
                            {Array.from(groupedPermissions.entries()).map(([moduleName, permsInModule]) => {
                                const grantedInModCount = permsInModule.filter((p) => deptPermissionIdSet.has(p.id)).length;
                                const isAllGranted = grantedInModCount === permsInModule.length;
                                const sidebarViewPerm = permsInModule.find(
                                    (p) => p.code.toUpperCase() === `VIEW_${moduleName.toUpperCase()}`
                                );
                                const isSidebarVisible = sidebarViewPerm ? deptPermissionIdSet.has(sidebarViewPerm.id) : false;

                                return (
                                    <div
                                        key={moduleName}
                                        className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-2xs"
                                    >
                                        {/* Module Accordion / Header */}
                                        <div className="bg-slate-50/80 px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <span className="font-black text-xs text-slate-800 tracking-wide uppercase">
                                                    📦 {moduleName}
                                                </span>
                                                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-100 text-indigo-700">
                                                    {grantedInModCount} / {permsInModule.length} Granted
                                                </span>
                                                {sidebarViewPerm && (
                                                    <button
                                                        type="button"
                                                        disabled={grantPermsMutation.isPending || revokePermsMutation.isPending}
                                                        onClick={() => handleTogglePermission(sidebarViewPerm)}
                                                        title={sidebarViewPerm.name}
                                                        className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold border transition cursor-pointer disabled:opacity-40 ${
                                                            isSidebarVisible
                                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                                                : "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200"
                                                        }`}
                                                    >
                                                        {isSidebarVisible ? `👁️ View ${moduleName} (Sidebar ON)` : `🚫 View ${moduleName} (Sidebar OFF)`}
                                                    </button>
                                                )}
                                            </div>

                                            <div className="flex items-center gap-1.5 text-[11px]">
                                                <button
                                                    type="button"
                                                    disabled={isAllGranted || grantPermsMutation.isPending}
                                                    onClick={() => handleGrantModuleAll(permsInModule)}
                                                    className="px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-bold transition disabled:opacity-40"
                                                >
                                                    + Grant All
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={grantedInModCount === 0 || revokePermsMutation.isPending}
                                                    onClick={() => handleRevokeModuleAll(permsInModule)}
                                                    className="px-2 py-1 rounded-md bg-rose-50 text-rose-700 hover:bg-rose-100 font-bold transition disabled:opacity-40"
                                                >
                                                    - Revoke All
                                                </button>
                                            </div>
                                        </div>

                                        {/* Permissions list in module */}
                                        <div className="divide-y divide-slate-100 p-1">
                                            {permsInModule.map((perm) => {
                                                const isGranted = deptPermissionIdSet.has(perm.id);
                                                const act = (perm.action || "VIEW").toUpperCase();
                                                const actStyle = ACTION_COLORS[act] || ACTION_COLORS.VIEW;

                                                return (
                                                    <div
                                                        key={perm.id}
                                                        className={`p-3 transition flex items-center justify-between gap-4 rounded-xl ${isGranted ? "bg-indigo-50/30 hover:bg-indigo-50/50" : "hover:bg-slate-50"
                                                            }`}
                                                    >
                                                        <div className="space-y-1">
                                                            <div className="flex items-center gap-2">
                                                                <span className="font-bold text-xs text-slate-900">
                                                                    {perm.name}
                                                                </span>
                                                                <span
                                                                    className={`text-[9px] font-bold px-1.5 py-0.2 rounded uppercase border ${actStyle.bg} ${actStyle.text} ${actStyle.border}`}
                                                                >
                                                                    {act}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                                                                <span>{perm.code}</span>
                                                                {perm.resource && (
                                                                    <>
                                                                        <span>•</span>
                                                                        <span>Resource: {perm.resource}</span>
                                                                    </>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {/* Instant Toggle Switch */}
                                                        <div>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleTogglePermission(perm)}
                                                                disabled={grantPermsMutation.isPending || revokePermsMutation.isPending}
                                                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${isGranted ? "bg-indigo-600" : "bg-slate-200"
                                                                    }`}
                                                            >
                                                                <span
                                                                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${isGranted ? "translate-x-6" : "translate-x-1"
                                                                        }`}
                                                                />
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })}

                            {filteredPermissions.length === 0 && (
                                <div className="p-12 text-center text-slate-400 text-xs bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                                    No permissions match your search and filter criteria.
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* ────────────────── COLUMN 3: STAFF INHERITANCE INSPECTOR (3 cols) ────────────────── */}
                <div className="lg:col-span-3 space-y-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                            <span className="font-extrabold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                🔍 Staff Permission Inspector
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                            Select any bank employee or user to inspect their inherited department authorization live.
                        </p>

                        <Field label="Select Employee / User">
                            <Select
                                value={selectedInspectorUserId}
                                onChange={(e) => setSelectedInspectorUserId(e.target.value)}
                                className="text-xs py-2 font-medium"
                            >
                                <option value="">-- Choose Staff Member ({allStaffMembers.length}) --</option>
                                {allStaffMembers.map((staff) => {
                                    const deptName = staff.department_name || departments.find((d) => d.id === staff.department_id)?.name || "No Dept";
                                    return (
                                        <option key={staff.id} value={staff.user_id || staff.id}>
                                            {staff.full_name || `${staff.f_name} ${staff.l_name || ""}`} (@{staff.username}) — [{deptName}]
                                        </option>
                                    );
                                })}
                            </Select>
                        </Field>

                        {/* Inspector Live Report */}
                        {userEffectivePerms && (
                            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5 text-xs">
                                <div>
                                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">Staff Identity</span>
                                    <div className="font-bold text-slate-900">{userEffectivePerms.employee_name || userEffectivePerms.username}</div>
                                    <div className="text-[11px] text-slate-600">
                                        Username: <strong className="font-mono">{userEffectivePerms.username}</strong>
                                    </div>
                                </div>

                                <div className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1">
                                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">Assigned Department</span>
                                    <div className="font-extrabold text-indigo-700 text-xs">
                                        🏢 {userEffectivePerms.department_name || "Unassigned"}
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                        Inherited from Department: <strong>{userEffectivePerms.department_permissions_count} Perms</strong>
                                    </div>
                                </div>

                                <div>
                                    <span className="text-[10px] text-slate-400 uppercase font-semibold block mb-1">
                                        Effective Authorization ({userEffectivePerms.total_effective_permissions})
                                    </span>
                                    <Input
                                        placeholder="Search user's active perms..."
                                        value={inspectorSearchQuery}
                                        onChange={(e) => setInspectorSearchQuery(e.target.value)}
                                        className="text-[11px] py-1 mb-1.5"
                                    />

                                    <div className="max-h-40 overflow-y-auto space-y-1">
                                        {userEffectivePerms.permissions
                                            .filter((p) =>
                                                !inspectorSearchQuery ||
                                                p.code.toLowerCase().includes(inspectorSearchQuery.toLowerCase()) ||
                                                p.name.toLowerCase().includes(inspectorSearchQuery.toLowerCase())
                                            )
                                            .map((p) => (
                                                <div
                                                    key={p.id}
                                                    className="p-1.5 bg-white rounded border border-slate-200 text-[10px] flex items-center justify-between"
                                                >
                                                    <span className="font-medium text-slate-800 line-clamp-1">{p.name}</span>
                                                    <span className="text-[9px] font-bold text-emerald-700">✓ PERMITTED</span>
                                                </div>
                                            ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        {!selectedInspectorUserId && (
                            <div className="py-6 text-center text-slate-400 text-xs">
                                Pick a staff member above to verify their active permissions.
                            </div>
                        )}
                    </div>

                    {/* Security Compliance Audit Card */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5">
                        <span className="font-extrabold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                            🔒 CBS Access Control Model
                        </span>
                        <p className="text-[11px] text-slate-500 leading-relaxed">
                            Under this architecture, when an employee is moved or transferred between departments (e.g. from <em>Branch Operations</em> to <em>Teller Counter</em>), their access privileges automatically update immediately without manual per-user reconfiguration.
                        </p>
                    </div>
                </div>
            </div>

            {/* ═══════════════════ MODAL 1: CREATE NEW DEPARTMENT ═══════════════════ */}
            <Modal
                open={showCreateDeptModal}
                title="🏢 Create New Bank Department"
                onClose={() => setShowCreateDeptModal(false)}
                size="md"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!newDeptName.trim()) return;
                        createDeptMutation.mutate({
                            name: newDeptName.trim(),
                            parent_id: newDeptParentId || null,
                        });
                    }}
                    className="space-y-4"
                >
                    <Field label="Department Name">
                        <Input
                            placeholder="e.g. Teller Counter & Cash Operations"
                            value={newDeptName}
                            onChange={(e) => setNewDeptName(e.target.value)}
                            required
                        />
                    </Field>

                    <Field label="Parent Department (Optional)">
                        <Select
                            value={newDeptParentId}
                            onChange={(e) => setNewDeptParentId(e.target.value)}
                        >
                            <option value="">-- No Parent (Root Department) --</option>
                            {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.name}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                ⏱️ Token Expiration Timeout (Minutes) *
                            </label>
                            <span className="text-[11px] font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                                {newDeptExpiryMinutes} min ({Math.round((newDeptExpiryMinutes / 60) * 10) / 10} hrs)
                            </span>
                        </div>
                        <Input
                            type="number"
                            min={1}
                            max={10080}
                            required
                            value={newDeptExpiryMinutes}
                            onChange={(e) => setNewDeptExpiryMinutes(Math.max(1, parseInt(e.target.value) || 1))}
                            className="text-xs font-semibold"
                        />
                        <div className="flex flex-wrap gap-1.5 pt-1">
                            <span className="text-[10px] text-slate-400 font-semibold self-center mr-1">Presets:</span>
                            {[
                                { label: "15m (Cashier)", val: 15 },
                                { label: "30m (Teller)", val: 30 },
                                { label: "45m (Supervisor)", val: 45 },
                                { label: "60m (Standard)", val: 60 },
                                { label: "120m (IT Admin)", val: 120 },
                            ].map((preset) => (
                                <button
                                    key={preset.val}
                                    type="button"
                                    onClick={() => setNewDeptExpiryMinutes(preset.val)}
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition ${newDeptExpiryMinutes === preset.val
                                        ? "bg-indigo-600 text-white border-indigo-600"
                                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                                        }`}
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowCreateDeptModal(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="sm"
                            disabled={createDeptMutation.isPending || !newDeptName.trim()}
                            className="bg-indigo-600 hover:bg-indigo-700 font-bold"
                        >
                            {createDeptMutation.isPending ? "Creating..." : "Create Department"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ═══════════════════ MODAL: EDIT DEPARTMENT & TOKEN EXPIRY ═══════════════════ */}
            <Modal
                open={showEditDeptModal}
                title={`⚙️ Department Settings: ${activeDepartment?.name || "Department"}`}
                onClose={() => setShowEditDeptModal(false)}
                size="md"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!editDeptName.trim()) return;
                        updateDeptMutation.mutate({
                            name: editDeptName.trim(),
                            token_expiry_minutes: Number(editDeptExpiryMinutes) || 60,
                            parent_id: editDeptParentId || null,
                        });
                    }}
                    className="space-y-4"
                >
                    <p className="text-xs text-slate-500">
                        Customize the department policy and access token expiration. Tokens issued to users assigned to this department will expire after this time.
                    </p>

                    <Field label="Department Name *">
                        <Input
                            required
                            placeholder="e.g. Teller & Cash Operations"
                            value={editDeptName}
                            onChange={(e) => setEditDeptName(e.target.value)}
                        />
                    </Field>

                    <Field label="Parent Department (Optional Hierarchy)">
                        <Select
                            value={editDeptParentId}
                            onChange={(e) => setEditDeptParentId(e.target.value)}
                        >
                            <option value="">-- No Parent (Root Department) --</option>
                            {departments
                                .filter((d) => d.id !== selectedDeptId)
                                .map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.name}
                                    </option>
                                ))}
                        </Select>
                    </Field>

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                ⏱️ Token Expiration Timeout (Minutes) *
                            </label>
                            <span className="text-[11px] font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                                {editDeptExpiryMinutes} min ({Math.round((editDeptExpiryMinutes / 60) * 10) / 10} hrs)
                            </span>
                        </div>
                        <Input
                            type="number"
                            min={1}
                            max={10080}
                            required
                            value={editDeptExpiryMinutes}
                            onChange={(e) => setEditDeptExpiryMinutes(Math.max(1, parseInt(e.target.value) || 1))}
                            className="text-xs font-semibold"
                        />
                        <div className="flex flex-wrap gap-1.5 pt-1">
                            <span className="text-[10px] text-slate-400 font-semibold self-center mr-1">Recommended:</span>
                            {[
                                { label: "15m (Cashier Till)", val: 15 },
                                { label: "30m (Teller)", val: 30 },
                                { label: "45m (Supervisor)", val: 45 },
                                { label: "60m (Standard)", val: 60 },
                                { label: "120m (IT Admin)", val: 120 },
                                { label: "480m (Full Shift)", val: 480 },
                            ].map((preset) => (
                                <button
                                    key={preset.val}
                                    type="button"
                                    onClick={() => setEditDeptExpiryMinutes(preset.val)}
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition ${editDeptExpiryMinutes === preset.val
                                        ? "bg-indigo-600 text-white border-indigo-600"
                                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                                        }`}
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>
                        <p className="text-[10px] text-slate-500">
                            🔒 <strong>Security Policy:</strong> High-risk cash handling departments (Teller & Cash) should use shorter expirations (15–30m) to enforce automatic lockouts when terminals are unattended.
                        </p>
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowEditDeptModal(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="sm"
                            disabled={updateDeptMutation.isPending || !editDeptName.trim()}
                            className="bg-indigo-600 hover:bg-indigo-700 font-bold"
                        >
                            {updateDeptMutation.isPending ? "Saving..." : "Save Department Policy"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ═══════════════════ MODAL 2: CLONE PERMISSIONS TEMPLATE ═══════════════════ */}
            <Modal
                open={showCloneModal}
                title={`📑 Clone Permissions into ${activeDepartment?.name}`}
                onClose={() => setShowCloneModal(false)}
                size="md"
            >
                <div className="space-y-4">
                    <p className="text-xs text-slate-500">
                        Select a source department whose full permission suite will be duplicated into <strong>{activeDepartment?.name}</strong>.
                    </p>

                    <Field label="Source Department Template">
                        <Select
                            value={cloneSourceDeptId}
                            onChange={(e) => setCloneSourceDeptId(e.target.value)}
                        >
                            <option value="">-- Select Source Department --</option>
                            {departments
                                .filter((d) => d.id !== selectedDeptId)
                                .map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.name} ({d.permission_count} perms)
                                    </option>
                                ))}
                        </Select>
                    </Field>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowCloneModal(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={!cloneSourceDeptId || cloneMutation.isPending}
                            onClick={() => cloneMutation.mutate(cloneSourceDeptId)}
                            className="bg-indigo-600 hover:bg-indigo-700 font-bold"
                        >
                            {cloneMutation.isPending ? "Cloning..." : "Clone Permissions"}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ═══════════════════ MODAL 3: ASSIGN STAFF TO DEPARTMENT ═══════════════════ */}
            <Modal
                open={showAssignStaffModal}
                title={`👥 Assign Staff to ${activeDepartment?.name || "Department"}`}
                onClose={() => setShowAssignStaffModal(false)}
                size="md"
            >
                <div className="space-y-4">
                    <p className="text-xs text-slate-500">
                        Select the staff members who should be assigned to <strong>{activeDepartment?.name}</strong>. Assigned staff will automatically inherit all <strong>{deptPermissions.length} permissions</strong> configured for this department.
                    </p>

                    <Input
                        placeholder="Search staff by name, username, or role..."
                        value={staffAssignFilter}
                        onChange={(e) => setStaffAssignFilter(e.target.value)}
                        className="text-xs"
                    />

                    <div className="max-h-72 overflow-y-auto space-y-1.5 border border-slate-200 rounded-xl p-2 bg-slate-50">
                        {allStaffMembers
                            .filter((s) => {
                                const q = staffAssignFilter.toLowerCase().trim();
                                if (!q) return true;
                                return (
                                    (s.full_name && s.full_name.toLowerCase().includes(q)) ||
                                    (s.f_name && s.f_name.toLowerCase().includes(q)) ||
                                    (s.l_name && s.l_name.toLowerCase().includes(q)) ||
                                    (s.username && s.username.toLowerCase().includes(q)) ||
                                    (s.employee_number && s.employee_number.toLowerCase().includes(q)) ||
                                    (s.job_title && s.job_title.toLowerCase().includes(q))
                                );
                            })
                            .map((staff) => {
                                const isChecked = selectedStaffUserIds.includes(staff.id);
                                const currentDeptName = staff.department_name || departments.find((d) => d.id === staff.department_id)?.name;
                                const isCurrentDept = staff.department_id === selectedDeptId;

                                return (
                                    <label
                                        key={staff.id}
                                        className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition text-xs ${isChecked
                                            ? "bg-indigo-50 border-indigo-300 font-semibold text-slate-900"
                                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                                            }`}
                                    >
                                        <div className="flex items-center gap-2.5">
                                            <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={(e) => {
                                                    if (e.target.checked) {
                                                        setSelectedStaffUserIds((prev) => [...prev, staff.id]);
                                                    } else {
                                                        setSelectedStaffUserIds((prev) => prev.filter((id) => id !== staff.id));
                                                    }
                                                }}
                                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                            />
                                            <div>
                                                <div className="font-bold text-slate-900">
                                                    {staff.full_name || `${staff.f_name} ${staff.l_name || ""}`}
                                                </div>
                                                <div className="text-[10px] text-slate-400">
                                                    @{staff.username} • #{staff.employee_number} {staff.job_title ? `• ${staff.job_title}` : ""}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="text-right flex-shrink-0">
                                            {isCurrentDept ? (
                                                <Badge color="green">CURRENT DEPT</Badge>
                                            ) : currentDeptName ? (
                                                <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded font-normal">
                                                    {currentDeptName}
                                                </span>
                                            ) : (
                                                <span className="text-[10px] text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded font-medium">
                                                    Unassigned
                                                </span>
                                            )}
                                        </div>
                                    </label>
                                );
                            })}
                        {allStaffMembers.length === 0 && (
                            <div className="p-4 text-center text-slate-400 text-xs">
                                No staff members found in this institution.
                            </div>
                        )}
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                        <span className="text-slate-500 font-medium">
                            Selected: <strong className="text-slate-900">{selectedStaffUserIds.length}</strong> staff
                        </span>
                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowAssignStaffModal(false)}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                disabled={assignStaffMutation.isPending}
                                onClick={() => assignStaffMutation.mutate(selectedStaffUserIds)}
                                className="bg-indigo-600 hover:bg-indigo-700 font-bold"
                            >
                                {assignStaffMutation.isPending ? "Saving..." : "Save Department Roster"}
                            </Button>
                        </div>
                    </div>
                </div>
            </Modal>
        </div>
    );
};
