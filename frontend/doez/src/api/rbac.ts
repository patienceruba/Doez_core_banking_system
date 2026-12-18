import { api } from "./client";
import type {
    Permission,
    DepartmentSummary,
    DepartmentDetail,
    Department,
    Employee,
    User,
    Role,
    UserEffectivePermissions,
    PermissionCheckResult,
    PermissionGrantResult,
    PermissionRevokeResult,
} from "./type";

export const RbacAPI = {
    // ── Permissions Catalogue (Seeded CBS Actions) ──
    listPermissions: async (params?: {
        module?: string;
        resource?: string;
        action?: string;
        search?: string;
        limit?: number;
    }): Promise<Permission[]> => {
        const res = await api.get<Permission[]>("/rbac/permissions", { params });
        return res.data;
    },

    seedPermissions: async (): Promise<{ total_in_csv: number; inserted: number; skipped_already_exist: number }> => {
        const res = await api.post("/admin/seed-permissions");
        return res.data;
    },

    // ── Department Permissions Management ──
    listDepartments: async (institution_id: string): Promise<DepartmentSummary[]> => {
        const res = await api.get<DepartmentSummary[]>("/rbac/departments", {
            params: { institution_id },
        });
        return res.data;
    },

    seedDepartments: async (institution_id: string): Promise<DepartmentSummary[]> => {
        const res = await api.post<DepartmentSummary[]>(`/rbac/institutions/${institution_id}/seed-departments`);
        return res.data;
    },

    getDepartmentDetail: async (department_id: string): Promise<DepartmentDetail> => {
        const res = await api.get<DepartmentDetail>(`/rbac/departments/${department_id}`);
        return res.data;
    },

    getDepartmentPermissions: async (department_id: string): Promise<Permission[]> => {
        const res = await api.get<Permission[]>(`/rbac/departments/${department_id}/permissions`);
        return res.data;
    },

    grantDepartmentPermissions: async (
        department_id: string,
        permission_ids: string[]
    ): Promise<PermissionGrantResult> => {
        const res = await api.post<PermissionGrantResult>(
            `/rbac/departments/${department_id}/permissions/grant`,
            { permission_ids }
        );
        return res.data;
    },

    grantDepartmentPermissionsByCode: async (
        department_id: string,
        permission_codes: string[]
    ): Promise<PermissionGrantResult> => {
        const res = await api.post<PermissionGrantResult>(
            `/rbac/departments/${department_id}/permissions/grant-by-code`,
            { permission_codes }
        );
        return res.data;
    },

    revokeDepartmentPermissions: async (
        department_id: string,
        permission_ids: string[]
    ): Promise<PermissionRevokeResult> => {
        const res = await api.post<PermissionRevokeResult>(
            `/rbac/departments/${department_id}/permissions/revoke`,
            { permission_ids }
        );
        return res.data;
    },

    revokeDepartmentPermissionsByCode: async (
        department_id: string,
        permission_codes: string[]
    ): Promise<PermissionRevokeResult> => {
        const res = await api.post<PermissionRevokeResult>(
            `/rbac/departments/${department_id}/permissions/revoke-by-code`,
            { permission_codes }
        );
        return res.data;
    },

    revokeAllDepartmentPermissions: async (department_id: string): Promise<{ detail: string }> => {
        const res = await api.delete<{ detail: string }>(`/rbac/departments/${department_id}/permissions`);
        return res.data;
    },

    cloneDepartmentPermissions: async (
        target_department_id: string,
        source_department_id: string
    ): Promise<PermissionGrantResult> => {
        const res = await api.post<PermissionGrantResult>(
            `/rbac/departments/${target_department_id}/clone-permissions`,
            { source_department_id }
        );
        return res.data;
    },

    // ── Department CRUD ──
    createDepartment: async (payload: {
        institution_id: string;
        name: string;
        parent_department_id?: string | null;
        token_expiry_minutes?: number;
    }): Promise<Department> => {
        const res = await api.post<Department>("/institution/departments", payload);
        return res.data;
    },

    updateDepartment: async (
        department_id: string,
        payload: {
            name?: string;
            parent_department_id?: string | null;
            token_expiry_minutes?: number;
        }
    ): Promise<DepartmentSummary> => {
        const res = await api.patch<DepartmentSummary>(`/rbac/departments/${department_id}`, payload);
        return res.data;
    },

    // ── Users & Effective Permissions Resolution ──
    getMyPermissions: async (): Promise<UserEffectivePermissions> => {
        const res = await api.get<UserEffectivePermissions>("/rbac/me/permissions");
        return res.data;
    },

    getUserEffectivePermissions: async (user_id: string): Promise<UserEffectivePermissions> => {
        const res = await api.get<UserEffectivePermissions>(`/rbac/users/${user_id}/effective-permissions`);
        return res.data;
    },

    checkPermission: async (user_id: string, permission_code: string): Promise<PermissionCheckResult> => {
        const res = await api.get<PermissionCheckResult>(`/rbac/users/${user_id}/check-permission`, {
            params: { permission_code },
        });
        return res.data;
    },

    // ── Roles & Institution Staff ──
    listRoles: async (institution_id?: string): Promise<Role[]> => {
        const params = institution_id ? { institution_id } : {};
        const res = await api.get<Role[]>("/rbac/roles", { params });
        return res.data;
    },

    listEmployees: async (institution_id: string): Promise<Employee[]> => {
        const res = await api.get<Employee[]>(`/institution/${institution_id}/employees`);
        return res.data;
    },
};
