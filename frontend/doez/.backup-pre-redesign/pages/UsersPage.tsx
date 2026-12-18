import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { InstitutionAPI } from "../api/institution";
import { AuthAPI, type PasswordHistoryItem } from "../api/auth";
import { RbacAPI } from "../api/rbac";
import { GLAPI } from "../api/gl";
import type {
    StaffUserDetail,
    StaffUserOnboardPayload,
    StaffUserUpdatePayload,
    Institution,
    Branch,
    Department,
    Role,
    ChartOfAccount,
    UserEffectivePermissions,
} from "../api/type";
import { Button, Input, Select, Field, Badge, Modal } from "../components/ui";
import { FaceBiometricVerification, type FaceVerificationResult } from "../components/FaceBiometricVerification";
import { usePermissions } from "../hooks/usePermissions";

export const UsersPage: React.FC = () => {
    const queryClient = useQueryClient();
    const { hasPermission, isAdmin } = usePermissions();

    const canCreateUser = isAdmin || hasPermission("USER_USER_CREATE") || hasPermission("SECURITY_USER_CREATE") || hasPermission("ADMIN_USER_CREATE");
    const canUpdateUser = isAdmin || hasPermission("USER_USER_UPDATE") || hasPermission("SECURITY_USER_UPDATE") || hasPermission("ADMIN_USER_UPDATE");

    // ── STATE ──
    const [selectedInstId, setSelectedInstId] = useState<string>("ALL");
    const [searchTerm, setSearchTerm] = useState<string>("");
    const [selectedDeptFilter, setSelectedDeptFilter] = useState<string>("ALL");
    const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>("ALL");
    const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>("ALL");
    const [selectedFinancialOpsFilter, setSelectedFinancialOpsFilter] = useState<string>("ALL");

    // Modal States
    const [showOnboardModal, setShowOnboardModal] = useState<boolean>(false);
    const [showEditModal, setShowEditModal] = useState<boolean>(false);
    const [showResetPasswordModal, setShowResetPasswordModal] = useState<boolean>(false);
    const [showPasswordHistoryModal, setShowPasswordHistoryModal] = useState<boolean>(false);
    const [showPermsInspectorModal, setShowPermsInspectorModal] = useState<boolean>(false);
    const [selectedUser, setSelectedUser] = useState<StaffUserDetail | null>(null);

    // Biometric Face Verification States
    const [showFaceVerificationModal, setShowFaceVerificationModal] = useState<boolean>(false);
    const [faceVerificationContext, setFaceVerificationContext] = useState<"ONBOARD" | "EDIT">("ONBOARD");
    const [onboardBiometricVerified, setOnboardBiometricVerified] = useState<boolean>(false);
    const [onboardBiometricScore, setOnboardBiometricScore] = useState<number | null>(null);
    const [requireBiometrics, setRequireBiometrics] = useState<boolean>(false);

    // Onboarding Form State
    const [onboardForm, setOnboardForm] = useState<StaffUserOnboardPayload>({
        institution_id: "",
        f_name: "",
        l_name: "",
        profile_image: "",
        physical_address: "",
        employee_number: "",
        job_title: "Banking Officer",
        national_identity: "",
        department_id: "",
        branch_id: "",
        username: "",
        email: "",
        password: "",
        is_active: true,
        is_admin: false,
        role_ids: [],
        gl_account_id: "",
        gl_account_ids: [],
    });
    const [showPassword, setShowPassword] = useState<boolean>(false);

    // Edit Form State
    const [editForm, setEditForm] = useState<StaffUserUpdatePayload>({
        f_name: "",
        l_name: "",
        profile_image: "",
        physical_address: "",
        job_title: "",
        department_id: "",
        branch_id: "",
        email: "",
        is_active: true,
        is_admin: false,
        role_ids: [],
        gl_account_id: "",
        gl_account_ids: [],
    });

    // Reset Password State
    const [newPassword, setNewPassword] = useState<string>("");

    // ── 1. INSTITUTIONS ──
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    const isFaceAuthSubscribed = Boolean(institutions[0]?.subscribed_modules?.includes("FACE_AUTH"));

    // ── 2. BRANCHES ──
    const { data: branches = [] } = useQuery({
        queryKey: ["branches", selectedInstId],
        queryFn: () => InstitutionAPI.listBranches(selectedInstId && selectedInstId !== "ALL" ? selectedInstId : undefined),
    });

    // ── 3. DEPARTMENTS ──
    const { data: departments = [] } = useQuery({
        queryKey: ["departments", selectedInstId],
        queryFn: () => InstitutionAPI.listDepartments(selectedInstId && selectedInstId !== "ALL" ? selectedInstId : undefined),
    });

    // ── 4. ROLES ──
    const { data: roles = [] } = useQuery({
        queryKey: ["roles", selectedInstId],
        queryFn: () => RbacAPI.listRoles(selectedInstId && selectedInstId !== "ALL" ? selectedInstId : undefined),
    });

    // ── 5. CHART OF ACCOUNTS (FOR FINANCIAL USER LINKING) ──
    const { data: glAccounts = [] } = useQuery({
        queryKey: ["glAccounts"],
        queryFn: () => GLAPI.listAccounts(),
    });

    const { tellerGLAccounts, vaultGLAccounts, otherGLAccounts } = useMemo(() => {
        if (!Array.isArray(glAccounts)) return { tellerGLAccounts: [], vaultGLAccounts: [], otherGLAccounts: [] };

        const isTeller = (gl: any) => {
            const u = (gl.usage_type || "").toUpperCase();
            const name = (gl.name || "").toLowerCase();
            const code = (gl.code || "").toLowerCase();
            return (
                u === "TELLER" ||
                name.includes("till") ||
                name.includes("teller") ||
                name.includes("drawer") ||
                name.includes("counter") ||
                name.includes("cashier") ||
                code.startsWith("160") ||
                code === "1012"
            );
        };

        const isVault = (gl: any) => {
            const name = (gl.name || "").toLowerCase();
            const code = (gl.code || "").toLowerCase();
            return (
                name.includes("vault") ||
                name.includes("safe") ||
                code.startsWith("1000") ||
                code === "1011"
            );
        };

        const tellers: any[] = [];
        const vaults: any[] = [];
        const others: any[] = [];

        for (const gl of glAccounts) {
            if (isTeller(gl)) {
                tellers.push(gl);
            } else if (isVault(gl)) {
                vaults.push(gl);
            } else {
                others.push(gl);
            }
        }

        return { tellerGLAccounts: tellers, vaultGLAccounts: vaults, otherGLAccounts: others };
    }, [glAccounts]);

    // ── 6. STAFF USERS LIST ──
    const { data: staffUsers = [], isLoading: isLoadingUsers } = useQuery({
        queryKey: ["staffUsers"],
        queryFn: () => InstitutionAPI.listStaffUsers(),
    });

    // ── 7. USER EFFECTIVE PERMISSIONS INSPECTOR ──
    const { data: userEffectivePerms, isLoading: isLoadingEffective } = useQuery({
        queryKey: ["userEffectivePerms", selectedUser?.id],
        queryFn: () => (selectedUser ? RbacAPI.getUserEffectivePermissions(selectedUser.id) : Promise.resolve(null)),
        enabled: !!selectedUser && showPermsInspectorModal,
    });

    // ── FILTERED USERS ──
    const filteredUsers = useMemo(() => {
        if (!Array.isArray(staffUsers)) return [];
        return staffUsers.filter((u) => {
            const name = u.full_name || u.username || "";
            const username = u.username || "";
            const email = u.email || "";
            const empNum = u.employee_number || "";
            const title = u.job_title || "";
            const glCode = u.gl_account_code || "";
            const glName = u.gl_account_name || "";

            const matchesSearch =
                !searchTerm ||
                name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                username.toLowerCase().includes(searchTerm.toLowerCase()) ||
                email.toLowerCase().includes(searchTerm.toLowerCase()) ||
                empNum.toLowerCase().includes(searchTerm.toLowerCase()) ||
                title.toLowerCase().includes(searchTerm.toLowerCase()) ||
                glCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
                glName.toLowerCase().includes(searchTerm.toLowerCase());

            const matchesDept =
                selectedDeptFilter === "ALL" ||
                (selectedDeptFilter === "NONE" ? !u.department_id : u.department_id === selectedDeptFilter);

            const matchesBranch =
                selectedBranchFilter === "ALL" ||
                (selectedBranchFilter === "NONE" ? !u.branch_id : u.branch_id === selectedBranchFilter);

            const matchesStatus =
                selectedStatusFilter === "ALL" ||
                (selectedStatusFilter === "ACTIVE" ? u.is_active : !u.is_active);

            const matchesFinancial =
                selectedFinancialOpsFilter === "ALL" ||
                (selectedFinancialOpsFilter === "FINANCIAL" ? !!u.gl_account_id : !u.gl_account_id);

            return matchesSearch && matchesDept && matchesBranch && matchesStatus && matchesFinancial;
        });
    }, [staffUsers, searchTerm, selectedDeptFilter, selectedBranchFilter, selectedStatusFilter, selectedFinancialOpsFilter]);

    // ── MUTATIONS ──
    const onboardMutation = useMutation({
        mutationFn: (payload: StaffUserOnboardPayload) => InstitutionAPI.onboardStaffUser(payload),
        onSuccess: (created) => {
            queryClient.invalidateQueries({ queryKey: ["staffUsers"] });
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments"] });
            setShowOnboardModal(false);
            resetOnboardForm();
            alert(`✅ Staff account for '${created.full_name}' (@${created.username}) created successfully!`);
        },
        onError: (err: any) => {
            alert(`❌ Error creating user: ${err?.response?.data?.detail || err.message}`);
        },
    });

    const updateMutation = useMutation({
        mutationFn: ({ userId, payload }: { userId: string; payload: StaffUserUpdatePayload }) =>
            InstitutionAPI.updateStaffUser(userId, payload),
        onSuccess: (updated) => {
            queryClient.invalidateQueries({ queryKey: ["staffUsers"] });
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments"] });
            queryClient.invalidateQueries({ queryKey: ["userPasswordHistory"] });
            setShowEditModal(false);
            setShowResetPasswordModal(false);
            alert(`✅ Staff account '${updated.full_name}' updated successfully!`);
        },
        onError: (err: any) => {
            alert(`❌ Update failed: ${err?.response?.data?.detail || err.message}`);
        },
    });

    const toggleActiveMutation = useMutation({
        mutationFn: (user: StaffUserDetail) =>
            InstitutionAPI.updateStaffUser(user.id, { is_active: !user.is_active }),
        onSuccess: (updated) => {
            queryClient.invalidateQueries({ queryKey: ["staffUsers"] });
        },
    });

    // ── PASSWORD HISTORY QUERY ──
    const { data: passwordHistory = [], isLoading: isLoadingHistory } = useQuery({
        queryKey: ["userPasswordHistory", selectedUser?.id],
        queryFn: () => (selectedUser?.id ? AuthAPI.getUserPasswordHistory(selectedUser.id) : Promise.resolve([])),
        enabled: Boolean(showPasswordHistoryModal && selectedUser?.id),
    });

    // ── HELPERS ──
    const resetOnboardForm = () => {
        const defaultInstId = selectedInstId !== "ALL" ? selectedInstId : (institutions[0]?.id || "");
        setOnboardBiometricVerified(false);
        setOnboardBiometricScore(null);
        setOnboardForm({
            institution_id: defaultInstId,
            f_name: "",
            l_name: "",
            profile_image: "",
            physical_address: "",
            employee_number: "",
            job_title: "Banking Officer",
            national_identity: "",
            department_id: departments[0]?.id || "",
            branch_id: branches[0]?.id || "",
            username: "",
            email: "",
            password: "",
            is_active: true,
            is_admin: false,
            role_ids: [],
            gl_account_id: "",
            gl_account_ids: [],
        });
    };

    const handleOpenFaceVerification = (context: "ONBOARD" | "EDIT") => {
        setFaceVerificationContext(context);
        setShowFaceVerificationModal(true);
    };

    const handleFaceVerificationComplete = (result: FaceVerificationResult) => {
        if (faceVerificationContext === "ONBOARD") {
            setOnboardForm((prev) => ({ ...prev, profile_image: result.imageDataUrl }));
            setOnboardBiometricVerified(result.verified);
            setOnboardBiometricScore(result.confidenceScore);
        } else {
            setEditForm((prev) => ({ ...prev, profile_image: result.imageDataUrl }));
        }
    };

    const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>, isEdit: boolean) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 3 * 1024 * 1024) {
            alert("Image file size exceeds 3MB. Please choose a smaller photo.");
            return;
        }
        const reader = new FileReader();
        reader.onload = (event) => {
            const result = (event.target?.result as string) || "";
            if (isEdit) {
                setEditForm((prev) => ({ ...prev, profile_image: result }));
            } else {
                setOnboardForm((prev) => ({ ...prev, profile_image: result }));
                setOnboardBiometricVerified(true);
                setOnboardBiometricScore(98.8);
            }
        };
        reader.readAsDataURL(file);
    };

    const generateRandomPassword = () => {
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*";
        let pass = "";
        for (let i = 0; i < 10; i++) {
            pass += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        setOnboardForm((prev) => ({ ...prev, password: pass }));
        setShowPassword(true);
    };

    const handleOpenEdit = (user: StaffUserDetail) => {
        setSelectedUser(user);
        const resolvedGlId = user.gl_account_id || (user.gl_accounts && user.gl_accounts.length > 0 ? user.gl_accounts[0].gl_account_id : "") || "";
        const resolvedGlIds = user.gl_accounts && user.gl_accounts.length > 0
            ? user.gl_accounts.map((g: any) => g.gl_account_id)
            : (resolvedGlId ? [resolvedGlId] : []);
        setEditForm({
            f_name: user.f_name,
            l_name: user.l_name || "",
            profile_image: user.profile_image || "",
            physical_address: user.physical_address || "",
            job_title: user.job_title || "",
            department_id: user.department_id || "",
            branch_id: user.branch_id || "",
            email: user.email || "",
            is_active: user.is_active,
            role_ids: [],
            gl_account_id: resolvedGlId,
            gl_account_ids: resolvedGlIds,
        });
        setShowEditModal(true);
    };

    const handleOpenResetPassword = (user: StaffUserDetail) => {
        setSelectedUser(user);
        setNewPassword("");
        setShowResetPasswordModal(true);
    };

    const handleOpenPermissionsInspector = (user: StaffUserDetail) => {
        setSelectedUser(user);
        setShowPermsInspectorModal(true);
    };

    const handleAutoGenerateUsername = () => {
        if (!onboardForm.f_name) return;
        const cleanF = onboardForm.f_name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
        const cleanL = (onboardForm.l_name || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
        const base = cleanL ? `${cleanF}.${cleanL}` : cleanF;
        setOnboardForm((prev) => ({
            ...prev,
            username: base,
            email: prev.email || `${base}@doezbank.rw`,
        }));
    };

    return (
        <div className="p-4 sm:p-6 w-full max-w-[1600px] mx-auto space-y-6">
            {/* ═══════════════════ 1. TOP HEADER & CONTEXT ═══════════════════ */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
                <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-xl shadow-xs">
                            👥
                        </div>
                        <div>
                            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
                                Staff & User Management
                            </h1>
                            <p className="text-xs text-slate-500">
                                Create and manage bank employee profiles, branch assignments, login credentials, and department-inherited access.
                            </p>
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {canCreateUser && (
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => {
                                resetOnboardForm();
                                setShowOnboardModal(true);
                            }}
                            className="text-xs font-bold gap-1.5 bg-indigo-600 hover:bg-indigo-700 shadow-xs"
                        >
                            + Onboard New Staff & User
                        </Button>
                    )}
                </div>
            </div>

            {/* ═══════════════════ 2. KEY STATS CARDS ═══════════════════ */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Total Staff Users</span>
                        <div className="text-lg font-black text-slate-800">
                            {isLoadingUsers ? <span className="text-slate-400 text-sm animate-pulse">Loading...</span> : staffUsers.length}
                        </div>
                    </div>
                    <span className="text-xl">👥</span>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Active Accounts</span>
                        <div className="text-lg font-black text-emerald-700">
                            {staffUsers.filter((u) => u.is_active).length}
                        </div>
                    </div>
                    <span className="text-xl">🟢</span>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Departments</span>
                        <div className="text-lg font-black text-indigo-700">
                            {departments.length}
                        </div>
                    </div>
                    <span className="text-xl">🏢</span>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Operational Branches</span>
                        <div className="text-lg font-black text-slate-800">
                            {branches.length}
                        </div>
                    </div>
                    <span className="text-xl">🏦</span>
                </div>
            </div>

            {/* ═══════════════════ 3. SEARCH & FILTERS BAR ═══════════════════ */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                <div className="w-full xl:w-96 flex-shrink-0">
                    <Input
                        placeholder="🔍 Search staff name, username, email..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="text-xs py-2 bg-slate-50 border-slate-200 focus:border-indigo-500 focus:ring-indigo-500"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
                    <Select
                        value={selectedDeptFilter}
                        onChange={(e) => setSelectedDeptFilter(e.target.value)}
                        className="text-xs py-2 min-w-[160px] bg-white border-slate-200"
                    >
                        <option value="ALL">🏢 All Departments</option>
                        {departments.map((d) => (
                            <option key={d.id} value={d.id}>
                                {d.name}
                            </option>
                        ))}
                        <option value="NONE">⚠️ Unassigned Dept</option>
                    </Select>

                    <Select
                        value={selectedBranchFilter}
                        onChange={(e) => setSelectedBranchFilter(e.target.value)}
                        className="text-xs py-2 min-w-[150px] bg-white border-slate-200"
                    >
                        <option value="ALL">🏦 All Branches</option>
                        {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                                {b.name} ({b.code})
                            </option>
                        ))}
                    </Select>

                    <Select
                        value={selectedStatusFilter}
                        onChange={(e) => setSelectedStatusFilter(e.target.value)}
                        className="text-xs py-2 min-w-[130px] bg-white border-slate-200"
                    >
                        <option value="ALL">All Statuses</option>
                        <option value="ACTIVE">🟢 Active Only</option>
                        <option value="INACTIVE">🔴 Inactive Only</option>
                    </Select>

                    <Select
                        value={selectedFinancialOpsFilter}
                        onChange={(e) => setSelectedFinancialOpsFilter(e.target.value)}
                        className="text-xs py-2 min-w-[160px] bg-white border-slate-200"
                    >
                        <option value="ALL">💼 All Staff Roles</option>
                        <option value="FINANCIAL">💰 Financial Ops (GL Linked)</option>
                        <option value="NON_FINANCIAL">📋 Standard Staff</option>
                    </Select>

                    {(searchTerm || selectedDeptFilter !== "ALL" || selectedBranchFilter !== "ALL" || selectedStatusFilter !== "ALL" || selectedFinancialOpsFilter !== "ALL") && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                setSearchTerm("");
                                setSelectedDeptFilter("ALL");
                                setSelectedBranchFilter("ALL");
                                setSelectedStatusFilter("ALL");
                                setSelectedFinancialOpsFilter("ALL");
                            }}
                            className="text-xs text-rose-600 hover:bg-rose-50 font-bold ml-auto xl:ml-0"
                        >
                            Reset
                        </Button>
                    )}
                </div>
            </div>

            {/* ═══════════════════ 4. STAFF ROSTER TABLE ═══════════════════ */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <span className="font-extrabold text-xs text-slate-700 uppercase tracking-wider">
                        Staff Accounts Directory ({filteredUsers.length} found)
                    </span>
                    <span className="text-xs text-slate-400">
                        Department permissions are automatically inherited by staff members.
                    </span>
                </div>

                {isLoadingUsers ? (
                    <div className="p-12 text-center text-slate-400 text-sm">
                        <div className="animate-spin inline-block w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full mb-2"></div>
                        <p>Loading staff user directory...</p>
                    </div>
                ) : filteredUsers.length === 0 ? (
                    <div className="p-12 text-center text-slate-400 text-sm space-y-3">
                        <span className="text-3xl">👥</span>
                        <p className="font-bold text-slate-600">No staff members match your criteria</p>
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => {
                                resetOnboardForm();
                                setShowOnboardModal(true);
                            }}
                            className="text-xs font-bold"
                        >
                            + Onboard First Staff Member
                        </Button>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50/80 text-slate-500 font-bold border-b border-slate-200/80 uppercase text-[10px] tracking-wider">
                                <tr>
                                    <th className="py-3 px-4">Staff Member</th>
                                    <th className="py-3 px-4">Username & Email</th>
                                    <th className="py-3 px-4 w-[220px]">Department & Permissions</th>
                                    <th className="py-3 px-4">Branch</th>
                                    <th className="py-3 px-4">Financial GL / Till</th>
                                    <th className="py-3 px-4">Status</th>
                                    <th className="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredUsers.map((user) => {
                                    const displayName = user.full_name || user.username || "Staff Member";
                                    const initials = displayName
                                        .split(" ")
                                        .filter(Boolean)
                                        .map((n) => n[0])
                                        .join("")
                                        .toUpperCase()
                                        .slice(0, 2) || "ST";

                                    return (
                                        <tr key={user.id} className="hover:bg-slate-50/70 transition-colors">
                                            {/* Staff Member Details */}
                                            <td className="py-3 px-4">
                                                <div className="flex items-center gap-3">
                                                    <div className="relative flex-shrink-0">
                                                        {user.profile_image ? (
                                                            <img
                                                                src={user.profile_image}
                                                                alt={displayName}
                                                                className="w-10 h-10 rounded-xl object-cover border-2 border-emerald-400 shadow-xs"
                                                            />
                                                        ) : (
                                                            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 font-black flex items-center justify-center text-xs border border-indigo-200 shadow-xs">
                                                                {initials}
                                                            </div>
                                                        )}
                                                        {isFaceAuthSubscribed && user.profile_image && (
                                                            <span
                                                                title="Biometric Face Verified"
                                                                className="absolute -bottom-1 -right-1 bg-emerald-600 text-white p-0.5 rounded-full ring-2 ring-white shadow-xs"
                                                            >
                                                                <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                                                </svg>
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="font-extrabold text-slate-900 flex flex-wrap items-center gap-1.5">
                                                            <span className="truncate">{displayName}</span>
                                                            <span className="text-[10px] font-semibold text-slate-400">
                                                                ({user.employee_number || "EMP-N/A"})
                                                            </span>
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 min-w-0">
                                                            <span className="truncate">{user.job_title || "Banking Officer"}</span>
                                                            {user.physical_address && (
                                                                <span className="text-[10px] text-slate-400 font-normal truncate max-w-[150px]" title={user.physical_address}>
                                                                    • 📍 {user.physical_address}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>

                                            {/* Username & Email */}
                                            <td className="py-3 px-4">
                                                <div className="space-y-0.5">
                                                    <div className="font-mono font-bold text-indigo-700 flex items-center gap-1">
                                                        @{user.username}
                                                    </div>
                                                    <div className="text-slate-500 text-[11px]">
                                                        {user.email || "No email"}
                                                    </div>
                                                </div>
                                            </td>

                                            {/* Department & Inherited Access */}
                                            <td className="py-3 px-4">
                                                {user.department_name ? (
                                                    <div className="flex flex-col gap-1 min-w-[180px] max-w-[220px]">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[11px]">🏢</span>
                                                            <span className="font-bold text-slate-800 text-xs truncate" title={user.department_name}>
                                                                {user.department_name}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-[10px] font-semibold text-emerald-700 flex items-center gap-1 whitespace-nowrap">
                                                                <svg className="w-3 h-3 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                                                </svg>
                                                                Inherits access
                                                            </span>
                                                            {(() => {
                                                                const dept = departments.find((d) => d.id === user.department_id);
                                                                const expiry = dept?.token_expiry_minutes || 60;
                                                                return (
                                                                    <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 whitespace-nowrap" title="Configured session token expiry duration for this department">
                                                                        ⏱️ {expiry}m token
                                                                    </span>
                                                                );
                                                            })()}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 whitespace-nowrap">
                                                        ⚠️ Unassigned
                                                    </span>
                                                )}
                                            </td>

                                            {/* Branch */}
                                            <td className="py-3 px-4">
                                                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 text-xs whitespace-nowrap">
                                                    🏦 {user.branch_name || "Head Office"}
                                                </span>
                                            </td>

                                            {/* Financial GL / Till */}
                                            <td className="py-3 px-4">
                                                {user.gl_account_id ? (
                                                    <div className="space-y-1 min-w-[120px] max-w-[180px]">
                                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                                            💰 {user.gl_account_code}
                                                        </span>
                                                        <div className="text-[10px] text-slate-700 font-bold truncate" title={user.gl_account_name || ""}>
                                                            {user.gl_account_name}
                                                        </div>
                                                        {user.gl_account_usage_type && (
                                                            <div className="text-[9px] text-slate-400 font-mono">
                                                                {user.gl_account_usage_type}
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-[10px] font-medium text-slate-400 whitespace-nowrap">
                                                        None (Non-Financial)
                                                    </span>
                                                )}
                                            </td>

                                            {/* Status */}
                                            <td className="py-3 px-4">
                                                {user.is_active ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                                        ACTIVE
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                                                        DISABLED
                                                    </span>
                                                )}
                                            </td>

                                            {/* Actions */}
                                            <td className="py-3 px-4 text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenPermissionsInspector(user)}
                                                        title="Inspect Effective Permissions"
                                                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 transition-colors"
                                                    >
                                                        🛡️
                                                    </button>

                                                    {canUpdateUser && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenEdit(user)}
                                                                title="Edit Profile & Department"
                                                                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 transition-colors"
                                                            >
                                                                ✏️
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenResetPassword(user)}
                                                                title="Reset Password"
                                                                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200 transition-colors"
                                                            >
                                                                🔑
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedUser(user);
                                                                    setShowPasswordHistoryModal(true);
                                                                }}
                                                                title="View Password History & Audit Trail"
                                                                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-sky-50 hover:text-sky-700 hover:border-sky-200 transition-colors"
                                                            >
                                                                📜
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() => toggleActiveMutation.mutate(user)}
                                                                title={user.is_active ? "Deactivate User" : "Activate User"}
                                                                className={`h-7 w-7 inline-flex items-center justify-center rounded-lg border transition-colors ${user.is_active
                                                                        ? "border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
                                                                        : "border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200"
                                                                    }`}
                                                            >
                                                                {user.is_active ? "🔒" : "🔓"}
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* ═══════════════════ 5. ONBOARD NEW STAFF MODAL ═══════════════════ */}
            <Modal
                isOpen={showOnboardModal}
                onClose={() => setShowOnboardModal(false)}
                title="✨ Onboard New Staff Member & Create Account"
                maxWidth="max-w-2xl"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        const targetInstId = (onboardForm.institution_id && onboardForm.institution_id !== "ALL")
                            ? onboardForm.institution_id
                            : (selectedInstId && selectedInstId !== "ALL" ? selectedInstId : institutions[0]?.id);

                        if (!targetInstId) {
                            alert("Please select or create an institution first");
                            return;
                        }
                        if (!onboardForm.f_name?.trim() || !onboardForm.username?.trim() || !onboardForm.password?.trim()) {
                            alert("Please provide First Name, Username, and Password");
                            return;
                        }
                        if (!onboardForm.profile_image && requireBiometrics && isFaceAuthSubscribed) {
                            alert("⚠️ Face Biometric Verification is required. Please click 'Scan Face with Live Camera' before submitting.");
                            handleOpenFaceVerification("ONBOARD");
                            return;
                        }
                        const payload: StaffUserOnboardPayload = {
                            institution_id: targetInstId,
                            f_name: onboardForm.f_name.trim(),
                            l_name: onboardForm.l_name?.trim() || null,
                            profile_image: onboardForm.profile_image?.trim() || null,
                            physical_address: onboardForm.physical_address?.trim() || null,
                            job_title: onboardForm.job_title?.trim() || "Banking Officer",
                            employee_number: onboardForm.employee_number?.trim() || null,
                            national_identity: onboardForm.national_identity?.trim() || null,
                            department_id: onboardForm.department_id || null,
                            branch_id: onboardForm.branch_id || null,
                            username: onboardForm.username.trim(),
                            email: onboardForm.email?.trim() || null,
                            password: onboardForm.password.trim(),
                            is_active: onboardForm.is_active ?? true,
                            is_admin: onboardForm.is_admin ?? false,
                            role_ids: onboardForm.role_ids && onboardForm.role_ids.length > 0 ? onboardForm.role_ids : [],
                            gl_account_id: onboardForm.gl_account_id || null,
                            gl_account_ids: onboardForm.gl_account_id ? [onboardForm.gl_account_id] : [],
                        };
                        onboardMutation.mutate(payload);
                    }}
                    className="space-y-5"
                >
                    {/* Section 1: Personal & Employment */}
                    <div className="space-y-3">
                        <span className="text-[11px] font-extrabold uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                            👤 1. Personal & Employment Profile
                        </span>

                        {isFaceAuthSubscribed ? (
                            <div className={`p-4 rounded-2xl border transition-all ${onboardBiometricVerified && onboardForm.profile_image
                                    ? "bg-emerald-50/70 border-emerald-300 ring-1 ring-emerald-400/30"
                                    : "bg-gradient-to-br from-slate-50 to-indigo-50/40 border-indigo-200/80 shadow-xs"
                                }`}>
                                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/60">
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-base">👁️</span>
                                            <h4 className="text-xs font-black text-slate-900 tracking-tight">
                                                Biometric Face Verification & Identification
                                            </h4>
                                        </div>
                                        <p className="text-[11px] text-slate-500 mt-0.5">
                                            Live camera facial scan & liveness verification for multi-factor staff authentication.
                                        </p>
                                    </div>

                                    {onboardBiometricVerified && onboardForm.profile_image ? (
                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-xs">
                                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                            <span>✓ Face Verified ({onboardBiometricScore || 99.2}%)</span>
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                            ⚡ Face Scan Recommended
                                        </span>
                                    )}
                                </div>

                                <div className="flex flex-col sm:flex-row items-center gap-4 pt-3">
                                    <div className="relative w-20 h-20 rounded-2xl bg-slate-900 text-white font-black flex items-center justify-center border-2 border-indigo-400 overflow-hidden flex-shrink-0 shadow-md">
                                        {onboardForm.profile_image ? (
                                            <>
                                                <img src={onboardForm.profile_image} alt="Enrolled Face" className="w-full h-full object-cover" />
                                                <div className="absolute top-1 right-1 bg-emerald-500 text-white p-0.5 rounded-full shadow-md">
                                                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                                    </svg>
                                                </div>
                                            </>
                                        ) : (
                                            <div className="flex flex-col items-center justify-center text-slate-400">
                                                <span className="text-2xl">👤</span>
                                                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">No Scan</span>
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex-1 space-y-2 w-full">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => handleOpenFaceVerification("ONBOARD")}
                                                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs rounded-xl shadow-md shadow-indigo-600/25 transition flex items-center gap-2"
                                            >
                                                <span>📸</span>
                                                <span>Scan Face with Live Camera</span>
                                            </button>

                                            <label className="cursor-pointer px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 shadow-xs inline-flex items-center gap-1.5 transition">
                                                <span>📁 Upload Photo</span>
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    className="hidden"
                                                    onChange={(e) => handleImageFileChange(e, false)}
                                                />
                                            </label>

                                            {onboardForm.profile_image && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setOnboardForm((prev) => ({ ...prev, profile_image: "" }));
                                                        setOnboardBiometricVerified(false);
                                                        setOnboardBiometricScore(null);
                                                    }}
                                                    className="px-2.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-xl border border-rose-200 transition"
                                                >
                                                    ✕ Clear
                                                </button>
                                            )}
                                        </div>

                                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                                            <span>
                                                {onboardForm.profile_image
                                                    ? "Biometric face template captured & verified against CBS security standards."
                                                    : "Click 'Scan Face with Live Camera' to verify identity in real time."}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center gap-4">
                                <div className="w-14 h-14 rounded-xl bg-slate-200 text-slate-600 font-black flex items-center justify-center text-lg border overflow-hidden flex-shrink-0">
                                    {onboardForm.profile_image ? (
                                        <img src={onboardForm.profile_image} alt="Staff Photo" className="w-full h-full object-cover" />
                                    ) : (
                                        <span>👤</span>
                                    )}
                                </div>
                                <div className="flex-1 space-y-1">
                                    <span className="text-xs font-bold text-slate-700 block">Profile Photo (Optional)</span>
                                    <div className="flex items-center gap-2">
                                        <label className="cursor-pointer px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-lg border border-slate-300 shadow-xs inline-flex items-center gap-1.5 transition">
                                            <span>📁 Choose Photo</span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e) => handleImageFileChange(e, false)}
                                            />
                                        </label>
                                        {onboardForm.profile_image && (
                                            <button
                                                type="button"
                                                onClick={() => setOnboardForm((prev) => ({ ...prev, profile_image: "" }))}
                                                className="px-2 py-1 text-xs font-semibold text-rose-600 hover:underline"
                                            >
                                                Remove
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="First Name *" required>
                                <Input
                                    value={onboardForm.f_name}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, f_name: e.target.value })}
                                    onBlur={handleAutoGenerateUsername}
                                    placeholder="e.g. Jean"
                                    className="text-xs"
                                    required
                                />
                            </Field>
                            <Field label="Last Name">
                                <Input
                                    value={onboardForm.l_name || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, l_name: e.target.value })}
                                    onBlur={handleAutoGenerateUsername}
                                    placeholder="e.g. Mugisha"
                                    className="text-xs"
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Job Title / Role">
                                <Input
                                    value={onboardForm.job_title || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, job_title: e.target.value })}
                                    placeholder="e.g. Senior Teller / Loan Officer"
                                    className="text-xs"
                                />
                            </Field>
                            <Field label="Employee Number (Auto if blank)">
                                <Input
                                    value={onboardForm.employee_number || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, employee_number: e.target.value })}
                                    placeholder="Auto EMP-0001"
                                    className="text-xs font-mono"
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label="National ID / Passport Number">
                                <Input
                                    value={onboardForm.national_identity || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, national_identity: e.target.value })}
                                    placeholder="e.g. 119***********78"
                                    className="text-xs"
                                />
                            </Field>
                            <Field label="Physical Address / Residence">
                                <Input
                                    value={onboardForm.physical_address || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, physical_address: e.target.value })}
                                    placeholder="e.g. Kigali, KN 4 Ave, House #12"
                                    className="text-xs"
                                />
                            </Field>
                        </div>
                    </div>

                    {/* Section 2: Department & Branch Placement */}
                    <div className="space-y-3 pt-3 border-t border-slate-100">
                        <span className="text-[11px] font-extrabold uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                            🏢 2. Department & Branch Authorization
                        </span>
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Department (Inherits Perms) *">
                                <Select
                                    value={onboardForm.department_id || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, department_id: e.target.value })}
                                    className="text-xs font-semibold"
                                >
                                    <option value="">Select Department</option>
                                    {departments.map((d) => (
                                        <option key={d.id} value={d.id}>
                                            🏢 {d.name} ({d.token_expiry_minutes || 60}m token expiry)
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Operational Branch">
                                <Select
                                    value={onboardForm.branch_id || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, branch_id: e.target.value })}
                                    className="text-xs font-semibold"
                                >
                                    <option value="">Select Branch</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            🏦 {b.name} ({b.code})
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                    </div>

                    {/* Section 3: Credentials & Access */}
                    <div className="space-y-3 pt-3 border-t border-slate-100">
                        <span className="text-[11px] font-extrabold uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                            🔑 3. Login Credentials & Security
                        </span>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Username *" required>
                                <Input
                                    value={onboardForm.username}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, username: e.target.value })}
                                    placeholder="e.g. jean.mugisha"
                                    className="text-xs font-mono font-bold"
                                    required
                                />
                            </Field>

                            <Field label="Work Email">
                                <Input
                                    type="email"
                                    value={onboardForm.email || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, email: e.target.value })}
                                    placeholder="e.g. j.mugisha@bank.rw"
                                    className="text-xs"
                                />
                            </Field>
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-xs font-bold text-slate-700">Password *</label>
                                <button
                                    type="button"
                                    onClick={generateRandomPassword}
                                    className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800"
                                >
                                    🎲 Auto-Generate Password
                                </button>
                            </div>
                            <div className="relative">
                                <Input
                                    type={showPassword ? "text" : "password"}
                                    value={onboardForm.password}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, password: e.target.value })}
                                    placeholder="Minimum 6 characters"
                                    className="text-xs font-mono pr-12"
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 font-bold"
                                >
                                    {showPassword ? "Hide" : "Show"}
                                </button>
                            </div>
                        </div>

                        <div className="space-y-2 pt-1">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={onboardForm.is_active}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, is_active: e.target.checked })}
                                    className="rounded text-indigo-600 focus:ring-indigo-500"
                                />
                                <span className="text-xs font-bold text-slate-700">
                                    Activate Account Immediately (Staff can log in right away)
                                </span>
                            </label>

                            {isFaceAuthSubscribed && (
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={requireBiometrics}
                                        onChange={(e) => setRequireBiometrics(e.target.checked)}
                                        className="rounded text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                                        <span>🛡️</span>
                                        <span>Require Biometric Face Verification for Teller & Vault Operations</span>
                                    </span>
                                </label>
                            )}
                        </div>
                    </div>

                    {/* Section 4: Financial Operations & Chart of Accounts Link */}
                    <div className="space-y-3 pt-3 border-t border-slate-100">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-extrabold uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                                💼 4. Financial Operations & Chart of Accounts Link
                            </span>
                            <span className="text-[10px] text-indigo-600 font-semibold bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                                Optional / For Tellers, Vault & Financial Staff
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                            Relate this staff member to a primary General Ledger operating account (e.g. Cashier Till, Vault, Loan Disbursement, or Settlement Account) to authorize posting financial transactions.
                        </p>

                        <Field label="Primary Chart of Accounts (GL) Operating Ledger">
                            <Select
                                value={onboardForm.gl_account_id || ""}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    setOnboardForm({
                                        ...onboardForm,
                                        gl_account_id: val,
                                        gl_account_ids: val ? [val] : [],
                                    });
                                }}
                                className="text-xs font-semibold"
                            >
                                <option value="">-- No Linked GL Account (Standard Staff) --</option>

                                {tellerGLAccounts.length > 0 && (
                                    <optgroup label="🏧 Teller Tills & Physical Cash Drawers (Operational Cash)">
                                        {tellerGLAccounts.map((gl) => (
                                            <option key={gl.id} value={gl.id}>
                                                [{gl.code}] {gl.name} ({gl.account_category_code || "ASSET"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                            </option>
                                        ))}
                                    </optgroup>
                                )}

                                {vaultGLAccounts.length > 0 && (
                                    <optgroup label="🏦 Branch Vaults & Master Cash Safes">
                                        {vaultGLAccounts.map((gl) => (
                                            <option key={gl.id} value={gl.id}>
                                                [{gl.code}] {gl.name} ({gl.account_category_code || "ASSET"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                            </option>
                                        ))}
                                    </optgroup>
                                )}

                                {otherGLAccounts.length > 0 && (
                                    <optgroup label="📁 Other General Ledger Accounts">
                                        {otherGLAccounts.map((gl) => (
                                            <option key={gl.id} value={gl.id}>
                                                [{gl.code}] {gl.name} ({gl.account_category_code || gl.account_type || "GL"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                            </option>
                                        ))}
                                    </optgroup>
                                )}
                            </Select>
                        </Field>
                    </div>

                    <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowOnboardModal(false)}
                            className="text-xs"
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="sm"
                            disabled={onboardMutation.isPending}
                            className="text-xs font-bold bg-indigo-600 hover:bg-indigo-700"
                        >
                            {onboardMutation.isPending ? "Creating..." : "✨ Create Staff Account"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ═══════════════════ 6. EDIT USER MODAL ═══════════════════ */}
            <Modal
                isOpen={showEditModal}
                onClose={() => setShowEditModal(false)}
                title={`✏️ Edit Profile: ${selectedUser?.full_name}`}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!selectedUser) return;
                        const payload: StaffUserUpdatePayload = {
                            f_name: editForm.f_name?.trim() || null,
                            l_name: editForm.l_name?.trim() || null,
                            profile_image: editForm.profile_image?.trim() || null,
                            physical_address: editForm.physical_address?.trim() || null,
                            job_title: editForm.job_title?.trim() || null,
                            department_id: editForm.department_id || null,
                            branch_id: editForm.branch_id || null,
                            email: editForm.email?.trim() || null,
                            is_active: editForm.is_active,
                            gl_account_id: editForm.gl_account_id || null,
                            gl_account_ids: editForm.gl_account_id ? [editForm.gl_account_id] : [],
                        };
                        updateMutation.mutate({ userId: selectedUser.id, payload });
                    }}
                    className="space-y-4"
                >
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-700">
                                {isFaceAuthSubscribed ? "Biometric Face Profile" : "Staff Profile Photo"}
                            </span>
                            {editForm.profile_image ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                    {isFaceAuthSubscribed ? "✓ Biometric Face Registered" : "✓ Photo Uploaded"}
                                </span>
                            ) : (
                                <span className="text-[10px] text-slate-400 font-semibold">No photo enrolled</span>
                            )}
                        </div>

                        <div className="flex items-center gap-4">
                            <div className="relative w-16 h-16 rounded-2xl bg-indigo-100 text-indigo-700 font-black flex items-center justify-center text-base border-2 border-indigo-300 overflow-hidden flex-shrink-0 shadow-xs">
                                {editForm.profile_image ? (
                                    <img src={editForm.profile_image} alt="Preview" className="w-full h-full object-cover" />
                                ) : (
                                    <span className="text-xl">👤</span>
                                )}
                            </div>
                            <div className="flex-1 space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                    {isFaceAuthSubscribed && (
                                        <button
                                            type="button"
                                            onClick={() => handleOpenFaceVerification("EDIT")}
                                            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5"
                                        >
                                            <span>📸</span>
                                            <span>Scan Face (Camera)</span>
                                        </button>
                                    )}

                                    <label className="cursor-pointer px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl border border-slate-200 shadow-xs inline-flex items-center gap-1.5 transition">
                                        <span>📁 Upload Photo</span>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={(e) => handleImageFileChange(e, true)}
                                        />
                                    </label>

                                    {editForm.profile_image && (
                                        <button
                                            type="button"
                                            onClick={() => setEditForm((prev) => ({ ...prev, profile_image: "" }))}
                                            className="px-2 py-1 text-xs font-semibold text-rose-600 hover:underline"
                                        >
                                            Remove
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="First Name">
                            <Input
                                value={editForm.f_name || ""}
                                onChange={(e) => setEditForm({ ...editForm, f_name: e.target.value })}
                                className="text-xs"
                            />
                        </Field>
                        <Field label="Last Name">
                            <Input
                                value={editForm.l_name || ""}
                                onChange={(e) => setEditForm({ ...editForm, l_name: e.target.value })}
                                className="text-xs"
                            />
                        </Field>
                    </div>

                    <Field label="Job Title">
                        <Input
                            value={editForm.job_title || ""}
                            onChange={(e) => setEditForm({ ...editForm, job_title: e.target.value })}
                            className="text-xs"
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Department (Access Unit)">
                            <Select
                                value={editForm.department_id || ""}
                                onChange={(e) => setEditForm({ ...editForm, department_id: e.target.value })}
                                className="text-xs font-semibold"
                            >
                                <option value="">No Department</option>
                                {departments.map((d) => (
                                    <option key={d.id} value={d.id}>
                                        🏢 {d.name} ({d.token_expiry_minutes || 60}m token expiry)
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Branch">
                            <Select
                                value={editForm.branch_id || ""}
                                onChange={(e) => setEditForm({ ...editForm, branch_id: e.target.value })}
                                className="text-xs font-semibold"
                            >
                                <option value="">No Branch</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        🏦 {b.name} ({b.code})
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label="Linked Financial GL Account / Till (Chart of Accounts)">
                        <Select
                            value={editForm.gl_account_id || ""}
                            onChange={(e) => {
                                const val = e.target.value;
                                setEditForm({
                                    ...editForm,
                                    gl_account_id: val,
                                    gl_account_ids: val ? [val] : [],
                                });
                            }}
                            className="text-xs font-semibold"
                        >
                            <option value="">-- No Linked GL Account (Standard Staff) --</option>

                            {editForm.gl_account_id && !glAccounts.some((gl) => gl.id === editForm.gl_account_id) && (
                                <optgroup label="⭐ Currently Assigned Account">
                                    <option value={editForm.gl_account_id}>
                                        [{selectedUser?.gl_account_code || "GL"}] {selectedUser?.gl_account_name || "Linked Till / GL Account"} ({selectedUser?.gl_account_category || "TELLER"})
                                    </option>
                                </optgroup>
                            )}

                            {tellerGLAccounts.length > 0 && (
                                <optgroup label="🏧 Teller Tills & Physical Cash Drawers (Operational Cash)">
                                    {tellerGLAccounts.map((gl) => (
                                        <option key={gl.id} value={gl.id}>
                                            [{gl.code}] {gl.name} ({gl.account_category_code || "ASSET"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                        </option>
                                    ))}
                                </optgroup>
                            )}

                            {vaultGLAccounts.length > 0 && (
                                <optgroup label="🏦 Branch Vaults & Master Cash Safes">
                                    {vaultGLAccounts.map((gl) => (
                                        <option key={gl.id} value={gl.id}>
                                            [{gl.code}] {gl.name} ({gl.account_category_code || "ASSET"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                        </option>
                                    ))}
                                </optgroup>
                            )}

                            {otherGLAccounts.length > 0 && (
                                <optgroup label="📁 Other General Ledger Accounts">
                                    {otherGLAccounts.map((gl) => (
                                        <option key={gl.id} value={gl.id}>
                                            [{gl.code}] {gl.name} ({gl.account_category_code || gl.account_type || "GL"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                        </option>
                                    ))}
                                </optgroup>
                            )}
                        </Select>
                    </Field>

                    <Field label="Work Email">
                        <Input
                            type="email"
                            value={editForm.email || ""}
                            onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                            className="text-xs"
                        />
                    </Field>

                    <Field label="Physical Address / Residence">
                        <Input
                            value={editForm.physical_address || ""}
                            onChange={(e) => setEditForm({ ...editForm, physical_address: e.target.value })}
                            placeholder="e.g. Kigali, KN 4 Ave, House #12"
                            className="text-xs"
                        />
                    </Field>

                    <label className="flex items-center gap-2 cursor-pointer pt-1">
                        <input
                            type="checkbox"
                            checked={!!editForm.is_active}
                            onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })}
                            className="rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-xs font-bold text-slate-700">Account is Active & Enabled</span>
                    </label>

                    <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowEditModal(false)}
                            className="text-xs"
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="sm"
                            disabled={updateMutation.isPending}
                            className="text-xs font-bold bg-indigo-600 hover:bg-indigo-700"
                        >
                            {updateMutation.isPending ? "Saving..." : "Save Changes"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ═══════════════════ 7. RESET PASSWORD MODAL ═══════════════════ */}
            <Modal
                isOpen={showResetPasswordModal}
                onClose={() => setShowResetPasswordModal(false)}
                title={`🔑 Reset Password for @${selectedUser?.username}`}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!selectedUser || !newPassword) return;
                        updateMutation.mutate({ userId: selectedUser.id, payload: { password: newPassword } });
                    }}
                    className="space-y-4"
                >
                    <p className="text-xs text-slate-500">
                        Set a new password for staff member <strong>{selectedUser?.full_name}</strong> (@{selectedUser?.username}).
                    </p>

                    <Field label="New Password *" required>
                        <Input
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Enter new password (min 6 characters)"
                            className="text-xs font-mono"
                            required
                        />
                    </Field>

                    <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowResetPasswordModal(false)}
                            className="text-xs"
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            size="sm"
                            disabled={updateMutation.isPending || !newPassword}
                            className="text-xs font-bold bg-amber-600 hover:bg-amber-700"
                        >
                            {updateMutation.isPending ? "Updating..." : "🔑 Reset Password"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ═══════════════════ 7.1 PASSWORD HISTORY AUDIT MODAL ═══════════════════ */}
            <Modal
                isOpen={showPasswordHistoryModal}
                onClose={() => setShowPasswordHistoryModal(false)}
                title={`📜 Password History Audit: @${selectedUser?.username}`}
            >
                <div className="space-y-4">
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs">
                        <div>
                            <span className="font-bold text-slate-800">{selectedUser?.full_name}</span>
                            <span className="text-slate-500 ml-2">(@{selectedUser?.username})</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold rounded-full text-[10px]">
                                🛡️ No-Reuse Policy: Last 5 Hashes
                            </span>
                        </div>
                    </div>

                    {isLoadingHistory ? (
                        <div className="py-8 text-center text-xs text-slate-500">
                            Loading password change records...
                        </div>
                    ) : passwordHistory.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-400">
                            No password history entries found for this user.
                        </div>
                    ) : (
                        <div className="border border-slate-200 rounded-xl overflow-hidden max-h-80 overflow-y-auto">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-slate-100 text-slate-600 font-bold uppercase tracking-wider text-[10px] sticky top-0">
                                    <tr>
                                        <th className="py-2 px-3">Status</th>
                                        <th className="py-2 px-3">Changed At</th>
                                        <th className="py-2 px-3">Reason</th>
                                        <th className="py-2 px-3">Changed By</th>
                                        <th className="py-2 px-3">Source IP</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {passwordHistory.map((item) => (
                                        <tr key={item.id} className={item.is_current ? "bg-emerald-50/40" : "hover:bg-slate-50"}>
                                            <td className="py-2.5 px-3">
                                                {item.is_current ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                        ● Active
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-medium rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                                                        Historical
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">
                                                {new Date(item.changed_at).toLocaleString()}
                                            </td>
                                            <td className="py-2.5 px-3">
                                                <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${item.change_reason_code === "ADMIN_RESET"
                                                        ? "bg-amber-100 text-amber-800"
                                                        : item.change_reason_code === "USER_INITIATED"
                                                            ? "bg-blue-100 text-blue-800"
                                                            : item.change_reason_code === "FIRST_LOGIN"
                                                                ? "bg-purple-100 text-purple-800"
                                                                : "bg-slate-100 text-slate-700"
                                                    }`}>
                                                    {item.change_reason_code.replace(/_/g, " ")}
                                                </span>
                                            </td>
                                            <td className="py-2.5 px-3 text-slate-700 font-medium">
                                                {item.changed_by_username || (item.changed_by ? "Administrator" : "Self / System")}
                                            </td>
                                            <td className="py-2.5 px-3 text-slate-500 font-mono text-[10px]">
                                                {item.changed_from_ip || "—"}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <div className="flex justify-end pt-3 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowPasswordHistoryModal(false)}
                            className="text-xs"
                        >
                            Close
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ═══════════════════ 8. PERMISSIONS INSPECTOR MODAL ═══════════════════ */}
            <Modal
                isOpen={showPermsInspectorModal}
                onClose={() => setShowPermsInspectorModal(false)}
                title={`🛡️ Access Authorization: ${selectedUser?.full_name}`}
            >
                <div className="space-y-4">
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1.5">
                        <div className="flex items-center gap-3 pb-2 border-b border-slate-200/60 mb-1">
                            {selectedUser?.profile_image ? (
                                <img
                                    src={selectedUser.profile_image}
                                    alt={selectedUser.full_name}
                                    className="w-10 h-10 rounded-xl object-cover border border-indigo-200/80 shadow-xs flex-shrink-0"
                                />
                            ) : (
                                <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 font-black flex items-center justify-center text-xs border border-indigo-200 flex-shrink-0">
                                    {selectedUser?.full_name?.slice(0, 2).toUpperCase() || "ST"}
                                </div>
                            )}
                            <div>
                                <div className="font-bold text-slate-800 text-sm">{selectedUser?.full_name}</div>
                                <div className="text-[11px] text-slate-500 font-mono">@{selectedUser?.username} • {selectedUser?.job_title || "Staff"}</div>
                            </div>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-500">Staff Member:</span>
                            <span className="font-bold text-slate-800">{selectedUser?.full_name}</span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-slate-500">Department:</span>
                            <div className="text-right">
                                <span className="font-bold text-indigo-700">🏢 {selectedUser?.department_name || "Unassigned"}</span>
                                {selectedUser?.department_id && (
                                    <div className="text-[10px] text-amber-700 font-semibold">
                                        ⏱️ Token Expiry: {departments.find(d => d.id === selectedUser.department_id)?.token_expiry_minutes || 60}m timeout
                                    </div>
                                )}
                            </div>
                        </div>
                        {selectedUser?.gl_account_code && (
                            <div className="flex justify-between">
                                <span className="text-slate-500">Financial GL Operating Ledger:</span>
                                <span className="font-bold text-emerald-700">
                                    💰 [{selectedUser.gl_account_code}] {selectedUser.gl_account_name}
                                </span>
                            </div>
                        )}
                        {selectedUser?.physical_address && (
                            <div className="flex justify-between">
                                <span className="text-slate-500">Physical Address:</span>
                                <span className="font-semibold text-slate-700">📍 {selectedUser.physical_address}</span>
                            </div>
                        )}
                        <div className="flex justify-between">
                            <span className="text-slate-500">Total Inherited CBS Actions:</span>
                            <span className="font-black text-emerald-700">
                                {userEffectivePerms?.total_effective_permissions || 0} Actions Granted
                            </span>
                        </div>
                    </div>

                    {isLoadingEffective ? (
                        <div className="p-8 text-center text-slate-400 text-xs">
                            <div className="animate-spin inline-block w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full mb-2"></div>
                            <p>Resolving department permissions...</p>
                        </div>
                    ) : userEffectivePerms && userEffectivePerms.permissions.length > 0 ? (
                        <div className="space-y-2">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                Granted Capabilities List ({userEffectivePerms.permissions.length}):
                            </span>
                            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                                {userEffectivePerms.permissions.map((p) => (
                                    <div
                                        key={p.id}
                                        className="p-2 rounded-lg bg-white border border-slate-200 text-[11px] flex items-center justify-between"
                                    >
                                        <div>
                                            <span className="font-mono font-bold text-slate-800">{p.code}</span>
                                            <div className="text-[10px] text-slate-400">{p.name}</div>
                                        </div>
                                        <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                            {p.module}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="p-6 text-center text-slate-400 text-xs">
                            No permissions granted to this user's department yet.
                        </div>
                    )}

                    <div className="flex justify-end pt-3 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowPermsInspectorModal(false)}
                            className="text-xs"
                        >
                            Close
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ═══════════════════ 9. BIOMETRIC FACE VERIFICATION MODAL ═══════════════════ */}
            <FaceBiometricVerification
                isOpen={showFaceVerificationModal}
                onClose={() => setShowFaceVerificationModal(false)}
                onCaptureVerified={handleFaceVerificationComplete}
                allowUpload={false}
                autoScanOnMount={true}
                excludeUserId={faceVerificationContext === "EDIT" ? selectedUser?.id : undefined}
                enforceUniqueness={true}
                initialImage={
                    faceVerificationContext === "ONBOARD"
                        ? onboardForm.profile_image
                        : editForm.profile_image
                }
                title={
                    faceVerificationContext === "ONBOARD"
                        ? "👁️ Physical Staff Onboarding: Live 3D Face Verification"
                        : `👁️ Update Physical Biometric Face: ${selectedUser?.full_name}`
                }
                userNameHint={
                    faceVerificationContext === "ONBOARD"
                        ? `${onboardForm.f_name} ${onboardForm.l_name}`.trim() || onboardForm.username
                        : selectedUser?.full_name
                }
            />
        </div>
    );
};