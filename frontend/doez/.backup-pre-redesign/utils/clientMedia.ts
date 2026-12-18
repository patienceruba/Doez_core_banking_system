import { ClientAPI } from "../api/clients";

export interface StoredClientMedia {
    photoUrl?: string | null;
    signatureUrl?: string | null;
    signatureVerified?: boolean;
    signatureDate?: string | null;
    documents?: Array<{
        id: string;
        title: string;
        type: string;
        fileData: string;
        fileName: string;
        uploadedAt: string;
        verified: boolean;
    }>;
}

// In-memory runtime cache (Zero localStorage file persistence)
const memoryMediaCache = new Map<string, StoredClientMedia>();

// Clean up any legacy localStorage entries to free browser storage
try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("doez_cbs_client_media_")) {
            keysToRemove.push(key);
        }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
} catch {
    // Ignore storage errors
}

export const getClientMedia = (clientId: string): StoredClientMedia => {
    if (!clientId) {
        return {
            photoUrl: null,
            signatureUrl: null,
            signatureVerified: false,
            signatureDate: null,
            documents: [],
        };
    }

    const cached = memoryMediaCache.get(clientId);
    if (cached) return cached;

    return {
        photoUrl: null,
        signatureUrl: null,
        signatureVerified: false,
        signatureDate: null,
        documents: [],
    };
};

export const setCachedClientMedia = (clientId: string, media: Partial<StoredClientMedia>): StoredClientMedia => {
    if (!clientId) return getClientMedia(clientId);
    const current = getClientMedia(clientId);
    const updated: StoredClientMedia = {
        ...current,
        ...media,
    };
    memoryMediaCache.set(clientId, updated);
    return updated;
};

export const saveClientMedia = (clientId: string, media: Partial<StoredClientMedia>): StoredClientMedia => {
    const updated = setCachedClientMedia(clientId, media);

    // Persist asynchronously on backend database & disk
    if (clientId) {
        ClientAPI.saveClientMedia(clientId, {
            photo_url: updated.photoUrl,
            signature_url: updated.signatureUrl,
            signature_verified: updated.signatureVerified,
            signature_date: updated.signatureDate,
        }).catch((err) => {
            console.warn(`[ClientMedia] Failed to persist media on backend for client ${clientId}:`, err);
        });
    }

    return updated;
};

export const fetchClientMedia = async (clientId: string): Promise<StoredClientMedia> => {
    if (!clientId) return getClientMedia(clientId);
    try {
        const res = await ClientAPI.getClientMedia(clientId);
        const mappedDocs = (res.documents || []).map((d: any) => ({
            id: d.id,
            title: d.title,
            type: d.type_code,
            fileData: d.file_url,
            fileName: d.file_name,
            uploadedAt: d.uploaded_at,
            verified: d.is_verified,
        }));

        const media: StoredClientMedia = {
            photoUrl: res.photo_url || res.logo_url || null,
            signatureUrl: res.signature_url || null,
            signatureVerified: !!res.signature_verified,
            signatureDate: res.signature_date || null,
            documents: mappedDocs,
        };

        memoryMediaCache.set(clientId, media);
        return media;
    } catch {
        return getClientMedia(clientId);
    }
};
