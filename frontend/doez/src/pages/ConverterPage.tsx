import React, { useState, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CurrencyAPI } from "../api/currencies";
import { Button, Card, Input } from "../components/ui";
import { FxCandleStickChart } from "../components/FxCandleStickChart";
import { FxCurrencyComparison } from "../components/FxCurrencyComparison";
import { usePermissions } from "../hooks/usePermissions";
import { useLanguage } from "../context/LanguageContext";

const POPULAR_CURRENCIES = [
    { code: "USD", name: "US Dollar", symbol: "$" },
    { code: "RWF", name: "Rwandan Franc", symbol: "FRw" },
    { code: "EUR", name: "Euro", symbol: "€" },
    { code: "GBP", name: "British Pound", symbol: "£" },
    { code: "KES", name: "Kenyan Shilling", symbol: "KSh" },
    { code: "UGX", name: "Ugandan Shilling", symbol: "USh" },
    { code: "TZS", name: "Tanzanian Shilling", symbol: "TSh" },
    { code: "CAD", name: "Canadian Dollar", symbol: "C$" },
    { code: "CNY", name: "Chinese Yuan", symbol: "¥" },
    { code: "JPY", name: "Japanese Yen", symbol: "¥" },
    { code: "AED", name: "UAE Dirham", symbol: "د.إ" },
];

export const ConverterPage: React.FC = () => {
    const { t } = useLanguage();
    const { hasPermission, isAdmin, canConvertFX, canSyncFXRates } = usePermissions();
    const canConvert = Boolean(
        isAdmin ||
        canConvertFX ||
        hasPermission("CURRENCY_CONVERTER_EXECUTE") ||
        hasPermission("CURRENCY_FXCONVERT_EXECUTE") ||
        hasPermission("CURRENCY_EXCHANGERATE_VIEW") ||
        hasPermission("CURRENCY_CURRENCY_VIEW")
    );
    const canSyncRates = Boolean(
        isAdmin ||
        canSyncFXRates ||
        hasPermission("CURRENCY_EXCHANGERATE_SYNC") ||
        hasPermission("CURRENCY_EXCHANGERATE_UPDATE") ||
        hasPermission("CURRENCY_CURRENCY_UPDATE")
    );

    const [activeTab, setActiveTab] = useState<"CONVERTER" | "COMPARISON">("CONVERTER");
    const [from, setFrom] = useState("USD");
    const [to, setTo] = useState("RWF");
    const [amount, setAmount] = useState("100");
    const [syncMessage, setSyncMessage] = useState<string | null>(null);

    // List active currencies from DB
    const { data: currencies } = useQuery({
        queryKey: ["currencies"],
        queryFn: () => CurrencyAPI.list(true),
    });

    // Fetch Live Rates Map for comparison
    const { data: liveRatesData, refetch: refetchLiveRates } = useQuery({
        queryKey: ["liveRates", "USD"],
        queryFn: () => CurrencyAPI.getLiveRates("USD"),
    });

    const liveRatesMap = liveRatesData?.conversion_rates || {};

    // Conversion mutation
    const mut = useMutation({
        mutationFn: () => CurrencyAPI.convert({ from_currency: from, to_currency: to, amount }),
    });

    // Sync Live Market Rates mutation
    const syncMut = useMutation({
        mutationFn: () => CurrencyAPI.syncLiveRates("USD"),
        onSuccess: (data: any) => {
            setSyncMessage(`Live Rates Synced (${data.synced_pairs_count || 0} pairs updated via ExchangeRate-API)`);
            mut.mutate();
            refetchLiveRates();
            setTimeout(() => setSyncMessage(null), 5000);
        },
        onError: (err: any) => {
            setSyncMessage(`Sync failed: ${err.message}`);
        },
    });

    // Initial conversion on mount and when currency changes
    useEffect(() => {
        mut.mutate();
    }, [from, to]);

    const handleSwap = () => {
        setFrom(to);
        setTo(from);
    };

    const handleSelectPairFromComparison = (base: string, target: string) => {
        setFrom(base);
        setTo(target);
        setActiveTab("CONVERTER");
    };

    const currentLiveRate = mut.data ? parseFloat(mut.data.rate) || 1476.6452 : 1476.6452;

    // Comprehensive list of all available world currencies
    const activeCurrencyList = React.useMemo(() => {
        const listMap = new Map<string, any>();
        // 1. Add DB currencies
        (currencies || []).forEach((c: any) => listMap.set(c.code, c));
        // 2. Add popular fallback
        POPULAR_CURRENCIES.forEach((c) => {
            if (!listMap.has(c.code)) listMap.set(c.code, c);
        });
        // 3. Add any currencies returned from live ExchangeRate-API
        Object.keys(liveRatesMap).forEach((code) => {
            if (!listMap.has(code)) {
                listMap.set(code, { code, name: `${code} Currency`, symbol: code });
            }
        });
        return Array.from(listMap.values()).sort((a, b) => a.code.localeCompare(b.code));
    }, [currencies, liveRatesMap]);

    return (
        <div className="p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
            {/* Header Banner */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-paper-2 border border-rule p-5 rounded-card shadow-card">
                <div className="space-y-1">
                    <h1 className="font-display text-xl font-bold tracking-tight text-ink">
                        {t("Foreign Exchange &amp; Multi-Currency Analytics")}</h1>
                    <p className="text-xs text-muted">
                        {t("Live institutional rate conversions, real-time candlestick charts, and multi-currency comparison matrix")}</p>
                </div>

                {canSyncRates && (
                    <div className="flex items-center gap-3 shrink-0">
                        <Button
                            onClick={() => syncMut.mutate()}
                            disabled={syncMut.isPending}
                            variant="primary"
                            size="sm"
                        >
                            {syncMut.isPending ? "Syncing Live Rates…" : "Sync Live Market Rates"}
                        </Button>
                    </div>
                )}
            </div>

            {syncMessage && (
                <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-success text-xs flex items-center justify-between">
                    <span className="font-semibold">{syncMessage}</span>
                    <button
                        type="button"
                        onClick={() => setSyncMessage(null)}
                        className="text-success hover:underline font-medium cursor-pointer"
                    >
                        {t("Dismiss")}</button>
                </div>
            )}

            {/* Navigation Tabs */}
            <div className="flex items-center gap-2 bg-slate-200/70 p-1.5 rounded-2xl border border-rule-2/60 shadow-inner">
                <button
                    type="button"
                    onClick={() => setActiveTab("CONVERTER")}
                    className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
                        activeTab === "CONVERTER"
                            ? "bg-paper-2 text-ink shadow-sm ring-1 ring-slate-200"
                            : "text-ink-2 hover:text-ink hover:bg-paper-2/50"
                    }`}
                >
                    <span>{t("1-on-1 Converter & Candlestick Feed")}</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("COMPARISON")}
                    className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
                        activeTab === "COMPARISON"
                            ? "bg-paper-2 text-ink shadow-sm ring-1 ring-slate-200"
                            : "text-ink-2 hover:text-ink hover:bg-paper-2/50"
                    }`}
                >
                    <span>{t("Multi-Currency Comparison & Performance Matrix")}</span>
                </button>
            </div>

            {/* ═══════════════════ TAB 1: 1-ON-1 CONVERTER & LIVE CANDLESTICK ═══════════════════ */}
            {activeTab === "CONVERTER" && (
                <div className="space-y-6">
                    {/* Main Converter Card */}
                    <Card className="p-6 space-y-6 shadow-sm border border-rule rounded-3xl bg-paper-2">
                        <div className="grid grid-cols-1 md:grid-cols-7 gap-4 items-end">
                            {/* From Currency */}
                            <div className="md:col-span-3 space-y-1.5">
                                <label className="text-xs font-bold text-ink-2 ">{t("From Currency")}</label>
                                <div className="flex gap-2">
                                    <select
                                        value={from}
                                        onChange={(e) => setFrom(e.target.value)}
                                        className="w-full bg-paper-3 border border-rule rounded-xl px-3 py-2.5 text-sm font-semibold text-ink focus:ring-2 focus:ring-accent focus:outline-none"
                                    >
                                        {activeCurrencyList.map((c: any) => (
                                            <option key={c.code} value={c.code}>
                                                {c.code}, {c.name} ({c.symbol || c.code})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            {/* Swap Button */}
                            <div className="md:col-span-1 flex justify-center pb-0.5">
                                <button
                                    type="button"
                                    onClick={handleSwap}
                                    title={t("Swap currencies")}
                                    className="p-3 rounded-2xl bg-paper-3 hover:bg-indigo-50 hover:text-accent border border-rule transition text-ink-2 flex items-center justify-center text-sm shadow-xs"
                                >
                                    ⇄
                                </button>
                            </div>

                            {/* To Currency */}
                            <div className="md:col-span-3 space-y-1.5">
                                <label className="text-xs font-bold text-ink-2 ">{t("To Currency")}</label>
                                <div className="flex gap-2">
                                    <select
                                        value={to}
                                        onChange={(e) => setTo(e.target.value)}
                                        className="w-full bg-paper-3 border border-rule rounded-xl px-3 py-2.5 text-sm font-semibold text-ink focus:ring-2 focus:ring-accent focus:outline-none"
                                    >
                                        {activeCurrencyList.map((c: any) => (
                                            <option key={c.code} value={c.code}>
                                                {c.code}, {c.name} ({c.symbol || c.code})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </div>

                        {/* Amount Input */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-ink-2 ">{t("Amount to Convert")}</label>
                            <div className="relative">
                                <Input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={amount}
                                    onChange={(e) => setAmount(e.target.value)}
                                    className="text-lg font-bold py-3 pl-4 pr-16 bg-paper-3 border-rule rounded-xl w-full"
                                    placeholder={t("Enter amount")}
                                />
                                <span className="absolute right-4 top-3 text-sm font-mono font-bold text-muted">
                                    {from}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-3">
                            <Button
                                onClick={() => mut.mutate()}
                                disabled={mut.isPending || !amount || !canConvert}
                                className="px-6 py-2.5 bg-accent hover:bg-accent-hover text-white font-bold rounded-xl shadow-md shadow-indigo-600/20 transition text-sm disabled:opacity-50"
                            >
                                {mut.isPending ? "Converting..." : "Calculate Conversion"}
                            </Button>
                            {!canConvert && (
                                <span className="text-xs text-amber-600 font-semibold">{t("FX conversion permission required")}</span>
                            )}
                        </div>

                        {mut.error && (
                            <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs">
                                {(mut.error as any).message}
                            </div>
                        )}

                        {/* Conversion Result Box */}
                        {mut.data && (
                            <div className="mt-4 p-5 bg-paper-3 border border-rule rounded-card space-y-3">
                                <div className="flex items-center justify-between text-xs text-muted font-semibold">
                                    <span>{t("Conversion Output")}</span>
                                    <span className="text-success font-semibold bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-md">
                                        {t("Verified Market Rate")}</span>
                                </div>
                                <div className="flex items-baseline gap-3">
                                    <span className="text-xl sm:text-2xl font-bold tabular-nums break-words text-ink tracking-tight font-mono">
                                        {Number(mut.data.converted_amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
                                    </span>
                                    <span className="text-lg font-bold text-accent">
                                        {mut.data.to_currency}
                                    </span>
                                </div>
                                <div className="pt-2 border-t border-rule/80 flex flex-col sm:flex-row sm:items-center justify-between text-xs text-ink-2 gap-2">
                                    <span>
                                        {t("Rate Multiplier:")}<strong className="text-ink font-mono">1 {mut.data.from_currency} = {mut.data.rate} {mut.data.to_currency}</strong>
                                    </span>
                                    <span className="text-muted font-mono text-[11px]">
                                        {t("Effective Date:")}{new Date(mut.data.effective_date).toLocaleString()}
                                    </span>
                                </div>
                            </div>
                        )}
                    </Card>

                    {/* Live Candlestick Technical Chart */}
                    <FxCandleStickChart
                        fromCurrency={from}
                        toCurrency={to}
                        baseRate={currentLiveRate}
                        effectiveDate={mut.data?.effective_date}
                    />

                    {/* Quick Live Market Rates Shortcuts */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {[
                            { base: "USD", target: "RWF", label: "USD / RWF" },
                            { base: "EUR", target: "RWF", label: "EUR / RWF" },
                            { base: "GBP", target: "RWF", label: "GBP / RWF" },
                            { base: "KES", target: "RWF", label: "KES / RWF" },
                        ].map((pair) => {
                            const isActive = from === pair.base && to === pair.target;
                            return (
                                <div
                                    key={pair.label}
                                    onClick={() => {
                                        setFrom(pair.base);
                                        setTo(pair.target);
                                    }}
                                    className={`p-4 rounded-2xl cursor-pointer transition space-y-1 border ${
                                        isActive
                                            ? "bg-indigo-50 border-accent shadow-sm ring-2 ring-accent/20"
                                            : "bg-paper-2 border-rule hover:border-indigo-400 hover:shadow-sm"
                                    }`}
                                >
                                    <p className="text-[10px] font-bold text-muted ">{pair.label}</p>
                                    <p className={`text-xs font-semibold ${isActive ? "text-accent font-bold" : "text-accent"}`}>
                                        {isActive ? "● Active Chart Pair" : "Click to select pair"}
                                    </p>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* ═══════════════════ TAB 2: MULTI-CURRENCY COMPARISON & PERFORMANCE ═══════════════════ */}
            {activeTab === "COMPARISON" && (
                <FxCurrencyComparison
                    currencies={activeCurrencyList}
                    liveRatesMap={liveRatesMap}
                    onSelectPair={handleSelectPairFromComparison}
                />
            )}
        </div>
    );
};