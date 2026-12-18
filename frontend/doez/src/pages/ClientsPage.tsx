import React, { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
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
import { useLanguage } from "../context";

export const ClientsPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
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
    const [searchParams, setSearchParams] = useSearchParams();
    const onboardType = (searchParams.get("onboard") || "").toUpperCase();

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
        is_mobile_app_enabled: true,
        photo_url: "",
        signature_url: "",
        logo_url: "",
    };

    const [formData, setFormData] = useState(initialFormData);

    const resetForm = () => {
        setFormData(initialFormData);
        setFormError(null);
    };

    useEffect(() => {
        if (["IND", "CORP", "GOV", "NGO", "GRP"].includes(onboardType)) {
            setFormData({ ...initialFormData, client_type_code: onboardType });
            setFormError(null);
            setOpenModal(true);
        } else if (searchParams.has("onboard") === false && onboardType === "") {
            // keep normal client list state
        }
    }, [onboardType]);

    const handleFileUpload = (
        field: "photo_url" | "signature_url" | "logo_url",
        e: React.ChangeEvent<HTMLInputElement>
    ) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
            setFormError(translate("File size must be under 5MB."));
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
                is_mobile_app_enabled: formData.is_mobile_app_enabled !== false,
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
            alert(translate("Client onboarding approved! Status is now ACTIVE and primary account (00) generated."));
        },
        onError: (err: any) => alert(formatErrorMessage(err)),
    });

    const rejectClientMut = useMutation({
        mutationFn: ({ clientId, reason }: { clientId: string; reason: string }) =>
            ClientAPI.reject(clientId, reason),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["clients"] });
            alert(translate("Client onboarding marked as REJECTED."));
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
                message: ` NID birth year (${nidYear}) matches Date of Birth (${dobYear})`,
            };
        } else {
            return {
                valid: false,
                message: `Mismatch: NID encodes birth year ${nidYear}, but Date of Birth is ${dobYear}`,
            };
        }
    }, [formData.national_identity, formData.date_of_birth]);

    const renderKycBadge = (status: string) => {
        switch (status) {
            case "VERIFIED":
                return <Badge color="green">{translate("VERIFIED")}</Badge>;
            case "PENDING":
                return <Badge color="blue">{translate("PENDING KYC")}</Badge>;
            case "REJECTED":
                return <Badge color="red">{translate("REJECTED")}</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* ═══════════════════ HEADER ═══════════════════ */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h2 className="text-lg xl:text-xl font-bold tabular-nums break-words text-ink tracking-tight">{translate("Clients Directory")}</h2>
                    <p className="text-sm text-muted mt-1">{translate("Core Client Records & Customer 360 Profiles")}</p>
                </div>
                <div className="flex items-center gap-3">
                    {institutions.length > 1 && (
                        <Select
                            value={institutionId}
                            onChange={(e) => setSelectedInstId(e.target.value)}
                            className="!w-48 bg-paper-2 border-rule"
                        >
                            {institutions.map((inst) => (
                                <option key={inst.id} value={inst.id}>
                                    {inst.name}
                                </option>
                            ))}
                        </Select>
                    )}
                    {canCreateClient && (
                        <Button onClick={() => setOpenModal(true)} className="flex items-center gap-2 shadow-sm bg-accent hover:bg-accent-hover">
                            <span className="text-base font-bold">+</span>
                            <span>{translate("New Client")}</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* ═══════════════════ METRICS ROW ═══════════════════ */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-4 flex items-center gap-4 bg-paper-2 border border-rule/80 shadow-xs hover:shadow-md transition-shadow">
                    <div>
                        <p className="text-[11px] font-bold  text-muted">{translate("Total Clients")}</p>
                        <p className="text-lg xl:text-xl font-bold tabular-nums break-words text-ink">{totalCount}</p>
                    </div>
                </Card>

                <Card className="p-4 flex items-center gap-4 bg-paper-2 border border-rule/80 shadow-xs hover:shadow-md transition-shadow">
                    <div>
                        <p className="text-[11px] font-bold  text-muted">{translate("KYC Verified")}</p>
                        <p className="text-lg xl:text-xl font-bold tabular-nums break-words text-emerald-700">{verifiedCount}</p>
                    </div>
                </Card>

                <Card className="p-4 flex items-center gap-4 bg-paper-2 border border-rule/80 shadow-xs hover:shadow-md transition-shadow">
                    <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center text-xl font-bold border border-amber-100">
                        ⏳
                    </div>
                    <div>
                        <p className="text-[11px] font-bold  text-muted">{translate("Pending Review")}</p>
                        <p className="text-lg xl:text-xl font-bold tabular-nums break-words text-amber-700">{pendingCount}</p>
                    </div>
                </Card>

                <Card className="p-4 flex items-center gap-4 bg-paper-2 border border-rule/80 shadow-xs hover:shadow-md transition-shadow">
                    <div>
                        <p className="text-[11px] font-bold  text-muted">{translate("Corporate")}</p>
                        <p className="text-lg xl:text-xl font-bold tabular-nums break-words text-ink">{corpCount}</p>
                    </div>
                </Card>
            </div>

            {/* ═══════════════════ FILTER TOOLBAR ═══════════════════ */}
            <Card className="p-3 bg-paper-2 border border-rule shadow-xs">
                <div className="flex flex-col lg:flex-row gap-3 items-center justify-between">
                    <div className="w-full lg:w-96">
                        <Input
                            placeholder={translate("Search name, phone, email, client #, or ID...")}
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="bg-paper-3 text-xs py-2 border-rule focus:border-accent focus:ring-accent"
                        />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                        {branches.length > 0 && (
                            <Select
                                value={branchFilter}
                                onChange={(e) => setBranchFilter(e.target.value)}
                                className="!w-44 text-xs bg-paper-3 border-rule py-2"
                            >
                                <option value="">{translate("All Branches")}</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name}
                                    </option>
                                ))}
                            </Select>
                        )}

                        <div className="inline-flex rounded-lg bg-paper-3 p-1 text-xs font-semibold text-ink-2 border border-rule/60 shadow-inner">
                            {["ALL", "VERIFIED", "PENDING", "REJECTED"].map((k) => (
                                <button
                                    key={k}
                                    onClick={() => setKycFilter(k)}
                                    className={`px-3 py-1.5 rounded-md transition-colors ${kycFilter === k
                                        ? "bg-paper-2 text-accent shadow-sm border border-rule/50"
                                        : "hover:text-ink hover:bg-slate-200/50"
                                        }`}
                                >
                                    {k}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </Card>

            {/* ═══════════════════ CLIENTS TABLE ═══════════════════ */}
            <Card className="overflow-hidden border border-rule shadow-xs rounded-2xl">
                {isLoading ? (
                    <Spinner />
                ) : isError ? (
                    <div className="p-8 text-center space-y-3">
                        <p className="text-sm text-red-600 font-medium">
                            {(queryError as any)?.message || "Failed to load clients."}
                        </p>
                        <Button size="sm" variant="ghost" onClick={() => refetch()}>
                            {translate("Retry")}</Button>
                    </div>
                ) : !clients.length ? (
                    <Empty message={search || kycFilter !== "ALL" ? "No clients match your filter." : canCreateClient ? "No clients onboarded yet. Click '+ New Client' to create your first client record." : "No clients onboarded yet."} />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="text-[11px]  font-bold text-muted bg-paper-3/80 border-b border-rule ">
                                <tr>
                                    <th className="px-5 py-3.5">{translate("Client")}</th>
                                    <th className="px-5 py-3.5">{translate("Client #")}</th>
                                    <th className="px-5 py-3.5">{translate("Type")}</th>
                                    <th className="px-5 py-3.5">{translate("Contact")}</th>
                                    <th className="px-5 py-3.5">{translate("National ID / TIN")}</th>
                                    <th className="px-5 py-3.5">{translate("KYC Status")}</th>
                                    <th className="px-5 py-3.5">{translate("Client Status")}</th>
                                    <th className="px-5 py-3.5 text-right">{translate("Actions")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
                                {clients.map((c: Client) => {
                                    const photoUrl = c.photo_url || c.logo_url || getClientMedia(c.id).photoUrl;
                                    return (
                                        <tr key={c.id} className="hover:bg-paper-3/70 transition-colors group">
                                            <td className="px-5 py-3.5">
                                                <div className="flex items-center gap-3">
                                                    {photoUrl ? (
                                                        <img
                                                            src={photoUrl}
                                                            alt={c.f_name}
                                                            className="w-10 h-10 rounded-xl object-cover border border-indigo-200/80 shadow-xs flex-shrink-0"
                                                        />
                                                    ) : (
                                                        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-accent flex items-center justify-center font-bold text-xs flex-shrink-0 border border-indigo-100">
                                                            {c.f_name.charAt(0)}
                                                            {c.l_name ? c.l_name.charAt(0) : translate("")}
                                                        </div>
                                                    )}
                                                    <div className="min-w-0">
                                                        <p className="font-bold text-ink group-hover:text-accent transition truncate">
                                                            {c.salutation_code ? `${c.salutation_code}. ` : translate("")}{c.f_name} {c.middle_name ? `${c.middle_name} ` : translate("")}{c.l_name ?? ""}
                                                        </p>
                                                        <p className="text-[11px] text-muted font-medium truncate mt-0.5">
                                                            {c.occupation_code ? `${c.occupation_code} · ` : translate("")}{translate("Added")}{' '}{new Date(c.created_at).toLocaleDateString()}
                                                        </p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-5 py-3.5 font-mono text-xs font-semibold text-ink-2">
                                                {c.client_number}
                                            </td>
                                            <td className="px-5 py-3.5">
                                                <span className="inline-block px-2 py-0.5 rounded text-[10px] font-extrabold bg-paper-3 text-ink-2 border border-rule ">
                                                    {c.client_type_code}
                                                </span>
                                            </td>
                                            <td className="px-5 py-3.5 text-xs">
                                                <p className="font-semibold text-ink">{c.phone || "—"}</p>
                                                {c.email ? (
                                                    <p className="text-accent font-medium text-[11px] mt-0.5 flex items-center gap-1">
                                                        <span className="truncate max-w-[140px]">{c.email}</span>
                                                        <span className="text-[9px] bg-emerald-50 text-emerald-700 font-bold px-1 py-0.2 rounded border border-emerald-200">{translate("OTP")}</span>
                                                        {c.is_mobile_app_enabled === false ? (
                                                            <span className="text-[9px] bg-rose-50 text-rose-700 font-bold px-1 py-0.2 rounded border border-rose-200">{translate("App Off")}</span>
                                                        ) : (
                                                            <span className="text-[9px] bg-blue-50 text-blue-700 font-bold px-1 py-0.2 rounded border border-blue-200">{translate("App On")}</span>
                                                        )}
                                                    </p>
                                                ) : (
                                                    <p className="text-muted text-[11px] mt-0.5">—</p>
                                                )}
                                            </td>
                                            <td className="px-5 py-3.5 font-mono text-xs text-ink-2">
                                                {c.national_identity || c.tax_identification_no || c.registration_number || "—"}
                                            </td>
                                            <td className="px-5 py-3.5 whitespace-nowrap">{renderKycBadge(c.kyc_status_code)}</td>
                                            <td className="px-5 py-3.5 whitespace-nowrap">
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
                                                    {translate(getClientStatusLabel(c.status_code))}
                                                </Badge>
                                            </td>
                                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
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
                                                                className="text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-1 rounded-md transition"
                                                            >{translate("Approve")}</button>
                                                            <button
                                                                type="button"
                                                                disabled={rejectClientMut.isPending}
                                                                onClick={() => {
                                                                    const reason = prompt("Enter rejection reason:");
                                                                    if (reason) {
                                                                        rejectClientMut.mutate({ clientId: c.id, reason });
                                                                    }
                                                                }}
                                                                className="text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-1 rounded-md transition"
                                                            >
                                                                {translate("Reject")}</button>
                                                        </>
                                                    )}
                                                    <Link
                                                        to={`/clients/${c.id}`}
                                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-accent hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 rounded-md border border-indigo-100 transition"
                                                    >
                                                        {translate("Customer 360")}</Link>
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

            {/* ═══════════════════ ONBOARDING MODAL ═══════════════════ */}
            <Modal
                open={openModal}
                size="4xl"
                title={translate("Client Onboarding & KYC Registration")}
                onClose={() => {
                    setOpenModal(false);
                    if (searchParams.has("onboard")) setSearchParams({});
                }}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createMut.mutate();
                    }}
                    className="space-y-5 px-1"
                >
                    {formError && (
                        <div className="p-3.5 bg-rose-50 text-rose-700 rounded-xl text-xs font-semibold border border-rose-200 flex items-center gap-2">
                            <span>{formError}</span>
                        </div>
                    )}

                    {/* Classification Picker (Remastered to Light Theme) */}
                    <div className="p-5 bg-paper-3/80 rounded-2xl border border-rule/80 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-rule/60">
                            <div className="flex items-center gap-2.5">
                                <div>
                                    <h4 className="font-extrabold text-sm text-ink tracking-tight">{translate("Select Customer Classification")}</h4>
                                    <p className="text-[11px] text-muted">{translate("Choose the legal category to configure regulatory compliance & KYC requirements")}</p>
                                </div>
                            </div>
                            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200 flex items-center gap-1.5 self-start sm:self-auto shadow-xs">
                                <span>{translate("Auto-generates Primary Current Account (00)")}</span>
                            </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5">
                            {[
                                { code: "IND", label: "Individual Person", desc: "Natural retail customer", icon: "", tag: "Retail / KYC" },
                                { code: "CORP", label: "Corporate Entity", desc: "Commercial & LLCs", icon: "", tag: "Business / TIN" },
                                { code: "GOV", label: "Government / Public", desc: "Ministries & parastatals", icon: "", tag: "Public Entity" },
                                { code: "NGO", label: "NGO / Non-Profit", desc: "Charities & trusts", icon: "", tag: "Non-Profit" },
                                { code: "GRP", label: "Group / Cooperative", desc: "SACCOs & associations", icon: "", tag: "Cooperative" },
                            ].map((item) => {
                                const isSelected = formData.client_type_code === item.code;
                                return (
                                    <button
                                        key={item.code}
                                        type="button"
                                        onClick={() => setFormData({ ...formData, client_type_code: item.code })}
                                        className={`text-left p-3.5 rounded-xl border transition-colors flex flex-col justify-between relative overflow-hidden group ${isSelected
                                            ? "bg-accent border-accent ring-2 ring-indigo-600/20 shadow-md shadow-indigo-600/20 text-white"
                                            : "bg-paper-2 hover:bg-paper-3 border-rule hover:border-indigo-300 text-ink-2 hover:text-ink"
                                            }`}
                                    >
                                        <div className="flex items-center justify-between gap-1 w-full mb-2">
                                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-paper-3 text-muted group-hover:text-ink-2 border border-rule">
                                                {item.code}
                                            </span>
                                            {isSelected && (
                                                <span className="text-[10px] font-semibold text-white">{translate("Selected")}</span>
                                            )}
                                        </div>
                                        <div>
                                            <p className="text-xs font-bold leading-tight">{item.label}</p>
                                            <p className={`text-[10px] mt-0.5 leading-snug line-clamp-1 ${isSelected ? "text-indigo-100" : "text-muted"}`}>
                                                {item.desc}
                                            </p>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {!formData.client_type_code ? (
                        <div className="p-8 text-center bg-paper-3 rounded-2xl border border-rule/80 space-y-2 my-2">
                            <p className="text-xs font-semibold text-muted">
                                 {translate("Please select one of the legal classifications above to activate and display the registration form.")}</p>
                        </div>
                    ) : (
                        <>
                            {/* Section 1: Branch & Identifier */}
                            <div className="p-5 bg-paper-2 rounded-2xl border border-rule/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-ink pb-2 border-b border-rule">
                                    <span className="w-5 h-5 rounded-md bg-paper-3 text-ink-2 flex items-center justify-center text-xs font-mono">1</span>
                                    <span className="">{translate("Branch & System Identifier")}</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <Field label={translate("Operating Branch *")}>
                                        <Select
                                            required={branches.length > 0}
                                            value={formData.branch_id}
                                            onChange={(e) => setFormData({ ...formData, branch_id: e.target.value })}
                                            className="bg-paper-3/50"
                                        >
                                            <option value="">{translate("-- Select Branch * --")}</option>
                                            {branches.map((b) => (
                                                <option key={b.id} value={b.id}>
                                                    {b.name} ({b.code})
                                                </option>
                                            ))}
                                        </Select>
                                    </Field>

                                    <Field label={translate("Client Number (Auto-generated if omitted)")}>
                                        <Input
                                            value={formData.client_number}
                                            onChange={(e) => setFormData({ ...formData, client_number: e.target.value })}
                                            placeholder={translate("Auto: Inst+Branch+Year+Seq (e.g. 00100120260001)")}
                                            className="font-mono bg-paper-3/50 text-ink-2"
                                        />
                                    </Field>
                                </div>
                            </div>

                            {/* Section 2: Personal & Entity Details */}
                            <div className="p-5 bg-paper-2 rounded-2xl border border-rule/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-ink pb-2 border-b border-rule">
                                    <span className="w-5 h-5 rounded-md bg-indigo-50 text-accent flex items-center justify-center text-xs font-mono">2</span>
                                    <span className="">
                                        {formData.client_type_code === "IND" ? translate("Personal & Identity Information") : translate("Entity Legal Profile & Registration")}
                                    </span>
                                </div>

                                {formData.client_type_code === "IND" ? (
                                    <>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                                            <Field label={translate("Salutation *")}>
                                                <Select
                                                    required
                                                    value={formData.salutation_code}
                                                    onChange={(e) => setFormData({ ...formData, salutation_code: e.target.value })}
                                                >
                                                    <option value="">{translate("-- Salutation --")}</option>
                                                    {SALUTATION_OPTIONS.map((s) => (
                                                        <option key={s.code} value={s.code}>{translate(s.label)}</option>
                                                    ))}
                                                </Select>
                                            </Field>
                                            <Field label={translate("First Name *")}>
                                                <Input required value={formData.f_name} onChange={(e) => setFormData({ ...formData, f_name: e.target.value })} placeholder={translate("e.g. Patience")} />
                                            </Field>
                                            <Field label={translate("Middle Name (Optional)")}>
                                                <Input value={formData.middle_name} onChange={(e) => setFormData({ ...formData, middle_name: e.target.value })} placeholder={translate("e.g. Gisa")} />
                                            </Field>
                                            <Field label={translate("Last Name *")}>
                                                <Input required value={formData.l_name} onChange={(e) => setFormData({ ...formData, l_name: e.target.value })} placeholder={translate("e.g. Rubayita")} />
                                            </Field>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-1">
                                            <Field label={translate("Date of Birth *")}>
                                                <Input type="date" required value={formData.date_of_birth} onChange={(e) => setFormData({ ...formData, date_of_birth: e.target.value })} />
                                                {nidDobCheck && (
                                                    <p className={`text-[10px] font-semibold mt-1 leading-tight ${nidDobCheck.valid ? "text-emerald-600" : "text-rose-600 font-bold"}`}>
                                                        {nidDobCheck.message}
                                                    </p>
                                                )}
                                            </Field>
                                            <Field label={translate("Place of Birth *")}>
                                                <Input required value={formData.place_of_birth} onChange={(e) => setFormData({ ...formData, place_of_birth: e.target.value })} placeholder={translate("e.g. Kigali, Gasabo")} />
                                            </Field>
                                            <Field label={translate("Gender *")}>
                                                <Select required value={formData.gender_code} onChange={(e) => setFormData({ ...formData, gender_code: e.target.value })}>
                                                    <option value="">{translate("-- Select Gender --")}</option>
                                                    {GENDER_OPTIONS.map((g) => <option key={g.code} value={g.code}>{translate(g.label)}</option>)}
                                                </Select>
                                            </Field>
                                            <Field label={translate("Marital Status *")}>
                                                <Select required value={formData.marital_status_code} onChange={(e) => setFormData({ ...formData, marital_status_code: e.target.value })}>
                                                    <option value="">{translate("-- Select Status --")}</option>
                                                    {MARITAL_STATUS_OPTIONS.map((m) => <option key={m.code} value={m.code}>{translate(m.label)}</option>)}
                                                </Select>
                                            </Field>
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                            <Field label={translate("Salutation / Prefix *")}>
                                                <Select required value={formData.salutation_code} onChange={(e) => setFormData({ ...formData, salutation_code: e.target.value })}>
                                                    <option value="">{translate("-- Prefix --")}</option>
                                                    {SALUTATION_OPTIONS.map((s) => <option key={s.code} value={s.code}>{translate(s.label)}</option>)}
                                                </Select>
                                            </Field>
                                            <div className="sm:col-span-2">
                                                <Field label={translate("Registered Legal Entity Name *")}>
                                                    <Input required value={formData.f_name} onChange={(e) => setFormData({ ...formData, f_name: e.target.value })} placeholder={translate("e.g. Doez Tech Ltd / Kigali Cooperative")} />
                                                </Field>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
                                            <Field label={translate("Trading / Brand Name (Optional)")}>
                                                <Input value={formData.middle_name} onChange={(e) => setFormData({ ...formData, middle_name: e.target.value })} placeholder={translate("e.g. Doez Financial")} />
                                            </Field>
                                            <Field label={translate("Date of Incorporation *")}>
                                                <Input type="date" required value={formData.date_of_birth} onChange={(e) => setFormData({ ...formData, date_of_birth: e.target.value })} />
                                            </Field>
                                            <Field label={translate("Place / Country of Registration *")}>
                                                <Input required value={formData.place_of_birth} onChange={(e) => setFormData({ ...formData, place_of_birth: e.target.value })} placeholder={translate("e.g. Kigali, Rwanda")} />
                                            </Field>
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Section 3: Regulatory & Business Identifiers */}
                            <div className="p-5 bg-paper-2 rounded-2xl border border-rule/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-ink pb-2 border-b border-rule">
                                    <span className="w-5 h-5 rounded-md bg-emerald-50 text-emerald-700 flex items-center justify-center text-xs font-mono">3</span>
                                    <span className="">{translate("Regulatory, Tax & Identity Verification")}</span>
                                </div>
                                {formData.client_type_code === "IND" ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                        <Field label={translate("National ID / Passport Number *")}>
                                            <Input required value={formData.national_identity} onChange={(e) => setFormData({ ...formData, national_identity: e.target.value })} placeholder={translate("e.g. 1199********54")} className="font-mono" />
                                            {nidDobCheck && (
                                                <p className={`text-[10px] font-semibold mt-1 leading-tight ${nidDobCheck.valid ? "text-emerald-600" : "text-rose-600 font-bold"}`}>
                                                    {nidDobCheck.message}
                                                </p>
                                            )}
                                        </Field>
                                        <Field label={translate("Legal Status / Residency *")}>
                                            <Select required value={formData.legal_status_code} onChange={(e) => setFormData({ ...formData, legal_status_code: e.target.value })}>
                                                <option value="">{translate("-- Select Status --")}</option>
                                                {LEGAL_STATUS_OPTIONS.map((l) => <option key={l.code} value={l.code}>{translate(l.label)}</option>)}
                                            </Select>
                                        </Field>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                        <Field label={translate("Primary Officer / Rep ID *")}>
                                            <Input required value={formData.national_identity} onChange={(e) => setFormData({ ...formData, national_identity: e.target.value })} placeholder={translate("e.g. 11998*********54")} className="font-mono" />
                                            {nidDobCheck && (
                                                <p className={`text-[10px] font-semibold mt-1 leading-tight ${nidDobCheck.valid ? "text-emerald-600" : "text-rose-600 font-bold"}`}>
                                                    {nidDobCheck.message}
                                                </p>
                                            )}
                                        </Field>
                                        <Field label={translate("Tax Identification No (TIN) *")}>
                                            <Input required value={formData.tax_identification_no} onChange={(e) => setFormData({ ...formData, tax_identification_no: e.target.value })} placeholder={translate("e.g. 10**********21")} className="font-mono" />
                                        </Field>
                                        <Field label={translate("Registration / Incorporation # *")}>
                                            <Input required value={formData.registration_number} onChange={(e) => setFormData({ ...formData, registration_number: e.target.value })} placeholder={translate("e.g. RDB/CO-102948")} className="font-mono" />
                                        </Field>
                                        <Field label={translate("Legal Structure / Status *")}>
                                            <Select required value={formData.legal_status_code} onChange={(e) => setFormData({ ...formData, legal_status_code: e.target.value })}>
                                                <option value="">{translate("-- Select Legal Status --")}</option>
                                                {LEGAL_STATUS_OPTIONS.map((l) => <option key={l.code} value={l.code}>{translate(l.label)}</option>)}
                                            </Select>
                                        </Field>
                                    </div>
                                )}
                            </div>

                            {/* Section 4: Socio-Economic Profile */}
                            <div className="p-5 bg-paper-2 rounded-2xl border border-rule/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-ink pb-2 border-b border-rule">
                                    <span className="w-5 h-5 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center text-xs font-mono">4</span>
                                    <span className="">{translate("Socio-Economic & Industry Classification")}</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                    <Field label={translate("Economic Sector *")}>
                                        <Select required value={formData.economic_sector_code} onChange={(e) => setFormData({ ...formData, economic_sector_code: e.target.value })}>
                                            <option value="">{translate("-- Select Sector --")}</option>
                                            {ECONOMIC_SECTOR_OPTIONS.map((sec) => <option key={sec.code} value={sec.code}>{translate(sec.label)}</option>)}
                                        </Select>
                                    </Field>
                                    <Field label={formData.client_type_code === "IND" ? translate("Occupation / Profession *") : translate("Principal Business Activity *")}>
                                        <Input required value={formData.occupation_code} onChange={(e) => setFormData({ ...formData, occupation_code: e.target.value })} placeholder={formData.client_type_code === "IND" ? translate("e.g. Software Engineer / Trader") : translate("e.g. Fintech Services")} />
                                    </Field>
                                    <Field label={translate("Income / Cash Flow Frequency *")}>
                                        <Select required value={formData.income_frequency_code} onChange={(e) => setFormData({ ...formData, income_frequency_code: e.target.value })}>
                                            <option value="">{translate("-- Select Frequency --")}</option>
                                            {INCOME_FREQUENCY_OPTIONS.map((f) => <option key={f.code} value={f.code}>{translate(f.label)}</option>)}
                                        </Select>
                                    </Field>
                                </div>
                            </div>

                            {/* Section 5: Contact Details */}
                            <div className="p-5 bg-paper-2 rounded-2xl border border-rule/90 shadow-xs space-y-4">
                                <div className="flex items-center justify-between pb-2 border-b border-rule">
                                    <div className="flex items-center gap-2 text-xs font-bold text-ink">
                                        <span className="w-5 h-5 rounded-md bg-amber-50 text-amber-700 flex items-center justify-center text-xs font-mono">5</span>
                                        <span className="">{translate("Contact Details & Mobile App Verification")}</span>
                                    </div>
                                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                                         {translate("Mobile OTP Ready")}</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <Field label={translate("Primary Phone Number (MoMo & USSD) *")}>
                                        <Input
                                            type="tel"
                                            required
                                            value={formData.phone}
                                            onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                            placeholder={translate("e.g. +250 792 549 582")}
                                            className="font-mono"
                                        />
                                        <p className="text-[10px] text-muted mt-1">{translate("Used for MTN MoMo Push prompts and USSD authorization")}</p>
                                    </Field>
                                    <Field label={translate("Email Address (Required for Mobile App OTP Verification) *")}>
                                        <Input
                                            type="email"
                                            required
                                            value={formData.email}
                                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                            placeholder={translate("e.g. client@gmail.com")}
                                        />
                                        <p className="text-[10px] text-accent font-medium mt-1">
                                             {translate("Required for mobile app One-Time Password (OTP) verification and notifications")}</p>
                                    </Field>
                                </div>
                                <div className="p-3.5 bg-paper-3/90 rounded-xl border border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                                    <div className="flex items-center gap-2.5">
                                        <div>
                                            <p className="font-semibold text-ink">{translate("Automated KYC & Account Provisioning")}</p>
                                            <p className="text-[11px] text-muted">{translate("Client is registered as Active with immediate Mobile App access and OTP email verification.")}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-shrink-0">
                                        <span className="px-2.5 py-0.5 rounded-full font-semibold bg-emerald-100 text-emerald-800 text-[10px] tracking-wide border border-emerald-200">{translate("OTP: ENABLED")}</span>
                                        <span className="px-2.5 py-0.5 rounded-full font-semibold bg-blue-100 text-blue-700 text-[10px] tracking-wide border border-blue-200">{translate("MOBILE APP READY")}</span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3 p-3 bg-indigo-50/70 border border-indigo-200/80 rounded-xl">
                                    <input
                                        type="checkbox"
                                        id="create_is_mobile_app_enabled"
                                        checked={formData.is_mobile_app_enabled !== false}
                                        onChange={(e) => setFormData({ ...formData, is_mobile_app_enabled: e.target.checked })}
                                        className="w-4 h-4 text-accent rounded border-rule-2 focus:ring-accent cursor-pointer"
                                    />
                                    <div>
                                        <label htmlFor="create_is_mobile_app_enabled" className="text-xs font-semibold text-ink cursor-pointer select-none">
                                            {translate("Grant Mobile Banking &amp; MoMo Access")}</label>
                                        <p className="text-[10px] text-muted">{translate("Enable this client to authenticate in the Android mobile app, receive OTPs, and perform MoMo transactions.")}</p>
                                    </div>
                                </div>
                            </div>

                            {/* Section 6: Biometrics & Signatures */}
                            <div className="p-5 bg-paper-2 rounded-2xl border border-rule/90 shadow-xs space-y-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-ink pb-2 border-b border-rule">
                                    <span className="w-5 h-5 rounded-md bg-teal-50 text-teal-700 flex items-center justify-center text-xs font-mono">6</span>
                                    <span className="">
                                        {formData.client_type_code === "IND" ? translate("Biometrics & Specimen Signature") : translate("Entity Logo & Authorized Signatory")}
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    {formData.client_type_code === "IND" ? (
                                        <>
                                            {/* Individual Photo */}
                                            <Field label={translate("Passport Photograph / Portrait *")}>
                                                {formData.photo_url ? (
                                                    <div className="flex items-center gap-3 p-3 bg-paper-3/80 rounded-xl border border-rule">
                                                        <img src={formData.photo_url} alt={translate("Passport Preview")} className="w-14 h-14 rounded-full object-cover border border-indigo-300 shadow-sm" />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-bold text-ink truncate">{translate("Passport Photo Loaded")}</p>
                                                            <p className="text-[11px] text-emerald-600 font-medium"> {translate("Ready for KYC")}</p>
                                                        </div>
                                                        <button type="button" className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition" onClick={() => setFormData({ ...formData, photo_url: "" })}>{translate("Remove")}</button>
                                                    </div>
                                                ) : (
                                                    <div className="border-2 border-dashed border-rule-2 hover:border-indigo-400 bg-paper-3 hover:bg-paper-3 rounded-xl p-4 text-center transition">
                                                        <label className="cursor-pointer flex flex-col items-center">
                                                            <span className="text-xs font-semibold text-accent mt-1">{translate("Upload Passport Photo *")}</span>
                                                            <span className="text-[10px] text-muted font-medium">{translate("Mandatory for KYC • PNG, JPG up to 5MB")}</span>
                                                            <input type="file" accept="image/*" className="hidden" onChange={(e) => handleFileUpload("photo_url", e)} />
                                                        </label>
                                                    </div>
                                                )}
                                            </Field>
                                            {/* Individual Specimen Signature */}
                                            <Field label={translate("Specimen Signature *")}>
                                                {formData.signature_url ? (
                                                    <div className="flex items-center gap-3 p-3 bg-paper-3/80 rounded-xl border border-rule">
                                                        <img src={formData.signature_url} alt={translate("Signature Preview")} className="w-20 h-10 object-contain bg-paper-2 rounded border border-rule p-1" />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-bold text-ink truncate">{translate("Signature Loaded")}</p>
                                                            <p className="text-[11px] text-emerald-600 font-medium"> {translate("Specimen Captured")}</p>
                                                        </div>
                                                        <button type="button" className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition" onClick={() => setFormData({ ...formData, signature_url: "" })}>{translate("Remove")}</button>
                                                    </div>
                                                ) : (
                                                    <div className="border-2 border-dashed border-rule-2 hover:border-indigo-400 bg-paper-3 hover:bg-paper-3 rounded-xl p-4 text-center transition">
                                                        <label className="cursor-pointer flex flex-col items-center">
                                                            <span className="text-xs font-semibold text-accent mt-1">{translate("Upload Specimen Signature *")}</span>
                                                            <span className="text-[10px] text-muted font-medium">{translate("Mandatory specimen image")}</span>
                                                            <input type="file" accept="image/*" className="hidden" onChange={(e) => handleFileUpload("signature_url", e)} />
                                                        </label>
                                                    </div>
                                                )}
                                            </Field>
                                        </>
                                    ) : (
                                        <>
                                            {/* Corporate Logo */}
                                            <Field label={translate("Company / Entity Official Logo *")}>
                                                {formData.logo_url ? (
                                                    <div className="flex items-center gap-3 p-3 bg-paper-3/80 rounded-xl border border-rule">
                                                        <img src={formData.logo_url} alt={translate("Logo Preview")} className="w-14 h-14 object-contain bg-transparent flex-shrink-0" />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-bold text-ink truncate">{translate("Logo Loaded")}</p>
                                                            <p className="text-[11px] text-emerald-600 font-medium"> {translate("Official Mark")}</p>
                                                        </div>
                                                        <button type="button" className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition" onClick={() => setFormData({ ...formData, logo_url: "" })}>{translate("Remove")}</button>
                                                    </div>
                                                ) : (
                                                    <div className="border-2 border-dashed border-rule-2 hover:border-indigo-400 bg-paper-3 hover:bg-paper-3 rounded-xl p-4 text-center transition">
                                                        <label className="cursor-pointer flex flex-col items-center">
                                                            <span className="text-xs font-semibold text-accent mt-1">{translate("Upload Company Logo *")}</span>
                                                            <span className="text-[10px] text-muted font-medium">{translate("Mandatory • PNG, JPG up to 5MB")}</span>
                                                            <input type="file" accept="image/*" className="hidden" onChange={(e) => handleFileUpload("logo_url", e)} />
                                                        </label>
                                                    </div>
                                                )}
                                            </Field>
                                            {/* Authorized Signatory Signature */}
                                            <Field label={translate("Authorized Signatory Signature *")}>
                                                {formData.signature_url ? (
                                                    <div className="flex items-center gap-3 p-3 bg-paper-3/80 rounded-xl border border-rule">
                                                        <img src={formData.signature_url} alt={translate("Signature Preview")} className="w-20 h-10 object-contain bg-paper-2 rounded border border-rule p-1" />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-bold text-ink truncate">{translate("Signatory Signature")}</p>
                                                            <p className="text-[11px] text-emerald-600 font-medium"> {translate("Specimen Captured")}</p>
                                                        </div>
                                                        <button type="button" className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition" onClick={() => setFormData({ ...formData, signature_url: "" })}>{translate("Remove")}</button>
                                                    </div>
                                                ) : (
                                                    <div className="border-2 border-dashed border-rule-2 hover:border-indigo-400 bg-paper-3 hover:bg-paper-3 rounded-xl p-4 text-center transition">
                                                        <label className="cursor-pointer flex flex-col items-center">
                                                            <span className="text-xs font-semibold text-accent mt-1">{translate("Upload Signatory Signature *")}</span>
                                                            <span className="text-[10px] text-muted font-medium">{translate("Mandatory legal representative specimen")}</span>
                                                            <input type="file" accept="image/*" className="hidden" onChange={(e) => handleFileUpload("signature_url", e)} />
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
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-rule sticky bottom-0 bg-paper-2/95 backdrop-blur-xs py-3 -mx-1 px-2 z-10">
                        <div className="text-[11px] text-muted flex items-center gap-1.5 font-medium">
                            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
                            <span>{translate("All fields marked with an asterisk (*) are mandatory for regulatory compliance.")}</span>
                        </div>
                        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                            <button
                                type="button"
                                onClick={() => { setOpenModal(false); resetForm(); }}
                                className="px-4 py-2 text-xs font-bold text-ink-2 hover:text-ink bg-paper-3 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                            >
                                {translate("Cancel")}</button>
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
                                className="px-5 py-2 text-xs font-bold text-white bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed rounded-xl shadow-md shadow-indigo-600/20 transition flex items-center gap-2 cursor-pointer"
                            >
                                {createMut.isPending ? (
                                    <>
                                        <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                        <span>{translate("Registering Client…")}</span>
                                    </>
                                ) : (
                                    <>
                                        <span>{translate("Create & Onboard Client")}</span>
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