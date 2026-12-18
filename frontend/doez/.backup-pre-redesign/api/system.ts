import { api } from "./client";

export interface SystemActivityOperation {
    id: string;
    institution_id?: string | null;
    activity_code: string;
    activity_name: string;
    module: string;
    operation_type_code: string;
    operation_type_name: string;
    category_code: "FINANCIAL" | "OPERATIONAL" | "ADMINISTRATIVE" | "COMPLIANCE" | "BATCH" | string;
    direction_code: "DEBIT" | "CREDIT" | "BOTH" | "NON_FINANCIAL" | string;
    default_transaction_type?: string | null;
    description?: string | null;
    gl_impact_type: "DIRECT_POSTING" | "SUSPENSE_CLEARING" | "BATCH_SETTLEMENT" | "MEMORANDUM" | "NO_GL" | string;
    is_fee_applicable: boolean;
    default_fee_code?: string | null;
    requires_approval: boolean;
    approval_threshold_amount?: number | null;
    requires_otp: boolean;
    notification_template_code?: string | null;
    is_active: boolean;
    is_system: boolean;
    metadata_?: Record<string, any> | null;
    created_at?: string;
    updated_at?: string;
}

export const SystemAPI = {
    listActivityOperations: (params?: {
        institution_id?: string;
        module?: string;
        category_code?: string;
        is_active?: boolean;
        skip?: number;
        limit?: number;
    }) =>
        api
            .get<SystemActivityOperation[]>("/system/activity-operations", { params })
            .then((r) => r.data),

    getActivityOperation: (id: string) =>
        api.get<SystemActivityOperation>(`/system/activity-operations/${id}`).then((r) => r.data),

    createActivityOperation: (data: Partial<SystemActivityOperation>) =>
        api.post<SystemActivityOperation>("/system/activity-operations", data).then((r) => r.data),

    updateActivityOperation: (id: string, data: Partial<SystemActivityOperation>) =>
        api.patch<SystemActivityOperation>(`/system/activity-operations/${id}`, data).then((r) => r.data),

    deleteActivityOperation: (id: string) =>
        api.delete(`/system/activity-operations/${id}`).then((r) => r.data),

    seedActivityOperations: (institutionId?: string) =>
        api
            .post<SystemActivityOperation[]>("/system/activity-operations/seed", null, {
                params: { institution_id: institutionId },
            })
            .then((r) => r.data),
};
