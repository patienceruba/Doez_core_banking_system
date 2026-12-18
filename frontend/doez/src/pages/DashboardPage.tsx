import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
    CheckCircle2,
    Plus,
    RefreshCw,
    Star,
} from "lucide-react";
import { useAuth } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { DashboardAPI, type RecentTransactionItem } from "../api/dashboard";
import { eodApi } from "../api/eod";
import { useLanguage } from "../context/LanguageContext";

type TrendCoordinate = { x: number; y: number };

const smoothTrendPath = (points: TrendCoordinate[]) => {
    if (points.length === 0) return "";
    return points.slice(1).reduce(
        (path, point, index) => {
            const previous = points[index];
            const midpoint = (previous.x + point.x) / 2;
            return `${path} C${midpoint} ${previous.y}, ${midpoint} ${point.y}, ${point.x} ${point.y}`;
        },
        `M${points[0].x} ${points[0].y}`
    );
};

export const DashboardPage: React.FC = () => {
    const { t } = useLanguage();
    const { user } = useAuth();
    const { employeeName, canAccessRoute, getDefaultRoute } = usePermissions();
    const navigate = useNavigate();

    const [chartPeriod, setChartPeriod] = useState<"12M" | "6M" | "30D">("12M");
    const [selectedTrendIndex, setSelectedTrendIndex] = useState<number | null>(null);
    const [txnFilter, setTxnFilter] = useState<"all" | "pending" | "flagged">("all");

    const {
        data: dashboard,
        isFetching,
        refetch,
    } = useQuery({
        queryKey: ["dashboard-overview", user?.institution_id, chartPeriod],
        queryFn: () =>
            DashboardAPI.getOverview({
                institution_id: user?.institution_id,
                period: chartPeriod,
            }),
        refetchInterval: 8000,
        staleTime: 4000,
    });

    const { data: businessDate } = useQuery({
        queryKey: ["eod-business-date-global", user?.institution_id],
        queryFn: () => (user?.institution_id ? eodApi.getBusinessDate(user.institution_id) : Promise.resolve(null)),
        enabled: !!user?.institution_id,
        staleTime: 15000,
    });

    const greeting = useMemo(() => {
        if (dashboard?.greeting) return dashboard.greeting;
        const hour = new Date().getHours();
        if (hour < 12) return "Good morning";
        if (hour < 17) return "Good afternoon";
        return "Good evening";
    }, [dashboard?.greeting]);

    const displayName = dashboard?.user_display_name || employeeName || user?.username || "Operator";

    const dateStr = useMemo(() => {
        const d = new Date();
        const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const hours = String(d.getHours()).padStart(2, "0");
        const minutes = String(d.getMinutes()).padStart(2, "0");
        return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${hours}:${minutes}`;
    }, []);

    const transactions: RecentTransactionItem[] = useMemo(() => {
        return dashboard?.recent_transactions || [];
    }, [dashboard?.recent_transactions]);

    const filteredTransactions = useMemo(() => {
        if (txnFilter === "all") return transactions;
        if (txnFilter === "pending") return transactions.filter((t) => t.category === "pending");
        if (txnFilter === "flagged") return transactions.filter((t) => t.category === "flagged");
        return transactions;
    }, [transactions, txnFilter]);

    const stats = dashboard?.stats;
    const trend = dashboard?.trend_chart;
    const trendChart = useMemo(() => {
        const labels = trend?.labels || [];
        const credits = labels.map((_, index) => Number(trend?.credits[index] || 0));
        const debits = labels.map((_, index) => Number(trend?.debits[index] || 0));
        const chartWidth = Math.max(640, (labels.length - 1) * 80 + 88);
        const xStart = 64;
        const xEnd = chartWidth - 24;
        const yTop = 20;
        const yBottom = 194;
        const maxValue = Math.max(0, ...credits, ...debits);
        const valueRange = maxValue > 0 ? maxValue * 1.15 : 1;
        const pointAt = (value: number, index: number): TrendCoordinate => ({
            x: labels.length <= 1
                ? (xStart + xEnd) / 2
                : xStart + (index / (labels.length - 1)) * (xEnd - xStart),
            y: yBottom - (value / valueRange) * (yBottom - yTop),
        });
        const creditPoints = credits.map(pointAt);
        const debitPoints = debits.map(pointAt);
        const creditPath = smoothTrendPath(creditPoints);
        const firstPoint = creditPoints[0];
        const lastPoint = creditPoints[creditPoints.length - 1];

        return {
            labels,
            credits,
            debits,
            chartWidth,
            yTop,
            yBottom,
            maxValue,
            creditPoints,
            debitPoints,
            creditPath,
            debitPath: smoothTrendPath(debitPoints),
            creditAreaPath: creditPath && firstPoint && lastPoint
                ? `${creditPath} L${lastPoint.x} ${yBottom} L${firstPoint.x} ${yBottom} Z`
                : "",
        };
    }, [trend]);
    const portfolio = dashboard?.loan_portfolio;
    const pendingList = dashboard?.pending_approvals || [];
    const alertsList = dashboard?.risk_alerts || [];
    const branchPositions = dashboard?.branch_positions || [];

    const pendingCount = dashboard?.total_pending_count ?? pendingList.length;
    const alertsCount = dashboard?.total_alerts_count ?? alertsList.length;
    const selectedTrendPoint = selectedTrendIndex === null || selectedTrendIndex >= trendChart.labels.length
        ? null
        : {
            label: trendChart.labels[selectedTrendIndex],
            credit: trendChart.credits[selectedTrendIndex],
            debit: trendChart.debits[selectedTrendIndex],
        };
    const formatTrendAmount = (amount: number) =>
        `${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${dashboard?.currency_code || "RWF"}`;

    return (
        <section className="w-full max-w-[1520px] mx-auto px-5 py-6 space-y-5 bg-paper text-ink">
            {/* Top Context Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <div className="flex items-center gap-3">
                        <h2 className="font-display text-xl font-bold text-ink tracking-tight">
                            {greeting}, {displayName}
                        </h2>
                        <button
                            type="button"
                            onClick={() => refetch()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-paper-3 border border-rule text-xs text-ink-2 font-medium cursor-pointer hover:bg-paper-2 transition-colors select-none"
                            title={t("Click to sync live metrics")}
                        >
                            <RefreshCw className={`w-3 h-3 text-accent ${isFetching ? "animate-spin" : ""}`} />
                            <span>{isFetching ? t("Syncing…") : t("Live Feed")}</span>
                        </button>
                    </div>
                    <p className="text-xs text-muted mt-1 flex flex-wrap items-center gap-2">
                        <span>{dashboard?.branch_name || user?.branch_name || t("Head Office, Main Branch")}</span>
                        <span>|</span>
                        <span>{dateStr}</span>
                        <span>|</span>
                        <span className={businessDate?.is_eod_overdue ? "text-error font-semibold" : "text-success font-semibold"}>
                            {businessDate?.is_eod_overdue
                                ? t("EOD Overdue ({{days}}d behind)", { days: businessDate.overdue_days })
                                : t("Business Date {{date}}", { date: dashboard?.business_date || businessDate?.current_date || t("Active") })}
                        </span>
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-rule-2 bg-paper-2 text-ink text-xs font-medium hover:bg-paper-3 transition-colors cursor-pointer"
                        onClick={() => {
                            if (canAccessRoute("/reports")) navigate("/reports");
                            else window.print();
                        }}
                    >
                        <span>{t("Export")}</span>
                    </button>
                    <button
                        type="button"
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-accent-ink text-xs font-semibold transition-colors cursor-pointer"
                        onClick={() => {
                            if (canAccessRoute("/teller")) navigate("/teller");
                            else if (canAccessRoute("/payments")) navigate("/payments");
                            else navigate(getDefaultRoute());
                        }}
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t("New Transaction")}</span>
                    </button>
                </div>
            </div>

            {/* Temenos-style 2-Column Asymmetric Widget Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* LEFT MAIN COLUMN (8 cols) */}
                <div className="lg:col-span-8 space-y-5 min-w-0">
                    {/* Widget 1: Cash & Transaction Volume (mirrors Amount Receivables widget) */}
                    <div className="bg-paper-2 border border-rule rounded-lg shadow-card overflow-hidden">
                        <div className="flex items-center justify-between px-5 py-3.5 border-b border-rule">
                            <h3 className="font-display text-sm font-semibold text-[#222c54] dark:text-ink truncate">
                                {t("Transaction Volume &amp; Core Balances")}</h3>
                            <div className="flex items-center gap-2 shrink-0">
                                <div className="inline-flex rounded-md border border-rule bg-paper-3 p-0.5 text-xs">
                                    {(["12M", "6M", "30D"] as const).map((period) => (
                                        <button
                                            key={period}
                                            type="button"
                                            onClick={() => {
                                                setChartPeriod(period);
                                                setSelectedTrendIndex(null);
                                            }}
                                            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                                                chartPeriod === period
                                                    ? "bg-paper-2 text-ink shadow-xs"
                                                    : "text-muted hover:text-ink"
                                            }`}
                                        >
                                            {period}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="p-5 space-y-5">
                            {/* 3-Column KPI Strip inside Widget */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b border-rule">
                                <button
                                    type="button"
                                    onClick={() => canAccessRoute("/accounts") && navigate("/accounts")}
                                    className="text-left group cursor-pointer"
                                >
                                    <div className="text-xs text-muted flex items-center gap-1.5">
                                        <span>{t("Total Deposits")}</span>
                                        <span className="font-semibold text-ink-2 tabular-nums">
                                            {stats?.deposits.delta || "+0.0%"}
                                        </span>
                                    </div>
                                    <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-ink tabular-nums group-hover:text-accent transition-colors">
                                        {stats?.deposits.value || "0"}
                                    </div>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => canAccessRoute("/loans") && navigate("/loans")}
                                    className="text-left group cursor-pointer"
                                >
                                    <div className="text-xs text-muted flex items-center gap-1.5">
                                        <span>{t("Loans Outstanding")}</span>
                                        <span className="font-semibold text-ink-2 tabular-nums">
                                            {stats?.loans.delta || "+0.0%"}
                                        </span>
                                    </div>
                                    <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-ink tabular-nums group-hover:text-accent transition-colors">
                                        {stats?.loans.value || "0"}
                                    </div>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => canAccessRoute("/accounts") && navigate("/accounts")}
                                    className="text-left group cursor-pointer"
                                >
                                    <div className="text-xs text-muted flex items-center gap-1.5">
                                        <span>{t("Active Accounts")}</span>
                                        <span className="font-semibold text-ink-2 tabular-nums">
                                            {stats?.accounts.delta || "+0.0%"}
                                        </span>
                                    </div>
                                    <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-ink tabular-nums group-hover:text-accent transition-colors">
                                        {stats?.accounts.value || "0"}
                                    </div>
                                </button>
                            </div>

                            {/* Legend */}
                            <div className="flex flex-wrap items-center gap-5 text-xs text-ink-2">
                                <span className="inline-flex items-center gap-1.5">
                                    <span className="w-2.5 h-2.5 rounded-full bg-[#3b6ea5]" />
                                    <span>{t("Credits")}</span>
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                    <span className="w-3 border-t-2 border-dashed border-[#9ab5d1]" />
                                    <span>{t("Debits")}</span>
                                </span>
                                <span className="ml-auto font-semibold text-ink tabular-nums">
                                    {t("Total")}{trend?.total_volume_formatted || t("0 RWF")}
                                </span>
                            </div>

                            <div
                                className="-mx-5 overflow-x-auto overscroll-x-contain px-5 pb-2 touch-pan-x"
                                role="region"
                                aria-label={t("Scrollable transaction trend chart")}
                                tabIndex={0}
                            >
                                <svg
                                    viewBox={`0 0 ${trendChart.chartWidth} 238`}
                                    width={trendChart.chartWidth}
                                    height="238"
                                    className="block max-w-none"
                                    role="img"
                                    aria-label={t("Credits and debits by period")}
                                >
                                    <defs>
                                        <linearGradient id="dashboard-credit-area" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor="#3b6ea5" stopOpacity="0.22" />
                                            <stop offset="100%" stopColor="#3b6ea5" stopOpacity="0.01" />
                                        </linearGradient>
                                    </defs>

                                    {[0, 1, 2, 3, 4].map((tick) => {
                                        const ratio = tick / 4;
                                        const y = trendChart.yTop + ratio * (trendChart.yBottom - trendChart.yTop);
                                        const value = trendChart.maxValue * (1 - ratio);
                                        const shortValue = new Intl.NumberFormat(undefined, {
                                            notation: "compact",
                                            maximumFractionDigits: 1,
                                        }).format(value);
                                        return (
                                            <g key={tick}>
                                                <line
                                                    x1="64"
                                                    y1={y}
                                                    x2={trendChart.chartWidth - 24}
                                                    y2={y}
                                                    stroke="var(--color-rule-2)"
                                                    strokeWidth="1"
                                                />
                                                <text
                                                    x="56"
                                                    y={y + 3}
                                                    fill="var(--color-muted)"
                                                    fontSize="9"
                                                    textAnchor="end"
                                                >
                                                    {shortValue}
                                                </text>
                                            </g>
                                        );
                                    })}

                                    {trendChart.creditAreaPath && (
                                        <path fill="url(#dashboard-credit-area)" d={trendChart.creditAreaPath} />
                                    )}
                                    {trendChart.creditPath && (
                                        <path
                                            fill="none"
                                            stroke="#3b82f6"
                                            strokeWidth="2.5"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d={trendChart.creditPath}
                                        />
                                    )}
                                    {trendChart.debitPath && (
                                        <path
                                            fill="none"
                                            stroke="#9ab5d1"
                                            strokeWidth="2"
                                            strokeDasharray="5 5"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d={trendChart.debitPath}
                                        />
                                    )}

                                    {trendChart.labels.map((label, index) => {
                                        const creditPoint = trendChart.creditPoints[index];
                                        const debitPoint = trendChart.debitPoints[index];
                                        const selected = selectedTrendIndex === index;
                                        const pointDescription = `${t(label)}. ${t("Credits")}: ${formatTrendAmount(trendChart.credits[index])}. ${t("Debits")}: ${formatTrendAmount(trendChart.debits[index])}.`;
                                        return (
                                            <g key={`${label}-${index}`}>
                                                <text
                                                    x={creditPoint.x}
                                                    y="225"
                                                    fill="var(--color-muted)"
                                                    fontSize="10"
                                                    textAnchor="middle"
                                                >
                                                    {t(label)}
                                                </text>
                                                <circle
                                                    cx={creditPoint.x}
                                                    cy={creditPoint.y}
                                                    r="10"
                                                    fill="transparent"
                                                    stroke="transparent"
                                                    strokeWidth="2"
                                                    className="cursor-crosshair focus-visible:stroke-accent"
                                                    tabIndex={0}
                                                    role="button"
                                                    aria-label={pointDescription}
                                                    aria-pressed={selected}
                                                    onPointerEnter={() => setSelectedTrendIndex(index)}
                                                    onFocus={() => setSelectedTrendIndex(index)}
                                                    onClick={() => setSelectedTrendIndex(index)}
                                                    onKeyDown={(event) => {
                                                        if (event.key === "Enter" || event.key === " ") {
                                                            event.preventDefault();
                                                            setSelectedTrendIndex(index);
                                                        }
                                                    }}
                                                >
                                                    <title>{pointDescription}</title>
                                                </circle>
                                                <circle
                                                    cx={creditPoint.x}
                                                    cy={creditPoint.y}
                                                    r={selected ? 4 : 2.5}
                                                    fill="#3b82f6"
                                                    pointerEvents="none"
                                                />
                                                <circle
                                                    cx={debitPoint.x}
                                                    cy={debitPoint.y}
                                                    r="10"
                                                    fill="transparent"
                                                    stroke="transparent"
                                                    strokeWidth="2"
                                                    className="cursor-crosshair focus-visible:stroke-accent"
                                                    tabIndex={0}
                                                    role="button"
                                                    aria-label={pointDescription}
                                                    aria-pressed={selected}
                                                    onPointerEnter={() => setSelectedTrendIndex(index)}
                                                    onFocus={() => setSelectedTrendIndex(index)}
                                                    onClick={() => setSelectedTrendIndex(index)}
                                                    onKeyDown={(event) => {
                                                        if (event.key === "Enter" || event.key === " ") {
                                                            event.preventDefault();
                                                            setSelectedTrendIndex(index);
                                                        }
                                                    }}
                                                >
                                                    <title>{pointDescription}</title>
                                                </circle>
                                                <circle
                                                    cx={debitPoint.x}
                                                    cy={debitPoint.y}
                                                    r={selected ? 4 : 2.5}
                                                    fill="#9ab5d1"
                                                    pointerEvents="none"
                                                />
                                            </g>
                                        );
                                    })}
                                </svg>
                            </div>
                            {selectedTrendPoint && (
                                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-2" aria-live="polite">
                                    <strong className="text-ink">{t(selectedTrendPoint.label)}</strong>
                                    <span>{t("Credits")}: {formatTrendAmount(selectedTrendPoint.credit)}</span>
                                    <span>{t("Debits")}: {formatTrendAmount(selectedTrendPoint.debit)}</span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Widget 2: Recent Transactions Table */}
                    <div className="bg-paper-2 border border-rule rounded-lg shadow-card overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-rule">
                            <h3 className="font-display text-sm font-semibold text-[#222c54] dark:text-ink">
                                {t("Recent Transactions")}</h3>
                            <div className="inline-flex rounded-md border border-rule bg-paper-3 p-0.5 text-xs">
                                {(["all", "pending", "flagged"] as const).map((f) => (
                                    <button
                                        key={f}
                                        type="button"
                                        onClick={() => setTxnFilter(f)}
                                        className={`px-2.5 py-1 rounded text-xs font-medium capitalize transition-colors cursor-pointer ${
                                            txnFilter === f ? "bg-paper-2 text-ink shadow-xs" : "text-muted hover:text-ink"
                                        }`}
                                    >
                                        {t(f)}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                    <tr className="border-b border-rule bg-paper-3 text-muted font-medium">
                                        <th className="py-2.5 px-4">{t("Reference")}</th>
                                        <th className="py-2.5 px-4">{t("Customer / Party")}</th>
                                        <th className="py-2.5 px-4">{t("Type")}</th>
                                        <th className="py-2.5 px-4 text-right">{t("Amount")}</th>
                                        <th className="py-2.5 px-4">{t("Channel")}</th>
                                        <th className="py-2.5 px-4">{t("Status")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {filteredTransactions.length === 0 ? (
                                        <tr>
                                            <td colSpan={6} className="text-center py-8 text-muted">
                                                {t("No transactions match the selected filter.")}</td>
                                        </tr>
                                    ) : (
                                        filteredTransactions.map((tx) => (
                                            <tr key={tx.ref} className="hover:bg-paper-3/60 transition-colors">
                                                <td className="py-2.5 px-4 font-mono text-ink-2">{tx.ref}</td>
                                                <td className="py-2.5 px-4 font-medium text-ink">{tx.name}</td>
                                                <td className="py-2.5 px-4 text-ink-2">{tx.type}</td>
                                                <td className="py-2.5 px-4 text-right font-mono font-semibold text-ink tabular-nums">
                                                    {tx.amount}
                                                </td>
                                                <td className="py-2.5 px-4 text-muted">{tx.channel}</td>
                                                <td className="py-2.5 px-4">
                                                    <span className="inline-flex px-2 py-0.5 rounded bg-paper-3 border border-rule text-ink-2 font-medium">
                                                        {t(tx.status)}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        <div className="flex items-center justify-between px-5 py-3 border-t border-rule bg-paper-3/50 text-xs text-muted">
                            <span>
                                {t("Showing")}{filteredTransactions.length} {t("of")}{" "}
                                {dashboard?.total_transactions_count || filteredTransactions.length} {t("transactions")}</span>
                            <button
                                type="button"
                                onClick={() => {
                                    if (canAccessRoute("/teller")) navigate("/teller");
                                    else if (canAccessRoute("/payments")) navigate("/payments");
                                }}
                                className="text-accent hover:underline font-medium cursor-pointer"
                            >
                                {t("View all")}</button>
                        </div>
                    </div>

                    {/* Widget 3: Branch Liquidity */}
                    {branchPositions.length > 0 && (
                        <div className="bg-paper-2 border border-rule rounded-lg shadow-card overflow-hidden">
                            <div className="flex items-center justify-between px-5 py-3.5 border-b border-rule">
                                <h3 className="font-display text-sm font-semibold text-[#222c54] dark:text-ink">
                                    {t("Cash Position by Branch")}</h3>
                                <span className="text-xs text-muted">{t("Live vault limits")}</span>
                            </div>
                            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
                                {branchPositions.map((bp, idx) => (
                                    <div key={idx} className="space-y-1.5">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-medium text-ink">
                                                {bp.branch_name} <span className="text-muted">({bp.vault_name})</span>
                                            </span>
                                            <span className="font-mono font-semibold text-ink tabular-nums">
                                                {bp.balance_formatted}
                                            </span>
                                        </div>
                                        <div className="h-2 rounded-full bg-paper-3 overflow-hidden border border-rule">
                                            <div
                                                className="h-full bg-[#3b6ea5]"
                                                style={{ width: `${Math.min(100, Math.max(0, bp.percentage))}%` }}
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* RIGHT SIDEBAR COLUMN (4 cols) */}
                <div className="lg:col-span-4 space-y-5 min-w-0">
                    {/* Widget: Need Attention (mirrors Temenos Need Attention card) */}
                    <div className="bg-paper-2 border border-rule rounded-lg shadow-card overflow-hidden">
                        <div className="flex items-center justify-between px-5 py-3.5 border-b border-rule">
                            <h3 className="font-display text-sm font-semibold text-[#222c54] dark:text-ink">
                                {t("Need Attention")}</h3>
                        </div>

                        <div className="divide-y divide-rule text-sm">
                            <button
                                type="button"
                                onClick={() => canAccessRoute("/loans") && navigate("/loans")}
                                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-paper-3/60 transition-colors text-left cursor-pointer"
                            >
                                <span className="text-[#4a6b94] dark:text-ink-2 font-medium text-xs sm:text-sm">
                                    {t("Pending Approvals")}</span>
                                <span className="font-display font-bold text-ink tabular-nums">
                                    {String(pendingCount).padStart(2, "0")}
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => canAccessRoute("/provisioning") && navigate("/provisioning")}
                                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-paper-3/60 transition-colors text-left cursor-pointer"
                            >
                                <span className="text-[#4a6b94] dark:text-ink-2 font-medium text-xs sm:text-sm">
                                    {t("Risk &amp; AML Alerts")}</span>
                                <span className="font-display font-bold text-ink tabular-nums">
                                    {String(alertsCount).padStart(2, "0")}
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => canAccessRoute("/provisioning") && navigate("/provisioning")}
                                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-paper-3/60 transition-colors text-left cursor-pointer"
                            >
                                <span className="text-[#4a6b94] dark:text-ink-2 font-medium text-xs sm:text-sm">
                                    {t("NPL Ratio")}</span>
                                <span className="font-display font-bold text-ink tabular-nums">
                                    {stats?.npl.value || "0.0%"}
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => canAccessRoute("/eod") && navigate("/eod")}
                                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-paper-3/60 transition-colors text-left cursor-pointer"
                            >
                                <span className="text-[#4a6b94] dark:text-ink-2 font-medium text-xs sm:text-sm">
                                    {t("EOD Batch Status")}</span>
                                <span
                                    className={`font-display font-bold tabular-nums text-xs ${
                                        businessDate?.is_eod_overdue ? "text-error" : "text-success"
                                    }`}
                                >
                                    {businessDate?.is_eod_overdue ? `${businessDate.overdue_days}d Overdue` : t("Current")}
                                </span>
                            </button>
                        </div>

                        {pendingList.length > 0 && (
                            <div className="border-t border-rule bg-paper-3/40 divide-y divide-rule">
                                {pendingList.slice(0, 5).map((item) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => canAccessRoute(item.route) && navigate(item.route)}
                                        className="w-full px-5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-paper-3 transition-colors cursor-pointer"
                                    >
                                        <div className="min-w-0">
                                            <div className="text-xs font-semibold text-ink truncate">{item.title}</div>
                                            <div className="text-[11px] text-muted truncate">{item.subtitle}</div>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <div className="text-xs font-mono font-semibold text-ink tabular-nums">{item.amount}</div>
                                            <div className="text-[10px] font-medium text-warning">{item.priority}</div>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Widget: Quick Links (mirrors Temenos Quick Links card) */}
                    <div className="bg-paper-2 border border-rule rounded-lg shadow-card overflow-hidden">
                        <div className="flex items-center justify-between px-5 py-3.5 border-b border-rule">
                            <h3 className="font-display text-sm font-semibold text-[#222c54] dark:text-ink">
                                {t("Quick Links")}</h3>
                        </div>

                        <div className="grid grid-cols-3 gap-3 p-5">
                            <button
                                type="button"
                                onClick={() => canAccessRoute("/teller") && navigate("/teller")}
                                className="flex flex-col items-center justify-center gap-2 py-2 rounded-lg hover:bg-paper-3 transition-colors cursor-pointer"
                                title={t("Teller Terminal")}
                            >
                                <span className="w-9 h-9 rounded-full bg-[#222c54] text-white flex items-center justify-center">
                                    <Plus className="w-4 h-4" />
                                </span>
                                <span className="text-xs font-medium text-ink-2">{t("Teller")}</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => canAccessRoute("/reconciliation") && navigate("/reconciliation")}
                                className="flex flex-col items-center justify-center gap-2 py-2 rounded-lg hover:bg-paper-3 transition-colors cursor-pointer"
                                title={t("Reconciliation")}
                            >
                                <span className="w-9 h-9 rounded-full border border-rule-2 text-[#222c54] dark:text-ink flex items-center justify-center">
                                    <CheckCircle2 className="w-4 h-4" />
                                </span>
                                <span className="text-xs font-medium text-ink-2">{t("Reconcile")}</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => canAccessRoute("/reports") && navigate("/reports")}
                                className="flex flex-col items-center justify-center gap-2 py-2 rounded-lg hover:bg-paper-3 transition-colors cursor-pointer"
                                title={t("Reports")}
                            >
                                <span className="w-9 h-9 rounded-full border border-rule-2 text-[#222c54] dark:text-ink flex items-center justify-center">
                                    <Star className="w-4 h-4" />
                                </span>
                                <span className="text-xs font-medium text-ink-2">{t("Reports")}</span>
                            </button>
                        </div>
                    </div>

                    {/* Widget: Portfolio & Accounts Ring (mirrors Temenos My Accounts card) */}
                    <div className="bg-paper-2 border border-rule rounded-lg shadow-card overflow-hidden">
                        <div className="flex items-center justify-between px-5 py-3.5 border-b border-rule">
                            <h3 className="font-display text-sm font-semibold text-[#222c54] dark:text-ink">
                                {t("Loan Portfolio")}</h3>
                            <button
                                type="button"
                                onClick={() => canAccessRoute("/loans") && navigate("/loans")}
                                className="text-xs text-accent hover:underline font-medium cursor-pointer"
                            >
                                {t("Details")}</button>
                        </div>

                        <div className="p-5 space-y-4">
                            <div className="flex items-center gap-5">
                                <div className="relative w-24 h-24 shrink-0">
                                    <svg viewBox="0 0 180 180" className="w-full h-full" aria-hidden="true">
                                        <circle cx="90" cy="90" r="68" fill="none" stroke="#e2e8f0" strokeWidth="14" />
                                        <g transform="rotate(-90 90 90)" fill="none" strokeWidth="14" strokeLinecap="butt">
                                            {(portfolio?.products || []).map((p) => (
                                                <circle
                                                    key={p.name}
                                                    cx="90"
                                                    cy="90"
                                                    r="68"
                                                    stroke={p.color || "#3b6ea5"}
                                                    strokeDasharray={p.dash_array}
                                                    strokeDashoffset={p.dash_offset}
                                                />
                                            ))}
                                        </g>
                                    </svg>
                                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                                        <span className="text-[11px] text-muted">{t("Active")}</span>
                                        <span className="font-display text-sm font-bold text-ink tabular-nums">
                                            {stats?.accounts.value || "0"}
                                        </span>
                                    </div>
                                </div>

                                <div className="min-w-0">
                                    <div className="text-xs text-muted">{t("Total Portfolio")}</div>
                                    <div className="font-display text-lg font-bold text-ink tabular-nums mt-0.5 truncate">
                                        {portfolio?.total_portfolio_formatted || t("0 RWF")}
                                    </div>
                                </div>
                            </div>

                            {(portfolio?.products || []).length > 0 && (
                                <div className="space-y-2 pt-3 border-t border-rule text-xs">
                                    {(portfolio?.products || []).map((p) => (
                                        <div key={p.name} className="flex items-center justify-between gap-2">
                                            <span className="inline-flex items-center gap-2 text-ink-2 truncate">
                                                <span
                                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                                    style={{ background: p.color || "#3b6ea5" }}
                                                />
                                                <span className="truncate">{p.name}</span>
                                            </span>
                                            <span className="font-mono font-semibold text-ink tabular-nums">
                                                {p.percentage}%
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
};

export default DashboardPage;
