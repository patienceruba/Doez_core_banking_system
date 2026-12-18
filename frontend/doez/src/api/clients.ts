import { api } from "./client";
import type {
    Client,
    ClientDetail,
    ClientAddress,
    ClientContact,
    ClientIdentification,
    ClientNextOfKin,
    ClientEmployment,
    ClientNote,
    ClientConsent,
} from "./types";

export interface ListClientsParams {
    institution_id: string;
    branch_id?: string;
    q?: string;
    status?: string;
    kyc_status?: string;
    skip?: number;
    limit?: number;
}

export const ClientAPI = {
    list: (params: ListClientsParams) =>
        api.get<Client[]>("/clients", { params }).then((r) => r.data),

    get: (id: string) =>
        api.get<ClientDetail>(`/clients/${id}`).then((r) => r.data),

    create: (data: Partial<Client> & { addresses?: any[]; contacts?: any[]; identifications?: any[] }) =>
        api.post<Client>("/clients", data).then((r) => r.data),

    update: (id: string, data: Partial<Client>) =>
        api.patch<Client>(`/clients/${id}`, data).then((r) => r.data),

    updateKycStatus: (id: string, kycStatus: string) =>
        api.patch<Client>(`/clients/${id}/kyc-status`, null, { params: { kyc_status: kycStatus } }).then((r) => r.data),

    approve: (id: string, notes?: string) =>
        api.post<Client>(`/clients/${id}/approve`, null, { params: { notes } }).then((r) => r.data),

    reject: (id: string, reason?: string) =>
        api.post<Client>(`/clients/${id}/reject`, null, { params: { reason } }).then((r) => r.data),

    addAddress: (clientId: string, data: Partial<ClientAddress>) =>
        api.post<ClientAddress>(`/clients/${clientId}/addresses`, data).then((r) => r.data),

    addContact: (clientId: string, data: Partial<ClientContact>) =>
        api.post<ClientContact>(`/clients/${clientId}/contacts`, data).then((r) => r.data),

    addIdentification: (clientId: string, data: Partial<ClientIdentification>) =>
        api.post<ClientIdentification>(`/clients/${clientId}/identifications`, data).then((r) => r.data),

    verifyIdentification: (identId: string) =>
        api.patch<ClientIdentification>(`/clients/identifications/${identId}/verify`).then((r) => r.data),

    addNextOfKin: (clientId: string, data: Partial<ClientNextOfKin>) =>
        api.post<ClientNextOfKin>(`/clients/${clientId}/next-of-kin`, data).then((r) => r.data),

    addEmployment: (clientId: string, data: Partial<ClientEmployment>) =>
        api.post<ClientEmployment>(`/clients/${clientId}/employment`, data).then((r) => r.data),

    recordConsent: (clientId: string, data: Partial<ClientConsent>) =>
        api.post<ClientConsent>(`/clients/${clientId}/consents`, data).then((r) => r.data),

    addNote: (clientId: string, data: { note: string; is_pinned?: boolean }) =>
        api.post<ClientNote>(`/clients/${clientId}/notes`, data).then((r) => r.data),

    // Media & File Endpoints (Saved on backend server & database)
    getClientMedia: (clientId: string) =>
        api.get<any>(`/clients/${clientId}/media`).then((r) => r.data),

    saveClientMedia: (clientId: string, data: any) =>
        api.post<any>(`/clients/${clientId}/media`, data).then((r) => r.data),

    deletePhoto: (clientId: string) =>
        api.delete<any>(`/clients/${clientId}/photo`).then((r) => r.data),

    deleteSignature: (clientId: string) =>
        api.delete<any>(`/clients/${clientId}/signature`).then((r) => r.data),

    listDocuments: (clientId: string) =>
        api.get<any[]>(`/clients/${clientId}/documents`).then((r) => r.data),

    uploadDocument: (clientId: string, data: { title: string; type_code?: string; file_name: string; file_data: string }) =>
        api.post<any>(`/clients/${clientId}/documents`, data).then((r) => r.data),

    verifyDocument: (clientId: string, docId: string) =>
        api.patch<any>(`/clients/${clientId}/documents/${docId}/verify`).then((r) => r.data),

    deleteDocument: (clientId: string, docId: string) =>
        api.delete(`/clients/${clientId}/documents/${docId}`).then((r) => r.data),
};
