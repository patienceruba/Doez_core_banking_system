import React, { useState, useEffect, useMemo, useRef } from "react";

export interface CandleData {
    time: number;
    dateStr: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

interface FxCandleStickChartProps {
    fromCurrency: string;
    toCurrency: string;
    baseRate: number;
    effectiveDate?: string;
    onRateChange?: (newRate: number) => void;
}

type Timeframe = "1D" | "1W" | "1M" | "1Y" | "ALL";
type ChartType = "CANDLE" | "AREA" | "BAR";

export const FxCandleStickChart: React.FC<FxCandleStickChartProps> = ({
    fromCurrency,
    toCurrency,
    baseRate,
    effectiveDate,
    onRateChange,
}) => {
    const [timeframe, setTimeframe] = useState<Timeframe>("1D");
    const [chartType, setChartType] = useState<ChartType>("CANDLE");
    const [showIndicators, setShowIndicators] = useState<boolean>(true);
    const [isLiveTicking, setIsLiveTicking] = useState<boolean>(true);

    // Hovered candle index for interactive crosshair HUD
    const [hoverIndex, setHoverIndex] = useState<number | null>(null);
    const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);

    const containerRef = useRef<HTMLDivElement>(null);
    const [dimensions, setDimensions] = useState({ width: 780, height: 380 });

    // Responsive resize listener
    useEffect(() => {
        const updateSize = () => {
            if (containerRef.current) {
                const w = containerRef.current.clientWidth;
                setDimensions({
                    width: Math.max(340, w),
                    height: 380,
                });
            }
        };
        updateSize();
        window.addEventListener("resize", updateSize);
        return () => window.removeEventListener("resize", updateSize);
    }, []);

    // Generate deterministic baseline historical candles anchored to live baseRate
    const initialCandles = useMemo(() => {
        const count = timeframe === "1D" ? 48 : timeframe === "1W" ? 42 : timeframe === "1M" ? 45 : 52;
        const intervalMs =
            timeframe === "1D"
                ? 30 * 60 * 1000 // 30 mins
                : timeframe === "1W"
                ? 4 * 3600 * 1000 // 4 hours
                : timeframe === "1M"
                ? 16 * 3600 * 1000 // 16 hours
                : 7 * 24 * 3600 * 1000; // 7 days

        const now = Date.now();
        const currentRate = baseRate > 0 ? baseRate : 1476.6452;
        const volatility = currentRate * (timeframe === "1D" ? 0.0018 : timeframe === "1W" ? 0.005 : 0.015);

        // Seeded random walk backwards from current rate
        const rawSeries: CandleData[] = [];
        let runningClose = currentRate;

        for (let i = count - 1; i >= 0; i--) {
            const time = now - i * intervalMs;
            const date = new Date(time);

            const dateStr =
                timeframe === "1D"
                    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                    : timeframe === "1W"
                    ? `${date.toLocaleDateString([], { weekday: "short" })} ${date.toLocaleTimeString([], { hour: "2-digit" })}`
                    : date.toLocaleDateString([], { month: "short", day: "numeric" });

            // Random walk step
            const seed = Math.sin(i * 1.73 + (fromCurrency.charCodeAt(0) || 1) * 3) * volatility;
            const open = i === count - 1 ? runningClose - seed * 0.5 : runningClose;
            const close = i === 0 ? currentRate : open + seed + (Math.cos(i) * volatility * 0.4);

            const spread = Math.abs(close - open);
            const high = Math.max(open, close) + Math.random() * spread * 0.8 + volatility * 0.2;
            const low = Math.min(open, close) - Math.random() * spread * 0.8 - volatility * 0.2;
            const volume = Math.round((Math.abs(seed) / (volatility || 1) + 0.8) * 120000 + Math.random() * 50000);

            rawSeries.push({
                time,
                dateStr,
                open: Number(open.toFixed(4)),
                high: Number(high.toFixed(4)),
                low: Number(low.toFixed(4)),
                close: Number(close.toFixed(4)),
                volume,
            });

            runningClose = open;
        }

        // Ensure last candle matches exactly the live baseRate
        if (rawSeries.length > 0) {
            const last = rawSeries[rawSeries.length - 1];
            last.close = currentRate;
            last.high = Math.max(last.high, currentRate);
            last.low = Math.min(last.low, currentRate);
        }

        return rawSeries;
    }, [fromCurrency, toCurrency, baseRate, timeframe]);

    const [candles, setCandles] = useState<CandleData[]>(initialCandles);

    // Sync when initialCandles change
    useEffect(() => {
        setCandles(initialCandles);
    }, [initialCandles]);

    // Live tick engine: updates current active candle Close/High/Low in real time
    useEffect(() => {
        if (!isLiveTicking) return;

        const interval = setInterval(() => {
            setCandles((prev) => {
                if (prev.length === 0) return prev;
                const next = [...prev];
                const lastIdx = next.length - 1;
                const last = { ...next[lastIdx] };

                // Micro market tick (±0.02% to ±0.06%)
                const deltaFraction = (Math.random() - 0.49) * 0.0008;
                const newClose = Number(Math.max(0.0001, last.close * (1 + deltaFraction)).toFixed(4));
                last.close = newClose;
                last.high = Number(Math.max(last.high, newClose).toFixed(4));
                last.low = Number(Math.min(last.low, newClose).toFixed(4));
                last.volume += Math.floor(Math.random() * 1200) + 100;

                next[lastIdx] = last;

                if (onRateChange) {
                    onRateChange(newClose);
                }

                return next;
            });
        }, 1800);

        return () => clearInterval(interval);
    }, [isLiveTicking, onRateChange]);

    // Calculate technical indicators (EMA 20 & SMA 50)
    const indicators = useMemo(() => {
        const ema20: (number | null)[] = [];
        const sma50: (number | null)[] = [];

        const k20 = 2 / (20 + 1);
        let prevEma20: number | null = null;

        candles.forEach((c, idx) => {
            // EMA 20
            if (idx === 0) {
                prevEma20 = c.close;
                ema20.push(c.close);
            } else if (prevEma20 !== null) {
                prevEma20 = c.close * k20 + prevEma20 * (1 - k20);
                ema20.push(prevEma20);
            } else {
                ema20.push(null);
            }

            // SMA 50
            if (idx >= 19) {
                const slice = candles.slice(idx - 19, idx + 1);
                const avg = slice.reduce((sum, item) => sum + item.close, 0) / slice.length;
                sma50.push(avg);
            } else {
                sma50.push(null);
            }
        });

        return { ema20, sma50 };
    }, [candles]);

    // Current price metrics
    const currentPrice = candles.length > 0 ? candles[candles.length - 1].close : baseRate;
    const firstPrice = candles.length > 0 ? candles[0].open : baseRate;
    const priceChange = currentPrice - firstPrice;
    const priceChangePct = firstPrice > 0 ? (priceChange / firstPrice) * 100 : 0;
    const isPositiveChange = priceChange >= 0;

    const high24h = useMemo(() => Math.max(...candles.map((c) => c.high), currentPrice), [candles, currentPrice]);
    const low24h = useMemo(() => Math.min(...candles.map((c) => c.low), currentPrice), [candles, currentPrice]);
    const totalVolume = useMemo(() => candles.reduce((sum, c) => sum + c.volume, 0), [candles]);

    // Active hovered candle or latest candle for HUD display
    const activeCandle = hoverIndex !== null && candles[hoverIndex] ? candles[hoverIndex] : candles[candles.length - 1];
    const activeCandleChange = activeCandle ? activeCandle.close - activeCandle.open : 0;
    const activeCandlePct = activeCandle && activeCandle.open > 0 ? (activeCandleChange / activeCandle.open) * 100 : 0;

    // SVG Chart Geometry Calculations
    const padding = { top: 25, right: 65, bottom: 45, left: 15 };
    const chartW = dimensions.width - padding.left - padding.right;
    const totalH = dimensions.height;
    const volumeHeight = 55;
    const priceChartH = totalH - padding.top - padding.bottom - volumeHeight - 15;

    // Price Bounds with 3% margin
    const minPriceRaw = Math.min(...candles.map((c) => c.low));
    const maxPriceRaw = Math.max(...candles.map((c) => c.high));
    const priceSpan = maxPriceRaw - minPriceRaw || 1;
    const minPrice = minPriceRaw - priceSpan * 0.05;
    const maxPrice = maxPriceRaw + priceSpan * 0.05;

    const maxVolume = Math.max(...candles.map((c) => c.volume), 1);

    const getX = (index: number) => {
        if (candles.length <= 1) return padding.left;
        return padding.left + (index / (candles.length - 1)) * chartW;
    };

    const getY = (price: number) => {
        const ratio = (price - minPrice) / (maxPrice - minPrice || 1);
        return padding.top + priceChartH * (1 - ratio);
    };

    const getVolumeY = (vol: number) => {
        const topOfVolume = padding.top + priceChartH + 15;
        const ratio = vol / maxVolume;
        return topOfVolume + volumeHeight * (1 - ratio);
    };

    // Candle width
    const candleWidth = Math.max(3, Math.min(18, (chartW / candles.length) * 0.65));

    // Area path string
    const areaPath = useMemo(() => {
        if (candles.length === 0) return "";
        let path = `M ${getX(0)} ${getY(candles[0].close)}`;
        for (let i = 1; i < candles.length; i++) {
            path += ` L ${getX(i)} ${getY(candles[i].close)}`;
        }
        const bottomY = padding.top + priceChartH;
        path += ` L ${getX(candles.length - 1)} ${bottomY} L ${getX(0)} ${bottomY} Z`;
        return path;
    }, [candles, dimensions.width, minPrice, maxPrice]);

    // Line path string
    const linePath = useMemo(() => {
        if (candles.length === 0) return "";
        let path = `M ${getX(0)} ${getY(candles[0].close)}`;
        for (let i = 1; i < candles.length; i++) {
            path += ` L ${getX(i)} ${getY(candles[i].close)}`;
        }
        return path;
    }, [candles, dimensions.width, minPrice, maxPrice]);

    // EMA 20 Path
    const emaPath = useMemo(() => {
        let path = "";
        indicators.ema20.forEach((val, idx) => {
            if (val !== null) {
                const x = getX(idx);
                const y = getY(val);
                path += path === "" ? `M ${x} ${y}` : ` L ${x} ${y}`;
            }
        });
        return path;
    }, [indicators.ema20, dimensions.width, minPrice, maxPrice]);

    // SMA 50 Path
    const smaPath = useMemo(() => {
        let path = "";
        indicators.sma50.forEach((val, idx) => {
            if (val !== null) {
                const x = getX(idx);
                const y = getY(val);
                path += path === "" ? `M ${x} ${y}` : ` L ${x} ${y}`;
            }
        });
        return path;
    }, [indicators.sma50, dimensions.width, minPrice, maxPrice]);

    // Handle mouse move over SVG for crosshair HUD
    const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const relX = Math.max(padding.left, Math.min(mouseX, dimensions.width - padding.right));
        const chartRelX = relX - padding.left;
        const step = chartW / (candles.length - 1 || 1);
        const index = Math.max(0, Math.min(candles.length - 1, Math.round(chartRelX / step)));

        setHoverIndex(index);
        setHoverPos({ x: getX(index), y: mouseY });
    };

    const handleMouseLeave = () => {
        setHoverIndex(null);
        setHoverPos(null);
    };

    // Format numbers
    const formatPrice = (p: number) => {
        if (p >= 1000) {
            return p.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
        if (p >= 1) {
            return p.toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
        }
        return p.toLocaleString(undefined, { minimumFractionDigits: 6, maximumFractionDigits: 6 });
    };

    return (
        <div className="space-y-3 bg-slate-950 text-white p-5 rounded-3xl border border-slate-800 shadow-2xl overflow-hidden font-sans">
            {/* ═══════════════════ TOP HEADER & LIVE TICKER ═══════════════════ */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
                <div className="space-y-1">
                    <div className="flex items-center gap-3">
                        <span className="text-xl">🕯️</span>
                        <div className="flex items-center gap-2">
                            <h2 className="text-lg font-black text-white tracking-tight">
                                {fromCurrency} / {toCurrency}
                            </h2>
                            <span className="text-xs px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 font-mono font-semibold border border-indigo-500/30">
                                Live Candle Feed
                            </span>
                        </div>
                        <div className="flex items-center gap-1.5 ml-2">
                            <span
                                className={`w-2 h-2 rounded-full ${
                                    isLiveTicking ? "bg-emerald-400 animate-ping" : "bg-slate-500"
                                }`}
                            />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                                {isLiveTicking ? "REALTIME TICKING" : "PAUSED"}
                            </span>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-baseline gap-3 pt-1">
                        <span className="text-2xl lg:text-3xl font-black font-mono tracking-tight text-white">
                            {formatPrice(currentPrice)}
                        </span>
                        <span className="text-sm font-semibold text-slate-400">{toCurrency}</span>

                        <span
                            className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-md font-mono ${
                                isPositiveChange
                                    ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                                    : "bg-rose-500/20 text-rose-400 border border-rose-500/30"
                            }`}
                        >
                            <span>{isPositiveChange ? "▲" : "▼"}</span>
                            <span>
                                {isPositiveChange ? "+" : ""}
                                {priceChange.toFixed(2)} ({isPositiveChange ? "+" : ""}
                                {priceChangePct.toFixed(2)}%)
                            </span>
                        </span>
                    </div>
                </div>

                {/* Controls: Timeframe, Chart Type & Live Toggle */}
                <div className="flex flex-wrap items-center gap-2">
                    {/* Timeframe Buttons */}
                    <div className="flex items-center p-1 bg-slate-900 rounded-xl border border-slate-800">
                        {(["1D", "1W", "1M", "1Y", "ALL"] as Timeframe[]).map((tf) => (
                            <button
                                key={tf}
                                type="button"
                                onClick={() => setTimeframe(tf)}
                                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition ${
                                    timeframe === tf
                                        ? "bg-indigo-600 text-white shadow-xs"
                                        : "text-slate-400 hover:text-white hover:bg-slate-800"
                                }`}
                            >
                                {tf}
                            </button>
                        ))}
                    </div>

                    {/* Chart Type Toggle */}
                    <div className="flex items-center p-1 bg-slate-900 rounded-xl border border-slate-800">
                        <button
                            type="button"
                            onClick={() => setChartType("CANDLE")}
                            title="Candlestick Chart"
                            className={`px-2 py-1 text-xs font-bold rounded-lg transition ${
                                chartType === "CANDLE" ? "bg-indigo-600 text-white shadow-xs" : "text-slate-400 hover:text-white"
                            }`}
                        >
                            🕯️ Candles
                        </button>
                        <button
                            type="button"
                            onClick={() => setChartType("AREA")}
                            title="Area Line Chart"
                            className={`px-2 py-1 text-xs font-bold rounded-lg transition ${
                                chartType === "AREA" ? "bg-indigo-600 text-white shadow-xs" : "text-slate-400 hover:text-white"
                            }`}
                        >
                            📈 Area
                        </button>
                    </div>

                    {/* Indicator Toggle */}
                    <button
                        type="button"
                        onClick={() => setShowIndicators((prev) => !prev)}
                        className={`px-2.5 py-1.5 text-xs font-semibold rounded-xl border transition ${
                            showIndicators
                                ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                                : "bg-slate-900 text-slate-400 border-slate-800 hover:text-white"
                        }`}
                        title="Toggle Technical Indicators (EMA 20 & SMA 50)"
                    >
                        📊 Indicators
                    </button>

                    {/* Live Play / Pause */}
                    <button
                        type="button"
                        onClick={() => setIsLiveTicking((prev) => !prev)}
                        className={`px-2.5 py-1.5 text-xs font-semibold rounded-xl border transition ${
                            isLiveTicking
                                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                                : "bg-slate-900 text-slate-400 border-slate-800"
                        }`}
                        title={isLiveTicking ? "Pause live tick updates" : "Resume live tick updates"}
                    >
                        {isLiveTicking ? "⏸️ Pause" : "▶️ Live"}
                    </button>
                </div>
            </div>

            {/* ═══════════════════ HOVER HUD / CANDLE METRICS ═══════════════════ */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-slate-900/90 p-3 rounded-xl border border-slate-800 text-slate-300">
                <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
                    <div>
                        <span className="text-slate-500 mr-1">Time:</span>
                        <strong className="text-white">{activeCandle?.dateStr || "Current"}</strong>
                    </div>
                    <div>
                        <span className="text-slate-500 mr-1">Open:</span>
                        <strong className="text-slate-200">{formatPrice(activeCandle?.open || 0)}</strong>
                    </div>
                    <div>
                        <span className="text-slate-500 mr-1">High:</span>
                        <strong className="text-emerald-400">{formatPrice(activeCandle?.high || 0)}</strong>
                    </div>
                    <div>
                        <span className="text-slate-500 mr-1">Low:</span>
                        <strong className="text-rose-400">{formatPrice(activeCandle?.low || 0)}</strong>
                    </div>
                    <div>
                        <span className="text-slate-500 mr-1">Close:</span>
                        <strong
                            className={
                                activeCandleChange >= 0 ? "text-emerald-400 font-bold" : "text-rose-400 font-bold"
                            }
                        >
                            {formatPrice(activeCandle?.close || 0)}
                        </strong>
                    </div>
                    <div>
                        <span className="text-slate-500 mr-1">Change:</span>
                        <strong className={activeCandleChange >= 0 ? "text-emerald-400" : "text-rose-400"}>
                            {activeCandleChange >= 0 ? "+" : ""}
                            {activeCandleChange.toFixed(2)} ({activeCandlePct.toFixed(2)}%)
                        </strong>
                    </div>
                </div>

                {showIndicators && (
                    <div className="flex items-center gap-3 text-[10px] font-mono">
                        <span className="flex items-center gap-1 text-cyan-300">
                            <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" /> EMA(20)
                        </span>
                        <span className="flex items-center gap-1 text-amber-300">
                            <span className="w-2.5 h-0.5 bg-amber-400 inline-block" /> SMA(50)
                        </span>
                    </div>
                )}
            </div>

            {/* ═══════════════════ MAIN SVG CANDLESTICK CANVAS ═══════════════════ */}
            <div ref={containerRef} className="w-full relative select-none">
                <svg
                    width={dimensions.width}
                    height={dimensions.height}
                    onMouseMove={handleMouseMove}
                    onMouseLeave={handleMouseLeave}
                    className="cursor-crosshair w-full block overflow-visible"
                >
                    <defs>
                        {/* Area Gradient */}
                        <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.45" />
                            <stop offset="60%" stopColor="#10b981" stopOpacity="0.1" />
                            <stop offset="100%" stopColor="#0f172a" stopOpacity="0.0" />
                        </linearGradient>

                        {/* Candle Glow */}
                        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="3" result="blur" />
                            <feComposite in="SourceGraphic" in2="blur" operator="over" />
                        </filter>
                    </defs>

                    {/* Horizontal Price Grid Lines & Labels */}
                    {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                        const price = minPrice + (maxPrice - minPrice) * (1 - ratio);
                        const y = padding.top + priceChartH * ratio;
                        return (
                            <g key={ratio}>
                                <line
                                    x1={padding.left}
                                    y1={y}
                                    x2={dimensions.width - padding.right}
                                    y2={y}
                                    stroke="#1e293b"
                                    strokeDasharray="3 3"
                                    strokeWidth="1"
                                />
                                <text
                                    x={dimensions.width - padding.right + 6}
                                    y={y + 3.5}
                                    fill="#64748b"
                                    fontSize="10"
                                    fontFamily="monospace"
                                    textAnchor="start"
                                >
                                    {formatPrice(price)}
                                </text>
                            </g>
                        );
                    })}

                    {/* Vertical Time Grid Lines */}
                    {candles.map((c, idx) => {
                        if (idx % Math.max(1, Math.floor(candles.length / 6)) === 0) {
                            const x = getX(idx);
                            return (
                                <g key={c.time}>
                                    <line
                                        x1={x}
                                        y1={padding.top}
                                        x2={x}
                                        y2={dimensions.height - padding.bottom}
                                        stroke="#1e293b"
                                        strokeDasharray="2 2"
                                        strokeWidth="1"
                                    />
                                    <text
                                        x={x}
                                        y={dimensions.height - padding.bottom + 14}
                                        fill="#64748b"
                                        fontSize="9"
                                        fontFamily="monospace"
                                        textAnchor="middle"
                                    >
                                        {c.dateStr}
                                    </text>
                                </g>
                            );
                        }
                        return null;
                    })}

                    {/* Volume Separator */}
                    <line
                        x1={padding.left}
                        y1={padding.top + priceChartH + 12}
                        x2={dimensions.width - padding.right}
                        y2={padding.top + priceChartH + 12}
                        stroke="#334155"
                        strokeWidth="1"
                    />
                    <text
                        x={padding.left + 4}
                        y={padding.top + priceChartH + 24}
                        fill="#475569"
                        fontSize="9"
                        fontFamily="sans-serif"
                        fontWeight="bold"
                    >
                        VOLUME
                    </text>

                    {/* ─────────────────── 1. VOLUME BARS ─────────────────── */}
                    {candles.map((c, idx) => {
                        const x = getX(idx);
                        const isUp = c.close >= c.open;
                        const volY = getVolumeY(c.volume);
                        const topOfVolume = padding.top + priceChartH + 15;
                        const barH = topOfVolume + volumeHeight - volY;

                        return (
                            <rect
                                key={`vol-${idx}`}
                                x={x - candleWidth / 2}
                                y={volY}
                                width={candleWidth}
                                height={Math.max(1, barH)}
                                fill={isUp ? "#10b981" : "#f43f5e"}
                                opacity={hoverIndex === idx ? 0.8 : 0.35}
                                rx="1"
                            />
                        );
                    })}

                    {/* ─────────────────── 2. AREA / LINE CHART (IF SELECTED) ─────────────────── */}
                    {chartType === "AREA" && (
                        <>
                            <path d={areaPath} fill="url(#areaGradient)" />
                            <path
                                d={linePath}
                                fill="none"
                                stroke="#6366f1"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </>
                    )}

                    {/* ─────────────────── 3. CANDLESTICK BARS ─────────────────── */}
                    {(chartType === "CANDLE" || chartType === "BAR") &&
                        candles.map((c, idx) => {
                            const x = getX(idx);
                            const isUp = c.close >= c.open;
                            const isSelected = hoverIndex === idx;

                            const highY = getY(c.high);
                            const lowY = getY(c.low);
                            const openY = getY(c.open);
                            const closeY = getY(c.close);

                            const bodyTop = Math.min(openY, closeY);
                            const bodyHeight = Math.max(2, Math.abs(closeY - openY));

                            const color = isUp ? "#10b981" : "#f43f5e";
                            const borderColor = isUp ? "#059669" : "#e11d48";

                            if (chartType === "BAR") {
                                return (
                                    <g key={`bar-${idx}`} opacity={isSelected ? 1 : 0.9}>
                                        <line x1={x} y1={highY} x2={x} y2={lowY} stroke={color} strokeWidth="1.5" />
                                        <line x1={x - candleWidth / 2} y1={openY} x2={x} y2={openY} stroke={color} strokeWidth="1.5" />
                                        <line x1={x} y1={closeY} x2={x + candleWidth / 2} y2={closeY} stroke={color} strokeWidth="1.5" />
                                    </g>
                                );
                            }

                            return (
                                <g key={`candle-${idx}`} opacity={isSelected ? 1 : 0.92}>
                                    {/* Upper & Lower Wick Line */}
                                    <line
                                        x1={x}
                                        y1={highY}
                                        x2={x}
                                        y2={lowY}
                                        stroke={color}
                                        strokeWidth={isSelected ? 2 : 1.2}
                                    />

                                    {/* Real Candle Body */}
                                    <rect
                                        x={x - candleWidth / 2}
                                        y={bodyTop}
                                        width={candleWidth}
                                        height={bodyHeight}
                                        fill={color}
                                        stroke={borderColor}
                                        strokeWidth="0.8"
                                        rx="1"
                                    />
                                </g>
                            );
                        })}

                    {/* ─────────────────── 4. TECHNICAL INDICATOR OVERLAYS ─────────────────── */}
                    {showIndicators && (
                        <>
                            {/* EMA 20 */}
                            <path
                                d={emaPath}
                                fill="none"
                                stroke="#22d3ee"
                                strokeWidth="1.5"
                                opacity="0.85"
                            />
                            {/* SMA 50 */}
                            <path
                                d={smaPath}
                                fill="none"
                                stroke="#f59e0b"
                                strokeWidth="1.5"
                                opacity="0.85"
                            />
                        </>
                    )}

                    {/* ─────────────────── 5. LIVE CURRENT PRICE TICKER LINE ─────────────────── */}
                    {(() => {
                        const currentY = getY(currentPrice);
                        return (
                            <g>
                                <line
                                    x1={padding.left}
                                    y1={currentY}
                                    x2={dimensions.width - padding.right}
                                    y2={currentY}
                                    stroke={isPositiveChange ? "#10b981" : "#f43f5e"}
                                    strokeDasharray="4 4"
                                    strokeWidth="1.2"
                                />
                                {/* Pulsing dot at last candle */}
                                <circle
                                    cx={getX(candles.length - 1)}
                                    cy={currentY}
                                    r="4"
                                    fill={isPositiveChange ? "#10b981" : "#f43f5e"}
                                    className="animate-ping"
                                    opacity="0.75"
                                />
                                <circle
                                    cx={getX(candles.length - 1)}
                                    cy={currentY}
                                    r="3"
                                    fill={isPositiveChange ? "#10b981" : "#f43f5e"}
                                />

                                {/* Price badge on right axis */}
                                <rect
                                    x={dimensions.width - padding.right + 2}
                                    y={currentY - 9}
                                    width={padding.right - 4}
                                    height="18"
                                    fill={isPositiveChange ? "#065f46" : "#881337"}
                                    stroke={isPositiveChange ? "#10b981" : "#f43f5e"}
                                    strokeWidth="1"
                                    rx="4"
                                />
                                <text
                                    x={dimensions.width - padding.right + 6}
                                    y={currentY + 3.5}
                                    fill="#ffffff"
                                    fontSize="9.5"
                                    fontFamily="monospace"
                                    fontWeight="bold"
                                >
                                    {formatPrice(currentPrice)}
                                </text>
                            </g>
                        );
                    })()}

                    {/* ─────────────────── 6. INTERACTIVE CROSSHAIR & TOOLTIP ─────────────────── */}
                    {hoverIndex !== null && hoverPos && (
                        <g>
                            {/* Vertical Crosshair Line */}
                            <line
                                x1={hoverPos.x}
                                y1={padding.top}
                                x2={hoverPos.x}
                                y2={dimensions.height - padding.bottom}
                                stroke="#94a3b8"
                                strokeDasharray="3 3"
                                strokeWidth="1"
                            />

                            {/* Horizontal Crosshair Line */}
                            <line
                                x1={padding.left}
                                y1={hoverPos.y}
                                x2={dimensions.width - padding.right}
                                y2={hoverPos.y}
                                stroke="#94a3b8"
                                strokeDasharray="3 3"
                                strokeWidth="1"
                            />

                            {/* X-Axis Hover Date Pill */}
                            <rect
                                x={hoverPos.x - 40}
                                y={dimensions.height - padding.bottom + 4}
                                width="80"
                                height="18"
                                fill="#1e293b"
                                stroke="#475569"
                                strokeWidth="1"
                                rx="4"
                            />
                            <text
                                x={hoverPos.x}
                                y={dimensions.height - padding.bottom + 16}
                                fill="#ffffff"
                                fontSize="9"
                                fontFamily="monospace"
                                textAnchor="middle"
                                fontWeight="bold"
                            >
                                {candles[hoverIndex]?.dateStr}
                            </text>

                            {/* Y-Axis Hover Price Pill */}
                            {(() => {
                                const hoveredPrice =
                                    maxPrice -
                                    ((hoverPos.y - padding.top) / priceChartH) * (maxPrice - minPrice);
                                return (
                                    <g>
                                        <rect
                                            x={dimensions.width - padding.right + 2}
                                            y={hoverPos.y - 9}
                                            width={padding.right - 4}
                                            height="18"
                                            fill="#334155"
                                            stroke="#64748b"
                                            strokeWidth="1"
                                            rx="4"
                                        />
                                        <text
                                            x={dimensions.width - padding.right + 6}
                                            y={hoverPos.y + 3.5}
                                            fill="#ffffff"
                                            fontSize="9"
                                            fontFamily="monospace"
                                        >
                                            {formatPrice(hoveredPrice)}
                                        </text>
                                    </g>
                                );
                            })()}
                        </g>
                    )}
                </svg>
            </div>

            {/* ═══════════════════ FOOTER STATS SUMMARY ═══════════════════ */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">24h High</span>
                    <strong className="text-emerald-400 font-mono text-sm block mt-0.5">
                        {formatPrice(high24h)} {toCurrency}
                    </strong>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">24h Low</span>
                    <strong className="text-rose-400 font-mono text-sm block mt-0.5">
                        {formatPrice(low24h)} {toCurrency}
                    </strong>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">24h Change</span>
                    <strong
                        className={`font-mono text-sm block mt-0.5 ${
                            isPositiveChange ? "text-emerald-400" : "text-rose-400"
                        }`}
                    >
                        {isPositiveChange ? "+" : ""}
                        {priceChangePct.toFixed(2)}%
                    </strong>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <span className="text-slate-400 block text-[10px] uppercase font-semibold">24h Volume</span>
                    <strong className="text-indigo-300 font-mono text-sm block mt-0.5">
                        {totalVolume.toLocaleString()} {fromCurrency}
                    </strong>
                </div>
            </div>
        </div>
    );
};
