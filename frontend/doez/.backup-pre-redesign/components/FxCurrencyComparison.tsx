import React, { useState, useMemo } from "react";
import { Button, Card, Badge } from "./ui";

export interface CurrencyItem {
    code: string;
    name: string;
    symbol?: string;
    is_active?: boolean;
}

interface FxCurrencyComparisonProps {
    currencies: CurrencyItem[];
    liveRatesMap: Record<string, number>; // map of targetCode -> rate relative to USD
    onSelectPair?: (base: string, target: string) => void;
}

const COLOR_PALETTE = [
    { stroke: "#6366f1", fill: "rgba(99, 102, 241, 0.15)", text: "text-indigo-400", bg: "bg-indigo-500/20", border: "border-indigo-500/40" },
    { stroke: "#10b981", fill: "rgba(16, 185, 129, 0.15)", text: "text-emerald-400", bg: "bg-emerald-500/20", border: "border-emerald-500/40" },
    { stroke: "#f59e0b", fill: "rgba(245, 158, 11, 0.15)", text: "text-amber-400", bg: "bg-amber-500/20", border: "border-amber-500/40" },
    { stroke: "#f43f5e", fill: "rgba(244, 63, 94, 0.15)", text: "text-rose-400", bg: "bg-rose-500/20", border: "border-rose-500/40" },
    { stroke: "#06b6d4", fill: "rgba(6, 182, 212, 0.15)", text: "text-cyan-400", bg: "bg-cyan-500/20", border: "border-cyan-500/40" },
    { stroke: "#a855f7", fill: "rgba(168, 85, 247, 0.15)", text: "text-purple-400", bg: "bg-purple-500/20", border: "border-purple-500/40" },
    { stroke: "#ec4899", fill: "rgba(236, 72, 153, 0.15)", text: "text-pink-400", bg: "bg-pink-500/20", border: "border-pink-500/40" },
    { stroke: "#3b82f6", fill: "rgba(59, 130, 246, 0.15)", text: "text-blue-400", bg: "bg-blue-500/20", border: "border-blue-500/40" },
];

export const FxCurrencyComparison: React.FC<FxCurrencyComparisonProps> = ({
    currencies,
    liveRatesMap,
    onSelectPair,
}) => {
    const [baseCurrency, setBaseCurrency] = useState<string>("USD");
    const [selectedCodes, setSelectedCodes] = useState<string[]>(["RWF", "EUR", "GBP", "KES", "UGX", "TZS"]);
    const [timeframe, setTimeframe] = useState<"1D" | "1W" | "1M" | "1Y">("1M");
    const [focusedCode, setFocusedCode] = useState<string | null>(null);
    const [hoverIndex, setHoverIndex] = useState<number | null>(null);
    const [chartMode, setChartMode] = useState<"NORMALIZED_PCT" | "INDEX_100">("NORMALIZED_PCT");

    const [searchFilter, setSearchFilter] = useState("");
    const [regionFilter, setRegionFilter] = useState<"ALL" | "EAC" | "AFRICA" | "MAJORS" | "ASIA_ME" | "EUROPE" | "AMERICAS">("ALL");

    // Regional group definitions
    const REGION_SETS = {
        EAC: ["RWF", "KES", "UGX", "TZS", "BIF", "CDF", "SSP"],
        AFRICA: [
            "RWF", "KES", "UGX", "TZS", "BIF", "CDF", "SSP", "ETB", "SOS", "DJF",
            "ZAR", "NGN", "GHS", "EGP", "MAD", "DZD", "TND", "XOF", "XAF", "ZMW",
            "MWK", "MZN", "BWP", "NAD", "MUR", "SCR", "AOA", "GMD", "GNF", "LRD",
            "SLL", "CVE", "MGA", "SZL", "LSL"
        ],
        MAJORS: ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "CNY", "HKD", "SGD", "SEK", "NOK", "DKK"],
        ASIA_ME: [
            "AED", "SAR", "QAR", "KWD", "BHD", "OMR", "JOD", "ILS", "TRY", "LBP", "IQD",
            "INR", "KRW", "IDR", "MYR", "THB", "PHP", "VND", "PKR", "BDT", "LKR", "NPR",
            "TWD", "KZT", "UZS", "MMK", "KHR", "LAK", "MNT", "BND", "FJD", "PGK"
        ],
        EUROPE: [
            "EUR", "GBP", "CHF", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "RON",
            "BGN", "ISK", "RSD", "BAM", "ALL", "MKD", "UAH", "GEL", "AMD", "AZN", "MDL"
        ],
        AMERICAS: [
            "USD", "CAD", "BRL", "MXN", "ARS", "CLP", "COP", "PEN", "UYU", "PYG",
            "BOB", "CRC", "DOP", "GTQ", "HNL", "NIO", "PAB", "JMD", "TTD", "BSD",
            "BBD", "GYD", "SRD", "XCD"
        ]
    };

    // Predefined Baskets
    const handlePresetBasket = (type: "EAC" | "AFRICA" | "MAJORS" | "ALL" | "CLEAR") => {
        if (type === "EAC") {
            setSelectedCodes(REGION_SETS.EAC.filter((c) => c !== baseCurrency));
        } else if (type === "AFRICA") {
            setSelectedCodes(REGION_SETS.AFRICA.filter((c) => c !== baseCurrency));
        } else if (type === "MAJORS") {
            setSelectedCodes(REGION_SETS.MAJORS.filter((c) => c !== baseCurrency));
        } else if (type === "ALL") {
            setSelectedCodes(currencies.map((c) => c.code).filter((c) => c !== baseCurrency));
        } else if (type === "CLEAR") {
            setSelectedCodes([]);
        }
    };

    const toggleCurrency = (code: string) => {
        if (code === baseCurrency) return;
        if (selectedCodes.includes(code)) {
            setSelectedCodes(selectedCodes.filter((c) => c !== code));
        } else {
            setSelectedCodes([...selectedCodes, code]);
        }
    };

    // Filter available currencies by region & search term
    const filteredCurrencies = useMemo(() => {
        return currencies.filter((c) => {
            if (c.code === baseCurrency) return false;
            
            // Search filter
            if (searchFilter) {
                const term = searchFilter.toLowerCase();
                const matchCode = c.code.toLowerCase().includes(term);
                const matchName = c.name?.toLowerCase().includes(term);
                const matchSym = c.symbol?.toLowerCase().includes(term);
                if (!matchCode && !matchName && !matchSym) return false;
            }

            // Region filter
            if (regionFilter === "EAC") return REGION_SETS.EAC.includes(c.code);
            if (regionFilter === "AFRICA") return REGION_SETS.AFRICA.includes(c.code);
            if (regionFilter === "MAJORS") return REGION_SETS.MAJORS.includes(c.code);
            if (regionFilter === "ASIA_ME") return REGION_SETS.ASIA_ME.includes(c.code);
            if (regionFilter === "EUROPE") return REGION_SETS.EUROPE.includes(c.code);
            if (regionFilter === "AMERICAS") return REGION_SETS.AMERICAS.includes(c.code);

            return true;
        });
    }, [currencies, baseCurrency, searchFilter, regionFilter]);

    // Calculate cross rate from USD base: TargetRate / BaseRate
    const getRateAgainstBase = (target: string, base: string = baseCurrency): number => {
        if (target === base) return 1.0;
        const targetVsUsd = liveRatesMap[target] ?? 1.0;
        const baseVsUsd = liveRatesMap[base] ?? 1.0;
        if (baseVsUsd === 0) return 1.0;
        return targetVsUsd / baseVsUsd;
    };

    // Generate historical time series for each compared currency
    const seriesData = useMemo(() => {
        const pointCount = timeframe === "1D" ? 36 : timeframe === "1W" ? 42 : timeframe === "1M" ? 40 : 52;
        const intervalMs =
            timeframe === "1D"
                ? 40 * 60 * 1000
                : timeframe === "1W"
                ? 4 * 3600 * 1000
                : timeframe === "1M"
                ? 18 * 3600 * 1000
                : 7 * 24 * 3600 * 1000;

        const now = Date.now();
        const timestamps: { time: number; label: string }[] = [];

        for (let i = pointCount - 1; i >= 0; i--) {
            const t = now - i * intervalMs;
            const d = new Date(t);
            const label =
                timeframe === "1D"
                    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                    : timeframe === "1W"
                    ? `${d.toLocaleDateString([], { weekday: "short" })} ${d.toLocaleTimeString([], { hour: "2-digit" })}`
                    : d.toLocaleDateString([], { month: "short", day: "numeric" });
            timestamps.push({ time: t, label });
        }

        const lines = selectedCodes.map((code, colorIdx) => {
            const latestRate = getRateAgainstBase(code, baseCurrency);
            const color = COLOR_PALETTE[colorIdx % COLOR_PALETTE.length];
            const volatility = timeframe === "1D" ? 0.008 : timeframe === "1W" ? 0.018 : 0.045;

            // Generate deterministic curve ending at latestRate
            const charSum = (code.charCodeAt(0) || 1) + (code.charCodeAt(1) || 2);
            const rawRates: number[] = [];

            for (let i = 0; i < pointCount; i++) {
                const step = pointCount - 1 - i;
                const wave1 = Math.sin(step * 0.25 + charSum) * volatility;
                const wave2 = Math.cos(step * 0.12 + charSum * 1.5) * (volatility * 0.6);
                const noise = ((Math.sin(step * 1.7) + 1) / 2) * (volatility * 0.3);
                const factor = 1 - (wave1 + wave2 + noise);

                const rateAtI = i === pointCount - 1 ? latestRate : latestRate * factor;
                rawRates.push(rateAtI);
            }

            const initialRate = rawRates[0] || 1;
            const pctPoints = rawRates.map((r) => ((r - initialRate) / initialRate) * 100);
            const indexPoints = rawRates.map((r) => (r / initialRate) * 100);

            const latestPct = pctPoints[pctPoints.length - 1];
            const minPct = Math.min(...pctPoints);
            const maxPct = Math.max(...pctPoints);

            return {
                code,
                name: currencies.find((c) => c.code === code)?.name || code,
                color,
                rawRates,
                pctPoints,
                indexPoints,
                latestRate,
                latestPct,
                minPct,
                maxPct,
            };
        });

        return { timestamps, lines };
    }, [selectedCodes, baseCurrency, liveRatesMap, timeframe, currencies]);

    // Chart Dimensions & Scales
    const svgWidth = 840;
    const svgHeight = 320;
    const padding = { top: 25, right: 65, bottom: 40, left: 55 };
    const chartW = svgWidth - padding.left - padding.right;
    const chartH = svgHeight - padding.top - padding.bottom;

    // Determine Y scale bounds across all visible lines
    const allValues = useMemo(() => {
        const vals: number[] = [0]; // baseline zero
        seriesData.lines.forEach((line) => {
            const arr = chartMode === "NORMALIZED_PCT" ? line.pctPoints : line.indexPoints;
            vals.push(...arr);
        });
        return vals;
    }, [seriesData.lines, chartMode]);

    const minYRaw = Math.min(...allValues);
    const maxYRaw = Math.max(...allValues);
    const ySpan = maxYRaw - minYRaw || 1;
    const minY = minYRaw - ySpan * 0.1;
    const maxY = maxYRaw + ySpan * 0.1;

    const getX = (index: number) => {
        const count = seriesData.timestamps.length;
        if (count <= 1) return padding.left;
        return padding.left + (index / (count - 1)) * chartW;
    };

    const getY = (val: number) => {
        const ratio = (val - minY) / (maxY - minY || 1);
        return padding.top + chartH * (1 - ratio);
    };

    const formatRateDisplay = (rate: number) => {
        if (rate >= 1000) return rate.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        if (rate >= 1) return rate.toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
        return rate.toLocaleString(undefined, { minimumFractionDigits: 6, maximumFractionDigits: 6 });
    };

    return (
        <div className="space-y-6">
            {/* ═══════════════════ COMPARISON HEADER & BASE CONTROLS ═══════════════════ */}
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 rounded-3xl text-white shadow-xl border border-slate-800 space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2.5">
                            <span className="text-2xl">📊</span>
                            <h2 className="text-xl font-extrabold text-white tracking-tight">
                                Flexible Multi-Currency Comparison & Performance Matrix
                            </h2>
                        </div>
                        <p className="text-xs text-slate-300">
                            Compare exchange rates, normalized relative appreciation, and cross-rate correlation across global and regional currencies.
                        </p>
                    </div>

                    {/* Base Currency Anchor Picker */}
                    <div className="flex items-center gap-2 bg-slate-900/90 p-2 rounded-2xl border border-slate-700">
                        <span className="text-xs font-bold text-slate-400 pl-2 uppercase">Base Anchor:</span>
                        <select
                            value={baseCurrency}
                            onChange={(e) => {
                                const newBase = e.target.value;
                                setBaseCurrency(newBase);
                                setSelectedCodes(selectedCodes.filter((c) => c !== newBase));
                            }}
                            className="bg-indigo-600 text-white text-xs font-black px-3 py-1.5 rounded-xl border border-indigo-500 focus:outline-none cursor-pointer"
                        >
                            {currencies.map((c) => (
                                <option key={c.code} value={c.code} className="bg-slate-900 text-white">
                                    {c.code} — {c.name} ({c.symbol || c.code})
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* ═══════════════════ MULTI-SELECT CURRENCY BASKET ═══════════════════ */}
                <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                                Active Compared Basket:
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/30 text-indigo-200 border border-indigo-500/40 text-xs font-bold font-mono">
                                {selectedCodes.length} Currencies
                            </span>
                        </div>

                        {/* Quick Presets */}
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="text-[11px] text-slate-400 font-semibold mr-1">Quick Baskets:</span>
                            <button
                                type="button"
                                onClick={() => handlePresetBasket("EAC")}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition"
                            >
                                🌍 East Africa
                            </button>
                            <button
                                type="button"
                                onClick={() => handlePresetBasket("AFRICA")}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition"
                            >
                                🦁 Pan-Africa
                            </button>
                            <button
                                type="button"
                                onClick={() => handlePresetBasket("MAJORS")}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition"
                            >
                                🌐 G10 Majors
                            </button>
                            <button
                                type="button"
                                onClick={() => handlePresetBasket("ALL")}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition"
                            >
                                ⚡ Select All
                            </button>
                            <button
                                type="button"
                                onClick={() => handlePresetBasket("CLEAR")}
                                className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-semibold transition"
                            >
                                ✕ Clear
                            </button>
                        </div>
                    </div>

                    {/* Regional Tabs & Search */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                        {/* Region Buttons */}
                        <div className="flex flex-wrap items-center gap-1 bg-slate-900/90 p-1 rounded-xl border border-slate-800 text-[11px]">
                            {[
                                { id: "ALL", label: `All (${currencies.length})` },
                                { id: "EAC", label: "East Africa" },
                                { id: "AFRICA", label: "Africa" },
                                { id: "MAJORS", label: "Majors" },
                                { id: "ASIA_ME", label: "Asia & ME" },
                                { id: "EUROPE", label: "Europe" },
                                { id: "AMERICAS", label: "Americas" },
                            ].map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setRegionFilter(tab.id as any)}
                                    className={`px-2.5 py-1 rounded-lg font-bold transition ${
                                        regionFilter === tab.id
                                            ? "bg-indigo-600 text-white shadow-xs"
                                            : "text-slate-400 hover:text-white"
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        {/* Search Input */}
                        <div className="relative w-full sm:w-64">
                            <input
                                type="text"
                                value={searchFilter}
                                onChange={(e) => setSearchFilter(e.target.value)}
                                placeholder="🔍 Search any currency (e.g. KES, Yen, Franc)..."
                                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                            />
                            {searchFilter && (
                                <button
                                    type="button"
                                    onClick={() => setSearchFilter("")}
                                    className="absolute right-2.5 top-1.5 text-xs text-slate-400 hover:text-white"
                                >
                                    ✕
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Filtered Currency Tags / Badges */}
                    <div className="flex flex-wrap gap-2 pt-1 max-h-48 overflow-y-auto pr-1">
                        {filteredCurrencies.length === 0 ? (
                            <p className="text-xs text-slate-400 italic py-2">No currencies matched your search filter.</p>
                        ) : (
                            filteredCurrencies.map((c) => {
                                const isSelected = selectedCodes.includes(c.code);
                                const rate = getRateAgainstBase(c.code, baseCurrency);
                                return (
                                    <button
                                        key={c.code}
                                        type="button"
                                        onClick={() => toggleCurrency(c.code)}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${
                                            isSelected
                                                ? "bg-indigo-600 text-white border-indigo-400 shadow-sm"
                                                : "bg-slate-900/80 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700"
                                        }`}
                                        title={`${c.code} - ${c.name}`}
                                    >
                                        <span>{c.code}</span>
                                        <span className={`text-[10px] font-mono ${isSelected ? "text-indigo-200" : "text-slate-500"}`}>
                                            {formatRateDisplay(rate)}
                                        </span>
                                        <span className="text-[10px] opacity-75">{isSelected ? "✕" : "+"}</span>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>
            </div>

            {/* ═══════════════════ MULTI-LINE OVERLAY PERFORMANCE CHART ═══════════════════ */}
            <div className="bg-slate-950 text-white p-5 rounded-3xl border border-slate-800 shadow-2xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-lg">📈</span>
                            <h3 className="font-bold text-sm text-white">
                                Normalized Relative Performance vs {baseCurrency} (100.00 Base)
                            </h3>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                            Real-time tracking of currency appreciation / depreciation against {baseCurrency}.
                        </p>
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Timeframe selector */}
                        <div className="flex items-center p-1 bg-slate-900 rounded-xl border border-slate-800">
                            {(["1D", "1W", "1M", "1Y"] as const).map((tf) => (
                                <button
                                    key={tf}
                                    type="button"
                                    onClick={() => setTimeframe(tf)}
                                    className={`px-2.5 py-1 text-xs font-bold rounded-lg transition ${
                                        timeframe === tf
                                            ? "bg-indigo-600 text-white shadow-xs"
                                            : "text-slate-400 hover:text-white"
                                    }`}
                                >
                                    {tf}
                                </button>
                            ))}
                        </div>

                        {/* Chart Mode toggle */}
                        <div className="flex items-center p-1 bg-slate-900 rounded-xl border border-slate-800 text-xs">
                            <button
                                type="button"
                                onClick={() => setChartMode("NORMALIZED_PCT")}
                                className={`px-2.5 py-1 font-bold rounded-lg transition ${
                                    chartMode === "NORMALIZED_PCT" ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"
                                }`}
                            >
                                % Change
                            </button>
                            <button
                                type="button"
                                onClick={() => setChartMode("INDEX_100")}
                                className={`px-2.5 py-1 font-bold rounded-lg transition ${
                                    chartMode === "INDEX_100" ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"
                                }`}
                            >
                                Index (100)
                            </button>
                        </div>
                    </div>
                </div>

                {/* Interactive Legend & Hover HUD */}
                <div className="flex flex-wrap items-center gap-2.5 bg-slate-900/90 p-3 rounded-2xl border border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 mr-1">Compared Series:</span>
                    {seriesData.lines.map((line) => {
                        const isFocused = focusedCode === line.code;
                        const hoveredVal =
                            hoverIndex !== null
                                ? chartMode === "NORMALIZED_PCT"
                                    ? line.pctPoints[hoverIndex]
                                    : line.indexPoints[hoverIndex]
                                : chartMode === "NORMALIZED_PCT"
                                ? line.latestPct
                                : line.indexPoints[line.indexPoints.length - 1];

                        return (
                            <button
                                key={line.code}
                                type="button"
                                onClick={() => setFocusedCode(isFocused ? null : line.code)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition flex items-center gap-1.5 ${
                                    isFocused
                                        ? "ring-2 ring-white shadow-sm"
                                        : "opacity-90 hover:opacity-100"
                                }`}
                                style={{
                                    backgroundColor: line.color.fill,
                                    borderColor: line.color.stroke,
                                    color: "#ffffff",
                                }}
                            >
                                <span
                                    className="w-2.5 h-2.5 rounded-full"
                                    style={{ backgroundColor: line.color.stroke }}
                                />
                                <span>{line.code}</span>
                                <span className="font-mono text-[11px] font-bold">
                                    {chartMode === "NORMALIZED_PCT" ? (
                                        <span className={hoveredVal >= 0 ? "text-emerald-300" : "text-rose-300"}>
                                            {hoveredVal >= 0 ? "+" : ""}
                                            {hoveredVal?.toFixed(2)}%
                                        </span>
                                    ) : (
                                        <span>{hoveredVal?.toFixed(2)}</span>
                                    )}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {/* SVG Multi-Line Chart Canvas */}
                <div className="w-full overflow-x-auto select-none">
                    <svg
                        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                        className="w-full h-auto cursor-crosshair block"
                        onMouseMove={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const xRatio = (e.clientX - rect.left) / rect.width;
                            const mouseX = xRatio * svgWidth;
                            const relX = Math.max(padding.left, Math.min(mouseX, svgWidth - padding.right));
                            const step = chartW / (seriesData.timestamps.length - 1 || 1);
                            const index = Math.max(0, Math.min(seriesData.timestamps.length - 1, Math.round((relX - padding.left) / step)));
                            setHoverIndex(index);
                        }}
                        onMouseLeave={() => setHoverIndex(null)}
                    >
                        {/* Horizontal Grid Lines */}
                        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                            const val = minY + (maxY - minY) * (1 - ratio);
                            const y = padding.top + chartH * ratio;
                            return (
                                <g key={ratio}>
                                    <line
                                        x1={padding.left}
                                        y1={y}
                                        x2={svgWidth - padding.right}
                                        y2={y}
                                        stroke="#1e293b"
                                        strokeDasharray="3 3"
                                        strokeWidth="1"
                                    />
                                    <text
                                        x={padding.left - 8}
                                        y={y + 3.5}
                                        fill="#64748b"
                                        fontSize="10"
                                        fontFamily="monospace"
                                        textAnchor="end"
                                    >
                                        {chartMode === "NORMALIZED_PCT" ? `${val.toFixed(1)}%` : val.toFixed(1)}
                                    </text>
                                </g>
                            );
                        })}

                        {/* Baseline Zero / 100 Line */}
                        {(() => {
                            const baseZeroY = getY(chartMode === "NORMALIZED_PCT" ? 0 : 100);
                            return (
                                <line
                                    x1={padding.left}
                                    y1={baseZeroY}
                                    x2={svgWidth - padding.right}
                                    y2={baseZeroY}
                                    stroke="#475569"
                                    strokeWidth="1.5"
                                />
                            );
                        })()}

                        {/* Vertical Date Grid Lines */}
                        {seriesData.timestamps.map((ts, idx) => {
                            if (idx % Math.max(1, Math.floor(seriesData.timestamps.length / 6)) === 0) {
                                const x = getX(idx);
                                return (
                                    <g key={ts.time}>
                                        <line
                                            x1={x}
                                            y1={padding.top}
                                            x2={x}
                                            y2={svgHeight - padding.bottom}
                                            stroke="#1e293b"
                                            strokeDasharray="2 2"
                                            strokeWidth="1"
                                        />
                                        <text
                                            x={x}
                                            y={svgHeight - padding.bottom + 16}
                                            fill="#64748b"
                                            fontSize="9.5"
                                            fontFamily="monospace"
                                            textAnchor="middle"
                                        >
                                            {ts.label}
                                        </text>
                                    </g>
                                );
                            }
                            return null;
                        })}

                        {/* Currency Series Paths */}
                        {seriesData.lines.map((line) => {
                            const isFocused = focusedCode === line.code;
                            const isMuted = focusedCode !== null && !isFocused;
                            const pts = chartMode === "NORMALIZED_PCT" ? line.pctPoints : line.indexPoints;

                            let pathD = "";
                            pts.forEach((val, idx) => {
                                const x = getX(idx);
                                const y = getY(val);
                                pathD += idx === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
                            });

                            return (
                                <g key={line.code} opacity={isMuted ? 0.2 : isFocused ? 1 : 0.85}>
                                    <path
                                        d={pathD}
                                        fill="none"
                                        stroke={line.color.stroke}
                                        strokeWidth={isFocused ? "3.5" : "2"}
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    />
                                    {/* Endpoint Dot */}
                                    <circle
                                        cx={getX(pts.length - 1)}
                                        cy={getY(pts[pts.length - 1])}
                                        r={isFocused ? 5 : 3.5}
                                        fill={line.color.stroke}
                                    />
                                </g>
                            );
                        })}

                        {/* Hover Crosshair */}
                        {hoverIndex !== null && (
                            <g>
                                <line
                                    x1={getX(hoverIndex)}
                                    y1={padding.top}
                                    x2={getX(hoverIndex)}
                                    y2={svgHeight - padding.bottom}
                                    stroke="#94a3b8"
                                    strokeDasharray="3 3"
                                    strokeWidth="1.2"
                                />
                                <rect
                                    x={getX(hoverIndex) - 45}
                                    y={svgHeight - padding.bottom + 4}
                                    width="90"
                                    height="18"
                                    fill="#1e293b"
                                    stroke="#475569"
                                    strokeWidth="1"
                                    rx="4"
                                />
                                <text
                                    x={getX(hoverIndex)}
                                    y={svgHeight - padding.bottom + 16}
                                    fill="#ffffff"
                                    fontSize="9.5"
                                    fontFamily="monospace"
                                    textAnchor="middle"
                                    fontWeight="bold"
                                >
                                    {seriesData.timestamps[hoverIndex]?.label}
                                </text>
                            </g>
                        )}
                    </svg>
                </div>
            </div>

            {/* ═══════════════════ DETAILED COMPARATIVE METRICS TABLE ═══════════════════ */}
            <Card className="p-6 bg-white border border-slate-200 rounded-3xl shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                        <h3 className="font-extrabold text-sm text-slate-900">
                            Comparative Exchange Rates & Range vs {baseCurrency}
                        </h3>
                        <p className="text-xs text-slate-500">
                            Direct conversion multiplier, reciprocal valuation, and price band summary.
                        </p>
                    </div>
                    <span className="text-xs text-slate-400 font-mono">
                        Base: <strong>1 {baseCurrency}</strong>
                    </span>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                            <tr>
                                <th className="p-3">Currency Pair</th>
                                <th className="p-3 text-right">Direct Rate (1 {baseCurrency} =)</th>
                                <th className="p-3 text-right">Inverse Rate (1 Target =)</th>
                                <th className="p-3 text-right">Relative Trend</th>
                                <th className="p-3 text-center">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {seriesData.lines.map((line) => {
                                const inv = line.latestRate > 0 ? 1 / line.latestRate : 0;
                                const isPos = line.latestPct >= 0;

                                return (
                                    <tr key={line.code} className="hover:bg-slate-50/80 transition">
                                        <td className="p-3">
                                            <div className="flex items-center gap-2">
                                                <span
                                                    className="w-3 h-3 rounded-full shrink-0"
                                                    style={{ backgroundColor: line.color.stroke }}
                                                />
                                                <div>
                                                    <strong className="text-slate-900 text-xs block">
                                                        {baseCurrency} / {line.code}
                                                    </strong>
                                                    <span className="text-[10px] text-slate-400">{line.name}</span>
                                                </div>
                                            </div>
                                        </td>

                                        <td className="p-3 text-right font-mono font-black text-slate-900 text-sm">
                                            {formatRateDisplay(line.latestRate)}{" "}
                                            <span className="text-[10px] font-normal text-slate-500">{line.code}</span>
                                        </td>

                                        <td className="p-3 text-right font-mono text-slate-600 text-xs">
                                            {formatRateDisplay(inv)}{" "}
                                            <span className="text-[10px] text-slate-400">{baseCurrency}</span>
                                        </td>

                                        <td className="p-3 text-right font-mono font-bold">
                                            <span
                                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] ${
                                                    isPos
                                                        ? "bg-emerald-100 text-emerald-800"
                                                        : "bg-rose-100 text-rose-800"
                                                }`}
                                            >
                                                <span>{isPos ? "▲ +" : "▼ "}</span>
                                                <span>{line.latestPct.toFixed(2)}%</span>
                                            </span>
                                        </td>

                                        <td className="p-3 text-center">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => onSelectPair && onSelectPair(baseCurrency, line.code)}
                                                className="text-[11px] text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 font-bold"
                                            >
                                                Convert / Candle ➔
                                            </Button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </Card>

            {/* ═══════════════════ N x N CROSS-RATE HEATMAP MATRIX ═══════════════════ */}
            <Card className="p-6 bg-white border border-slate-200 rounded-3xl shadow-sm space-y-4">
                <div className="border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                        <span className="text-base">🌐</span>
                        <h3 className="font-extrabold text-sm text-slate-900">
                            Interactive Cross-Rate Valuation Heatmap Matrix
                        </h3>
                    </div>
                    <p className="text-xs text-slate-500">
                        Live valuation grid: Value of <strong>1 [Row Currency]</strong> in terms of <strong>[Column Currency]</strong>. Click any cell to trade or convert.
                    </p>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-center border-collapse">
                        <thead>
                            <tr className="bg-slate-900 text-white">
                                <th className="p-3 text-left font-mono font-bold">Base \ Target</th>
                                {[baseCurrency, ...selectedCodes].map((col) => (
                                    <th key={col} className="p-3 font-mono font-bold">
                                        {col}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                            {[baseCurrency, ...selectedCodes].map((row) => (
                                <tr key={row} className="hover:bg-slate-50/80">
                                    <td className="p-3 font-bold text-left bg-slate-100 text-slate-900 font-mono">
                                        1 {row}
                                    </td>
                                    {[baseCurrency, ...selectedCodes].map((col) => {
                                        const rate = getRateAgainstBase(col, row);
                                        const isDiag = row === col;
                                        return (
                                            <td
                                                key={col}
                                                onClick={() => onSelectPair && onSelectPair(row, col)}
                                                className={`p-3 font-mono cursor-pointer transition ${
                                                    isDiag
                                                        ? "bg-slate-50 text-slate-400 font-normal"
                                                        : "hover:bg-indigo-100 hover:text-indigo-900 text-slate-800 font-bold"
                                                }`}
                                                title={`1 ${row} = ${rate} ${col} (Click to convert)`}
                                            >
                                                {isDiag ? "1.0000" : formatRateDisplay(rate)}
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
        </div>
    );
};
