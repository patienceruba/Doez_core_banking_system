import { api } from "./client";

export interface ChequeSummary {
    pending_requests?: number;
    registered_books?: number;
    total_books: number;
    active_books: number;
    total_leaves: number;
    unused_leaves: number;
    presented_leaves: number;
    cleared_leaves: number;
    bounced_leaves: number;
    stopped_leaves: number;
    total_cleared_amount: string | number;
}

export interface ChequeBookRequest {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    account_id: string;
    account_number: string;
    currency: string;
    request_number: string;
    requested_pages: number;
    fee_amount?: string | number;
    fee_waived?: boolean;
    status: string;
    notes?: string | null;
    requested_at: string;
    registered_at?: string | null;
    issued_at?: string | null;
    cheque_book_id?: string | null;
}

export interface ChequeBook {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    account_id: string;
    account_number: string;
    request_id?: string | null;
    book_number: string;
    start_leaf_number: number;
    end_leaf_number: number;
    total_leaves: number;
    leaves_used: number;
    currency: string;
    status: string;
    registered_at?: string | null;
    issued_at?: string | null;
    collected_by?: string | null;
}

export interface ChequeLeaf {
    id: string;
    cheque_book_id: string;
    institution_id: string;
    account_id: string;
    leaf_number: string;
    status: string;
    payee_name?: string | null;
    amount?: string | number | null;
    currency?: string | null;
    issue_date?: string | null;
    presented_date?: string | null;
    cleared_date?: string | null;
    bounce_reason_code?: string | null;
    bounce_reason?: string | null;
    stop_reason?: string | null;
    clearing_type?: string | null;
    reference_number?: string | null;
}

export interface ChequeStopPayment {
    id: string;
    institution_id: string;
    account_id: string;
    cheque_book_id?: string | null;
    leaf_number: string;
    reason: string;
    status: string;
    requested_at: string;
    released_at?: string | null;
}

export interface ChequeReport {
    from_date?: string | null;
    to_date?: string | null;
    total_requests: number;
    total_registered_books: number;
    total_issued_books: number;
    total_leaves_issued: number;
    unused_leaves: number;
    presented_leaves: number;
    cleared_leaves: number;
    bounced_leaves: number;
    stopped_leaves: number;
    total_presented_amount: string | number;
    total_cleared_amount: string | number;
    total_bounced_amount: string | number;
    books: ChequeBook[];
    leaves: ChequeLeaf[];
}

export const ChequesAPI = {
    getSummary: () => api.get<ChequeSummary>("/cheques/summary").then((r) => r.data),
    listRequests: (params?: { account_id?: string; status?: string }) =>
        api.get<ChequeBookRequest[]>("/cheques/requests", { params }).then((r) => r.data),
    createRequest: (data: { account_id: string; requested_pages: number; notes?: string; waive_fee?: boolean }) =>
        api.post<ChequeBookRequest>("/cheques/requests", data).then((r) => r.data),
    listBooks: (params?: { account_id?: string; status?: string }) =>
        api.get<ChequeBook[]>("/cheques/books", { params }).then((r) => r.data),
    registerBook: (data: {
        request_id?: string;
        account_id?: string;
        start_leaf_number: number;
        end_leaf_number: number;
        book_number?: string;
    }) => api.post<ChequeBook>("/cheques/books/register", data).then((r) => r.data),
    issueRegisteredBook: (bookId: string, data?: { collected_by?: string }) =>
        api.post<ChequeBook>(`/cheques/books/${bookId}/issue`, data || {}).then((r) => r.data),
    issueBook: (data: { account_id: string; total_leaves: number; start_leaf_number?: number }) =>
        api.post<ChequeBook>("/cheques/books", data).then((r) => r.data),
    getReports: (params?: { account_id?: string; from_date?: string; to_date?: string; status?: string }) =>
        api.get<ChequeReport>("/cheques/reports", { params }).then((r) => r.data),
    listBookLeaves: (bookId: string, status?: string) =>
        api.get<ChequeLeaf[]>(`/cheques/books/${bookId}/leaves`, { params: status ? { status } : undefined }).then((r) => r.data),
    listLeaves: (params?: { account_id?: string; status?: string; search?: string }) =>
        api.get<ChequeLeaf[]>("/cheques/leaves", { params }).then((r) => r.data),
    validateLeaf: (params: { cheque_leaf_id?: string; account_id?: string; leaf_number?: string }) =>
        api.get<ChequeLeaf>("/cheques/leaves/validate", { params }).then((r) => r.data),
    encashLeaf: (data: {
        cheque_leaf_id?: string;
        account_id?: string;
        leaf_number?: string;
        payee_name: string;
        amount: number;
        reference_number?: string;
    }) => api.post<ChequeLeaf>("/cheques/leaves/encash", data).then((r) => r.data),
    presentLeaf: (data: {
        cheque_leaf_id?: string;
        account_id?: string;
        leaf_number?: string;
        payee_name: string;
        amount: number;
        clearing_type: "INWARD" | "OUTWARD" | "INTERNAL";
    }) => api.post<ChequeLeaf>("/cheques/leaves/present", data).then((r) => r.data),
    clearLeaf: (leafId: string) =>
        api.post<ChequeLeaf>(`/cheques/leaves/${leafId}/clear`).then((r) => r.data),
    bounceLeaf: (leafId: string, data: { bounce_reason_code: string; bounce_reason?: string }) =>
        api.post<ChequeLeaf>(`/cheques/leaves/${leafId}/bounce`, data).then((r) => r.data),
    listStopPayments: (params?: { account_id?: string; status?: string }) =>
        api.get<ChequeStopPayment[]>("/cheques/stop-payments", { params }).then((r) => r.data),
    createStopPayment: (data: { account_id: string; leaf_number: string; reason: string }) =>
        api.post<ChequeStopPayment>("/cheques/stop-payments", data).then((r) => r.data),
    releaseStopPayment: (stopId: string) =>
        api.post<ChequeStopPayment>(`/cheques/stop-payments/${stopId}/release`).then((r) => r.data),
};
