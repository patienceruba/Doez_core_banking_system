import React, { useEffect, useState } from "react";
import { api, formatErrorMessage } from "../api/client";
import { AtmAPI } from "../api/atm";
import { feesApi, type FeeCalculationResponse } from "../api/fees";
import type { AtmCard, AtmSummary, AtmTerminal, AtmTransaction } from "../api/atm";

interface AccountOption {
    id: string;
    account_number: string;
    account_name?: string;
    currency?: string;
    currency_code?: string;
}

const BADGE: Record<string, string> = {
    ONLINE: "bg-emerald-50 text-emerald-700 border-emerald-200",
    OFFLINE: "bg-slate-100 text-slate-600 border-slate-200",
    MAINTENANCE: "bg-amber-50 text-amber-700 border-amber-200",
    OUT_OF_CASH: "bg-rose-50 text-rose-700 border-rose-200",
    ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
    BLOCKED: "bg-rose-50 text-rose-700 border-rose-200",
    APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    DECLINED: "bg-rose-50 text-rose-700 border-rose-200",
};

export const AtmPage: React.FC = () => {
    const [tab, setTab] = useState<"terminals" | "cards" | "transactions">("terminals");
    const [summary, setSummary] = useState<AtmSummary | null>(null);
    const [terminals, setTerminals] = useState<AtmTerminal[]>([]);
    const [cards, setCards] = useState<AtmCard[]>([]);
    const [transactions, setTransactions] = useState<AtmTransaction[]>([]);
    const [accounts, setAccounts] = useState<AccountOption[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    // Register Terminal form
    const [tCode, setTCode] = useState("");
    const [tName, setTName] = useState("");
    const [tLocation, setTLocation] = useState("");
    const [tCash, setTCash] = useState("25000");

    // Issue Card form
    const [cAccountId, setCAccountId] = useState("");
    const [cHolderName, setCHolderName] = useState("");
    const [cType, setCType] = useState<"DEBIT" | "PREPAID">("DEBIT");
    const [cLimit, setCLimit] = useState("1000");
    const [cWaiveFee, setCWaiveFee] = useState(false);
    const [cardFeeCalc, setCardFeeCalc] = useState<FeeCalculationResponse | null>(null);

    // Transaction form
    const [txTerminalId, setTxTerminalId] = useState("");
    const [txCardId, setTxCardId] = useState("");
    const [txType, setTxType] = useState<"WITHDRAWAL" | "DEPOSIT" | "BALANCE_INQUIRY">("WITHDRAWAL");
    const [txAmount, setTxAmount] = useState("100");

    const loadAll = async () => {
        setLoading(true);
        setError(null);
        try {
            const [sumRes, termRes, cardRes, txRes, accRes] = await Promise.all([
                AtmAPI.getSummary(),
                AtmAPI.listTerminals(),
                AtmAPI.listCards(),
                AtmAPI.listTransactions(),
                api.get("/accounts").then((r) => (Array.isArray(r.data) ? r.data : r.data?.items || [])),
            ]);
            setSummary(sumRes);
            setTerminals(termRes);
            setCards(cardRes);
            setTransactions(txRes);
            setAccounts(accRes);
            if (!cAccountId && accRes.length > 0) setCAccountId(accRes[0].id);
            if (!txTerminalId && termRes.length > 0) setTxTerminalId(termRes[0].id);
            if (!txCardId && cardRes.length > 0) setTxCardId(cardRes[0].id);
        } catch (err: any) {
            setError(formatErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, []);

    const handleCreateTerminal = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setNotice(null);
        try {
            const t = await AtmAPI.createTerminal({
                terminal_code: tCode,
                terminal_name: tName,
                location: tLocation,
                initial_cash_balance: Number(tCash || 0),
            });
            setNotice(`Registered ATM ${t.terminal_code} (${t.terminal_name})`);
            setTCode("");
            setTName("");
            setTLocation("");
            await loadAll();
        } catch (err: any) {
            setError(err?.response?.data?.detail || "Failed to register ATM");
        }
    };

    const handleReplenish = async (terminal: AtmTerminal, operation_type: "LOAD" | "UNLOAD") => {
        const amtStr = window.prompt(`Enter amount to ${operation_type} for ${terminal.terminal_code}:`, "10000");
        if (!amtStr) return;
        const amount = Number(amtStr);
        if (!amount || amount <= 0) return;
        setError(null);
        setNotice(null);
        try {
            await AtmAPI.replenishTerminal(terminal.id, { operation_type, amount });
            setNotice(`${operation_type}ED ${amount.toLocaleString()} ${terminal.currency} on ${terminal.terminal_code}`);
            await loadAll();
        } catch (err: any) {
            setError(err?.response?.data?.detail || "Failed to replenish ATM");
        }
    };

    const handleTerminalStatus = async (terminal: AtmTerminal, status: AtmTerminal["status"]) => {
        setError(null);
        try {
            await AtmAPI.updateTerminalStatus(terminal.id, status);
            await loadAll();
        } catch (err: any) {
            setError(err?.response?.data?.detail || "Failed to update terminal status");
        }
    };

    const handleIssueCard = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!cAccountId || !cHolderName) return;
        setError(null);
        setNotice(null);
        try {
            const c = await AtmAPI.issueCard({
                account_id: cAccountId,
                card_holder_name: cHolderName,
                card_type: cType,
                daily_withdrawal_limit: Number(cLimit || 1000),
                waive_fee: cWaiveFee,
            });
            const feeTxt = Number(c.fee_amount || 0) > 0
                ? ` Fee collected: ${Number(c.fee_amount).toLocaleString()}.`
                : c.fee_waived ? " Fee waived." : "";
            setNotice(`Issued card ${c.card_number_masked} for ${c.card_holder_name}.${feeTxt}`);
            setCHolderName("");
            setCWaiveFee(false);
            await loadAll();
        } catch (err: any) {
            setError(formatErrorMessage(err));
        }
    };

    useEffect(() => {
        if (!cAccountId) return;
        const acc = accounts.find((a) => a.id === cAccountId);
        const curr = acc?.currency_code || acc?.currency || "RWF";
        feesApi
            .calculate({
                amount: 1,
                category_code: "CARD_SERVICE",
                fee_definition_code: "ATM_CARD_ISSUANCE_FEE",
                currency_code: curr,
            })
            .then(setCardFeeCalc)
            .catch(() => setCardFeeCalc(null));
    }, [cAccountId, accounts]);

    const handleCardStatus = async (card: AtmCard, status: AtmCard["status"]) => {
        setError(null);
        try {
            await AtmAPI.updateCardStatus(card.id, status);
            await loadAll();
        } catch (err: any) {
            setError(err?.response?.data?.detail || "Failed to update card status");
        }
    };

    const handleProcessTx = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!txTerminalId || !txCardId) return;
        setError(null);
        setNotice(null);
        try {
            const tx = await AtmAPI.processTransaction({
                terminal_id: txTerminalId,
                card_id: txCardId,
                transaction_type: txType,
                amount: txType === "BALANCE_INQUIRY" ? 0 : Number(txAmount || 0),
            });
            if (tx.status === "APPROVED") {
                setNotice(`ATM ${tx.transaction_type} APPROVED (${tx.reference_number})`);
            } else {
                setError(`ATM ${tx.transaction_type} DECLINED: ${tx.decline_reason || "Rejected"}`);
            }
            await loadAll();
        } catch (err: any) {
            setError(err?.response?.data?.detail || "Failed to process ATM transaction");
        }
    };

    return (
        <div className="p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">ATM Network &amp; Cards</h1>
                    <p className="text-sm text-slate-500">
                        Manage ATM terminals, cash cassette replenishment, debit cards, and real-time ATM transactions.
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

            {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}
            {notice && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{notice}</div>}

            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Online ATMs</div>
                    <div className="text-2xl font-bold text-emerald-600 mt-1">
                        {summary?.online_terminals ?? 0} / {summary?.total_terminals ?? 0}
                    </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Low Cash Alerts</div>
                    <div className="text-2xl font-bold text-amber-600 mt-1">{summary?.low_cash_terminals ?? 0}</div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Total Cash in ATMs</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1">
                        {Number(summary?.total_cash_in_atms ?? 0).toLocaleString()}
                    </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Active Cards</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1">
                        {summary?.active_cards ?? 0} / {summary?.total_cards ?? 0}
                    </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-xs text-slate-500">Withdrawal Volume</div>
                    <div className="text-2xl font-bold text-indigo-600 mt-1">
                        {Number(summary?.total_withdrawal_volume ?? 0).toLocaleString()}
                    </div>
                </div>
            </div>

            <div className="flex gap-2 border-b border-slate-200">
                {(
                    [
                        ["terminals", "ATM Terminals & Cassettes"],
                        ["cards", "ATM Cards"],
                        ["transactions", "ATM Transactions"],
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

            {tab === "terminals" && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form onSubmit={handleCreateTerminal} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4 h-fit">
                        <h2 className="font-semibold text-slate-900">Register ATM Terminal</h2>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Terminal Code</label>
                            <input
                                type="text"
                                placeholder="e.g. ATM-HQ-01"
                                value={tCode}
                                onChange={(e) => setTCode(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Terminal Name</label>
                            <input
                                type="text"
                                placeholder="e.g. Main Branch Lobby ATM"
                                value={tName}
                                onChange={(e) => setTName(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Location</label>
                            <input
                                type="text"
                                placeholder="e.g. Kigali City Tower"
                                value={tLocation}
                                onChange={(e) => setTLocation(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Initial Cash Load</label>
                            <input
                                type="number"
                                min={0}
                                value={tCash}
                                onChange={(e) => setTCash(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            />
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
                        >
                            Register ATM
                        </button>
                    </form>

                    <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="p-4 border-b border-slate-200 font-semibold text-slate-900">
                            ATM Terminals ({terminals.length})
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                                    <tr>
                                        <th className="px-4 py-3 text-left">Terminal</th>
                                        <th className="px-4 py-3 text-left">Location</th>
                                        <th className="px-4 py-3 text-right">Cash Balance</th>
                                        <th className="px-4 py-3 text-left">Status</th>
                                        <th className="px-4 py-3 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {terminals.map((t) => (
                                        <tr key={t.id} className="hover:bg-slate-50">
                                            <td className="px-4 py-3">
                                                <div className="font-medium text-slate-900">{t.terminal_code}</div>
                                                <div className="text-xs text-slate-500">{t.terminal_name}</div>
                                            </td>
                                            <td className="px-4 py-3 text-slate-600">{t.location}</td>
                                            <td className="px-4 py-3 text-right font-medium text-slate-900">
                                                {t.currency} {Number(t.cash_balance).toLocaleString()}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2 py-0.5 text-xs rounded-full border ${BADGE[t.status] || ""}`}>
                                                    {t.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right space-x-2">
                                                <button
                                                    onClick={() => handleReplenish(t, "LOAD")}
                                                    className="px-2 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-700"
                                                >
                                                    Load
                                                </button>
                                                <button
                                                    onClick={() => handleReplenish(t, "UNLOAD")}
                                                    className="px-2 py-1 text-xs rounded border border-slate-300 hover:bg-slate-100"
                                                >
                                                    Unload
                                                </button>
                                                <button
                                                    onClick={() =>
                                                        handleTerminalStatus(t, t.status === "ONLINE" ? "MAINTENANCE" : "ONLINE")
                                                    }
                                                    className="text-xs text-indigo-600 hover:underline"
                                                >
                                                    {t.status === "ONLINE" ? "Maint." : "Online"}
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {terminals.length === 0 && (
                                        <tr>
                                            <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                                                No ATM terminals registered yet.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {tab === "cards" && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form onSubmit={handleIssueCard} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4 h-fit">
                        <h2 className="font-semibold text-slate-900">Issue ATM Card</h2>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">Linked Account</label>
                            <select
                                value={cAccountId}
                                onChange={(e) => setCAccountId(e.target.value)}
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
                            <label className="block text-xs font-medium text-slate-600 mb-1">Cardholder Name</label>
                            <input
                                type="text"
                                value={cHolderName}
                                onChange={(e) => setCHolderName(e.target.value)}
                                placeholder="e.g. JANE DOE"
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Card Type</label>
                                <select
                                    value={cType}
                                    onChange={(e) => setCType(e.target.value as any)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                >
                                    <option value="DEBIT">DEBIT</option>
                                    <option value="PREPAID">PREPAID</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Daily Limit</label>
                                <input
                                    type="number"
                                    min={50}
                                    value={cLimit}
                                    onChange={(e) => setCLimit(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                    required
                                />
                            </div>
                        </div>
                        {cardFeeCalc && (
                            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                                <div className="flex items-center justify-between font-semibold text-slate-800">
                                    <span>ATM Card Request Tariff</span>
                                    <span className="font-mono text-indigo-700">
                                        {cWaiveFee ? "0.00 (Waived)" : `${Number(cardFeeCalc.total_fee).toLocaleString()} ${cardFeeCalc.currency_code}`}
                                    </span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                    {cardFeeCalc.calculation_breakdown}
                                </div>
                                <label className="flex items-center gap-2 pt-1 text-slate-700 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={cWaiveFee}
                                        onChange={(e) => setCWaiveFee(e.target.checked)}
                                        className="rounded border-slate-300"
                                    />
                                    <span>Waive card fee</span>
                                </label>
                            </div>
                        )}
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
                        >
                            Issue Card
                        </button>
                    </form>

                    <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="p-4 border-b border-slate-200 font-semibold text-slate-900">
                            Issued Cards ({cards.length})
                        </div>
                        <table className="w-full text-sm">
                            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                                <tr>
                                    <th className="px-4 py-3 text-left">Card #</th>
                                    <th className="px-4 py-3 text-left">Holder</th>
                                    <th className="px-4 py-3 text-left">Account</th>
                                    <th className="px-4 py-3 text-right">Daily Limit</th>
                                    <th className="px-4 py-3 text-right">Fee</th>
                                    <th className="px-4 py-3 text-left">Status</th>
                                    <th className="px-4 py-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {cards.map((c) => (
                                    <tr key={c.id} className="hover:bg-slate-50">
                                        <td className="px-4 py-3 font-mono font-medium">{c.card_number_masked}</td>
                                        <td className="px-4 py-3 text-slate-700">{c.card_holder_name}</td>
                                        <td className="px-4 py-3 text-slate-600">{c.account_number}</td>
                                        <td className="px-4 py-3 text-right">{Number(c.daily_withdrawal_limit).toLocaleString()}</td>
                                        <td className="px-4 py-3 text-right font-mono text-xs text-slate-700">
                                            {c.fee_waived ? "Waived" : Number(c.fee_amount || 0) > 0 ? Number(c.fee_amount).toLocaleString() : "0"}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2 py-0.5 text-xs rounded-full border ${BADGE[c.status] || ""}`}>
                                                {c.status}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            {c.status === "ACTIVE" ? (
                                                <button
                                                    onClick={() => handleCardStatus(c, "BLOCKED")}
                                                    className="text-xs font-medium text-rose-600 hover:underline"
                                                >
                                                    Block
                                                </button>
                                            ) : c.status === "BLOCKED" ? (
                                                <button
                                                    onClick={() => handleCardStatus(c, "ACTIVE")}
                                                    className="text-xs font-medium text-emerald-600 hover:underline"
                                                >
                                                    Unblock
                                                </button>
                                            ) : null}
                                        </td>
                                    </tr>
                                ))}
                                {cards.length === 0 && (
                                    <tr>
                                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                                            No ATM cards issued yet.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {tab === "transactions" && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form onSubmit={handleProcessTx} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4 h-fit">
                        <h2 className="font-semibold text-slate-900">Process ATM Transaction</h2>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">ATM Terminal</label>
                            <select
                                value={txTerminalId}
                                onChange={(e) => setTxTerminalId(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            >
                                {terminals.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.terminal_code} — {t.terminal_name} ({t.status})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">ATM Card</label>
                            <select
                                value={txCardId}
                                onChange={(e) => setTxCardId(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                required
                            >
                                {cards.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.card_number_masked} — {c.card_holder_name} ({c.status})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                                <select
                                    value={txType}
                                    onChange={(e) => setTxType(e.target.value as any)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                >
                                    <option value="WITHDRAWAL">WITHDRAWAL</option>
                                    <option value="DEPOSIT">DEPOSIT</option>
                                    <option value="BALANCE_INQUIRY">BALANCE INQUIRY</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Amount</label>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    disabled={txType === "BALANCE_INQUIRY"}
                                    value={txAmount}
                                    onChange={(e) => setTxAmount(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
                                />
                            </div>
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
                        >
                            Submit Transaction
                        </button>
                    </form>

                    <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="p-4 border-b border-slate-200 font-semibold text-slate-900">
                            Recent ATM Transactions ({transactions.length})
                        </div>
                        <table className="w-full text-sm">
                            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                                <tr>
                                    <th className="px-4 py-3 text-left">Reference</th>
                                    <th className="px-4 py-3 text-left">Type</th>
                                    <th className="px-4 py-3 text-right">Amount</th>
                                    <th className="px-4 py-3 text-left">Status</th>
                                    <th className="px-4 py-3 text-left">Reason / Notes</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {transactions.map((tx) => (
                                    <tr key={tx.id} className="hover:bg-slate-50">
                                        <td className="px-4 py-3 font-mono text-xs">{tx.reference_number}</td>
                                        <td className="px-4 py-3 font-medium">{tx.transaction_type}</td>
                                        <td className="px-4 py-3 text-right">
                                            {tx.currency} {Number(tx.amount).toLocaleString()}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2 py-0.5 text-xs rounded-full border ${BADGE[tx.status] || ""}`}>
                                                {tx.status}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-xs text-slate-500">{tx.decline_reason || "—"}</td>
                                    </tr>
                                ))}
                                {transactions.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                                            No ATM transactions yet.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
};
export default AtmPage;
