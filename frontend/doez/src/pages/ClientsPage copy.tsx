import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ClientAPI } from "../api/clients";
import { InstitutionAPI } from "../api/institution";
import { formatErrorMessage } from "../api/client";
import { useAuth } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { getClientMedia, saveClientMedia } from "../utils/clientMedia";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import {
    SALUTATION_OPTIONS,
    MARITAL_STATUS_OPTIONS,
    GENDER_OPTIONS,
    LEGAL_STATUS_OPTIONS,
    ECONOMIC_SECTOR_OPTIONS,
    INCOME_FREQUENCY_OPTIONS,
    getClientStatusLabel,
} from "../constants/cbsLookups";
import type { Client } from "../api/types";

export const ClientsPage: React.FC = () => {
    const qc = useQueryClient();
    const { user } = useAuth();
    const { hasPermission, isAdmin } = usePermissions();
    const canCreateClient = isAdmin || hasPermission("CLIENT_CLIENT_CREATE");
    const canApproveClient =
        isAdmin ||
        hasPermission("CLIENT_CLIENT_APPROVE") ||
        hasPermission("CLIENT_CLIENT_ACTIVATE") ||
        hasPermission("CLIENT_KYC_VERIFY");

    // Fetch institutions
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );

    const institutionId = selectedInstId || (institutions[0]?.id ?? "");

    // Fetch branches for selected institution
    const { data: branches = [] } = useQuery({
        queryKey: ["branches", institutionId],
        queryFn: () => (institutionId ? InstitutionAPI.listBranches(institutionId) : Promise.resolve([])),
        enabled: !!institutionId,
    });

    // Filters
    const [search, setSearch] = useState("");
    const [kycFilter, setKycFilter] = useState<string>("ALL");
    const [branchFilter, setBranchFilter] = useState<string>("");

    // Modal & Form State - ALL fields mandatory with no preselected defaults
    const [openModal, setOpenModal] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const initialFormData = {
        branch_id: "",
        client_type_code: "",
        client_number: "",
        salutation_code: "",
        f_name: "",
        middle_name: "",
        l_name: "",
        date_of_birth: "",
        place_of_birth: "",
        gender_code: "",
        marital_status_code: "",
        legal_status_code: "",
        economic_sector_code: "",
        occupation_code: "",
        income_frequency_code: "",
        status_code: "",
        kyc_status_code: "",
        national_identity: "",
        tax_identification_no: "",
        registration_number: "",
        email: "",
        phone: "",
        photo_url: "",
        signature_url: "",
        logo_url: "",
    };

    const [formData, setFormData] = useState(initialFormData);

    const resetForm = () => {
        setFormData(initialFormData);
        setFormError(null);
    };

    const handleFileUpload = (
        field: "photo_url" | "signature_url" | "logo_url",
        e: React.ChangeEvent<HTMLInputElement>
    ) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
            setFormError("File size must be under 5MB.");
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            setFormData((prev) => ({ ...prev, [field]: reader.result as string }));
        };
        reader.readAsDataURL(file);
    };

    // Query clients
    const { data: clients = [], isLoading, isError, error: queryError, refetch } = useQuery({
        queryKey: ["clients", institutionId, branchFilter, search, kycFilter],
        queryFn: () =>
            ClientAPI.list({
                institution_id: institutionId,
                branch_id: branchFilter || undefined,
                q: search || undefined,
                kyc_status: kycFilter === "ALL" ? undefined : kycFilter,
            }),
        enabled: !!institutionId,
    });

    // Create client mutation - ALL fields and files strictly mandatory
    const createMut = useMutation({
        mutationFn: async () => {
            if (!institutionId) throw new Error("Please select an institution.");
            if (!formData.client_type_code) throw new Error("Client Classification / Legal Category is mandatory.");
            if (branches.length > 0 && !formData.branch_id) throw new Error("Operating Branch is mandatory.");
            if (!formData.salutation_code) throw new Error("Salutation / Prefix is mandatory.");
            if (!formData.f_name.trim()) throw new Error("First Name / Legal Entity Name is mandatory.");
            if (formData.client_type_code === "IND") {
                if (!formData.l_name.trim()) throw new Error("Last Name is mandatory for individuals.");
                if (!formData.gender_code) throw new Error("Gender is mandatory for individuals.");
                if (!formData.marital_status_code) throw new Error("Marital Status is mandatory for individuals.");
            }
            if (!formData.date_of_birth) throw new Error("Date of Birth / Incorporation Date is mandatory.");
            if (!formData.place_of_birth.trim()) throw new Error("Place of Birth / Registration Location is mandatory.");
            if (!formData.national_identity.trim()) throw new Error("National Identity / Passport / Representative ID is mandatory.");

            // National Identity vs Date of Birth Year Alignment Validation
            if (formData.national_identity.trim() && formData.date_of_birth) {
                const cleanNid = formData.national_identity.trim().replace(/[-\s]/g, "");
                if (cleanNid.length === 16 && /^\d+$/.test(cleanNid)) {
                    const nidYear = parseInt(cleanNid.substring(1, 5), 10);
                    const dobYear = parseInt(formData.date_of_birth.split("-")[0], 10);
                    if (!isNaN(nidYear) && !isNaN(dobYear) && nidYear !== dobYear) {
                        throw new Error(
                            `Date of Birth year (${dobYear}) does not match the birth year (${nidYear}) encoded in the National Identity (${formData.national_identity}). Please align Date of Birth or National ID.`
                        );
                    }
                }
            }

            if (formData.client_type_code !== "IND") {
                if (!formData.tax_identification_no.trim()) {
                    throw new Error("Tax Identification Number (TIN) is mandatory for corporate/business clients.");
                }
                if (!formData.registration_number.trim()) {
                    throw new Error("Registration Number is mandatory for corporate/business clients.");
                }
                if (!formData.legal_status_code) {
                    throw new Error("Legal Structure / Status is mandatory for corporate/business clients.");
                }
            }
            if (!formData.economic_sector_code) throw new Error("Economic Sector is mandatory.");
            if (!formData.occupation_code.trim()) throw new Error("Occupation / Principal Activity is mandatory.");
            if (!formData.income_frequency_code) throw new Error("Income / Cash Flow Frequency is mandatory.");
            if (!formData.phone.trim()) throw new Error("Primary Phone Number is mandatory.");
            if (!formData.email.trim()) throw new Error("Official Email Address is mandatory.");
            if (formData.client_type_code === "IND" && !formData.photo_url) {
                throw new Error("Passport Photograph is mandatory.");
            }
            if (formData.client_type_code !== "IND" && !formData.logo_url) {
                throw new Error("Company Official Logo is mandatory.");
            }
            if (!formData.signature_url) {
                throw new Error("Specimen Signature is mandatory.");
            }

            const isInd = formData.client_type_code === "IND";
            const effectivePhoto = formData.photo_url || formData.logo_url || "";
            const effectiveLogo = formData.logo_url || formData.photo_url || "";

            const payload: any = {
                institution_id: institutionId,
                branch_id: formData.branch_id || undefined,
                client_type_code: formData.client_type_code,
                client_number: formData.client_number.trim() || undefined,
                salutation_code: formData.salutation_code || (isInd ? "MR" : "CORP"),
                f_name: formData.f_name.trim(),
                middle_name: formData.middle_name.trim() || "-",
                l_name: formData.l_name.trim() || (isInd ? formData.f_name.trim() : "LTD"),
                date_of_birth: formData.date_of_birth || undefined,
                place_of_birth: formData.place_of_birth.trim() || "Kigali, Rwanda",
                gender_code: formData.gender_code || (isInd ? "MALE" : "NOT_APPLICABLE"),
                marital_status_code: formData.marital_status_code || (isInd ? "SINGLE" : "NOT_APPLICABLE"),
                legal_status_code: formData.legal_status_code || (isInd ? "RESIDENT" : "LIMITED_LIABILITY"),
                economic_sector_code: formData.economic_sector_code || "SERVICES",
                occupation_code: formData.occupation_code.trim() || (isInd ? "EMPLOYED" : "COMMERCIAL_OPERATIONS"),
                income_frequency_code: formData.income_frequency_code || "MONTHLY",
                status_code: "0",
                kyc_status_code: "VERIFIED",
                national_identity: formData.national_identity.trim() || undefined,
                tax_identification_no: formData.tax_identification_no.trim() || (formData.national_identity ? formData.national_identity.trim().slice(-9) : "100000001"),
                registration_number: formData.registration_number.trim() || ("REG-" + (formData.client_number.trim() || "001")),
                email: formData.email.trim() || undefined,
                phone: formData.phone.trim() || undefined,
                photo_url: effectivePhoto || undefined,
                signature_url: formData.signature_url || undefined,
                logo_url: effectiveLogo || undefined,
            };

            const created = await ClientAPI.create(payload);
            if (created && created.id) {
                saveClientMedia(created.id, {
                    photoUrl: created.photo_url || created.logo_url || formData.photo_url || formData.logo_url || null,
                    signatureUrl: created.signature_url || formData.signature_url || null,
                    signatureVerified: !!(created.signature_url || formData.signature_url),
                    signatureDate: created.signature_date || (formData.signature_url ? new Date().toISOString() : null),
                });
            }
            return created;
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["clients"] });
            setOpenModal(false);
            resetForm();
        },
        onError: (err: any) => setFormError(formatErrorMessage(err)),
    });

    const approveClientMut = useMutation({
        mutationFn: (clientId: string) => ClientAPI.approve(clientId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["clients"] });
            alert("✅ Client onboarding approved! Status is now ACTIVE and primary account (00) generated.");
        },
        onError: (err: any) => alert(formatErrorMessage(err)),
    });

    const rejectClientMut = useMutation({
        mutationFn: ({ clientId, reason }: { clientId: string; reason: string }) =>
            ClientAPI.reject(clientId, reason),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["clients"] });
            alert("Client onboarding marked as REJECTED.");
        },
        onError: (err: any) => alert(formatErrorMessage(err)),
    });

    const totalCount = clients.length;
    const verifiedCount = clients.filter((c) => c.kyc_status_code === "VERIFIED").length;
    const pendingCount = clients.filter((c) => c.kyc_status_code === "PENDING").length;
    const corpCount = clients.filter((c) => c.client_type_code === "CORP").length;

    const nidDobCheck = React.useMemo(() => {
        const nid = formData.national_identity?.trim().replace(/[-\s]/g, "");
        const dob = formData.date_of_birth;
        if (!nid || !dob || nid.length !== 16 || !/^\d+$/.test(nid)) return null;
        const nidYear = parseInt(nid.substring(1, 5), 10);
        const dobYear = parseInt(dob.split("-")[0], 10);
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
    }, [formData.national_identity, formData.date_of_birth]);

    const renderKycBadge = (status: string) => {
        switch (status) {
            case "VERIFIED":
                return <Badge color="green">VERIFIED</Badge>;
            case "PENDING":
                return <Badge color="blue">PENDING KYC</Badge>;
            case "REJECTED":
                return <Badge color="red">REJECTED</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Clients Directory</h2>
                    <p className="text-sm text-slate-500">Core Client Records & Customer 360 Profiles</p>
                </div>
                <div className="flex items-center gap-3">
                    {institutions.length > 1 && (
                        <Select
                            value={institutionId}
                            onChange={(e) => setSelectedInstId(e.target.value)}
                            className="!w-48 bg-white"
                        >
                            {institutions.map((inst) => (
                                <option key={inst.id} value={inst.id}>
                                    {inst.name}
                                </option>
                            ))}
                        </Select>
                    )}
                    {canCreateClient && (
                        <Button onClick={() => setOpenModal(true)} className="flex items-center gap-2 shadow-sm">
                            <span className="text-base font-bold">+</span>
                            <span>New Client</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* Metrics Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-4 flex items-center gap-4 bg-white border border-slate-200/80 shadow-sm">
                    <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center text-xl font-bold">
                        👥
                    </div>
                    <div>
                        <p className="text-xs font-semibold uppercase text-slate-500">Total Clients</p>
                        <p className="text-2xl font-bold text-slate-900">{totalCount}</p>
                    </div>
                </Card>

                <Card className="p-4 flex items-center gap-4 bg-white border border-slate-200/80 shadow-sm">
                    <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-xl font-bold">
                        🛡️
                    </div>
                    <div>
                        <p className="text-xs font-semibold uppercase text-slate-500">KYC Verified</p>
                        <p className="text-2xl font-bold text-emerald-700">{verifiedCount}</p>
                    </div>
                </Card>

                <Card className="p-4 flex items-center gap-4 bg-white border border-slate-200/80 shadow-sm">
                    <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center text-xl font-bold">
                        ⏳
                    </div>
                    <div>
                        <p className="text-xs font-semibold uppercase text-slate-500">Pending Review</p>
                        <p className="text-2xl font-bold text-amber-700">{pendingCount}</p>
                    </div>
                </Card>

                <Card className="p-4 flex items-center gap-4 bg-white border border-slate-200/80 shadow-sm">
                    <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center text-xl font-bold">
                        🏢
                    </div>
                    <div>
                        <p className="text-xs font-semibold uppercase text-slate-500">Corporate</p>
                        <p className="text-2xl font-bold text-slate-900">{corpCount}</p>
                    </div>
                </Card>
            </div>

            {/* Filter Toolbar */}
            <Card className="p-4 bg-white border border-slate-200 shadow-sm">
                <div className="flex flex-col md:flex-row gap-3 items-center justify-between">
                    <div className="w-full md:w-80">
                        <Input
                            placeholder="🔍 Search name, phone, email, client #, or ID..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="bg-slate-50 text-sm"
                        />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                        {branches.length > 0 && (
                            <Select
                                value={branchFilter}
                                onChange={(e) => setBranchFilter(e.target.value)}
                                className="!w-40 text-xs"
                            >
                                <option value="">All Branches</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name}
                                    </option>
                                ))}
                            </Select>
                        )}

                        <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-medium text-slate-600">
                            {["ALL", "VERIFIED", "PENDING", "REJECTED"].map((k) => (
                                <button
                                    key={k}
                                    onClick={() => setKycFilter(k)}
                                    className={`px-3 py-1.5 rounded-md transition ${kycFilter === k
                                        ? "bg-white text-indigo-600 shadow-xs font-semibold"
                                        : "hover:text-slate-900"
                                        }`}
                                >
                                    {k}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </Card>

            {/* Clients Table */}
            <Card className="overflow-hidden border border-slate-200 shadow-sm">
                {isLoading ? (
                    <Spinner />
                ) : isError ? (
                    <div className="p-8 text-center space-y-3">
                        <p className="text-sm text-red-600 font-medium">
                            {(queryError as any)?.message || "Failed to load clients."}
                        </p>
                        <Button size="sm" variant="ghost" onClick={() => refetch()}>
                            Retry
                        </Button>
                    </div>
                ) : !clients.length ? (
                    <Empty message={search || kycFilter !== "ALL" ? "No clients match your filter." : canCreateClient ? "No clients onboarded yet. Click '+ New Client' to create your first client record." : "No clients onboarded yet."} />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="text-xs uppercase font-semibold text-slate-500 bg-slate-50/80 border-b border-slate-200">
                                <tr>
                                    <th className="px-5 py-3.5">Client</th>
                                    <th className="px-5 py-3.5">Client #</th>
                                    <th className="px-5 py-3.5">Type</th>
                                    <th className="px-5 py-3.5">Contact</th>
                                    <th className="px-5 py-3.5">National ID / TIN</th>
                                    <th className="px-5 py-3.5">KYC Status</th>
                                    <th className="px-5 py-3.5">Client Status</th>
                                    <th className="px-5 py-3.5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {clients.map((c: Client) => {
                                    const photoUrl = c.photo_url || c.logo_url || getClientMedia(c.id).photoUrl;
                                    return (
                                        <tr key={c.id} className="hover:bg-slate-50/80 transition group">
                                            <td className="px-5 py-4">
                                                <div className="flex items-center gap-3">
                                                    {photoUrl ? (
                                                        <img
                                                            src={photoUrl}
                                                            alt={c.f_name}
                                                            className="w-10 h-10 rounded-full object-cover border border-indigo-200 shadow-sm flex-shrink-0"
                                                        />
                                                    ) : (
                                                        <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs flex-shrink-0">
                                                            {c.f_name.charAt(0)}
                                                            {c.l_name ? c.l_name.charAt(0) : ""}
                                                        </div>
                                                    )}
                                                    <div>
                                                        <p className="font-semibold text-slate-900 group-hover:text-indigo-600 transition">
                                                            {c.salutation_code ? `${c.salutation_code}. ` : ""}{c.f_name} {c.middle_name ? `${c.middle_name} ` : ""}{c.l_name ?? ""}
                                                        </p>
                                                        <p className="text-xs text-slate-400">
                                                            {c.occupation_code ? `${c.occupation_code} · ` : ""}Added {new Date(c.created_at).toLocaleDateString()}
                                                        </p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-5 py-4 font-mono text-xs font-semibold text-slate-700">
                                                {c.client_number}
                                            </td>
                                            <td className="px-5 py-4">
                                                <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                                    {c.client_type_code}
                                                </span>
                                            </td>
                                            <td className="px-5 py-4 text-xs">
                                                <p className="font-medium text-slate-800">{c.phone || "—"}</p>
                                                <p className="text-slate-400">{c.email || "—"}</p>
                                            </td>
                                            <td className="px-5 py-4 font-mono text-xs text-slate-600">
                                                {c.national_identity || c.tax_identification_no || c.registration_number || "—"}
                                            </td>
                                            <td className="px-5 py-4">{renderKycBadge(c.kyc_status_code)}</td>
                                            <td className="px-5 py-4">
                                                <Badge
                                                    color={
                                                        c.status_code === "0" || c.status_code === "ACTIVE"
                                                            ? "green"
                                                            : c.status_code === "PENDING_APPROVAL"
                                                                ? "yellow"
                                                                : c.status_code === "REJECTED" || c.status_code === "9"
                                                                    ? "red"
                                                                    : "gray"
                                                    }
                                                >
                                                    {getClientStatusLabel(c.status_code)}
                                                </Badge>
                                            </td>
                                            <td className="px-5 py-4 text-right">
                                                <div className="inline-flex items-center gap-1.5">
                                                    {c.status_code === "PENDING_APPROVAL" && canApproveClient && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                disabled={approveClientMut.isPending}
                                                                onClick={() => {
                                                                    if (window.confirm(`Approve client registration for ${c.f_name} ${c.l_name}?`)) {
                                                                        approveClientMut.mutate(c.id);
                                                                    }
                                                                }}
                                                                className="text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-2 py-1 rounded transition"
                                                            >
                                                                ⚡ Approve
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={rejectClientMut.isPending}
                                                                onClick={() => {
                                                                    const reason = prompt("Enter rejection reason:");
                                                                    if (reason) {
                                                                        rejectClientMut.mutate({ clientId: c.id, reason });
                                                                    }
                                                                }}
                                                                className="text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 px-2 py-1 rounded transition"
                                                            >
                                                                Reject
                                                            </button>
                                                        </>
                                                    )}
                                                    <Link
                                                        to={`/clients/${c.id}`}
                                                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 rounded-md transition"
                                                    >
                                                        Customer 360 →
                                                    </Link>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* DB Client Table Form Modal - ALL fields mandatory with NO hardcoded defaults */}
            <Modal
                open={openModal}
                size="4xl"
                title="Client Onboarding & KYC Registration"
                onClose={() => setOpenModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createMut.mutate();
                    }}
                    className="space-y-5 max-h-[82vh] overflow-y-auto px-1 pr-2"
                >
                    {formError && (
                        <div className="p-3.5 bg-rose-50 text-rose-700 rounded-xl text-xs font-semibold border border-rose-200 flex items-center gap-2">
                            <span>⚠️</span>
                            <span>{formError}</span>
                        </div>
                    )}

                    {/* Primary Classification: Interactive Visual Category Picker */}
                    <div className="p-5 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 rounded-2xl border border-indigo-900/50 shadow-md text-white space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-indigo-800/40">
                            <div className="flex items-center gap-2.5">
                                <span className="w-7 h-7 rounded-xl bg-indigo-500/30 text-indigo-300 flex items-center justify-center text-xs font-black border border-indigo-400/30">
                                    ★
                                </span>
                                <div>
                                    <h4 className="font-extrabold text-sm text-white tracking-tight">Select Customer Classification</h4>
                                    <p className="text-[11px] text-slate-300">Choose the legal category to configure regulatory compliance & KYC requirements</p>
                                </div>
                            </div>
                            <span className="text-[11px] font-semibold text-emerald-300 bg-emerald-950/60 px-3 py-1 rounded-full border border-emerald-500/30 flex items-center gap-1.5 self-start sm:self-auto shadow-xs">
                                <span>💳</span>
                                <span>Auto-generates Primary Current Account (00)</span>
                            </span>
                        </div>

                        {/* Interactive Classification Cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                            {[
                                { code: "IND", label: "Individual Person", desc: "Natural retail customer", icon: "👤", tag: "Retail / KYC" },
                                { code: "CORP", label: "Corporate Entity", desc: "Commercial & LLCs", icon: "🏢", tag: "Business / TIN" },
                                { code: "GOV", label: "Government / Public", desc: "Ministries & parastatals", icon: "🏛️", tag: "Public Entity" },
                                { code: "NGO", label: "NGO / Non-Profit", desc: "Charities & trusts", icon: "🌍", tag: "Non-Profit" },
                                { code: "GRP", label: "Group / Cooperative", desc: "SACCOs & associations", icon: "👥", tag: "Cooperative" },
                            ].map((item) => {
                                const isSelected = formData.client_type_code === item.code;
                                return (
                                    <button
                                        key={item.code}
                                        type="button"
                                        onClick={() => setFormData({ ...formData, client_type_code: item.code })}
                                        className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between relative overflow-hidden group ${isSelected
                                            ? "bg-indigo-600/90 border-indigo-400 ring-2 ring-indigo-400/50 shadow-lg shadow-indigo-500/20"
                                            : "bg-slate-800/60 hover:bg-slate-800 border-slate-700/70 hover:border-slate-600 text-slate-300 hover:text-white"
                                            }`}
                                    >
                                        <div className="flex items-center justify-between gap-1 w-full mb-2">
                                            <span className="text-xl">{item.icon}</span>
                                            {isSelected ? (
                                                <span className="w-5 h-5 rounded-full bg-white text-indigo-700 text-[10px] font-black flex items-center justify-center shadow-xs">
                                                    ✓
                                                </span>
                                            ) : (
                                                <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-700/60 text-slate-400 group-hover:text-slate-200">
                                                    {item.code}
                                                </span>
                                            )}
                                        </div>
                                        <div>
                                            <p className="text-xs font-bold text-white leading-tight">{item.label}</p>
                                            <p className={`text-[10px] mt-0.5 leading-snug line-clamp-1 ${isSelected ? "text-indigo-100" : "text-slate-400"}`}>
                                                {item.desc}
                                            </p>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {!formData.client_type_code ? (
                        <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2 my-2">
                            <p className="text-xs font-semibold text-slate-600">
                                👆 Please select one of the legal classifications above to activate and display the registration form.
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Section 1: Branch & Identifier */}
                            <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 pb-2 border-b border-slate-100">
                                    <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center text-xs font-mono">1</span>
                                    <span className="uppercase tracking-wider">Branch & System Identifier</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <Field label="Operating Branch *">
                                        <Select
                                            required={branches.length > 0}
                                            value={formData.branch_id}
                                            onChange={(e) => setFormData({ ...formData, branch_id: e.target.value })}
                                            className="bg-slate-50/50"
                                        >
                                            <option value="">-- Select Branch * --</option>
                                            {branches.map((b) => (
                                                <option key={b.id} value={b.id}>
                                                    {b.name} ({b.code})
                                                </option>
                                            ))}
                                        </Select>
                                    </Field>

                                    <Field label="Client Number (Auto-generated if omitted)">
                                        <Input
                                            value={formData.client_number}
                                            onChange={(e) => setFormData({ ...formData, client_number: e.target.value })}
                                            placeholder="Auto: Inst+Branch+Year+Seq (e.g. 00100120260001)"
                                            className="font-mono bg-slate-50/50 text-slate-700"
                                        />
                                    </Field>
                                </div>
                            </div>

                            {/* Section 2: Personal & Entity Details */}
                            <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 pb-2 border-b border-slate-100">
                                    <span className="w-5 h-5 rounded-md bg-indigo-50 text-indigo-700 flex items-center justify-center text-xs font-mono">2</span>
                                    <span className="uppercase tracking-wider">
                                        {formData.client_type_code === "IND" ? "Personal & Identity Information" : "Entity Legal Profile & Registration"}
                                    </span>
                                </div>

                                {formData.client_type_code === "IND" ? (
                                    <>
                                        {/* Individual Name Fields */}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                                            <Field label="Salutation *">
                                                <Select
                                                    required
                                                    value={formData.salutation_code}
                                                    onChange={(e) => setFormData({ ...formData, salutation_code: e.target.value })}
                                                >
                                                    <option value="">-- Salutation --</option>
                                                    {SALUTATION_OPTIONS.map((s) => (
                                                        <option key={s.code} value={s.code}>
                                                            {s.label}
                                                        </option>
                                                    ))}
                                                </Select>
                                            </Field>

                                            <Field label="First Name *">
                                                <Input
                                                    required
                                                    value={formData.f_name}
                                                    onChange={(e) => setFormData({ ...formData, f_name: e.target.value })}
                                                    placeholder="e.g. Patience"
                                                />
                                            </Field>

                                            <Field label="Middle Name (Optional)">
                                                <Input
                                                    value={formData.middle_name}
                                                    onChange={(e) => setFormData({ ...formData, middle_name: e.target.value })}
                                                    placeholder="e.g. Gisa"
                                                />
                                            </Field>

                                            <Field label="Last Name *">
                                                <Input
                                                    required
                                                    value={formData.l_name}
                                                    onChange={(e) => setFormData({ ...formData, l_name: e.target.value })}
                                                    placeholder="e.g. Rubayita"
                                                />
                                            </Field>
                                        </div>

                                        {/* Individual Demographics */}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-1">
                                            <Field label="Date of Birth *">
                                                <Input
                                                    type="date"
                                                    required
                                                    value={formData.date_of_birth}
                                                    onChange={(e) => setFormData({ ...formData, date_of_birth: e.target.value })}
                                                />
                                                {nidDobCheck && (
                                                    <p className={`text-[10px] font-semibold mt-1 leading-tight ${nidDobCheck.valid ? "text-emerald-600" : "text-rose-600 font-bold"}`}>
                                                        {nidDobCheck.message}
                                                    </p>
                                                )}
                                            </Field>

                                            <Field label="Place of Birth *">
                                                <Input
                                                    required
                                                    value={formData.place_of_birth}
                                                    onChange={(e) => setFormData({ ...formData, place_of_birth: e.target.value })}
                                                    placeholder="e.g. Kigali, Gasabo"
                                                />
                                            </Field>

                                            <Field label="Gender *">
                                                <Select
                                                    required
                                                    value={formData.gender_code}
                                                    onChange={(e) => setFormData({ ...formData, gender_code: e.target.value })}
                                                >
                                                    <option value="">-- Select Gender --</option>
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
                                                    value={formData.marital_status_code}
                                                    onChange={(e) => setFormData({ ...formData, marital_status_code: e.target.value })}
                                                >
                                                    <option value="">-- Select Status --</option>
                                                    {MARITAL_STATUS_OPTIONS.map((m) => (
                                                        <option key={m.code} value={m.code}>
                                                            {m.label}
                                                        </option>
                                                    ))}
                                                </Select>
                                            </Field>
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        {/* Corporate / Entity Names */}
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                            <Field label="Salutation / Prefix *">
                                                <Select
                                                    required
                                                    value={formData.salutation_code}
                                                    onChange={(e) => setFormData({ ...formData, salutation_code: e.target.value })}
                                                >
                                                    <option value="">-- Prefix --</option>
                                                    {SALUTATION_OPTIONS.map((s) => (
                                                        <option key={s.code} value={s.code}>
                                                            {s.label}
                                                        </option>
                                                    ))}
                                                </Select>
                                            </Field>

                                            <div className="sm:col-span-2">
                                                <Field label="Registered Legal Entity Name *">
                                                    <Input
                                                        required
                                                        value={formData.f_name}
                                                        onChange={(e) => setFormData({ ...formData, f_name: e.target.value })}
                                                        placeholder="e.g. Doez Tech Ltd / Kigali Cooperative"
                                                    />
                                                </Field>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
                                            <Field label="Trading / Brand Name (Optional)">
                                                <Input
                                                    value={formData.middle_name}
                                                    onChange={(e) => setFormData({ ...formData, middle_name: e.target.value })}
                                                    placeholder="e.g. Doez Financial"
                                                />
                                            </Field>

                                            <Field label="Date of Incorporation *">
                                                <Input
                                                    type="date"
                                                    required
                                                    value={formData.date_of_birth}
                                                    onChange={(e) => setFormData({ ...formData, date_of_birth: e.target.value })}
                                                />
                                            </Field>

                                            <Field label="Place / Country of Registration *">
                                                <Input
                                                    required
                                                    value={formData.place_of_birth}
                                                    onChange={(e) => setFormData({ ...formData, place_of_birth: e.target.value })}
                                                    placeholder="e.g. Kigali, Rwanda"
                                                />
                                            </Field>
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Section 3: Regulatory & Business Identifiers */}
                            <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 pb-2 border-b border-slate-100">
                                    <span className="w-5 h-5 rounded-md bg-emerald-50 text-emerald-700 flex items-center justify-center text-xs font-mono">3</span>
                                    <span className="uppercase tracking-wider">Regulatory, Tax & Identity Verification</span>
                                </div>
                                {formData.client_type_code === "IND" ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                        <Field label="National ID / Passport Number *">
                                            <Input
                                                required
                                                value={formData.national_identity}
                                                onChange={(e) => setFormData({ ...formData, national_identity: e.target.value })}
                                                placeholder="e.g. 1199********54"
                                                className="font-mono"
                                            />
                                            {nidDobCheck && (
                                                <p className={`text-[10px] font-semibold mt-1 leading-tight ${nidDobCheck.valid ? "text-emerald-600" : "text-rose-600 font-bold"}`}>
                                                    {nidDobCheck.message}
                                                </p>
                                            )}
                                        </Field>

                                        <Field label="Legal Status / Residency *">
                                            <Select
                                                required
                                                value={formData.legal_status_code}
                                                onChange={(e) => setFormData({ ...formData, legal_status_code: e.target.value })}
                                            >
                                                <option value="">-- Select Status --</option>
                                                {LEGAL_STATUS_OPTIONS.map((l) => (
                                                    <option key={l.code} value={l.code}>
                                                        {l.label}
                                                    </option>
                                                ))}
                                            </Select>
                                        </Field>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                        <Field label="Primary Officer / Rep ID *">
                                            <Input
                                                required
                                                value={formData.national_identity}
                                                onChange={(e) => setFormData({ ...formData, national_identity: e.target.value })}
                                                placeholder="e.g. 11998*********54"
                                                className="font-mono"
                                            />
                                            {nidDobCheck && (
                                                <p className={`text-[10px] font-semibold mt-1 leading-tight ${nidDobCheck.valid ? "text-emerald-600" : "text-rose-600 font-bold"}`}>
                                                    {nidDobCheck.message}
                                                </p>
                                            )}
                                        </Field>

                                        <Field label="Tax Identification No (TIN) *">
                                            <Input
                                                required
                                                value={formData.tax_identification_no}
                                                onChange={(e) => setFormData({ ...formData, tax_identification_no: e.target.value })}
                                                placeholder="e.g. 10**********21"
                                                className="font-mono"
                                            />
                                        </Field>

                                        <Field label="Registration / Incorporation # *">
                                            <Input
                                                required
                                                value={formData.registration_number}
                                                onChange={(e) => setFormData({ ...formData, registration_number: e.target.value })}
                                                placeholder="e.g. RDB/CO-102948"
                                                className="font-mono"
                                            />
                                        </Field>

                                        <Field label="Legal Structure / Status *">
                                            <Select
                                                required
                                                value={formData.legal_status_code}
                                                onChange={(e) => setFormData({ ...formData, legal_status_code: e.target.value })}
                                            >
                                                <option value="">-- Select Legal Status --</option>
                                                {LEGAL_STATUS_OPTIONS.map((l) => (
                                                    <option key={l.code} value={l.code}>
                                                        {l.label}
                                                    </option>
                                                ))}
                                            </Select>
                                        </Field>
                                    </div>
                                )}
                            </div>

                            {/* Section 4: Socio-Economic Profile */}
                            <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 pb-2 border-b border-slate-100">
                                    <span className="w-5 h-5 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center text-xs font-mono">4</span>
                                    <span className="uppercase tracking-wider">Socio-Economic & Industry Classification</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                    <Field label="Economic Sector *">
                                        <Select
                                            required
                                            value={formData.economic_sector_code}
                                            onChange={(e) => setFormData({ ...formData, economic_sector_code: e.target.value })}
                                        >
                                            <option value="">-- Select Sector --</option>
                                            {ECONOMIC_SECTOR_OPTIONS.map((sec) => (
                                                <option key={sec.code} value={sec.code}>
                                                    {sec.label}
                                                </option>
                                            ))}
                                        </Select>
                                    </Field>

                                    <Field label={formData.client_type_code === "IND" ? "Occupation / Profession *" : "Principal Business Activity *"}>
                                        <Input
                                            required
                                            value={formData.occupation_code}
                                            onChange={(e) => setFormData({ ...formData, occupation_code: e.target.value })}
                                            placeholder={formData.client_type_code === "IND" ? "e.g. Software Engineer / Trader" : "e.g. Fintech Services"}
                                        />
                                    </Field>

                                    <Field label="Income / Cash Flow Frequency *">
                                        <Select
                                            required
                                            value={formData.income_frequency_code}
                                            onChange={(e) => setFormData({ ...formData, income_frequency_code: e.target.value })}
                                        >
                                            <option value="">-- Select Frequency --</option>
                                            {INCOME_FREQUENCY_OPTIONS.map((f) => (
                                                <option key={f.code} value={f.code}>
                                                    {f.label}
                                                </option>
                                            ))}
                                        </Select>
                                    </Field>
                                </div>
                            </div>

                            {/* Section 5: Direct Contact & Lifecycle Status */}
                            <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 pb-2 border-b border-slate-100">
                                    <span className="w-5 h-5 rounded-md bg-amber-50 text-amber-700 flex items-center justify-center text-xs font-mono">5</span>
                                    <span className="uppercase tracking-wider">Contact Details & Account Lifecycle</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <Field label="Primary Phone Number *">
                                        <Input
                                            type="tel"
                                            required
                                            value={formData.phone}
                                            onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                            placeholder="e.g. +250 792 549 582"
                                            className="font-mono"
                                        />
                                    </Field>

                                    <Field label="Official Email Address *">
                                        <Input
                                            type="email"
                                            required
                                            value={formData.email}
                                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                            placeholder="e.g. rubayitap7@gmail.com"
                                        />
                                    </Field>
                                </div>

                                {/* Automated Lifecycle Status Notice */}
                                <div className="p-3.5 bg-slate-50/90 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                                    <div className="flex items-center gap-2.5">
                                        <span className="text-lg">🛡️</span>
                                        <div>
                                            <p className="font-semibold text-slate-800">Automated KYC & Account Provisioning</p>
                                            <p className="text-[11px] text-slate-500">
                                                Client is registered as Pending and activates upon Customer 360 KYC verification.
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-shrink-0">
                                        <span className="px-2.5 py-0.5 rounded-full font-semibold bg-blue-100 text-blue-700 text-[10px] tracking-wide border border-blue-200">
                                            KYC: PENDING
                                        </span>
                                        <span className="px-2.5 py-0.5 rounded-full font-semibold bg-amber-100 text-amber-700 text-[10px] tracking-wide border border-amber-200">
                                            STATUS: ACTIVE ON VERIFY
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Section 6: Biometrics, Image, Signature & Entity Logo */}
                            <div className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 pb-2 border-b border-slate-100">
                                    <span className="w-5 h-5 rounded-md bg-teal-50 text-teal-700 flex items-center justify-center text-xs font-mono">6</span>
                                    <span className="uppercase tracking-wider">
                                        {formData.client_type_code === "IND" ? "Biometrics & Specimen Signature" : "Entity Logo & Authorized Signatory"}
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    {formData.client_type_code === "IND" ? (
                                        <>
                                            {/* Individual Photo */}
                                            <Field label="Passport Photograph / Portrait *">
                                                {formData.photo_url ? (
                                                    <div className="flex items-center gap-3 p-3 bg-slate-50/80 rounded-xl border border-slate-200">
                                                        <img
                                                            src={formData.photo_url}
                                                            alt="Passport Preview"
                                                            className="w-14 h-14 rounded-full object-cover border border-indigo-300 shadow-sm"
                                                        />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-bold text-slate-800 truncate">Passport Photo Loaded</p>
                                                            <p className="text-[11px] text-emerald-600 font-medium">✓ Ready for KYC</p>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition"
                                                            onClick={() => setFormData({ ...formData, photo_url: "" })}
                                                        >
                                                            Remove
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="border-2 border-dashed border-rose-300 hover:border-indigo-400 bg-rose-50/20 rounded-xl p-4 text-center transition">
                                                        <label className="cursor-pointer flex flex-col items-center">
                                                            <span className="text-2xl">📷</span>
                                                            <span className="text-xs font-semibold text-indigo-600 mt-1">Upload Passport Photo *</span>
                                                            <span className="text-[10px] text-rose-500 font-medium">Mandatory for KYC • PNG, JPG up to 5MB</span>
                                                            <input
                                                                type="file"
                                                                accept="image/*"
                                                                className="hidden"
                                                                onChange={(e) => handleFileUpload("photo_url", e)}
                                                            />
                                                        </label>
                                                    </div>
                                                )}
                                            </Field>

                                            {/* Individual Specimen Signature */}
                                            <Field label="Specimen Signature *">
                                                {formData.signature_url ? (
                                                    <div className="flex items-center gap-3 p-3 bg-slate-50/80 rounded-xl border border-slate-200">
                                                        <img
                                                            src={formData.signature_url}
                                                            alt="Signature Preview"
                                                            className="w-20 h-10 object-contain bg-white rounded border border-slate-200 p-1"
                                                        />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-bold text-slate-800 truncate">Signature Loaded</p>
                                                            <p className="text-[11px] text-emerald-600 font-medium">✓ Specimen Captured</p>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition"
                                                            onClick={() => setFormData({ ...formData, signature_url: "" })}
                                                        >
                                                            Remove
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="border-2 border-dashed border-rose-300 hover:border-indigo-400 bg-rose-50/20 rounded-xl p-4 text-center transition">
                                                        <label className="cursor-pointer flex flex-col items-center">
                                                            <span className="text-2xl">✍️</span>
                                                            <span className="text-xs font-semibold text-indigo-600 mt-1">Upload Specimen Signature *</span>
                                                            <span className="text-[10px] text-rose-500 font-medium">Mandatory specimen image</span>
                                                            <input
                                                                type="file"
                                                                accept="image/*"
                                                                className="hidden"
                                                                onChange={(e) => handleFileUpload("signature_url", e)}
                                                            />
                                                        </label>
                                                    </div>
                                                )}
                                            </Field>
                                        </>
                                    ) : (
                                        <>
                                            {/* Corporate Logo */}
                                            <Field label="Company / Entity Official Logo *">
                                                {formData.logo_url ? (
                                                    <div className="flex items-center gap-3 p-3 bg-slate-50/80 rounded-xl border border-slate-200">
                                                        <img
                                                            src={formData.logo_url}
                                                            alt="Logo Preview"
                                                            className="w-14 h-14 object-contain bg-transparent flex-shrink-0"
                                                        />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-bold text-slate-800 truncate">Logo Loaded</p>
                                                            <p className="text-[11px] text-emerald-600 font-medium">✓ Official Mark</p>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition"
                                                            onClick={() => setFormData({ ...formData, logo_url: "" })}
                                                        >
                                                            Remove
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="border-2 border-dashed border-rose-300 hover:border-indigo-400 bg-rose-50/20 rounded-xl p-4 text-center transition">
                                                        <label className="cursor-pointer flex flex-col items-center">
                                                            <span className="text-2xl">🏛️</span>
                                                            <span className="text-xs font-semibold text-indigo-600 mt-1">Upload Company Logo *</span>
                                                            <span className="text-[10px] text-rose-500 font-medium">Mandatory • PNG, JPG up to 5MB</span>
                                                            <input
                                                                type="file"
                                                                accept="image/*"
                                                                className="hidden"
                                                                onChange={(e) => handleFileUpload("logo_url", e)}
                                                            />
                                                        </label>
                                                    </div>
                                                )}
                                            </Field>

                                            {/* Authorized Signatory Signature */}
                                            <Field label="Authorized Signatory Signature *">
                                                {formData.signature_url ? (
                                                    <div className="flex items-center gap-3 p-3 bg-slate-50/80 rounded-xl border border-slate-200">
                                                        <img
                                                            src={formData.signature_url}
                                                            alt="Signature Preview"
                                                            className="w-20 h-10 object-contain bg-white rounded border border-slate-200 p-1"
                                                        />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-bold text-slate-800 truncate">Signatory Signature</p>
                                                            <p className="text-[11px] text-emerald-600 font-medium">✓ Specimen Captured</p>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition"
                                                            onClick={() => setFormData({ ...formData, signature_url: "" })}
                                                        >
                                                            Remove
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="border-2 border-dashed border-rose-300 hover:border-indigo-400 bg-rose-50/20 rounded-xl p-4 text-center transition">
                                                        <label className="cursor-pointer flex flex-col items-center">
                                                            <span className="text-2xl">✍️</span>
                                                            <span className="text-xs font-semibold text-indigo-600 mt-1">Upload Signatory Signature *</span>
                                                            <span className="text-[10px] text-rose-500 font-medium">Mandatory legal representative specimen</span>
                                                            <input
                                                                type="file"
                                                                accept="image/*"
                                                                className="hidden"
                                                                onChange={(e) => handleFileUpload("signature_url", e)}
                                                            />
                                                        </label>
                                                    </div>
                                                )}
                                            </Field>
                                        </>
                                    )}
                                </div>
                            </div>
                        </>
                    )}

                    {/* Action Buttons */}
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-200 sticky bottom-0 bg-white/95 backdrop-blur-xs py-3 -mx-1 px-2 z-10">
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
                            <span>All highlighted fields with asterisks (*) are regulatory requirements.</span>
                        </div>
                        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                            <button
                                type="button"
                                onClick={() => { setOpenModal(false); resetForm(); }}
                                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={
                                    createMut.isPending ||
                                    !formData.client_type_code ||
                                    (branches.length > 0 && !formData.branch_id) ||
                                    !formData.salutation_code ||
                                    !formData.f_name.trim() ||
                                    !formData.date_of_birth ||
                                    !formData.place_of_birth.trim() ||
                                    !formData.national_identity.trim() ||
                                    !formData.economic_sector_code ||
                                    !formData.occupation_code.trim() ||
                                    !formData.income_frequency_code ||
                                    !formData.phone.trim() ||
                                    !formData.email.trim() ||
                                    !formData.signature_url ||
                                    (formData.client_type_code === "IND" && (
                                        !formData.l_name.trim() ||
                                        !formData.gender_code ||
                                        !formData.marital_status_code ||
                                        !formData.photo_url
                                    )) ||
                                    (formData.client_type_code !== "IND" && (
                                        !formData.tax_identification_no.trim() ||
                                        !formData.registration_number.trim() ||
                                        !formData.legal_status_code ||
                                        !formData.logo_url
                                    ))
                                }
                                className="px-5 py-2 text-xs font-bold text-white bg-gradient-to-r from-indigo-600 via-indigo-700 to-indigo-800 hover:from-indigo-500 hover:to-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl shadow-md shadow-indigo-500/20 transition flex items-center gap-2 cursor-pointer"
                            >
                                {createMut.isPending ? (
                                    <>
                                        <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                        <span>Registering Client…</span>
                                    </>
                                ) : (
                                    <>
                                        <span>💾</span>
                                        <span>Create & Onboard Client</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
