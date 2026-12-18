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

interface AccountOption {
    id: string;
    account_number: string;
    account_name?: string;
    currency?: string;
    currency_code?: string;
}

const STATUS_BADGE: Record<string, string> = {
    REQUESTED: "bg-sky-50 text-sky-700 border-sky-200",
    REGISTERED: "bg-indigo-50 text-indigo-700 border-indigo-200",
    ISSUED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
    ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
    EXHAUSTED: "bg-slate-100 text-slate-600 border-slate-200",
    UNUSED: "bg-slate-50 text-slate-700 border-slate-200",
    PRESENTED: "bg-amber-50 text-amber-700 border-amber-200",
    CLEARED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    BOUNCED: "bg-rose-50 text-rose-700 border-rose-200",
    STOPPED: "bg-orange-50 text-orange-700 border-orange-200",
    RELEASED: "bg-slate-100 text-slate-600 border-slate-200",
};

export const ChequesPage: React.FC = () => {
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
                    <h1 className="text-2xl font-bold text-slate-900">Cheques & Clearing</h1>
                    <p className="text-sm text-slate-500">
                        Issue cheque books, present &amp; clear leaves, manage bounced cheques and stop-payment instructions.
                    </p>
                </div>
                <button
                    onClick={loadAll}
                    disabled={loading}
                    className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50"
                >
                    {loading ? "Refreshing..." : "Refresh"}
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
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Requests</div>
                    <div className="text-2xl font-bold text-sky-600 mt-1">{summary?.pending_requests ?? 0}</div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Registered</div>
                    <div className="text-2xl font-bold text-indigo-600 mt-1">{summary?.registered_books ?? 0}</div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Active Books</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1">{summary?.active_books ?? 0}</div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Unused Leaves</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1">{summary?.unused_leaves ?? 0}</div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Presented</div>
                    <div className="text-2xl font-bold text-amber-600 mt-1">{summary?.presented_leaves ?? 0}</div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Cleared</div>
                    <div className="text-2xl font-bold text-emerald-600 mt-1">{summary?.cleared_leaves ?? 0}</div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Bounced</div>
                    <div className="text-2xl font-bold text-rose-600 mt-1">{summary?.bounced_leaves ?? 0}</div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Stopped</div>
                    <div className="text-2xl font-bold text-orange-600 mt-1">{summary?.stopped_leaves ?? 0}</div>
                </div>
            </div>

            {/* Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-slate-200">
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
                        onClick={() => setTab(key)}
                        className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                            tab === key
                                ? "border-indigo-600 text-indigo-600"
                                : "border-transparent text-slate-500 hover:text-slate-800"
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {/* Tab 1: Request Cheque (Number of Pages) */}
            {tab === "requests" && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form onSubmit={handleCreateRequest} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4 h-fit">
                        <h2 className="font-semibold text-slate-900">Request Cheque Book</h2>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Account</label>
                            <select
                                value={reqAccountId}
                                onChange={(e) => setReqAccountId(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            >
                                {accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.account_number} {a.account_name ? `— ${a.account_name}` : ""} ({a.currency_code || a.currency || "RWF"})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Number of Pages</label>
                            <select
                                value={reqPages}
                                onChange={(e) => setReqPages(Number(e.target.value))}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            >
                                {[10, 25, 50, 100].map((p) => (
                                    <option key={p} value={p}>{p} Pages</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Notes (optional)</label>
                            <input
                                type="text"
                                placeholder="Customer request / branch pickup..."
                                value={reqNotes}
                                onChange={(e) => setReqNotes(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            />
                        </div>
                        {reqFeeCalc && (
                            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                                <div className="flex items-center justify-between font-semibold text-slate-800">
                                    <span>Cheque Request Tariff</span>
                                    <span className="font-mono text-indigo-700">
                                        {reqWaiveFee ? "0.00 (Waived)" : `${Number(reqFeeCalc.total_fee).toLocaleString()} ${reqFeeCalc.currency_code}`}
                                    </span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                    {reqFeeCalc.calculation_breakdown}
                                </div>
                                <label className="flex items-center gap-2 pt-1 text-slate-700 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={reqWaiveFee}
                                        onChange={(e) => setReqWaiveFee(e.target.checked)}
                                        className="rounded border-slate-300"
                                    />
                                    <span>Waive request fee</span>
                                </label>
                            </div>
                        )}
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
                        >
                            Submit Cheque Request
                        </button>
                    </form>

                    <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="p-4 border-b border-slate-200 font-semibold text-slate-900">
                            Cheque Book Requests ({requests.length})
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                                    <tr>
                                        <th className="px-4 py-3 text-left">Request #</th>
                                        <th className="px-4 py-3 text-left">Account</th>
                                        <th className="px-4 py-3 text-left">Pages</th>
                                        <th className="px-4 py-3 text-right">Fee</th>
                                        <th className="px-4 py-3 text-left">Requested</th>
                                        <th className="px-4 py-3 text-left">Status</th>
                                        <th className="px-4 py-3 text-right">Next Step</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {requests.map((r) => (
                                        <tr key={r.id} className="hover:bg-slate-50">
                                            <td className="px-4 py-3 font-medium text-slate-900">{r.request_number}</td>
                                            <td className="px-4 py-3 text-slate-600">{r.account_number}</td>
                                            <td className="px-4 py-3 text-slate-700 font-medium">{r.requested_pages}</td>
                                            <td className="px-4 py-3 text-right font-mono text-xs text-slate-700">
                                                {r.fee_waived ? "Waived" : Number(r.fee_amount || 0) > 0 ? `${Number(r.fee_amount).toLocaleString()} ${r.currency}` : "0"}
                                            </td>
                                            <td className="px-4 py-3 text-slate-500">{new Date(r.requested_at).toLocaleDateString()}</td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_BADGE[r.status] || ""}`}>
                                                    {r.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                {r.status === "REQUESTED" ? (
                                                    <button
                                                        onClick={() => handleSelectRequestToRegister(r)}
                                                        className="px-2.5 py-1 rounded bg-indigo-600 text-white text-xs hover:bg-indigo-700"
                                                    >
                                                        Register Range
                                                    </button>
                                                ) : (
                                                    <span className="text-xs text-slate-400">
                                                        {r.status === "REGISTERED" ? "Ready to Issue" : "Completed"}
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                    {requests.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                                                No cheque book requests yet.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* Tab 2: Register Cheque (From-To) & Issue */}
            {tab === "books" && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form onSubmit={handleRegisterBook} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4 h-fit">
                        <h2 className="font-semibold text-slate-900">Register Cheque Book (From – To)</h2>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Linked Request (optional)</label>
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
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            >
                                <option value="">Direct Registration (No Request)</option>
                                {requests
                                    .filter((r) => r.status === "REQUESTED")
                                    .map((r) => (
                                        <option key={r.id} value={r.id}>
                                            {r.request_number} — {r.account_number} ({r.requested_pages} pages)
                                        </option>
                                    ))}
                            </select>
                        </div>
                        {!regRequestId && (
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Account</label>
                                <select
                                    value={regAccountId}
                                    onChange={(e) => setRegAccountId(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                    required
                                >
                                    {accounts.map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} {a.account_name ? `— ${a.account_name}` : ""} ({a.currency_code || a.currency || "RWF"})
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Book Number (optional)</label>
                            <input
                                type="text"
                                placeholder="Auto-generated if blank"
                                value={regBookNumber}
                                onChange={(e) => setRegBookNumber(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Cheque # From</label>
                                <input
                                    type="number"
                                    min={1}
                                    value={regFromLeaf}
                                    onChange={(e) => setRegFromLeaf(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Cheque # To</label>
                                <input
                                    type="number"
                                    min={1}
                                    value={regToLeaf}
                                    onChange={(e) => setRegToLeaf(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                    required
                                />
                            </div>
                        </div>
                        <div className="text-xs text-slate-500">
                            Total Pages:{" "}
                            <span className="font-semibold text-slate-800">
                                {Number(regToLeaf) >= Number(regFromLeaf) ? Number(regToLeaf) - Number(regFromLeaf) + 1 : 0}
                            </span>
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
                        >
                            Register Cheque Book
                        </button>
                    </form>

                    <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="p-4 border-b border-slate-200 font-semibold text-slate-900">
                            Registered &amp; Issued Cheque Books ({books.length})
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                                    <tr>
                                        <th className="px-4 py-3 text-left">Book #</th>
                                        <th className="px-4 py-3 text-left">Account</th>
                                        <th className="px-4 py-3 text-left">From – To</th>
                                        <th className="px-4 py-3 text-left">Used</th>
                                        <th className="px-4 py-3 text-left">Status</th>
                                        <th className="px-4 py-3 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {books.map((b) => (
                                        <tr key={b.id} className="hover:bg-slate-50">
                                            <td className="px-4 py-3 font-medium text-slate-900">{b.book_number}</td>
                                            <td className="px-4 py-3 text-slate-600">{b.account_number}</td>
                                            <td className="px-4 py-3 text-slate-600">
                                                {String(b.start_leaf_number).padStart(6, "0")} – {String(b.end_leaf_number).padStart(6, "0")}
                                            </td>
                                            <td className="px-4 py-3 text-slate-600">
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
                                                        Issue Cheque
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => {
                                                        setSelectedBookId(b.id);
                                                        setTab("leaves");
                                                    }}
                                                    className="text-indigo-600 hover:underline text-xs font-medium"
                                                >
                                                    View Leaves
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {books.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                                                No cheque books registered or issued yet.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* Tab 2: Leaves & Clearing */}
            {tab === "leaves" && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form onSubmit={handlePresentLeaf} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4 h-fit">
                        <h2 className="font-semibold text-slate-900">Present Cheque for Clearing</h2>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Unused Leaf</label>
                            <select
                                value={presentLeafId}
                                onChange={(e) => setPresentLeafId(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            >
                                <option value="">Select leaf...</option>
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
                            <label className="block text-xs font-medium text-slate-600 mb-1">Payee Name</label>
                            <input
                                type="text"
                                value={presentPayee}
                                onChange={(e) => setPresentPayee(e.target.value)}
                                placeholder="e.g. Acme Supplies Ltd"
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Amount</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    value={presentAmount}
                                    onChange={(e) => setPresentAmount(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Clearing</label>
                                <select
                                    value={clearingType}
                                    onChange={(e) => setClearingType(e.target.value as any)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                >
                                    <option value="INWARD">INWARD</option>
                                    <option value="OUTWARD">OUTWARD</option>
                                    <option value="INTERNAL">INTERNAL</option>
                                </select>
                            </div>
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
                        >
                            Present Cheque
                        </button>
                    </form>

                    <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                            <div className="font-semibold text-slate-900">
                                Cheque Leaves ({displayedLeaves.length})
                                {selectedBookId && (
                                    <button
                                        onClick={() => setSelectedBookId("")}
                                        className="ml-2 text-xs text-indigo-600 hover:underline"
                                    >
                                        Clear book filter
                                    </button>
                                )}
                            </div>
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    placeholder="Search leaf # or payee..."
                                    value={leafSearch}
                                    onChange={(e) => setLeafSearch(e.target.value)}
                                    onKeyDown={(e) => e.key === "Enter" && loadAll()}
                                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                                />
                                <select
                                    value={leafStatusFilter}
                                    onChange={(e) => setLeafStatusFilter(e.target.value)}
                                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                                >
                                    <option value="">All Statuses</option>
                                    <option value="UNUSED">UNUSED</option>
                                    <option value="PRESENTED">PRESENTED</option>
                                    <option value="CLEARED">CLEARED</option>
                                    <option value="BOUNCED">BOUNCED</option>
                                    <option value="STOPPED">STOPPED</option>
                                </select>
                            </div>
                        </div>
                        <div className="overflow-x-auto max-h-[520px]">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 text-slate-600 text-xs uppercase sticky top-0">
                                    <tr>
                                        <th className="px-4 py-3 text-left">Leaf #</th>
                                        <th className="px-4 py-3 text-left">Payee</th>
                                        <th className="px-4 py-3 text-right">Amount</th>
                                        <th className="px-4 py-3 text-left">Status</th>
                                        <th className="px-4 py-3 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {displayedLeaves.map((l) => (
                                        <tr key={l.id} className="hover:bg-slate-50">
                                            <td className="px-4 py-2.5 font-mono font-medium text-slate-900">#{l.leaf_number}</td>
                                            <td className="px-4 py-2.5 text-slate-600">
                                                {l.payee_name || "—"}
                                                {l.bounce_reason && (
                                                    <div className="text-xs text-rose-600">{l.bounce_reason}</div>
                                                )}
                                                {l.stop_reason && (
                                                    <div className="text-xs text-orange-600">{l.stop_reason}</div>
                                                )}
                                            </td>
                                            <td className="px-4 py-2.5 text-right text-slate-700">
                                                {l.amount ? `${l.currency || ""} ${Number(l.amount).toLocaleString()}` : "—"}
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
                                                            Clear
                                                        </button>
                                                        <button
                                                            onClick={() => handleBounce(l)}
                                                            className="px-2.5 py-1 text-xs font-medium rounded bg-rose-600 text-white hover:bg-rose-700"
                                                        >
                                                            Bounce
                                                        </button>
                                                    </>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* Tab 3: Stop Payments */}
            {tab === "stops" && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form onSubmit={handleCreateStop} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4 h-fit">
                        <h2 className="font-semibold text-slate-900">Place Stop-Payment</h2>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Account</label>
                            <select
                                value={stopAccountId}
                                onChange={(e) => setStopAccountId(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            >
                                {accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.account_number} {a.account_name ? `— ${a.account_name}` : ""}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Cheque Leaf Number</label>
                            <input
                                type="text"
                                value={stopLeafNumber}
                                onChange={(e) => setStopLeafNumber(e.target.value)}
                                placeholder="e.g. 100001"
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Reason</label>
                            <input
                                type="text"
                                value={stopReason}
                                onChange={(e) => setStopReason(e.target.value)}
                                placeholder="e.g. Lost or stolen cheque"
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-orange-600 text-white text-sm font-medium hover:bg-orange-700"
                        >
                            Place Stop-Payment
                        </button>
                    </form>

                    <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="p-4 border-b border-slate-200 font-semibold text-slate-900">
                            Stop-Payment Instructions ({stops.length})
                        </div>
                        <table className="w-full text-sm">
                            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                                <tr>
                                    <th className="px-4 py-3 text-left">Leaf #</th>
                                    <th className="px-4 py-3 text-left">Reason</th>
                                    <th className="px-4 py-3 text-left">Status</th>
                                    <th className="px-4 py-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {stops.map((s) => (
                                    <tr key={s.id} className="hover:bg-slate-50">
                                        <td className="px-4 py-3 font-mono font-medium">#{s.leaf_number}</td>
                                        <td className="px-4 py-3 text-slate-600">{s.reason}</td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_BADGE[s.status] || ""}`}>
                                                {s.status}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            {s.status === "ACTIVE" && (
                                                <button
                                                    onClick={() => handleReleaseStop(s.id)}
                                                    className="text-xs font-medium text-indigo-600 hover:underline"
                                                >
                                                    Release
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                                {stops.length === 0 && (
                                    <tr>
                                        <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                                            No stop-payment instructions recorded.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Tab 5: Cheque Reports */}
            {tab === "reports" && (
                <div className="space-y-6">
                    <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-end gap-4">
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Account</label>
                            <select
                                value={repAccountId}
                                onChange={(e) => setRepAccountId(e.target.value)}
                                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            >
                                <option value="">All Accounts</option>
                                {accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.account_number}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">From Date</label>
                            <input
                                type="date"
                                value={repFromDate}
                                onChange={(e) => setRepFromDate(e.target.value)}
                                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">To Date</label>
                            <input
                                type="date"
                                value={repToDate}
                                onChange={(e) => setRepToDate(e.target.value)}
                                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Leaf Status</label>
                            <select
                                value={repLeafStatus}
                                onChange={(e) => setRepLeafStatus(e.target.value)}
                                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            >
                                <option value="">All Statuses</option>
                                {["UNUSED", "PRESENTED", "CLEARED", "BOUNCED", "STOPPED"].map((s) => (
                                    <option key={s} value={s}>{s}</option>
                                ))}
                            </select>
                        </div>
                        <button
                            onClick={loadAll}
                            className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
                        >
                            Apply Filters
                        </button>
                        <button
                            onClick={handleExportReportCsv}
                            disabled={!report}
                            className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 ml-auto"
                        >
                            Export CSV
                        </button>
                    </div>

                    {report && (
                        <>
                            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                                <div className="bg-white p-4 rounded-xl border border-slate-200">
                                    <div className="text-xs text-slate-500">Requests / Registered / Issued</div>
                                    <div className="text-lg font-bold text-slate-900 mt-1">
                                        {report.total_requests} / {report.total_registered_books} / {report.total_issued_books}
                                    </div>
                                </div>
                                <div className="bg-white p-4 rounded-xl border border-slate-200">
                                    <div className="text-xs text-slate-500">Leaves Issued</div>
                                    <div className="text-lg font-bold text-slate-900 mt-1">{report.total_leaves_issued}</div>
                                </div>
                                <div className="bg-white p-4 rounded-xl border border-slate-200">
                                    <div className="text-xs text-slate-500">Presented Amount</div>
                                    <div className="text-lg font-bold text-amber-600 mt-1">
                                        {Number(report.total_presented_amount).toLocaleString()}
                                    </div>
                                </div>
                                <div className="bg-white p-4 rounded-xl border border-slate-200">
                                    <div className="text-xs text-slate-500">Cleared Amount</div>
                                    <div className="text-lg font-bold text-emerald-600 mt-1">
                                        {Number(report.total_cleared_amount).toLocaleString()}
                                    </div>
                                </div>
                                <div className="bg-white p-4 rounded-xl border border-slate-200">
                                    <div className="text-xs text-slate-500">Bounced Amount</div>
                                    <div className="text-lg font-bold text-rose-600 mt-1">
                                        {Number(report.total_bounced_amount).toLocaleString()}
                                    </div>
                                </div>
                            </div>

                            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                                <div className="p-4 border-b border-slate-200 font-semibold text-slate-900">
                                    Cheque Activity Report ({report.leaves.length} leaves)
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm">
                                        <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                                            <tr>
                                                <th className="px-4 py-3 text-left">Leaf #</th>
                                                <th className="px-4 py-3 text-left">Status</th>
                                                <th className="px-4 py-3 text-left">Clearing</th>
                                                <th className="px-4 py-3 text-left">Payee</th>
                                                <th className="px-4 py-3 text-right">Amount</th>
                                                <th className="px-4 py-3 text-left">Reference</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {report.leaves.map((l) => (
                                                <tr key={l.id} className="hover:bg-slate-50">
                                                    <td className="px-4 py-3 font-medium text-slate-900">#{l.leaf_number}</td>
                                                    <td className="px-4 py-3">
                                                        <span className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_BADGE[l.status] || ""}`}>
                                                            {l.status}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-slate-600">{l.clearing_type || "—"}</td>
                                                    <td className="px-4 py-3 text-slate-600">{l.payee_name || "—"}</td>
                                                    <td className="px-4 py-3 text-right font-medium text-slate-900">
                                                        {l.amount != null ? `${Number(l.amount).toLocaleString()} ${l.currency || ""}` : "—"}
                                                    </td>
                                                    <td className="px-4 py-3 text-slate-500">{l.reference_number || "—"}</td>
                                                </tr>
                                            ))}
                                            {report.leaves.length === 0 && (
                                                <tr>
                                                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                                                        No cheque activity matches the selected filters.
                                                    </td>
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
