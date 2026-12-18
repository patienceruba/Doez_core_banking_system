import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { LoanAPI } from "../../api/loans";
import type { LoanCollateral, Loan, CollateralTypeSetting } from "../../api/loans";
import { ClientAPI } from "../../api/clients";
import { Button, Card, Field, Input, Modal, Select, Spinner, Badge } from "../../components/ui";
import { COLLATERAL_TYPE_OPTIONS, getCollateralTypeLabel } from "../../constants/cbsLookups";
import { formatErrorMessage } from "../../api/client";
import { downloadBrandedCSV } from "../../utils/csvExport";

interface CollateralRegistryTabProps {
    institutionId: string;
    loans: Loan[];
    isAdmin?: boolean;
}

export const CollateralRegistryTab: React.FC<CollateralRegistryTabProps> = ({
    institutionId,
    loans,
}) => {
    const qc = useQueryClient();
    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState("ALL");
    const [typeFilter, setTypeFilter] = useState("ALL");

    // Modal states
    const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
    const [revaluingItem, setRevaluingItem] = useState<LoanCollateral | null>(null);
    const [releasingItem, setReleasingItem] = useState<LoanCollateral | null>(null);
    const [viewingItem, setViewingItem] = useState<LoanCollateral | null>(null);

    const { data: fetchedLoans = [] } = useQuery<Loan[]>({
        queryKey: ["collateral-loans-fallback", institutionId],
        queryFn: () => LoanAPI.listLoans(institutionId && institutionId !== "ALL" ? { institution_id: institutionId } : undefined),
        enabled: loans.length === 0,
    });
    const [actionMessage, setActionMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

    // Queries
    const { data: collaterals = [], isLoading, error, refetch } = useQuery({
        queryKey: ["collaterals", institutionId],
        queryFn: () => LoanAPI.listCollaterals({ institution_id: institutionId }),
        enabled: !!institutionId,
    });

    const { data: collateralSettings = [] } = useQuery({
        queryKey: ["collateral-settings", institutionId],
        queryFn: () => LoanAPI.getCollateralSettings(institutionId),
        enabled: !!institutionId,
    });

    const { data: clientsData } = useQuery({
        queryKey: ["clients", institutionId],
        queryFn: () => ClientAPI.list({ institution_id: institutionId, limit: 200 }),
        enabled: !!institutionId,
    });
    const clients = Array.isArray(clientsData) ? clientsData : (clientsData as any)?.items || [];

    // Map of settings by code for auto-haircut
    const settingsMap = useMemo(() => {
        const m = new Map<string, CollateralTypeSetting>();
        collateralSettings.forEach((s) => m.set(s.collateral_type_code, s));
        return m;
    }, [collateralSettings]);

    // Registration Form State
    const [regForm, setRegForm] = useState({
        client_id: "",
        loan_id: "",
        collateral_type_code: "IMA2",
        description: "",
        owner_name: "",
        owner_national_id: "",
        title_deed_or_serial_number: "",
        location_address: "",
        currency_code: "RWF",
        market_value: 0,
        haircut_percentage: 25,
        valuer_name: "",
        valuer_license_number: "",
        valuation_expiry_date: "",
        is_insured: false,
        insurance_company: "",
        insurance_policy_number: "",
        insured_amount: 0,
        insurance_expiry_date: "",
        lien_registered: true,
        lien_reference_number: "",
        lien_registration_date: new Date().toISOString().split("T")[0],
        notes: "",
    });

    const availableLoans = useMemo(() => {
        const source = loans.length > 0 ? loans : fetchedLoans;
        if (!regForm.client_id) return source;
        const clientMatches = source.filter((l) => String(l.client_id || "") === String(regForm.client_id));
        return clientMatches.length > 0 ? clientMatches : source;
    }, [loans, fetchedLoans, regForm.client_id]);

    // Revaluation Form State
    const [revalForm, setRevalForm] = useState({
        valuation_date: new Date().toISOString().split("T")[0],
        market_value: 0,
        haircut_percentage: 20,
        valuer_name: "",
        valuer_license_number: "",
        valuation_report_ref: "",
        valuation_expiry_date: "",
        notes: "",
    });

    // Release Form State
    const [releaseReason, setReleaseReason] = useState("");

    // Mutations
    const createMutation = useMutation({
        mutationFn: (payload: any) => LoanAPI.createCollateral({ ...payload, institution_id: institutionId }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["collaterals", institutionId] });
            qc.invalidateQueries({ queryKey: ["ifrs9-report", institutionId] });
            setIsRegisterModalOpen(false);
            setActionMessage({ type: "success", text: "Collateral asset registered successfully!" });
            setTimeout(() => setActionMessage(null), 4000);
        },
        onError: (err) => {
            setActionMessage({ type: "error", text: formatErrorMessage(err) });
        },
    });

    const revalueMutation = useMutation({
        mutationFn: ({ id, payload }: { id: string; payload: any }) => LoanAPI.revalueCollateral(id, payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["collaterals", institutionId] });
            qc.invalidateQueries({ queryKey: ["ifrs9-report", institutionId] });
            setRevaluingItem(null);
            setActionMessage({ type: "success", text: "Collateral revalued and FSV updated successfully!" });
            setTimeout(() => setActionMessage(null), 4000);
        },
        onError: (err) => {
            setActionMessage({ type: "error", text: formatErrorMessage(err) });
        },
    });

    const releaseMutation = useMutation({
        mutationFn: ({ id, reason }: { id: string; reason: string }) =>
            LoanAPI.releaseCollateral(id, { release_reason: reason }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["collaterals", institutionId] });
            qc.invalidateQueries({ queryKey: ["ifrs9-report", institutionId] });
            setReleasingItem(null);
            setActionMessage({ type: "success", text: "Collateral released successfully!" });
            setTimeout(() => setActionMessage(null), 4000);
        },
        onError: (err) => {
            setActionMessage({ type: "error", text: formatErrorMessage(err) });
        },
    });

    // Handlers
    const handleOpenRegister = () => {
        const defaultType = "IMA2";
        const matched = settingsMap.get(defaultType);
        setRegForm({
            client_id: clients[0]?.id || "",
            loan_id: "",
            collateral_type_code: defaultType,
            description: "",
            owner_name: clients[0] ? `${clients[0].first_name} ${clients[0].last_name}` : "",
            owner_national_id: clients[0]?.national_id || "",
            title_deed_or_serial_number: "",
            location_address: "",
            currency_code: "RWF",
            market_value: 0,
            haircut_percentage: matched ? Number(matched.haircut_percentage) : 25,
            valuer_name: "",
            valuer_license_number: "",
            valuation_expiry_date: "",
            is_insured: matched ? matched.is_insurance_mandatory : false,
            insurance_company: "",
            insurance_policy_number: "",
            insured_amount: 0,
            insurance_expiry_date: "",
            lien_registered: matched ? matched.is_lien_mandatory : true,
            lien_reference_number: "",
            lien_registration_date: new Date().toISOString().split("T")[0],
            notes: "",
        });
        setIsRegisterModalOpen(true);
    };

    const handleTypeChange = (code: string) => {
        const matched = settingsMap.get(code);
        setRegForm((prev) => ({
            ...prev,
            collateral_type_code: code,
            haircut_percentage: matched ? Number(matched.haircut_percentage) : prev.haircut_percentage,
            is_insured: matched ? matched.is_insurance_mandatory : prev.is_insured,
            lien_registered: matched ? matched.is_lien_mandatory : prev.lien_registered,
        }));
    };

    const handleClientChange = (cId: string) => {
        const selected = clients.find((c: any) => c.id === cId);
        setRegForm((prev) => ({
            ...prev,
            client_id: cId,
            loan_id: "",
            owner_name: selected ? `${selected.first_name} ${selected.last_name}` : prev.owner_name,
            owner_national_id: selected?.national_id || prev.owner_national_id,
        }));
    };

    const handleOpenRevalue = (item: LoanCollateral) => {
        setRevaluingItem(item);
        setRevalForm({
            valuation_date: new Date().toISOString().split("T")[0],
            market_value: Number(item.market_value),
            haircut_percentage: Number(item.haircut_percentage),
            valuer_name: item.valuer_name || "",
            valuer_license_number: item.valuer_license_number || "",
            valuation_report_ref: "",
            valuation_expiry_date: item.valuation_expiry_date ? item.valuation_expiry_date.split("T")[0] : "",
            notes: "",
        });
    };

    const handleOpenRelease = (item: LoanCollateral) => {
        setReleasingItem(item);
        setReleaseReason("Loan obligation fully settled. Pledged security discharged.");
    };

    // Filter collaterals
    const filteredCollaterals = useMemo(() => {
        return collaterals.filter((c) => {
            const matchesSearch =
                !searchTerm ||
                c.collateral_code.toLowerCase().includes(searchTerm.toLowerCase()) ||
                (c.owner_name && c.owner_name.toLowerCase().includes(searchTerm.toLowerCase())) ||
                (c.title_deed_or_serial_number &&
                    c.title_deed_or_serial_number.toLowerCase().includes(searchTerm.toLowerCase())) ||
                (c.loan?.account_number && c.loan.account_number.toLowerCase().includes(searchTerm.toLowerCase()));

            const matchesStatus = statusFilter === "ALL" || c.status_code === statusFilter;
            const matchesType = typeFilter === "ALL" || c.collateral_type_code === typeFilter;

            return matchesSearch && matchesStatus && matchesType;
        });
    }, [collaterals, searchTerm, statusFilter, typeFilter]);

    // KPI Aggregations
    const kpis = useMemo(() => {
        let totalGross = 0;
        let totalFSV = 0;
        let activeCount = 0;
        let releasedCount = 0;

        collaterals.forEach((c) => {
            if (c.status_code === "PLEDGED") {
                activeCount++;
                totalGross += Number(c.market_value || 0);
                totalFSV += Number(c.forced_sale_value || c.net_appraised_value || 0);
            } else if (c.status_code === "RELEASED") {
                releasedCount++;
            }
        });

        return {
            totalCount: collaterals.length,
            activeCount,
            releasedCount,
            totalGross,
            totalFSV,
        };
    }, [collaterals]);

    const formatMoney = (val: number | string, cur = "RWF") => {
        const n = typeof val === "string" ? parseFloat(val) : val;
        return `${(n || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ${cur}`;
    };

    const exportToCSV = () => {
        const headers = [
            "Collateral Code",
            "Asset Type",
            "Owner Name",
            "Owner National ID",
            "Title Deed / Serial #",
            "Linked Loan",
            "Currency",
            "Market Value",
            "Haircut %",
            "Forced Sale Value",
            "Lien Registered",
            "Lien Ref",
            "Insured",
            "Insurance Expiry",
            "Status",
        ];
        const rows = filteredCollaterals.map((c) => [
            c.collateral_code,
            getCollateralTypeLabel(c.collateral_type_code),
            c.owner_name || "N/A",
            c.owner_national_id || "N/A",
            c.title_deed_or_serial_number || "N/A",
            c.loan?.account_number || "Unlinked",
            c.currency_code,
            Number(c.market_value),
            Number(c.haircut_percentage),
            Number(c.forced_sale_value || c.net_appraised_value),
            c.lien_registered ? "YES" : "NO",
            c.lien_reference_number || "N/A",
            c.is_insured ? "YES" : "NO",
            c.insurance_expiry_date || "N/A",
            c.status_code,
        ]);
        downloadBrandedCSV({
            filename: `Collateral_Registry_${new Date().toISOString().split("T")[0]}`,
            headers,
            rows,
            meta: {
                reportTitle: "Institutional Pledged Collateral Registry",
                reportCode: "COLLATERAL_REGISTRY",
            },
        });
    };

    return (
        <div className="space-y-6">
            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Card className="p-4 border-slate-200 bg-white">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Collaterals</p>
                    <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.totalCount}</p>
                    <p className="text-xs text-emerald-600 mt-1 font-medium">{kpis.activeCount} Pledged Active</p>
                </Card>

                <Card className="p-4 border-slate-200 bg-white">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Gross Appraised Value</p>
                    <p className="text-xl font-extrabold text-slate-900 mt-1">{formatMoney(kpis.totalGross)}</p>
                    <p className="text-xs text-slate-500 mt-1">Full market appraisal total</p>
                </Card>

                <Card className="p-4 border-slate-200 bg-white">
                    <p className="text-xs font-semibold text-indigo-700 uppercase tracking-wider">Net FSV (Haircut Adj.)</p>
                    <p className="text-xl font-extrabold text-indigo-900 mt-1">{formatMoney(kpis.totalFSV)}</p>
                    <p className="text-xs text-indigo-600 mt-1 font-medium">Eligible security for IFRS 9</p>
                </Card>

                <Card className="p-4 border-slate-200 bg-white">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Average Haircut Rate</p>
                    <p className="text-2xl font-extrabold text-amber-700 mt-1">
                        {kpis.totalGross > 0
                            ? (((kpis.totalGross - kpis.totalFSV) / kpis.totalGross) * 100).toFixed(1)
                            : "0.0"}
                        %
                    </p>
                    <p className="text-xs text-slate-500 mt-1">{kpis.releasedCount} securities discharged</p>
                </Card>
            </div>

            {actionMessage && (
                <div
                    className={`p-4 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                        actionMessage.type === "success"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-rose-50 text-rose-800 border-rose-200"
                    }`}
                >
                    <span>{actionMessage.type === "success" ? "✓" : "⚠️"}</span>
                    <span>{actionMessage.text}</span>
                </div>
            )}

            {/* Filter and Action Bar */}
            <div className="flex flex-col md:flex-row items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
                <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                    <Input
                        placeholder="Search code, owner, title deed, loan #..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full md:w-72 text-xs py-1.5"
                    />
                    <Select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="text-xs py-1.5 font-medium"
                    >
                        <option value="ALL">All Statuses ({collaterals.length})</option>
                        <option value="PLEDGED">Pledged ({kpis.activeCount})</option>
                        <option value="RELEASED">Released ({kpis.releasedCount})</option>
                        <option value="LIQUIDATED">Liquidated</option>
                    </Select>
                    <Select
                        value={typeFilter}
                        onChange={(e) => setTypeFilter(e.target.value)}
                        className="text-xs py-1.5"
                    >
                        <option value="ALL">All Collateral Types</option>
                        {COLLATERAL_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                                {opt.label}
                            </option>
                        ))}
                    </Select>
                </div>

                <div className="flex items-center gap-2 shrink-0 w-full md:w-auto justify-end">
                    <Button variant="secondary" onClick={exportToCSV} className="text-xs py-1.5">
                        📥 Export CSV
                    </Button>
                    <Button onClick={handleOpenRegister} className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs py-1.5 font-semibold">
                        + Register Collateral
                    </Button>
                </div>
            </div>

            {/* Collateral Table */}
            <Card className="overflow-hidden border border-slate-200 shadow-sm rounded-xl">
                {isLoading ? (
                    <div className="p-12 text-center">
                        <Spinner label="Loading collateral register..." />
                    </div>
                ) : error ? (
                    <div className="p-8 text-center text-rose-600">
                        <p className="text-sm font-semibold">Failed to load collaterals</p>
                        <p className="text-xs text-slate-500 mt-1">{formatErrorMessage(error)}</p>
                        <Button variant="secondary" onClick={() => refetch()} className="mt-3 text-xs">
                            Retry
                        </Button>
                    </div>
                ) : filteredCollaterals.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                        <div className="text-3xl text-slate-400">🛡️</div>
                        <p className="text-sm font-bold text-slate-700">No Collaterals Found</p>
                        <p className="text-xs text-slate-500">
                            {searchTerm || statusFilter !== "ALL"
                                ? "No collaterals match your search criteria."
                                : "No collaterals have been registered for this institution yet."}
                        </p>
                        <Button onClick={handleOpenRegister} className="bg-emerald-600 text-white text-xs">
                            Register First Collateral
                        </Button>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider">
                                    <th className="p-3.5">Collateral Code</th>
                                    <th className="p-3.5">Asset Type</th>
                                    <th className="p-3.5">Owner / Borrower</th>
                                    <th className="p-3.5">Linked Loan</th>
                                    <th className="p-3.5 text-right">Market Value</th>
                                    <th className="p-3.5 text-center">Haircut</th>
                                    <th className="p-3.5 text-right">Forced Sale Value</th>
                                    <th className="p-3.5 text-center">Lien / Ins.</th>
                                    <th className="p-3.5 text-center">Status</th>
                                    <th className="p-3.5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredCollaterals.map((item) => (
                                    <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                                        <td className="p-3.5 font-mono font-bold text-indigo-700">
                                            {item.collateral_code}
                                            {item.title_deed_or_serial_number && (
                                                <div className="text-[10px] font-sans font-normal text-slate-500">
                                                    Doc: {item.title_deed_or_serial_number}
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-3.5">
                                            <p className="font-semibold text-slate-900">
                                                {getCollateralTypeLabel(item.collateral_type_code)}
                                            </p>
                                            <p className="text-[11px] text-slate-500 line-clamp-1">
                                                {item.description || item.location_address || "No description"}
                                            </p>
                                        </td>
                                        <td className="p-3.5">
                                            <p className="font-medium text-slate-800">
                                                {item.owner_name || (item.client ? `${item.client.first_name} ${item.client.last_name}` : "N/A")}
                                            </p>
                                            {item.owner_national_id && (
                                                <p className="text-[10px] text-slate-500">ID: {item.owner_national_id}</p>
                                            )}
                                        </td>
                                        <td className="p-3.5">
                                            {item.loan ? (
                                                <div>
                                                    <span className="font-mono font-semibold text-emerald-800">
                                                        {item.loan.account_number}
                                                    </span>
                                                    <p className="text-[10px] text-slate-500">
                                                        Bal: {formatMoney(item.loan.outstanding_principal || 0)}
                                                    </p>
                                                </div>
                                            ) : (
                                                <span className="text-slate-400 italic">Unlinked</span>
                                            )}
                                        </td>
                                        <td className="p-3.5 text-right font-medium text-slate-800">
                                            {formatMoney(item.market_value, item.currency_code)}
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                                {Number(item.haircut_percentage).toFixed(1)}%
                                            </span>
                                        </td>
                                        <td className="p-3.5 text-right font-bold text-indigo-900">
                                            {formatMoney(
                                                item.forced_sale_value || item.net_appraised_value,
                                                item.currency_code
                                            )}
                                        </td>
                                        <td className="p-3.5 text-center space-x-1">
                                            {item.lien_registered ? (
                                                <span title="Lien Registered" className="px-1.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded font-semibold text-[10px]">
                                                    LIEN ✓
                                                </span>
                                            ) : (
                                                <span title="No Lien" className="px-1.5 py-0.5 bg-slate-100 text-slate-400 rounded text-[10px]">
                                                    LIEN ✗
                                                </span>
                                            )}
                                            {item.is_insured ? (
                                                <span title="Insured" className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded font-semibold text-[10px]">
                                                    INS ✓
                                                </span>
                                            ) : (
                                                <span title="Not Insured" className="px-1.5 py-0.5 bg-slate-100 text-slate-400 rounded text-[10px]">
                                                    INS ✗
                                                </span>
                                            )}
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <Badge
                                                color={
                                                    item.status_code === "PLEDGED"
                                                        ? "green"
                                                        : item.status_code === "RELEASED"
                                                        ? "gray"
                                                        : "amber"
                                                }
                                            >
                                                {item.status_code}
                                            </Badge>
                                        </td>
                                        <td className="p-3.5 text-right">
                                            <div className="flex items-center justify-end gap-1.5">
                                                <Button
                                                    variant="secondary"
                                                    size="sm"
                                                    onClick={() => setViewingItem(item)}
                                                    className="text-[11px] py-1 px-2"
                                                >
                                                    View
                                                </Button>
                                                {item.status_code === "PLEDGED" && (
                                                    <>
                                                        <Button
                                                            variant="secondary"
                                                            size="sm"
                                                            onClick={() => handleOpenRevalue(item)}
                                                            className="text-[11px] py-1 px-2 text-indigo-700 hover:text-indigo-900 border-indigo-200"
                                                        >
                                                            Revalue
                                                        </Button>
                                                        <Button
                                                            variant="secondary"
                                                            size="sm"
                                                            onClick={() => handleOpenRelease(item)}
                                                            className="text-[11px] py-1 px-2 text-rose-700 hover:text-rose-900 border-rose-200"
                                                        >
                                                            Release
                                                        </Button>
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* REGISTER COLLATERAL MODAL */}
            {isRegisterModalOpen && (
                <Modal
                    isOpen={isRegisterModalOpen}
                    onClose={() => setIsRegisterModalOpen(false)}
                    title="Register New Pledged Collateral"
                >
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            createMutation.mutate({
                                ...regForm,
                                market_value: Number(regForm.market_value),
                                haircut_percentage: Number(regForm.haircut_percentage),
                                insured_amount: Number(regForm.insured_amount || 0),
                                loan_id: regForm.loan_id || null,
                                client_id: regForm.client_id || null,
                                valuation_expiry_date: regForm.valuation_expiry_date || null,
                                insurance_expiry_date: regForm.insurance_expiry_date || null,
                                lien_registration_date: regForm.lien_registration_date || null,
                            });
                        }}
                        className="space-y-4 text-xs max-h-[80vh] overflow-y-auto pr-1"
                    >
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <Field label="Client / Borrower">
                                <Select
                                    value={regForm.client_id}
                                    onChange={(e) => handleClientChange(e.target.value)}
                                    required
                                >
                                    <option value="">Select Borrower Client</option>
                                    {clients.map((c: any) => (
                                        <option key={c.id} value={c.id}>
                                            {c.first_name} {c.last_name} ({c.client_number || c.national_id})
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Link to Existing Active Loan *">
                                <Select
                                    value={regForm.loan_id}
                                    onChange={(e) => {
                                        const selectedLoanId = e.target.value;
                                        const matchedLoan = availableLoans.find((l) => l.id === selectedLoanId);
                                        setRegForm((prev) => ({
                                            ...prev,
                                            loan_id: selectedLoanId,
                                            client_id: prev.client_id || (matchedLoan?.client_id ? String(matchedLoan.client_id) : ""),
                                        }));
                                    }}
                                    required
                                >
                                    <option value="">-- Select Active Loan (Required) --</option>
                                    {availableLoans.map((l) => (
                                        <option key={l.id} value={l.id}>
                                            {l.loan_number} — Bal: {formatMoney(l.outstanding_principal)} ({l.status_code})
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Collateral Asset Type">
                                <Select
                                    value={regForm.collateral_type_code}
                                    onChange={(e) => handleTypeChange(e.target.value)}
                                    required
                                >
                                    {COLLATERAL_TYPE_OPTIONS.map((opt) => (
                                        <option key={opt.code} value={opt.code}>
                                            {opt.label} ({opt.code})
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Title Deed / Serial / Registration Number">
                                <Input
                                    value={regForm.title_deed_or_serial_number}
                                    onChange={(e) => setRegForm({ ...regForm, title_deed_or_serial_number: e.target.value })}
                                    placeholder="e.g. UPI 1/03/04/05/1234 or REG-8921-A"
                                    required
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <Field label="Owner Name (as on legal deed)">
                                <Input
                                    value={regForm.owner_name}
                                    onChange={(e) => setRegForm({ ...regForm, owner_name: e.target.value })}
                                    required
                                />
                            </Field>

                            <Field label="Owner National ID / Passport">
                                <Input
                                    value={regForm.owner_national_id}
                                    onChange={(e) => setRegForm({ ...regForm, owner_national_id: e.target.value })}
                                />
                            </Field>
                        </div>

                        <Field label="Physical Location / Address">
                            <Input
                                value={regForm.location_address}
                                onChange={(e) => setRegForm({ ...regForm, location_address: e.target.value })}
                                placeholder="Plot 12, Gasabo, Kigali or Garage Compound"
                            />
                        </Field>

                        {/* Valuation section */}
                        <div className="p-3.5 bg-indigo-50/50 border border-indigo-100 rounded-xl space-y-3">
                            <h4 className="font-bold text-indigo-900 text-xs flex items-center gap-1.5">
                                <span>⚖️</span> Valuation & Haircut Appraisal
                            </h4>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                <Field label="Market Value (RWF)">
                                    <Input
                                        type="number"
                                        min="0"
                                        step="1"
                                        value={regForm.market_value}
                                        onChange={(e) => setRegForm({ ...regForm, market_value: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                </Field>

                                <Field label="Haircut Percentage (%)">
                                    <Input
                                        type="number"
                                        min="0"
                                        max="100"
                                        step="0.5"
                                        value={regForm.haircut_percentage}
                                        onChange={(e) => setRegForm({ ...regForm, haircut_percentage: parseFloat(e.target.value) || 0 })}
                                        required
                                    />
                                </Field>

                                <Field label="Computed Forced Sale Value (FSV)">
                                    <div className="p-2 bg-white border border-indigo-200 rounded-md font-bold text-indigo-950 text-right">
                                        {formatMoney(regForm.market_value * (1 - regForm.haircut_percentage / 100))}
                                    </div>
                                </Field>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                <Field label="Certified Valuer Name">
                                    <Input
                                        value={regForm.valuer_name}
                                        onChange={(e) => setRegForm({ ...regForm, valuer_name: e.target.value })}
                                        placeholder="Certified Property Appraisers Ltd"
                                    />
                                </Field>

                                <Field label="Valuer License / Reg #">
                                    <Input
                                        value={regForm.valuer_license_number}
                                        onChange={(e) => setRegForm({ ...regForm, valuer_license_number: e.target.value })}
                                        placeholder="IRPV/2026/092"
                                    />
                                </Field>

                                <Field label="Valuation Expiry Date">
                                    <Input
                                        type="date"
                                        value={regForm.valuation_expiry_date}
                                        onChange={(e) => setRegForm({ ...regForm, valuation_expiry_date: e.target.value })}
                                    />
                                </Field>
                            </div>
                        </div>

                        {/* Lien & Insurance Section */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Lien Box */}
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={regForm.lien_registered}
                                        onChange={(e) => setRegForm({ ...regForm, lien_registered: e.target.checked })}
                                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                    />
                                    <span className="font-bold text-slate-800">Mortgage / Lien Registered</span>
                                </label>
                                {regForm.lien_registered && (
                                    <>
                                        <Field label="Lien Certificate / Filing Ref #">
                                            <Input
                                                value={regForm.lien_reference_number}
                                                onChange={(e) => setRegForm({ ...regForm, lien_reference_number: e.target.value })}
                                                placeholder="e.g. RDB-MORT-2026-881"
                                            />
                                        </Field>
                                        <Field label="Registration Date">
                                            <Input
                                                type="date"
                                                value={regForm.lien_registration_date}
                                                onChange={(e) => setRegForm({ ...regForm, lien_registration_date: e.target.value })}
                                            />
                                        </Field>
                                    </>
                                )}
                            </div>

                            {/* Insurance Box */}
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={regForm.is_insured}
                                        onChange={(e) => setRegForm({ ...regForm, is_insured: e.target.checked })}
                                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                    />
                                    <span className="font-bold text-slate-800">Insurance Policy Assigned</span>
                                </label>
                                {regForm.is_insured && (
                                    <>
                                        <div className="grid grid-cols-2 gap-2">
                                            <Field label="Insurance Company">
                                                <Input
                                                    value={regForm.insurance_company}
                                                    onChange={(e) => setRegForm({ ...regForm, insurance_company: e.target.value })}
                                                    placeholder="Sonarwa, Sanlam, etc."
                                                />
                                            </Field>
                                            <Field label="Policy Number">
                                                <Input
                                                    value={regForm.insurance_policy_number}
                                                    onChange={(e) => setRegForm({ ...regForm, insurance_policy_number: e.target.value })}
                                                    placeholder="POL-2026-091"
                                                />
                                            </Field>
                                        </div>
                                        <Field label="Insurance Expiry Date">
                                            <Input
                                                type="date"
                                                value={regForm.insurance_expiry_date}
                                                onChange={(e) => setRegForm({ ...regForm, insurance_expiry_date: e.target.value })}
                                            />
                                        </Field>
                                    </>
                                )}
                            </div>
                        </div>

                        <Field label="Operational Notes">
                            <Input
                                value={regForm.notes}
                                onChange={(e) => setRegForm({ ...regForm, notes: e.target.value })}
                                placeholder="Additional details, custody safe box location, etc."
                            />
                        </Field>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                            <Button variant="secondary" type="button" onClick={() => setIsRegisterModalOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={createMutation.isPending} className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">
                                {createMutation.isPending ? "Pledging..." : "Pledge Collateral"}
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* REVALUATION MODAL */}
            {revaluingItem && (
                <Modal
                    isOpen={!!revaluingItem}
                    onClose={() => setRevaluingItem(null)}
                    title={`Appraisal Revaluation: ${revaluingItem.collateral_code}`}
                >
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            revalueMutation.mutate({
                                id: revaluingItem.id,
                                payload: {
                                    valuation_date: revalForm.valuation_date,
                                    market_value: Number(revalForm.market_value),
                                    haircut_percentage: Number(revalForm.haircut_percentage),
                                    valuer_name: revalForm.valuer_name,
                                    valuer_license_number: revalForm.valuer_license_number,
                                    valuation_report_ref: revalForm.valuation_report_ref,
                                    valuation_expiry_date: revalForm.valuation_expiry_date || null,
                                    notes: revalForm.notes,
                                },
                            });
                        }}
                        className="space-y-4 text-xs"
                    >
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                            <p className="font-bold text-slate-800">
                                {getCollateralTypeLabel(revaluingItem.collateral_type_code)} ({revaluingItem.title_deed_or_serial_number || "No Doc Ref"})
                            </p>
                            <p className="text-slate-600">
                                Current Market Value: <span className="font-semibold">{formatMoney(revaluingItem.market_value)}</span> | Current FSV:{" "}
                                <span className="font-semibold text-indigo-700">{formatMoney(revaluingItem.forced_sale_value || revaluingItem.net_appraised_value)}</span>
                            </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <Field label="Valuation Date">
                                <Input
                                    type="date"
                                    value={revalForm.valuation_date}
                                    onChange={(e) => setRevalForm({ ...revalForm, valuation_date: e.target.value })}
                                    required
                                />
                            </Field>

                            <Field label="New Appraised Market Value">
                                <Input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={revalForm.market_value}
                                    onChange={(e) => setRevalForm({ ...revalForm, market_value: parseFloat(e.target.value) || 0 })}
                                    required
                                />
                            </Field>

                            <Field label="Haircut Percentage (%)">
                                <Input
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="0.5"
                                    value={revalForm.haircut_percentage}
                                    onChange={(e) => setRevalForm({ ...revalForm, haircut_percentage: parseFloat(e.target.value) || 0 })}
                                    required
                                />
                            </Field>
                        </div>

                        <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg flex items-center justify-between">
                            <span className="font-semibold text-indigo-900">New Forced Sale Value (FSV):</span>
                            <span className="text-sm font-extrabold text-indigo-950">
                                {formatMoney(revalForm.market_value * (1 - revalForm.haircut_percentage / 100))}
                            </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <Field label="Appraiser / Valuer Name">
                                <Input
                                    value={revalForm.valuer_name}
                                    onChange={(e) => setRevalForm({ ...revalForm, valuer_name: e.target.value })}
                                />
                            </Field>
                            <Field label="Report Reference #">
                                <Input
                                    value={revalForm.valuation_report_ref}
                                    onChange={(e) => setRevalForm({ ...revalForm, valuation_report_ref: e.target.value })}
                                    placeholder="VAL-2026-X8"
                                />
                            </Field>
                        </div>

                        <Field label="New Valuation Expiry Date">
                            <Input
                                type="date"
                                value={revalForm.valuation_expiry_date}
                                onChange={(e) => setRevalForm({ ...revalForm, valuation_expiry_date: e.target.value })}
                            />
                        </Field>

                        <Field label="Appraisal Justification Notes">
                            <Input
                                value={revalForm.notes}
                                onChange={(e) => setRevalForm({ ...revalForm, notes: e.target.value })}
                                placeholder="Market appreciation, property renovation, etc."
                            />
                        </Field>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                            <Button variant="secondary" type="button" onClick={() => setRevaluingItem(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={revalueMutation.isPending} className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
                                {revalueMutation.isPending ? "Updating..." : "Commit Revaluation"}
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* RELEASE COLLATERAL MODAL */}
            {releasingItem && (
                <Modal
                    isOpen={!!releasingItem}
                    onClose={() => setReleasingItem(null)}
                    title={`Release Security: ${releasingItem.collateral_code}`}
                >
                    <div className="space-y-4 text-xs">
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1 text-amber-900">
                            <p className="font-bold">Caution: Security Discharge</p>
                            <p>
                                Releasing this collateral removes its recoverable value from the borrower's credit mitigation pool. 
                                In IFRS 9 ECL models, any linked loan exposure will immediately convert to an unsecured status.
                            </p>
                            {releasingItem.loan && (
                                <p className="font-semibold text-rose-800 mt-2">
                                    Linked Loan Balance: {formatMoney(releasingItem.loan.outstanding_principal)}
                                </p>
                            )}
                        </div>

                        <Field label="Formal Discharge Reason / Release Approval Reference">
                            <Input
                                value={releaseReason}
                                onChange={(e) => setReleaseReason(e.target.value)}
                                placeholder="e.g. Loan fully settled and closed on 2026-11-12"
                                required
                            />
                        </Field>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                            <Button variant="secondary" onClick={() => setReleasingItem(null)}>
                                Cancel
                            </Button>
                            <Button
                                disabled={!releaseReason.trim() || releaseMutation.isPending}
                                onClick={() => releaseMutation.mutate({ id: releasingItem.id, reason: releaseReason })}
                                className="bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                            >
                                {releaseMutation.isPending ? "Releasing..." : "Confirm Release & Discharge"}
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* VIEW DETAILS MODAL */}
            {viewingItem && (
                <Modal
                    isOpen={!!viewingItem}
                    onClose={() => setViewingItem(null)}
                    title={`Collateral Dossier: ${viewingItem.collateral_code}`}
                >
                    <div className="space-y-4 text-xs max-h-[80vh] overflow-y-auto pr-1">
                        <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                            <div>
                                <span className="text-slate-500 font-semibold">Asset Type:</span>
                                <p className="font-bold text-slate-800">{getCollateralTypeLabel(viewingItem.collateral_type_code)}</p>
                            </div>
                            <div>
                                <span className="text-slate-500 font-semibold">Current Status:</span>
                                <div>
                                    <Badge color={viewingItem.status_code === "PLEDGED" ? "green" : "gray"}>
                                        {viewingItem.status_code}
                                    </Badge>
                                </div>
                            </div>
                            <div>
                                <span className="text-slate-500 font-semibold">Legal Owner:</span>
                                <p className="font-bold text-slate-800">{viewingItem.owner_name || "N/A"}</p>
                            </div>
                            <div>
                                <span className="text-slate-500 font-semibold">Owner National ID:</span>
                                <p className="font-bold text-slate-800">{viewingItem.owner_national_id || "N/A"}</p>
                            </div>
                            <div>
                                <span className="text-slate-500 font-semibold">Deed / Serial Number:</span>
                                <p className="font-bold font-mono text-indigo-700">{viewingItem.title_deed_or_serial_number || "N/A"}</p>
                            </div>
                            <div>
                                <span className="text-slate-500 font-semibold">Location:</span>
                                <p className="font-medium text-slate-700">{viewingItem.location_address || "N/A"}</p>
                            </div>
                        </div>

                        {/* Financial Appraisal Summary */}
                        <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-xl space-y-2">
                            <h4 className="font-bold text-indigo-900">Appraisal & FSV Metrics</h4>
                            <div className="grid grid-cols-3 gap-2">
                                <div>
                                    <span className="text-slate-500">Market Value:</span>
                                    <p className="font-bold text-slate-900">{formatMoney(viewingItem.market_value, viewingItem.currency_code)}</p>
                                </div>
                                <div>
                                    <span className="text-slate-500">Haircut Applied:</span>
                                    <p className="font-bold text-amber-700">{Number(viewingItem.haircut_percentage).toFixed(1)}%</p>
                                </div>
                                <div>
                                    <span className="text-slate-500">Forced Sale Value:</span>
                                    <p className="font-bold text-indigo-950">{formatMoney(viewingItem.forced_sale_value || viewingItem.net_appraised_value, viewingItem.currency_code)}</p>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-indigo-200">
                                <div>
                                    <span className="text-slate-500">Certified Valuer:</span>
                                    <p className="font-medium">{viewingItem.valuer_name || "N/A"} ({viewingItem.valuer_license_number || "No license"})</p>
                                </div>
                                <div>
                                    <span className="text-slate-500">Valuation Expiry:</span>
                                    <p className="font-medium">{viewingItem.valuation_expiry_date ? viewingItem.valuation_expiry_date.split("T")[0] : "No expiration specified"}</p>
                                </div>
                            </div>
                        </div>

                        {/* Lien & Insurance */}
                        <div className="grid grid-cols-2 gap-3">
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                                <h4 className="font-bold text-slate-800 mb-1">Mortgage / Lien</h4>
                                <p className="text-slate-600">Registered: <span className="font-bold">{viewingItem.lien_registered ? "YES" : "NO"}</span></p>
                                <p className="text-slate-600">Ref #: <span className="font-mono">{viewingItem.lien_reference_number || "N/A"}</span></p>
                                <p className="text-slate-600">Date: {viewingItem.lien_registration_date ? viewingItem.lien_registration_date.split("T")[0] : "N/A"}</p>
                            </div>
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                                <h4 className="font-bold text-slate-800 mb-1">Insurance</h4>
                                <p className="text-slate-600">Insured: <span className="font-bold">{viewingItem.is_insured ? "YES" : "NO"}</span></p>
                                <p className="text-slate-600">Company: {viewingItem.insurance_company || "N/A"}</p>
                                <p className="text-slate-600">Policy: {viewingItem.insurance_policy_number || "N/A"}</p>
                                <p className="text-slate-600">Expiry: {viewingItem.insurance_expiry_date ? viewingItem.insurance_expiry_date.split("T")[0] : "N/A"}</p>
                            </div>
                        </div>

                        {/* Valuations History if available */}
                        {viewingItem.valuations && viewingItem.valuations.length > 0 && (
                            <div className="space-y-2">
                                <h4 className="font-bold text-slate-800">Historical Valuations ({viewingItem.valuations.length})</h4>
                                <div className="border border-slate-200 rounded-lg overflow-hidden">
                                    <table className="w-full text-left text-[11px]">
                                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                            <tr>
                                                <th className="p-2">Date</th>
                                                <th className="p-2 text-right">Market Val</th>
                                                <th className="p-2 text-center">Haircut</th>
                                                <th className="p-2 text-right">FSV</th>
                                                <th className="p-2">Valuer</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {viewingItem.valuations.map((v) => (
                                                <tr key={v.id}>
                                                    <td className="p-2 font-medium">{v.valuation_date}</td>
                                                    <td className="p-2 text-right">{formatMoney(v.market_value)}</td>
                                                    <td className="p-2 text-center">{v.haircut_percentage}%</td>
                                                    <td className="p-2 text-right font-bold text-indigo-900">{formatMoney(v.forced_sale_value)}</td>
                                                    <td className="p-2 text-slate-600">{v.valuer_name || "N/A"}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        <div className="flex justify-end pt-3 border-t border-slate-200">
                            <Button variant="secondary" onClick={() => setViewingItem(null)}>
                                Close Dossier
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    );
};
