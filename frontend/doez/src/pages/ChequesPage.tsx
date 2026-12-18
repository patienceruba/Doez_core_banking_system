import React, { useEffect, useState } from "react";
import { api, formatErrorMessage } from "../api/client";
import { ChequesAPI } from "../api/cheques";
import { feesApi, type FeeCalculationResponse } from "../api/fees";
import type {
    ChequeBook,
    ChequeBookRequest,
    ChequeLeaf,
    ChequeReport,
    ChequeStopPayment,
    ChequeSummary,
} from "../api/cheques";
import { useLanguage } from "../context";

interface AccountOption {
    id: string;
    account_number: string;
    account_name?: string;
    currency?: string;
    currency_code?: string;
}

const STATUS_BADGE: Record<string, string> = {
    REQUESTED: "bg-sky-50 text-sky-700 border-sky-200",
    REGISTERED: "bg-indigo-50 text-accent border-indigo-200",
    ISSUED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
    ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
    EXHAUSTED: "bg-paper-3 text-ink-2 border-rule",
    UNUSED: "bg-paper-3 text-ink-2 border-rule",
    PRESENTED: "bg-amber-50 text-amber-700 border-amber-200",
    CLEARED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    BOUNCED: "bg-rose-50 text-rose-700 border-rose-200",
    STOPPED: "bg-orange-50 text-orange-700 border-orange-200",
    RELEASED: "bg-paper-3 text-ink-2 border-rule",
};

export const ChequesPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
    const [tab, setTab] = useState<"requests" | "books" | "leaves" | "stops" | "reports">("requests");
    const [summary, setSummary] = useState<ChequeSummary | null>(null);
    const [requests, setRequests] = useState<ChequeBookRequest[]>([]);
    const [books, setBooks] = useState<ChequeBook[]>([]);
    const [leaves, setLeaves] = useState<ChequeLeaf[]>([]);
    const [stops, setStops] = useState<ChequeStopPayment[]>([]);
    const [report, setReport] = useState<ChequeReport | null>(null);
    const [accounts, setAccounts] = useState<AccountOption[]>([]);
    const [selectedBookId, setSelectedBookId] = useState<string>("");
    const [leafSearch, setLeafSearch] = useState("");
    const [leafStatusFilter, setLeafStatusFilter] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    // 1. Request Cheque form (number of pages)
    const [reqAccountId, setReqAccountId] = useState("");
    const [reqPages, setReqPages] = useState(25);
    const [screenMode, setScreenMode] = useState<"list" | "form">("list");
    const [reqNotes, setReqNotes] = useState("");
    const [reqWaiveFee, setReqWaiveFee] = useState(false);
    const [reqFeeCalc, setReqFeeCalc] = useState<FeeCalculationResponse | null>(null);

    // 2. Register Cheque form (From - To)
    const [regRequestId, setRegRequestId] = useState("");
    const [regAccountId, setRegAccountId] = useState("");
    const [regBookNumber, setRegBookNumber] = useState("");
    const [regFromLeaf, setRegFromLeaf] = useState("100001");
    const [regToLeaf, setRegToLeaf] = useState("100025");

    // 4. Reports filters
    const [repAccountId, setRepAccountId] = useState("");
    const [repFromDate, setRepFromDate] = useState("");
    const [repToDate, setRepToDate] = useState("");
    const [repLeafStatus, setRepLeafStatus] = useState("");

    // Present Cheque form
    const [presentLeafId, setPresentLeafId] = useState("");
    const [presentPayee, setPresentPayee] = useState("");
    const [presentAmount, setPresentAmount] = useState("");
    const [clearingType, setClearingType] = useState<"INWARD" | "OUTWARD" | "INTERNAL">("INWARD");

    // Stop Payment form
    const [stopAccountId, setStopAccountId] = useState("");
    const [stopLeafNumber, setStopLeafNumber] = useState("");
    const [stopReason, setStopReason] = useState("");

    const loadAll = async () => {
        setLoading(true);
        setError(null);
        try {
            const [sumRes, reqRes, booksRes, leavesRes, stopsRes, repRes, accRes] = await Promise.all([
                ChequesAPI.getSummary(),
                ChequesAPI.listRequests(),
                ChequesAPI.listBooks(),
                ChequesAPI.listLeaves({
                    status: leafStatusFilter || undefined,
                    search: leafSearch || undefined,
                }),
                ChequesAPI.listStopPayments(),
                ChequesAPI.getReports({
                    account_id: repAccountId || undefined,
                    from_date: repFromDate || undefined,
                    to_date: repToDate || undefined,
                    status: repLeafStatus || undefined,
                }),
                api.get("/accounts").then((r) => (Array.isArray(r.data) ? r.data : r.data?.items || [])),
            ]);
            setSummary(sumRes);
            setRequests(reqRes);
            setBooks(booksRes);
            setLeaves(leavesRes);
            setStops(stopsRes);
            setReport(repRes);
            setAccounts(accRes);
            if (!reqAccountId && accRes.length > 0) setReqAccountId(accRes[0].id);
            if (!regAccountId && accRes.length > 0) setRegAccountId(accRes[0].id);
            if (!stopAccountId && accRes.length > 0) setStopAccountId(accRes[0].id);
        } catch (err: any) {
            setError(formatErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, [leafStatusFilter]);

    useEffect(() => {
        if (!reqAccountId) return;
        const acc = accounts.find((a) => a.id === reqAccountId);
        const curr = acc?.currency_code || acc?.currency || "RWF";
        feesApi
            .calculate({
                amount: reqPages,
                category_code: "CHEQUE_SERVICE",
                fee_definition_code: "CHEQUE_BOOK_REQUEST_FEE",
                currency_code: curr,
            })
            .then(setReqFeeCalc)
            .catch(() => setReqFeeCalc(null));
    }, [reqAccountId, reqPages, accounts]);

    const handleCreateRequest = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!reqAccountId) return;
        setError(null);
        setNotice(null);
        try {
            const created = await ChequesAPI.createRequest({
                account_id: reqAccountId,
                requested_pages: Number(reqPages),
                notes: reqNotes || undefined,
                waive_fee: reqWaiveFee,
            });
            const feeTxt = Number(created.fee_amount || 0) > 0
                ? ` Fee collected: ${Number(created.fee_amount).toLocaleString()} ${created.currency}.`
                : created.fee_waived ? " Fee waived." : "";
            setNotice(`Cheque request ${created.request_number} submitted for ${created.requested_pages} pages.${feeTxt}`);
            setReqNotes("");
            setReqWaiveFee(false);
            await loadAll();
        } catch (err: any) {
            setError(formatErrorMessage(err));
        }
    };

    const handleSelectRequestToRegister = (reqItem: ChequeBookRequest) => {
        setRegRequestId(reqItem.id);
        setRegAccountId(reqItem.account_id);
        const startNum = Number(regFromLeaf) || 100001;
        setRegFromLeaf(String(startNum));
        setRegToLeaf(String(startNum + reqItem.requested_pages - 1));
        setTab("books");
    };

    const handleRegisterBook = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setNotice(null);
        try {
            const created = await ChequesAPI.registerBook({
                request_id: regRequestId || undefined,
                account_id: regRequestId ? undefined : regAccountId,
                start_leaf_number: Number(regFromLeaf),
                end_leaf_number: Number(regToLeaf),
                book_number: regBookNumber || undefined,
            });
            setNotice(
                `Registered cheque book ${created.book_number} (from ${created.start_leaf_number} to ${created.end_leaf_number}, ${created.total_leaves} pages). Ready to issue.`
            );
            setRegRequestId("");
            setRegBookNumber("");
            await loadAll();
        } catch (err: any) {
            setError(formatErrorMessage(err));
        }
    };

    const handleIssueRegisteredBook = async (book: ChequeBook) => {
        const collectedBy = window.prompt(
            `Issue cheque book ${book.book_number} (${book.start_leaf_number}–${book.end_leaf_number}) to customer.\nCollected by (optional):`,
            ""
        );
        if (collectedBy === null) return;
        setError(null);
        setNotice(null);
        try {
            const issued = await ChequesAPI.issueRegisteredBook(book.id, {
                collected_by: collectedBy || undefined,
            });
            setNotice(`Issued cheque book ${issued.book_number} to customer (ACTIVE).`);
            await loadAll();
        } catch (err: any) {
            setError(formatErrorMessage(err));
        }
    };

    const handleExportReportCsv = () => {
        if (!report) return;
        const rows = [
            ["Leaf #", "Book ID", "Status", "Clearing Type", "Payee", "Amount", "Currency", "Presented Date", "Cleared Date", "Reference"],
            ...report.leaves.map((l) => [
                l.leaf_number,
                l.cheque_book_id,
                l.status,
                l.clearing_type || "",
                l.payee_name || "",
                l.amount ?? "",
                l.currency || "",
                l.presented_date || "",
                l.cleared_date || "",
                l.reference_number || "",
            ]),
        ];
        const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `cheque_report_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const handlePresentLeaf = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!presentLeafId || !presentPayee || !presentAmount) return;
        setError(null);
        setNotice(null);
        try {
            const updated = await ChequesAPI.presentLeaf({
                cheque_leaf_id: presentLeafId,
                payee_name: presentPayee,
                amount: Number(presentAmount),
                clearing_type: clearingType,
            });
            setNotice(`Cheque leaf #${updated.leaf_number} presented for ${updated.payee_name}`);
            setPresentLeafId("");
            setPresentPayee("");
            setPresentAmount("");
            await loadAll();
        } catch (err: any) {
            setError(formatErrorMessage(err));
        }
    };

    const handleClear = async (leaf: ChequeLeaf) => {
        setError(null);
        setNotice(null);
        try {
            await ChequesAPI.clearLeaf(leaf.id);
            setNotice(`Cheque #${leaf.leaf_number} cleared and account debited.`);
            await loadAll();
        } catch (err: any) {
            setError(formatErrorMessage(err));
        }
    };

    const handleBounce = async (leaf: ChequeLeaf) => {
        const reason = window.prompt("Enter bounce reason (default: Insufficient Funds):", "Insufficient Funds");
        if (reason === null) return;
        setError(null);
        setNotice(null);
        try {
            await ChequesAPI.bounceLeaf(leaf.id, {
                bounce_reason_code: "INSUFFICIENT_FUNDS",
                bounce_reason: reason || "Insufficient Funds",
            });
            setNotice(`Cheque #${leaf.leaf_number} marked as BOUNCED.`);
            await loadAll();
        } catch (err: any) {
            setError(formatErrorMessage(err));
        }
    };

    const handleCreateStop = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!stopAccountId || !stopLeafNumber || !stopReason) return;
        setError(null);
        setNotice(null);
        try {
            await ChequesAPI.createStopPayment({
                account_id: stopAccountId,
                leaf_number: stopLeafNumber,
                reason: stopReason,
            });
            setNotice(`Stop-payment placed on leaf #${stopLeafNumber}`);
            setStopLeafNumber("");
            setStopReason("");
            await loadAll();
        } catch (err: any) {
            setError(formatErrorMessage(err));
        }
    };

    const handleReleaseStop = async (stopId: string) => {
        setError(null);
        setNotice(null);
        try {
            await ChequesAPI.releaseStopPayment(stopId);
            setNotice("Stop-payment instruction released.");
            await loadAll();
        } catch (err: any) {
            setError(formatErrorMessage(err));
        }
    };

    const displayedLeaves = selectedBookId
        ? leaves.filter((l) => l.cheque_book_id === selectedBookId)
        : leaves;

    return (
        <div className="p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-ink">{translate("Cheques & Clearing")}</h1>
                    <p className="text-sm text-muted">
                        {translate("Issue cheque books, present &amp; clear leaves, manage bounced cheques and stop-payment instructions.")}</p>
                </div>
                <button
                    onClick={loadAll}
                    disabled={loading}
                    className="px-4 py-2 text-sm font-medium rounded-lg border border-rule-2 bg-paper-2 hover:bg-paper-3"
                >
                    {loading ? translate("Refreshing...") : translate("Refresh")}
                </button>
            </div>

            {error && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                    {error}
                </div>
            )}
            {notice && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
                    {notice}
                </div>
            )}

            {/* KPI Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-4">
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{translate("Requests")}</div>
                    <div className="text-2xl font-bold text-sky-600 mt-1">{summary?.pending_requests ?? 0}</div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{translate("Registered")}</div>
                    <div className="text-2xl font-bold text-accent mt-1">{summary?.registered_books ?? 0}</div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{translate("Active Books")}</div>
                    <div className="text-2xl font-bold text-ink mt-1">{summary?.active_books ?? 0}</div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{translate("Unused Leaves")}</div>
                    <div className="text-2xl font-bold text-ink mt-1">{summary?.unused_leaves ?? 0}</div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{translate("Presented")}</div>
                    <div className="text-2xl font-bold text-amber-600 mt-1">{summary?.presented_leaves ?? 0}</div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{translate("Cleared")}</div>
                    <div className="text-2xl font-bold text-emerald-600 mt-1">{summary?.cleared_leaves ?? 0}</div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{translate("Bounced")}</div>
                    <div className="text-2xl font-bold text-rose-600 mt-1">{summary?.bounced_leaves ?? 0}</div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{translate("Stopped")}</div>
                    <div className="text-2xl font-bold text-orange-600 mt-1">{summary?.stopped_leaves ?? 0}</div>
                </div>
            </div>

            {/* Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-rule">
                {(
                    [
                        ["requests", "1. Cheque Requests"],
                        ["books", "2. Register & Issue"],
                        ["leaves", "3. Leaves & Clearing"],
                        ["stops", "4. Stop Payments"],
                        ["reports", "5. Cheque Reports"],
                    ] as const
                ).map(([key, label]) => (
                    <button
                        key={key}
                        onClick={() => {
                            setTab(key);
                            setScreenMode("list");
                        }}
                        className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
                            tab === key
                                ? "border-accent text-accent"
                                : "border-transparent text-muted hover:text-ink"
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {/* Tab 1: Request Cheque (Number of Pages) */}
            {tab === "requests" && (
                <div className="space-y-4">
                    {screenMode === "form" ? (
                    <form onSubmit={handleCreateRequest} className="bg-paper-2 rounded-card border border-rule shadow-card overflow-hidden">
                        {/* Form Header */}
                        <div className="px-6 py-4 border-b border-rule flex items-center justify-between gap-4 bg-paper-3/50">
                            <div>
                                <h2 className="font-display text-base font-semibold text-ink">{translate("Request Cheque Book")}</h2>
                                <p className="text-xs text-muted mt-0.5">
                                    {translate("Select the customer account, cheque book size, and verify applicable request tariff.")}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setScreenMode("list")}
                                className="px-3.5 py-2 rounded-lg border border-rule-2 bg-paper-2 hover:bg-paper-3 text-xs font-medium text-ink-2 transition-colors cursor-pointer shrink-0"
                            >
                                {translate("Back to Requests")}</button>
                        </div>

                        {/* Form Body: 2-Column Enterprise Layout */}
                        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                            {/* Left: Form Inputs */}
                            <div className="lg:col-span-8 space-y-5">
                                <div className="space-y-1.5">
                                    <label className="block text-xs font-semibold text-ink-2">{translate("Account")}</label>
                                    <select
                                        value={reqAccountId}
                                        onChange={(e) => setReqAccountId(e.target.value)}
                                        className="w-full h-10 rounded-lg border border-rule-2 bg-paper-2 text-ink px-3 text-sm focus-visible:outline-2 focus-visible:outline-focus"
                                        required
                                    >
                                        {accounts.map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.account_number} {a.account_name ? `(${a.account_name})` : translate("")} [{a.currency_code || a.currency || "RWF"}]
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-xs font-semibold text-ink-2">{translate("Number of Pages")}</label>
                                    <div className="grid grid-cols-4 gap-2.5">
                                        {[10, 25, 50, 100].map((p) => {
                                            const active = reqPages === p;
                                            return (
                                                <button
                                                    key={p}
                                                    type="button"
                                                    onClick={() => setReqPages(p)}
                                                    className={`h-10 rounded-lg border text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                                                        active
                                                            ? "bg-accent text-accent-ink border-accent"
                                                            : "bg-paper-2 text-ink-2 border-rule-2 hover:bg-paper-3 hover:text-ink"
                                                    }`}
                                                >
                                                    {p} {translate("Pages")}</button>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-xs font-semibold text-ink-2">{translate("Notes (optional)")}</label>
                                    <input
                                        type="text"
                                        placeholder={translate("Customer request or branch pickup instructions…")}
                                        value={reqNotes}
                                        onChange={(e) => setReqNotes(e.target.value)}
                                        className="w-full h-10 rounded-lg border border-rule-2 bg-paper-2 text-ink px-3 text-sm placeholder:text-muted focus-visible:outline-2 focus-visible:outline-focus"
                                    />
                                </div>
                            </div>

                            {/* Right: Tariff Summary Card */}
                            <div className="lg:col-span-4">
                                <div className="p-4 rounded-lg bg-paper-3 border border-rule space-y-3">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-semibold text-ink-2">{translate("Cheque Request Tariff")}</span>
                                        <span className="text-xs font-medium text-muted tabular-nums">{reqPages} {translate("leaves")}</span>
                                    </div>

                                    {reqFeeCalc ? (
                                        <>
                                            <div className="font-display text-2xl font-bold text-ink tabular-nums tracking-tight">
                                                {reqWaiveFee
                                                    ? translate("0.00")
                                                    : `${Number(reqFeeCalc.total_fee).toLocaleString()} ${reqFeeCalc.currency_code}`}
                                            </div>
                                            {reqWaiveFee && (
                                                <span className="inline-block text-xs font-medium text-warning bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded">
                                                    {translate("Fee waived")}</span>
                                            )}
                                            <p className="text-xs text-muted leading-relaxed pt-2 border-t border-rule">
                                                {reqFeeCalc.calculation_breakdown}
                                            </p>
                                            <label className="flex items-center gap-2 pt-2 border-t border-rule text-xs font-medium text-ink-2 cursor-pointer select-none">
                                                <input
                                                    type="checkbox"
                                                    checked={reqWaiveFee}
                                                    onChange={(e) => setReqWaiveFee(e.target.checked)}
                                                    className="w-4 h-4 rounded border-rule-2 text-accent"
                                                />
                                                <span>{translate("Waive request fee")}</span>
                                            </label>
                                        </>
                                    ) : (
                                        <p className="text-xs text-muted">
                                            {translate("Select an account to calculate applicable cheque book tariff.")}</p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Form Footer */}
                        <div className="px-6 py-4 border-t border-rule bg-paper-3/50 flex items-center justify-end gap-3">
                            <button
                                type="button"
                                onClick={() => setScreenMode("list")}
                                className="h-9 px-4 rounded-lg border border-rule-2 bg-paper-2 hover:bg-paper-3 text-xs font-medium text-ink-2 transition-colors cursor-pointer"
                            >
                                {translate("Cancel")}</button>
                            <button
                                type="submit"
                                className="h-9 px-5 rounded-lg bg-accent hover:bg-accent-hover text-accent-ink text-xs font-semibold transition-colors cursor-pointer"
                            >
                                {translate("Submit Cheque Request")}</button>
                        </div>
                    </form>
                    ) : (
                    <div className="bg-paper-2 rounded-card border border-rule overflow-hidden">
                        <div className="p-4 border-b border-rule flex items-center justify-between gap-3">
                            <span className="font-display font-semibold text-ink">
                                {translate("Cheque Book Requests (")}{requests.length})
                            </span>
                            <button
                                type="button"
                                onClick={() => setScreenMode("form")}
                                className="px-3.5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-accent-ink text-xs font-semibold cursor-pointer"
                            >
                                {translate("+ New Cheque Request")}</button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-paper-3 text-ink-2 text-xs ">
                                    <tr>
                                        <th className="px-4 py-3 text-left">{translate("Request #")}</th>
                                        <th className="px-4 py-3 text-left">{translate("Account")}</th>
                                        <th className="px-4 py-3 text-left">{translate("Pages")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Fee")}</th>
                                        <th className="px-4 py-3 text-left">{translate("Requested")}</th>
                                        <th className="px-4 py-3 text-left">{translate("Status")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Next Step")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {requests.map((r) => (
                                        <tr key={r.id} className="hover:bg-paper-3">
                                            <td className="px-4 py-3 font-medium text-ink">{r.request_number}</td>
                                            <td className="px-4 py-3 text-ink-2">{r.account_number}</td>
                                            <td className="px-4 py-3 text-ink-2 font-medium">{r.requested_pages}</td>
                                            <td className="px-4 py-3 text-right font-mono text-xs text-ink-2">
                                                {r.fee_waived ? translate("Waived") : Number(r.fee_amount || 0) > 0 ? `${Number(r.fee_amount).toLocaleString()} ${r.currency}` : translate("0")}
                                            </td>
                                            <td className="px-4 py-3 text-muted">{new Date(r.requested_at).toLocaleDateString()}</td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_BADGE[r.status] || ""}`}>
                                                    {r.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                {r.status === "REQUESTED" ? (
                                                    <button
                                                        onClick={() => handleSelectRequestToRegister(r)}
                                                        className="px-2.5 py-1 rounded bg-accent text-white text-xs hover:bg-accent-hover"
                                                    >
                                                        {translate("Register Range")}</button>
                                                ) : (
                                                    <span className="text-xs text-muted">
                                                        {r.status === "REGISTERED" ? translate("Ready to Issue") : translate("Completed")}
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                    {requests.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="px-4 py-8 text-center text-muted">
                                                {translate("No cheque book requests yet.")}</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                    )}
                </div>
            )}

            {/* Tab 2: Register Cheque (From-To) & Issue */}
            {tab === "books" && (
                <div className="space-y-4">
                    {screenMode === "form" ? (
                    <form onSubmit={handleRegisterBook} className="max-w-2xl bg-paper-2 p-6 rounded-card border border-rule space-y-4">
                        <div className="flex items-center justify-between gap-3 pb-3 border-b border-rule">
                            <h2 className="font-display font-semibold text-ink">{translate("Register Cheque Book (From, To)")}</h2>
                            <button
                                type="button"
                                onClick={() => setScreenMode("list")}
                                className="px-3 py-1.5 rounded-lg border border-rule-2 bg-paper-2 hover:bg-paper-3 text-xs font-medium text-ink-2 cursor-pointer"
                            >
                                {translate("Back to Cheque Books")}</button>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Linked Request (optional)")}</label>
                            <select
                                value={regRequestId}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    setRegRequestId(val);
                                    const found = requests.find((x) => x.id === val);
                                    if (found) {
                                        setRegAccountId(found.account_id);
                                        const start = Number(regFromLeaf) || 100001;
                                        setRegToLeaf(String(start + found.requested_pages - 1));
                                    }
                                }}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                            >
                                <option value="">{translate("Direct Registration (No Request)")}</option>
                                {requests
                                    .filter((r) => r.status === "REQUESTED")
                                    .map((r) => (
                                        <option key={r.id} value={r.id}>
                                            {r.request_number}, {r.account_number} ({r.requested_pages} {translate("pages)")}</option>
                                    ))}
                            </select>
                        </div>
                        {!regRequestId && (
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Account")}</label>
                                <select
                                    value={regAccountId}
                                    onChange={(e) => setRegAccountId(e.target.value)}
                                    className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                    required
                                >
                                    {accounts.map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} {a.account_name ? `— ${a.account_name}` : translate("")} ({a.currency_code || a.currency || "RWF"})
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Book Number (optional)")}</label>
                            <input
                                type="text"
                                placeholder={translate("Auto-generated if blank")}
                                value={regBookNumber}
                                onChange={(e) => setRegBookNumber(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Cheque # From")}</label>
                                <input
                                    type="number"
                                    min={1}
                                    value={regFromLeaf}
                                    onChange={(e) => setRegFromLeaf(e.target.value)}
                                    className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Cheque # To")}</label>
                                <input
                                    type="number"
                                    min={1}
                                    value={regToLeaf}
                                    onChange={(e) => setRegToLeaf(e.target.value)}
                                    className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                    required
                                />
                            </div>
                        </div>
                        <div className="text-xs text-muted">
                            {translate("Total Pages:")}{translate(" ")}
                            <span className="font-semibold text-ink">
                                {Number(regToLeaf) >= Number(regFromLeaf) ? Number(regToLeaf) - Number(regFromLeaf) + 1 : 0}
                            </span>
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-accent text-accent-ink text-sm font-medium hover:bg-accent-hover cursor-pointer"
                        >
                            {translate("Register Cheque Book")}</button>
                    </form>
                    ) : (
                    <div className="bg-paper-2 rounded-card border border-rule overflow-hidden">
                        <div className="p-4 border-b border-rule flex items-center justify-between gap-3">
                            <span className="font-display font-semibold text-ink">
                                {translate("Registered &amp; Issued Cheque Books (")}{books.length})
                            </span>
                            <button
                                type="button"
                                onClick={() => setScreenMode("form")}
                                className="px-3.5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-accent-ink text-xs font-semibold cursor-pointer"
                            >
                                {translate("+ Register Cheque Book")}</button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-paper-3 text-ink-2 text-xs ">
                                    <tr>
                                        <th className="px-4 py-3 text-left">{translate("Book #")}</th>
                                        <th className="px-4 py-3 text-left">{translate("Account")}</th>
                                        <th className="px-4 py-3 text-left">{translate("From, To")}</th>
                                        <th className="px-4 py-3 text-left">{translate("Used")}</th>
                                        <th className="px-4 py-3 text-left">{translate("Status")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Action")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {books.map((b) => (
                                        <tr key={b.id} className="hover:bg-paper-3">
                                            <td className="px-4 py-3 font-medium text-ink">{b.book_number}</td>
                                            <td className="px-4 py-3 text-ink-2">{b.account_number}</td>
                                            <td className="px-4 py-3 text-ink-2">
                                                {String(b.start_leaf_number).padStart(6, "0")}, {String(b.end_leaf_number).padStart(6, "0")}
                                            </td>
                                            <td className="px-4 py-3 text-ink-2">
                                                {b.leaves_used} / {b.total_leaves}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_BADGE[b.status] || ""}`}>
                                                    {b.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right space-x-2">
                                                {b.status === "REGISTERED" && (
                                                    <button
                                                        onClick={() => handleIssueRegisteredBook(b)}
                                                        className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs hover:bg-emerald-700"
                                                    >
                                                        {translate("Issue Cheque")}</button>
                                                )}
                                                <button
                                                    onClick={() => {
                                                        setSelectedBookId(b.id);
                                                        setTab("leaves");
                                                    }}
                                                    className="text-accent hover:underline text-xs font-medium"
                                                >
                                                    {translate("View Leaves")}</button>
                                            </td>
                                        </tr>
                                    ))}
                                    {books.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="px-4 py-8 text-center text-muted">
                                                {translate("No cheque books registered or issued yet.")}</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                    )}
                </div>
            )}

            {/* Tab 2: Leaves & Clearing */}
            {tab === "leaves" && (
                <div className="space-y-4">
                    {screenMode === "form" ? (
                    <form onSubmit={handlePresentLeaf} className="max-w-2xl bg-paper-2 p-6 rounded-card border border-rule space-y-4">
                        <div className="flex items-center justify-between gap-3 pb-3 border-b border-rule">
                            <h2 className="font-display font-semibold text-ink">{translate("Present Cheque for Clearing")}</h2>
                            <button
                                type="button"
                                onClick={() => setScreenMode("list")}
                                className="px-3 py-1.5 rounded-lg border border-rule-2 bg-paper-2 hover:bg-paper-3 text-xs font-medium text-ink-2 cursor-pointer"
                            >
                                {translate("Back to Leaves")}</button>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Unused Leaf")}</label>
                            <select
                                value={presentLeafId}
                                onChange={(e) => setPresentLeafId(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            >
                                <option value="">{translate("Select leaf...")}</option>
                                {leaves
                                    .filter((l) => l.status === "UNUSED")
                                    .map((l) => (
                                        <option key={l.id} value={l.id}>
                                            #{l.leaf_number} ({l.currency || "USD"})
                                        </option>
                                    ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Payee Name")}</label>
                            <input
                                type="text"
                                value={presentPayee}
                                onChange={(e) => setPresentPayee(e.target.value)}
                                placeholder={translate("e.g. Acme Supplies Ltd")}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Amount")}</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    value={presentAmount}
                                    onChange={(e) => setPresentAmount(e.target.value)}
                                    className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Clearing")}</label>
                                <select
                                    value={clearingType}
                                    onChange={(e) => setClearingType(e.target.value as any)}
                                    className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                >
                                    <option value="INWARD">{translate("INWARD")}</option>
                                    <option value="OUTWARD">{translate("OUTWARD")}</option>
                                    <option value="INTERNAL">{translate("INTERNAL")}</option>
                                </select>
                            </div>
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-accent text-accent-ink text-sm font-medium hover:bg-accent-hover cursor-pointer"
                        >
                            {translate("Present Cheque")}</button>
                    </form>
                    ) : (
                    <div className="bg-paper-2 rounded-card border border-rule overflow-hidden">
                        <div className="p-4 border-b border-rule flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="font-display font-semibold text-ink">
                                    {translate("Cheque Leaves (")}{displayedLeaves.length})
                                    {selectedBookId && (
                                        <button
                                            onClick={() => setSelectedBookId("")}
                                            className="ml-2 text-xs text-accent hover:underline"
                                        >
                                            {translate("Clear book filter")}</button>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setScreenMode("form")}
                                    className="px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-accent-ink text-xs font-semibold cursor-pointer"
                                >
                                    {translate("+ Present Cheque")}</button>
                            </div>
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    placeholder={translate("Search leaf # or payee...")}
                                    value={leafSearch}
                                    onChange={(e) => setLeafSearch(e.target.value)}
                                    onKeyDown={(e) => e.key === "Enter" && loadAll()}
                                    className="rounded-lg border border-rule-2 px-3 py-1.5 text-sm"
                                />
                                <select
                                    value={leafStatusFilter}
                                    onChange={(e) => setLeafStatusFilter(e.target.value)}
                                    className="rounded-lg border border-rule-2 px-3 py-1.5 text-sm"
                                >
                                    <option value="">{translate("All Statuses")}</option>
                                    <option value="UNUSED">{translate("UNUSED")}</option>
                                    <option value="PRESENTED">{translate("PRESENTED")}</option>
                                    <option value="CLEARED">{translate("CLEARED")}</option>
                                    <option value="BOUNCED">{translate("BOUNCED")}</option>
                                    <option value="STOPPED">{translate("STOPPED")}</option>
                                </select>
                            </div>
                        </div>
                        <div className="overflow-x-auto max-h-[520px]">
                            <table className="w-full text-sm">
                                <thead className="bg-paper-3 text-ink-2 text-xs  sticky top-0">
                                    <tr>
                                        <th className="px-4 py-3 text-left">{translate("Leaf #")}</th>
                                        <th className="px-4 py-3 text-left">{translate("Payee")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Amount")}</th>
                                        <th className="px-4 py-3 text-left">{translate("Status")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Actions")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {displayedLeaves.map((l) => (
                                        <tr key={l.id} className="hover:bg-paper-3">
                                            <td className="px-4 py-2.5 font-mono font-medium text-ink">#{l.leaf_number}</td>
                                            <td className="px-4 py-2.5 text-ink-2">
                                                {l.payee_name || "—"}
                                                {l.bounce_reason && (
                                                    <div className="text-xs text-rose-600">{l.bounce_reason}</div>
                                                )}
                                                {l.stop_reason && (
                                                    <div className="text-xs text-orange-600">{l.stop_reason}</div>
                                                )}
                                            </td>
                                            <td className="px-4 py-2.5 text-right text-ink-2">
                                                {l.amount ? `${l.currency || ""} ${Number(l.amount).toLocaleString()}` : translate("—")}
                                            </td>
                                            <td className="px-4 py-2.5">
                                                <span className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_BADGE[l.status] || ""}`}>
                                                    {l.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-2.5 text-right space-x-2">
                                                {l.status === "PRESENTED" && (
                                                    <>
                                                        <button
                                                            onClick={() => handleClear(l)}
                                                            className="px-2.5 py-1 text-xs font-medium rounded bg-emerald-600 text-white hover:bg-emerald-700"
                                                        >
                                                            {translate("Clear")}</button>
                                                        <button
                                                            onClick={() => handleBounce(l)}
                                                            className="px-2.5 py-1 text-xs font-medium rounded bg-rose-600 text-white hover:bg-rose-700"
                                                        >
                                                            {translate("Bounce")}</button>
                                                    </>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                    )}
                </div>
            )}

            {/* Tab 3: Stop Payments */}
            {tab === "stops" && (
                <div className="space-y-4">
                    {screenMode === "form" ? (
                    <form onSubmit={handleCreateStop} className="max-w-2xl bg-paper-2 p-6 rounded-card border border-rule space-y-4">
                        <div className="flex items-center justify-between gap-3 pb-3 border-b border-rule">
                            <h2 className="font-display font-semibold text-ink">{translate("Place Stop-Payment")}</h2>
                            <button
                                type="button"
                                onClick={() => setScreenMode("list")}
                                className="px-3 py-1.5 rounded-lg border border-rule-2 bg-paper-2 hover:bg-paper-3 text-xs font-medium text-ink-2 cursor-pointer"
                            >
                                {translate("Back to Stop-Payments")}</button>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Account")}</label>
                            <select
                                value={stopAccountId}
                                onChange={(e) => setStopAccountId(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            >
                                {accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.account_number} {a.account_name ? `— ${a.account_name}` : translate("")}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Cheque Leaf Number")}</label>
                            <input
                                type="text"
                                value={stopLeafNumber}
                                onChange={(e) => setStopLeafNumber(e.target.value)}
                                placeholder={translate("e.g. 100001")}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Reason")}</label>
                            <input
                                type="text"
                                value={stopReason}
                                onChange={(e) => setStopReason(e.target.value)}
                                placeholder={translate("e.g. Lost or stolen cheque")}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-orange-600 text-white text-sm font-medium hover:bg-orange-700 cursor-pointer"
                        >
                            {translate("Place Stop-Payment")}</button>
                    </form>
                    ) : (
                    <div className="bg-paper-2 rounded-card border border-rule overflow-hidden">
                        <div className="p-4 border-b border-rule flex items-center justify-between gap-3">
                            <span className="font-display font-semibold text-ink">
                                {translate("Stop-Payment Instructions (")}{stops.length})
                            </span>
                            <button
                                type="button"
                                onClick={() => setScreenMode("form")}
                                className="px-3.5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-accent-ink text-xs font-semibold cursor-pointer"
                            >
                                {translate("+ Place Stop-Payment")}</button>
                        </div>
                        <table className="w-full text-sm">
                            <thead className="bg-paper-3 text-ink-2 text-xs ">
                                <tr>
                                    <th className="px-4 py-3 text-left">{translate("Leaf #")}</th>
                                    <th className="px-4 py-3 text-left">{translate("Reason")}</th>
                                    <th className="px-4 py-3 text-left">{translate("Status")}</th>
                                    <th className="px-4 py-3 text-right">{translate("Action")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
                                {stops.map((s) => (
                                    <tr key={s.id} className="hover:bg-paper-3">
                                        <td className="px-4 py-3 font-mono font-medium">#{s.leaf_number}</td>
                                        <td className="px-4 py-3 text-ink-2">{s.reason}</td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_BADGE[s.status] || ""}`}>
                                                {s.status}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            {s.status === "ACTIVE" && (
                                                <button
                                                    onClick={() => handleReleaseStop(s.id)}
                                                    className="text-xs font-medium text-accent hover:underline"
                                                >
                                                    {translate("Release")}</button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                                {stops.length === 0 && (
                                    <tr>
                                        <td colSpan={4} className="px-4 py-8 text-center text-muted">
                                            {translate("No stop-payment instructions recorded.")}</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    )}
                </div>
            )}

            {/* Tab 5: Cheque Reports */}
            {tab === "reports" && (
                <div className="space-y-6">
                    <div className="bg-paper-2 p-4 rounded-xl border border-rule flex flex-wrap items-end gap-4">
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Account")}</label>
                            <select
                                value={repAccountId}
                                onChange={(e) => setRepAccountId(e.target.value)}
                                className="rounded-lg border border-rule-2 px-3 py-2 text-sm"
                            >
                                <option value="">{translate("All Accounts")}</option>
                                {accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.account_number}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("From Date")}</label>
                            <input
                                type="date"
                                value={repFromDate}
                                onChange={(e) => setRepFromDate(e.target.value)}
                                className="rounded-lg border border-rule-2 px-3 py-2 text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("To Date")}</label>
                            <input
                                type="date"
                                value={repToDate}
                                onChange={(e) => setRepToDate(e.target.value)}
                                className="rounded-lg border border-rule-2 px-3 py-2 text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Leaf Status")}</label>
                            <select
                                value={repLeafStatus}
                                onChange={(e) => setRepLeafStatus(e.target.value)}
                                className="rounded-lg border border-rule-2 px-3 py-2 text-sm"
                            >
                                <option value="">{translate("All Statuses")}</option>
                                {["UNUSED", "PRESENTED", "CLEARED", "BOUNCED", "STOPPED"].map((s) => (
                                    <option key={s} value={s}>{s}</option>
                                ))}
                            </select>
                        </div>
                        <button
                            onClick={loadAll}
                            className="px-4 py-2 rounded-lg bg-accent text-white text-sm font-medium hover:bg-accent-hover"
                        >
                            {translate("Apply Filters")}</button>
                        <button
                            onClick={handleExportReportCsv}
                            disabled={!report}
                            className="px-4 py-2 rounded-lg border border-rule-2 bg-paper-2 text-ink-2 text-sm font-medium hover:bg-paper-3 ml-auto"
                        >
                            {translate("Export CSV")}</button>
                    </div>

                    {report && (
                        <>
                            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
                                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                                    <div className="text-xs text-muted">{translate("Requests / Registered / Issued")}</div>
                                    <div className="text-lg font-bold text-ink mt-1">
                                        {report.total_requests} / {report.total_registered_books} / {report.total_issued_books}
                                    </div>
                                </div>
                                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                                    <div className="text-xs text-muted">{translate("Leaves Issued")}</div>
                                    <div className="text-lg font-bold text-ink mt-1">{report.total_leaves_issued}</div>
                                </div>
                                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                                    <div className="text-xs text-muted">{translate("Presented Amount")}</div>
                                    <div className="text-lg font-bold text-amber-600 mt-1">
                                        {Number(report.total_presented_amount).toLocaleString()}
                                    </div>
                                </div>
                                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                                    <div className="text-xs text-muted">{translate("Cleared Amount")}</div>
                                    <div className="text-lg font-bold text-emerald-600 mt-1">
                                        {Number(report.total_cleared_amount).toLocaleString()}
                                    </div>
                                </div>
                                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                                    <div className="text-xs text-muted">{translate("Bounced Amount")}</div>
                                    <div className="text-lg font-bold text-rose-600 mt-1">
                                        {Number(report.total_bounced_amount).toLocaleString()}
                                    </div>
                                </div>
                            </div>

                            <div className="bg-paper-2 rounded-xl border border-rule overflow-hidden">
                                <div className="p-4 border-b border-rule font-semibold text-ink">
                                    {translate("Cheque Activity Report (")}{report.leaves.length} {translate("leaves)")}</div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm">
                                        <thead className="bg-paper-3 text-ink-2 text-xs ">
                                            <tr>
                                                <th className="px-4 py-3 text-left">{translate("Leaf #")}</th>
                                                <th className="px-4 py-3 text-left">{translate("Status")}</th>
                                                <th className="px-4 py-3 text-left">{translate("Clearing")}</th>
                                                <th className="px-4 py-3 text-left">{translate("Payee")}</th>
                                                <th className="px-4 py-3 text-right">{translate("Amount")}</th>
                                                <th className="px-4 py-3 text-left">{translate("Reference")}</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-rule">
                                            {report.leaves.map((l) => (
                                                <tr key={l.id} className="hover:bg-paper-3">
                                                    <td className="px-4 py-3 font-medium text-ink">#{l.leaf_number}</td>
                                                    <td className="px-4 py-3">
                                                        <span className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_BADGE[l.status] || ""}`}>
                                                            {l.status}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-ink-2">{l.clearing_type || "—"}</td>
                                                    <td className="px-4 py-3 text-ink-2">{l.payee_name || "—"}</td>
                                                    <td className="px-4 py-3 text-right font-medium text-ink">
                                                        {l.amount != null ? `${Number(l.amount).toLocaleString()} ${l.currency || ""}` : translate("—")}
                                                    </td>
                                                    <td className="px-4 py-3 text-muted">{l.reference_number || "—"}</td>
                                                </tr>
                                            ))}
                                            {report.leaves.length === 0 && (
                                                <tr>
                                                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                                                        {translate("No cheque activity matches the selected filters.")}</td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};
export default ChequesPage;
