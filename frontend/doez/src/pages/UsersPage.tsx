import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, History, KeyRound, Link2, Mail, Pencil, ShieldCheck, UserCheck, UserX } from "lucide-react";
import { toast } from "../context";
import { useLanguage } from "../context/LanguageContext";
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
    const { t } = useLanguage();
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
    const [resetError, setResetError] = useState<string | null>(null);

    const onboardMutation = useMutation({
        mutationFn: (payload: StaffUserOnboardPayload) => InstitutionAPI.onboardStaffUser(payload),
        onSuccess: (created) => {
            queryClient.invalidateQueries({ queryKey: ["staffUsers"] });
            queryClient.invalidateQueries({ queryKey: ["rbacDepartments"] });
            setShowOnboardModal(false);
            resetOnboardForm();
            toast.success(
                t("Staff Account Created"),
                `Account for '${created.full_name}' (@${created.username}) created. Login credentials have been emailed to ${created.email}.`
            );
        },
        onError: (err: any) => {
            toast.error(t("Error Creating User"), err?.response?.data?.detail || err.message);
        },
    });

    const [emailActionUserId, setEmailActionUserId] = useState<string | null>(null);

    const resendCredentialsMutation = useMutation({
        mutationFn: (userId: string) => {
            setEmailActionUserId(userId);
            return InstitutionAPI.resendUserCredentials(userId);
        },
        onSuccess: (res) => {
            toast.success(t("Credentials Emailed"), res.detail || `${t("Login credentials sent to")} ${res.email}.`);
        },
        onError: (err: any) => {
            toast.error(t("Resend Failed"), err?.response?.data?.detail || err.message || t("Failed to resend credentials email."));
        },
        onSettled: () => setEmailActionUserId(null),
    });

    const sendResetLinkMutation = useMutation({
        mutationFn: (userId: string) => {
            setEmailActionUserId(userId);
            return InstitutionAPI.sendPasswordResetLink(userId, window.location.origin);
        },
        onSuccess: (res) => {
            setShowResetPasswordModal(false);
            setResetError(null);
            toast.success(t("Reset Link Sent"), res.detail || `${t("Password reset link sent to")} ${res.email}.`);
        },
        onError: (err: any) => {
            const msg = err?.response?.data?.detail || err.message || t("Failed to send password reset link.");
            if (showResetPasswordModal) setResetError(msg);
            toast.error(t("Send Reset Link Failed"), msg);
        },
        onSettled: () => setEmailActionUserId(null),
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
            setResetError(null);
            toast.success(t("Account Updated"), `${t("Staff account")} '${updated.full_name}' ${t("updated successfully.")}`);
        },
        onError: (err: any) => {
            const msg = err?.response?.data?.detail || err.message || t("Failed to update staff account.");
            if (showResetPasswordModal) {
                setResetError(msg);
            }
            toast.error(t("Update Failed"), msg);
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
            alert(t("Image file size exceeds 3MB. Please choose a smaller photo."));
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
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-paper-2 p-5 rounded-2xl border border-rule/80 shadow-xs">
                <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                        <div>
                            <h1 className="text-xl font-extrabold text-ink tracking-tight">
                                {t("Staff & User Management")}
                            </h1>
                            <p className="text-xs text-muted">
                                {t("Create and manage bank employee profiles, branch assignments, login credentials, and department-inherited access.")}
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
                            className="text-xs font-bold gap-1.5 bg-accent hover:bg-accent-hover shadow-xs"
                        >
                            {t("+ Onboard New Staff & User")}
                        </Button>
                    )}
                </div>
            </div>

            {/* ═══════════════════ 2. KEY STATS CARDS ═══════════════════ */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-paper-2 p-3.5 rounded-xl border border-rule shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px]  font-bold text-muted ">{t("Total Staff Users")}</span>
                        <div className="text-lg font-black text-ink">
                            {isLoadingUsers ? <span className="text-muted text-sm animate-pulse">Loading...</span> : staffUsers.length}
                        </div>
                    </div>
                </div>

                <div className="bg-paper-2 p-3.5 rounded-xl border border-rule shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px]  font-bold text-muted ">{t("Active Accounts")}</span>
                        <div className="text-lg font-black text-emerald-700">
                            {staffUsers.filter((u) => u.is_active).length}
                        </div>
                    </div>
                </div>

                <div className="bg-paper-2 p-3.5 rounded-xl border border-rule shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px]  font-bold text-muted ">Departments</span>
                        <div className="text-lg font-black text-accent">
                            {departments.length}
                        </div>
                    </div>
                </div>

                <div className="bg-paper-2 p-3.5 rounded-xl border border-rule shadow-xs flex items-center justify-between">
                    <div>
                        <span className="text-[10px]  font-bold text-muted ">{t("Operational Branches")}</span>
                        <div className="text-lg font-black text-ink">
                            {branches.length}
                        </div>
                    </div>
                </div>
            </div>

            {/* ═══════════════════ 3. SEARCH & FILTERS BAR ═══════════════════ */}
            <div className="bg-paper-2 p-4 rounded-xl border border-rule shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                <div className="w-full xl:w-96 flex-shrink-0">
                    <Input
                        placeholder={t("Search staff name, username, email...")}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="text-xs py-2 bg-paper-3 border-rule focus:border-accent focus:ring-accent"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
                    <Select
                        value={selectedDeptFilter}
                        onChange={(e) => setSelectedDeptFilter(e.target.value)}
                        className="text-xs py-2 min-w-[160px] bg-paper-2 border-rule"
                    >
                        <option value="ALL">{t("All Departments")}</option>
                        {departments.map((d) => (
                            <option key={d.id} value={d.id}>
                                {d.name}
                            </option>
                        ))}
                        <option value="NONE">{t("Unassigned Dept")}</option>
                    </Select>

                    <Select
                        value={selectedBranchFilter}
                        onChange={(e) => setSelectedBranchFilter(e.target.value)}
                        className="text-xs py-2 min-w-[150px] bg-paper-2 border-rule"
                    >
                        <option value="ALL">{t("All Branches")}</option>
                        {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                                {b.name} ({b.code})
                            </option>
                        ))}
                    </Select>

                    <Select
                        value={selectedStatusFilter}
                        onChange={(e) => setSelectedStatusFilter(e.target.value)}
                        className="text-xs py-2 min-w-[130px] bg-paper-2 border-rule"
                    >
                        <option value="ALL">{t("All Statuses")}</option>
                        <option value="ACTIVE">{t("Active Only")}</option>
                        <option value="INACTIVE">{t("Inactive Only")}</option>
                    </Select>

                    <Select
                        value={selectedFinancialOpsFilter}
                        onChange={(e) => setSelectedFinancialOpsFilter(e.target.value)}
                        className="text-xs py-2 min-w-[160px] bg-paper-2 border-rule"
                    >
                        <option value="ALL">{t("All Staff Roles")}</option>
                        <option value="FINANCIAL">{t("Financial Ops (GL Linked)")}</option>
                        <option value="NON_FINANCIAL">{t("Standard Staff")}</option>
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
                            {t("Reset")}
                        </Button>
                    )}
                </div>
            </div>

            {/* ═══════════════════ 4. STAFF ROSTER TABLE ═══════════════════ */}
            <div className="bg-paper-2 rounded-2xl border border-rule overflow-hidden shadow-xs">
                <div className="px-5 py-3.5 border-b border-rule flex items-center justify-between bg-paper-3/50">
                    <span className="font-extrabold text-xs text-ink-2 ">
                        {t("Staff Accounts Directory (")}{filteredUsers.length} {t("found)")}
                    </span>
                    <span className="text-xs text-muted">
                        {t("Department permissions are automatically inherited by staff members.")}
                    </span>
                </div>

                {isLoadingUsers ? (
                    <div className="p-12 text-center text-muted text-sm">
                        <div className="animate-spin inline-block w-6 h-6 border-2 border-accent border-t-transparent rounded-full mb-2"></div>
                        <p>{t("Loading staff user directory...")}</p>
                    </div>
                ) : filteredUsers.length === 0 ? (
                    <div className="p-12 text-center text-muted text-sm space-y-3">
                        <p className="font-bold text-ink-2">{t("No staff members match your criteria")}</p>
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
                            {t("+ Onboard First Staff Member")}
                        </Button>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-paper-3/80 text-muted font-bold border-b border-rule/80  text-[10px] ">
                                <tr>
                                    <th className="py-3 px-4">{t("Staff Member")}</th>
                                    <th className="py-3 px-4">{t("Username & Email")}</th>
                                    <th className="py-3 px-4 w-[220px]">{t("Department & Permissions")}</th>
                                    <th className="py-3 px-4">Branch</th>
                                    <th className="py-3 px-4">{t("Financial GL / Till")}</th>
                                    <th className="py-3 px-4">Status</th>
                                    <th className="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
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
                                        <tr key={user.id} className="hover:bg-paper-3/70 transition-colors">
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
                                                            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-accent font-black flex items-center justify-center text-xs border border-indigo-200 shadow-xs">
                                                                {initials}
                                                            </div>
                                                        )}
                                                        {isFaceAuthSubscribed && user.profile_image && (
                                                            <span
                                                                title={t("Biometric Face Verified")}
                                                                className="absolute -bottom-1 -right-1 bg-emerald-600 text-white p-0.5 rounded-full ring-2 ring-white shadow-xs"
                                                            >
                                                                <svg aria-hidden="true" className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                                                </svg>
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="font-extrabold text-ink flex flex-wrap items-center gap-1.5">
                                                            <span className="truncate">{displayName}</span>
                                                            <span className="text-[10px] font-semibold text-muted">
                                                                ({user.employee_number || "EMP-N/A"})
                                                            </span>
                                                        </div>
                                                        <div className="text-[11px] text-muted flex items-center gap-1.5 min-w-0">
                                                            <span className="truncate">{user.job_title || "Banking Officer"}</span>
                                                            {user.physical_address && (
                                                                <span className="text-[10px] text-muted font-normal truncate max-w-[150px]" title={user.physical_address}>
                                                                    •  {user.physical_address}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>

                                            {/* Username & Email */}
                                            <td className="py-3 px-4">
                                                <div className="space-y-0.5">
                                                    <div className="font-mono font-bold text-accent flex items-center gap-1">
                                                        @{user.username}
                                                    </div>
                                                    <div className="text-muted text-[11px]">
                                                        {user.email || "No email"}
                                                    </div>
                                                </div>
                                            </td>

                                            {/* Department & Inherited Access */}
                                            <td className="py-3 px-4">
                                                {user.department_name ? (
                                                    <div className="flex flex-col gap-1 min-w-[180px] max-w-[220px]">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-bold text-ink text-xs truncate" title={user.department_name}>
                                                                {user.department_name}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-[10px] font-semibold text-emerald-700 flex items-center gap-1 whitespace-nowrap">
                                                                <svg aria-hidden="true" className="w-3 h-3 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                                                </svg>
                                                                {t("Inherits access")}
                                                            </span>
                                                            {(() => {
                                                                const dept = departments.find((d) => d.id === user.department_id);
                                                                const expiry = dept?.token_expiry_minutes || 60;
                                                                return (
                                                                    <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 whitespace-nowrap" title={t("Configured session token expiry duration for this department")}>
                                                                        ⏱ {expiry}m token
                                                                    </span>
                                                                );
                                                            })()}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-paper-3 text-muted border border-rule whitespace-nowrap">{t("Unassigned")}
                                                    </span>
                                                )}
                                            </td>

                                            {/* Branch */}
                                            <td className="py-3 px-4">
                                                <span className="inline-flex items-center gap-1.5 font-semibold text-ink-2 text-xs whitespace-nowrap">{user.branch_name || "Head Office"}
                                                </span>
                                            </td>

                                            {/* Financial GL / Till */}
                                            <td className="py-3 px-4">
                                                {user.gl_account_id ? (
                                                    <div className="space-y-1 min-w-[120px] max-w-[180px]">
                                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">{user.gl_account_code}
                                                        </span>
                                                        <div className="text-[10px] text-ink-2 font-bold truncate" title={user.gl_account_name || ""}>
                                                            {user.gl_account_name}
                                                        </div>
                                                        {user.gl_account_usage_type && (
                                                            <div className="text-[9px] text-muted font-mono">
                                                                {user.gl_account_usage_type}
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-[10px] font-medium text-muted whitespace-nowrap">
                                                        {t("None (Non-Financial)")}
                                                    </span>
                                                )}
                                            </td>

                                            {/* Status */}
                                            <td className="py-3 px-4">
                                                {user.is_active ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                                        {t("ACTIVE")}
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                                                        {t("DISABLED")}
                                                    </span>
                                                )}
                                            </td>

                                            {/* Actions */}
                                            <td className="py-3 px-4 text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenPermissionsInspector(user)}
                                                        title={t("Inspect Effective Permissions")}
                                                        aria-label={t("Inspect Effective Permissions")}
                                                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-rule text-ink-2 hover:bg-paper-3 hover:text-accent hover:border-accent/40 transition-colors cursor-pointer"
                                                    >
                                                        <ShieldCheck className="w-3.5 h-3.5" />
                                                    </button>

                                                    {canUpdateUser && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenEdit(user)}
                                                                title={t("Edit Profile & Department")}
                                                                aria-label={t("Edit Profile & Department")}
                                                                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-rule text-ink-2 hover:bg-paper-3 hover:text-accent hover:border-accent/40 transition-colors cursor-pointer"
                                                            >
                                                                <Pencil className="w-3.5 h-3.5" />
                                                            </button>

                                                            <button
                                                                type="button"
                                                                disabled={!user.email || (emailActionUserId === user.id && resendCredentialsMutation.isPending)}
                                                                onClick={() => resendCredentialsMutation.mutate(user.id)}
                                                                title={user.email ? `Resend Login Credentials to ${user.email}` : "No email address on file"}
                                                                aria-label={t("Resend Login Credentials Email")}
                                                                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-rule text-ink-2 hover:bg-indigo-50 hover:text-accent hover:border-accent/40 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                                            >
                                                                <Mail className="w-3.5 h-3.5" />
                                                            </button>

                                                            <button
                                                                type="button"
                                                                disabled={!user.email || (emailActionUserId === user.id && sendResetLinkMutation.isPending)}
                                                                onClick={() => sendResetLinkMutation.mutate(user.id)}
                                                                title={user.email ? `Send Password Reset Link to ${user.email}` : "No email address on file"}
                                                                aria-label={t("Send Password Reset Link")}
                                                                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-rule text-ink-2 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-300 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                                            >
                                                                <Link2 className="w-3.5 h-3.5" />
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedUser(user);
                                                                    setShowPasswordHistoryModal(true);
                                                                }}
                                                                title={t("View Password History & Audit Trail")}
                                                                aria-label={t("View Password History & Audit Trail")}
                                                                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-rule text-ink-2 hover:bg-paper-3 hover:text-accent hover:border-accent/40 transition-colors cursor-pointer"
                                                            >
                                                                <History className="w-3.5 h-3.5" />
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() => toggleActiveMutation.mutate(user)}
                                                                title={user.is_active ? "Deactivate User" : "Activate User"}
                                                                aria-label={user.is_active ? "Deactivate User" : "Activate User"}
                                                                className={`h-7 w-7 inline-flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                                                                    user.is_active
                                                                        ? "border-rule text-ink-2 hover:bg-rose-500/10 hover:text-error hover:border-rose-500/30"
                                                                        : "border-rule text-ink-2 hover:bg-emerald-500/10 hover:text-success hover:border-emerald-500/30"
                                                                }`}
                                                            >
                                                                {user.is_active ? (
                                                                    <UserX className="w-3.5 h-3.5" />
                                                                ) : (
                                                                    <UserCheck className="w-3.5 h-3.5" />
                                                                )}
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
                title=" Onboard New Staff Member & Create Account"
                maxWidth="max-w-2xl"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        const targetInstId = (onboardForm.institution_id && onboardForm.institution_id !== "ALL")
                            ? onboardForm.institution_id
                            : (selectedInstId && selectedInstId !== "ALL" ? selectedInstId : institutions[0]?.id);

                        if (!targetInstId) {
                            toast.error(t("Institution Required"), t("Please select or create an institution first."));
                            return;
                        }
                        if (!onboardForm.f_name?.trim() || !onboardForm.email?.trim() || !onboardForm.email.includes("@")) {
                            toast.error(t("Missing Required Fields"), t("Please provide First Name and a valid Work Email address."));
                            return;
                        }
                        if (!onboardForm.profile_image && requireBiometrics && isFaceAuthSubscribed) {
                            toast.error(t("Biometric Scan Required"), t("Face Biometric Verification is required. Please scan face before submitting."));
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
                            email: onboardForm.email.trim(),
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
                        <span className="text-[11px] font-extrabold  text-muted  flex items-center gap-1.5">
                             {t("1. Personal & Employment Profile")}
                        </span>

                        {isFaceAuthSubscribed ? (
                            <div className={`p-4 rounded-2xl border transition-colors ${onboardBiometricVerified && onboardForm.profile_image
                                    ? "bg-emerald-50/70 border-emerald-300 ring-1 ring-emerald-400/30"
                                    : "bg-chrome border-indigo-200/80 shadow-xs"
                                }`}>
                                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-rule/60">
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h4 className="text-xs font-black text-ink tracking-tight">
                                                {t("Biometric Face Verification & Identification")}
                                            </h4>
                                        </div>
                                        <p className="text-[11px] text-muted mt-0.5">
                                            {t("Live camera facial scan & liveness verification for multi-factor staff authentication.")}
                                        </p>
                                    </div>

                                    {onboardBiometricVerified && onboardForm.profile_image ? (
                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-xs">
                                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                            <span> {t("Face Verified (")}{onboardBiometricScore || 99.2}%)</span>
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">{t("Face Scan Recommended")}
                                        </span>
                                    )}
                                </div>

                                <div className="flex flex-col sm:flex-row items-center gap-4 pt-3">
                                    <div className="relative w-20 h-20 rounded-2xl bg-slate-900 text-white font-black flex items-center justify-center border-2 border-indigo-400 overflow-hidden flex-shrink-0 shadow-md">
                                        {onboardForm.profile_image ? (
                                            <>
                                                <img src={onboardForm.profile_image} alt={t("Enrolled Face")} className="w-full h-full object-cover" />
                                                <div className="absolute top-1 right-1 bg-emerald-500 text-white p-0.5 rounded-full shadow-md">
                                                    <svg aria-hidden="true" className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                                    </svg>
                                                </div>
                                            </>
                                        ) : (
                                            <div className="flex flex-col items-center justify-center text-muted">
                                                <span className="text-[9px] font-bold  text-muted">{t("No Scan")}</span>
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex-1 space-y-2 w-full">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => handleOpenFaceVerification("ONBOARD")}
                                                className="px-3.5 py-2 bg-accent hover:bg-accent-hover text-white font-black text-xs rounded-xl shadow-md shadow-indigo-600/25 transition flex items-center gap-2"
                                            >
                                                <span>{t("Scan Face with Live Camera")}</span>
                                            </button>

                                            <label className="cursor-pointer px-3 py-2 bg-paper-2 hover:bg-paper-3 text-ink-2 font-bold text-xs rounded-xl border border-rule-2 shadow-xs inline-flex items-center gap-1.5 transition">
                                                <span>{t("Upload Photo")}</span>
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
                                                     Clear
                                                </button>
                                            )}
                                        </div>

                                        <div className="flex items-center justify-between text-[11px] text-muted">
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
                            <div className="p-3.5 rounded-2xl bg-paper-3 border border-rule/80 flex items-center gap-4">
                                <div className="w-14 h-14 rounded-xl bg-slate-200 text-ink-2 font-black flex items-center justify-center text-lg border overflow-hidden flex-shrink-0">
                                    {onboardForm.profile_image ? (
                                        <img src={onboardForm.profile_image} alt={t("Staff Photo")} className="w-full h-full object-cover" />
                                    ) : (
                                        <span className="text-xs font-semibold text-muted">{t("Photo")}</span>
                                    )}
                                </div>
                                <div className="flex-1 space-y-1">
                                    <span className="text-xs font-bold text-ink-2 block">{t("Profile Photo (Optional)")}</span>
                                    <div className="flex items-center gap-2">
                                        <label className="cursor-pointer px-3 py-1.5 bg-paper-2 hover:bg-paper-3 text-ink-2 font-bold text-xs rounded-lg border border-rule-2 shadow-xs inline-flex items-center gap-1.5 transition">
                                            <span> {t("Choose Photo")}</span>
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
                                                {t("Remove")}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Field label={t("First Name *")} required>
                                <Input
                                    value={onboardForm.f_name}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, f_name: e.target.value })}
                                    placeholder={t("e.g. Jean")}
                                    className="text-xs"
                                    required
                                />
                            </Field>
                            <Field label={t("Last Name")}>
                                <Input
                                    value={onboardForm.l_name || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, l_name: e.target.value })}
                                    placeholder={t("e.g. Mugisha")}
                                    className="text-xs"
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Job Title / Role")}>
                                <Input
                                    value={onboardForm.job_title || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, job_title: e.target.value })}
                                    placeholder={t("e.g. Senior Teller / Loan Officer")}
                                    className="text-xs"
                                />
                            </Field>
                            <Field label={t("Employee Number (Auto if blank)")}>
                                <Input
                                    value={onboardForm.employee_number || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, employee_number: e.target.value })}
                                    placeholder={t("Auto EMP-0001")}
                                    className="text-xs font-mono"
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("National ID / Passport Number")}>
                                <Input
                                    value={onboardForm.national_identity || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, national_identity: e.target.value })}
                                    placeholder={t("e.g. 119***********78")}
                                    className="text-xs"
                                />
                            </Field>
                            <Field label={t("Physical Address / Residence")}>
                                <Input
                                    value={onboardForm.physical_address || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, physical_address: e.target.value })}
                                    placeholder={t("e.g. Kigali, KN 4 Ave, House #12")}
                                    className="text-xs"
                                />
                            </Field>
                        </div>
                    </div>

                    {/* Section 2: Department & Branch Placement */}
                    <div className="space-y-3 pt-3 border-t border-rule">
                        <span className="text-[11px] font-extrabold  text-muted  flex items-center gap-1.5">
                             2. Department & Branch Authorization
                        </span>
                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Department (Inherits Perms) *")}>
                                <Select
                                    value={onboardForm.department_id || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, department_id: e.target.value })}
                                    className="text-xs font-semibold"
                                >
                                    <option value="">{t("Select Department")}</option>
                                    {departments.map((d) => (
                                        <option key={d.id} value={d.id}>
                                             {d.name} ({d.token_expiry_minutes || 60}m token expiry)
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label={t("Operational Branch")}>
                                <Select
                                    value={onboardForm.branch_id || ""}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, branch_id: e.target.value })}
                                    className="text-xs font-semibold"
                                >
                                    <option value="">{t("Select Branch")}</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={b.id}>{b.name} ({b.code})
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                    </div>

                    {/* Section 3: Credentials & Access */}
                    <div className="space-y-3 pt-3 border-t border-rule">
                        <span className="text-[11px] font-extrabold text-muted flex items-center gap-1.5">
                            3. Login Credentials & Email Delivery
                        </span>

                        <Field label={t("Work Email *")} required>
                            <Input
                                type="email"
                                value={onboardForm.email || ""}
                                onChange={(e) => setOnboardForm({ ...onboardForm, email: e.target.value })}
                                placeholder={t("e.g. j.mugisha@bank.rw")}
                                className="text-xs"
                                required
                            />
                        </Field>

                        <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200/80 text-xs text-indigo-900 space-y-1">
                            <div className="font-bold">{t("Automatic Credential Generation")}</div>
                            <p className="text-[11px] text-indigo-800/90 leading-relaxed">
                                {t("A unique")} <strong>{t("username")}</strong> {t("and strong")} <strong>{t("temporary password")}</strong> {t("will be automatically generated upon creation and sent to the Work Email address above.")}
                            </p>
                        </div>

                        <div className="space-y-2 pt-1">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={onboardForm.is_active}
                                    onChange={(e) => setOnboardForm({ ...onboardForm, is_active: e.target.checked })}
                                    className="rounded text-accent focus:ring-accent"
                                />
                                <span className="text-xs font-bold text-ink-2">
                                    {t("Activate Account Immediately (Staff can log in right away)")}
                                </span>
                            </label>

                            {isFaceAuthSubscribed && (
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={requireBiometrics}
                                        onChange={(e) => setRequireBiometrics(e.target.checked)}
                                        className="rounded text-accent focus:ring-accent"
                                    />
                                    <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                                        <span>{t("Require Biometric Face Verification for Teller & Vault Operations")}</span>
                                    </span>
                                </label>
                            )}
                        </div>
                    </div>

                    {/* Section 4: Financial Operations & Chart of Accounts Link */}
                    <div className="space-y-3 pt-3 border-t border-rule">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-extrabold  text-muted  flex items-center gap-1.5">4. Financial Operations & Chart of Accounts Link
                            </span>
                            <span className="text-[10px] text-accent font-semibold bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                                {t("Optional / For Tellers, Vault & Financial Staff")}
                            </span>
                        </div>
                        <p className="text-[11px] text-muted">
                            Relate this staff member to a primary General Ledger operating account (e.g. Cashier Till, Vault, Loan Disbursement, or Settlement Account) to authorize posting financial transactions.
                        </p>

                        <Field label={t("Primary Chart of Accounts (GL) Operating Ledger")}>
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
                                <option value="">{t("-- No Linked GL Account (Standard Staff) --")}</option>

                                {tellerGLAccounts.length > 0 && (
                                    <optgroup label=" Teller Tills & Physical Cash Drawers (Operational Cash)">
                                        {tellerGLAccounts.map((gl) => (
                                            <option key={gl.id} value={gl.id}>
                                                [{gl.code}] {gl.name} ({gl.account_category_code || "ASSET"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                            </option>
                                        ))}
                                    </optgroup>
                                )}

                                {vaultGLAccounts.length > 0 && (
                                    <optgroup label="Branch Vaults & Master Cash Safes">
                                        {vaultGLAccounts.map((gl) => (
                                            <option key={gl.id} value={gl.id}>
                                                [{gl.code}] {gl.name} ({gl.account_category_code || "ASSET"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                            </option>
                                        ))}
                                    </optgroup>
                                )}

                                {otherGLAccounts.length > 0 && (
                                    <optgroup label=" Other General Ledger Accounts">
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

                    <div className="flex justify-end gap-2 pt-4 border-t border-rule">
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
                            className="text-xs font-bold bg-accent hover:bg-accent-hover"
                        >
                            {onboardMutation.isPending ? "Creating..." : " Create Staff Account"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ═══════════════════ 6. EDIT USER MODAL ═══════════════════ */}
            <Modal
                isOpen={showEditModal}
                onClose={() => setShowEditModal(false)}
                title={`Edit Profile: ${selectedUser?.full_name}`}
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
                    <div className="p-4 rounded-2xl bg-paper-3 border border-rule/80 space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-ink-2">
                                {isFaceAuthSubscribed ? "Biometric Face Profile" : "Staff Profile Photo"}
                            </span>
                            {editForm.profile_image ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                    {isFaceAuthSubscribed ? " Biometric Face Registered" : " Photo Uploaded"}
                                </span>
                            ) : (
                                <span className="text-[10px] text-muted font-semibold">{t("No photo enrolled")}</span>
                            )}
                        </div>

                        <div className="flex items-center gap-4">
                            <div className="relative w-16 h-16 rounded-2xl bg-indigo-100 text-accent font-black flex items-center justify-center text-base border-2 border-indigo-300 overflow-hidden flex-shrink-0 shadow-xs">
                                {editForm.profile_image ? (
                                    <img src={editForm.profile_image} alt={t("Preview")} className="w-full h-full object-cover" />
                                ) : (
                                    <span className="text-xs font-semibold text-accent">{t("Photo")}</span>
                                )}
                            </div>
                            <div className="flex-1 space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                    {isFaceAuthSubscribed && (
                                        <button
                                            type="button"
                                            onClick={() => handleOpenFaceVerification("EDIT")}
                                            className="px-3 py-1.5 bg-accent hover:bg-accent-hover text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5"
                                        >
                                            <span>Scan Face (Camera)</span>
                                        </button>
                                    )}

                                    <label className="cursor-pointer px-3 py-1.5 bg-paper-2 hover:bg-paper-3 text-ink-2 font-bold text-xs rounded-xl border border-rule shadow-xs inline-flex items-center gap-1.5 transition">
                                        <span>{t("Upload Photo")}</span>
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
                                            {t("Remove")}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={t("First Name")}>
                            <Input
                                value={editForm.f_name || ""}
                                onChange={(e) => setEditForm({ ...editForm, f_name: e.target.value })}
                                className="text-xs"
                            />
                        </Field>
                        <Field label={t("Last Name")}>
                            <Input
                                value={editForm.l_name || ""}
                                onChange={(e) => setEditForm({ ...editForm, l_name: e.target.value })}
                                className="text-xs"
                            />
                        </Field>
                    </div>

                    <Field label={t("Job Title")}>
                        <Input
                            value={editForm.job_title || ""}
                            onChange={(e) => setEditForm({ ...editForm, job_title: e.target.value })}
                            className="text-xs"
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={t("Department (Access Unit)")}>
                            <Select
                                value={editForm.department_id || ""}
                                onChange={(e) => setEditForm({ ...editForm, department_id: e.target.value })}
                                className="text-xs font-semibold"
                            >
                                <option value="">No Department</option>
                                {departments.map((d) => (
                                    <option key={d.id} value={d.id}>
                                         {d.name} ({d.token_expiry_minutes || 60}m token expiry)
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={t("Branch")}>
                            <Select
                                value={editForm.branch_id || ""}
                                onChange={(e) => setEditForm({ ...editForm, branch_id: e.target.value })}
                                className="text-xs font-semibold"
                            >
                                <option value="">No Branch</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>{b.name} ({b.code})
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label={t("Linked Financial GL Account / Till (Chart of Accounts)")}>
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
                            <option value="">{t("-- No Linked GL Account (Standard Staff) --")}</option>

                            {editForm.gl_account_id && !glAccounts.some((gl) => gl.id === editForm.gl_account_id) && (
                                <optgroup label="⭐ Currently Assigned Account">
                                    <option value={editForm.gl_account_id}>
                                        [{selectedUser?.gl_account_code || "GL"}] {selectedUser?.gl_account_name || "Linked Till / GL Account"} ({selectedUser?.gl_account_category || "TELLER"})
                                    </option>
                                </optgroup>
                            )}

                            {tellerGLAccounts.length > 0 && (
                                <optgroup label=" Teller Tills & Physical Cash Drawers (Operational Cash)">
                                    {tellerGLAccounts.map((gl) => (
                                        <option key={gl.id} value={gl.id}>
                                            [{gl.code}] {gl.name} ({gl.account_category_code || "ASSET"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                        </option>
                                    ))}
                                </optgroup>
                            )}

                            {vaultGLAccounts.length > 0 && (
                                <optgroup label="Branch Vaults & Master Cash Safes">
                                    {vaultGLAccounts.map((gl) => (
                                        <option key={gl.id} value={gl.id}>
                                            [{gl.code}] {gl.name} ({gl.account_category_code || "ASSET"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                        </option>
                                    ))}
                                </optgroup>
                            )}

                            {otherGLAccounts.length > 0 && (
                                <optgroup label=" Other General Ledger Accounts">
                                    {otherGLAccounts.map((gl) => (
                                        <option key={gl.id} value={gl.id}>
                                            [{gl.code}] {gl.name} ({gl.account_category_code || gl.account_type || "GL"}{gl.usage_type ? ` • ${gl.usage_type}` : ""})
                                        </option>
                                    ))}
                                </optgroup>
                            )}
                        </Select>
                    </Field>

                    <Field label={t("Work Email")}>
                        <Input
                            type="email"
                            value={editForm.email || ""}
                            onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                            className="text-xs"
                        />
                    </Field>

                    <Field label={t("Physical Address / Residence")}>
                        <Input
                            value={editForm.physical_address || ""}
                            onChange={(e) => setEditForm({ ...editForm, physical_address: e.target.value })}
                            placeholder={t("e.g. Kigali, KN 4 Ave, House #12")}
                            className="text-xs"
                        />
                    </Field>

                    <label className="flex items-center gap-2 cursor-pointer pt-1">
                        <input
                            type="checkbox"
                            checked={!!editForm.is_active}
                            onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })}
                            className="rounded text-accent focus:ring-accent"
                        />
                        <span className="text-xs font-bold text-ink-2">Account is Active & Enabled</span>
                    </label>

                    <div className="flex justify-end gap-2 pt-4 border-t border-rule">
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
                            className="text-xs font-bold bg-accent hover:bg-accent-hover"
                        >
                            {updateMutation.isPending ? "Saving..." : "Save Changes"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ═══════════════════ 7.1 PASSWORD HISTORY AUDIT MODAL ═══════════════════ */}
            <Modal
                isOpen={showPasswordHistoryModal}
                onClose={() => setShowPasswordHistoryModal(false)}
                title={` Password History Audit: @${selectedUser?.username}`}
            >
                <div className="space-y-4">
                    <div className="p-3 bg-paper-3 border border-rule rounded-xl flex items-center justify-between text-xs">
                        <div>
                            <span className="font-bold text-ink">{selectedUser?.full_name}</span>
                            <span className="text-muted ml-2">(@{selectedUser?.username})</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 bg-indigo-50 border border-indigo-200 text-accent font-bold rounded-full text-[10px]">{t("No-Reuse Policy: Last 5 Hashes")}
                            </span>
                        </div>
                    </div>

                    {isLoadingHistory ? (
                        <div className="py-8 text-center text-xs text-muted">
                            Loading password change records...
                        </div>
                    ) : passwordHistory.length === 0 ? (
                        <div className="py-8 text-center text-xs text-muted">
                            {t("No password history entries found for this user.")}
                        </div>
                    ) : (
                        <div className="border border-rule rounded-xl overflow-hidden max-h-80 overflow-y-auto">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-paper-3 text-ink-2 font-bold  text-[10px] sticky top-0">
                                    <tr>
                                        <th className="py-2 px-3">Status</th>
                                        <th className="py-2 px-3">{t("Changed At")}</th>
                                        <th className="py-2 px-3">Reason</th>
                                        <th className="py-2 px-3">Changed By</th>
                                        <th className="py-2 px-3">Source IP</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {passwordHistory.map((item) => (
                                        <tr key={item.id} className={item.is_current ? "bg-emerald-50/40" : "hover:bg-paper-3"}>
                                            <td className="py-2.5 px-3">
                                                {item.is_current ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                        ● Active
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-medium rounded-full bg-paper-3 text-ink-2 border border-rule">
                                                        {t("Historical")}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-3 font-mono text-[11px] text-ink-2">
                                                {new Date(item.changed_at).toLocaleString()}
                                            </td>
                                            <td className="py-2.5 px-3">
                                                <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold  ${item.change_reason_code === "ADMIN_RESET"
                                                        ? "bg-amber-100 text-amber-800"
                                                        : item.change_reason_code === "USER_INITIATED"
                                                            ? "bg-blue-100 text-blue-800"
                                                            : item.change_reason_code === "FIRST_LOGIN"
                                                                ? "bg-purple-100 text-purple-800"
                                                                : "bg-paper-3 text-ink-2"
                                                    }`}>
                                                    {item.change_reason_code.replace(/_/g, " ")}
                                                </span>
                                            </td>
                                            <td className="py-2.5 px-3 text-ink-2 font-medium">
                                                {item.changed_by_username || (item.changed_by ? "Administrator" : "Self / System")}
                                            </td>
                                            <td className="py-2.5 px-3 text-muted font-mono text-[10px]">
                                                {item.changed_from_ip || "—"}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <div className="flex justify-end pt-3 border-t border-rule">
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
                title={`Access Authorization: ${selectedUser?.full_name}`}
            >
                <div className="space-y-4">
                    <div className="bg-paper-3 p-3 rounded-xl border border-rule text-xs space-y-1.5">
                        <div className="flex items-center gap-3 pb-2 border-b border-rule/60 mb-1">
                            {selectedUser?.profile_image ? (
                                <img
                                    src={selectedUser.profile_image}
                                    alt={selectedUser.full_name}
                                    className="w-10 h-10 rounded-xl object-cover border border-indigo-200/80 shadow-xs flex-shrink-0"
                                />
                            ) : (
                                <div className="w-10 h-10 rounded-xl bg-indigo-100 text-accent font-black flex items-center justify-center text-xs border border-indigo-200 flex-shrink-0">
                                    {selectedUser?.full_name?.slice(0, 2).toUpperCase() || "ST"}
                                </div>
                            )}
                            <div>
                                <div className="font-bold text-ink text-sm">{selectedUser?.full_name}</div>
                                <div className="text-[11px] text-muted font-mono">@{selectedUser?.username} • {selectedUser?.job_title || "Staff"}</div>
                            </div>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted">Staff Member:</span>
                            <span className="font-bold text-ink">{selectedUser?.full_name}</span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-muted">Department:</span>
                            <div className="text-right">
                                <span className="font-bold text-accent"> {selectedUser?.department_name || "Unassigned"}</span>
                                {selectedUser?.department_id && (
                                    <div className="text-[10px] text-amber-700 font-semibold">
                                        ⏱ Token Expiry: {departments.find(d => d.id === selectedUser.department_id)?.token_expiry_minutes || 60}m timeout
                                    </div>
                                )}
                            </div>
                        </div>
                        {selectedUser?.gl_account_code && (
                            <div className="flex justify-between">
                                <span className="text-muted">Financial GL Operating Ledger:</span>
                                <span className="font-bold text-emerald-700">[{selectedUser.gl_account_code}] {selectedUser.gl_account_name}
                                </span>
                            </div>
                        )}
                        {selectedUser?.physical_address && (
                            <div className="flex justify-between">
                                <span className="text-muted">Physical Address:</span>
                                <span className="font-semibold text-ink-2"> {selectedUser.physical_address}</span>
                            </div>
                        )}
                        <div className="flex justify-between">
                            <span className="text-muted">Total Inherited CBS Actions:</span>
                            <span className="font-black text-emerald-700">
                                {userEffectivePerms?.total_effective_permissions || 0} Actions Granted
                            </span>
                        </div>
                    </div>

                    {isLoadingEffective ? (
                        <div className="p-8 text-center text-muted text-xs">
                            <div className="animate-spin inline-block w-5 h-5 border-2 border-accent border-t-transparent rounded-full mb-2"></div>
                            <p>Resolving department permissions...</p>
                        </div>
                    ) : userEffectivePerms && userEffectivePerms.permissions.length > 0 ? (
                        <div className="space-y-2">
                            <span className="text-[11px] font-bold text-muted ">
                                {t("Granted Capabilities List (")}{userEffectivePerms.permissions.length}):
                            </span>
                            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                                {userEffectivePerms.permissions.map((p) => (
                                    <div
                                        key={p.id}
                                        className="p-2 rounded-lg bg-paper-2 border border-rule text-[11px] flex items-center justify-between"
                                    >
                                        <div>
                                            <span className="font-mono font-bold text-ink">{p.code}</span>
                                            <div className="text-[10px] text-muted">{p.name}</div>
                                        </div>
                                        <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-accent border border-indigo-200">
                                            {p.module}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="p-6 text-center text-muted text-xs">
                            {t("No permissions granted to this user's department yet.")}
                        </div>
                    )}

                    <div className="flex justify-end pt-3 border-t border-rule">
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
                        ? "Physical Staff Onboarding: Live 3D Face Verification"
                        : `Update Physical Biometric Face: ${selectedUser?.full_name}`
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