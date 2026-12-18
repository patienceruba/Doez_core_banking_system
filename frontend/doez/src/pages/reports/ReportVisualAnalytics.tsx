import React, { useState, useMemo } from "react";
import type { ReportDataResponse, ColumnMeta } from "../../api/reports";
import { useLanguage } from "../../context/LanguageContext";

interface ReportVisualAnalyticsProps {
    reportData: ReportDataResponse;
    processedRows: Array<Record<string, any>>;
}

const PALETTE = [
    "#3b82f6", // Blue
    "#10b981", // Emerald
    "#f59e0b", // Amber
    "#8b5cf6", // Purple
    "#ec4899", // Pink
    "#06b6d4", // Cyan
    "#f97316", // Orange
    "#14b8a6", // Teal
    "#6366f1", // Indigo
    "#84cc16", // Lime
];

export const ReportVisualAnalytics: React.FC<ReportVisualAnalyticsProps> = ({
    reportData,
    processedRows,
}) => {
    const { t } = useLanguage();
    const [chartType, setChartType] = useState<"DISTRIBUTION" | "TREND" | "RANKINGS">("DISTRIBUTION");
    const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
    const [tooltipData, setTooltipData] = useState<{ x: number; y: number; text: string; subtext?: string } | null>(null);

    // Identify primary numeric/currency column for metrics
    const numericCols = useMemo(() => {
        return reportData.columns.filter((c) => {
            const k = c.key.toLowerCase();
            return (
                c.type === "currency" ||
                c.type === "number" ||
                k.includes("balance") ||
                k.includes("amount") ||
                k.includes("debit") ||
                k.includes("credit") ||
                k.includes("exposure") ||
                k.includes("total")
            );
        });
    }, [reportData.columns]);

    const primaryMetricCol = numericCols[0] || reportData.columns[1] || reportData.columns[0];

    // Identify category column
    const categoryCol = useMemo(() => {
        return (
            reportData.columns.find((c) => {
                const k = c.key.toLowerCase();
                return (
                    k.includes("category") ||
                    k.includes("type") ||
                    k.includes("status") ||
                    k.includes("branch") ||
                    k.includes("tier") ||
                    k.includes("currency")
                );
            }) || reportData.columns[0]
        );
    }, [reportData.columns]);

    // Identify label column (name, code, description)
    const labelCol = useMemo(() => {
        return (
            reportData.columns.find((c) => {
                const k = c.key.toLowerCase();
                return k.includes("name") || k.includes("title") || k.includes("description") || k.includes("client") || k.includes("account");
            }) || reportData.columns[0]
        );
    }, [reportData.columns]);

    // Identify date column for trends
    const dateCol = useMemo(() => {
        return reportData.columns.find((c) => {
            const k = c.key.toLowerCase();
            return c.type === "date" || k.includes("date") || k.includes("period") || k.includes("month");
        });
    }, [reportData.columns]);

    // ── 1. Category Distribution Aggregation (for Donut Chart) ──
    const distributionData = useMemo(() => {
        if (!primaryMetricCol) return [];
        const groups: Record<string, number> = {};

        processedRows.forEach((r) => {
            // Skip subtotal rows
            if (r.is_subtotal || r.is_total || r.account_code === "TOTAL") return;

            let cat = String(r[categoryCol.key] || "Other");
            if (cat === "undefined" || cat === "null" || !cat.trim()) cat = "General";

            const rawVal = r[primaryMetricCol.key];
            const num = typeof rawVal === "number" ? rawVal : parseFloat(String(rawVal || 0).replace(/[^0-9.-]/g, ""));
            if (!isNaN(num) && num > 0) {
                groups[cat] = (groups[cat] || 0) + num;
            }
        });

        const sorted = Object.entries(groups)
            .map(([label, value]) => ({ label, value }))
            .sort((a, b) => b.value - a.value);

        const total = sorted.reduce((sum, item) => sum + item.value, 0);

        return sorted.slice(0, 8).map((item, idx) => ({
            ...item,
            color: PALETTE[idx % PALETTE.length],
            percentage: total > 0 ? (item.value / total) * 100 : 0,
        }));
    }, [processedRows, categoryCol, primaryMetricCol]);

    // ── 2. Time-series Trend Aggregation (for Area Curve Chart) ──
    const trendData = useMemo(() => {
        if (!dateCol || !primaryMetricCol) return [];
        const dateMap: Record<string, number> = {};

        processedRows.forEach((r) => {
            if (r.is_subtotal || r.is_total) return;
            const d = String(r[dateCol.key] || "");
            if (!d || d === "undefined") return;

            const rawVal = r[primaryMetricCol.key];
            const num = typeof rawVal === "number" ? rawVal : parseFloat(String(rawVal || 0).replace(/[^0-9.-]/g, ""));
            if (!isNaN(num)) {
                dateMap[d] = (dateMap[d] || 0) + Math.abs(num);
            }
        });

        return Object.entries(dateMap)
            .sort(([a], [b]) => a.localeCompare(b))
            .slice(-14)
            .map(([date, value]) => ({ date, value }));
    }, [processedRows, dateCol, primaryMetricCol]);

    // ── 3. Top Rankings Aggregation (for Bar Chart) ──
    const rankingsData = useMemo(() => {
        if (!primaryMetricCol) return [];

        const items = processedRows
            .filter((r) => !r.is_subtotal && !r.is_total && r.account_code !== "TOTAL")
            .map((r) => {
                const label = String(r[labelCol.key] || r[reportData.columns[0]?.key] || "Item");
                const rawVal = r[primaryMetricCol.key];
                const num = typeof rawVal === "number" ? rawVal : parseFloat(String(rawVal || 0).replace(/[^0-9.-]/g, ""));
                return { label, value: isNaN(num) ? 0 : Math.abs(num) };
            })
            .sort((a, b) => b.value - a.value)
            .slice(0, 8);

        const maxVal = Math.max(...items.map((i) => i.value), 1);
        return items.map((item, idx) => ({
            ...item,
            pctOfMax: (item.value / maxVal) * 100,
            color: PALETTE[idx % PALETTE.length],
        }));
    }, [processedRows, labelCol, primaryMetricCol, reportData.columns]);

    // Format currency
    const formatNumber = (num: number) => {
        return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };

    // Calculate Donut Segments
    const donutSegments = useMemo(() => {
        let accumulatedAngle = 0;
        const radius = 80;
        const cx = 110;
        const cy = 110;

        return distributionData.map((item) => {
            const angle = (item.percentage / 100) * 360;
            const startAngle = accumulatedAngle;
            const endAngle = accumulatedAngle + angle;
            accumulatedAngle += angle;

            // SVG Arc Calculation
            const startRad = ((startAngle - 90) * Math.PI) / 180;
            const endRad = ((endAngle - 90) * Math.PI) / 180;

            const x1 = cx + radius * Math.cos(startRad);
            const y1 = cy + radius * Math.sin(startRad);
            const x2 = cx + radius * Math.cos(endRad);
            const y2 = cy + radius * Math.sin(endRad);

            const largeArc = angle > 180 ? 1 : 0;
            const pathData = `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`;

            return {
                ...item,
                pathData,
                startAngle,
                endAngle,
            };
        });
    }, [distributionData]);

    return (
        <div className="reports-visual-analytics-card no-print">
            {/* Header & Chart Selector */}
            <div className="reports-analytics-header">
                <div>
                    <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-white">{t("Visual Analytics & Financial Distributions")}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">
                            {t("Metric:")} {primaryMetricCol.label || primaryMetricCol.key}
                        </span>
                    </div>
                    <p className="text-xs text-muted mt-0.5">
                        {t("Interactive visual insights derived from active report data (")}{processedRows.length} {t("rows")})
                    </p>
                </div>

                {/* Chart Type Selector */}
                <div className="reports-chart-tabs">
                    <button
                        type="button"
                        onClick={() => setChartType("DISTRIBUTION")}
                        className={`reports-chart-tab ${chartType === "DISTRIBUTION" ? "is-active" : ""}`}
                    >
                         {t("Breakdown")}
                    </button>
                    {trendData.length > 2 && (
                        <button
                            type="button"
                            onClick={() => setChartType("TREND")}
                            className={`reports-chart-tab ${chartType === "TREND" ? "is-active" : ""}`}
                        >{t("Trend Curve")}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setChartType("RANKINGS")}
                        className={`reports-chart-tab ${chartType === "RANKINGS" ? "is-active" : ""}`}
                    >
                         {t("Top Exposures")}
                    </button>
                </div>
            </div>

            {/* Main Visual Display */}
            <div className="reports-analytics-body">
                {chartType === "DISTRIBUTION" && (
                    <div className="reports-donut-container">
                        {/* Donut Chart SVG */}
                        <div className="reports-donut-chart-wrap">
                            <svg aria-hidden="true" className="reports-donut-svg" viewBox="0 0 220 220">
                                {donutSegments.map((seg, idx) => {
                                    const isHovered = hoveredIndex === idx;
                                    return (
                                        <path
                                            key={idx}
                                            d={seg.pathData}
                                            fill={seg.color}
                                            className="reports-donut-slice"
                                            style={{
                                                opacity: hoveredIndex !== null && !isHovered ? 0.45 : 1,
                                                transform: isHovered ? "scale(1.04)" : "scale(1)",
                                                transformOrigin: "110px 110px",
                                                transition: "all 0.2s ease",
                                                cursor: "pointer",
                                            }}
                                            onMouseEnter={(e) => {
                                                setHoveredIndex(idx);
                                                setTooltipData({
                                                    x: e.clientX,
                                                    y: e.clientY,
                                                    text: seg.label,
                                                    subtext: `${formatNumber(seg.value)} (${seg.percentage.toFixed(1)}%)`,
                                                });
                                            }}
                                            onMouseLeave={() => {
                                                setHoveredIndex(null);
                                                setTooltipData(null);
                                            }}
                                        />
                                    );
                                })}
                                {/* Donut Inner Hole */}
                                <circle cx="110" cy="110" r="54" fill="#0f172a" />
                                <text x="110" y="106" textAnchor="middle" fill="#94a3b8" fontSize="9" fontWeight="600">
                                    {t("DISTRIBUTION")}
                                </text>
                                <text x="110" y="122" textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="800">
                                    {distributionData.length} {t("Sectors")}
                                </text>
                            </svg>
                        </div>

                        {/* Distribution Legend List */}
                        <div className="reports-donut-legend-grid">
                            {distributionData.map((item, idx) => {
                                const isHovered = hoveredIndex === idx;
                                return (
                                    <div
                                        key={idx}
                                        className={`reports-legend-card ${isHovered ? "is-hovered" : ""}`}
                                        onMouseEnter={() => setHoveredIndex(idx)}
                                        onMouseLeave={() => setHoveredIndex(null)}
                                    >
                                        <div className="flex items-center justify-between mb-1">
                                            <div className="flex items-center gap-2 truncate">
                                                <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                                                <span className="text-xs font-bold text-slate-200 truncate">{item.label}</span>
                                            </div>
                                            <span className="text-xs font-mono font-bold text-blue-400">
                                                {item.percentage.toFixed(1)}%
                                            </span>
                                        </div>
                                        <div className="text-[11px] font-mono text-muted">
                                            {formatNumber(item.value)}
                                        </div>
                                        {/* Progress bar */}
                                        <div className="w-full bg-slate-800 rounded-full h-1 mt-1.5 overflow-hidden">
                                            <div
                                                className="h-full rounded-full transition-colors duration-300"
                                                style={{ width: `${item.percentage}%`, backgroundColor: item.color }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {chartType === "TREND" && trendData.length > 1 && (
                    <div className="reports-trend-container">
                        {/* Area Curve Chart SVG */}
                        <div className="reports-trend-chart-wrap">
                            {(() => {
                                const width = 760;
                                const height = 240;
                                const padding = { top: 20, right: 30, bottom: 40, left: 60 };
                                const graphWidth = width - padding.left - padding.right;
                                const graphHeight = height - padding.top - padding.bottom;

                                const maxVal = Math.max(...trendData.map((t) => t.value), 1);
                                const minVal = 0;

                                const points = trendData.map((t, idx) => {
                                    const x = padding.left + (idx / (trendData.length - 1)) * graphWidth;
                                    const y = padding.top + graphHeight - ((t.value - minVal) / (maxVal - minVal)) * graphHeight;
                                    return { x, y, ...t };
                                });

                                const linePath = points.reduce((acc, p, i) => `${acc} ${i === 0 ? "M" : "L"} ${p.x} ${p.y}`, "");
                                const areaPath = `${linePath} L ${padding.left + graphWidth} ${padding.top + graphHeight} L ${padding.left} ${padding.top + graphHeight} Z`;

                                return (
                                    <svg aria-hidden="true" className="w-full h-auto" viewBox={`0 0 ${width} ${height}`}>
                                        <defs>
                                            <linearGradient id="trendGradient" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.45" />
                                                <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.0" />
                                            </linearGradient>
                                        </defs>

                                        {/* Grid lines */}
                                        {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => {
                                            const y = padding.top + graphHeight * (1 - pct);
                                            const val = minVal + (maxVal - minVal) * pct;
                                            return (
                                                <g key={i}>
                                                    <line
                                                        x1={padding.left}
                                                        y1={y}
                                                        x2={padding.left + graphWidth}
                                                        y2={y}
                                                        stroke="rgba(255,255,255,0.07)"
                                                        strokeDasharray="4 4"
                                                    />
                                                    <text x={padding.left - 8} y={y + 3} textAnchor="end" fill="#64748b" fontSize="9" fontVariantNumeric="tabular-nums">
                                                        {val >= 1000000 ? `${(val / 1000000).toFixed(1)}M` : val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val.toFixed(0)}
                                                    </text>
                                                </g>
                                            );
                                        })}

                                        {/* Area & Line */}
                                        <path d={areaPath} fill="url(#trendGradient)" />
                                        <path d={linePath} fill="none" stroke="#3b82f6" strokeWidth="2.5" strokeLinecap="round" />

                                        {/* Points */}
                                        {points.map((p, idx) => (
                                            <g key={idx}>
                                                <circle
                                                    cx={p.x}
                                                    cy={p.y}
                                                    r={hoveredIndex === idx ? 6 : 4}
                                                    fill={hoveredIndex === idx ? "#60a5fa" : "#3b82f6"}
                                                    stroke="#0f172a"
                                                    strokeWidth="2"
                                                    className="cursor-pointer transition-colors duration-150"
                                                    onMouseEnter={() => setHoveredIndex(idx)}
                                                    onMouseLeave={() => setHoveredIndex(null)}
                                                />
                                                {/* X Axis Label */}
                                                <text
                                                    x={p.x}
                                                    y={padding.top + graphHeight + 18}
                                                    textAnchor="middle"
                                                    fill="#64748b"
                                                    fontSize="9"
                                                    transform={`rotate(-25, ${p.x}, ${padding.top + graphHeight + 18})`}
                                                >
                                                    {p.date}
                                                </text>
                                            </g>
                                        ))}
                                    </svg>
                                );
                            })()}
                        </div>
                    </div>
                )}

                {chartType === "RANKINGS" && (
                    <div className="reports-rankings-container">
                        <div className="space-y-3">
                            {rankingsData.map((item, idx) => (
                                <div key={idx} className="reports-rankings-row">
                                    <div className="flex items-center justify-between text-xs mb-1">
                                        <div className="flex items-center gap-2">
                                            <span className="font-mono text-[10px] text-muted bg-paper-2/5 px-1.5 py-0.5 rounded">
                                                #{idx + 1}
                                            </span>
                                            <span className="font-bold text-slate-200 truncate max-w-sm">{item.label}</span>
                                        </div>
                                        <span className="font-mono font-bold text-white">
                                            {formatNumber(item.value)}
                                        </span>
                                    </div>
                                    {/* Bar track */}
                                    <div className="w-full bg-slate-800/80 rounded-full h-2.5 overflow-hidden">
                                        <div
                                            className="h-full rounded-full transition-colors duration-500"
                                            style={{
                                                width: `${Math.max(item.pctOfMax, 2)}%`,
                                                background: `linear-gradient(90deg, ${item.color}, #60a5fa)`,
                                            }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
