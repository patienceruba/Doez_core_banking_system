import { api } from "./client";

export interface ReconciliationRule {
    id: string;
    institution_id: string;
    code: string;
    name: string;
    description?: string | null;
    source_code: string;
    matching_criteria: Record<string, any>;
    tolerance_amount: number;
    tolerance_percent: number;
    date_tolerance_days: number;
    auto_match_exact: boolean;
    require_same_direction: boolean;
    priority: number;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface ReconciliationRuleCreatePayload {
    institution_id: string;
    code: string;
    name: string;
    description?: string;
    source_code: string;
    matching_criteria: Record<string, any>;
    tolerance_amount?: number;
    tolerance_percent?: number;
    date_tolerance_days?: number;
    auto_match_exact?: boolean;
    require_same_direction?: boolean;
    priority?: number;
    is_active?: boolean;
}

export interface ReconciliationAccount {
    id: string;
    institution_id: string;
    code: string;
    name: string;
    description?: string | null;
    source_code: string;
    account_id?: string | null;
    gl_account_id?: string | null;
    external_source?: string | null;
    external_account_ref?: string | null;
    currency_code: string;
    default_rule_id?: string | null;
    last_reconciled_at?: string | null;
    last_reconciled_balance?: number | null;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface ReconciliationAccountCreatePayload {
    institution_id: string;
    code: string;
    name: string;
    description?: string;
    source_code: string;
    account_id?: string | null;
    gl_account_id?: string | null;
    external_source?: string;
    external_account_ref?: string;
    currency_code: string;
    default_rule_id?: string | null;
}

export interface ReconciliationBatch {
    id: string;
    institution_id: string;
    reconciliation_account_id: string;
    batch_number: string;
    batch_date: string;
    period_start: string;
    period_end: string;
    opening_balance: number;
    closing_balance: number;
    total_items: number;
    matched_items: number;
    unmatched_items: number;
    exception_count: number;
    matched_amount: number;
    unmatched_amount: number;
    variance_amount: number;
    status_code: "DRAFT" | "IMPORTING" | "MATCHING" | "COMPLETED" | "APPROVED" | "REJECTED";
    started_at: string;
    completed_at?: string | null;
    reconciled_at?: string | null;
    reconciled_by?: string | null;
    notes?: string | null;
    source_file_name?: string | null;
    created_at?: string;
    updated_at?: string;
}

export interface ReconciliationBatchCreatePayload {
    institution_id: string;
    reconciliation_account_id: string;
    batch_number: string;
    batch_date: string;
    period_start: string;
    period_end: string;
    opening_balance?: number;
    closing_balance?: number;
    notes?: string;
    source_file_name?: string;
}

export interface ReconciliationItem {
    id: string;
    reconciliation_batch_id: string;
    item_source_code: "INTERNAL" | "EXTERNAL";
    source_reference?: string | null;
    source_date: string;
    value_date?: string | null;
    transaction_id?: string | null;
    amount: number;
    currency_code: string;
    description?: string | null;
    status_code: "UNMATCHED" | "MATCHED" | "DISPUTED";
    matched_at?: string | null;
    created_at?: string;
    updated_at?: string;
}

export interface ReconciliationItemCreatePayload {
    reconciliation_batch_id?: string;
    item_source_code: "INTERNAL" | "EXTERNAL";
    source_reference?: string;
    source_date: string;
    value_date?: string;
    transaction_id?: string;
    amount: number;
    currency_code: string;
    description?: string;
}

export interface ReconciliationMatch {
    id: string;
    reconciliation_batch_id: string;
    internal_item_id: string;
    external_item_id: string;
    match_type_code: string;
    confidence: number;
    matched_by?: string | null;
    matched_at: string;
    amount_difference: number;
    notes?: string | null;
}

export interface ReconciliationMatchCreatePayload {
    reconciliation_batch_id?: string;
    internal_item_id: string;
    external_item_id: string;
    match_type_code?: string;
    confidence?: number;
    amount_difference?: number;
    notes?: string;
}

export interface ReconciliationException {
    id: string;
    reconciliation_batch_id: string;
    reconciliation_item_id?: string | null;
    exception_type_code: string;
    status_code: "OPEN" | "RESOLVED" | "WAIVED";
    amount?: number | null;
    currency_code?: string | null;
    description?: string | null;
    reason?: string | null;
    resolved_by?: string | null;
    resolved_at?: string | null;
    resolution_notes?: string | null;
    adjustment_id?: string | null;
    created_at?: string;
    updated_at?: string;
}

export interface ReconciliationExceptionCreatePayload {
    reconciliation_batch_id?: string;
    reconciliation_item_id?: string;
    exception_type_code: string;
    amount?: number;
    currency_code?: string;
    description?: string;
    reason?: string;
}

export interface ReconciliationAdjustment {
    id: string;
    reconciliation_exception_id?: string | null;
    reconciliation_batch_id: string;
    adjustment_number: string;
    journal_entry_id?: string | null;
    transaction_id?: string | null;
    amount: number;
    currency_code: string;
    description: string;
    reason?: string | null;
    status_code: "DRAFT" | "POSTED";
    adjusted_by?: string | null;
    adjusted_at?: string | null;
    posted_at?: string | null;
    created_at?: string;
    updated_at?: string;
}

export interface ReconciliationAdjustmentCreatePayload {
    reconciliation_exception_id?: string;
    reconciliation_batch_id?: string;
    adjustment_number: string;
    journal_entry_id?: string;
    transaction_id?: string;
    amount: number;
    currency_code: string;
    description: string;
    reason?: string;
}

export interface ReconciliationSuggestionItem {
    suggestion_id: string;
    internal_item: ReconciliationItem;
    external_item: ReconciliationItem;
    match_type_code: string;
    confidence: number;
    amount_difference: number;
    date_difference_days: number;
    reason: string;
    requires_review: boolean;
}

export interface ReconciliationDiscrepancyItem {
    discrepancy_id: string;
    discrepancy_type: "AMOUNT_MISMATCH" | "MISSING_EXTERNAL" | "MISSING_INTERNAL" | "DUPLICATE_ENTRY" | "DATE_DRIFT" | "SIGN_INVERSION" | string;
    severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
    item?: ReconciliationItem | null;
    related_item?: ReconciliationItem | null;
    reference?: string | null;
    amount_variance?: number | null;
    error_reason: string;
    suggestion: string;
    status: string;
}

export interface ReconciliationAnalysisReport {
    batch_id: string;
    batch_number: string;
    status_code: string;
    total_items: number;
    internal_items_count: number;
    external_items_count: number;
    matched_count: number;
    unmatched_count: number;
    suggestions_count: number;
    discrepancies_count: number;
    opening_balance: number;
    closing_balance: number;
    total_internal_amount: number;
    total_external_amount: number;
    net_variance: number;
    suggestions: ReconciliationSuggestionItem[];
    discrepancies: ReconciliationDiscrepancyItem[];
    internal_items: ReconciliationItem[];
    external_items: ReconciliationItem[];
}

export const ReconciliationAPI = {
    // --- Rules ---
    listRules: async (institution_id?: string, active_only?: boolean): Promise<ReconciliationRule[]> => {
        const res = await api.get<ReconciliationRule[]>("/reconciliation/rules", {
            params: { institution_id, active_only },
        });
        return res.data;
    },

    createRule: async (payload: ReconciliationRuleCreatePayload): Promise<ReconciliationRule> => {
        const res = await api.post<ReconciliationRule>("/reconciliation/rules", payload);
        return res.data;
    },

    updateRule: async (ruleId: string, payload: Partial<ReconciliationRuleCreatePayload>): Promise<ReconciliationRule> => {
        const res = await api.patch<ReconciliationRule>(`/reconciliation/rules/${ruleId}`, payload);
        return res.data;
    },

    deleteRule: async (ruleId: string): Promise<void> => {
        await api.delete(`/reconciliation/rules/${ruleId}`);
    },

    // --- Reconciliation Accounts ---
    listAccounts: async (institution_id?: string, active_only?: boolean): Promise<ReconciliationAccount[]> => {
        const res = await api.get<ReconciliationAccount[]>("/reconciliation/accounts", {
            params: { institution_id, active_only },
        });
        return res.data;
    },

    getAccount: async (accountId: string): Promise<ReconciliationAccount> => {
        const res = await api.get<ReconciliationAccount>(`/reconciliation/accounts/${accountId}`);
        return res.data;
    },

    createAccount: async (payload: ReconciliationAccountCreatePayload): Promise<ReconciliationAccount> => {
        const res = await api.post<ReconciliationAccount>("/reconciliation/accounts", payload);
        return res.data;
    },

    updateAccount: async (accountId: string, payload: Partial<ReconciliationAccountCreatePayload>): Promise<ReconciliationAccount> => {
        const res = await api.patch<ReconciliationAccount>(`/reconciliation/accounts/${accountId}`, payload);
        return res.data;
    },

    deleteAccount: async (accountId: string): Promise<void> => {
        await api.delete(`/reconciliation/accounts/${accountId}`);
    },

    // --- Batches ---
    listBatches: async (params?: {
        institution_id?: string;
        recon_account_id?: string;
        status_code?: string;
        limit?: number;
        offset?: number;
    }): Promise<ReconciliationBatch[]> => {
        const res = await api.get<ReconciliationBatch[]>("/reconciliation/batches", { params });
        return res.data;
    },

    getBatch: async (batchId: string): Promise<ReconciliationBatch> => {
        const res = await api.get<ReconciliationBatch>(`/reconciliation/batches/${batchId}`);
        return res.data;
    },

    createBatch: async (payload: ReconciliationBatchCreatePayload): Promise<ReconciliationBatch> => {
        const res = await api.post<ReconciliationBatch>("/reconciliation/batches", payload);
        return res.data;
    },

    updateBatchStatus: async (
        batchId: string,
        status_or_payload: string | { status_code: string; notes?: string; reconciled_by?: string },
        notes?: string
    ): Promise<ReconciliationBatch> => {
        const body = typeof status_or_payload === "object"
            ? status_or_payload
            : { status_code: status_or_payload, notes };
        const res = await api.patch<ReconciliationBatch>(`/reconciliation/batches/${batchId}/status`, body);
        return res.data;
    },

    deleteBatch: async (batchId: string): Promise<void> => {
        await api.delete(`/reconciliation/batches/${batchId}`);
    },

    // --- Items & Population ---
    populateCBSItems: async (batchId: string, clear_existing_internal: boolean = false): Promise<ReconciliationItem[]> => {
        const res = await api.post<ReconciliationItem[]>(`/reconciliation/batches/${batchId}/populate-cbs-items`, {
            clear_existing_internal,
        });
        return res.data;
    },

    listItems: async (batchId: string, item_source_code?: "INTERNAL" | "EXTERNAL", status_code?: string): Promise<ReconciliationItem[]> => {
        const res = await api.get<ReconciliationItem[]>(`/reconciliation/batches/${batchId}/items`, {
            params: { item_source_code, status_code },
        });
        return res.data;
    },

    addItem: async (batchId: string, payload: ReconciliationItemCreatePayload): Promise<ReconciliationItem> => {
        const res = await api.post<ReconciliationItem>(`/reconciliation/batches/${batchId}/items`, {
            ...payload,
            reconciliation_batch_id: batchId,
        });
        return res.data;
    },

    bulkAddItems: async (batchId: string, items: ReconciliationItemCreatePayload[]): Promise<ReconciliationItem[]> => {
        const res = await api.post<ReconciliationItem[]>(`/reconciliation/batches/${batchId}/items/bulk`, items);
        return res.data;
    },

    deleteItem: async (itemId: string): Promise<void> => {
        await api.delete(`/reconciliation/items/${itemId}`);
    },

    // --- Non-Destructive Intelligence: Suggestions & Discrepancies ---
    getBatchAnalysis: async (batchId: string): Promise<ReconciliationAnalysisReport> => {
        const res = await api.get<ReconciliationAnalysisReport>(`/reconciliation/batches/${batchId}/analysis`);
        return res.data;
    },

    bulkAcceptMatches: async (batchId: string, matches: ReconciliationMatchCreatePayload[]): Promise<ReconciliationMatch[]> => {
        const res = await api.post<ReconciliationMatch[]>(`/reconciliation/batches/${batchId}/matches/bulk-accept`, {
            matches,
        });
        return res.data;
    },

    flagDiscrepanciesAsExceptions: async (batchId: string, discrepancy_ids?: string[], default_reason?: string): Promise<ReconciliationException[]> => {
        const res = await api.post<ReconciliationException[]>(`/reconciliation/batches/${batchId}/exceptions/flag-discrepancies`, {
            discrepancy_ids,
            default_reason,
        });
        return res.data;
    },

    // --- Matches ---
    listMatches: async (batchId: string): Promise<ReconciliationMatch[]> => {
        const res = await api.get<ReconciliationMatch[]>(`/reconciliation/batches/${batchId}/matches`);
        return res.data;
    },

    createMatch: async (batchId: string, payload: ReconciliationMatchCreatePayload): Promise<ReconciliationMatch> => {
        const res = await api.post<ReconciliationMatch>(`/reconciliation/batches/${batchId}/matches`, {
            ...payload,
            reconciliation_batch_id: batchId,
        });
        return res.data;
    },

    unmatch: async (matchId: string): Promise<void> => {
        await api.delete(`/reconciliation/matches/${matchId}`);
    },

    // --- Exceptions ---
    listExceptions: async (batchId: string, status_code?: string): Promise<ReconciliationException[]> => {
        const res = await api.get<ReconciliationException[]>(`/reconciliation/batches/${batchId}/exceptions`, {
            params: { status_code },
        });
        return res.data;
    },

    flagException: async (batchId: string, payload: ReconciliationExceptionCreatePayload): Promise<ReconciliationException> => {
        const res = await api.post<ReconciliationException>(`/reconciliation/batches/${batchId}/exceptions`, {
            ...payload,
            reconciliation_batch_id: batchId,
        });
        return res.data;
    },

    resolveException: async (
        exceptionId: string,
        resolved_by_or_payload: string | { resolved_by?: string; resolution_notes: string },
        resolution_notes?: string
    ): Promise<ReconciliationException> => {
        const body = typeof resolved_by_or_payload === "object"
            ? resolved_by_or_payload
            : { resolved_by: resolved_by_or_payload, resolution_notes };
        const res = await api.post<ReconciliationException>(`/reconciliation/exceptions/${exceptionId}/resolve`, body);
        return res.data;
    },

    // --- Adjustments ---
    listAdjustments: async (batchId: string): Promise<ReconciliationAdjustment[]> => {
        const res = await api.get<ReconciliationAdjustment[]>(`/reconciliation/batches/${batchId}/adjustments`);
        return res.data;
    },

    createAdjustment: async (batchId: string, payload: ReconciliationAdjustmentCreatePayload): Promise<ReconciliationAdjustment> => {
        const res = await api.post<ReconciliationAdjustment>(`/reconciliation/batches/${batchId}/adjustments`, {
            ...payload,
            reconciliation_batch_id: batchId,
        });
        return res.data;
    },

    postAdjustment: async (adjustmentId: string): Promise<ReconciliationAdjustment> => {
        const res = await api.post<ReconciliationAdjustment>(`/reconciliation/adjustments/${adjustmentId}/post`);
        return res.data;
    },

    // --- Client Accounts Balance vs Movements Audit Reconciliation ---
    getClientAccountsReconciliation: async (params?: {
        institution_id?: string;
        account_type_code?: string;
        status_code?: string;
        discrepancy_only?: boolean;
        search?: string;
        limit?: number;
        offset?: number;
    }): Promise<ClientAccountReconciliationSummary> => {
        const res = await api.get<ClientAccountReconciliationSummary>("/reconciliation/client-accounts", { params });
        return res.data;
    },

    getClientAccountMovements: async (accountId: string): Promise<ClientAccountMovementDetail> => {
        const res = await api.get<ClientAccountMovementDetail>(`/reconciliation/client-accounts/${accountId}/movements`);
        return res.data;
    },

    syncClientAccountBalance: async (accountId: string, payload?: { reason?: string; target_balance_type?: string }): Promise<ClientAccountReconciliationItem> => {
        const res = await api.post<ClientAccountReconciliationItem>(`/reconciliation/client-accounts/${accountId}/reconcile`, payload || {});
        return res.data;
    },

    bulkSyncClientAccounts: async (accountIds: string[], reason?: string): Promise<BulkClientAccountSyncResult> => {
        const res = await api.post<BulkClientAccountSyncResult>("/reconciliation/client-accounts/bulk-reconcile", {
            account_ids: accountIds,
            reason: reason || "Batch supervisory audit re-synchronization",
        });
        return res.data;
    },

    exportClientAccountsReconciliation: async (params?: {
        institution_id?: string;
        account_type_code?: string;
        status_code?: string;
        discrepancy_only?: boolean;
        search?: string;
    }): Promise<Blob> => {
        const res = await api.get("/reconciliation/client-accounts/export", {
            params,
            responseType: "blob",
        });
        return res.data;
    },
};

export interface BulkClientAccountSyncResult {
    total_processed: number;
    synchronized_count: number;
    failed_count: number;
    items: ClientAccountReconciliationItem[];
}

export interface ClientAccountReconciliationItem {
    account_id: string;
    account_number: string;
    client_id?: string | null;
    client_name?: string | null;
    client_number?: string | null;
    account_type_code: string;
    product_name?: string | null;
    currency_code: string;
    branch_name?: string | null;
    status_code: string;
    actual_ledger_balance: number;
    actual_available_balance: number;
    actual_blocked_amount: number;
    opening_balance: number;
    total_tx_credits: number;
    total_tx_debits: number;
    calculated_tx_balance: number;
    tx_count: number;
    tx_variance: number;
    total_gl_credits: number;
    total_gl_debits: number;
    calculated_gl_balance: number;
    gl_lines_count: number;
    gl_variance: number;
    loan_disbursement_count: number;
    loan_disbursement_amount: number;
    loan_disbursement_fee_count: number;
    loan_disbursement_fee_amount: number;
    loan_repayment_count: number;
    loan_repayment_amount: number;
    loan_reconciliation_issue_count: number;
    loan_reconciliation_variance: number;
    loan_reconciliation_status: "BALANCED" | "DISCREPANCY" | string;
    reconciliation_status: "BALANCED" | "DISCREPANCY" | string;
    last_activity_date?: string | null;
}

export interface ClientAccountReconciliationSummary {
    total_accounts_audited: number;
    balanced_accounts_count: number;
    discrepant_accounts_count: number;
    balanced_percentage: number;
    total_actual_balance: number;
    total_calculated_balance: number;
    total_net_variance: number;
    items: ClientAccountReconciliationItem[];
}

export interface ClientAccountTxMovement {
    id: string;
    reference_number: string;
    transaction_type_code: string;
    direction_code: "CREDIT" | "DEBIT" | string;
    amount: number;
    fee_amount?: number;
    running_balance: number;
    currency_code: string;
    channel_code?: string;
    status_code: string;
    value_date?: string | null;
    posted_at?: string | null;
    narrative?: string | null;
}

export interface ClientAccountJELine {
    line_number: number;
    gl_account_code: string;
    gl_account_name: string;
    gl_account_category: string;
    debit_amount: number;
    credit_amount: number;
    narrative?: string | null;
}

export interface ClientAccountJournalEntry {
    id: string;
    entry_number: string;
    entry_date?: string | null;
    status_code: string;
    description?: string | null;
    currency_code: string;
    lines: ClientAccountJELine[];
}

export interface ClientAccountMovementDetail {
    account: ClientAccountReconciliationItem;
    transactions: ClientAccountTxMovement[];
    journal_entries: ClientAccountJournalEntry[];
}

