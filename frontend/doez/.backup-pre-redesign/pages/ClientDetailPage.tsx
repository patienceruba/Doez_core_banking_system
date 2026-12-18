import React, { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ClientAPI } from "../api/clients";
import { InstitutionAPI } from "../api/institution";
import { AccountAPI } from "../api/accounts";
import { SavingsAPI } from "../api/savings";
import { formatErrorMessage } from "../api/client";
import { usePermissions } from "../hooks/usePermissions";
import { useBalancePrivacy } from "../context";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import { SignaturePad } from "../components/SignaturePad";
import { getClientMedia, saveClientMedia, type StoredClientMedia } from "../utils/clientMedia";
import {
    SALUTATION_OPTIONS,
    MARITAL_STATUS_OPTIONS,
    GENDER_OPTIONS,
    ID_TYPE_OPTIONS,
    LEGAL_STATUS_OPTIONS,
    ECONOMIC_SECTOR_OPTIONS,
    INCOME_FREQUENCY_OPTIONS,
    getSalutationLabel,
    getMaritalStatusLabel,
    getGenderLabel,
    getClientTypeLabel,
    getClientStatusLabel,
    getLegalStatusLabel,
    getEconomicSectorLabel,
    getIncomeFrequencyLabel,
    getAccountTypeLabel,
    RELATIONSHIP_OPTIONS,
    getRelationshipLabel,
} from "../constants/cbsLookups";
import type { Client } from "../api/types";

type Tab = "overview" | "accounts" | "media" | "identifications" | "contacts" | "next_of_kin" | "employment" | "notes";

export const ClientDetailPage: React.FC = () => {
    const { id = "" } = useParams();
    const qc = useQueryClient();
    const { hasPermission, isAdmin } = usePermissions();
    const { formatBalance } = useBalancePrivacy();
    const canUpdateClient = isAdmin || hasPermission("CLIENT_CLIENT_UPDATE");
    const canVerifyKyc = isAdmin || hasPermission("CLIENT_KYC_VERIFY") || hasPermission("CLIENT_CLIENT_APPROVE");
    const [tab, setTab] = useState<Tab>("overview");

    // Fetch Client 360 Details
    const { data: client, isLoading, isError, error } = useQuery({
        queryKey: ["client", id],
        queryFn: () => ClientAPI.get(id),
        enabled: !!id,
    });

    // Fetch Client Media from Backend (Persisted on server & database, zero localStorage)
    const { data: backendMedia, refetch: refetchMedia } = useQuery({
        queryKey: ["client-media", id],
        queryFn: () => ClientAPI.getClientMedia(id),
        enabled: !!id,
    });

    const [mediaState, setMediaState] = useState<{ [id: string]: StoredClientMedia }>({});
    const media: StoredClientMedia = React.useMemo(() => {
        const docs = (backendMedia?.documents || (client as any)?.documents || []).map((d: any) => ({
            id: d.id,
            title: d.title,
            type: d.type_code || d.type,
            fileData: d.file_url || d.fileData,
            fileName: d.file_name || d.fileName,
            uploadedAt: d.uploaded_at || d.uploadedAt,
            verified: d.is_verified ?? d.verified ?? false,
        }));
        return {
            photoUrl: backendMedia?.photo_url || (client as any)?.photo_url || (client as any)?.logo_url || mediaState[id]?.photoUrl || null,
            signatureUrl: backendMedia?.signature_url || (client as any)?.signature_url || mediaState[id]?.signatureUrl || null,
            signatureVerified: backendMedia?.signature_verified ?? (client as any)?.signature_verified ?? mediaState[id]?.signatureVerified ?? false,
            signatureDate: backendMedia?.signature_date || (client as any)?.signature_date || mediaState[id]?.signatureDate || null,
            documents: docs.length > 0 ? docs : (mediaState[id]?.documents || []),
        };
    }, [backendMedia, client, mediaState, id]);

    const updateCurrentMedia = (updated: StoredClientMedia) => {
        setMediaState((prev) => ({ ...prev, [id]: updated }));
    };

    // Modals
    const [showSignatureModal, setShowSignatureModal] = useState(false);
    const [showPhotoModal, setShowPhotoModal] = useState(false);
    const [showEditModal, setShowEditModal] = useState(false);
    const [photoPreview, setPhotoPreview] = useState<string | null>(null);
    const [previewDoc, setPreviewDoc] = useState<any | null>(null);
    const [editFormError, setEditFormError] = useState<string | null>(null);

    // Fetch branches for editing
    const { data: branches = [] } = useQuery({
        queryKey: ["branches", client?.institution_id],
        queryFn: () => (client?.institution_id ? InstitutionAPI.listBranches(client.institution_id) : Promise.resolve([])),
        enabled: !!client?.institution_id,
    });

    // Fetch client bank accounts
    const { data: clientAccounts = [], isLoading: accountsLoading } = useQuery({
        queryKey: ["client-accounts", id],
        queryFn: () => (client?.institution_id ? AccountAPI.list({ institution_id: client.institution_id, client_id: id }) : Promise.resolve([])),
        enabled: !!client?.institution_id && !!id,
    });

    // Fetch client fixed deposits
    const { data: clientFixedDeposits = [], isLoading: fdsLoading } = useQuery({
        queryKey: ["client-fixed-deposits", id],
        queryFn: () => (client?.institution_id ? SavingsAPI.listFixedDeposits({ institution_id: client.institution_id, client_id: id }) : Promise.resolve([])),
        enabled: !!client?.institution_id && !!id,
    });

    // Edit profile state
    const [editForm, setEditForm] = useState<Partial<Client>>({});

    const editNidDobCheck = React.useMemo(() => {
        const nid = editForm.national_identity ? String(editForm.national_identity).trim().replace(/[-\s]/g, "") : "";
        const dob = editForm.date_of_birth;
        if (!nid || !dob || nid.length !== 16 || !/^\d+$/.test(nid)) return null;
        const nidYear = parseInt(nid.substring(1, 5), 10);
        const dobYear = parseInt(String(dob).split("-")[0], 10);
        if (isNaN(nidYear) || isNaN(dobYear)) return null;
        if (nidYear === dobYear) {
            return {
                valid: true,
                message: `✓ NID birth year (${nidYear}) matches Date of Birth (${dobYear})`,
            };
        } else {
            return {
                valid: false,
                message: `⚠️ Mismatch: NID encodes birth year ${nidYear}, but Date of Birth is ${dobYear}`,
            };
        }
    }, [editForm.national_identity, editForm.date_of_birth]);

    const openEditModal = () => {
        if (!client) return;
        setEditForm({
            branch_id: client.branch_id || "",
            client_type_code: client.client_type_code || "",
            salutation_code: client.salutation_code || "",
            f_name: client.f_name || "",
            middle_name: client.middle_name || "",
            l_name: client.l_name || "",
            date_of_birth: client.date_of_birth || "",
            place_of_birth: client.place_of_birth || "",
            gender_code: client.gender_code || "",
            marital_status_code: client.marital_status_code || "",
            legal_status_code: client.legal_status_code || "",
            economic_sector_code: client.economic_sector_code || "",
            occupation_code: client.occupation_code || "",
            income_frequency_code: client.income_frequency_code || "",
            status_code: client.status_code || "",
            kyc_status_code: client.kyc_status_code || "",
            national_identity: client.national_identity || "",
            tax_identification_no: client.tax_identification_no || "",
            registration_number: client.registration_number || "",
            phone: client.phone || "",
            email: client.email || "",
            is_mobile_app_enabled: client.is_mobile_app_enabled !== false,
        });
        setEditFormError(null);
        setShowEditModal(true);
    };

    // Update Client Profile Mutation
    const updateMut = useMutation({
        mutationFn: (form: Partial<Client>) => {
            if (form.national_identity && form.date_of_birth) {
                const cleanNid = String(form.national_identity).trim().replace(/[-\s]/g, "");
                if (cleanNid.length === 16 && /^\d+$/.test(cleanNid)) {
                    const nidYear = parseInt(cleanNid.substring(1, 5), 10);
                    const dobYear = parseInt(String(form.date_of_birth).split("-")[0], 10);
                    if (!isNaN(nidYear) && !isNaN(dobYear) && nidYear !== dobYear) {
                        throw new Error(
                            `Date of Birth year (${dobYear}) does not match the birth year (${nidYear}) encoded in the National Identity (${form.national_identity}). Please align Date of Birth or National ID.`
                        );
                    }
                }
            }

            const payload: any = {
                branch_id: form.branch_id || null,
                client_type_code: form.client_type_code || null,
                salutation_code: form.salutation_code || null,
                f_name: form.f_name || null,
                middle_name: form.middle_name || null,
                l_name: form.l_name || null,
                date_of_birth: form.date_of_birth || null,
                place_of_birth: form.place_of_birth || null,
                gender_code: form.gender_code || null,
                marital_status_code: form.marital_status_code || null,
                legal_status_code: form.client_type_code === "IND" ? null : (form.legal_status_code || null),
                economic_sector_code: form.economic_sector_code || null,
                occupation_code: form.occupation_code || null,
                income_frequency_code: form.income_frequency_code || null,
                status_code: form.status_code || null,
                kyc_status_code: form.kyc_status_code || null,
                national_identity: form.national_identity || null,
                tax_identification_no: form.client_type_code === "IND" ? null : (form.tax_identification_no || null),
                registration_number: form.client_type_code === "IND" ? null : (form.registration_number || null),
                phone: form.phone || null,
                email: form.email || null,
                is_mobile_app_enabled: form.is_mobile_app_enabled !== false,
            };
            return ClientAPI.update(id, payload);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["client", id] });
            qc.invalidateQueries({ queryKey: ["clients"] });
            setShowEditModal(false);
        },
        onError: (err: any) => setEditFormError(formatErrorMessage(err)),
    });

    // Update KYC Status Mutation
    const kycMut = useMutation({
        mutationFn: (newStatus: string) => ClientAPI.updateKycStatus(id, newStatus),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["client", id] });
            qc.invalidateQueries({ queryKey: ["clients"] });
            qc.invalidateQueries({ queryKey: ["client-accounts", id] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
        },
    });

    if (isLoading) {
        return (
            <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto flex items-center justify-center min-h-[300px]">
                <Spinner />
            </div>
        );
    }
    if (isError || !client) {
        return (
            <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
                <div className="p-8 text-center space-y-4 bg-white rounded-2xl border border-slate-200">
                    <p className="text-red-600 font-medium">
                        {(error as any)?.message || "Client not found."}
                    </p>
                    <Link to="/clients" className="text-indigo-600 hover:underline text-sm font-medium">
                        ← Back to Clients Directory
                    </Link>
                </div>
            </div>
        );
    }

    const isCorporate = client.client_type_code === "CORP";

    const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = reader.result as string;
            setPhotoPreview(dataUrl);
        };
        reader.readAsDataURL(file);
    };

    const handleSavePhoto = async () => {
        if (photoPreview) {
            try {
                await ClientAPI.saveClientMedia(id, { photo_url: photoPreview });
                refetchMedia();
                qc.invalidateQueries({ queryKey: ["client", id] });
                qc.invalidateQueries({ queryKey: ["clients"] });
            } catch (err) {
                console.error("Failed to save photo:", err);
            }
            setShowPhotoModal(false);
            setPhotoPreview(null);
        }
    };

    const handleRemovePhoto = async () => {
        try {
            await ClientAPI.deletePhoto(id);
            refetchMedia();
            qc.invalidateQueries({ queryKey: ["client", id] });
            qc.invalidateQueries({ queryKey: ["clients"] });
        } catch (err) {
            console.error("Failed to delete photo:", err);
        }
    };

    const handleSaveSignature = async (sigDataUrl: string) => {
        try {
            await ClientAPI.saveClientMedia(id, {
                signature_url: sigDataUrl,
                signature_verified: true,
                signature_date: new Date().toISOString(),
            });
            refetchMedia();
            qc.invalidateQueries({ queryKey: ["client", id] });
        } catch (err) {
            console.error("Failed to save signature:", err);
        }
        setShowSignatureModal(false);
    };

    const handleRemoveSignature = async () => {
        try {
            await ClientAPI.deleteSignature(id);
            refetchMedia();
            qc.invalidateQueries({ queryKey: ["client", id] });
        } catch (err) {
            console.error("Failed to delete signature:", err);
        }
    };

    const renderKycBadge = (status: string) => {
        switch (status) {
            case "VERIFIED":
                return <Badge color="green">KYC VERIFIED</Badge>;
            case "PENDING":
                return <Badge color="blue">KYC PENDING</Badge>;
            case "REJECTED":
                return <Badge color="red">KYC REJECTED</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Breadcrumb */}
            <div className="flex items-center justify-between text-xs text-slate-500">
                <div className="flex items-center gap-2">
                    <Link to="/clients" className="hover:text-indigo-600 font-medium">
                        Clients
                    </Link>
                    <span>/</span>
                    <span className="text-slate-800 font-semibold">{client.client_number}</span>
                </div>
                <Link to="/clients" className="text-indigo-600 hover:underline font-medium">
                    ← Back to directory
                </Link>
            </div>

            {/* Client 360 Header Card */}
            <Card className="p-6 bg-white border border-slate-200/90 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="flex items-start gap-4">
                        {/* Profile Image / Logo Container with click to upload */}
                        <div className="relative group flex-shrink-0">
                            {media.photoUrl ? (
                                <img
                                    src={media.photoUrl}
                                    alt={client.f_name}
                                    className="w-20 h-20 rounded-2xl object-cover border-2 border-indigo-500/30 shadow-md"
                                />
                            ) : (
                                <div className="w-20 h-20 rounded-2xl bg-gradient-to-tr from-indigo-600 to-indigo-700 text-white flex items-center justify-center font-bold text-2xl shadow-lg shadow-indigo-600/20">
                                    {client.f_name.charAt(0)}
                                    {client.l_name ? client.l_name.charAt(0) : ""}
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={() => setShowPhotoModal(true)}
                                className="absolute inset-0 rounded-2xl bg-black/50 text-white text-[11px] font-medium opacity-0 group-hover:opacity-100 transition flex items-center justify-center backdrop-blur-xs"
                            >
                                📷 Change
                            </button>
                        </div>

                        <div>
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                                    {client.salutation_code ? `${client.salutation_code}. ` : ""}
                                    {client.f_name} {client.middle_name ? `${client.middle_name} ` : ""}{client.l_name ?? ""}
                                </h1>
                                {renderKycBadge(client.kyc_status_code)}
                                <Badge
                                    color={
                                        client.status_code === "0" || client.status_code === "ACTIVE"
                                            ? "green"
                                            : client.status_code === "PENDING_APPROVAL"
                                            ? "yellow"
                                            : client.status_code === "REJECTED" || client.status_code === "9"
                                            ? "red"
                                            : "gray"
                                    }
                                >
                                    {getClientStatusLabel(client.status_code)}
                                </Badge>
                            </div>
                            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 mt-2">
                                <span className="font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-700 font-semibold">
                                    #{client.client_number}
                                </span>
                                <span>Type: <strong>{isCorporate ? "Corporate / Business" : "Individual"}</strong></span>
                                {client.phone && <span>📞 {client.phone}</span>}
                                {client.email && (
                                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium border border-indigo-200/60">
                                        ✉️ {client.email}
                                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.2 rounded-full">
                                            ✓ Mobile OTP
                                        </span>
                                    </span>
                                )}
                                {client.is_mobile_app_enabled !== false ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        📱 Mobile App Enabled
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                        🚫 Mobile App Disabled
                                    </span>
                                )}
                                {client.national_identity && <span>🪪 ID: {client.national_identity}</span>}
                                {client.tax_identification_no && <span>💼 TIN: {client.tax_identification_no}</span>}
                            </div>
                        </div>
                    </div>

                    {/* Actions: Edit Profile & KYC */}
                    <div className="flex flex-wrap items-center gap-2 border-t md:border-t-0 pt-4 md:pt-0 border-slate-100">
                        {canUpdateClient && (
                            <Button size="sm" variant="ghost" onClick={openEditModal} className="flex items-center gap-1.5 border border-slate-300">
                                <span>✏️</span>
                                <span>Edit Profile</span>
                            </Button>
                        )}

                        {canVerifyKyc && (
                            <>
                                {client.kyc_status_code !== "VERIFIED" && (
                                    <Button
                                        size="sm"
                                        onClick={() => kycMut.mutate("VERIFIED")}
                                        disabled={kycMut.isPending}
                                        className="!bg-emerald-600 hover:!bg-emerald-700 text-white shadow-xs"
                                    >
                                        ✓ Verify KYC
                                    </Button>
                                )}
                                {client.kyc_status_code !== "REJECTED" && (
                                    <Button
                                        size="sm"
                                        variant="danger"
                                        onClick={() => kycMut.mutate("REJECTED")}
                                        disabled={kycMut.isPending}
                                    >
                                        Reject KYC
                                    </Button>
                                )}
                                {client.kyc_status_code !== "PENDING" && (
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => kycMut.mutate("PENDING")}
                                        disabled={kycMut.isPending}
                                    >
                                        Set Pending
                                    </Button>
                                )}
                            </>
                        )}
                    </div>
                </div>
            </Card>

            {/* Navigation Tabs */}
            <div className="flex gap-1 border-b border-slate-200 overflow-x-auto text-sm">
                {[
                    { id: "overview", label: "Overview 360", count: undefined },
                    { id: "accounts", label: "Bank Accounts", count: clientAccounts.length },
                    { id: "media", label: isCorporate ? "Logo & Signature" : "Photo & Signature", count: (media.photoUrl ? 1 : 0) + (media.signatureUrl ? 1 : 0) },
                    { id: "identifications", label: "Identifications", count: client.identifications?.length },
                    { id: "contacts", label: "Addresses & Contacts", count: (client.addresses?.length || 0) + (client.contacts?.length || 0) },
                    { id: "next_of_kin", label: "Next of Kin", count: client.next_of_kin?.length },
                    { id: "employment", label: "Employment", count: client.employment?.length },
                    { id: "notes", label: "Notes", count: client.notes?.length },
                ].map((t) => (
                    <button
                        key={t.id}
                        onClick={() => setTab(t.id as Tab)}
                        className={`px-4 py-3 font-medium border-b-2 -mb-px transition flex items-center gap-2 whitespace-nowrap ${
                            tab === t.id
                                ? "border-indigo-600 text-indigo-600 font-semibold"
                                : "border-transparent text-slate-600 hover:text-slate-900"
                        }`}
                    >
                        <span>{t.label}</span>
                        {typeof t.count === "number" && t.count > 0 && (
                            <span className={`px-1.5 py-0.2 rounded-full text-xs ${tab === t.id ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-600"}`}>
                                {t.count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* Tab Content */}
            {tab === "overview" && (
                <OverviewTab
                    client={client}
                    media={media}
                    onOpenPhoto={() => setShowPhotoModal(true)}
                    onOpenSig={() => setShowSignatureModal(true)}
                    onEditProfile={openEditModal}
                />
            )}
            {tab === "accounts" && (
                <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-base font-bold text-slate-900">Linked Bank Accounts</h2>
                            <p className="text-xs text-slate-500">Savings, current, deposit and loan accounts held by this customer</p>
                        </div>
                        <Link to="/accounts">
                            <Button variant="primary">
                                + Open New Account
                            </Button>
                        </Link>
                    </div>

                    {accountsLoading ? (
                        <div className="p-8 flex justify-center"><Spinner /></div>
                    ) : clientAccounts.length === 0 ? (
                        <Empty
                            title="No accounts linked"
                            description="This customer does not have any active bank accounts opened yet."
                            action={
                                <Link to="/accounts">
                                    <Button variant="primary">Open Bank Account</Button>
                                </Link>
                            }
                        />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                                <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-600">
                                    <tr>
                                        <th className="px-4 py-3">Account Number</th>
                                        <th className="px-4 py-3">Account Type</th>
                                        <th className="px-4 py-3">Currency</th>
                                        <th className="px-4 py-3 text-right">Available Balance</th>
                                        <th className="px-4 py-3 text-right">Ledger Balance</th>
                                        <th className="px-4 py-3 text-center">Status</th>
                                        <th className="px-4 py-3 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                    {clientAccounts.map((acc) => (
                                        <tr key={acc.id} className="hover:bg-slate-50 transition">
                                            <td className="px-4 py-3 font-mono font-bold text-indigo-600">
                                                <Link to={`/accounts/${acc.id}`} className="hover:underline">
                                                    {acc.account_number}
                                                </Link>
                                            </td>
                                            <td className="px-4 py-3 font-medium text-slate-900">
                                                {getAccountTypeLabel(acc.account_type_code)}
                                            </td>
                                            <td className="px-4 py-3 font-mono font-bold">
                                                {acc.currency_code}
                                            </td>
                                            <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700">
                                                {formatBalance(acc.balance?.available_balance)}
                                            </td>
                                            <td className="px-4 py-3 text-right font-mono text-slate-900">
                                                {formatBalance(acc.balance?.ledger_balance)}
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <Badge color={acc.status_code === "ACTIVE" ? "green" : "gray"}>
                                                    {acc.status_code}
                                                </Badge>
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <Link
                                                    to={`/accounts/${acc.id}`}
                                                    className="px-2.5 py-1 text-xs font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-md transition"
                                                >
                                                    360° View
                                                </Link>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {/* Fixed Deposit Term Contracts */}
                    <div className="pt-6 border-t border-slate-200 space-y-3">
                        <div className="flex justify-between items-center">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900">Fixed Deposit & Term Certificates</h3>
                                <p className="text-xs text-slate-500">Term deposit contracts booked for this customer</p>
                            </div>
                            <Link to="/deposits">
                                <Button variant="ghost">
                                    + Book Fixed Deposit
                                </Button>
                            </Link>
                        </div>

                        {fdsLoading ? (
                            <div className="p-4 flex justify-center"><Spinner /></div>
                        ) : clientFixedDeposits.length === 0 ? (
                            <p className="text-xs text-slate-400 italic py-2">No fixed deposit certificates registered for this client.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                    <thead className="bg-slate-50 text-slate-600 font-semibold uppercase">
                                        <tr>
                                            <th className="px-3 py-2">Certificate #</th>
                                            <th className="px-3 py-2 text-right">Principal</th>
                                            <th className="px-3 py-2 text-center">Rate</th>
                                            <th className="px-3 py-2 text-center">Tenure</th>
                                            <th className="px-3 py-2">Maturity Date</th>
                                            <th className="px-3 py-2 text-right">Accrued Interest</th>
                                            <th className="px-3 py-2 text-center">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {clientFixedDeposits.map((fd) => (
                                            <tr key={fd.id}>
                                                <td className="px-3 py-2 font-mono font-bold text-emerald-800">{fd.certificate_number}</td>
                                                <td className="px-3 py-2 text-right font-mono font-bold">{Number(fd.principal_amount).toLocaleString()} {fd.currency_code}</td>
                                                <td className="px-3 py-2 text-center font-semibold text-emerald-700">{fd.interest_rate}%</td>
                                                <td className="px-3 py-2 text-center">{fd.term_months} mos</td>
                                                <td className="px-3 py-2">{fd.maturity_date}</td>
                                                <td className="px-3 py-2 text-right font-mono text-emerald-700 font-semibold">+{Number(fd.accrued_interest).toLocaleString()} {fd.currency_code}</td>
                                                <td className="px-3 py-2 text-center">
                                                    <Badge color={fd.status_code === "ACTIVE" ? "green" : fd.status_code === "MATURED" ? "yellow" : "gray"}>
                                                        {fd.status_code}
                                                    </Badge>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </Card>
            )}
            {tab === "media" && (
                <MediaTab
                    clientId={id}
                    isCorporate={isCorporate}
                    media={media}
                    onOpenPhoto={() => setShowPhotoModal(true)}
                    onRemovePhoto={handleRemovePhoto}
                    onOpenSignature={() => setShowSignatureModal(true)}
                    onRemoveSignature={handleRemoveSignature}
                    onUpdateMedia={(m) => updateCurrentMedia(m)}
                    onRefreshMedia={() => {
                        refetchMedia();
                        qc.invalidateQueries({ queryKey: ["client", id] });
                    }}
                    onPreviewDoc={(doc) => setPreviewDoc(doc)}
                />
            )}
            {tab === "identifications" && <IdentificationsTab client={client} />}
            {tab === "contacts" && <ContactsAddressesTab client={client} />}
            {tab === "next_of_kin" && <NextOfKinTab client={client} />}
            {tab === "employment" && <EmploymentTab client={client} />}
            {tab === "notes" && <NotesTab client={client} />}

            {/* Edit Full Profile Modal - ALL fields mandatory */}
            <Modal open={showEditModal} title="Edit Client Demographic & Regulatory Profile (All Fields Mandatory)" onClose={() => setShowEditModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        updateMut.mutate(editForm);
                    }}
                    className="space-y-4 max-h-[80vh] overflow-y-auto px-1"
                >
                    {editFormError && (
                        <div className="p-3 bg-red-50 text-red-700 rounded-lg text-xs font-medium border border-red-200">
                            {editFormError}
                        </div>
                    )}

                    {/* Section 1: Names & Demographics */}
                    <div className="space-y-3">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 border-b pb-1">
                            1. Personal & Identity Details
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                            {branches.length > 0 && (
                                <Field label="Assigned Branch *">
                                    <Select
                                        required
                                        value={editForm.branch_id || ""}
                                        onChange={(e) => setEditForm({ ...editForm, branch_id: e.target.value })}
                                    >
                                        <option value="">-- Select Branch * --</option>
                                        {branches.map((b) => (
                                            <option key={b.id} value={b.id}>
                                                {b.name} ({b.code})
                                            </option>
                                        ))}
                                    </Select>
                                </Field>
                            )}
                            <Field label="Client Type *">
                                <Select
                                    required
                                    value={editForm.client_type_code || ""}
                                    onChange={(e) => setEditForm({ ...editForm, client_type_code: e.target.value })}
                                >
                                    <option value="">-- Select Client Type * --</option>
                                    <option value="IND">Individual (IND)</option>
                                    <option value="CORP">Corporate / Business (CORP)</option>
                                    <option value="GOV">Government Entity (GOV)</option>
                                    <option value="NGO">Non-Governmental Org (NGO)</option>
                                    <option value="GRP">Group / Cooperative (GRP)</option>
                                </Select>
                            </Field>
                        </div>

                        <div className="grid grid-cols-3 gap-3">
                            <Field label="Salutation *">
                                <Select
                                    required
                                    value={editForm.salutation_code || ""}
                                    onChange={(e) => setEditForm({ ...editForm, salutation_code: e.target.value })}
                                >
                                    <option value="">-- Select Salutation * --</option>
                                    {SALUTATION_OPTIONS.map((s) => (
                                        <option key={s.code} value={s.code}>
                                            {s.label}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label="First Name / Entity Name *">
                                <Input
                                    required
                                    value={editForm.f_name || ""}
                                    onChange={(e) => setEditForm({ ...editForm, f_name: e.target.value })}
                                />
                            </Field>
                            <Field label="Middle Name (Optional)">
                                <Input
                                    value={editForm.middle_name || ""}
                                    onChange={(e) => setEditForm({ ...editForm, middle_name: e.target.value })}
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-3 gap-3">
                            <Field label="Last Name *">
                                <Input
                                    required
                                    value={editForm.l_name || ""}
                                    onChange={(e) => setEditForm({ ...editForm, l_name: e.target.value })}
                                />
                            </Field>
                            <Field label="Date of Birth / Incorp *">
                                <Input
                                    type="date"
                                    required
                                    value={editForm.date_of_birth || ""}
                                    onChange={(e) => setEditForm({ ...editForm, date_of_birth: e.target.value })}
                                />
                                {editNidDobCheck && (
                                    <p className={`text-[10px] font-semibold mt-1 leading-tight ${editNidDobCheck.valid ? "text-emerald-600" : "text-rose-600 font-bold"}`}>
                                        {editNidDobCheck.message}
                                    </p>
                                )}
                            </Field>
                            <Field label="Place of Birth *">
                                <Input
                                    required
                                    value={editForm.place_of_birth || ""}
                                    onChange={(e) => setEditForm({ ...editForm, place_of_birth: e.target.value })}
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Gender *">
                                <Select
                                    required
                                    value={editForm.gender_code || ""}
                                    onChange={(e) => setEditForm({ ...editForm, gender_code: e.target.value })}
                                >
                                    <option value="">-- Select Gender * --</option>
                                    {GENDER_OPTIONS.map((g) => (
                                        <option key={g.code} value={g.code}>
                                            {g.label}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label="Marital Status *">
                                <Select
                                    required
                                    value={editForm.marital_status_code || ""}
                                    onChange={(e) => setEditForm({ ...editForm, marital_status_code: e.target.value })}
                                >
                                    <option value="">-- Select Marital Status * --</option>
                                    {MARITAL_STATUS_OPTIONS.map((m) => (
                                        <option key={m.code} value={m.code}>
                                            {m.label}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                    </div>

                    {/* Section 2: Regulatory, Tax & KYC */}
                    <div className="space-y-3 pt-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 border-b pb-1">
                            2. Regulatory, Tax & Status
                        </p>
                        <div className={`grid grid-cols-1 ${editForm.client_type_code === "IND" ? "sm:grid-cols-2" : "sm:grid-cols-3"} gap-3`}>
                            <Field label="National ID / Passport *">
                                <Input
                                    required
                                    value={editForm.national_identity || ""}
                                    onChange={(e) => setEditForm({ ...editForm, national_identity: e.target.value })}
                                />
                                {editNidDobCheck && (
                                    <p className={`text-[10px] font-semibold mt-1 leading-tight ${editNidDobCheck.valid ? "text-emerald-600" : "text-rose-600 font-bold"}`}>
                                        {editNidDobCheck.message}
                                    </p>
                                )}
                            </Field>

                            {editForm.client_type_code !== "IND" && (
                                <>
                                    <Field label="Tax Identification (TIN) *">
                                        <Input
                                            required
                                            value={editForm.tax_identification_no || ""}
                                            onChange={(e) => setEditForm({ ...editForm, tax_identification_no: e.target.value })}
                                        />
                                    </Field>

                                    <Field label="Business Registration # *">
                                        <Input
                                            required
                                            value={editForm.registration_number || ""}
                                            onChange={(e) => setEditForm({ ...editForm, registration_number: e.target.value })}
                                        />
                                    </Field>

                                    <Field label="Legal Structure / Status *">
                                        <Select
                                            required
                                            value={editForm.legal_status_code || ""}
                                            onChange={(e) => setEditForm({ ...editForm, legal_status_code: e.target.value })}
                                        >
                                            <option value="">-- Select Legal Status * --</option>
                                            {LEGAL_STATUS_OPTIONS.map((l) => (
                                                <option key={l.code} value={l.code}>
                                                    {l.label}
                                                </option>
                                            ))}
                                        </Select>
                                    </Field>
                                </>
                            )}
                        </div>

                        {/* Status managed via verification actions */}
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                            <div>
                                <span className="font-semibold text-slate-700 block">Lifecycle & Verification Status</span>
                                <span className="text-[11px] text-slate-400">
                                    Managed via the KYC action toolbar on the client header.
                                </span>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="px-2.5 py-1 rounded-full font-bold text-[11px] bg-slate-200 text-slate-700">
                                    KYC: {editForm.kyc_status_code || "PENDING"}
                                </span>
                                <span className={`px-2.5 py-1 rounded-full font-bold text-[11px] ${
                                    editForm.status_code === "0" || editForm.status_code === "ACTIVE"
                                        ? "bg-emerald-100 text-emerald-800"
                                        : editForm.status_code === "PENDING_APPROVAL"
                                        ? "bg-amber-100 text-amber-800"
                                        : editForm.status_code === "REJECTED" || editForm.status_code === "9"
                                        ? "bg-rose-100 text-rose-800"
                                        : "bg-slate-200 text-slate-700"
                                }`}>
                                    STATUS: {getClientStatusLabel(editForm.status_code || "PENDING_APPROVAL")}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Section 3: Economic & Occupation */}
                    <div className="space-y-3 pt-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 border-b pb-1">
                            3. Economic Sector & Occupation
                        </p>
                        <Field label="Economic Sector *">
                            <Select
                                required
                                value={editForm.economic_sector_code || ""}
                                onChange={(e) => setEditForm({ ...editForm, economic_sector_code: e.target.value })}
                            >
                                <option value="">-- Select Economic Sector * --</option>
                                {ECONOMIC_SECTOR_OPTIONS.map((sec) => (
                                    <option key={sec.code} value={sec.code}>
                                        {sec.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Occupation *">
                                <Input
                                    required
                                    value={editForm.occupation_code || ""}
                                    onChange={(e) => setEditForm({ ...editForm, occupation_code: e.target.value })}
                                    placeholder="e.g. Software Engineer / Merchant"
                                />
                            </Field>
                            <Field label="Income Frequency *">
                                <Select
                                    required
                                    value={editForm.income_frequency_code || ""}
                                    onChange={(e) => setEditForm({ ...editForm, income_frequency_code: e.target.value })}
                                >
                                    <option value="">-- Select Income Frequency * --</option>
                                    {INCOME_FREQUENCY_OPTIONS.map((f) => (
                                        <option key={f.code} value={f.code}>
                                            {f.label}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                    </div>

                    {/* Section 4: Contact Channels */}
                    <div className="space-y-3 pt-2">
                        <div className="flex items-center justify-between border-b pb-1">
                            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                                4. Direct Contacts & Mobile App Verification
                            </p>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                📱 Mobile OTP Ready
                            </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Primary Phone (MoMo & USSD) *">
                                <Input
                                    type="tel"
                                    required
                                    value={editForm.phone || ""}
                                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                                />
                            </Field>
                            <Field label="Email Address (Mobile App OTP Verification) *">
                                <Input
                                    type="email"
                                    required
                                    value={editForm.email || ""}
                                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                                    placeholder="client@gmail.com"
                                />
                                <p className="text-[10px] text-indigo-600 font-medium mt-1">
                                    ✉️ Required for mobile app One-Time Password (OTP) verification and transaction alerts
                                </p>
                            </Field>
                        </div>
                        <div className="flex items-center gap-3 p-3 bg-indigo-50/70 border border-indigo-200/80 rounded-xl">
                            <input
                                type="checkbox"
                                id="edit_is_mobile_app_enabled"
                                checked={editForm.is_mobile_app_enabled !== false}
                                onChange={(e) => setEditForm({ ...editForm, is_mobile_app_enabled: e.target.checked })}
                                className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                            />
                            <div>
                                <label htmlFor="edit_is_mobile_app_enabled" className="text-xs font-semibold text-slate-800 cursor-pointer select-none">
                                    Enable Mobile Banking &amp; MoMo App Access
                                </label>
                                <p className="text-[10px] text-slate-500">When disabled, this client cannot log into the mobile banking app or request mobile OTP codes.</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-4 border-t border-slate-200">
                        <Button type="button" variant="ghost" onClick={() => setShowEditModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={
                                updateMut.isPending ||
                                !editForm.f_name ||
                                !editForm.l_name ||
                                !editForm.salutation_code ||
                                !editForm.gender_code ||
                                !editForm.marital_status_code ||
                                !editForm.date_of_birth ||
                                !editForm.place_of_birth ||
                                !editForm.national_identity ||
                                (editForm.client_type_code !== "IND" && (!editForm.tax_identification_no || !editForm.registration_number || !editForm.legal_status_code)) ||
                                !editForm.economic_sector_code ||
                                !editForm.occupation_code ||
                                !editForm.income_frequency_code ||
                                !editForm.phone ||
                                !editForm.email ||
                                !editForm.kyc_status_code ||
                                !editForm.status_code
                            }
                        >
                            {updateMut.isPending ? "Updating Profile…" : "Save Changes"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Photo / Logo Upload Modal */}
            <Modal open={showPhotoModal} title={isCorporate ? "Upload Business Logo" : "Upload Client Passport Photo"} onClose={() => setShowPhotoModal(false)}>
                <div className="space-y-4">
                    <div className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center hover:border-indigo-400 transition bg-slate-50">
                        {photoPreview ? (
                            <div className="space-y-3">
                                <img
                                    src={photoPreview}
                                    alt="Preview"
                                    className="w-32 h-32 mx-auto rounded-xl object-cover border border-slate-300 shadow-sm"
                                />
                                <label className="text-xs text-indigo-600 hover:underline cursor-pointer block">
                                    Select different image
                                    <input type="file" accept="image/*" onChange={handlePhotoFileChange} className="hidden" />
                                </label>
                            </div>
                        ) : (
                            <label className="cursor-pointer block space-y-2">
                                <div className="text-3xl">📷</div>
                                <p className="text-sm font-medium text-slate-700">Click to select photo or logo</p>
                                <p className="text-xs text-slate-400">PNG, JPG or WEBP (Max 5MB)</p>
                                <input type="file" accept="image/*" onChange={handlePhotoFileChange} className="hidden" />
                            </label>
                        )}
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                        <Button variant="ghost" onClick={() => { setShowPhotoModal(false); setPhotoPreview(null); }}>
                            Cancel
                        </Button>
                        <Button onClick={handleSavePhoto} disabled={!photoPreview}>
                            Save {isCorporate ? "Logo" : "Photo"}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* Specimen Signature Modal */}
            <Modal open={showSignatureModal} title="Authorized Specimen Signature" onClose={() => setShowSignatureModal(false)}>
                <SignaturePad
                    initialData={media.signatureUrl}
                    onSave={handleSaveSignature}
                    onCancel={() => setShowSignatureModal(false)}
                />
            </Modal>

            {/* Document Preview Modal */}
            {previewDoc && (
                <Modal open={!!previewDoc} title={previewDoc.title} onClose={() => setPreviewDoc(null)}>
                    <div className="space-y-4">
                        <div className="border border-slate-200 rounded-lg p-2 bg-slate-50 flex items-center justify-center max-h-[60vh] overflow-auto">
                            {(previewDoc.fileData?.startsWith("data:image") || previewDoc.fileData?.match(/\.(png|jpe?g|webp|gif|svg)$/i)) ? (
                                <img src={previewDoc.fileData} alt={previewDoc.title} className="max-w-full rounded" />
                            ) : (
                                <div className="p-8 text-center text-slate-500 space-y-3">
                                    <p className="font-semibold text-slate-800">{previewDoc.fileName}</p>
                                    <p className="text-xs text-slate-400">Uploaded: {new Date(previewDoc.uploadedAt).toLocaleString()}</p>
                                    <a
                                        href={previewDoc.fileData}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-block px-4 py-2 bg-indigo-600 text-white rounded-lg text-xs font-semibold hover:bg-indigo-700"
                                    >
                                        ⬇️ Open / Download File
                                    </a>
                                </div>
                            )}
                        </div>
                        <div className="flex justify-end gap-2">
                            <Button variant="ghost" onClick={() => setPreviewDoc(null)}>Close</Button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    );
};

/* ── Media & Signature Tab ── */
const MediaTab: React.FC<{
    clientId: string;
    isCorporate: boolean;
    media: StoredClientMedia;
    onOpenPhoto: () => void;
    onRemovePhoto: () => void;
    onOpenSignature: () => void;
    onRemoveSignature: () => void;
    onUpdateMedia: (media: StoredClientMedia) => void;
    onRefreshMedia?: () => void;
    onPreviewDoc: (doc: any) => void;
}> = ({
    clientId,
    isCorporate,
    media,
    onOpenPhoto,
    onRemovePhoto,
    onOpenSignature,
    onRemoveSignature,
    onUpdateMedia,
    onRefreshMedia,
    onPreviewDoc,
}) => {
    const [openDocModal, setOpenDocModal] = useState(false);
    const [docTitle, setDocTitle] = useState("");
    const [docType, setDocType] = useState("ID_SCAN");
    const [docFile, setDocFile] = useState<{ name: string; dataUrl: string; size: number } | null>(null);

    const handleDocUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            setDocFile({
                name: file.name,
                dataUrl: reader.result as string,
                size: file.size,
            });
            if (!docTitle) setDocTitle(file.name.replace(/\.[^/.]+$/, ""));
        };
        reader.readAsDataURL(file);
    };

    const handleSaveDocument = async () => {
        if (!docFile) return;
        try {
            await ClientAPI.uploadDocument(clientId, {
                title: docTitle || docFile.name,
                type_code: docType,
                file_name: docFile.name,
                file_data: docFile.dataUrl,
            });
            onRefreshMedia?.();
            setOpenDocModal(false);
            setDocFile(null);
            setDocTitle("");
        } catch (err) {
            console.error("Failed to upload document on backend:", err);
        }
    };

    const handleRemoveDocument = async (docId: string) => {
        try {
            await ClientAPI.deleteDocument(clientId, docId);
            onRefreshMedia?.();
        } catch (err) {
            console.error("Failed to delete document on backend:", err);
        }
    };

    const handleVerifyDocument = async (docId: string) => {
        try {
            await ClientAPI.verifyDocument(clientId, docId);
            onRefreshMedia?.();
        } catch (err) {
            console.error("Failed to verify document on backend:", err);
        }
    };

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Photo / Logo Card */}
                <Card className="p-6 space-y-4">
                    <div className="flex justify-between items-center border-b pb-3">
                        <div>
                            <h3 className="font-semibold text-slate-900">
                                {isCorporate ? "Corporate Logo / Brand" : "Client Passport Photo"}
                            </h3>
                            <p className="text-xs text-slate-500">
                                {isCorporate ? "Official company badge or emblem" : "Facial photo for teller verification"}
                            </p>
                        </div>
                        <Button size="sm" onClick={onOpenPhoto}>
                            {media.photoUrl ? "Update Image" : "+ Upload"}
                        </Button>
                    </div>

                    <div className="flex items-center gap-5 p-4 rounded-xl bg-slate-50 border border-slate-200">
                        {media.photoUrl ? (
                            <div className="relative group">
                                <img
                                    src={media.photoUrl}
                                    alt="Client"
                                    className="w-28 h-28 rounded-xl object-cover border border-slate-300 shadow-sm"
                                />
                            </div>
                        ) : (
                            <div className="w-28 h-28 rounded-xl bg-slate-200 flex flex-col items-center justify-center text-slate-400 text-xs text-center p-2 border border-dashed border-slate-300">
                                <span className="text-2xl mb-1">👤</span>
                                <span>No photo uploaded</span>
                            </div>
                        )}

                        <div className="space-y-2 flex-1">
                            <p className="text-xs text-slate-600">
                                {media.photoUrl
                                    ? "Photo is active and displayed across teller and account operations."
                                    : "Upload a clear frontal portrait or official business logo for KYC records."}
                            </p>
                            {media.photoUrl && (
                                <button
                                    type="button"
                                    onClick={onRemovePhoto}
                                    className="text-xs text-red-600 hover:text-red-700 font-medium hover:underline block"
                                >
                                    Delete photo
                                </button>
                            )}
                        </div>
                    </div>
                </Card>

                {/* Specimen Signature Card */}
                <Card className="p-6 space-y-4">
                    <div className="flex justify-between items-center border-b pb-3">
                        <div>
                            <h3 className="font-semibold text-slate-900">Authorized Specimen Signature</h3>
                            <p className="text-xs text-slate-500">Mandatory signature specimen for teller approvals</p>
                        </div>
                        <Button size="sm" onClick={onOpenSignature}>
                            {media.signatureUrl ? "Update" : "+ Add Signature"}
                        </Button>
                    </div>

                    <div className="flex items-center gap-5 p-4 rounded-xl bg-slate-50 border border-slate-200">
                        {media.signatureUrl ? (
                            <div className="w-36 h-24 rounded-xl bg-white border border-slate-300 p-2 flex items-center justify-center shadow-xs">
                                <img
                                    src={media.signatureUrl}
                                    alt="Specimen Signature"
                                    className="max-h-full max-w-full object-contain"
                                />
                            </div>
                        ) : (
                            <div className="w-36 h-24 rounded-xl bg-slate-200 flex flex-col items-center justify-center text-slate-400 text-xs text-center p-2 border border-dashed border-slate-300">
                                <span className="text-2xl mb-1">✍️</span>
                                <span>No signature on file</span>
                            </div>
                        )}

                        <div className="space-y-2 flex-1">
                            {media.signatureUrl ? (
                                <>
                                    <div className="flex items-center gap-2">
                                        <Badge color="green">SPECIMEN ON FILE</Badge>
                                    </div>
                                    <p className="text-xs text-slate-500">
                                        Recorded: {media.signatureDate ? new Date(media.signatureDate).toLocaleDateString() : "Active"}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={onRemoveSignature}
                                        className="text-xs text-red-600 hover:text-red-700 font-medium hover:underline block"
                                    >
                                        Remove signature
                                    </button>
                                </>
                            ) : (
                                <p className="text-xs text-slate-500">
                                    Click "+ Add Signature" to capture signature using drawing canvas or upload an official signature card.
                                </p>
                            )}
                        </div>
                    </div>
                </Card>
            </div>

            {/* Document Scans & KYC Vault */}
            <Card className="p-6 space-y-4">
                <div className="flex justify-between items-center border-b pb-3">
                    <div>
                        <h3 className="font-semibold text-slate-900">KYC Scans & Attached Documents</h3>
                        <p className="text-xs text-slate-500">ID cards, utility bills, business certificates and contracts</p>
                    </div>
                    <Button size="sm" onClick={() => setOpenDocModal(true)}>+ Upload Document Scan</Button>
                </div>

                {!media.documents?.length ? (
                    <Empty message="No document scans uploaded yet. Click '+ Upload Document Scan' to add National ID, Passport, or Certificate scans." />
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {media.documents.map((doc) => (
                            <div
                                key={doc.id}
                                className="p-4 rounded-xl border border-slate-200 bg-white hover:border-indigo-200 transition shadow-xs flex flex-col justify-between"
                            >
                                <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xl">📄</span>
                                            <div>
                                                <h4 className="font-semibold text-sm text-slate-900 leading-tight">{doc.title}</h4>
                                                <span className="text-[11px] font-mono text-slate-400 block">{doc.type}</span>
                                            </div>
                                        </div>
                                        <Badge color={doc.verified ? "green" : "gray"}>
                                            {doc.verified ? "VERIFIED" : "PENDING"}
                                        </Badge>
                                    </div>

                                    {(doc.fileData?.startsWith("data:image") || doc.fileData?.match(/\.(png|jpe?g|webp|gif|svg)$/i)) ? (
                                        <div
                                            onClick={() => onPreviewDoc(doc)}
                                            className="h-28 w-full rounded-lg bg-slate-100 overflow-hidden border border-slate-200 cursor-pointer group relative"
                                        >
                                            <img src={doc.fileData} alt={doc.title} className="w-full h-full object-cover group-hover:scale-105 transition" />
                                            <div className="absolute inset-0 bg-black/40 text-white text-xs opacity-0 group-hover:opacity-100 transition flex items-center justify-center font-medium">
                                                🔍 Click to preview
                                            </div>
                                        </div>
                                    ) : (
                                        <a
                                            href={doc.fileData}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="block p-3 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-indigo-600 transition text-center"
                                        >
                                            📄 Open Document ({doc.fileName})
                                        </a>
                                    )}
                                </div>

                                <div className="flex items-center justify-between pt-3 mt-3 border-t border-slate-100 text-xs">
                                    <span className="text-slate-400">
                                        {new Date(doc.uploadedAt).toLocaleDateString()}
                                    </span>
                                    <div className="flex items-center gap-2">
                                        {!doc.verified && (
                                            <button
                                                type="button"
                                                onClick={() => handleVerifyDocument(doc.id)}
                                                className="text-emerald-600 hover:text-emerald-700 font-semibold"
                                            >
                                                Verify
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveDocument(doc.id)}
                                            className="text-red-500 hover:text-red-700"
                                        >
                                            Delete
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </Card>

            {/* Upload Document Scan Modal */}
            <Modal open={openDocModal} title="Upload Document Scan / Certificate" onClose={() => setOpenDocModal(false)}>
                <div className="space-y-4">
                    <Field label="Document Category">
                        <Select value={docType} onChange={(e) => setDocType(e.target.value)}>
                            <option value="NATIONAL_ID_SCAN">National ID Scan (Front/Back)</option>
                            <option value="PASSPORT_SCAN">Passport Main Page</option>
                            <option value="INCORPORATION_CERT">Certificate of Incorporation</option>
                            <option value="UTILITY_BILL">Proof of Residence / Utility Bill</option>
                            <option value="TAX_CLEARANCE">Tax Clearance Certificate</option>
                            <option value="OTHER">Other Compliance Document</option>
                        </Select>
                    </Field>

                    <Field label="Document Title *">
                        <Input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="e.g. National ID Copy 2026" />
                    </Field>

                    <div className="border-2 border-dashed border-slate-300 rounded-xl p-5 text-center bg-slate-50">
                        {docFile ? (
                            <div className="space-y-2">
                                <p className="text-sm font-semibold text-slate-800">✓ {docFile.name}</p>
                                <p className="text-xs text-slate-500">{(docFile.size / 1024).toFixed(1)} KB</p>
                                <label className="text-xs text-indigo-600 hover:underline cursor-pointer block">
                                    Change file
                                    <input type="file" onChange={handleDocUpload} className="hidden" />
                                </label>
                            </div>
                        ) : (
                            <label className="cursor-pointer block space-y-2">
                                <div className="text-3xl">📎</div>
                                <p className="text-sm font-medium text-slate-700">Click to select scan or image</p>
                                <p className="text-xs text-slate-400">PDF, JPG, PNG or WEBP</p>
                                <input type="file" onChange={handleDocUpload} className="hidden" />
                            </label>
                        )}
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                        <Button variant="ghost" onClick={() => { setOpenDocModal(false); setDocFile(null); }}>
                            Cancel
                        </Button>
                        <Button onClick={handleSaveDocument} disabled={!docFile || !docTitle}>
                            Upload & Attach
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};

/* ── Overview Tab ── */
const OverviewTab: React.FC<{
    client: any;
    media: StoredClientMedia;
    onOpenPhoto: () => void;
    onOpenSig: () => void;
    onEditProfile: () => void;
}> = ({
    client,
    media,
    onOpenPhoto,
    onOpenSig,
    onEditProfile,
}) => (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Left Column: Demographics & Regulatory Profile */}
        <div className="md:col-span-2 space-y-6">
            <Card className="p-6 space-y-4">
                <div className="flex justify-between items-center border-b pb-2">
                    <h3 className="font-semibold text-slate-900">Demographic & Personal Profile</h3>
                    <Button size="sm" variant="ghost" onClick={onEditProfile} className="text-xs text-indigo-600 font-semibold">
                        ✏️ Edit Details
                    </Button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-3.5 gap-x-4 text-sm">
                    <div><span className="text-slate-500 block text-xs">Salutation</span> <span className="font-medium">{client.salutation_code ?? "—"}</span></div>
                    <div><span className="text-slate-500 block text-xs">First Name</span> <span className="font-medium">{client.f_name}</span></div>
                    <div><span className="text-slate-500 block text-xs">Middle Name</span> <span className="font-medium">{client.middle_name ?? "—"}</span></div>
                    <div><span className="text-slate-500 block text-xs">Last Name</span> <span className="font-medium">{client.l_name ?? "—"}</span></div>
                    <div><span className="text-slate-500 block text-xs">Date of Birth</span> <span className="font-medium">{client.date_of_birth ?? "—"}</span></div>
                    <div><span className="text-slate-500 block text-xs">Place of Birth</span> <span className="font-medium">{client.place_of_birth ?? "—"}</span></div>
                    <div><span className="text-slate-500 block text-xs">Gender</span> <span className="font-medium">{getGenderLabel(client.gender_code)}</span></div>
                    <div><span className="text-slate-500 block text-xs">Marital Status</span> <span className="font-medium">{getMaritalStatusLabel(client.marital_status_code)}</span></div>
                    <div><span className="text-slate-500 block text-xs">Client Type</span> <span className="font-medium">{getClientTypeLabel(client.client_type_code)}</span></div>
                </div>
            </Card>

            <Card className="p-6 space-y-4">
                <h3 className="font-semibold text-slate-900 border-b pb-2">Compliance, Tax & Economic Background</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-3.5 gap-x-4 text-sm">
                    <div><span className="text-slate-500 block text-xs">National ID</span> <span className="font-mono font-medium">{client.national_identity ?? "—"}</span></div>
                    {client.client_type_code !== "IND" && (
                        <>
                            <div><span className="text-slate-500 block text-xs">Tax ID (TIN)</span> <span className="font-mono font-medium">{client.tax_identification_no ?? "—"}</span></div>
                            <div><span className="text-slate-500 block text-xs">Registration #</span> <span className="font-mono font-medium">{client.registration_number ?? "—"}</span></div>
                            <div><span className="text-slate-500 block text-xs">Legal Structure / Status</span> <span className="font-medium">{getLegalStatusLabel(client.legal_status_code)}</span></div>
                        </>
                    )}
                    <div><span className="text-slate-500 block text-xs">Client Status</span> <span className="font-medium">{getClientStatusLabel(client.status_code)}</span></div>
                    <div><span className="text-slate-500 block text-xs">Economic Sector</span> <span className="font-medium">{getEconomicSectorLabel(client.economic_sector_code)}</span></div>
                    <div><span className="text-slate-500 block text-xs">Occupation</span> <span className="font-medium">{client.occupation_code ?? "—"}</span></div>
                    <div><span className="text-slate-500 block text-xs">Income Frequency</span> <span className="font-medium">{getIncomeFrequencyLabel(client.income_frequency_code)}</span></div>
                </div>
            </Card>
        </div>

        {/* Right Column: Specimen Quick View Card */}
        <div className="space-y-4">
            <Card className="p-5 space-y-3 bg-gradient-to-br from-slate-900 to-indigo-950 text-white border-0 shadow-lg">
                <div className="flex justify-between items-center">
                    <span className="text-xs font-semibold uppercase tracking-wider text-indigo-300">Specimen Signature</span>
                    {media.signatureUrl && <Badge color="green">VERIFIED</Badge>}
                </div>

                {media.signatureUrl ? (
                    <div className="bg-white/95 rounded-xl p-3 flex items-center justify-center h-28 border border-white/20">
                        <img src={media.signatureUrl} alt="Signature" className="max-h-full max-w-full object-contain" />
                    </div>
                ) : (
                    <div className="bg-white/5 rounded-xl p-4 text-center border border-dashed border-white/20 h-28 flex flex-col items-center justify-center">
                        <span className="text-xs text-slate-300">No signature recorded</span>
                        <button type="button" onClick={onOpenSig} className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold mt-1">
                            + Capture Specimen
                        </button>
                    </div>
                )}

                <div className="pt-2 text-[11px] text-slate-300 flex justify-between items-center">
                    <span>Authorized Signature</span>
                    <button type="button" onClick={onOpenSig} className="text-indigo-300 hover:text-white underline">
                        Edit
                    </button>
                </div>
            </Card>

            <Card className="p-4 space-y-2 text-xs">
                <div className="flex justify-between items-center">
                    <span className="font-semibold text-slate-700">Media & Verification Vault</span>
                    <button type="button" onClick={onOpenPhoto} className="text-indigo-600 hover:underline">
                        Upload
                    </button>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Photo / Logo:</span>
                    <span className="font-medium">{media.photoUrl ? "Uploaded ✓" : "Missing ✕"}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Signature:</span>
                    <span className="font-medium">{media.signatureUrl ? "Recorded ✓" : "Missing ✕"}</span>
                </div>
                <div className="flex justify-between py-1">
                    <span className="text-slate-500">KYC Scans:</span>
                    <span className="font-medium">{media.documents?.length || 0} attached</span>
                </div>
            </Card>
        </div>
    </div>
);

/* ── Identifications Tab ── */
const IdentificationsTab: React.FC<{ client: any }> = ({ client }) => {
    const qc = useQueryClient();
    const [open, setOpen] = useState(false);
    const [idType, setIdType] = useState("2");
    const [idNumber, setIdNumber] = useState("");
    const [issuingCountry, setIssuingCountry] = useState("RWA");
    const [expiryDate, setExpiryDate] = useState("");

    const addMut = useMutation({
        mutationFn: () =>
            ClientAPI.addIdentification(client.id, {
                id_type_code: idType,
                id_number: idNumber,
                issuing_country: issuingCountry,
                expiry_date: expiryDate || undefined,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["client", client.id] });
            setOpen(false);
            setIdNumber("");
            setExpiryDate("");
        },
    });

    const verifyMut = useMutation({
        mutationFn: (identId: string) => ClientAPI.verifyIdentification(identId),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["client", client.id] }),
    });

    return (
        <Card className="p-6 space-y-4">
            <div className="flex justify-between items-center pb-3 border-b">
                <div>
                    <h3 className="font-semibold text-slate-900">Identification Documents</h3>
                    <p className="text-xs text-slate-500">Government issued IDs, passports, and permits</p>
                </div>
                <Button size="sm" onClick={() => setOpen(true)}>+ Add Document</Button>
            </div>

            {!client.identifications?.length ? (
                <Empty message="No identification documents registered." />
            ) : (
                <div className="divide-y divide-slate-100">
                    {client.identifications.map((id: any) => (
                        <div key={id.id} className="py-3 flex items-center justify-between">
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <span className="font-semibold text-sm text-slate-800">
                                        {ID_TYPE_OPTIONS.find((t) => t.code === id.id_type_code)?.label || id.id_type_code}
                                    </span>
                                    <span className="font-mono text-sm bg-slate-100 px-2 py-0.5 rounded text-slate-700">
                                        {id.id_number}
                                    </span>
                                    <Badge color={id.is_verified ? "green" : "gray"}>
                                        {id.is_verified ? "VERIFIED" : "UNVERIFIED"}
                                    </Badge>
                                </div>
                                <p className="text-xs text-slate-500">
                                    Country: {id.issuing_country || "—"} · Expiry: {id.expiry_date || "No expiry"}
                                </p>
                            </div>
                            {!id.is_verified && (
                                <Button size="sm" variant="ghost" onClick={() => verifyMut.mutate(id.id)} disabled={verifyMut.isPending}>
                                    Verify Document
                                </Button>
                            )}
                        </div>
                    ))}
                </div>
            )}

            <Modal open={open} title="Add ID Document" onClose={() => setOpen(false)}>
                <div className="space-y-3">
                    <Field label="ID Type">
                        <Select value={idType} onChange={(e) => setIdType(e.target.value)}>
                            {ID_TYPE_OPTIONS.map((t) => (
                                <option key={t.code} value={t.code}>
                                    {t.label}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Field label="Document Number *">
                        <Input value={idNumber} onChange={(e) => setIdNumber(e.target.value)} placeholder="11990800..." />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Issuing Country">
                            <Input value={issuingCountry} onChange={(e) => setIssuingCountry(e.target.value.toUpperCase())} maxLength={3} />
                        </Field>
                        <Field label="Expiry Date">
                            <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
                        </Field>
                    </div>
                    <div className="flex justify-end gap-2 pt-3">
                        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                        <Button onClick={() => addMut.mutate()} disabled={!idNumber || addMut.isPending}>Save</Button>
                    </div>
                </div>
            </Modal>
        </Card>
    );
};

/* ── Contacts & Addresses Tab ── */
const ContactsAddressesTab: React.FC<{ client: any }> = ({ client }) => {
    const qc = useQueryClient();
    const [openContact, setOpenContact] = useState(false);
    const [openAddress, setOpenAddress] = useState(false);

    const [contactType, setContactType] = useState("MOBILE");
    const [contactVal, setContactVal] = useState("");

    const [addrType, setAddrType] = useState("RESIDENTIAL");
    const [line1, setLine1] = useState("");
    const [district, setDistrict] = useState("");
    const [province, setProvince] = useState("");
    const [sector, setSector] = useState("");
    const [cell, setCell] = useState("");
    const [village, setVillage] = useState("");

    const contactMut = useMutation({
        mutationFn: () => ClientAPI.addContact(client.id, { contact_type_code: contactType, value: contactVal, is_primary: false }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["client", client.id] });
            setOpenContact(false);
            setContactVal("");
        },
    });

    const addrMut = useMutation({
        mutationFn: () =>
            ClientAPI.addAddress(client.id, {
                address_type_code: addrType,
                line1,
                district,
                province,
                sector: sector || undefined,
                cell: cell || undefined,
                village: village || undefined,
                is_primary: false,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["client", client.id] });
            setOpenAddress(false);
            setLine1(""); setDistrict(""); setProvince(""); setSector(""); setCell(""); setVillage("");
        },
    });

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="p-6 space-y-4">
                <div className="flex justify-between items-center pb-2 border-b">
                    <h3 className="font-semibold text-slate-900">Communication Channels</h3>
                    <Button size="sm" onClick={() => setOpenContact(true)}>+ Add Contact</Button>
                </div>
                {!client.contacts?.length ? (
                    <Empty message="No contacts registered." />
                ) : (
                    <ul className="divide-y divide-slate-100">
                        {client.contacts.map((c: any) => (
                            <li key={c.id} className="py-2.5 flex justify-between items-center text-sm">
                                <div>
                                    <span className="font-medium text-slate-800">{c.value}</span>
                                    <span className="text-xs text-slate-400 block">{c.contact_type_code}</span>
                                </div>
                                {c.is_primary && <Badge color="blue">Primary</Badge>}
                            </li>
                        ))}
                    </ul>
                )}
            </Card>

            <Card className="p-6 space-y-4">
                <div className="flex justify-between items-center pb-2 border-b">
                    <h3 className="font-semibold text-slate-900">Physical & Postal Addresses</h3>
                    <Button size="sm" onClick={() => setOpenAddress(true)}>+ Add Address</Button>
                </div>
                {!client.addresses?.length ? (
                    <Empty message="No addresses registered." />
                ) : (
                    <ul className="divide-y divide-slate-100">
                        {client.addresses.map((a: any) => (
                            <li key={a.id} className="py-2.5 text-sm">
                                <p className="font-medium text-slate-800">{a.line1 || "No street line"}</p>
                                <p className="text-xs text-slate-500">
                                    {a.sector ? `${a.sector}, ` : ""}{a.district ? `${a.district}, ` : ""}{a.province || ""} · <span className="uppercase">{a.address_type_code}</span>
                                </p>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>

            <Modal open={openContact} title="Add Contact Channel" onClose={() => setOpenContact(false)}>
                <div className="space-y-3">
                    <Field label="Channel Type">
                        <Select value={contactType} onChange={(e) => setContactType(e.target.value)}>
                            <option value="MOBILE">Mobile Phone</option>
                            <option value="EMAIL">Email Address</option>
                            <option value="WORK_PHONE">Work Phone</option>
                            <option value="HOME_PHONE">Home Phone</option>
                        </Select>
                    </Field>
                    <Field label="Contact Value *">
                        <Input value={contactVal} onChange={(e) => setContactVal(e.target.value)} placeholder="+250 788 123 456" />
                    </Field>
                    <div className="flex justify-end gap-2 pt-3">
                        <Button variant="ghost" onClick={() => setOpenContact(false)}>Cancel</Button>
                        <Button onClick={() => contactMut.mutate()} disabled={!contactVal || contactMut.isPending}>Save</Button>
                    </div>
                </div>
            </Modal>

            <Modal open={openAddress} title="Add Address" onClose={() => setOpenAddress(false)}>
                <div className="space-y-3">
                    <Field label="Address Type">
                        <Select value={addrType} onChange={(e) => setAddrType(e.target.value)}>
                            <option value="RESIDENTIAL">Residential</option>
                            <option value="POSTAL">Postal</option>
                            <option value="WORK">Work / Office</option>
                            <option value="HEADQUARTERS">Headquarters</option>
                        </Select>
                    </Field>
                    <Field label="Address Line 1 *">
                        <Input value={line1} onChange={(e) => setLine1(e.target.value)} placeholder="KG 10 Ave" />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="District">
                            <Input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="Kicukiro" />
                        </Field>
                        <Field label="Province">
                            <Input value={province} onChange={(e) => setProvince(e.target.value)} placeholder="Kigali" />
                        </Field>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Sector">
                            <Input value={sector} onChange={(e) => setSector(e.target.value)} placeholder="Niboye" />
                        </Field>
                        <Field label="Cell">
                            <Input value={cell} onChange={(e) => setCell(e.target.value)} placeholder="Gatare" />
                        </Field>
                        <Field label="Village">
                            <Input value={village} onChange={(e) => setVillage(e.target.value)} placeholder="Amahoro" />
                        </Field>
                    </div>
                    <div className="flex justify-end gap-2 pt-3">
                        <Button variant="ghost" onClick={() => setOpenAddress(false)}>Cancel</Button>
                        <Button onClick={() => addrMut.mutate()} disabled={!line1 || addrMut.isPending}>Save</Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};

/* ── Next of Kin Tab ── */
const NextOfKinTab: React.FC<{ client: any }> = ({ client }) => {
    const qc = useQueryClient();
    const [open, setOpen] = useState(false);
    const [fName, setFName] = useState("");
    const [lName, setLName] = useState("");
    const [rel, setRel] = useState("1");
    const [phone, setPhone] = useState("");

    const mut = useMutation({
        mutationFn: () =>
            ClientAPI.addNextOfKin(client.id, {
                f_name: fName,
                l_name: lName || undefined,
                relationship_code: rel,
                phone: phone || undefined,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["client", client.id] });
            setOpen(false);
            setFName(""); setLName(""); setPhone("");
        },
    });

    return (
        <Card className="p-6 space-y-4">
            <div className="flex justify-between items-center pb-3 border-b">
                <div>
                    <h3 className="font-semibold text-slate-900">Next of Kin & Emergency Contacts</h3>
                    <p className="text-xs text-slate-500">Designated beneficiaries and contact persons</p>
                </div>
                <Button size="sm" onClick={() => setOpen(true)}>+ Add Next of Kin</Button>
            </div>

            {!client.next_of_kin?.length ? (
                <Empty message="No next of kin records added." />
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {client.next_of_kin.map((nok: any) => (
                        <div key={nok.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1">
                            <div className="flex justify-between items-center">
                                <h4 className="font-bold text-slate-900">{nok.f_name} {nok.l_name ?? ""}</h4>
                                <Badge color="blue">{getRelationshipLabel(nok.relationship_code)}</Badge>
                            </div>
                            <p className="text-xs text-slate-600">📞 {nok.phone || "No phone provided"}</p>
                        </div>
                    ))}
                </div>
            )}

            <Modal open={open} title="Add Next of Kin" onClose={() => setOpen(false)}>
                <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="First Name *"><Input value={fName} onChange={(e) => setFName(e.target.value)} /></Field>
                        <Field label="Last Name"><Input value={lName} onChange={(e) => setLName(e.target.value)} /></Field>
                    </div>
                    <Field label="Relationship">
                        <Select value={rel} onChange={(e) => setRel(e.target.value)}>
                            {RELATIONSHIP_OPTIONS.map((r) => (
                                <option key={r.code} value={r.code}>
                                    {r.label}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Field label="Phone Number"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
                    <div className="flex justify-end gap-2 pt-3">
                        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                        <Button onClick={() => mut.mutate()} disabled={!fName || mut.isPending}>Save</Button>
                    </div>
                </div>
            </Modal>
        </Card>
    );
};

/* ── Employment Tab ── */
const EmploymentTab: React.FC<{ client: any }> = ({ client }) => {
    const qc = useQueryClient();
    const [open, setOpen] = useState(false);
    const [employer, setEmployer] = useState("");
    const [jobTitle, setJobTitle] = useState("");
    const [monthlyIncome, setMonthlyIncome] = useState("");

    const mut = useMutation({
        mutationFn: () =>
            ClientAPI.addEmployment(client.id, {
                employer_name: employer,
                job_title: jobTitle || undefined,
                monthly_income: monthlyIncome ? Number(monthlyIncome) : undefined,
                is_current: true,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["client", client.id] });
            setOpen(false);
            setEmployer(""); setJobTitle(""); setMonthlyIncome("");
        },
    });

    return (
        <Card className="p-6 space-y-4">
            <div className="flex justify-between items-center pb-3 border-b">
                <div>
                    <h3 className="font-semibold text-slate-900">Employment & Financial Profile</h3>
                    <p className="text-xs text-slate-500">Source of funds and employment history</p>
                </div>
                <Button size="sm" onClick={() => setOpen(true)}>+ Add Employment</Button>
            </div>

            {!client.employment?.length ? (
                <Empty message="No employment records added." />
            ) : (
                <div className="space-y-3">
                    {client.employment.map((emp: any) => (
                        <div key={emp.id} className="p-4 rounded-xl border border-slate-200 bg-white flex justify-between items-center">
                            <div>
                                <h4 className="font-bold text-slate-900 text-sm">{emp.employer_name}</h4>
                                <p className="text-xs text-slate-500">{emp.job_title || "Role not specified"}</p>
                            </div>
                            <div className="text-right">
                                {emp.monthly_income && (
                                    <p className="font-semibold text-sm text-slate-900">
                                        Income: {Number(emp.monthly_income).toLocaleString()}
                                    </p>
                                )}
                                <Badge color={emp.is_current ? "green" : "gray"}>
                                    {emp.is_current ? "CURRENT" : "PAST"}
                                </Badge>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            <Modal open={open} title="Add Employment Record" onClose={() => setOpen(false)}>
                <div className="space-y-3">
                    <Field label="Employer / Company Name *">
                        <Input value={employer} onChange={(e) => setEmployer(e.target.value)} placeholder="Ministry of Finance / Tech Ltd" />
                    </Field>
                    <Field label="Job Title">
                        <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="Accountant" />
                    </Field>
                    <Field label="Monthly Income (Est.)">
                        <Input type="number" value={monthlyIncome} onChange={(e) => setMonthlyIncome(e.target.value)} placeholder="500000" />
                    </Field>
                    <div className="flex justify-end gap-2 pt-3">
                        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                        <Button onClick={() => mut.mutate()} disabled={!employer || mut.isPending}>Save</Button>
                    </div>
                </div>
            </Modal>
        </Card>
    );
};

/* ── Notes Tab ── */
const NotesTab: React.FC<{ client: any }> = ({ client }) => {
    const qc = useQueryClient();
    const [note, setNote] = useState("");
    const [isPinned, setIsPinned] = useState(false);

    const mut = useMutation({
        mutationFn: () => ClientAPI.addNote(client.id, { note, is_pinned: isPinned }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["client", client.id] });
            setNote("");
            setIsPinned(false);
        },
    });

    return (
        <Card className="p-6 space-y-6">
            <div>
                <h3 className="font-semibold text-slate-900">Operational Notes & Remarks</h3>
                <p className="text-xs text-slate-500">Internal bank notes and customer audit remarks</p>
            </div>

            <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <textarea
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Write an operational note about this customer..."
                    className="w-full text-sm rounded-lg border border-slate-300 p-3 bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                />
                <div className="flex justify-between items-center">
                    <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={isPinned}
                            onChange={(e) => setIsPinned(e.target.checked)}
                            className="rounded text-indigo-600"
                        />
                        <span>Pin note to top</span>
                    </label>
                    <Button size="sm" onClick={() => mut.mutate()} disabled={!note.trim() || mut.isPending}>
                        Post Note
                    </Button>
                </div>
            </div>

            {!client.notes?.length ? (
                <Empty message="No notes recorded yet." />
            ) : (
                <div className="space-y-3">
                    {client.notes.map((n: any) => (
                        <div
                            key={n.id}
                            className={`p-4 rounded-xl border transition ${
                                n.is_pinned ? "bg-amber-50/50 border-amber-200" : "bg-white border-slate-200"
                            }`}
                        >
                            <div className="flex justify-between items-center mb-1.5">
                                <span className="text-xs font-semibold text-slate-500">
                                    {new Date(n.created_at).toLocaleString()}
                                </span>
                                {n.is_pinned && <Badge color="red">Pinned</Badge>}
                            </div>
                            <p className="text-sm text-slate-800 whitespace-pre-wrap">{n.note}</p>
                        </div>
                    ))}
                </div>
            )}
        </Card>
    );
};
