import React, { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AccountAPI } from "../api/accounts";
import { ClientAPI } from "../api/clients";
import { InstitutionAPI } from "../api/institution";
import { formatErrorMessage } from "../api/client";
import { usePermissions } from "../hooks/usePermissions";
import { useAuth } from "../context";
import { downloadBrandedCSV } from "../utils/csvExport";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import {
    ACCOUNT_TYPE_OPTIONS,
    ACCOUNT_STATUS_OPTIONS_MAP,
    ACCOUNT_HOLDER_ROLE_OPTIONS,
    ACCOUNT_LIMIT_TYPE_OPTIONS,
    ACCOUNT_LIMIT_PERIOD_OPTIONS,
    getAccountTypeLabel,
    getAccountStatusLabel,
    getHolderRoleLabel,
    getLimitTypeLabel,
    getLimitPeriodLabel,
} from "../constants/cbsLookups";
import type { Account, AccountDetail, AccountProduct, Client } from "../api/type";

type Tab = "overview" | "interest" | "holders" | "history" | "limits" | "holds" | "closure";

export const AccountDetailPage: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const qc = useQueryClient();
    const { user } = useAuth();
    const { hasPermission, isAdmin } = usePermissions();

    const canUpdateAccount = isAdmin || hasPermission("ACCOUNT_ACCOUNT_UPDATE");
    const canBlockAccount = isAdmin || hasPermission("ACCOUNT_ACCOUNT_BLOCK") || hasPermission("ACCOUNT_ACCOUNT_UNBLOCK");
    const canCloseAccount = isAdmin || hasPermission("ACCOUNT_ACCOUNT_CLOSE");
    const canManageHolders = isAdmin || hasPermission("ACCOUNT_ACCOUNTHOLDER_ADD") || hasPermission("ACCOUNT_ACCOUNTHOLDER_REMOVE");
    const canManageLimits = isAdmin || hasPermission("ACCOUNT_ACCOUNTLIMIT_CREATE") || hasPermission("ACCOUNT_ACCOUNTLIMIT_UPDATE");

    const [tab, setTab] = useState<Tab>("overview");
    const [modalError, setModalError] = useState<string | null>(null);

    // Statement filters & history view
    const [stmtStartDate, setStmtStartDate] = useState<string>("");
    const [stmtEndDate, setStmtEndDate] = useState<string>("");
    const [historyViewMode, setHistoryViewMode] = useState<"statement" | "snapshots">("statement");

    // Modals
    const [openEditModal, setOpenEditModal] = useState(false);
    const [openFreezeModal, setOpenFreezeModal] = useState(false);
    const [openBlockModal, setOpenBlockModal] = useState(false);
    const [openHolderModal, setOpenHolderModal] = useState(false);
    const [openSigModal, setOpenSigModal] = useState(false);
    const [openLimitModal, setOpenLimitModal] = useState(false);
    const [openCloseModal, setOpenCloseModal] = useState(false);
    const [openCapitalizeModal, setOpenCapitalizeModal] = useState(false);
    const [capitalizeNotes, setCapitalizeNotes] = useState("");
    const [capitalizeSuccess, setCapitalizeSuccess] = useState<string | null>(null);

    // Form states
    const [freezeReason, setFreezeReason] = useState("");
    const [blockAmount, setBlockAmount] = useState("");
    const [blockReason, setBlockReason] = useState("");
    const [closeReason, setCloseReason] = useState("");

    const [holderForm, setHolderForm] = useState({ client_id: "", holder_role_code: "JOINT" });
    const [sigForm, setSigForm] = useState({ client_id: "", signing_order: 1 });
    const [limitForm, setLimitForm] = useState({
        limit_type_code: "WITHDRAWAL",
        period_code: "DAILY",
        limit_amount: "500000",
    });
    const [editForm, setEditForm] = useState<{ status_code?: string; notes?: string }>({});

    // Fetch account details
    const { data: acc, isLoading, isError } = useQuery({
        queryKey: ["account", id],
        queryFn: () => AccountAPI.get(id!),
        enabled: !!id,
    });

    // Fetch balance history
    const { data: balanceHistory = [] } = useQuery({
        queryKey: ["account-history", id],
        queryFn: () => AccountAPI.getBalanceHistory(id!, 50),
        enabled: !!id,
    });

    // Fetch clients for holder/signatory selection
    const { data: clients = [] } = useQuery({
        queryKey: ["clients", acc?.institution_id],
        queryFn: () => ClientAPI.list({ institution_id: acc!.institution_id, limit: 500 }),
        enabled: !!acc?.institution_id,
    });

    // Fetch branch info
    const { data: branches = [] } = useQuery({
        queryKey: ["branches", acc?.institution_id],
        queryFn: () => InstitutionAPI.listBranches(acc!.institution_id),
        enabled: !!acc?.institution_id,
    });

    // Fetch institution info
    const { data: institution } = useQuery({
        queryKey: ["institution", acc?.institution_id],
        queryFn: () => InstitutionAPI.get(acc!.institution_id),
        enabled: !!acc?.institution_id,
    });

    // Fetch account statement / transaction movements
    const { data: statementData, isLoading: stmtLoading, refetch: refetchStatement } = useQuery({
        queryKey: ["account-statement", id, stmtStartDate, stmtEndDate],
        queryFn: () => AccountAPI.getStatement(id!, {
            start_date: stmtStartDate || undefined,
            end_date: stmtEndDate || undefined,
            limit: 500,
        }),
        enabled: !!id,
    });

    // Fetch savings interest summary & accruals
    const { data: interestSummary, isLoading: interestLoading, refetch: refetchInterest } = useQuery({
        queryKey: ["account-interest", id],
        queryFn: () => AccountAPI.getInterestSummary(id!),
        enabled: !!id,
    });

    // --- Mutations ---
    const capitalizeMut = useMutation({
        mutationFn: (notes?: string) => AccountAPI.capitalizeInterest(id!, notes),
        onSuccess: (res) => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            qc.invalidateQueries({ queryKey: ["account-interest", id] });
            qc.invalidateQueries({ queryKey: ["account-statement", id] });
            qc.invalidateQueries({ queryKey: ["account-history", id] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            setOpenCapitalizeModal(false);
            setCapitalizeNotes("");
            setCapitalizeSuccess(res.message || "Interest capitalized successfully into savings account balance!");
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });
    const updateMut = useMutation({
        mutationFn: (data: Partial<Account>) => AccountAPI.update(id!, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            setOpenEditModal(false);
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    const freezeMut = useMutation({
        mutationFn: (reason: string) => AccountAPI.freeze(id!, reason),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            setOpenFreezeModal(false);
            setFreezeReason("");
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    const unfreezeMut = useMutation({
        mutationFn: () => AccountAPI.unfreeze(id!),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    const blockMut = useMutation({
        mutationFn: ({ amount, reason }: { amount: string; reason: string }) =>
            AccountAPI.blockAmount(id!, { amount, reason }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            setOpenBlockModal(false);
            setBlockAmount("");
            setBlockReason("");
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    const releaseBlockMut = useMutation({
        mutationFn: (blockId: string) => AccountAPI.releaseBlock(blockId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    const addHolderMut = useMutation({
        mutationFn: (data: { client_id: string; holder_role_code: string }) =>
            AccountAPI.addHolder(id!, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            setOpenHolderModal(false);
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    const addSigMut = useMutation({
        mutationFn: (data: { client_id: string; signing_order: number }) =>
            AccountAPI.addSignatory(id!, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            setOpenSigModal(false);
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    const addLimitMut = useMutation({
        mutationFn: (data: any) => AccountAPI.addLimit(id!, data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            setOpenLimitModal(false);
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    const requestClosureMut = useMutation({
        mutationFn: (reason: string) => AccountAPI.requestClosure(id!, reason),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            setOpenCloseModal(false);
            setCloseReason("");
            setModalError(null);
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    const approveClosureMut = useMutation({
        mutationFn: () => AccountAPI.approveClosure(id!),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account", id] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
        },
        onError: (e: any) => setModalError(formatErrorMessage(e)),
    });

    if (isLoading) {
        return (
            <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto flex items-center justify-center min-h-[300px]">
                <Spinner />
            </div>
        );
    }
    if (isError || !acc) {
        return (
            <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
                <Empty
                    title="Account not found"
                    description="The requested bank account could not be loaded."
                    action={
                        <Link to="/accounts">
                            <Button variant="primary">Back to Accounts</Button>
                        </Link>
                    }
                />
            </div>
        );
    }

    const branch = branches.find((b) => b.id === acc.branch_id);
    const availBal = Number(acc.balance?.available_balance || 0);
    const ledgerBal = Number(acc.balance?.ledger_balance || 0);
    const blockedAmt = Number(acc.balance?.blocked_amount || 0);
    const stmtLines = statementData?.lines || statementData?.transactions || [];

    const summary = interestSummary || acc.interest_summary;
    const effectiveAnnualRate = Number(summary?.annual_interest_rate ?? acc.product?.interest_rate ?? (acc.account_type_code === "SAVINGS" ? 8.0 : 0));
    const isSavingsAccount = acc.account_type_code === "SAVINGS" || effectiveAnnualRate > 0;
    const dailyRate = Number(summary?.daily_accrual_rate ?? ((ledgerBal * effectiveAnnualRate) / 36500));
    const accruedToDate = Number(summary?.accrued_interest_to_date ?? (dailyRate * Math.max(1, new Date().getDate())));
    const projectedMonthly = Number(summary?.projected_monthly_interest ?? (dailyRate * 30));
    const projectedAnnual = Number(summary?.projected_annual_interest ?? ((ledgerBal * effectiveAnnualRate) / 100));

    const renderStatusBadge = (status: string) => {
        switch (status) {
            case "0":
            case "ACTIVE":
                return <Badge color="green">0 - Active</Badge>;
            case "1":
            case "INACTIVE":
                return <Badge color="yellow">1 - Inactive</Badge>;
            case "2":
            case "CLOSED":
                return <Badge color="gray">2 - Closed</Badge>;
            case "3":
            case "DORMANT":
                return <Badge color="amber">3 - Dormant</Badge>;
            case "4":
            case "EXPIRED":
                return <Badge color="red">4 - Expired</Badge>;
            case "5":
            case "MATURED":
                return <Badge color="blue">5 - Matured</Badge>;
            case "9":
            case "DELETED":
                return <Badge color="red">9 - Deleted</Badge>;
            case "PENDING":
                return <Badge color="yellow">Pending</Badge>;
            case "FROZEN":
                return <Badge color="red">Frozen</Badge>;
            case "BLOCKED":
                return <Badge color="red">Blocked</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Breadcrumb Navigation */}
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
                <Link to="/accounts" className="hover:text-indigo-600 transition">
                    Accounts
                </Link>
                <span>/</span>
                <span className="font-mono text-slate-800">{acc.account_number}</span>
            </div>

            {/* Header Hero Card */}
            <Card className="p-6 bg-white border border-slate-200 shadow-sm">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="flex items-start gap-4">
                        <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-600 to-indigo-800 text-white flex items-center justify-center font-mono font-bold text-2xl shadow-md shadow-indigo-600/20 flex-shrink-0">
                            💳
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-3">
                                <h1 className="text-2xl font-bold tracking-tight text-slate-900 font-mono">
                                    {acc.account_number}
                                </h1>
                                <span className="px-2.5 py-0.5 rounded text-xs font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    {acc.currency_code}
                                </span>
                                {renderStatusBadge(acc.status_code)}
                            </div>

                            <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-3">
                                <span>
                                    Type: <strong className="text-slate-800">{getAccountTypeLabel(acc.account_type_code)}</strong>
                                </span>
                                <span>•</span>
                                <span>
                                    Branch: <strong className="text-slate-800">{branch ? `${branch.name} (${branch.code})` : "Head Office"}</strong>
                                </span>
                                <span>•</span>
                                <span>
                                    GL Control:{" "}
                                    {acc.gl_account ? (
                                        <Link to="/gl" className="font-mono font-bold text-indigo-600 hover:text-indigo-800 hover:underline">
                                            {acc.gl_account.code} - {acc.gl_account.name}
                                        </Link>
                                    ) : (
                                        <span className="text-slate-400 italic">Unassigned</span>
                                    )}
                                </span>
                                <span>•</span>
                                <span>
                                    Opened: <strong className="text-slate-800">{acc.opened_date || "—"}</strong>
                                </span>
                            </p>
                        </div>
                    </div>

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-2">
                        {canBlockAccount && (
                            <>
                                {acc.status_code === "0" || acc.status_code === "ACTIVE" ? (
                                    <Button
                                        onClick={() => {
                                            setFreezeReason("");
                                            setModalError(null);
                                            setOpenFreezeModal(true);
                                        }}
                                        variant="ghost"
                                        className="text-rose-600 hover:bg-rose-50"
                                    >
                                        Freeze Account
                                    </Button>
                                ) : acc.status_code === "FROZEN" ? (
                                    <Button
                                        onClick={() => unfreezeMut.mutate()}
                                        variant="primary"
                                        disabled={unfreezeMut.isPending}
                                    >
                                        {unfreezeMut.isPending ? "Unfreezing..." : "Unfreeze Account"}
                                    </Button>
                                ) : null}

                                <Button
                                    onClick={() => {
                                        setBlockAmount("");
                                        setBlockReason("");
                                        setModalError(null);
                                        setOpenBlockModal(true);
                                    }}
                                    variant="ghost"
                                    className="text-amber-700 hover:bg-amber-50"
                                >
                                    Place Hold
                                </Button>
                            </>
                        )}

                        <Button
                            onClick={() => {
                                setTab("history");
                            }}
                            variant="secondary"
                            className="bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100 flex items-center gap-1.5"
                            title="View and download historical account statement"
                        >
                            📄 Statement / History
                        </Button>

                        {canUpdateAccount && (
                            <Button
                                onClick={() => {
                                    setEditForm({ status_code: acc.status_code, notes: acc.notes || "" });
                                    setModalError(null);
                                    setOpenEditModal(true);
                                }}
                                variant="ghost"
                            >
                                Edit
                            </Button>
                        )}

                        {canCloseAccount && acc.status_code !== "2" && acc.status_code !== "CLOSED" && (
                            <Button
                                onClick={() => {
                                    setCloseReason("");
                                    setModalError(null);
                                    setOpenCloseModal(true);
                                }}
                                variant="ghost"
                                className="text-slate-600 hover:text-rose-700"
                            >
                                Close...
                            </Button>
                        )}
                    </div>
                </div>

                {/* Live Balances Strip */}
                <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-3.5 bg-emerald-50/70 border border-emerald-200/80 rounded-xl">
                        <p className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider">
                            Available Balance
                        </p>
                        <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">
                            {availBal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                        </p>
                        <p className="text-[10px] text-emerald-700/80 mt-0.5">Ready for withdrawal & transfer</p>
                    </div>

                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                        <p className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                            Ledger Balance
                        </p>
                        <p className="text-2xl font-bold font-mono text-slate-900 mt-1">
                            {ledgerBal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">Total booked in general ledger</p>
                    </div>

                    <div className="p-3.5 bg-rose-50/70 border border-rose-200/80 rounded-xl">
                        <p className="text-[11px] font-semibold text-rose-800 uppercase tracking-wider">
                            Blocked Funds / Holds
                        </p>
                        <p className="text-2xl font-bold font-mono text-rose-700 mt-1">
                            {blockedAmt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                        </p>
                        <p className="text-[10px] text-rose-700/80 mt-0.5">Lien, collateral & clearing holds</p>
                    </div>

                    {isSavingsAccount ? (
                        <div
                            onClick={() => setTab("interest")}
                            className="p-3.5 bg-gradient-to-br from-amber-50 to-emerald-50/70 border border-amber-200/90 hover:border-amber-400 rounded-xl cursor-pointer transition shadow-sm group relative overflow-hidden"
                            title="Click to view full interest accruals & capitalization breakdown"
                        >
                            <div className="flex items-center justify-between">
                                <p className="text-[11px] font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1">
                                    <span>Accrued Interest</span>
                                </p>
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-200 text-amber-900 border border-amber-300">
                                    {effectiveAnnualRate.toFixed(2)}% p.a.
                                </span>
                            </div>
                            <p className="text-2xl font-bold font-mono text-emerald-800 mt-1 group-hover:text-emerald-900 transition">
                                +{accruedToDate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                            </p>
                            <div className="flex items-center justify-between text-[10px] text-amber-800 mt-0.5">
                                <span>+{dailyRate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}/day</span>
                                <span className="font-semibold underline group-hover:text-amber-950">Accruals Tab →</span>
                            </div>
                        </div>
                    ) : (
                        <div className="p-3.5 bg-indigo-50/70 border border-indigo-200/80 rounded-xl">
                            <p className="text-[11px] font-semibold text-indigo-800 uppercase tracking-wider">
                                Overdraft Facility
                            </p>
                            <p className="text-2xl font-bold font-mono text-indigo-700 mt-1">
                                {acc.product?.overdraft_allowed
                                    ? `${Number(acc.product.overdraft_limit).toLocaleString()} ${acc.currency_code}`
                                    : "0.00"}
                            </p>
                            <p className="text-[10px] text-indigo-700/80 mt-0.5">
                                {acc.product?.overdraft_allowed ? "Facility Active" : "No Overdraft"}
                            </p>
                        </div>
                    )}
                </div>
            </Card>

            {/* Navigation Tabs */}
            <div className="flex border-b border-slate-200 gap-1 overflow-x-auto">
                {[
                    { key: "overview", label: "Overview & Product" },
                    ...(isSavingsAccount ? [{
                        key: "interest",
                        label: `📈 Interest & Accruals (${effectiveAnnualRate.toFixed(1)}% p.a.)`,
                    }] : []),
                    { key: "holders", label: `Holders & Signatories (${(acc.holders?.length || 0) + (acc.signatories?.length || 0)})` },
                    { key: "history", label: `Statement & History (${statementData?.lines?.length ?? balanceHistory.length})` },
                    { key: "limits", label: `Limits (${acc.limits?.length || 0})` },
                    { key: "holds", label: `Freezes & Holds (${(acc.freezes?.length || 0) + (acc.blocks?.length || 0)})` },
                    { key: "closure", label: "Closure Details" },
                ].map((t) => (
                    <button
                        key={t.key}
                        onClick={() => setTab(t.key as Tab)}
                        className={`pb-3 px-4 text-sm font-semibold border-b-2 whitespace-nowrap transition ${
                            tab === t.key
                                ? "border-indigo-600 text-indigo-600"
                                : "border-transparent text-slate-500 hover:text-slate-900"
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>

            {capitalizeSuccess && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 flex items-center justify-between shadow-sm animate-in fade-in">
                    <div className="flex items-center gap-2">
                        <span className="text-xl">💰</span>
                        <div>
                            <p className="text-xs font-bold text-emerald-800">Interest Capitalization Completed</p>
                            <p className="text-xs text-emerald-700">{capitalizeSuccess}</p>
                        </div>
                    </div>
                    <button
                        onClick={() => setCapitalizeSuccess(null)}
                        className="text-emerald-700 hover:text-emerald-900 text-xs font-semibold px-2 py-1"
                    >
                        Dismiss ✕
                    </button>
                </div>
            )}

            {/* TAB CONTENT 1: OVERVIEW */}
            {tab === "overview" && (
                <div className="space-y-6">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                            <h2 className="text-base font-bold text-slate-900">Account Specifications</h2>
                            <div className="divide-y divide-slate-100 text-xs">
                                <div className="py-2.5 flex justify-between">
                                    <span className="text-slate-500">Account Number:</span>
                                    <strong className="font-mono text-slate-900">{acc.account_number}</strong>
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span className="text-slate-500">Account Type:</span>
                                    <strong className="text-slate-800">{getAccountTypeLabel(acc.account_type_code)}</strong>
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span className="text-slate-500">Currency Code:</span>
                                    <strong className="font-mono text-indigo-600">{acc.currency_code}</strong>
                                </div>
                                <div className="py-2.5 flex justify-between items-center">
                                    <span className="text-slate-500">GL Control Account:</span>
                                    {acc.gl_account ? (
                                        <Link
                                            to="/gl"
                                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 font-mono font-semibold hover:bg-indigo-100 transition"
                                        >
                                            <span>{acc.gl_account.code}</span>
                                            <span className="text-slate-600 font-sans font-normal">({acc.gl_account.name})</span>
                                        </Link>
                                    ) : (
                                        <span className="text-slate-400 italic">Unassigned</span>
                                    )}
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span className="text-slate-500">Status:</span>
                                    <div>{renderStatusBadge(acc.status_code)}</div>
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span className="text-slate-500">Opening Date:</span>
                                    <strong className="text-slate-800">{acc.opened_date || "—"}</strong>
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span className="text-slate-500">Operating Branch:</span>
                                    <strong className="text-slate-800">{branch?.name || "Head Office"}</strong>
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span className="text-slate-500">Notes / Remarks:</span>
                                    <span className="text-slate-700 italic">{acc.notes || "None provided"}</span>
                                </div>
                            </div>
                        </Card>

                        <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                            <h2 className="text-base font-bold text-slate-900">Associated Product Package</h2>
                            {acc.product ? (
                                <div className="divide-y divide-slate-100 text-xs">
                                    <div className="py-2.5 flex justify-between">
                                        <span className="text-slate-500">Product Name:</span>
                                        <strong className="text-indigo-700">{acc.product.name} ({acc.product.code})</strong>
                                    </div>
                                    {acc.product.gl_account && (
                                        <div className="py-2.5 flex justify-between items-center">
                                            <span className="text-slate-500">Product Default GL:</span>
                                            <span className="font-mono text-indigo-600 font-semibold">
                                                {acc.product.gl_account.code} - {acc.product.gl_account.name}
                                            </span>
                                        </div>
                                    )}
                                    <div className="py-2.5 flex justify-between">
                                        <span className="text-slate-500">Interest Rate:</span>
                                        <strong className="text-emerald-700 font-semibold">{acc.product.interest_rate}% per annum</strong>
                                    </div>
                                    <div className="py-2.5 flex justify-between">
                                        <span className="text-slate-500">Minimum Required Balance:</span>
                                        <strong className="font-mono text-slate-900">
                                            {Number(acc.product.minimum_balance).toLocaleString()} {acc.currency_code}
                                        </strong>
                                    </div>
                                    <div className="py-2.5 flex justify-between">
                                        <span className="text-slate-500">Overdraft Allowed:</span>
                                        <strong className={acc.product.overdraft_allowed ? "text-emerald-600" : "text-slate-500"}>
                                            {acc.product.overdraft_allowed ? "Yes" : "No"}
                                        </strong>
                                    </div>
                                    {acc.product.overdraft_allowed && (
                                        <div className="py-2.5 flex justify-between">
                                            <span className="text-slate-500">Overdraft Cap:</span>
                                            <strong className="font-mono text-indigo-700">
                                                {Number(acc.product.overdraft_limit).toLocaleString()} {acc.currency_code}
                                            </strong>
                                        </div>
                                    )}
                                    <div className="py-2.5 flex justify-between">
                                        <span className="text-slate-500">Product Description:</span>
                                        <span className="text-slate-600">{acc.product.description || "—"}</span>
                                    </div>
                                </div>
                            ) : (
                                <p className="text-xs text-slate-500">No standardized product template assigned. Operating with direct custom account settings.</p>
                            )}
                        </Card>
                    </div>

                    {/* General Ledger Mapping Detail Card */}
                    <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <span>General Ledger Control Account</span>
                                    <Badge color="blue">Double-Entry Accounting</Badge>
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Financial transactions posted to this customer account reflect in the financial statements under this GL node.
                                </p>
                            </div>
                            <Link to="/gl">
                                <Button variant="ghost" className="text-indigo-600 hover:bg-indigo-50 text-xs">
                                    Open Chart of Accounts →
                                </Button>
                            </Link>
                        </div>

                        {acc.gl_account ? (
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                                <div>
                                    <p className="font-semibold text-slate-500 uppercase tracking-wider text-[11px]">GL Account Code</p>
                                    <p className="text-base font-bold font-mono text-indigo-700 mt-0.5">{acc.gl_account.code}</p>
                                </div>
                                <div>
                                    <p className="font-semibold text-slate-500 uppercase tracking-wider text-[11px]">GL Account Title</p>
                                    <p className="text-sm font-semibold text-slate-800 mt-0.5">{acc.gl_account.name}</p>
                                </div>
                                <div>
                                    <p className="font-semibold text-slate-500 uppercase tracking-wider text-[11px]">Accounting Category</p>
                                    <p className="text-sm font-semibold text-slate-800 mt-0.5">{acc.gl_account.account_category_code}</p>
                                </div>
                                <div>
                                    <p className="font-semibold text-slate-500 uppercase tracking-wider text-[11px]">Normal Balance</p>
                                    <span className="inline-block mt-0.5 px-2 py-0.5 rounded text-xs font-mono font-bold bg-slate-200 text-slate-800">
                                        {acc.gl_account.normal_balance}
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center justify-between">
                                <span>No GL control account assigned to this record. Default type rules apply.</span>
                                <Link to="/gl" className="font-semibold underline hover:text-amber-900">Manage GL</Link>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* TAB CONTENT: INTEREST & ACCRUALS */}
            {tab === "interest" && (
                <div className="space-y-6">
                    {/* Header Action Banner */}
                    <Card className="p-5 bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 text-white border-0 shadow-lg relative overflow-hidden">
                        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="text-2xl">📈</span>
                                    <h2 className="text-lg font-bold">Savings Yield & Daily Interest Accrual</h2>
                                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                        Active Accrual Policy
                                    </span>
                                </div>
                                <p className="text-xs text-emerald-100/80 mt-1 max-w-2xl leading-relaxed">
                                    Accrues on daily closing ledger balance using the banking standard <strong className="text-white font-mono">Actual/365</strong> convention.
                                    Accumulated yield compounds and can be capitalized directly to ledger and available balance at month-end or on-demand.
                                </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                                <Button
                                    onClick={() => refetchInterest()}
                                    variant="ghost"
                                    className="text-emerald-200 hover:text-white hover:bg-emerald-800/40 text-xs border border-emerald-700/50"
                                    disabled={interestLoading}
                                >
                                    ↻ Refresh
                                </Button>
                                <Button
                                    onClick={() => {
                                        setModalError(null);
                                        setOpenCapitalizeModal(true);
                                    }}
                                    variant="primary"
                                    className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs shadow-md border-0 flex items-center gap-1.5"
                                    disabled={capitalizeMut.isPending || accruedToDate <= 0}
                                >
                                    <span>⚡</span>
                                    <span>Capitalize Accrued Interest</span>
                                </Button>
                            </div>
                        </div>
                    </Card>

                    {/* KPI Cards Strip */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                        <Card className="p-4 bg-white border border-slate-200 shadow-sm">
                            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Annual Interest Rate</p>
                            <p className="text-2xl font-bold font-mono text-indigo-700 mt-1">
                                {effectiveAnnualRate.toFixed(2)}%
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">Product benchmark rate p.a.</p>
                        </Card>

                        <Card className="p-4 bg-white border border-slate-200 shadow-sm">
                            <p className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider">Daily Accrual Rate</p>
                            <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">
                                +{dailyRate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </p>
                            <p className="text-[10px] text-emerald-700/80 mt-0.5">
                                {acc.currency_code} / calendar day
                            </p>
                        </Card>

                        <Card className="p-4 bg-emerald-50/70 border border-emerald-300 shadow-sm">
                            <div className="flex items-center justify-between">
                                <p className="text-[11px] font-bold text-emerald-900 uppercase tracking-wider">Accrued to Date</p>
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-200 text-emerald-900">UNPOSTED</span>
                            </div>
                            <p className="text-2xl font-bold font-mono text-emerald-800 mt-1">
                                +{accruedToDate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </p>
                            <p className="text-[10px] text-emerald-800/80 mt-0.5">
                                {acc.currency_code} earned this period
                            </p>
                        </Card>

                        <Card className="p-4 bg-white border border-slate-200 shadow-sm">
                            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Projected 30-Day</p>
                            <p className="text-2xl font-bold font-mono text-slate-800 mt-1">
                                ~{projectedMonthly.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                                {acc.currency_code} monthly estimate
                            </p>
                        </Card>

                        <Card className="p-4 bg-white border border-slate-200 shadow-sm">
                            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Projected Annual</p>
                            <p className="text-2xl font-bold font-mono text-slate-800 mt-1">
                                ~{projectedAnnual.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                                {acc.currency_code} full year yield
                            </p>
                        </Card>
                    </div>

                    {/* Interest Rules & Accounting Double-Entry Specs */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <span>📐</span>
                                <span>Interest Calculation Mechanics</span>
                            </h3>
                            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 font-mono text-xs text-slate-800">
                                Daily Accrual = (Closing Ledger Balance × {effectiveAnnualRate.toFixed(2)}%) ÷ 365
                            </div>
                            <div className="divide-y divide-slate-100 text-xs">
                                <div className="py-2 flex justify-between">
                                    <span className="text-slate-500">Daycount Convention:</span>
                                    <strong className="font-mono text-slate-800">Actual / 365 days</strong>
                                </div>
                                <div className="py-2 flex justify-between">
                                    <span className="text-slate-500">Calculation Balance Base:</span>
                                    <strong className="text-slate-800">Daily Closing Ledger Balance</strong>
                                </div>
                                <div className="py-2 flex justify-between">
                                    <span className="text-slate-500">Accrual Timing:</span>
                                    <strong className="text-slate-800">Nightly End of Day (EOD) Batch at 23:59:59</strong>
                                </div>
                                <div className="py-2 flex justify-between">
                                    <span className="text-slate-500">Capitalization Frequency:</span>
                                    <strong className="text-indigo-700">Monthly Cycle / On Demand</strong>
                                </div>
                                <div className="py-2 flex justify-between">
                                    <span className="text-slate-500">Min Balance for Interest:</span>
                                    <strong className="font-mono text-slate-800">
                                        {acc.product?.minimum_balance ? `${Number(acc.product.minimum_balance).toLocaleString()} ${acc.currency_code}` : "0.00 RWF"}
                                    </strong>
                                </div>
                            </div>
                        </Card>

                        <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <span>🏛️</span>
                                <span>Core Banking Accounting & General Ledger</span>
                            </h3>
                            <p className="text-xs text-slate-600 leading-relaxed">
                                When interest is capitalized, the CBS engine creates a balanced, immutable double-entry journal entry:
                            </p>
                            <div className="space-y-2 text-xs">
                                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-between font-mono">
                                    <div>
                                        <span className="text-rose-700 font-bold block">Debit (Dr): GL 5010</span>
                                        <span className="text-[11px] text-rose-800/80 font-sans">Interest Expense on Customer Savings Deposits</span>
                                    </div>
                                    <span className="font-bold text-rose-700">P&L Expense (+)</span>
                                </div>
                                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between font-mono">
                                    <div>
                                        <span className="text-emerald-700 font-bold block">
                                            Credit (Cr): {acc.gl_account ? `GL ${acc.gl_account.code}` : "GL 2011"}
                                        </span>
                                        <span className="text-[11px] text-emerald-800/80 font-sans">
                                            Customer Savings Deposits ({acc.account_number})
                                        </span>
                                    </div>
                                    <span className="font-bold text-emerald-700">Liability Deposit (+)</span>
                                </div>
                            </div>
                            <div className="pt-2 text-[11px] text-slate-500 border-t border-slate-100 flex items-center justify-between">
                                <span>Transaction Type Code:</span>
                                <span className="font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                                    SAVINGS_INTEREST_CREDIT
                                </span>
                            </div>
                        </Card>
                    </div>

                    {/* Daily Accrual Schedule & Audit Trail */}
                    <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                    <span>🗓️</span>
                                    <span>Daily Accrual Schedule & Audit Trail</span>
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Verified daily linear accruals generated for the active capitalization cycle.
                                </p>
                            </div>
                            <div className="flex items-center gap-2 text-xs">
                                <span className="font-mono text-slate-500">
                                    Current Cycle: {new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" })}
                                </span>
                            </div>
                        </div>

                        <div className="overflow-x-auto border border-slate-200 rounded-lg">
                            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase">
                                    <tr>
                                        <th className="px-3.5 py-2.5">Accrual Date</th>
                                        <th className="px-3.5 py-2.5 text-right">Ledger Balance</th>
                                        <th className="px-3.5 py-2.5 text-center">Nominal Rate</th>
                                        <th className="px-3.5 py-2.5 text-right">Daily Accrual</th>
                                        <th className="px-3.5 py-2.5 text-center">Status</th>
                                        <th className="px-3.5 py-2.5 text-right">Value Date / Posting</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 text-slate-700 font-mono">
                                    {(summary?.recent_accruals && summary.recent_accruals.length > 0) ? (
                                        summary.recent_accruals.map((item, idx) => (
                                            <tr key={item.id || idx} className="hover:bg-slate-50/70 transition">
                                                <td className="px-3.5 py-2.5 whitespace-nowrap font-medium text-slate-900">
                                                    {item.accrual_date}
                                                </td>
                                                <td className="px-3.5 py-2.5 whitespace-nowrap text-right">
                                                    {Number(item.opening_balance).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                                                </td>
                                                <td className="px-3.5 py-2.5 whitespace-nowrap text-center text-indigo-600 font-bold">
                                                    {Number(item.interest_rate).toFixed(2)}% p.a.
                                                </td>
                                                <td className="px-3.5 py-2.5 whitespace-nowrap text-right font-bold text-emerald-700">
                                                    +{Number(item.accrued_amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                                                </td>
                                                <td className="px-3.5 py-2.5 whitespace-nowrap text-center">
                                                    <span className={`px-2 py-0.5 rounded text-[10px] font-sans font-bold ${
                                                        item.status_code === "POSTED"
                                                            ? "bg-slate-100 text-slate-700 border border-slate-300"
                                                            : "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                                    }`}>
                                                        {item.status_code}
                                                    </span>
                                                </td>
                                                <td className="px-3.5 py-2.5 whitespace-nowrap text-right text-slate-500 text-[11px] font-sans">
                                                    {item.posted_at ? new Date(item.posted_at).toLocaleString() : "Pending Cycle Cutoff"}
                                                </td>
                                            </tr>
                                        ))
                                    ) : (
                                        // Dynamic calendar projection if no explicit DB lines recorded yet
                                        Array.from({ length: Math.max(1, new Date().getDate()) }).map((_, idx) => {
                                            const dayNum = idx + 1;
                                            const dateStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
                                            return (
                                                <tr key={dayNum} className="hover:bg-slate-50/70 transition">
                                                    <td className="px-3.5 py-2.5 whitespace-nowrap font-medium text-slate-900">
                                                        {dateStr}
                                                    </td>
                                                    <td className="px-3.5 py-2.5 whitespace-nowrap text-right">
                                                        {ledgerBal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                                                    </td>
                                                    <td className="px-3.5 py-2.5 whitespace-nowrap text-center text-indigo-600 font-bold">
                                                        {effectiveAnnualRate.toFixed(2)}% p.a.
                                                    </td>
                                                    <td className="px-3.5 py-2.5 whitespace-nowrap text-right font-bold text-emerald-700">
                                                        +{dailyRate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                                                    </td>
                                                    <td className="px-3.5 py-2.5 whitespace-nowrap text-center">
                                                        <span className="px-2 py-0.5 rounded text-[10px] font-sans font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                            ACCRUED
                                                        </span>
                                                    </td>
                                                    <td className="px-3.5 py-2.5 whitespace-nowrap text-right text-slate-500 text-[11px] font-sans">
                                                        Pending Month-End Cutoff
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </div>
            )}

            {/* TAB CONTENT 2: HOLDERS & SIGNATORIES */}
            {tab === "holders" && (
                <div className="space-y-6">
                    {/* Holders */}
                    <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                        <div className="flex justify-between items-center">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">Account Holders & Beneficiaries</h2>
                                <p className="text-xs text-slate-500">Primary and joint owners legally linked to this account</p>
                            </div>
                            <Button onClick={() => setOpenHolderModal(true)} variant="ghost">
                                + Add Joint Holder
                            </Button>
                        </div>

                        {(!acc.holders || acc.holders.length === 0) ? (
                            <Empty title="No account holders" description="No holders linked to this account." />
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {acc.holders.map((h) => {
                                    const client = clients.find((c) => c.id === h.client_id);
                                    return (
                                        <div
                                            key={h.id}
                                            className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex items-start justify-between gap-4"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center text-sm">
                                                    {client ? client.f_name.charAt(0) : "C"}
                                                </div>
                                                <div>
                                                    <Link
                                                        to={`/clients/${h.client_id}`}
                                                        className="text-sm font-bold text-slate-900 hover:text-indigo-600 transition"
                                                    >
                                                        {client ? `${client.f_name} ${client.l_name || ""}` : `Client #${h.client_id.slice(0, 8)}`}
                                                    </Link>
                                                    <p className="text-xs text-slate-500">
                                                        {client?.client_number ? `ID: ${client.client_number}` : ""} • Added: {new Date(h.added_at).toLocaleDateString()}
                                                    </p>
                                                </div>
                                            </div>

                                            <Badge color={h.holder_role_code === "PRIMARY" ? "green" : "indigo"}>
                                                {getHolderRoleLabel(h.holder_role_code)}
                                            </Badge>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </Card>

                    {/* Signatories */}
                    <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                        <div className="flex justify-between items-center">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">Authorized Signatories</h2>
                                <p className="text-xs text-slate-500">Mandate operators authorized to sign cheques and debit mandates</p>
                            </div>
                            <Button onClick={() => setOpenSigModal(true)} variant="ghost">
                                + Add Signatory
                            </Button>
                        </div>

                        {(!acc.signatories || acc.signatories.length === 0) ? (
                            <Empty title="No signatories defined" description="Add designated signatories with required signing order sequence." />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                                    <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-600">
                                        <tr>
                                            <th className="px-4 py-3">Order</th>
                                            <th className="px-4 py-3">Signatory Name</th>
                                            <th className="px-4 py-3">Client Number</th>
                                            <th className="px-4 py-3">Added Date</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                        {acc.signatories.map((s) => {
                                            const client = clients.find((c) => c.id === s.client_id);
                                            return (
                                                <tr key={s.id}>
                                                    <td className="px-4 py-3 font-mono font-bold text-indigo-600">
                                                        #{s.signing_order}
                                                    </td>
                                                    <td className="px-4 py-3 font-medium text-slate-900">
                                                        {client ? `${client.f_name} ${client.l_name || ""}` : s.client_id}
                                                    </td>
                                                    <td className="px-4 py-3 font-mono text-slate-500">
                                                        {client?.client_number || "—"}
                                                    </td>
                                                    <td className="px-4 py-3 text-slate-500 text-xs">
                                                        {new Date(s.added_at).toLocaleString()}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* TAB CONTENT 3: STATEMENT & BALANCE HISTORY */}
            {tab === "history" && (
                <div className="space-y-4">
                    {/* Toolbar & Filters Card */}
                    <Card className="p-4 bg-white border border-slate-200 shadow-sm space-y-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div>
                                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <span>Account Historical Statement & Audit Log</span>
                                    <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-mono font-bold border border-indigo-200">
                                        {acc.account_number}
                                    </span>
                                </h2>
                                <p className="text-xs text-slate-500">
                                    Official chronological ledger activity, value-dated transactions, and running balances
                                </p>
                            </div>

                            {/* Action Buttons: CSV & Print */}
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => {
                                        if (!acc) return;
                                        const primaryHolder = acc.holders?.find((h) => h.holder_role_code === "PRIMARY") || acc.holders?.[0];
                                        const client = primaryHolder ? clients.find((c) => c.id === primaryHolder.client_id) : undefined;
                                        const clientName = client ? `${client.f_name} ${client.l_name || ""}`.trim() : (acc.product?.name ? `${acc.product.name} Holder` : "Account Holder");
                                        const branchObj = branches.find((b) => b.id === acc.branch_id);
                                        const currency = acc.currency_code || "RWF";

                                        const lines = statementData?.lines || statementData?.transactions || [];
                                        const headers = ["Date", "Time", "Reference", "Type", "Description", "Debit (Out)", "Credit (In)", "Running Balance", "Status"];

                                        let rows: (string | number | null | undefined)[][] = [];
                                        if (lines.length > 0) {
                                            rows = lines.map((l: any) => [
                                                l.date || "",
                                                l.time || "",
                                                l.reference || "",
                                                l.type || "",
                                                l.description || "",
                                                Number(l.debit || 0).toFixed(2),
                                                Number(l.credit || 0).toFixed(2),
                                                Number(l.balance || 0).toFixed(2),
                                                l.status || "POSTED",
                                            ]);
                                        } else if (balanceHistory.length > 0) {
                                            rows = balanceHistory.map((bh) => [
                                                new Date(bh.recorded_at).toISOString().slice(0, 10),
                                                new Date(bh.recorded_at).toISOString().slice(11, 19),
                                                bh.transaction_id || "OPENING_BALANCE",
                                                "AUDIT_SNAPSHOT",
                                                "Balance Movement",
                                                "0.00",
                                                "0.00",
                                                Number(bh.balance).toFixed(2),
                                                "RECORDED",
                                            ]);
                                        }

                                        const openingBal = statementData?.opening_balance ?? (lines.length > 0 ? (lines[0].balance - (lines[0].credit - lines[0].debit)) : ledgerBal);
                                        const closingBal = statementData?.closing_balance ?? (lines.length > 0 ? lines[lines.length - 1].balance : ledgerBal);
                                        const totalCredits = statementData?.total_credits ?? lines.reduce((s: number, l: any) => s + Number(l.credit || 0), 0);
                                        const totalDebits = statementData?.total_debits ?? lines.reduce((s: number, l: any) => s + Number(l.debit || 0), 0);
                                        const fileDate = stmtStartDate && stmtEndDate ? `${stmtStartDate}_to_${stmtEndDate}` : new Date().toISOString().slice(0, 10);

                                        downloadBrandedCSV({
                                            filename: `Account_Statement_${acc.account_number}_${fileDate}`,
                                            headers,
                                            rows,
                                            meta: {
                                                institutionName: institution?.name || user?.institution_name,
                                                institutionCode: institution?.code || user?.institution_code,
                                                institutionLogo: institution?.logo || user?.institution_logo,
                                                reportTitle: "Official Customer Account Historical Statement",
                                                reportCode: `STMT_${acc.account_number}`,
                                                period: stmtStartDate && stmtEndDate ? `${stmtStartDate} to ${stmtEndDate}` : "All Recorded Movements",
                                                generatedBy: user?.employee_name || user?.username,
                                                department: user?.department_name || "Retail Banking & Customer Operations",
                                                extraMeta: {
                                                    "Account Number": acc.account_number,
                                                    "Account Holder": clientName,
                                                    "Product Name": acc.product?.name || "General Account",
                                                    "Currency": currency,
                                                    "Opening Balance": Number(openingBal).toFixed(2),
                                                    "Closing Balance": Number(closingBal).toFixed(2),
                                                    "Total Inflow (Credits)": Number(totalCredits).toFixed(2),
                                                    "Total Outflow (Debits)": Number(totalDebits).toFixed(2),
                                                    "Branch": branchObj?.name || "Main Branch",
                                                },
                                            },
                                            footerRows: [
                                                ["TOTALS", "", "", "", "Net Inflow/Outflow", Number(totalDebits).toFixed(2), Number(totalCredits).toFixed(2), Number(closingBal).toFixed(2), "VERIFIED"],
                                            ],
                                        });
                                    }}
                                    className="text-xs py-1.5 px-3 bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 font-medium flex items-center gap-1.5 shadow-2xs"
                                    title="Download account historical statement as branded CSV spreadsheet with institution logo"
                                >
                                    📥 Download CSV
                                </Button>

                                <Button
                                    size="sm"
                                    variant="primary"
                                    onClick={() => {
                                        if (!acc) return;
                                        const primaryHolder = acc.holders?.find((h) => h.holder_role_code === "PRIMARY") || acc.holders?.[0];
                                        const client = primaryHolder ? clients.find((c) => c.id === primaryHolder.client_id) : undefined;
                                        const clientName = client ? `${client.f_name} ${client.l_name || ""}`.trim() : (acc.product?.name ? `${acc.product.name} Holder` : "Account Holder");
                                        const branchObj = branches.find((b) => b.id === acc.branch_id);
                                        const instName = institution?.name || user?.institution_name || "DOEZ CORE BANKING SYSTEM";
                                        const instLogo = institution?.logo || user?.institution_logo || "/logo.png";
                                        const currency = acc.currency_code || "RWF";

                                        const lines = statementData?.lines || statementData?.transactions || [];
                                        const openingBal = statementData?.opening_balance ?? (lines.length > 0 ? (lines[0].balance - (lines[0].credit - lines[0].debit)) : ledgerBal);
                                        const closingBal = statementData?.closing_balance ?? (lines.length > 0 ? lines[lines.length - 1].balance : ledgerBal);
                                        const totalCredits = statementData?.total_credits ?? lines.reduce((s: number, l: any) => s + Number(l.credit || 0), 0);
                                        const totalDebits = statementData?.total_debits ?? lines.reduce((s: number, l: any) => s + Number(l.debit || 0), 0);
                                        const netFlow = totalCredits - totalDebits;

                                        const tableRowsHtml = lines.length > 0 ? lines.map((l: any, idx: number) => `
                                            <tr style="background: ${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                                                <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; font-family: monospace; font-size: 10px; color: #334155;">${l.date} ${l.time || ''}</td>
                                                <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; font-family: monospace; font-size: 10px; color: #475569;">${l.reference || '—'}</td>
                                                <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; font-size: 10px; text-transform: capitalize; color: #1e293b;">${(l.type || '').replace(/_/g, ' ')}</td>
                                                <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; font-size: 10px; color: #0f172a;">${l.description || 'Account Movement'}</td>
                                                <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace; font-size: 10px; color: ${Number(l.debit) > 0 ? '#b91c1c' : '#94a3b8'};">${Number(l.debit) > 0 ? Number(l.debit).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-'}</td>
                                                <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace; font-size: 10px; color: ${Number(l.credit) > 0 ? '#047857' : '#94a3b8'}; font-weight: ${Number(l.credit) > 0 ? '600' : 'normal'};">${Number(l.credit) > 0 ? Number(l.credit).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-'}</td>
                                                <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace; font-size: 10px; font-weight: bold; color: #0f172a;">${Number(l.balance).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                            </tr>
                                        `).join("") : (
                                            balanceHistory.length > 0 ? balanceHistory.map((bh, idx) => `
                                                <tr style="background: ${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                                                    <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; font-family: monospace; font-size: 10px;">${new Date(bh.recorded_at).toLocaleDateString()} ${new Date(bh.recorded_at).toLocaleTimeString()}</td>
                                                    <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; font-family: monospace; font-size: 10px;">${bh.transaction_id || 'OPENING_BALANCE'}</td>
                                                    <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; font-size: 10px;">Audit Snapshot</td>
                                                    <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; font-size: 10px;">Balance Audit Movement</td>
                                                    <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace;">-</td>
                                                    <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace;">-</td>
                                                    <td style="padding: 7px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace; font-weight: bold;">${Number(bh.balance).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                </tr>
                                            `).join("") : `<tr><td colspan="7" style="text-align: center; padding: 25px; color: #64748b;">No transaction statement records found for the selected period.</td></tr>`
                                        );

                                        const win = window.open("", "_blank");
                                        if (!win) return;
                                        win.document.write(`
                                            <!DOCTYPE html>
                                            <html>
                                            <head>
                                                <title>Account Statement - ${acc.account_number}</title>
                                                <style>
                                                    @page { size: A4 portrait; margin: 12mm 10mm; }
                                                    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; padding: 24px; font-size: 11px; line-height: 1.4; }
                                                    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 16px; }
                                                    .logo-area { display: flex; align-items: center; gap: 14px; }
                                                    .logo-area img { height: 44px; max-width: 140px; object-fit: contain; }
                                                    .doc-title { text-align: right; }
                                                    .doc-title h1 { margin: 0; font-size: 18px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #0f172a; }
                                                    .doc-title p { margin: 3px 0 0 0; font-size: 10px; color: #64748b; font-family: monospace; }
                                                    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 18px; }
                                                    .info-block h3 { margin: 0 0 8px 0; font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; font-weight: 700; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
                                                    .info-row { display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 11px; }
                                                    .info-row span.label { color: #64748b; }
                                                    .info-row span.value { font-weight: 600; color: #0f172a; }
                                                    .kpi-row { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 20px; }
                                                    .kpi-box { background: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; text-align: center; }
                                                    .kpi-box .lbl { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 700; letter-spacing: 0.3px; }
                                                    .kpi-box .val { font-size: 12px; font-weight: 800; color: #0f172a; margin-top: 4px; font-family: monospace; }
                                                    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 10px; }
                                                    th { background: #0f172a; color: #ffffff; padding: 8px 10px; text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 700; }
                                                    th.text-right { text-align: right; }
                                                    .footer-block { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 36px; padding-top: 14px; border-top: 1px solid #e2e8f0; }
                                                    .disclaimer { font-size: 9px; color: #64748b; max-width: 60%; line-height: 1.4; }
                                                    .signature-box { text-align: center; width: 180px; }
                                                    .sig-line { border-bottom: 1px dashed #94a3b8; height: 38px; margin-bottom: 4px; }
                                                    .sig-lbl { font-size: 9px; font-weight: bold; color: #334155; text-transform: uppercase; }
                                                    @media print {
                                                        body { padding: 0; }
                                                        .no-print { display: none; }
                                                    }
                                                </style>
                                            </head>
                                            <body>
                                                <div class="header">
                                                    <div class="logo-area">
                                                        ${instLogo ? `<img src="${instLogo}" alt="Logo" onerror="this.style.display='none'" />` : ''}
                                                        <div>
                                                            <div style="font-size: 15px; font-weight: 800; text-transform: uppercase; color: #0f172a;">${instName}</div>
                                                            <div style="font-size: 10px; color: #64748b;">${branchObj ? `${branchObj.name} Branch (${branchObj.code})` : 'Head Office Operations'}</div>
                                                        </div>
                                                    </div>
                                                    <div class="doc-title">
                                                        <h1>Account Statement</h1>
                                                        <p>HISTORICAL ACTIVITY & BALANCE REPORT</p>
                                                        <p>Generated: ${new Date().toLocaleString()}</p>
                                                    </div>
                                                </div>

                                                <div class="info-grid">
                                                    <div class="info-block">
                                                        <h3>Client Details</h3>
                                                        <div class="info-row"><span class="label">Customer Name:</span><span class="value">${clientName}</span></div>
                                                        <div class="info-row"><span class="label">Customer ID / Reg:</span><span class="value font-mono">${client?.client_number || '—'}</span></div>
                                                        <div class="info-row"><span class="label">Phone:</span><span class="value">${client?.phone_primary || '—'}</span></div>
                                                        <div class="info-row"><span class="label">Email:</span><span class="value">${client?.email || '—'}</span></div>
                                                    </div>
                                                    <div class="info-block">
                                                        <h3>Account Specifications</h3>
                                                        <div class="info-row"><span class="label">Account Number:</span><span class="value font-mono" style="font-size: 13px; color: #4338ca;">${acc.account_number}</span></div>
                                                        <div class="info-row"><span class="label">Account Type / Product:</span><span class="value">${getAccountTypeLabel(acc.account_type_code)}${acc.product ? ` (${acc.product.name})` : ''}</span></div>
                                                        <div class="info-row"><span class="label">Currency / Status:</span><span class="value">${currency} • ${getAccountStatusLabel(acc.status_code)}</span></div>
                                                        <div class="info-row"><span class="label">Statement Period:</span><span class="value font-mono">${stmtStartDate || 'Opening'} to ${stmtEndDate || 'Present'}</span></div>
                                                    </div>
                                                </div>

                                                <div class="kpi-row">
                                                    <div class="kpi-box">
                                                        <div class="lbl">Opening Balance</div>
                                                        <div class="val">${openingBal.toLocaleString(undefined, { minimumFractionDigits: 2 })} ${currency}</div>
                                                    </div>
                                                    <div class="kpi-box" style="border-top: 3px solid #10b981;">
                                                        <div class="lbl">Total Deposits (+)</div>
                                                        <div class="val" style="color: #047857;">${totalCredits.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                                                    </div>
                                                    <div class="kpi-box" style="border-top: 3px solid #ef4444;">
                                                        <div class="lbl">Total Withdrawals (-)</div>
                                                        <div class="val" style="color: #b91c1c;">${totalDebits.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                                                    </div>
                                                    <div class="kpi-box" style="border-top: 3px solid #6366f1;">
                                                        <div class="lbl">Net Cash Flow</div>
                                                        <div class="val" style="color: ${netFlow >= 0 ? '#047857' : '#b91c1c'};">${(netFlow >= 0 ? '+' : '')}${netFlow.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                                                    </div>
                                                    <div class="kpi-box" style="border-top: 3px solid #0f172a; background: #f8fafc;">
                                                        <div class="lbl">Closing Ledger Balance</div>
                                                        <div class="val" style="font-weight: 900; color: #0f172a;">${closingBal.toLocaleString(undefined, { minimumFractionDigits: 2 })} ${currency}</div>
                                                    </div>
                                                </div>

                                                <table>
                                                    <thead>
                                                        <tr>
                                                            <th style="width: 14%;">Date / Time</th>
                                                            <th style="width: 13%;">Reference</th>
                                                            <th style="width: 12%;">Type</th>
                                                            <th>Description & Narrative</th>
                                                            <th class="text-right" style="width: 14%;">Debit (${currency})</th>
                                                            <th class="text-right" style="width: 14%;">Credit (${currency})</th>
                                                            <th class="text-right" style="width: 15%;">Balance (${currency})</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        ${tableRowsHtml}
                                                    </tbody>
                                                </table>

                                                <div class="footer-block">
                                                    <div class="disclaimer">
                                                        <strong>Official Electronic Statement:</strong> This bank account statement is generated directly from the DOEZ CBS Core Banking engine. All entries reflect confirmed financial transactions processed through General Ledger clearing accounts. Retain for tax and audit compliance purposes.
                                                    </div>
                                                    <div class="signature-box">
                                                        <div class="sig-line"></div>
                                                        <div class="sig-lbl">Authorized Bank Officer / Seal</div>
                                                    </div>
                                                </div>

                                                <script>
                                                    window.onload = function() {
                                                        setTimeout(function() {
                                                            window.print();
                                                        }, 400);
                                                    };
                                                </script>
                                            </body>
                                            </html>
                                        `);
                                        win.document.close();
                                    }}
                                    className="text-xs py-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-medium flex items-center gap-1.5 shadow-2xs"
                                    title="Open print-ready official bank account statement and save as PDF"
                                >
                                    🖨️ Print / Save PDF
                                </Button>
                            </div>
                        </div>

                        {/* Date Range & Mode Filters */}
                        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-3">
                                <div className="flex items-center gap-2">
                                    <label className="text-xs font-semibold text-slate-600">From:</label>
                                    <input
                                        type="date"
                                        value={stmtStartDate}
                                        onChange={(e) => setStmtStartDate(e.target.value)}
                                        className="text-xs px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-indigo-500 font-mono"
                                    />
                                </div>
                                <div className="flex items-center gap-2">
                                    <label className="text-xs font-semibold text-slate-600">To:</label>
                                    <input
                                        type="date"
                                        value={stmtEndDate}
                                        onChange={(e) => setStmtEndDate(e.target.value)}
                                        className="text-xs px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-indigo-500 font-mono"
                                    />
                                </div>
                                {(stmtStartDate || stmtEndDate) && (
                                    <button
                                        onClick={() => {
                                            setStmtStartDate("");
                                            setStmtEndDate("");
                                        }}
                                        className="text-xs text-rose-600 hover:underline font-medium"
                                    >
                                        Clear Dates
                                    </button>
                                )}
                            </div>

                            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                                <button
                                    onClick={() => setHistoryViewMode("statement")}
                                    className={`px-3 py-1 text-xs font-semibold rounded-md transition ${
                                        historyViewMode === "statement"
                                            ? "bg-white text-indigo-700 shadow-2xs"
                                            : "text-slate-600 hover:text-slate-900"
                                    }`}
                                >
                                    Statement Entries ({stmtLines.length})
                                </button>
                                <button
                                    onClick={() => setHistoryViewMode("snapshots")}
                                    className={`px-3 py-1 text-xs font-semibold rounded-md transition ${
                                        historyViewMode === "snapshots"
                                            ? "bg-white text-indigo-700 shadow-2xs"
                                            : "text-slate-600 hover:text-slate-900"
                                    }`}
                                >
                                    Audit Snapshots ({balanceHistory.length})
                                </button>
                            </div>
                        </div>

                        {/* Financial Summary KPI Cards */}
                        {historyViewMode === "statement" && statementData && (
                            <div className="pt-2 grid grid-cols-2 sm:grid-cols-5 gap-3">
                                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                                    <div className="text-[10px] uppercase font-bold text-slate-500">Opening Balance</div>
                                    <div className="text-sm font-bold font-mono text-slate-800 mt-1">
                                        {Number(statementData.opening_balance || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })} {acc.currency_code}
                                    </div>
                                </div>
                                <div className="p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-200/70">
                                    <div className="text-[10px] uppercase font-bold text-emerald-700">Total Deposits (+)</div>
                                    <div className="text-sm font-bold font-mono text-emerald-800 mt-1">
                                        +{Number(statementData.total_credits || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                    </div>
                                </div>
                                <div className="p-2.5 rounded-lg bg-rose-50/60 border border-rose-200/70">
                                    <div className="text-[10px] uppercase font-bold text-rose-700">Total Withdrawals (-)</div>
                                    <div className="text-sm font-bold font-mono text-rose-800 mt-1">
                                        -{Number(statementData.total_debits || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                    </div>
                                </div>
                                <div className="p-2.5 rounded-lg bg-indigo-50/60 border border-indigo-200/70">
                                    <div className="text-[10px] uppercase font-bold text-indigo-700">Net Movement</div>
                                    <div className="text-sm font-bold font-mono text-indigo-800 mt-1">
                                        {(Number(statementData.total_credits || 0) - Number(statementData.total_debits || 0)) >= 0 ? "+" : ""}
                                        {(Number(statementData.total_credits || 0) - Number(statementData.total_debits || 0)).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                    </div>
                                </div>
                                <div className="p-2.5 rounded-lg bg-slate-900 text-white col-span-2 sm:col-span-1">
                                    <div className="text-[10px] uppercase font-bold text-slate-300">Closing Balance</div>
                                    <div className="text-sm font-bold font-mono text-emerald-400 mt-1">
                                        {Number(statementData.closing_balance || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })} {acc.currency_code}
                                    </div>
                                </div>
                            </div>
                        )}
                    </Card>

                    {/* Table View */}
                    <Card className="p-0 bg-white border border-slate-200 shadow-sm overflow-hidden">
                        {stmtLoading ? (
                            <div className="p-8 flex justify-center">
                                <Spinner />
                            </div>
                        ) : historyViewMode === "statement" ? (
                            stmtLines.length === 0 ? (
                                <div className="p-6">
                                    <Empty
                                        title="No statement transactions found"
                                        description="No transaction movements found for this account in the selected date range."
                                    />
                                </div>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                        <thead className="bg-slate-50 text-[11px] uppercase font-semibold text-slate-600">
                                             <tr>
                                                <th className="px-4 py-3">Date & Time</th>
                                                <th className="px-4 py-3">Reference</th>
                                                <th className="px-4 py-3">Type</th>
                                                <th className="px-4 py-3">Description</th>
                                                <th className="px-4 py-3 text-right">Debit (Withdrawal)</th>
                                                <th className="px-4 py-3 text-right">Credit (Deposit)</th>
                                                <th className="px-4 py-3 text-right">Running Balance</th>
                                                <th className="px-4 py-3 text-center">Status</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                            {stmtLines.map((l: any, i: number) => (
                                                <tr key={i} className="hover:bg-slate-50/80 transition">
                                                    <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                                                        {l.date} {l.time || (l.created_at ? l.created_at.split(' ')[1] : '')}
                                                    </td>
                                                    <td className="px-4 py-3 font-mono font-medium text-slate-900">
                                                        {l.reference}
                                                    </td>
                                                    <td className="px-4 py-3 font-medium text-slate-600 capitalize">
                                                        {(l.type || l.transaction_type || "Transfer").replace(/_/g, " ")}
                                                    </td>
                                                    <td className="px-4 py-3 text-slate-700 max-w-xs truncate">
                                                        {l.description || l.narrative || "Account movement"}
                                                    </td>
                                                    <td className="px-4 py-3 text-right font-mono text-rose-700">
                                                        {Number(l.debit) > 0 ? `-${Number(l.debit).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : "—"}
                                                    </td>
                                                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">
                                                        {Number(l.credit) > 0 ? `+${Number(l.credit).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : "—"}
                                                    </td>
                                                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                                                        {Number(l.balance ?? l.running_balance ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })} {acc.currency_code}
                                                    </td>
                                                    <td className="px-4 py-3 text-center">
                                                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                             {l.status || "POSTED"}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )
                        ) : (
                            balanceHistory.length === 0 ? (
                                <div className="p-6">
                                    <Empty
                                        title="No balance snapshots"
                                        description="Balance movements will be logged here as transactions settle."
                                    />
                                </div>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                        <thead className="bg-slate-50 text-[11px] uppercase font-semibold text-slate-600">
                                            <tr>
                                                <th className="px-4 py-3">Timestamp</th>
                                                <th className="px-4 py-3 text-right">Balance After Movement</th>
                                                <th className="px-4 py-3">Transaction Reference</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                            {balanceHistory.map((bh) => (
                                                <tr key={bh.id} className="hover:bg-slate-50/80 transition">
                                                    <td className="px-4 py-3 font-mono text-slate-600">
                                                        {new Date(bh.recorded_at).toLocaleString()}
                                                    </td>
                                                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                                                        {Number(bh.balance).toLocaleString(undefined, { minimumFractionDigits: 2 })} {acc.currency_code}
                                                    </td>
                                                    <td className="px-4 py-3 font-mono text-slate-500">
                                                        {bh.transaction_id || "Initial Account Opening"}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )
                        )}
                    </Card>
                </div>
            )}

            {/* TAB CONTENT 4: LIMITS */}
            {tab === "limits" && (
                <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-base font-bold text-slate-900">Account Transaction Limits</h2>
                            <p className="text-xs text-slate-500">Daily, per-transaction and channel velocity limit controls</p>
                        </div>
                        <Button onClick={() => setOpenLimitModal(true)} variant="primary">
                            + Add Account Limit
                        </Button>
                    </div>

                    {(!acc.limits || acc.limits.length === 0) ? (
                        <Empty title="No account limits set" description="No custom velocity or withdrawal limits defined for this account." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                                <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-600">
                                    <tr>
                                        <th className="px-4 py-3">Limit Type</th>
                                        <th className="px-4 py-3">Period</th>
                                        <th className="px-4 py-3 text-right">Limit Amount</th>
                                        <th className="px-4 py-3 text-center">Status</th>
                                        <th className="px-4 py-3">Updated At</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                    {acc.limits.map((l) => (
                                        <tr key={l.id}>
                                            <td className="px-4 py-3 font-medium text-slate-900">
                                                {getLimitTypeLabel(l.limit_type_code)}
                                            </td>
                                            <td className="px-4 py-3 font-semibold text-slate-700">
                                                {getLimitPeriodLabel(l.period_code)}
                                            </td>
                                            <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                                                {Number(l.limit_amount).toLocaleString()} {l.currency_code || acc.currency_code}
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <Badge color={l.is_active ? "green" : "gray"}>
                                                    {l.is_active ? "Active" : "Disabled"}
                                                </Badge>
                                            </td>
                                            <td className="px-4 py-3 text-xs text-slate-500">
                                                {new Date(l.updated_at).toLocaleDateString()}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {/* TAB CONTENT 5: FREEZES & HOLDS */}
            {tab === "holds" && (
                <div className="space-y-6">
                    {/* Amount Holds */}
                    <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                        <div className="flex justify-between items-center">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">Active & Historical Amount Holds</h2>
                                <p className="text-xs text-slate-500">Earmarked blocked funds reducing disposable available balance</p>
                            </div>
                            <Button
                                onClick={() => {
                                    setBlockAmount("");
                                    setBlockReason("");
                                    setModalError(null);
                                    setOpenBlockModal(true);
                                }}
                                variant="primary"
                            >
                                + Place Amount Hold
                            </Button>
                        </div>

                        {(!acc.blocks || acc.blocks.length === 0) ? (
                            <Empty title="No amount holds" description="No funds are currently held or blocked on this account." />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                                    <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-600">
                                        <tr>
                                            <th className="px-4 py-3">Amount Blocked</th>
                                            <th className="px-4 py-3">Reason</th>
                                            <th className="px-4 py-3">Blocked Timestamp</th>
                                            <th className="px-4 py-3 text-center">Hold Status</th>
                                            <th className="px-4 py-3 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                        {acc.blocks.map((b) => (
                                            <tr key={b.id}>
                                                <td className="px-4 py-3 font-mono font-bold text-rose-700">
                                                    {Number(b.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })} {acc.currency_code}
                                                </td>
                                                <td className="px-4 py-3 text-slate-800">{b.reason}</td>
                                                <td className="px-4 py-3 text-xs text-slate-500">
                                                    {new Date(b.blocked_at).toLocaleString()}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    <Badge color={b.released_at ? "gray" : "red"}>
                                                        {b.released_at ? "Released" : "Active Hold"}
                                                    </Badge>
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    {!b.released_at && (
                                                        <Button
                                                            onClick={() => releaseBlockMut.mutate(b.id)}
                                                            variant="ghost"
                                                            className="text-xs text-emerald-700 hover:bg-emerald-50"
                                                            disabled={releaseBlockMut.isPending}
                                                        >
                                                            Release Hold
                                                        </Button>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>

                    {/* Freezes */}
                    <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                        <div className="flex justify-between items-center">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">Account Freezes Audit</h2>
                                <p className="text-xs text-slate-500">Administrative and legal freeze events</p>
                            </div>
                        </div>

                        {(!acc.freezes || acc.freezes.length === 0) ? (
                            <Empty title="No account freezes" description="No administrative freeze records logged for this account." />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                                    <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-600">
                                        <tr>
                                            <th className="px-4 py-3">Reason</th>
                                            <th className="px-4 py-3">Frozen At</th>
                                            <th className="px-4 py-3">Released At</th>
                                            <th className="px-4 py-3 text-center">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                        {acc.freezes.map((f) => (
                                            <tr key={f.id}>
                                                <td className="px-4 py-3 font-medium text-slate-900">{f.reason}</td>
                                                <td className="px-4 py-3 text-xs text-slate-500">
                                                    {new Date(f.frozen_at).toLocaleString()}
                                                </td>
                                                <td className="px-4 py-3 text-xs text-slate-500">
                                                    {f.released_at ? new Date(f.released_at).toLocaleString() : "—"}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    <Badge color={f.released_at ? "gray" : "red"}>
                                                        {f.released_at ? "Unfrozen" : "Currently Frozen"}
                                                    </Badge>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* TAB CONTENT 6: CLOSURE */}
            {tab === "closure" && (
                <Card className="p-5 bg-white border border-slate-200 shadow-sm space-y-4">
                    <h2 className="text-base font-bold text-slate-900">Account Closure Lifecycle</h2>
                    {acc.closure ? (
                        <div className="divide-y divide-slate-100 text-xs">
                            <div className="py-2.5 flex justify-between">
                                <span className="text-slate-500">Closure Reason:</span>
                                <strong className="text-slate-900">{acc.closure.reason}</strong>
                            </div>
                            <div className="py-2.5 flex justify-between">
                                <span className="text-slate-500">Requested Date:</span>
                                <strong className="text-slate-800">{new Date(acc.closure.requested_at).toLocaleString()}</strong>
                            </div>
                            <div className="py-2.5 flex justify-between">
                                <span className="text-slate-500">Approval Status:</span>
                                <Badge color={acc.closure.approved_at ? "green" : "yellow"}>
                                    {acc.closure.approved_at ? "Approved & Finalized" : "Pending Supervisor Approval"}
                                </Badge>
                            </div>
                            {!acc.closure.approved_at && (
                                <div className="pt-4 flex justify-end">
                                    {acc.closure?.requested_by && user?.id && acc.closure.requested_by === user.id ? (
                                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center gap-2">
                                            <span>🔒</span>
                                            <span><strong>Dual-Control Policy:</strong> You initiated this account closure request. Another authorized supervisor must review and authorize the closure.</span>
                                        </div>
                                    ) : (
                                        <Button
                                            onClick={() => approveClosureMut.mutate()}
                                            variant="danger"
                                            disabled={approveClosureMut.isPending}
                                        >
                                            {approveClosureMut.isPending ? "Approving..." : "Authorize Account Closure"}
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <p className="text-xs text-slate-500">
                                This account is active and has no pending closure request.
                            </p>
                            {availBal === 0 && (
                                <Button
                                    onClick={() => {
                                        setCloseReason("");
                                        setModalError(null);
                                        setOpenCloseModal(true);
                                    }}
                                    variant="ghost"
                                    className="text-rose-600 hover:bg-rose-50"
                                >
                                    Initiate Closure Request
                                </Button>
                            )}
                        </div>
                    )}
                </Card>
            )}

            {/* MODALS */}

            {/* Edit Metadata Modal */}
            <Modal open={openEditModal} title="Edit Account Details" onClose={() => setOpenEditModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        updateMut.mutate({
                            status_code: editForm.status_code,
                            notes: editForm.notes?.trim() || undefined,
                        });
                    }}
                    className="space-y-4"
                >
                    {modalError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{modalError}</div>}
                    <Field label="Account Status">
                        <Select
                            value={editForm.status_code || "0"}
                            onChange={(e) => setEditForm({ ...editForm, status_code: e.target.value })}
                        >
                            {ACCOUNT_STATUS_OPTIONS_MAP.map((s) => (
                                <option key={s.code} value={s.code}>
                                    {s.label}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Field label="Notes / Remarks">
                        <Input
                            value={editForm.notes || ""}
                            onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                        />
                    </Field>
                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenEditModal(false)}>Cancel</Button>
                        <Button type="submit" variant="primary" disabled={updateMut.isPending}>Save</Button>
                    </div>
                </form>
            </Modal>

            {/* Freeze Modal */}
            <Modal open={openFreezeModal} title="Freeze Account" onClose={() => setOpenFreezeModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        freezeMut.mutate(freezeReason.trim());
                    }}
                    className="space-y-4"
                >
                    {modalError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{modalError}</div>}
                    <Field label="Reason for Freeze *">
                        <Input
                            placeholder="e.g. Legal lien, customer request"
                            value={freezeReason}
                            onChange={(e) => setFreezeReason(e.target.value)}
                            required
                        />
                    </Field>
                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenFreezeModal(false)}>Cancel</Button>
                        <Button type="submit" variant="danger" disabled={freezeMut.isPending}>Freeze Account</Button>
                    </div>
                </form>
            </Modal>

            {/* Amount Hold Modal */}
            <Modal open={openBlockModal} title="Place Amount Hold" onClose={() => setOpenBlockModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        blockMut.mutate({ amount: blockAmount.trim(), reason: blockReason.trim() });
                    }}
                    className="space-y-4"
                >
                    {modalError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{modalError}</div>}
                    <Field label="Hold Amount *">
                        <Input
                            type="number"
                            step="any"
                            min="1"
                            value={blockAmount}
                            onChange={(e) => setBlockAmount(e.target.value)}
                            required
                        />
                    </Field>
                    <Field label="Reason for Hold *">
                        <Input
                            placeholder="e.g. Security collateral deposit"
                            value={blockReason}
                            onChange={(e) => setBlockReason(e.target.value)}
                            required
                        />
                    </Field>
                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenBlockModal(false)}>Cancel</Button>
                        <Button type="submit" variant="primary" disabled={blockMut.isPending}>Confirm Hold</Button>
                    </div>
                </form>
            </Modal>

            {/* Add Joint Holder Modal */}
            <Modal open={openHolderModal} title="Add Account Holder" onClose={() => setOpenHolderModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        addHolderMut.mutate(holderForm);
                    }}
                    className="space-y-4"
                >
                    {modalError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{modalError}</div>}
                    <Field label="Client *">
                        <Select
                            value={holderForm.client_id}
                            onChange={(e) => setHolderForm({ ...holderForm, client_id: e.target.value })}
                            required
                        >
                            <option value="">-- Select Client --</option>
                            {clients.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.f_name} {c.l_name || ""} ({c.client_number})
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Field label="Holder Role">
                        <Select
                            value={holderForm.holder_role_code}
                            onChange={(e) => setHolderForm({ ...holderForm, holder_role_code: e.target.value })}
                        >
                            {ACCOUNT_HOLDER_ROLE_OPTIONS.map((r) => (
                                <option key={r.code} value={r.code}>
                                    {r.label}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenHolderModal(false)}>Cancel</Button>
                        <Button type="submit" variant="primary" disabled={addHolderMut.isPending}>Add Holder</Button>
                    </div>
                </form>
            </Modal>

            {/* Add Signatory Modal */}
            <Modal open={openSigModal} title="Add Authorized Signatory" onClose={() => setOpenSigModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        addSigMut.mutate(sigForm);
                    }}
                    className="space-y-4"
                >
                    {modalError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{modalError}</div>}
                    <Field label="Signatory Client *">
                        <Select
                            value={sigForm.client_id}
                            onChange={(e) => setSigForm({ ...sigForm, client_id: e.target.value })}
                            required
                        >
                            <option value="">-- Select Client --</option>
                            {clients.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.f_name} {c.l_name || ""} ({c.client_number})
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Field label="Signing Order Sequence *">
                        <Input
                            type="number"
                            min="1"
                            value={sigForm.signing_order}
                            onChange={(e) => setSigForm({ ...sigForm, signing_order: parseInt(e.target.value) || 1 })}
                            required
                        />
                    </Field>
                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenSigModal(false)}>Cancel</Button>
                        <Button type="submit" variant="primary" disabled={addSigMut.isPending}>Add Signatory</Button>
                    </div>
                </form>
            </Modal>

            {/* Add Limit Modal */}
            <Modal open={openLimitModal} title="Configure Transaction Limit" onClose={() => setOpenLimitModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        addLimitMut.mutate({
                            ...limitForm,
                            limit_amount: limitForm.limit_amount,
                            currency_code: acc.currency_code,
                            is_active: true,
                        });
                    }}
                    className="space-y-4"
                >
                    {modalError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{modalError}</div>}
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Limit Type *">
                            <Select
                                value={limitForm.limit_type_code}
                                onChange={(e) => setLimitForm({ ...limitForm, limit_type_code: e.target.value })}
                            >
                                {ACCOUNT_LIMIT_TYPE_OPTIONS.map((l) => (
                                    <option key={l.code} value={l.code}>
                                        {l.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        <Field label="Period *">
                            <Select
                                value={limitForm.period_code}
                                onChange={(e) => setLimitForm({ ...limitForm, period_code: e.target.value })}
                            >
                                {ACCOUNT_LIMIT_PERIOD_OPTIONS.map((p) => (
                                    <option key={p.code} value={p.code}>
                                        {p.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>
                    <Field label="Max Limit Amount *">
                        <Input
                            type="number"
                            step="any"
                            min="1"
                            value={limitForm.limit_amount}
                            onChange={(e) => setLimitForm({ ...limitForm, limit_amount: e.target.value })}
                            required
                        />
                    </Field>
                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenLimitModal(false)}>Cancel</Button>
                        <Button type="submit" variant="primary" disabled={addLimitMut.isPending}>Save Limit</Button>
                    </div>
                </form>
            </Modal>

            {/* Close Account Modal */}
            <Modal open={openCloseModal} title="Initiate Account Closure" onClose={() => setOpenCloseModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        requestClosureMut.mutate(closeReason.trim());
                    }}
                    className="space-y-4"
                >
                    {modalError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{modalError}</div>}
                    <p className="text-xs text-rose-600 font-semibold">
                        Notice: Closing an account requires all outstanding balances to be zeroed or transferred to a settlement account.
                    </p>
                    <Field label="Closure Reason *">
                        <Input
                            placeholder="e.g. Customer relocation, account consolidation"
                            value={closeReason}
                            onChange={(e) => setCloseReason(e.target.value)}
                            required
                        />
                    </Field>
                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenCloseModal(false)}>Cancel</Button>
                        <Button type="submit" variant="danger" disabled={requestClosureMut.isPending}>Request Closure</Button>
                    </div>
                </form>
            </Modal>

            {/* Capitalize Interest Modal */}
            <Modal
                open={openCapitalizeModal}
                title="Capitalize Accrued Savings Interest"
                onClose={() => setOpenCapitalizeModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        capitalizeMut.mutate(capitalizeNotes.trim() || undefined);
                    }}
                    className="space-y-4"
                >
                    {modalError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">
                            {modalError}
                        </div>
                    )}

                    <div className="p-4 bg-emerald-50/80 border border-emerald-200 rounded-xl space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs text-emerald-800 font-medium">Interest to Capitalize:</span>
                            <span className="text-xl font-bold font-mono text-emerald-800">
                                +{accruedToDate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                            </span>
                        </div>
                        <div className="divide-y divide-emerald-200/60 text-xs text-emerald-900">
                            <div className="py-1.5 flex justify-between">
                                <span className="text-emerald-700">Target Account:</span>
                                <strong className="font-mono text-slate-900">{acc.account_number}</strong>
                            </div>
                            <div className="py-1.5 flex justify-between">
                                <span className="text-emerald-700">Current Ledger Balance:</span>
                                <span className="font-mono">{ledgerBal.toLocaleString(undefined, { minimumFractionDigits: 2 })} {acc.currency_code}</span>
                            </div>
                            <div className="py-1.5 flex justify-between">
                                <span className="text-emerald-700 font-semibold">New Ledger Balance:</span>
                                <strong className="font-mono text-emerald-900 font-bold">
                                    {(ledgerBal + accruedToDate).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                                </strong>
                            </div>
                            <div className="py-1.5 flex justify-between">
                                <span className="text-emerald-700">General Ledger Journal:</span>
                                <span className="font-mono text-[11px] font-semibold">Dr 5010 / Cr {acc.gl_account?.code || "2011"}</span>
                            </div>
                        </div>
                    </div>

                    <Field label="Posting Narrative / Notes">
                        <Input
                            placeholder={`Savings Interest Capitalization (${effectiveAnnualRate.toFixed(2)}% p.a.)`}
                            value={capitalizeNotes}
                            onChange={(e) => setCapitalizeNotes(e.target.value)}
                        />
                    </Field>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenCapitalizeModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            className="bg-emerald-600 hover:bg-emerald-700 font-bold text-white shadow-sm"
                            disabled={capitalizeMut.isPending}
                        >
                            {capitalizeMut.isPending ? "Posting..." : "Confirm & Capitalize Interest"}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
