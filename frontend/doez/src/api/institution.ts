import { api } from "./client";
import type {
    LookupValue, SystemModule, Institution, InstitutionSetting, Department,
    Branch, Employee, User, Role,
} from "./types";

export interface LoanWithdrawalRestrictionPolicy {
    enabled: boolean;
    days_before_due: number;
    restriction_mode: "BLOCK_ALL" | "RESERVE_INSTALLMENT";
    block_overdue: boolean;
    allow_supervisor_override: boolean;
    custom_message?: string;
}

export const InstitutionAPI = {
    // Available System Modules
    listModules: () =>
        api.get<SystemModule[]>("/institution/modules").then(r => r.data),

    // Lookups
    listLookups: (domain?: string) =>
        api.get<LookupValue[]>("/institution/lookups", { params: { domain } }).then(r => r.data),
    createLookup: (data: Partial<LookupValue>) =>
        api.post<LookupValue>("/institution/lookups", data).then(r => r.data),
    seedCSVLookups: () =>
        api.post<{ status: string; files_processed: number; lookups_inserted: number; lookups_updated: number; currencies_seeded: number }>("/admin/seed-csv-lookups").then(r => r.data),

    // Institutions
    list: () => api.get<Institution[]>("/institution").then(r => r.data),
    getCurrent: () => api.get<Institution>("/institution/current").then(r => r.data),
    get: (id: string) => api.get<Institution>(`/institution/${id}`).then(r => r.data),
    create: (data: Partial<Institution>) =>
        api.post<Institution>("/institution", data).then(r => r.data),
    updateCurrent: (data: Partial<Institution>) =>
        api.patch<Institution>("/institution/current", data).then(r => r.data),
    update: (id: string, data: Partial<Institution>) =>
        api.patch<Institution>(`/institution/${id}`, data).then(r => r.data),

    // Settings
    getSettings: (id: string) =>
        api.get<InstitutionSetting[]>(`/institution/${id}/settings`).then(r => r.data),
    setSetting: (id: string, data: { settings_key: string; settings_value?: string }) =>
        api.post<InstitutionSetting>(`/institution/${id}/settings`, data).then(r => r.data),

    // Loan Repayment Withdrawal Protection Policy
    getLoanWithdrawalPolicy: (institutionId?: string) => {
        const url = institutionId && institutionId !== "ALL"
            ? `/institution/${institutionId}/policies/loan-withdrawal-restriction`
            : "/institution/policies/loan-withdrawal-restriction";
        return api.get<LoanWithdrawalRestrictionPolicy>(url).then(r => r.data);
    },
    updateLoanWithdrawalPolicy: (institutionId: string, policy: LoanWithdrawalRestrictionPolicy) => {
        const url = institutionId && institutionId !== "ALL"
            ? `/institution/${institutionId}/policies/loan-withdrawal-restriction`
            : "/institution/policies/loan-withdrawal-restriction";
        return api.put<LoanWithdrawalRestrictionPolicy>(url, policy).then(r => r.data);
    },

    // Departments
    listDepartments: (id?: string) => {
        if (id && id !== "ALL") {
            return api.get<Department[]>(`/institution/${id}/departments`).then(r => r.data);
        }
        return api.get<Department[]>("/institution/departments").then(r => r.data);
    },
    createDepartment: (data: Partial<Department>) =>
        api.post<Department>("/institution/departments", data).then(r => r.data),
    updateDepartment: (id: string, data: Partial<Department>) =>
        api.patch<Department>(`/institution/departments/${id}`, data).then(r => r.data),

    // Branches
    listBranches: (institutionId?: string, params?: { q?: string; status_code?: string }) => {
        if (institutionId) {
            return api.get<Branch[]>(`/institution/${institutionId}/branches`, { params }).then(r => r.data);
        }
        return api.get<Branch[]>("/institution/branches", { params }).then(r => r.data);
    },
    getBranch: (id: string) => api.get<Branch>(`/institution/branches/${id}`).then(r => r.data),
    createBranch: (data: Partial<Branch>) =>
        api.post<Branch>("/institution/branches", data).then(r => r.data),
    updateBranch: (id: string, data: Partial<Branch>) =>
        api.patch<Branch>(`/institution/branches/${id}`, data).then(r => r.data),

    // Employees
    listEmployees: (id: string, branchId?: string) =>
        api
            .get<Employee[]>(`/institution/${id}/employees`, { params: { branch_id: branchId } })
            .then(r => r.data),
    createEmployee: (data: Partial<Employee>) =>
        api.post<Employee>("/institution/employees", data).then(r => r.data),
    updateEmployee: (id: string, data: Partial<Employee>) =>
        api.patch<Employee>(`/institution/employees/${id}`, data).then(r => r.data),

    // Staff & Users Management
    listStaffUsers: (
        institutionIdOrParams?: string | { institution_id?: string; department_id?: string; branch_id?: string; q?: string; is_active?: boolean },
        params?: { department_id?: string; branch_id?: string; q?: string; is_active?: boolean }
    ) => {
        let queryParams: Record<string, any> = {};
        if (typeof institutionIdOrParams === "object" && institutionIdOrParams !== null) {
            queryParams = { ...institutionIdOrParams };
        } else {
            queryParams = { institution_id: institutionIdOrParams || undefined, ...params };
        }
        return api.get<import("./type").StaffUserDetail[]>("/institution/users", { params: queryParams }).then(r => r.data);
    },
    onboardStaffUser: (data: import("./type").StaffUserOnboardPayload) =>
        api.post<import("./type").StaffUserDetail>("/institution/users/onboard", data).then(r => r.data),
    getStaffUser: (userId: string) =>
        api.get<import("./type").StaffUserDetail>(`/institution/users/${userId}`).then(r => r.data),
    updateStaffUser: (userId: string, data: import("./type").StaffUserUpdatePayload) =>
        api.patch<import("./type").StaffUserDetail>(`/institution/users/${userId}`, data).then(r => r.data),
    resendUserCredentials: (userId: string) =>
        api.post<{ sent: boolean; username: string; email: string; detail: string }>(`/institution/users/${userId}/resend-credentials`).then(r => r.data),
    sendPasswordResetLink: (userId: string, frontendBaseUrl?: string) =>
        api.post<{ sent: boolean; username: string; email: string; expires_in_minutes: number; detail: string }>(
            `/institution/users/${userId}/send-reset-link`,
            { frontend_base_url: frontendBaseUrl || window.location.origin }
        ).then(r => r.data),

    createUser: (data: { employee_id: string; username: string; password: string; email?: string; is_active?: boolean }) =>
        api.post<User>("/institution/users", data).then(r => r.data),
    assignUserBranch: (data: { user_id: string; branch_id: string; is_default?: boolean }) =>
        api.post("/institution/users/branches", data).then(r => r.data),
    assignUserRole: (data: { user_id: string; role_id: string }) =>
        api.post("/institution/users/roles", data).then(r => r.data),

    // Roles
    createRole: (data: { institution_id: string; name: string; description?: string; permission_ids?: string[] }) =>
        api.post<Role>("/institution/roles", data).then(r => r.data),

    // Working Days & Operating Hours
    getWorkingDays: (institutionId: string) =>
        api.get<Array<{
            id: string;
            institution_id: string;
            day_of_week_code: string;
            day_of_week_number: number;
            is_working: boolean;
            opening_time: string | null;
            closing_time: string | null;
        }>>(`/system/working-days/${institutionId}`).then(r => r.data),

    upsertWorkingDay: (data: {
        institution_id: string;
        day_of_week_code: string;
        day_of_week_number: number;
        is_working: boolean;
        opening_time?: string | null;
        closing_time?: string | null;
    }) => api.post("/system/working-days", data).then(r => r.data),

    seedWorkingDays: (institutionId: string) =>
        api.post(`/system/working-days/${institutionId}/seed`).then(r => r.data),
};