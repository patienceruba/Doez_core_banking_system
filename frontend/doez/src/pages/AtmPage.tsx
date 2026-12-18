import React, { useEffect, useState } from "react";
import { api, formatErrorMessage } from "../api/client";
import { AtmAPI } from "../api/atm";
import { feesApi, type FeeCalculationResponse } from "../api/fees";
import type { AtmCard, AtmSummary, AtmTerminal, AtmTransaction } from "../api/atm";
import { useLanguage } from "../context/LanguageContext";

interface AccountOption {
    id: string;
    account_number: string;
    account_name?: string;
    currency?: string;
    currency_code?: string;
}

const BADGE: Record<string, string> = {
    ONLINE: "bg-emerald-50 text-emerald-700 border-emerald-200",
    OFFLINE: "bg-paper-3 text-ink-2 border-rule",
    MAINTENANCE: "bg-amber-50 text-amber-700 border-amber-200",
    OUT_OF_CASH: "bg-rose-50 text-rose-700 border-rose-200",
    ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
    BLOCKED: "bg-rose-50 text-rose-700 border-rose-200",
    APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    DECLINED: "bg-rose-50 text-rose-700 border-rose-200",
};

export const AtmPage: React.FC = () => {
    const { t } = useLanguage();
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
            setNotice(t("Registered ATM {{code}} ({{name}})", { code: t.terminal_code, name: t.terminal_name }));
            setTCode("");
            setTName("");
            setTLocation("");
            await loadAll();
        } catch (err: any) {
            setError(err?.response?.data?.detail || t("Failed to register ATM"));
        }
    };

    const handleReplenish = async (terminal: AtmTerminal, operation_type: "LOAD" | "UNLOAD") => {
        const amtStr = window.prompt(t("Enter amount to {{operation}} for {{code}}:", {
            operation: t(operation_type === "LOAD" ? "load" : "unload"),
            code: terminal.terminal_code,
        }), "10000");
        if (!amtStr) return;
        const amount = Number(amtStr);
        if (!amount || amount <= 0) return;
        setError(null);
        setNotice(null);
        try {
            await AtmAPI.replenishTerminal(terminal.id, { operation_type, amount });
            setNotice(t(operation_type === "LOAD"
                ? "Loaded {{amount}} {{currency}} on ATM {{code}}"
                : "Unloaded {{amount}} {{currency}} on ATM {{code}}", {
                amount: amount.toLocaleString(),
                currency: terminal.currency,
                code: terminal.terminal_code,
            }));
            await loadAll();
        } catch (err: any) {
            setError(err?.response?.data?.detail || t("Failed to replenish ATM"));
        }
    };

    const handleTerminalStatus = async (terminal: AtmTerminal, status: AtmTerminal["status"]) => {
        setError(null);
        try {
            await AtmAPI.updateTerminalStatus(terminal.id, status);
            await loadAll();
        } catch (err: any) {
            setError(err?.response?.data?.detail || t("Failed to update terminal status"));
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
                ? t(" Fee collected: {{amount}}.", { amount: Number(c.fee_amount).toLocaleString() })
                : c.fee_waived ? t(" Fee waived.") : "";
            setNotice(t("Issued card {{number}} for {{name}}.{{fee}}", {
                number: c.card_number_masked,
                name: c.card_holder_name,
                fee: feeTxt,
            }));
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
            setError(err?.response?.data?.detail || t("Failed to update card status"));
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
                setNotice(t("ATM {{type}} approved ({{reference}})", {
                    type: t(tx.transaction_type),
                    reference: tx.reference_number,
                }));
            } else {
                setError(t("ATM {{type}} declined: {{reason}}", {
                    type: t(tx.transaction_type),
                    reason: tx.decline_reason || t("Rejected"),
                }));
            }
            await loadAll();
        } catch (err: any) {
            setError(err?.response?.data?.detail || t("Failed to process ATM transaction"));
        }
    };

    return (
        <div className="p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-ink">{t("ATM Network &amp; Cards")}</h1>
                    <p className="text-sm text-muted">
                        {t("Manage ATM terminals, cash cassette replenishment, debit cards, and real-time ATM transactions.")}</p>
                </div>
                <button
                    onClick={loadAll}
                    disabled={loading}
                    className="px-4 py-2 text-sm font-medium rounded-lg border border-rule-2 bg-paper-2 hover:bg-paper-3"
                >
                    {loading ? "Refreshing..." : t("Refresh")}
                </button>
            </div>

            {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}
            {notice && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{notice}</div>}

            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{t("Online ATMs")}</div>
                    <div className="text-2xl font-bold text-emerald-600 mt-1">
                        {summary?.online_terminals ?? 0} / {summary?.total_terminals ?? 0}
                    </div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{t("Low Cash Alerts")}</div>
                    <div className="text-2xl font-bold text-amber-600 mt-1">{summary?.low_cash_terminals ?? 0}</div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{t("Total Cash in ATMs")}</div>
                    <div className="text-2xl font-bold text-ink mt-1">
                        {Number(summary?.total_cash_in_atms ?? 0).toLocaleString()}
                    </div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{t("Active Cards")}</div>
                    <div className="text-2xl font-bold text-ink mt-1">
                        {summary?.active_cards ?? 0} / {summary?.total_cards ?? 0}
                    </div>
                </div>
                <div className="bg-paper-2 p-4 rounded-xl border border-rule">
                    <div className="text-xs text-muted">{t("Withdrawal Volume")}</div>
                    <div className="text-2xl font-bold text-accent mt-1">
                        {Number(summary?.total_withdrawal_volume ?? 0).toLocaleString()}
                    </div>
                </div>
            </div>

            <div className="flex gap-2 border-b border-rule">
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
                                ? "border-accent text-accent"
                                : "border-transparent text-muted hover:text-ink"
                        }`}
                    >
                        {t(label)}
                    </button>
                ))}
            </div>

            {tab === "terminals" && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form onSubmit={handleCreateTerminal} className="bg-paper-2 p-5 rounded-xl border border-rule space-y-4 h-fit">
                        <h2 className="font-semibold text-ink">{t("Register ATM Terminal")}</h2>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{t("Terminal Code")}</label>
                            <input
                                type="text"
                                placeholder={t("e.g. ATM-HQ-01")}
                                value={tCode}
                                onChange={(e) => setTCode(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{t("Terminal Name")}</label>
                            <input
                                type="text"
                                placeholder={t("e.g. Main Branch Lobby ATM")}
                                value={tName}
                                onChange={(e) => setTName(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{t("Location")}</label>
                            <input
                                type="text"
                                placeholder={t("e.g. Kigali City Tower")}
                                value={tLocation}
                                onChange={(e) => setTLocation(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{t("Initial Cash Load")}</label>
                            <input
                                type="number"
                                min={0}
                                value={tCash}
                                onChange={(e) => setTCash(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                            />
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-accent text-white text-sm font-medium hover:bg-accent-hover"
                        >
                            {t("Register ATM")}</button>
                    </form>

                    <div className="lg:col-span-2 bg-paper-2 rounded-xl border border-rule overflow-hidden">
                        <div className="p-4 border-b border-rule font-semibold text-ink">
                            {t("ATM Terminals (")}{terminals.length})
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-paper-3 text-ink-2 text-xs ">
                                    <tr>
                                        <th className="px-4 py-3 text-left">{t("Terminal")}</th>
                                        <th className="px-4 py-3 text-left">{t("Location")}</th>
                                        <th className="px-4 py-3 text-right">{t("Cash Balance")}</th>
                                        <th className="px-4 py-3 text-left">{t("Status")}</th>
                                        <th className="px-4 py-3 text-right">{t("Actions")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {terminals.map((terminal) => (
                                        <tr key={terminal.id} className="hover:bg-paper-3">
                                            <td className="px-4 py-3">
                                                <div className="font-medium text-ink">{terminal.terminal_code}</div>
                                                <div className="text-xs text-muted">{terminal.terminal_name}</div>
                                            </td>
                                            <td className="px-4 py-3 text-ink-2">{terminal.location}</td>
                                            <td className="px-4 py-3 text-right font-medium text-ink">
                                                {terminal.currency} {Number(terminal.cash_balance).toLocaleString()}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2 py-0.5 text-xs rounded-full border ${BADGE[terminal.status] || ""}`}>
                                                    {t(terminal.status)}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right space-x-2">
                                                <button
                                                    onClick={() => handleReplenish(terminal, "LOAD")}
                                                    className="px-2 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-700"
                                                >
                                                    {t("Load")}</button>
                                                <button
                                                    onClick={() => handleReplenish(terminal, "UNLOAD")}
                                                    className="px-2 py-1 text-xs rounded border border-rule-2 hover:bg-paper-3"
                                                >
                                                    {t("Unload")}</button>
                                                <button
                                                    onClick={() =>
                                                        handleTerminalStatus(terminal, terminal.status === "ONLINE" ? "MAINTENANCE" : "ONLINE")
                                                    }
                                                    className="text-xs text-accent hover:underline"
                                                >
                                                    {terminal.status === "ONLINE" ? t("Maint.") : t("Online")}
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {terminals.length === 0 && (
                                        <tr>
                                            <td colSpan={5} className="px-4 py-8 text-center text-muted">
                                                {t("No ATM terminals registered yet.")}</td>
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
                    <form onSubmit={handleIssueCard} className="bg-paper-2 p-5 rounded-xl border border-rule space-y-4 h-fit">
                        <h2 className="font-semibold text-ink">{t("Issue ATM Card")}</h2>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{t("Linked Account")}</label>
                            <select
                                value={cAccountId}
                                onChange={(e) => setCAccountId(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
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
                            <label className="block text-xs font-medium text-ink-2 mb-1">{t("Cardholder Name")}</label>
                            <input
                                type="text"
                                value={cHolderName}
                                onChange={(e) => setCHolderName(e.target.value)}
                                placeholder={t("e.g. JANE DOE")}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{t("Card Type")}</label>
                                <select
                                    value={cType}
                                    onChange={(e) => setCType(e.target.value as any)}
                                    className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                >
                                    <option value="DEBIT">{t("DEBIT")}</option>
                                    <option value="PREPAID">{t("PREPAID")}</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{t("Daily Limit")}</label>
                                <input
                                    type="number"
                                    min={50}
                                    value={cLimit}
                                    onChange={(e) => setCLimit(e.target.value)}
                                    className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                    required
                                />
                            </div>
                        </div>
                        {cardFeeCalc && (
                            <div className="p-3 rounded-lg bg-paper-3 border border-rule space-y-1.5 text-xs">
                                <div className="flex items-center justify-between font-semibold text-ink">
                                    <span>{t("ATM Card Request Tariff")}</span>
                                    <span className="font-mono text-accent">
                                        {cWaiveFee ? t("0.00 (Waived)") : `${Number(cardFeeCalc.total_fee).toLocaleString()} ${cardFeeCalc.currency_code}`}
                                    </span>
                                </div>
                                <div className="text-[11px] text-muted">
                                    {cardFeeCalc.calculation_breakdown}
                                </div>
                                <label className="flex items-center gap-2 pt-1 text-ink-2 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={cWaiveFee}
                                        onChange={(e) => setCWaiveFee(e.target.checked)}
                                        className="rounded border-rule-2"
                                    />
                                    <span>{t("Waive card fee")}</span>
                                </label>
                            </div>
                        )}
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-accent text-white text-sm font-medium hover:bg-accent-hover"
                        >
                            {t("Issue Card")}</button>
                    </form>

                    <div className="lg:col-span-2 bg-paper-2 rounded-xl border border-rule overflow-hidden">
                        <div className="p-4 border-b border-rule font-semibold text-ink">
                            {t("Issued Cards (")}{cards.length})
                        </div>
                        <table className="w-full text-sm">
                            <thead className="bg-paper-3 text-ink-2 text-xs ">
                                <tr>
                                    <th className="px-4 py-3 text-left">{t("Card #")}</th>
                                    <th className="px-4 py-3 text-left">{t("Holder")}</th>
                                    <th className="px-4 py-3 text-left">{t("Account")}</th>
                                    <th className="px-4 py-3 text-right">{t("Daily Limit")}</th>
                                    <th className="px-4 py-3 text-right">{t("Fee")}</th>
                                    <th className="px-4 py-3 text-left">{t("Status")}</th>
                                    <th className="px-4 py-3 text-right">{t("Action")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
                                {cards.map((c) => (
                                    <tr key={c.id} className="hover:bg-paper-3">
                                        <td className="px-4 py-3 font-mono font-medium">{c.card_number_masked}</td>
                                        <td className="px-4 py-3 text-ink-2">{c.card_holder_name}</td>
                                        <td className="px-4 py-3 text-ink-2">{c.account_number}</td>
                                        <td className="px-4 py-3 text-right">{Number(c.daily_withdrawal_limit).toLocaleString()}</td>
                                        <td className="px-4 py-3 text-right font-mono text-xs text-ink-2">
                                            {c.fee_waived ? "Waived" : Number(c.fee_amount || 0) > 0 ? Number(c.fee_amount).toLocaleString() : "0"}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2 py-0.5 text-xs rounded-full border ${BADGE[c.status] || ""}`}>
                                                {t(c.status)}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            {c.status === "ACTIVE" ? (
                                                <button
                                                    onClick={() => handleCardStatus(c, "BLOCKED")}
                                                    className="text-xs font-medium text-rose-600 hover:underline"
                                                >
                                                    {t("Block")}</button>
                                            ) : c.status === "BLOCKED" ? (
                                                <button
                                                    onClick={() => handleCardStatus(c, "ACTIVE")}
                                                    className="text-xs font-medium text-emerald-600 hover:underline"
                                                >
                                                    {t("Unblock")}</button>
                                            ) : null}
                                        </td>
                                    </tr>
                                ))}
                                {cards.length === 0 && (
                                    <tr>
                                        <td colSpan={6} className="px-4 py-8 text-center text-muted">
                                            {t("No ATM cards issued yet.")}</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {tab === "transactions" && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form onSubmit={handleProcessTx} className="bg-paper-2 p-5 rounded-xl border border-rule space-y-4 h-fit">
                        <h2 className="font-semibold text-ink">{t("Process ATM Transaction")}</h2>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{t("ATM Terminal")}</label>
                            <select
                                value={txTerminalId}
                                onChange={(e) => setTxTerminalId(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            >
                                {terminals.map((terminal) => (
                                    <option key={terminal.id} value={terminal.id}>
                                        {terminal.terminal_code}, {terminal.terminal_name} ({t(terminal.status)})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-ink-2 mb-1">{t("ATM Card")}</label>
                            <select
                                value={txCardId}
                                onChange={(e) => setTxCardId(e.target.value)}
                                className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                required
                            >
                                {cards.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.card_number_masked}, {c.card_holder_name} ({t(c.status)})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{t("Type")}</label>
                                <select
                                    value={txType}
                                    onChange={(e) => setTxType(e.target.value as any)}
                                    className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm"
                                >
                                    <option value="WITHDRAWAL">{t("WITHDRAWAL")}</option>
                                    <option value="DEPOSIT">{t("DEPOSIT")}</option>
                                    <option value="BALANCE_INQUIRY">{t("BALANCE INQUIRY")}</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{t("Amount")}</label>
                                <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    disabled={txType === "BALANCE_INQUIRY"}
                                    value={txAmount}
                                    onChange={(e) => setTxAmount(e.target.value)}
                                    className="w-full rounded-lg border border-rule-2 px-3 py-2 text-sm disabled:bg-paper-3"
                                />
                            </div>
                        </div>
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-lg bg-accent text-white text-sm font-medium hover:bg-accent-hover"
                        >
                            {t("Submit Transaction")}</button>
                    </form>

                    <div className="lg:col-span-2 bg-paper-2 rounded-xl border border-rule overflow-hidden">
                        <div className="p-4 border-b border-rule font-semibold text-ink">
                            {t("Recent ATM Transactions (")}{transactions.length})
                        </div>
                        <table className="w-full text-sm">
                            <thead className="bg-paper-3 text-ink-2 text-xs ">
                                <tr>
                                    <th className="px-4 py-3 text-left">{t("Reference")}</th>
                                    <th className="px-4 py-3 text-left">{t("Type")}</th>
                                    <th className="px-4 py-3 text-right">{t("Amount")}</th>
                                    <th className="px-4 py-3 text-left">{t("Status")}</th>
                                    <th className="px-4 py-3 text-left">{t("Reason / Notes")}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-rule">
                                {transactions.map((tx) => (
                                    <tr key={tx.id} className="hover:bg-paper-3">
                                        <td className="px-4 py-3 font-mono text-xs">{tx.reference_number}</td>
                                        <td className="px-4 py-3 font-medium">{t(tx.transaction_type)}</td>
                                        <td className="px-4 py-3 text-right">
                                            {tx.currency} {Number(tx.amount).toLocaleString()}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2 py-0.5 text-xs rounded-full border ${BADGE[tx.status] || ""}`}>
                                                {t(tx.status)}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-xs text-muted">{tx.decline_reason || "—"}</td>
                                    </tr>
                                ))}
                                {transactions.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="px-4 py-8 text-center text-muted">
                                            {t("No ATM transactions yet.")}</td>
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
